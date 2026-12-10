import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Ragdoll} from '../src/physics.js';
import {SceneProject} from '../src/project.js';
import {MotionController} from '../src/motion.js';

async function scene(){
 const rig=await Ragdoll.create();
 const view={scene:new THREE.Scene(),addActor(){},removeActor(){},activateActor(){}};
 return new SceneProject(rig,view,new MotionController(rig));
}
test('actors share one world and environment; cross contacts switch independently of self contacts',async()=>{
 const project=await scene();
 try{
  const a=project.rig,b=project.addActor().rig;
  assert.equal(a.world,b.world);
  project.setStage('chair');
  assert.equal(project.world.bodies.len(),a.parts.size*2+2,'one floor and one compound chair, not one per actor');
  const reset=()=>{a.setPreset('neutral');b.restore(a.snapshot());a.gravity=b.gravity=0;a.setMode('physics');b.setMode('physics');};
  const contact=()=>{let count=0;project.world.contactPair(a.parts.get('head').collider,b.parts.get('head').collider,()=>count++);return count;};
  project.setCollisionMode('environment');reset();project.step();assert.equal(contact(),0);
  project.setCrossCollisions(true);reset();project.step();assert.ok(contact()>0,'different actors collide even with self collision disabled');
  project.setCollisionMode('off');reset();project.step();assert.equal(contact(),0);
  for(const r of [a,b])for(const p of r.parts.values())assert.equal(p.collider.collisionGroups()&65535,0);
  project.setCollisionMode('all');project.setCrossCollisions(false);reset();project.step();assert.equal(contact(),0);
  project.removeActor('actor-1');assert.equal(project.world.bodies.len(),b.parts.size+2,'removing the original actor preserves world and stage');
  project.addActor('octopus');assert.equal(project.world.bodies.len(),b.parts.size+2+41,'actor ID reuse does not duplicate colliders');
 }finally{project.world.free();}
});
test('shared-world drag counts one solver step per frame and frozen scenes do no solver work',async()=>{
 const project=await scene();
 try{
  project.addActor('octopus');let calls=0;const real=project.world.step.bind(project.world);project.world.step=()=>{calls++;real();};
  project.step();assert.equal(calls,0);
  const a=project.actors.get('actor-1').rig;a.beginDrag('handL',new THREE.Vector3().copy(a.parts.get('handL').body.translation()));
  project.step();assert.equal(calls,1);
  a.endDrag();calls=0;project.step();assert.equal(calls,0);
 }finally{project.world.free();}
});
