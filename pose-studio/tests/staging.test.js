import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Ragdoll} from '../src/physics.js';
import {SceneProject} from '../src/project.js';
import {MotionController} from '../src/motion.js';
import {handPreset} from '../src/hands.js';
import {attachPart,captureStaging,captureCamera,applyCamera} from '../src/staging-data.js';
import {previewPlacement,transformPlacement} from '../src/placement.js';
import {resetSelection} from '../src/reset-state.js';

test('reset checkpoint round-trips and selected reset leaves camera and other objects intact',async()=>{
 const p=await scene();try{
  p.setStage('chair');const baseline=p.export({includeWorkspace:false});p.workspace.resetScene=structuredClone(baseline);
  p.rig.setPreset('dancer');p.view.camera.position.x=7;const moved=p.exportProps();moved[0].position[0]=3;p.restoreProps(moved);
  const changed=p.export(),selected=resetSelection(changed,baseline,['actor-1'],new Map());p.validate(selected);
  assert.deepEqual(selected.actors[0],baseline.actors[0]);assert.deepEqual(selected.camera,changed.camera);assert.deepEqual(selected.props,changed.props);assert.deepEqual(p.export(),changed);
  const props=resetSelection(changed,baseline,['prop-1'],new Map());assert.deepEqual(props.props,baseline.props);assert.deepEqual(props.actors,changed.actors);
  p.restore(JSON.parse(JSON.stringify(changed)));assert.deepEqual(p.workspace.resetScene,baseline);
  const bad=structuredClone(changed);bad.workspace.resetScene.workspace={};assert.throws(()=>p.validate(bad));
 }finally{p.world.free();}
});

test('rope attachment limits distance and contact preference survives scene restore',async()=>{
 const p=await scene();try{
  p.setStage('cube');p.setCollisionMode('off');attachPart(p,'actor-1','handL','prop-1',false,{kind:'rope',distance:.35,contacts:true});
  assert.equal(p.attachmentJoints[0].contactsEnabled(),true);const saved=p.export();p.restore(saved);assert.equal(p.attachmentJoints[0].contactsEnabled(),true);
  p.rig.setMode('physics');for(let i=0;i<360;i++)p.step();
  assert.ok(new THREE.Vector3().copy(p.rig.parts.get('handL').body.translation()).distanceTo(p.objects[0].mesh.position)<.4);
  const bad=structuredClone(saved);bad.attachments[0].distance=-1;assert.throws(()=>p.validate(bad));
 }finally{p.world.free();}
});
async function scene(){
 const rig=await Ragdoll.create();
 const view={scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(32,1,.01,80),controls:{target:new THREE.Vector3(0,1,0),update(){}},actorViews:new Map(),sync(){},removeActor(id){this.actorViews.delete(id);},addActor(r,id){this.actorViews.set(id,{variant:'anatomical',style:'ceramic',handPoses:{handL:handPreset(),handR:handPreset()}});},activateActor(id){this.activeActor=id;this.handPoses=this.actorViews.get(id).handPoses;},setVariant(value){this.actorViews.get(this.activeActor).variant=value;},applyStyle(value){this.actorViews.get(this.activeActor).style=value;}};
 view.camera.position.set(2,2,5);view.addActor(rig,'actor-1');view.activateActor('actor-1');return new SceneProject(rig,view,new MotionController(rig));
}
test('shots, cameras, contacts and poses round-trip; malformed nested shots are rejected atomically',async()=>{
 const p=await scene();try{
  p.view.cameraRoll=37;p.setStage('chair');p.setCollisionMode('environment');p.setCrossCollisions(true);p.rig.stiffness=.8;
  p.workspace.cameras.push({id:'c1',name:'Крупный план',camera:captureCamera(p)});
  const shot=captureStaging(p);assert.equal(shot.workspace,undefined);p.workspace.shots.push({id:'s1',name:'Постановка',scene:shot});
  const saved=JSON.parse(JSON.stringify(p.export()));p.restore(saved);const restored=p.export();for(let i=0;i<saved.actors[0].pose.parts.length;i++){const a=saved.actors[0].pose.parts[i],b=restored.actors[0].pose.parts[i];assert.ok(new THREE.Vector3(...a.p).distanceTo(new THREE.Vector3(...b.p))<1e-6);assert.ok(new THREE.Quaternion(...a.q).normalize().angleTo(new THREE.Quaternion(...b.q).normalize())<1e-6);}assert.deepEqual(restored.workspace,saved.workspace);assert.deepEqual(restored.settings,saved.settings);assert.equal(p.view.cameraRoll,37);
  const bad=structuredClone(saved);bad.workspace.shots[0].scene.workspace={};assert.throws(()=>p.restore(bad));assert.deepEqual(p.export(),restored);
  const badContact=structuredClone(saved);badContact.settings.collisionMode='bad';assert.throws(()=>p.restore(badContact));assert.deepEqual(p.export(),restored);
  const old=structuredClone(shot);delete old.settings;delete old.camera.roll;delete old.attachments;p.restore(old);assert.equal(p.collisionMode,'all');assert.equal(p.view.cameraRoll,0);
 }finally{p.world.free();}
});
test('prop attachments follow translation and rotation and survive save/load without leaking joints',async()=>{
 const p=await scene();try{
  p.setStage('chair');attachPart(p,'actor-1','handL','prop-1',true);
  const saved=p.export(),count=p.world.impulseJoints.len();p.restore(saved);assert.equal(p.world.impulseJoints.len(),count);
  p.setCollisionMode('off');const prop=p.exportProps()[0];prop.position[0]+=.15;prop.rotation=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),.1).toArray();p.restoreProps([prop]);
  p.settleSteps=240;for(let i=0;i<240;i++)p.step();
  const attachment=p.attachments[0],object=p.objects[0],expected=new THREE.Vector3(...attachment.position).applyQuaternion(object.mesh.quaternion).add(object.mesh.position),part=p.rig.parts.get('handL');
  assert.ok(expected.distanceTo(part.body.translation())<.003);assert.ok(p.rig.maxJointError()<.003);
  const q=object.mesh.quaternion.clone().multiply(new THREE.Quaternion(...attachment.rotation));assert.ok(q.angleTo(new THREE.Quaternion().copy(part.body.rotation()))<.01);
  p.setStage('empty');assert.equal(p.attachments.length,0);assert.equal(p.world.impulseJoints.len(),p.rig.joints.length);
 }finally{p.world.free();}
});
test('placement preview matches committed transforms without copying clip and shot payloads',async()=>{
 const p=await scene();try{
  const data=p.export(),options={translation:[1,.2,3],yaw:.4,pivot:[0,0,0]},ids=['actor-1'];
  const preview=previewPlacement(data,ids,options),full=transformPlacement(data,ids,options);
  assert.deepEqual(preview.actors[0].pose,full.actors[0].pose);assert.equal(preview.actors[0].motion,undefined);assert.equal(preview.workspace,undefined);
 }finally{p.world.free();}
});
