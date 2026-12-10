import {AssetSizePanel} from './asset-size-panel.js';
import {ResetState} from './reset-state.js';
import {CollisionDebug} from './collision-debug.js';
import {AvatarLibrary} from './avatars.js';
import {setupPanelTabs} from './panel-tabs.js';
import {ObjectMenu} from './object-menu.js';
import {RagdollTools} from './ragdoll-tools.js';
import {PoseGizmos} from './pose-gizmos.js';
import {BodyPanel} from './body-panel.js';
import {bodyFromProfile} from './body-model.js';
import {ACTOR_COLOR_STYLE,actorColor} from './actor-color.js';
import {RagdollConstructor} from './ragdoll-constructor.js';
import {FANTASY_RAGDOLLS,templateSpec} from './ragdoll-builder.js';
import {poseAtPlacement} from './pose-library.js';
import {validateHand} from './hands.js';
import {RigEditor} from './rig-editor.js';
import {skinControls} from './skin-panel.js';
import {sculptControls,SculptStroke,locateOnSkin,brushState} from './sculpt.js';
import {attachPart} from './staging-data.js';
import {AssetLibrary} from './asset-library.js';
import {AssetImportPanel} from './asset-import.js';
import {MotionImportPanel} from './motion-import-panel.js';
import {StagingPanel} from './staging-panel.js';
import {PoseGraphPanel} from './pose-graph-panel.js';
import {emptyGraph} from './pose-graph.js';
import './style.css';
import * as THREE from 'three';
import {Ragdoll,STEP} from './physics.js';
import {PARTS,PRESETS,RIG_SCHEMA} from './rig.js';
import {StudioView} from './view.js';
import {MotionController} from './motion.js';
import {UniMatePanel} from './unimate.js';
import {SceneProject} from './project.js';
import {PlacementControls} from './placement-controls.js';
import {Annotations} from './annotations.js';
import {AssistantPanel} from './assistant.js';
import {HandEditor} from './hand-editor.js';
import {CHARACTER_PROFILES} from './characters.js';
import {zipSync,strToU8} from 'fflate';
const $=id=>document.getElementById(id);
let toastTimer;
function toast(message){$('toast').textContent=message;$('toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),2600);}
// Drag targets stay inside the scene (placement allows ±99 m) and above the floor.
// A tighter box pulled far-away figures towards its edge, against the mouse.
const DRAG_MIN=new THREE.Vector3(-99,.025,-99),DRAG_MAX=new THREE.Vector3(99,50,99);
function download(name,data,type='application/json'){const blob=data instanceof Blob?data:new Blob([typeof data==='string'?data:JSON.stringify(data,null,2)],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function boot(){
 let ragdollBuilder;
 // Capture editor shortcuts before scene tools (including their capture listeners).
 window.addEventListener('keydown',e=>{
  if(!ragdollBuilder||ragdollBuilder.panel.hidden||e.target.closest?.('#assistant-panel'))return;
  ragdollBuilder.handleKey(e);e.stopImmediatePropagation();
 },true);
 window.addEventListener('keyup',e=>{
  if(ragdollBuilder&&!ragdollBuilder.panel.hidden&&!e.target.closest?.('#assistant-panel'))e.stopImmediatePropagation();
 },true);
 let rig=await Ragdoll.create();const view=new StudioView($('viewport'),rig);let motion=new MotionController(rig);
 const project=new SceneProject(rig,view,motion);const cleanScene=project.export();
 let tool='drag',mode='pose',selected=null,pointerId=null,dragPlane=null,history=[],future=[],saved=[],activePreset='contrapposto';
 let skinUI=null,inspectorTabs=null,rotateStart=null,transformId=null,propTransform=null,ragdollTools,rigEditor,placement,annotations,handEditor,assistant,poseGraph,staging,poseGizmos,bodyPanel;
 let sceneRevision=0;
 const propHandle=new THREE.Object3D();view.scene.add(propHandle);
 function sceneState(){return {scene:project.export(),time:motion.time,mode};}
 function restoreState(state){sceneRevision++;if(state.mode&&state.mode!==mode)setMode(state.mode);project.restore(state.scene);motion.time=state.time;syncProjectUI();placement.refresh();}
 function record(){sceneRevision++;annotations?.clear();history.push(sceneState());if(history.length>60)history.shift();future=[];updateHistory();}
 function updateHistory(){$('undo').disabled=history.length===0;$('redo').disabled=future.length===0;}
 let storageWarning=false;
 function persist(){try{localStorage.setItem('pose-lab-session-v1',JSON.stringify(rig.snapshot()));localStorage.setItem('pose-lab-scene-session-v1',JSON.stringify(project.export()));storageWarning=false;}catch{if(!storageWarning){storageWarning=true;toast('Автосохранение недоступно или заполнено. Сохрани сцену в файл через Ctrl + S.');}}}
 function updateSelection(){const p=rig.parts.get(selected);$('selection-name').textContent=p?.def.label??'Нажми на фигуру';$('selection-details').textContent=p?`${p.def.mass} кг · ${p.pinned?'Заморожена':p.anchor?'На булавке — держится в точке, вращается':'Свободное движение'}`:'Выбери часть тела, чтобы переместить, повернуть или закрепить её.';$('pin-selected').disabled=!p||mode==='motion';$('pin-selected').textContent=p?.pinned?'Разморозить':'Заморозить часть';$('selection-dot').style.background=p?'#d6f68a':'#596959';$('pin-count').textContent=`${[...rig.parts.values()].filter(p=>p.pinned).length} фиксаций`;$('selected-label').hidden=!p;$('selected-label').textContent=p?`${p.pinned?'◆  ':''}${p.def.label}`:'';view.select(selected);view.paintSkin?.(view.actorViews.get(project.activeId));}
 function select(id){selected=id;updateSelection();staging?.refresh();if(tool==='rotate'&&mode!=='motion'){view.gizmo.setMode('rotate');view.gizmo.setSpace('local');const prop=!selected&&placement?.selection.size===1?project.objects.find(o=>placement.selection.has(o.id)):null;if(prop){propHandle.position.copy(new THREE.Box3().setFromObject(prop.mesh).getCenter(new THREE.Vector3()));propHandle.quaternion.copy(prop.mesh.quaternion);propHandle.userData.propId=prop.id;view.gizmo.attach(propHandle);}else if(selected)view.gizmo.attach(view.handle);else view.gizmo.detach();}else if(tool!=='shape')view.gizmo.detach();rigEditor?.refresh(true);updateHint();}
 // Posing gizmos follow Ragdoll's numbering 1–0; rig editing uses letters.
 const TOOL_KEYS={KeyG:'drag',Digit1:'drag',KeyR:'rotate',Digit2:'rotate',Digit3:'move',KeyP:'pin',Digit4:'pin',KeyA:'attach',Digit5:'attach',Digit6:'drop',Digit7:'smooth',Digit8:'mask',Digit9:'force',Digit0:'restore',KeyB:'shape',KeyJ:'limit',KeyK:'sculpt'};
 const TOOL_HINTS={drag:'<span><kbd>ЛКМ</kbd> потянуть часть тела</span><span><kbd>ПКМ</kbd> меню / потяни — камера</span><span><kbd>Ctrl + клик</kbd> заморозить</span><span><kbd>Shift + ЛКМ</kbd> перенос</span><span><kbd>Shift + колесо</kbd> поворот</span>',rotate:'<span><kbd>ЛКМ</kbd> тяни часть — поворот в суставе</span><span><kbd>Shift + ЛКМ</kbd> повернуть всю фигуру</span><span><kbd>кольца</kbd> точный поворот по осям</span>',move:'<span><kbd>ЛКМ</kbd> тяни часть — она не поворачивается</span><span>корпус стоит, подстраивается цепочка до него</span>',pin:'<span><kbd>ЛКМ</kbd> приколоть / снять булавку</span><span>часть держится в точке, но вращается</span><span><kbd>P</kbd> снова — к перетаскиванию</span>',attach:'<span><kbd>ЛКМ</kbd> потяни от части к другой части или предмету</span><span>или клик — часть, клик — цель</span>',explode:'<span><kbd>ЛКМ</kbd> нажми и тяни в сторону — мощность и радиус</span><span>отпусти — взрыв</span><span>включит физику · Ctrl + Z вернёт позу</span>',drop:'<span><kbd>ЛКМ</kbd> нажми и тяни в сторону — часть тяжелеет</span><span>дальше — сильнее</span><span>по тазу — вся фигура</span>',smooth:'<span><kbd>ЛКМ</kbd> нажми и тяни в сторону — плавно к исходной позе</span><span>дальше — сильнее</span>',mask:'<span><kbd>ЛКМ</kbd> заморозить / разморозить часть</span><span><kbd>Ctrl + клик</kbd> то же в любом инструменте</span>',force:'<span><kbd>ЛКМ</kbd> потяни стрелку от части и отпусти — удар</span><span>длина стрелки — сила</span>',restore:'<span><kbd>ЛКМ</kbd> по части — вернуть её и всё ниже в исходную позу</span><span>по тазу — выпрямить всю фигуру</span>',light:'<span><kbd>ЛКМ</kbd> тяни от фигуры к полу — тень ляжет туда</span><span>короткий жест — солнце высоко</span>',shape:'<span><kbd>ЛКМ</kbd> выбрать часть</span><span><kbd>гизмо</kbd> сдвиг или размер формы столкновений</span><span>поля — во вкладке «Объект»</span>',limit:'<span><kbd>ЛКМ</kbd> выбрать сустав</span><span>секторы — допустимые углы; значения — во вкладке «Объект»</span>',sculpt:'<span><kbd>ЛКМ</kbd> тяни по скину — добавить объём</span><span>кисть и сила — вкладка «Фигура» → «Скин рагдолла»</span><span>работает со скином рагдолла из конструктора</span>'};
 function updateHint(){const hint=$('bottom-hint');if(!hint)return;hint.innerHTML=tool==='attach'&&selected?'<span>Теперь нажми на другую часть тела или на предмет — к чему привязать: <b>'+rig.parts.get(selected).def.label+'</b></span>':TOOL_HINTS[tool]??TOOL_HINTS.drag;}
 function setTool(next){const previous=tool;tool=next;document.querySelectorAll('[data-tool]').forEach(b=>{b.classList.toggle('active',b.dataset.tool===tool);b.setAttribute('aria-pressed',String(b.dataset.tool===tool));});if((tool==='shape'||tool==='limit')&&previous!==tool)inspectorTabs?.select('object');if(tool==='sculpt'&&previous!==tool){inspectorTabs?.select('figure');if(!project.actors.get(project.activeId)?.config.ragdoll)toast('Лепка работает со скином рагдолла из конструктора. Добавь такого персонажа или собери его в конструкторе.');else if(view.variant!=='anatomical'){view.setVariant('anatomical');syncProjectUI();}}select(selected);}
 function endPointer(){if(pointerId===null)return;const id=pointerId;pointerId=null;rig.endDrag();view.controls.enabled=!view.navigation?.enabled;try{view.renderer.domElement.releasePointerCapture(id);}catch{}persist();}
 function finishTransform(){if(propTransform){propTransform=null;view.controls.enabled=!view.navigation?.enabled;project.settleSteps=24;persist();return;}if(!transformId)return;transformId=null;rotateStart=null;rig.endRotate();view.controls.enabled=!view.navigation?.enabled;updateSelection();persist();}
 function setMode(next){placement?.finish();endPointer();finishTransform();motion.playing=false;mode=next;rig.paused=false;for(const a of project.actors.values()){a.motion.playing=false;a.rig.paused=false;a.rig.setMode(next==='physics'?'physics':'pose');}document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode&&!document.body.classList.contains('building-creature')));$('mode-label').textContent={pose:'POSE MODE',physics:'PHYSICS MODE',motion:'MOTION MODE'}[mode];$('physics-settings').hidden=mode!=='physics';$('motion-panel').hidden=mode!=='motion';$('pose-library').hidden=mode==='motion';$('pause').textContent='Приостановить физику';syncLimp();$('scene-description').innerHTML={pose:'Потяни за любую часть тела.<br>Остальное подстроится.',physics:'Гравитация и контакт с полом.<br>Закрепи часть тела или потяни её.',motion:'Движение на едином скелете.<br>Останови клип и продолжи постановку.'}[mode];if(mode==='motion'){motion.seek(motion.time);view.gizmo.detach();}select(selected);updateMotionUI();}
 function undo(){if(!history.length)return;placement.finish();future.push(sceneState());restoreState(history.pop());updateHistory();updateSelection();persist();toast('Действие отменено');}
 function redo(){if(!future.length)return;placement.finish();history.push(sceneState());restoreState(future.pop());updateHistory();updateSelection();persist();toast('Действие повторено');}
 function syncCharacters(){
  $('character-active').replaceChildren();for(const a of project.actors.values()){const o=document.createElement('option');o.value=a.id;o.textContent=a.name;$('character-active').append(o);}$('character-active').value=project.activeId;const a=project.actors.get(project.activeId);$('character-name').value=a.name;syncCharacterColor();project.avatars?.sync();for(const key of ['scale','width','head']){$('character-'+key).value=a.config[key];$('character-'+key+'-value').textContent=Math.round(a.config[key]*100)+'%';}$('open-hands').disabled=rig.creature;$('pin-feet').disabled=rig.creature;$('character-remove').disabled=project.actors.size<2;document.querySelector('.model-card strong').textContent=a.name;document.querySelector('.model-card p').textContent=a.config.ragdoll?`Свой рагдолл · ${a.config.ragdoll.name}`:CHARACTER_PROFILES[a.config.profile].name;$('part-count').textContent=`Звеньев: ${rig.parts.size}`;const custom=!!a.config.ragdoll;$('model-variant').options[0].textContent=custom?'Скин · гладкая оболочка':'Плавный манекен · по референсу';$('model-variant').options[1].textContent=custom?'Звенья рагдолла · блоки':'Обрубовка · примитивы';skinUI?.sync?.();document.querySelector('.model-card span').textContent=`${rig.creature?'RAGDOLL':'FULL BODY'} • ${rig.joints.length} JOINTS`;bodyPanel?.sync();
 }
 project.onActivate=a=>{poseGraph?.refresh();rig=a.rig;motion=a.motion;selected=null;view.select(null);ragdollTools?.apply();ragdollTools?.refresh();if(handEditor){handEditor.rig=rig;if(rig.creature)handEditor.panel.hidden=true;}syncPhysicsUI();syncCharacters();updateSelection();updateMotionUI();$('model-variant').value=view.variant;$('material').value=view.style;staging?.refresh();};
 $('character-active').onchange=e=>{endPointer();placement.finish();project.activate(e.target.value);placement.select(e.target.value);};
 const fantasyGroup=document.createElement('optgroup');fantasyGroup.label='Фэнтези';
 for(const [id,{name}]of Object.entries(FANTASY_RAGDOLLS))fantasyGroup.append(new Option(name,'fantasy:'+id));
 $('character-profile').add(fantasyGroup);
 $('character-add').onclick=()=>{try{const value=$('character-profile').value,fantasy=value.startsWith('fantasy:')?value.slice(8):null,profile=fantasy?'custom':value;
  if(!fantasy&&profile==='custom'&&ragdollBuilder.spec.nodes.length<2){ragdollBuilder.toggle(true);ragdollBuilder.status('Добавьте первую кость для переноса в сцену');return;}
  endPointer();placement.finish();record();setMode('pose');const a=project.addActor(profile,profile==='custom'?{ragdoll:fantasy?templateSpec(fantasy):structuredClone(ragdollBuilder.spec)}:['octopus','spider'].includes(profile)?{}:{body:bodyFromProfile(profile)});placement.select(a.id);view.frame();persist();}catch(error){toast(error.message);}};
 $('character-remove').onclick=()=>{try{placement.finish();record();project.removeActor(project.activeId);placement.refresh();persist();}catch(error){toast(error.message);}};
 $('character-name').onchange=e=>{record();project.actors.get(project.activeId).name=e.target.value.trim().slice(0,120)||'Персонаж';syncCharacters();placement.refresh();persist();};
 for(const key of ['scale','width','head']){$('character-'+key).oninput=e=>$('character-'+key+'-value').textContent=Math.round(Number(e.target.value)*100)+'%';$('character-'+key).onchange=e=>{placement.finish();record();project.configureActor(project.activeId,{[key]:Number(e.target.value)});syncProjectUI();persist();};}
 syncCharacters();
 placement=new PlacementControls(project,{record,persist,before:()=>{endPointer();finishTransform();},onSelect:select,onChange:()=>{updateSelection();updateMotionUI();},canGrabProp:()=>tool==='drag'&&mode!=='motion',onShiftDrag:(e,hit,id)=>{if(tool!=='rotate'||mode==='motion')return false;e.preventDefault();e.stopImmediatePropagation();placement.finish();if(id!==project.activeId)project.activate(id);select(null);poseGizmos.turn(e);return true;},onPropClick:propId=>{if(tool!=='attach')return false;if(!selected){toast('Сначала нажми на часть тела, потом на предмет');return true;}try{prepare();record();attachPart(project,project.activeId,selected,propId,true);syncProjectUI();persist();toast(`${rig.parts.get(selected).def.label} привязана к предмету`);}catch(error){toast(error.message);}return true;}});
 project.placement=placement;
 const canvas=view.renderer.domElement;
 canvas.addEventListener('contextmenu',e=>e.preventDefault());
 poseGizmos=new PoseGizmos({project,placement,record,persist,toast,changed:()=>{updateSelection();syncProjectUI();},physics:()=>{if(mode==='motion')return false;if(mode!=='physics')setMode('physics');return true;}});
 canvas.addEventListener('pointerdown',e=>{
  if(e.shiftKey||e.button!==0||mode==='motion'||(tool==='rotate'&&view.gizmo.axis))return;
  const {hit}=view.pick(e.clientX,e.clientY);
  if(!hit){if(tool==='light'||tool==='explode'){e.stopImmediatePropagation();e.preventDefault();poseGizmos.down(e,tool,null);}return;}
  if(hit.object.userData.entityId!==project.activeId)project.activate(hit.object.userData.entityId);select(hit.object.userData.id);
  if(e.ctrlKey||e.metaKey){e.stopImmediatePropagation();e.preventDefault();record();rig.togglePin(selected);updateSelection();persist();return;}
  // Ragdoll-style gizmos with their own gesture (pose-gizmos.js).
  if(poseGizmos.handles(tool)){e.stopImmediatePropagation();e.preventDefault();poseGizmos.down(e,tool,hit);updateSelection();return;}
  if(tool!=='drag'&&tool!=='move')return;
  e.stopImmediatePropagation();e.preventDefault();record();
  // «Сдвинуть» (Ragdoll Move): the part keeps its orientation, the first branching parent stays.
  if(rig.beginDrag(selected,hit.point,tool==='move'?{orient:true,freeze:true}:{})){rig.drag.pointerOffset=rig.drag.target.clone().sub(hit.point);pointerId=e.pointerId;view.controls.enabled=false;canvas.setPointerCapture(e.pointerId);dragPlane=new THREE.Plane().setFromNormalAndCoplanarPoint(view.camera.getWorldDirection(new THREE.Vector3()),hit.point);}
 },true);
 canvas.addEventListener('pointermove',e=>{
  if(pointerId!==e.pointerId||!rig.drag)return;
  const {ray}=view.pick(e.clientX,e.clientY);const target=ray.intersectPlane(dragPlane,new THREE.Vector3());
  if(target){target.add(rig.drag.pointerOffset??new THREE.Vector3());target.clamp(DRAG_MIN,DRAG_MAX);rig.drag.target.copy(target);}
 });
 canvas.addEventListener('pointerup',endPointer);canvas.addEventListener('pointercancel',endPointer);canvas.addEventListener('lostpointercapture',endPointer);window.addEventListener('blur',()=>{endPointer();finishTransform();});
 view.gizmo.addEventListener('dragging-changed',e=>{
  if(view.gizmo.object===rigEditor?.handle){view.controls.enabled=!e.value;if(e.value)rigEditor.gizmoStart();else rigEditor.gizmoEnd();return;}
  if(e.value&&view.gizmo.object===propHandle){const o=project.objects.find(o=>o.id===propHandle.userData.propId);if(o){record();propTransform={o,pivot:propHandle.position.clone(),q:propHandle.quaternion.clone(),position:o.mesh.position.clone()};view.controls.enabled=false;}}
  // R rotates the joint like FK: the limb and everything below it turn around the joint.
  else if(e.value&&selected){record();transformId=selected;rotateStart=view.handle.quaternion.clone();rig.beginRotate(selected);view.controls.enabled=false;}
  else finishTransform();
 });
 view.gizmo.addEventListener('objectChange',()=>{if(view.gizmo.object===rigEditor?.handle){rigEditor.gizmoChange();return;}if(propTransform){const {o,q,pivot,position}=propTransform,delta=propHandle.quaternion.clone().multiply(q.clone().invert());const next=position.clone().sub(pivot).applyQuaternion(delta).add(propHandle.position);project.restoreProps([{id:o.id,position:next.toArray(),rotation:propHandle.quaternion.toArray()}]);}else if(transformId&&rotateStart){rig.updateRotate(view.handle.quaternion.clone().multiply(rotateStart.clone().invert()));}});
 document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
 document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
  if(ragdollBuilder&&!ragdollBuilder.panel.hidden)ragdollBuilder.toggle(false);
  if(b.dataset.mode===mode)return;
  record();setMode(b.dataset.mode);
 });
 document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{view.setView(b.dataset.view);document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x===b));});
 $('undo').onclick=undo;$('redo').onclick=redo;$('frame').onclick=()=>view.frame();
 $('pin-selected').onclick=()=>{if(selected){record();rig.togglePin(selected);updateSelection();persist();}};
 $('pin-feet').onclick=()=>{if(mode==='motion')return;record();for(const id of ['footL','footR'])if(rig.parts.has(id)&&!rig.parts.get(id).pinned)rig.togglePin(id);updateSelection();persist();toast('Стопы закреплены');};
 $('clear-pins').onclick=()=>{record();rig.clearPins();updateSelection();persist();};
 $('strength').oninput=e=>{rig.stiffness=Number(e.target.value)/100;$('strength-value').textContent=`${e.target.value}%`;};
 $('collisions').onchange=e=>{record();project.setCollisionMode(e.target.value);syncPhysicsUI();persist();};
 $('render-quality').onchange=e=>{record();view.setRenderQuality(e.target.value);persist();};
 $('cross-collisions').onchange=e=>{record();project.setCrossCollisions(e.target.checked);persist();};
 function syncPhysicsUI(){$('cross-collisions').checked=project.crossCollisions;$('collisions').value=project.collisionMode;$('render-quality').value=view.renderQuality;$('strength').value=rig.stiffness*100;$('strength-value').textContent=Math.round(rig.stiffness*100)+'%';$('gravity').value=rig.gravity;$('gravity-value').textContent=rig.gravity.toFixed(2);$('collision-note').textContent=project.collisionMode==='off'?'Контакты отключены, включая пол. В режиме физики фигура падает сквозь окружение.':'Суставы и фиксации работают во всех режимах.';}
 $('joints').onchange=e=>view.markers.visible=e.target.checked;
 $('move-scope').onchange=e=>$('placement-status').textContent=e.target.value==='pose'?'Shift меняет текущую позу; сохранённые ключи остаются на месте.':'Поза, ключи и готовая анимация переносятся вместе.';
 $('grid').onchange=e=>view.grid.visible=e.target.checked;
 $('model-variant').onchange=e=>{view.setVariant(e.target.value);rigEditor?.refresh(true);toast(rig.creature?(e.target.value==='block'?'Показаны звенья рагдолла':'Показан скин'):(e.target.value==='block'?'Обрубовка · поза сохранена':'Плавный манекен · поза сохранена'));};
 function syncCharacterColor(){
  const state=view.actorViews.get(project.activeId);
  $('character-color-row').hidden=state.style!==ACTOR_COLOR_STYLE;
  $('character-color').value=actorColor(state.id,state.indexColor);
  $('character-color-reset').disabled=!state.indexColor;
 }
 $('material').onchange=e=>{record();view.applyStyle(e.target.value);syncCharacterColor();persist();};
 function setCharacterColor(color){
  const state=view.actorViews.get(project.activeId);
  if(state.indexColor===color)return;
  record();state.indexColor=color;view.applyStyle(state.style);syncCharacterColor();persist();
 }
 $('character-color').onchange=e=>setCharacterColor(e.target.value);
 $('character-color-reset').onclick=()=>setCharacterColor(undefined);
 $('gravity').oninput=e=>{rig.gravity=Number(e.target.value);$('gravity-value').textContent=rig.gravity.toFixed(2);};
 function syncLimp(){ragdollTools?.refresh();}
 $('pause').onclick=()=>{const paused=!rig.paused;for(const a of project.actors.values())a.rig.paused=paused;$('pause').textContent=rig.paused?'Продолжить физику':'Приостановить физику';};
 $('reset').onclick=()=>{record();setMode('pose');rig.setPreset('neutral');select(null);activePreset='neutral';updatePresetSelection();persist();toast('Фигура сброшена');};
 $('save-pose').onclick=()=>download('pose-lab-scene.json',project.export());
 $('export-pose').onclick=()=>download('pose-lab-pose.json',rig.snapshot());
 $('export-image').onclick=async()=>{const image=project.renderFrame($('export-pass').value);download('pose-lab-frame.png',await (await fetch(image)).blob());};
 $('stage').onchange=e=>{placement.finish();record();project.setStage(e.target.value);placement.refresh();persist();};
 $('aspect').onchange=e=>project.aspect=e.target.value;
 $('shot-prompt').oninput=e=>project.prompt=e.target.value;
 $('capture-key').onclick=()=>poseGraph.capture();
 $('clear-keys').onclick=()=>{record();project.keys=[];project.actors.get(project.activeId).graph=emptyGraph();persist();syncProjectUI();};
 function syncProjectUI(){view.invalidate?.();skinUI?.sync?.();ragdollTools?.apply();ragdollTools?.refresh();staging?.refresh();project.avatars?.sync();syncPhysicsUI();poseGraph?.refresh();placement?.refresh();if(handEditor&&!rig.creature)handEditor.refresh();syncCharacters();$('stage').value=project.stage;$('aspect').value=[...$('aspect').options].some(o=>o.value===project.aspect)?project.aspect:'custom';$('shot-prompt').value=project.prompt;$('model-variant').value=view.variant;$('material').value=view.style;$('key-count').textContent=`Ключевых поз: ${project.keys.length}`;updateSelection();updateMotionUI();}
 $('export-frames').onclick=async()=>{
  const button=$('export-frames');button.disabled=true;button.textContent='Собираю кадры…';
  const states=[...project.actors.values()].map(a=>({a,pose:a.rig.snapshot(),time:a.motion.time,playing:a.motion.playing,paused:a.rig.paused})),duration=Math.max(...states.map(s=>s.a.motion.duration));for(const s of states){s.a.motion.playing=false;s.a.rig.paused=true;}
  try{const files={'scene.json':strToU8(JSON.stringify(project.export(),null,2)),'motion.json':strToU8(JSON.stringify(motion.clip,null,2)),'description.txt':strToU8(project.prompt+'\n\n8 reference frames, evenly sampled from the current clip. This is a storyboard, not a video file. Depth is a linear camera-space guide (1–8 m), not a model-specific encoding.')};
   for(let i=0;i<8;i++){for(const s of states)s.a.motion.seek(Math.min(i/7*duration,s.a.motion.duration));view.sync();const url=project.renderFrame($('export-pass').value,1280);files[`frame-${String(i+1).padStart(3,'0')}.png`]=new Uint8Array(await(await fetch(url)).arrayBuffer());}
   download('pose-lab-video-reference.zip',new Blob([zipSync(files,{level:1})],{type:'application/zip'}));toast('8 кадров, сцена и описание сохранены в ZIP');
  }catch(error){toast(error.message);}finally{for(const s of states){s.a.rig.restore(s.pose);s.a.motion.time=s.time;s.a.motion.playing=s.playing;s.a.rig.paused=s.paused;}button.disabled=false;button.textContent='Кадры клипа ↓';}
 };

 function updatePresetSelection(){document.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('active',b.dataset.preset===activePreset));}
 function thumbnail(){
  view.sync();
  const state=view.actorViews.get(project.activeId),camera=view.camera.clone(),box=new THREE.Box3();
  if(state.avatar)box.setFromObject(state.avatar.group,true);
  else if(state.skin?.mesh.visible)box.setFromObject(state.skin.mesh,true);
  else for(const {group} of state.meshes.values())box.expandByObject(group);
  const aim=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
  camera.aspect=160/102;camera.position.copy(aim).addScaledVector(new THREE.Vector3(2.45,.7,4.2).normalize(),Math.max(1.2,size.length()*2.25));
  camera.lookAt(aim);camera.updateProjectionMatrix();
  const visible=new Set([view.floor,...[...state.meshes.values()].map(m=>m.group),...state.jointMeshes.map(m=>m.ball),state.skin?.mesh,state.avatar?.group]);
  const hidden=view.scene.children.filter(o=>o.visible&&!o.isLight&&!visible.has(o));
  try{
   hidden.forEach(o=>o.visible=false);
   view.renderer.setSize(160,102,false);view.renderer.render(view.scene,camera);
   return canvas.toDataURL('image/webp',.75);
  }finally{hidden.forEach(o=>o.visible=true);view.resize();view.invalidate?.();}
 }
 function selectLibraryPose(pose,preset=null,hands=null){
  const placed=poseAtPlacement(rig,pose,rig.snapshot());
  const handPoses=hands&&!rig.creature?Object.entries(hands).map(([id,pose])=>[id,validateHand(pose)]):[];
  if(handPoses.some(([id])=>!['handL','handR'].includes(id)))throw Error('Неизвестная кисть');
  record();setMode('pose');rig.restore(placed);
  for(const [id,pose] of handPoses)view.setHandPose(id,pose);
  if(handPoses.length)handEditor?.refresh();
  activePreset=preset;updatePresetSelection();updateSelection();persist();
 }
 function poseCard(name,image){
  const button=document.createElement('button'),thumb=document.createElement('img'),label=document.createElement('span');
  button.className='pose-card';thumb.src=image;thumb.alt='';label.textContent=name;button.append(thumb,label);return button;
 }
 const initial=rig.snapshot();
 for(const [id,preset]of Object.entries(PRESETS)){
  rig.setPreset(id);
  const button=poseCard(preset.name,thumbnail());button.dataset.preset=id;
  button.onclick=()=>{
   if(!rig.presets[id]){toast('Для этого существа доступны исходная и сохранённые позы.');return;}
   placement.finish();endPointer();finishTransform();
   const before=rig.snapshot();
   rig.setPreset(id);const pose=rig.snapshot();rig.restore(before);
   selectLibraryPose(pose,id);
  };
  $('presets').append(button);
 }
 rig.restore(initial);updatePresetSelection();
 function renderSaved(){
  $('saved-poses').replaceChildren();
  saved.forEach((s,index)=>{
   const button=poseCard(s.name,s.image);button.title='Нажми, чтобы применить. Shift + клик — удалить.';
   button.onclick=e=>{
    if(e.shiftKey){saved.splice(index,1);if(storeSaved())renderSaved();else saved.splice(index,0,s);return;}
    try{placement.finish();endPointer();finishTransform();selectLibraryPose(s.pose,null,s.hands);}
    catch{toast('Поза из другого скелета. Выбери персонажа, для которого она сохранена.');}
   };
   $('saved-poses').append(button);
  });
 }
 function storeSaved(){
  try{localStorage.setItem('pose-lab-library-v1',JSON.stringify(saved));}
  catch{toast('Хранилище заполнено. Сохрани позу в JSON.');return false;}
  return true;
 }
 function saveLibraryPose(){
  if(saved.length>=12){toast('В библиотеке 12 поз. Shift + клик по позе — удалить.');return;}
  let number=1;while(saved.some(s=>s.name===`Поза ${number}`))number++;
  const pose=rig.snapshot(),image=thumbnail();
  const hands=rig.creature?null:structuredClone(view.handPoses);
  saved.push({name:`Поза ${number}`,pose,image,hands});
  if(!storeSaved()){saved.pop();return;}
  renderSaved();$('saved-poses').lastElementChild.scrollIntoView({block:'nearest',inline:'nearest'});
  toast('Поза добавлена в библиотеку');
 }
 $('save-slot').onclick=$('save-library-pose').onclick=saveLibraryPose;
 try{
  const data=JSON.parse(localStorage.getItem('pose-lab-library-v1')??'[]');
  if(Array.isArray(data))saved=data.slice(0,12).filter(s=>s?.pose?.version===1&&Array.isArray(s.pose.parts)&&typeof s.name==='string'&&typeof s.image==='string'&&s.image.startsWith('data:image/'));
  renderSaved();const session=localStorage.getItem('pose-lab-session-v1');
  if(session){rig.restore(JSON.parse(session));activePreset=null;updatePresetSelection();}
 }catch{}
 $('load-file').onclick=()=>$('file-input').click();
 async function openFile(file){try{if(file.size>20*1024*1024)throw new Error('Файл превышает 20 МБ');let data;try{data=JSON.parse(await file.text());}catch{throw new Error(`«${file.name}» — не файл сцены POSE / LAB (нужен .json)`);}endPointer();placement.finish();if(data.format==='pose-lab-scene'){project.validate(data);record();setMode('pose');project.restore(data);project.workspace.resetScene??=project.export({includeWorkspace:false});syncProjectUI();persist();toast(`Сцена «${file.name}» открыта · Ctrl + Z вернёт прежнюю`);}else if(data.format==='pose-lab-motion'){motion.load(data);record();setMode('motion');toast('Клип импортирован');}else{rig.validate(data);record();setMode('pose');rig.restore(data);persist();toast('Поза импортирована');}updateSelection();}catch(error){toast(error.message);}}
 $('file-input').onchange=async e=>{const file=e.target.files[0];if(file)await openFile(file);e.target.value='';};
 $('open-scene').onclick=()=>$('file-input').click();
 // A .json dropped on the viewport opens like «Открыть»; .glb/.gltf go to the asset importer.
 $('viewport').addEventListener('drop',e=>{const file=[...e.dataTransfer?.files??[]].find(f=>/\.json$/i.test(f.name));if(!file)return;e.preventDefault();openFile(file);});
 function updateMotionUI(){for(const a of project.actors.values())a.motion.onSample=f=>{if(f.hands)Object.assign(view.actorViews.get(a.id).handPoses,structuredClone(f.hands));};$('clip-name').textContent=motion.clip.name;$('timeline').max=motion.duration;$('timeline').value=motion.time;$('motion-time').textContent=`${motion.time.toFixed(2)} / ${motion.duration.toFixed(2)} s`;$('play-motion').textContent=motion.playing?'Ⅱ':'▶';$('play-motion').setAttribute('aria-label',motion.playing?'Пауза клипа':'Воспроизвести клип');}
 $('play-motion').onclick=()=>{if(motion.time>=motion.duration)motion.seek(0);motion.playing=!motion.playing;updateMotionUI();};
 $('timeline').oninput=e=>{sceneRevision++;motion.playing=false;motion.seek(Number(e.target.value));updateMotionUI();};
 $('loop').onchange=e=>motion.loop=e.target.checked;
 $('export-motion').onclick=()=>download('pose-lab-motion.json',motion.clip);
 new UniMatePanel({project,toast,apply:(actor,clip)=>{record();project.activate(actor.id);motion.load(clip);setMode('motion');updateMotionUI();persist();}});
 $('export-rig').onclick=()=>download('pose-lab-rig.json',rig.schema);
 window.addEventListener('keydown',e=>{if(e.target.matches?.('input:not([type=range]):not([type=checkbox]):not([type=radio]),select,textarea,[contenteditable="true"]')||e.target.closest?.('[role=menu]'))return;if((e.ctrlKey||e.metaKey)&&e.code==='KeyZ'){e.preventDefault();if(e.shiftKey)redo();else undo();return;}if((e.ctrlKey||e.metaKey)&&e.code==='KeyS'){e.preventDefault();download('pose-lab-scene.json',project.export());return;}if((e.ctrlKey||e.metaKey)&&e.code==='KeyO'){e.preventDefault();$('file-input').click();return;}const next=!e.ctrlKey&&!e.metaKey&&!e.altKey&&TOOL_KEYS[e.code];if(next)setTool(e.code==='KeyP'&&tool==='pin'?'drag':next);if(e.code==='KeyF')view.frame();if(e.code==='Escape'){endPointer();finishTransform();select(null);}if(e.code==='Space'){e.preventDefault();if(mode==='motion')$('play-motion').click();else if(mode==='physics')$('pause').click();}});
 const assets=new AssetLibrary({project,prepare:()=>{placement.finish();endPointer();finishTransform();setMode('pose');},record,persist,changed:syncProjectUI,toast});await assets.init();
 new AvatarLibrary({project,assets,record,persist,toast,applyClip:clip=>{record();motion.load(clip);setMode('motion');motion.seek(0);syncProjectUI();persist();},prepare:()=>{placement.finish();endPointer();finishTransform();setMode('pose');}});
 try{const scene=localStorage.getItem('pose-lab-scene-session-v1');if(scene){const data=JSON.parse(scene);project.restore(data);syncProjectUI();if(data.actors.some(a=>a.name!==project.actors.get(a.id).name||a.motion.name!==project.actors.get(a.id).motion.clip.name))persist();}}catch{}
 const prepare=()=>{placement.finish();endPointer();finishTransform();if(mode!=='pose')setMode('pose');};
 const resetControls=()=>{view.navigation?.setEnabled(false);view.navigation.speed=2;view.navigation.setSpatial(false);document.getElementById('fly-spatial').checked=false;rig.dragPivot='surface';rig.dragRecovery=null;setTool('drag');select(null);activePreset='contrapposto';updatePresetSelection();$('move-scope').value='all';$('move-scope').dispatchEvent(new Event('change'));annotations?.clear();};
 staging=new StagingPanel({project,prepare,record,persist,changed:syncProjectUI,toast,cleanScene,resetControls});
 // «Новая»: the first click arms the button, the second within 3 s resets the scene.
 {const button=$('new-scene'),label=button.textContent;let armed=null;const disarm=()=>{clearTimeout(armed);armed=null;button.textContent=label;button.classList.remove('confirm');};
  button.onclick=()=>{if(!armed){button.textContent='Точно? Ещё раз';button.classList.add('confirm');armed=setTimeout(disarm,3000);return;}disarm();endPointer();placement.finish();setMode('pose');staging.run('clean');syncProjectUI();updateSelection();};button.onblur=disarm;}
 const takePose=document.createElement('button');takePose.id='use-current-pose';takePose.textContent='Использовать текущую позу';document.getElementById('motion-panel').append(takePose);takePose.onclick=()=>{record();motion.playing=false;motion.seek(motion.time);setMode('pose');persist();toast('Поза из клипа доступна для ручной правки и сохранения');};
 new AssetImportPanel({assets,toast});
 new MotionImportPanel({project,toast,apply:clip=>{prepare();record();motion.load(clip);setMode('motion');motion.seek(0);syncProjectUI();persist();}});
 annotations=new Annotations(view,placement);
 handEditor=new HandEditor({rig,view,record,persist,changed:()=>{view.sync();updateSelection();},prepare});
 poseGraph=new PoseGraphPanel({project,record,persist,changed:syncProjectUI,prepare,resume:()=>{setMode('motion');motion.playing=true;},apply:(actor,clip)=>{record();project.activate(actor.id);motion.load(clip);setMode('motion');motion.playing=true;persist();}});
 assistant=new AssistantPanel({project,placement,annotations,record,persist,changed:syncProjectUI,prepare,revision:()=>sceneRevision,
  switchWorkspace:task=>ragdollBuilder.toggle(task==='ragdoll')});
 const resetState=new ResetState({project,placement,staging,prepare,record,persist,changed:syncProjectUI,toast});
 inspectorTabs=setupPanelTabs({staging,assets});
 // «Тело» sits between the character list and the look settings of the Figure tab.
 bodyPanel=new BodyPanel({project,record,persist,changed:syncProjectUI,host:$('model-variant').closest('section')});
 ragdollTools=new RagdollTools({project,record,persist,toast,prepare,changed:syncProjectUI});
 staging.$('drag-pivot').onchange=e=>ragdollTools.setPivot(e.target.value);
 // Quick pose slots (Ragdoll pose library): the first five «memories» of the
 // active figure. Click — store or apply, Ctrl + click — erase; Num 1–9 apply.
 const renderSlots=()=>{const host=$('pose-slots');if(!host)return;const list=project.workspace.memories.filter(m=>m.actorId===project.activeId);host.replaceChildren(...Array.from({length:5},(_,i)=>{const m=list[i],b=document.createElement('button');b.textContent=i+1;b.className=m?'filled':'';b.title=m?`${m.name}\nКлик — применить · Ctrl + клик — стереть · Num ${i+1}`:`Слот ${i+1} пуст\nКлик — запомнить текущую позу`;b.onclick=e=>{if(m&&(e.ctrlKey||e.metaKey)){record();project.workspace.memories=project.workspace.memories.filter(x=>x.id!==m.id);persist();staging.refresh();toast('Слот очищен');}else if(m)staging.recall(m);else{staging.run('memory-add');toast(`Поза запомнена в слот ${i+1}`);}};return b;}));};
 {const refresh=staging.refresh.bind(staging);staging.refresh=()=>{refresh();renderSlots();};renderSlots();}
 rigEditor=new RigEditor({project,view,record,persist,changed:syncProjectUI,toast,getTool:()=>tool,getSelected:()=>selected});
 // Skin look of the active constructor ragdoll (inspector → Фигура).
 const skinSection=document.createElement('section');skinSection.className='inspector-section skin-section';skinSection.innerHTML='<div class="section-heading"><h2>Скин рагдолла</h2><span class="small-tag" id="skin-stats"></span></div><div id="skin-controls"></div><p class="note">Скин строится по звеньям рагдолла: грани скругляются, суставы сливаются, сетка сглаживается. Переключить вид — «Форма манекена» выше.</p>';
 document.getElementById('inspector-page-figure').append(skinSection);
 skinUI=skinControls(skinSection.querySelector('#skin-controls'),{get:()=>project.actors.get(project.activeId)?.config.ragdoll?.skin,set:settings=>{try{record();project.setSkinSettings(project.activeId,settings);syncProjectUI();persist();}catch(error){toast(error.message);}}});
 const syncSkinSection=()=>{const a=project.actors.get(project.activeId),state=view.actorViews.get(project.activeId);skinSection.hidden=!a?.config.ragdoll;if(!skinSection.hidden){skinUI.refresh();$('skin-stats').textContent=state?.skin?`${state.skin.triangles} треугольников`:state?.skinFailed?'не построен':'';}};
 skinUI.sync=syncSkinSection;syncSkinSection();
 // Brush strokes drop blobs into the active ragdoll's spec; the skin rebuilds.
 const brush=brushState();const sculptHost=document.createElement('div');skinSection.querySelector('#skin-controls').after(sculptHost);
 const sculptUI=sculptControls(sculptHost,{get:()=>project.actors.get(project.activeId)?.config.ragdoll?.sculpt,getBrush:()=>brush,setBrush:b=>Object.assign(brush,b),set:()=>{},clear:()=>{try{record();project.setSculpt(project.activeId,[]);syncProjectUI();persist();}catch(error){toast(error.message);}}});
 const originalSync=skinUI.sync;skinUI.sync=()=>{originalSync();sculptUI.refresh();sculptHost.hidden=skinSection.hidden;};
 new SculptStroke(canvas,{enabled:()=>tool==='sculpt'&&mode!=='motion'&&!view.navigation?.enabled,getBrush:()=>brush,
  locate:e=>{const state=view.actorViews.get(project.activeId);if(!state?.skin?.mesh.visible)return null;const {ray}=view.pick(e.clientX,e.clientY);const caster=new THREE.Raycaster(ray.origin,ray.direction);return locateOnSkin(caster,state.skin,id=>{const p=rig.parts.get(id);return p&&{position:new THREE.Vector3().copy(p.body.translation()),quaternion:new THREE.Quaternion().copy(p.body.rotation())};});},
  eraseAt:(hit,size)=>{const a=project.actors.get(project.activeId),list=a.config.ragdoll?.sculpt??[];if(!list.length)return 0;const keep=list.filter(b=>{const p=rig.parts.get(b.part);if(!p)return true;const world=new THREE.Vector3(...b.p).applyQuaternion(new THREE.Quaternion().copy(p.body.rotation())).add(p.body.translation());return world.distanceTo(hit.point)>size+b.r;});const removed=list.length-keep.length;if(removed){if(!sculptStarted){record();sculptStarted=true;}project.setSculpt(project.activeId,keep);}return removed;},
  preview:(blobs)=>{if(!blobs.length)return;if(!sculptStarted){record();sculptStarted=true;}const a=project.actors.get(project.activeId);project.setSculpt(project.activeId,[...(a.config.ragdoll?.sculpt??[]),...blobs].slice(-600));blobs.length=0;},
  commit:(blobs,erased)=>{if(blobs.length){if(!sculptStarted){record();sculptStarted=true;}const a=project.actors.get(project.activeId);project.setSculpt(project.activeId,[...(a.config.ragdoll?.sculpt??[]),...blobs].slice(-600));}if(sculptStarted||erased){syncProjectUI();persist();}sculptStarted=false;}});
 let sculptStarted=false;
 const assistantButton=$('open-assistant'),assistantAnchor=assistantButton.nextElementSibling;
 ragdollBuilder=new RagdollConstructor({project,record,persist,toast,prepare,onWorkspace:active=>{
  assistant.setWorkspace(active?'ragdoll':'scene');
  if(active)ragdollBuilder.host.append(assistantButton);
  else assistantAnchor.before(assistantButton);
  if(active){endPointer();finishTransform();placement.finish();}
  document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',!active&&b.dataset.mode===mode));
  if(!active){view.resize();view.invalidate?.();}
 },changed:syncProjectUI,addActor:spec=>{prepare();record();const a=project.addActor('custom',{ragdoll:spec});placement.select(a.id);view.frame();syncProjectUI();persist();}});
 const assetSizePanel=new AssetSizePanel({project,placement,prepare,record,persist,changed:syncProjectUI,toast});
 project.resetState=resetState;
 new ObjectMenu({project,placement,prepare,record,persist,changed:syncProjectUI,select,setTool,staging,inspector:inspectorTabs,toast});
 const collisionDebug=new CollisionDebug(project);$('collision-debug').onchange=e=>collisionDebug.setEnabled(e.target.checked);
 window.addEventListener('beforeunload',persist);
 let last=performance.now(),accumulator=0,frames=0,renders=0,lastFps=last,physicsMs=0,drawMs=0,stepCount=0,renderDirty=true,lastRender=0;
 // Render on demand: an idle scene costs neither GPU nor shadow passes. Input,
 // camera moves, physics, playback and any sync change request a new frame.
 const invalidate=()=>{renderDirty=true;};view.invalidate=invalidate;project.invalidate=invalidate;
 view.controls.addEventListener('change',invalidate);canvas.addEventListener('pointermove',invalidate,{passive:true});
 for(const type of ['pointerdown','pointerup','wheel','keydown','keyup','input','change','click'])window.addEventListener(type,invalidate,{capture:true,passive:true});
 new ResizeObserver(invalidate).observe($('viewport'));
 function tick(now){const dt=Math.min((now-last)/1000,.06);last=now;if(!ragdollBuilder.panel.hidden){accumulator=0;requestAnimationFrame(tick);return;}view.navigation?.update(dt);const physicsStart=performance.now();let stepped=false;if(mode==='motion'){for(const a of project.actors.values()){a.motion.onSample=f=>{if(f.hands)Object.assign(view.actorViews.get(a.id).handPoses,structuredClone(f.hands));};a.motion.update(dt);stepped||=a.motion.playing;}updateMotionUI();}else{accumulator=Math.min(accumulator+dt,STEP*4);let steps=0;while(accumulator>=STEP&&steps++<4){if(project.step()){stepped=true;stepCount++;}accumulator-=STEP;}}physicsMs+=performance.now()-physicsStart;const drawStart=performance.now();poseGraph?.tick();assetSizePanel.refresh();rigEditor?.refresh();const moved=view.sync();ragdollTools?.updateGhost();placement?.drawSelection();collisionDebug.update(now);
  if(renderDirty||moved||stepped||view.navigation?.enabled||view.gizmo.dragging||placement?.gesture||collisionDebug.lines.visible||now-lastRender>1000){view.render();renders++;lastRender=now;renderDirty=false;}
  handEditor?.render();drawMs+=performance.now()-drawStart;if(++frames&&now-lastFps>1000){$('fps').textContent=renders<frames/2?'покой':`${Math.round(renders*1000/(now-lastFps))} FPS`;$('performance-detail').textContent=`Физика ${(physicsMs/frames).toFixed(1)} мс · подготовка кадра ${(drawMs/frames).toFixed(1)} мс · ${project.actors.size} фигур${renders<frames/2?' · сцена в покое, кадры не перерисовываются':''}`;physicsMs=0;drawMs=0;stepCount=0;frames=0;renders=0;lastFps=now;}requestAnimationFrame(tick);}
 document.addEventListener('visibilitychange',()=>{last=performance.now();accumulator=0;if(document.hidden){endPointer();motion.playing=false;}});
 updateHistory();updateSelection();updateMotionUI();$('loading').remove();requestAnimationFrame(tick);
 // Public integration surface: generators return a validated canonical clip.
 window.poseStudio={get rig(){return rig;},view,ragdollTools,poseGizmos,get bodyPanel(){return bodyPanel;},ragdollBuilder,rigEditor,get motion(){return motion;},project,placement,annotations,handEditor,assistant,poseGraph,staging,setMode,select,setTool,exportRig:()=>structuredClone(rig.schema),getPose:()=>rig.snapshot(),loadPose:data=>{rig.validate(data);record();setMode('pose');rig.restore(data);updateSelection();},registerMotionProvider:(id,p)=>motion.registerProvider(id,p),generateMotion:async(id,request,options)=>{await motion.generate(id,request,options);record();setMode('motion');updateMotionUI();},getState:()=>({mode,selected,sceneSelection:[...placement.selection],placing:!!placement.gesture,parts:rig.parts.size,joints:rig.joints.length,jointError:rig.maxJointError(),dragging:!!rig.drag,pins:[...rig.parts.values()].filter(x=>x.pinned).map(x=>x.def.id)})};
}
boot().catch(error=>{console.error(error);$('loading').replaceChildren();const title=document.createElement('strong');title.textContent='Не удалось запустить студию';const message=document.createElement('span');message.textContent=error.message;$('loading').append(title,message);});
