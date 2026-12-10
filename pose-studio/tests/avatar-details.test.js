import test from 'node:test';
import assert from 'node:assert/strict';
import {Bone,BoxGeometry,Float32BufferAttribute,Uint16BufferAttribute,Group,SkinnedMesh,MeshBasicMaterial,Skeleton,Quaternion,Vector3} from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {Ragdoll} from '../src/physics.js';
import {captureAvatarRest,updateAvatarRig} from '../src/avatar-rig.js';
import {fitAvatarColliders,updateAvatarDetailColliders,restoreAvatarColliders} from '../src/avatar-colliders.js';

test('large named ear is a separate contact, follows head pose and leaves side gap open',async()=>{
 const rig=await Ragdoll.create(),root=new Group(),head=new Bone(),ear=new Bone();head.name='Head';ear.name='Ear_L';ear.position.set(.4,.05,0);head.add(ear);
 const geometry=new BoxGeometry(.16,.3,.08);geometry.translate(.4,.05,0);const count=geometry.attributes.position.count;
 geometry.setAttribute('skinIndex',new Uint16BufferAttribute(Array.from({length:count},()=>[1,0,0,0]).flat(),4));geometry.setAttribute('skinWeight',new Float32BufferAttribute(Array.from({length:count},()=>[1,0,0,0]).flat(),4));
 const mesh=new SkinnedMesh(geometry,new MeshBasicMaterial());mesh.add(head);root.add(mesh);mesh.bind(new Skeleton([head,ear]));
 const avatar={root,cal:{bones:{head},offsets:{head:new Quaternion()}},ordered:[['head',head]],rest:captureAvatarRest(root),fingers:[]};
 try{
  fitAvatarColliders(avatar,rig,{});assert.equal(avatar.detailColliders.length,1);const detail=avatar.detailColliders[0];rig.world.propagateModifiedBodyPositionsToColliders();
  assert.ok(detail.collider.contactShape(new RAPIER.Ball(.01),ear.getWorldPosition(new Vector3()),new Quaternion(),0)?.distance<0);
  const gap=ear.getWorldPosition(new Vector3()).lerp(head.getWorldPosition(new Vector3()),.5);assert.equal(detail.collider.contactShape(new RAPIER.Ball(.01),gap,new Quaternion(),0),null);
  const body=rig.parts.get('head').body;body.setRotation(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),.7),true);updateAvatarRig(avatar,rig,{});updateAvatarDetailColliders(avatar);rig.world.propagateModifiedBodyPositionsToColliders();
  assert.ok(detail.collider.contactShape(new RAPIER.Ball(.01),ear.getWorldPosition(new Vector3()),new Quaternion(),0)?.distance<0);
  const before=rig.world.colliders.len();restoreAvatarColliders(avatar);assert.equal(rig.world.colliders.len(),before-1);
 }finally{geometry.dispose();mesh.material.dispose();rig.dispose();}
});
