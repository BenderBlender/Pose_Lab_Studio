import {Euler,Quaternion,Vector3} from 'three';
import {forwardKinematics} from './rig.js';

const up=new Vector3(0,1,0);
const heading=q=>new Euler().setFromQuaternion(new Quaternion(...q),'YXZ').y;

function bottom(parts,defs){
 let y=Infinity;
 for(const part of parts){
  const def=defs.get(part.id);
  if(def.empty)continue;
  const q=new Quaternion(...part.q);
  const localUp=up.clone().applyQuaternion(q.invert());
  const extent=Math.abs(localUp.x)*def.size[0]+Math.abs(localUp.y)*def.size[1]+Math.abs(localUp.z)*def.size[2];
  y=Math.min(y,part.p[1]+(def.colliderOffset?localUp.dot(new Vector3(...def.colliderOffset)):0)-extent);
 }
 return y;
}

// Store a pose independently of where it was authored. Recompute positions
// from local rotations so changing actor proportions leaves joints connected.
export function poseAtPlacement(rig,saved,current){
 const pose=rig.validate(structuredClone(saved));
 const parts=new Map(pose.parts.map(part=>[part.id,part]));
 const defs=new Map(rig.defs.map(def=>[def.id,def]));
 const source=parts.get('pelvis'),root=current.parts.find(part=>part.id==='pelvis');
 const turn=new Quaternion().setFromAxisAngle(up,heading(root.q)-heading(source.q));
 const rotations=Object.fromEntries(rig.defs.map(def=>{
  const q=new Quaternion(...parts.get(def.id).q);
  q.premultiply(def.parent?new Quaternion(...parts.get(def.parent).q).invert():turn);
  return [def.id,q.toArray()];
 }));
 const restored=forwardKinematics({root:root.p,rotations},rig.defs);
 const placed=pose.parts.map(part=>{
  const value=restored.get(part.id);
  return {...part,p:value.position.toArray(),q:value.quaternion.toArray()};
 });
 const lift=Math.max(0,bottom(current.parts,defs))-bottom(placed,defs);
 for(const part of placed)part.p[1]+=lift;
 return {...pose,parts:placed};
}

