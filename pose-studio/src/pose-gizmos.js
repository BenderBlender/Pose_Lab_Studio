import * as THREE from 'three';
import {attachPart,attachParts} from './staging-data.js';

// Posing gizmos modelled on Ragdoll Dynamics (app.ragdolldynamics.com, left
// toolbar). «Тянуть» and «Сдвинуть» run through the studio's drag spring in
// main.js; everything with its own gesture lives here:
//  · clicks — «Булавка» (Pin), «Заморозить» (Mask), «Вернуть» (Restore);
//  · press and pull outwards — «Уронить» (Drop), «Сгладить» (Smooth);
//  · pull an arrow and release — «Толчок» (Force);
//  · drag from one part to another — «Привязать» (Attach);
//  · drag on the limb itself — «Повернуть» swings it around its joint;
//  · drag towards the ground — «Свет» (Light) turns the sun;
//  · press anywhere and pull — «Взрыв» (living-body.js): every figure in
//    reach is thrown away from the point, the scene switches to physics.
export const GESTURE_TOOLS=new Set(['rotate','pin','attach','drop','smooth','mask','force','restore','light','explode']);
const REACH=240,COLORS={drop:'#e9a23b',smooth:'#7fd0ff',force:'#ff7a5c',attach:'#d6f68a',light:'#ffe28a',explode:'#ff5a36'};
// «Взрыв»: drag 0…REACH px sets the radius (m) and the kick at the centre (m/s).
export const blastOf=k=>({radius:1+2*k,power:3+8*k});
const planeAt=(view,point)=>new THREE.Plane().setFromNormalAndCoplanarPoint(view.camera.getWorldDirection(new THREE.Vector3()),point);

