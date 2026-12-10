import RAPIER from '@dimforge/rapier3d-compat';
import {Box3,MathUtils,Quaternion,Vector3} from 'three';
import {BLOCKS,blockType,blockSeat} from './blocks.js';
import {propShapes} from './assistant-pose-check.js';

const floorBlocks=new Set(['floor','rug','slab']);
const structure=new Set(['wall','wallDoor','wallWindow','doorFrame','tube','column']);
const doorway=new Set(['wallDoor','doorFrame']);
const projectedColors={floor:'#485955',wall:'#aaa18d',door:'#d6b46f',seat:'#a76769',prop:'#6b8981',actor:'#9cc67e'};
const rounded=n=>Math.round(n*100)/100;

function footprint(item,width=item.size[0],offset=0){
 const depth=item.size[2],s=Math.sin(item.yaw),c=Math.cos(item.yaw),[x,,z]=item.position;
 return [[-width/2,-depth/2],[width/2,-depth/2],[width/2,depth/2],[-width/2,depth/2]]
  .map(([u,v])=>[x+(u+offset)*c+v*s,z-(u+offset)*s+v*c]);
}
function doorwayWidth(item){
 const w=item.size[0];
 return item.type==='wallDoor'?Math.min(.9,w*.8):Math.max(.005,w-.16);
}

