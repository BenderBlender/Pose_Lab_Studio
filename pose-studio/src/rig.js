import {Vector3, Quaternion, Euler} from 'three';
// Dimensions in metres. Local +Y runs along each segment; +Z faces forward.
// v4 adds a neck, shoulder girdles and toes. Every part shared with v3 keeps
// its v3 rest position and anchor, so v3 poses and clips convert exactly.
export const PARTS = [
 { id:'pelvis', label:'Таз', p:[0,1.02,0], size:[.175,.14,.12], mass:10, shape:'ellipsoid' },
 { id:'spine', label:'Поясница', p:[0,1.205,0], size:[.115,.14,.095], mass:6, parent:'pelvis', anchor:[0,1.12,0], bounds:[[-35,35],[-35,35],[-30,30]], shape:'ellipsoid' },
 { id:'chest', label:'Грудная клетка', p:[0,1.405,0], size:[.19,.205,.115], mass:14, parent:'spine', anchor:[0,1.29,0], bounds:[[-25,25],[-30,30],[-25,25]], shape:'ellipsoid' },
 { id:'neck', label:'Шея', p:[0,1.56,0], size:[.042,.045,.042], mass:1.4, parent:'chest', anchor:[0,1.52,0], bounds:[[-30,35],[-40,40],[-22,22]], shape:'neck', damping:.35 },
 { id:'head', label:'Голова', p:[0,1.755,0], size:[.095,.145,.105], mass:5, parent:'neck', anchor:[0,1.60,0], bounds:[[-25,25],[-35,35],[-20,20]], shape:'head', noContact:['chest'] },
 ...[-1,1].flatMap(s=> { const side=s<0?'L':'R', label=s<0?'Левая':'Правая'; return [
  {id:`clavicle${side}`,label:`${s<0?'Левое':'Правое'} плечо · ключица`,p:[s*.12,1.48,0],size:[.024,.09,.024],mass:.9,parent:'chest',anchor:[s*.03,1.47,0],bounds:[[-15,15],[-20,20],s<0?[-28,8]:[-8,28]],axis:[1,0,0],shape:'clavicle',damping:.55,noContact:['neck']},
  {id:`upperArm${side}`,label:`${label} плечевая кость`,p:[s*.210,1.34,0],size:[.058,.15,.058],mass:2.2,parent:`clavicle${side}`,anchor:[s*.210,1.49,0],bounds:[[-155,70],[-85,85],[-165,165]],shape:'limb',noContact:['chest']},
  {id:`forearm${side}`,label:`${label} рука · предплечье`,p:[s*.210,1.065,0],size:[.045,.125,.045],mass:1.4,parent:`upperArm${side}`,anchor:[s*.210,1.19,0],hinge:[-155,0],shape:'limb'},
  {id:`hand${side}`,label:`${label} кисть`,p:[s*.210,.85,0],size:[.04,.083,.025],mass:.5,parent:`forearm${side}`,anchor:[s*.210,.94,0],bounds:[[-65,65],[-180,180],[-25,25]],rotationOrder:'YXZ',shape:'hand'},
  {id:`thigh${side}`,label:`${label} нога · бедро`,p:[s*.11,.755,0],size:[.084,.205,.08],mass:7,parent:'pelvis',anchor:[s*.11,.96,0],bounds:[[-135,40],[-45,45],[-65,65]],shape:'limb'},
  {id:`shin${side}`,label:`${label} голень`,p:[s*.11,.355,0],size:[.058,.195,.055],mass:3.2,parent:`thigh${side}`,anchor:[s*.11,.55,0],hinge:[0,155],shape:'limb'},
  {id:`foot${side}`,label:`${label} стопа`,p:[s*.11,.085,.035],size:[.061,.065,.11],mass:.8,parent:`shin${side}`,anchor:[s*.11,.16,0],bounds:[[-35,45],[-18,18],[-20,20]],shape:'foot'},
  {id:`toes${side}`,label:`${label} пальцы стопы`,p:[s*.11,.045,.165],size:[.05,.024,.045],mass:.2,parent:`foot${side}`,anchor:[s*.11,.045,.125],hinge:[-70,30],shape:'toes',damping:.45}
 ]; })
];
export const PRESETS = {
 neutral:{name:'Нейтральная',root:[0,1.02,0],rot:{upperArmL:[0,0,-12],upperArmR:[0,0,12],forearmL:[-8,0,0],forearmR:[-8,0,0]}},
 contrapposto:{name:'Контрапост',root:[0,1.02,0],rot:{pelvis:[0,0,-6],chest:[0,-12,9],head:[0,18,0],upperArmL:[-20,0,-22],forearmL:[-80,0,0],upperArmR:[-8,0,12],forearmR:[-12,0,0],thighR:[-12,0,15],shinR:[25,0,0],footR:[-10,0,0]}},
 dancer:{name:'Баланс',root:[0,1.03,0],rot:{pelvis:[0,0,-8],spine:[0,0,12],chest:[0,-12,15],head:[0,15,-20],clavicleL:[0,0,-12],upperArmL:[0,0,-138],forearmL:[-15,0,0],upperArmR:[-20,0,85],forearmR:[-20,0,0],thighL:[-65,0,-35],shinL:[110,0,0],footL:[-25,0,0],toesL:[20,0,0]}},
 seated:{name:'Сидя',root:[0,.22,0],rot:{pelvis:[15,0,0],spine:[-15,0,0],chest:[-12,0,0],thighL:[-85,0,-12],shinL:[12,0,0],thighR:[-105,0,18],shinR:[100,0,0],upperArmL:[30,0,-15],forearmL:[-15,0,0],handL:[60,0,0],upperArmR:[-100,0,35],forearmR:[-120,0,0]}},
 reach:{name:'Потянуться',root:[0,1.03,0],rot:{spine:[-12,0,-15],chest:[-10,12,-10],head:[-15,0,10],clavicleL:[0,0,-14],upperArmL:[-128,0,-20],forearmL:[-25,0,0],upperArmR:[-115,0,60],forearmR:[-90,0,0],thighR:[-20,0,15],shinR:[35,0,0]}},
 kneel:{name:'На колене',root:[0,.56,0],rot:{pelvis:[8,0,0],spine:[-6,0,0],chest:[-4,0,0],thighL:[-88,0,-6],shinL:[92,0,0],footL:[-4,0,0],thighR:[2,0,6],shinR:[96,0,0],footR:[38,0,0],toesR:[-62,0,0],upperArmL:[-30,0,-10],forearmL:[-70,0,0],upperArmR:[-10,0,10],forearmR:[-15,0,0]}},
 // NASA Neutral Body Posture: the relaxed body in microgravity (Skylab photos,
 // NASA-STD-3000 figure, rounded): head ~24° forward, shoulders rolled forward,
 // arms ~36° forward and out, elbows ~90°, hips ~50°, knees ~47°, feet ~20°
 // pointed. «Тонус мышц» pulls limp joints towards it in physics.
 nbp:{name:'Невесомость',root:[0,1.02,0],rot:{spine:[6,0,0],chest:[4,0,0],neck:[10,0,0],head:[12,0,0],clavicleL:[0,10,-6],clavicleR:[0,-10,6],upperArmL:[-36,0,-30],upperArmR:[-36,0,30],forearmL:[-85,0,0],forearmR:[-85,0,0],thighL:[-50,0,-8],thighR:[-50,0,8],shinL:[48,0,0],shinR:[48,0,0],footL:[20,0,0],footR:[20,0,0]}}
};
// Public, engine-independent interchange schema. Rotations are local XYZW quaternions.
export const RIG_SCHEMA = {
 version:1, id:'pose-lab-humanoid-v4', units:'metres', upAxis:'Y', forwardAxis:'Z', handedness:'right', quaternionOrder:'xyzw',
 joints:PARTS.map(d=>({id:d.id,parent:d.parent??null,restPosition:d.p,anchor:d.anchor??d.p,mass:d.mass,rotationOrder:d.rotationOrder??'XYZ',limitsDegrees:d.hinge?{hingeX:d.hinge}:{softXYZ:d.bounds??null}}))
};
export function forwardKinematics(frame,parts=PARTS){
 const transforms=new Map(),defs=new Map(parts.map(d=>[d.id,d]));
 for(const d of parts){
  const local=new Quaternion(...(frame.rotations[d.id]??[0,0,0,1])).normalize();
  let position,quaternion;
  if(!d.parent){position=new Vector3(...frame.root);quaternion=local;}
  else{
   const parent=transforms.get(d.parent),pd=defs.get(d.parent);
   const anchor=new Vector3(...d.anchor).sub(new Vector3(...pd.p)).applyQuaternion(parent.quaternion).add(parent.position);
   quaternion=parent.quaternion.clone().multiply(local);
   position=new Vector3(...d.p).sub(new Vector3(...d.anchor)).applyQuaternion(quaternion).add(anchor);
  }
  transforms.set(d.id,{position,quaternion});
 }
 return transforms;
}
export function presetFrame(name){const p=PRESETS[name];return {root:[...p.root],rotations:Object.fromEntries(PARTS.map(d=>[d.id,new Quaternion().setFromEuler(new Euler(...(p.rot[d.id]??[0,0,0]).map(x=>x*Math.PI/180),d.rotationOrder??'XYZ')).toArray()]))};}

