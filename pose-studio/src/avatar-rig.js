import {Quaternion,Vector3} from 'three';
import {retargetHumanoid} from './motion-import.js';

export function bodyBoneTransform(part,offset){
 const q=new Quaternion().copy(part.body.rotation()),position=new Vector3().copy(part.body.translation());
 // A bone starts at the joint, including the ankle; the rigid body is centred.
 if(part.def.anchor)position.add(new Vector3(...part.def.anchor).sub(new Vector3(...part.def.p)).applyQuaternion(q));
 return {position,rotation:q.multiply(offset.clone().invert()).normalize()};
}

export function captureAvatarRest(root){const rest=[];root.traverse(bone=>{if(bone.isBone)rest.push({bone,position:bone.position.clone(),rotation:bone.quaternion.clone(),scale:bone.scale.clone()});});return rest;}
export function resetAvatarRest(avatar){for(const r of avatar.rest){r.bone.position.copy(r.position);r.bone.quaternion.copy(r.rotation);r.bone.scale.copy(r.scale);}avatar.root.updateWorldMatrix(true,true);}

export function sampleAvatarClip(avatar,animation,rig){
 // Sampling must start from the source bind pose, outside the display transform.
 // This prevents repeated imports from using an already retargeted skeleton.
 const parent=avatar.root.parent;avatar.root.removeFromParent();resetAvatarRest(avatar);
 try{return retargetHumanoid(avatar.root,animation,rig);}
 finally{resetAvatarRest(avatar);parent?.add(avatar.root);avatar.signature='';}
}

export function bindAvatarFingers(cal){
 const result=[],names=['thumb','index','middle','ring','pinky'];
 for(const hand of ['handL','handR']){
  const h=cal.bones[hand];if(!h)continue;
  // offsets map source bone orientation TO editor axes, not the inverse.
  const reference=h.getWorldQuaternion(new Quaternion()).multiply(cal.offsets[hand]);
  h.traverse(bone=>{if(!bone.isBone)return;const name=bone.name.toLowerCase(),index=names.findIndex(n=>name.includes(n)||(n==='pinky'&&name.includes('little'))),match=name.match(/(?:_0?([123])_[lr]$|([123])$)/);if(index<0||!match)return;const inverse=bone.getWorldQuaternion(new Quaternion()).invert();result.push({bone,hand,index,joint:Number(match[1]??match[2])-1,rest:bone.quaternion.clone(),axis:new Vector3(1,0,0).applyQuaternion(reference).applyQuaternion(inverse).normalize(),spreadAxis:new Vector3(0,0,1).applyQuaternion(reference).applyQuaternion(inverse).normalize()});});
 }
 return result;
}

export function updateAvatarRig(avatar,rig,handPoses){
 resetAvatarRest(avatar);
 for(const [id,bone]of avatar.ordered){
  const {position,rotation}=bodyBoneTransform(rig.parts.get(id),avatar.cal.offsets[id]);
  if(id.startsWith('upperArm')&&!avatar.cal.bones['clavicle'+id.slice(-1)]&&/clavicle|shoulder/i.test(bone.parent.name)){
   const clavicle=bone.parent,oldDirection=bone.position.clone().transformDirection(clavicle.matrixWorld),newDirection=position.clone().sub(clavicle.getWorldPosition(new Vector3())).normalize();
   if(oldDirection.lengthSq()&&newDirection.lengthSq()){const q=new Quaternion().setFromUnitVectors(oldDirection,newDirection).multiply(clavicle.getWorldQuaternion(new Quaternion()));clavicle.quaternion.copy(clavicle.parent.getWorldQuaternion(new Quaternion()).invert().multiply(q));clavicle.updateWorldMatrix(false,true);}
  }
  bone.parent.updateWorldMatrix(true,false);bone.quaternion.copy(bone.parent.getWorldQuaternion(new Quaternion()).invert().multiply(rotation));bone.position.copy(bone.parent.worldToLocal(position));bone.updateWorldMatrix(false,true);
 }
 for(const f of avatar.fingers){const pose=handPoses[f.hand]?.fingers[f.index];if(!pose)continue;
  f.bone.quaternion.copy(f.rest);
  // Root spread precedes bending, as in the procedural hand editor.
  if(f.joint===0)f.bone.quaternion.multiply(new Quaternion().setFromAxisAngle(f.spreadAxis,(pose.spread??0)*(f.hand==='handL'?1:-1)*Math.PI/180));
  f.bone.quaternion.multiply(new Quaternion().setFromAxisAngle(f.axis,(pose.curl[f.joint]??0)*Math.PI/180));f.bone.updateWorldMatrix(false,true);
 }
 avatar.root.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.update();});
}
