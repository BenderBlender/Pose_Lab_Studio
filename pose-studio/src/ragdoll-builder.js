import {Quaternion,Vector3} from 'three';
import {validateSkinSettings} from './ragdoll-skin.js';
import {validateSculpt} from './sculpt.js';

// ZSphere-style ragdoll description. Spheres (nodes) are joints; the link from
// a node's parent to the node is one rigid segment. «Опорная точка» nodes
// (body:false) only move the start of their child links, e.g. hips, shoulders
// and ear bases. Metres, Y up, the character faces +Z; root id is «pelvis».
export const RAGDOLL_FORMAT='pose-lab-ragdoll';
export const SHAPES={capsule:'Капсула',box:'Блок',sphere:'Шар'};
export const JOINTS={ball:'Шаровой',hinge:'Шарнир (как колено)',stiff:'Почти жёсткий'};
const ID=/^[A-Za-z][A-Za-z0-9_]{0,31}$/;
export function node(id,parent,p,r,options={}){return {id,label:'',parent,p:p.map(v=>Math.round(v*1e4)/1e4),r,shape:'capsule',body:true,joint:'ball',limit:60,hingeAxis:'x',hingeMin:-90,hingeMax:90,sx:1,sz:1,color:'',...options};}
export function mirrorId(id){return id?.endsWith('L')?id.slice(0,-1)+'R':id?.endsWith('R')?id.slice(0,-1)+'L':null;}

export function newCreature(){
 return {format:RAGDOLL_FORMAT,version:1,name:'Новое существо',nodes:[node('pelvis',null,[0,.35,0],.09,{label:'Корпус',shape:'box',sx:1.3})]};
}

