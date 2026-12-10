import * as THREE from 'three';
import {mirrorId} from './ragdoll-builder.js';
import {baseLimits} from './project.js';
import {partAxis} from './physics.js';
import './rig-editor.css';

// Ragdoll-style manipulator modes for the scene: «Форма» edits the contact
// shape of the selected part with a gizmo, «Пределы» shows and edits the joint
// ranges as coloured sectors at the joint. Tweaks live in the actor config.
const AXIS_COLORS=['#e5775f','#9bd56b','#6fb0e8'],AXIS_NAMES=['X · сгиб вперёд-назад','Y · скручивание','Z · наклон вбок'];
const rad=Math.PI/180;
const AXES=[new THREE.Vector3(1,0,0),new THREE.Vector3(0,1,0),new THREE.Vector3(0,0,1)];
// Direction of a segment from its joint, in the body frame (rest = world frame).
function segmentDirection(def){const d=new THREE.Vector3(...def.p).sub(new THREE.Vector3(...(def.anchor??def.p)));return d.lengthSq()<1e-10?new THREE.Vector3(0,1,0):d.normalize();}
function fan(positions,centre,points){for(let i=0;i<points.length-1;i++)positions.push(...centre,...points[i].toArray(),...points[i+1].toArray());}
// Fan of a joint range: the segment direction swept about one axis of the
// parent frame. The twist axis (along the segment) is drawn as a ring instead.
function sector(radius,from,to,axis,dir){
 const steps=Math.max(2,Math.ceil(Math.abs(to-from)/4)),positions=[];
 if(axis===1){const base=dir.clone().multiplyScalar(radius*.75),perp=new THREE.Vector3(0,0,1).cross(dir).lengthSq()<1e-6?new THREE.Vector3(1,0,0):new THREE.Vector3(0,0,1).projectOnPlane(dir).normalize();
  const points=[];for(let i=0;i<=steps;i++){const t=(from+(to-from)*i/steps)*rad;points.push(perp.clone().applyAxisAngle(dir,t).multiplyScalar(radius*.45).add(base));}fan(positions,base.toArray(),points);}
 else{const points=[];for(let i=0;i<=steps;i++){const t=(from+(to-from)*i/steps)*rad;points.push(dir.clone().applyAxisAngle(AXES[axis],t).multiplyScalar(radius));}fan(positions,[0,0,0],points);}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.computeVertexNormals();return g;
}
function cone(radius,angle,dir){const steps=48,positions=[],perp=new THREE.Vector3(0,0,1).cross(dir).lengthSq()<1e-6?new THREE.Vector3(1,0,0):new THREE.Vector3(0,0,1).projectOnPlane(dir).normalize(),edge=dir.clone().applyAxisAngle(perp,angle*rad).multiplyScalar(radius);const points=[];for(let i=0;i<=steps;i++)points.push(edge.clone().applyAxisAngle(dir,i/steps*Math.PI*2));fan(positions,[0,0,0],points);const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.computeVertexNormals();return g;}
function shapeWire(def){
 const [x,y,z]=def.size;let g;
 if(['limb','neck','clavicle'].includes(def.shape))g=new THREE.CapsuleGeometry(x,Math.max(.01,2*(y-x)),4,14);
 else if(def.shape==='sphere')g=new THREE.SphereGeometry(x,14,10);
 else g=new THREE.BoxGeometry(2*(def.exact?x:x*.82),2*(def.exact?y:y*.84),2*(def.exact?z:z*.82));
 const wire=new THREE.LineSegments(new THREE.EdgesGeometry(g,25),new THREE.LineBasicMaterial({color:'#ffd36b',depthTest:false,transparent:true,opacity:.9}));g.dispose();wire.renderOrder=9;
 const axis=partAxis(def);if(axis)wire.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(...axis).normalize());
 wire.position.set(...(def.colliderOffset??[0,0,0]));return wire;
}
const mirrorLimits=l=>l&&{...(l.bounds?{bounds:[l.bounds[0],[-l.bounds[1][1],-l.bounds[1][0]],[-l.bounds[2][1],-l.bounds[2][0]]]}:{}),...(l.hinge?{hinge:[...l.hinge]}:{}),...(l.angle!==undefined?{angle:l.angle}:{})};
const mirrorShape=s=>s&&{...(s.scale?{scale:[...s.scale]}:{}),...(s.offset?{offset:[-s.offset[0],s.offset[1],s.offset[2]]}:{})};

