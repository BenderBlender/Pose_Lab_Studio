import {blendHands,validateHand} from './hands.js';
import {Quaternion,Vector3} from 'three';
import {PARTS,RIG_SCHEMA,SUPPORTED_RIG_IDS,presetFrame,forwardKinematics,upgradeClip} from './rig.js';

export function validateClip(clip,parts=PARTS,rigIds=SUPPORTED_RIG_IDS){
 upgradeClip(clip,parts);const ids=new Set(parts.map(x=>x.id));
 if(clip?.format!=='pose-lab-motion'||clip.version!==1||!rigIds.includes(clip.rig)||clip.units!=='metres'||clip.upAxis!=='Y'||!Array.isArray(clip.frames)||clip.frames.length<2||clip.frames.length>100000)throw new Error('Неподдерживаемый формат движения или скелет');
 if(typeof clip.name!=='string'||clip.name.length>200)throw new Error('Некорректное имя клипа');
 let previous=-1;
 for(const f of clip.frames){
  if(!Number.isFinite(f.time)||f.time<0||f.time<=previous||f.time>3600||!Array.isArray(f.root)||f.root.length!==3||!f.root.every(x=>Number.isFinite(x)&&Math.abs(x)<=100)||!f.rotations||Object.keys(f.rotations).length!==ids.size)throw new Error('Некорректные кадры движения');
  for(const [id,q]of Object.entries(f.rotations))if(!ids.has(id)||!Array.isArray(q)||q.length!==4||!q.every(Number.isFinite)||Math.abs(Math.hypot(...q)-1)>.02)throw new Error('Некорректные вращения костей');
  if(f.hands){validateHand(f.hands.handL);validateHand(f.hands.handR);}
  previous=f.time;
 }
 if(clip.frames[0].time!==0)throw new Error('Первый кадр должен начинаться в 0 секунд');
 return clip;
}
export function sampleClip(clip,time){
 const t=Math.max(0,Math.min(time,clip.frames.at(-1).time));let lo=0,hi=clip.frames.length-1;
 while(lo+1<hi){const mid=(lo+hi)>>1;if(clip.frames[mid].time<=t)lo=mid;else hi=mid;}
 const a=clip.frames[lo],b=clip.frames[hi],u=Math.max(0,Math.min(1,(t-a.time)/(b.time-a.time)));
 return {...(a.hands||b.hands?{hands:blendHands(a.hands,b.hands,u)}:{}),root:new Vector3(...a.root).lerp(new Vector3(...b.root),u).toArray(),rotations:Object.fromEntries(Object.keys(a.rotations).map(id=>[id,new Quaternion(...a.rotations[id]).slerp(new Quaternion(...b.rotations[id]),u).normalize().toArray()]))};
}
export function makeDemoClip(){return validateClip({format:'pose-lab-motion',version:1,rig:RIG_SCHEMA.id,units:'metres',upAxis:'Y',name:'Жест · движение рук',frames:[{time:0,...presetFrame('neutral')},{time:2,...presetFrame('reach')},{time:4,...presetFrame('neutral')}]});}
export class MotionController{
 constructor(ragdoll){this.rig=ragdoll;this.clip=ragdoll.creature?{format:'pose-lab-motion',version:1,rig:ragdoll.rigId,units:'metres',upAxis:'Y',name:'Исходная поза',frames:[0,2].map(time=>({time,root:[...ragdoll.defs[0].p],rotations:Object.fromEntries(ragdoll.defs.map(d=>[d.id,[0,0,0,1]]))}))}:makeDemoClip();if(!ragdoll.creature)for(const f of this.clip.frames)f.root=f.root.map(v=>v*ragdoll.rootScale);this.time=0;this.playing=false;this.loop=true;this.providers=new Map();}
 get duration(){return this.clip.frames.at(-1).time;}
 load(clip){this.clip=validateClip(structuredClone(clip),this.rig.defs,this.rig.creature?[this.rig.rigId]:SUPPORTED_RIG_IDS);this.clip.rig=this.rig.rigId;this.time=0;this.playing=false;}
 seek(time){this.time=Math.max(0,Math.min(time,this.duration));const frame=sampleClip(this.clip,this.time);this.onSample?.(frame);const transforms=forwardKinematics(frame,this.rig.defs);this.rig.restore({version:1,rig:this.rig.rigId,parts:[...transforms].map(([id,t])=>({id,p:t.position.toArray(),q:t.quaternion.toArray(),pinned:false}))});}
 update(dt){if(!this.playing)return;let next=this.time+dt;if(next>=this.duration){if(this.loop)next%=this.duration;else{next=this.duration;this.playing=false;}}this.seek(next);}
 registerProvider(id,provider){if(!id||typeof provider?.generate!=='function')throw new Error('Provider must implement generate(request, {rig, signal})');this.providers.set(id,provider);return ()=>this.providers.delete(id);}
 async generate(id,request,{signal}={}){const provider=this.providers.get(id);if(!provider)throw new Error(`Unknown motion provider: ${id}`);signal?.throwIfAborted();const clip=await provider.generate(request,{rig:structuredClone(this.rig.schema),signal});signal?.throwIfAborted();this.load(clip);return this.clip;}
}
