// Ragdoll-style posing gizmos: Pin, Move, Drop, Smooth, Restore, Force.
import test from 'node:test';import assert from 'node:assert/strict';import {Vector3,Quaternion} from 'three';import {Ragdoll} from '../src/physics.js';
const pos=(r,id)=>new Vector3().copy(r.parts.get(id).body.translation());
const rot=(r,id)=>new Quaternion().copy(r.parts.get(id).body.rotation());
const relative=(r,id)=>{const d=r.parts.get(id).def;return rot(r,d.parent).invert().multiply(rot(r,id)).normalize();};
const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.dot(b))));
const run=(r,n)=>{for(let i=0;i<n;i++)r.step();};

test('pin holds the centre of mass but lets the part turn, and survives snapshots',async()=>{const r=await Ragdoll.create();try{
 r.setPreset('neutral');assert.equal(r.setAnchor('handL',true),true);const point=new Vector3().copy(r.parts.get('handL').body.worldCom()),q0=rot(r,'handL');
 r.beginDrag('chest',pos(r,'chest'));r.drag.target.add(new Vector3(.25,-.15,.2));run(r,360);
 assert.ok(new Vector3().copy(r.parts.get('handL').body.worldCom()).distanceTo(point)<.02,'pinned hand stays');
 assert.ok(angle(q0,rot(r,'handL'))>.05,'pinned hand still turns');r.endDrag();
 const pose=r.snapshot();assert.equal(pose.parts.find(p=>p.id==='handL').anchor,true);
 r.setPreset('seated');assert.equal(r.parts.get('handL').anchor,null);r.restore(pose);assert.ok(r.parts.get('handL').anchor);
 assert.equal(r.setAnchor('handL',false),false);assert.ok(r.maxJointError()<.03);
}finally{r.dispose();}});

test('move keeps the dragged part orientation and freezes the branching parent',async()=>{const r=await Ragdoll.create();try{
 r.setPreset('neutral');const hand=pos(r,'handL'),q0=rot(r,'handL'),chest=pos(r,'chest');
 r.beginDrag('handL',hand,{orient:true,freeze:true});assert.equal(r.drag.frozen?.def.id,'chest');
 r.drag.target.copy(hand).add(new Vector3(.1,.3,.25));run(r,400);
 assert.ok(pos(r,'handL').distanceTo(r.drag.target)<.12,`hand reaches ${pos(r,'handL').distanceTo(r.drag.target)}`);
 assert.ok(angle(q0,rot(r,'handL'))<.2,`hand orientation kept ${angle(q0,rot(r,'handL'))}`);
 assert.ok(pos(r,'chest').distanceTo(chest)<1e-4,'chest frozen');r.endDrag();
 assert.ok(r.parts.get('chest').body.isDynamic(),'chest released');assert.ok(r.maxJointError()<.04);
}finally{r.dispose();}});

test('drop pulls a limb down, smooth and restore bring it back to neutral',async()=>{const r=await Ragdoll.create();try{
 r.setPreset('neutral');r.restorePart('pelvis');run(r,40);const hand=pos(r,'handL').y,pelvis=pos(r,'pelvis');
 // Raise the arm first, then let «Уронить» bring it down.
 r.beginDrag('handL',pos(r,'handL'));r.drag.target.add(new Vector3(-.3,.55,0));run(r,300);r.endDrag();const raised=pos(r,'handL').y;assert.ok(raised>hand+.2);
 r.beginEffect('drop','upperArmL');r.setEffectStrength(1);run(r,240);r.endEffect();
 assert.ok(pos(r,'handL').y<raised-.15,`dropped ${raised} → ${pos(r,'handL').y}`);assert.ok(pos(r,'pelvis').distanceTo(pelvis)<.03,'body stays while the arm drops');
 // Bend the elbow, then smooth it back.
 const bend=()=>{const d=r.parts.get('forearmL').def,axis=new Vector3(...(d.hingeAxis??[1,0,0])).normalize().applyQuaternion(rot(r,'forearmL'));r.beginRotate('forearmL');r.updateRotate(new Quaternion().setFromAxisAngle(axis,-1.1));run(r,2);r.endRotate();};
 bend();if(angle(relative(r,'forearmL'),r.neutralRotation('forearmL'))<.3){r.restorePart('forearmL');const d=r.parts.get('forearmL').def,axis=new Vector3(...(d.hingeAxis??[1,0,0])).normalize().applyQuaternion(rot(r,'forearmL'));r.beginRotate('forearmL');r.updateRotate(new Quaternion().setFromAxisAngle(axis,1.1));run(r,2);r.endRotate();}
 const bent=angle(relative(r,'forearmL'),r.neutralRotation('forearmL'));assert.ok(bent>.3,`bent ${bent}`);
 r.beginEffect('smooth','upperArmL');r.setEffectStrength(1);run(r,360);r.endEffect();
 const smoothed=angle(relative(r,'forearmL'),r.neutralRotation('forearmL'));assert.ok(smoothed<bent*.5,`smooth ${bent} → ${smoothed}`);
 bend();r.restorePart('upperArmL');for(const id of ['upperArmL','forearmL','handL'])assert.ok(angle(relative(r,id),r.neutralRotation(id))<.01,id);
 assert.ok(r.maxJointError()<1e-4);
}finally{r.dispose();}});

