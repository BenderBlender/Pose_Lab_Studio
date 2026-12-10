// «Живое тело» in the browser: the physics tab, «Невесомость», hard vs soft
// limits side by side, a blast with the mouse (and Ctrl + Z), going limp.
// Usage: node tests/living-review.mjs <port> <outDir>
import {chromium} from '@playwright/test';
const [port='5183',out='artifacts']=process.argv.slice(2);
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const page=await browser.newPage({viewport:{width:2560,height:1440}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);
await page.evaluate(()=>localStorage.clear());await page.reload({waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);await page.waitForTimeout(800);
const log=(...a)=>console.log(...a),wait=ms=>page.waitForTimeout(ms);
const camera=(target,position)=>page.evaluate(([t,p])=>{const v=poseStudio.view;v.controls.target.set(...t);v.camera.position.set(...p);v.controls.update();v.invalidate();},[target,position]);
const tab=name=>page.evaluate(n=>{const b=[...document.querySelectorAll('[role=tab],.panel-tabs button,[data-tab]')].find(x=>x.textContent.trim()===n);b?.click();return !!b;},name);
// 1. «Невесомость» in the pose library, the physics tab with «Живое тело».
await page.click('.pose-card[data-preset="nbp"]');await wait(400);await camera([0,1,0],[2.6,1.4,3.2]);await wait(300);
log('preset card:',await page.textContent('.pose-card[data-preset="nbp"] span'),'| active preset joint err',await page.evaluate(()=>poseStudio.rig.maxJointError().toFixed(4)));
log('physics tab:',await tab('Физика'));await wait(300);
await page.evaluate(()=>document.querySelector('.living-heading')?.scrollIntoView({block:'center'}));await wait(200);
await page.screenshot({path:out+'/living-nbp-and-panel.png'});
log('panel:',await page.evaluate(()=>({soft:document.getElementById('soft-limits').checked,tone:document.getElementById('muscle-tone').value,balance:document.getElementById('balance').checked,brace:document.getElementById('brace').checked})));
// 2. Two figures side by side: hard limits (left) vs soft limits + tone (right), weightless.
await page.click('.pose-card[data-preset="reach"]');await wait(200);
await tab('Фигура');await wait(200);await page.selectOption('#character-profile','adult');await page.click('#character-add');await wait(500);
await page.evaluate(()=>{const p=poseStudio.project,[a,b]=[...p.actors.values()];
 const shift=(r,dx)=>{const s=r.snapshot();for(const x of s.parts)x.p[0]+=dx;r.restore(s);};
 b.rig.setPreset('reach');shift(a.rig,-.6);shift(b.rig,.6);
 Object.assign(a.rig,{softLimits:false,tone:0});Object.assign(b.rig,{softLimits:true,tone:.6});for(const x of [a,b])x.rig.gravity=0;});
await camera([0,1.1,0],[0,1.5,4.6]);
await page.click('[data-mode="physics"]');await wait(200);
await wait(4500);await page.screenshot({path:out+'/living-weightless-hard-vs-soft.png'});
log('weightless 4.5 s · mean distance to NBP (left hard / right soft+tone):',await page.evaluate(()=>[...poseStudio.project.actors.values()].map(x=>{const r=x.rig;return r.joints.reduce((sum,l)=>{const a=l.a.body.rotation(),b=l.b.body.rotation();const ia={x:-a.x,y:-a.y,z:-a.z,w:a.w};const m={w:ia.w*b.w-ia.x*b.x-ia.y*b.y-ia.z*b.z,x:ia.w*b.x+ia.x*b.w+ia.y*b.z-ia.z*b.y,y:ia.w*b.y-ia.x*b.z+ia.y*b.w+ia.z*b.x,z:ia.w*b.z+ia.x*b.y-ia.y*b.x+ia.z*b.w};const t=l.relaxed;const dot=Math.abs(m.x*t.x+m.y*t.y+m.z*t.z+m.w*t.w);return sum+2*Math.acos(Math.min(1,dot))*57.3;},0)/r.joints.length;}).map(v=>v.toFixed(1)+'°')));
// Same two under gravity: fall from standing.
await page.click('[data-mode="pose"]');await wait(200);
await page.evaluate(()=>{const [a,b]=[...poseStudio.project.actors.values()];const shift=(r,dx)=>{const s=r.snapshot();for(const x of s.parts)x.p[0]+=dx;r.restore(s);};for(const [x,dx] of [[a,-.6],[b,.6]]){x.rig.setPreset('neutral');shift(x.rig,dx);x.rig.gravity=9.81;}});
await page.click('[data-mode="physics"]');await wait(100);
await page.evaluate(()=>{for(const x of poseStudio.project.actors.values()){const c=x.rig.parts.get('chest').body;c.applyImpulse({x:0,y:0,z:-20},true);}});
await wait(3500);await camera([0,.3,0],[0,2.4,3.6]);await wait(300);await page.screenshot({path:out+'/living-fall-hard-vs-soft.png'});
// 3. A blast with the mouse; Ctrl + Z returns to posing.
await page.click('[data-mode="pose"]');await wait(200);
await page.evaluate(()=>{const p=poseStudio.project;const ids=[...p.actors.keys()];for(const id of ids.slice(1))p.removeActor?.(id);});
await page.evaluate(()=>{const a=[...poseStudio.project.actors.values()][0];a.rig.setPreset('contrapposto');Object.assign(a.rig,{softLimits:true,tone:.4});});await wait(200);
await camera([0,1,0],[3.2,1.6,3.2]);await wait(300);
const before=await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().z);
await page.click('[data-tool="explode"]');
const at=await page.evaluate(()=>{const v=poseStudio.view,c=v.renderer.domElement.getBoundingClientRect(),p=poseStudio.rig.parts.get('chest').body.translation(),s=v.camera.position.clone().set(p.x+.15,p.y-.2,p.z+.7).project(v.camera);return {x:c.left+(s.x+1)/2*c.width,y:c.top+(1-s.y)/2*c.height};});
await page.mouse.move(at.x,at.y);await page.mouse.down();await page.mouse.move(at.x+170,at.y+20,{steps:10});await wait(150);await page.screenshot({path:out+'/living-blast-ring.png'});await page.mouse.up();
await wait(170);await page.screenshot({path:out+'/living-blast-air.png'});await wait(3000);await page.screenshot({path:out+'/living-blast-landed.png'});
log('blast: mode',await page.textContent('#mode-label'),'| pelvis z',before.toFixed(2),'→',(await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().z)).toFixed(2));
await page.keyboard.press('Control+z');await wait(400);
log('after Ctrl+Z: mode',await page.textContent('#mode-label'),'| pelvis y',(await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().y)).toFixed(2));
// 4. Going limp: pose hold 100 %, physics, «Обмякнуть».
await page.evaluate(()=>{const s=document.getElementById('pose-hold');s.value=100;s.dispatchEvent(new Event('input'));s.dispatchEvent(new Event('change'));});
await page.click('[data-mode="physics"]');await wait(1200);
log('standing with hold 100 % + balance: pelvis',(await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().y)).toFixed(2));
await tab('Физика');await wait(200);await page.evaluate(()=>document.getElementById('go-limp').scrollIntoView({block:'center'}));log('limp note before:',await page.textContent('#go-limp-note'));await page.click('#go-limp');log('limp button:',await page.textContent('#go-limp'));
for(const [t,name] of [[700,'living-limp-1'],[900,'living-limp-2'],[2400,'living-limp-3']]){await wait(t);await page.screenshot({path:`${out}/${name}.png`});}
log('after limp: pelvis',(await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().y)).toFixed(2),'| button',await page.textContent('#go-limp'));
await page.click('[data-mode="pose"]');await wait(200);log('back to posing: limp button',await page.textContent('#go-limp'));
log('errors:',errors.length?errors.join(' | '):'none');
await browser.close();