export const LEGACY_RIG_ID='pose-lab-humanoid-v1';
export const LEGACY_HUMAN_RIG_IDS=[LEGACY_RIG_ID,'pose-lab-humanoid-v2','pose-lab-humanoid-v3'];
export const SUPPORTED_RIG_IDS=[RIG_SCHEMA.id,...LEGACY_HUMAN_RIG_IDS];
// Parts introduced in v4; older human data simply has them at rest.
export const V4_PARTS=['neck','clavicleL','clavicleR','toesL','toesR'];
export const LEGACY_PART_IDS=PARTS.map(d=>d.id).filter(id=>!V4_PARTS.includes(id));
export function isLegacyHumanPose(data,parts=PARTS){return parts.some(d=>d.id==='neck')&&Array.isArray(data?.parts)&&data.parts.length===LEGACY_PART_IDS.length&&data.parts.every(p=>LEGACY_PART_IDS.includes(p.id))&&(data.rig===undefined||LEGACY_HUMAN_RIG_IDS.includes(data.rig));}
export function migratePoseToCurrent(data,parts=PARTS,rigId=RIG_SCHEMA.id){
 if(data.rig===rigId&&data.parts.length===parts.length)return data;
 const map=new Map(data.parts.map(p=>[p.id,p])),world=new Map(),frame={root:[...map.get(parts[0].id).p],rotations:{}};
 for(const d of parts){
  const source=map.get(d.id),q=source?new Quaternion(...source.q).normalize():(d.parent?world.get(d.parent).clone():new Quaternion());world.set(d.id,q);
  frame.rotations[d.id]=(d.parent?world.get(d.parent).clone().invert().multiply(q):q.clone()).normalize().toArray();
 }
 const fk=forwardKinematics(frame,parts);
 return {version:1,rig:rigId,parts:parts.map(d=>({id:d.id,p:fk.get(d.id).position.toArray(),q:fk.get(d.id).quaternion.toArray(),pinned:map.get(d.id)?.pinned??false}))};
}
// In-place upgrade of a legacy human frame: new joints start at rest, which
// keeps the head and arms exactly where v3 put them.
export function upgradeFrame(frame,parts=PARTS){if(!frame?.rotations||typeof frame.rotations!=='object')return frame;for(const d of parts)if(!frame.rotations[d.id]&&V4_PARTS.includes(d.id))frame.rotations[d.id]=[0,0,0,1];return frame;}
export function upgradeClip(clip,parts=PARTS){if(!clip||!Array.isArray(clip.frames)||!parts.some(d=>d.id==='neck'))return clip;if(!LEGACY_HUMAN_RIG_IDS.includes(clip.rig)&&clip.rig!==RIG_SCHEMA.id)return clip;for(const f of clip.frames)upgradeFrame(f,parts);if(LEGACY_HUMAN_RIG_IDS.includes(clip.rig))clip.rig=RIG_SCHEMA.id;return clip;}

