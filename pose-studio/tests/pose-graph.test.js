import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion} from 'three';
import {RIG_SCHEMA,PARTS,presetFrame,legacySchema,toLegacyFrame} from '../src/rig.js';
import {emptyGraph,addPose,connectPoses,copyFragment,graphKeys,validateGraph,buildGraphClip,transitionSignature} from '../src/pose-graph.js';
import {sampleClip} from '../src/motion.js';
import {handPreset} from '../src/hands.js';
import {createDemoScene} from '../src/animation-demos.js';
import {transformPlacement} from '../src/placement.js';
import {validateRequest} from '../unimate-server.js';
import {readFileSync} from 'node:fs';
import {SceneProject} from '../src/project.js';
import {planCommands} from '../src/scene-commands.js';
test('graph connections reject cycles without mutation; copies are independent and detached',()=>{
 const g=emptyGraph(),a=addPose(g,{...presetFrame('neutral'),time:0}),b=addPose(g,{...presetFrame('reach'),time:0},a.id);const before=JSON.stringify(g);
 assert.throws(()=>connectPoses(g,b.id,a.id),/цикл/);assert.equal(JSON.stringify(g),before);
 const copies=copyFragment(g,[a.id,b.id]);copies[0].frame.root[0]=4;assert.equal(a.frame.root[0],0);assert.equal(graphKeys(g).length,2);assert.equal(g.edges.length,2);validateGraph(g,RIG_SCHEMA.id,PARTS);
});
test('timing, exact endpoints, fingers and stale generated transitions survive JSON round trip',()=>{
 const g=emptyGraph(),a=addPose(g,{...presetFrame('neutral'),hands:{handL:handPreset('open'),handR:handPreset('open')}}),b=addPose(g,{...presetFrame('reach'),hands:{handL:handPreset('fist'),handR:handPreset('fist')}},a.id);g.edges[0].duration=1.37;
 const clip=buildGraphClip(JSON.parse(JSON.stringify(g)),RIG_SCHEMA.id,PARTS);assert.equal(clip.frames.at(-1).time,1.37);assert.deepEqual(clip.frames.at(-1).root,b.frame.root);
 for(const id of Object.keys(a.frame.rotations))assert.ok(new Quaternion(...sampleClip(clip,0).rotations[id]).angleTo(new Quaternion(...a.frame.rotations[id]))<1e-7);
 const middle=sampleClip(clip,.685);assert.ok(middle.hands.handR.fingers[1].curl[0]>30);assert.ok(middle.hands.handR.fingers[1].curl[0]<35);
 const e=g.edges[0];e.result={signature:transitionSignature(g,e),clip};assert.match(buildGraphClip(g,RIG_SCHEMA.id,PARTS).name,/UniMate 1\/1/);b.frame.root[0]=1;assert.doesNotMatch(buildGraphClip(g,RIG_SCHEMA.id,PARTS).name,/UniMate/);
});
test('demo graphs validate, placement carries all keys and invalidates generated caches',()=>{
 for(const kind of ['simple','stunt']){const scene=createDemoScene(kind),actor=scene.actors[0];validateGraph(actor.poseGraph,actor.rig,PARTS);const next=transformPlacement(scene,['actor-1'],{translation:[2,0,3],yaw:Math.PI/2});const old=actor.poseGraph.nodes[0].frame.root,newRoot=next.actors[0].poseGraph.nodes[0].frame.root;assert.ok(Math.abs(newRoot[0]-old[2]-2)<1e-6);assert.ok(Math.abs(newRoot[2]+old[0]-3)<1e-6);}
});
test('inbetween API accepts only two ordered valid human keyframes',()=>{
 const data={mode:'inbetween',prompt:'An object moves.',seed:10,guidance:5,rig:legacySchema(),keyframes:[{...toLegacyFrame(presetFrame('neutral')),time:0},{...toLegacyFrame(presetFrame('reach')),time:2}]};assert.equal(validateRequest(data).mode,'inbetween');assert.throws(()=>validateRequest({...data,keyframes:[data.keyframes[0]]}));assert.throws(()=>validateRequest({...data,keyframes:[data.keyframes[0],{...data.keyframes[1],time:31}]}));assert.throws(()=>validateRequest({...data,mode:'unknown'}));
});
test('generated boundary spikes ease into exact keys without replacing the interior or raw result',()=>{
 const g=emptyGraph(),a=addPose(g,presetFrame('neutral')),b=addPose(g,presetFrame('neutral'),a.id),edge=g.edges[0];
 const raw=buildGraphClip(g,RIG_SCHEMA.id,PARTS),turn=[0,Math.sin(Math.PI/3),0,Math.cos(Math.PI/3)];
 for(const f of raw.frames.slice(1,-1))f.rotations.chest=[...turn];
 edge.result={signature:transitionSignature(g,edge),clip:raw};const before=JSON.stringify(raw),clip=buildGraphClip(g,RIG_SCHEMA.id,PARTS);
 const angle=(a,b)=>new Quaternion(...a).angleTo(new Quaternion(...b))*180/Math.PI;
 assert.ok(angle(clip.frames[0].rotations.chest,clip.frames[1].rotations.chest)<5);
 assert.ok(angle(clip.frames.at(-1).rotations.chest,clip.frames.at(-2).rotations.chest)<5);
 assert.ok(angle(sampleClip(clip,1).rotations.chest,turn)<1e-6);
 assert.equal(JSON.stringify(raw),before);
});
test('whole-actor placement preserves generated transitions; pose-only placement preserves authored keys',()=>{
 const scene=JSON.parse(readFileSync(new URL('../public/demos/simple.json',import.meta.url))),g=scene.actors[0].poseGraph;
 const next=transformPlacement(scene,['actor-1'],{translation:[2,.3,1],yaw:.6}),ng=next.actors[0].poseGraph;
 assert.equal(ng.edges[0].result.signature,transitionSignature(ng,ng.edges[0]));assert.match(buildGraphClip(ng,RIG_SCHEMA.id,PARTS).name,/UniMate 2\/2/);
 const one=transformPlacement(scene,['actor-1'],{translation:[2,.3,1],poseOnly:true});assert.deepEqual(one.actors[0].poseGraph,g);assert.deepEqual(one.actors[0].motion,scene.actors[0].motion);assert.notDeepEqual(one.actors[0].pose,scene.actors[0].pose);
});
test('both delivered demos preserve every authored pose in generated playback and validate for scene import',()=>{
 for(const name of ['simple','stunt']){const scene=JSON.parse(readFileSync(new URL(`../public/demos/${name}.json`,import.meta.url)));SceneProject.prototype.validate.call({},scene);const a=scene.actors[0],g=a.poseGraph,clip=buildGraphClip(g,a.rig,PARTS);
  assert.equal(g.edges.filter(e=>e.result?.signature===transitionSignature(g,e)).length,g.edges.length);
  for(const edge of g.edges){const first=g.nodes.find(n=>n.id===edge.from).frame,last=g.nodes.find(n=>n.id===edge.to).frame;
   for(const f of edge.result.clip.frames){const expected=new Quaternion(...first.rotations.pelvis).slerp(new Quaternion(...last.rotations.pelvis),f.time/edge.duration);assert.ok(expected.angleTo(new Quaternion(...f.rotations.pelvis))<1e-5,'pelvis must follow the prescribed orientation without unrequested flips');}
  }
  for(const f of graphKeys(g)){const actual=sampleClip(clip,f.time);assert.ok(Math.hypot(...actual.root.map((x,i)=>x-f.root[i]))<1e-6);for(const id of Object.keys(f.rotations))assert.ok(new Quaternion(...actual.rotations[id]).angleTo(new Quaternion(...f.rotations[id]))<1e-6);}
 }
});
test('assistant can translate transition intent and retime keys atomically',()=>{
 const scene=createDemoScene('simple'),edge=scene.actors[0].poseGraph.edges[0],project={export:()=>structuredClone(scene),validate:s=>SceneProject.prototype.validate.call({},s)};
 const plan=planCommands(project,[{type:'transitionDescription',target:edge.id,value:'Помахать рукой',vector:[0,0,0],amount:0},{type:'transitionPrompt',target:edge.id,value:'An object waves its hand.',vector:[0,0,0],amount:0},{type:'transitionDuration',target:edge.id,value:'',vector:[0,0,0],amount:3}],['actor-1']);
 assert.equal(plan.scene.actors[0].keyframes[1].time,3);assert.equal(plan.scene.actors[0].poseGraph.edges[0].prompt,'An object waves its hand.');assert.equal(edge.duration,2);
 assert.throws(()=>planCommands(project,[{type:'transitionDuration',target:edge.id,amount:-1}],[]));
});
