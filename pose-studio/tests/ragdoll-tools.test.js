import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Quaternion} from 'three';
import {Ragdoll,FLOOR_BIT} from '../src/physics.js';
import {PARTS,LEGACY_PART_IDS,RIG_SCHEMA,forwardKinematics,presetFrame,legacySchema,toLegacyFrame,upgradeClip} from '../src/rig.js';
import {characterConfig,characterDefinition} from '../src/characters.js';
import {RAGDOLL_TEMPLATES,templateSpec,specFromDescription,normalizeRagdollSpec,validateRagdollSpec} from '../src/ragdoll-builder.js';
import {mirrorPose,copySide} from '../src/pose-tools.js';
import {SceneProject} from '../src/project.js';
import {MotionController,validateClip} from '../src/motion.js';
import * as THREE from 'three';
import {handPreset} from '../src/hands.js';

const settle=(r,steps)=>{for(let i=0;i<steps;i++)r.step();};
const finite=r=>[...r.parts.values()].every(p=>Object.values(p.body.translation()).every(Number.isFinite));

test('every constructor template builds a stable ragdoll that lands on the floor',async()=>{
 for(const id of Object.keys(RAGDOLL_TEMPLATES)){
  const def=characterDefinition(characterConfig('custom',{ragdoll:templateSpec(id)}));const r=await Ragdoll.create(def);
  try{
   assert.ok(r.maxJointError()<1e-5,id+': rest pose keeps every joint');
   r.setMode('physics');settle(r,360);assert.ok(finite(r),id+': finite');
   for(const p of r.parts.values())assert.ok(p.body.translation().y>-.05,id+': stays above the floor');
   assert.ok(r.maxJointError()<.03,id+': joints hold together '+r.maxJointError());
   const speed=Math.max(...[...r.parts.values()].map(p=>{const v=p.body.linvel();return Math.hypot(v.x,v.y,v.z);}));assert.ok(speed<2.5,id+': no explosive motion '+speed);
  }finally{r.dispose();}
 }
});
test('descriptions pick a body plan and modifiers offline',()=>{
 assert.equal(specFromDescription('Маленький гоблин с длинными руками').notes[0],'Гоблин');
 assert.ok(specFromDescription('Дракон').spec.nodes.some(n=>n.id==='wingArmL'));
 assert.ok(specFromDescription('собака с хвостом').spec.nodes.some(n=>n.id==='tail1'));
 const human=specFromDescription('человек с рогами и хвостом').spec;assert.ok(human.nodes.some(n=>n.id==='hornL')&&human.nodes.some(n=>n.id==='tail1'));
 assert.throws(()=>validateRagdollSpec({...human,nodes:[...human.nodes,{...human.nodes[3]}]}),/повторный/);
});
test('specs written in any order are normalised parents-first',()=>{
 const spec=templateSpec('human');const shuffled={...spec,nodes:[...spec.nodes].reverse()};const fixed=normalizeRagdollSpec(shuffled);
 assert.equal(fixed.nodes[0].id,'pelvis');validateRagdollSpec(fixed);
 assert.equal(characterDefinition(characterConfig('custom',{ragdoll:fixed})).id,characterDefinition(characterConfig('custom',{ragdoll:spec})).id);
});
test('custom ragdolls round-trip through a scene file',async()=>{
 const rig=await Ragdoll.create(),view={scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(32,1,.01,80),controls:{target:new THREE.Vector3(0,1,0),update(){}},actorViews:new Map(),sync(){},removeActor(id){this.actorViews.delete(id);},addActor(r,id){this.actorViews.set(id,{variant:'anatomical',style:'ceramic',handPoses:{handL:handPreset(),handR:handPreset()}});},activateActor(id){this.activeActor=id;this.handPoses=this.actorViews.get(id).handPoses;},setVariant(value){this.actorViews.get(this.activeActor).variant=value;},applyStyle(value){this.actorViews.get(this.activeActor).style=value;}};
 view.addActor(rig,'actor-1');view.activateActor('actor-1');const project=new SceneProject(rig,view,new MotionController(rig));
 try{
  const actor=project.addActor('custom',{ragdoll:templateSpec('goblin')});assert.equal(actor.rig.parts.size,characterDefinition(actor.config).parts.length);
  const scene=JSON.parse(JSON.stringify(project.export()));project.validate(scene);assert.equal(scene.actors[1].character.ragdoll.name,'Гоблин');
  project.restore(scene);assert.equal(project.actors.get(actor.id).rig.rigId,actor.rig.rigId);
 }finally{project.world.free();}
});
test('v4 skeleton converts v3 poses and clips exactly; UniMate still gets 16 joints',async()=>{
 const r=await Ragdoll.create();
 try{
  r.setPreset('contrapposto');const current=r.snapshot(),legacy={version:1,rig:'pose-lab-humanoid-v3',parts:current.parts.filter(p=>LEGACY_PART_IDS.includes(p.id))};
  r.setPreset('neutral');r.restore(structuredClone(legacy));const after=r.snapshot();
  for(const p of legacy.parts){const q=after.parts.find(x=>x.id===p.id);if(['footL','footR'].includes(p.id))continue;assert.ok(new Vector3(...p.p).distanceTo(new Vector3(...q.p))<1e-5,p.id);}
  assert.equal(after.rig,RIG_SCHEMA.id);
  const clip={format:'pose-lab-motion',version:1,rig:'pose-lab-humanoid-v3',units:'metres',upAxis:'Y',name:'v3',frames:[0,1].map(time=>({time,...toLegacyFrame(presetFrame('reach'))}))};
  for(const f of clip.frames)for(const id of Object.keys(f.rotations))if(!LEGACY_PART_IDS.includes(id))delete f.rotations[id];
  validateClip(clip,PARTS);assert.equal(clip.rig,RIG_SCHEMA.id);assert.equal(Object.keys(clip.frames[0].rotations).length,PARTS.length);
  assert.equal(legacySchema().joints.length,16);assert.equal(legacySchema().joints.find(j=>j.id==='head').parent,'chest');
 }finally{r.dispose();}
});
test('phasing keeps the floor, resolve separates gently and ends',async()=>{
 const r=await Ragdoll.create();
 try{
  r.setPhasing(true);for(const p of r.parts.values())assert.equal(p.collider.collisionGroups()&0xffff,FLOOR_BIT);
  r.setPhasing(false);assert.ok(r.resolving>0);settle(r,120);assert.equal(r.resolving,0);assert.ok(r.frozen);
  assert.ok((r.parts.get('head').collider.collisionGroups()&0xffff)&r.collisionBit,'self contacts are back');
 }finally{r.dispose();}
});
test('FK rotation turns only the limb below the joint',async()=>{
 const r=await Ragdoll.create();
 try{
  r.setPreset('neutral');const chest=new Vector3().copy(r.parts.get('chest').body.translation()),hand=new Vector3().copy(r.parts.get('handL').body.translation());
  const pivot=r.beginRotate('upperArmL'),delta=new Quaternion().setFromAxisAngle(new Vector3(0,0,1),-.6);
  for(let i=1;i<=20;i++){r.updateRotate(new Quaternion().slerp(delta,i/20));r.step();}r.endRotate();
  assert.ok(chest.distanceTo(r.parts.get('chest').body.translation())<.01,'parent stays');
  assert.ok(hand.distanceTo(r.parts.get('handL').body.translation())>.2,'limb moved');
  assert.ok(pivot.distanceTo(r.pivotOf('upperArmL'))<.01,'joint stays in place');assert.ok(r.maxJointError()<.005);
 }finally{r.dispose();}
});
test('mirror twice returns the pose; copying a side makes it symmetric',async()=>{
 const r=await Ragdoll.create();
 try{
  r.setPreset('contrapposto');const pose=r.snapshot(),twice=mirrorPose(mirrorPose(pose,r.defs),r.defs);
  for(const p of pose.parts){const q=twice.parts.find(x=>x.id===p.id);assert.ok(new Vector3(...p.p).distanceTo(new Vector3(...q.p))<1e-5,p.id);}
  const copy=copySide(pose,r.defs,'L'),l=copy.parts.find(p=>p.id==='handL').p,rr=copy.parts.find(p=>p.id==='handR').p,chest=copy.parts.find(p=>p.id==='chest');
  const local=v=>new Vector3(...v).sub(new Vector3(...chest.p)).applyQuaternion(new Quaternion(...chest.q).invert());
  assert.ok(Math.abs(local(l).x+local(rr).x)<.02&&Math.abs(local(l).y-local(rr).y)<.02);
 }finally{r.dispose();}
});
test('pose hold keeps the authored joint angles against gravity',async()=>{
 const deviation=async hold=>{const r=await Ragdoll.create();try{r.setPreset('contrapposto');r.togglePin('pelvis');r.poseHold=hold;r.setMode('physics');settle(r,360);
  return r.joints.reduce((sum,l)=>{const rel=new Quaternion().copy(l.a.body.rotation()).invert().multiply(new Quaternion().copy(l.b.body.rotation()));return sum+rel.angleTo(l.hold);},0)/r.joints.length*180/Math.PI;}finally{r.dispose();}};
 const limp=await deviation(0),held=await deviation(1);assert.ok(held<10&&held<limp*.25,`held ${held}° vs limp ${limp}°`);
});