export class PoseGizmos{
 constructor({project,placement,record,persist,toast,changed,physics=()=>true}){
  Object.assign(this,{project,placement,record,persist,toast,changed,physics});const view=this.view=project.view;
  this.line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),new THREE.LineBasicMaterial({color:'#e9a23b',depthTest:false,transparent:true}));
  this.ring=new THREE.Mesh(new THREE.RingGeometry(.9,1,48),new THREE.MeshBasicMaterial({color:'#e9a23b',depthTest:false,transparent:true,opacity:.75,side:THREE.DoubleSide}));
  this.head=new THREE.Mesh(new THREE.ConeGeometry(.03,.09,16),new THREE.MeshBasicMaterial({color:'#e9a23b',depthTest:false}));
  for(const o of [this.line,this.ring,this.head]){o.visible=false;o.renderOrder=7;o.frustumCulled=false;o.userData.editorOverlay=true;view.scene.add(o);}
  const canvas=view.renderer.domElement;
  canvas.addEventListener('pointermove',e=>this.move(e));
  for(const name of ['pointerup','pointercancel'])canvas.addEventListener(name,e=>this.up(e));
  window.addEventListener('blur',()=>this.cancel());
 }
 get rig(){return this.project.rig;}
 handles(tool){return GESTURE_TOOLS.has(tool);}
 label(id){return this.rig.parts.get(id)?.def.label??id;}
 // `hit` is the picked body part; Light also starts on empty space (hit null).
 down(e,tool,hit){
  const rig=this.rig,id=hit?.object.userData.id,view=this.view;
  if(tool!=='attach')this.pending=null;
  if(tool==='light'){this.record();this.begin(e,{type:'light'});this.move(e);return true;}
  if(tool==='explode'){const point=hit?.point.clone()??this.blastPoint(view.pick(e.clientX,e.clientY).ray);if(!point)return false;this.begin(e,{type:'explode',point});this.blast(point,0);return true;}
  if(!id)return false;
  if(tool==='mask'){this.record();const on=rig.togglePin(id);this.done(on?`${this.label(id)}: заморожена — не двигается и не вращается`:`${this.label(id)}: разморожена`);return true;}
  if(tool==='pin'){this.record();const on=rig.setAnchor(id);this.done(on?`Булавка: ${this.label(id)} держится в этой точке, но может вращаться`:'Булавка снята');return true;}
  if(tool==='restore'){this.record();rig.restorePart(id);this.done(`${this.label(id)}${rig.children(id).length?' и всё ниже':''} — в исходной позе`);return true;}
  if(tool==='drop'||tool==='smooth'){this.record();rig.beginEffect(tool,id);this.begin(e,{type:tool,id,point:hit.point.clone()});this.show(tool,hit.point,0);return true;}
  if(tool==='force'){this.begin(e,{type:'force',id,point:hit.point.clone(),plane:planeAt(view,hit.point)});return true;}
  if(tool==='rotate'){const pivot=rig.pivotOf(id);this.begin(e,{type:'swing',id,pivot,from:hit.point.clone().sub(pivot),plane:planeAt(view,hit.point),started:false});return true;}
  if(tool==='attach'){
   const source=this.pending,actorId=this.project.activeId;
   // Second click on another part completes a click-click attachment.
   if(source&&(source.actorId!==actorId||source.id!==id)){this.pending=null;this.attach(source,{actorId,id});return true;}
   this.pending={actorId,id};this.begin(e,{type:'attach',actorId,id,point:hit.point.clone(),plane:planeAt(view,hit.point)});return true;
  }
  return false;
 }
 begin(e,gesture){
  this.gesture={...gesture,pointerId:e.pointerId,x:e.clientX,y:e.clientY};this.view.controls.enabled=false;this.view.gizmo.enabled=false;
  try{this.view.renderer.domElement.setPointerCapture(e.pointerId);}catch{}
 }
 planePoint(e,plane){return this.view.pick(e.clientX,e.clientY).ray.intersectPlane(plane,new THREE.Vector3());}
 move(e){
  const g=this.gesture;if(!g||g.pointerId!==e.pointerId)return;const rig=this.rig,distance=Math.hypot(e.clientX-g.x,e.clientY-g.y);
  if(g.type==='drop'||g.type==='smooth'){const k=Math.min(1,distance/REACH);rig.setEffectStrength(k);this.show(g.type,g.point,k);}
  else if(g.type==='explode')this.blast(g.point,Math.min(1,distance/REACH));
  else if(g.type==='force'||g.type==='attach'){const end=this.planePoint(e,g.plane);if(end)this.arrow(g.type,g.point,end,g.type==='force');}
  else if(g.type==='swing'){
   if(!g.started){if(distance<4)return;this.record();rig.beginRotate(g.id);g.started=true;}
   const end=this.planePoint(e,g.plane);if(!end)return;const to=end.sub(g.pivot);if(to.lengthSq()<1e-6)return;
   rig.updateRotate(new THREE.Quaternion().setFromUnitVectors(g.from.clone().normalize(),to.normalize()));
  }
  else if(g.type==='turn'){
   if(!g.started){if(distance<4)return;this.record();rig.beginRotate(g.root);g.started=true;}
   const dx=e.clientX-g.x,dy=e.clientY-g.y,axis=g.up.clone().multiplyScalar(dx).addScaledVector(g.right,dy);if(axis.lengthSq()<1e-9)return;
   rig.updateRotate(new THREE.Quaternion().setFromAxisAngle(axis.normalize(),Math.hypot(dx,dy)*.01));
  }
  else if(g.type==='light'){
   // Drag from the figure towards the ground: the shadow of a point 1.6 m up
   // ends under the cursor, so a long drag means a low sun.
   const ground=this.view.pick(e.clientX,e.clientY).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),new THREE.Vector3());if(!ground)return;
   const centre=new THREE.Vector3().copy(rig.parts.get(rig.defs[0].id).body.translation()).setY(0),offset=ground.sub(centre);
   if(offset.length()<.05)return;this.view.setSun?.(new THREE.Vector3(-offset.x,1.6,-offset.z).normalize());
  }
  this.view.invalidate?.();
 }
 up(e){
  const g=this.gesture;if(!g||g.pointerId!==e.pointerId)return;this.gesture=null;this.release();this.hide();
  try{this.view.renderer.domElement.releasePointerCapture(e.pointerId);}catch{}
  const rig=this.rig,distance=Math.hypot(e.clientX-g.x,e.clientY-g.y);
  if(g.type==='drop'||g.type==='smooth'){rig.endEffect();this.done(distance<8?(g.type==='drop'?'Уронить: нажми и тяни от части — чем дальше, тем сильнее':'Сгладить: нажми и тяни от части — чем дальше, тем сильнее'):null);}
  else if(g.type==='force'){
   const end=this.planePoint(e,g.plane);if(!end||distance<8){this.toast('Толчок: потяни стрелку от части тела и отпусти');return;}
   const direction=end.sub(g.point),speed=Math.min(1,distance/(REACH*1.4))*12;this.record();rig.applyForce(g.id,g.point,direction.normalize().multiplyScalar(speed));this.done(null);
  }
  else if(g.type==='swing'||g.type==='turn'){if(g.started){rig.endRotate();this.done(null);}}
  else if(g.type==='attach'){
   if(distance<8){this.toast(`${this.label(g.id)}: теперь нажми на другую часть тела или на предмет`);this.changed();return;}
   this.pending=null;const {hit}=this.placement.hit(e),entity=this.placement.entity(hit);
   if(entity?.startsWith('actor-')&&hit.object.userData.id)this.attach(g,{actorId:entity,id:hit.object.userData.id});
   else if(entity?.startsWith('prop-'))this.attach(g,{propId:entity});
   else this.toast('Отпусти на другой части тела или на предмете');
  }
  else if(g.type==='light')this.done(null);
  else if(g.type==='explode'){
   const k=Math.min(1,distance/REACH),{radius,power}=blastOf(k);this.record();if(!this.physics()){this.toast('Взрыв работает в постановке и физике');return;}
   let hit=0;for(const a of this.project.actors.values())hit+=a.rig.explode(g.point,power,radius)?1:0;
   this.done(hit?`Взрыв · ${radius.toFixed(1)} м · Ctrl + Z вернёт позу`:'Взрыв никого не задел — нажми ближе к фигуре или тяни дальше');
  }
  this.view.invalidate?.();
 }
 // Camera orbit comes back unless the free flight (V) owns the camera.
 release(){this.view.controls.enabled=!this.view.navigation?.enabled;this.view.gizmo.enabled=true;}
 cancel(){const g=this.gesture;if(!g)return;this.gesture=null;this.hide();this.release();if(g.type==='drop'||g.type==='smooth')this.rig.endEffect();if((g.type==='swing'||g.type==='turn')&&g.started)this.rig.endRotate();}
 // Shift + «Повернуть»: the whole figure turns around its pelvis like a
 // trackball and keeps its pose. Horizontal drag turns it around the screen's
 // vertical, vertical drag tips it towards or away from the camera.
 turn(e){const rig=this.rig,camera=this.view.camera;this.begin(e,{type:'turn',root:rig.defs[0].id,started:false,up:new THREE.Vector3(0,1,0).applyQuaternion(camera.quaternion),right:new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion)});return true;}
 attach(source,target){
  try{this.record();
   if(target.propId)attachPart(this.project,source.actorId,source.id,target.propId,true);
   else attachParts(this.project,source.actorId,source.id,target.actorId,target.id,true);
   const name=target.propId?'предмету':this.project.actors.get(target.actorId)?.rig.parts.get(target.id)?.def.label.toLowerCase();
   this.done(`${this.project.actors.get(source.actorId)?.rig.parts.get(source.id)?.def.label} привязана к: ${name}`);
  }catch(error){this.toast(error.message);}
 }
 done(message){this.changed();this.persist();if(message)this.toast(message);this.view.invalidate?.();}
 show(type,point,k){const r=this.ring;r.material.color.set(COLORS[type]);r.position.copy(point);r.quaternion.copy(this.view.camera.quaternion);r.scale.setScalar(.04+k*.22);r.visible=true;this.view.invalidate?.();}
 arrow(type,from,to,head){
  this.line.material.color.set(COLORS[type]);this.line.geometry.setFromPoints([from,to]);this.line.visible=true;
  this.head.visible=head;if(head){this.head.material.color.set(COLORS[type]);this.head.position.copy(to);this.head.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),to.clone().sub(from).normalize());}
 }
 // A press beside a figure: the point of the ray closest to some figure's
 // chest, unless the floor under the cursor is nearer to the figures.
 blastPoint(ray){
  const chests=[...this.project.actors.values()].map(a=>a.rig.parts.get('chest')??a.rig.parts.get(a.rig.defs[0].id)).map(p=>new THREE.Vector3().copy(p.body.translation()));
  const near=point=>Math.min(...chests.map(c=>c.distanceTo(point)));let best=ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),new THREE.Vector3());
  for(const c of chests){const p=ray.closestPointToPoint(c,new THREE.Vector3());if(!best||near(p)<near(best))best=p;}
  return best;
 }
 blast(point,k){const r=this.ring;r.material.color.set(COLORS.explode);r.position.copy(point);r.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,0),-Math.PI/2);r.scale.setScalar(blastOf(k).radius);r.visible=true;this.view.invalidate?.();}
 hide(){this.line.visible=this.ring.visible=this.head.visible=false;}
}
