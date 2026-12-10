import * as THREE from 'three';
import {PARTS,PRESETS,forwardKinematics} from './rig.js';
import {createPartVisual,disposeVisual,showJoint,jointRadius} from './models.js';
import {BODY_TYPES,SEXES,BODY_SLIDERS,BUILDS,REF,defaultBody,typicalBody,validateBody,bodyFromProfile,humanParts,ageLabel} from './body-model.js';
import {CHARACTER_PROFILES} from './characters.js';
import './body-panel.css';

const HUMAN=p=>!['octopus','spider','custom'].includes(p);
const cm=m=>Math.round(m*100);
const percent=v=>{const d=Math.round((v-1)*100);return d===0?'как обычно':(d>0?'+':'−')+Math.abs(d)+'%';};
// Track fill from the «как обычно» point (or the start) to the value.
function paint(input,origin=null){const min=+input.min,max=+input.max,v=+input.value,at=x=>((x-min)/(max-min)*100).toFixed(2)+'%';input.style.setProperty('--from',at(origin??min));input.style.setProperty('--to',at(v));if(origin!==null&&v<origin){input.style.setProperty('--from',at(v));input.style.setProperty('--to',at(origin));}}

// «Тело»: quick setup of a man, woman or child of any age, with a live preview.
// Edits go to the active figure as `config.body`; the pose is kept.
export class BodyPanel{
 constructor({project,record,persist,changed,host}){
  Object.assign(this,{project,record,persist,changed});this.view=project.view;
  const section=document.createElement('section');section.className='inspector-section body-section';section.id='body-section';
  section.innerHTML=`<div class="section-heading"><h2>Тело</h2><span class="small-tag" id="body-summary"></span></div>
  <div class="body-card">
   <div class="body-preview"><canvas aria-label="Предпросмотр тела"></canvas><div class="body-ruler" aria-hidden="true"><i></i><span></span></div></div>
   <div class="segmented" role="radiogroup" aria-label="Тип тела">${Object.entries(BODY_TYPES).map(([k,v])=>`<button type="button" role="radio" data-type="${k}">${v}</button>`).join('')}</div>
   <div class="body-child">
    <div class="segmented compact" role="radiogroup" aria-label="Ребёнок">${Object.entries(SEXES).map(([k,v])=>`<button type="button" role="radio" data-sex="${k}">${v}</button>`).join('')}</div>
    <label class="body-row" for="body-age"><span>Возраст</span><output id="body-age-value"></output></label><input id="body-age" type="range" min="1" max="17" step="1">
   </div>
   <label class="body-row" for="body-height"><span>Рост</span><output id="body-height-value"></output></label><input id="body-height" type="range" step="0.01">
   <div class="body-chips" role="group" aria-label="Телосложение">${Object.entries(BUILDS).map(([k,v])=>`<button type="button" data-build="${k}">${v.label}</button>`).join('')}</div>
   <details class="body-more"><summary>Пропорции</summary>${BODY_SLIDERS.map(s=>`<label class="body-row" for="body-${s.key}"><span>${s.label}</span><output id="body-${s.key}-value"></output></label><input id="body-${s.key}" type="range" min="${s.min}" max="${s.max}" step="0.01"><div class="body-ends"><span>${s.hint[0]}</span><span>${s.hint[1]}</span></div>`).join('')}</details>
   <button type="button" class="body-reset">Вернуть обычные пропорции</button>
  </div>`;
  host.before(section);this.section=section;const $=s=>section.querySelector(s);this.$=$;
  try{$('.body-more').open=localStorage.getItem('pose-lab-body-more')==='1';}catch{}
  $('.body-more').ontoggle=()=>{try{localStorage.setItem('pose-lab-body-more',$('.body-more').open?'1':'0');}catch{}};
  section.querySelectorAll('[data-type]').forEach(b=>b.onclick=()=>{const cur=this.body;this.commit(defaultBody(b.dataset.type,{sex:cur.sex,age:cur.type==='child'?cur.age:b.dataset.type==='child'?6:cur.age}));});
  section.querySelectorAll('[data-sex]').forEach(b=>b.onclick=()=>{const cur=this.body;this.commit({...cur,sex:b.dataset.sex,height:+typicalBody('child',b.dataset.sex,cur.age).height.toFixed(3)});});
  section.querySelectorAll('[data-build]').forEach(b=>b.onclick=()=>{const {label,...values}=BUILDS[b.dataset.build];this.commit({...this.body,...values});});
  $('.body-reset').onclick=()=>{const cur=this.body;this.commit(defaultBody(cur.type,{sex:cur.sex,age:cur.age}));};
  // Sliders: the preview follows every move, the figure updates shortly after,
  // and one undo step covers the whole gesture.
  const slide=(input,read)=>{input.addEventListener('pointerdown',()=>this.begin());input.addEventListener('keydown',e=>{if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&/^(Arrow|Page|Home|End)/.test(e.key))this.begin();});input.oninput=()=>this.update(read(+input.value));input.onchange=()=>this.flush();};
  slide($('#body-age'),age=>({...this.body,age,height:+typicalBody('child',this.body.sex,age).height.toFixed(3)}));
  slide($('#body-height'),height=>({...this.body,height}));
  for(const s of BODY_SLIDERS)slide($('#body-'+s.key),v=>({...this.body,[s.key]:v}));
  this.setupPreview();this.sync();
 }
 get actor(){return this.project.actors.get(this.project.activeId);}
 // The body of the active figure; old figures get one from their profile.
 get body(){const a=this.actor,c=a.config;return c.body?structuredClone(c.body):bodyFromProfile(c.profile,{scale:c.scale,width:c.width,head:c.head,height:REF.height*(CHARACTER_PROFILES[c.profile]?.height??1)});}
 begin(){if(this.gesture)return;this.gesture=true;this.record();}
 update(body){this.pending=validateBody(body);this.render(this.pending);clearTimeout(this.timer);this.timer=setTimeout(()=>this.apply(),160);}
 flush(){clearTimeout(this.timer);this.apply();this.gesture=false;this.persist();}
 commit(body){this.record();this.pending=validateBody(body);this.apply();this.persist();}
 apply(){const body=this.pending;if(!body)return;this.pending=null;try{const id=this.project.activeId,old=this.actor.name;this.project.configureActor(id,{body});
  // A generated name («Взрослый 2») follows the body; a name typed by the user stays.
  const auto=/^(Взрослый|Мужчина|Женщина|Девушка|Ребёнок|Подросток|Высокий|Крепкий|Мальчик|Девочка) (\d+)$/.exec(old);if(auto){const a=this.project.actors.get(id);a.name=`${body.type==='child'?SEXES[body.sex]:BODY_TYPES[body.type]} ${auto[2]}`;}
  this.changed();}catch(error){console.warn(error);}this.sync();}
 sync(){
  const a=this.actor,human=!!a&&HUMAN(a.config.profile)&&!a.rig.creature;this.section.hidden=!human;document.getElementById('size-sliders')?.toggleAttribute('hidden',human);if(!human)return;
  const b=this.pending??this.body,t=typicalBody(b.type,b.sex,b.age),$=this.$;
  this.section.querySelectorAll('[data-type]').forEach(x=>x.setAttribute('aria-checked',String(x.dataset.type===b.type)));
  this.section.querySelectorAll('[data-sex]').forEach(x=>x.setAttribute('aria-checked',String(x.dataset.sex===b.sex)));
  $('.body-child').hidden=b.type!=='child';
  const age=$('#body-age');age.value=b.age;$('#body-age-value').textContent=ageLabel(b.age);paint(age);
  const h=$('#body-height');h.min=b.type==='child'?Math.max(.5,+(t.height*.8).toFixed(2)):1.4;h.max=b.type==='child'?Math.min(2.1,+(t.height*1.2).toFixed(2)):2.15;h.value=b.height;$('#body-height-value').textContent=cm(b.height)+' см';paint(h,null);
  for(const s of BODY_SLIDERS){const input=$('#body-'+s.key);input.value=b[s.key];$('#body-'+s.key+'-value').textContent=percent(b[s.key]);paint(input,1);}
  for(const [key,v] of Object.entries(BUILDS))this.section.querySelector(`[data-build="${key}"]`).classList.toggle('active',['build','shoulders','hips'].every(k=>Math.abs(b[k]-v[k])<.005));
  const summary=`${b.type==='child'?(b.sex==='female'?'Девочка':'Мальчик')+' · '+ageLabel(b.age):BODY_TYPES[b.type]} · ${cm(b.height)} см`;$('#body-summary').textContent=summary;const card=document.querySelector('.model-card p');if(card)card.textContent=summary;
  this.render(b);
 }
 setupPreview(){
  const canvas=this.$('canvas');this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));this.renderer.outputColorSpace=THREE.SRGBColorSpace;
  this.scene=new THREE.Scene();this.scene.add(new THREE.HemisphereLight('#f4f6ee','#4a564d',1.6));const key=new THREE.DirectionalLight('#ffffff',2.1);key.position.set(-1.5,3,3);this.scene.add(key);const rim=new THREE.DirectionalLight('#dfe9ff',.8);rim.position.set(2,2,-2);this.scene.add(rim);
  this.material=new THREE.MeshStandardMaterial({color:'#ecebe4',roughness:.48,metalness:0});
  // A fixed scale (2.1 m in view): a toddler looks small next to the ruler.
  this.camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,20);this.camera.position.set(1.15,1.05,3.1);this.camera.lookAt(0,1.0,0);
  const shadow=new THREE.Mesh(new THREE.CircleGeometry(.32,48),new THREE.MeshBasicMaterial({color:'#000',transparent:true,opacity:.22,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.scale.set(1,.55,1);this.scene.add(shadow);this.shadow=shadow;
  this.figure=new THREE.Group();this.scene.add(this.figure);
  new ResizeObserver(()=>{this.resize();this.render(this.lastBody,true);}).observe(this.$('.body-preview'));
 }
 resize(height=REF.height){const box=this.$('.body-preview'),w=box.clientWidth,h=box.clientHeight;if(!w||!h)return false;this.renderer.setSize(w,h,false);const half=Math.max(.62,height*.58),aspect=w/h;Object.assign(this.camera,{left:-half*aspect,right:half*aspect,top:half,bottom:-half});this.camera.updateProjectionMatrix();return true;}
 render(body,force=false){
  if(!body||!this.renderer||this.section.hidden)return;const variant=this.view.variant==='block'?'block':'anatomical',key=JSON.stringify([body,variant]);this.lastBody=body;if(!force&&key===this.key)return;this.key=key;
  cancelAnimationFrame(this.frame);this.frame=requestAnimationFrame(()=>{
   if(!this.resize(body.height))return;
   for(const child of [...this.figure.children]){this.figure.remove(child);disposeVisual(child);}
   const {parts}=humanParts(PARTS,body),neutral=PRESETS.neutral,frame={root:[...parts[0].p],rotations:Object.fromEntries(parts.map(d=>[d.id,new THREE.Quaternion().setFromEuler(new THREE.Euler(...(neutral.rot[d.id]??[0,0,0]).map(x=>x*Math.PI/180),d.rotationOrder??'XYZ')).toArray()]))};
   const fk=forwardKinematics(frame,parts);
   for(const d of parts){const g=createPartVisual(d,variant,this.material),t=fk.get(d.id);g.position.copy(t.position);g.quaternion.copy(t.quaternion);this.figure.add(g);
    if(variant==='anatomical'&&d.parent&&showJoint(d)){const ball=new THREE.Mesh(new THREE.SphereGeometry(jointRadius(d),24,16),this.material);ball.scale.set(...(d.jointScale??[1,1,1]));ball.position.copy(new THREE.Vector3(...d.anchor).sub(new THREE.Vector3(...d.p)).applyQuaternion(t.quaternion).add(t.position));this.figure.add(ball);}}
   // Stand on the floor line whatever the proportions.
   const box=new THREE.Box3().setFromObject(this.figure);this.figure.position.y=-box.min.y;const mid=Math.max(.62,body.height*.58);this.camera.position.set(1.15,mid,3.1);this.camera.lookAt(0,mid*.97,0);this.shadow.scale.set(Math.max(.5,(box.max.x-box.min.x)*1.4),.55*Math.max(.5,(box.max.x-box.min.x)*1.4),1);
   this.renderer.render(this.scene,this.camera);
   const top=new THREE.Vector3(0,body.height,0).project(this.camera),ground=new THREE.Vector3(0,0,0).project(this.camera),h=this.$('.body-preview').clientHeight,ruler=this.$('.body-ruler');
   const y1=(1-top.y)/2*h,y0=(1-ground.y)/2*h;ruler.style.top=y1+'px';ruler.style.height=Math.max(0,y0-y1)+'px';ruler.querySelector('span').textContent=cm(body.height)+' см';
  });
 }
}
