import './unimate.css';
import {validateClip} from './motion.js';
import {unimateSchema} from './rig.js';
import {placeGeneratedClip} from './unimate-placement.js';
export class UniMatePanel{
 constructor({project,apply,toast}){
  this.project=project;this.apply=apply;this.toast=toast;this.busy=false;this.result=null;
  this.panel=document.createElement('dialog');this.panel.className='unimate-panel';
  this.panel.innerHTML=`<form method="dialog" class="unimate-heading"><div><strong>UniMate</strong><small>ПРОБНАЯ ГЕНЕРАЦИЯ ДВИЖЕНИЯ</small></div><button aria-label="Закрыть UniMate">×</button></form>
   <p class="note">Движение по тексту для выбранного человеческого манекена. 60 кадров · 30 кадров/с · около 2 секунд.</p><p id="unimate-target"></p>
   <label for="unimate-prompt">Что должен сделать персонаж?</label><textarea id="unimate-prompt" maxlength="600" rows="3">An object raises both arms above its head.</textarea>
   <small class="note">Пока лучше короткий запрос на английском. Текущая поза не задаёт первый кадр; размещение персонажа сохраняется.</small>
   <div class="unimate-examples"><button type="button" data-prompt="An object walks forward.">Идёт</button><button type="button" data-prompt="An object raises both arms above its head.">Поднимает руки</button><button type="button" data-prompt="An object squats down.">Приседает</button></div>
   <div class="unimate-options"><label>Вариант (seed)<input id="unimate-seed" type="number" min="0" max="2147483647" step="1" value="10"></label><label>Следование тексту<input id="unimate-guidance" type="number" min="1.1" max="10" step=".5" value="5"></label></div>
   <p id="unimate-status" role="status" aria-live="polite">Проверка подключения…</p>
   <div class="unimate-actions"><button id="unimate-generate" class="accent" type="button">Создать движение</button><button id="unimate-cancel" type="button" hidden>Отменить</button><button id="unimate-apply" type="button" hidden>Применить к персонажу</button></div>
   <small class="note">Результат может потребовать правки. Модель не учитывает предметы и столкновения сцены. Применение можно отменить через Ctrl + Z.</small>`;
  document.body.append(this.panel);this.$=id=>this.panel.querySelector('#unimate-'+id);
  const button=document.createElement('button');button.id='open-unimate';button.className='accent';button.textContent='UniMate · AI';document.getElementById('motion-panel').append(button);
  button.onclick=()=>this.open();this.$('generate').onclick=()=>this.generate();this.$('cancel').onclick=()=>this.cancel();this.$('apply').onclick=()=>this.applyResult();
  for(const b of this.panel.querySelectorAll('[data-prompt]'))b.onclick=()=>this.$('prompt').value=b.dataset.prompt;
 }
 async api(url,body){const response=await fetch('/api/unimate/'+url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Pose-Token':this.token},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.error||'Ошибка UniMate');return data;}
 async open(){
  if(!this.panel.open)this.panel.showModal();const a=this.project.actors.get(this.project.activeId);this.$('target').textContent=`Персонаж: ${a.name}`;
  if(this.result?.actor!==a){this.result=null;this.$('apply').hidden=true;}
  try{const s=await this.api('status');this.token=s.token;this.$('generate').disabled=this.busy||!s.installed||a.rig.creature;if(!this.busy)this.$('status').textContent=a.rig.creature?'Для этого типа персонажа адаптер ещё не подключён.':s.message;}catch(error){this.$('status').textContent=error.message;this.$('generate').disabled=true;}
 }
 setBusy(busy){this.busy=busy;this.$('generate').disabled=busy;this.$('cancel').hidden=!busy;for(const id of ['prompt','seed','guidance'])this.$(id).disabled=busy;for(const b of this.panel.querySelectorAll('[data-prompt]'))b.disabled=busy;}
 async generate(){
  if(this.busy)return;const actor=this.project.actors.get(this.project.activeId);if(actor.rig.creature)return;const prompt=this.$('prompt').value.trim();if(!prompt)return;
  this.result=null;this.$('apply').hidden=true;this.setBusy(true);this.$('status').textContent='Запуск генерации…';
  try{
   const rig=unimateSchema(actor.rig);const started=await this.api('generate',{prompt,seed:Number(this.$('seed').value),guidance:Number(this.$('guidance').value),rig});
   for(;;){await new Promise(resolve=>setTimeout(resolve,1000));const s=await this.api('status');if(s.job?.id!==started.id)throw new Error('Сервер перезапущен или задача заменена.');this.$('status').textContent=`${s.job.phase} · ${s.job.elapsed} с`;
    if(s.job.state==='error')throw new Error(s.job.error);
    if(s.job.state==='done'){const result=await this.api('result');if(result.id!==started.id)throw new Error('Результат относится к другой задаче.');validateClip(result.clip,actor.rig.defs,[actor.rig.rigId]);this.result={actor,rig,clip:result.clip};this.$('apply').hidden=false;this.$('status').textContent=`Готово за ${s.job.elapsed} с. Нажми «Применить к персонажу».`;break;}
   }
  }catch(error){this.$('status').textContent=error.message;}finally{this.setBusy(false);}
 }
 async cancel(){try{await this.api('cancel',{});this.$('status').textContent='Отмена генерации…';}catch(error){this.$('status').textContent=error.message;}}
 applyResult(){try{const {actor,rig,clip}=this.result;if(this.project.actors.get(actor.id)!==actor||JSON.stringify(unimateSchema(actor.rig))!==JSON.stringify(rig))throw new Error('Персонаж изменился. Создай движение заново для его новых пропорций.');this.apply(actor,placeGeneratedClip(clip,actor.rig,actor.rig.snapshot()));this.result=null;this.$('apply').hidden=true;this.panel.close();this.toast('Движение UniMate применено. Нажми ▶ для просмотра.');}catch(error){this.$('status').textContent=error.message;}}
}
