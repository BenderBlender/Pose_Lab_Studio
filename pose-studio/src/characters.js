import {PARTS,RIG_SCHEMA,PRESETS} from './rig.js';
import {buildRagdollDefinition,normalizeRagdollSpec,validateRagdollSpec,templateSpec} from './ragdoll-builder.js';
import {validateBody,humanParts} from './body-model.js';
export const CHARACTER_PROFILES={adult:{name:'Взрослый',height:1,width:1,head:1},child:{name:'Ребёнок',height:.62,width:.72,head:1.3},teen:{name:'Подросток',height:.84,width:.84,head:1.1},woman:{name:'Девушка',height:.94,width:.91,head:1},tall:{name:'Высокий',height:1.12,width:.95,head:.95},stocky:{name:'Крепкий',height:1,width:1.22,head:1},octopus:{name:'Спрут',height:1,width:1,head:1},spider:{name:'Паук',height:1,width:1,head:1},custom:{name:'Свой рагдолл',height:1,width:1,head:1}};
// Per-part tweaks made in the scene («Форма» and «Пределы» modes). They sit on
// top of any profile or constructor ragdoll and travel with the saved scene.
const ID=/^[A-Za-z][A-Za-z0-9_]{0,31}$/,vec=(v,n,max)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=max);
export function validateShapes(shapes){
 if(shapes===undefined)return undefined;if(!shapes||typeof shapes!=='object'||Array.isArray(shapes))throw new Error('Некорректные формы частей');
 const out={};for(const [id,s]of Object.entries(shapes)){if(!ID.test(id)||!s||typeof s!=='object')throw new Error('Некорректная форма части '+id);const entry={};
  if(s.scale!==undefined){if(!vec(s.scale,3,4)||s.scale.some(v=>v<.25))throw new Error('Масштаб формы: 0,25–4');if(s.scale.some(v=>Math.abs(v-1)>1e-6))entry.scale=s.scale.map(Number);}
  if(s.offset!==undefined){if(!vec(s.offset,3,.5))throw new Error('Сдвиг формы: до 0,5 м');if(s.offset.some(v=>Math.abs(v)>1e-6))entry.offset=s.offset.map(Number);}
  if(Object.keys(entry).length)out[id]=entry;}
 return Object.keys(out).length?out:undefined;
}
const range=([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&a>=-180&&b<=180&&a<=b;
export function validateLimits(limits){
 if(limits===undefined)return undefined;if(!limits||typeof limits!=='object'||Array.isArray(limits))throw new Error('Некорректные пределы суставов');
 const out={};for(const [id,l]of Object.entries(limits)){if(!ID.test(id)||!l||typeof l!=='object')throw new Error('Некорректный предел сустава '+id);const entry={};
  if(l.bounds!==undefined){if(!Array.isArray(l.bounds)||l.bounds.length!==3||!l.bounds.every(r=>Array.isArray(r)&&r.length===2&&range(r)))throw new Error('Пределы по осям: −180…180°, минимум не больше максимума');entry.bounds=l.bounds.map(r=>r.map(Number));}
  if(l.hinge!==undefined){if(!Array.isArray(l.hinge)||l.hinge.length!==2||!range(l.hinge))throw new Error('Пределы шарнира: −180…180°');entry.hinge=l.hinge.map(Number);}
  if(l.angle!==undefined){if(!Number.isFinite(l.angle)||l.angle<0||l.angle>180)throw new Error('Угол конуса: 0…180°');entry.angle=Number(l.angle);}
  if(Object.keys(entry).length)out[id]=entry;}
 return Object.keys(out).length?out:undefined;
}
export function characterConfig(profile='adult',options={}){if(!CHARACTER_PROFILES[profile])throw new Error('Неизвестный персонаж');const c={profile,scale:1,width:1,head:1,...options};for(const key of ['scale','width','head'])if(!Number.isFinite(c[key])||c[key]<.5||c[key]>1.6)throw new Error('Некорректные пропорции');if(profile==='custom')c.ragdoll=validateRagdollSpec(normalizeRagdollSpec(c.ragdoll??templateSpec('goblin')));else delete c.ragdoll;
 // «Тело» applies to human figures only; creatures keep the size sliders.
 if(c.body!==undefined&&!['octopus','spider','custom'].includes(profile))c.body=validateBody(c.body);else delete c.body;
 const shapes=validateShapes(c.shapes),limits=validateLimits(c.limits);
 if(shapes&&c.ragdoll?.nodes.some(n=>n.empty&&shapes[n.id]))throw new Error('У пустой кости нет формы столкновения');
 if(shapes)c.shapes=shapes;else delete c.shapes;if(limits)c.limits=limits;else delete c.limits;return c;}
// Unknown part ids are skipped: a tweak made for one template is harmless on another.
export function applyOverrides(parts,c){
 for(const d of parts){
  const s=c.shapes?.[d.id];if(s){if(s.scale){d.size=d.size.map((v,i)=>v*s.scale[i]);d.shapeScale=[...s.scale];}if(s.offset)d.colliderOffset=[...s.offset];}
  const l=c.limits?.[d.id];if(l&&d.parent){if(l.hinge&&d.hinge)d.hinge=[...l.hinge];if(l.bounds&&d.bounds)d.bounds=l.bounds.map(r=>[...r]);if(l.angle!==undefined&&d.angularLimit!==undefined)d.angularLimit=l.angle;}
 }
 return parts;
}
export function characterDefinition(config){const c=characterConfig(config.profile,config),def=baseDefinition(c);applyOverrides(def.parts,c);return def;}
function baseDefinition(c){const p=CHARACTER_PROFILES[c.profile],creature=['octopus','spider'].includes(c.profile),sy=p.height*c.scale,sx=p.width*c.width*c.scale;
 if(c.profile==='custom')return buildRagdollDefinition(c.ragdoll,{scale:c.scale,width:c.width});
 if(!creature&&c.body){const {parts,rootScale}=humanParts(PARTS,c.body);return {parts,id:RIG_SCHEMA.id,creature:false,presets:PRESETS,rootScale};}
 if(!creature){const parts=PARTS.map(d=>{const head=d.id==='head'?p.head*c.head:1,region=c.profile==='woman'?(d.id==='pelvis'?1.08:/Arm|forearm|hand|chest|clavicle/.test(d.id)?.94:1):1;return {...structuredClone(d),p:[d.p[0]*sx*region,d.p[1]*sy,d.p[2]*sy],anchor:d.anchor?[d.anchor[0]*sx*region,d.anchor[1]*sy,d.anchor[2]*sy]:undefined,size:[d.size[0]*sx*head*region,d.size[1]*sy*head,d.size[2]*sy*head],mass:d.mass*sy**3,visualScale:[sx*head*region,sy*head,sy*head]};});return {parts,id:RIG_SCHEMA.id,creature:false,presets:PRESETS,rootScale:sy};}
 const oct=c.profile==='octopus',rootY=oct?.65:.5,parts=[{id:'pelvis',label:oct?'Мантия':'Тело',p:[0,rootY,0],size:[.23*c.head,.22*c.head,oct?.22*c.head:.31*c.head],mass:5,shape:'creatureBody',species:c.profile}];
 for(let i=0;i<8;i++){
  const angle=i*Math.PI/4+(oct?0:Math.PI/8),v=[Math.cos(angle),Math.sin(angle)],count=oct?5:3;
  let a=[v[0]*.17,rootY-.06,v[1]*.17],parent='pelvis';
  for(let j=0;j<count;j++){
   const radius=.17+(j+1)*(oct?.14:.22),y=oct?Math.max(.045,rootY-.10-(j+1)*.105):[rootY+.13,.18,.035][j];const b=[v[0]*radius,y,v[1]*radius],id=`limb${i+1}_${j+1}`,direction=b.map((x,k)=>x-a[k]),length=Math.hypot(...direction),r=oct?.062-j*.009:.025-j*.005;
   parts.push({id,label:`${oct?'Щупальце':'Лапа'} ${i+1} · ${j+1}`,parent,p:a.map((x,k)=>(x+b[k])/2),anchor:[...a],size:[r,length/2,r],mass:oct?.3:.15,shape:'limb',creature:true,visualDirection:direction,angularLimit:100});a=b;parent=id;
  }
 }
 for(const d of parts){d.p=d.p.map((v,i)=>v*(i===0?sx:sy));if(d.anchor)d.anchor=d.anchor.map((v,i)=>v*(i===0?sx:sy));d.size=d.size.map((v,i)=>v*(i===0?sx:sy));if(d.visualDirection)d.visualDirection=d.visualDirection.map((v,i)=>v*(i===0?sx:sy));d.mass*=sy**3;}
 return {parts,id:`pose-lab-${c.profile}-v1`,creature:true,rootScale:sy,presets:{neutral:{name:'Исходная',root:[0,rootY*sy,0],rot:{}}}};
}
