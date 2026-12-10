// Checks the packed desktop app (release/win-unpacked): it starts, serves the
// page and the /api routes, physics and WebGL run, a drag follows the mouse,
// the scene survives a restart, a second launch only focuses the first one.
// A separate data folder keeps a tester's scenes untouched.
// Usage: node tests/desktop-review.mjs <dataDir> <outDir> [exe]
import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {readFile,rm} from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

const [dataDir,out='artifacts',exe=path.resolve('release/win-unpacked/POSE LAB.exe')]=process.argv.slice(2);
if(!dataDir)throw new Error('Usage: node tests/desktop-review.mjs <dataDir> <outDir> [exe]');
const CDP=9339,env={...process.env,POSE_LAB_DATA_DIR:dataDir};
const log=(...a)=>console.log(...a),wait=ms=>new Promise(r=>setTimeout(r,ms));
const failures=[];const check=(ok,label,detail='')=>{log(ok?'  ok ':'  FAIL',label,detail);if(!ok)failures.push(label);};
const get=(url,headers={})=>new Promise((resolve,reject)=>{const u=new URL(url);http.get({host:u.hostname,port:u.port,path:u.pathname+u.search,headers},res=>{let body='';res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,type:res.headers['content-type'],body}));}).on('error',reject);});

async function launch(){
 const child=spawn(exe,[`--remote-debugging-port=${CDP}`],{env,stdio:'ignore'});
 for(let i=0;i<60;i++){try{await get(`http://127.0.0.1:${CDP}/json/version`);break;}catch{await wait(500);}}
 const browser=await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`);
 let page;for(let i=0;i<60&&!page;i++){page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith('http://127.0.0.1:'));if(!page)await wait(500);}
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.waitForFunction(()=>!!window.poseStudio?.rig,null,{timeout:60000});await page.waitForTimeout(1200);
 return {child,browser,page,errors};
}
async function quit({child,browser,page}){
 const exited=new Promise(r=>child.once('exit',r));await page.evaluate(()=>window.close()).catch(()=>{});
 const done=await Promise.race([exited.then(()=>true),wait(8000).then(()=>false)]);await browser.close().catch(()=>{});
 if(!done)child.kill();return done;
}

await rm(dataDir,{recursive:true,force:true});
log('first launch');
let app=await launch(),{page}=app;
const origin=await page.evaluate(()=>location.origin);check(origin==='http://127.0.0.1:5273','page origin',origin);
const gl=await page.evaluate(()=>{const r=poseStudio.view.renderer,g=r.getContext(),ext=g.getExtension('WEBGL_debug_renderer_info');return {webgl2:r.capabilities.isWebGL2,gpu:ext?g.getParameter(ext.UNMASKED_RENDERER_WEBGL):'?'};});
check(gl.webgl2,'WebGL 2',gl.gpu);
const catalog=await page.evaluate(async()=>{const c=await (await fetch('/library/catalog.json')).json();const item=c.items.find(i=>i.kind==='character');const r=await fetch(item.url);return {packs:c.packs.map(p=>p.id),items:c.items.length,file:r.status,type:r.headers.get('content-type')};});
check(!catalog.packs.includes('monsters')&&catalog.items>0,'library without the QAL pack',catalog.packs.join(', ')+` · ${catalog.items} models`);
check(catalog.file===200&&/gltf/.test(catalog.type),'library model served',`${catalog.file} ${catalog.type}`);
const api=await page.evaluate(async()=>{const j=async u=>(await fetch(u)).json();const [codex,claude,unimate,user,prompt]=await Promise.all([j('/api/assistant/status?provider=codex'),j('/api/assistant/status?provider=claude'),j('/api/unimate/status'),j('/api/assets/user'),j('/api/assistant/prompt?kind=scene')]);return {codex:codex.message,claude:claude.message,unimate:unimate.message,user:user.items?.length,prompt:typeof prompt.instruction};});
log('  codex:',api.codex);log('  claude:',api.claude);log('  unimate:',api.unimate);
check(!/START_STUDIO/.test(api.codex+api.claude),'assistant hints talk about the app');
check(/\.env\.local/.test(api.claude)&&api.claude.includes(dataDir),'Claude key file in the data folder');
check(api.user===0&&api.prompt==='string','model import and manual assistant routes');
const clip=await page.evaluate(async()=>(await navigator.permissions.query({name:'clipboard-write'})).state).catch(e=>e.message);check(clip==='granted','clipboard for «Вручную»',clip);
const rebinding=await get(origin+'/',{Host:'evil.example:5273'});check(rebinding.status===403,'foreign Host refused',rebinding.status);
const traversal=await get(origin+'/..%2f..%2fpackage.json');check(traversal.status===404,'no files outside the page',traversal.status);
const missing=await get(origin+'/library/monsters/x.gltf');check(missing.status===404,'monster files absent',missing.status);
// A drag to the left moves the hand to the left on screen.
await page.keyboard.press('Digit1');
const screen=id=>page.evaluate(id=>{const s=poseStudio,p=s.rig.parts.get(id).body.translation(),v=s.view.camera.position.clone().set(p.x,p.y,p.z).project(s.view.camera),r=s.view.renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x+1)/2*r.width,y:r.top+(1-v.y)/2*r.height};},id);
// The first launch on a machine compiles shaders and settles the figure: wait until the hand rests.
let a=await screen('handR');for(let i=0;i<20;i++){await page.waitForTimeout(250);const n=await screen('handR');if(Math.hypot(n.x-a.x,n.y-a.y)<.5){a=n;break;}a=n;}
await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(a.x-160,a.y-40,{steps:16});await page.waitForTimeout(400);const b=await screen('handR');await page.mouse.up();
check(b.x<a.x-60,'drag follows the mouse',`hand ${Math.round(a.x)} → ${Math.round(b.x)} px`);
// Body change, then a restart: the autosave is in the app's own storage.
await page.click('#body-section [data-type="female"]').catch(()=>page.evaluate(()=>{document.querySelector('[data-tab-target="figure"],[data-tab="figure"]')?.click();}).then(()=>page.click('#body-section [data-type="female"]')));
await page.waitForTimeout(900);
await page.screenshot({path:path.join(out,'desktop-app.png')});
const firstErrors=[...app.errors];
const second=spawn(exe,[],{env,stdio:'ignore'});const secondExit=await Promise.race([new Promise(r=>second.once('exit',code=>r(code))),wait(10000).then(()=>'running')]);
check(secondExit===0,'second launch hands over to the first window',secondExit);if(secondExit==='running')second.kill();
check(await quit(app),'window closes the app');
log('second launch');
app=await launch();({page}=app);
const restored=await page.evaluate(()=>{const s=poseStudio;return s.project.actors.get(s.project.activeId).config.body?.type;});
check(restored==='female','scene survives a restart',restored);
// «Живое тело» (beta 2): the blast tool, «Невесомость», the physics settings, a real blast.
const living=await page.evaluate(()=>({tool:!!document.querySelector('[data-tool="explode"]'),nbp:!!poseStudio.rig.presets.nbp,soft:document.getElementById('soft-limits')?.checked,limp:!!document.getElementById('go-limp'),settings:[poseStudio.rig.softLimits,poseStudio.rig.tone,poseStudio.rig.balance,poseStudio.rig.brace]}));
check(living.tool&&living.nbp&&living.soft&&living.limp,'«Живое тело» is in the app',JSON.stringify(living));
await page.click('[data-mode="physics"]');await page.waitForTimeout(300);
const blast=await page.evaluate(async()=>{const r=poseStudio.rig,p=()=>({...r.parts.get('pelvis').body.translation()}),a=p(),hit=r.explode({x:a.x,y:1,z:a.z+.9},8,2.2);await new Promise(res=>setTimeout(res,600));const b=p();return {hit,moved:Math.hypot(b.x-a.x,b.z-a.z)};});
check(blast.hit>15&&blast.moved>.3,'a blast throws the figure',`${blast.hit} parts, ${blast.moved.toFixed(2)} m`);
await page.screenshot({path:path.join(out,'desktop-app-blast.png')});
await quit(app);
const errors=[...firstErrors,...app.errors];check(!errors.length,'no page errors',errors.join(' | '));
const logText=await readFile(path.join(dataDir,'logs','pose-lab.log'),'utf8').catch(()=>'');
log('log file:\n'+logText.split('\n').filter(Boolean).map(l=>'    '+l.slice(0,220)).join('\n'));
log(failures.length?`\n${failures.length} FAILED: ${failures.join('; ')}`:'\nall checks passed');
process.exit(failures.length?1:0);
