import {Quaternion,Vector3} from 'three';
import {validateClip} from './motion.js';
export function placeGeneratedClip(clip,rig,pose){
 const result=structuredClone(validateClip(clip,rig.defs,[rig.rigId]));
 const root=pose.parts.find(p=>p.id==='pelvis');
 const facing=new Vector3(0,0,1).applyQuaternion(new Quaternion(...root.q));
 const yaw=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.atan2(facing.x,facing.z));
 const offset=new Vector3(root.p[0],root.p[1]-rig.defs[0].p[1],root.p[2]);
 for(const f of result.frames){f.root=new Vector3(...f.root).applyQuaternion(yaw).add(offset).toArray();f.rotations.pelvis=new Quaternion(...f.rotations.pelvis).premultiply(yaw).normalize().toArray();}
 return validateClip(result,rig.defs,[rig.rigId]);
}
