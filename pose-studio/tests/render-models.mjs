import {chromium} from '@playwright/test';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const page=await browser.newPage({viewport:{width:1400,height:1000}});
await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'});await page.waitForFunction(()=>!!window.poseStudio);
await page.evaluate(async()=>{
 const THREE=await import('/node_modules/three/build/three.module.js');
 const {createPartVisual,showJoint}=await import('/src/models.js');
 const {PARTS}=await import('/src/rig.js');
 const {rig,view}=poseStudio;rig.setPreset('neutral');rig.frozen=true;view.sync();
 view.meshes.forEach(m=>m.group.visible=false);view.jointMeshes.forEach(j=>j.ball.visible=false);view.grid.visible=false;
 for(const [variant,offset]of [['block',-.65],['anatomical',.65]]){
  for(const d of PARTS){const material=new THREE.MeshStandardMaterial({color:'#d9d9d1',roughness:.57,metalness:0});const group=createPartVisual(d,variant,material);group.position.copy(rig.parts.get(d.id).body.translation()).add(new THREE.Vector3(offset,0,0));group.quaternion.copy(rig.parts.get(d.id).body.rotation());view.scene.add(group);}
  for(const joint of view.jointMeshes){if(!showJoint(joint.link.b.def))continue;const ball=joint.ball.clone();ball.position.copy(joint.ball.position).add(new THREE.Vector3(offset,0,0));ball.visible=true;view.scene.add(ball);}
 }
 view.camera.position.set(1.5,1.8,5.1);view.controls.target.set(0,1.05,0);view.controls.update();
 document.querySelector('main').style.gridTemplateColumns='1fr';document.querySelector('aside').hidden=true;
 document.querySelector('.scene-label').innerHTML='<span class="eyebrow">POSE / LAB — ДВА ВИДА ОДНОГО СКЕЛЕТА</span><h1>Обрубовка +<br>плавный манекен</h1>';
 document.querySelector('.bottom-hint').textContent='Одна поза · одинаковые суставы · переключение без потери постановки';
 document.querySelector('.tools').hidden=true;document.querySelector('.viewport-top').hidden=true;document.querySelector('.axis-label').hidden=true;
 });
await page.waitForTimeout(250);await page.locator('#viewport').screenshot({path:'artifacts/mannequin-comparison.png'});await browser.close();
