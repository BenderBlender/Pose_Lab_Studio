import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRequest} from '../unimate-server.js';
import {RIG_SCHEMA,PARTS,legacySchema} from '../src/rig.js';
import {placeGeneratedClip} from '../src/unimate-placement.js';
test('UniMate boundary rejects unsupported rigs and malformed graphs',()=>{
 const request={prompt:'An object walks.',seed:10,guidance:5,rig:legacySchema()};
 assert.throws(()=>validateRequest({...request,rig:structuredClone(RIG_SCHEMA)}),'v4 goes through the 16-joint bridge');
 assert.equal(validateRequest(request).seed,10);
 assert.throws(()=>validateRequest({...request,seed:NaN}));
 assert.throws(()=>validateRequest({...request,rig:{...request.rig,id:'pose-lab-octopus-v1'}}));
 request.rig.joints[1].parent='spine';assert.throws(()=>validateRequest(request));
});
test('Generated trajectory keeps actor placement, heading and source clip',()=>{
 const rotations=Object.fromEntries(PARTS.map(p=>[p.id,[0,0,0,1]]));
 const clip={format:'pose-lab-motion',version:1,rig:RIG_SCHEMA.id,units:'metres',upAxis:'Y',name:'Walk',frames:[{time:0,root:[0,1.02,0],rotations},{time:1,root:[0,1.02,1],rotations}]};
 const placed=placeGeneratedClip(clip,{defs:PARTS,rigId:RIG_SCHEMA.id},{parts:[{id:'pelvis',p:[3,1.52,2],q:[0,Math.SQRT1_2,0,Math.SQRT1_2]}]});
 assert.deepEqual(placed.frames[0].root,[3,1.52,2]);
 assert.ok(Math.abs(placed.frames[1].root[0]-4)<1e-8);
 assert.ok(Math.abs(placed.frames[1].root[2]-2)<1e-8);
 assert.deepEqual(clip.frames[1].root,[0,1.02,1]);
});
