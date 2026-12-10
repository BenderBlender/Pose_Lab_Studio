import * as THREE from 'three';

// Casual sculpting for generated skins: each brush stroke drops small blobs
// (volume added or carved) that live in the part's own frame, so the skin can
// be rebuilt with them in any pose and from any settings. No vertex pushing,
// nothing to break when the mesh changes.
export const SCULPT_LIMIT=600;
export const BRUSHES={add:'Добавить объём',carve:'Убрать объём',erase:'Стереть лепку'};
export function validateSculpt(sculpt){
 if(sculpt===undefined)return undefined;if(!Array.isArray(sculpt)||sculpt.length>SCULPT_LIMIT)throw new Error('Слишком много мазков лепки');
 const out=[];for(const b of sculpt){if(typeof b?.part!=='string'||!Array.isArray(b.p)||b.p.length!==3||!b.p.every(v=>Number.isFinite(v)&&Math.abs(v)<=3)||!(b.r>=.004&&b.r<=.4)||!(b.k===1||b.k===-1))throw new Error('Некорректный мазок лепки');out.push({part:b.part,p:b.p.map(v=>Math.round(v*1e4)/1e4),r:Math.round(b.r*1e4)/1e4,k:b.k});}
 return out.length?out:undefined;
}
// One blob from a brush contact: pushed slightly under the surface to add,
// slightly above it to carve.
export function blobAt(point,normal,{mode,size,strength}){
 const r=size*(.55+.45*strength),offset=mode==='carve'?size*.35:-size*.35;
 return {centre:point.clone().addScaledVector(normal,offset),r,k:mode==='carve'?-1:1};
}
export function sculptControls(host,{get,set,getBrush,setBrush,clear}){
 host.classList.add('sculpt-controls');host.replaceChildren();
 const modes=document.createElement('div');modes.className='sculpt-modes';
 for(const [id,name]of Object.entries(BRUSHES)){const b=document.createElement('button');b.type='button';b.dataset.brush=id;b.textContent=name;b.onclick=()=>{setBrush({...getBrush(),mode:id});refresh();};modes.append(b);}
 const size=slider('Размер кисти',.015,.15,.005,v=>Math.round(v*1000)+' мм'),strength=slider('Сила',.2,1,.05,v=>Math.round(v*100)+'%');
 size.input.oninput=()=>{size.out.textContent=size.fmt(Number(size.input.value));setBrush({...getBrush(),size:Number(size.input.value)});};
 strength.input.oninput=()=>{strength.out.textContent=strength.fmt(Number(strength.input.value));setBrush({...getBrush(),strength:Number(strength.input.value)});};
 const actions=document.createElement('div');actions.className='staging-actions';const reset=document.createElement('button');reset.type='button';reset.textContent='Сбросить лепку';reset.onclick=()=>clear();const count=document.createElement('span');count.className='note sculpt-count';actions.append(reset);
 host.append(modes,size.label,size.input,strength.label,strength.input,actions,count);
 function slider(text,min,max,step,fmt){const label=document.createElement('label');label.className='range-label';label.textContent=text;const out=document.createElement('output');label.append(out);const input=document.createElement('input');input.type='range';input.min=min;input.max=max;input.step=step;return {label,input,out,fmt};}
 function refresh(){const brush=getBrush();for(const b of modes.querySelectorAll('[data-brush]'))b.classList.toggle('active',b.dataset.brush===brush.mode);size.input.value=brush.size;size.out.textContent=size.fmt(brush.size);strength.input.value=brush.strength;strength.out.textContent=strength.fmt(brush.strength);const n=get()?.length??0;count.textContent=n?`Мазков: ${n}`:'Кисть работает по скину: тяни по поверхности.';reset.disabled=!n;}
 refresh();return {refresh};
}
// Pointer strokes over a skinned mesh. `locate(event)` returns {point, normal,
// part, local} or null; `commit(blobs)` receives the finished stroke.
export class SculptStroke{
 constructor(canvas,{enabled,locate,preview,commit,getBrush,eraseAt}){
  Object.assign(this,{canvas,enabled,locate,preview,commit,getBrush,eraseAt});this.stroke=null;
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0||!this.enabled())return;const hit=this.locate(e);if(!hit)return;e.preventDefault();e.stopImmediatePropagation();this.stroke={pointer:e.pointerId,blobs:[],last:null,erased:0,timer:0};canvas.setPointerCapture(e.pointerId);this.dab(hit);},true);
  canvas.addEventListener('pointermove',e=>{if(this.stroke?.pointer!==e.pointerId)return;e.stopImmediatePropagation();const hit=this.locate(e);if(hit)this.dab(hit);},true);
  for(const name of ['pointerup','pointercancel'])canvas.addEventListener(name,e=>{if(this.stroke?.pointer!==e.pointerId)return;e.stopImmediatePropagation();const s=this.stroke;this.stroke=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);this.commit(s.blobs,s.erased);},true);
 }
 dab(hit){
  const s=this.stroke,brush=this.getBrush(),spacing=brush.size*.45;
  if(s.last&&s.last.distanceTo(hit.point)<spacing)return;s.last=hit.point.clone();
  if(brush.mode==='erase'){s.erased+=this.eraseAt?.(hit,brush.size)??0;}
  else{const blob=blobAt(hit.point,hit.normal,brush);s.blobs.push({part:hit.part,p:hit.toLocal(blob.centre).toArray(),r:blob.r,k:blob.k});}
  const now=performance.now();if(now-s.timer>220){s.timer=now;this.preview?.(s.blobs,s.erased);}
 }
}
// Hit on a generated skin → brush contact in the owning part's frame.
export function locateOnSkin(raycaster,skin,partFrame){
 const hit=raycaster.intersectObject(skin.mesh,false)[0];if(!hit||!hit.face)return null;
 const partId=skin.partIds[skin.dominant[hit.face.a]],frame=partFrame(partId);if(!frame)return null;
 const normal=hit.face.normal.clone().normalize();
 return {point:hit.point,normal,part:partId,toLocal:p=>p.clone().sub(frame.position).applyQuaternion(frame.quaternion.clone().invert())};
}
export const brushState=()=>({mode:'add',size:.05,strength:.7});
