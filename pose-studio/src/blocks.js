import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {ConvexGeometry} from 'three/addons/geometries/ConvexGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Block assets: simple primitives built in code, sized in metres against a
// 1.78 m adult. Origin is on the floor under the block's centre, +Z is its
// front. Every part has an exact primitive collider (no triangle soup), and
// the block can be resized along each axis independently.
const box=(w,h,d,x=0,y=0,z=0,o={})=>({type:'box',size:[w,h,d],position:[x,y,z],...o});
const cyl=(r,h,x=0,y=0,z=0,o={})=>({type:'cylinder',radius:r,height:h,position:[x,y,z],...o});
const ball=(r,x=0,y=0,z=0,o={})=>({type:'sphere',radius:r,position:[x,y,z],...o});
const cone=(r,h,x=0,y=0,z=0,o={})=>({type:'cone',radius:r,height:h,position:[x,y,z],...o});
const hull=(points,o={})=>({type:'hull',points,...o});
const WALNUT='#584039',BRASS='#b99455',VELVET='#793a47',GLASS='#729da8',DARK_STONE='#73707a';
const WOOD='#b5a17e',STONE='#9aa59b',DARK='#4f5852',METAL='#8f99a3',GREEN='#7f9f6b',CLOTH='#a58e86',RED='#b56a5a',BLUE='#6f8fb0';
function wallWithOpening(w,h,d,ow,oh,sill){const side=(w-ow)/2,parts=[box(side,h,d,-(ow/2+side/2),h/2,0),box(side,h,d,ow/2+side/2,h/2,0),box(ow,h-sill-oh,d,0,sill+oh+(h-sill-oh)/2,0)];if(sill>0)parts.push(box(ow,sill,d,0,sill/2,0));return parts;}
export const BLOCKS={
 cube:{name:'Куб',category:'Базовые',size:[.5,.5,.5],color:STONE,parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 brick:{name:'Брус',category:'Базовые',size:[1,.5,.5],color:STONE,parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 slab:{name:'Плита',category:'Базовые',size:[1,.1,1],color:STONE,parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 cylinder:{name:'Цилиндр',category:'Базовые',size:[.5,1,.5],color:STONE,parts:([w,h,d])=>[cyl(1,h,0,h/2,0,{scale:[w/2,1,d/2]})]},
 sphere:{name:'Шар',category:'Базовые',size:[.5,.5,.5],color:STONE,parts:([w,h,d])=>[ball(1,0,h/2,0,{scale:[w/2,h/2,d/2]})]},
 cone:{name:'Конус',category:'Базовые',size:[.5,.8,.5],color:STONE,parts:([w,h,d])=>[cone(1,h,0,h/2,0,{scale:[w/2,1,d/2]})]},
 wedge:{name:'Клин · пандус',category:'Базовые',size:[1,.5,1],color:STONE,parts:([w,h,d])=>[hull([[-w/2,0,-d/2],[w/2,0,-d/2],[-w/2,0,d/2],[w/2,0,d/2],[-w/2,h,-d/2],[w/2,h,-d/2]])]},
 pyramid:{name:'Пирамида',category:'Базовые',size:[.8,.6,.8],color:STONE,parts:([w,h,d])=>[hull([[-w/2,0,-d/2],[w/2,0,-d/2],[-w/2,0,d/2],[w/2,0,d/2],[0,h,0]])]},
 tube:{name:'Арка',category:'Базовые',size:[1.2,1.2,.4],color:STONE,parts:([w,h,d])=>{const t=Math.min(w,h)*.18;return [box(t,h,d,-(w-t)/2,h/2,0),box(t,h,d,(w-t)/2,h/2,0),box(w,t,d,0,h-t/2,0)];}},
 wall:{name:'Стена',category:'Архитектура',size:[3,2.7,.15],color:'#c9c7bd',parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 wallDoor:{name:'Стена с дверью',category:'Архитектура',size:[3,2.7,.15],color:'#c9c7bd',parts:([w,h,d])=>wallWithOpening(w,h,d,Math.min(.9,w*.8),Math.min(2.1,h*.85),0)},
 wallWindow:{name:'Стена с окном',category:'Архитектура',size:[3,2.7,.15],color:'#c9c7bd',parts:([w,h,d])=>wallWithOpening(w,h,d,Math.min(1.2,w*.7),Math.min(1.2,h*.45),Math.min(.9,h*.33))},
 floor:{name:'Пол · площадка',category:'Архитектура',size:[4,.2,4],color:'#a9a99f',parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 podium:{name:'Подиум',category:'Архитектура',size:[2,.4,2],color:'#a9a99f',parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 stairs:{name:'Лестница · 5 ступеней',category:'Архитектура',size:[1,.85,1.4],color:'#b8b3a6',parts:([w,h,d])=>Array.from({length:5},(_,i)=>box(w,h*(i+1)/5,d/5,0,h*(i+1)/10,d/2-d/10-i*d/5))},
 column:{name:'Колонна',category:'Архитектура',size:[.35,2.7,.35],color:'#c9c7bd',parts:([w,h,d])=>[box(w,h*.05,d,0,h*.025,0),cyl(1,h*.9,0,h/2,0,{scale:[w*.4,1,d*.4]}),box(w,h*.05,d,0,h*.975,0)]},
 doorFrame:{name:'Дверной проём',category:'Архитектура',size:[1.1,2.2,.2],color:WOOD,parts:([w,h,d])=>{const t=.08;return [box(t,h,d,-(w-t)/2,h/2,0),box(t,h,d,(w-t)/2,h/2,0),box(w,t,d,0,h-t/2,0)];}},
 fence:{name:'Ограждение · перила',category:'Архитектура',size:[2,1,.06],color:WOOD,parts:([w,h,d])=>[box(.06,h,.06,-w/2+.03,h/2,0),box(.06,h,.06,w/2-.03,h/2,0),box(.06,h,.06,0,h/2,0),box(w,.06,d,0,h-.03,0),box(w,.05,d,0,h*.45,0)]},
 table:{name:'Стол',category:'Мебель',size:[1.4,.75,.8],color:WOOD,parts:([w,h,d])=>{const t=.04,l=.06;return [box(w,t,d,0,h-t/2,0),...[[-1,-1],[1,-1],[-1,1],[1,1]].map(([x,z])=>box(l,h-t,l,x*(w/2-l),(h-t)/2,z*(d/2-l)))];}},
 chair:{name:'Стул',category:'Мебель',size:[.46,.92,.48],color:WOOD,parts:([w,h,d])=>{const seat=h*.5,l=.04,t=.04;return [box(w,t,d,0,seat-t/2,0),...[[-1,1],[1,1]].map(([x,z])=>box(l,seat-t,l,x*(w/2-l/2),(seat-t)/2,z*(d/2-l/2))),...[-1,1].map(x=>box(l,h,l,x*(w/2-l/2),h/2,-(d/2-l/2))),box(w,h*.28,t,0,h*.82,-(d/2-t/2))];}},
 stool:{name:'Табурет',category:'Мебель',size:[.35,.45,.35],color:WOOD,parts:([w,h,d])=>[cyl(1,.04,0,h-.02,0,{scale:[w/2,1,d/2]}),...[[-1,-1],[1,-1],[-1,1],[1,1]].map(([x,z])=>box(.035,h-.04,.035,x*w*.32,(h-.04)/2,z*d*.32))]},
 bench:{name:'Скамья',category:'Мебель',size:[1.5,.45,.4],color:WOOD,parts:([w,h,d])=>[box(w,.05,d,0,h-.025,0),box(.06,h-.05,d*.9,-w/2+.12,(h-.05)/2,0),box(.06,h-.05,d*.9,w/2-.12,(h-.05)/2,0)]},
 bed:{name:'Кровать',category:'Мебель',size:[1.4,.9,2.05],color:CLOTH,parts:([w,h,d])=>[box(w,h*.3,d,0,h*.15,0,{color:WOOD}),box(w*.96,h*.27,d*.95,0,h*.435,.01),box(w,h,.06,0,h/2,-d/2+.03,{color:WOOD}),box(w*.5,h*.12,.35,0,h*.63,-d/2+.3,{color:'#d8d3c8'})]},
 sofa:{name:'Диван',category:'Мебель',size:[2,.85,.9],color:CLOTH,parts:([w,h,d])=>[box(w,h*.5,d,0,h*.25,0),box(w,h*.5,d*.22,0,h*.75,-d/2+d*.11),box(w*.1,h*.25,d,-w/2+w*.05,h*.62,0),box(w*.1,h*.25,d,w/2-w*.05,h*.62,0)]},
 armchair:{name:'Кресло с высокой спинкой',category:'Мебель',size:[.8,1.22,.78],color:VELVET,parts:([w,h,d])=>[
  ...[-1,1].flatMap(x=>[-1,1].map(z=>box(w*.10,h*.31,d*.12,x*w*.4,h*.155,z*d*.39,{color:WALNUT}))),
  box(w,h*.15,d,0,h*.385,0),box(w*.84,h*.6,d*.16,0,h*.7,-d*.42),
  ...[-1,1].map(s=>box(w*.14,h*.17,d*.76,s*w*.43,h*.55,d*.03,{color:WALNUT}))
 ]},
 fireplace:{name:'Камин с топкой',category:'Архитектура',size:[2,1.75,.65],color:DARK_STONE,parts:([w,h,d])=>[
  box(w,h*.1,d,0,h*.05,0),box(w*.86,h*.72,d*.12,0,h*.46,-d*.44,{color:'#483f48'}),
  ...[-1,1].map(s=>box(w*.18,h*.8,d*.86,s*w*.37,h*.5,-d*.02)),
  box(w*.94,h*.25,d*.88,0,h*.795,-d*.025),
  box(w,h*.08,d,0,h*.96,0,{color:'#918983'}),
  box(w*.42,h*.075,d*.54,0,h*.146,d*.11,{color:'#432e38'})
 ]},
 rug:{name:'Ковёр',category:'Мебель',size:[2.4,.025,1.7],color:VELVET,parts:([w,h,d])=>[
  box(w,h*.75,d,0,h*.375,0,{color:'#a28463'}),box(w*.9,h*.25,d*.88,0,h*.875,0)
 ]},
 chest:{name:'Сундук с округлой крышкой',category:'Реквизит',size:[.95,.64,.58],color:WALNUT,parts:([w,h,d])=>[
  box(w,h*.75,d,0,h*.375,0),
  cyl(.5,w,0,h*.75,0,{scale:[h*.5,1,d],rotation:[0,0,90]}),
  ...[-1,1].map(s=>box(w*.08,h*.76,d*.035,s*w*.31,h*.39,d*.48,{color:BRASS})),
  box(w*.13,h*.15,d*.04,0,h*.67,d*.48,{color:BRASS})
 ]},
 candelabrum:{name:'Канделябр',category:'Реквизит',size:[.36,.46,.24],color:BRASS,parts:([w,h,d])=>[
  cyl(1,h*.09,0,h*.045,0,{scale:[w*.21,1,d*.5]}),cyl(1,h*.81,0,h*.405,0,{scale:[w*.043,1,d*.075]}),
  box(w*.9,h*.045,d*.11,0,h*.68,0),
  ...[-1,0,1].map(i=>cyl(1,h*.26,i*w*.43,h*(i?.8:.87),0,{scale:[w*.07,1,d*.12],color:'#ebd3a3'}))
 ]},
 armillary:{name:'Армиллярная сфера',category:'Реквизит',size:[.34,.43,.29],color:BRASS,parts:([w,h,d])=>[
  cyl(1,h*.10,0,h*.05,0,{scale:[w*.32,1,d*.5]}),cyl(1,h*.42,0,h*.21,0,{scale:[w*.07,1,d*.09]}),
  ball(1,0,h*.70,0,{scale:[w*.11,h*.09,d*.14],color:'#9b7461'}),
  ...Array.from({length:12},(_,i)=>{
   const a=i*Math.PI/6,x=w*.47*Math.cos(a),y=h*.295*Math.sin(a);
   const angle=Math.atan2(h*.295*Math.cos(a),-w*.47*Math.sin(a))*180/Math.PI;
   return box(Math.hypot(w,h)*.16,w*.05,d*.09,x,h*.69+y,0,{rotation:[0,0,angle]});
  })
 ]},
 inkwell:{name:'Чернильница с пером',category:'Реквизит',size:[.19,.34,.16],color:WALNUT,parts:([w,h,d])=>[
  box(w,h*.105,d,0,h*.0525,0),box(w*.56,h*.15,d*.64,-w*.09,h*.18,0,{color:'#43536e'}),
  box(w*.035,h*.54,d*.035,w*.10,h*.51,0,{rotation:[0,0,-17],color:'#e9d8b1'}),
  ball(1,w*.33,h*.76,0,{scale:[w*.125,h*.24,d*.045],rotation:[0,0,-17],color:'#ded0b7'})
 ]},
 goblet:{name:'Бокал на ножке',category:'Реквизит',size:[.085,.18,.085],color:GLASS,parts:([w,h,d])=>[
  cyl(1,h*.085,0,h*.0425,0,{scale:[w*.39,1,d*.39]}),
  cyl(1,h*.60,0,h*.344,0,{scale:[w*.11,1,d*.11]}),
  ball(1,0,h*.75,0,{scale:[w*.5,h*.25,d*.5]})
 ]},
 mantelClock:{name:'Каминные часы',category:'Реквизит',size:[.44,.38,.19],color:WALNUT,parts:([w,h,d])=>[
  box(w,h*.22,d,0,h*.11,0,{color:BRASS}),box(w*.66,h*.65,d*.88,0,h*.55,-d*.035),
  cyl(1,d*.1,0,h*.64,d*.45,{scale:[w*.255,1,h*.25],rotation:[90,0,0],color:'#d9bea0'}),
  box(w*.022,h*.16,d*.025,0,h*.693,d*.483,{color:WALNUT}),
  ball(1,0,h*.94,0,{scale:[w*.06,h*.06,d*.13],color:BRASS})
 ]},
 ovalMirror:{name:'Овальное зеркало',category:'Реквизит',size:[.58,.83,.075],color:BRASS,parts:([w,h,d])=>[
  cyl(1,d*.8,0,h*.5,-d*.1,{scale:[w*.5,1,h*.5],rotation:[90,0,0]}),
  cyl(1,d*.2,0,h*.5,d*.4,{scale:[w*.42,1,h*.434],rotation:[90,0,0],color:'#a9b7b6'})
 ]},
 book:{name:'Раскрытая книга',category:'Реквизит',size:[.38,.07,.25],color:WALNUT,parts:([w,h,d])=>[
  box(w,h*.3,d,0,h*.15,0),
  ...[-1,1].map(s=>box(w*.46,h*.65,d*.92,s*w*.235,h*.675,0,{color:'#dfceaa'}))
 ]},
 decanter:{name:'Графин',category:'Реквизит',size:[.16,.3,.16],color:'#9b6879',parts:([w,h,d])=>[
  ball(1,0,h*.315,0,{scale:[w*.5,h*.315,d*.5]}),
  cyl(1,h*.37,0,h*.757,0,{scale:[w*.14,1,d*.14],color:GLASS}),
  ball(1,0,h*.94,0,{scale:[w*.19,h*.06,d*.19],color:GLASS})
 ]},
 wardrobe:{name:'Шкаф',category:'Мебель',size:[1,2,.6],color:WOOD,parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 shelf:{name:'Стеллаж',category:'Мебель',size:[1,1.8,.35],color:WOOD,parts:([w,h,d])=>[box(.03,h,d,-w/2+.015,h/2,0),box(.03,h,d,w/2-.015,h/2,0),...Array.from({length:5},(_,i)=>box(w,.03,d,0,.015+i*(h-.03)/4,0))]},
 crate:{name:'Ящик',category:'Реквизит',size:[.6,.6,.6],color:WOOD,parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 barrel:{name:'Бочка',category:'Реквизит',size:[.6,.9,.6],color:WOOD,parts:([w,h,d])=>[cyl(1,h,0,h/2,0,{scale:[w/2,1,d/2]})]},
 ball:{name:'Мяч',category:'Реквизит',size:[.22,.22,.22],color:RED,parts:([w,h,d])=>[ball(1,0,h/2,0,{scale:[w/2,h/2,d/2]})]},
 box:{name:'Коробка',category:'Реквизит',size:[.4,.3,.3],color:'#c7ad85',parts:([w,h,d])=>[box(w,h,d,0,h/2,0)]},
 pole:{name:'Шест · палка',category:'Реквизит',size:[.04,1.8,.04],color:WOOD,parts:([w,h,d])=>[cyl(1,h,0,h/2,0,{scale:[w/2,1,d/2]})]},
 sword:{name:'Меч',category:'Реквизит',size:[.2,1,.04],color:METAL,parts:([w,h,d])=>[box(.035,h*.2,.035,0,h*.1,0,{color:DARK}),box(w,.03,d*1.2,0,h*.21,0,{color:DARK}),box(w*.25,h*.76,d*.4,0,h*.6,0),hull([[-w*.125,h*.98,-d*.2],[w*.125,h*.98,-d*.2],[-w*.125,h*.98,d*.2],[w*.125,h*.98,d*.2],[0,h,0]])]},
 shield:{name:'Щит',category:'Реквизит',size:[.6,.6,.06],color:BLUE,parts:([w,h,d])=>[cyl(1,d,0,h/2,0,{scale:[w/2,1,h/2],rotation:[90,0,0]})]},
 car:{name:'Машина · блоки',category:'Улица',size:[1.8,1.45,4.2],color:BLUE,parts:([w,h,d])=>{const r=h*.24,y=r;return [box(w,h*.42,d,0,r*.9+h*.21,0),box(w*.86,h*.36,d*.5,0,r*.9+h*.42+h*.18,-d*.05,{color:'#9fb7c9'}),...[[-1,-1],[1,-1],[-1,1],[1,1]].map(([x,z])=>cyl(r,w*.14,x*(w/2-w*.07),y,z*d*.32,{rotation:[0,0,90],color:DARK}))];}},
 lamp:{name:'Фонарный столб',category:'Улица',size:[.3,3.5,.3],color:DARK,parts:([w,h,d])=>[box(w,.1,d,0,.05,0),cyl(1,h-.3,0,(h-.3)/2+.1,0,{scale:[.06,1,.06]}),box(w,.25,d,0,h-.125,0,{color:'#e8e2c8'})]},
 tree:{name:'Дерево · блоки',category:'Улица',size:[2,4,2],color:GREEN,parts:([w,h,d])=>[cyl(1,h*.45,0,h*.225,0,{scale:[w*.08,1,d*.08],color:'#8a6d4f'}),ball(1,0,h*.68,0,{scale:[w/2,h*.32,d/2]})]},
 bush:{name:'Куст',category:'Улица',size:[1,.8,1],color:GREEN,parts:([w,h,d])=>[ball(1,0,h/2,0,{scale:[w/2,h/2,d/2]})]},
 rock:{name:'Камень',category:'Улица',size:[.9,.6,.8],color:'#8d948c',parts:([w,h,d])=>[hull([[-.5,0,-.3],[.45,0,-.45],[.5,0,.35],[-.35,0,.5],[-.42,.55,-.1],[.2,.6,-.32],[.38,.45,.3],[-.12,1,.08],[.05,.8,.42],[-.3,.42,.38]].map(([x,y,z])=>[x*w,y*h,(z-.025)*d/.95]))]},
};
export const BLOCK_PACK={id:'blocks',name:'Блоки',license:'Свои',source:'POSE / LAB',edition:'Встроенные',count:Object.keys(BLOCKS).length};
export function blockCatalog(){return Object.entries(BLOCKS).map(([id,b])=>({id:'block:'+id,pack:'blocks',kind:'block',name:b.name,category:b.category,dimensions:[...b.size],defaultHeight:b.size[1],defaultSize:[...b.size]}));}
export const isBlock=id=>typeof id==='string'&&id.startsWith('block:')&&Object.hasOwn(BLOCKS,id.slice(6));
export const blockType=(id,asset)=>isBlock(id)?id.slice(6):asset?.kind==='block'&&Object.hasOwn(BLOCKS,asset.block)?asset.block:null;
export function blockSeat(type,[,height,depth]){
 const seats={chair:[height*.5,0],armchair:[height*.46,depth*.06],sofa:[height*.5,depth*.05],bench:[height,0],stool:[height,0]};
 const seat=seats[type];
 return seat?{seat:[0,seat[0],seat[1]],forward:[0,0,1]}:{};
}
export const validBlockSize=s=>Array.isArray(s)&&s.length===3&&s.every(v=>Number.isFinite(v)&&v>=.005&&v<=40);

const rad=Math.PI/180;
function partTransform(p){const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rotation??[0,0,0]).map(v=>v*rad)));return {q,position:new THREE.Vector3(...(p.position??[0,0,0]))};}
function partGeometry(p){
 let g;
 if(p.type==='box')g=new THREE.BoxGeometry(...p.size);
 else if(p.type==='cylinder')g=new THREE.CylinderGeometry(p.radius,p.radius,p.height,28);
 else if(p.type==='sphere')g=new THREE.SphereGeometry(p.radius,28,18);
 else if(p.type==='cone')g=new THREE.ConeGeometry(p.radius,p.height,28);
 else g=new ConvexGeometry(p.points.map(v=>new THREE.Vector3(...v)));
 if(p.scale)g.scale(...p.scale);
 const {q,position}=partTransform(p);g.applyQuaternion(q);if(p.type!=='hull')g.translate(...position.toArray());
 return g;
}
// One mesh per colour keeps draw calls low.
export const validBlockColor=color=>typeof color==='string'&&/^#[a-f0-9]{6}$/i.test(color);
export function buildBlockMesh(id,size,tint){
 const block=BLOCKS[id],parts=block.parts(size),groups=new Map(),root=new THREE.Group();
 for(const p of parts){const color=p.color??tint??block.color;if(!groups.has(color))groups.set(color,[]);let g=partGeometry(p);if(g.index){const flat=g.toNonIndexed();g.dispose();g=flat;}g.deleteAttribute('uv');groups.get(color).push(g);}
 for(const [color,list]of groups){const geometry=mergeGeometries(list);list.forEach(g=>g.dispose());const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color,roughness:.82,metalness:0,flatShading:false}));mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);}
 return root;
}
// Exact compound collider in the block's own frame (the prop body sits on its origin).
export function blockColliders(id,size){
 return BLOCKS[id].parts(size).map(p=>{
  const {q,position}=partTransform(p),s=p.scale??[1,1,1];let desc;
  if(p.type==='box')desc=RAPIER.ColliderDesc.cuboid(...p.size.map((v,i)=>Math.max(.002,v*s[i]/2)));
  else if(p.type==='cylinder'&&Math.abs(s[0]-s[2])<1e-6)desc=RAPIER.ColliderDesc.cylinder(p.height*s[1]/2,p.radius*s[0]);
  else if(p.type==='cone'&&Math.abs(s[0]-s[2])<1e-6)desc=RAPIER.ColliderDesc.cone(p.height*s[1]/2,p.radius*s[0]);
  else if(p.type==='sphere'&&Math.abs(s[0]-s[1])<1e-6&&Math.abs(s[1]-s[2])<1e-6)desc=RAPIER.ColliderDesc.ball(p.radius*s[0]);
  else{const g=partGeometry({...p,rotation:[0,0,0],position:p.type==='hull'?undefined:[0,0,0]}),pos=g.attributes.position;desc=RAPIER.ColliderDesc.convexHull(new Float32Array(pos.array));g.dispose();if(p.type==='hull')return desc;}
  return desc.setTranslation(...position.toArray()).setRotation(q);
 }).filter(Boolean);
}
