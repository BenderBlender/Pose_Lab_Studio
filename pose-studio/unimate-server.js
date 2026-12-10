import {validateClip} from './src/motion.js';
import {spawn} from 'node:child_process';
import {access,mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,randomBytes} from 'node:crypto';
const here=path.dirname(fileURLToPath(import.meta.url));
const home=process.env.POSE_UNIMATE_HOME||'M:\\Neyrosety\\UniMate';
const python=path.join(home,'.venv','Scripts','python.exe');
const model=path.join(home,'repo','outputs','unimate_uniml3d_f60_v3');
const worker=process.env.POSE_UNIMATE_WORKER||path.join(here,'integrations','unimate','worker.py');
const humanIds=['pelvis','spine','chest','head',...['L','R'].flatMap(s=>['upperArm','forearm','hand','thigh','shin','foot'].map(p=>p+s))];
export function validateRequest(data){
 if(typeof data?.prompt!=='string'||!data.prompt.trim()||data.prompt.length>600)throw new Error('Опиши движение: от 1 до 600 символов.');
 if(!Number.isInteger(data.seed)||data.seed<0||data.seed>2147483647||!Number.isFinite(data.guidance)||data.guidance<1.01||data.guidance>10)throw new Error('Некорректные параметры генерации.');
 const r=data.rig;
 if(r?.id!=='pose-lab-humanoid-v3'||r.units!=='metres'||r.upAxis!=='Y'||r.quaternionOrder!=='xyzw'||r.joints?.length!==16)throw new Error('Пробное подключение пока поддерживает человеческих манекенов.');
 const seen=new Set();
 for(const j of r.joints){
  if(!humanIds.includes(j.id)||seen.has(j.id)||(j.id==='pelvis'?j.parent!==null:!seen.has(j.parent))||![j.anchor,j.restPosition].every(v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<10)))throw new Error('Некорректный скелет.');
  seen.add(j.id);
 }
 if(data.mode!==undefined&&!['text','inbetween'].includes(data.mode))throw new Error('Неизвестный режим генерации.');
 let keyframes;
 if(data.mode==='inbetween'){
  if(!Array.isArray(data.keyframes)||data.keyframes.length!==2||data.keyframes[1]?.time<.1||data.keyframes[1]?.time>30)throw new Error('Нужны две ключевые позы с интервалом 0,1–30 секунд.');
  keyframes=data.keyframes.map(f=>({time:f.time,root:f.root,rotations:f.rotations}));
  validateClip({format:'pose-lab-motion',version:1,rig:r.id,units:'metres',upAxis:'Y',name:'Ключи',frames:keyframes},r.joints,[r.id]);
 }
 return {prompt:data.prompt.trim(),seed:data.seed,guidance:data.guidance,rig:r,...(keyframes?{mode:'inbetween',keyframes}:{})};
}
export function unimatePlugin(){
 const token=randomBytes(24).toString('hex');let job=null,child=null;
 const attach=server=>{
  server.httpServer?.on('close',()=>child?.kill());
  server.middlewares.use(async(req,res,next)=>{
   if(!req.url?.startsWith('/api/unimate'))return next();
   res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');
   const send=(code,data)=>{res.statusCode=code;res.end(JSON.stringify(data));};
   const host=req.headers.host??'';
   if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)||(req.headers.origin&&req.headers.origin!==`http://${host}`)||req.headers['sec-fetch-site']==='cross-site')return send(403,{error:'Local requests only'});
   try{
    if(req.url==='/api/unimate/status'&&req.method==='GET'){
     let installed=true;try{await Promise.all([python,worker,path.join(model,'config.json'),path.join(model,'dataset_stats.npy'),path.join(model,'checkpoints','checkpoint_step_150000.pt')].map(p=>access(p)));}catch{installed=false;}
     return send(200,{installed,token,job:job&&{id:job.id,state:job.state,phase:job.phase,elapsed:Math.round(((job.finished??Date.now())-job.started)/1000),error:job.error},message:installed?'UniMate · локальная генерация на GPU':process.env.POSE_LAB_DESKTOP==='1'?'UniMate в этой сборке недоступен: генерация движения работает только в студийной версии автора.':'UniMate не найден. Проверь папку установки.'});
    }
    if(req.url==='/api/unimate/result'&&req.method==='GET')return job?.state==='done'?send(200,{id:job.id,clip:job.clip}):send(409,{error:'Результат ещё не готов.'});
    if(req.method!=='POST'||req.headers['x-pose-token']!==token||!req.headers['content-type']?.startsWith('application/json'))return send(403,{error:'Недопустимый запрос'});
    if(req.url==='/api/unimate/cancel'){
     if(job?.state==='running'&&child){job.phase='Отмена генерации';child.kill();}
     return send(200,{ok:true});
    }
    if(req.url!=='/api/unimate/generate')return send(404,{error:'Unknown endpoint'});
    if(job?.state==='running')return send(409,{error:'Генерация уже выполняется.'});
    let body='',size=0;for await(const chunk of req){size+=chunk.length;if(size>40000)throw new Error('Слишком большой запрос');body+=chunk;}
    const data=validateRequest(JSON.parse(body));
    // Recheck after reading the body: concurrent submissions must not share GPU.
    if(job?.state==='running')return send(409,{error:'Генерация уже выполняется.'});
    const current={id:randomUUID(),state:'running',phase:'Запуск UniMate',started:Date.now()};job=current;
    try{
     const dir=path.join(home,'pose-lab-jobs',current.id);await mkdir(dir,{recursive:true});
     const input=path.join(dir,'request.json');await writeFile(input,JSON.stringify(data));
     let output='',lineBuffer='';
     child=spawn(python,['-u',worker,input],{cwd:path.join(home,'repo'),windowsHide:true,shell:false,env:{...process.env,POSE_UNIMATE_HOME:home,HF_HOME:path.join(home,'cache','huggingface'),HF_HUB_OFFLINE:'1',PYTHONIOENCODING:'utf-8'},stdio:['ignore','pipe','pipe']});
     const processRef=child;
     const timer=setTimeout(()=>{current.error='Генерация превысила 5 минут. Попробуй ещё раз.';processRef.kill();},300000);
     for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{const text=chunk.toString();output=(output+text).slice(-100000);lineBuffer=(lineBuffer+text).slice(-6000);const lines=lineBuffer.split(/[\r\n]/);lineBuffer=lines.pop();for(const line of lines){if(line.startsWith('POSE_PHASE '))current.phase=line.slice(11);const progress=line.match(/(\d+)%\|/);if(progress)current.phase=`Генерация на GPU · ${progress[1]}%`;}});
     child.on('error',error=>{current.error=`Не удалось запустить UniMate: ${error.message}`;});
     child.on('close',async code=>{
      clearTimeout(timer);child=null;current.finished=Date.now();
      try{
       await writeFile(path.join(dir,'worker.log'),output);
       if(code!==0)throw new Error(current.error||(current.phase==='Отмена генерации'?'Генерация отменена.':`Ошибка UniMate. ${output.trim().split(/[\r\n]/).filter(Boolean).at(-1)??''}`));
       current.clip=JSON.parse(await readFile(path.join(dir,'clip.json'),'utf8'));current.state='done';current.phase='Готово';
      }catch(error){current.state='error';current.error=error.message;}
     });
     return send(202,{id:current.id});
    }catch(error){current.state='error';current.error=error.message;throw error;}
   }catch(error){send(400,{error:error.message});}
  });
 };
 return {name:'pose-lab-unimate',configureServer:attach,configurePreviewServer:attach};
}
