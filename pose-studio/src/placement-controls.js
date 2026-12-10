import * as THREE from 'three';
import {transformPlacement,placementPivot,previewPlacement} from './placement.js';
import {rotateGrabbedProp} from './prop-grab.js';
export class PlacementControls{
 constructor(project,{record,persist,before,onSelect,onChange,canGrabProp=()=>true,onPropClick=null,onShiftDrag=null}){this.onShiftDrag=onShiftDrag;
  Object.assign(this,{project,record,persist,before,onSelect,onChange,canGrabProp,onPropClick});this.view=project.view;this.canvas=this.view.renderer.domElement;this.selection=new Set(['actor-1']);this.gesture=null;this.outlines=new THREE.Group();this.outlines.userData.editorOverlay=true;this.view.scene.add(this.outlines);this.helpers=new Map();this.shift=false;
  this.grabLine=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:'#e4ff9b',depthTest:false}));this.grabLine.userData.editorOverlay=true;this.grabLine.renderOrder=5;this.grabLine.visible=false;this.view.scene.add(this.grabLine);
  const c=this.canvas;
  c.addEventListener('pointerdown',e=>this.down(e),true);
  c.addEventListener('pointermove',e=>this.move(e),true);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])c.addEventListener(name,e=>{if(this.gesture?.pointerId===e.pointerId){e.stopImmediatePropagation();this.finish(name==='pointercancel');}},true);
  c.addEventListener('wheel',e=>this.wheel(e),{capture:true,passive:false});
  window.addEventListener('blur',()=>{this.shift=false;this.finish();this.view.gizmo.enabled=true;c.classList.remove('placing');});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)this.finish();});
  window.addEventListener('keydown',e=>{if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.target.closest?.('[role=menu]'))return;if(e.key==='Shift'){this.shift=true;c.classList.add('placing');this.view.gizmo.enabled=false;}if(e.key==='Escape'){this.finish(true);this.selection.clear();this.refresh();}},true);
  window.addEventListener('keyup',e=>{if(e.key==='Shift'){this.shift=false;c.classList.remove('placing');this.view.gizmo.enabled=true;this.finish();}});
  document.getElementById('select-scene').onclick=()=>{this.selection=new Set(this.entities().map(o=>o.id));this.refresh();};
  document.getElementById('clear-scene-selection').onclick=()=>{this.selection.clear();this.refresh();};
  this.refresh();
 }
 drawSelection(){this.outlines.visible=this.shift||this.selection.size>1;for(const helper of this.helpers.values())helper.visible=false;if(!this.outlines.visible)return;for(const id of this.selection){const box=new THREE.Box3();const state=this.view.actorViews.get(id);if(state){for(const m of state.meshes.values())box.expandByObject(m.group);}else{const o=this.project.objects.find(o=>o.id===id);if(o)box.setFromObject(o.mesh);}if(box.isEmpty())continue;let helper=this.helpers.get(id);if(!helper){helper=new THREE.Box3Helper(box.clone(),'#d6f68a');helper.material.depthTest=false;helper.material.transparent=true;helper.material.opacity=.6;helper.renderOrder=3;this.outlines.add(helper);this.helpers.set(id,helper);}helper.box.copy(box).expandByScalar(.018);helper.visible=true;}}
 entities(){return [...[...this.project.actors.values()].map(a=>({id:a.id,name:a.name})),...this.project.objects.map((o,i)=>({id:o.id,name:o.definition.name??({cube:'Куб',bench:'Скамья',chair:'Стул',steps:`Ступень ${i+1}`})[this.project.stage]}))];}
 refresh(){
  const entities=this.entities(),ids=new Set(entities.map(o=>o.id));this.selection=new Set([...this.selection].filter(id=>ids.has(id)));
  const list=document.getElementById('scene-entities');list.replaceChildren();
  for(const o of entities){const b=document.createElement('button');b.textContent=o.name;b.dataset.entity=o.id;b.setAttribute('aria-pressed',this.selection.has(o.id));b.onclick=e=>{this.finish();this.select(o.id,e.ctrlKey||e.metaKey);};list.append(b);}
  document.getElementById('placement-count').textContent=`Выбрано: ${this.selection.size}`;
  for(const o of this.project.objects)o.mesh.traverse(mesh=>{for(const m of !mesh.material?[]:Array.isArray(mesh.material)?mesh.material:[mesh.material])if(m.emissive){m.emissive.set(this.selection.has(o.id)?'#426324':'#000000');m.emissiveIntensity=.25;}});
 }
 select(id,add=false){if(add){if(this.selection.has(id))this.selection.delete(id);else this.selection.add(id);}else this.selection=new Set([id]);if(!add&&this.project.actors.has(id))this.project.activate(id);this.refresh();this.onSelect(null);}
 hit(e){const {ray,hit}=this.view.pick(e.clientX,e.clientY);const caster=new THREE.Raycaster(ray.origin,ray.direction);const prop=caster.intersectObjects(this.project.objects.map(o=>o.mesh),true)[0];return {ray,hit:prop&&(!hit||prop.distance<hit.distance)?prop:hit};}
 entity(hit){return hit?.object.userData.entityId??(hit?this.project.activeId:null);}
 begin(pointerId=null){
  this.before();if(!this.selection.size)return false;
  const p=this.project;this.record();this.gesture={base:p.export({includeWorkspace:false}),ids:[...this.selection],pivot:placementPivot(p.export({includeWorkspace:false}),this.selection),translation:[0,0,0],yaw:0,poseOnly:document.getElementById('move-scope').value==='pose',pointerId,states:[...p.actors.values()].map(a=>({id:a.id,paused:a.rig.paused,playing:a.motion.playing}))};
  for(const a of p.actors.values()){a.rig.paused=true;a.motion.playing=false;}this.view.controls.enabled=false;this.view.gizmo.enabled=false;this.canvas.classList.add('placing-active');return true;
 }
 down(e){
  if(e.button!==0||(!e.shiftKey&&this.view.gizmo.axis))return;const {ray,hit}=this.hit(e),id=this.entity(hit);
  if(!e.shiftKey){if(id?.startsWith('prop-')){e.preventDefault();e.stopImmediatePropagation();this.finish();if(!e.ctrlKey&&!e.metaKey&&this.onPropClick?.(id))return;this.select(id,e.ctrlKey||e.metaKey);if(!e.ctrlKey&&!e.metaKey&&this.canGrabProp())this.beginPropGrab(e,hit,id);}else if(id?.startsWith('actor-')){this.project.activate(id);this.select(id);}return;}
  // Shift with «Повернуть» turns the whole figure instead of moving it (main.js).
  if(id?.startsWith('actor-')&&!e.ctrlKey&&!e.metaKey&&this.onShiftDrag?.(e,hit,id))return;
  e.preventDefault();e.stopImmediatePropagation();this.finish();
  if((e.ctrlKey||e.metaKey)&&id){this.select(id,true);return;}
  if(id&&!this.selection.has(id))this.select(id);
  if(!this.begin(e.pointerId))return;
  const g=this.gesture;g.plane=new THREE.Plane(new THREE.Vector3(0,1,0),-(hit?.point.y??g.pivot[1]));g.start=ray.intersectPlane(g.plane,new THREE.Vector3());g.startY=e.clientY;g.vertical=e.altKey;g.scale=this.view.camera.position.distanceTo(new THREE.Vector3(...g.pivot))*.0015;
  this.canvas.setPointerCapture(e.pointerId);
 }
 move(e){
  const g=this.gesture;if(!g||g.pointerId!==e.pointerId)return;e.preventDefault();e.stopImmediatePropagation();
  if(g.type==='prop-grab'){const {ray}=this.view.pick(e.clientX,e.clientY),target=ray.intersectPlane(g.plane,new THREE.Vector3());if(!target)return;const next=rotateGrabbedProp(g,target);this.project.restoreProps([{id:g.id,position:next.position.toArray(),rotation:next.rotation.toArray()}]);const point=g.grab.clone().sub(g.position).applyQuaternion(g.rotation.clone().invert()).applyQuaternion(next.rotation).add(next.position);this.grabLine.geometry.setFromPoints([point,target]);this.grabLine.visible=true;this.onChange();return;}
  if(g.vertical)g.translation=[0,(g.startY-e.clientY)*g.scale,0];
  else {const {ray}=this.view.pick(e.clientX,e.clientY),point=ray.intersectPlane(g.plane,new THREE.Vector3());if(!point||!g.start)return;g.translation=point.sub(g.start).toArray();}
  this.apply();
 }
 wheel(e){
  if(!e.shiftKey)return;e.preventDefault();e.stopImmediatePropagation();
  if(this.gesture?.type==='prop-grab')this.finish();
  if(!this.gesture){if(!this.selection.size){const id=this.entity(this.hit(e).hit);if(id)this.select(id);}if(!this.begin())return;}
  const delta=e.deltaY||e.deltaX;if(!delta)return;
  this.gesture.yaw-=Math.sign(delta)*THREE.MathUtils.degToRad(e.altKey?1:5);this.apply();
  clearTimeout(this.wheelTimer);if(this.gesture.pointerId===null)this.wheelTimer=setTimeout(()=>this.finish(),350);
 }
 apply(){const g=this.gesture;try{this.project.applyPlacementPreview(previewPlacement(g.base,g.ids,g));document.getElementById('placement-status').textContent=`Перенос ${Math.hypot(...g.translation).toFixed(2)} м · поворот ${THREE.MathUtils.radToDeg(g.yaw).toFixed(0)}°`;this.onChange();}catch(error){document.getElementById('placement-status').textContent=error.message;}}
 beginPropGrab(e,hit,id){
  const object=this.project.objects.find(o=>o.id===id);if(!object||object.loading||this.view.navigation?.enabled)return;
  this.before();this.record();const pivot=new THREE.Box3().setFromObject(object.mesh).getCenter(new THREE.Vector3());
  this.gesture={type:'prop-grab',id,pointerId:e.pointerId,pivot,position:object.mesh.position.clone(),rotation:object.mesh.quaternion.clone(),grab:hit.point.clone(),plane:new THREE.Plane().setFromNormalAndCoplanarPoint(this.view.camera.getWorldDirection(new THREE.Vector3()),hit.point)};
  this.view.controls.enabled=false;this.view.gizmo.enabled=false;this.canvas.setPointerCapture(e.pointerId);this.canvas.classList.add('placing-active');
 }
 finish(cancel=false){
  clearTimeout(this.wheelTimer);const g=this.gesture;if(!g)return;this.gesture=null;
  if(g.type==='prop-grab'){if(cancel)this.project.restoreProps([{id:g.id,position:g.position.toArray(),rotation:g.rotation.toArray()}]);this.grabLine.visible=false;this.view.controls.enabled=!this.view.navigation?.enabled;this.view.gizmo.enabled=true;this.canvas.classList.remove('placing-active');if(this.canvas.hasPointerCapture(g.pointerId))this.canvas.releasePointerCapture(g.pointerId);this.persist();this.onChange();this.refresh();this.onSelect(null);return;}
  if(cancel)this.project.applyPlacement(g.base,g.ids);else this.project.applyPlacement(transformPlacement(g.base,g.ids,g),g.ids);
  for(const s of g.states){const a=this.project.actors.get(s.id);if(a){a.rig.paused=s.paused;a.motion.playing=s.playing;}}this.view.controls.enabled=!this.view.navigation?.enabled;this.view.gizmo.enabled=true;this.canvas.classList.remove('placing-active');
  if(g.pointerId!==null&&this.canvas.hasPointerCapture(g.pointerId))this.canvas.releasePointerCapture(g.pointerId);
  this.persist();this.onChange();this.refresh();
 }
}
