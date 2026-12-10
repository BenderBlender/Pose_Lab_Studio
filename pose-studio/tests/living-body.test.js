// «Живое тело»: soft joint limits, muscle tone towards the NASA neutral body
// posture, active balance, going limp, the protective arm reaction, impact
// spin and the blast (after Lincoln Margison, «Improving ragdolls forever»).
import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {Vector3,Quaternion,Euler} from 'three';
import {Ragdoll,PARTS,PRESETS} from '../src/physics.js';
import {SceneProject} from '../src/project.js';
import {MotionController} from '../src/motion.js';
import {LIVING_DEFAULTS} from '../src/living-body.js';
import {handPreset} from '../src/hands.js';
const pos=(r,id)=>new Vector3().copy(r.parts.get(id).body.translation());
const rot=(r,id)=>new Quaternion().copy(r.parts.get(id).body.rotation());
const rel=(r,id)=>rot(r,r.parts.get(id).def.parent).invert().multiply(rot(r,id)).normalize();
const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.dot(b))));
const run=(r,n,f)=>{for(let i=0;i<n;i++){r.step();f?.(i);}};
async function figure(options={}){const r=await Ragdoll.create();Object.assign(r,{softLimits:true,tone:0,balance:false,brace:false},options);return r;}

test('«Невесомость» is the NASA neutral body posture within every joint range',async()=>{
 const nbp=PRESETS.nbp;assert.equal(nbp.name,'Невесомость');
 for(const d of PARTS){const v=nbp.rot[d.id];if(!v)continue;
  if(d.hinge)assert.ok(v[0]>=d.hinge[0]&&v[0]<=d.hinge[1],d.id);else d.bounds.forEach(([lo,hi],i)=>assert.ok(v[i]>=lo&&v[i]<=hi,`${d.id} axis ${i}`));}
 // Bent elbows and knees, arms forward, feet pointed.
 assert.ok(nbp.rot.forearmL[0]<-60&&nbp.rot.shinL[0]>30&&nbp.rot.upperArmL[0]<-20&&nbp.rot.footL[0]>10);
 const r=await figure();try{r.setPreset('nbp');assert.ok(r.maxJointError()<.002);for(const l of r.joints)assert.ok(angle(l.relaxed,rel(r,l.b.def.id))<.01,'tone target is the preset');}finally{r.dispose();}
});

test('soft limits damp the bounce off the elbow stop and never move a resting pose',async()=>{
 const swing=async soft=>{const r=await figure({softLimits:soft,gravity:0});try{
  r.setPreset('contrapposto');r.setMode('physics');for(const id of ['upperArmL','clavicleL','chest','spine','pelvis'])r.togglePin(id);
  const fore=pos(r,'forearmL'),hand=pos(r,'handL'),elbow=r.pivotOf('forearmL'),dir=hand.clone().sub(elbow).normalize(),upper=elbow.clone().sub(r.pivotOf('upperArmL')).normalize();
  r.parts.get('forearmL').body.applyImpulseAtPoint(upper.sub(dir.clone().multiplyScalar(dir.dot(upper))).normalize().multiplyScalar(4.2),fore.lerp(hand,.9),true);
  let reached=false,rebound=0;run(r,120,()=>{const a=r.jointAngles('forearmL').hinge;if(a>-2)reached=true;else if(reached)rebound=Math.max(rebound,-a);});
  assert.ok(reached,'the elbow reaches its stop');return rebound;}finally{r.dispose();}};
 const hard=await swing(false),soft=await swing(true);
 assert.ok(hard>60,`hard stop bounces back ${hard.toFixed(0)}°`);assert.ok(soft<hard/3,`soft rebound ${soft.toFixed(0)}° vs hard ${hard.toFixed(0)}°`);
 const r=await figure({gravity:0});try{r.setPreset('contrapposto');r.setMode('physics');const before=r.joints.map(l=>rel(r,l.b.def.id));run(r,240);
  assert.ok(Math.max(...r.joints.map((l,i)=>angle(before[i],rel(r,l.b.def.id))))<.004,'a pose at rest stays');}finally{r.dispose();}
 // Regression: released arms with a bent elbow in the end zone just hang (an
 // earlier brake fed energy in and swung them over the head).
 const arms=await figure({poseHold:1});try{arms.setPreset('contrapposto');arms.setMode('physics');for(const id of ['pelvis','spine','chest'])arms.togglePin(id);run(arms,120);arms.poseHold=0;
  let up=-1,energy=0;run(arms,240,()=>{for(const id of ['upperArmL','upperArmR'])up=Math.max(up,new Vector3(0,-1,0).applyQuaternion(rot(arms,id)).y);energy=Math.max(energy,[...arms.parts.values()].reduce((s,p)=>{const v=p.body.linvel();return s+.5*p.body.mass()*(v.x*v.x+v.y*v.y+v.z*v.z);},0));});
  assert.ok(up<-.8,`arms hang (${up.toFixed(2)})`);assert.ok(energy<15,`no energy gain (${energy.toFixed(1)} J)`);}finally{arms.dispose();}
});

