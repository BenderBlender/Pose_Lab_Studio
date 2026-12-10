// Frame-cost probe with eight characters. Usage: node tests/perf-browser.mjs [port]
import {chromium} from '@playwright/test';
const port=process.argv[2]??'5173';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const page=await browser.newPage({viewport:{width:1600,height:900}});
await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);
await page.evaluate(()=>{const p=poseStudio.project;for(const profile of ['adult','woman','octopus','spider','child','tall','custom'])if(p.actors.size<8)p.addActor(profile);});
const sample=async label=>{
 await page.waitForTimeout(600);
 const result=await page.evaluate(async()=>{const r=poseStudio.view.renderer.info.render;let renders=0;const original=poseStudio.view.renderer.render.bind(poseStudio.view.renderer);poseStudio.view.renderer.render=(...a)=>{renders++;return original(...a);};const start=performance.now();await new Promise(res=>setTimeout(res,2200));poseStudio.view.renderer.render=original;return {detail:document.getElementById('performance-detail').textContent,fps:document.getElementById('fps').textContent,rendersPerSecond:Math.round(renders/((performance.now()-start)/1000)),calls:r.calls,triangles:r.triangles};});
 console.log(label.padEnd(12),JSON.stringify(result));
};
await sample('idle');
await page.evaluate(()=>poseStudio.setMode('physics'));await sample('physics');
await page.evaluate(()=>poseStudio.setMode('pose'));await sample('idle again');
await browser.close();
