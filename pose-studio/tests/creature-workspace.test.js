import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {buildRagdollDefinition,newCreature,node,normalizeRagdollSpec,ragdollRigId,transformBranch,validateRagdollSpec,mirrorCreatureBranch,symmetrize} from '../src/ragdoll-builder.js';
import {buildRagdollSkin,disposeRagdollSkin} from '../src/ragdoll-skin.js';
import {Ragdoll} from '../src/physics.js';

function wing(){
 const spec=newCreature();
 spec.nodes.push(node('wing','pelvis',[.2,.4,0],.05,{body:false,empty:true}));
 for(const [i,z] of [-.16,0,.16].entries())spec.nodes.push(node('tip'+i,'wing',[.55,.46,z],.034,{shape:'box'}));
 return spec;
}
test('single root drafts survive JSON; a legacy anchor keeps its original physics topology',()=>{
 const root=normalizeRagdollSpec(JSON.parse(JSON.stringify(newCreature())));
 assert.equal(validateRagdollSpec(root,{draft:true}).nodes.length,1);
 assert.throws(()=>validateRagdollSpec(root));assert.equal(buildRagdollDefinition(root,{draft:true}).parts.length,1);
 const spec=wing(),pivot=spec.nodes[1],id=ragdollRigId(spec);delete pivot.empty;
 assert.notEqual(ragdollRigId(spec),id);
 const legacy=buildRagdollDefinition(spec);assert.equal(legacy.parts.length,4);
 assert.equal(legacy.parts[1].parent,'pelvis');assert.deepEqual(legacy.parts[1].anchor,pivot.p);
});
test('empty bones keep the legacy free joint and support the normal joint settings',async()=>{
 const spec=wing(),pivot=spec.nodes[1];
 const rigPart=()=>buildRagdollDefinition(normalizeRagdollSpec(JSON.parse(JSON.stringify(spec)))).parts.find(d=>d.id===pivot.id);
 assert.equal(rigPart().angularLimit,180);
 Object.assign(pivot,{emptyJoint:true,joint:'ball',limit:25});
 assert.equal(rigPart().angularLimit,25);
 pivot.joint='stiff';assert.equal(rigPart().angularLimit,4);
 Object.assign(pivot,{joint:'hinge',hingeAxis:'z',hingeMin:-15,hingeMax:45});
 const def=buildRagdollDefinition(spec),rig=await Ragdoll.create(def);
 try{
  const part=rig.parts.get(pivot.id),joint=rig.joints.find(j=>j.b===part);
  assert.deepEqual(part.def.hinge,[-15,45]);
  assert.deepEqual(part.def.hingeAxis,[0,0,1]);
  assert.ok(joint.hinge);
  assert.equal(part.body.numColliders(),0);
 }finally{rig.dispose();}
});

test('mirroring an authored branch pairs its empty pivot, hinge limits and sculpt',()=>{
 const spec=wing(),tip=spec.nodes.find(n=>n.id==='tip0');
 Object.assign(tip,{joint:'hinge',hingeAxis:'z',hingeMin:-15,hingeMax:60,label:'Правая кисть'});
 spec.sculpt=[{part:'tip0',p:[.01,0,0],r:.02,k:1}];
 const mirrored=mirrorCreatureBranch(spec,'wing');
 assert.equal(mirrored.selected,'wingR');
 const nodes=new Map(mirrored.spec.nodes.map(n=>[n.id,n]));
 assert.equal(nodes.get('wingL').empty,true);
 assert.equal(nodes.get('tip0L').parent,'wingL');
 assert.equal(nodes.get('tip0L').label,'Левая кисть');
 assert.deepEqual([nodes.get('tip0L').hingeMin,nodes.get('tip0L').hingeMax],[-60,15]);
 assert.equal(nodes.get('tip0L').p[0],-nodes.get('tip0R').p[0]);
 assert.equal(mirrored.spec.sculpt.find(b=>b.part==='tip0L').p[0],-.01);
 validateRagdollSpec(mirrored.spec);
 nodes.get('tip0L').r=.07;
 const copied=symmetrize(mirrored.spec,'L');
 assert.equal(copied.nodes.find(n=>n.id==='tip0R').r,.07);
 assert.equal(copied.nodes.find(n=>n.id==='tip0R').hingeMax,60);
 assert.equal(copied.sculpt.length,2);
});

test('a colliderless joint turns three branches together and supplies no skin volume or weights',async()=>{
 const spec=wing(),original=structuredClone(spec.nodes),delta=new Quaternion().setFromAxisAngle(new Vector3(0,0,1),Math.PI/4);
 transformBranch(spec,original,'wing',{rotation:delta});assert.deepEqual(spec.nodes[0],original[0]);
 for(const tip of original.slice(2)){
  const pivot=new Vector3(...original[1].p),expected=new Vector3(...tip.p).sub(pivot).applyQuaternion(delta).add(pivot);
  assert.ok(expected.distanceTo(new Vector3(...spec.nodes.find(n=>n.id===tip.id).p))<.0001);
 }
 const def=buildRagdollDefinition(spec),skin=buildRagdollSkin(def,{settings:{resolution:40}}),idx=def.parts.findIndex(d=>d.empty);
 try{
  assert.ok(skin.triangles>0);assert.ok(!skin.dominant.includes(idx));
  const attributes=skin.mesh.geometry.attributes;
  for(let i=0;i<attributes.skinIndex.array.length;i++)if(attributes.skinWeight.array[i])assert.notEqual(attributes.skinIndex.array[i],idx);
 }finally{disposeRagdollSkin(skin);}
 const rig=await Ragdoll.create(def);
 try{
  const joint=rig.parts.get('wing');assert.equal(joint.body.numColliders(),0);assert.equal(joint.collider,null);assert.ok(joint.body.mass()>0);
  assert.deepEqual(rig.subtree('wing'),['wing','tip0','tip1','tip2']);
  assert.equal(rig.parts.get('tip0').body.numColliders(),1);
  const position=id=>new Vector3().copy(rig.parts.get(id).body.translation());
  const before=def.parts.map(d=>position(d.id)),pivot=rig.beginRotate('wing');
  for(let i=1;i<=20;i++){rig.updateRotate(new Quaternion().slerp(delta,i/20));rig.step();}
  rig.endRotate();assert.ok(position('pelvis').distanceTo(before[0])<.012);
  for(const [i,n] of def.parts.entries())if(n.parent==='wing'){
   const expected=before[i].clone().sub(pivot).applyQuaternion(delta).add(pivot);
   assert.ok(position(n.id).distanceTo(expected)<.012,n.id);
  }
  rig.setMode('physics');for(let i=0;i<360;i++)rig.step();
  assert.ok(rig.maxJointError()<.03);assert.ok(position('pelvis').y>0);
 }finally{rig.dispose();}
});