function layoutProps(project,snapshot,names){
 return (snapshot.props.items??[]).map((item,index)=>{
  const asset=project.assetLibrary?.items.get(item.assetId),object=project.objects?.find(prop=>prop.id===item.id);
  const type=blockType(item.assetId,asset),block=type?BLOCKS[type]:null;
  const stage=!item.assetId?project.constructor.STAGES[snapshot.props.preset][Number(item.id.slice(5))-1]:null;
  const size=item.size??asset?.defaultSize??block?.size??object?.localSize?.toArray()??stage?.size??[.5,item.height??1,.5];
  const position=[...item.position],q=new Quaternion(...item.rotation);
  const forward=new Vector3(0,0,1).applyQuaternion(q);
  const yaw=Math.atan2(forward.x,forward.z);
  const role=(floorBlocks.has(type)&&size[1]<.25)?'floor':doorway.has(type)?'door':structure.has(type)?'wall':
   type&&blockSeat(type,size).seat?'seat':'prop';
  const name=names.get(item.id)??asset?.name??block?.name??object?.definition?.name??item.id;
  const offset=stage?.size?size[1]/2:0;
  const bounds=new Box3(new Vector3(-size[0]/2,-offset,-size[2]/2),new Vector3(size[0]/2,size[1]-offset,size[2]/2));
  const b=new Box3();
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z])
   b.expandByPoint(new Vector3(x,y,z).applyQuaternion(q).add(new Vector3(...position)));
  return {id:item.id,number:index+1,name,template:asset?.name??block?.name??name,role,type,position,size,yaw,bounds:b,q,
   source:JSON.stringify(item)};
 });
}
function overlapDepth(partsA,partsB){
 let depth=0;
 for(const a of partsA)for(const b of partsB){
  if(a.position.distanceTo(b.position)>a.radius+b.radius)continue;
  const hit=a.shape.contactShape(a.position,a.rotation,b.shape,b.position,b.rotation,0);
  if(hit&&hit.distance<0)depth=Math.max(depth,-hit.distance);
 }
 return depth;
}
function pairIssues(items,shapes,before,oldShapes){
 const found=[];
 for(const [i,a] of items.entries())for(const b of items.slice(i+1)){
  if(!a.changed&&!b.changed||a.role==='floor'||b.role==='floor'||structure.has(a.type)&&structure.has(b.type)||!a.bounds.intersectsBox(b.bounds))continue;
  const depth=overlapDepth(shapes.get(a.id),shapes.get(b.id));
  if(depth<=.035)continue;
  const old=before.has(a.id)&&before.has(b.id)?overlapDepth(oldShapes.get(a.id),oldShapes.get(b.id)):0;
  if(depth-old>.018)found.push({type:'intersection',ids:[a.id,b.id],depth:rounded(depth),
   message:`${a.name} и ${b.name} пересекаются на ${Math.round(depth*100)} см.`});
 }
 return found;
}
function approachIssue(item,items,shapes){
 if(item.role!=='door'&&item.role!=='seat')return null;
 const walker=new RAPIER.Capsule(.42,.23),orientation=new Quaternion();
 const blockers=items.filter(other=>other.role!=='floor'&&(item.role==='door'||other.id!==item.id));
 const start=new Vector3(...item.position);
 const lanes=item.role==='door'?[-.13,0,.13]:[-item.size[0]*.28,0,item.size[0]*.28];
 for(const x of lanes){
  const depths=item.role==='door'?
   Array.from({length:7},(_,i)=>(i/3-1)*(item.size[2]/2+.45)):
   [item.size[2]/2+.26,item.size[2]/2+.46];
  const clear=depths.every(z=>{
   const point=new Vector3(x,.74,z).applyQuaternion(item.q).add(start);
   return blockers.every(other=>{
    if(other.bounds.distanceToPoint(point)>.66)return true;
    return shapes.get(other.id).every(part=>!walker.intersectsShape(point,orientation,part.shape,part.position,part.rotation));
   });
  });
  if(clear)return null;
 }
 return {type:item.role==='door'?'door':'seat',ids:[item.id],
  message:item.role==='door'?`Проход перекрыт у «${item.name}».`:`Мало места перед «${item.name}».`};
}
function supportIssue(item,items,shapes){
 if(item.bounds.min.y<=.06||item.type==='ovalMirror'||item.role==='wall'||item.role==='door')return null;
 const probe=new RAPIER.Ball(.04),q=new Quaternion(),[x,,z]=item.position;
 const checks=[[x,z],[x-item.size[0]*.28,z],[x+item.size[0]*.28,z],[x,z-item.size[2]*.28],[x,z+item.size[2]*.28]];
 const supported=checks.some(([px,pz])=>{
  const point=new Vector3(px,item.bounds.min.y-.015,pz);
  return items.some(other=>other.id!==item.id&&other.bounds.distanceToPoint(point)<.05&&
   shapes.get(other.id).some(part=>probe.intersectsShape(point,q,part.shape,part.position,part.rotation)));
 });
 return supported?null:{type:'support',ids:[item.id],message:`У «${item.name}» не найдена опора на этой высоте.`};
}
export function inventoryRows(items,inventory){
 const known=new Map(items.map(item=>[item.id,item]));
 const linked=new Set();
 const rows=[];
 for(const entry of Array.isArray(inventory)?inventory.slice(0,64):[]){
  if(typeof entry?.name!=='string'||!entry.name.trim())continue;
  const item=typeof entry.object==='string'?known.get(entry.object):null;
  if(item)linked.add(item.id);
  const markers=Array.isArray(entry.markers)?entry.markers.slice(0,8).filter(marker=>
   Number.isInteger(marker?.reference)&&marker.reference>=1&&marker.reference<=8&&
   [marker.x,marker.y].every(value=>Number.isFinite(value)&&value>=0&&value<=1)):[];
  rows.push({id:item?.id,name:entry.name.trim().slice(0,100),number:item?.number??null,template:item?.template??null,markers,
   detail:typeof entry.detail==='string'?entry.detail.slice(0,220):''});
 }
 for(const item of items)if(!linked.has(item.id))rows.push({
  id:item.id,name:item.name,number:item.number,template:item.template,markers:[],detail:item.changed?'':'Уже в сцене'
 });
 return rows;
}

