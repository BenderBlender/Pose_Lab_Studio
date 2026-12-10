import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, Quaternion, Euler, Matrix3 } from 'three';
export const STEP = 1 / 120;
const V = a => new Vector3(...a);
const Q = a => new Quaternion(...a);
const zero = { x: 0, y: 0, z: 0 };
const rad = Math.PI / 180;
// Collision groups: bit 0 — props, bit 15 — floor, bits 1..8 — actors.
export const PROP_BIT = 0x0001, FLOOR_BIT = 0x8000;
export const FLOOR_GROUPS = (FLOOR_BIT << 16) | (0xffff & ~FLOOR_BIT & ~PROP_BIT);
// Scratch objects keep the per-step joint pass free of allocations.
const qa = new Quaternion(), qb = new Quaternion(), relative = new Quaternion(), target = new Quaternion(), errorQ = new Quaternion(), qTmp = new Quaternion();
const axis = new Vector3(), relVel = new Vector3(), impulse = new Vector3(), vTmp = new Vector3(), euler = new Euler();
const invA = new Matrix3(), invB = new Matrix3(), cross = new Matrix3(), invC = new Matrix3();
const orientError = new Quaternion(), orientAxis = new Vector3(), orientVel = new Vector3();
// Convert Rapier's symmetric world-space inverse inertia, including pinned bodies.
function inverseInertia(body,out=new Matrix3()){
 if(!body.isDynamic())return out.set(0,0,0,0,0,0,0,0,0);
 const m=body.effectiveWorldInvInertia();return out.set(m.m11,m.m12,m.m13,m.m21,m.m22,m.m23,m.m31,m.m32,m.m33);
}
function velocityCorrection(error,velocity,stiffness,damping){
 return error.multiplyScalar(stiffness).addScaledVector(velocity,-damping).multiplyScalar(STEP/(1+damping*STEP+stiffness*STEP*STEP));
}
const MIN_INERTIA=.0018;
function boxInertia(def){const [x,y,z]=def.size,h=capsuleShape(def)?[x,y,x]:def.shape==='sphere'?[x,x,x]:[x,y,z],m=def.mass/3;return {x:Math.max(MIN_INERTIA,m*(h[1]**2+h[2]**2)),y:Math.max(MIN_INERTIA,m*(h[0]**2+h[2]**2)),z:Math.max(MIN_INERTIA,m*(h[0]**2+h[1]**2))};}
// Body pairs that must not touch (neighbours across a short link, overlapping
// skin hulls) are skipped by one Rapier hook per world. Zero-DOF joints did the
// same but tripled the solver cost of every character.
const pairKey=(a,b)=>a<b?a+'|'+b:b+'|'+a;
export function contactHooks(world){
 if(!world.poseLabHooks){const pairs=new Map();world.poseLabPairs=pairs;world.poseLabHooks={filterContactPair:(c1,c2,b1,b2)=>pairs.has(pairKey(b1,b2))?null:RAPIER.SolverFlags.COMPUTE_IMPULSE,filterIntersectionPair:()=>true};}
 return world.poseLabHooks;
}
// Rapier only runs hooks when an event queue is passed; no collider emits events.
export function stepWorld(world){world.poseLabEvents??=new RAPIER.EventQueue(false);world.step(world.poseLabEvents,contactHooks(world));}
export function removeContactFilters(world,keys){const pairs=world.poseLabPairs;if(!pairs)return;for(const key of keys){const n=(pairs.get(key)??0)-1;if(n>0)pairs.set(key,n);else pairs.delete(key);}keys.length=0;}
export const HOOKS=1;
function capsuleShape(def){return ['limb','neck','clavicle'].includes(def.shape);}
// Axis that a capsule follows in the body's rest frame.
export function partAxis(def){return def.visualDirection??def.axis??null;}
export function partColliderDesc(def){
 const [x,y,z]=def.size;
 const desc=capsuleShape(def)?RAPIER.ColliderDesc.capsule(Math.max(.005,y-x),x):def.shape==='sphere'?RAPIER.ColliderDesc.ball(x):def.exact?RAPIER.ColliderDesc.roundCuboid(Math.max(.002,x-.006),Math.max(.002,y-.006),Math.max(.002,z-.006),.006):RAPIER.ColliderDesc.roundCuboid(x*.82,y*.84,z*.82,.015);
 const direction=partAxis(def),rotation=direction?new Quaternion().setFromUnitVectors(new Vector3(0,1,0),V(direction).normalize()):new Quaternion();
 if(def.restFrame)rotation.fromArray(def.restFrame);
 if(direction||def.restFrame)desc.setRotation(rotation);
 const offset=def.colliderOffset?{x:def.colliderOffset[0],y:def.colliderOffset[1],z:def.colliderOffset[2]}:zero;desc.setTranslation(offset.x,offset.y,offset.z);
 return desc.setMassProperties(def.mass,offset,boxInertia(def),rotation);
}

