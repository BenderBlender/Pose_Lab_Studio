import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {createPartVisual,disposeVisual} from './models.js';
import {CreaturePreview} from './creature-preview.js';
import {buildRagdollSkin} from './ragdoll-skin.js';
import {skinControls} from './skin-panel.js';
import {getProvider,setProvider,PROVIDERS,assistantConnection} from './llm-provider.js';
import {requestText,composeRequest,copyText,pasteBox} from './manual-llm.js';
import {imageForAssistant} from './assistant-image.js';
import {sculptControls,SculptStroke,locateOnSkin,brushState} from './sculpt.js';

import {creatureFromReply,newCreature,transformBranch,mirrorRotation,mirrorCreatureBranch,reflectedLabel,RAGDOLL_TEMPLATES,SHAPES,JOINTS,PROPORTIONS,weirdCreature,templateSpec,specFromDescription,normalizeRagdollSpec,validateRagdollSpec,buildRagdollDefinition,node,mirrorId,descendants,symmetrize,groundSpec} from './ragdoll-builder.js';
import './ragdoll-constructor.css';

// ZSphere-like ragdoll constructor: spheres are joints, links between them are
// rigid segments. The result becomes a normal scene character (profile custom).
const round=v=>Math.round(v*1e4)/1e4;
// Parameter t of the point on line (origin + t·axis) closest to a pointer ray.
function lineParam(ray,origin,axis){const w=origin.clone().sub(ray.origin),b=axis.dot(ray.direction),dd=axis.dot(w),e=ray.direction.dot(w),den=1-b*b;if(den<1e-6)return null;return (b*e-dd)/den;}
export class RagdollConstructor{
 constructor({project,record,persist,toast,prepare,changed,addActor,onWorkspace}){
  Object.assign(this,{project,record,persist,toast,prepare,changed,addActor,onWorkspace});
  this.spec=this.restoreDraft()??newCreature();
  this.selected=this.spec.nodes[0].id;this.undoStack=[];this.redoStack=[];this.variant='block';this.symmetry=false;
  this.collapsed=new Set();this.gizmoOn=true;this.preview=null;this.previewPointer=null;
  const panel=this.panel=document.createElement('section');
  panel.id='creature-workspace';panel.hidden=true;panel.setAttribute('aria-label','Конструктор существ');
  panel.innerHTML=`<div class="rb-top">
   <div class="rb-identity"><label for="rb-name">Существо</label><input id="rb-name" maxlength="80" aria-label="Имя существа"></div>
   <details class="rb-create"><summary>Создать / открыть</summary><div class="rb-menu rb-side">
    <button data-rb="new">Новое существо</button><button data-rb="load">Открыть JSON…</button><button data-rb="edit-active">Взять из сцены</button>
    <details><summary>Шаблоны и генерация</summary>
    <label for="rb-template">Шаблон</label><select id="rb-template">${Object.entries(RAGDOLL_TEMPLATES).map(([id,t])=>`<option value="${id}">${t.name}</option>`).join('')}</select>
    <button data-rb="template">Загрузить шаблон</button><button data-rb="weird">Случайное существо</button>
    </details></div></details>
   <details class="rb-assistant"><summary>Быстрое создание</summary><div class="rb-menu rb-side">
    <label for="rb-provider">Подключение</label>
    <select id="rb-provider">${Object.entries(PROVIDERS).map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')}</select>
    <p id="rb-assistant-status" class="note" role="status"></p>
    <label for="rb-description">Описание существа</label><textarea id="rb-description" rows="3" maxlength="1500"></textarea>
    <label for="rb-image">Референс для помощника</label><input id="rb-image" type="file" accept="image/png,image/jpeg,image/webp"><img id="rb-image-preview" alt="Референс" hidden>
    <button data-rb="describe">По описанию</button><button data-rb="ai">Собрать с помощником</button>
    <div id="rb-manual" hidden></div></div></details>
   <button data-rb="save">Сохранить JSON</button><div class="rb-publish">
   <button data-rb="apply">Применить к выбранному</button><button data-rb="add-actor" class="accent">Добавить как нового</button>
   </div><input id="rb-file" type="file" accept=".json,application/json" hidden></div>
  <div class="rb-layout">
   <section class="rb-outline"><div class="rb-heading"><h2>Скелет</h2><span id="rb-count"></span></div>
    <div class="rb-filter"><input id="rb-search" type="search" placeholder="Найти кость…" aria-label="Поиск по скелету">
    <button data-rb="expand-tree" title="Развернуть все ветви" aria-label="Развернуть все ветви">⊞</button><button data-rb="collapse-tree" title="Свернуть ветви" aria-label="Свернуть ветви">⊟</button></div>
    <div class="rb-tree" id="rb-tree" role="tree" aria-label="Иерархия костей"></div>
    <div class="rb-actions"><button data-rb="add">Добавить кость</button><button data-rb="add-empty">Добавить пустую кость</button>
     <details><summary>Вставить между костями</summary><button data-rb="insert">Обычную кость</button><button data-rb="insert-empty">Пустую кость</button></details>
     <button data-rb="delete">Удалить…</button><div id="rb-delete-preview" hidden><p></p><button data-rb="confirm-delete">Удалить ветвь</button><button data-rb="cancel-delete">Отмена</button></div>
    </div>
   </section>
   <section class="rb-view"><div class="rb-view-tools" role="toolbar" aria-label="Инструменты конструктора">
    <button data-rb="translate" title="Перемещение · G">Переместить</button><button data-rb="rotate" title="Поворот ветви · R">Повернуть</button>
    <details class="rb-mirror"><summary>Зеркало X</summary><div class="rb-menu">
     <label><input id="rb-symmetry" type="checkbox"> Править обе стороны</label>
     <button data-rb="mirror-branch" title="Отразить выбранную кость со всеми потомками">Отразить ветвь</button>
     <div class="rb-mirror-directions"><button data-rb="mirror-left">Левая → правая</button><button data-rb="mirror-right">Правая → левая</button></div>
     <p class="note">Парные кости отмечены Л и П в дереве.</p>
    </div></details>
    <select id="rb-variant" aria-label="Вид существа"><option value="block">Скелет и блоки</option><option value="anatomical">Гладкие звенья</option><option value="skin">Оболочка</option></select>
    <select id="rb-camera" aria-label="Ракурс"><option value="perspective">Три четверти</option><option value="front">Спереди</option><option value="side">Сбоку</option></select>
    <button data-rb="frame" title="Показать целиком · F">В кадр</button>
    <button data-rb="undo" title="Отменить · Ctrl + Z" aria-label="Отменить">↶</button><button data-rb="redo" title="Повторить · Ctrl + Shift + Z" aria-label="Повторить">↷</button>
    <div class="rb-test"><button data-rb="ragdoll" aria-pressed="false" title="Тест постановки · T">Рагдолл</button></div>
   </div>
   <div id="rb-test-tools" hidden>
    <div class="rb-pose-tools" role="toolbar" aria-label="Инструменты тестовой постановки">
     <button data-rb="preview-drag" title="Тянуть часть тела · G или 1">Тянуть</button>
     <button data-rb="preview-rotate" title="Повернуть сустав · R или 2">Вращать</button>
     <button data-rb="preview-move" title="Сдвигать без поворота · 3">Сдвигать</button>
     <button data-rb="preview-pin" title="Закрепить в точке с возможностью вращения · P или 4">Булавка</button>
     <button data-rb="preview-mask" title="Заморозить часть · 8 или Ctrl + ЛКМ">Заморозить</button>
     <button data-rb="preview-restore" title="Вернуть выбранную ветвь · 0">Вернуть звено</button>
    </div>
    <div class="rb-pose-test-actions"><label><input id="rb-show-colliders" type="checkbox"> Коллайдеры</label>
    <button data-rb="preview-restart" title="Начать тест с исходной позы">Сбросить позу</button>
    <button data-rb="preview-exit" class="accent" title="Вернуться к исходному черновику · Esc">Вернуться к сборке</button></div>
   </div>
   <div class="rb-canvas" tabindex="0" aria-label="Трёхмерный вид конструктора"></div>
   <div class="rb-status"><span id="rb-status" role="status"></span><span id="rb-summary"></span></div></section>
   <section class="rb-inspector rb-side"><div class="rb-heading"><h2>Свойства</h2></div>
    <h3 id="rb-node-id"></h3><label for="rb-label">Название</label><input id="rb-label" maxlength="60">
    <label for="rb-parent">Родитель</label><select id="rb-parent"></select>
    <details open><summary>Трансформация</summary>
    <div class="rb-row">${['x','y','z'].map(axis=>'<label>'+axis.toUpperCase()+', м<input id="rb-p'+axis+'" type="number" step=".005" min="-6" max="6"></label>').join('')}</div>
    <div class="rb-row">${['x','y','z'].map(axis=>'<label>R'+axis.toUpperCase()+', °<input id="rb-r'+axis+'" type="number" step="5"></label>').join('')}</div></details>
    <details id="rb-geometry" open><summary>Форма</summary>
    <label class="toggle-row">Физическое звено<input id="rb-body" type="checkbox"></label>
    <label for="rb-radius">Радиус <output id="rb-radius-value"></output></label><input id="rb-radius" type="range" min=".4" max="80" step=".2">
    <div id="rb-visible-fields">
    <label for="rb-shape">Примитив</label><select id="rb-shape">${Object.entries(SHAPES).map(([id,s])=>`<option value="${id}">${s}</option>`).join('')}</select>
    <div id="rb-section">${[['sx','Ширина'],['sz','Глубина']].map(([id,s])=>`<label for="rb-${id}">${s} <output id="rb-${id}-value"></output></label><input id="rb-${id}" type="range" min="15" max="400" step="5">`).join('')}</div>
    <label for="rb-color">Цвет звена</label><input id="rb-color" type="color">
    </div></details>
    <details id="rb-articulation" open><summary>Сустав</summary><label for="rb-joint">Тип сустава</label><select id="rb-joint">${Object.entries(JOINTS).map(([id,s])=>`<option value="${id}">${s}</option>`).join('')}</select>
    <div id="rb-ball"><label for="rb-limit">Предел поворота <output id="rb-limit-value"></output></label><input id="rb-limit" type="range" min="0" max="180"></div>
    <div id="rb-hinge"><label for="rb-axis">Ось шарнира</label><select id="rb-axis"><option value="x">X</option><option value="z">Z</option></select><div class="rb-row"><label>От, °<input id="rb-min" type="number" min="-180" max="180"></label><label>До, °<input id="rb-max" type="number" min="-180" max="180"></label></div></div>
    </details>
    <div class="rb-global"><details><summary>Пропорции существа</summary><div id="rb-proportions" class="rb-proportions"></div>
    <button data-rb="ground">На пол</button></details>
    <details><summary>Оболочка</summary><div id="rb-skin"></div></details><details><summary>Лепка</summary><div id="rb-sculpt"></div></details></div>
   </section>
  </div>`;
  document.querySelector('main').after(panel);
  document.getElementById('open-ragdoll-builder').onclick=()=>this.toggle(true);
  panel.addEventListener('click',e=>{const action=e.target.closest('[data-rb]')?.dataset.rb;if(action)this.run(action);});
  this.setupView();this.bindFields();this.skinUI=skinControls(this.$('rb-skin'),{get:()=>this.spec.skin,set:settings=>{const next=structuredClone(this.spec);if(settings)next.skin=settings;else delete next.skin;if(this.variant!=='skin'){this.variant='skin';}this.commit(next);}});
  this.brush=brushState();this.sculptUI=sculptControls(this.$('rb-sculpt'),{get:()=>this.spec.sculpt,getBrush:()=>this.brush,setBrush:b=>{Object.assign(this.brush,b);if(this.variant!=='skin'){this.variant='skin';this.rebuild();this.refresh();}},set:()=>{},clear:()=>{const next=structuredClone(this.spec);delete next.sculpt;this.commit(next);}});
  this.setupSculpt();this.rebuild();this.refresh();
 }
 // Strokes on the preview skin: the preview is the rest pose, so local = world − part centre.
 setupSculpt(){
  const canvas=this.renderer.domElement,ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
  const locate=e=>{if(!this.previewSkin)return null;const r=canvas.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,this.camera);const def=this.previewDef;return locateOnSkin(ray,this.previewSkin,id=>{const d=def.parts.find(x=>x.id===id);return d&&{position:new THREE.Vector3(...d.p),quaternion:new THREE.Quaternion()};});};
  new SculptStroke(canvas,{enabled:()=>!this.preview&&this.variant==='skin'&&this.panel.querySelector('#rb-sculpt').closest('details').open&&!this.gizmo?.axis,getBrush:()=>this.brush,locate,
   eraseAt:(hit,size)=>{const list=this.spec.sculpt??[];if(!list.length)return 0;const def=this.previewDef;const keep=list.filter(b=>{const d=def.parts.find(x=>x.id===b.part);if(!d)return true;return new THREE.Vector3(...d.p).add(new THREE.Vector3(...b.p)).distanceTo(hit.point)>size+b.r;});const removed=list.length-keep.length;if(removed){this.strokeBefore??=JSON.stringify(this.spec);this.spec.sculpt=keep;this.rebuild();}return removed;},
   preview:blobs=>{if(!blobs.length)return;this.strokeBefore??=JSON.stringify(this.spec);this.spec.sculpt=[...(this.spec.sculpt??[]),...blobs].slice(-600);blobs.length=0;this.rebuild();},
   commit:blobs=>{if(blobs.length){this.strokeBefore??=JSON.stringify(this.spec);this.spec.sculpt=[...(this.spec.sculpt??[]),...blobs].slice(-600);}if(this.strokeBefore){const next=JSON.parse(JSON.stringify(this.spec));this.spec=JSON.parse(this.strokeBefore);this.strokeBefore=null;this.commit(next);}}});
 }
 $(id){return this.panel.querySelector('#'+id);}
 toggle(force=this.panel.hidden){
  if(this.panel.hidden===!force)return;
  this.panel.hidden=!force;document.body.classList.toggle('building-creature',force);
  document.getElementById('open-ragdoll-builder').setAttribute('aria-pressed',String(force));
  this.onWorkspace(force);
  if(force){this.resize();this.refresh();this.syncGizmo();this.host.focus({preventScroll:true});}
  else{this.stopPreview();this.gizmo.detach();for(const menu of this.panel.querySelectorAll('.rb-top>details'))menu.open=false;}
 }
 handleKey(e){
  if(e.target.closest?.('#rb-tree')&&this.treeKeys(e))return;
  if(e.target.closest?.('input:not([type=checkbox]),textarea,select,[contenteditable=true]'))return;
  const mod=e.ctrlKey||e.metaKey;
  const testKeys={KeyG:'preview-drag',Digit1:'preview-drag',KeyR:'preview-rotate',Digit2:'preview-rotate',Digit3:'preview-move',KeyP:'preview-pin',Digit4:'preview-pin',Digit8:'preview-mask',Digit0:'preview-restore',Escape:'preview-exit'};
  const action=mod?({KeyZ:e.shiftKey?'redo':'undo',KeyY:'redo',KeyS:'save',KeyO:'load'})[e.code]:
   ({KeyF:'frame',KeyT:'ragdoll'})[e.code]??(this.preview?testKeys[e.code]:({Delete:'delete',Backspace:'delete',KeyG:'translate',KeyR:'rotate',Escape:'cancel-delete'})[e.code]);
  if(action){e.preventDefault();if(!e.repeat)this.run(action);}
 }
 restoreDraft(){try{const spec=normalizeRagdollSpec(JSON.parse(localStorage.getItem('pose-lab-ragdoll-draft')??'null'));return validateRagdollSpec(spec,{draft:true});}catch{return null;}}
 saveDraft(){try{localStorage.setItem('pose-lab-ragdoll-draft',JSON.stringify(this.spec));}catch{}}
 historyEntry(){return {spec:JSON.stringify(this.spec),selected:this.selected};}
 commit(next,{keepRedo=false}={}){
  try{const spec=validateRagdollSpec(normalizeRagdollSpec(next),{draft:true});this.stopPreview(false);this.undoStack.push(this.historyEntry());if(this.undoStack.length>80)this.undoStack.shift();if(!keepRedo)this.redoStack=[];this.spec=spec;this.status('');if(!spec.nodes.some(n=>n.id===this.selected))this.selected=spec.nodes[0].id;this.saveDraft();this.rebuild();this.refresh();return true;}
  catch(error){this.status(error.message);this.rebuild();this.refresh();return false;}
 }
 status(text){this.$('rb-status').textContent=text;}
 node(id=this.selected){return this.spec.nodes.find(n=>n.id===id);}
 partner(n){if(!this.symmetry||!n)return null;const id=mirrorId(n.id);return id?this.spec.nodes.find(x=>x.id===id):null;}
 // ---------- 3D view ----------
 setupView(){
  const host=this.panel.querySelector('.rb-canvas');this.host=host;
  this.renderer=new THREE.WebGLRenderer({antialias:true});this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFShadowMap;this.renderer.shadowMap.autoUpdate=false;
  host.append(this.renderer.domElement);
  this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#25302a');
  this.scene.add(new THREE.HemisphereLight('#f4f6e8','#45514a',1.6));
  const light=this.shadowLight=new THREE.DirectionalLight('#fff6e0',2.2);
  light.position.set(-2,4,3);this.shadowDirection=light.position.clone().normalize();
  light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.shadow.bias=-.0003;light.shadow.normalBias=.006;light.shadow.radius=2;
  this.scene.add(light,light.target);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.ShadowMaterial({opacity:.48,depthWrite:false}));
  ground.rotation.x=-Math.PI/2;ground.position.y=-.003;ground.receiveShadow=true;
  const grid=new THREE.GridHelper(4,40,'#6d806f','#3a473e');
  this.scene.add(ground,grid);
  this.camera=new THREE.PerspectiveCamera(32,1,.01,60);this.camera.position.set(1.6,1.2,2.6);
  this.controls=new OrbitControls(this.camera,this.renderer.domElement);this.controls.mouseButtons={LEFT:null,MIDDLE:THREE.MOUSE.PAN,RIGHT:THREE.MOUSE.ROTATE};this.controls.target.set(0,.6,0);this.controls.enableDamping=false;this.controls.addEventListener('change',()=>this.render());
  this.material=new THREE.MeshStandardMaterial({color:'#d9d9d1',roughness:.6});
  this.body=new THREE.Group();this.nodes=new THREE.Group();this.links=new THREE.Group();this.handles=new THREE.Group();this.scene.add(this.body,this.nodes,this.links,this.handles);
  new ResizeObserver(()=>this.resize()).observe(host);this.setupGizmo();
  const canvas=this.renderer.domElement,ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
  const pick=e=>{const r=canvas.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,this.camera);return ray;};
  canvas.addEventListener('pointerdown',e=>{
   host.focus({preventScroll:true});if(e.button!==0)return;
   if(this.preview){
    if(this.gizmo.dragging)return;
    if(this.preview.beginGesture(pick(e),e)){
     e.preventDefault();this.previewPointer=e.pointerId;this.controls.enabled=false;canvas.setPointerCapture(e.pointerId);
    }
    this.refreshPreview();
    return;
   }
   if(this.gizmo?.axis)return;
   const grip=pick(e).intersectObjects(this.handles.children,false)[0];
   if(grip){e.preventDefault();const h=grip.object.userData;this.drag={pointer:e.pointerId,handle:h,before:JSON.stringify(this.spec),origin:structuredClone(this.spec.nodes),t0:null};canvas.setPointerCapture(e.pointerId);return;}
   const raycast=pick(e);
   if(this.previewSkin){const skinHit=raycast.intersectObject(this.previewSkin.mesh,false)[0];if(skinHit?.face)this.selectNode(this.previewSkin.partIds[this.previewSkin.dominant[skinHit.face.a]]);return;}
   const markers=raycast.intersectObjects(this.nodes.children,false),marker=markers.find(h=>this.node(h.object.userData.id)?.empty)??markers[0];
   const hit=marker??raycast.intersectObjects(this.body.children,true).find(h=>h.object.userData.id);
   if(!hit)return;
   e.preventDefault();this.selectNode(hit.object.userData.id);
   const n=this.node(),plane=new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()),new THREE.Vector3(...n.p));
   const start=raycast.ray.intersectPlane(plane,new THREE.Vector3());if(!start)return;
   this.drag={pointer:e.pointerId,plane,start,branch:e.altKey,before:JSON.stringify(this.spec),origin:structuredClone(this.spec.nodes)};canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
   if(this.preview){if(this.previewPointer===e.pointerId)this.preview.moveGesture(pick(e).ray,e);return;}
   const d=this.drag;if(!d||d.pointer!==e.pointerId)return;
   if(d.handle){const t=lineParam(pick(e).ray,d.handle.origin,d.handle.normal);if(t===null)return;if(d.t0===null){d.t0=t;return;}this.applyHandle(d,t-d.t0);return;}
   const point=pick(e).ray.intersectPlane(d.plane,new THREE.Vector3());if(!point)return;
   const delta=point.sub(d.start),n=this.node(),partner=this.partner(n),central=this.symmetry&&!partner&&Math.abs(d.origin.find(x=>x.id===n.id).p[0])<.002;if(central)delta.x=0;
   this.transform(this.spec,d.origin,n,{delta,branch:d.branch||!!n.empty});this.rebuild(true);
  });
  const finish=e=>{if(this.preview){if(this.previewPointer===e.pointerId)this.endPreviewDrag();return;}const d=this.drag;if(!d||d.pointer!==e.pointerId)return;this.drag=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);const moved=JSON.stringify(this.spec);if(moved===d.before)return;const next=JSON.parse(moved);this.spec=JSON.parse(d.before);this.commit(next);};
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,finish);
  window.addEventListener('blur',()=>{if(this.preview)this.endPreviewDrag();});
  canvas.addEventListener('wheel',e=>{if(this.preview||!e.shiftKey)return;e.preventDefault();e.stopPropagation();const n=this.node();if(!n||n.empty)return;const k=Math.exp(-Math.sign(e.deltaY||e.deltaX)*.08),next=structuredClone(this.spec);for(const x of [n,this.partner(n)].filter(Boolean))next.nodes.find(y=>y.id===x.id).r=round(Math.max(.004,Math.min(.8,x.r*k)));this.commit(next);},{passive:false,capture:true});
  // Keyboard shortcuts are routed by the active editor workspace.
 }
 // Axis gizmo for precise node moves; mirrored node follows when symmetry is on.
 setupGizmo(){
  this.gizmoTarget=new THREE.Object3D();this.scene.add(this.gizmoTarget);
  const gizmo=this.gizmo=new TransformControls(this.camera,this.renderer.domElement);gizmo.setMode('translate');gizmo.setSize(.7);this.scene.add(gizmo.getHelper());
  gizmo.addEventListener('change',()=>this.render());
  gizmo.addEventListener('dragging-changed',e=>{this.controls.enabled=!e.value;
   if(this.preview){
    if(e.value){this.gizmoStart=this.gizmoTarget.quaternion.clone();this.preview.rotateSelected();}
    else this.preview.endGesture();
    return;
   }
   if(e.value){this.gizmoBefore=JSON.stringify(this.spec);this.gizmoStart=this.gizmoTarget.quaternion.clone();}else if(this.gizmoBefore){const next=JSON.parse(JSON.stringify(this.spec));this.spec=JSON.parse(this.gizmoBefore);this.gizmoBefore=null;this.commit(next);}});
  gizmo.addEventListener('objectChange',()=>{
   if(this.preview){if(this.preview.rig.rotation)this.preview.updateRotation(this.gizmoTarget.quaternion.clone().multiply(this.gizmoStart.clone().invert()));return;}
   if(!this.gizmoBefore)return;
   const before=JSON.parse(this.gizmoBefore),original=before.nodes,n=original.find(x=>x.id===this.selected);
   if(gizmo.mode==='rotate'){
    const rotation=this.gizmoTarget.quaternion.clone().multiply(this.gizmoStart.clone().invert());
    this.transform(this.spec,original,n,{rotation,sculpt:before.sculpt});
   }else{
    const delta=this.gizmoTarget.position.clone().sub(new THREE.Vector3(...n.p));
    this.transform(this.spec,original,n,{delta,branch:!!n.empty});
   }
   this.rebuild(true);
  });
 }
 transform(spec,original,n,options){
  transformBranch(spec,original,n.id,options);
  const partner=this.partner(n);
  if(partner){
   const {delta,rotation}=options;
   transformBranch(spec,original,partner.id,{...options,delta:delta&&new THREE.Vector3(-delta.x,delta.y,delta.z),rotation:rotation&&new THREE.Quaternion(...mirrorRotation(rotation.toArray()))});
  }
 }
 syncGizmo(){
  const n=this.node();if(!this.gizmo)return;
  if(!this.preview&&this.gizmoOn&&n&&!this.panel.hidden&&this.variant!=='skin'){
   const pivot=this.gizmo.mode==='rotate'&&n.body&&n.parent?this.node(n.parent):n;
   this.gizmoTarget.position.set(...pivot.p);
   this.gizmoTarget.quaternion.fromArray(n.orientation??[0,0,0,1]);this.gizmo.attach(this.gizmoTarget);
  }else this.gizmo.detach();
  this.render();
 }
 // Face grips of the selected link: side grips change thickness (box section
 // or capsule radius), the end grip changes the link length by moving the node.
 linkFrame(n){
  const parent=n.parent?this.node(n.parent):null,end=new THREE.Vector3(...n.p);
  if(!parent||!n.body){const r=n.r;return {root:true,centre:end,x:new THREE.Vector3(1,0,0),y:new THREE.Vector3(0,1,0),z:new THREE.Vector3(0,0,1),hx:n.shape==='box'?r*n.sx:r,hy:r,hz:n.shape==='box'?r*n.sz:r,end};}
  const start=new THREE.Vector3(...parent.p),dir=end.clone().sub(start),length=dir.length();if(length<1e-6)return null;dir.normalize();
  let x=new THREE.Vector3(1,0,0).projectOnPlane(dir);if(x.lengthSq()<1e-6)x=new THREE.Vector3(0,0,1).projectOnPlane(dir);x.normalize();const z=new THREE.Vector3().crossVectors(x,dir).normalize();
  const r1=n.r,r0=n.shape==='capsule'?Math.min(parent.r,r1*1.5):r1,radius=n.shape==='capsule'?(r0+r1)/2:r1;
  return {root:false,centre:start.clone().add(end).multiplyScalar(.5),x,y:dir,z,hx:n.shape==='box'?radius*n.sx:radius,hz:n.shape==='box'?radius*n.sz:radius,end:end.clone().addScaledVector(dir,n.shape==='box'?0:r1)};
 }
 buildHandles(){
  for(const h of [...this.handles.children]){this.handles.remove(h);h.geometry.dispose();h.material.dispose();}
  const n=this.node(),f=n?.body&&this.variant!=='skin'&&this.gizmo.mode!=='rotate'&&this.linkFrame(n);if(!f)return;const size=Math.max(.012,Math.min(.03,n.r*.35)),geometry=new THREE.BoxGeometry(size,size,size);
  const add=(position,normal,axis,color)=>{const m=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color,depthTest:false,transparent:true,opacity:.9}));m.position.copy(position);m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.x,f.y,f.z));m.renderOrder=4;m.userData={axis,normal:normal.clone(),origin:position.clone()};this.handles.add(m);};
  for(const s of [-1,1]){add(f.centre.clone().addScaledVector(f.x,s*f.hx),f.x.clone().multiplyScalar(s),'x','#e5775f');add(f.centre.clone().addScaledVector(f.z,s*f.hz),f.z.clone().multiplyScalar(s),'z','#6fb0e8');}
  if(f.root){for(const s of [-1,1])add(f.centre.clone().addScaledVector(f.y,s*f.hy),f.y.clone().multiplyScalar(s),'r','#9bd56b');}
  else add(f.end,f.y,'end','#9bd56b');
 }
 applyHandle(d,delta){
  const n=this.node();if(!n)return;const origin=d.origin.find(x=>x.id===n.id),h=d.handle,partner=this.partner(n),twinOrigin=partner&&d.origin.find(x=>x.id===partner.id);
  const f0=this.linkFrame(origin);if(!f0)return;
  const targets=[[n,origin,false],...(partner&&twinOrigin?[[partner,twinOrigin,true]]:[])];
  for(const [target,source,mirror]of targets){
   if(h.axis==='end'){const parent=this.node(target.parent),start=new THREE.Vector3(...parent.p),end=new THREE.Vector3(...source.p),dir=end.clone().sub(start).normalize();const next=end.addScaledVector(dir,delta);if(next.distanceTo(start)<.01)continue;target.p=next.toArray().map(round);continue;}
   const half=h.axis==='x'?f0.hx:h.axis==='z'?f0.hz:f0.hy,ratio=Math.max(.05,(half+delta)/Math.max(half,1e-6));
   if(source.shape==='box'&&h.axis==='x')target.sx=Math.max(.15,Math.min(4,source.sx*ratio));
   else if(source.shape==='box'&&h.axis==='z')target.sz=Math.max(.15,Math.min(4,source.sz*ratio));
   else target.r=Math.max(.004,Math.min(.8,round(source.r*ratio)));
  }
  this.rebuild(true);this.buildHandles();this.refresh();
 }
 selectNode(id){
  if(!this.node(id))return;
  const search=this.$('rb-search'),query=search.value.trim().toLocaleLowerCase(),node=this.node(id);
  if(query&&![node.id,node.label].some(v=>v.toLocaleLowerCase().includes(query)))search.value='';
  if(this.preview){if(this.preview.rig.parts.has(id))this.preview.select(id);return;}
  this.selected=id;for(let n=node;n?.parent;n=this.node(n.parent))this.collapsed.delete(n.parent);
  this.refresh();this.highlight();
  this.$('rb-tree').querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
 }
 treeKeys(event){
  const key=event.key,host=this.$('rb-tree');
  if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(key))return false;
  const rows=[...host.querySelectorAll('.rb-tree-row')],i=rows.findIndex(row=>row.dataset.node===(this.preview?this.preview.selected:this.selected)),row=rows[i];
  if(!row)return false;
  event.preventDefault();let next;
  if(key==='ArrowUp')next=rows[i-1];
  if(key==='ArrowDown')next=rows[i+1];
  if(key==='Home')next=rows[0];
  if(key==='End')next=rows.at(-1);
  if(key==='ArrowRight'){
   if(row.getAttribute('aria-expanded')==='false'){this.collapsed.delete(row.dataset.node);this.renderTree();}
   else if(rows[i+1]?.dataset.parent===row.dataset.node)next=rows[i+1];
  }
  if(key==='ArrowLeft'){
   if(row.getAttribute('aria-expanded')==='true'&&!this.$('rb-search').value.trim()){this.collapsed.add(row.dataset.node);this.renderTree();}
   else next=rows.find(item=>item.dataset.node===row.dataset.parent);
  }
  if(next)this.selectNode(next.dataset.node);
  host.querySelector('[aria-selected=true] .rb-node')?.focus({preventScroll:true});
  return true;
 }
 renderTree(){
  const host=this.$('rb-tree'),children=new Map(),byId=new Map(this.spec.nodes.map(n=>[n.id,n]));
  for(const n of this.spec.nodes){
   if(!children.has(n.parent))children.set(n.parent,[]);
   children.get(n.parent).push(n);
  }
  const query=this.$('rb-search').value.trim().toLocaleLowerCase(),visible=new Set();let matchCount=0;
  if(query)for(const n of this.spec.nodes){
   if(![n.id,n.label].some(value=>value.toLocaleLowerCase().includes(query)))continue;
   matchCount++;
   for(let item=n;item&&!visible.has(item.id);item=byId.get(item.parent))visible.add(item.id);
  }
  this.$('rb-count').textContent=query?matchCount+' / '+byId.size:byId.size;
  host.replaceChildren();
  if(query&&!matchCount){const empty=document.createElement('p');empty.className='rb-tree-empty';empty.textContent='Кости не найдены';host.append(empty);return;}
  const selected=this.preview?this.preview.selected:this.selected;
  const activeTwin=!this.preview&&this.symmetry?mirrorId(selected):null;
  const walk=(n,depth)=>{
   if(query&&!visible.has(n.id))return;
   const row=document.createElement('div'),button=document.createElement('button'),fold=document.createElement('button');
   const kids=(children.get(n.id)??[]).filter(child=>!query||visible.has(child.id)),closed=!query&&this.collapsed.has(n.id);
   row.className='rb-tree-row';row.style.setProperty('--depth',depth);row.setAttribute('role','treeitem');
   row.setAttribute('aria-level',depth+1);row.setAttribute('aria-selected',String(n.id===selected));
   row.dataset.node=n.id;row.dataset.parent=n.parent??'';row.dataset.kind=n.empty?'empty':n.body?'bone':'anchor';
   row.classList.toggle('rb-paired',n.id===activeTwin);
   fold.className='rb-fold';fold.textContent=closed?'▸':'▾';fold.hidden=!kids.length;
   fold.disabled=!!query;fold.setAttribute('aria-label',(closed?'Развернуть ':'Свернуть ')+(n.label||n.id));
   if(kids.length)row.setAttribute('aria-expanded',String(!closed));
   fold.onclick=()=>{if(closed)this.collapsed.delete(n.id);else this.collapsed.add(n.id);this.renderTree();};
   const icon=document.createElement('span'),name=document.createElement('span');
   icon.className='rb-kind';icon.textContent=n.empty?'◇':n.body?'●':'○';icon.setAttribute('aria-hidden','true');
   name.className='rb-node-name';name.textContent=n.label||n.id;
   button.className='rb-node';button.append(icon,name);
   const kind=n.empty?'Пустая кость':n.body?'Кость':'Опорная точка';
   const twin=byId.get(mirrorId(n.id));
   if(twin){
    const badge=document.createElement('span');badge.className='rb-side-badge';
    badge.textContent=n.id.endsWith('L')?'Л':'П';badge.title='Пара: '+(twin.label||twin.id);button.append(badge);
   }
   button.title=(n.label||n.id)+' · '+kind;
   button.onclick=()=>{this.selectNode(n.id);host.querySelector('[aria-selected=true] .rb-node')?.focus({preventScroll:true});};
   row.append(fold,button);host.append(row);
   if(!closed)for(const child of kids)walk(child,depth+1);
  };
  walk(this.spec.nodes[0],0);
 }
 // Sliders act relatively: each move applies the ratio to the current nodes.
 renderProportions(){
  const host=this.$('rb-proportions');if(!host)return;this.proportions??={};const keys=Object.keys(PROPORTIONS).filter(k=>PROPORTIONS[k].test(this.spec));
  if(host.dataset.keys===keys.join(',')){for(const k of keys){const input=host.querySelector(`[data-prop=${k}]`);if(input&&document.activeElement!==input)input.value=this.proportions[k]??(PROPORTIONS[k].delta?0:100);}return;}
  host.dataset.keys=keys.join(',');host.replaceChildren();
  for(const k of keys){const d=PROPORTIONS[k],label=document.createElement('label'),out=document.createElement('output'),input=document.createElement('input');label.textContent=d.name;input.type='range';input.dataset.prop=k;if(d.delta){input.min=-20;input.max=45;input.step=1;input.value=this.proportions[k]??0;out.textContent=input.value+'°';}else{input.min=50;input.max=170;input.step=1;input.value=this.proportions[k]??100;out.textContent=input.value+'%';}
   input.onpointerdown=()=>{this.propBefore=JSON.stringify(this.spec);};
   input.oninput=()=>{const prev=this.proportions[k]??(d.delta?0:100),value=Number(input.value);this.proportions[k]=value;out.textContent=value+(d.delta?'°':'%');if(d.delta)d.apply(this.spec,value-prev);else if(prev>0)d.apply(this.spec,value/prev);groundSpec(this.spec);this.rebuild(true);};
   input.onchange=()=>{const next=JSON.parse(JSON.stringify(this.spec));if(this.propBefore){this.spec=JSON.parse(this.propBefore);this.propBefore=null;}this.commit(next);};
   label.append(out,input);host.append(label);}
 }
 startPreview(){
  if(this.drag||this.gizmo.dragging)return;
  const definition=buildRagdollDefinition(structuredClone(this.spec),{draft:true});
  this.draftGizmoMode=this.gizmo.mode;
  this.preview=new CreaturePreview({
   definition,body:this.body,skin:this.previewSkin,scene:this.scene,camera:this.camera,selected:this.selected,
   render:()=>{this.syncPreviewGizmo();if(this.preview)this.updateShadow(this.preview.rig.parts.get('pelvis').body.translation());this.render();},onSelect:()=>{this.renderTree();this.refreshPreview();},
   showColliders:this.$('rb-show-colliders').checked
  });
  this.nodes.visible=this.links.visible=this.handles.visible=false;
  this.gizmo.detach();
  this.renderTree();this.refreshPreview();this.render();
 }
 syncPreviewGizmo(){
  const preview=this.preview;if(!preview||this.gizmo.dragging)return;
  const part=preview.rig.parts.get(preview.selected);
  if(!part||preview.tool!=='rotate'){
   if(this.gizmo.object)this.gizmo.detach();
   return;
  }
  this.gizmoTarget.position.copy(preview.rig.pivotOf(part.def.id));
  this.gizmoTarget.quaternion.copy(part.body.rotation());
  if(this.gizmo.mode!=='rotate')this.gizmo.setMode('rotate');
  if(this.gizmo.object!==this.gizmoTarget)this.gizmo.attach(this.gizmoTarget);
 }
 endPreviewDrag(){
  const canvas=this.renderer.domElement,pointer=this.previewPointer;this.previewPointer=null;
  if(pointer!==null&&canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer);
  this.controls.enabled=true;
  if(this.gizmo.dragging)this.gizmo.pointerUp(null);
  this.preview?.endGesture();
 }
 stopPreview(rebuild=true){
  if(!this.preview)return;
  this.endPreviewDrag();this.preview.dispose();this.preview=null;
  this.nodes.visible=this.links.visible=this.handles.visible=true;
  this.gizmo.detach();this.gizmo.setMode(this.draftGizmoMode);
  this.refreshPreview();this.status('');
  if(rebuild){this.rebuild();this.refresh();}
 }
 refreshPreview(){
  const preview=this.preview,active=!!preview;
  this.panel.classList.toggle('rb-testing',active);
  this.$('rb-test-tools').hidden=!active;
  this.panel.querySelector('[data-rb=ragdoll]').setAttribute('aria-pressed',String(active));
  for(const region of this.panel.querySelectorAll('.rb-top,.rb-actions,.rb-inspector,[data-rb=translate],[data-rb=rotate],.rb-mirror,#rb-variant,[data-rb=undo],[data-rb=redo]'))region.inert=active;
  if(!active)return;
  for(const tool of ['drag','rotate','move','pin','mask']){
   this.panel.querySelector('[data-rb=preview-'+tool+']').setAttribute('aria-pressed',String(preview.tool===tool));
  }
  const part=preview.rig.parts.get(preview.selected);
  this.panel.querySelector('[data-rb=preview-restore]').disabled=!part?.def.parent;
  const hint={drag:'Потяните за звено ЛКМ',rotate:'Потяните за звено или за кольцо вращения',move:'Потяните за звено без поворота',pin:'Щёлкните по звену, чтобы закрепить в точке',mask:'Щёлкните по звену, чтобы заморозить'};
  const name=part?.def.label??'';
  const pin=part?.pinned?' · заморожено':part?.anchor?' · на булавке':'';
  this.status(hint[preview.tool]+(name?' · '+name+pin:''));
 }
 resize(){const w=this.host.clientWidth||400,h=this.host.clientHeight||400;this.renderer.setSize(w,h);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.render();}
 render(){if(!this.panel.hidden)this.renderer.render(this.scene,this.camera);}
 setCamera(view,distance=this.camera.position.distanceTo(this.controls.target)){
  const direction={front:[0,0,1],side:[1,0,0],perspective:[.55,.35,1]}[view]??[.55,.35,1];
  this.camera.position.copy(this.controls.target).add(new THREE.Vector3(...direction).normalize().multiplyScalar(distance));
  this.controls.update();this.render();
 }
 frame(){
  const box=new THREE.Box3().setFromObject(this.body,!!this.preview);
  if(!this.preview)for(const n of this.spec.nodes)box.expandByPoint(new THREE.Vector3(...n.p));
  if(box.isEmpty())return;
  box.getCenter(this.controls.target);
  this.setCamera(this.$('rb-camera').value,box.getSize(new THREE.Vector3()).length()*1.45+.3);
 }
 rebuild(live=false){
  this.previewSkin?.mesh.skeleton.dispose();
  for(const group of [this.body,this.nodes,this.links])for(const child of [...group.children]){group.remove(child);disposeVisual(child);if(group!==this.body)child.material.dispose();}
  let def;try{def=buildRagdollDefinition(this.spec,{draft:true});}catch(error){if(!live)this.status(error.message);def=null;}
  this.previewSkin=null;this.previewDef=def;
  if(def&&this.variant==='skin'&&!live){try{const skin=buildRagdollSkin(def,{material:this.material,settings:this.spec.skin??{},sculpt:this.spec.sculpt??[]});if(skin){skin.mesh.material=this.material;skin.mesh.frustumCulled=false;this.body.add(skin.mesh);this.previewSkin=skin;}}catch(error){this.status('Скин не построен: '+error.message);}}
  if(def&&(this.variant!=='skin'||live||!this.body.children.length))for(const d of def.parts){if(d.empty)continue;const g=createPartVisual(d,this.variant==='skin'?'anatomical':this.variant,this.material);g.position.set(...d.p);this.body.add(g);}
  for(const n of this.spec.nodes){
   if(this.variant==='skin')continue;
   const mesh=new THREE.Mesh(n.empty?new THREE.OctahedronGeometry(.035):new THREE.SphereGeometry(Math.max(n.r,.012)*1.06,20,14),new THREE.MeshBasicMaterial({color:n.body?'#d6f68a':'#7fd3ff',wireframe:!!n.empty,depthTest:false,transparent:true,opacity:.32,depthWrite:false}));mesh.position.set(...n.p);mesh.userData.id=n.id;mesh.renderOrder=2;this.nodes.add(mesh);
   if(n.parent){const parent=this.node(n.parent),line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...parent.p),new THREE.Vector3(...n.p)]),new THREE.LineBasicMaterial({color:n.body?'#c9e57e':'#7fd3ff',depthTest:false,transparent:true,opacity:.7}));line.renderOrder=3;this.links.add(line);}
  }
  this.fitShadow();
  this.highlight();if(!live&&!this.framed){this.framed=true;this.frame();}
 }
 fitShadow(){
  const bounds=new THREE.Box3().setFromObject(this.body);
  if(bounds.isEmpty())return;
  this.shadowCenter=bounds.getCenter(new THREE.Vector3());
  this.shadowRadius=Math.max(1,bounds.getSize(new THREE.Vector3()).length()*.7+Math.abs(this.shadowCenter.y)*.85+.3);
  const radius=this.shadowRadius,camera=this.shadowLight.shadow.camera;
  Object.assign(camera,{left:-radius,right:radius,top:radius,bottom:-radius,near:.1,far:radius*6});
  camera.updateProjectionMatrix();
  this.updateShadow();
 }
 updateShadow(root){
  if(!this.shadowCenter)return;
  const light=this.shadowLight;
  light.target.position.copy(this.shadowCenter);
  if(root){
   const initial=this.previewDef.parts[0].p;
   light.target.position.x+=root.x-initial[0];light.target.position.z+=root.z-initial[2];
  }
  light.target.position.y=0;
  light.position.copy(light.target.position).addScaledVector(this.shadowDirection,this.shadowRadius*3);
  this.renderer.shadowMap.needsUpdate=true;
 }
 highlight(){this.buildHandles();for(const m of this.nodes.children){const yes=m.userData.id===this.selected||(this.symmetry&&m.userData.id===mirrorId(this.selected));m.material.opacity=yes?.85:this.node(m.userData.id)?.empty?.8:.3;m.material.color.set(yes?'#ffd36b':this.node(m.userData.id)?.body?'#d6f68a':'#7fd3ff');}if(this.gizmo&&!this.gizmo.dragging)this.syncGizmo();this.render();}
 // ---------- Fields ----------
 bindFields(){
  const edit=(apply)=>{const n=this.node();if(!n)return;const next=structuredClone(this.spec);for(const x of [n,this.partner(n)].filter(Boolean)){const target=next.nodes.find(y=>y.id===x.id);apply(target,x!==n);}this.commit(next);};
  for(const [i,axis] of ['x','y','z'].entries()){
   this.$('rb-p'+axis).onchange=e=>{
    const n=this.node(),v=e.target.valueAsNumber;if(!n||!Number.isFinite(v))return;
    const next=structuredClone(this.spec),delta=new THREE.Vector3();delta.setComponent(i,v-n.p[i]);
    this.transform(next,this.spec.nodes,n,{delta,branch:!!n.empty});this.commit(next);
   };
   this.$('rb-r'+axis).onchange=e=>{
    const n=this.node(),v=e.target.valueAsNumber;if(!n||!Number.isFinite(v))return;
    const next=structuredClone(this.spec),before=new THREE.Quaternion(...(n.orientation??[0,0,0,1])),angles=new THREE.Euler().setFromQuaternion(before);angles[axis]=THREE.MathUtils.degToRad(v);
    this.transform(next,this.spec.nodes,n,{rotation:new THREE.Quaternion().setFromEuler(angles).multiply(before.invert()),sculpt:this.spec.sculpt});this.commit(next);
   };
  }
  this.$('rb-parent').onchange=e=>{
   const next=structuredClone(this.spec),n=this.node(),parent=e.target.value,twin=this.partner(n);
   next.nodes.find(x=>x.id===n.id).parent=parent;
   if(twin)next.nodes.find(x=>x.id===twin.id).parent=this.node(mirrorId(parent))?.id??parent;
   this.commit(next);
  };
  this.$('rb-camera').onchange=e=>this.setCamera(e.target.value);
  this.$('rb-variant').onchange=e=>{this.variant=e.target.value;this.rebuild();this.refresh();};
  this.$('rb-label').onchange=e=>edit((t,mirror)=>{t.label=mirror?reflectedLabel(e.target.value):e.target.value;});
  this.$('rb-radius').oninput=e=>this.$('rb-radius-value').textContent=Number(e.target.value).toFixed(1)+' см';
  this.$('rb-radius').onchange=e=>edit(t=>{t.r=Number(e.target.value)/100;});
  this.$('rb-body').onchange=e=>edit(t=>{if(t.id!=='pelvis')t.body=e.target.checked;});
  this.$('rb-shape').onchange=e=>edit(t=>{t.shape=e.target.value;});
  const editJoint=apply=>edit((target,mirrored)=>{
   if(target.empty&&!target.emptyJoint){
    target.emptyJoint=true;target.joint='ball';target.limit=180;
   }
   apply(target,mirrored);
  });
  this.$('rb-joint').onchange=e=>editJoint(t=>{t.joint=e.target.value;if(t.joint==='hinge'&&t.hingeMin===t.hingeMax){t.hingeMin=-90;t.hingeMax=90;}});
  for(const key of ['sx','sz']){this.$('rb-'+key).oninput=e=>this.$(`rb-${key}-value`).textContent=e.target.value+'%';this.$('rb-'+key).onchange=e=>edit(t=>{t[key]=Number(e.target.value)/100;});}
  this.$('rb-limit').oninput=e=>this.$('rb-limit-value').textContent=e.target.value+'°';this.$('rb-limit').onchange=e=>editJoint(t=>{t.limit=Number(e.target.value);});
  this.$('rb-axis').onchange=e=>{
   const {hingeMin:min,hingeMax:max}=this.node(),axis=e.target.value;
   editJoint((t,mirrored)=>{
    t.hingeAxis=axis;
    t.hingeMin=mirrored&&axis==='z'?-max:min;
    t.hingeMax=mirrored&&axis==='z'?-min:max;
   });
  };
  const hingeRange=(edge,value)=>{
   const n=this.node(),min=edge==='min'?Math.min(value,n.hingeMax):n.hingeMin,max=edge==='max'?Math.max(value,n.hingeMin):n.hingeMax;
   editJoint((t,mirrored)=>{
    const reverse=mirrored&&n.hingeAxis==='z';
    t.hingeMin=reverse?-max:min;t.hingeMax=reverse?-min:max;
   });
  };
  this.$('rb-min').onchange=e=>hingeRange('min',Number(e.target.value));
  this.$('rb-max').onchange=e=>hingeRange('max',Number(e.target.value));
  this.$('rb-color').onchange=e=>edit(t=>{t.color=e.target.value;});
  this.$('rb-symmetry').onchange=e=>{
   this.symmetry=e.target.checked;
   this.panel.querySelector('.rb-mirror').classList.toggle('rb-mirror-active',this.symmetry);
   this.$('rb-delete-preview').hidden=true;this.renderTree();this.highlight();
  };
  this.$('rb-search').oninput=()=>this.renderTree();
  const assistant=this.panel.querySelector('.rb-assistant'),selector=this.$('rb-provider');
  selector.value=getProvider();selector.onchange=()=>setProvider(selector.value);
  assistant.ontoggle=()=>{if(assistant.open)void this.checkAssistant();};
  window.addEventListener('pose-assistant-provider',()=>{
   selector.value=getProvider();if(assistant.open)void this.checkAssistant();
  });
  this.$('rb-show-colliders').onchange=e=>{this.preview?.debug.setEnabled(e.target.checked);this.render();};
  this.$('rb-name').onchange=e=>{const next=structuredClone(this.spec);next.name=e.target.value.trim().slice(0,80)||'Свой рагдолл';this.commit(next);};
  this.$('rb-image').onchange=async e=>{const file=e.target.files[0];this.image=null;this.$('rb-image-preview').hidden=true;if(!file)return;try{this.image=await imageForAssistant(file);this.$('rb-image-preview').src=this.image;this.$('rb-image-preview').hidden=false;this.status('Картинка добавлена. «Собрать с помощником» учтёт её пропорции.');}catch(error){this.status(error.message);}};
  this.$('rb-file').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{if(file.size>2*1024*1024)throw new Error('Файл больше 2 МБ');const data=JSON.parse(await file.text());if(this.commit(normalizeRagdollSpec(data))){this.framed=false;this.rebuild();this.status('Рагдолл загружен: '+this.spec.name);}}catch(error){this.status('Не удалось открыть: '+error.message);}};
 }
 refresh(){
  const n=this.node()??this.spec.nodes[0];this.selected=n.id;
  const freeEmpty=n.empty&&!n.emptyJoint,joint=freeEmpty?'ball':n.joint,limit=freeEmpty?180:n.limit,hinge=joint==='hinge';this.$('rb-node-id').textContent=n.empty?'◇ Пустая кость':n.body?(n.parent?'Кость':'Корень'):'Опорная точка';
  this.$('rb-delete-preview').hidden=true;
  const forbidden=new Set(descendants(this.spec,n.id)),parent=this.$('rb-parent');
  parent.replaceChildren(...(n.parent?this.spec.nodes.filter(x=>!forbidden.has(x.id)).map(x=>new Option(x.label||x.id,x.id)): [new Option('Корень существа','')]));
  parent.value=n.parent??'';parent.disabled=!n.parent;
  this.$('rb-geometry').hidden=!!n.empty;this.$('rb-articulation').hidden=!n.parent||!n.body&&!n.empty;
  this.$('rb-visible-fields').hidden=!n.body;this.$('rb-section').hidden=n.shape!=='box';
  const euler=new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...(n.orientation??[0,0,0,1])));
  for(const axis of ['x','y','z'])this.$('rb-r'+axis).value=Number(THREE.MathUtils.radToDeg(euler[axis]).toFixed(2));
  this.panel.querySelector('[data-rb=mirror-branch]').disabled=!n.parent;
  this.panel.querySelector('[data-rb=mirror-left]').disabled=!this.spec.nodes.some(item=>item.id.endsWith('L'));
  this.panel.querySelector('[data-rb=mirror-right]').disabled=!this.spec.nodes.some(item=>item.id.endsWith('R'));
  for(const action of ['delete','insert','insert-empty'])this.panel.querySelector('[data-rb='+action+']').disabled=!n.parent;
  for(const action of ['rotate','translate'])this.panel.querySelector('[data-rb='+action+']').setAttribute('aria-pressed',String(this.gizmo.mode===action&&this.variant!=='skin'));
  ['px','py','pz'].forEach((k,i)=>this.$('rb-'+k).value=n?n.p[i].toFixed(3):'');this.renderTree();this.renderProportions();
  this.$('rb-label').value=n?.label??'';this.$('rb-radius').value=((n?.r??.05)*100).toFixed(1);this.$('rb-radius-value').textContent=((n?.r??0)*100).toFixed(1)+' см';
  this.$('rb-body').checked=!!n?.body;this.$('rb-body').disabled=n?.id==='pelvis';this.$('rb-shape').value=n?.shape??'capsule';this.$('rb-joint').value=joint;this.$('rb-joint').disabled=!n?.parent;
  for(const key of ['sx','sz']){this.$('rb-'+key).value=Math.round((n?.[key]??1)*100);this.$(`rb-${key}-value`).textContent=Math.round((n?.[key]??1)*100)+'%';}
  this.$('rb-limit').value=limit;this.$('rb-limit-value').textContent=limit+'°';this.$('rb-ball').hidden=hinge||joint==='stiff'||!n.parent;this.$('rb-hinge').hidden=!hinge;
  this.$('rb-axis').value=n?.hingeAxis??'x';this.$('rb-min').value=n?.hingeMin??-90;this.$('rb-max').value=n?.hingeMax??90;this.$('rb-color').value=n?.color||'#a5b897';
  this.$('rb-name').value=this.spec.name;this.skinUI?.refresh();this.sculptUI?.refresh();
  let summary='';try{const def=this.previewDef,height=Math.max(...def.parts.map(p=>p.p[1]+Math.max(...p.size)));summary=`${def.parts.length} звеньев · ${this.spec.nodes.length} узлов · рост ≈ ${height.toFixed(2)} м · масса ≈ ${Math.round(def.parts.reduce((s,p)=>s+p.mass,0))} кг`;}catch(error){summary=error.message;}
  this.$('rb-summary').textContent=summary;this.$('rb-variant').value=this.variant;
  const ready=this.spec.nodes.length>1;
  const reason=ready?'':'Добавьте первую кость для переноса в сцену';
  if(!ready)this.$('rb-summary').textContent=reason;
  for(const action of ['apply','add-actor']){const b=this.panel.querySelector('[data-rb='+action+']');b.disabled=!ready;b.title=reason;}
  const active=this.project.actors.get(this.project.activeId);
  this.panel.querySelector('[data-rb=edit-active]').disabled=active?.config.profile!=='custom';
  if(ready&&active)this.panel.querySelector('[data-rb=apply]').title='Обновить персонажа «'+active.name+'»';
  this.panel.querySelector('[data-rb=undo]').disabled=!this.undoStack.length;
  this.panel.querySelector('[data-rb=redo]').disabled=!this.redoStack.length;
  this.refreshPreview();
 }
 newId(base){let i=1,id;const suffix=/[LR]$/.test(base)?base.slice(-1):'',stem=suffix?base.slice(0,-1):base;do id=`${stem.replace(/\d+$/,'')}${i++}${suffix}`;while(this.spec.nodes.some(n=>n.id===id)||this.spec.nodes.some(n=>n.id===mirrorId(id)&&suffix));return id;}
 async run(action){
  try{
   if(action==='ragdoll'){if(this.preview)this.stopPreview();else this.startPreview();return;}
   if(action.startsWith('preview-')&&this.preview){
    const tool=action.slice(8);
    if(tool==='exit'){this.stopPreview();return;}
    this.endPreviewDrag();
    if(tool==='restart')this.preview.restart();
    else if(tool==='restore')this.preview.restoreSelected();
    else this.preview.tool=tool;
    this.syncPreviewGizmo();this.refreshPreview();this.render();return;
   }
   if(action==='frame'){this.frame();return;}
   if(action==='expand-tree'||action==='collapse-tree'){
    this.$('rb-search').value='';
    this.collapsed=new Set(action==='collapse-tree'?this.spec.nodes.map(item=>item.parent).filter(id=>id&&id!=='pelvis'):[]);
    this.renderTree();return;
   }
   if(this.preview)return;
   const n=this.node(),next=structuredClone(this.spec);
   if(['new','template','weird','describe','edit-active','load'].includes(action))this.panel.querySelector('.rb-create').open=false;
   if(action==='new'){
    this.proportions={};this.$('rb-symmetry').checked=false;this.$('rb-symmetry').onchange({target:this.$('rb-symmetry')});this.$('rb-search').value='';this.collapsed.clear();this.variant='block';this.framed=false;
    if(this.commit(newCreature())){this.selectNode('pelvis');this.status('Выберите «Добавить кость», чтобы начать ветвь.');}return;
   }
   if(action==='translate'||action==='rotate'){
    if(this.variant==='skin')this.variant='block';
    this.gizmoOn=true;this.gizmo.setMode(action);this.rebuild();this.refresh();return;
   }
   if(action==='close'){this.toggle(false);return;}
   if(action==='variant'){this.variant=this.variant==='block'?'anatomical':this.variant==='anatomical'?'skin':'block';this.rebuild();this.refresh();return;}
   if(action==='gizmo'){this.gizmoOn=!this.gizmoOn;this.panel.querySelector('[data-rb=gizmo]')?.classList.toggle('active',this.gizmoOn);this.syncGizmo();return;}
   if(action==='mirror-left'||action==='mirror-right'||action==='mirror-branch'){
    this.panel.querySelector('.rb-mirror').open=false;
    const mirrored=action==='mirror-branch'?mirrorCreatureBranch(next,n.id):{spec:symmetrize(next,action==='mirror-left'?'L':'R'),selected:n.id};
    if(this.commit(mirrored.spec)){this.selectNode(mirrored.selected);this.status('Зеркальные кости обновлены');}
    return;
   }
   if(action==='ground'){if(this.commit(groundSpec(next)))this.status('Рагдолл стоит на полу');return;}
   if(action==='undo'||action==='redo'){const from=action==='undo'?this.undoStack:this.redoStack,to=action==='undo'?this.redoStack:this.undoStack;if(!from.length)return;to.push(this.historyEntry());const entry=from.pop();this.spec=JSON.parse(entry.spec);this.selected=entry.selected;this.saveDraft();this.rebuild();this.refresh();return;}
   if(action==='weird'){const seed=1+Math.floor(Math.random()*9999);this.proportions={};if(this.commit(weirdCreature(seed))){this.selectNode('pelvis');this.framed=false;this.rebuild();this.status(`Странное существо №${seed}. Нажми ещё раз — будет другое.`);}return;}
   if(action==='template'){const id=this.$('rb-template').value;this.proportions={};if(this.commit(templateSpec(id))){this.selectNode('pelvis');this.framed=false;this.rebuild();this.status('Шаблон: '+RAGDOLL_TEMPLATES[id].name);}return;}
   if(action==='describe'){const text=this.$('rb-description').value.trim();if(!text)throw new Error('Опиши персонажа словами');const {spec,notes}=specFromDescription(text);this.proportions={};if(this.commit(spec)){this.framed=false;this.rebuild();this.status('Собрано без помощника: '+notes.join(', ')+'. Для свободной формы и картинки — «Собрать с помощником».');}return;}
   if(action==='ai'){await this.assistant();return;}
   if(action==='add'||action==='add-empty'){
    const empty=action==='add-empty',partner=this.partner(n),parent=this.node(n.parent);
    const central=this.symmetry&&!partner&&Math.abs(n.p[0])<.002;
    const suffix=central?'L':/[LR]$/.test(n.id)?n.id.slice(-1):'';
    const id=this.newId((empty?'pivot':'bone')+suffix);
    const siblings=this.spec.nodes.filter(x=>x.parent===n.id).length;
    const direction=parent&&!n.empty?new THREE.Vector3(...n.p).sub(new THREE.Vector3(...parent.p)):new THREE.Vector3(0,1,0).applyQuaternion(new THREE.Quaternion(...(n.orientation??[0,0,0,1])));
    if(direction.lengthSq()<1e-8)direction.set(0,1,0);
    direction.normalize();
    if(central)direction.set(-1,.35,0).normalize();
    else if(siblings){const across=new THREE.Vector3(1,0,0);if(Math.abs(direction.x)>.85)across.set(0,0,1);direction.addScaledVector(across,(siblings%2?1:-1)*(.45+.15*siblings)).normalize();}
    const add=(source,key,mirror)=>{
     const offset=direction.clone().multiplyScalar(empty?.13:.22);if(mirror)offset.x*=-1;
     const label=(empty?'Пустая кость ':'Кость ')+key.match(/\d+/)[0]+(key.endsWith('L')?' Л':key.endsWith('R')?' П':'');
     next.nodes.push(node(key,source.id,new THREE.Vector3(...source.p).add(offset).toArray(),Math.max(.014,source.r*.72),{label,...(empty?{empty:true,body:false}:{})}));
    };
    add(n,id,false);if(central||partner)add(partner||n,mirrorId(id),true);
    if(this.commit(next))this.selectNode(id);return;
   }
   if(action==='insert'||action==='insert-empty'){
    this.panel.querySelector('.rb-actions details').open=false;
    if(!n.parent)return;const empty=action==='insert-empty';
    const id=this.newId((empty?'pivot':'bone')+(/[LR]$/.test(n.id)?n.id.slice(-1):''));
    const insert=(child,key)=>{
     const parent=this.node(child.parent),at=empty?[...parent.p]:child.p.map((v,i)=>round((v+parent.p[i])/2));
     const options=empty?{empty:true,body:false,label:'Пустая кость'}:{shape:child.shape,limit:child.limit,sx:child.sx,sz:child.sz,label:'Кость'};
     next.nodes.push(node(key,parent.id,at,empty?parent.r:round((child.r+parent.r)/2),options));
     next.nodes.find(x=>x.id===child.id).parent=key;
    };
    insert(n,id);const partner=this.partner(n);if(partner)insert(partner,mirrorId(id));
    if(this.commit(next))this.selectNode(id);return;
   }
   if(action==='cancel-delete'){this.$('rb-delete-preview').hidden=true;return;}
   if(action==='delete'||action==='confirm-delete'){
    if(!n.parent)return;const twin=this.partner(n),remove=new Set([...descendants(this.spec,n.id),...(twin?descendants(this.spec,twin.id):[])]);
    const preview=this.$('rb-delete-preview');
    if(action==='delete'){
     preview.querySelector('p').textContent='Будут удалены ('+remove.size+'): '+[...remove].map(id=>this.node(id).label||id).join(', ');
     preview.hidden=false;preview.querySelector('[data-rb=cancel-delete]').focus();return;
    }
    if(preview.hidden)return;
    next.nodes=next.nodes.filter(x=>!remove.has(x.id));if(next.sculpt)next.sculpt=next.sculpt.filter(b=>!remove.has(b.part));
    if(this.commit(next))this.selectNode(n.parent);return;
   }
   if(action==='save'){const blob=new Blob([JSON.stringify(this.spec,null,1)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${this.spec.name.replace(/[^\p{L}\p{N}_-]+/gu,'-')||'ragdoll'}.ragdoll.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
   if(action==='load'){this.$('rb-file').click();return;}
   if(action==='edit-active'){const config=this.project.actors.get(this.project.activeId)?.config;if(config?.profile!=='custom')throw new Error('Активный персонаж собран не в конструкторе. Выбери его шаблон или добавь нового.');if(this.commit(structuredClone(config.ragdoll))){this.framed=false;this.rebuild();this.status('Загружен рагдолл активного персонажа');}return;}
   validateRagdollSpec(this.spec);
   if(action==='add-actor'){this.addActor(structuredClone(this.spec));this.refresh();this.status(`«${this.spec.name}» добавлен в сцену`);return;}
   if(action==='apply'){const id=this.project.activeId;this.prepare();this.record();this.project.replaceRagdoll(id,structuredClone(this.spec));this.changed();this.persist();this.refresh();this.status('Активный персонаж заменён. Ctrl + Z в сцене вернёт прежнего.');return;}
  }catch(error){this.status(error.message);this.toast(error.message);}
 }
 applyReplySpec(reply){const spec=creatureFromReply(reply,this.spec);if(this.commit(spec)){this.framed=false;this.rebuild();this.panel.querySelector('.rb-assistant').open=false;this.status((reply.message||'Готово')+' · Ctrl + Z в конструкторе вернёт прежний вариант.');}}
 // Manual path: the request goes to the clipboard, the answer comes back by paste.
 async assistantManual(text){
  const host=this.$('rb-manual');host.hidden=false;host.replaceChildren();
  const prompt=await requestText('ragdoll'),request=composeRequest(prompt,{description:text,image:this.image?'(картинку приложи к сообщению в чате сама/сам — в буфер она не попадает)':null,current:this.spec});
  const copied=await copyText(request);
  const box=pasteBox(host,{hint:copied?'Запрос скопирован. Вставь его в Claude Desktop, claude.ai, ChatGPT или другой чат, а ответ целиком — сюда.':'Буфер обмена недоступен — скопируй текст запроса из поля ниже вручную.',onApply:reply=>{this.applyReplySpec(reply);host.hidden=true;}});
  if(!copied){const source=document.createElement('textarea');source.rows=6;source.readOnly=true;source.value=request;box.box.prepend(source);}
  box.copyButton.onclick=async()=>{box.status.textContent=(await copyText(request))?'Скопировано.':'Не удалось скопировать — выдели текст запроса и скопируй вручную.';};
  this.status('Ожидаю ответ из чата.');
 }
 async checkAssistant(){
  if(this.assistantBusy)return;
  const provider=getProvider(),label=this.$('rb-assistant-status');
  label.textContent='Проверяю подключение…';
  try{const status=await assistantConnection(provider);if(getProvider()===provider&&!this.assistantBusy)label.textContent=status.message;}
  catch(error){if(getProvider()===provider&&!this.assistantBusy)label.textContent=error.message;}
 }
 async assistant(){
  if(this.assistantBusy)return;
  const text=this.$('rb-description').value.trim(),provider=getProvider();
  const label=this.$('rb-assistant-status'),button=this.panel.querySelector('[data-rb=ai]');
  if(!text&&!this.image){label.textContent='Добавь описание или картинку.';return;}
  this.assistantBusy=true;button.disabled=true;this.$('rb-provider').disabled=true;
  label.textContent='Проверяю подключение…';
  try{
   if(provider==='manual'){await this.assistantManual(text);label.textContent='Ожидаю ответ из чата.';return;}
   const status=await assistantConnection(provider);
   if(!status.ready)throw new Error(status.message??'Помощник недоступен');
   if(status.busy)throw new Error('Уже выполняется запрос. Дождись ответа.');
   label.textContent=PROVIDERS[provider]+' · собираю существо…';
   const current=this.spec;
   const response=await fetch('/api/assistant/ragdoll',{method:'POST',headers:{'Content-Type':'application/json','X-Pose-Token':status.token},body:JSON.stringify({description:text,image:this.image??null,current,provider}),signal:AbortSignal.timeout(150000)});
   const reply=await response.json();if(!response.ok)throw new Error(reply.error||'Помощник не ответил');
   if(this.preview||this.spec!==current)throw new Error('Вернись к сборке и повтори запрос для текущего черновика.');
   this.applyReplySpec(reply);
  }catch(error){
   label.textContent=error.name==='TimeoutError'?'Помощник не ответил вовремя. Повтори запрос.':error.message;
   this.status(label.textContent);
  }finally{this.assistantBusy=false;button.disabled=false;this.$('rb-provider').disabled=false;}
 }
}
