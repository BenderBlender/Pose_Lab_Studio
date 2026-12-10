import {Vector3,Quaternion,Matrix3} from 'three';
// «Живое тело». The experiments from Lincoln Margison's video «Improving
// ragdolls forever» (2026), plus what active ragdolls usually add:
//  · soft joint limits: a joint slows down before its range ends instead of
//    hitting a hard stop (physics.js → softLimit);
//  · muscle tone: limp joints drift towards the NASA Neutral Body Posture,
//    the pose of a relaxed body in weightlessness (physics.js → relax);
//  · impact spin: a push or a blast also swings the arms with the push and,
//    when the feet are on the ground, the legs against it, a little randomly;
//  · active ragdoll: the held pose keeps its balance (centre of mass and
//    capture point over the feet, SIMBICON-style feedback), goes limp from the
//    head down to the legs, and a conscious figure reaches out with its arms
//    in a fall (protective arm reaction).
// Everything here runs once per physics step and only on dynamic bodies.
const STEP=1/120,UP=new Vector3(0,1,0);
const com=new Vector3(),vel=new Vector3(),support=new Vector3(),tmp=new Vector3(),tmp2=new Vector3(),axis=new Vector3(),omega=new Vector3();
const q=new Quaternion(),goal=new Quaternion(),inv=new Matrix3();
export const LIVING_DEFAULTS={softLimits:true,tone:.4,balance:true,brace:true};
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
// Deterministic per figure: a test or a repeated blast behaves the same.
export function seeded(seed){let s=seed>>>0;return ()=>{s=s+0x6D2B79F5>>>0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
function inertia(body){if(!body.isDynamic())return null;const m=body.effectiveWorldInvInertia();inv.set(m.m11,m.m12,m.m13,m.m21,m.m22,m.m23,m.m31,m.m32,m.m33);return inv.determinant()<1e-18?null:inv.clone().invert();}
export function centerOfMass(rig,position=com,velocity=vel){
 position.set(0,0,0);velocity.set(0,0,0);let mass=0;
 for(const p of rig.parts.values()){const m=p.body.mass(),c=p.body.worldCom(),v=p.body.linvel();position.x+=c.x*m;position.y+=c.y*m;position.z+=c.z*m;velocity.x+=v.x*m;velocity.y+=v.y*m;velocity.z+=v.z*m;mass+=m;}
 if(mass>0){position.divideScalar(mass);velocity.divideScalar(mass);}return mass;
}
// Feet and toes that touch anything that is not this figure (floor, steps, props).
export function supportParts(rig){
 const world=rig.world,own=rig.ownHandles??=new Set([...rig.parts.values()].map(p=>p.body.handle)),out=[];
 for(const p of rig.parts.values()){
  if(!p.collider||!/^(foot|toes)/.test(p.def.id))continue;let touching=false;
  world.contactPairsWith(p.collider,other=>{if(touching)return;const parent=other.parent();if(parent&&own.has(parent.handle))return;world.contactPair(p.collider,other,m=>{if(m.numContacts()>0)touching=true;});});
  if(touching)out.push(p);
 }
 return out;
}
// How much of the muscles a joint has left while going limp: the head and arms
// let go first, the legs last (the order of the rest heights).
export function limpWindows(defs){
 const ys=defs.map(d=>d.p[1]),lo=Math.min(...ys),hi=Math.max(...ys),span=Math.max(1e-6,hi-lo);
 return new Map(defs.map(d=>{const h=(d.p[1]-lo)/span,a=(1-h)*.55;return [d.id,[a,a+.45]];}));
}
export function limpFactor(rig,id){if(!rig.limp)return 1;const [a,b]=rig.limpWindows.get(id)??[0,1];return 1-smooth(a,b,rig.limp.t);}
// Active balance (ankle strategy of an inverted pendulum): while the feet
// stand, the held figure is tipped as one piece about its support point so
// that the capture point — centre of mass plus velocity/ω0 — returns over the
// feet. The tipping is limited, so a hard push still knocks the figure over,
// and it fades with the legs when the figure goes limp.
export const BALANCE={gain:3,damping:6,reach:.35,strength:.3};
export function balanceStep(rig){
 if(!rig.balance||rig.creature||rig.mode!=='physics'||!(rig.poseHold>0))return 0;
 const k=rig.poseHold*limpFactor(rig,'thighL'),g=rig.gravity;if(k<.05||g<.5)return 0;
 // The middle of the standing feet (toes only count on tiptoe).
 const touching=supportParts(rig),soles=touching.filter(p=>/^foot/.test(p.def.id)),feet=soles.length?soles:touching;if(!feet.length)return 0;
 centerOfMass(rig);support.set(0,0,0);let lowest=Infinity;
 for(const f of feet){const c=f.body.worldCom();support.x+=c.x;support.z+=c.z;lowest=Math.min(lowest,c.y);}support.x/=feet.length;support.z/=feet.length;support.y=lowest;
 const height=Math.max(.25,com.y-support.y),w0=Math.sqrt(g/height),scale=rig.rootScale??1;
 const ex=com.x+vel.x/w0-support.x,ez=com.z+vel.z/w0-support.z,error=Math.hypot(ex,ez);
 // Past the reach of the feet the figure is falling: no hand of god.
 if(error>BALANCE.reach*scale)return 0;
 // Angular acceleration that swings the centre of mass back: about (E × up).
 const ax=(BALANCE.gain*g*ex+BALANCE.damping*vel.x)/height/height,az=(BALANCE.gain*g*ez+BALANCE.damping*vel.z)/height/height;
 const dw=omega.set(-az,0,ax).clampLength(0,BALANCE.strength*g/height).multiplyScalar(STEP*k);
 for(const p of rig.parts.values()){
  const body=p.body,I=inertia(body);if(!I)continue;const c=body.worldCom();tmp.set(c.x-support.x,c.y-support.y,c.z-support.z);
  body.applyTorqueImpulse(tmp2.copy(dw).applyMatrix3(I),true);body.applyImpulse(axis.crossVectors(dw,tmp).multiplyScalar(body.mass()),true);
 }
 return 1-error/(BALANCE.reach*scale);
}
// Protective arm reaction: a conscious figure that tips over reaches towards
// the ground in the direction of the fall. Lying down, it lets go again.
export function braceLevel(rig){
 if(!rig.brace||rig.creature||rig.mode!=='physics'||!(rig.poseHold>0)||rig.gravity<.5)return 0;
 const chest=rig.parts.get('chest');if(!chest?.body.isDynamic())return 0;
 const conscious=rig.limp?1-rig.limp.t:1;if(conscious<.05)return 0;
 centerOfMass(rig);const up=tmp.copy(UP).applyQuaternion(q.copy(chest.body.rotation())),tilt=Math.acos(Math.max(-1,Math.min(1,up.y)));
 const high=smooth(.25,.5,chest.body.translation().y/chest.def.p[1]);
 return Math.max(smooth(.45,1.05,tilt),smooth(.9,2.2,-vel.y))*high*conscious;
}
// Arm reflex targets for the joint motors (physics.js → configureMotor): the
// upper arm turned onto «towards the ground in the direction of the fall»,
// the elbow almost straight. Without a fall the targets are cleared.
export const BRACE={stiffness:600,damping:50,elbow:-15*Math.PI/180};
export function braceTargets(rig,level){
 const chest=rig.parts.get('chest');let fall=null,right=null;
 if(level>0&&chest){const cq=q.copy(chest.body.rotation()),up=tmp.copy(UP).applyQuaternion(cq);fall=new Vector3(up.x,0,up.z);if(fall.lengthSq()<.02)fall.set(0,0,1).applyQuaternion(cq).setY(0);fall.normalize();right=new Vector3(1,0,0).applyQuaternion(cq);}
 for(const link of rig.joints){
  const id=link.b.def.id,upper=/^upperArm/.test(id),fore=/^forearm/.test(id);if(!upper&&!fore)continue;
  if(!fall){if(link.braceTarget){link.braceTarget=null;link.dirty=true;}continue;}
  if(fore)link.braceTarget??=new Quaternion().setFromAxisAngle(link.hingeLocal,BRACE.elbow);
  else{
   const out=right.clone().multiplyScalar(id.endsWith('L')?-1:1),want=fall.clone().multiplyScalar(.75).add(new Vector3(0,-.62,0)).addScaledVector(out,.3).normalize();
   // Limbs run along local −Y from their joint: turn that onto `want`, then
   // express the result relative to the parent (the motor's frame).
   const qb=new Quaternion().copy(link.b.body.rotation()),along=new Vector3(0,-1,0).applyQuaternion(qb);
   const world=goal.setFromUnitVectors(along,want).multiply(qb),rel=new Quaternion().copy(link.a.body.rotation()).invert().multiply(world).normalize();if(rel.w<0)rel.set(-rel.x,-rel.y,-rel.z,-rel.w);
   link.braceTarget=rel;
  }
  link.dirty=true;
 }
}
// Impact spin: on top of the push, the upper arms swing with it and the
// thighs against it when the feet stand (they resist, so the body leaves them
// behind), each limb a little differently.
export const SPIN=.2;
export function impactSpin(rig,velocity){
 const speed=Math.min(14,velocity.length())*(rig.spin??1);if(speed<.5)return 0;const push=velocity.clone().normalize(),grounded=supportParts(rig).length>0,random=rig.random??Math.random;let n=0;
 for(const link of rig.joints){
  const id=link.b.def.id,arm=/^upperArm/.test(id),leg=/^thigh/.test(id);if(!arm&&!leg)continue;
  const body=link.b.body;if(!body.isDynamic())continue;
  const pivot=rig.pivotOf(id),r=new Vector3().copy(body.worldCom()).sub(pivot),len2=r.lengthSq();if(len2<1e-6)continue;
  const w=new Vector3().crossVectors(r,push.clone().multiplyScalar(arm?1:grounded?-1:.6)).divideScalar(len2).multiplyScalar(speed*SPIN*(.6+.8*random()));
  w.add(new Vector3(random()-.5,random()-.5,random()-.5).multiplyScalar(w.length()*.5));
  // The whole limb (arm with hand, leg with foot) swings about its joint.
  const turn=w.length();if(turn<1e-6)continue;rig.turnAbout(link.chain,pivot,w.divideScalar(turn),turn);n++;
 }
 return n;
}
// «Взрыв»: every part within `radius` gets a kick away from the centre (and a
// little up), stronger closer in, then the limbs get their impact spin.
export function explode(rig,center,power,radius=2.2){
 const sum=new Vector3();let weight=0,hit=0;
 for(const p of rig.parts.values()){
  if(!p.body.isDynamic())continue;const off=new Vector3().copy(p.body.worldCom()).sub(center),dist=off.length();if(dist>radius)continue;
  const f=Math.pow(1-dist/radius,1.5),dir=off.add(new Vector3(0,.35*Math.max(dist,.3)+.15,0)).normalize(),dv=dir.multiplyScalar(power*f);
  p.body.applyImpulse(dv.clone().multiplyScalar(p.body.mass()),true);sum.addScaledVector(dv,p.body.mass());weight+=p.body.mass();hit++;
 }
 if(!hit)return 0;
 for(const p of rig.parts.values())p.body.wakeUp();
 impactSpin(rig,sum.divideScalar(weight));
 return hit;
}
