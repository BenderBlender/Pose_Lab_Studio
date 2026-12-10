import {Box3,Vector3,Quaternion} from 'three';

export function isContextClick(start,end){const elapsed=end.time-start?.time;return !!start&&elapsed>=0&&elapsed<=650&&Math.max(start.distance??0,Math.hypot(end.x-start.x,end.y-start.y))<=6;}

export class ObjectMenu{
 constructor({project,placement,prepare,record,persist,changed,select,setTool,staging,inspector,toast}){
  Object.assign(this,{project,placement,prepare,record,persist,changed,select,setTool,staging,inspector,toast});const view=project.view,canvas=view.renderer.domElement;
  this.canvas=canvas;canvas.tabIndex=-1;
  this.menu=document.createElement('div');this.menu.className='object-menu';this.menu.hidden=true;this.menu.setAttribute('role','menu');this.menu.setAttribute('aria-label','Быстрые настройки объекта');document.body.append(this.menu);
  window.addEventListener('pointerdown',e=>{if(!this.menu.hidden&&!this.menu.contains(e.target))this.close(false);if(e.target===canvas&&e.button===2&&!view.navigation?.enabled)this.press={x:e.clientX,y:e.clientY,time:performance.now(),distance:0,id:e.pointerId};},true);
  window.addEventListener('pointermove',e=>{if(this.press?.id===e.pointerId)this.press.distance=Math.max(this.press.distance,Math.hypot(e.clientX-this.press.x,e.clientY-this.press.y));},true);
  window.addEventListener('pointerup',e=>{if(this.press?.id!==e.pointerId)return;const start=this.press;this.press=null;if(e.button===2&&!view.navigation?.enabled&&isContextClick(start,{x:e.clientX,y:e.clientY,time:performance.now()}))this.open(e.clientX,e.clientY,this.placement.hit(e).hit);},true);
  window.addEventListener('pointercancel',()=>this.press=null,true);window.addEventListener('blur',()=>{this.press=null;this.close(false);});window.addEventListener('resize',()=>this.close(false));
  window.addEventListener('keydown',e=>{if(!this.menu.hidden){if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();this.close();}else if(['ArrowDown','ArrowUp','Home','End','Tab'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();const buttons=[...this.menu.querySelectorAll('button:not(:disabled)')],i=buttons.indexOf(document.activeElement);buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowUp'||(e.key==='Tab'&&e.shiftKey)?-1:1)+buttons.length)%buttons.length]?.focus();}return;}if((e.shiftKey&&e.code==='F10'||e.key==='ContextMenu')&&!e.target.closest?.('input,textarea,select,[contenteditable]')){e.preventDefault();e.stopImmediatePropagation();this.openSelected();}},true);
  const button=document.createElement('button');button.id='open-object-menu';button.textContent='⋯ Объект';button.title='Быстрые настройки · короткий ПКМ или Shift + F10';button.onclick=()=>this.openSelected();document.querySelector('aside .panel-title').append(button);
 }
 close(focus=true){const ownedFocus=this.menu.contains(document.activeElement);this.menu.hidden=true;if(focus||ownedFocus){const previous=this.previousFocus;const target=focus&&previous?.isConnected&&!previous.closest('[hidden]')&&previous!==document.body&&!this.menu.contains(previous)?previous:this.canvas;target.focus({preventScroll:true});}}
 openSelected(){const rect=document.getElementById('open-object-menu').getBoundingClientRect(),p=this.project;const id=[...this.placement.selection][0]??p.activeId;this.open(Math.min(rect.left,innerWidth-285),rect.bottom+8,{object:{userData:{entityId:id,id:p.view.selected}}});}
 open(x,y,hit){
  const p=this.project,v=p.view;v.navigation?.setEnabled(false);this.previousFocus=document.activeElement;const entity=hit?.object.userData.entityId,prop=p.objects.find(o=>o.id===entity),actor=p.actors.get(entity),partId=hit?.object.userData.id;
  if(prop)this.placement.select(prop.id);else if(actor){this.placement.select(actor.id);if(actor.rig.parts.has(partId))this.select(partId);}
  this.menu.replaceChildren();const title=document.createElement('strong');title.className='object-menu-title';title.textContent=prop?.definition.name??(actor?actor.name+(actor.rig.parts.has(partId)?' · '+actor.rig.parts.get(partId).def.label:''):'Сцена');this.menu.append(title);
  const action=(label,run,{disabled=false,danger=false}={})=>{const b=document.createElement('button');b.textContent=label;b.setAttribute('role','menuitem');b.disabled=disabled;b.classList.toggle('danger',danger);b.onclick=()=>{this.close(false);try{run();}catch(error){this.toast(error.message);}};this.menu.append(b);};
  const openStaging=tab=>{this.staging.panel.hidden=false;this.staging.panel.classList.remove('palette-folded');this.staging.tabs?.select(tab,{focus:true});this.staging.refresh();};
  const edit=fn=>{this.prepare();this.record();fn();this.changed();this.persist();};
  if(prop||actor){
   action('Вернуть исходное состояние',()=>p.resetState.restore(true));
   action('Настройки объекта',()=>this.inspector.select(prop?'object':'figure',{focus:true,resetScroll:true}));
   action('Тянуть за поверхность · G',()=>{this.prepare();this.setTool('drag');});
   action('Вращать по осям · R',()=>{this.prepare();this.setTool('rotate');});
   action('Показать крупнее',()=>{const box=new Box3();if(prop)box.setFromObject(prop.mesh);else {const state=v.actorViews.get(actor.id);if(state.avatar)box.setFromObject(state.avatar.group);else for(const m of state.meshes.values())box.expandByObject(m.group);}if(box.isEmpty())return;const center=box.getCenter(new Vector3()),radius=box.getSize(new Vector3()).length()/2,direction=v.camera.position.clone().sub(v.controls.target).normalize();v.controls.target.copy(center);v.camera.position.copy(center).addScaledVector(direction,Math.max(1,radius/Math.sin(v.camera.fov*Math.PI/360)*1.1));v.controls.update();this.persist();});
  }
  if(actor){const part=actor.rig.parts.get(partId);if(part){action(part.pinned?'Разморозить часть':'Заморозить часть',()=>edit(()=>actor.rig.togglePin(partId)));action(part.anchor?'Снять булавку':'Приколоть булавкой',()=>edit(()=>actor.rig.setAnchor(partId)));action('Вернуть в исходную позу',()=>edit(()=>actor.rig.restorePart(partId)));action('Привязать к предмету…',()=>openStaging('attachments'));}
   if(!actor.rig.creature)action('Кисть и пальцы…',()=>{document.getElementById('open-hands').click();if(partId==='handL'||partId==='handR'){const side=document.getElementById('hand-side');side.value=partId;side.dispatchEvent(new Event('change'));}});
   action('Запомнить позу',()=>this.staging.run('memory-add'));action('Восстановить позу…',()=>openStaging('poses'));
   action('Удалить персонажа',()=>edit(()=>p.removeActor(actor.id)),{disabled:p.actors.size<2,danger:true});
  }
  if(prop){if(prop.assetId)action('Изменить размер…',()=>{this.inspector.select('object',{focus:true});document.getElementById('object-height').focus();});action('Вернуть вертикально',()=>edit(()=>{const pivot=new Box3().setFromObject(prop.mesh).getCenter(new Vector3()),delta=prop.mesh.quaternion.clone().invert(),position=prop.mesh.position.clone().sub(pivot).applyQuaternion(delta).add(pivot);p.restoreProps([{id:prop.id,position:position.toArray(),rotation:new Quaternion().toArray()}]);}));if(prop.assetId){action(prop.collision?'Отключить коллайдер':'Включить коллайдер',()=>edit(()=>{const data=p.export();data.props.items.find(o=>o.id===prop.id).collision=!prop.collision;p.restore(data);}));action('Убрать предмет со сцены',()=>edit(()=>p.removeAssets([prop.id])),{danger:true});}}
  if(!prop&&!actor){action('Добавить ассет…',()=>{if(document.getElementById('open-assets').getAttribute('aria-expanded')!=='true')document.getElementById('open-assets').click();});action('Камера и кадр…',()=>openStaging('camera'));action('Сохранённые шоты…',()=>openStaging('shots'));}
  const hint=document.createElement('small');hint.textContent='ПКМ: клик — меню · потяни — камера';this.menu.append(hint);this.menu.hidden=false;this.menu.style.left=Math.max(8,Math.min(x,innerWidth-this.menu.offsetWidth-8))+'px';this.menu.style.top=Math.max(8,Math.min(y,innerHeight-this.menu.offsetHeight-8))+'px';this.menu.querySelector('button:not(:disabled)')?.focus();
 }
}
