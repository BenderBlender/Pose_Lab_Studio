import test from 'node:test';
import assert from 'node:assert/strict';
import {MeshStandardMaterial,Vector3} from 'three';
import {Ragdoll} from '../src/physics.js';
import {createPartVisual,disposeVisual} from '../src/models.js';
import {handPreset} from '../src/hands.js';
import {syncHandColliders,clearHandColliders} from '../src/hand-colliders.js';

test('procedural fingers follow open/fist poses, reuse shapes, filter contacts and clean up',async()=>{
 const rig=await Ragdoll.create(),material=new MeshStandardMaterial(),state={rig,variant:'anatomical',handPoses:{handL:handPreset('open'),handR:handPreset('open')},meshes:new Map()};
 const visuals=()=>{for(const hand of ['handL','handR']){const part=rig.parts.get(hand);if(state.meshes.has(hand))disposeVisual(state.meshes.get(hand).group);const group=createPartVisual(part.def,state.variant,material,state.handPoses[hand]);group.position.copy(part.body.translation());group.quaternion.copy(part.body.rotation());state.meshes.set(hand,{group});}};
 try{
  const before=rig.world.colliders.len();visuals();syncHandColliders(state);assert.equal(state.handColliders.length,30);assert.equal(rig.world.colliders.len(),before+30);
  const ids=state.handColliders.map(c=>c.handle),positions=state.handColliders.map(c=>({...c.translationWrtParent()}));state.handPoses.handL=handPreset('fist');visuals();syncHandColliders(state);
  assert.deepEqual(state.handColliders.map(c=>c.handle),ids);assert.ok(state.handColliders.some((c,i)=>new Vector3().copy(c.translationWrtParent()).distanceTo(positions[i])>.01));
  rig.setCollisionMode('off');for(const c of state.handColliders)assert.equal(c.collisionGroups()&65535,0);rig.setCollisionMode('all');
  for(const part of rig.parts.values())assert.ok(Math.abs(part.body.mass()-part.def.mass)<1e-5);
  clearHandColliders(state);assert.equal(rig.world.colliders.len(),before);
 }finally{for(const m of state.meshes.values())disposeVisual(m.group);material.dispose();rig.dispose();}
});