export function inspectSceneLayout(project,base,plan,inventory,{force=false}={}){
 const objects=layoutProps(project,plan.scene,new Map(plan.blocks.map(block=>[block.id,block.name])));
 if(!force&&JSON.stringify(base.props)===JSON.stringify(plan.scene.props))return null;
 const previous=new Map(layoutProps(project,base,new Map()).map(item=>[item.id,item]));
 for(const item of objects)item.changed=previous.get(item.id)?.source!==item.source;
 const shapes=new Map(propShapes(project,plan.scene).map(({id,parts})=>[id,parts]));
 const oldShapes=new Map(propShapes(project,base).map(({id,parts})=>[id,parts]));
 const issues=pairIssues(objects,shapes,previous,oldShapes);
 for(const item of objects){
  const finding=approachIssue(item,objects,shapes);
  if(finding&&(item.changed||!approachIssue(previous.get(item.id),[...previous.values()],oldShapes)))issues.push(finding);
  if(item.changed){
   const support=supportIssue(item,objects,shapes);
   if(support)issues.push(support);
  }
 }
 const actors=plan.scene.actors.map(actor=>{
  const root=actor.pose.parts.find(part=>part.id==='pelvis');
  return {id:actor.id,name:actor.name,position:root.p};
 });
 return {objects,actors,issues:issues.slice(0,24),inventory:inventoryRows(objects,inventory)};
}

export function placeLayoutObject(plan,object,position,yaw){
 const item=plan.scene.props.items.find(entry=>entry.id===object.id);
 if(!item||position.some(value=>!Number.isFinite(value))||!Number.isFinite(yaw))return false;
 item.position=position.map(value=>rounded(MathUtils.clamp(value,-100,100)));
 const turn=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw-object.yaw);
 item.rotation=turn.multiply(new Quaternion(...item.rotation)).normalize().toArray();
 return true;
}

function makeProjection(layout,w,h,pad){
 const points=layout.objects.flatMap(item=>footprint(item));
 for(const {position:[x,,z]} of layout.actors)points.push([x-.35,z-.35],[x+.35,z+.35]);
 if(!points.length)points.push([-1,-1],[1,1]);
 const x0=Math.min(...points.map(p=>p[0])),x1=Math.max(...points.map(p=>p[0]));
 const z0=Math.min(...points.map(p=>p[1])),z1=Math.max(...points.map(p=>p[1]));
 const scale=Math.min((w-2*pad)/Math.max(x1-x0,1),(h-2*pad)/Math.max(z1-z0,1));
 const midX=(x0+x1)/2,midZ=(z0+z1)/2;
 return {x0,x1,z0,z1,scale,point:([x,z])=>[w/2+(x-midX)*scale,h/2+(z-midZ)*scale]};
}

