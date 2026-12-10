import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {Vector3,Quaternion} from 'three';
import {Ragdoll} from '../src/physics.js';
import {SceneProject,baseLimits} from '../src/project.js';
import {MotionController} from '../src/motion.js';
import {handPreset} from '../src/hands.js';
import {characterConfig,characterDefinition,validateShapes,validateLimits} from '../src/characters.js';
import {PROPORTIONS,templateSpec,symmetrize,groundSpec,validateRagdollSpec,buildRagdollDefinition} from '../src/ragdoll-builder.js';

async function scene(){
 const rig=await Ragdoll.create();
 const view={scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(32,1,.01,80),controls:{target:new THREE.Vector3(0,1,0),update(){}},actorViews:new Map(),sync(){},removeActor(id){this.actorViews.delete(id);},addActor(r,id){this.actorViews.set(id,{variant:'anatomical',style:'ceramic',handPoses:{handL:handPreset(),handR:handPreset()}});},activateActor(id){this.activeActor=id;this.handPoses=this.actorViews.get(id).handPoses;},setVariant(value){this.actorViews.get(this.activeActor).variant=value;},applyStyle(value){this.actorViews.get(this.activeActor).style=value;}};
 view.addActor(rig,'actor-1');view.activateActor('actor-1');return new SceneProject(rig,view,new MotionController(rig));
}
test('shape and limit tweaks validate, apply live and survive a scene round trip',async()=>{
 const p=await scene();
 try{
  assert.throws(()=>validateShapes({head:{scale:[0,1,1]}}));assert.throws(()=>validateLimits({neck:{bounds:[[10,-10],[0,0],[0,0]]}}));assert.equal(validateShapes({head:{scale:[1,1,1]}}),undefined);
  const before=p.rig.parts.get('head').collider.shape.halfExtents.x;
  p.setPartOverride('actor-1','head',{shape:{scale:[1.5,1,1],offset:[0,.02,0]}});
  assert.ok(Math.abs(p.rig.parts.get('head').collider.shape.halfExtents.x-before*1.5)<1e-6);assert.ok(Math.abs(p.rig.parts.get('head').collider.translationWrtParent().y-.02)<1e-6);
  p.setPartOverride('actor-1','forearmL',{limits:{hinge:[-60,0]}});assert.deepEqual(p.rig.joints.find(l=>l.b.def.id==='forearmL').hinge.map(x=>Math.round(x*180/Math.PI)),[-60,0]);
  p.setPartOverride('actor-1','neck',{limits:{bounds:[[-5,5],[-10,10],[-5,5]]}});assert.deepEqual(p.actors.get('actor-1').config.limits.neck.bounds,[[-5,5],[-10,10],[-5,5]]);
  assert.deepEqual(baseLimits(p.actors.get('actor-1'),'forearmL').hinge,[-155,0]);
  // Pose mode: a bent elbow beyond the new range is pushed back by the hinge.
  p.rig.setPreset('contrapposto');p.rig.frozen=false;for(let i=0;i<120;i++)p.step();const rel=new Quaternion().copy(p.rig.parts.get('upperArmL').body.rotation()).invert().multiply(new Quaternion().copy(p.rig.parts.get('forearmL').body.rotation()));const elbow=2*Math.atan2(rel.x,rel.w)*180/Math.PI;assert.ok(elbow>-66,`elbow ${elbow}`);
  const saved=JSON.parse(JSON.stringify(p.export()));assert.equal(saved.actors[0].character.shapes.head.scale[0],1.5);p.validate(saved);
  const def=characterDefinition(saved.actors[0].character);assert.deepEqual(def.parts.find(d=>d.id==='forearmL').hinge,[-60,0]);assert.ok(Math.abs(def.parts.find(d=>d.id==='head').size[0]-.095*1.5)<1e-9);
  p.restore(saved);assert.ok(Math.abs(p.rig.parts.get('head').collider.shape.halfExtents.x-before*1.5)<1e-6,'rebuild keeps the shape tweak');
  p.setPartOverride('actor-1','head',{shape:null});assert.equal(p.actors.get('actor-1').config.shapes,undefined);assert.ok(Math.abs(p.rig.parts.get('head').collider.shape.halfExtents.x-before)<1e-6);
  p.setPartOverride('actor-1','forearmL',{limits:null});assert.deepEqual(p.rig.joints.find(l=>l.b.def.id==='forearmL').hinge.map(x=>Math.round(x*180/Math.PI)),[-155,0]);
 }finally{p.world.free();}
});
test('tweaks for unknown parts are dropped by the definition, not rejected',()=>{
 const def=characterDefinition(characterConfig('octopus',{limits:{neck:{bounds:[[0,0],[0,0],[0,0]]}},shapes:{noSuchPart:{scale:[2,2,2]}}}));
 assert.equal(def.parts.length,41);
});
test('constructor proportions are relative, keep the floor and stay valid',()=>{
 const spec=templateSpec('goblin'),arm0=new Vector3(...spec.nodes.find(n=>n.id==='upperArmL').p).distanceTo(new Vector3(...spec.nodes.find(n=>n.id==='shoulderL').p));
 PROPORTIONS.arms.apply(spec,1.3);const arm1=new Vector3(...spec.nodes.find(n=>n.id==='upperArmL').p).distanceTo(new Vector3(...spec.nodes.find(n=>n.id==='shoulderL').p));assert.ok(Math.abs(arm1/arm0-1.3)<.02);
 PROPORTIONS.head.apply(spec,1.4);PROPORTIONS.hunch.apply(spec,12);PROPORTIONS.height.apply(spec,.8);groundSpec(spec);
 assert.ok(Math.abs(Math.min(...spec.nodes.map(n=>n.p[1]-n.r)))<1e-3,'stands on the floor');validateRagdollSpec(spec);
 const keys=Object.keys(PROPORTIONS).filter(k=>PROPORTIONS[k].test(spec));assert.ok(keys.includes('ears')&&keys.includes('legs'));
 assert.ok(!PROPORTIONS.tail.test(spec)&&PROPORTIONS.tail.test(templateSpec('dog')));
 buildRagdollDefinition(spec);
});
test('symmetrize mirrors the left side onto the right exactly',()=>{
 const spec=templateSpec('human');const left=spec.nodes.find(n=>n.id==='forearmL');left.p=[left.p[0]-.05,left.p[1]+.03,left.p[2]+.04];left.r*=1.5;
 const out=symmetrize(spec,'L'),right=out.nodes.find(n=>n.id==='forearmR');
 assert.deepEqual(right.p,[-left.p[0],left.p[1],left.p[2]]);assert.equal(right.r,left.r);assert.equal(right.parent,'upperArmR');validateRagdollSpec(out);
});
