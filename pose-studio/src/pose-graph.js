import {Quaternion} from 'three';
import {sampleClip,validateClip} from './motion.js';
import {validateHand,blendHands} from './hands.js';
import {upgradeFrame,upgradeClip} from './rig.js';

export const MOVEMENT_KINDS={move:'Перемещение',walk:'Ходьба',turn:'Поворот',sit:'Сесть',stand:'Встать',gesture:'Жест',custom:'Своё движение'};
export const emptyGraph=()=>({version:1,start:null,nodes:[],edges:[]});
const uid=()=>globalThis.crypto.randomUUID();
export function snapshotFrame(rig,hands){
 const map=new Map(rig.snapshot().parts.map(p=>[p.id,p]));
 return {time:0,root:[...map.get('pelvis').p],rotations:Object.fromEntries(rig.defs.map(d=>{
  const q=new Quaternion(...map.get(d.id).q);if(d.parent)q.premultiply(new Quaternion(...map.get(d.parent).q).invert());return [d.id,q.normalize().toArray()];
 })),...(hands?{hands:structuredClone(hands)}:{})};
}
export function addPose(graph,frame,after=null){
 if(graph.nodes.length>=64)throw Error('В схеме пока можно сохранить до 64 поз.');
 const node={id:uid(),name:`Поза ${graph.nodes.length+1}`,description:'',position:[32+graph.nodes.length*480,48],frame:structuredClone({...frame,time:0})};
 graph.nodes.push(node);if(!graph.start)graph.start=node.id;
 if(after&&!graph.edges.some(e=>e.from===after))connectPoses(graph,after,node.id);
 return node;
}
export function connectPoses(graph,from,to,settings={}){
 if(from===to||![from,to].every(id=>graph.nodes.some(n=>n.id===id)))throw Error('Соедини две разные позы.');
 const edges=graph.edges.filter(e=>e.from!==from&&e.to!==to);
 let id=to;const visited=new Set([from]);while(id){if(visited.has(id))throw Error('Получится цикл. Для повторения скопируй фрагмент.');visited.add(id);id=edges.find(e=>e.from===id)?.to;}
 const a=graph.nodes.find(n=>n.id===from),b=graph.nodes.find(n=>n.id===to);
 const edge={id:uid(),from,to,duration:2,kind:'move',description:'',prompt:'An object moves naturally between the given poses.',easing:'smooth',position:[(a.position[0]+b.position[0])/2,a.position[1]+40],...structuredClone(settings)};
 // Endpoints and identity belong to this connection, never to a copied recipe.
 edge.id=uid();edge.from=from;edge.to=to;delete edge.result;graph.edges=[...edges,edge];return edge;
}
export function graphFromKeys(keys){const g=emptyGraph();for(const f of keys){const previous=g.nodes.at(-1);const n=addPose(g,f,previous?.id);if(previous)g.edges.at(-1).duration=Math.max(.1,f.time-keys[g.nodes.length-2].time);}return g;}
export function graphPath(graph){
 const nodes=[],edges=[],seen=new Set();let id=graph.start;
 while(id){if(seen.has(id))throw Error('В последовательности обнаружен цикл.');seen.add(id);const n=graph.nodes.find(n=>n.id===id);if(!n)throw Error('Начальная поза не найдена.');nodes.push(n);const e=graph.edges.find(e=>e.from===id);if(!e)break;edges.push(e);id=e.to;}
 return {nodes,edges};
}
export function graphKeys(graph){const {nodes,edges}=graphPath(graph);let time=0;return nodes.map((n,i)=>{if(i)time+=edges[i-1].duration;return {...structuredClone(n.frame),time};});}
export function transitionSignature(graph,edge){const a=graph.nodes.find(n=>n.id===edge.from),b=graph.nodes.find(n=>n.id===edge.to);return JSON.stringify([a.frame,b.frame,a.description,b.description,edge.duration,edge.kind,edge.description,edge.prompt]);}
export function deletePose(graph,id){graph.nodes=graph.nodes.filter(n=>n.id!==id);graph.edges=graph.edges.filter(e=>e.from!==id&&e.to!==id);if(graph.start===id)graph.start=graph.nodes[0]?.id??null;}
export function copyFragment(graph,nodeIds){
 const chosen=graph.nodes.filter(n=>nodeIds.includes(n.id));if(graph.nodes.length+chosen.length>64)throw Error('В схеме пока можно сохранить до 64 поз.');
 const map=new Map(chosen.map(n=>[n.id,uid()]));const nodes=chosen.map(n=>({...structuredClone(n),id:map.get(n.id),name:n.name+' · копия',position:[n.position[0]+40,n.position[1]+260]}));
 const edges=graph.edges.filter(e=>map.has(e.from)&&map.has(e.to)).map(e=>{const copy={...structuredClone(e),id:uid(),from:map.get(e.from),to:map.get(e.to),position:[e.position[0]+40,e.position[1]+260]};return copy;});
 graph.nodes.push(...nodes);graph.edges.push(...edges);return nodes;
}
// Older human graphs gain v4 joints at rest; still-valid generated results keep validity.
export function upgradeGraph(graph,parts){
 if(!Array.isArray(graph?.nodes)||!parts?.some(d=>d.id==='neck')||graph.nodes.every(n=>!n.frame?.rotations||parts.every(d=>n.frame.rotations[d.id])))return graph;
 const valid=new Set((graph.edges??[]).filter(e=>{try{return e.result?.signature===transitionSignature(graph,e);}catch{return false;}}).map(e=>e.id));
 for(const n of graph.nodes)upgradeFrame(n.frame,parts);
 for(const e of graph.edges??[]){if(e.result?.clip)upgradeClip(e.result.clip,parts);if(valid.has(e.id))e.result.signature=transitionSignature(graph,e);}
 return graph;
}
export function validateGraph(g,rig,defs){
 upgradeGraph(g,defs);
 if(g?.version!==1||!Array.isArray(g.nodes)||g.nodes.length>64||!Array.isArray(g.edges)||g.edges.length>64)throw Error('Некорректная схема поз.');
 const ids=new Set();const pos=p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&v>=0&&v<=100000);
 const label=(s,max)=>typeof s==='string'&&s.length<=max;
 for(const n of g.nodes){if(!label(n.id,80)||ids.has(n.id)||!label(n.name,120)||!label(n.description,1000)||!pos(n.position))throw Error('Некорректный узел позы.');ids.add(n.id);validateClip({format:'pose-lab-motion',version:1,rig,units:'metres',upAxis:'Y',name:'Проверка',frames:[{...n.frame,time:0},{...n.frame,time:1}]},defs,[rig]);if(n.frame.hands){validateHand(n.frame.hands.handL);validateHand(n.frame.hands.handR);}}
 if(g.nodes.length?!ids.has(g.start):g.start!==null)throw Error('Начальная поза не найдена.');
 const edgeIds=new Set(),from=new Set(),to=new Set();
 for(const e of g.edges){if(!label(e.id,80)||edgeIds.has(e.id)||!ids.has(e.from)||!ids.has(e.to)||from.has(e.from)||to.has(e.to)||!Number.isFinite(e.duration)||e.duration<.1||e.duration>30||!MOVEMENT_KINDS[e.kind]||!['smooth','linear'].includes(e.easing)||!label(e.description,1000)||!label(e.prompt,600)||!pos(e.position))throw Error('Некорректный переход.');edgeIds.add(e.id);from.add(e.from);to.add(e.to);if(e.result){if(!label(e.result.signature,20000))throw Error('Некорректный результат перехода.');validateClip(e.result.clip,defs,[rig]);}}
 for(const n of g.nodes)graphPath({...g,start:n.id});return g;
}

