import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {Ragdoll} from '../src/physics.js';
import {MotionController} from '../src/motion.js';
import {SceneProject} from '../src/project.js';
import {CHAIR} from '../src/props.js';

test('chair has a solid seat, open leg space and one rigid placement for every collider',async()=>{
 const rig=await Ragdoll.create();
 try{
  const project=new SceneProject(rig,{scene:new THREE.Scene()},new MotionController(rig));
  project.setStage('chair');assert.equal(project.objects.length,1);
  const object=project.objects[0],body=object.bodies.get('actor-1');
  assert.equal(body.numColliders(),CHAIR.parts.length);
  const ball=rig.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(.85,.75,-.15));
  rig.world.createCollider(RAPIER.ColliderDesc.ball(.04),ball);
  rig.world.gravity={x:0,y:-9.81,z:0};
  for(let i=0;i<180;i++)rig.world.step();
  assert.ok(Math.abs(ball.translation().y-.5)<.008,'seat supports a falling body at 46 cm');
  const ray=new RAPIER.Ray({x:.85,y:.2,z:.65},{x:0,y:0,z:-1});
  for(let i=0;i<body.numColliders();i++)assert.equal(body.collider(i).castRay(ray,1.2,true),-1,'space between legs stays open');
  const original=project.exportProps();
  const turn=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2);
  project.restoreProps([{id:'prop-1',position:[2,.1,1],rotation:turn.toArray()}]);
  rig.world.propagateModifiedBodyPositionsToColliders();
  for(let i=0;i<body.numColliders();i++){
   const expected=new THREE.Vector3(...CHAIR.parts[i].position).applyQuaternion(turn).add(new THREE.Vector3(2,.1,1));
   assert.ok(expected.distanceTo(new THREE.Vector3().copy(body.collider(i).translation()))<1e-6);
  }
  const target=project.propTargets()[0];assert.ok(new THREE.Vector3(...target.seat).distanceTo(new THREE.Vector3(2,.56,1))<1e-6);assert.ok(Math.abs(target.forward[0]-1)<1e-6);
  project.restoreProps(original);assert.deepEqual(project.exportProps(),original);
  project.setStage('empty');assert.equal(project.objects.length,0);assert.equal(project.propTargets().length,0);
 }finally{rig.dispose();}
});
