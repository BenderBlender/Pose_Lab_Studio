import {LoadingManager} from 'three';
import {retargetHumanoid,resolveHumanoid} from './motion-import.js';
import {disposeAsset} from './asset-library.js';
import {validateClip} from './motion.js';
export class MotionImportPanel{
 constructor({project,apply,toast}){
  Object.assign(this,{project,apply,toast});this.loaded=null;
  const host=document.querySelector('.asset-panel .staging-body'),section=document.createElement('details');section.innerHTML=`<summary>Движения · ActionForge / Mixamo</summary><p class="note"><a href="https://actionforge.app/" target="_blank" rel="noopener noreferrer">Открыть ActionForge ↗</a> · <a href="https://actionforge.app/motion-lab" target="_blank" rel="noopener noreferrer">Motion Lab ↗</a></p><p class="note">Скачай движение как GLB со скелетом Default или FBX со скелетом Mixamo. Затем открой файл здесь. Файл обрабатывается локально в браузере. Для спрута и других существ используй POSE/LAB JSON с их собственным скелетом.</p><button id="motion-file-open" class="wide">Открыть движение GLB / FBX / JSON…</button><input id="motion-file" type="file" accept=".glb,.fbx,.json" hidden><label for="motion-file-clip">Клип в файле</label><select id="motion-file-clip" disabled></select><label class="toggle-row">Ходьба на месте<input id="motion-file-inplace" type="checkbox"></label><button id="motion-file-apply" class="wide" disabled>Перенести на выбранный манекен</button><p id="motion-file-status" class="note" role="status">Тестовый перенос тела. Пальцы и точная фиксация стоп не переносятся. До 60 секунд на клип. Ctrl + Z отменяет применение.</p>`;host.prepend(section);this.panel=section;
  this.$('motion-file-open').onclick=()=>this.$('motion-file').click();this.$('motion-file').onchange=async e=>{const file=e.target.files[0];if(file)await this.load(file);e.target.value='';};
  this.$('motion-file-apply').onclick=()=>{try{const p=this.project,animation=this.loaded.animations[Number(this.$('motion-file-clip').value)],origin=p.rig.parts.get('pelvis').body.translation();const clip=this.loaded.native?validateClip(this.loaded.native,p.rig.defs,[p.rig.rigId]):retargetHumanoid(this.loaded.scene,animation,p.rig,{origin:[origin.x,origin.y,origin.z],inPlace:this.$('motion-file-inplace').checked});this.apply(clip);this.status(`Применено: ${clip.name} · ${clip.frames.at(-1).time.toFixed(2)} с. Выбери момент на шкале и нажми «Использовать текущую позу».`);}catch(error){this.status(error.message);}};
 }
 $(id){return this.panel.querySelector('#'+id);}
 status(text){this.$('motion-file-status').textContent=text;}
 async load(file){this.$('motion-file-apply').disabled=true;this.$('motion-file-clip').disabled=true;this.status('Читаю '+file.name+'…');if(this.loaded?.scene)disposeAsset(this.loaded.scene);this.loaded=null;let scene;
  try{if(file.size>100*1024*1024)throw new Error('Файл превышает 100 МБ');const buffer=await file.arrayBuffer();let loaded;
   const manager=new LoadingManager();manager.setURLModifier(url=>{if(url.startsWith('data:')||url.startsWith('blob:'))return url;throw new Error('Нужен файл со встроенными ресурсами; внешние текстуры не загружаются');});
   if(/\.json$/i.test(file.name)){const native=JSON.parse(new TextDecoder().decode(buffer));validateClip(native,this.project.rig.defs,[this.project.rig.rigId]);loaded={native,animations:[{name:native.name,duration:native.frames.at(-1).time}]};}
   else if(/\.glb$/i.test(file.name)){const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');loaded=await new GLTFLoader(manager).parseAsync(buffer,'');}
   else if(/\.fbx$/i.test(file.name)){const {FBXLoader}=await import('three/addons/loaders/FBXLoader.js');const group=new FBXLoader(manager).parse(buffer,'');loaded={scene:group,animations:group.animations};}
   else throw new Error('Поддерживаются GLB, FBX и POSE/LAB JSON');scene=loaded.scene;if(scene)resolveHumanoid(scene);if(!loaded.animations.length)throw new Error('В файле нет движения. В ActionForge выбери клип перед скачиванием');
   this.loaded=loaded;this.$('motion-file-clip').replaceChildren();loaded.animations.forEach((a,i)=>this.$('motion-file-clip').add(new Option(`${a.name||'Клип '+(i+1)} · ${a.duration.toFixed(2)} с`,i)));this.$('motion-file-clip').disabled=false;this.$('motion-file-apply').disabled=false;this.status(`${file.name} · ${loaded.animations.length} клипов. Выбери манекен и примени движение.`);
  }catch(error){if(scene)disposeAsset(scene);this.status('Импорт не выполнен: '+error.message);}
 }
}
