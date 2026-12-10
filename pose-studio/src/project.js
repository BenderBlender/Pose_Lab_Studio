import {ACTOR_COLOR_STYLE,validActorColor} from './actor-color.js';
import {disposeAsset} from './asset-library.js';
import {frameDimensions} from './camera-frame.js';
import {emptyWorkspace,validateWorkspace,captureCamera,applyCamera,validateCamera,validateAttachments,clearAttachmentJoints,rebuildAttachments} from './staging-data.js';
import {graphFromKeys,graphKeys,addPose,snapshotFrame,validateGraph,buildGraphClip} from './pose-graph.js';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {handPreset,validateHand} from './hands.js';
import {RIG_SCHEMA,SUPPORTED_RIG_IDS,forwardKinematics} from './rig.js';
import {upgradeSceneData} from './rig-upgrade.js';
import {validateClip,MotionController} from './motion.js';
import {Ragdoll,stepWorld} from './physics.js';
import {CHARACTER_PROFILES,characterConfig,characterDefinition} from './characters.js';
// Joint limits of a part as its profile or constructor ragdoll defines them.
export function baseLimits(actor,partId){const def=characterDefinition({...actor.config,limits:undefined}).parts.find(d=>d.id===partId);return def?{bounds:def.bounds,hinge:def.hinge,angle:def.angularLimit}:{};}
import {repairLegacyLabel} from './legacy-text.js';
import {CHAIR,propGeometry} from './props.js';
import {LIVING_DEFAULTS} from './living-body.js';
// «Живое тело» per figure; scenes saved before it get the defaults.
function applyLiving(rig,physics){for(const key of Object.keys(LIVING_DEFAULTS))rig[key]=physics?.[key]??LIVING_DEFAULTS[key];}
export const STAGES={empty:[],cube:[{position:[.8,.25,0],size:[.5,.5,.5]}],bench:[{position:[0,.25,-.52],size:[1.3,.5,.36]}],chair:[CHAIR],steps:[{position:[.7,.1,0],size:[.4,.2,.8]},{position:[1.1,.2,0],size:[.4,.4,.8]},{position:[1.5,.3,0],size:[.4,.6,.8]}]};
export class SceneProject{
 static STAGES=STAGES;
 constructor(rig,view,motion){this.rig=rig;this.view=view;this.motion=motion;this.collisionMode='all';this.stage='empty';this.aspect='16:9';this.prompt='';this.objects=[];this.actors=new Map([['actor-1',{id:'actor-1',name:'Взрослый 1',config:characterConfig(),rig,motion,keys:[]}]]);this.activeId='actor-1';this.world=rig.world;this.crossCollisions=false;this.attachments=[];this.workspace=emptyWorkspace();this.settleSteps=0;this.bindRig(rig);}
 bindRig(rig){rig.ownsWorld=false;rig.advanceWorld=()=>this.step();for(const p of rig.parts.values())p.body.setGravityScale(0,true);}
 updateCollisionFilters(){let index=0;const allBits=((1<<(this.actors.size+1))-1)&~1;for(const a of this.actors.values()){a.rig.collisionBit=1<<++index;a.rig.otherCollisionBits=this.crossCollisions?allBits&~a.rig.collisionBit:0;a.rig.setCollisionMode(this.collisionMode);}}
 setCrossCollisions(enabled){this.crossCollisions=!!enabled;this.updateCollisionFilters();}
 step(){
  const rigs=[...this.actors.values()].map(a=>a.rig);if(!rigs.some(r=>!r.paused&&(r.active||this.settleSteps>0)))return false;
  this.world.gravity={x:0,y:-9.81,z:0};this.world.numSolverIterations=Math.max(...rigs.map(r=>r.mode==='physics'?(r.creature?20:12):8));
  // «Развести» softens every contact while overlaps separate; normal stiffness otherwise.
  const soft=rigs.some(r=>r.resolving>0);if(soft!==this.softContacts){this.softContacts=soft;this.world.integrationParameters.contact_natural_frequency=soft?5:30;}
  for(const r of rigs)r.prepareStep(true);stepWorld(this.world);for(const r of rigs)r.afterStep();if(this.settleSteps>0&&--this.settleSteps===0)for(const r of rigs)if(r.mode==='pose'&&!r.drag){r.frozen=true;for(const p of r.parts.values()){p.body.setLinvel({x:0,y:0,z:0},true);p.body.setAngvel({x:0,y:0,z:0},true);}}
  return true;
 }
 get graph(){const a=this.actors.get(this.activeId);return a.graph??=graphFromKeys(a.keys);}
 get keys(){return this.actors.get(this.activeId).keys;}
 set keys(value){this.actors.get(this.activeId).keys=value;}
 activate(id){const a=this.actors.get(id);if(!a)return;this.activeId=id;this.rig=a.rig;this.motion=a.motion;this.view.activateActor(id);this.onActivate?.(a);}
 addActor(profile='adult',options={}){
  if(this.actors.size>=8)throw new Error('В этой версии — до 8 персонажей');let i=1;while(this.actors.has(`actor-${i}`))i++;const id=`actor-${i}`,config=characterConfig(profile,options),rig=new Ragdoll(characterDefinition(config),this.world),motion=new MotionController(rig);const actor={id,name:`${config.ragdoll?.name??CHARACTER_PROFILES[profile].name} ${i}`,config,rig,motion,keys:[]};
  rig.setCollisionMode(this.collisionMode);const x=(i-1)*1.4;const pose=rig.snapshot();for(const p of pose.parts)p.p[0]+=x;rig.restore(pose);for(const f of motion.clip.frames)f.root[0]+=x;
  this.bindRig(rig);this.actors.set(id,actor);this.updateCollisionFilters();const state=this.view.addActor(rig,id);if(state&&(config.ragdoll?.skin||config.ragdoll?.sculpt))this.view.rebuildSkin?.(state,config.ragdoll.skin,config.ragdoll.sculpt??[]);for(const o of this.objects){const body=o.bodies.values().next().value;if(body)o.bodies.set(id,body);}this.activate(id);return actor;
 }
 removeActor(id){if(this.actors.size<=1)throw new Error('Оставь хотя бы одного персонажа');const a=this.actors.get(id);if(!a)return;this.view.removeActor(id);a.rig.dispose();this.actors.delete(id);this.updateCollisionFilters();for(const o of this.objects)o.bodies.delete(id);rebuildAttachments(this);this.activate(this.actors.keys().next().value);}
 configureActor(id,options){const scene=this.export(),a=scene.actors.find(a=>a.id===id),oldDef=characterDefinition(a.character);a.character=characterConfig(a.character.profile,{...a.character,...options});const def=characterDefinition(a.character),map=new Map(a.pose.parts.map(p=>[p.id,p])),frame={root:[...map.get('pelvis').p],rotations:{}};const dy=def.parts[0].p[1]-oldDef.parts[0].p[1];frame.root[1]+=dy;
  for(const d of def.parts){const q=new THREE.Quaternion(...map.get(d.id).q);if(d.parent)q.premultiply(new THREE.Quaternion(...map.get(d.parent).q).invert());frame.rotations[d.id]=q.normalize().toArray();}const fk=forwardKinematics(frame,def.parts);a.pose.parts=a.pose.parts.map(p=>({...p,p:fk.get(p.id).position.toArray(),q:fk.get(p.id).quaternion.toArray()}));for(const f of [...a.motion.frames,...a.keyframes,...(a.poseGraph?.nodes.map(n=>n.frame)??[])])f.root[1]+=dy;for(const e of a.poseGraph?.edges??[])delete e.result;this.restore(scene);
 }
 // Swap an actor's body for a constructor ragdoll. It starts at rest on the same
 // spot and heading; its old clip and keys belong to the old skeleton and are cleared.
 replaceRagdoll(id,spec){
  const scene=this.export(),a=scene.actors.find(x=>x.id===id);if(!a)throw new Error('Персонаж не найден');
  a.character=characterConfig('custom',{scale:a.character.scale,width:a.character.width,head:a.character.head,ragdoll:spec});const def=characterDefinition(a.character);
  const pelvis=a.pose.parts.find(p=>p.id==='pelvis'),facing=new THREE.Vector3(0,0,1).applyQuaternion(new THREE.Quaternion(...pelvis.q)),turn=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.atan2(facing.x,facing.z));
  const frame={root:[pelvis.p[0],def.parts[0].p[1],pelvis.p[2]],rotations:Object.fromEntries(def.parts.map(d=>[d.id,[0,0,0,1]]))};frame.rotations.pelvis=turn.toArray();
  const fk=forwardKinematics(frame,def.parts);a.name=spec.name;a.rig=def.id;a.pose={version:1,rig:def.id,parts:def.parts.map(d=>({id:d.id,p:fk.get(d.id).position.toArray(),q:fk.get(d.id).quaternion.toArray(),pinned:false}))};
  a.motion={format:'pose-lab-motion',version:1,rig:def.id,units:'metres',upAxis:'Y',name:'Исходная поза',frames:[0,2].map(time=>({time,...structuredClone(frame)}))};a.keyframes=[];delete a.poseGraph;a.playhead=0;a.appearance.avatar='';delete a.appearance.hands;
  if(scene.activeActor===id)scene.keyframes=[];scene.attachments=scene.attachments.filter(x=>x.actorId!==id&&x.targetActorId!==id);this.restore(scene);
 }
 // «Форма» / «Пределы»: store a per-part tweak in the actor config and apply it
 // to the live rig without rebuilding the character.
 // Skin look of a constructor ragdoll; the rig itself does not change.
 setSkinSettings(actorId,settings){const a=this.actors.get(actorId);if(!a?.config.ragdoll)throw new Error('Скин есть только у рагдоллов из конструктора');const ragdoll={...a.config.ragdoll,skin:settings??undefined};a.config=characterConfig(a.config.profile,{...a.config,ragdoll});const state=this.view.actorViews.get(actorId);if(state)this.view.rebuildSkin?.(state,a.config.ragdoll.skin,a.config.ragdoll.sculpt??[]);this.view.invalidate?.();return a.config.ragdoll.skin;}
 setSculpt(actorId,sculpt){const a=this.actors.get(actorId);if(!a?.config.ragdoll)throw new Error('Лепка работает со скином рагдолла из конструктора');const ragdoll={...a.config.ragdoll,sculpt:sculpt?.length?sculpt:undefined};a.config=characterConfig(a.config.profile,{...a.config,ragdoll});const state=this.view.actorViews.get(actorId);if(state)this.view.rebuildSkin?.(state,a.config.ragdoll.skin,a.config.ragdoll.sculpt??[]);this.view.invalidate?.();return a.config.ragdoll.sculpt??[];}
 setPartOverride(actorId,partId,{shape,limits}={}){
  const a=this.actors.get(actorId);if(!a||!a.rig.parts.has(partId))throw new Error('Часть не найдена');
  if(shape!==undefined){const shapes={...(a.config.shapes??{}),[partId]:shape??{}};a.config=characterConfig(a.config.profile,{...a.config,shapes});a.rig.setShape(partId,{scale:a.config.shapes?.[partId]?.scale??[1,1,1],offset:a.config.shapes?.[partId]?.offset??[0,0,0]});}
  if(limits!==undefined){const all={...(a.config.limits??{}),[partId]:limits??{}};a.config=characterConfig(a.config.profile,{...a.config,limits:all});const l=a.config.limits?.[partId];const base=baseLimits(a,partId);a.rig.setLimits(partId,l?{bounds:l.bounds??base.bounds,hinge:l.hinge??base.hinge,angle:l.angle??base.angle}:base);}
  this.view.invalidate?.();return a.config;
 }
 exportProps(){return this.objects.map(o=>({id:o.id,position:o.mesh.position.toArray(),rotation:o.mesh.quaternion.toArray(),...(o.assetId?{assetId:o.assetId,height:o.height,collision:o.collision,collisionShape:o.collisionShape??'mesh',...(o.size?{size:[...o.size],...(o.color?{color:o.color}:{})}:{})}:{})}));}
 setCollisionMode(mode){for(const a of this.actors.values())a.rig.setCollisionMode(mode);this.collisionMode=mode;}
 setStage(name,items=[]){clearAttachmentJoints(this);if(name!==this.stage)this.attachments=[];if(this.view.renderer)this.view.renderer.shadowMap.needsUpdate=true;if(!STAGES[name])throw new Error('Неизвестная сцена');for(const o of this.objects){for(const body of new Set(o.bodies.values()))this.world.removeRigidBody(body);this.view.scene.remove(o.mesh);disposeAsset(o.mesh);}this.objects=[];this.stage=name;
  for(const p of STAGES[name]){const bodies=new Map();{const body=this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...p.position));for(const part of p.parts??[{size:p.size,position:[0,0,0]}])this.world.createCollider(RAPIER.ColliderDesc.cuboid(...part.size.map(x=>x/2)).setTranslation(...part.position).setFriction(.85).setCollisionGroups(0x0001fffe),body);for(const a of this.actors.values())bodies.set(a.id,body);}const mesh=new THREE.Mesh(propGeometry(p),new THREE.MeshStandardMaterial({color:p.color??'#738471',roughness:.8}));mesh.position.set(...p.position);mesh.castShadow=true;mesh.receiveShadow=true;const id=`prop-${this.objects.length+1}`;mesh.userData.entityId=id;this.view.scene.add(mesh);this.objects.push({id,bodies,mesh,definition:p});}for(const item of items.filter(x=>x.assetId))this.assetLibrary.create(item);rebuildAttachments(this);
 }
 refreshAttachments(){rebuildAttachments(this);}
 removeAssets(ids){clearAttachmentJoints(this);for(const o of this.objects.filter(o=>o.assetId&&ids.includes(o.id))){for(const body of new Set(o.bodies.values()))this.world.removeRigidBody(body);this.view.scene.remove(o.mesh);disposeAsset(o.mesh);}this.objects=this.objects.filter(o=>!o.assetId||!ids.includes(o.id));rebuildAttachments(this);this.view.renderer.shadowMap.needsUpdate=true;}
 propTargets(){return this.objects.filter(o=>o.definition.seat).map(o=>({id:o.id,name:o.definition.name??'Стул',seat:new THREE.Vector3(...o.definition.seat).applyQuaternion(o.mesh.quaternion).add(o.mesh.position).toArray(),forward:new THREE.Vector3(...o.definition.forward).applyQuaternion(o.mesh.quaternion).toArray()}));}
 restoreProps(items){if(this.attachments.length)this.settleSteps=24;if(this.view.renderer)this.view.renderer.shadowMap.needsUpdate=true;for(const item of items??[]){const o=this.objects.find(o=>o.id===item.id);if(!o)continue;o.mesh.position.fromArray(item.position);o.mesh.quaternion.fromArray(item.rotation).normalize();for(const body of o.bodies.values()){body.setTranslation(o.mesh.position,true);body.setRotation(o.mesh.quaternion,true);}}}
 applyPlacementPreview(data){for(const a of data.actors)this.actors.get(a.id).rig.restore(a.pose);this.restoreProps(data.props.items);this.view.sync();}
 applyPlacement(data,ids){this.validate(data);for(const a of data.actors)if(ids.includes(a.id)){const runtime=this.actors.get(a.id);runtime.rig.restore(a.pose);runtime.rig.stiffness=a.physics?.stiffness??.45;runtime.rig.gravity=a.physics?.gravity??9.81;runtime.rig.poseHold=a.physics?.poseHold??0;applyLiving(runtime.rig,a.physics);runtime.motion.clip=structuredClone(a.motion);runtime.keys=structuredClone(a.keyframes??(a.id==='actor-1'?data.keyframes:[])??[]);runtime.graph=structuredClone(a.poseGraph??graphFromKeys(runtime.keys));}this.restoreProps(data.props.items);this.view.sync();}
 captureKey(){const g=this.graph,tail=graphKeys(g);const last=g.nodes.find(n=>n.id===g.start);let end=last;while(end&&g.edges.some(e=>e.from===end.id))end=g.nodes.find(n=>n.id===g.edges.find(e=>e.from===end.id).to);addPose(g,snapshotFrame(this.rig,this.rig.creature?null:this.view.handPoses),end?.id);this.keys=graphKeys(g);return this.keys.length;}

 export({includeWorkspace=true}={}){const v=this.view;return {format:'pose-lab-scene',version:1,units:'metres',upAxis:'Y',activeActor:this.activeId,settings:{collisionMode:this.collisionMode,crossCollisions:this.crossCollisions,...(v.sunDirection?{sun:v.sunDirection()}:{}),renderQuality:v.renderQuality??'quality'},actors:[...this.actors.values()].map(a=>{const state=v.actorViews.get(a.id);return {id:a.id,name:a.name,character:structuredClone(a.config),rig:a.rig.rigId,appearance:{variant:state.variant,material:state.style,...(state.indexColor?{indexColor:state.indexColor}:{}),avatar:state.avatarId??'',hands:structuredClone(state.handPoses)},physics:{stiffness:a.rig.stiffness,gravity:a.rig.gravity,poseHold:a.rig.poseHold??0,softLimits:a.rig.softLimits!==false,tone:a.rig.tone??LIVING_DEFAULTS.tone,balance:!!a.rig.balance,brace:!!a.rig.brace},pose:a.rig.snapshot(),motion:structuredClone(a.motion.clip),playhead:a.motion.time,keyframes:structuredClone(a.keys),poseGraph:structuredClone(a.graph??graphFromKeys(a.keys))};}),props:{preset:this.stage,items:this.exportProps()},camera:captureCamera(this),attachments:structuredClone(this.attachments),...(includeWorkspace?{workspace:structuredClone(this.workspace)}:{}),shot:{prompt:this.prompt},keyframes:structuredClone(this.keys)};}
 validate(data){
  upgradeSceneData(data,a=>characterDefinition(a.character??characterConfig()));
  if(data?.format!=='pose-lab-scene'||data.version!==1||data.units!=='metres'||data.upAxis!=='Y'||!Array.isArray(data.actors)||data.actors.length<1||data.actors.length>8||new Set(data.actors.map(a=>a.id)).size!==data.actors.length)throw new Error('Некорректная сцена');
  for(const a of data.actors){if(!/^actor-[1-9][0-9]*$/.test(a.id)||typeof a.name!=='string'||a.name.length>120)throw new Error('Некорректный персонаж');const def=characterDefinition(a.character??characterConfig()),ids=def.creature?[def.id]:SUPPORTED_RIG_IDS;if(!ids.includes(a.rig)||!['block','anatomical'].includes(a.appearance?.variant)||!['ceramic','regions','wire',ACTOR_COLOR_STYLE].includes(a.appearance?.material))throw new Error('Неподдерживаемый персонаж');if(a.appearance.indexColor!==undefined&&!validActorColor(a.appearance.indexColor))throw new Error('Некорректный цвет персонажа');if(a.appearance.hands){validateHand(a.appearance.hands.handL);validateHand(a.appearance.hands.handR);}if(a.appearance.avatar&&(!this.avatars?.valid(a.appearance.avatar)||def.creature))throw new Error('Неподдерживаемая модель персонажа');const pose=a.pose;if(pose?.version!==1||pose.rig!==undefined&&!ids.includes(pose.rig)||!Array.isArray(pose.parts)||pose.parts.length!==def.parts.length||new Set(pose.parts.map(p=>p.id)).size!==def.parts.length)throw new Error('Некорректная поза');for(const p of pose.parts)if(!def.parts.some(d=>d.id===p.id)||!Array.isArray(p.p)||p.p.length!==3||!p.p.every(x=>Number.isFinite(x)&&Math.abs(x)<=100)||!Array.isArray(p.q)||p.q.length!==4||!p.q.every(Number.isFinite)||Math.abs(Math.hypot(...p.q)-1)>.02||typeof p.pinned!=='boolean')throw new Error('Некорректная часть тела');validateClip(a.motion,def.parts,ids);if(a.poseGraph)validateGraph(a.poseGraph,a.rig,def.parts);const keys=a.keyframes??data.keyframes??[];if(!Array.isArray(keys)||keys.length>1801)throw new Error('Некорректные ключи');if(keys.length)validateClip({...a.motion,frames:keys.length===1?[keys[0],{...keys[0],time:2}]:keys},def.parts,ids);}
  if(!STAGES[data.props?.preset])throw new Error('Неподдерживаемая сцена');if(data.props.items!==undefined){const items=data.props.items;if(!Array.isArray(items)||items.length<STAGES[data.props.preset].length||items.length>128||new Set(items.map(o=>o.id)).size!==items.length)throw new Error('Некорректные предметы сцены');for(const o of items)if(!/^prop-[1-9][0-9]*$/.test(o.id)||!Array.isArray(o.position)||o.position.length!==3||!o.position.every(x=>Number.isFinite(x)&&Math.abs(x)<=100)||!Array.isArray(o.rotation)||o.rotation.length!==4||!o.rotation.every(Number.isFinite)||Math.abs(Math.hypot(...o.rotation)-1)>.02)throw new Error('Некорректное положение предмета');for(const o of items)if(o.assetId){if(!this.assetLibrary)throw new Error('Библиотека ассетов не установлена');this.assetLibrary.validate(o);}else if(Number(o.id.slice(5))>STAGES[data.props.preset].length)throw new Error('Неизвестный предмет сцены');for(let i=1;i<=STAGES[data.props.preset].length;i++)if(!items.some(o=>o.id===`prop-${i}`&&!o.assetId))throw new Error('Отсутствует предмет окружения');}
  if(data.settings?.crossCollisions!==undefined&&typeof data.settings.crossCollisions!=='boolean')throw new Error('Некорректные межперсонажные контакты');if(data.settings?.sun!==undefined&&(!Array.isArray(data.settings.sun)||data.settings.sun.length!==3||!data.settings.sun.every(Number.isFinite)||Math.hypot(...data.settings.sun)<.5||Math.hypot(...data.settings.sun)>1.5))throw new Error('Некорректное направление света');
  if(data.settings&&(!['all','environment','off'].includes(data.settings.collisionMode)||!['quality','fast'].includes(data.settings.renderQuality)))throw new Error('Некорректные настройки производительности');
  for(const a of data.actors)if(a.physics&&(!Number.isFinite(a.physics.stiffness)||a.physics.stiffness<0||a.physics.stiffness>1||!Number.isFinite(a.physics.gravity)||a.physics.gravity<0||a.physics.gravity>20||a.physics.poseHold!==undefined&&!(a.physics.poseHold>=0&&a.physics.poseHold<=1)||a.physics.tone!==undefined&&!(a.physics.tone>=0&&a.physics.tone<=1)||['softLimits','balance','brace'].some(k=>a.physics[k]!==undefined&&typeof a.physics[k]!=='boolean')))throw new Error('Некорректные настройки физики');
  validateCamera(data.camera);validateAttachments(data);validateWorkspace(this,data.workspace);return data;
 }
 restore(data){this.validate(data);this.setStage('empty');const ids=new Set(data.actors.map(a=>a.id));for(const [id,old]of this.actors)if(!ids.has(id)){this.view.removeActor(id);old.rig.dispose();this.actors.delete(id);}
  for(const a of data.actors){const config=characterConfig(a.character?.profile??'adult',a.character??{});let runtime=this.actors.get(a.id);if(runtime&&JSON.stringify(runtime.config)!==JSON.stringify(config)){this.view.removeActor(a.id);runtime.rig.dispose();this.actors.delete(a.id);runtime=null;}
   if(!runtime){const rig=new Ragdoll(characterDefinition(config),this.world);this.bindRig(rig);runtime={id:a.id,rig,motion:new MotionController(rig),config};this.actors.set(a.id,runtime);const state=this.view.addActor(rig,a.id);if(state&&(config.ragdoll?.skin||config.ragdoll?.sculpt))this.view.rebuildSkin?.(state,config.ragdoll.skin,config.ragdoll.sculpt??[]);}runtime.name=repairLegacyLabel(a.name);runtime.keys=structuredClone(a.keyframes??data.keyframes??[]);runtime.graph=structuredClone(a.poseGraph??graphFromKeys(runtime.keys));runtime.rig.restore(a.pose);runtime.rig.stiffness=a.physics?.stiffness??.45;runtime.rig.gravity=a.physics?.gravity??9.81;runtime.rig.poseHold=a.physics?.poseHold??0;applyLiving(runtime.rig,a.physics);runtime.motion.load({...a.motion,name:repairLegacyLabel(a.motion.name)});runtime.motion.time=Math.max(0,Math.min(Number(a.playhead)||0,runtime.motion.duration));this.view.activateActor(a.id);for(const id of ['handL','handR'])this.view.handPoses[id]=structuredClone(a.appearance.hands?.[id]??handPreset());this.view.actorViews.get(a.id).indexColor=a.appearance.indexColor;this.view.setVariant(a.appearance.variant);this.view.applyStyle(a.appearance.material);this.avatars?.set(a.id,a.appearance.avatar??'');
  }
  this.setCollisionMode(data.settings?.collisionMode??'all');this.setCrossCollisions(data.settings?.crossCollisions??false);this.view.setRenderQuality?.(data.settings?.renderQuality??'quality');this.view.setSun?.(data.settings?.sun??this.view.sunDefault);
  this.activate(ids.has(data.activeActor)?data.activeActor:data.actors[0].id);this.setStage(data.props.preset,data.props.items??[]);this.restoreProps(data.props.items);applyCamera(this,data.camera);this.workspace=structuredClone(data.workspace??emptyWorkspace());this.attachments=structuredClone(data.attachments??[]);rebuildAttachments(this);this.settleSteps=0;this.prompt=typeof data.shot?.prompt==='string'?data.shot.prompt.slice(0,8000):'';
 }
 renderFrame(pass='beauty',width=null){
  const v=this.view,c=v.camera,r=v.renderer;const [a,b]=this.aspect.split(':').map(Number);let height;if(width===null)[width,height]=this.outputSize??frameDimensions(this.aspect);else {if(b>a)width=Math.round(width*a/b);height=Math.round(width*b/a);}
  const state={pixelRatio:r.getPixelRatio(),aspect:c.aspect,fov:c.fov,background:v.scene.background,override:v.scene.overrideMaterial,grid:v.grid.visible,markers:v.markers.visible,gizmo:v.gizmo.getHelper().visible,floor:v.floor.visible,ring:v.stageRing.visible,selected:v.selected,extras:[],markerStates:[...v.actorViews.values()].map(s=>[s.markers,s.markers.visible])};for(const o of v.scene.children)if(o.userData.editorOverlay){state.extras.push([o,o.visible]);o.visible=false;}
  let override=null;
  try{
   v.select(null);v.grid.visible=false;v.markers.visible=false;v.gizmo.getHelper().visible=false;v.stageRing.visible=false;for(const state of v.actorViews.values()){state.pinMarkers.forEach(p=>p.visible=false);state.markers.visible=false;}v.dragLine.visible=false;
   c.aspect=width/height;if(c.aspect>state.aspect)c.fov=THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(state.fov)/2)*state.aspect/c.aspect));c.updateProjectionMatrix();r.setPixelRatio(1);r.setSize(width,height,false);
   if(pass==='silhouette'){v.scene.background=new THREE.Color('black');v.floor.visible=false;override=new THREE.MeshBasicMaterial({color:'white',toneMapped:false});v.scene.overrideMaterial=override;}
   if(pass==='depth'){v.scene.background=new THREE.Color('black');override=new THREE.ShaderMaterial({vertexShader:`
    #include <common>
    #include <morphtarget_pars_vertex>
    #include <skinning_pars_vertex>
    varying float viewDepth;
    void main(){
     #include <skinbase_vertex>
     #include <begin_vertex>
     #include <morphinstance_vertex>
     #include <morphtarget_vertex>
     #include <skinning_vertex>
     vec4 p=modelViewMatrix*vec4(transformed,1.0);viewDepth=-p.z;gl_Position=projectionMatrix*p;
    }`,fragmentShader:'varying float viewDepth;void main(){float d=1.0-clamp((viewDepth-1.0)/7.0,0.0,1.0);gl_FragColor=vec4(vec3(d),1.0);}'});v.scene.overrideMaterial=override;}
   r.render(v.scene,c);return r.domElement.toDataURL('image/png');
  }finally{c.aspect=state.aspect;c.fov=state.fov;c.updateProjectionMatrix();v.scene.background=state.background;v.scene.overrideMaterial=state.override;v.grid.visible=state.grid;v.markers.visible=state.markers;v.gizmo.getHelper().visible=state.gizmo;v.floor.visible=state.floor;v.stageRing.visible=state.ring;v.select(state.selected);for(const [o,visible]of [...state.extras,...state.markerStates])o.visible=visible;override?.dispose();r.setPixelRatio(state.pixelRatio);v.resize();v.sync();}
 }
}
