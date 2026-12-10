import {graphFromKeys,graphKeys,graphPath,addPose,MOVEMENT_KINDS} from './pose-graph.js';
import {Quaternion,Vector3,Euler,MathUtils} from 'three';
import {PARTS,RIG_SCHEMA,forwardKinematics,presetFrame,PRESETS} from './rig.js';
import {characterDefinition,characterConfig,CHARACTER_PROFILES} from './characters.js';
import {handPreset,validateHand} from './hands.js';
import {transformPlacement,placementPivot} from './placement.js';
import {BLOCKS,blockType,validBlockSize,validBlockColor} from './blocks.js';
export function jointAngles(pose,id,parts=PARTS){const part=pose.parts.find(p=>p.id===id),def=parts.find(d=>d.id===id);const q=new Quaternion(...part.q);if(def.parent)q.premultiply(new Quaternion(...pose.parts.find(p=>p.id===def.parent).q).invert());const e=new Euler().setFromQuaternion(q,def.rotationOrder??'XYZ');return [e.x,e.y,e.z].map(MathUtils.radToDeg);}
export function setJointPose(pose,id,degrees,parts=PARTS){
 const def=parts.find(d=>d.id===id);if(!def||!Array.isArray(degrees)||degrees.length!==3||!degrees.every(Number.isFinite))throw new Error('Некорректный сустав');
 const limits=def.hinge?[def.hinge,[0,0],[0,0]]:def.bounds??[[-180,180],[-180,180],[-180,180]];
 if(degrees.some((v,i)=>v<limits[i][0]||v>limits[i][1]))throw new Error('Угол выходит за пределы сустава');
 const rotation=new Quaternion().setFromEuler(new Euler(...degrees.map(MathUtils.degToRad),def.rotationOrder??'XYZ'));
 if(def.angularLimit!==undefined&&rotation.angleTo(new Quaternion())>MathUtils.degToRad(def.angularLimit)+1e-8)throw new Error('Угол выходит за пределы сустава');
 const frame={root:[...pose.parts.find(p=>p.id==='pelvis').p],rotations:{}};
 for(const d of parts){const q=new Quaternion(...pose.parts.find(p=>p.id===d.id).q);if(d.parent)q.premultiply(new Quaternion(...pose.parts.find(p=>p.id===d.parent).q).invert());frame.rotations[d.id]=q.normalize().toArray();}
 frame.rotations[id]=rotation.toArray();const fk=forwardKinematics(frame,parts);
 return {...pose,parts:pose.parts.map(p=>({...p,p:fk.get(p.id).position.toArray(),q:fk.get(p.id).quaternion.toArray()}))};
}
export function planCommands(project,actions,selected,base){
 if(!Array.isArray(actions)||actions.length>48)throw new Error('Слишком много команд');let scene=base?structuredClone(base):project.export(),selection=[...selected];let cameraView=null;const generatedBlocks=new Map();
 for(const a of actions){
  if(!a||typeof a.type!=='string')throw new Error('Неизвестная команда');const actor=scene.actors.find(a=>a.id===scene.activeActor)??scene.actors[0],definition=characterDefinition(actor.character??characterConfig());
  if(a.type==='addActor'){
   if(scene.actors.length>=8||!CHARACTER_PROFILES[a.value])throw new Error('Нельзя добавить такого персонажа');let index=1;while(scene.actors.some(x=>x.id===`actor-${index}`))index++;const id=`actor-${index}`,config=characterConfig(a.value),def=characterDefinition(config),root=[...def.parts[0].p];root[0]=actor.pose.parts.find(p=>p.id==='pelvis').p[0]+1.4;const frame={root,rotations:Object.fromEntries(def.parts.map(d=>[d.id,[0,0,0,1]]))},fk=forwardKinematics(frame,def.parts);scene.actors.push({id,name:`${CHARACTER_PROFILES[a.value].name} ${index}`,character:config,rig:def.id,appearance:{variant:'anatomical',material:'ceramic',hands:{handL:handPreset(),handR:handPreset()}},pose:{version:1,rig:def.id,parts:def.parts.map(d=>({id:d.id,p:fk.get(d.id).position.toArray(),q:fk.get(d.id).quaternion.toArray(),pinned:false}))},motion:{format:'pose-lab-motion',version:1,rig:def.id,units:'metres',upAxis:'Y',name:'Исходная поза',frames:[{time:0,...structuredClone(frame)},{time:2,...structuredClone(frame)}]},keyframes:[],playhead:0});scene.activeActor=id;selection=[id];
  }else if(a.type==='character'){
   const target=scene.actors.find(x=>x.id===a.target);if(!target||!Array.isArray(a.vector)||a.vector.length!==3)throw new Error('Некорректные пропорции');const oldDef=characterDefinition(target.character);target.character=characterConfig(target.character.profile,{...target.character,scale:a.vector[0],width:a.vector[1],head:a.vector[2]});const def=characterDefinition(target.character),dy=def.parts[0].p[1]-oldDef.parts[0].p[1],map=new Map(target.pose.parts.map(p=>[p.id,p])),frame={root:[...map.get('pelvis').p],rotations:{}};frame.root[1]+=dy;for(const d of def.parts){const q=new Quaternion(...map.get(d.id).q);if(d.parent)q.premultiply(new Quaternion(...map.get(d.parent).q).invert());frame.rotations[d.id]=q.normalize().toArray();}const fk=forwardKinematics(frame,def.parts);for(const p of target.pose.parts){p.p=fk.get(p.id).position.toArray();p.q=fk.get(p.id).quaternion.toArray();}for(const f of [...target.motion.frames,...target.keyframes,...(target.poseGraph?.nodes.map(n=>n.frame)??[])])f.root[1]+=dy;for(const e of target.poseGraph?.edges??[])delete e.result;
  }else if(a.type==='transform'){
   const valid=[...scene.actors.map(a=>a.id),...(scene.props.items??[]).map(o=>o.id)];const ids=a.target==='selected'?selection:a.target==='all'?valid:[a.target];if(!ids.length||ids.some(id=>!valid.includes(id))||!Array.isArray(a.vector)||a.vector.length!==3||!a.vector.every(Number.isFinite)||!Number.isFinite(a.amount)||Math.abs(a.amount)>360)throw new Error('Некорректный перенос');
   scene=transformPlacement(scene,ids,{pivot:placementPivot(scene,ids),translation:a.vector,yaw:MathUtils.degToRad(a.amount)});
  }else if(a.type==='preset'){
   if(!definition.presets[a.value])throw new Error('Неизвестная поза');const current=actor.pose.parts.find(p=>p.id==='pelvis'),frame=definition.creature?{root:[...definition.parts[0].p],rotations:Object.fromEntries(definition.parts.map(d=>[d.id,[0,0,0,1]]))}:presetFrame(a.value);if(!definition.creature)frame.root[1]*=definition.rootScale;frame.root[0]=current.p[0];frame.root[2]=current.p[2];const heading=new Euler().setFromQuaternion(new Quaternion(...current.q),'YXZ').y;frame.rotations.pelvis=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),heading).multiply(new Quaternion(...frame.rotations.pelvis)).toArray();const fk=forwardKinematics(frame,definition.parts);actor.pose={version:1,rig:definition.id,parts:definition.parts.map(d=>({id:d.id,p:fk.get(d.id).position.toArray(),q:fk.get(d.id).quaternion.toArray(),pinned:false}))};
  }else if(a.type==='joint'){actor.pose=setJointPose(actor.pose,a.target,a.vector,definition.parts);
  }else if(a.type==='hand'){if(definition.creature)throw new Error('У этого существа нет кистей');const ids=a.target==='both'?['handL','handR']:[a.target];if(ids.some(id=>!['handL','handR'].includes(id)))throw new Error('Неизвестная кисть');actor.appearance.hands??={handL:handPreset(),handR:handPreset()};for(const id of ids)actor.appearance.hands[id]=validateHand(handPreset(a.value));
  }else if(a.type==='variant'){if(!['block','anatomical'].includes(a.value))throw new Error('Неизвестная модель');actor.appearance.variant=a.value;
  }else if(a.type==='block'||a.type==='asset'){
   const asset=a.type==='asset'?project.assetLibrary?.items.get(a.value):null;
   const type=a.type==='block'?a.value:asset&&blockType(asset.id,asset);
   if(!type||!Object.hasOwn(BLOCKS,type)||!Array.isArray(a.vector)||a.vector.length!==3||
    !a.vector.every(n=>Number.isFinite(n)&&Math.abs(n)<=99)||!Number.isFinite(a.amount)||Math.abs(a.amount)>360)
    throw Error('Некорректное размещение блока');
   const items=scene.props.items??=[];
   let index=1;while(items.some(item=>item.id==='prop-'+index))index++;
   const id='prop-'+index,block=BLOCKS[type],size=[...(asset?.defaultSize??block.size)];
   const rotation=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),MathUtils.degToRad(a.amount)).toArray();
   items.push({id,assetId:asset?.id??'block:'+type,size,height:size[1],position:[...a.vector],rotation,collision:true,collisionShape:'mesh'});
   if(!asset)generatedBlocks.set(id,{block:type,name:String(a.target||block.name).trim().slice(0,80)});
   selection=[id];
  }else if(a.type==='sizeBlock'){
   const item=scene.props.items?.find(item=>item.id===(a.target==='selected'&&selection.length===1?selection[0]:a.target));
   if(!item||!blockType(item.assetId,project.assetLibrary?.items.get(item.assetId))||!validBlockSize(a.vector))
    throw Error('Размер блока задаётся тремя числами от 0,005 до 40 метров');
   item.size=[...a.vector];item.height=item.size[1];
  }else if(a.type==='tintBlock'){
   const item=scene.props.items?.find(item=>item.id===(a.target==='selected'&&selection.length===1?selection[0]:a.target));
   if(!item||!blockType(item.assetId,project.assetLibrary?.items.get(item.assetId))||!validBlockColor(a.value))throw Error('Нужен блок и цвет в формате #RRGGBB');
   item.color=a.value.toLowerCase();
  }else if(a.type==='stage'){
   generatedBlocks.clear();
   const {STAGES}=project.constructor;const definitions=STAGES?.[a.value];if(!definitions)throw new Error('Неизвестное окружение');scene.props={preset:a.value,items:definitions.map((p,i)=>({id:`prop-${i+1}`,position:[...p.position],rotation:[0,0,0,1]}))};
  }else if(a.type==='view'){if(!['front','side','perspective'].includes(a.value))throw new Error('Неизвестный ракурс');cameraView=a.value;
  }else if(a.type==='select'){const ids=[...scene.actors.map(a=>a.id),...(scene.props.items??[]).map(o=>o.id)];selection=a.target==='all'?ids:[a.target];if(selection.some(id=>!ids.includes(id)))throw new Error('Неизвестный объект');if(scene.actors.some(x=>x.id===a.target))scene.activeActor=a.target;
  }else if(['poseDescription','transitionDescription','transitionPrompt','transitionKind','transitionDuration'].includes(a.type)){
   const graph=actor.poseGraph??=graphFromKeys(actor.keyframes),node=graph.nodes.find(n=>n.id===a.target),edge=graph.edges.find(e=>e.id===a.target);
   if(a.type==='poseDescription'){if(!node||typeof a.value!=='string'||a.value.length>1000)throw Error('Неизвестная поза или слишком длинное описание');node.description=a.value;}
   else{if(!edge)throw Error('Переход не найден');if(a.type==='transitionDuration'){if(!Number.isFinite(a.amount)||a.amount<.1||a.amount>30)throw Error('Длительность — 0,1–30 секунд');edge.duration=a.amount;}else if(a.type==='transitionKind'){if(!MOVEMENT_KINDS[a.value])throw Error('Неизвестный вид движения');edge.kind=a.value;}else{const key=a.type==='transitionPrompt'?'prompt':'description';if(typeof a.value!=='string'||a.value.length>(key==='prompt'?600:1000))throw Error('Слишком длинное описание');edge[key]=a.value;}}
   actor.keyframes=graphKeys(graph);scene.keyframes=structuredClone(actor.keyframes);
  }else if(a.type==='captureKey'){
   const frame={time:actor.keyframes.length*2,root:[...actor.pose.parts.find(p=>p.id==='pelvis').p],rotations:{}};for(const d of definition.parts){const q=new Quaternion(...actor.pose.parts.find(p=>p.id===d.id).q);if(d.parent)q.premultiply(new Quaternion(...actor.pose.parts.find(p=>p.id===d.parent).q).invert());frame.rotations[d.id]=q.normalize().toArray();}actor.poseGraph??=graphFromKeys(actor.keyframes);frame.hands=structuredClone(actor.appearance.hands);const node=addPose(actor.poseGraph,frame,graphPath(actor.poseGraph).nodes.at(-1)?.id);node.description=a.value?.slice(0,1000)??'';actor.keyframes=graphKeys(actor.poseGraph);scene.keyframes=structuredClone(actor.keyframes);if(actor.keyframes.length>=2)actor.motion={...actor.motion,name:`Моя сцена · ${actor.keyframes.length} позы`,frames:structuredClone(actor.keyframes)};
  }else throw new Error('Команда не поддерживается редактором');
 }
 project.validate(scene);
 const blocks=(scene.props.items??[]).filter(item=>generatedBlocks.has(item.id)).map(item=>({
  ...generatedBlocks.get(item.id),id:item.id,size:[...item.size],...(item.color?{color:item.color}:{})
 }));
 return {scene,selection,cameraView,blocks};
}