export function buildGraphClip(graph,rig,defs,{quick=false}={}){
 validateGraph(graph,rig,defs);const {nodes,edges}=graphPath(graph);if(edges.length<1)throw Error('Соедини хотя бы две позы.');
 const frames=[];let time=0,generated=0;
 edges.forEach((e,i)=>{
  const a=nodes[i].frame,b=nodes[i+1].frame,valid=!quick&&e.result?.signature===transitionSignature(graph,e),clip=valid?e.result.clip:{frames:[{...a,time:0},{...b,time:e.duration}]};if(valid)generated++;
  const count=Math.max(2,Math.ceil(e.duration*30));for(let k=0;k<count;k++){
   const u=k/count,t=valid||e.easing==='linear'?u:u*u*(3-2*u);const f=sampleClip(clip,t*clip.frames.at(-1).time);
   // Sparse generation can disagree sharply with the pinned boundary frames.
   // Keep the raw result intact; ease its rotations into each authored key.
   if(valid&&(u<.2||u>.8)){
    const key=u<.2?a:b,v=Math.min(u,1-u)/.2,weight=v*v*(3-2*v);
    for(const id of Object.keys(f.rotations))f.rotations[id]=new Quaternion(...key.rotations[id]).slerp(new Quaternion(...f.rotations[id]),weight).normalize().toArray();
   }
   frames.push({...f,time:time+u*e.duration,...(a.hands||b.hands?{hands:blendHands(a.hands,b.hands,t)}:{})});
  }time+=e.duration;
 });frames.push({...structuredClone(nodes.at(-1).frame),time});
 return validateClip({format:'pose-lab-motion',version:1,rig,units:'metres',upAxis:'Y',name:`Схема поз · ${generated?`UniMate ${generated}/${edges.length}`:'плавный просмотр'}`,frames},defs,[rig]);
}
