import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {PARTS,RIG_SCHEMA,forwardKinematics} from '../src/rig.js';
import {transitionSignature,buildGraphClip} from '../src/pose-graph.js';
import {validateClip} from '../src/motion.js';

const report=[];
for(const demo of ['simple','stunt']){
 const scene=JSON.parse(await readFile(new URL(`../public/demos/${demo}.json`,import.meta.url),'utf8'));
 const graph=scene.actors[0].poseGraph;
 validateClip(buildGraphClip(graph,RIG_SCHEMA.id,PARTS));
 for(const [index,edge]of graph.edges.entries()){
  assert.equal(edge.result.signature,transitionSignature(graph,edge));
  const clip=validateClip(edge.result.clip);
  for(const [id,i]of [[edge.from,0],[edge.to,-1]]){
   const key=graph.nodes.find(n=>n.id===id).frame;
   assert.deepEqual(clip.frames.at(i).root,key.root);
   assert.deepEqual(clip.frames.at(i).rotations,key.rotations);
  }
  let minFootCenterY=Infinity,minFootBoxY=Infinity,maxJointStepDegrees=0;
  for(const [i,f]of clip.frames.entries()){
   const fk=forwardKinematics(f);
   for(const id of ['footL','footR']){
    const d=PARTS.find(p=>p.id===id),t=fk.get(id);
    minFootCenterY=Math.min(minFootCenterY,t.position.y);
    for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])
     minFootBoxY=Math.min(minFootBoxY,new Vector3(x*d.size[0],y*d.size[1],z*d.size[2]).applyQuaternion(t.quaternion).add(t.position).y);
   }
   if(i)for(const id of Object.keys(f.rotations))maxJointStepDegrees=Math.max(maxJointStepDegrees,new Quaternion(...f.rotations[id]).angleTo(new Quaternion(...clip.frames[i-1].rotations[id]))*180/Math.PI);
  }
  report.push({demo,transition:index+1,from:graph.nodes.find(n=>n.id===edge.from).name,to:graph.nodes.find(n=>n.id===edge.to).name,duration:edge.duration,frames:clip.frames.length,keyframesExact:true,minFootCenterY,minFootBoxY,maxJointStepDegrees});
 }
}
await writeFile(new URL('../artifacts/animation-demo-inspection.json',import.meta.url),JSON.stringify(report,null,2));
console.table(report.map(({demo,transition,frames,minFootBoxY,maxJointStepDegrees})=>({demo,transition,frames,minFootBoxY:+minFootBoxY.toFixed(3),maxJointStepDegrees:+maxJointStepDegrees.toFixed(1)})));
