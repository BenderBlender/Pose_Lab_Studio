import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {RIG_SCHEMA,PARTS,forwardKinematics} from '../src/rig.js';
import {transitionSignature,buildGraphClip} from '../src/pose-graph.js';
import {validateClip} from '../src/motion.js';
const base='http://127.0.0.1:5173/api/unimate/';
const status=await (await fetch(base+'status')).json();
const report=[];
for(const name of ['simple','stunt']){
 const file=new URL(`../public/demos/${name}.json`,import.meta.url),scene=JSON.parse(await readFile(file,'utf8')),a=scene.actors[0],g=a.poseGraph;
 for(const [i,e]of g.edges.entries()){
  const signature=transitionSignature(g,e);if(e.result?.signature===signature){report.push({demo:name,transition:i+1,cached:true,frames:e.result.clip.frames.length,source:e.result.clip.source});continue;}
  const first=g.nodes.find(n=>n.id===e.from).frame,last=g.nodes.find(n=>n.id===e.to).frame;
  const start=await fetch(base+'generate',{method:'POST',headers:{'Content-Type':'application/json','X-Pose-Token':status.token},body:JSON.stringify({mode:'inbetween',rig:RIG_SCHEMA,prompt:e.prompt,seed:10+i,guidance:5,keyframes:[{...first,time:0},{...last,time:e.duration}]})});
  const job=await start.json();if(!start.ok)throw Error(job.error);
  let state;for(;;){await delay(1000);state=await (await fetch(base+'status')).json();if(state.job?.id!==job.id)throw Error('Job changed');if(state.job.state==='error')throw Error(state.job.error);if(state.job.state==='done')break;}
  const result=await (await fetch(base+'result')).json();if(result.id!==job.id)throw Error('Result changed');validateClip(result.clip,PARTS,[RIG_SCHEMA.id]);
  for(const [source,index]of [[first,0],[last,-1]]){const actual=result.clip.frames.at(index);if(JSON.stringify(source.root)!==JSON.stringify(actual.root)||JSON.stringify(source.rotations)!==JSON.stringify(actual.rotations))throw Error('Keyframe mismatch');}
  let minFoot=Infinity,maxStep=0;for(const [index,f]of result.clip.frames.entries()){const fk=forwardKinematics(f);minFoot=Math.min(minFoot,...['footL','footR'].map(id=>fk.get(id).position.y));if(index)maxStep=Math.max(maxStep,Math.hypot(...f.root.map((v,k)=>v-result.clip.frames[index-1].root[k])));}
  e.result={signature,clip:result.clip};report.push({demo:name,transition:i+1,prompt:e.prompt,seconds:state.job.elapsed,minFootCenterY:minFoot,maxRootStep:maxStep,keyframesExact:true,jobId:job.id});
  console.log(`${name} ${i+1}/${g.edges.length}: ${state.job.elapsed}s; foot center min ${minFoot.toFixed(3)}m`);
 }
 a.motion=buildGraphClip(g,RIG_SCHEMA.id,PARTS);await writeFile(file,JSON.stringify(scene,null,2));
}
await writeFile(new URL('../artifacts/animation-demo-generation.json',import.meta.url),JSON.stringify(report,null,2));
