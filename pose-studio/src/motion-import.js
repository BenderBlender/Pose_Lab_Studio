import {AnimationMixer,LoopOnce,Matrix4,Quaternion,Vector3} from 'three';
import {validateClip} from './motion.js';
// File interchange only. No ActionForge source or private API is used.
// Mixamo, Unreal/Quaternius and plain Blender names. Neck, clavicles and toes
// are optional: without them those joints stay at rest.
const aliases={pelvis:['hips','pelvis'],spine:['spine','spine01'],chest:['spine2','spine03','chest'],head:['head'],
 upperArmL:['leftarm','upperarml'],forearmL:['leftforearm','lowerarml','forearml'],handL:['lefthand','handl'],thighL:['leftupleg','thighl'],shinL:['leftleg','calfl','shinl'],footL:['leftfoot','footl'],
 upperArmR:['rightarm','upperarmr'],forearmR:['rightforearm','lowerarmr','forearmr'],handR:['righthand','handr'],thighR:['rightupleg','thighr'],shinR:['rightleg','calfr','shinr'],footR:['rightfoot','footr'],
 neck:['neck','neck01','neck1'],clavicleL:['leftshoulder','claviclel','shoulderl'],clavicleR:['rightshoulder','clavicler','shoulderr'],toesL:['lefttoebase','balll','toel','toesl'],toesR:['righttoebase','ballr','toer','toesr']};
// Blender Rigify: deforming DEF- bones first, then the metarig names.
const rigify={pelvis:['defspine','spine'],spine:['defspine001','spine001'],chest:['defspine003','spine003'],neck:['defspine004','spine004'],head:['defspine006','spine006'],
 ...Object.fromEntries(['L','R'].flatMap(s=>{const l=s.toLowerCase();return [['clavicle'+s,['defshoulder'+l,'shoulder'+l]],['upperArm'+s,['defupperarm'+l,'upperarm'+l]],['forearm'+s,['defforearm'+l,'forearm'+l]],['hand'+s,['defhand'+l,'hand'+l]],['thigh'+s,['defthigh'+l,'thigh'+l]],['shin'+s,['defshin'+l,'shin'+l]],['foot'+s,['deffoot'+l,'foot'+l]],['toes'+s,['deftoe'+l,'toe'+l]]];}))};
const OPTIONAL=['neck','clavicleL','clavicleR','toesL','toesR'];
const nameKey=name=>name.toLowerCase().replace(/^.*mixamorig[:_]?/,'').replace(/[^a-z0-9]/g,'');
const pos=b=>b.getWorldPosition(new Vector3()),rot=b=>b.getWorldQuaternion(new Quaternion());
export function resolveHumanoid(root){const nodes=[];root.traverse(o=>{if(o.isBone)nodes.push(o);});const keys=new Set(nodes.map(o=>nameKey(o.name))),table=keys.has('defspine006')||keys.has('spine006')?rigify:aliases,map={};for(const [id,names]of Object.entries(table))map[id]=names.map(n=>nodes.find(o=>nameKey(o.name)===n)).find(Boolean);for(const id of OPTIONAL)if(!map[id])delete map[id];const missing=Object.keys(table).filter(id=>!OPTIONAL.includes(id)&&!map[id]);if(missing.length)throw new Error('Не распознан скелет. Нужен Mixamo, Unreal/ActionForge или Rigify из Blender. Не найдены: '+missing.join(', '));return map;}
function limbFrame(direction){const y=direction.clone().negate().normalize(),z=new Vector3(0,0,1).addScaledVector(y,-y.z);if(z.lengthSq()<1e-6)z.set(1,0,0).addScaledVector(y,-y.x);z.normalize();const x=new Vector3().crossVectors(y,z).normalize();z.crossVectors(x,y);return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z));}
function handFrame(bone,side,correction,fallback){
 const fingers={};bone.traverse(b=>{const n=b.name.toLowerCase();if(!b.isBone||!/(?:_0?1_[lr]$|1$)/.test(n))return;for(const name of ['index','middle','pinky'])if(n.includes(name)||name==='pinky'&&n.includes('little'))fingers[name]=b;});
 if(!fingers.index||!fingers.middle||!fingers.pinky)return limbFrame(fallback);
 const y=pos(bone).sub(pos(fingers.middle)).applyQuaternion(correction).normalize();
 const x=pos(fingers.index).sub(pos(fingers.pinky)).applyQuaternion(correction).multiplyScalar(side==='L'?1:-1);x.addScaledVector(y,-x.dot(y)).normalize();
 if(x.lengthSq()<.5||y.lengthSq()<.5)return limbFrame(fallback);
 const z=new Vector3().crossVectors(x,y).normalize();x.crossVectors(y,z);
 return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z));
}
export function retargetHumanoid(root,animation,rig,{name=animation?.name||'Импорт движения',origin=[0,0,0],inPlace=false,fps=30}={}){
 if(rig.creature)throw new Error('Перенос рассчитан на человекоподобного персонажа');
 if(!animation||!Number.isFinite(animation.duration)||animation.duration<=0||animation.duration>60)throw new Error('Нужен клип длительностью от 0 до 60 секунд');
 if(!Number.isFinite(fps)||fps<1||fps>60)throw new Error('Частота импорта должна быть от 1 до 60 кадров/с');
 const {bones,rest,correction,offsets,defs,scale}=calibrateHumanoid(root,rig);
 const mixer=new AnimationMixer(root),action=mixer.clipAction(animation);action.setLoop(LoopOnce,1);action.clampWhenFinished=true;action.play();
 const frames=[],count=Math.ceil(animation.duration*fps),restRoot=rest.pelvis.p.clone().applyQuaternion(correction);let firstRoot;
 try{for(let i=0;i<=count;i++){const time=Math.min(i/fps,animation.duration);mixer.setTime(time);root.updateMatrixWorld(true);const p=pos(bones.pelvis).applyQuaternion(correction);firstRoot??=p.clone();const world={};for(const d of rig.defs)world[d.id]=bones[d.id]?correction.clone().multiply(rot(bones[d.id])).multiply(offsets[d.id]).normalize():world[d.parent].clone();const rotations={};for(const d of rig.defs)rotations[d.id]=(d.parent?world[d.parent].clone().invert().multiply(world[d.id]):world[d.id]).normalize().toArray();frames.push({time,root:[origin[0]+(inPlace?0:(p.x-firstRoot.x)*scale),defs.pelvis.p[1]+(p.y-restRoot.y)*scale,origin[2]+(inPlace?0:(p.z-firstRoot.z)*scale)],rotations});}}
 finally{mixer.stopAllAction();mixer.uncacheRoot(root);}
 return validateClip({format:'pose-lab-motion',version:1,rig:rig.rigId,units:'metres',upAxis:'Y',name:name.slice(0,200),source:{type:'file',skeleton:'humanoid',fps,scale},frames},rig.defs,[rig.rigId]);
}

