// Close-up rig review. Usage: node tests/rig-review.mjs [port] [outDir]
// Renders block and smooth mannequins in poses that exercise the v4 neck,
// shoulder girdle and toes, with and without collider outlines.
import {chromium} from '@playwright/test';
import {mkdirSync} from 'node:fs';
const port=process.argv[2]??'5173',out=process.argv[3]??new URL('../artifacts/',import.meta.url).pathname.replace(/^\/(\w:)/,'$1');
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const page=await browser.newPage({viewport:{width:1600,height:1000},deviceScaleFactor:1});
await page.goto(`http://127.0.0.1:${port}/`,{waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);
await page.evaluate(()=>{for(const s of ['header','footer','aside'])document.querySelector(s).hidden=true;document.querySelector('main').style.cssText='display:block;height:100vh';document.querySelector('#viewport').style.cssText='width:100vw;height:100vh';for(const c of ['.scene-label','.tools','.viewport-top','.axis-label','.bottom-hint','#selected-label','.annotation-tools'])for(const el of document.querySelectorAll(c))el.hidden=true;poseStudio.view.renderer.setPixelRatio(1);poseStudio.project.frameVisible=false;poseStudio.project.cameraFrame?.update();});
const shots=[
 ['kneel-three-quarter','kneel',[1.9,1.1,2.4],[0,.6,0],{}],
 ['neck-side','neutral',[2.1,1.6,0],[0,1.5,0],{neck:[[1,0,0],32],head:[[1,0,0],18]}],
 ['shrug-front','neutral',[0,1.5,2.1],[0,1.4,0],{clavicleL:[[0,0,1],-24],upperArmL:[[0,0,1],-95],clavicleR:[[0,0,1],10]}],
 ['tiptoe-side','neutral',[1.2,.3,.6],[0,.12,.05],{footL:[[1,0,0],38],toesL:[[1,0,0],-55]}],
];
for(const variant of ['block','anatomical'])for(const [name,preset,camera,target,rotations]of shots)for(const colliders of [false,true]){
 await page.evaluate(({variant,preset,camera,target,rotations,colliders})=>{
  const {rig,view,setMode}=poseStudio;setMode('pose');rig.setPreset(preset);view.setVariant(variant);
  for(const [id,[axis,deg]]of Object.entries(rotations)){const a=deg*Math.PI/180,q=view.handle.quaternion.clone().set(axis[0]*Math.sin(a/2),axis[1]*Math.sin(a/2),axis[2]*Math.sin(a/2),Math.cos(a/2));const start=q.clone().identity();rig.beginRotate(id);for(let i=1;i<=24;i++){rig.updateRotate(start.clone().slerp(q,i/24));rig.step();}rig.endRotate();}
  const debug=document.getElementById('collision-debug');if(debug.checked!==colliders){debug.checked=colliders;debug.dispatchEvent(new Event('change'));}
  view.controls.target.set(...target);view.camera.position.set(...camera);view.controls.update();view.sync();
 },{variant,preset,camera,target,rotations,colliders});
 await page.waitForTimeout(250);
 await page.screenshot({path:`${out}/rig-v4-${variant}-${name}${colliders?'-colliders':''}.png`});
}
const joint=await page.evaluate(()=>poseStudio.rig.maxJointError());
console.log('max joint error',joint.toFixed(6),'→',out);
await browser.close();
