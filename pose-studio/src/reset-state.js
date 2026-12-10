import {characterDefinition} from './characters.js';
import {forwardKinematics} from './rig.js';
import {handPreset} from './hands.js';
import {assetDefaultHeight} from './asset-library.js';

export function resetSelection(scene,baseline,ids,assets){
 const next=structuredClone(scene),selected=new Set(ids),restoredActors=new Set(),restoredProps=new Set();
 next.actors=next.actors.map(actor=>{
  if(!selected.has(actor.id))return actor;
  restoredActors.add(actor.id);const original=baseline.actors.find(a=>a.id===actor.id);
  if(original)return structuredClone(original);
  // New figures start from a neutral pose at their current location.
  const def=characterDefinition(actor.character),pelvis=actor.pose.parts.find(p=>p.id==='pelvis'),root=[pelvis.p[0],def.parts[0].p[1],pelvis.p[2]],frame={root,rotations:Object.fromEntries(def.parts.map(p=>[p.id,[0,0,0,1]]))},fk=forwardKinematics(frame,def.parts);
  actor.pose.parts=def.parts.map(p=>({id:p.id,p:fk.get(p.id).position.toArray(),q:fk.get(p.id).quaternion.toArray(),pinned:false}));
  actor.appearance.hands={handL:handPreset(),handR:handPreset()};return actor;
 });
 next.props.items=next.props.items.map(prop=>{
  if(!selected.has(prop.id))return prop;
  restoredProps.add(prop.id);const original=baseline.props.items.find(p=>p.id===prop.id&&p.assetId===prop.assetId&&baseline.props.preset===scene.props.preset);
  if(original)return structuredClone(original);
  return {...prop,rotation:[0,0,0,1],...(prop.assetId?{height:assetDefaultHeight(assets.get(prop.assetId))}:{})};
 });
 // Restore a connection only if both endpoints still exist in the scene.
 const affected=a=>restoredActors.has(a.actorId)||restoredProps.has(a.propId);
 next.attachments=[...(next.attachments??[]).filter(a=>!affected(a)),...(baseline.attachments??[]).filter(a=>affected(a)&&next.actors.some(x=>x.id===a.actorId&&x.pose.parts.some(p=>p.id===a.partId))&&(a.targetActorId!==undefined?next.actors.some(x=>x.id===a.targetActorId&&x.pose.parts.some(p=>p.id===a.targetPartId)):next.props.items.some(x=>x.id===a.propId)))].map(a=>structuredClone(a));
 return next;
}

export class ResetState{
 constructor({project,placement,staging,prepare,record,persist,changed,toast}){
  Object.assign(this,{project,placement,prepare,record,persist,changed,toast});
  project.workspace.resetScene??=project.export({includeWorkspace:false});
  const section=document.createElement('div');section.innerHTML=`<p class="note">Исходное состояние — постановка на момент открытия или последнего запоминания. Сохраняется в файле сцены. Новые объекты возвращаются к нейтральной позе / размеру библиотеки.</p><div class="staging-actions"><button id="reset-checkpoint">Запомнить как исходное</button><button id="reset-selected">Вернуть выбранные</button><button id="reset-scene">Вернуть всю сцену</button></div><p class="note">Возврат сцены восстанавливает состав, позы, размеры и камеру. Библиотека шотов сохраняется. Любой сброс можно отменить: Ctrl + Z.</p>`;
  staging.panel.querySelector('[data-action="clean"]').closest('.staging-actions').after(section);
  section.querySelector('#reset-checkpoint').onclick=()=>this.capture();
  section.querySelector('#reset-selected').onclick=()=>this.restore(true);
  section.querySelector('#reset-scene').onclick=()=>this.restore(false);
 }
 capture(){this.prepare();this.record();this.project.workspace.resetScene=this.project.export({includeWorkspace:false});this.persist();this.toast('Текущая постановка запомнена как исходная');}
 restore(selected=false){try{
  const p=this.project,baseline=p.workspace.resetScene;if(!baseline)throw new Error('Сначала запомни исходное состояние');
  this.prepare();const ids=[...this.placement.selection];if(selected&&!ids.length)ids.push(p.activeId);
  const next=selected?resetSelection(p.export(),baseline,ids,p.assetLibrary.items):{...structuredClone(baseline),workspace:structuredClone(p.workspace)};
  p.validate(next);this.record();p.restore(next);this.changed();this.persist();this.toast(selected?'Выбранные объекты восстановлены · Ctrl + Z — отмена':'Исходная сцена восстановлена · Ctrl + Z — отмена');
 }catch(error){this.toast(error.message);}}
}