export class RigEditor{
 constructor({project,view,record,persist,changed,toast,getTool,getSelected}){
  Object.assign(this,{project,view,record,persist,changed,toast,getTool,getSelected});
  this.overlay=new THREE.Group();this.overlay.userData.editorOverlay=true;this.overlay.visible=false;view.scene.add(this.overlay);
  this.handle=new THREE.Object3D();view.scene.add(this.handle);this.symmetry=true;this.signature='';
  this.section=document.createElement('section');this.section.className='inspector-section rig-editor';this.section.hidden=true;
  this.section.innerHTML=`<div class="section-heading"><h2 id="re-title">Сустав и форма</h2><label class="re-symmetry" title="Повторять правки на зеркальной части"><input id="re-symmetry" type="checkbox" checked> симметрично</label></div>
   <div id="re-limits"><p class="note re-hint">Цветные секторы в сцене — допустимые повороты сустава. Белая линия — текущее положение.</p><div id="re-limit-rows"></div><div class="staging-actions"><button id="re-limit-lock" title="Запретить любое вращение в этом суставе">Зафиксировать</button><button id="re-limit-reset">Сбросить пределы</button></div></div>
   <div id="re-shape"><p class="note re-hint">Жёлтый контур — форма столкновений части. Гизмо: тянуть — сдвиг, рамка — размер.</p><div class="re-grid"><label>Размер X<input id="re-sx" type="range" min="25" max="400" step="5"></label><label>Размер Y<input id="re-sy" type="range" min="25" max="400" step="5"></label><label>Размер Z<input id="re-sz" type="range" min="25" max="400" step="5"></label></div><div class="re-grid"><label>Сдвиг X, м<input id="re-ox" type="number" min="-0.5" max="0.5" step="0.005"></label><label>Сдвиг Y, м<input id="re-oy" type="number" min="-0.5" max="0.5" step="0.005"></label><label>Сдвиг Z, м<input id="re-oz" type="number" min="-0.5" max="0.5" step="0.005"></label></div><div class="staging-actions"><button id="re-gizmo-mode">Гизмо: сдвиг</button><button id="re-shape-reset">Сбросить форму</button></div></div>`;
  document.getElementById('inspector-page-object')?.append(this.section);
  this.$('re-symmetry').onchange=e=>this.symmetry=e.target.checked;
  for(const key of ['sx','sy','sz']){this.$('re-'+key).oninput=()=>this.applyShape(false);this.$('re-'+key).onchange=()=>this.applyShape(true);this.$('re-'+key).onpointerdown=()=>this.begin();}
  for(const key of ['ox','oy','oz']){this.$('re-'+key).onchange=()=>{this.begin();this.applyShape(true);};}
  this.$('re-shape-reset').onclick=()=>{this.begin();this.commitShape(null);};
  this.$('re-limit-reset').onclick=()=>{this.begin();this.commitLimits(null);};
  this.$('re-limit-lock').onclick=()=>{const l=this.currentLimits();if(!l)return;this.begin();this.commitLimits(l.hinge?{hinge:[0,0]}:l.angle!==undefined?{angle:0}:{bounds:[[0,0],[0,0],[0,0]]});};
  this.$('re-gizmo-mode').onclick=()=>{this.gizmoMode=this.gizmoMode==='scale'?'translate':'scale';this.$('re-gizmo-mode').textContent=this.gizmoMode==='scale'?'Гизмо: размер':'Гизмо: сдвиг';this.attachGizmo();};
  this.gizmoMode='translate';
 }
 $(id){return this.section.querySelector('#'+id);}
 get actor(){return this.project.actors.get(this.project.activeId);}
 part(){const p=this.project.rig.parts.get(this.getSelected());return p?.def.empty&&this.getTool()==='shape'?null:p;}
 // One undo step per slider gesture or button press.
 begin(){if(this.editing)return;this.editing=true;this.record();}
 end(){this.editing=false;this.persist();this.changed();}
 currentLimits(){const p=this.part();if(!p)return null;const l=this.actor.config.limits?.[p.def.id]??{},base=baseLimits(this.actor,p.def.id);return {bounds:l.bounds??base.bounds,hinge:l.hinge??base.hinge,angle:l.angle??base.angle};}
 commitLimits(limits){
  const p=this.part();if(!p)return;const id=p.def.id;
  this.project.setPartOverride(this.actor.id,id,{limits});
  const twin=this.symmetry&&mirrorId(id);if(twin&&p.def.parent&&this.project.rig.parts.has(twin))this.project.setPartOverride(this.actor.id,twin,{limits:mirrorLimits(limits)});
  this.end();this.refresh(true);
 }
 commitShape(shape){
  const p=this.part();if(!p)return;const id=p.def.id;
  this.project.setPartOverride(this.actor.id,id,{shape});
  const twin=this.symmetry&&mirrorId(id);if(twin&&this.project.rig.parts.has(twin))this.project.setPartOverride(this.actor.id,twin,{shape:mirrorShape(shape)});
  this.end();this.refresh(true);
 }
 readShapeInputs(){return {scale:['sx','sy','sz'].map(k=>Number(this.$('re-'+k).value)/100),offset:['ox','oy','oz'].map(k=>Number(this.$('re-'+k).value)||0)};}
 applyShape(commit){const p=this.part();if(!p)return;const shape=this.readShapeInputs();if(commit)this.commitShape(shape);else{this.project.rig.setShape(p.def.id,shape);this.signature='';this.view.invalidate?.();}}
 // Gizmo in the scene: the handle sits at the collider centre in the body frame.
 attachGizmo(){
  const p=this.part(),tool=this.getTool();
  if(!p||tool!=='shape'){if(this.view.gizmo.object===this.handle)this.view.gizmo.detach();return;}
  this.syncHandle();this.view.gizmo.setMode(this.gizmoMode);this.view.gizmo.setSpace('local');this.view.gizmo.attach(this.handle);
 }
 syncHandle(){const p=this.part();if(!p)return;const q=new THREE.Quaternion().copy(p.body.rotation());this.handle.quaternion.copy(q);this.handle.position.copy(p.body.translation()).add(new THREE.Vector3(...(p.def.colliderOffset??[0,0,0])).applyQuaternion(q));this.handle.scale.set(...(p.def.shapeScale??[1,1,1]));}
 // Called from the shared gizmo handlers in main.js.
 gizmoStart(){this.begin();}
 gizmoChange(){
  const p=this.part();if(!p)return;const q=new THREE.Quaternion().copy(p.body.rotation()).invert();
  const offset=this.handle.position.clone().sub(p.body.translation()).applyQuaternion(q).toArray().map(v=>Math.max(-.5,Math.min(.5,v))),scale=this.handle.scale.toArray().map(v=>Math.max(.25,Math.min(4,v)));
  ['ox','oy','oz'].forEach((k,i)=>this.$('re-'+k).value=offset[i].toFixed(3));['sx','sy','sz'].forEach((k,i)=>this.$('re-'+k).value=Math.round(scale[i]*100));
  this.project.rig.setShape(p.def.id,{scale,offset});this.signature='';this.view.invalidate?.();
 }
 gizmoEnd(){this.commitShape(this.readShapeInputs());}
 renderLimitRows(){
  const rows=this.$('re-limit-rows');rows.replaceChildren();const l=this.currentLimits(),angles=this.project.rig.jointAngles(this.getSelected());if(!l)return;
  const row=(label,color,min,max,current,onChange)=>{const div=document.createElement('div');div.className='re-row';div.innerHTML=`<div class="re-row-head"><span class="re-axis" style="--c:${color}">${label}</span><output>сейчас ${Math.round(current)}°</output></div><div class="re-row-body"><input type="number" min="-180" max="180" step="5" value="${Math.round(min)}" aria-label="Минимум"><span class="re-bar"><i style="left:${(min+180)/3.6}%;width:${(max-min)/3.6}%"></i><b style="left:${(Math.max(-180,Math.min(180,current))+180)/3.6}%"></b></span><input type="number" min="-180" max="180" step="5" value="${Math.round(max)}" aria-label="Максимум"></div>`;const [a,b]=div.querySelectorAll('input');const fire=()=>{this.begin();onChange(Math.min(Number(a.value),Number(b.value)),Math.max(Number(a.value),Number(b.value)));};a.onchange=fire;b.onchange=fire;rows.append(div);};
  if(l.hinge){const axis=this.part().def.hingeAxis;row(axis&&Math.abs(axis[2])>Math.abs(axis[0])?'Z · шарнир':'X · шарнир',AXIS_COLORS[axis&&Math.abs(axis[2])>Math.abs(axis[0])?2:0],l.hinge[0],l.hinge[1],angles?.hinge??0,(min,max)=>this.commitLimits({hinge:[min,max]}));}
  else if(l.angle!==undefined){const div=document.createElement('div');div.className='re-row re-cone';div.innerHTML=`<span class="re-axis" style="--c:${AXIS_COLORS[1]}">Конус</span><input type="range" min="0" max="180" step="1" value="${Math.round(l.angle)}" aria-label="Угол конуса"><output>${Math.round(l.angle)}° · сейчас ${Math.round(angles?.angle??0)}°</output>`;const input=div.querySelector('input');input.onpointerdown=()=>this.begin();input.oninput=()=>{div.querySelector('output').textContent=input.value+'°';this.project.rig.setLimits(this.getSelected(),{angle:Number(input.value)});this.signature='';};input.onchange=()=>this.commitLimits({angle:Number(input.value)});rows.append(div);}
  else if(l.bounds){l.bounds.forEach((range,i)=>row(AXIS_NAMES[i],AXIS_COLORS[i],range[0],range[1],angles?.bounds?.[i]??0,(min,max)=>{const bounds=l.bounds.map(r=>[...r]);bounds[i]=[min,max];this.commitLimits({bounds});}));}
 }
 refresh(force=false){
  const p=this.part(),tool=this.getTool(),active=p&&(tool==='shape'||tool==='limit');
  this.section.hidden=!p||!(tool==='shape'||tool==='limit');
  if(!active){this.overlay.visible=false;this.attachGizmo();this.signature='';return;}
  const config=this.actor.config,signature=JSON.stringify([p.def.id,tool,config.shapes?.[p.def.id],config.limits?.[p.def.id],p.def.size,p.def.colliderOffset]);
  this.$('re-limits').hidden=tool!=='limit';this.$('re-shape').hidden=tool!=='shape';
  if(force||signature!==this.signature){
   this.signature=signature;this.$('re-title').textContent=(tool==='limit'?'Пределы · ':'Форма · ')+p.def.label;
   const twin=mirrorId(p.def.id);this.$('re-symmetry').parentElement.hidden=!(twin&&this.project.rig.parts.has(twin));
   const shape=config.shapes?.[p.def.id]??{};['sx','sy','sz'].forEach((k,i)=>this.$('re-'+k).value=Math.round((shape.scale?.[i]??1)*100));['ox','oy','oz'].forEach((k,i)=>this.$('re-'+k).value=(shape.offset?.[i]??0).toFixed(3));
   this.$('re-limit-lock').disabled=!p.def.parent;this.$('re-limit-reset').disabled=!p.def.parent;
   if(tool==='limit')this.renderLimitRows();
   this.rebuildOverlay(p,tool);this.attachGizmo();
  }
  this.updateOverlay(p);
 }
 rebuildOverlay(p,tool){
  for(const child of [...this.overlay.children]){this.overlay.remove(child);child.geometry?.dispose();child.material?.dispose();}
  this.overlay.visible=true;this.wire=shapeWire(p.def);this.overlay.add(this.wire);
  this.sectors=null;this.current=null;
  if(tool!=='limit'||!p.def.parent)return;
  const l=this.currentLimits(),r=Math.max(.07,Math.max(...p.def.size)*1.15),group=new THREE.Group(),dir=segmentDirection(p.def);this.segmentDir=dir;
  const mesh=(g,color)=>{const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color,transparent:true,opacity:.2,side:THREE.DoubleSide,depthTest:false,depthWrite:false}));m.renderOrder=8;group.add(m);const edge=new THREE.LineSegments(new THREE.EdgesGeometry(g,1),new THREE.LineBasicMaterial({color,depthTest:false,transparent:true,opacity:.9}));edge.renderOrder=9;group.add(edge);};
  if(l.hinge){const axis=p.def.hingeAxis,z=axis&&Math.abs(axis[2])>Math.abs(axis[0]);mesh(sector(r,l.hinge[0],l.hinge[1],z?2:0,dir),AXIS_COLORS[z?2:0]);}
  else if(l.angle!==undefined)mesh(cone(r,Math.min(179,l.angle),dir),AXIS_COLORS[1]);
  else if(l.bounds){mesh(sector(r,l.bounds[0][0],l.bounds[0][1],0,dir),AXIS_COLORS[0]);mesh(sector(r,l.bounds[1][0],l.bounds[1][1],1,dir),AXIS_COLORS[1]);mesh(sector(r,l.bounds[2][0],l.bounds[2][1],2,dir),AXIS_COLORS[2]);}
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,r*1.15,0)]),new THREE.LineBasicMaterial({color:'#ffffff',depthTest:false}));line.renderOrder=10;
  this.sectors=group;this.current=line;this.overlay.add(group,line);
 }
 updateOverlay(p){
  if(!this.overlay.visible)return;const q=new THREE.Quaternion().copy(p.body.rotation()),t=new THREE.Vector3().copy(p.body.translation());
  if(this.wire){this.wire.position.copy(t).add(new THREE.Vector3(...(p.def.colliderOffset??[0,0,0])).applyQuaternion(q));const axis=partAxis(p.def);this.wire.quaternion.copy(q);if(axis)this.wire.quaternion.multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(...axis).normalize()));}
  if(this.sectors){const link=this.project.rig.joints.find(l=>l.b===p),pivot=this.project.rig.pivotOf(p.def.id);this.sectors.position.copy(pivot);this.sectors.quaternion.copy(link.a.body.rotation());
   // The white line follows the child segment's own direction from the joint.
   const dir=(this.segmentDir??new THREE.Vector3(0,1,0)).clone().applyQuaternion(q);this.current.position.copy(pivot);this.current.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir);}
  if(this.view.gizmo.object===this.handle&&!this.view.gizmo.dragging)this.syncHandle();
 }
}
