import {Group,Mesh,MeshBasicMaterial,OctahedronGeometry,Plane,Quaternion,Vector3} from 'three';
import {Ragdoll,STEP} from './physics.js';
import {CollisionDebug} from './collision-debug.js';
import {updateRagdollSkin} from './ragdoll-skin.js';

const MOVE={orient:true,freeze:true};
const POINTER_MIN=new Vector3(-99,.025,-99),POINTER_MAX=new Vector3(99,50,99);

// The constructor shares the scene editor's pose solver in a private world.
export class CreaturePreview{
 constructor({definition,body,skin,scene,camera,render,showColliders,onSelect,selected}){
  Object.assign(this,{body,skin,camera,render,onSelect});
  this.rig=new Ragdoll(definition);
  this.rig.setMode('pose');
  this.startPose=this.rig.snapshot();
  this.selected=this.rig.parts.has(selected)?selected:null;
  this.tool='drag';
  this.debug=new CollisionDebug({world:this.rig.world,view:{scene}},{interval:0});
  this.markers=new Group();scene.add(this.markers);
  this.markerGeometry=new OctahedronGeometry(.026);
  this.emptyMarkers=[];
  for(const part of this.rig.parts.values()){
   const marker=new Mesh(this.markerGeometry,new MeshBasicMaterial({color:'#ffc879',depthTest:false,wireframe:!!part.def.empty}));
   marker.userData.id=part.def.id;marker.renderOrder=8;
   this.markers.add(marker);
   if(part.def.empty)this.emptyMarkers.push(marker);
  }
  this.debug.setEnabled(showColliders);this.sync(performance.now());
 }
 restart(){
  this.endGesture();
  cancelAnimationFrame(this.frame);this.frame=null;
  this.rig.restore(this.startPose);
  this.rig.resolving=0;this.rig.freeze();
  this.sync(performance.now());
 }
 schedule(){
  if(this.frame!=null||!this.rig.active)return;
  this.last=performance.now();this.elapsed=0;
  this.frame=requestAnimationFrame(now=>this.tick(now));
 }
 tick(now){
  this.frame=null;
  this.elapsed=Math.min(this.elapsed+(now-this.last)/1000,STEP*5);
  this.last=now;
  while(this.elapsed>=STEP){this.rig.step();this.elapsed-=STEP;}
  this.sync(now);
  if(this.rig.active)this.frame=requestAnimationFrame(time=>this.tick(time));
 }
 sync(now){
  for(const group of this.body.children){
   const part=this.rig.parts.get(group.userData.id);
   if(part){group.position.copy(part.body.translation());group.quaternion.copy(part.body.rotation());}
  }
  for(const marker of this.markers.children){
   const part=this.rig.parts.get(marker.userData.id),selected=part.def.id===this.selected;
   marker.visible=selected||!!part.anchor||part.pinned||!!part.def.empty;
   if(!marker.visible)continue;
   const color=part.pinned?'#ffcb67':part.anchor?'#58bceb':selected?'#ecffb5':'#70cfea';
   marker.material.color.set(color);
   if(part.anchor)marker.position.fromArray(part.anchor.point);
   else if(part.pinned)marker.position.copy(part.body.translation());
   else marker.position.copy(this.rig.pivotOf(part.def.id));
   marker.scale.setScalar(selected?1:.8);
  }
  if(this.skin)updateRagdollSkin(this.skin,this.rig);
  this.debug.update(now);this.render();
 }
 select(id){
  if(id!==this.selected){
   this.selected=id;
   this.onSelect();
  }
  this.sync(performance.now());
 }
 pick(raycaster){
  const marker=raycaster.intersectObjects(this.emptyMarkers)[0];
  if(marker)return {id:marker.object.userData.id,point:marker.point};
  if(this.skin){
   const hit=raycaster.intersectObject(this.skin.mesh)[0];
   if(hit?.face)return {id:this.skin.partIds[this.skin.dominant[hit.face.a]],point:hit.point};
   return null;
  }
  const hit=raycaster.intersectObjects(this.body.children,true).find(item=>item.object.userData.id);
  return hit?{id:hit.object.userData.id,point:hit.point}:null;
 }
 beginGesture(raycaster,event){
  const hit=this.pick(raycaster);
  this.select(hit?.id??null);
  if(!hit)return false;
  const {id,point}=hit;
  if(event.ctrlKey||event.metaKey||this.tool==='mask'){
   this.rig.togglePin(id);this.sync(performance.now());return false;
  }
  if(this.tool==='pin'){
   this.rig.setAnchor(id);this.sync(performance.now());return false;
  }
  const plane=new Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new Vector3()),point);
  if(this.tool==='rotate'){
   const pivot=this.rig.pivotOf(id);
   this.gesture={plane,id,pivot,from:point.clone().sub(pivot),x:event.clientX,y:event.clientY};
  }else{
   if(!this.rig.beginDrag(id,point,this.tool==='move'?MOVE:undefined))return false;
   this.gesture={plane,offset:this.rig.drag.target.clone().sub(point)};
   this.schedule();
  }
  return true;
 }
 moveGesture(ray,event){
  const gesture=this.gesture;if(!gesture)return;
  const target=ray.intersectPlane(gesture.plane,new Vector3());
  if(!target)return;
  if(gesture.pivot){
   if(!this.rig.rotation){
    if(Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)<4)return;
    this.rig.beginRotate(gesture.id);
   }
   const to=target.sub(gesture.pivot);
   if(to.lengthSq()>1e-6)this.rig.updateRotate(new Quaternion().setFromUnitVectors(gesture.from.clone().normalize(),to.normalize()));
  }else if(this.rig.drag)this.rig.drag.target.copy(target.add(gesture.offset).clamp(POINTER_MIN,POINTER_MAX));
  this.schedule();
 }
 rotateSelected(){
  if(this.selected)this.rig.beginRotate(this.selected);
 }
 updateRotation(delta){
  this.rig.updateRotate(delta);this.schedule();
 }
 endGesture(){
  this.gesture=null;
  if(!this.rig.drag&&!this.rig.rotation)return;
  this.rig.step();
  if(this.rig.drag)this.rig.endDrag();
  if(this.rig.rotation)this.rig.endRotate();
  this.sync(performance.now());this.schedule();
 }
 restoreSelected(){
  if(!this.selected)return;
  this.rig.restorePart(this.selected);this.schedule();
 }
 dispose(){
  this.endGesture();
  cancelAnimationFrame(this.frame);
  this.markers.removeFromParent();this.markerGeometry.dispose();
  for(const marker of this.markers.children)marker.material.dispose();
  this.debug.dispose();
  this.rig.world.poseLabEvents?.free();this.rig.dispose();
 }
}