import { PARTS, PRESETS, RIG_SCHEMA, SUPPORTED_RIG_IDS, migratePoseToCurrent, isLegacyHumanPose } from './rig.js';
import { LIVING_DEFAULTS, BRACE, seeded, limpWindows, limpFactor, balanceStep, braceLevel, braceTargets, impactSpin, explode } from './living-body.js';
export { PARTS, PRESETS } from './rig.js';
// «Мягкие пределы»: the last part of every joint range (a fifth of it, 6–25°)
// is viscous, more so deeper in: crossing it costs up to SOFT_BRAKE rad/s, and
// the bounce off the hard stop is damped the same way. It only damps — a pose
// that rests at a limit (straight knee) stays exactly as it is.
const SOFT_BRAKE=3.5,SOFT_REBOUND=1.5,softZone=(lo,hi)=>Math.min(25*rad,(hi-lo)*.3,Math.max(6*rad,(hi-lo)*.2));
// «Тонус мышц» at 100%: stiffness (1/s²) of the pull towards the relaxed pose.
const TONE_STIFFNESS=30;
export class Ragdoll {
 static async create(definition){ await RAPIER.init(); return new Ragdoll(definition); }
 constructor(definition={parts:PARTS,id:RIG_SCHEMA.id,presets:PRESETS,rootScale:1},sharedWorld=null){
  // Parts are copied: «Форма» and «Пределы» edit them in place, and the
  // default definition is shared by every human actor.
  this.defs=definition.parts.map(d=>structuredClone(d));this.rigId=definition.id;this.presets=definition.presets;this.creature=!!definition.creature;this.rootScale=definition.rootScale;
  this.ownsWorld=!sharedWorld;this.world=sharedWorld??new RAPIER.World(zero); this.world.timestep=STEP;this.collisionBit=2;this.otherCollisionBits=0;
  this.world.numSolverIterations=8;
  this.parts=new Map(); this.joints=[]; this.contactFilters=[]; this.mode='pose'; this.paused=false; this.drag=null; this.rotation=null; this.effect=null;
  this.stiffness=.45; this.gravity=9.81; this.selfCollision=true; this.collisionMode='all'; this.frozen=true;
  // Ragdoll-style posing aids. All of them are temporary editor states.
  this.phasing=false; this.limitless=false; this.plasticity=0; this.flick=false; this.poseHold=0; this.holdStiffness=20000; this.holdDamping=300; this.resolving=0; this.coast=0;
  // «Живое тело» (living-body.js): scene settings of the figure, and the
  // runtime state of going limp (`limp.t` 0..1) and of the arm reflex.
  Object.assign(this,LIVING_DEFAULTS);this.limp=null;this.braceLevel=0;this.random=seeded(0x9e3779b9);
  if(!sharedWorld){const floor=this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0,-.1,0));
  this.world.createCollider(RAPIER.ColliderDesc.cuboid(30,.1,30).setFriction(.85).setCollisionGroups(FLOOR_GROUPS),floor);}
  for(const def of this.defs){
   const desc=RAPIER.RigidBodyDesc.dynamic().setTranslation(...def.p).setLinearDamping(12).setAngularDamping(18).setCcdEnabled(true);
   if(def.empty)desc.setAdditionalMassProperties(def.mass,zero,boxInertia(def),{x:0,y:0,z:0,w:1});
   const body=this.world.createRigidBody(desc);
   const collider=def.empty?null:this.world.createCollider(this.colliderDesc(def).setActiveHooks(HOOKS).setFriction(.75).setRestitution(0).setCollisionGroups((this.collisionBit<<16)|this.collisionFilter()),body);
   if(def.empty)body.recomputeMassPropertiesFromColliders();
   this.parts.set(def.id,{def,body,collider,pinned:false});
  }
  // «Light» parts share the drag with a heavier ancestor. The threshold scales
  // with the figure (1.2 kg for the 69 kg adult): a child's whole arm is under
  // 1.2 kg, and an absolute limit made its chest take the pull.
  this.heavyMass=Math.max(.02,this.defs.reduce((sum,d)=>sum+d.mass,0)*.0175);
  for(const def of this.defs.filter(d=>d.parent)){
   const a=this.parts.get(def.parent), b=this.parts.get(def.id);
   const anchor=V(def.anchor), a1=anchor.clone().sub(V(a.def.p)), a2=anchor.clone().sub(V(def.p));
   const hingeAxis=def.hingeAxis?V(def.hingeAxis).normalize():{x:1,y:0,z:0};
   const data=def.hinge?RAPIER.JointData.revolute(a1,a2,hingeAxis):RAPIER.JointData.spherical(a1,a2);
   const joint=this.world.createImpulseJoint(data,a.body,b.body,true);joint.setContactsEnabled(false);
   if(def.hinge) joint.setLimits(...def.hinge.map(x=>x*rad));
   // Solver-level backstop a little outside the soft Euler limits below: falls
   // and hard contacts can no longer fold a foot or clavicle inside out.
   else this.setNativeLimits(joint,def);
   this.joints.push({joint,a,b,a1,a2,hinge:def.hinge?.map(x=>x*rad)??null,hingeLocal:new Vector3(hingeAxis.x,hingeAxis.y,hingeAxis.z),rotationOrder:def.rotationOrder??'XYZ',bounds:def.bounds?.map(v=>v.map(x=>x*rad)),angularLimit:def.angularLimit===undefined?null:def.angularLimit*rad,damping:def.damping??0,hold:null});
  }
  // Relaxed joint rotations for «Тонус мышц»: the NASA neutral body posture for
  // people, the neutral pose for other creatures.
  const relaxed=this.presets.nbp??this.presets.neutral;
  for(const link of this.joints){const def=link.b.def;link.relaxed=new Quaternion().setFromEuler(new Euler(...(relaxed?.rot?.[def.id]??[0,0,0]).map(v=>v*rad),def.rotationOrder??'XYZ'));}
  // Everything that turns with a joint (the child and its descendants): an
  // impact swings the whole arm or leg about its joint, not one segment.
  for(const link of this.joints){const ids=[link.b.def.id];for(let i=0;i<ids.length;i++)for(const d of this.defs)if(d.parent===ids[i])ids.push(d.id);link.chain=ids.map(id=>this.parts.get(id));}
  this.limpWindows=limpWindows(this.defs);
  // Non-adjacent parts that overlap at rest (head/chest across the neck,
  // upper arm/chest across the clavicle) must not push each other apart.
  const pairs=new Set(),key=(x,y)=>x<y?x+'|'+y:y+'|'+x;
  for(const def of this.defs){
   for(const other of def.noContact??[])pairs.add(key(def.id,other));
   const parent=this.parts.get(def.parent)?.def;if(parent?.parent)pairs.add(key(def.id,parent.parent));
  }
  // Any two parts that already overlap in the rest pose (a big head over the
  // clavicles, siblings meeting at one node) would only push their joints apart.
  const list=[...this.parts.values()].filter(p=>p.collider);
  for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){const a=list[i],b=list[j];if(a.def.parent===b.def.id||b.def.parent===a.def.id)continue;
   const ca=a.collider,cb=b.collider;if(ca.shape.intersectsShape(V(a.def.p).add(ca.translationWrtParent()),ca.rotationWrtParent(),cb.shape,V(b.def.p).add(cb.translationWrtParent()),cb.rotationWrtParent()))pairs.add(key(a.def.id,b.def.id));}
  for(const pair of pairs)this.filterContacts(...pair.split('|'));
  this.setPreset(this.presets[this.creature?'neutral':'contrapposto']?(this.creature?'neutral':'contrapposto'):Object.keys(this.presets)[0]);
 }
 // Contact shape of a part from its definition: capsule for limbs, ball, or a
 // rounded box. Thin light links (clavicles, toes, small creature segments) get
 // an inertia floor, otherwise they spin around their own axis between heavy
 // neighbours.
 colliderDesc(def){return partColliderDesc(def);}
 // «Форма»: live collider edit for one part. `scale` multiplies the definition
 // size, `offset` moves the shape in the body frame; the rigid body and joints stay.
 setShape(id,{scale=[1,1,1],offset=[0,0,0]}={}){
  const p=this.parts.get(id);if(!p)throw new Error('Неизвестная часть');if(p.def.empty)throw new Error('У пустой кости нет формы столкновения');const base=p.baseSize??=[...p.def.size];
  p.def.size=base.map((v,i)=>v*scale[i]);p.def.colliderOffset=offset.some(v=>v)?[...offset]:undefined;p.def.shapeScale=scale.some(v=>v!==1)?[...scale]:undefined;
  const desc=this.colliderDesc(p.def),c=p.collider;c.setShape(desc.shape);c.setTranslationWrtParent(desc.translation);c.setRotationWrtParent(desc.rotation);c.setMassProperties(desc.mass,desc.centerOfMass,desc.principalAngularInertia,desc.angularInertiaLocalFrame);p.body.recomputeMassPropertiesFromColliders();p.body.wakeUp();
 }
 // «Пределы»: live joint range edit. Degrees, same shape as the definition.
 setLimits(id,{bounds,hinge,angle}={}){
  const p=this.parts.get(id),link=this.joints.find(l=>l.b===p);if(!p||!link)throw new Error('У этой части нет сустава');const def=p.def;
  if(link.hinge){def.hinge=[...(hinge??def.hinge)];link.hinge=def.hinge.map(x=>x*rad);if(!this.limitless)link.joint.setLimits(...link.hinge);}
  else if(link.angularLimit!==null){def.angularLimit=angle??def.angularLimit;link.angularLimit=def.angularLimit*rad;if(!this.limitless)this.setNativeLimits(link.joint,def);}
  else{def.bounds=(bounds??def.bounds).map(r=>[...r]);link.bounds=def.bounds.map(r=>r.map(x=>x*rad));if(!this.limitless)this.setNativeLimits(link.joint,def);}
  this.frozen=false;for(const x of this.parts.values())x.body.wakeUp();
 }
 // Current joint angles of a part relative to its parent, in definition degrees.
 jointAngles(id){
  const p=this.parts.get(id),link=this.joints.find(l=>l.b===p);if(!link)return null;
  const rel=new Quaternion().copy(link.a.body.rotation()).invert().multiply(new Quaternion().copy(link.b.body.rotation())).normalize();
  if(link.hinge){const axis=V(p.def.hingeAxis??[1,0,0]).normalize(),c=axis.x*rel.x+axis.y*rel.y+axis.z*rel.z;return {hinge:2*Math.atan2(c,rel.w)/rad};}
  if(link.angularLimit!==null)return {angle:2*Math.acos(Math.min(1,Math.abs(rel.w)))/rad};
  const e=new Euler().setFromQuaternion(rel,link.rotationOrder);return {bounds:[e.x,e.y,e.z].map(v=>v/rad)};
 }
 filterContacts(first,second,list=this.contactFilters){
  const a=this.parts.get(first),b=this.parts.get(second);if(!a||!b||a===b)return null;
  contactHooks(this.world);const key=pairKey(a.body.handle,b.body.handle);this.world.poseLabPairs.set(key,(this.world.poseLabPairs.get(key)??0)+1);list.push(key);return key;
 }
 setNativeLimits(joint,def,open=false){
  const raw=joint.rawSet,handle=joint.handle;if(!raw?.jointSetLimits)return;
  // Per-axis solver limits only approximate Euler ranges, so wide joints (shoulder,
  // hip, wrist twist) rely on the soft limits alone.
  const moderate=def.bounds?.every(([a,b])=>Math.abs(a)<=90&&Math.abs(b)<=90);
  const ranges=open?[[-179,179],[-179,179],[-179,179]]:moderate?def.bounds.map(([a,b])=>[a-15,b+15]):def.angularLimit!==undefined&&def.angularLimit<=120?[0,1,2].map(()=>[-(def.angularLimit+12),def.angularLimit+12]):null;
  if(ranges)ranges.forEach(([a,b],i)=>raw.jointSetLimits(handle,3+i,a*rad,b*rad));
 }
 get schema(){return {...RIG_SCHEMA,id:this.rigId,joints:this.defs.map(d=>({id:d.id,parent:d.parent??null,restPosition:d.p,anchor:d.anchor??d.p,mass:d.mass,rotationOrder:d.rotationOrder??'XYZ',limitsDegrees:d.hinge?{hingeX:d.hinge}:d.angularLimit!==undefined?{rotationAngle:d.angularLimit}:{softXYZ:d.bounds??null}}))};}
 setMode(mode){
  this.endDrag();this.endRotate();this.mode=mode;this.coast=0;this.limp=null;this.braceLevel=0;if(this.ownsWorld)this.world.gravity={x:0,y:mode==='physics'?-this.gravity:0,z:0};
  // Dense creature contacts need the original accuracy when falling under gravity.
  // Dragging a pose is stable with fewer iterations; keep the 120 Hz timestep.
  this.world.numSolverIterations=mode==='physics'?(this.creature?20:12):8;
  for(const p of this.parts.values()){
   if(!this.ownsWorld)p.body.setGravityScale(mode==='physics'?this.gravity/9.81:0,true);
   this.applyDamping(p);
   p.body.setLinvel(zero,true);p.body.setAngvel(zero,true);
  }
  // Physics keeps the authored pose as the muscle target for «Удержание позы».
  if(mode==='physics')this.captureHold();
  this.frozen=mode==='pose';
 }
 applyDamping(p){const physics=this.mode==='physics',coast=this.coast>0;p.body.setLinearDamping(physics?.15:coast?1.6:12);p.body.setAngularDamping(physics?.5:coast?2.5:18);}
 captureHold(){
  for(const link of this.joints){const q=qa.copy(link.a.body.rotation()).invert().multiply(qb.copy(link.b.body.rotation())).normalize().clone();if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);link.hold=q;}this.holdVersion=(this.holdVersion??0)+1;
  // The balance keeps the authored tilt of the pelvis, not a forced upright.
  this.holdUp=new Map(['pelvis','chest'].filter(id=>this.parts.has(id)).map(id=>[id,new Vector3(0,1,0).applyQuaternion(new Quaternion().copy(this.parts.get(id).body.rotation()))]));
  this.limp=null;
 }
 // Share of the held muscles a joint still has: going limp lets go from the
 // head down, and the arm reflex takes the arms over in a fall.
 muscleFactor(link){const id=link.b.def.id;return limpFactor(this,id)*(this.braceLevel>0&&/^(upperArm|forearm)/.test(id)?1-this.braceLevel:1);}
 // Joint motors (Rapier, solved with all contacts and limits, acceleration-
 // based, so light links hold as well as heavy ones) do three jobs at once:
 //  · «Удержание позы» pulls every joint towards the pose physics started from;
 //  · the arm reflex swaps the shoulder and elbow targets for «hands down»;
 //  · «Мягкие пределы» add viscosity inside the end zone of a range.
 applyHoldMotors(hold){this.motorHold=hold;this.motorVersion=this.holdVersion;this.motorLimp=this.limp?.t??null;for(const link of this.joints)this.configureMotor(link,hold);}
 configureMotor(link,hold){
  const j=link.joint,raw=j.rawSet,axes=link.hinge?[3]:[3,4,5],brace=link.braceTarget?this.braceLevel:0;
  const k=link.hold?Math.max(0,Math.min(1,hold*limpFactor(this,link.b.def.id))):0;
  let goal=link.hold,stiffness=k*k*this.holdStiffness,damping=k*this.holdDamping;
  if(brace>0){goal=link.braceTarget;stiffness=stiffness*(1-brace)+BRACE.stiffness*brace;damping=damping*(1-brace)+BRACE.damping*brace;}
  link.motorSoft=link.softDamping??0;damping+=link.motorSoft;
  // A motor without stiffness and damping still locks the joint: a zero force
  // cap is the only way to switch it off (measured, see tests).
  if(!(stiffness>0&&goal)&&!(damping>0)){for(const axis of axes)raw.jointSetMotorMaxForce(j.handle,axis,0);return;}
  for(const axis of axes)raw.jointSetMotorMaxForce(j.handle,axis,1e9);
  if(stiffness>0&&goal){
   if(link.hinge){const axis=link.b.def.hingeAxis,c=axis?(Math.abs(axis[2])>Math.abs(axis[0])?goal.z:goal.x):goal.x;raw.jointConfigureMotorPosition(j.handle,3,2*Math.atan2(c,goal.w),stiffness,damping);}
   else for(const [index,c] of [[3,goal.x],[4,goal.y],[5,goal.z]])raw.jointConfigureMotorPosition(j.handle,index,2*Math.asin(Math.max(-1,Math.min(1,c))),stiffness,damping);
  }
  else for(const axis of axes)raw.jointConfigureMotorVelocity(j.handle,axis,0,damping);
 }
 setCollision(enabled){this.setCollisionMode(enabled?'all':'environment');}
 collisionFilter(){
  if(this.collisionMode==='off')return 0;
  // Phasing lets limbs pass through each other and props; the floor stays solid.
  if(this.phasing&&!this.resolving)return FLOOR_BIT;
  return PROP_BIT|FLOOR_BIT|this.otherCollisionBits|(this.collisionMode==='all'?this.collisionBit:0);
 }
 setCollisionMode(mode){
  if(!['all','environment','off'].includes(mode))throw new Error('Неизвестный режим столкновений');
  this.collisionMode=mode;this.selfCollision=mode==='all';this.applyCollisionFilter();
 }
 applyCollisionFilter(){const groups=(this.collisionBit<<16)|this.collisionFilter();for(const p of this.parts.values()){for(let i=0;i<p.body.numColliders();i++)p.body.collider(i).setCollisionGroups(groups);p.body.wakeUp();}}
 setPhasing(enabled){
  if(this.phasing===!!enabled)return;this.phasing=!!enabled;this.applyCollisionFilter();
  // Restoring hard contacts after deep overlaps would explode; separate gently instead.
  if(!this.phasing)this.resolve(90);
 }
 resolve(steps=60){this.resolving=Math.max(this.resolving,steps);this.frozen=false;this.applyCollisionFilter();for(const p of this.parts.values())p.body.wakeUp();}
 setLimitless(enabled){
  this.limitless=!!enabled;
  // Hinges keep their axis (elbows and knees still bend naturally); only the range opens.
  for(const link of this.joints){if(link.hinge)link.joint.setLimits(...(this.limitless?[-179*rad,179*rad]:link.hinge));else this.setNativeLimits(link.joint,link.b.def,this.limitless);}
  if(!this.limitless){this.frozen=false;this.resolving=Math.max(this.resolving,30);}
 }
 togglePin(id){const p=this.parts.get(id);p.pinned=!p.pinned;p.body.setBodyType(p.pinned?RAPIER.RigidBodyType.KinematicPositionBased:RAPIER.RigidBodyType.Dynamic,true);p.body.setLinvel(zero,true);p.body.setAngvel(zero,true);return p.pinned;}
 clearPins(){for(const p of this.parts.values())if(p.pinned)this.togglePin(p.def.id);this.clearAnchors();}
 // «Булавка» (Ragdoll Pin): the centre of mass is held at a world point by a
 // ball joint to a fixed anchor body, the part can still turn around it.
 // «Заморозить» (Ragdoll Mask) is `pinned`: the whole body turns kinematic.
 setAnchor(id,on=!this.parts.get(id)?.anchor){
  const p=this.parts.get(id);if(!p)return false;
  if(p.anchor){if(this.world.getRigidBody(p.anchor.body.handle))this.world.removeRigidBody(p.anchor.body);p.anchor=null;}
  if(on){
   if(p.pinned)this.togglePin(id);
   const point=new Vector3().copy(p.body.worldCom()),local=point.clone().sub(p.body.translation()).applyQuaternion(new Quaternion().copy(p.body.rotation()).invert());
   const body=this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(point.x,point.y,point.z));
   const joint=this.world.createImpulseJoint(RAPIER.JointData.spherical(zero,local),body,p.body,true);joint.setContactsEnabled(false);
   p.anchor={body,joint,point:point.toArray()};
  }
  p.body.wakeUp();return !!p.anchor;
 }
 clearAnchors(){for(const p of this.parts.values())if(p.anchor)this.setAnchor(p.def.id,false);}
 children(id){return this.defs.filter(d=>d.parent===id).map(d=>d.id);}
 // Joint rotations of the «neutral» preset relative to the parent (the rest
 // frames of all bodies are aligned, so the relative rotation is the preset's).
 neutralRotation(id){const def=this.parts.get(id).def,preset=this.presets.neutral??this.presets[Object.keys(this.presets)[0]],rot=(preset?.rot?.[id]??[0,0,0]).map(v=>v*rad);return new Quaternion().setFromEuler(new Euler(...rot,def.rotationOrder??'XYZ'));}
 // «Вернуть» (Ragdoll Restore): the part and everything below it snap back to
 // the neutral joint angles; the parent stays. On the root it straightens the
 // whole figure around the pelvis.
 restorePart(id){
  const ids=this.subtree(id),moved=new Set(ids);this.endDrag();this.endRotate();this.endEffect(false);
  const anchors=ids.filter(x=>this.parts.get(x).anchor);for(const x of anchors)this.setAnchor(x,false);
  for(const x of ids){
   const p=this.parts.get(x),def=p.def;if(x===id&&!def.parent)continue;
   const parent=this.parts.get(def.parent),qp=new Quaternion().copy(parent.body.rotation());
   const anchor=V(def.anchor).sub(V(parent.def.p)).applyQuaternion(qp).add(parent.body.translation());
   const q=qp.multiply(this.neutralRotation(x)),pos=V(def.p).sub(V(def.anchor)).applyQuaternion(q).add(anchor);
   p.body.setTranslation(pos,true);p.body.setRotation(q,true);p.body.setLinvel(zero,true);p.body.setAngvel(zero,true);
  }
  for(const x of anchors)this.setAnchor(x,true);
  this.frozen=false;this.resolving=Math.max(this.resolving,24);if(this.mode==='physics')this.captureHold();
  return moved.size;
 }
 // «Удар» (Ragdoll Force): a sudden push at a point. `velocity` is the speed
 // change the point gets, the impulse uses the point's effective mass.
 applyForce(id,point,velocity){
  const p=this.parts.get(id);if(!p||!p.body.isDynamic())return false;const body=p.body,offset=point.clone().sub(body.worldCom());
  cross.set(0,-offset.z,offset.y,offset.z,0,-offset.x,-offset.y,offset.x,0);
  const inverseMass=cross.clone().multiply(inverseInertia(body,invC)).multiply(cross).multiplyScalar(-1);for(const i of [0,4,8])inverseMass.elements[i]+=body.invMass();
  if(inverseMass.determinant()<1e-18)return false;
  for(const x of this.parts.values())x.body.wakeUp();
  body.applyImpulseAtPoint(velocity.clone().clampLength(0,14).applyMatrix3(inverseMass.invert()),point,true);
  // A hit under gravity also swings the arms with it and the standing legs
  // against it. Posing keeps the plain nudge.
  if(this.mode==='physics')impactSpin(this,velocity);
  this.frozen=false;if(this.mode==='pose'){this.coast=110;for(const x of this.parts.values())this.applyDamping(x);}
  return true;
 }
 // Brush-like effects held on a part and its children: «Уронить» (Ragdoll
 // Drop) adds gravity, «Сгладить» (Ragdoll Smooth) pulls the joints towards
 // the neutral pose. `strength` 0..1 grows with the drag distance.
 beginEffect(type,id){
  this.endDrag();this.endRotate();this.endEffect(false);if(!['drop','smooth'].includes(type)||!this.parts.has(id))return false;
  this.dragRecovery=this.snapshot();const ids=new Set(this.subtree(id));
  // The body above stays put: a dropped arm hangs from the shoulder instead of
  // pulling the floating figure along. On the root the whole figure is affected.
  const parent=this.parts.get(this.parts.get(id).def.parent);let frozen=null;if(parent&&!parent.pinned&&!parent.anchor){frozen=parent;parent.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased,true);}
  this.effect={type,id,ids,strength:0,frozen,targets:type==='smooth'?new Map([...ids].filter(x=>this.parts.get(x).def.parent).map(x=>[x,this.neutralRotation(x)])):null};
  this.frozen=false;for(const p of this.parts.values()){this.applyDamping(p);p.body.wakeUp();}return true;
 }
 setEffectStrength(value){if(this.effect)this.effect.strength=Math.max(0,Math.min(1,value));}
 endEffect(settle=true){
  const had=!!this.effect,frozen=this.effect?.frozen;this.effect=null;
  if(frozen){frozen.body.setBodyType(RAPIER.RigidBodyType.Dynamic,true);frozen.body.setLinvel(zero,true);frozen.body.setAngvel(zero,true);}
  if(!had||!settle||this.mode!=='pose')return;
  this.frozen=false;for(let i=0;i<16;i++)this.step();if(!this.resolving&&!this.coast)this.freeze();
 }
 // Options: `orient` keeps the dragged part's world orientation (Ragdoll Move),
 // `freeze` holds the first parent with several children in place, so only
 // the chain between them follows, like IK. A frozen («Заморозить») part is
 // released when dragged, as Ragdoll's «Unmask on drag».
 beginDrag(id,point,{orient=false,freeze=false}={}){
  const p=this.parts.get(id);if(!p)return false;if(p.pinned)this.togglePin(id);this.endEffect(false);
  this.endRotate();this.coast=0;for(const x of this.parts.values())this.applyDamping(x);
  this.dragRecovery=this.snapshot();this.frozen=false;
  point=point.clone();const rotation=new Quaternion().copy(p.body.rotation());
  if(this.dragPivot==='center')point.copy(p.body.worldCom());
  if(this.dragPivot==='joint'){const link=this.joints.find(j=>j.b===p);if(link)point.copy(link.a2).applyQuaternion(rotation).add(p.body.translation());}
  if(this.dragPivot==='centerline'){const localPoint=point.clone().sub(p.body.translation()).applyQuaternion(rotation.clone().invert());const direction=V(partAxis(p.def)??[0,1,0]).normalize();point.copy(direction.multiplyScalar(localPoint.dot(direction))).applyQuaternion(rotation).add(p.body.translation());}
  const local=point.clone().sub(p.body.translation()).applyQuaternion(new Quaternion().copy(p.body.rotation()).invert());
  let heavy=null;for(let d=p.def;d.parent&&!heavy;d=this.parts.get(d.parent).def){const parent=this.parts.get(d.parent);if(parent.body.mass()>=this.heavyMass&&!parent.pinned)heavy=parent.body;}
  let frozen=null;if(freeze)for(let d=p.def;d.parent;d=this.parts.get(d.parent).def){const parent=this.parts.get(d.parent);if(this.children(d.parent).length>1){if(!parent.pinned&&!parent.anchor){frozen=parent;parent.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased,true);}break;}}
  if(heavy&&frozen&&heavy===frozen.body)heavy=null;
  this.drag={id,local,target:point.clone(),heavy,orient:orient?new Quaternion().copy(p.body.rotation()):null,frozen};
  for(const x of this.parts.values())x.body.wakeUp();
  return true;
 }
 endDrag(){
  const wasDragging=!!this.drag,frozen=this.drag?.frozen;this.drag=null;
  if(frozen){const body=frozen.body;body.setBodyType(RAPIER.RigidBodyType.Dynamic,true);body.setLinvel(zero,true);body.setAngvel(zero,true);}
  if(this.mode!=='pose')return;
  // Flicking keeps the release velocity briefly, then the pose settles and freezes.
  if(wasDragging&&this.flick){this.coast=72;this.frozen=false;for(const p of this.parts.values())this.applyDamping(p);return;}
  if(wasDragging){this.frozen=false;for(let i=0;i<16;i++)this.step();}
  if(!this.resolving&&!this.coast)this.freeze();
 }
 freeze(){this.frozen=true;this.coast=0;for(const p of this.parts.values()){p.body.setLinvel(zero,true);p.body.setAngvel(zero,true);this.applyDamping(p);}}
 // FK rotation: the part and its unpinned descendants turn rigidly around the
 // part's own joint, so the parent never moves («жёсткая иерархия»).
 pivotOf(id){const p=this.parts.get(id),link=this.joints.find(j=>j.b===p);const position=new Vector3().copy(p.body.translation());if(link)position.add(link.a2.clone().applyQuaternion(new Quaternion().copy(p.body.rotation())));return position;}
 subtree(id){const ids=[id];for(let i=0;i<ids.length;i++)for(const d of this.defs)if(d.parent===ids[i]&&!this.parts.get(d.id).pinned)ids.push(d.id);return ids;}
 beginRotate(id){
  this.endDrag();this.endRotate();const pivot=this.pivotOf(id);
  this.dragRecovery=this.snapshot();
  this.rotation={id,pivot,items:this.subtree(id).map(x=>{const p=this.parts.get(x);return {p,pinned:p.pinned,position:new Vector3().copy(p.body.translation()),quaternion:new Quaternion().copy(p.body.rotation())};})};
  for(const item of this.rotation.items){item.p.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased,true);}
  this.frozen=false;return pivot.clone();
 }
 updateRotate(delta){
  const r=this.rotation;if(!r)return;
  for(const item of r.items){const position=item.position.clone().sub(r.pivot).applyQuaternion(delta).add(r.pivot),quaternion=delta.clone().multiply(item.quaternion).normalize();item.p.body.setNextKinematicTranslation(position);item.p.body.setNextKinematicRotation(quaternion);}
  this.frozen=false;
 }
 endRotate(){
  const r=this.rotation;if(!r)return;this.rotation=null;
  for(const item of r.items){const body=item.p.body,t={...body.translation()},q={...body.rotation()};body.setBodyType(item.pinned?RAPIER.RigidBodyType.KinematicPositionBased:RAPIER.RigidBodyType.Dynamic,true);body.setTranslation(t,true);body.setRotation(q,true);body.setLinvel(zero,true);body.setAngvel(zero,true);}
  if(this.mode==='pose'){this.frozen=false;for(let i=0;i<12;i++)this.step();if(!this.resolving)this.freeze();}
 }
 step(){if(this.advanceWorld)return this.advanceWorld();if(this.prepareStep()){stepWorld(this.world);this.afterStep();}}
 get active(){return !!(this.drag||this.rotation||this.effect||this.coast>0||this.resolving>0||!this.frozen||this.mode==='physics');}
 prepareStep(force=false){
  if(this.paused || (!force&&this.frozen&&this.mode==='pose'&&!this.drag&&!this.rotation&&!this.effect))return false;
  if(this.ownsWorld)this.world.gravity={x:0,y:this.mode==='physics'?-this.gravity:0,z:0};else for(const p of this.parts.values())p.body.setGravityScale(this.mode==='physics'?this.gravity/9.81:0,false);
  const posing=this.mode==='pose',dragging=!!(this.drag||this.rotation),physics=this.mode==='physics';
  if(physics&&this.limp&&this.limp.t<1)this.limp.t=Math.min(1,this.limp.t+STEP/this.limp.duration);
  this.braceLevel=physics?braceLevel(this):0;braceTargets(this,this.braceLevel);
  const hold=physics?this.poseHold:0,motors=hold!==this.motorHold||this.holdVersion!==this.motorVersion||(this.limp?.t??null)!==this.motorLimp;
  if(motors){this.motorHold=hold;this.motorVersion=this.holdVersion;this.motorLimp=this.limp?.t??null;}
  const soft=this.softLimits&&!this.limitless,tone=physics&&this.tone>0?TONE_STIFFNESS*this.tone:0;
  // Limit impulses scale with both bodies' inertia, not a fixed torque. The
  // implicit spring damps relative angular velocity instead of feeding it back.
  for(const link of this.joints){
   if(link.a.body.isSleeping()&&link.b.body.isSleeping())continue;
   // A kinematically turned limb must not drag its dynamic parent through damping.
   const plastic=posing&&dragging&&link.a.body.isDynamic()&&link.b.body.isDynamic()?Math.max(this.plasticity,link.damping):0;
   const checkLimits=!this.limitless&&(link.bounds||link.angularLimit!==null);
   // Tone acts where the held muscles let go: all of a limp figure, nothing of a fully held one.
   const relax=tone?tone*(1-Math.min(1,hold*this.muscleFactor(link))):0;
   if(!soft&&link.softDamping){link.softDamping=0;link.dirty=true;}
   if(!checkLimits&&!plastic&&!soft&&relax<=0)continue;
   qa.copy(link.a.body.rotation());qb.copy(link.b.body.rotation());
   relative.copy(qa).invert().multiply(qb).normalize();if(relative.w<0)relative.set(-relative.x,-relative.y,-relative.z,-relative.w);
   relVel.copy(link.b.body.angvel()).sub(link.a.body.angvel());
   inverseInertia(link.a.body,invA);inverseInertia(link.b.body,invB);for(let i=0;i<9;i++)invA.elements[i]+=invB.elements[i];
   if(invA.determinant()<1e-12)continue;const effective=invA.invert();
   impulse.set(0,0,0);
   if(checkLimits){
    let limited=false;
    if(link.angularLimit!==null){
     // Isotropic tentacle joints must not jump between Euler branches at 90°.
     const angle=2*Math.acos(Math.min(1,relative.w));if(angle>link.angularLimit){target.identity().slerp(relative,link.angularLimit/angle);limited=true;}
    }else{
     euler.setFromQuaternion(relative,link.rotationOrder);const angles=[euler.x,euler.y,euler.z];
     const clamped=angles.map((v,i)=>Math.max(link.bounds[i][0],Math.min(link.bounds[i][1],v)));
     if(!angles.every((v,i)=>Math.abs(v-clamped[i])<.003)){target.setFromEuler(euler.set(...clamped,link.rotationOrder));limited=true;}
    }
    if(limited&&this.rotationError(axis)){vTmp.copy(relVel);impulse.add(velocityCorrection(axis,vTmp,400,40).clampLength(0,2));}
   }
   if(soft)this.softLimit(link);
   if(relax>0)this.relax(link,relax);
   if(plastic){
    // Plasticity: remove part of the relative joint velocity, so limbs follow as one piece.
    impulse.addScaledVector(relVel,-Math.min(1,plastic)*.14);
   }
   if(impulse.lengthSq()<1e-14)continue;
   impulse.applyMatrix3(effective);
   link.b.body.applyTorqueImpulse(impulse,false);link.a.body.applyTorqueImpulse(impulse.negate(),false);
  }
  if(this.drag){
   const p=this.parts.get(this.drag.id), body=p.body;
   const point=this.drag.local.clone().applyQuaternion(new Quaternion().copy(body.rotation())).add(body.translation());
   const strength=130+this.stiffness*360;
   // Tiny parts (toes, ears, finger-like links) cannot pull a limb on their own:
   // the same spring also acts on the nearest heavy ancestor at the same point.
   // Each body gets its own critically damped spring, so nothing overshoots.
   const light=Math.min(1,body.mass()/this.heavyMass)||1;
   this.dragSpring(body,point,strength,light);
   if(light<1&&this.drag.heavy)this.dragSpring(this.drag.heavy,point,strength,1-light);
   if(this.drag.orient)this.orientSpring(body,this.drag.orient,strength*1.5);
  }
  for(const link of this.joints)if(motors||link.dirty){link.dirty=false;this.configureMotor(link,hold);}
  if(this.effect)this.applyEffect();
  if(physics)balanceStep(this);
  if(this.resolving>0){
   // Gentle separation: soft contacts elsewhere, capped speeds here.
   for(const p of this.parts.values()){const v=p.body.linvel(),w=p.body.angvel(),lv=Math.hypot(v.x,v.y,v.z),av=Math.hypot(w.x,w.y,w.z);if(lv>.35)p.body.setLinvel({x:v.x*.35/lv,y:v.y*.35/lv,z:v.z*.35/lv},false);if(av>2.5)p.body.setAngvel({x:w.x*2.5/av,y:w.y*2.5/av,z:w.z*2.5/av},false);}
  }
  return true;
 }
 // «Мягкие пределы»: inside the last zone of a range the joint motor gets
 // viscous, the deeper the more (muscles and ligaments at full stretch). Only
 // motion towards the end and a fast bounce off it are braked; leaving the end
 // slowly stays free, so a knee buckling out of a straight leg is not held.
 // Uses the per-step joint scratch (qa, relative, relVel).
 softLimit(link){
  let depth=0,zone=1;
  if(link.hinge){
   const h=link.hingeLocal,angle=2*Math.atan2(h.x*relative.x+h.y*relative.y+h.z*relative.z,relative.w),[lo,hi]=link.hinge,w=softZone(lo,hi),inner=Math.max(lo+w,Math.min(hi-w,angle));
   if(inner!==angle){depth=Math.abs(angle-inner)/w;zone=w;target.setFromAxisAngle(h,inner);}
  }else if(link.angularLimit!==null){
   const limit=link.angularLimit,w=softZone(0,limit),angle=2*Math.acos(Math.min(1,relative.w));
   if(angle>limit-w){depth=(angle-(limit-w))/w;zone=w;target.identity().slerp(relative,(limit-w)/angle);}
  }else{
   euler.setFromQuaternion(relative,link.rotationOrder);const angles=[euler.x,euler.y,euler.z];
   for(let i=0;i<3;i++){const [lo,hi]=link.bounds[i],w=softZone(lo,hi),inner=Math.max(lo+w,Math.min(hi-w,angles[i]));if(inner!==angles[i]){const d=Math.abs(angles[i]-inner)/w;if(d>depth){depth=d;zone=w;}angles[i]=inner;}}
   if(depth)target.setFromEuler(euler.set(...angles,link.rotationOrder));
  }
  let damping=0;
  if(depth&&this.rotationError(axis)){const toward=relVel.dot(axis.normalize());if(toward<0||toward>SOFT_REBOUND)damping=2*SOFT_BRAKE/zone*Math.min(1.5,depth);}
  link.softDamping=damping;if(Math.abs(damping-(link.motorSoft??0))>.25)link.dirty=true;
 }
 // Rigid extra turn `amount` (rad/s) of `parts` about `pivot` and axis `n`:
 // each body gets I·Δω about its centre and m·(Δω × r) along.
 turnAbout(parts,pivot,n,amount){
  const dw=orientAxis.copy(n).multiplyScalar(amount),r=new Vector3();
  for(const p of parts){
   const body=p.body;if(!body.isDynamic())continue;const inv=inverseInertia(body,invC);if(inv.determinant()<1e-18)continue;
   body.applyTorqueImpulse(vTmp.copy(dw).applyMatrix3(inv.invert()),true);
   const c=body.worldCom();r.set(c.x-pivot.x,c.y-pivot.y,c.z-pivot.z);body.applyImpulse(vTmp.crossVectors(dw,r).multiplyScalar(body.mass()),true);
  }
 }
 // «Тонус мышц»: a weak implicit spring towards the relaxed joint rotation.
 // In weightlessness the figure floats into the NASA posture; under gravity it
 // only colours how the body lands — it never lifts an arm against its weight.
 relax(link,stiffness){
  target.copy(link.relaxed);if(!this.rotationError(axis))return;
  impulse.add(velocityCorrection(axis,vTmp.copy(relVel),stiffness,1.6*Math.sqrt(stiffness)).clampLength(0,1.5));
 }
 // «Обмякнуть»: the held muscles let go over `duration` seconds, head and arms
 // first, legs last, so a standing figure folds and falls like in a faint.
 goLimp(on=true,duration=2.2){
  if(!on){this.limp=null;return false;}
  if(this.mode!=='physics')return false;this.limp={t:0,duration};for(const p of this.parts.values())p.body.wakeUp();return true;
 }
 // «Взрыв»: a blast at `center` (m/s at the centre, fading to 0 at `radius`).
 explode(center,power,radius=2.2){
  const hit=explode(this,center,power,radius);if(!hit)return 0;
  this.frozen=false;if(this.mode==='pose'){this.coast=110;for(const p of this.parts.values())this.applyDamping(p);}
  return hit;
 }
 // Implicit angular spring holding `body` at the world orientation `goal`.
 orientSpring(body,goal,strength){
  orientError.copy(goal).multiply(qTmp.copy(body.rotation()).invert()).normalize();if(orientError.w<0)orientError.set(-orientError.x,-orientError.y,-orientError.z,-orientError.w);
  orientAxis.set(orientError.x,orientError.y,orientError.z);const s=orientAxis.length();if(s<1e-7)return;orientAxis.multiplyScalar(2*Math.atan2(s,orientError.w)/s);
  const w=body.angvel();inverseInertia(body,invC);if(invC.determinant()<1e-18)return;
  body.applyTorqueImpulse(velocityCorrection(orientAxis,orientVel.set(w.x,w.y,w.z),strength,2*Math.sqrt(strength)).clampLength(0,3).applyMatrix3(invC.invert()),true);
 }
 applyEffect(){
  const e=this.effect,k=e.strength;if(k<=0)return;
  if(e.type==='drop'){const g=9.81*(.4+2.6*k)*STEP;for(const id of e.ids){const body=this.parts.get(id).body;if(body.isDynamic())body.applyImpulse({x:0,y:-g*body.mass(),z:0},true);}return;}
  const stiffness=30+330*k,damping=2*Math.sqrt(stiffness);
  for(const link of this.joints){
   const goal=e.targets.get(link.b.def.id);if(!goal||!link.b.body.isDynamic())continue;
   qa.copy(link.a.body.rotation());qb.copy(link.b.body.rotation());relative.copy(qa).invert().multiply(qb).normalize();if(relative.w<0)relative.set(-relative.x,-relative.y,-relative.z,-relative.w);
   target.copy(goal);if(!this.rotationError(axis))continue;
   relVel.copy(link.b.body.angvel()).sub(link.a.body.angvel());
   inverseInertia(link.a.body,invA);inverseInertia(link.b.body,invB);for(let i=0;i<9;i++)invA.elements[i]+=invB.elements[i];if(invA.determinant()<1e-12)continue;
   impulse.copy(velocityCorrection(axis,vTmp.copy(relVel),stiffness,damping).clampLength(0,2)).applyMatrix3(invA.invert());
   link.b.body.applyTorqueImpulse(impulse,true);if(link.a.body.isDynamic())link.a.body.applyTorqueImpulse(impulse.negate(),true);
  }
 }
 // Implicit spring pulling `point` of `body` towards the drag target. The point
 // effective mass includes the lever arm; pulling a thin segment at its tip must
 // not use the centre-of-mass spring's much larger impulse.
 dragSpring(body,point,strength,weight=1){
  const velocity=body.velocityAtPoint(point),offset=point.clone().sub(body.worldCom());
  cross.set(0,-offset.z,offset.y,offset.z,0,-offset.x,-offset.y,offset.x,0);
  const inverseMass=cross.clone().multiply(inverseInertia(body,invB)).multiply(cross).multiplyScalar(-1);
  const invMass=body.invMass();for(const i of [0,4,8])inverseMass.elements[i]+=invMass;
  if(inverseMass.determinant()<1e-18)return;
  const force=velocityCorrection(this.drag.target.clone().sub(point),velocity,strength,2*Math.sqrt(strength)).clampLength(0,.45).applyMatrix3(inverseMass.invert()).multiplyScalar(weight);
  body.applyImpulseAtPoint(force,point,true);
 }
 // World-space axis-angle that turns the current relative rotation into `target`.
 rotationError(out){
  errorQ.copy(qa).multiply(target.multiply(qTmp.copy(relative).invert())).multiply(qTmp.copy(qa).invert()).normalize();
  if(errorQ.w<0)errorQ.set(-errorQ.x,-errorQ.y,-errorQ.z,-errorQ.w);
  out.set(errorQ.x,errorQ.y,errorQ.z);const sinHalf=out.length();if(sinHalf<1e-8)return false;
  out.multiplyScalar(2*Math.atan2(sinHalf,errorQ.w)/sinHalf);return true;
 }
 // Called once per world step, after the solver.
 afterStep(){
  if(this.coast>0&&--this.coast===0&&this.mode==='pose'&&!this.drag){this.freeze();}
  if(this.resolving>0&&--this.resolving===0){this.applyCollisionFilter();if(this.mode==='pose'&&!this.drag&&!this.rotation&&!this.coast)this.freeze();}
 }
 snapshot(){return {version:1,rig:this.rigId,parts:[...this.parts].map(([id,p])=>({id,p:Object.values(p.body.translation()),q:Object.values(p.body.rotation()),pinned:p.pinned,...(p.anchor?{anchor:true}:{})}))};}
 validate(data){
  if(!this.creature&&isLegacyHumanPose(data,this.defs))Object.assign(data,migratePoseToCurrent(data,this.defs,this.rigId));
  if((data?.rig!==undefined&&!(this.creature||this.rigId!==RIG_SCHEMA.id?[this.rigId]:SUPPORTED_RIG_IDS).includes(data.rig))||data?.version!==1||!Array.isArray(data.parts)||data.parts.length!==this.parts.size)throw new Error('Неверный формат позы');
  const ids=new Set();
  for(const x of data.parts){
   if(!this.parts.has(x.id)||ids.has(x.id)||!Array.isArray(x.p)||x.p.length!==3||!Array.isArray(x.q)||x.q.length!==4||![...x.p,...x.q].every(Number.isFinite)||x.p.some(v=>Math.abs(v)>100)||Math.abs(Math.hypot(...x.q)-1)>.02||typeof x.pinned!=='boolean'||x.anchor!==undefined&&typeof x.anchor!=='boolean')throw new Error('Некорректные данные позы');
   ids.add(x.id);
  }
  return data;
 }
 restore(data){
  this.validate(data);data=migratePoseToCurrent(data,this.defs,this.rigId); this.resolving=0;this.coast=0;this.endDrag();this.endRotate();this.endEffect(false);this.clearPins();this.applyCollisionFilter();
  for(const x of data.parts){const p=this.parts.get(x.id);p.body.setTranslation(V(x.p),true);p.body.setRotation(Q(x.q).normalize(),true);p.body.setLinvel(zero,true);p.body.setAngvel(zero,true);if(x.pinned)this.togglePin(x.id);}
  for(const x of data.parts)if(x.anchor&&!x.pinned)this.setAnchor(x.id,true);
  this.frozen=this.mode==='pose';if(this.mode==='physics')this.captureHold();
 }
 setPreset(name){
  const preset=this.presets[name];if(!preset)throw new Error('Неизвестная поза');
  this.endDrag();this.endRotate();this.clearPins();
  for(const def of this.defs){
   const p=this.parts.get(def.id), rot=(preset.rot[def.id]??[0,0,0]).map(v=>v*rad);
   const local=new Quaternion().setFromEuler(new Euler(...rot,def.rotationOrder??'XYZ'));
   let pos,quat;
   if(!def.parent){pos=V(preset.root).multiplyScalar(this.creature?1:this.rootScale);quat=local;}
   else{
    const parent=this.parts.get(def.parent),qp=new Quaternion().copy(parent.body.rotation());
    const anchor=V(def.anchor).sub(V(parent.def.p)).applyQuaternion(qp).add(parent.body.translation());
    quat=qp.multiply(local);
    pos=V(def.p).sub(V(def.anchor)).applyQuaternion(quat).add(anchor);
   }
   p.body.setTranslation(pos,true);p.body.setRotation(quat,true);p.body.setLinvel(zero,true);p.body.setAngvel(zero,true);
  }
  // Raise the whole rig if a preset would put a collider under the floor.
  let minY=Infinity;
  for(const p of this.parts.values()){
   const q=new Quaternion().copy(p.body.rotation()),s=p.def.size;
   const extent=Math.abs(new Vector3(s[0],0,0).applyQuaternion(q).y)+Math.abs(new Vector3(0,s[1],0).applyQuaternion(q).y)+Math.abs(new Vector3(0,0,s[2]).applyQuaternion(q).y);
   minY=Math.min(minY,p.body.translation().y-extent);
  }
  if(minY<.015)for(const p of this.parts.values()){const t=p.body.translation();p.body.setTranslation({x:t.x,y:t.y-minY+.015,z:t.z},true);}
  this.frozen=this.mode==='pose';if(this.mode==='physics')this.captureHold();
 }
 maxJointError(){return Math.max(...this.joints.map(l=>V([l.a1.x,l.a1.y,l.a1.z]).applyQuaternion(new Quaternion().copy(l.a.body.rotation())).add(l.a.body.translation()).distanceTo(l.a2.clone().applyQuaternion(new Quaternion().copy(l.b.body.rotation())).add(l.b.body.translation()))));}
 dispose(){if(this.ownsWorld)this.world.free();else{this.clearAnchors();removeContactFilters(this.world,this.contactFilters);for(const p of this.parts.values())this.world.removeRigidBody(p.body);}}
}
