import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {AssetPreviews,assetCategory} from './asset-previews.js';
import {compactPanel} from './compact-panel.js';
import {assetCollider} from './asset-collider.js';
import {BLOCKS,BLOCK_PACK,blockCatalog,blockType,validBlockSize,validBlockColor,buildBlockMesh,blockColliders,blockSeat} from './blocks.js';
export const assetDefaultHeight=asset=>asset?.defaultHeight??1;
export const validAssetHeight=value=>Number.isFinite(value)&&value>=.001&&value<=40;
export const USER_PACK={id:'user',name:'Мои ассеты',license:'Свои',source:'Локальная библиотека',edition:'Локальные'};
export function disposeAsset(root){root.traverse(o=>{o.geometry?.dispose();for(const m of !o.material?[]:Array.isArray(o.material)?o.material:[o.material]){for(const value of Object.values(m))if(value?.isTexture)value.dispose();m.dispose();}});}
// The prop library: built-in blocks, models imported from Blender, and any
// installed packs. Character shells and motion libraries are chosen in the
// inspector («Модель персонажа»), not added as props.
export class AssetLibrary{
 constructor({project,prepare,record,persist,changed,toast}){Object.assign(this,{project,prepare,record,persist,changed,toast});this.loader=new GLTFLoader();this.base={items:[],packs:[]};this.user={items:[]};this.catalog={items:[],packs:[]};this.items=new Map();this.listeners=new Set();project.assetLibrary=this;}
 async init(){
  try{const response=await fetch('/library/catalog.json');if(response.ok)this.base=await response.json();}catch{}
  await this.loadUser(false);
  this.panel=document.createElement('section');this.panel.className='staging-panel asset-panel';this.panel.hidden=true;this.panel.setAttribute('role','dialog');this.panel.setAttribute('aria-label','Библиотека ассетов');this.panel.innerHTML=`<div class="floating-title"><strong>Библиотека ассетов</strong><button aria-label="Закрыть библиотеку">×</button></div><div class="staging-body"><label for="asset-search">Поиск по названию</label><input id="asset-search" placeholder="Стол, стена, ящик…"><label for="asset-pack">Набор</label><select id="asset-pack"><option value="">Все наборы</option></select><details><summary>Настройки добавления</summary><label class="toggle-row">Размер относительно человека<input id="asset-auto-size" type="checkbox" checked></label><label for="asset-height">Своя высота модели, м</label><input id="asset-height" type="number" min="0.001" max="40" step="0.001" value="1" disabled><p class="note">1 единица = 1 метр, взрослый человек ≈ 1,78 м. Размер блоков меняется по каждой оси во вкладке «Объект».</p><label class="toggle-row">Столкновения с предметом<input id="asset-collider" type="checkbox" checked></label><label for="asset-collider-shape">Точность столкновений моделей</label><select id="asset-collider-shape"><option value="mesh">По форме модели</option><option value="box">Упрощённый бокс</option></select><p class="note">Блоки всегда сталкиваются точными примитивами. Предметы переносятся через Shift.</p></details><details><summary>Сохранить свой блок</summary><label for="asset-block-name">Название (по желанию)</label><input id="asset-block-name" maxlength="80" placeholder="Например, журнальный столик"><button id="asset-save-blocks" class="wide">Сохранить выделенные блоки</button></details><p id="asset-status" role="status"></p><div id="asset-list"></div><button id="asset-more" class="wide">Показать ещё</button><button id="asset-remove" class="wide">Убрать выбранный ассет со сцены</button></div>`;document.body.append(this.panel);
  const button=document.createElement('button');button.textContent='Ассеты';button.id='open-assets';document.querySelector('.top-actions').prepend(button);button.onclick=()=>{this.panel.hidden=!this.panel.hidden;this.render();};this.panel.querySelector('.floating-title button').onclick=()=>this.panel.hidden=true;
  const categories=document.createElement('select');categories.id='asset-category';categories.setAttribute('aria-label','Категория ассетов');this.$('asset-pack').after(categories);this.previews=new AssetPreviews(this.loader,this.panel.querySelector('.staging-body'));this.clampPanel=compactPanel(this.panel,'assets',{width:400,height:650});
  for(const key of ['asset-search','asset-pack','asset-category'])this.$(key).oninput=()=>{this.limit=18;this.render();};this.$('asset-auto-size').onchange=e=>this.$('asset-height').disabled=e.target.checked;this.limit=18;this.$('asset-more').onclick=()=>{this.limit+=18;this.render();};
  this.$('asset-remove').onclick=()=>{const ids=[...(this.project.placement?.selection??[])];if(!ids.some(id=>this.project.objects.find(o=>o.id===id)?.assetId)){this.toast('Выбери предмет в списке объектов сцены');return;}this.prepare();this.record();this.project.removeAssets(ids);this.changed();this.persist();};
  this.$('asset-save-blocks').onclick=()=>{
   const selection=this.project.placement?.selection;
   const objects=this.project.objects.filter(object=>object.size&&selection?.has(object.id));
   const button=this.$('asset-save-blocks'),name=this.$('asset-block-name').value.trim();
   if(!objects.length){this.$('asset-status').textContent='Выбери один или несколько блоков в сцене.';return;}
   button.disabled=true;
   this.saveBlocks(objects.map((object,i)=>({
    block:object.block,size:object.size,color:object.color,name:name?(objects.length===1?name:(name+' '+(i+1)).slice(0,80)):object.definition.name
   }))).then(assets=>{
    this.$('asset-status').textContent='Сохранено в «Мои ассеты»: '+new Set(assets.map(asset=>asset.id)).size;
   }).catch(error=>{this.$('asset-status').textContent=error.message;}).finally(()=>{button.disabled=false;});
  };
  this.rebuildFilters();this.render();
  // The Blender bridge and the import form both write into public/library/user.
  import.meta.hot?.on('pose-lab:assets',()=>this.loadUser());
 }
 $(id){return this.panel.querySelector('#'+id);}
 onChange(listener){this.listeners.add(listener);return ()=>this.listeners.delete(listener);}
 rebuildCatalog(){
  const items=[...blockCatalog(),...this.user.items,...(this.base.items??[])];
  this.catalog={packs:[BLOCK_PACK,...(this.user.items.length?[{...USER_PACK,count:this.user.items.length}]:[]),...(this.base.packs??[])],items};this.items=new Map(items.map(x=>[x.id,x]));
 }
 async loadUser(notify=true){
  try{const response=await fetch('/api/assets/user',{cache:'no-store'});if(response.ok)this.user=await response.json();}catch{}
  this.refreshUser(notify);
 }
 refreshUser(notify=true){
  this.user.items=(this.user.items??[]).filter(x=>typeof x?.id==='string'&&typeof x.url==='string').map(x=>({...x,pack:'user'}));
  this.rebuildCatalog();if(notify&&this.panel){this.rebuildFilters();this.render();for(const listener of this.listeners)listener();}
 }
 async saveBlocks(blocks,{signal}={}){
  const response=await fetch('/api/assets/blocks',{method:'POST',headers:{'Content-Type':'application/json','X-Pose-Lab':'1'},body:JSON.stringify(blocks),signal});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||'Не удалось сохранить блоки');
  if(!Array.isArray(result.items)||result.items.length!==blocks.length||result.items.some(item=>!blockType(item.id,item)))
   throw new Error('Библиотека вернула неполный список блоков');
  const catalog=new Map(this.user.items.map(item=>[item.id,item]));
  for(const item of result.items)catalog.set(item.id,item);
  this.user.items=[...catalog.values()];this.refreshUser();
  return result.items;
 }
 // The prop list leaves out character shells and motion libraries.
 props(){return this.catalog.items.filter(a=>a.kind!=='character'&&a.kind!=='motion'||a.pack==='user');}
 rebuildFilters(){
  const pack=this.$('asset-pack'),category=this.$('asset-category'),keepPack=pack.value,keepCategory=category.value,props=this.props();
  pack.replaceChildren(new Option('Все наборы',''));for(const p of this.catalog.packs){const count=props.filter(a=>a.pack===p.id).length;if(count)pack.add(new Option(`${p.name} · ${count} · ${p.license}`,p.id));}
  category.replaceChildren(new Option('Все категории',''));for(const c of [...new Set(props.map(assetCategory))].sort())category.add(new Option(c,c));
  pack.value=[...pack.options].some(o=>o.value===keepPack)?keepPack:'';category.value=[...category.options].some(o=>o.value===keepCategory)?keepCategory:'';
 }
 validate(item){
  if(typeof item.assetId!=='string'||item.assetId.length>200||typeof item.collision!=='boolean')throw new Error('Некорректный предмет из библиотеки');
  if(blockType(item.assetId,this.items.get(item.assetId))){
   if(item.size!==undefined&&!validBlockSize(item.size))throw new Error('Размер блока: 0,005–40 м по каждой оси');
   if(item.color!==undefined&&!validBlockColor(item.color))throw new Error('Некорректный цвет блока');
   return;
  }
  if(!validAssetHeight(item.height)||item.collisionShape!==undefined&&!['mesh','box'].includes(item.collisionShape))throw new Error('Ассет имеет неверный размер');
 }
 async add(asset){
  this.$('asset-status').textContent='Загрузка '+asset.name+'…';
  try{
   const target=this.project.view.controls.target;let index=1;while(this.project.objects.some(o=>o.id===`prop-${index}`))index++;
   const item={id:`prop-${index}`,assetId:asset.id,collision:this.$('asset-collider').checked,collisionShape:this.$('asset-collider-shape').value,position:[target.x+1,0,target.z],rotation:[0,0,0,1]};
   let loaded=null;
   if(asset.kind==='block'){const auto=this.$('asset-auto-size').checked,k=auto?1:Number(this.$('asset-height').value)/asset.defaultSize[1];item.size=asset.defaultSize.map(v=>v*k);item.height=item.size[1];}
   else{loaded=await this.loader.loadAsync(asset.url);const native=new THREE.Box3().setFromObject(loaded.scene).getSize(new THREE.Vector3()).y;item.height=this.$('asset-auto-size').checked?asset.defaultHeight??(native>1e-5?native:1):Number(this.$('asset-height').value);}
   this.validate(item);this.prepare();this.record();this.create(item,loaded);this.project.placement?.select(item.id);this.changed();this.persist();this.$('asset-status').textContent=asset.name+' добавлен';
  }catch(error){this.$('asset-status').textContent='Не удалось загрузить: '+error.message;}
 }
 create(item,loaded=null){
  this.validate(item);const asset=this.items.get(item.assetId),mesh=new THREE.Group();mesh.position.fromArray(item.position);mesh.quaternion.fromArray(item.rotation);mesh.userData.entityId=item.id;
  const object={id:item.id,assetId:item.assetId,height:item.height,collision:item.collision,collisionShape:item.collisionShape??'mesh',mesh,bodies:new Map(),definition:{name:asset?.name??'Нет в библиотеке'},loading:true,missing:!asset};
  this.project.objects.push(object);this.project.view.scene.add(mesh);
  const body=this.project.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...mesh.position.toArray()).setRotation(mesh.quaternion));for(const actor of this.project.actors.values())object.bodies.set(actor.id,body);
  const block=blockType(item.assetId,asset);
  if(block){object.block=block;object.color=item.color??asset?.color;object.size=[...(item.size??asset?.defaultSize??BLOCKS[block].size)];this.buildBlock(object);object.loading=false;object.ready=Promise.resolve();return object;}
  const placeholder=new THREE.Mesh(new THREE.BoxGeometry(.25,item.height,.25),new THREE.MeshStandardMaterial({color:asset?'#bbc695':'#d98b6f',wireframe:true}));placeholder.position.y=item.height/2;mesh.add(placeholder);
  // Scenes keep props whose models were removed from the library: they stay as a
  // marked box with their id, so saving the scene again loses nothing.
  if(!asset){placeholder.userData.entityId=item.id;object.loading=false;object.ready=Promise.resolve();if(!this.warnedMissing){this.warnedMissing=true;this.toast('В сцене есть предметы, которых нет в библиотеке. Они показаны рамкой и сохраняются.');}return object;}
  const finish=gltf=>{
   if(!this.project.objects.includes(object)){disposeAsset(gltf.scene);return;}
   const root=gltf.scene;root.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(root),size=bounds.getSize(new THREE.Vector3());if(!Number.isFinite(size.y)||size.y<1e-5){disposeAsset(root);throw new Error('Пустая геометрия');}
   const scale=item.height/size.y,center=bounds.getCenter(new THREE.Vector3());root.scale.multiplyScalar(scale);root.position.add(new THREE.Vector3(-center.x,-bounds.min.y,-center.z).multiplyScalar(scale));mesh.remove(placeholder);disposeAsset(placeholder);mesh.add(root);
   object.root=root;object.localSize=size.clone().multiplyScalar(scale);
   root.traverse(o=>{o.userData.entityId=item.id;if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
   if(item.collision)this.project.world.createCollider(assetCollider(root,mesh,{shape:object.collisionShape,size:object.localSize,height:item.height}).setFriction(.85).setCollisionGroups(0x0001fffe),body);
   object.loading=false;this.project.view.renderer.shadowMap.needsUpdate=true;this.project.refreshAttachments?.();this.project.view.invalidate?.();this.changed();
  };
  if(loaded){finish(loaded);object.ready=Promise.resolve();}else object.ready=this.loader.loadAsync(asset.url).then(finish).catch(error=>{object.loading=false;object.error=error.message;this.toast(`Не загрузился ${asset.name}: ${error.message}`);});return object;
 }
 buildBlock(object){
  const id=object.block,body=object.bodies.values().next().value,world=this.project.world;
  if(object.root){object.mesh.remove(object.root);disposeAsset(object.root);}
  while(body.numColliders())world.removeCollider(body.collider(0),false);
  const root=buildBlockMesh(id,object.size,object.color);root.traverse(o=>{o.userData.entityId=object.id;});object.mesh.add(root);object.root=root;
  if(object.collision)for(const desc of blockColliders(id,object.size))world.createCollider(desc.setFriction(.85).setCollisionGroups(0x0001fffe),body);
  object.height=object.size[1];object.localSize=new THREE.Vector3(...object.size);
  Object.assign(object.definition,blockSeat(id,object.size));
  this.project.view.renderer.shadowMap.needsUpdate=true;this.project.view.invalidate?.();
 }
 // Blocks stretch per axis; collider shapes are rebuilt, the body and its joints stay.
 resizeBlock(object,size){
  if(!validBlockSize(size))throw new Error('Размер блока: 0,005–40 м по каждой оси');
  const ratio=size.map((v,i)=>v/object.size[i]);object.size=[...size];this.buildBlock(object);
  for(const attachment of this.project.attachments??[])if(attachment.propId===object.id)attachment.position=attachment.position.map((n,i)=>n*ratio[i]);
  this.project.refreshAttachments?.();if(this.project.attachments?.some(a=>a.propId===object.id))this.project.settleSteps=24;
 }
 resize(object,height){
  if(!object?.assetId||object.loading||!object.root)throw new Error('Дождись загрузки предмета');
  if(!validAssetHeight(height))throw new Error('Высота: от 0,001 до 40 метров');
  if(object.size){this.resizeBlock(object,object.size.map(v=>v*height/object.size[1]));return;}
  const ratio=height/object.height,root=object.root,oldScale=root.scale.clone(),oldPosition=root.position.clone(),size=object.localSize.clone().multiplyScalar(ratio);
  let desc;
  root.scale.multiplyScalar(ratio);root.position.multiplyScalar(ratio);
  try{desc=object.collision?assetCollider(root,object.mesh,{shape:object.collisionShape,size,height}).setFriction(.85).setCollisionGroups(0x0001fffe):null;}
  catch(error){root.scale.copy(oldScale);root.position.copy(oldPosition);throw error;}
  const body=object.bodies.values().next().value,world=this.project.world;
  // Keep the rigid body and its joint identity; replace only the contact shape.
  if(desc){const previous=body.numColliders()?body.collider(0):null;world.createCollider(desc,body);if(previous)world.removeCollider(previous,true);}
  object.height=height;object.localSize.copy(size);
  for(const attachment of this.project.attachments??[])if(attachment.propId===object.id)attachment.position=attachment.position.map(n=>n*ratio);
  this.project.refreshAttachments?.();if(this.project.attachments?.some(a=>a.propId===object.id))this.project.settleSteps=24;
  this.project.view.renderer.shadowMap.needsUpdate=true;
 }
 render(){const search=this.$('asset-search').value.toLowerCase(),pack=this.$('asset-pack').value,category=this.$('asset-category')?.value,items=this.props().filter(a=>(!pack||a.pack===pack)&&(!category||assetCategory(a)===category)&&(a.name+' '+assetCategory(a)).toLowerCase().includes(search));this.previews?.observer.disconnect();this.$('asset-list').replaceChildren();for(const asset of items.slice(0,this.limit)){const button=document.createElement('button');button.className='asset-row';button.title='Добавить: '+asset.name;const img=document.createElement('img'),name=document.createElement('strong'),meta=document.createElement('small');img.alt='';img.width=192;img.height=144;name.textContent=asset.name;meta.textContent=assetCategory(asset)+' · '+(asset.dimensions?asset.dimensions.map(n=>n.toFixed(2)).join(' × ')+' м':'родной размер');button.append(img,name,meta);button.onclick=()=>this.add(asset);this.$('asset-list').append(button);this.previews?.observe(img,asset);}this.$('asset-status').textContent=`${items.length} моделей · показано ${Math.min(items.length,this.limit)}`;this.$('asset-more').hidden=items.length<=this.limit;this.clampPanel?.();}
}
