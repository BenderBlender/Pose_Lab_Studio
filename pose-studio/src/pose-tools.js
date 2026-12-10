import {Quaternion,Vector3} from 'three';
import {forwardKinematics} from './rig.js';

// Mirror tools work on local joint rotations, so they apply to any skeleton
// whose left and right parts are named …L / …R and mirrored across local X.
const mirrorId=id=>id.endsWith('L')?id.slice(0,-1)+'R':id.endsWith('R')?id.slice(0,-1)+'L':id;
// Reflection across the YZ plane: (x, y, z, w) → (x, −y, −z, w).
const reflect=q=>new Quaternion(q.x,-q.y,-q.z,q.w);
function localFrame(pose,defs){
 const map=new Map(pose.parts.map(p=>[p.id,p])),rotations={};
 for(const d of defs){const q=new Quaternion(...map.get(d.id).q);if(d.parent)q.premultiply(new Quaternion(...map.get(d.parent).q).invert());rotations[d.id]=q.normalize();}
 return {root:[...map.get(defs[0].id).p],rotations,pins:new Map(pose.parts.map(p=>[p.id,p.pinned]))};
}
function toPose(frame,defs,rig){
 const fk=forwardKinematics({root:frame.root,rotations:Object.fromEntries(Object.entries(frame.rotations).map(([id,q])=>[id,q.toArray()]))},defs);
 return {version:1,rig,parts:defs.map(d=>({id:d.id,p:fk.get(d.id).position.toArray(),q:fk.get(d.id).quaternion.toArray(),pinned:frame.pins.get(d.id)??false}))};
}
function heading(q){const f=new Vector3(0,0,1).applyQuaternion(q);return new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.atan2(f.x,f.z));}
export function hasSides(defs){return defs.some(d=>d.id.endsWith('L')&&defs.some(o=>o.id===mirrorId(d.id)));}
// Whole pose mirrored across the character's own sagittal plane; it keeps its place and facing.
export function mirrorPose(pose,defs){
 const frame=localFrame(pose,defs),next={...frame,rotations:{}},ids=new Set(defs.map(d=>d.id));
 for(const d of defs){const source=ids.has(mirrorId(d.id))?mirrorId(d.id):d.id;next.rotations[d.id]=reflect(frame.rotations[source]);}
 const root=frame.rotations[defs[0].id],h=heading(root);
 next.rotations[defs[0].id]=h.clone().multiply(reflect(h.clone().invert().multiply(root))).normalize();
 return toPose(next,defs,pose.rig);
}
// Copy one side onto the other: 'L' copies left limbs to the right side.
export function copySide(pose,defs,from='L'){
 const frame=localFrame(pose,defs),to=from==='L'?'R':'L';
 for(const d of defs)if(d.id.endsWith(to)&&frame.rotations[mirrorId(d.id)])frame.rotations[d.id]=reflect(frame.rotations[mirrorId(d.id)]);
 return toPose(frame,defs,pose.rig);
}
export function mirrorHands(hands,mode='mirror'){
 if(!hands)return hands;const copy=structuredClone(hands);
 if(mode==='mirror')return {handL:copy.handR,handR:copy.handL};
 return mode==='L'?{handL:copy.handL,handR:structuredClone(copy.handL)}:{handL:structuredClone(copy.handR),handR:copy.handR};
}
