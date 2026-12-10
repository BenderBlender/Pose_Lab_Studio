// Layout and tool-mode review. Usage: node tests/ui-review.mjs [port] [outDir]
// Headless Chrome keeps requestAnimationFrame running, so each shot shows the
// state set up right before it.
import {chromium} from '@playwright/test';
import {mkdirSync} from 'node:fs';
const port=process.argv[2]??'5173',out=process.argv[3]??new URL('../artifacts/',import.meta.url).pathname.replace(/^\/(\w:)/,'$1');
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const page=await browser.newPage({viewport:{width:2560,height:1440},deviceScaleFactor:1});
await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);
await page.evaluate(()=>localStorage.clear());await page.reload({waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);
const shot=async(name,fn)=>{await page.evaluate(fn);await page.waitForTimeout(500);await page.screenshot({path:`${out}/ui-${name}.png`});};
await shot('default',()=>{});
await shot('limit-mode',()=>{const s=poseStudio;s.setTool('limit');s.select('upperArmL');s.view.controls.target.set(-.15,1.38,0);s.view.camera.position.set(-1.3,1.6,1.25);s.view.controls.update();s.view.invalidate();});
await shot('limit-knee',()=>{const s=poseStudio;s.rig.setPreset('seated');s.select('shinR');s.view.controls.target.set(.1,.45,.2);s.view.camera.position.set(1.2,.9,1.3);s.view.controls.update();s.view.invalidate();});
await shot('shape-mode',()=>{const s=poseStudio;s.rig.setPreset('neutral');s.setTool('shape');s.select('chest');s.view.controls.target.set(0,1.3,0);s.view.camera.position.set(1.1,1.6,1.6);s.view.controls.update();s.view.invalidate();});
await shot('shape-edited',()=>{const s=poseStudio;s.project.setPartOverride(s.project.activeId,'chest',{shape:{scale:[1.4,1,1.3],offset:[0,.02,.02]}});s.rigEditor.refresh(true);document.getElementById('collision-debug').checked=true;document.getElementById('collision-debug').dispatchEvent(new Event('change'));});
await shot('attach-tool',()=>{const s=poseStudio;document.getElementById('collision-debug').checked=false;document.getElementById('collision-debug').dispatchEvent(new Event('change'));s.setTool('attach');s.select('handR');s.view.frame();});
await shot('constructor',()=>{const s=poseStudio;s.setTool('drag');s.select(null);s.ragdollBuilder.toggle(true);s.ragdollBuilder.run('gizmo');});
await shot('skin-and-sculpt',async()=>{const s=poseStudio,p=s.project;const b=await import('/src/ragdoll-builder.js');s.ragdollBuilder.toggle(false);const a=p.addActor('custom',{ragdoll:b.templateSpec('goblin')});const snap=a.rig.snapshot();const dx=1.2-snap.parts[0].p[0];for(const part of snap.parts)part.p[0]+=dx;a.rig.restore(snap);p.setSculpt(a.id,[{part:'chest',p:[0,.02,.06],r:.05,k:1},{part:'head',p:[0,.03,.08],r:.03,k:-1}]);s.setTool('sculpt');document.getElementById('inspector-tab-figure').click();s.view.controls.target.set(.6,.7,0);s.view.camera.position.set(1.2,1.2,2.6);s.view.controls.update();s.view.invalidate();});
await shot('physics-tab',()=>{const s=poseStudio;s.ragdollBuilder.toggle(false);document.getElementById('inspector-tab-physics').click();s.setMode('physics');});
await browser.close();console.log('→',out);