export function validateRagdollSpec(spec,{draft=false}={}){
 if(spec?.format!==RAGDOLL_FORMAT||spec.version!==1||!Array.isArray(spec.nodes)||spec.nodes.length<(draft?1:2)||spec.nodes.length>96)throw new Error('Некорректный рагдолл: нужно от 2 до 96 узлов');
 if(typeof spec.name!=='string'||spec.name.length>80)throw new Error('Некорректное имя рагдолла');
 const ids=new Set();let bodies=0;
 for(const n of spec.nodes){
  if(!ID.test(n.id)||ids.has(n.id))throw new Error('Некорректный или повторный ID узла: '+n.id);
  if(n.parent===null?n.id!=='pelvis':!ids.has(n.parent))throw new Error('Корень должен называться pelvis, родитель указывается раньше потомка: '+n.id);
  if(!Array.isArray(n.p)||n.p.length!==3||!n.p.every(v=>Number.isFinite(v)&&Math.abs(v)<=6))throw new Error('Положение узла вне сцены: '+n.id);
  if(!(n.r>=.004&&n.r<=.8)||!(n.sx>=.15&&n.sx<=4)||!(n.sz>=.15&&n.sz<=4))throw new Error('Некорректный размер узла: '+n.id);
  if(!SHAPES[n.shape]||!JOINTS[n.joint]||typeof n.body!=='boolean'||!['x','z'].includes(n.hingeAxis))throw new Error('Некорректная форма или сустав: '+n.id);
  if(!(n.limit>=0&&n.limit<=180)||!(n.hingeMin>=-180&&n.hingeMin<=n.hingeMax&&n.hingeMax<=180))throw new Error('Некорректные пределы сустава: '+n.id);
  if(typeof n.label!=='string'||n.label.length>60||typeof n.color!=='string'||n.color&&!/^#[0-9a-f]{6}$/i.test(n.color))throw new Error('Некорректная подпись или цвет: '+n.id);
  if(n.id==='pelvis'&&!n.body)throw new Error('Корень pelvis всегда звено');
  if(n.empty!==undefined&&(n.empty!==true||n.body||!n.parent))throw new Error('Некорректная пустая кость: '+n.id);
  if(n.emptyJoint!==undefined&&(n.emptyJoint!==true||!n.empty))throw new Error('Некорректный сустав пустой кости: '+n.id);
  if(n.orientation!==undefined&&(!Array.isArray(n.orientation)||n.orientation.length!==4||!n.orientation.every(Number.isFinite)||Math.abs(Math.hypot(...n.orientation)-1)>.001))throw new Error('Некорректный поворот: '+n.id);
  if(n.body||n.empty)bodies++;ids.add(n.id);
 }
 if(bodies>64)throw new Error('Не больше 64 звеньев в одном рагдолле');
 const skin=validateSkinSettings(spec.skin);if(skin)spec.skin=skin;else delete spec.skin;const sculpt=validateSculpt(spec.sculpt);if(sculpt)spec.sculpt=sculpt;else delete spec.sculpt;
 for(const n of spec.nodes)if(n.parent&&n.body){const a=spec.nodes.find(x=>x.id===n.parent);if(Math.hypot(...n.p.map((v,i)=>v-a.p[i]))<.01)throw new Error('Слишком короткое звено: '+n.id);}
 return spec;
}
// Fill defaults and order parents first, so hand-written or LLM specs validate.
export function normalizeRagdollSpec(input){
 const raw=Array.isArray(input?.nodes)?input.nodes:[],byId=new Map(),ordered=[],visit=(n,depth=0)=>{if(ordered.includes(n)||depth>80)return;const parent=n.parent&&byId.get(n.parent);if(parent)visit(parent,depth+1);ordered.push(n);};
 for(const n of raw)if(n&&typeof n.id==='string')byId.set(n.id,n);
 for(const n of byId.values())visit(n);
 const nodes=ordered.map(n=>{const d=node(n.id,n.parent||null,Array.isArray(n.p)?n.p.map(Number):[0,0,0],Number(n.r)||.05);for(const key of ['label','shape','joint','hingeAxis','color'])if(typeof n[key]==='string')d[key]=n[key];for(const key of ['limit','hingeMin','hingeMax','sx','sz'])if(Number.isFinite(Number(n[key]))&&n[key]!==''&&n[key]!==null)d[key]=Number(n[key]);if(typeof n.body==='boolean')d.body=n.body;if(n.empty!==undefined&&n.empty!==false)d.empty=n.empty;if(n.emptyJoint!==undefined)d.emptyJoint=n.emptyJoint;if(n.orientation!==undefined)d.orientation=structuredClone(n.orientation);if(d.id==='pelvis'){d.parent=null;d.body=true;}d.r=Math.max(.004,Math.min(.8,d.r));d.sx=Math.max(.15,Math.min(4,d.sx));d.sz=Math.max(.15,Math.min(4,d.sz));d.limit=Math.max(0,Math.min(180,d.limit));d.hingeMin=Math.max(-180,Math.min(180,d.hingeMin));d.hingeMax=Math.max(d.hingeMin,Math.min(180,d.hingeMax));if(!SHAPES[d.shape])d.shape='capsule';if(!JOINTS[d.joint])d.joint='ball';if(!['x','z'].includes(d.hingeAxis))d.hingeAxis='x';if(!/^#[0-9a-f]{6}$/i.test(d.color))d.color='';d.label=d.label.slice(0,60);return d;});
 return {format:RAGDOLL_FORMAT,version:1,name:String(input?.name??'Свой рагдолл').slice(0,80)||'Свой рагдолл',...(input?.skin&&typeof input.skin==='object'?{skin:{...input.skin}}:{}),...(Array.isArray(input?.sculpt)?{sculpt:input.sculpt.map(b=>({...b}))}:{}),nodes};
}
// Replies may come from an older manual prompt. Keep rest orientations and
// sculpt strokes belonging to nodes retained in the edited creature.
export function creatureFromReply(reply,current){
 if(Array.isArray(reply.nodes)&&!reply.nodes.length&&typeof reply.message==='string'&&reply.message.trim())throw new Error(reply.message);
 const nodes=(reply.nodes??[]).map(n=>{
  const old=current?.nodes.find(x=>x.id===n.id);
  const empty=n.empty??(n.body===false?old?.empty:undefined);
  return {...n,parent:n.parent||null,orientation:n.orientation??old?.orientation,empty,...(empty&&old?.emptyJoint?{emptyJoint:true}:{})};
 });
 const ids=new Set(nodes.map(n=>n.id));
 return validateRagdollSpec(normalizeRagdollSpec({name:reply.name,nodes,skin:current?.skin,sculpt:current?.sculpt?.filter(blob=>ids.has(blob.part))}));
}
function hash(text){let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36);}
export function ragdollRigId(spec){return 'pose-lab-custom-'+hash(spec.nodes.map(n=>`${n.id}<${n.parent??''}${n.empty?'~':n.body?'':'*'}`).sort().join(','));}
const volume=(shape,a,b,c)=>shape==='box'?8*a*b*c:shape==='sphere'?4/3*Math.PI*a**3:Math.PI*a*a*Math.max(0,2*b-2*a)+4/3*Math.PI*a**3;

function applyJointSettings(def,n){
 if(n.joint==='hinge'){
  const axis=n.hingeAxis==='z'?new Vector3(0,0,1):new Vector3(1,0,0);
  if(n.orientation)axis.applyQuaternion(new Quaternion(...n.orientation));
  def.hinge=[n.hingeMin,n.hingeMax];def.hingeAxis=axis.toArray();
 }else def.angularLimit=n.joint==='stiff'?4:n.limit;
}

// Rigid-body definition consumed by Ragdoll, the views and the scene format.
export function buildRagdollDefinition(spec,{scale=1,width=1,draft=false}={}){
 validateRagdollSpec(spec,{draft});
 const nodes=new Map(spec.nodes.map(n=>[n.id,n])),P=n=>new Vector3(n.p[0]*width*scale,n.p[1]*scale,n.p[2]*scale),R=n=>n.r*scale*Math.sqrt(width);
 const bodyOf=id=>{let n=nodes.get(id);while(n&&!n.body&&!n.empty)n=nodes.get(n.parent);return n?.id;};
 const parts=[];
 for(const n of spec.nodes){
  if(n.empty){
   const p=P(n).toArray();
   const def={id:n.id,label:n.label||n.id,empty:true,creature:true,parent:bodyOf(n.parent),p,anchor:[...p],size:[0,0,0],mass:.2*scale**3,shape:'empty'};
   // Older drafts stored ordinary bone defaults even though an empty joint was free.
   if(n.emptyJoint)applyJointSettings(def,n);
   else def.angularLimit=180;
   parts.push(def);
   continue;
  }
  if(!n.body)continue;
  const label=n.label||n.id,color=n.color||'',common={id:n.id,label,custom:{shape:n.shape,sx:n.sx,sz:n.sz,color},creature:true,exact:true};
  if(n.orientation)common.restFrame=n.orientation;
  if(!n.parent){const r=R(n),size=[r*n.sx,r,r*n.sz];parts.push({...common,p:P(n).toArray(),size,mass:Math.max(.5,1000*volume(n.shape==='capsule'?'box':n.shape,...size)),shape:n.shape==='sphere'?'sphere':'box',custom:{...common.custom,root:true}});continue;}
  // Blocks keep the node's own section; capsules taper from the parent, but a
  // thin link never starts as a cone from a big torso sphere.
  const start=nodes.get(n.parent),a=P(start),b=P(n),direction=b.clone().sub(a),length=direction.length(),r1=R(n),r0=n.shape==='capsule'?Math.min(R(start),r1*1.5):r1,radius=(r0+r1)/2;
  const half=n.shape==='sphere'?[Math.max(r1,length/2),Math.max(r1,length/2),Math.max(r1,length/2)]:[radius*(n.shape==='box'?n.sx:1),length/2,radius*(n.shape==='box'?n.sz:1)];
  const parentPart=parts.find(p=>p.id===bodyOf(n.parent));
  const mass=Math.max(.06,1000*volume(n.shape,n.shape==='capsule'?Math.min(radius,length/2):half[0],half[1],half[2]),(parentPart?.mass??1)*.03);
  const def={...common,parent:parentPart.id,p:a.clone().add(b).multiplyScalar(.5).toArray(),anchor:a.toArray(),size:n.shape==='capsule'?[Math.min(radius,length/2),length/2,Math.min(radius,length/2)]:half,mass,shape:n.shape==='capsule'?'limb':n.shape,visualDirection:direction.toArray(),custom:{...common.custom,r0,r1,length}};
  applyJointSettings(def,n);
  if(n.orientation){
   const q=new Quaternion(...n.orientation),localDirection=direction.clone().normalize().applyQuaternion(q.clone().invert());
   def.restFrame=q.multiply(new Quaternion().setFromUnitVectors(new Vector3(0,1,0),localDirection)).toArray();
  }
  parts.push(def);
 }
 // Links meeting at one node (siblings) and links across a short parent overlap
 // at rest; contacts between them would only make the doll jitter.
 for(const d of parts){
  if(!d.parent)continue;const parent=parts.find(x=>x.id===d.parent);d.noContact=[];
  if(parent?.parent)d.noContact.push(parent.parent);
  for(const s of parts)if(s!==d&&s.parent===d.parent&&parts.indexOf(s)<parts.indexOf(d)&&new Vector3(...s.anchor).distanceTo(new Vector3(...d.anchor))<(d.size[0]+s.size[0])*1.6)d.noContact.push(s.id);
 }
 const root=parts[0];
 return {parts,id:ragdollRigId(spec),creature:true,custom:true,rootScale:scale,presets:{neutral:{name:'Исходная',root:[...root.p],rot:{}}}};
}

// Nodes store rest positions in metres. A gizmo gesture always starts from its
// original snapshot, including the world-space orientation of every descendant.
export function mirrorRotation([x,y,z,w]){return [x,-y,-z,w];}
export function transformBranch(spec,original,id,{delta,rotation,branch=true,sculpt}){
 const nodes=new Map(original.map(n=>[n.id,n])),source=nodes.get(id);
 const pivot=new Vector3(...(rotation&&source.body&&source.parent?nodes.get(source.parent).p:source.p));
 const affected=new Set(branch?descendants(spec,id):[id]);
 if(rotation&&sculpt&&spec.sculpt){
  for(const [i,blob] of sculpt.entries())if(affected.has(blob.part))spec.sculpt[i].p=new Vector3(...blob.p).applyQuaternion(rotation).toArray();
 }
 for(const n of spec.nodes){
  if(!affected.has(n.id))continue;
  const before=nodes.get(n.id),p=new Vector3(...before.p);
  if(rotation){
   p.sub(pivot).applyQuaternion(rotation).add(pivot);
   n.orientation=rotation.clone().multiply(new Quaternion(...(before.orientation??[0,0,0,1]))).normalize().toArray();
  }
  if(delta)p.add(delta);
  n.p=p.toArray().map(v=>Math.round(v*1e4)/1e4);
 }
}
// ---------- Templates ----------
const side=(s,id)=>id+(s<0?'L':'R');
// Humanoid templates rest in a T-pose: the skin binds there and bends cleanly
// when the arms come down, instead of tearing out of the armpit.
function addArms(nodes,{shoulder,arm=1,hand=1,thick=1,spread=84,parent='chest',hinge=true,hands=true}){
 for(const s of [-1,1]){
  const tilt=spread*Math.PI/180,dx=Math.sin(tilt),dy=-Math.cos(tilt),at=(o,len)=>[o[0]+s*dx*len,o[1]+dy*len,o[2]];
  const sh=[s*shoulder[0],shoulder[1],shoulder[2]],elbow=at(sh,.29*arm),wrist=at(elbow,.26*arm),tip=at(wrist,.17*arm*hand);
  nodes.push(node(side(s,'shoulder'),parent,sh,.052*thick,{body:false,label:s<0?'Левое плечо':'Правое плечо'}),
   node(side(s,'upperArm'),side(s,'shoulder'),elbow,.044*thick,{limit:115,label:s<0?'Левое плечо · рука':'Правое плечо · рука'}),
   node(side(s,'forearm'),side(s,'upperArm'),wrist,.036*thick,hinge?{joint:'hinge',hingeMin:-150,hingeMax:0,label:s<0?'Левое предплечье':'Правое предплечье'}:{limit:80}));
  if(hands)nodes.push(node(side(s,'hand'),side(s,'forearm'),tip,.032*thick*hand,{shape:'box',sx:.55,sz:1.35,limit:60,label:s<0?'Левая кисть':'Правая кисть'}));
 }
}
function addLegs(nodes,{hip,knee,ankle,foot=1,thick=1}){
 for(const s of [-1,1]){
  const h=[s*hip[0],hip[1],hip[2]],k=[s*hip[0],knee,0],a=[s*hip[0],ankle,-.01],t=[s*hip[0]*1.05,.03,.17*foot];
  nodes.push(node(side(s,'hip'),'pelvis',h,.075*thick,{body:false,label:s<0?'Левое бедро · сустав':'Правое бедро · сустав'}),
   node(side(s,'thigh'),side(s,'hip'),k,.058*thick,{limit:100,label:s<0?'Левое бедро':'Правое бедро'}),
   node(side(s,'shin'),side(s,'thigh'),a,.045*thick,{joint:'hinge',hingeMin:0,hingeMax:150,label:s<0?'Левая голень':'Правая голень'}),
   node(side(s,'foot'),side(s,'shin'),t,.04*thick*foot,{shape:'box',sx:1.25,sz:.6,limit:35,label:s<0?'Левая стопа':'Правая стопа'}));
 }
}
function biped({name,height=1.78,leg=1,torso=1,head=1,arm=1,hand=1,width=1,thick=1,hunch=0,foot=1,blocky=false}){
 const hip=.08+.84*leg,chest=hip+.5*torso,neck=chest+.03,headTop=neck+.07*torso+.25*head,nodes=[];
 nodes.push(node('pelvis',null,[0,hip+.05,0],.1*thick,{shape:'box',sx:1.6*width,sz:1.05,label:'Таз'}),
  node('spine','pelvis',[0,hip+.27*torso,0],.105*thick,{shape:'box',sx:1.25*width,sz:.85,limit:30,label:'Поясница'}),
  node('chest','spine',[0,chest,0],.13*thick,{shape:'box',sx:1.3*width,sz:.75,limit:28,label:'Грудь'}),
  node('neck','chest',[0,neck+.07*torso,0],.042*thick,{limit:40,label:'Шея'}),
  node('head','neck',[0,headTop,.01],.105*head*thick,{shape:blocky?'box':'box',sx:.92,sz:1.08,limit:40,label:'Голова'}));
 addArms(nodes,{shoulder:[.19*width*thick,chest-.025,0],arm,hand,thick});
 addLegs(nodes,{hip:[.095*width*thick,hip,0],knee:.08+.42*leg,ankle:.08,foot,thick});
 const spec={format:RAGDOLL_FORMAT,version:1,name,nodes};
 if(hunch)rotateBranch(spec,'chest',[0,hip+.27*torso,0],hunch);
 const natural=Math.max(...nodes.map(n=>n.p[1]+n.r));return scaleSpec(spec,height/natural);
}
export function scaleSpec(spec,k){for(const n of spec.nodes){n.p=n.p.map(v=>Math.round(v*k*1e4)/1e4);n.r=Math.round(n.r*k*1e4)/1e4;}return spec;}
export function descendants(spec,id){const out=[id];for(let i=0;i<out.length;i++)for(const n of spec.nodes)if(n.parent===out[i])out.push(n.id);return out;}
// Rotate a node and its branch around a pivot about X (positive leans forward).
export function rotateBranch(spec,id,pivot,degrees,axis=[1,0,0]){const q=new Quaternion().setFromAxisAngle(new Vector3(...axis),degrees*Math.PI/180),c=new Vector3(...pivot);for(const nid of descendants(spec,id)){const n=spec.nodes.find(x=>x.id===nid);n.p=new Vector3(...n.p).sub(c).applyQuaternion(q).add(c).toArray().map(v=>Math.round(v*1e4)/1e4);}return spec;}
// Scale a branch's lengths from its first node (e.g. longer arms).
export function stretchBranch(spec,id,k){const start=spec.nodes.find(n=>n.id===id);if(!start)return spec;const base=new Vector3(...spec.nodes.find(n=>n.id===start.parent)?.p??start.p);for(const nid of descendants(spec,id)){const n=spec.nodes.find(x=>x.id===nid);n.p=new Vector3(...n.p).sub(base).multiplyScalar(k).add(base).toArray().map(v=>Math.round(v*1e4)/1e4);}return spec;}
function headInfo(spec){const head=spec.nodes.find(n=>n.id==='head'),neck=spec.nodes.find(n=>n.id===head?.parent);return head&&neck?{head,neck,length:Math.hypot(...head.p.map((v,i)=>v-neck.p[i])),forward:new Vector3(...head.p).sub(new Vector3(...neck.p)).normalize()}:null;}
export function addEars(spec,{size=1,pointy=true}={}){
 const h=headInfo(spec);if(!h)return spec;const {head,neck,length}=h,r=head.r;
 for(const s of [-1,1]){const base=[s*r*.95,neck.p[1]+length*.6,neck.p[2]+(head.p[2]-neck.p[2])*.6-.01],tip=[s*(r*.95+.13*size),base[1]+(pointy?.07:.02)*size,base[2]-.04*size];
  spec.nodes.push(node(side(s,'earBase'),'head',base,.03*size,{body:false}),node(side(s,'ear'),side(s,'earBase'),tip,.009*size,{shape:'capsule',limit:25,label:s<0?'Левое ухо':'Правое ухо'}));}
 return spec;
}
export function addNose(spec,{size=1}={}){const h=headInfo(spec);if(!h)return spec;const {head,neck,length}=h,base=[0,neck.p[1]+length*.42,neck.p[2]+head.r*1.05],tip=[0,base[1]-.025*size,base[2]+.08*size];spec.nodes.push(node('noseBase','head',base,.022*size,{body:false}),node('nose','noseBase',tip,.012*size,{limit:10,label:'Нос'}));return spec;}
export function addHorns(spec,{size=1}={}){const h=headInfo(spec);if(!h)return spec;const {head,neck,length}=h;for(const s of [-1,1]){const base=[s*head.r*.55,neck.p[1]+length*.9,neck.p[2]+.02],tip=[s*head.r*.9,base[1]+.13*size,base[2]-.06*size];spec.nodes.push(node(side(s,'hornBase'),'head',base,.025*size,{body:false}),node(side(s,'horn'),side(s,'hornBase'),tip,.008*size,{shape:'capsule',joint:'stiff',label:s<0?'Левый рог':'Правый рог'}));}return spec;}
export function addTail(spec,{length=.8,segments=5,radius=.05,from='pelvis',lift=.1}={}){
 const root=spec.nodes.find(n=>n.id===from);if(!root)return spec;let parent='tailBase',p=[root.p[0],root.p[1]+.02,root.p[2]-root.r*root.sz-.02];spec.nodes.push(node('tailBase',from,p,radius,{body:false}));
 for(let i=1;i<=segments;i++){const t=i/segments;p=[p[0],p[1]+lift*(1-t)/segments-.02*t,p[2]-length/segments];const id='tail'+i;spec.nodes.push(node(id,parent,p,Math.max(.006,radius*(1-.75*t)),{limit:32,label:'Хвост '+i}));parent=id;}
 return spec;
}
export function addWings(spec,{span=1,from='chest'}={}){
 const c=spec.nodes.find(n=>n.id===from);if(!c)return spec;
 for(const s of [-1,1]){const base=[s*c.r*.6,c.p[1]-.02,c.p[2]-c.r*.7],arm=[s*(c.r*.6+.35*span),base[1]+.18*span,base[2]-.08],tip=[s*(c.r*.6+.85*span),base[1]+.05*span,base[2]-.22];
  spec.nodes.push(node(side(s,'wingBase'),from,base,.04,{body:false}),node(side(s,'wingArm'),side(s,'wingBase'),arm,.05,{shape:'box',sx:.25,sz:4,limit:80,label:s<0?'Левое крыло':'Правое крыло'}),node(side(s,'wingTip'),side(s,'wingArm'),tip,.035,{shape:'box',sx:.2,sz:4,joint:'hinge',hingeAxis:'z',hingeMin:-60,hingeMax:60,label:s<0?'Левое крыло · конец':'Правое крыло · конец'}));}
 return spec;
}
function quadruped({name,length=.75,legHeight=.45,thick=1,neckRise=.25,neckLength=.25,headLength=.25,splay=0,tail=.6,tailSegments=4,snout=1}){
 const y=legHeight,z=length/2,nodes=[];
 nodes.push(node('pelvis',null,[0,y+.05,-z],.11*thick,{shape:'box',sx:1.1,sz:1.1,label:'Таз'}),
  node('chest','pelvis',[0,y+.08,z],.13*thick,{shape:'box',sx:1,sz:1.15,limit:25,label:'Корпус'}),
  node('neck','chest',[0,y+.08+neckRise,z+neckLength*.55],.06*thick,{limit:45,label:'Шея'}),
  node('head','neck',[0,y+.06+neckRise,z+neckLength*.55+headLength],.075*thick*snout,{shape:'box',sx:1.05,sz:.95,limit:40,label:'Голова'}));
 for(const [front,parent,zz] of [[true,'chest',z-.04],[false,'pelvis',-z+.02]])for(const s of [-1,1]){
  const x=s*(.09*thick+splay),pre=front?'front':'back',L=s<0?'Левая':'Правая',which=front?'передняя':'задняя';
  const top=[s*.09*thick,y,zz],mid=[x+s*splay*.6,y*.52,zz+(front?-.03:.06)],low=[x+s*splay*.8,.07,zz+(front?.01:-.05)],toe=[x+s*splay*.8,.025,zz+(front?.07:.01)];
  nodes.push(node(side(s,pre+'Hip'),parent,top,.06*thick,{body:false}),
   node(side(s,pre+'Upper'),side(s,pre+'Hip'),mid,.048*thick,{limit:70,label:`${L} ${which} лапа · верх`}),
   node(side(s,pre+'Lower'),side(s,pre+'Upper'),low,.034*thick,{joint:'hinge',hingeMin:front?-20:-140,hingeMax:front?140:20,label:`${L} ${which} лапа · низ`}),
   node(side(s,pre+'Paw'),side(s,pre+'Lower'),toe,.03*thick,{shape:'box',sx:1.2,sz:.6,limit:40,label:`${L} ${which} лапа · стопа`}));
 }
 const spec={format:RAGDOLL_FORMAT,version:1,name,nodes};if(tail)addTail(spec,{length:tail,segments:tailSegments,radius:.04*thick,lift:.06});return spec;
}
function spider({name='Паук',legs=8,body=.16}){
 const nodes=[node('pelvis',null,[0,.32,.05],body,{shape:'sphere',label:'Головогрудь'}),node('abdomenBase','pelvis',[0,.33,-body*.9],.08,{body:false}),node('abdomen','abdomenBase',[0,.36,-body*2.6],body*1.15,{shape:'sphere',limit:25,label:'Брюшко'})];
 for(let i=0;i<legs;i++){const s=i<legs/2?-1:1,k=i%(legs/2),angle=(-50+k*100/(legs/2-1))*Math.PI/180,dir=[s*Math.cos(angle),0,Math.sin(angle)],at=(r,y)=>[dir[0]*r,y,.05+dir[2]*r],id=`leg${k+1}`;
  nodes.push(node(side(s,id+'Base'),'pelvis',at(body*.9,.32),.035,{body:false}),node(side(s,id+'Femur'),side(s,id+'Base'),at(body+.24,.5),.03,{limit:60,label:`Лапа ${s<0?'Л':'П'}${k+1} · бедро`}),node(side(s,id+'Tibia'),side(s,id+'Femur'),at(body+.42,.2),.022,{joint:'hinge',hingeAxis:'z',hingeMin:-100,hingeMax:100,label:`Лапа ${s<0?'Л':'П'}${k+1} · голень`}),node(side(s,id+'Tarsus'),side(s,id+'Tibia'),at(body+.5,.02),.012,{limit:45,label:`Лапа ${s<0?'Л':'П'}${k+1} · коготь`}));}
 return {format:RAGDOLL_FORMAT,version:1,name,nodes};
}
function octopus({name='Спрут',arms=8,segments=5}){
 const nodes=[node('pelvis',null,[0,.62,0],.2,{shape:'sphere',label:'Мантия'}),node('head','pelvis',[0,.98,-.06],.17,{shape:'sphere',limit:20,label:'Голова'})];
 for(let i=0;i<arms;i++){const a=i*Math.PI*2/arms+Math.PI/arms,s=Math.cos(a)<0?-1:1,id=`arm${i+1}`;let parent=id+'Base';nodes.push(node(parent,'pelvis',[Math.cos(a)*.16,.5,Math.sin(a)*.16],.06,{body:false}));
  for(let j=1;j<=segments;j++){const r=.16+j*.15,y=Math.max(.04,.5-j*.11);const nid=`${id}_${j}`;nodes.push(node(nid,parent,[Math.cos(a)*r,y,Math.sin(a)*r],Math.max(.012,.055-j*.009),{limit:100,label:`Щупальце ${i+1} · ${j}`}));parent=nid;}}
 return {format:RAGDOLL_FORMAT,version:1,name,nodes};
}
function snake({name='Змея',segments=12,length=2.4,radius=.06}){
 const nodes=[node('pelvis',null,[0,radius,0],radius*1.1,{shape:'capsule',label:'Тело'})];let parent='pelvis';
 for(let i=1;i<=segments;i++){const id='body'+i,z=i*length/segments/2,r=radius*(1-.6*i/segments);nodes.push(node(id,parent,[0,radius,-z],r,{limit:35,label:'Звено '+i}));parent=id;}
 nodes.push(node('neck','pelvis',[0,radius*1.2,length/segments],radius*.95,{limit:40,label:'Шея'}),node('head','neck',[0,radius*1.3,length/segments*1.8],radius*1.25,{shape:'box',sx:1.2,sz:.7,limit:45,label:'Голова'}));
 return {format:RAGDOLL_FORMAT,version:1,name,nodes};
}
// ---------- More body plans ----------
function addEarsSmall(spec,size=.6){return addEars(spec,{size,pointy:false});}
function shark({name='Акула',length=2.4,thick=1}){
 // Horizontal body on the floor: the root is mid-body, the head grows forward (+Z).
 const y=.42*thick,r=.2*thick,nodes=[node('pelvis',null,[0,y,0],r,{shape:'capsule',label:'Тело'})];
 nodes.push(node('chest','pelvis',[0,y,length*.22],r*1.05,{limit:14,label:'Передняя часть'}),node('head','chest',[0,y,length*.44],r*.75,{limit:22,label:'Голова'}),node('snout','head',[0,y*.9,length*.56],r*.3,{joint:'stiff',label:'Нос'}));
 for(const s of [-1,1])nodes.push(node(side(s,'finBase'),'chest',[s*r*.9,y*.75,length*.18],.05,{body:false}),node(side(s,'fin'),side(s,'finBase'),[s*(r*.9+.45*thick),y*.45,length*.05],.03,{shape:'box',sx:.25,sz:3,limit:35,label:s<0?'Левый плавник':'Правый плавник'}));
 nodes.push(node('dorsalBase','chest',[0,y+r*.9,length*.08],.05,{body:false}),node('dorsal','dorsalBase',[0,y+r*.9+.32*thick,-.05],.025,{shape:'box',sx:.2,sz:3.5,limit:15,label:'Спинной плавник'}));
 let parent='pelvis';for(let i=1;i<=3;i++){const id='tail'+i;nodes.push(node(id,parent,[0,y,-length*.17*i],Math.max(.03,r*(1-.22*i)),{limit:35,label:'Хвост '+i}));parent=id;}
 nodes.push(node('caudalUp','tail3',[0,y+.42*thick,-length*.62],.025,{shape:'box',sx:.2,sz:3,limit:20,label:'Хвостовой плавник · верх'}),node('caudalDown','tail3',[0,Math.max(.03,y-.3*thick),-length*.6],.02,{shape:'box',sx:.2,sz:3,limit:20,label:'Хвостовой плавник · низ'}));
 return {format:RAGDOLL_FORMAT,version:1,name,nodes};
}
function crab({name='Краб',size=.5}){
 const y=.22*size+.08,nodes=[node('pelvis',null,[0,y,0],.22*size,{shape:'box',sx:2.2,sz:1.3,label:'Панцирь'})];
 for(let k=0;k<4;k++)for(const s of [-1,1]){const z=(.15-k*.1)*size*2,x0=s*.42*size,id=`leg${k+1}`;
  nodes.push(node(side(s,id+'Base'),'pelvis',[x0,y,z],.04*size,{body:false}),node(side(s,id+'Upper'),side(s,id+'Base'),[s*(.42+.35)*size,y+.25*size,z],.045*size,{limit:55,label:`Нога ${s<0?'Л':'П'}${k+1} · верх`}),node(side(s,id+'Lower'),side(s,id+'Upper'),[s*(.42+.6)*size,.03,z],.03*size,{joint:'hinge',hingeAxis:'z',hingeMin:-110,hingeMax:110,label:`Нога ${s<0?'Л':'П'}${k+1} · низ`}));}
 for(const s of [-1,1])nodes.push(node(side(s,'clawBase'),'pelvis',[s*.3*size,y,.3*size],.05*size,{body:false}),node(side(s,'clawArm'),side(s,'clawBase'),[s*.55*size,y+.1*size,.65*size],.06*size,{limit:70,label:s<0?'Левая клешня · рука':'Правая клешня · рука'}),node(side(s,'claw'),side(s,'clawArm'),[s*.55*size,y+.1*size,.95*size],.11*size,{shape:'box',sx:1.6,sz:.8,joint:'hinge',hingeAxis:'z',hingeMin:-40,hingeMax:40,label:s<0?'Левая клешня':'Правая клешня'}));
 for(const s of [-1,1])nodes.push(node(side(s,'eyeBase'),'pelvis',[s*.12*size,y+.1*size,.38*size],.02,{body:false}),node(side(s,'eye'),side(s,'eyeBase'),[s*.12*size,y+.32*size,.42*size],.035*size,{shape:'sphere',limit:40,label:s<0?'Левый глаз':'Правый глаз'}));
 return {format:RAGDOLL_FORMAT,version:1,name,nodes};
}
function centipede({name='Многоножка',segments=9,pitch=.22,radius=.07}){
 const y=radius+.12,nodes=[node('pelvis',null,[0,y,0],radius*1.05,{shape:'capsule',label:'Тело'})];
 nodes.push(node('neck','pelvis',[0,y,pitch],radius,{limit:30,label:'Шея'}),node('head','neck',[0,y,pitch*2],radius*1.25,{shape:'box',sx:1.2,sz:.9,limit:35,label:'Голова'}));
 for(const s of [-1,1])nodes.push(node(side(s,'antennaBase'),'head',[s*radius*.6,y+radius*.6,pitch*2.3],.02,{body:false}),node(side(s,'antenna'),side(s,'antennaBase'),[s*radius*2,y+radius*2.2,pitch*3.2],.012,{limit:60,label:s<0?'Левый усик':'Правый усик'}));
 let parent='pelvis';
 for(let i=1;i<=segments;i++){const id='body'+i,z=-pitch*i;nodes.push(node(id,parent,[0,y,z],radius*(1-.4*i/segments),{limit:28,label:'Сегмент '+i}));
  for(const s of [-1,1]){const base=side(s,`leg${i}Base`);nodes.push(node(base,id,[s*radius*.8,y-radius*.2,z+pitch*.5],.025,{body:false}),node(side(s,`leg${i}Upper`),base,[s*(radius+.18),y+.1,z+pitch*.5],.02,{limit:60,label:`Нога ${s<0?'Л':'П'}${i} · верх`}),node(side(s,`leg${i}Lower`),side(s,`leg${i}Upper`),[s*(radius+.3),.02,z+pitch*.45],.013,{joint:'hinge',hingeAxis:'z',hingeMin:-100,hingeMax:100,label:`Нога ${s<0?'Л':'П'}${i} · низ`}));}
  parent=id;}
 return {format:RAGDOLL_FORMAT,version:1,name,nodes};
}
function hydra({name='Гидра',heads=3}){
 const spec=quadruped({name,length:1.3,legHeight:.55,thick:1.5,neckRise:.3,neckLength:.3,headLength:.3,splay:.06,tail:1.6,tailSegments:6});
 spec.nodes=spec.nodes.filter(n=>!['neck','head'].includes(n.id));const chest=spec.nodes.find(n=>n.id==='chest');
 for(let i=0;i<heads;i++){const t=heads===1?0:(i/(heads-1)-.5),x=t*.5,ids=['neck'+(i+1),'neck'+(i+1)+'b','head'+(i+1)];
  spec.nodes.push(node(ids[0],'chest',[chest.p[0]+x*.5,chest.p[1]+.25,chest.p[2]+.25],.07,{limit:45,label:`Шея ${i+1}`}),node(ids[1],ids[0],[chest.p[0]+x,chest.p[1]+.6,chest.p[2]+.45],.06,{limit:45,label:`Шея ${i+1} · верх`}),node(ids[2],ids[1],[chest.p[0]+x*1.2,chest.p[1]+.75,chest.p[2]+.75],.09,{shape:'box',sx:1,sz:1.4,limit:40,label:`Голова ${i+1}`}));}
 return spec;
}
function manyArms({name='Многорук',pairs=3}){
 const spec=biped({name,height:1.85,torso:1.15,width:1.05});const chest=spec.nodes.find(n=>n.id==='chest'),spine=spec.nodes.find(n=>n.id==='spine');
 spec.nodes=spec.nodes.filter(n=>!/^(shoulder|upperArm|forearm|hand)[LR]$/.test(n.id));
 for(let i=0;i<pairs;i++){const y=chest.p[1]-.03-i*((chest.p[1]-spine.p[1])*.9/Math.max(1,pairs-1)),parent=i===0?'chest':'spine';
  for(const s of [-1,1]){const pre=i===0?'':String(i+1),tilt=(84-i*26)*Math.PI/180,dx=Math.sin(tilt),dy=-Math.cos(tilt),sh=[s*.2,y,0],elbow=[sh[0]+s*dx*.29,sh[1]+dy*.29,0],wrist=[elbow[0]+s*dx*.26,elbow[1]+dy*.26,0],tip=[wrist[0]+s*dx*.16,wrist[1]+dy*.16,0];
   spec.nodes.push(node(side(s,'shoulder'+pre),parent,sh,.05,{body:false}),node(side(s,'upperArm'+pre),side(s,'shoulder'+pre),elbow,.044,{limit:115,label:`${s<0?'Левая':'Правая'} рука ${i+1}`}),node(side(s,'forearm'+pre),side(s,'upperArm'+pre),wrist,.036,{joint:'hinge',hingeMin:-150,hingeMax:0,label:`${s<0?'Левое':'Правое'} предплечье ${i+1}`}),node(side(s,'hand'+pre),side(s,'forearm'+pre),tip,.032,{shape:'box',sx:.55,sz:1.35,limit:60,label:`${s<0?'Левая':'Правая'} кисть ${i+1}`}));}}
 return normalizeRagdollSpec(spec);
}
// Deterministic random body plan: pick a base, then bolt on heads, arms,
// tails, wings, horns and ears. The same seed gives the same creature.
function rng(seed){let a=seed>>>0;return ()=>{a+=0x6D2B79F5;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
export function weirdCreature(seed=1){
 const r=rng(seed),pick=list=>list[Math.floor(r()*list.length)],chance=p=>r()<p;
 const base=pick(['biped','quadruped','serpent','spider','centipede']);let spec;
 if(base==='biped')spec=biped({name:'',height:1.2+r()*1.3,leg:.6+r()*.9,torso:.7+r()*.7,head:.7+r()*1.2,arm:.7+r()*1,width:.7+r()*.8,thick:.7+r()*1,hunch:r()*30});
 else if(base==='quadruped')spec=quadruped({name:'',length:.5+r()*1.2,legHeight:.25+r()*.9,thick:.6+r()*1.5,neckRise:r()*.6,neckLength:.1+r()*.5,headLength:.15+r()*.4,splay:r()*.2,tail:r()*2,tailSegments:2+Math.floor(r()*6)});
 else if(base==='serpent')spec=snake({name:'',segments:6+Math.floor(r()*10),length:1.5+r()*2.5,radius:.04+r()*.1});
 else if(base==='spider')spec=spider({name:'',legs:[4,6,8,10][Math.floor(r()*4)],body:.1+r()*.2});
 else spec=centipede({name:'',segments:4+Math.floor(r()*9),pitch:.15+r()*.15,radius:.04+r()*.08});
 if(chance(.4))addEars(spec,{size:.6+r()*1.6,pointy:chance(.6)});
 if(chance(.4))addHorns(spec,{size:.6+r()*1.6});
 if(chance(.35))addWings(spec,{span:.5+r()*1.5,from:spec.nodes.some(n=>n.id==='chest')?'chest':'pelvis'});
 if(chance(.3)&&!spec.nodes.some(n=>n.id==='tail1'))addTail(spec,{length:.4+r()*1.4,segments:2+Math.floor(r()*6),radius:.03+r()*.06,from:'pelvis'});
 if(chance(.3))addNose(spec,{size:.8+r()*1.5});
 // Extra heads on a chest, extra arm pairs on a biped.
 const chest=spec.nodes.find(n=>n.id==='chest');
 if(chest&&chance(.35)){const count=1+Math.floor(r()*3);for(let i=0;i<count;i++){const x=(i-(count-1)/2)*.3;spec.nodes.push(node('xneck'+i,'chest',[chest.p[0]+x*.6,chest.p[1]+.25,chest.p[2]+.2],.05,{limit:45,label:`Шея ${i+2}`}),node('xhead'+i,'xneck'+i,[chest.p[0]+x,chest.p[1]+.5,chest.p[2]+.35],.08+r()*.06,{shape:pick(['box','sphere']),limit:40,label:`Голова ${i+2}`}));}}
 if(base==='biped'&&chance(.4)){const spine=spec.nodes.find(n=>n.id==='spine');for(const s of [-1,1]){const sh=[s*.18,spine.p[1]+.08,0],tilt=.6;spec.nodes.push(node(side(s,'shoulder2'),'spine',sh,.05,{body:false}),node(side(s,'upperArm2'),side(s,'shoulder2'),[sh[0]+s*Math.sin(tilt)*.28,sh[1]-Math.cos(tilt)*.28,0],.04,{limit:110,label:`${s<0?'Левая':'Правая'} нижняя рука`}),node(side(s,'forearm2'),side(s,'upperArm2'),[sh[0]+s*Math.sin(tilt)*.55,sh[1]-Math.cos(tilt)*.55,0],.033,{joint:'hinge',hingeMin:-150,hingeMax:0,label:`${s<0?'Левое':'Правое'} нижнее предплечье`}));}}
 const out=normalizeRagdollSpec(spec);out.name=`Странное существо №${seed}`;groundSpec(out);validateRagdollSpec(out);return out;
}

function fantasyBiped(name,proportions,ears=0){
 return {name,make:()=>{
  const spec=biped({name,...proportions});
  if(ears)addEars(spec,{size:ears,pointy:true});
  return groundSpec(spec);
 }};
}
export const FANTASY_RAGDOLLS={
 orc:fantasyBiped('Орк',{height:2.06,leg:.94,torso:1.16,head:1.02,arm:1.26,hand:1.3,width:1.27,thick:1.24,hunch:9,foot:1.18},.72),
 ogre:fantasyBiped('Огр',{height:2.65,leg:.70,torso:1.33,head:1.2,arm:1.36,hand:1.42,width:1.48,thick:1.41,hunch:13,foot:1.3},.48),
 gremlin:fantasyBiped('Гремлин',{height:.76,leg:.54,torso:.73,head:1.52,arm:1.27,hand:1.36,width:.78,thick:.75,hunch:18,foot:1.32},1.65),
 barbarian:fantasyBiped('Варвар',{height:1.94,leg:1.05,torso:1.05,head:.94,arm:1.10,hand:1.15,width:1.25,thick:1.19,foot:1.04}),
 elf:fantasyBiped('Эльф',{height:1.86,leg:1.2,torso:.95,head:.90,arm:1.11,hand:.88,width:.86,thick:.82,foot:.94},1.38)
};
export const RAGDOLL_TEMPLATES={
 ...FANTASY_RAGDOLLS,
 human:{name:'Человек · блоки',make:()=>biped({name:'Человек'})},
 child:{name:'Ребёнок',make:()=>biped({name:'Ребёнок',height:1.15,head:1.3,leg:.85,torso:.9})},
 goblin:{name:'Гоблин',make:()=>{const s=biped({name:'Гоблин',height:1.05,leg:.62,torso:.88,head:1.45,arm:1.32,hand:1.25,width:.85,thick:.85,hunch:16,foot:1.25});addEars(s,{size:1.5,pointy:true});addNose(s,{size:1.4});return s;}},
 brute:{name:'Громила · орк',make:()=>{const s=biped({name:'Громила',height:2.05,leg:.9,torso:1.12,head:.95,arm:1.15,hand:1.3,width:1.35,thick:1.35,hunch:10});addEars(s,{size:.7,pointy:true});return s;}},
 robot:{name:'Робот',make:()=>{const s=biped({name:'Робот',height:1.85,head:.85,width:1.2,thick:1.15,blocky:true});for(const n of s.nodes)n.shape=n.shape==='capsule'?'box':n.shape;return s;}},
 dog:{name:'Собака',make:()=>quadruped({name:'Собака'})},
 cat:{name:'Кошка',make:()=>quadruped({name:'Кошка',length:.48,legHeight:.25,thick:.65,neckRise:.14,neckLength:.14,headLength:.14,tail:.5,tailSegments:5,snout:.9})},
 horse:{name:'Лошадь',make:()=>quadruped({name:'Лошадь',length:1.3,legHeight:1,thick:1.8,neckRise:.55,neckLength:.45,headLength:.5,tail:.7,tailSegments:3})},
 lizard:{name:'Ящер',make:()=>quadruped({name:'Ящер',length:.9,legHeight:.22,thick:.9,neckRise:.04,neckLength:.25,headLength:.25,splay:.16,tail:1.3,tailSegments:7})},
 dragon:{name:'Дракон',make:()=>{const s=quadruped({name:'Дракон',length:1.5,legHeight:.7,thick:1.7,neckRise:.6,neckLength:.7,headLength:.45,splay:.1,tail:2.2,tailSegments:8});addWings(s,{span:1.6});addHorns(s,{size:1.4});return s;}},
 bird:{name:'Птица',make:()=>{const s=biped({name:'Птица',height:.9,leg:.55,torso:.75,head:.8,arm:.01,width:.9,hunch:35});s.nodes=s.nodes.filter(n=>!/^(shoulder|upperArm|forearm|hand)[LR]$/.test(n.id));addWings(s,{span:.7});addNose(s,{size:1.6});addTail(s,{length:.3,segments:2,radius:.05,lift:.12});return s;}},
 tiger:{name:'Тигр',make:()=>{const s=quadruped({name:'Тигр',length:1.25,legHeight:.62,thick:1.35,neckRise:.18,neckLength:.3,headLength:.3,tail:.95,tailSegments:5,snout:1.1});addEarsSmall(s,.7);return s;}},
 bear:{name:'Медведь',make:()=>{const s=quadruped({name:'Медведь',length:1.25,legHeight:.75,thick:2,neckRise:.2,neckLength:.28,headLength:.32,tail:.12,tailSegments:1,snout:1.15});addEarsSmall(s,.6);return s;}},
 shark:{name:'Акула',make:()=>shark({})},
 crab:{name:'Краб',make:()=>crab({})},
 spider:{name:'Паук',make:()=>spider({})},
 octopus:{name:'Спрут',make:()=>octopus({})},
 snake:{name:'Змея',make:()=>snake({})},
 centipede:{name:'Многоножка',make:()=>centipede({})},
 hydra:{name:'Гидра · три головы',make:()=>hydra({})},
 manyArms:{name:'Многорук · шесть рук',make:()=>manyArms({})},
 weird:{name:'Странное существо',make:()=>weirdCreature(7)},
};
export function templateSpec(id='human'){return normalizeRagdollSpec((RAGDOLL_TEMPLATES[id]??RAGDOLL_TEMPLATES.human).make());}

// ---------- Offline description parser ----------
// Picks a template and applies simple modifiers from Russian or English words.
// The assistant (Codex) can build any shape; this keeps the feature usable offline.
const KINDS=[['shark',/акул|shark|рыб|fish|дельфин|dolphin|кит\b|whale/],['crab',/краб|crab|скорпион|scorpion|рак\b|lobster|омар/],['centipede',/многонож|сороконож|centipede|millipede|гусениц|caterpillar/],['hydra',/гидр|hydra|многогол|three-headed|трёхгол|трехгол/],['manyArms',/многорук|шестирук|six arms|many arms|four arms|четырёхрук|четырехрук/],['bear',/медвед|bear|панд|panda/],['tiger',/тигр|tiger|лев\b|lion|пантер|леопард|leopard/],['gremlin',/гремлин|gremlin/],['orc',/орк|\borc/],['ogre',/(?:^|[^а-яё])огр(?:а|у|ом|ы|ов|е)?(?=$|[^а-яё])|\bogre\b/],['barbarian',/варвар|barbarian/],['elf',/эльф|\belf\b/],['goblin',/гоблин|goblin|\bимп|\bimp\b|бес|чертён|чертен|кобольд|kobold/],['brute',/тролл|troll|громил|великан|giant/],['robot',/робот|robot|голем|golem|андроид|android|мех/],['child',/ребён|ребен|малыш|child|\bkid/],['dragon',/дракон|dragon|виверн|wyvern/],['bird',/птиц|bird|ворон|орёл|орел|курица|chicken|eagle|crow/],['spider',/паук|spider|клещ|tick/],['octopus',/спрут|осьминог|octopus|кальмар|squid|медуз/],['snake',/змея|змей|snake|червь|worm|угорь/],['lizard',/ящер|lizard|крокодил|croc|динозавр|dino|саламандр|тритон/],['horse',/лошад|конь|horse|олень|deer|корова|cow|кентавр/],['cat',/кошк|кот\b|котён|\bcat|рысь|lynx/],['dog',/собак|пёс|пес\b|щенок|волк|wolf|dog|лис|fox|гиен/],['human',/человек|human|мужчин|женщин|девушк|парень|person|man|woman/]];
export function specFromDescription(text){
 const t=String(text??'').toLowerCase();
 if(/странн|weird|случайн|random|монстр|monster|чудищ|мутант|mutant/.test(t)&&!KINDS.some(([,re])=>re.test(t))){let seed=0;for(const c of t)seed=(seed*31+c.charCodeAt(0))>>>0;const spec=weirdCreature(seed%9973+1);return {spec,notes:['Странное существо №'+(seed%9973+1)]};}
 const kind=KINDS.find(([,re])=>re.test(t))?.[0]??'human',spec=templateSpec(kind),notes=[RAGDOLL_TEMPLATES[kind].name];
 const has=re=>re.test(t);
 const nameMatch=String(text??'').trim().split(/[.,\n]/)[0].slice(0,40);if(nameMatch)spec.name=nameMatch[0].toUpperCase()+nameMatch.slice(1);
 if(has(/огромн|гигант|высок|tall|huge|giant/)){scaleSpec(spec,1.3);notes.push('крупнее');}
 if(has(/маленьк|крошечн|коротыш|small|tiny|mini/)){scaleSpec(spec,.7);notes.push('меньше');}
 if(has(/толст|пузат|массивн|коренаст|fat|chubby|stocky|bulky/)){for(const n of spec.nodes){n.r*=1.25;if(n.p[0])n.p[0]*=1.12;}notes.push('массивнее');}
 if(has(/худ|тощ|стройн|thin|skinny|slim/)){for(const n of spec.nodes)n.r*=.78;notes.push('стройнее');}
 if(has(/(больш|огромн|крупн)\S* голов|big head|large head|головаст/)){const h=spec.nodes.find(n=>n.id==='head');if(h){h.r*=1.3;stretchBranch(spec,'head',1.3);}notes.push('большая голова');}
 if(has(/длинн\S* рук|long arms/)){for(const s of ['L','R'])stretchBranch(spec,'upperArm'+s,1.25);notes.push('длинные руки');}
 if(has(/коротк\S* ног|short legs/)){for(const s of ['L','R'])stretchBranch(spec,'thigh'+s,.8);notes.push('короткие ноги');}
 if(has(/сутул|горб|hunch/)&&spec.nodes.some(n=>n.id==='spine')){const spine=spec.nodes.find(n=>n.id==='spine');rotateBranch(spec,'chest',spine.p,15);notes.push('сутулый');}
 if(has(/уш|ears?\b/)&&!spec.nodes.some(n=>n.id==='earL')){addEars(spec,{size:has(/больш\S* уш|длинн\S* уш|big ears|long ears/)?1.5:1,pointy:has(/остр|pointy|эльф|elf/)||kind==='goblin'});notes.push('уши');}
 if(has(/рог|horn/)&&!spec.nodes.some(n=>n.id==='hornL')){addHorns(spec);notes.push('рога');}
 if(has(/хвост|tail/)&&!spec.nodes.some(n=>n.id==='tail1')){addTail(spec,{length:spec.nodes.some(n=>n.id==='upperArmL')?.7:1});notes.push('хвост');}
 if(has(/крыл|wing/)&&!spec.nodes.some(n=>n.id==='wingArmL')){addWings(spec,{span:.9});notes.push('крылья');}
 if(has(/нос|nose|клюв|beak/)&&!spec.nodes.some(n=>n.id==='nose')){addNose(spec,{size:1.3});notes.push('нос');}
 const result=normalizeRagdollSpec(spec);validateRagdollSpec(result);return {spec:result,notes};
}

// ---------- Proportion controls ----------
// Relative operations for the constructor sliders. Each works on the current
// nodes with a ratio, so dragging nodes by hand and sliding proportions mix.
const branchRoots=(spec,patterns)=>spec.nodes.filter(n=>patterns.some(re=>re.test(n.id)));
export const PROPORTIONS={
 height:{name:'Рост',test:()=>true,apply:(spec,k)=>scaleSpec(spec,k)},
 thick:{name:'Толщина',test:()=>true,apply:(spec,k)=>{for(const n of spec.nodes)n.r=Math.max(.004,Math.min(.8,Math.round(n.r*k*1e4)/1e4));return spec;}},
 width:{name:'Ширина',test:spec=>spec.nodes.some(n=>Math.abs(n.p[0])>.01),apply:(spec,k)=>{for(const n of spec.nodes)n.p[0]=Math.round(n.p[0]*k*1e4)/1e4;return spec;}},
 head:{name:'Голова',test:spec=>spec.nodes.some(n=>n.id==='head'),apply:(spec,k)=>{const head=spec.nodes.find(n=>n.id==='head');for(const id of descendants(spec,'head')){const n=spec.nodes.find(x=>x.id===id);n.r=Math.max(.004,Math.min(.8,Math.round(n.r*k*1e4)/1e4));}return stretchBranch(spec,'head',k);}},
 torso:{name:'Торс',test:spec=>spec.nodes.some(n=>n.id==='spine'||n.id==='chest'),apply:(spec,k)=>{const first=spec.nodes.find(n=>n.id==='spine')??spec.nodes.find(n=>n.id==='chest');return first?stretchBranch(spec,first.id,k):spec;}},
 arms:{name:'Руки',test:spec=>branchRoots(spec,[/^upperArm[LR]$/,/^wingArm[LR]$/]).length>0,apply:(spec,k)=>{for(const n of branchRoots(spec,[/^upperArm[LR]$/,/^wingArm[LR]$/]))stretchBranch(spec,n.id,k);return spec;}},
 legs:{name:'Ноги',test:spec=>branchRoots(spec,[/^thigh[LR]$/,/^(front|back)Upper[LR]$/,/^leg\d+Femur[LR]$/]).length>0,apply:(spec,k)=>{for(const n of branchRoots(spec,[/^thigh[LR]$/,/^(front|back)Upper[LR]$/,/^leg\d+Femur[LR]$/]))stretchBranch(spec,n.id,k);return spec;}},
 neck:{name:'Шея',test:spec=>spec.nodes.some(n=>n.id==='neck'),apply:(spec,k)=>stretchBranch(spec,'neck',k)},
 tail:{name:'Хвост',test:spec=>spec.nodes.some(n=>n.id==='tail1'),apply:(spec,k)=>stretchBranch(spec,'tail1',k)},
 ears:{name:'Уши',test:spec=>spec.nodes.some(n=>n.id==='earL'),apply:(spec,k)=>{for(const id of ['earL','earR'])stretchBranch(spec,id,k);return spec;}},
 hunch:{name:'Сутулость',test:spec=>spec.nodes.some(n=>n.id==='chest')&&spec.nodes.some(n=>n.id==='spine'),delta:true,apply:(spec,degrees)=>{const spine=spec.nodes.find(n=>n.id==='spine');return rotateBranch(spec,'chest',spine.p,degrees);}},
};
// Keep the character standing on the floor after proportion changes.
export function groundSpec(spec){const low=Math.min(...spec.nodes.filter(n=>!n.empty).map(n=>n.p[1]-n.r));if(Math.abs(low)>1e-4)for(const n of spec.nodes)n.p[1]=Math.round((n.p[1]-low)*1e4)/1e4;return spec;}
export function reflectedLabel(label){
 const sides={лев:'прав',прав:'лев'};
 return label.replace(/^(лев|прав)(?=ое|ая|ый|ую|ого|ой|ые|ых)/i,word=>{
  const opposite=sides[word.toLowerCase()];
  return word[0]===word[0].toUpperCase()?opposite[0].toUpperCase()+opposite.slice(1):opposite;
 }).replace(/ [ЛП]$/,suffix=>suffix===' Л'?' П':' Л');
}

function reflectedNode(source,id,parent){
 const copy={...source,id,parent,label:reflectedLabel(source.label),p:[-source.p[0],...source.p.slice(1)]};
 if(source.orientation)copy.orientation=mirrorRotation(source.orientation);
 if(source.joint==='hinge'&&source.hingeAxis==='z'){
  copy.hingeMin=-source.hingeMax;copy.hingeMax=-source.hingeMin;
 }
 return copy;
}

function applyMirror(spec,pairs){
 const replaced=new Set(pairs.values());
 const byId=new Map(spec.nodes.map(n=>[n.id,n]));
 const sourceNodes=[...pairs.keys()].map(id=>byId.get(id));
 for(const n of sourceNodes){
  const parent=pairs.get(n.parent)??(byId.has(mirrorId(n.parent))?mirrorId(n.parent):n.parent);
  byId.set(pairs.get(n.id),reflectedNode(n,pairs.get(n.id),parent));
 }
 spec.nodes=[...byId.values()];
 if(spec.sculpt){
  const source=spec.sculpt.filter(b=>pairs.has(b.part));
  spec.sculpt=spec.sculpt.filter(b=>!replaced.has(b.part));
  for(const b of source)spec.sculpt.push({...b,part:pairs.get(b.part),p:[-b.p[0],...b.p.slice(1)]});
  if(spec.sculpt.length>600)throw new Error('Слишком много мазков в отражённых ветвях');
 }
 return normalizeRagdollSpec(spec);
}

// Mirror existing paired sides, retaining independent detail on the target side.
export function symmetrize(spec,from='L'){
 const side=spec.nodes.filter(n=>n.id.endsWith(from));
 if(!side.length)throw new Error('На этой стороне ещё нет парных костей');
 return applyMirror(spec,new Map(side.map(n=>[n.id,mirrorId(n.id)])));
}

// Create a mirror for an unpaired branch and give both sides stable L/R IDs.
export function mirrorCreatureBranch(spec,id){
 const root=spec.nodes.find(n=>n.id===id);
 if(!root?.parent)throw new Error('Выберите отдельную ветвь');
 const ids=new Set(descendants(spec,id)),branch=spec.nodes.filter(n=>ids.has(n.id));
 if(branch.some(n=>ids.has(mirrorId(n.id))))throw new Error('В ветви уже есть обе стороны. Выберите одну сторону.');
 const offAxis=branch.find(n=>Math.abs(n.p[0])>=.002);
 if(!offAxis&&!mirrorId(root.id))throw new Error('Сдвиньте ветвь в сторону от оси X=0');
 const side=mirrorId(root.id)?root.id.slice(-1):offAxis.p[0]<0?'L':'R';
 const used=new Set(spec.nodes.map(n=>n.id)),renamed=new Map(),pairs=new Map();
 for(const n of branch){
  let key=n.id;
  if(!mirrorId(key)){
   const stem=key.slice(0,27);let index=0;
   do{key=stem+(index||'')+side;index++;}while(used.has(key)||used.has(mirrorId(key)));
   renamed.set(n.id,key);used.add(key);used.add(mirrorId(key));
  }
  pairs.set(key,mirrorId(key));
 }
 for(const n of spec.nodes){
  n.id=renamed.get(n.id)??n.id;
  n.parent=renamed.get(n.parent)??n.parent;
 }
 for(const b of spec.sculpt??[])b.part=renamed.get(b.part)??b.part;
 return {spec:applyMirror(spec,pairs),selected:renamed.get(id)??id};
}