export function calibrateHumanoid(root,rig){
 // Recover the real bind pose when a GLB is saved at an animated frame.
 root.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.pose();});root.updateMatrixWorld(true);
 const bones=resolveHumanoid(root),rest=Object.fromEntries(Object.entries(bones).map(([k,b])=>[k,{p:pos(b),q:rot(b)}]));
 const up=new Vector3(0,1,0),forward=new Vector3();root.traverse(o=>{const n=nameKey(o.name);if(['lefttoebase','balll','toel','deftoel','righttoebase','ballr','toer','deftoer'].includes(n))forward.add(pos(o).sub(rest[/left|balll|toel$/.test(n)?'footL':'footR'].p));});forward.y=0;
 if(forward.lengthSq()<1e-8)forward.crossVectors(rest.thighR.p.clone().sub(rest.thighL.p),up);forward.normalize();const right=new Vector3().crossVectors(up,forward).normalize();
 // POSE/LAB's L label is the negative-X side. Match spatial sides of the source.
 if(rest.thighL.p.clone().sub(rest.thighR.p).dot(right)>0)for(const prefix of ['clavicle','upperArm','forearm','hand','thigh','shin','foot','toes']){if(!bones[prefix+'L']||!bones[prefix+'R'])continue;[bones[prefix+'L'],bones[prefix+'R']]=[bones[prefix+'R'],bones[prefix+'L']];[rest[prefix+'L'],rest[prefix+'R']]=[rest[prefix+'R'],rest[prefix+'L']];}
 if(right.lengthSq()<.5||up.lengthSq()<.5||forward.lengthSq()<.5)throw new Error('Некорректная исходная поза скелета');
 const basis=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right,up,forward)),correction=basis.clone().invert();
 const ends={upperArmL:'forearmL',forearmL:'handL',upperArmR:'forearmR',forearmR:'handR',thighL:'shinL',shinL:'footL',thighR:'shinR',shinR:'footR'};
 const offsets={};for(const d of rig.defs){if(!bones[d.id])continue;let q=new Quaternion();if(ends[d.id])q=limbFrame(rest[ends[d.id]].p.clone().sub(rest[d.id].p).applyQuaternion(correction));if(d.id.startsWith('hand'))q=handFrame(bones[d.id],d.id.slice(-1),correction,rest[d.id].p.clone().sub(rest[d.parent].p).applyQuaternion(correction));offsets[d.id]=rest[d.id].q.clone().invert().multiply(basis).multiply(q);}
 const sourceLeg=rest.thighL.p.distanceTo(rest.shinL.p)+rest.shinL.p.distanceTo(rest.footL.p);
 const defs=Object.fromEntries(rig.defs.map(d=>[d.id,d]));const targetLeg=new Vector3(...defs.thighL.anchor).distanceTo(new Vector3(...defs.shinL.anchor))+new Vector3(...defs.shinL.anchor).distanceTo(new Vector3(...defs.footL.anchor));
 if(sourceLeg<1e-6)throw new Error('Нулевая длина ноги в исходном скелете');const scale=targetLeg/sourceLeg;
 return {bones,rest,correction,offsets,defs,scale};
}
