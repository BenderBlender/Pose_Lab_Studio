import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {assistantPlugin,bridgeRequest,claudeRequest} from '../assistant-server.js';
import {assetPlugin} from '../asset-server.js';
import {startServer} from '../desktop/server.mjs';
import {createServer} from 'node:http';
import {isSceneLayoutRequest,wantsReferenceImage} from '../src/assistant-image.js';

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l5sAAAAASUVORK5CYII=';

test('subscription assistant serves scene, creature and image requests through the authenticated CLI',async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),'pose-assistant-subscription-'));
 const cli=path.join(directory,'codex.mjs'),codexImagesDir=path.join(directory,'generated_images');
 const userDir=path.join(directory,'library','user');
 const old={bin:process.env.POSE_CODEX_BIN,key:process.env.OPENAI_API_KEY,user:process.env.POSE_LAB_USER_DIR};
 let server;
 try{
  await writeFile(cli,`
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
const args=process.argv.slice(2);
if(process.env.OPENAI_API_KEY)process.exit(3);
if(args.at(-2)==='login'){console.log('Logged in using ChatGPT');process.exit(0);}
if(!args.includes('forced_login_method="chatgpt"')||!args.includes('read-only'))process.exit(3);
let input='';for await(const chunk of process.stdin)input+=chunk;
if(input.includes('LIMIT_TEST')){console.error('usage_limit_reached');process.exit(1);}
const schema=JSON.parse(await readFile(args[args.indexOf('--output-schema')+1],'utf8'));
if(args.includes('image_generation')){
 if(!args.includes('--json')||!args.includes('image_generation')||!args.includes('shell_tool')||!input.includes('built-in image generation tool'))process.exit(7);
 const generated=input.includes('GENERATION_OK');
 if(generated){
  const thread='ace00000-0000-4000-8000-000000000001',root=path.join(${JSON.stringify(codexImagesDir)},thread);
  console.log(JSON.stringify({type:'thread.started',thread_id:thread}));
  await mkdir(root,{recursive:true});
  await writeFile(path.join(root,'fixture.png'),Buffer.from(${JSON.stringify(png)},'base64'));
 }
 await writeFile(args[args.indexOf('--output-last-message')+1],JSON.stringify({message:generated?'Готово':'Не удалось сгенерировать в тестовой среде.'}));
 process.exit(0);
}
const reply=schema.properties.nodes?{message:'test',name:'preview',nodes:[{id:'pelvis'},{id:'armL'}]}:{message:'test',actions:[]};
if(input.includes('REFERENCE_TEST')){
 const images=args.flatMap((arg,i)=>arg==='--image'?[args[i+1]]:[]);
 if(images.length!==2||!images[0].endsWith('scene.jpg')||!images[1].endsWith('reference.png'))process.exit(5);
 if((await readFile(images[1],'utf8'))!=='reference'||input.includes('cmVmZXJlbmNl')||!input.includes('Attachment 2'))process.exit(6);
}
if(input.includes('EIGHT_IMAGE_TEST')){
 const images=args.flatMap((arg,i)=>arg==='--image'?[args[i+1]]:[]);
 if(images.length!==9||!images[0].endsWith('scene.jpg'))process.exit(8);
 for(let i=1;i<=8;i++){
  if(!images[i].endsWith('reference-'+i+'.png')||(await readFile(images[i],'utf8'))!=='ref-'+i)process.exit(9);
 }
 if(!input.includes('Attachment 9: uploaded illustration, reference 8'))process.exit(10);
}
if(schema.properties.decision){
 if(!input.includes('"review"')||!args.some(arg=>arg.endsWith('scene.jpg')))process.exit(4);
 reply.decision='approve';
}
await writeFile(args[args.indexOf('--output-last-message')+1],JSON.stringify(reply));
`);
  process.env.POSE_CODEX_BIN=cli;process.env.OPENAI_API_KEY='test-key-that-must-not-reach-codex';process.env.POSE_LAB_USER_DIR=userDir;
  server=await startServer({root:directory,ports:[0],plugins:[assistantPlugin({codexImagesDir}),assetPlugin()]});
  const status=await (await fetch(server.origin+'/api/assistant/status?provider=codex')).json();
  assert.equal(status.ready,true);assert.equal(status.auth,'chatgpt');
  const ask=(endpoint,payload)=>fetch(server.origin+'/api/assistant'+endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Pose-Token':status.token},body:JSON.stringify({...payload,provider:'codex'})});
  const scene=await ask('',{message:'pose',context:{},history:[]});
  assert.equal(scene.status,200);assert.deepEqual((await scene.json()).actions,[]);
  const image='data:image/jpeg;base64,dGVzdA==',reference='data:image/png;base64,cmVmZXJlbmNl';
  const illustrated=await ask('',{message:'REFERENCE_TEST',context:{},history:[],image,reference});
  assert.equal(illustrated.status,200);assert.deepEqual((await illustrated.json()).actions,[]);
  const invalid=await ask('',{message:'pose',context:{},history:[],reference:'data:image/svg+xml;base64,dGVzdA=='});
  assert.equal(invalid.status,400);assert.match((await invalid.json()).error,/иллюстрация/);
  const review=await ask('',{message:'REFERENCE_TEST',context:{},history:[],image,reference,review:{candidate:{},actions:[{type:'preset'}]}});
  assert.equal(review.status,200);assert.equal((await review.json()).decision,'approve');
  const references=Array.from({length:8},(_,i)=>'data:image/png;base64,'+Buffer.from('ref-'+(i+1)).toString('base64'));
  for(const review of [undefined,{candidate:{},actions:[{type:'preset'}]}]){
   const result=await ask('',{message:'EIGHT_IMAGE_TEST',context:{},history:[],image,references,review});
   assert.equal(result.status,200);assert.equal((await result.json()).decision,review?'approve':undefined);
  }
  const overflow=await ask('',{message:'pose',context:{},history:[],references:[...references,reference]});
  assert.equal(overflow.status,400);assert.match((await overflow.json()).error,/до 8/);
  const broken=await ask('',{message:'pose',context:{},history:[],references:[references[0],null]});
  assert.equal(broken.status,400);assert.match((await broken.json()).error,/неверный формат/);
  const payload={context:{},image,references},options={prompt:'test',schemaData:{}};
  const bridge=bridgeRequest(payload,options).messages[1].content;
  const claude=claudeRequest(payload,options).messages[0].content;
  assert.deepEqual(bridge.slice(0,-1).map(part=>part.image_url.url),[image,...references]);
  assert.deepEqual(claude.slice(0,-1).map(part=>`data:${part.source.media_type};base64,${part.source.data}`),[image,...references]);
  for(const parts of [bridge,claude]){
   const instruction=parts.at(-1).text;
   assert.match(instruction,/Attachment 1: current scene views/);
   assert.match(instruction,/Attachment 2: uploaded illustration/);
   assert.match(instruction,/Attachment 9: uploaded illustration, reference 8/);
   assert.doesNotMatch(instruction,/base64/);
  }
  const generated=await ask('/image',{description:'Иллюстрация замка'});
  assert.equal(generated.status,400);assert.match((await generated.json()).error,/в тестовой среде/);
  const completed=await ask('/image',{description:'GENERATION_OK'});
  const saved=await completed.json();
  assert.equal(completed.status,200,saved.error);
  assert.equal(saved.image,'data:image/png;base64,'+png);
  assert.match(saved.saved.name,/^ref-generation-ok-.*\.png$/);
  const bytes=await readFile(path.join(userDir,'references',saved.saved.name));
  assert.equal(bytes.toString('base64'),png);
  const original=await fetch(server.origin+saved.saved.url);
  assert.equal(original.headers.get('content-type'),'image/png');
  assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes);
  const creature=await ask('/ragdoll',{description:'',references});
  assert.equal(creature.status,200);assert.equal((await creature.json()).nodes.length,2);
  const room=await ask('/ragdoll',{description:'Добавь интерьер детской комнаты с соот ассетами'});
  assert.equal(room.status,400);assert.match((await room.json()).error,/Помощнике сцены/);
  const limit=await ask('/ragdoll',{description:'LIMIT_TEST'});
  assert.equal(limit.status,400);assert.match((await limit.json()).error,/лимит Codex/i);
 }finally{
  await server?.close();
  if(old.bin===undefined)delete process.env.POSE_CODEX_BIN;else process.env.POSE_CODEX_BIN=old.bin;
  if(old.key===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old.key;
  if(old.user===undefined)delete process.env.POSE_LAB_USER_DIR;else process.env.POSE_LAB_USER_DIR=old.user;
  if(path.dirname(path.resolve(directory))===path.resolve(tmpdir()))await rm(directory,{recursive:true,force:true});
 }
});

