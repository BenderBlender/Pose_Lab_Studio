// Mouse-driven check of the Ragdoll-style posing tools. Usage: node tests/tools-review.mjs <port> <outDir>
import {chromium} from '@playwright/test';
const [port,out]=process.argv.slice(2);
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const page=await browser.newPage({viewport:{width:2560,height:1440}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);
await page.evaluate(()=>localStorage.clear());await page.reload({waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);await page.waitForTimeout(700);
await page.evaluate(()=>{const s=poseStudio;s.rig.setPreset('neutral');s.view.controls.target.set(0,1,0);s.view.camera.position.set(0,1.35,3.6);s.view.controls.update();s.view.invalidate();});await page.waitForTimeout(300);
const scr=id=>page.evaluate(id=>{const s=poseStudio,p=s.rig.parts.get(id),v=new s.view.camera.position.constructor().copy(p.body.translation()),c=v.clone().project(s.view.camera),r=s.view.renderer.domElement.getBoundingClientRect();return {x:r.left+(c.x+1)/2*r.width,y:r.top+(1-c.y)/2*r.height,w:[v.x,v.y,v.z]};},id);
const state=()=>page.evaluate(()=>({toast:document.querySelector('.toast,#toast')?.textContent??''}));
const gesture=async(from,dx,dy,steps=14)=>{await page.mouse.move(from.x,from.y);await page.mouse.down();for(let i=1;i<=steps;i++){await page.mouse.move(from.x+dx*i/steps,from.y+dy*i/steps);await page.waitForTimeout(30);}};
const key=async k=>{await page.mouse.move(1200,200);await page.keyboard.press(k);await page.waitForTimeout(150);};
const log=(...a)=>console.log(...a);
await page.screenshot({path:out+'/ui-tools-rail.png'});
// 3 · Move: the hand keeps its orientation, the chest stays
await key('Digit3');let a=await scr('handL');const q0=await page.evaluate(()=>[...Object.values(poseStudio.rig.parts.get('handL').body.rotation())]);const chest0=(await scr('chest')).w;
await gesture(a,120,-200);await page.waitForTimeout(400);await page.screenshot({path:out+'/ui-tool-move.png'});await page.mouse.up();await page.waitForTimeout(400);
const q1=await page.evaluate(()=>[...Object.values(poseStudio.rig.parts.get('handL').body.rotation())]);const dot=Math.abs(q0.reduce((s,v,i)=>s+v*q1[i],0));
log('move: hand moved',(await scr('handL')).w.map((v,i)=>(v-a.w[i]).toFixed(2)).join(','),'orientation change deg',(2*Math.acos(Math.min(1,dot))*57.3).toFixed(1),'chest moved',Math.hypot(...(await scr('chest')).w.map((v,i)=>v-chest0[i])).toFixed(3));
// 0 · Restore the arm
await key('Digit0');a=await scr('upperArmL');await page.mouse.click(a.x,a.y);await page.waitForTimeout(400);log('restore:',(await state()).toast);
// 2 · Rotate by dragging the forearm itself
await key('Digit2');a=await scr('forearmR');const h0=(await scr('handR')).w;await gesture(a,40,-160);await page.waitForTimeout(200);await page.mouse.up();await page.waitForTimeout(400);log('rotate swing: hand moved',Math.hypot(...(await scr('handR')).w.map((v,i)=>v-h0[i])).toFixed(2));
// 6 · Drop the raised right arm
await key('Digit6');a=await scr('forearmR');const y0=(await scr('handR')).w[1];await gesture(a,220,0);await page.waitForTimeout(700);await page.screenshot({path:out+'/ui-tool-drop.png'});await page.mouse.up();await page.waitForTimeout(400);log('drop: hand y',y0.toFixed(2),'->',(await scr('handR')).w[1].toFixed(2));
// 7 · Smooth the right arm back
await key('Digit7');a=await scr('upperArmR');await gesture(a,240,0);await page.waitForTimeout(900);await page.mouse.up();await page.waitForTimeout(400);log('smooth: hand y',(await scr('handR')).w[1].toFixed(2));
// 4 · Pin, 8 · Mask
await key('Digit4');a=await scr('handL');await page.mouse.click(a.x,a.y);await page.waitForTimeout(300);log('pin:',(await state()).toast,await page.evaluate(()=>!!poseStudio.rig.parts.get('handL').anchor));
await key('Digit8');a=await scr('footR');await page.mouse.click(a.x,a.y);await page.waitForTimeout(300);log('mask:',(await state()).toast,await page.evaluate(()=>poseStudio.rig.parts.get('footR').pinned));
// Ghost on, pull the chest with 1 · Тянуть
await page.click('[data-rt="ghost"]');await key('Digit1');a=await scr('chest');await gesture(a,-160,40);await page.waitForTimeout(500);await page.mouse.up();await page.waitForTimeout(500);await page.screenshot({path:out+'/ui-ghost-pin-mask.png'});log('ghost:',await page.evaluate(()=>poseStudio.ragdollTools.ghost.group.visible),'parts',await page.evaluate(()=>poseStudio.ragdollTools.ghost.group.children.length));
// 9 · Force
await key('Digit9');const p0=(await scr('pelvis')).w;a=await scr('head');await gesture(a,180,0);await page.waitForTimeout(150);await page.screenshot({path:out+'/ui-tool-force.png'});await page.mouse.up();await page.waitForTimeout(1500);log('force: pelvis x',p0[0].toFixed(2),'->',(await scr('pelvis')).w[0].toFixed(2));
// 5 · Attach: drag from the right hand to the head
await page.evaluate(()=>{const r=poseStudio.rig;r.clearPins();r.setPreset('neutral');poseStudio.view.invalidate();});await page.waitForTimeout(300);
await key('Digit5');a=await scr('handR');const head=await scr('head');await gesture(a,head.x-a.x,head.y-a.y,18);await page.waitForTimeout(150);await page.mouse.up();await page.waitForTimeout(400);log('attach:',(await state()).toast,'attachments',await page.evaluate(()=>JSON.stringify(poseStudio.project.attachments.map(x=>[x.partId,x.targetPartId??x.propId]))));
// Light: drag from under the figure to the left
await page.click('[data-tool="light"]');const pel=await scr('pelvis');const before=await page.evaluate(()=>poseStudio.view.sunDirection());await gesture({x:pel.x,y:pel.y+250},-500,60);await page.mouse.up();await page.waitForTimeout(400);log('light:',before.join(','),'->',(await page.evaluate(()=>poseStudio.view.sunDirection())).join(','));
await page.screenshot({path:out+'/ui-tool-light.png'});
// Pivot cycle and pose slots
await page.click('[data-rt="pivot"]');log('pivot:',await page.evaluate(()=>poseStudio.rig.dragPivot),await page.textContent('[data-rt="pivot"] .pivot-label'));
await page.click('#pose-slots button:nth-child(1)');await page.waitForTimeout(200);log('slot1:',await page.getAttribute('#pose-slots button:nth-child(1)','class'),(await state()).toast);
await page.evaluate(()=>poseStudio.rig.setPreset('seated'));const seated=await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().y.toFixed(2));await page.click('#pose-slots button:nth-child(1)');await page.waitForTimeout(300);log('slot apply: pelvis y seated',seated,'->',await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().y.toFixed(2)));
await page.keyboard.down('Control');await page.click('#pose-slots button:nth-child(1)');await page.keyboard.up('Control');log('slot erase:',JSON.stringify(await page.getAttribute('#pose-slots button:nth-child(1)','class')));
await page.setViewportSize({width:1366,height:768});await page.waitForTimeout(500);await page.screenshot({path:out+'/ui-tools-1366.png'});
log('errors:',errors.length?errors.join(' | '):'none');
await browser.close();
