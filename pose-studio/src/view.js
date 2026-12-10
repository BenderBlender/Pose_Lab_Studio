import {syncHandColliders} from './hand-colliders.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {handPreset,validateHand} from './hands.js';
import {PARTS} from './rig.js';
import {actorColor,ACTOR_COLOR_STYLE} from './actor-color.js';
import {createPartVisual,disposeVisual,jointRadius,showJoint} from './models.js';
import {buildRagdollSkin,updateRagdollSkin,paintRagdollSkin,disposeRagdollSkin} from './ragdoll-skin.js';
// Constructor ragdolls without their own colour: one hue per body region, shared by both sides.
const REGION_COLORS=['#b78164','#779ba2','#a4b775','#cbae81','#a5b897','#9c86b5','#c98f8f','#7fa7c9'];
function regionColor(id){const key=id.replace(/[LR]$/,'').replace(/\d+$/,'');let h=0;for(const c of key)h=(h*31+c.charCodeAt(0))>>>0;return REGION_COLORS[h%REGION_COLORS.length];}
export class StudioView {
 constructor(container,rig){
  this.container=container;this.rig=rig;this.meshes=new Map();this.pickables=[];this.selected=null;this.style='ceramic';
  this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#b9c6bd');this.scene.fog=new THREE.Fog('#b9c6bd',8,20);
  this.camera=new THREE.PerspectiveCamera(32,1,.01,80);this.camera.position.set(2.65,1.95,4.6);
  this.renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:false,powerPreference:'high-performance'});this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.autoUpdate=false;this.renderer.shadowMap.needsUpdate=true;this.renderQuality='quality';this.renderer.shadowMap.type=THREE.PCFShadowMap;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.03;
  container.prepend(this.renderer.domElement);
  const pmrem=new THREE.PMREMGenerator(this.renderer),room=new RoomEnvironment();this.environment=pmrem.fromScene(room,.04);this.scene.environment=this.environment.texture;room.dispose();pmrem.dispose();
  this.scene.environmentIntensity=.45;
  this.scene.add(new THREE.HemisphereLight('#f1f3df','#536154',.8));
  const light=new THREE.DirectionalLight('#fff4db',2.6);light.position.set(-3,6,4);light.castShadow=true;light.shadow.mapSize.set(2048,2048);light.shadow.camera.left=-3;light.shadow.camera.right=3;light.shadow.camera.top=4;light.shadow.camera.bottom=-3;light.shadow.bias=-.0002;light.shadow.normalBias=.015;light.shadow.radius=4;this.scene.add(light);this.sun=light;this.sunDefault=light.position.clone().normalize();this.sunDistance=light.position.length();
  const fill=new THREE.DirectionalLight('#e1eee7',.7);fill.position.set(3,3,-3);this.scene.add(fill);
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.MeshStandardMaterial({color:'#acbdb0',roughness:.96}));floor.rotation.x=-Math.PI/2;floor.position.y=-.004;floor.receiveShadow=true;this.scene.add(floor);this.floor=floor;
  this.grid=new THREE.GridHelper(10,50,'#667e6b','#8aa18e');this.grid.position.y=.001;this.grid.material.transparent=true;this.grid.material.opacity=.22;this.scene.add(this.grid);
  const ring=new THREE.Mesh(new THREE.RingGeometry(1.21,1.216,120),new THREE.MeshBasicMaterial({color:'#7e9581',transparent:true,opacity:.45,side:THREE.DoubleSide}));ring.rotation.x=-Math.PI/2;ring.position.y=.003;this.scene.add(ring);this.stageRing=ring;
  this.controls=new OrbitControls(this.camera,this.renderer.domElement);this.controls.target.set(0,1,0);this.controls.enableDamping=true;this.controls.dampingFactor=.12;this.controls.minDistance=1;this.controls.maxDistance=14;this.controls.maxPolarAngle=Math.PI*.49;this.controls.mouseButtons={LEFT:THREE.MOUSE.ROTATE,MIDDLE:THREE.MOUSE.PAN,RIGHT:THREE.MOUSE.ROTATE};
  this.actorViews=new Map();this.addActor(rig,'actor-1');
  this.dragLine=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),new THREE.LineBasicMaterial({color:'#426b35',depthTest:false}));this.dragLine.visible=false;this.dragLine.renderOrder=5;this.scene.add(this.dragLine);
  this.handle=new THREE.Object3D();this.scene.add(this.handle);this.gizmo=new TransformControls(this.camera,this.renderer.domElement);this.gizmo.setMode('rotate');this.gizmo.setSpace('local');this.gizmo.setSize(.8);this.scene.add(this.gizmo.getHelper());
  this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(container);this.resize();this.sync();
 }
 addActor(rig,id){
  const previous=this.activeActor;this.rig=rig;this.meshes=new Map();this.pickables=[];
  this.variant='anatomical';this.style='ceramic';this.handPoses={handL:handPreset(),handR:handPreset()};
  for(const d of rig.defs){
   const material=new THREE.MeshStandardMaterial({color:'#d9d9d1',roughness:.57,metalness:0});
   const group=createPartVisual(d,this.variant,material,this.handPoses[d.id]);this.scene.add(group);
   group.traverse(o=>{if(o.isMesh)this.pickables.push(o);});
   group.traverse(o=>{o.userData.entityId=id;});this.meshes.set(d.id,{group,material});
  }
  this.jointMeshes=[];this.markers=new THREE.Group();this.scene.add(this.markers);
  for(const l of rig.joints){const empty=l.b.def.empty;
   const ball=empty?new THREE.Mesh(new THREE.OctahedronGeometry(.034*rig.rootScale),new THREE.MeshBasicMaterial({color:'#71dcf4',wireframe:true,depthTest:false})):new THREE.Mesh(new THREE.SphereGeometry(jointRadius(l.b.def),32,24),new THREE.MeshStandardMaterial({color:'#c9c9c0',roughness:.53}));
   if(empty){ball.userData.editorOverlay=true;ball.renderOrder=4;}else ball.castShadow=true;if(l.b.def.jointScale??l.b.def.visualScale)ball.scale.set(...(l.b.def.jointScale??l.b.def.visualScale));ball.visible=showJoint(l.b.def);ball.userData.id=l.b.def.id;ball.userData.entityId=id;if(ball.visible)this.pickables.push(ball);this.scene.add(ball);const marker=new THREE.Mesh(new THREE.SphereGeometry(.024,12,8),new THREE.MeshBasicMaterial({color:'#dbff94',depthTest:false}));marker.renderOrder=4;this.markers.add(marker);this.jointMeshes.push({link:l,ball,marker});}
  this.markers.visible=false;
  this.pinMarkers=new Map();
  for(const d of rig.defs){const mesh=new THREE.Mesh(new THREE.OctahedronGeometry(.045),new THREE.MeshBasicMaterial({color:'#f6cc65',depthTest:false}));mesh.renderOrder=5;mesh.visible=false;this.scene.add(mesh);this.pinMarkers.set(d.id,mesh);}

  const state={id,rig,meshes:this.meshes,jointMeshes:this.jointMeshes,markers:this.markers,pinMarkers:this.pinMarkers,variant:this.variant,style:'ceramic',handPoses:this.handPoses,custom:rig.defs.some(d=>d.custom),skin:null};this.actorViews.set(id,state);this.activeActor=id;this.applyVariant(state);if(previous)this.activateActor(previous);return state;
 }
 activateActor(id){if(this.selected)this.select(null);if(this.activeActor&&this.actorViews.has(this.activeActor))Object.assign(this.actorViews.get(this.activeActor),{variant:this.variant,style:this.style,handPoses:this.handPoses});const state=this.actorViews.get(id);if(!state)return;this.activeActor=id;for(const key of ['rig','meshes','jointMeshes','markers','pinMarkers','variant','style','handPoses'])this[key]=state[key];this.selected=null;this.gizmo?.detach();this.rebuildPickables();}
 rebuildPickables(){this.pickables=[];for(const [id,state]of this.actorViews){for(const m of state.meshes.values())m.group.traverse(o=>{if(o.isMesh){o.userData.entityId=id;this.pickables.push(o);}});for(const j of state.jointMeshes)if(j.ball.visible)this.pickables.push(j.ball);}}
 removeActor(id){const state=this.actorViews.get(id);if(!state)return;this.avatars?.clear(state);if(state.skin){this.scene.remove(state.skin.mesh);disposeRagdollSkin(state.skin);state.skin.mesh.material.dispose();state.skin=null;}for(const m of state.meshes.values()){this.scene.remove(m.group);disposeVisual(m.group);m.material.dispose();}for(const j of state.jointMeshes){this.scene.remove(j.ball);j.ball.geometry.dispose();j.ball.material.dispose();}for(const bead of state.anchorMarkers?.values()??[]){this.scene.remove(bead);bead.geometry.dispose();bead.material.dispose();}for(const pin of state.pinMarkers.values()){this.scene.remove(pin);pin.geometry.dispose();pin.material.dispose();}state.markers.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});this.scene.remove(state.markers);this.renderer.shadowMap.needsUpdate=true;this.actorViews.delete(id);if(this.activeActor===id)this.activeActor=null;this.rebuildPickables();}
 setVariant(variant){
  this.renderer.shadowMap.needsUpdate=true;
  if(!['block','anatomical'].includes(variant))throw new Error('Unknown mannequin variant');
  this.variant=variant;this.pickables=this.jointMeshes.filter(x=>x.ball.visible).map(x=>x.ball);
  for(const d of this.rig.defs){const m=this.meshes.get(d.id);this.scene.remove(m.group);disposeVisual(m.group);m.group=createPartVisual(d,variant,m.material,this.handPoses[d.id]);this.scene.add(m.group);m.group.traverse(o=>{if(o.isMesh)this.pickables.push(o);});}
  Object.assign(this.actorViews.get(this.activeActor),{variant:this.variant,handPoses:this.handPoses});this.applyVariant(this.actorViews.get(this.activeActor));this.rebuildPickables();this.sync();
 }
 // Constructor ragdolls show either their blocks or a generated smooth skin.
 ensureSkin(state){
  if(!state.custom||state.skin)return state.skin;
  const material=new THREE.MeshStandardMaterial({color:'#d9d9d1',roughness:.57,metalness:0,vertexColors:true});
  try{const skin=buildRagdollSkin({parts:state.rig.defs},{material,settings:state.skinSettings??{},sculpt:state.sculpt??[]});if(!skin)return null;skin.mesh.material.wireframe=state.style==='wire';skin.mesh.userData.entityId=state.id;skin.mesh.userData.skin=true;this.scene.add(skin.mesh);state.skin=skin;this.paintSkin(state);updateRagdollSkin(skin,state.rig);}catch(error){console.warn('Скин не построен',error);state.skinFailed=true;}
  return state.skin;
 }
 // Skin settings changed: throw the mesh away and build it again.
 rebuildSkin(state,settings,sculpt=state.sculpt){state.skinSettings=settings??{};state.sculpt=sculpt??[];if(state.skin){this.scene.remove(state.skin.mesh);disposeRagdollSkin(state.skin);state.skin.mesh.material.dispose();state.skin=null;}state.skinFailed=false;this.applyVariant(state);}
 applyVariant(state){
  if(!state.custom)return;const skin=state.variant==='anatomical'&&!state.avatar?this.ensureSkin(state):state.skin;const showSkin=!!skin&&state.variant==='anatomical'&&!state.avatar;
  if(skin)skin.mesh.visible=showSkin;for(const m of state.meshes.values())m.group.visible=!showSkin&&!state.avatar;this.renderer.shadowMap.needsUpdate=true;this.invalidate?.();
 }
 paintSkin(state){
  const skin=state.skin;if(!skin)return;const selected=state.id===this.activeActor?this.selected:null;
  paintRagdollSkin(skin,id=>this.partColor(state,id,id===selected));
 }
 setHandPose(id,pose){this.renderer.shadowMap.needsUpdate=true;if(!['handL','handR'].includes(id))throw new Error('Неизвестная кисть');validateHand(pose);this.handPoses[id]=structuredClone(pose);const m=this.meshes.get(id);this.scene.remove(m.group);disposeVisual(m.group);m.group=createPartVisual(this.rig.parts.get(id).def,this.variant,m.material,this.handPoses[id]);this.scene.add(m.group);this.pickables=this.jointMeshes.filter(x=>x.ball.visible).map(x=>x.ball);for(const m of this.meshes.values())m.group.traverse(o=>{if(o.isMesh)this.pickables.push(o);});this.rebuildPickables();this.sync();}
 resize(){const w=this.container.clientWidth,h=this.container.clientHeight;if(!w||!h)return;this.renderer.setSize(w,h);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();}
 select(id){this.selected=id;this.applyStyle(this.style);if(id){const p=this.rig.parts.get(id);this.handle.position.copy(this.rig.pivotOf(id));this.handle.quaternion.copy(p.body.rotation());}}
 partColor(state,id,selected=false){
  if(state.style===ACTOR_COLOR_STYLE)return actorColor(state.id,state.indexColor);
  if(selected)return '#b9d56a';
  if(state.style!=='regions')return '#d9d9d1';
  const custom=state.rig.parts.get(id)?.def.custom;
  if(custom)return custom.color||regionColor(id);
  if(id.includes('Arm')||id.includes('forearm'))return '#b78164';
  if(id.includes('thigh')||id.includes('shin'))return '#779ba2';
  if(id.includes('hand')||id.includes('foot'))return '#a4b775';
  return id==='head'?'#cbae81':'#a5b897';
 }
 applyStyle(style){
  this.style=style;
  const state=this.actorViews.get(this.activeActor);if(!state)return;
  state.style=style;
  if(state.skin){
   state.skin.mesh.material.wireframe=style==='wire';
   this.paintSkin(state);
  }
  for(const [id,{material}] of state.meshes){
   const selected=id===this.selected;
   material.color.set(this.partColor(state,id));material.wireframe=style==='wire';
   material.emissive.set(selected?'#778c38':'#000000');material.emissiveIntensity=selected?.23:0;
  }
  for(const {ball,link} of state.jointMeshes){
   if(!link.b.def.empty)ball.material.color.set(style===ACTOR_COLOR_STYLE?actorColor(state.id,state.indexColor):'#c9c9c0');
  }
  this.avatars?.applyAppearance(state);
  this.invalidate?.();
 }
 // Returns true when anything visible moved, so the studio can skip idle frames.
 sync(){
  let changed=false;const q0=new THREE.Quaternion();
  for(const state of this.actorViews.values()){
  let moved=false;
  for(const [id,p]of state.rig.parts){const m=state.meshes.get(id);const t=p.body.translation(),q=p.body.rotation();if(m.group.position.x!==t.x||m.group.position.y!==t.y||m.group.position.z!==t.z||m.group.quaternion.x!==q.x||m.group.quaternion.y!==q.y||m.group.quaternion.z!==q.z||m.group.quaternion.w!==q.w){moved=true;m.group.position.copy(t);m.group.quaternion.copy(q);}const pin=state.pinMarkers.get(id);if(pin.visible!==p.pinned){pin.visible=p.pinned;changed=true;}if(p.pinned)pin.position.copy(t);
   // «Булавка»: a blue bead where the part's centre of mass is held.
   state.anchorMarkers??=new Map();let bead=state.anchorMarkers.get(id);if(p.anchor&&!bead){bead=new THREE.Mesh(new THREE.SphereGeometry(.03,14,10),new THREE.MeshBasicMaterial({color:'#5cc8ff',depthTest:false}));bead.renderOrder=5;bead.position.fromArray(p.anchor.point);this.scene.add(bead);state.anchorMarkers.set(id,bead);changed=true;}else if(!p.anchor&&bead){this.scene.remove(bead);bead.geometry.dispose();bead.material.dispose();state.anchorMarkers.delete(id);changed=true;}else if(bead&&p.anchor)bead.position.fromArray(p.anchor.point);}
  if(moved||state.jointsDirty!==false){state.jointsDirty=false;for(const {link,ball,marker}of state.jointMeshes){ball.position.copy(link.a1).applyQuaternion(q0.copy(link.a.body.rotation())).add(link.a.body.translation());marker.position.copy(ball.position);}}
  if(moved){this.renderer.shadowMap.needsUpdate=true;changed=true;}
  if(this.avatars?.update(state))changed=true;syncHandColliders(state);
  if(state.skin?.mesh.visible&&(moved||state.skinDirty)){updateRagdollSkin(state.skin,state.rig);state.skinDirty=false;changed=true;}
  }
  if(this.selected&&!this.gizmo.dragging){const p=this.rig.parts.get(this.selected);this.handle.position.copy(this.rig.pivotOf(this.selected));this.handle.quaternion.copy(p.body.rotation());}
  if(this.rig.drag){const p=this.rig.parts.get(this.rig.drag.id);const start=this.rig.drag.local.clone().applyQuaternion(new THREE.Quaternion().copy(p.body.rotation())).add(p.body.translation());this.dragLine.geometry.setFromPoints([start,this.rig.drag.target]);this.dragLine.visible=true;changed=true;}else if(this.dragLine.visible){this.dragLine.visible=false;changed=true;}
  return changed;
 }
 setRenderQuality(value){
  this.renderQuality=value==='fast'?'fast':'quality';this.renderer.setPixelRatio(this.renderQuality==='fast'?1:Math.min(devicePixelRatio,2));this.renderer.shadowMap.enabled=this.renderQuality!=='fast';this.renderer.shadowMap.needsUpdate=true;this.scene.traverse(o=>{if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])m.needsUpdate=true;});this.resize();
 }
 render(){if(!this.navigation?.enabled){this.controls.update();this.camera.rotateZ((this.cameraRoll??0)*Math.PI/180);}this.renderer.render(this.scene,this.camera);}
 // «Свет»: `direction` points from the scene towards the sun.
 setSun(direction){const d=new THREE.Vector3(...(Array.isArray(direction)?direction:direction.toArray()));if(d.lengthSq()<1e-6)return;d.normalize();if(d.y<.08){d.y=.08;d.normalize();}this.sun.position.copy(this.sun.target.position).addScaledVector(d,this.sunDistance);this.renderer.shadowMap.needsUpdate=true;this.invalidate?.();}
 sunDirection(){return this.sun.position.clone().sub(this.sun.target.position).normalize().toArray().map(v=>+v.toFixed(4));}
 pick(clientX,clientY){const rect=this.renderer.domElement.getBoundingClientRect();const pointer=new THREE.Vector2((clientX-rect.left)/rect.width*2-1,-(clientY-rect.top)/rect.height*2+1);const ray=new THREE.Raycaster();ray.setFromCamera(pointer,this.camera);const hits=ray.intersectObjects(this.pickables.filter(o=>!this.actorViews.get(o.userData.entityId)?.avatar),false);let hit=hits.find(h=>h.object.userData.editorOverlay)||hits[0];for(const state of this.actorViews.values()){if(!state.avatar)continue;const skinHit=ray.intersectObject(state.avatar.root,true)[0];if(!skinHit||(hit&&skinHit.distance>=hit.distance))continue;let nearest,dist=Infinity;for(const [id,p]of state.rig.parts){const d=skinHit.point.distanceToSquared(new THREE.Vector3().copy(p.body.translation()));if(d<dist){dist=d;nearest=id;}}hit={...skinHit,object:{userData:{id:nearest,entityId:state.id}}};}return {ray:ray.ray,hit};}
 frame(){const center=new THREE.Vector3();for(const p of this.rig.parts.values())center.add(p.body.translation());center.multiplyScalar(1/this.rig.parts.size);this.controls.target.copy(center);this.camera.position.copy(center).add(new THREE.Vector3(2.65,1.0,4.6));this.controls.update();}
 setView(type){const t=this.controls.target;if(type==='front')this.camera.position.copy(t).add(new THREE.Vector3(0,.05,5.2));else if(type==='side')this.camera.position.copy(t).add(new THREE.Vector3(5.2,.05,0));else this.camera.position.copy(t).add(new THREE.Vector3(2.65,.95,4.6));this.controls.update();}
 screenshot(){this.render();return this.renderer.domElement.toDataURL('image/png');}
 project(id){this.sync();const p=this.meshes.get(id).group.position.clone().project(this.camera);return {x:(p.x+1)/2*this.container.clientWidth,y:(1-p.y)/2*this.container.clientHeight};}
}
