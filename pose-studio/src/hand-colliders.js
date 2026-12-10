import {Matrix4,Quaternion,Vector3} from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {HOOKS} from './physics.js';

export function clearHandColliders(state){for(const c of state.handColliders??[])if(c.isValid())state.rig.world.removeCollider(c,true);state.handColliders=[];state.handColliderSignature='';}

// Procedural phalanges use compact boxes. Reuse shapes when fingers move;
// contact transforms come from the very same meshes as the hand editor.
export function syncHandColliders(state){
 if(state.avatar){if(state.handColliders?.length)clearHandColliders(state);return;}
 if(state.rig.creature)return;
 const signature=state.variant+JSON.stringify(state.handPoses),groups=['handL','handR'].map(id=>state.meshes.get(id)?.group);
 if(state.handColliderSignature===signature&&groups.every((g,i)=>g===state.handColliderGroups?.[i]))return;
 const shapeKey=state.variant+JSON.stringify(state.rig.defs.filter(d=>d.shape==='hand').map(d=>d.visualScale));
 if(state.handColliderShapeKey!==shapeKey){clearHandColliders(state);state.handColliderShapeKey=shapeKey;}
 state.handColliders??=[];let index=0;
 for(const hand of ['handL','handR']){
  const part=state.rig.parts.get(hand),group=state.meshes.get(hand)?.group;if(!part||!group)continue;
  group.updateWorldMatrix(true,true);const inverse=new Matrix4().compose(new Vector3().copy(part.body.translation()),new Quaternion().copy(part.body.rotation()),new Vector3(1,1,1)).invert();
  group.traverse(mesh=>{if(!mesh.isMesh||mesh.userData.fingerIndex===undefined)return;
   mesh.geometry.computeBoundingBox();const box=mesh.geometry.boundingBox,matrix=new Matrix4().multiplyMatrices(inverse,mesh.matrixWorld),position=box.getCenter(new Vector3()).applyMatrix4(matrix),rotation=new Quaternion(),scale=new Vector3();matrix.decompose(new Vector3(),rotation,scale);
   let collider=state.handColliders[index++];
   if(!collider){const half=box.getSize(new Vector3()).multiply(scale).multiplyScalar(.5);collider=state.rig.world.createCollider(RAPIER.ColliderDesc.cuboid(half.x,half.y,half.z).setActiveHooks(HOOKS).setMass(0).setFriction(.7).setCollisionGroups(part.collider.collisionGroups()),part.body);state.handColliders.push(collider);}
   collider.setTranslationWrtParent(position);collider.setRotationWrtParent(rotation);
  });
 }
 state.handColliderSignature=signature;state.handColliderGroups=groups;
}
