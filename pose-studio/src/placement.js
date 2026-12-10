import {transitionSignature} from './pose-graph.js';
import {Quaternion,Vector3} from 'three';
// A single world-space transform applies to every selected entity. Joint-local
// rotations stay untouched; only a motion clip's root trajectory is transformed.
export function transformPlacement(scene,ids,{pivot=[0,0,0],translation=[0,0,0],yaw=0,poseOnly=false}={}){
 if(![...pivot,...translation,yaw].every(Number.isFinite)||pivot.length!==3||translation.length!==3)throw new Error('Некорректное перемещение');
 const next=structuredClone(scene),selected=new Set(ids),origin=new Vector3(...pivot),delta=new Vector3(...translation),turn=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw);
 const point=p=>{const v=new Vector3(...p).sub(origin).applyQuaternion(turn).add(origin).add(delta);if(v.toArray().some(x=>Math.abs(x)>99))throw new Error('Граница сцены — 99 метров');return v.toArray();};
 const rotation=q=>turn.clone().multiply(new Quaternion(...q)).normalize().toArray();
 const frame=f=>{f.root=point(f.root);f.rotations.pelvis=rotation(f.rotations.pelvis);};
 for(const actor of next.actors)if(selected.has(actor.id)){
  for(const part of actor.pose.parts){part.p=point(part.p);part.q=rotation(part.q);}
  if(poseOnly)continue;
  actor.motion.frames.forEach(frame);
  const graph=actor.poseGraph,valid=new Set((graph?.edges??[]).filter(e=>e.result?.signature===transitionSignature(graph,e)).map(e=>e.id));graph?.nodes.forEach(n=>frame(n.frame));for(const e of graph?.edges??[]){if(valid.has(e.id)){e.result.clip.frames.forEach(frame);e.result.signature=transitionSignature(graph,e);}else delete e.result;}
  actor.keyframes?.forEach(frame);if(actor.id===(next.activeActor??'actor-1'))next.keyframes?.forEach(frame);
 }
 for(const prop of next.props.items??[])if(selected.has(prop.id)){prop.position=point(prop.position);prop.rotation=rotation(prop.rotation);}
 return next;
}
export function placementPivot(scene,ids){
 const selected=new Set(ids),points=[];
 for(const actor of scene.actors)if(selected.has(actor.id))points.push(actor.pose.parts.find(p=>p.id==='pelvis').p);
 for(const prop of scene.props.items??[])if(selected.has(prop.id))points.push(prop.position);
 return points.length?points.reduce((v,p)=>v.add(new Vector3(...p)),new Vector3()).multiplyScalar(1/points.length).toArray():[0,0,0];
}
// Pointer motion only needs transforms. Large generated clips, shots and saved
// poses are transformed once at commit, not cloned/validated at pointer rate.
export function previewPlacement(scene,ids,options){
 const selected=new Set(ids);
 const compact={actors:scene.actors.filter(a=>selected.has(a.id)).map(a=>({id:a.id,pose:a.pose})),props:{items:scene.props.items}};
 return transformPlacement(compact,ids,{...options,poseOnly:true});
}
