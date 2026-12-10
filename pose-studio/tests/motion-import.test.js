import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {Ragdoll} from '../src/physics.js';
import {retargetHumanoid} from '../src/motion-import.js';
import {forwardKinematics} from '../src/rig.js';
import {validAspect,frameDimensions} from '../src/camera-frame.js';
import {validateCamera} from '../src/staging-data.js';
test('real ActionForge Mixamo export preserves travel, length and in-place height',async()=>{
 const bytes=fs.readFileSync(new URL('../assets/actionforge/walk_loop_mixamo.fbx',import.meta.url));
 const root=new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');const rig=await Ragdoll.create();
 try{const clip=retargetHumanoid(root,root.animations[0],rig,{origin:[2,0,3]}),fixed=retargetHumanoid(root,root.animations[0],rig,{origin:[2,0,3],inPlace:true});
 assert.equal(clip.frames.length,41);assert.equal(clip.frames[0].time,0);assert.equal(clip.frames.at(-1).time,root.animations[0].duration);assert.ok(clip.frames.at(-1).root[2]>4,'forward travel matches the character facing');
 for(let i=0;i<clip.frames.length;i++){const f=fixed.frames[i];assert.equal(f.root[0],2);assert.equal(f.root[2],3);assert.ok(Math.abs(f.root[1]-clip.frames[i].root[1])<1e-6);const fk=forwardKinematics(clip.frames[i]);for(const d of rig.defs.filter(d=>d.parent)){const parent=fk.get(d.parent),part=fk.get(d.id),pd=rig.defs.find(p=>p.id===d.parent);const a=part.position.clone().add(part.position.clone().set(...d.anchor).sub(part.position.clone().set(...d.p)).applyQuaternion(part.quaternion));const b=parent.position.clone().add(parent.position.clone().set(...d.anchor).sub(parent.position.clone().set(...pd.p)).applyQuaternion(parent.quaternion));assert.ok(a.distanceTo(b)<1e-6);}}
 }finally{rig.dispose();}
});
test('camera formats and custom pixel dimensions validate without accepting malformed ratios',()=>{
 assert.deepEqual(frameDimensions('3:4'),[1440,1920]);assert.deepEqual(frameDimensions('21:9'),[2520,1080]);assert.deepEqual(frameDimensions('2048:1024'),[2048,1024]);for(const s of ['no','0:9','16:0','16:9:1','NaN:1','999999:1'])assert.equal(validAspect(s),false);
 const camera={position:[0,2,5],target:[0,1,0],fov:32,aspect:'2048:1024',outputSize:[2048,1024],matteOpacity:.75,frameVisible:true};assert.doesNotThrow(()=>validateCamera(camera));assert.throws(()=>validateCamera({...camera,outputSize:[99999,2]}));assert.throws(()=>validateCamera({...camera,matteOpacity:2}));
});