test('muscle tone floats a limp figure into the neutral body posture in weightlessness',async()=>{
 const drift=async tone=>{const r=await figure({tone,gravity:0});try{r.setPreset('reach');r.setMode('physics');const error=()=>r.joints.reduce((s,l)=>s+angle(l.relaxed,rel(r,l.b.def.id)),0)/r.joints.length;const e0=error();run(r,480);assert.ok(r.maxJointError()<.01);return error()/e0;}finally{r.dispose();}};
 assert.ok(await drift(0)>.97,'without tone the pose stays');
 const toned=await drift(.4);assert.ok(toned<.6,`tone 40% halves the distance to the posture in 4 s (${toned.toFixed(2)})`);
 // Fully held muscles win over the tone.
 const r=await figure({tone:1,gravity:0,poseHold:1});try{r.setPreset('reach');r.setMode('physics');const q=rel(r,'upperArmL');run(r,240);assert.ok(angle(q,rel(r,'upperArmL'))<.05);}finally{r.dispose();}
});

test('balance keeps a held figure standing, lets a hard push knock it over',async()=>{
 const stand=async(balance,push)=>{const r=await figure({balance,poseHold:1,tone:.4});try{r.setPreset('contrapposto');r.setMode('physics');run(r,120);if(push)r.applyForce('chest',pos(r,'chest'),new Vector3(push,0,0));run(r,480);return pos(r,'pelvis').y;}finally{r.dispose();}};
 assert.ok(await stand(false,0)<.5,'a held statue without balance topples');
 assert.ok(await stand(true,0)>.9,'with balance it stands');
 assert.ok(await stand(true,4)>.9,'and recovers from a push');
 assert.ok(await stand(true,10)<.5,'a hard push still knocks it over');
});

test('going limp lets go from the head down and folds the figure without a jump',async()=>{
 const r=await figure({balance:true,brace:true,poseHold:1,tone:.4});try{
  r.setPreset('contrapposto');r.setMode('physics');run(r,120);assert.equal(r.goLimp(true),true);
  const factor=id=>r.muscleFactor(r.joints.find(l=>l.b.def.id===id));let top=0,order=null;
  run(r,720,i=>{top=Math.max(top,pos(r,'pelvis').y);if(i===110)order={head:factor('head'),arm:factor('upperArmL'),thigh:factor('thighL'),foot:factor('footL')};});
  assert.ok(order.head<.05&&order.arm<order.thigh&&order.thigh<order.foot,JSON.stringify(order));
  assert.ok(top<1.05,`no jump (${top.toFixed(2)} m)`);assert.ok(pos(r,'pelvis').y<.45,'the figure lies down');assert.ok(r.maxJointError()<.03);
  r.setMode('pose');assert.equal(r.limp,null,'posing resets it');
 }finally{r.dispose();}
});