test('force knocks the figure in the pushed direction and settles',async()=>{const r=await Ragdoll.create();try{
 r.setPreset('neutral');const before=pos(r,'pelvis');assert.ok(r.applyForce('chest',pos(r,'chest'),new Vector3(3,0,0)));run(r,240);
 assert.ok(pos(r,'pelvis').x>before.x+.1,`pushed ${pos(r,'pelvis').x-before.x}`);assert.ok(!r.active||r.coast===0);
 for(const p of r.parts.values())assert.ok(Object.values(p.body.translation()).every(Number.isFinite));
}finally{r.dispose();}});

test('attach holds one body part to another, across characters, and round-trips through the scene file',async()=>{
 const {SceneProject}=await import('../src/project.js');const {MotionController}=await import('../src/motion.js');const {attachParts}=await import('../src/staging-data.js');const THREE=await import('three');
 const rig=await Ragdoll.create();const view={scene:new THREE.Scene(),addActor(){},removeActor(){},activateActor(){}};const project=new SceneProject(rig,view,new MotionController(rig));
 try{
  const b=project.addActor('adult').rig;project.activate('actor-1');
  // Hand of the first figure on the second figure's shoulder.
  const a=project.actors.get('actor-1').rig;const hand=a.parts.get('handR').body,shoulder=b.parts.get('upperArmL').body;
  hand.setTranslation(new Vector3().copy(shoulder.translation()).add(new Vector3(-.08,.05,0)),true);
  const x=attachParts(project,'actor-1','handR','actor-2','upperArmL');assert.equal(x.targetPartId,'upperArmL');
  const offset=()=>new Vector3().copy(hand.translation()).sub(shoulder.translation()).length();const start=offset();
  b.beginDrag('pelvis',new Vector3().copy(b.parts.get('pelvis').body.translation()));b.drag.target.add(new Vector3(.3,0,.2));for(let i=0;i<300;i++)project.step();b.endDrag();
  assert.ok(Math.abs(offset()-start)<.03,`hand follows the shoulder ${start} → ${offset()}`);
  const {validateAttachments,rebuildAttachments}=await import('../src/staging-data.js');
  const scene={actors:[{id:'actor-1',pose:a.snapshot()},{id:'actor-2',pose:b.snapshot()}],props:{items:[]},attachments:structuredClone(project.attachments)};validateAttachments(scene);
  assert.throws(()=>validateAttachments({...scene,attachments:[{...scene.attachments[0],targetActorId:'actor-1',targetPartId:'handR'}]}));
  rebuildAttachments(project);assert.equal(project.attachments.length,1);assert.equal(project.attachmentJoints.length,1);
  assert.throws(()=>attachParts(project,'actor-1','forearmR','actor-1','handR'),/суставом/);
  project.removeActor('actor-2');assert.equal(project.attachments.length,0);
 }finally{project.world.free();}
});

test('a child is dragged by the hand like an adult: the chest stays (light-part threshold scales with the figure)',async()=>{
 const {characterDefinition,characterConfig}=await import('../src/characters.js');
 for(const profile of ['adult','child']){const r=await Ragdoll.create(characterDefinition(characterConfig(profile)));try{
  r.setPreset('neutral');run(r,30);const chest=pos(r,'chest'),hand=pos(r,'handL');
  r.beginDrag('handL',hand);r.drag.target.copy(hand).add(new Vector3(-.25,.1,.15));run(r,240);
  assert.ok(pos(r,'handL').distanceTo(hand)>.25,`${profile} hand follows`);assert.ok(pos(r,'chest').distanceTo(chest)<.05,`${profile} chest moved ${pos(r,'chest').distanceTo(chest)}`);r.endDrag();
 }finally{r.dispose();}}
});
