import {fitAvatarColliders,restoreAvatarColliders,updateAvatarDetailColliders} from '../src/avatar-colliders.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {Group,Quaternion,Vector3} from 'three';
import {Ragdoll} from '../src/physics.js';
import {calibrateHumanoid} from '../src/motion-import.js';
import {captureAvatarRest,bindAvatarFingers,updateAvatarRig,bodyBoneTransform,sampleAvatarClip} from '../src/avatar-rig.js';
import {handPreset} from '../src/hands.js';
import {localGltf} from './local-gltf.js';

test('installed avatars keep ankles on joints, bend fingers in editor axes and restore helper bones',async()=>{
 const catalog=JSON.parse(await fs.readFile(new URL('../public/library/catalog.json',import.meta.url),'utf8'));
 const models=catalog.items.filter(a=>/FullBody|Mannequin F/.test(a.name)||a.pack==='monsters'||a.kind==='motion'&&!/ RM$/.test(a.name));
 const rig=await Ragdoll.create();
 try{for(const model of models){
  const gltf=await localGltf(fileURLToPath(new URL('../public'+model.url,import.meta.url))),root=gltf.scene,cal=calibrateHumanoid(root,rig),group=new Group();group.quaternion.copy(cal.correction);group.scale.setScalar(cal.scale);group.add(root);group.updateMatrixWorld(true);
  const depth=b=>{let n=0;while(b.parent){n++;b=b.parent;}return n;};
  const avatar={root,group,cal,rest:captureAvatarRest(root),ordered:Object.entries(cal.bones).sort((a,b)=>depth(a[1])-depth(b[1])),fingers:bindAvatarFingers(cal)};
  const hands={handL:handPreset('open'),handR:handPreset('open')};for(const h of Object.values(hands))for(const f of h.fingers)f.spread=0;
  rig.setPreset('neutral');updateAvatarRig(avatar,rig,hands);
  for(const [id,bone]of avatar.ordered){const target=bodyBoneTransform(rig.parts.get(id),cal.offsets[id]);assert.ok(bone.getWorldPosition(new Vector3()).distanceTo(target.position)<1e-5,model.name+' '+id);assert.ok(bone.getWorldQuaternion(new Quaternion()).normalize().angleTo(target.rotation)<1e-4,model.name+' orientation '+id+' error='+bone.getWorldQuaternion(new Quaternion()).angleTo(target.rotation));}
  const originalShapes=[...rig.parts.values()].map(p=>p.collider.shape.type);
  fitAvatarColliders(avatar,rig,hands);assert.ok(avatar.colliderBackup.length>=12,model.name+' fitted body colliders');
  for(const p of rig.parts.values())assert.ok(Math.abs(p.body.mass()-p.def.mass)<1e-4,model.name+' preserved mass');
  if(avatar.fingers.length)assert.ok(avatar.detailColliders.length>=10,model.name+' separate phalanges');
  rig.setCollisionMode('off');for(const d of avatar.detailColliders)assert.equal(d.collider.collisionGroups()&0xffff,0);rig.setCollisionMode('all');
  const detailBefore=avatar.detailColliders.map(d=>({...d.collider.translationWrtParent()}));
  const openFingers=avatar.fingers.filter(f=>f.joint===2&&f.index>0).map(f=>({f,distance:f.bone.getWorldPosition(new Vector3()).distanceTo(cal.bones[f.hand].getWorldPosition(new Vector3()))}));
  const expected=avatar.rest.map(r=>r.bone.matrixWorld.clone());
  rig.setPreset('dancer');hands.handL=handPreset('fist');hands.handR=handPreset('fist');updateAvatarRig(avatar,rig,hands);
  updateAvatarDetailColliders(avatar);if(avatar.fingers.length)assert.ok(avatar.detailColliders.some((d,i)=>new Vector3().copy(d.collider.translationWrtParent()).distanceTo(detailBefore[i])>.005),model.name+' contacts follow fingers');
  for(const {f,distance}of openFingers)assert.ok(f.bone.getWorldPosition(new Vector3()).distanceTo(cal.bones[f.hand].getWorldPosition(new Vector3()))<distance*.9,model.name+' finger curls toward palm '+f.bone.name);
  for(const f of avatar.fingers){const handQ=new Quaternion().copy(rig.parts.get(f.hand).body.rotation()),parentQ=f.bone.parent.getWorldQuaternion(new Quaternion());const actualAxis=f.axis.clone().applyQuaternion(f.rest).applyQuaternion(parentQ);assert.ok(actualAxis.toArray().every(Number.isFinite));if(f.joint===0){const expectedAxis=new Vector3(1,0,0).applyQuaternion(handQ);assert.ok(actualAxis.dot(expectedAxis)>.999,model.name+' finger curl orientation');}}
  for(const h of Object.values(hands))for(const f of h.fingers){f.curl=[0,0,0];f.spread=0;}rig.setPreset('neutral');updateAvatarRig(avatar,rig,hands);avatar.rest.forEach((r,i)=>assert.ok(r.bone.matrixWorld.elements.every((n,j)=>Math.abs(n-expected[i].elements[j])<1e-5),model.name+' stable return '+r.bone.name));
  if(gltf.animations[0]?.duration>0&&gltf.animations[0].duration<=60){const a=sampleAvatarClip(avatar,gltf.animations[0],rig);updateAvatarRig(avatar,rig,hands);const b=sampleAvatarClip(avatar,gltf.animations[0],rig);assert.deepEqual(b,a,model.name+' repeated motion sampling');}
  rig.setMode('physics');for(let step=0;step<240;step++)rig.step();assert.ok(rig.maxJointError()<.08,model.name+' fitted rig remains constrained');for(const p of rig.parts.values())assert.ok(Object.values(p.body.translation()).every(Number.isFinite),model.name+' finite simulation');rig.setMode('pose');
  restoreAvatarColliders(avatar);assert.deepEqual([...rig.parts.values()].map(p=>p.collider.shape.type),originalShapes);
 }}finally{rig.dispose();}
});
