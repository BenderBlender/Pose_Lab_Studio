import {Quaternion,Vector3} from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {validAspect,frameDimensions} from './camera-frame.js';
const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<100);
export function validateCamera(c){
 if(!c||!vector(c.position,3)||!vector(c.target,3)||!Number.isFinite(c.fov)||c.fov<10||c.fov>100||!validAspect(c.aspect)||c.roll!==undefined&&(!Number.isFinite(c.roll)||Math.abs(c.roll)>180))throw new Error('Некорректная камера');
 if(c.outputSize!==undefined&&(!Array.isArray(c.outputSize)||c.outputSize.length!==2||!c.outputSize.every(n=>Number.isInteger(n)&&n>=64&&n<=8192)||Math.abs(c.outputSize[0]/c.outputSize[1]-c.aspect.split(':').reduce((a,b)=>Number(a)/Number(b)))>.01))throw new Error('Размер кадра: 64–8192 пикселя, с соответствующим соотношением сторон');
 if(c.matteOpacity!==undefined&&(!Number.isFinite(c.matteOpacity)||c.matteOpacity<0||c.matteOpacity>1)||c.frameVisible!==undefined&&typeof c.frameVisible!=='boolean')throw new Error('Некорректная шторка');
 return c;
}
export function captureCamera(project){const v=project.view;return {position:v.camera.position.toArray(),target:v.controls.target.toArray(),fov:v.camera.fov,roll:v.cameraRoll??0,aspect:project.aspect,outputSize:project.outputSize??frameDimensions(project.aspect),matteOpacity:project.matteOpacity??.55,frameVisible:project.frameVisible!==false};}
export function applyCamera(project,c){validateCamera(c);const v=project.view;v.navigation?.setEnabled(false);v.camera.position.fromArray(c.position);v.controls.target.fromArray(c.target);v.camera.fov=c.fov;v.cameraRoll=c.roll??0;v.camera.updateProjectionMatrix();v.controls.update();v.camera.rotateZ(v.cameraRoll*Math.PI/180);project.aspect=c.aspect;project.outputSize=c.outputSize??frameDimensions(c.aspect);project.matteOpacity=c.matteOpacity??.55;project.frameVisible=c.frameVisible!==false;project.cameraFrame?.update();}
export function emptyWorkspace(){return {cameras:[],shots:[],memories:[]};}
export function validateWorkspace(project,data){
 if(data===undefined)return;
 if(data.resetScene!==undefined){if(data.resetScene?.workspace!==undefined)throw new Error('Вложенное исходное состояние не поддерживается');project.validate(data.resetScene);}
 for(const key of ['cameras','shots','memories'])if(!Array.isArray(data[key])||data[key].length>24)throw new Error('Некорректная библиотека постановок');
 for(const key of ['cameras','shots']){const ids=new Set();for(const entry of data[key]){if(typeof entry.id!=='string'||ids.has(entry.id)||typeof entry.name!=='string'||entry.name.length>120)throw new Error('Некорректная запись библиотеки');ids.add(entry.id);}}
 for(const entry of data.cameras)validateCamera(entry.camera);
 for(const shot of data.shots){if(shot.scene?.workspace!==undefined)throw new Error('Вложенные шоты не поддерживаются');project.validate(shot.scene);if(shot.image!==undefined&&(typeof shot.image!=='string'||shot.image.length>180000||!shot.image.startsWith('data:image/')))throw new Error('Некорректное превью шота');}
 for(const m of data.memories)if(typeof m.actorId!=='string'||typeof m.name!=='string'||m.name.length>120||!m.scene||m.scene.workspace!==undefined)throw new Error('Некорректная память поз');else project.validate(m.scene);
}
// A shot stores the staging, not a recursive copy of the shot library or a generated clip.
export function captureStaging(project){const scene=project.export({includeWorkspace:false});scene.keyframes=[];for(const a of scene.actors){a.keyframes=[];delete a.poseGraph;a.playhead=0;const f=structuredClone(a.motion.frames[0]);a.motion={...a.motion,frames:[{...f,time:0},{...structuredClone(f),time:1}]};}return scene;}
export function validateAttachments(scene){
 const attachments=scene.attachments??[];
 if(!Array.isArray(attachments)||attachments.length>64)throw new Error('Слишком много привязок');
 const sources=new Set();
 for(const x of attachments){const a=scene.actors.find(a=>a.id===x.actorId),key=`${x.actorId}:${x.partId}`,limb=x.targetActorId!==undefined;if(!a?.pose.parts.some(p=>p.id===x.partId)||(limb?typeof x.targetPartId!=='string'||x.propId!==undefined||x.targetActorId===x.actorId&&x.targetPartId===x.partId||!scene.actors.find(t=>t.id===x.targetActorId)?.pose.parts.some(p=>p.id===x.targetPartId):!scene.props.items?.some(p=>p.id===x.propId))||sources.has(key)||!vector(x.position,3)||!vector(x.rotation,4)||Math.abs(Math.hypot(...x.rotation)-1)>.02||typeof x.rotate!=='boolean'||x.contacts!==undefined&&typeof x.contacts!=='boolean'||x.kind!==undefined&&!['point','rope'].includes(x.kind)||x.kind==='rope'&&(!Number.isFinite(x.distance)||x.distance<.01||x.distance>20))throw new Error('Некорректная привязка');sources.add(key);}
}
// The other end of an attachment: a prop, or a body part (Ragdoll «Attach» limb to limb).
export function attachmentTarget(project,x){if(x.targetActorId!==undefined)return project.actors.get(x.targetActorId)?.rig.parts.get(x.targetPartId)?.body??null;return project.objects.find(o=>o.id===x.propId)?.bodies.values().next().value??null;}
export function attachmentLabel(project,x){const part=(actor,id)=>project.actors.get(actor)?.rig.parts.get(id)?.def.label??id;return x.targetActorId!==undefined?`${x.targetActorId===x.actorId?'':project.actors.get(x.targetActorId)?.name+' · '}${part(x.targetActorId,x.targetPartId)}`:(project.objects.find(o=>o.id===x.propId)?.definition.name??x.propId);}
export function clearAttachmentJoints(project){for(const joint of project.attachmentJoints??[])if(joint.isValid())project.world.removeImpulseJoint(joint,true);project.attachmentJoints=[];}
export function rebuildAttachments(project){
 clearAttachmentJoints(project);
 project.attachments=project.attachments.filter(x=>project.actors.get(x.actorId)?.rig.parts.has(x.partId)&&(x.targetActorId!==undefined?!!attachmentTarget(project,x):project.objects.some(o=>o.id===x.propId)));
 for(const x of project.attachments){const r=project.actors.get(x.actorId).rig,part=r.parts.get(x.partId),body=attachmentTarget(project,x);
  if(!body)continue;const anchor=new Vector3(...x.position),q=new Quaternion(...x.rotation);
  const data=x.kind==='rope'?RAPIER.JointData.rope(x.distance,anchor,new Vector3()):x.rotate?RAPIER.JointData.fixed(anchor,q,new Vector3(),new Quaternion()):RAPIER.JointData.spherical(anchor,new Vector3());
  const joint=project.world.createImpulseJoint(data,body,part.body,true);joint.setContactsEnabled(x.contacts??false);project.attachmentJoints.push(joint);
 }
}
// Ragdoll «Attach»: one body part held to another (the same or another
// character), keeping their current relative placement.
export function attachParts(project,actorId,partId,targetActorId,targetPartId,rotate=true){
 const rig=project.actors.get(actorId)?.rig,p=rig?.parts.get(partId),t=project.actors.get(targetActorId)?.rig.parts.get(targetPartId);
 if(!p||!t||p===t)throw new Error('Выбери две разные части тела');
 if(actorId===targetActorId&&(p.def.parent===targetPartId||t.def.parent===partId))throw new Error('Эти части уже соединены суставом');
 if(p.pinned)rig.togglePin(partId);
 const inv=new Quaternion().copy(t.body.rotation()).invert();
 const x={actorId,partId,targetActorId,targetPartId,rotate,kind:'point',contacts:false,position:new Vector3().copy(p.body.translation()).sub(t.body.translation()).applyQuaternion(inv).toArray(),rotation:inv.multiply(new Quaternion().copy(p.body.rotation())).normalize().toArray()};
 project.attachments=project.attachments.filter(a=>a.actorId!==actorId||a.partId!==partId);project.attachments.push(x);rebuildAttachments(project);return x;
}
export function attachPart(project,actorId,partId,propId,rotate=true,{kind='point',distance=1,contacts=false}={}){
 const r=project.actors.get(actorId)?.rig,p=r?.parts.get(partId),o=project.objects.find(o=>o.id===propId);
 if(!p||!o||o.loading)throw new Error('Выбери часть тела и предмет окружения');
 if(!['point','rope'].includes(kind)||kind==='rope'&&(!Number.isFinite(distance)||distance<.01||distance>20))throw new Error('Длина подвеса: 0,01–20 м');
 if(p.pinned)r.togglePin(partId);
 const inv=o.mesh.quaternion.clone().invert();
 const x={actorId,partId,propId,rotate,kind,distance,contacts,position:new Vector3().copy(p.body.translation()).sub(o.mesh.position).applyQuaternion(inv).toArray(),rotation:inv.multiply(new Quaternion().copy(p.body.rotation())).toArray()};
 if(kind==='rope')x.position=[0,0,0];
 project.attachments=project.attachments.filter(x=>x.actorId!==actorId||x.partId!==partId);project.attachments.push(x);rebuildAttachments(project);return x;
}