export function drawSceneLayout(canvas,layout,{projection,selected}={}){
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,pad=45;
 projection??=makeProjection(layout,w,h,pad);
 const {x0,x1,z0,z1,scale,point}=projection;
 ctx.fillStyle='#242f32';ctx.fillRect(0,0,w,h);
 const gridStep=scale<22?Math.ceil(22/scale):1;
 ctx.strokeStyle='#425251';
 for(let x=Math.floor(x0/gridStep)*gridStep;x<=x1+gridStep;x+=gridStep){
  const [px]=point([x,0]);ctx.beginPath();ctx.moveTo(px,pad/2);ctx.lineTo(px,h-pad/2);ctx.stroke();
 }
 for(let z=Math.floor(z0/gridStep)*gridStep;z<=z1+gridStep;z+=gridStep){
  const [,py]=point([0,z]);ctx.beginPath();ctx.moveTo(pad/2,py);ctx.lineTo(w-pad/2,py);ctx.stroke();
 }
 const flagged=new Set(layout.issues.flatMap(issue=>issue.ids));
 function fillPolygon(vertices,fill,stroke){
  ctx.beginPath();for(const [i,p] of vertices.entries())ctx[i?'lineTo':'moveTo'](...point(p));
  ctx.closePath();ctx.fillStyle=fill;ctx.fill();
  ctx.strokeStyle=stroke;ctx.lineWidth=1.5;ctx.stroke();
 }
 const order=[...layout.objects].sort((a,b)=>Number(b.role==='floor')-Number(a.role==='floor')||a.position[1]-b.position[1]);
 for(const item of order){
  const color=projectedColors[item.role],border=item.id===selected?'#e2fa98':flagged.has(item.id)?'#fb997c':'#d5dad566';
  if(item.role==='door'){
   const opening=doorwayWidth(item),width=(item.size[0]-opening)/2;
   for(const sign of [-1,1])fillPolygon(footprint(item,width,sign*(opening+width)/2),color,border);
   ctx.setLineDash([5,4]);fillPolygon(footprint(item,opening),'#d6b46f22',border);ctx.setLineDash([]);
  }else fillPolygon(footprint(item),color,border);
  if(item.role==='seat'){
   const [x,,z]=item.position,length=item.size[2]*.62;
   const angle=item.yaw,[px,py]=point([x+Math.sin(angle)*length,z+Math.cos(angle)*length]);
   ctx.beginPath();ctx.moveTo(px,py);
   for(const offset of [-.55,.55])ctx.lineTo(px-Math.sin(angle+offset)*9,py-Math.cos(angle+offset)*9);
   ctx.closePath();ctx.fillStyle='#f7d3be';ctx.fill();
  }
 }
 ctx.textBaseline='middle';ctx.textAlign='center';ctx.font='bold 15px system-ui';
 const badges=layout.actors.map(({position:[x,,z]})=>point([x,z])),handles=[];
 for(const item of order){
  const [x,,z]=item.position,[anchorX,anchorY]=point([x,z]);
  const offsets=[[0,0],[0,-24],[24,0],[0,24],[-24,0],[24,-24],[-24,-24],[24,24],[-24,24]];
  const [dx,dy]=offsets.find(([ox,oy])=>badges.every(([bx,by])=>Math.hypot(anchorX+ox-bx,anchorY+oy-by)>22))??[0,0];
  const px=anchorX+dx,py=anchorY+dy;
  badges.push([px,py]);handles.push({id:item.id,x:px,y:py});
  if(dx||dy){
   ctx.beginPath();ctx.moveTo(anchorX,anchorY);ctx.lineTo(px,py);ctx.strokeStyle='#d5dad566';ctx.stroke();
  }
  ctx.beginPath();ctx.arc(px,py,11,0,Math.PI*2);ctx.fillStyle=item.id===selected?'#e2fa98':'#252f32';ctx.fill();
  ctx.fillStyle=item.id===selected?'#252f32':flagged.has(item.id)?'#ffc0a9':'#e7ecd8';ctx.fillText(item.number,px,py);
 }
 for(const [i,actor] of layout.actors.entries()){
  const [x,,z]=actor.position,[px,py]=point([x,z]);
  ctx.beginPath();ctx.arc(px,py,Math.max(12,scale*.22),0,Math.PI*2);ctx.fillStyle=projectedColors.actor;ctx.fill();
  ctx.fillStyle='#222e29';ctx.fillText('Ф'+(i+1),px,py);
 }
 ctx.textAlign='left';ctx.fillStyle='#e7ecd8';ctx.font='14px system-ui';
 ctx.fillText('+X вправо · +Z вниз',20,20);
 ctx.fillText(gridStep+' м / клетка',20,h-17);
 if(layout.actors.length)ctx.fillText('Ф · персонаж',w-125,h-17);
 return {projection,hit(x,y){
  const marker=handles.find(handle=>Math.hypot(x-handle.x,y-handle.y)<=13);
  if(marker)return marker.id;
  return order.findLast(item=>{
   const [px,py]=point([item.position[0],item.position[2]]),dx=(x-px)/scale,dz=(y-py)/scale;
   const c=Math.cos(item.yaw),s=Math.sin(item.yaw);
   return Math.abs(c*dx-s*dz)<=item.size[0]/2&&Math.abs(s*dx+c*dz)<=item.size[2]/2;
  })?.id;
 }};
}

export function renderSceneLayout(layout){
 const canvas=document.createElement('canvas');canvas.width=920;canvas.height=620;
 drawSceneLayout(canvas,layout);
 return canvas.toDataURL('image/png');
}

