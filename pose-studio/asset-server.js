import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {BLOCKS,validBlockSize,validBlockColor} from './src/blocks.js';

// Local asset bridge: the Blender add-on and the page upload self-contained GLB
// files into public/library/user. Loopback only; browsers must be same-origin,
// and the custom X-Pose-Lab header forces a CORS preflight that is never granted.
const here=path.dirname(fileURLToPath(import.meta.url));
export const USER_DIR=process.env.POSE_LAB_USER_DIR??path.join(here,'public','library','user');
const CATALOG=path.join(USER_DIR,'catalog.json'),MAX_BYTES=150*1024*1024;
const CYRILLIC={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'};
export function slug(name){const latin=[...String(name).toLowerCase()].map(c=>CYRILLIC[c]??c).join('').normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48);return (latin.length>=2?latin:'asset')+'-'+createHash('sha1').update(String(name)).digest('hex').slice(0,8);}
const referenceDirectory=()=>path.join(process.env.POSE_LAB_USER_DIR??USER_DIR,'references');
const referenceTypes={png:'image/png',jpg:'image/jpeg',webp:'image/webp'};
export function referenceImageExtension(bytes){
 if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpg';
 if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'webp';
 return null;
}
export async function saveGeneratedReference(image,description){
 const base64=image?.match(/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/)?.[1];
 const bytes=base64?Buffer.from(base64,'base64'):null;
 const extension=bytes&&referenceImageExtension(bytes);
 if(!extension||bytes.length>20*1024*1024)throw Error('Сгенерированная иллюстрация повреждена или больше 20 МБ.');
 const name='ref-'+slug(description.trim().slice(0,64)||'Иллюстрация')+'-'+randomBytes(6).toString('hex')+'.'+extension;
 const folder=referenceDirectory();
 await mkdir(folder,{recursive:true});
 await writeFile(path.join(folder,name),bytes,{flag:'wx'});
 return {name,url:'/api/assets/references/'+name};
}
// A GLB must carry every buffer and image inside the file.
export function inspectGlb(bytes){
 if(bytes.length<20||bytes.readUInt32LE(0)!==0x46546C67)throw new Error('Нужен файл glTF Binary (.glb). В Blender: Файл → Экспорт → glTF 2.0, формат «glTF Binary».');
 if(bytes.readUInt32LE(4)!==2)throw new Error('Поддерживается glTF 2.0');
 if(bytes.readUInt32LE(8)!==bytes.length)throw new Error('Файл GLB повреждён или обрезан');
 const length=bytes.readUInt32LE(12);if(bytes.readUInt32LE(16)!==0x4E4F534A||20+length>bytes.length)throw new Error('В GLB нет описания сцены');
 const json=JSON.parse(bytes.subarray(20,20+length).toString('utf8'));
 for(const item of [...(json.buffers??[]),...(json.images??[])])if(item.uri&&!item.uri.startsWith('data:'))throw new Error('Модель ссылается на внешний файл '+item.uri+'. Экспортируй «glTF Binary» со встроенными текстурами.');
 if(!json.meshes?.length)throw new Error('В файле нет мешей');
 return {meshes:json.meshes.length,skins:json.skins?.length??0,animations:(json.animations??[]).map(a=>a.name??'Animation')};
}
async function readCatalog(){try{const data=JSON.parse(await readFile(CATALOG,'utf8'));return Array.isArray(data.items)?data:{items:[]};}catch{return {items:[]};}}
async function writeCatalog(data){await mkdir(USER_DIR,{recursive:true});const temp=CATALOG+'.tmp';await writeFile(temp,JSON.stringify({format:'pose-lab-user-assets',version:1,...data,items:data.items},null,1));await rename(temp,CATALOG);}
function header(req,name){const value=req.headers[name];if(typeof value!=='string')return '';try{return decodeURIComponent(value);}catch{return value;}}
function allowed(req){
 const host=req.headers.host??'',origin=req.headers.origin;
 return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)&&(!origin||origin===`http://${host}`)&&req.headers['sec-fetch-site']!=='cross-site'&&req.headers['x-pose-lab']==='1';
}
// Imports and generated blocks share one catalog.
let catalogWrite=Promise.resolve();
function updateCatalog(write){
 const next=catalogWrite.then(write);
 catalogWrite=next.catch(()=>{});
 return next;
}
export function importAsset(input){return updateCatalog(()=>importGlb(input));}
async function importGlb({bytes,name,kind,collision,dimensions}){
 const info=inspectGlb(bytes);name=String(name||'Модель из Blender').trim().slice(0,80)||'Модель из Blender';
 if(!['prop','character'].includes(kind))kind='prop';if(!['mesh','box'].includes(collision))collision='mesh';
 if(kind==='character'&&!info.skins)throw new Error('У персонажа нет скелета (armature). Экспортируй с включённым Skinning.');
 const dims=String(dimensions??'').split(',').map(Number),valid=dims.length===3&&dims.every(v=>Number.isFinite(v)&&v>0&&v<200);
 const id='user-'+slug(name),file=id+'.glb';await mkdir(USER_DIR,{recursive:true});await writeFile(path.join(USER_DIR,file),bytes);
 const catalog=await readCatalog(),entry={id,name,kind,url:'/api/assets/file/'+encodeURIComponent(file)+'?v='+Date.now().toString(36),collision,source:'blender',animations:info.animations,...(valid?{dimensions:dims,defaultHeight:dims[1]}:{}),updated:new Date().toISOString()};
 const index=catalog.items.findIndex(x=>x.id===id);if(index>=0)catalog.items[index]=entry;else catalog.items.push(entry);await writeCatalog(catalog);
 return {...entry,replaced:index>=0};
}
export function importBlocks(input){
 if(!Array.isArray(input)||!input.length||input.length>128)throw new Error('Нужно выбрать от 1 до 128 блоков');
 const blocks=input.map(item=>{
  if(!item||typeof item.block!=='string'||!Object.hasOwn(BLOCKS,item.block)||!validBlockSize(item.size)||item.color!==undefined&&!validBlockColor(item.color)||typeof item.name!=='string'||item.name.length>80)
   throw new Error('Некорректный блочный ассет');
  return {format:'pose-lab-block',version:1,block:item.block,size:[...item.size],...(item.color?{color:item.color.toLowerCase()}:{}),name:item.name.trim()||BLOCKS[item.block].name};
 });
 return updateCatalog(async()=>{
  const catalog=await readCatalog(),index=new Map(catalog.items.map(item=>[item.id,item]));
  await mkdir(USER_DIR,{recursive:true});
  const result=[];
  for(const spec of blocks){
   const signature=createHash('sha256').update(JSON.stringify(spec)).digest('hex').slice(0,16);
   const id='user-block-'+slug(spec.name)+'-'+signature,file=id+'.pose-block.json';
   const entry=index.get(id)??{
    id,name:spec.name,kind:'block',block:spec.block,category:BLOCKS[spec.block].category,
    dimensions:spec.size,defaultSize:spec.size,defaultHeight:spec.size[1],...(spec.color?{color:spec.color}:{}),
    url:'/api/assets/file/'+file,source:'pose-lab',updated:new Date().toISOString()
   };
   await writeFile(path.join(USER_DIR,file),JSON.stringify(spec,null,2),{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});
   index.set(id,entry);result.push(entry);
  }
  catalog.items=[...index.values()];await writeCatalog(catalog);
  return result;
 });
}
export function removeAsset(id){
 return updateCatalog(async()=>{
  if(!/^user-[a-z0-9-]+$/.test(id))throw new Error('Модель не найдена');
  const catalog=await readCatalog(),entry=catalog.items.find(x=>x.id===id);if(!entry)throw new Error('Модель не найдена');
  catalog.items=catalog.items.filter(x=>x.id!==id);await writeCatalog(catalog);
  await rm(path.join(USER_DIR,id+(entry.kind==='block'?'.pose-block.json':'.glb')),{force:true});
  return entry;
 });
}
export function assetPlugin(){
 const attach=server=>{server.middlewares.use(async(req,res,next)=>{
  if(!req.url?.startsWith('/api/assets'))return next();
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json; charset=utf-8');
  const send=(code,data)=>{res.statusCode=code;res.end(JSON.stringify(data));};
  if(req.url==='/api/assets/status'&&req.method==='GET'){send(200,{ok:true,app:'POSE / LAB',version:1});return;}
  // Read-only routes for the page: the user catalog and the GLB files, served
  // from disk on every request (new imports need no server restart).
  if(req.method==='GET'&&req.url.startsWith('/api/assets/references/')){
   const host=req.headers.host??'',origin=req.headers.origin;
   if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)||(origin&&origin!==`http://${host}`)||req.headers['sec-fetch-site']==='cross-site'){
    send(403,{error:'Только локально'});return;
   }
   const filename=req.url.slice('/api/assets/references/'.length);
   const extension=filename.match(/^ref-[a-z0-9-]+\.(png|jpg|webp)$/)?.[1];
   if(!extension){send(404,{error:'Нет иллюстрации'});return;}
   try{
    const bytes=await readFile(path.join(referenceDirectory(),filename));
    res.setHeader('Content-Type',referenceTypes[extension]);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.end(bytes);
   }catch{send(404,{error:'Нет иллюстрации'});}
   return;
  }
  if(req.method==='GET'&&(req.url==='/api/assets/user'||req.url.startsWith('/api/assets/file/'))){
   const host=req.headers.host??'';if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)||req.headers['sec-fetch-site']==='cross-site'){send(403,{error:'Только локально'});return;}
   if(req.url==='/api/assets/user'){send(200,await readCatalog());return;}
   const name=decodeURIComponent(req.url.slice('/api/assets/file/'.length).split('?')[0]);if(!/^user-[a-z0-9-]+\.(?:glb|pose-block\.json)$/.test(name)){send(404,{error:'Нет файла'});return;}
   try{const bytes=await readFile(path.join(USER_DIR,name));res.setHeader('Content-Type',name.endsWith('.glb')?'model/gltf-binary':'application/json; charset=utf-8');res.end(bytes);}catch{send(404,{error:'Нет файла'});}return;
  }
  if(!allowed(req)){send(403,{error:'Запрос отклонён: только локальные запросы студии и аддона Blender'});return;}
  try{
   if(req.url==='/api/assets/blocks'&&req.method==='POST'){
    let body='',size=0;
    for await(const chunk of req){size+=chunk.length;if(size>128*1024)throw new Error('Слишком большой список блоков');body+=chunk;}
    const items=await importBlocks(JSON.parse(body));
    server.ws?.send({type:'custom',event:'pose-lab:assets',data:{}});
    send(200,{items});return;
   }
   if(req.url==='/api/assets/import'&&req.method==='POST'){
    const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>MAX_BYTES)throw new Error('Файл больше 150 МБ');chunks.push(chunk);}
    const entry=await importAsset({bytes:Buffer.concat(chunks),name:header(req,'x-asset-name'),kind:header(req,'x-asset-kind'),collision:header(req,'x-asset-collision'),dimensions:header(req,'x-asset-dimensions')});
    server.ws?.send({type:'custom',event:'pose-lab:assets',data:{id:entry.id}});send(200,entry);return;
   }
   if(req.url.startsWith('/api/assets/user/')&&req.method==='DELETE'){const entry=await removeAsset(decodeURIComponent(req.url.slice('/api/assets/user/'.length)));server.ws?.send({type:'custom',event:'pose-lab:assets',data:{id:entry.id,removed:true}});send(200,{removed:entry.id});return;}
   send(404,{error:'Неизвестный запрос'});
  }catch(error){if(!res.headersSent)send(400,{error:error.message});}
 });};
 return {name:'pose-lab-assets',configureServer:attach,configurePreviewServer:attach};
}
