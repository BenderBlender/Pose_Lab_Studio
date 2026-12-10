import {Box3,Vector3,Quaternion} from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {updateAvatarRig} from './avatar-rig.js';
import {HOOKS,removeContactFilters} from './physics.js';

const directions=[];
for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)if(x||y||z)directions.push(new Vector3(x,y,z).normalize());

// A small support-point hull keeps the collider cost bounded, even for dense skins.
function hull(points){const supports=directions.map(d=>points.reduce((best,p)=>p.dot(d)>best.dot(d)?p:best,points[0]));return RAPIER.ColliderDesc.convexHull(new Float32Array(supports.flatMap(p=>p.toArray())))?.shape;}

export function fitAvatarColliders(avatar,rig,handPoses){
 const neutral={parts:new Map(rig.defs.map(def=>[def.id,{def,body:{translation:()=>new Vector3(...def.p),rotation:()=>({x:0,y:0,z:0,w:1})}}]))};
 const owners=new Map(Object.entries(avatar.cal.bones).map(([id,bone])=>[bone,id])),clouds=new Map(rig.defs.map(d=>[d.id,[]])),details=new Map();
 const owner=bone=>{while(bone){if(owners.has(bone))return owners.get(bone);bone=bone.parent;}};
 try{
  updateAvatarRig(avatar,neutral,{});
  avatar.root.traverse(mesh=>{
   if(!mesh.isSkinnedMesh)return;
   const weights=mesh.geometry.getAttribute('skinWeight'),indices=mesh.geometry.getAttribute('skinIndex');if(!weights||!indices)return;
   const mapped=mesh.skeleton.bones.map(bone=>({id:owner(bone),bone,detail:/thumb|index|middle|ring|pinky|little|ear(?:[_.\d]|$)|horn/i.test(bone.name)}));
   const get=['getX','getY','getZ','getW'];
   for(let i=0;i<weights.count;i++){
    const scores=new Map();for(let j=0;j<4;j++){const weight=weights[get[j]](i),entry=mapped[indices[get[j]](i)];if(weight>0&&entry?.id){const key=entry.detail?entry.bone:entry.id;scores.set(key,(scores.get(key)??0)+weight);}}
    const [key,weight]=[...scores].sort((a,b)=>b[1]-a[1])[0]??[];if(!key||weight<.35)continue;
    const p=mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld);if(!p.toArray().every(Number.isFinite))continue;
    if(typeof key==='string')clouds.get(key).push(p.sub(new Vector3(...rig.parts.get(key).def.p)));
    else{if(!details.has(key))details.set(key,{bone:key,part:rig.parts.get(owner(key)),points:[]});const entry=details.get(key);entry.points.push(p.sub(key.getWorldPosition(new Vector3())).applyQuaternion(key.getWorldQuaternion(new Quaternion()).invert()));}
   }
  });
  avatar.colliderBackup=[];
  for(const [id,points]of clouds){if(points.length<8)continue;
   const part=rig.parts.get(id),collider=part.collider,bounds=new Box3().setFromPoints(points),size=bounds.getSize(new Vector3()),center=bounds.getCenter(new Vector3());
   if(Math.min(size.x,size.y,size.z)<.003)continue;
   const limb=part.def.shape==='limb',radius=Math.max(size.x,size.z)/2;
   const shape=limb?new RAPIER.Capsule(Math.max(.001,size.y/2-radius),radius):hull(points);
   if(!shape)continue;
   avatar.colliderBackup.push({part,shape:collider.shape,position:{...collider.translationWrtParent()},rotation:{...collider.rotationWrtParent()}});
   collider.setShape(shape);collider.setTranslationWrtParent(limb?center:{x:0,y:0,z:0});collider.setRotationWrtParent({x:0,y:0,z:0,w:1});collider.setMass(part.def.mass);part.body.recomputeMassPropertiesFromColliders();
  }
  // Skin hulls of a big head or chunky shoulders can overlap other parts in the
  // bind pose; such pairs never collide, or they would push the joints apart.
  avatar.overlapFilters=[];avatar.overlapWorld=rig.world;const parts=[...rig.parts.values()];
  for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){const a=parts[i],b=parts[j];if(a.def.parent===b.def.id||b.def.parent===a.def.id)continue;
   const ta=new Vector3(...a.def.p).add(a.collider.translationWrtParent()),tb=new Vector3(...b.def.p).add(b.collider.translationWrtParent());
   if(a.collider.shape.intersectsShape(ta,a.collider.rotationWrtParent(),b.collider.shape,tb,b.collider.rotationWrtParent()))rig.filterContacts(a.def.id,b.def.id,avatar.overlapFilters);}
  avatar.detailColliders=[];
  for(const entry of details.values()){
   if(entry.points.length<4)continue;const shape=hull(entry.points);if(!shape)continue;
   const collider=rig.world.createCollider(new RAPIER.ColliderDesc(shape).setActiveHooks(HOOKS).setMass(0).setFriction(.7).setCollisionGroups(entry.part.collider.collisionGroups()),entry.part.body);
   avatar.detailColliders.push({bone:entry.bone,part:entry.part,collider,world:rig.world});
  }
  updateAvatarDetailColliders(avatar);
 }finally{updateAvatarRig(avatar,rig,handPoses);updateAvatarDetailColliders(avatar);}
}

// Shapes are built once. Only their rigid transforms follow the authored bones.
export function updateAvatarDetailColliders(avatar){for(const {bone,part,collider}of avatar.detailColliders??[]){
 if(!collider.isValid())continue;const inverse=new Quaternion().copy(part.body.rotation()).invert();
 const position=bone.getWorldPosition(new Vector3()).sub(part.body.translation()).applyQuaternion(inverse),rotation=inverse.multiply(bone.getWorldQuaternion(new Quaternion()));
 collider.setTranslationWrtParent(position);collider.setRotationWrtParent(rotation);
}}

export function restoreAvatarColliders(avatar){if(avatar?.overlapWorld)removeContactFilters(avatar.overlapWorld,avatar.overlapFilters??[]);for(const {world,collider}of avatar?.detailColliders??[])if(collider.isValid())world.removeCollider(collider,true);for(const {part,shape,position,rotation}of avatar?.colliderBackup??[]){part.collider.setShape(shape);part.collider.setTranslationWrtParent(position);part.collider.setRotationWrtParent(rotation);part.collider.setMass(part.def.mass);part.body.recomputeMassPropertiesFromColliders();}if(avatar){avatar.colliderBackup=[];avatar.detailColliders=[];avatar.overlapFilters=[];}}
