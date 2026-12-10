import RAPIER from '@dimforge/rapier3d-compat';
import {Quaternion,Vector3} from 'three';
import {characterDefinition} from './characters.js';
import {partColliderDesc} from './physics.js';
import {BLOCKS,blockColliders,blockType} from './blocks.js';

const contactMargin=.045;
const maxReported=12;
const metres=value=>Math.round(value*1000)/1000;

function shapeAt(shape,offset,orientation,p,q,radius,id){
 return {id,shape,position:new Vector3().copy(offset).applyQuaternion(q).add(p),rotation:new Quaternion().copy(orientation).premultiply(q),radius};
}

function actorShapes(actor){
 const poses=new Map(actor.pose.parts.map(part=>[part.id,part]));
 return characterDefinition(actor.character).parts.filter(def=>!def.empty).map(def=>{
  const part=poses.get(def.id),desc=partColliderDesc(def);
  const body=shapeAt(desc.shape,desc.translation,desc.rotation,new Vector3(...part.p),new Quaternion(...part.q),
   Math.hypot(...def.size)+.025,def.id);
  return {...body,mass:def.mass};
 });
}

export function propShapes(project,scene){
 return (scene.props.items??[]).map(item=>{
  const position=new Vector3(...item.position),rotation=new Quaternion(...item.rotation);
  if(item.assetId){
   const asset=project.assetLibrary?.items.get(item.assetId),block=blockType(item.assetId,asset);
   if(block){
    const size=item.size??asset?.defaultSize??BLOCKS[block].size;
    const parts=item.collision?blockColliders(block,size).map((desc,i)=>
     shapeAt(desc.shape,desc.translation,desc.rotation,position,rotation,Math.hypot(...size),String(i+1))):[];
    return {id:item.id,parts};
   }
   const object=project.objects?.find(prop=>prop.id===item.id&&prop.assetId===item.assetId);
   const body=object?.bodies.values().next().value;
   if(!body||!item.collision)return {id:item.id,parts:[]};
   const parts=Array.from({length:body.numColliders()},(_,i)=>{
    const collider=body.collider(i);
    return shapeAt(collider.shape,collider.translationWrtParent(),collider.rotationWrtParent(),position,rotation,Infinity,'asset');
   });
   return {id:item.id,parts};
  }
  const def=project.constructor.STAGES[scene.props.preset][Number(item.id.slice(5))-1];
  const parts=(def.parts??[{size:def.size,position:[0,0,0]}]).map((part,i)=>{
   const half=part.size.map(value=>value/2);
   return shapeAt(new RAPIER.Cuboid(...half),new Vector3(...part.position),new Quaternion(),position,rotation,Math.hypot(...half),String(i+1));
  });
  return {id:item.id,parts};
 });
}

function measure(project,scene){
 const actors=scene.actors.map(actor=>({id:actor.id,parts:actorShapes(actor)}));
 const props=propShapes(project,scene);
 const floor={shape:new RAPIER.Cuboid(105,.1,105),position:new Vector3(0,-.1,0),rotation:new Quaternion(),radius:Infinity};
 const contacts=new Map();
 const centerOfMass=Object.fromEntries(actors.map(({id,parts})=>{
  const weighted=new Vector3();let mass=0;
  for(const part of parts){weighted.addScaledVector(part.position,part.mass);mass+=part.mass;}
  return [id,weighted.divideScalar(mass||1).toArray().map(metres)];
 }));
 const support=new Map(actors.map(actor=>[actor.id,[]]));
 function contact(a,part,b,other){
  if(part.position.distanceTo(other.position)>part.radius+other.radius+contactMargin)return;
  const hit=part.shape.contactShape(part.position,part.rotation,other.shape,other.position,other.rotation,contactMargin);
  if(!hit||!Number.isFinite(hit.distance))return;
  if(hit.distance<0){
   const key=[a,part.id,b,other.id].join('/');
   contacts.set(key,{actor:a,part:part.id,other:b,otherPart:other.id,depth:-hit.distance});
  }
  if(hit.distance>=-.04){
   if(hit.normal1.y<-.35)support.get(a).push({part:part.id,on:b,onPart:other.id,gap:metres(hit.distance),point:new Vector3().copy(hit.point1).toArray().map(metres)});
   if(hit.normal1.y>.35&&support.has(b))support.get(b).push({part:other.id,on:a,onPart:part.id,gap:metres(hit.distance),point:new Vector3().copy(hit.point2).toArray().map(metres)});
  }
 }
 for(const [i,actor]of actors.entries())for(const part of actor.parts){
  contact(actor.id,part,'floor',floor);
  for(const other of [...actors.slice(i+1),...props])for(const otherPart of other.parts)contact(actor.id,part,other.id,otherPart);
 }
 return {contacts,support,centerOfMass};
}

export function inspectPose(project,before,after){
 const previous=measure(project,before),next=measure(project,after);
 // Existing intersections are left alone. A few millimetres at a contact point
 // are expected with rounded colliders and separate render meshes.
 const overlaps=[...next.contacts].filter(([key,hit])=>
  hit.depth>(hit.other==='floor'?.035:.045)&&hit.depth-(previous.contacts.get(key)?.depth??0)>.018
 ).map(([,hit])=>hit).sort((a,b)=>b.depth-a.depth);
 return {
  overlapCount:overlaps.length,
  overlaps:overlaps.slice(0,maxReported).map(hit=>({...hit,depth:metres(hit.depth)})),
  centerOfMass:next.centerOfMass,
  support:Object.fromEntries([...next.support].map(([id,contacts])=>[id,contacts.sort((a,b)=>a.gap-b.gap).slice(0,8)]))
 };
}

