import * as THREE from 'three';
import {TrackballControls} from 'three/addons/controls/TrackballControls.js';
import {FINGER_NAMES,handPreset} from './hands.js';
import {jointAngles,setJointPose} from './scene-commands.js';
import {createPartVisual,disposeVisual} from './models.js';
export class HandEditor{
 constructor({rig,view,record,persist,changed,prepare}){
  Object.assign(this,{rig,view,record,persist,changed,prepare});this.side='handL';this.finger=1;this.editing=false;
  this.panel=document.getElementById('hand-editor');document.getElementById('open-hands').onclick=()=>{this.panel.hidden=false;this.refresh();this.resize();};document.getElementById('close-hands').onclick=()=>{this.finishFingerDrag();this.panel.hidden=true;this.editing=false;};
  document.getElementById('hand-side').onchange=e=>{this.finishFingerDrag();this.side=e.target.value;this.refresh();};document.getElementById('hand-finger').onchange=e=>{this.finishFingerDrag();this.finger=Number(e.target.value);this.refresh();this.highlight();};
  for(const el of this.panel.querySelectorAll('input[type=range]')){el.addEventListener('pointerdown',()=>this.begin());el.addEventListener('input',()=>{this.begin();if(el.dataset.wrist){const angles=[...this.panel.querySelectorAll('[data-wrist]')].map(x=>Number(x.value));this.rig.restore(setJointPose(this.rig.snapshot(),this.side,angles,this.rig.defs));}else{const p=structuredClone(this.view.handPoses[this.side]),f=p.fingers[this.finger];if(el.id==='finger-spread')f.spread=Number(el.value);else if(el.id==='finger-curl')f.curl=[Number(el.value),Number(el.value),Number(el.value)*.75];else f.curl[Number(el.dataset.joint)]=Number(el.value);this.view.setHandPose(this.side,p);}this.changed();this.refresh();});el.addEventListener('change',()=>{this.editing=false;this.persist();});el.addEventListener('blur',()=>{this.editing=false;});}
  for(const b of this.panel.querySelectorAll('[data-hand-preset]'))b.onclick=()=>{this.prepare();this.record();this.view.setHandPose(this.side,handPreset(b.dataset.handPreset));this.persist();this.changed();this.refresh();};
  document.getElementById('mirror-hand').onclick=()=>{this.prepare();this.record();this.view.setHandPose(this.side==='handL'?'handR':'handL',this.view.handPoses[this.side]);this.persist();this.changed();};
  this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#25332e');this.scene.add(new THREE.HemisphereLight('#ffffff','#536359',2));const light=new THREE.DirectionalLight('white',3);light.position.set(1,2,3);this.scene.add(light);
  this.camera=new THREE.PerspectiveCamera(35,1,.001,10);this.camera.position.set(.065,-.025,.34);this.renderer=new THREE.WebGLRenderer({antialias:true});this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));document.getElementById('hand-preview').append(this.renderer.domElement);// Trackball: the hand can be turned to any side, also upside down, to reach the fingers.
  this.controls=new TrackballControls(this.camera,this.renderer.domElement);this.controls.target.set(0,-.022,0);this.controls._target0?.copy(this.controls.target);this.controls.rotateSpeed=3;this.controls.zoomSpeed=1.4;this.controls.dynamicDampingFactor=.25;this.controls.noPan=true;this.controls.minDistance=.16;this.controls.maxDistance=1;this.controls.update();new ResizeObserver(()=>this.resize()).observe(document.getElementById('hand-preview'));
  this.material=new THREE.MeshStandardMaterial({color:'#e0e6ce',roughness:.6});
  this.selectedMaterial=this.material.clone();this.selectedMaterial.color.set('#d6f68a');
  this.controls.mouseButtons={LEFT:THREE.MOUSE.ROTATE,MIDDLE:THREE.MOUSE.DOLLY,RIGHT:THREE.MOUSE.ROTATE};
  this.tipGeometry=new THREE.SphereGeometry(.0038,16,12);
  this.tipMaterial=new THREE.MeshBasicMaterial({color:'#e3f7bb',depthTest:false});
  this.activeTipMaterial=new THREE.MeshBasicMaterial({color:'#ffe09b',depthTest:false});
  this.handles=Array.from({length:5},(_,fingerIndex)=>{const dot=new THREE.Mesh(this.tipGeometry,this.tipMaterial);dot.userData={fingerIndex,fingerTip:true};dot.renderOrder=10;this.scene.add(dot);return dot;});
  this.bindFingerDragging();
  const header=this.panel.querySelector('.floating-title');header.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;const r=this.panel.getBoundingClientRect();this.move={x:e.clientX-r.x,y:e.clientY-r.y};header.setPointerCapture(e.pointerId);});header.addEventListener('pointermove',e=>{if(!this.move)return;this.panel.style.left=Math.max(0,Math.min(innerWidth-this.panel.offsetWidth,e.clientX-this.move.x))+'px';this.panel.style.top=Math.max(0,Math.min(innerHeight-60,e.clientY-this.move.y))+'px';this.panel.style.right='auto';});header.addEventListener('pointerup',()=>this.move=null);header.addEventListener('pointercancel',()=>this.move=null);
 }
 screenPoint(world){const p=world.clone().project(this.camera),r=this.renderer.domElement.getBoundingClientRect();return new THREE.Vector2(r.left+(p.x+1)*r.width/2,r.top+(1-p.y)*r.height/2);}
 pickFinger(x,y){
  if(!this.model)return null;
  this.scene.updateMatrixWorld(true);this.camera.updateMatrixWorld();
  const pointer=new THREE.Vector2(x,y);
  // Screen-sized targets keep the fingertips usable on small previews and touchscreens.
  const handle=this.handles.map(dot=>({dot,distance:pointer.distanceTo(this.screenPoint(dot.position))})).filter(h=>h.distance<11).sort((a,b)=>a.distance-b.distance)[0];
  if(handle)return {finger:handle.dot.userData.fingerIndex,joint:null};
  const rect=this.renderer.domElement.getBoundingClientRect(),ray=new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2),this.camera);
  const hit=ray.intersectObject(this.model,true)[0];
  if(hit?.object.userData.fingerIndex!==undefined)return {finger:hit.object.userData.fingerIndex,joint:hit.object.userData.jointIndex};
  return null;
 }
 bendAxis(finger){
  const root=this.fingerRoots[finger];
  const base=this.screenPoint(root.localToWorld(new THREE.Vector3()));
  const straightTip=this.screenPoint(root.localToWorld(new THREE.Vector3(0,-.07,0)));
  const axis=base.sub(straightTip);
  return axis.length()<5?new THREE.Vector2(0,-1):axis.normalize();
 }
 bindFingerDragging(){
  const canvas=this.renderer.domElement;
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('pointerdown',e=>{
   if(e.button!==0||this.fingerDrag)return;
   const hit=this.pickFinger(e.clientX,e.clientY);if(!hit)return;
   e.preventDefault();e.stopImmediatePropagation();
   this.finger=hit.finger;this.refresh();this.highlight();
   this.fingerDrag={...hit,pointerId:e.pointerId,last:new THREE.Vector2(e.clientX,e.clientY),axis:this.bendAxis(hit.finger),side:this.side,actor:this.view.activeActor,started:false};
   this.controls.enabled=false;canvas.style.cursor='grabbing';canvas.setPointerCapture(e.pointerId);
  },true);
  canvas.addEventListener('pointermove',e=>{
   const drag=this.fingerDrag;
   if(!drag){canvas.style.cursor=this.pickFinger(e.clientX,e.clientY)?'grab':'';return;}
   if(drag.pointerId!==e.pointerId)return;
   e.preventDefault();e.stopImmediatePropagation();
   if(drag.actor!==this.view.activeActor){this.finishFingerDrag();return;}
   const next=new THREE.Vector2(e.clientX,e.clientY),delta=next.clone().sub(drag.last).dot(drag.axis);
   if(!drag.started&&Math.abs(delta)<2)return;
   if(!drag.started){this.begin();drag.started=true;}
   drag.last.copy(next);
   const pose=structuredClone(this.view.handPoses[drag.side]),finger=pose.fingers[drag.finger];
   const degrees=delta*1.25;
   finger.curl=finger.curl.map((angle,j)=>drag.joint===null?THREE.MathUtils.clamp(angle+degrees*[.85,1,.75][j],-15,110):j===drag.joint?THREE.MathUtils.clamp(angle+degrees,-15,110):angle);
   this.view.setHandPose(drag.side,pose);this.changed();this.refresh();
  },true);
  const finish=e=>{if(this.fingerDrag?.pointerId!==e.pointerId)return;e.stopImmediatePropagation();this.finishFingerDrag();};
  canvas.addEventListener('pointerup',finish,true);canvas.addEventListener('pointercancel',finish,true);canvas.addEventListener('lostpointercapture',finish,true);
  window.addEventListener('blur',()=>this.finishFingerDrag());
  this.panel.addEventListener('keydown',e=>{if(e.key==='Escape'&&this.fingerDrag){e.stopPropagation();this.finishFingerDrag();}});
 }
 finishFingerDrag(){
  const drag=this.fingerDrag;if(!drag)return;
  this.fingerDrag=null;this.editing=false;this.controls.enabled=true;
  const canvas=this.renderer.domElement;canvas.style.cursor='';
  if(canvas.hasPointerCapture(drag.pointerId))canvas.releasePointerCapture(drag.pointerId);
  if(drag.started)this.persist();
 }
 highlight(){
  this.model?.traverse(o=>{if(o.isMesh)o.material=o.userData.fingerIndex===this.finger?this.selectedMaterial:this.material;});
  this.handles?.forEach((dot,i)=>{dot.material=i===this.finger?this.activeTipMaterial:this.tipMaterial;});
 }
 begin(){if(!this.editing){this.prepare();this.record();this.editing=true;}}
 refresh(){document.getElementById('hand-finger').value=this.finger;document.getElementById('finger-name').textContent=FINGER_NAMES[this.finger];const f=this.view.handPoses[this.side].fingers[this.finger];for(const el of this.panel.querySelectorAll('[data-joint]'))el.value=f.curl[Number(el.dataset.joint)];document.getElementById('finger-curl').value=f.curl[0];document.getElementById('finger-spread').value=f.spread;const angles=jointAngles(this.rig.snapshot(),this.side,this.rig.defs);for(const el of this.panel.querySelectorAll('[data-wrist]'))el.value=angles[Number(el.dataset.wrist)];for(const el of this.panel.querySelectorAll('input[type=range]'))el.parentElement.querySelector('output').textContent=Math.round(Number(el.value))+'°';}
 resize(){const c=document.getElementById('hand-preview');if(!c.clientWidth)return;this.renderer.setSize(c.clientWidth,c.clientHeight);this.camera.aspect=c.clientWidth/c.clientHeight;this.camera.updateProjectionMatrix();this.controls.handleResize();}
 render(){
  if(this.panel.hidden){this.finishFingerDrag();return;}
  if(this.fingerDrag&&this.fingerDrag.actor!==this.view.activeActor)this.finishFingerDrag();
  const signature=JSON.stringify([this.view.activeActor,this.side,this.view.variant,this.view.handPoses[this.side]]);
  if(signature!==this.signature){
   this.signature=signature;if(this.model){this.scene.remove(this.model);disposeVisual(this.model);}
   this.model=createPartVisual(this.rig.parts.get(this.side).def,this.view.variant,this.material,this.view.handPoses[this.side]);this.model.scale.set(1,1,1);this.scene.add(this.model);
   this.fingerRoots=[];this.model.updateMatrixWorld(true);
   this.model.traverse(o=>{if(o.userData.fingerRoot)this.fingerRoots[o.userData.fingerIndex]=o;if(o.userData.fingerTip)o.getWorldPosition(this.handles[o.userData.fingerIndex].position);});
   this.highlight();this.refresh();
  }
  this.controls.update();this.renderer.render(this.scene,this.camera);
 }
}