test('a conscious figure puts its arms out in the direction of a fall',async()=>{
 const reach=async brace=>{const r=await figure({brace,poseHold:.8});try{r.setPreset('neutral');r.setMode('physics');run(r,60);r.applyForce('chest',pos(r,'chest'),new Vector3(0,0,3));let best=-2,level=0;
  run(r,360,()=>{level=Math.max(level,r.braceLevel);const up=new Vector3(0,1,0).applyQuaternion(rot(r,'chest'));if(Math.acos(up.y)<.6||pos(r,'chest').y<.5)return;
   const want=new Vector3(up.x,0,up.z).normalize().multiplyScalar(.75).add(new Vector3(0,-.62,0)).normalize();best=Math.max(best,new Vector3(0,-1,0).applyQuaternion(rot(r,'upperArmL')).dot(want));});return {best,level};}finally{r.dispose();}};
 const off=await reach(false),on=await reach(true);
 assert.equal(off.level,0);assert.ok(on.level>.9);assert.ok(on.best>off.best+.2,`arm towards the fall ${on.best.toFixed(2)} vs ${off.best.toFixed(2)}`);
});

test('a blast throws the figure, swings the arms with it and the standing legs against it',async()=>{
 const blast=async spin=>{const r=await figure();r.spin=spin;try{r.setPreset('neutral');r.setMode('physics');run(r,30);
  const mid=(a,b)=>pos(r,a).add(pos(r,b)).multiplyScalar(.5),hands=mid('handL','handR').sub(pos(r,'chest')).z,feet=mid('footL','footR').sub(pos(r,'pelvis')).z;
  assert.ok(r.explode(new Vector3(0,1,.9),9)>15);run(r,24);
  return {back:pos(r,'chest').z,hands:mid('handL','handR').sub(pos(r,'chest')).z-hands,feet:mid('footL','footR').sub(pos(r,'pelvis')).z-feet,error:r.maxJointError()};}finally{r.dispose();}};
 const plain=await blast(0),spun=await blast(1);
 assert.ok(plain.back<-.1&&spun.back<-.1,'thrown away from the blast');
 assert.ok(spun.hands<plain.hands-.15,`arms fly back with the blast (${spun.hands.toFixed(2)} vs ${plain.hands.toFixed(2)})`);
 assert.ok(spun.feet>plain.feet+.15,`standing legs swing towards it (${spun.feet.toFixed(2)} vs ${plain.feet.toFixed(2)})`);
 assert.ok(spun.error<.05);
 const far=await figure();try{far.setPreset('neutral');far.setMode('physics');assert.equal(far.explode(new Vector3(6,1,0),9,2),0,'out of reach');}finally{far.dispose();}
});

test('living-body settings are saved per figure and old scenes get the defaults',async()=>{
 const rig=await Ragdoll.create();
 const view={scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(32,1,.01,80),controls:{target:new THREE.Vector3(0,1,0),update(){}},actorViews:new Map(),sync(){},removeActor(id){this.actorViews.delete(id);},addActor(r,id){this.actorViews.set(id,{variant:'anatomical',style:'ceramic',handPoses:{handL:handPreset(),handR:handPreset()}});},activateActor(id){this.activeActor=id;this.handPoses=this.actorViews.get(id).handPoses;},setVariant(){},applyStyle(){}};
 view.camera.position.set(2,2,5);view.addActor(rig,'actor-1');view.activateActor('actor-1');const project=new SceneProject(rig,view,new MotionController(rig));
 try{
  Object.assign(rig,{softLimits:false,tone:.8,balance:false,brace:false});const data=project.export();
  assert.deepEqual({softLimits:data.actors[0].physics.softLimits,tone:data.actors[0].physics.tone,balance:data.actors[0].physics.balance,brace:data.actors[0].physics.brace},{softLimits:false,tone:.8,balance:false,brace:false});
  Object.assign(rig,LIVING_DEFAULTS);project.restore(structuredClone(data));assert.equal(project.rig.softLimits,false);assert.equal(project.rig.tone,.8);
  const legacy=structuredClone(data);for(const k of Object.keys(LIVING_DEFAULTS))delete legacy.actors[0].physics[k];project.restore(legacy);
  for(const [k,v] of Object.entries(LIVING_DEFAULTS))assert.equal(project.rig[k],v,k);
  const bad=structuredClone(data);bad.actors[0].physics.tone=3;assert.throws(()=>project.restore(bad),/физики/);
 }finally{rig.dispose();}
});
