import {Box3,Vector3} from 'three';
import {resolveHumanoid} from './motion-import.js';
import {disposeAsset} from './asset-library.js';

// Import from Blender: the add-on posts GLB files straight to the studio; the
// same bridge accepts a GLB chosen or dropped here. Files stay on this computer.
export class AssetImportPanel{
 constructor({assets,toast}){
  Object.assign(this,{assets,toast});
  const host=assets.panel.querySelector('.staging-body'),section=document.createElement('details');section.id='asset-import-section';
  section.innerHTML=`<summary>Импорт из Blender</summary>
   <p class="note"><b>Быстрый путь.</b> Установи в Blender аддон <code>integrations/blender/pose_lab_bridge.py</code> (Edit → Preferences → Add-ons → Install). В окне 3D нажми N → вкладка POSE/LAB → «Отправить в студию». Модель сразу появится в библиотеке.</p>
   <p class="note"><b>Вручную.</b> Файл → Экспорт → glTF 2.0, формат «glTF Binary (.glb)», +Y вверх, применить модификаторы. 1 единица Blender = 1 метр. Файл можно перетащить прямо в окно сцены.</p>
   <button id="asset-import-open" class="wide">Выбрать GLB…</button><input id="asset-import-file" type="file" accept=".glb,.gltf,model/gltf-binary" hidden>
   <p id="asset-import-file-name" class="note"></p>
   <label for="asset-import-name">Название в библиотеке</label><input id="asset-import-name" maxlength="80" placeholder="Например: Верстак">
   <label for="asset-import-kind">Чем станет модель</label><select id="asset-import-kind"><option value="prop">Предмет окружения</option><option value="character">Оболочка персонажа · скелет Rigify, Mixamo или Unreal</option></select>
   <label for="asset-import-collision">Столкновения предмета</label><select id="asset-import-collision"><option value="mesh">По форме модели</option><option value="box">Упрощённый бокс</option></select>
   <label class="toggle-row">Сразу поставить в сцену<input id="asset-import-place" type="checkbox" checked></label>
   <button id="asset-import-send" class="wide accent" disabled>Импортировать в библиотеку</button>
   <p id="asset-import-status" class="note" role="status"></p>
   <h3 class="asset-import-heading">Импортированные модели</h3><div id="asset-user-list"></div>`;
  host.append(section);this.section=section;
  this.$('asset-import-open').onclick=()=>this.$('asset-import-file').click();
  this.$('asset-import-file').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)this.choose(file);};
  this.$('asset-import-send').onclick=()=>this.send();
  this.$('asset-import-kind').onchange=()=>this.$('asset-import-collision').disabled=this.$('asset-import-kind').value==='character';
  const viewport=document.getElementById('viewport');
  viewport.addEventListener('dragover',e=>{if([...e.dataTransfer?.items??[]].some(i=>i.kind==='file')){e.preventDefault();viewport.classList.add('drop-target');}});
  viewport.addEventListener('dragleave',()=>viewport.classList.remove('drop-target'));
  viewport.addEventListener('drop',e=>{viewport.classList.remove('drop-target');const file=[...e.dataTransfer?.files??[]].find(f=>/\.(glb|gltf)$/i.test(f.name));if(!file)return;e.preventDefault();this.assets.panel.hidden=false;this.assets.tabs?.select('import');this.choose(file).then(()=>this.send());});
  assets.onChange(()=>this.list());this.list();
 }
 $(id){return this.section.querySelector('#'+id);}
 status(text){this.$('asset-import-status').textContent=text;}
 async choose(file){
  this.file=null;this.$('asset-import-send').disabled=true;
  try{
   if(file.size>150*1024*1024)throw new Error('Файл больше 150 МБ');
   if(/\.gltf$/i.test(file.name))throw new Error('Это glTF с отдельными файлами. Экспортируй «glTF Binary (.glb)» — текстуры попадут внутрь.');
   const buffer=await file.arrayBuffer(),gltf=await this.assets.loader.parseAsync(buffer,'');
   const size=new Box3().setFromObject(gltf.scene).getSize(new Vector3());let rigged=false;try{resolveHumanoid(gltf.scene);rigged=true;}catch{}
   disposeAsset(gltf.scene);
   this.file={name:file.name,buffer,size:size.toArray(),rigged};
   if(!this.$('asset-import-name').value)this.$('asset-import-name').value=file.name.replace(/\.(glb|gltf)$/i,'').replace(/[_-]+/g,' ').slice(0,80);
   if(rigged)this.$('asset-import-kind').value='character';
   this.$('asset-import-file-name').textContent=`${file.name} · ${size.toArray().map(v=>v.toFixed(2)).join(' × ')} м${rigged?' · найден скелет персонажа':''}`;
   this.$('asset-import-send').disabled=false;this.status(size.y>40||size.y<.001?'Проверь масштаб в Blender: высота модели необычная.':'');
  }catch(error){this.status(error.message);}
 }
 async send(){
  if(!this.file)return;const kind=this.$('asset-import-kind').value;
  if(kind==='character'&&!this.file.rigged){this.status('Скелет персонажа не распознан. Нужны кости Rigify (DEF-…), Mixamo или Unreal. Импортируй как предмет или переименуй кости.');return;}
  this.$('asset-import-send').disabled=true;this.status('Импорт…');
  try{
   const response=await fetch('/api/assets/import',{method:'POST',headers:{'Content-Type':'model/gltf-binary','X-Pose-Lab':'1','X-Asset-Name':encodeURIComponent(this.$('asset-import-name').value.trim()||this.file.name),'X-Asset-Kind':kind,'X-Asset-Collision':this.$('asset-import-collision').value,'X-Asset-Dimensions':this.file.size.join(',')},body:this.file.buffer});
   const entry=await response.json();if(!response.ok)throw new Error(entry.error||'Импорт не удался');
   await this.assets.loadUser();const asset=this.assets.items.get(entry.id);
   this.status(`${entry.replaced?'Обновлено':'Добавлено'}: ${entry.name}.${kind==='character'?' Выбери её во вкладке «Фигура» → «Модель персонажа».':''}`);
   if(kind==='prop'&&asset&&this.$('asset-import-place').checked)await this.assets.add(asset);
   this.file=null;this.$('asset-import-name').value='';this.$('asset-import-file-name').textContent='';
  }catch(error){this.status(error.message);this.$('asset-import-send').disabled=false;}
 }
 list(){
  const host=this.$('asset-user-list');host.replaceChildren();const items=this.assets.user.items;
  if(!items.length){const p=document.createElement('p');p.className='note';p.textContent='Пока пусто.';host.append(p);return;}
  for(const item of items){const row=document.createElement('div');row.className='staging-actions';const add=document.createElement('button'),remove=document.createElement('button');add.textContent=`${item.name} · ${item.kind==='character'?'персонаж':item.kind==='block'?'блок':'предмет'}`;add.title=item.kind==='character'?'Оболочка выбирается во вкладке «Фигура»':'Поставить в сцену';add.disabled=item.kind==='character';add.onclick=()=>this.assets.add(this.assets.items.get(item.id));remove.textContent='×';remove.title='Удалить из библиотеки (файл тоже)';remove.setAttribute('aria-label','Удалить '+item.name);remove.onclick=async()=>{if(!confirm(`Удалить «${item.name}» из библиотеки? Предметы в сохранённых сценах останутся рамкой.`))return;try{const r=await fetch('/api/assets/user/'+encodeURIComponent(item.id),{method:'DELETE',headers:{'X-Pose-Lab':'1'}});const data=await r.json();if(!r.ok)throw new Error(data.error);await this.assets.loadUser();this.status('Удалено: '+item.name);}catch(error){this.status(error.message);}};row.append(add,remove);host.append(row);}
 }
}
