import {assetDefaultHeight} from './asset-library.js';

export class AssetSizePanel{
 constructor({project,placement,prepare,record,persist,changed,toast}){
  Object.assign(this,{project,placement,prepare,record,persist,changed,toast});
  this.panel=document.createElement('section');this.panel.className='inspector-section asset-size-panel';
  this.panel.innerHTML=`<h2>Размер предмета</h2><p id="asset-size-name" class="note"></p>
   <div id="block-size"><label>Ширина · высота · глубина, м</label><div class="block-size-row"><input id="block-w" type="number" min="0.005" max="40" step="0.01" aria-label="Ширина, м"><input id="block-h" type="number" min="0.005" max="40" step="0.01" aria-label="Высота, м"><input id="block-d" type="number" min="0.005" max="40" step="0.01" aria-label="Глубина, м"></div><div class="staging-actions"><button id="block-size-apply">Применить размер</button><button id="block-size-reset">Размер по умолчанию</button></div><p class="note">Блок растягивается по каждой оси отдельно; точные коллайдеры и привязки пересчитываются.</p></div>
   <div id="model-size"><label for="object-height">Высота без поворота, м</label><input id="object-height" type="number" min="0.001" max="40" step="0.001"><label for="object-scale">Масштаб от размера библиотеки, %</label><input id="object-scale" type="number" min="0.1" step="1"><div class="staging-actions"><button id="object-scale-apply">Применить размер</button><button id="object-scale-reset">Размер из библиотеки</button></div><p class="note">Размер модели меняется пропорционально по всем осям, вместе с коллайдером и привязками.</p></div>
   <p id="object-dimensions" class="note"></p><p class="note">Опорная точка предмета остаётся на месте. Ctrl + Z — отмена.</p>`;
  document.getElementById('inspector-page-object').append(this.panel);
  this.$('object-height').oninput=()=>{const o=this.object();if(o)this.$('object-scale').value=(Number(this.$('object-height').value)/this.defaultHeight(o)*100).toFixed(1);};
  this.$('object-scale').oninput=()=>{const o=this.object();if(o)this.$('object-height').value=(this.defaultHeight(o)*Number(this.$('object-scale').value)/100).toFixed(6);};
  this.$('object-scale-apply').onclick=()=>this.apply(Number(this.$('object-height').value));
  this.$('object-scale-reset').onclick=()=>{const o=this.object();if(o)this.apply(this.defaultHeight(o));};
  this.$('block-size-apply').onclick=()=>this.applyBlock(['w','h','d'].map(k=>Number(this.$('block-'+k).value)));
  this.$('block-size-reset').onclick=()=>{const o=this.object();if(o?.size)this.applyBlock(this.project.assetLibrary.items.get(o.assetId).defaultSize);};
  for(const k of ['w','h','d'])this.$('block-'+k).onkeydown=e=>{if(e.key==='Enter')this.$('block-size-apply').click();};
  this.refresh();
 }
 $(id){return this.panel.querySelector('#'+id);}
 object(){return this.project.objects.find(o=>o.assetId&&this.placement.selection.has(o.id));}
 defaultHeight(o){return assetDefaultHeight(this.project.assetLibrary.items.get(o.assetId));}
 apply(height){try{const o=this.object();if(!o)throw new Error('Выбери предмет из библиотеки');this.project.assetLibrary.validate({assetId:o.assetId,height,collision:o.collision});this.prepare();this.record();this.project.assetLibrary.resize(o,height);this.changed();this.persist();this.refresh(true);}catch(error){this.toast(error.message);}}
 applyBlock(size){try{const o=this.object();if(!o?.size)throw new Error('Выбери блок в сцене');this.project.assetLibrary.validate({assetId:o.assetId,size,collision:o.collision,height:size[1]});this.prepare();this.record();this.project.assetLibrary.resizeBlock(o,size);this.changed();this.persist();this.refresh(true);}catch(error){this.toast(error.message);}}
 refresh(force=false){const o=this.object(),signature=o?[o.id,o.height,o.loading,o.size?.join(',')].join(':'):'';if(!force&&signature===this.signature)return;this.signature=signature;
  this.panel.hidden=!o;this.$('asset-size-name').textContent=o?o.definition.name+(o.missing?' · нет в библиотеке':''):'';
  const block=!!o?.size;this.$('block-size').hidden=!block;this.$('model-size').hidden=block;
  for(const input of this.panel.querySelectorAll('input,button'))input.disabled=!o||o.loading||o.missing;
  if(block)['w','h','d'].forEach((k,i)=>this.$('block-'+k).value=o.size[i].toFixed(3));
  this.$('object-height').value=o?o.height.toFixed(6):'';this.$('object-scale').value=o?(o.height/this.defaultHeight(o)*100).toFixed(1):'';
  this.$('object-dimensions').textContent=o?.localSize?'Ш × В × Г: '+o.localSize.toArray().map(n=>n.toFixed(3)).join(' × ')+' м':'';
 }
}