test('explicit scenery requests can be redirected without mistaking a creature description for a room',()=>{
 assert.equal(isSceneLayoutRequest('Добавь интерьер детской комнаты с соот ассетами'),true);
 assert.equal(isSceneLayoutRequest('Создай блочную детскую комнату по фото'),true);
 assert.equal(isSceneLayoutRequest('Создай кракена с длинными щупальцами'),false);
 assert.equal(isSceneLayoutRequest('Добавь сценические крылья'),false);
 assert.equal(isSceneLayoutRequest('Сделай монстра из мебели'),false);
});

test('explicit reference generation does not trigger when the user asks to use an existing image',()=>{
 assert.equal(wantsReferenceImage('Создай сцену замка и для этого сгенерируй изображения'),true);
 assert.equal(wantsReferenceImage('Создай блочную сцену по приложенной иллюстрации'),false);
 assert.equal(wantsReferenceImage('Не сгенерируй картинку, используй мою'),false);
});

test('the assistant uses the bridge image job and retrieves the result',async()=>{
 const id='a'.repeat(32),image='data:image/png;base64,'+png,requests=[];
 const local=createServer(async(req,res)=>{
  let text='';for await(const chunk of req)text+=chunk;
  const body=text?JSON.parse(text):null;
  requests.push([req.method,req.url,body]);
  const routes={
   '/v1/models':{data:[]},
   '/v1/agent/sessions':{id},
   '/v1/agent/jobs':{id},
   ['/v1/agent/jobs/'+id]:{status:'completed',images:[{id}]},
   ['/v1/agent/images/'+id]:{mime:'image/png',data:image.split(',')[1]}
  };
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(routes[req.url]??{}));
 });
 await new Promise(resolve=>local.listen(0,'127.0.0.1',resolve));
 const original=process.env.POSE_BRIDGE_URL,originalUserDir=process.env.POSE_LAB_USER_DIR;
 const directory=await mkdtemp(path.join(tmpdir(),'pose-assistant-images-'));
 let server;
 try{
  process.env.POSE_BRIDGE_URL='http://127.0.0.1:'+local.address().port+'/v1';
  process.env.POSE_LAB_USER_DIR=directory;
  server=await startServer({root:directory,ports:[0],plugins:[assistantPlugin(),assetPlugin()]});
  const status=await (await fetch(server.origin+'/api/assistant/status?provider=bridge')).json();
  const response=await fetch(server.origin+'/api/assistant/image',{method:'POST',headers:{'Content-Type':'application/json','X-Pose-Token':status.token},
   body:JSON.stringify({provider:'bridge',description:'Замок с двумя персонажами',references:[image,image]})});
  const result=await response.json();
  assert.equal(response.status,200,result.error);assert.equal(result.image,image);
  assert.equal((await readFile(path.join(directory,'references',result.saved.name))).toString('base64'),png);
  const job=requests.find(([,url])=>url==='/v1/agent/jobs')[2];
  assert.deepEqual(job,{session_id:id,task:'Замок с двумя персонажами',kind:'generate_images',image_count:1,images:[image,image]});
 }finally{
  await server?.close();await new Promise(resolve=>local.close(resolve));
  if(path.dirname(path.resolve(directory))===path.resolve(tmpdir()))await rm(directory,{recursive:true,force:true});
  if(original===undefined)delete process.env.POSE_BRIDGE_URL;else process.env.POSE_BRIDGE_URL=original;
  if(originalUserDir===undefined)delete process.env.POSE_LAB_USER_DIR;else process.env.POSE_LAB_USER_DIR=originalUserDir;
 }
});
