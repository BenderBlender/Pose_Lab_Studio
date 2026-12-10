// «Тело»: proportions of the standard mannequin. A body is a type (man, woman,
// child with an age), an absolute height and a few multipliers around what is
// typical for that type. The rig keeps its 21 parts and joints; segment
// lengths, widths and masses change, and the visuals scale with them.
//
// Reference rig (rig.js): a man 190 cm tall, 7 heads, hip joints at 96 cm,
// neck base at 152 cm, skull base at 160 cm, shoulders at ±21 cm.
export const REF={height:1.90,headHeight:1.90/7,headAbove:.30,hip:.96,neck:1.52,skull:1.60,shoulder:[.21,1.49],pelvis:1.02};
export const BODY_TYPES={male:'Мужчина',female:'Женщина',child:'Ребёнок'};
export const SEXES={male:'Мальчик',female:'Девочка'};
// Multipliers around the typical body; 1 is «как обычно».
export const BODY_SLIDERS=[
 {key:'build',label:'Телосложение',min:.7,max:1.45,hint:['худое','плотное']},
 {key:'shoulders',label:'Плечи',min:.8,max:1.25,hint:['узкие','широкие']},
 {key:'hips',label:'Таз и бёдра',min:.8,max:1.25,hint:['узкие','широкие']},
 {key:'head',label:'Голова',min:.8,max:1.3,hint:['меньше','больше']},
 {key:'legs',label:'Ноги',min:.8,max:1.2,hint:['короче','длиннее']},
 {key:'arms',label:'Руки',min:.85,max:1.15,hint:['короче','длиннее']},
 {key:'neck',label:'Шея',min:.6,max:1.4,hint:['короче','длиннее']},
];
export const BUILDS={slim:{label:'Стройное',build:.85,shoulders:.97,hips:.97},average:{label:'Обычное',build:1,shoulders:1,hips:1},athletic:{label:'Спортивное',build:1.08,shoulders:1.1,hips:.98},heavy:{label:'Плотное',build:1.3,shoulders:1.05,hips:1.1}};
// Children by age: height (boy, girl, m), heads in height, then leg, arm,
// shoulder, hip, girth and neck factors against an adult man's proportions.
// After anthropometric growth charts, rounded; toddlers have big heads, short
// legs and necks and are a little chubby, school children are slim.
const AGES=[
 [1,.76,.74,4.0,.74,.84,.97,1.02,1.18,.6],
 [2,.88,.86,4.4,.79,.87,.96,1.0,1.14,.68],
 [3,.96,.95,4.7,.83,.89,.95,.98,1.08,.75],
 [4,1.03,1.02,5.0,.86,.91,.95,.97,1.03,.8],
 [5,1.10,1.09,5.2,.88,.92,.95,.96,1.0,.83],
 [6,1.16,1.15,5.4,.90,.93,.95,.96,.97,.85],
 [8,1.28,1.27,5.7,.93,.95,.95,.96,.94,.88],
 [10,1.39,1.38,6.0,.95,.96,.95,.96,.93,.92],
 [12,1.50,1.51,6.3,.97,.97,.96,.97,.93,.95],
 [14,1.63,1.60,6.6,.99,.98,.98,.99,.94,.97],
 [16,1.73,1.63,6.85,1,1,.99,1,.96,1],
 [17,1.76,1.64,6.95,1,1,1,1,.97,1],
];
const ADULT={male:{height:1.80,headUnits:7,legs:1,arms:1,shoulders:1,hips:1,build:1,neck:1},female:{height:1.66,headUnits:6.9,legs:1,arms:.96,shoulders:.89,hips:1.08,build:.88,neck:1}};
const lerp=(a,b,t)=>a+(b-a)*t;
export function typicalBody(type,sex='male',age=6){
 if(type!=='child')return {...ADULT[type==='female'?'female':'male']};
 const a=Math.max(1,Math.min(17,age));let i=0;while(i<AGES.length-2&&AGES[i+1][0]<=a)i++;
 const A=AGES[i],B=AGES[i+1],t=Math.max(0,Math.min(1,(a-A[0])/(B[0]-A[0]))),v=k=>lerp(A[k],B[k],t),girl=sex==='female';
 // Girls' shoulders and hips start to differ in puberty.
 const teen=Math.max(0,Math.min(1,(a-10)/6));
 return {height:v(girl?2:1),headUnits:v(3),legs:v(4),arms:v(5),shoulders:v(6)*(girl?1-.1*teen:1),hips:v(7)*(girl?1+.07*teen:1),build:v(8)*(girl?1-.1*teen:1),neck:v(9)};
}
export function defaultBody(type='male',{sex='male',age=6}={}){const t=typicalBody(type,sex,age);return {type,sex,age,height:+t.height.toFixed(3),build:1,shoulders:1,hips:1,head:1,legs:1,arms:1,neck:1};}
export function validateBody(body){
 if(body===undefined)return undefined;
 if(!body||typeof body!=='object'||!BODY_TYPES[body.type])throw new Error('Некорректный тип тела');
 const out={type:body.type,sex:body.sex==='female'?'female':'male',age:Number(body.age??6),height:Number(body.height)};
 if(!Number.isFinite(out.age)||out.age<1||out.age>17)throw new Error('Возраст ребёнка: 1–17 лет');
 if(!Number.isFinite(out.height)||out.height<.5||out.height>2.3)throw new Error('Рост: 50–230 см');
 for(const s of BODY_SLIDERS){const v=Number(body[s.key]??1);if(!Number.isFinite(v)||v<s.min-1e-9||v>s.max+1e-9)throw new Error(`${s.label}: ${Math.round(s.min*100)}–${Math.round(s.max*100)}%`);out[s.key]=v;}
 return out;
}
// Old scenes have a profile and three sliders instead of a body.
const LEGACY={adult:['male'],tall:['male'],stocky:['male',{build:1.25,shoulders:1.06}],woman:['female'],teen:['child',{},14],child:['child',{},6]};
export function bodyFromProfile(profile,{scale=1,width=1,head=1,height=null}={}){
 const [type,extra={},age=6]=LEGACY[profile]??LEGACY.adult;const body={...defaultBody(type,{age}),...extra};
 if(height)body.height=height;if(scale!==1)body.height=+(body.height*scale).toFixed(3);
 if(width!==1){body.shoulders=Math.max(.8,Math.min(1.25,body.shoulders*width));body.hips=Math.max(.8,Math.min(1.25,body.hips*width));body.build=Math.max(.7,Math.min(1.45,body.build*width));}
 if(head!==1)body.head=Math.max(.8,Math.min(1.3,head));
 return body;
}
// Final proportions: typical values for the type and age times the sliders.
export function bodyProportions(body){
 const b=validateBody(body),t=typicalBody(b.type,b.sex,b.age);
 return {height:b.height,headUnits:t.headUnits/b.head,legs:t.legs*b.legs,arms:t.arms*b.arms,shoulders:t.shoulders*b.shoulders,hips:t.hips*b.hips,build:t.build*b.build,neck:t.neck*b.neck};
}
const REGION=id=>id==='head'?'head':id==='neck'?'neck':/^(upperArm|forearm|hand)/.test(id)?'arm':/^(thigh|shin|foot|toes)/.test(id)?'leg':'torso';
// Rig parts for a body. Every joint anchor maps to the same point from the
// parent's and the child's side, so the skeleton stays connected.
export function humanParts(parts,body){
 const P=bodyProportions(body),kH=P.height/P.headUnits/REF.headHeight,rest=P.height-REF.headAbove*kH;
 const k=rest/(REF.hip*P.legs+(REF.neck-REF.hip)+(REF.skull-REF.neck)*P.neck),kL=k*P.legs,kN=k*P.neck,kA=k*P.arms;
 const girth=P.build,wide=Math.sqrt(P.build),hipY=REF.hip*kL,neckY=hipY+(REF.neck-REF.hip)*k,skullY=neckY+(REF.skull-REF.neck)*kN;
 const xs={pelvis:k*P.hips*wide,spine:k*(P.hips+P.shoulders)/2*wide,chest:k*P.shoulders*wide};xs.clavicle=xs.chest;
 const torso=(x,y,z,id)=>[x*(xs[id.replace(/[LR]$/,'')]??xs.chest),hipY+(y-REF.hip)*k,z*k*girth];
 const shoulder=s=>torso(s*REF.shoulder[0],REF.shoulder[1],0,'chest');
 const kF=k*Math.sqrt(P.legs);
 const map=(id,[x,y,z])=>{const r=REGION(id),s=x<0?-1:1;
  if(r==='torso')return torso(x,y,z,id);
  if(r==='neck')return [x*k,neckY+(y-REF.neck)*kN,z*k];
  if(r==='head')return [x*kH,skullY+(y-REF.skull)*kH,z*kH];
  if(r==='leg')return [x*xs.pelvis,y*kL,z*(/^(foot|toes)/.test(id)?kF:k*girth)];
  const S=shoulder(s);return [S[0]+(x-s*REF.shoulder[0])*kA,S[1]+(y-REF.shoulder[1])*kA,z*kA];
 };
 const hand=kA*Math.pow(P.build,.25),foot=k*wide;
 const out=parts.map(src=>{
  const d=structuredClone(src),id=d.id,r=REGION(id),base=id.replace(/[LR]$/,'');
  d.p=map(id,src.p);if(src.anchor)d.anchor=map(id,src.anchor);
  let vs,joint;
  if(r==='torso'&&base==='clavicle'){vs=[xs.clavicle,k*wide,k*wide];d.size=[src.size[0]*k*wide,src.size[1]*xs.clavicle,src.size[2]*k*wide];joint=k*wide;}
  else{
   vs=r==='head'?[kH,kH,kH]:r==='neck'?[k*wide,kN,k*wide]:r==='torso'?[xs[base],k,k*girth]
    :base==='hand'?[hand,hand,hand]:r==='arm'?[k*girth,kA,k*girth]:/^(foot|toes)$/.test(base)?[foot,kL,kF]:[k*girth,kL,k*girth];
   d.size=src.size.map((v,i)=>v*vs[i]);joint=base==='hand'?hand:/^(foot|toes)$/.test(base)?foot:r==='head'?kH:k*(r==='neck'?wide:girth);
  }
  d.visualScale=vs;d.jointScale=[joint,joint,joint];d.mass=+(src.mass*vs[0]*vs[1]*vs[2]).toFixed(4);
  return d;
 });
 return {parts:out,rootScale:out.find(d=>d.id==='pelvis').p[1]/REF.pelvis};
}
export function ageLabel(age){const a=Math.round(age),n=a%100,last=a%10;return `${a} ${n>=11&&n<=14?'лет':last===1?'год':last>=2&&last<=4?'года':'лет'}`;}
