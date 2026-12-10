import {actorColor,ACTOR_COLOR_STYLE} from './actor-color.js';
import {clearHandColliders} from './hand-colliders.js';
import {fitAvatarColliders,restoreAvatarColliders,updateAvatarDetailColliders} from './avatar-colliders.js';
import {Group} from 'three';
import {captureAvatarRest,bindAvatarFingers,updateAvatarRig,sampleAvatarClip} from './avatar-rig.js';
import {calibrateHumanoid} from './motion-import.js';
import {showJoint} from './models.js';
import {disposeAsset} from './asset-library.js';
export class AvatarLibrary{
 constructor({project,assets,record,persist,toast,prepare,applyClip}){Object.assign(this,{project,assets,record,persist,toast,prepare,applyClip});project.avatars=this;project.view.avatars=this;
  this.models=AvatarLibrary.shells(assets);assets.onChange?.(()=>this.refreshModels());
  const label=document.createElement('label');label.className='field-label';label.htmlFor='avatar-model';label.textContent='Модель персонажа';this.select=document.createElement('select');this.select.id='avatar-model';this.fillSelect();document.getElementById('model-variant').before(label,this.select);
  this.clips=document.createElement('select');this.clips.id='avatar-clip';this.clips.setAttribute('aria-label','Встроенные движения модели');this.clipButton=document.createElement('button');this.clipButton.textContent='Открыть движение модели';this.clipButton.id='avatar-clip-apply';this.select.after(this.clips,this.clipButton);this.clipButton.onclick=()=>{try{const state=project.view.actorViews.get(project.activeId),avatar=state.avatar;const clip=sampleAvatarClip(avatar,avatar.animations[Number(this.clips.value)],project.rig);avatar.signature='';this.applyClip(clip);}catch(error){this.toast(error.message);}};
  this.select.onchange=()=>{const id=this.select.value;this.prepare();this.record();this.set(project.activeId,id);this.persist();};
 }
 // Rigged humanoids imported from Blender join the installed shells.
 static shells(assets){return assets.catalog.items.filter(a=>/FullBody|Mannequin F/.test(a.name)||a.pack==='monsters'||a.kind==='motion'&&!/ RM$/.test(a.name)||a.pack==='user'&&a.kind==='character');}
 fillSelect(){this.select.replaceChildren(new Option('Манекен · без оболочки',''));for(const a of this.models)this.select.add(new Option(a.pack==='user'?a.name+' · Blender':a.name,a.id));}
 refreshModels(){this.models=AvatarLibrary.shells(this.assets);this.fillSelect();this.sync();}
 sync(){const state=this.project.view.actorViews.get(this.project.activeId),clips=state?.avatar?.animations??[];this.clips.hidden=this.clipButton.hidden=!clips.length;if(this.clipOwner!==state?.avatar){this.clipOwner=state?.avatar;this.clips.replaceChildren();clips.forEach((c,i)=>this.clips.add(new Option(c.name+' · '+c.duration.toFixed(1)+' с',i)));}this.select.value=this.project.view.actorViews.get(this.project.activeId)?.avatarId??'';this.select.disabled=this.project.rig.creature;document.getElementById('model-variant').disabled=!!state?.avatarId;}
 valid(id){return !id||this.models.some(a=>a.id===id);}
 async set(actorId,id){const state=this.project.view.actorViews.get(actorId);if(!state)return;if(!this.valid(id))throw new Error('Модель персонажа отсутствует в библиотеке');if(id&&state.rig.creature)throw new Error('Для этого существа нужен его собственный скелет');this.clear(state);state.avatarId=id;const token=state.avatarToken=Symbol();if(!id){this.sync();return;}
  let loadedRoot;try{const asset=this.models.find(a=>a.id===id),gltf=await this.assets.loader.loadAsync(asset.url);if(state.avatarToken!==token||!this.project.view.actorViews.has(actorId)){disposeAsset(gltf.scene);return;}const root=loadedRoot=gltf.scene,cal=calibrateHumanoid(root,state.rig),group=new Group();group.quaternion.copy(cal.correction);group.scale.setScalar(cal.scale);group.add(root);this.project.view.scene.add(group);group.updateMatrixWorld(true);root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;}});const ordered=Object.entries(cal.bones).sort((a,b)=>{const depth=n=>{let d=0;while(n.parent){d++;n=n.parent;}return d;};return depth(a[1])-depth(b[1]);});state.avatar={group,root,cal,ordered,animations:gltf.animations,signature:'',rest:captureAvatarRest(root),fingers:bindAvatarFingers(cal)};for(const m of state.meshes.values())m.group.visible=false;for(const j of state.jointMeshes)j.ball.visible=false;clearHandColliders(state);this.applyAppearance(state);this.update(state);fitAvatarColliders(state.avatar,state.rig,state.handPoses);this.project.view.renderer.shadowMap.needsUpdate=true;this.sync();this.persist();}
  catch(error){if(loadedRoot&&!state.avatar)disposeAsset(loadedRoot);if(state.avatarToken!==token)return;state.avatarId='';this.toast('Не удалось подключить модель: '+error.message);this.sync();}
 }
 clear(state){state.avatarToken=Symbol();if(state.avatar){for(const [material,original] of state.avatar.materials??[])material.map=original.map;restoreAvatarColliders(state.avatar);this.project.view.scene.remove(state.avatar.group);disposeAsset(state.avatar.group);state.avatar=null;}state.avatarId='';for(const m of state.meshes.values())m.group.visible=true;for(const j of state.jointMeshes)j.ball.visible=showJoint(j.link.b.def);this.project.view.renderer.shadowMap.needsUpdate=true;}
 applyAppearance(state){
  const avatar=state.avatar;if(!avatar)return;
  if(!avatar.materials){
   avatar.materials=new Map();
   avatar.root.traverse(object=>{
    if(!object.isMesh)return;
    for(const material of [object.material].flat()){
     if(!material?.color||avatar.materials.has(material))continue;
     avatar.materials.set(material,{color:material.color.clone(),map:material.map,vertexColors:material.vertexColors});
    }
   });
  }
  const indexed=state.style===ACTOR_COLOR_STYLE;
  for(const [material,original] of avatar.materials){
   if(indexed)material.color.set(actorColor(state.id,state.indexColor));
   else material.color.copy(original.color);
   const map=indexed?null:original.map,vertexColors=!indexed&&original.vertexColors,wire=state.style==='wire';
   if(material.map!==map||material.vertexColors!==vertexColors||material.wireframe!==wire){
    material.map=map;material.vertexColors=vertexColors;material.wireframe=wire;material.needsUpdate=true;
   }
  }
 }
 update(state){const avatar=state.avatar;if(!avatar)return false;const r=state.rig;
  // Cheap per-frame check: compare raw body transforms, rebuild the skin only on change.
  const values=avatar.values??=new Float64Array(r.parts.size*7);let i=0,moved=false;for(const p of r.parts.values()){const t=p.body.translation(),q=p.body.rotation();for(const v of [t.x,t.y,t.z,q.x,q.y,q.z,q.w]){if(values[i]!==v){values[i]=v;moved=true;}i++;}}
  const extra=JSON.stringify(state.handPoses);
  if(!moved&&extra===avatar.extra&&avatar.signature!=='')return false;avatar.extra=extra;avatar.signature='current';
  for(const m of state.meshes.values())m.group.visible=false;for(const j of state.jointMeshes)j.ball.visible=false;
  updateAvatarRig(avatar,r,state.handPoses);updateAvatarDetailColliders(avatar);return true;
 }
}
