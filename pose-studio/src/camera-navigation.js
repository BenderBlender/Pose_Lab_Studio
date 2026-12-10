import {Euler,Quaternion,Vector3} from 'three';
// Text fields keep their keys; a focused checkbox or button must not swallow WASD.
const editable=e=>e.target?.closest?.('input:not([type=checkbox]):not([type=radio]):not([type=button]),textarea,select,[contenteditable="true"],[role="menu"]');
export class CameraNavigation{
 constructor(view,{prepare,persist,changed}){
  Object.assign(this,{view,prepare,persist,changed});this.enabled=false;this.keys=new Set();this.speed=2;this.look=null;this.euler=new Euler(0,0,0,'YXZ');this.spatial=false;try{this.spatial=localStorage.getItem('pose-lab-spatial-flight')==='true';}catch{}
  window.addEventListener('keydown',e=>{
   if(editable(e)||e.ctrlKey||e.metaKey||e.altKey)return;
   if(e.code==='KeyV'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)this.setEnabled(!this.enabled);return;}
   if(!this.enabled)return;
   if(e.code==='Escape'){e.preventDefault();e.stopImmediatePropagation();this.setEnabled(false);return;}
   if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','KeyQ','KeyE','ShiftLeft','ShiftRight'].includes(e.code)){e.preventDefault();e.stopImmediatePropagation();this.keys.add(e.code);}
  },true);
  window.addEventListener('keyup',e=>{this.keys.delete(e.code);if(this.enabled&&e.code.startsWith('Shift'))e.stopImmediatePropagation();},true);
  window.addEventListener('blur',()=>{this.keys.clear();this.look=null;});
  window.addEventListener('focusin',e=>{if(e.target!==view.renderer.domElement){this.keys.clear();this.look=null;}});
  const canvas=view.renderer.domElement;
  // In flight only the right button looks around; the left one still poses
  // figures and moves props. A click in the scene also takes the keyboard back
  // from a panel control.
  window.addEventListener('pointerdown',e=>{if(!this.enabled||e.target!==canvas)return;if(document.activeElement&&document.activeElement!==document.body)document.activeElement.blur?.();if(e.button===0)return;e.stopImmediatePropagation();e.preventDefault();if(e.button===2){this.look={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);}},true);
  window.addEventListener('pointermove',e=>{if(!this.enabled||this.look?.id!==e.pointerId)return;e.stopImmediatePropagation();this.euler.y-=(e.clientX-this.look.x)*.003;this.euler.x=Math.max(-Math.PI*.495,Math.min(Math.PI*.495,this.euler.x-(e.clientY-this.look.y)*.003));this.look.x=e.clientX;this.look.y=e.clientY;this.apply();},true);
  for(const event of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(event,e=>{if(this.look?.id!==e.pointerId)return;this.look=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);this.persist();},true);
  window.addEventListener('wheel',e=>{if(this.enabled&&e.target===canvas){e.preventDefault();e.stopImmediatePropagation();this.speed=Math.max(.1,Math.min(15,this.speed*Math.exp(-e.deltaY*.001)));this.changed();}},{capture:true,passive:false});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){this.keys.clear();this.look=null;}});
 }
 setEnabled(enabled){
  if(this.enabled===enabled)return;
  if(enabled){this.prepare();const q=this.view.camera.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),-(this.view.cameraRoll??0)*Math.PI/180));this.euler.setFromQuaternion(q,'YXZ');this.euler.z=0;}
  this.enabled=enabled;this.keys.clear();this.look=null;this.view.controls.enabled=!enabled;
  this.view.renderer.domElement.classList.toggle('flying',enabled);this.changed();this.persist();
 }
 apply(){const v=this.view;v.camera.quaternion.setFromEuler(this.euler);v.camera.rotateZ((v.cameraRoll??0)*Math.PI/180);v.controls.target.copy(v.camera.position).addScaledVector(v.camera.getWorldDirection(new Vector3()),3);}
 setSpatial(value){this.spatial=!!value;try{localStorage.setItem('pose-lab-spatial-flight',String(this.spatial));}catch{}this.changed();}
 update(dt){
  if(!this.enabled)return;
  const k=this.keys,fast=k.has('ShiftLeft')||k.has('ShiftRight'),speed=this.speed*(fast?3:1)*dt;
  const delta=new Vector3(Number(k.has('KeyD'))-Number(k.has('KeyA')),0,Number(k.has('KeyS'))-Number(k.has('KeyW')));
  if(delta.lengthSq()){delta.normalize();if(this.spatial)delta.applyQuaternion(this.view.camera.quaternion);else delta.applyAxisAngle(new Vector3(0,1,0),this.euler.y);delta.multiplyScalar(speed);}
  delta.y+=(Number(k.has('ArrowUp'))-Number(k.has('ArrowDown')))*speed;
  this.view.camera.position.add(delta).clampScalar(-90,90);
  const roll=(Number(k.has('KeyQ'))-Number(k.has('KeyE')))*45*dt;
  this.view.cameraRoll=((this.view.cameraRoll??0)+roll+540)%360-180;this.apply();
  if(roll)this.changed();
 }
}
