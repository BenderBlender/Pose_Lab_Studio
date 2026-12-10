// «Тело» panel and the floating assistant: clicks, sliders, heights, screenshots.
// Usage: node tests/body-review.mjs <port> <outDir>
import {chromium} from '@playwright/test';
const [port='5173',out='artifacts']=process.argv.slice(2);
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const page=await browser.newPage({viewport:{width:2560,height:1440}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);
await page.evaluate(()=>localStorage.clear());await page.reload({waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);await page.waitForTimeout(700);
const log=(...a)=>console.log(...a);
const figure=()=>page.evaluate(()=>{const s=poseStudio,r=s.rig,top=Math.max(...[...r.parts.values()].map(p=>p.body.translation().y+p.def.size[1])),feet=Math.min(...['footL','footR'].map(id=>r.parts.get(id).body.translation().y));return {body:s.project.actors.get(s.project.activeId).config.body,top:+top.toFixed(3),pelvis:+r.parts.get('pelvis').body.translation().y.toFixed(3),feet:+feet.toFixed(3),joint:r.maxJointError()};});
await page.evaluate(()=>{const s=poseStudio;s.view.controls.target.set(0,.95,0);s.view.camera.position.set(1.2,1.3,3.9);s.view.controls.update();s.view.invalidate();});
await page.screenshot({path:out+'/ui-body-default.png'});
log('default summary:',await page.textContent('#body-summary'),'| fab:',await page.isVisible('#open-assistant'));
await page.click('#body-section [data-type="female"]');await page.waitForTimeout(500);let f=await figure();log('woman:',f.body.type,f.body.height,'top',f.top,'pelvis',f.pelvis,'joint',f.joint.toExponential(1));
await page.screenshot({path:out+'/ui-body-woman.png'});
await page.click('#body-section [data-type="child"]');await page.waitForTimeout(500);
const setRange=async(sel,v)=>{await page.focus(sel);await page.evaluate(([sel,v])=>{const i=document.querySelector(sel);i.dispatchEvent(new PointerEvent('pointerdown'));i.value=v;i.dispatchEvent(new Event('input'));i.dispatchEvent(new Event('change'));},[sel,v]);await page.waitForTimeout(400);};
for(const age of [2,6,12]){await setRange('#body-age',age);f=await figure();log(`child ${age}:`,await page.textContent('#body-summary'),'height',f.body.height,'top',f.top,'pelvis',f.pelvis,'feet',f.feet);if(age===2)await page.screenshot({path:out+'/ui-body-child2.png'});}
await page.click('#body-section [data-sex="female"]');await page.waitForTimeout(400);log('girl 12:',await page.textContent('#body-summary'));
await page.click('#body-section [data-type="male"]');await page.waitForTimeout(400);
await page.evaluate(()=>{document.querySelector('.body-more').open=true;});
await page.click('#body-section [data-build="athletic"]');await page.waitForTimeout(400);
await setRange('#body-legs',1.15);await setRange('#body-height',1.95);f=await figure();log('athletic man 195, long legs:',JSON.stringify(f.body),'top',f.top);
await page.screenshot({path:out+'/ui-body-man-tuned.png'});
// Undo goes back step by step; the pose is kept through body changes.
await page.keyboard.press('Control+z');await page.waitForTimeout(400);log('after undo:',(await figure()).body.height);
// A pose survives a body change.
await page.evaluate(()=>poseStudio.rig.setPreset('reach'));const knee=()=>page.evaluate(()=>{const r=poseStudio.rig,q=id=>r.parts.get(id).body.rotation(),a=q('thighR'),b=q('shinR');return +(a.x*b.x+a.y*b.y+a.z*b.z+a.w*b.w).toFixed(4);});const k0=await knee();
await page.click('#body-section [data-type="female"]');await page.waitForTimeout(500);log('pose kept through body change:',k0,'->',await knee());
// Floating assistant: open, drag by the title, close.
await page.click('#open-assistant');await page.waitForTimeout(300);
const t=await page.evaluate(()=>{const r=document.querySelector('#assistant-panel .floating-title').getBoundingClientRect();return {x:r.x+60,y:r.y+r.height/2};});
await page.mouse.move(t.x,t.y);await page.mouse.down();await page.mouse.move(t.x-700,t.y+300,{steps:12});await page.mouse.up();
log('assistant moved to',await page.evaluate(()=>{const r=document.getElementById('assistant-panel').getBoundingClientRect();return [Math.round(r.x),Math.round(r.y)];}));
await page.screenshot({path:out+'/ui-assistant-floating.png'});
log('name follows the body:',await page.inputValue('#character-name'));
await page.click('#close-assistant');await page.setViewportSize({width:1366,height:768});await page.waitForTimeout(500);await page.evaluate(()=>document.getElementById('body-section').scrollIntoView({block:'start'}));await page.waitForTimeout(300);await page.screenshot({path:out+'/ui-body-1366.png'});
await page.click('#body-section [data-type="child"]');await page.waitForTimeout(300);await setRange('#body-age',2);await page.screenshot({path:out+'/ui-body-1366-toddler.png'});
log('errors:',errors.length?errors.join(' | '):'none');
await browser.close();