// UniMate and other v3 consumers get the old 16-joint body. Neck and
// clavicle rotations fold into the head and upper arms; toes are dropped.
const LEGACY_PARENT={head:'chest',upperArmL:'chest',upperArmR:'chest'};
export function legacySchema(parts=PARTS){
 const defs=parts.filter(d=>LEGACY_PART_IDS.includes(d.id));
 return {...RIG_SCHEMA,id:'pose-lab-humanoid-v3',joints:defs.map(d=>({id:d.id,parent:LEGACY_PARENT[d.id]??d.parent??null,restPosition:d.p,anchor:d.anchor??d.p,mass:d.mass,rotationOrder:d.rotationOrder??'XYZ',limitsDegrees:d.hinge?{hingeX:d.hinge}:{softXYZ:d.bounds??null}}))};
}
export function toLegacyFrame(frame){
 const r=frame.rotations,q=id=>new Quaternion(...(r[id]??[0,0,0,1])),rotations={};
 for(const id of LEGACY_PART_IDS)rotations[id]=r[id];
 rotations.head=q('neck').multiply(q('head')).normalize().toArray();
 for(const s of ['L','R'])rotations['upperArm'+s]=q('clavicle'+s).multiply(q('upperArm'+s)).normalize().toArray();
 return {...frame,rotations};
}
export function unimateSchema(rig){return rig.rigId===RIG_SCHEMA.id?legacySchema(rig.defs):structuredClone(rig.schema);}
export function unimateFrame(rig,frame){return rig.rigId===RIG_SCHEMA.id?toLegacyFrame(frame):frame;}
