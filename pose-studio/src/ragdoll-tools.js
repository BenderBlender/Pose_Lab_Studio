import {mirrorPose,copySide,mirrorHands,hasSides} from './pose-tools.js';
import {PoseGhost} from './pose-ghost.js';

// Posing aids modelled on Ragdoll Dynamics' top bar: drag pivot, phasing,
// resolve, limitless posing, plasticity, flicking, the ghost of the previous
// pose and symmetry. All of them are editor states, not scene data.
const editable=e=>e.target?.closest?.('input,textarea,select,[contenteditable="true"],[role="menu"]');
const icon=d=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const BUTTONS={
 phasing:{icon:icon('M9 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15 6a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z'),key:'C',title:'Сквозь · C\nЧасти тела и предметы проходят друг сквозь друга, пол остаётся твёрдым.\nПри выключении пересечения мягко разводятся.'},
 resolve:{icon:icon('M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM16 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM5 9H2M22 15h-3M4 6l-2 3 2 3M20 12l2 3-2 3'),key:'X',title:'Развести · удерживай X\nМягко разводит пересекающиеся части без рывка.'},
 limitless:{icon:icon('M6 11h12v10H6ZM9 11V7a3 3 0 0 1 6-1'),key:'L',title:'Без пределов · L\nВременно снимает пределы суставов. Локти и колени продолжают гнуться по своей оси.'},
 plastic:{icon:icon('M12 3c4 0 8 3 8 7s-3 5-3 8-4 4-6 3-5-1-6-4 1-5-1-8 4-6 8-6Z'),key:'',title:'Пластилин\nСуставы сопротивляются изменению — фигура двигается цельнее, как из глины.\nСила — во вкладке «Физика».'},
 flick:{icon:icon('M5 19 15 9M11 9h4v4M3 13h3M3 16h5'),key:'',title:'Бросок\nПосле отпускания часть продолжает движение по инерции и плавно останавливается.'},
 pivot:{icon:icon('M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 1v5M12 18v5M1 12h5M18 12h5'),key:'O',title:'Точка захвата · O\nГде часть берётся при перетаскивании: поверхность (как трекбол), центр масс (без лишнего вращения), ось конечности (без скручивания) или сустав. Клик — следующий вариант.'},
 ghost:{icon:icon('M6 20V10a6 6 0 0 1 12 0v10l-2-2-2 2-2-2-2 2-2-2ZM10 10h.01M14 10h.01'),key:'',title:'Призрак\nПоказывает полупрозрачную позу до последнего движения — легко сравнить «было — стало».'},
 mirror:{icon:icon('M12 3v18M9 7 4 12l5 5V7ZM15 7l5 5-5 5V7Z'),key:'M',title:'Отзеркалить позу · M'},
 copyL:{text:'Л→П',title:'Скопировать позу левой стороны на правую'},
 copyR:{text:'П→Л',title:'Скопировать позу правой стороны на левую'},
};
export const PIVOTS={surface:'Поверхность',center:'Центр масс',centerline:'Ось',joint:'Сустав'};
export class RagdollTools{
 constructor({project,record,persist,toast,prepare,changed}){
  Object.assign(this,{project,record,persist,toast,prepare,changed});
  this.state={phasing:false,limitless:false,flick:false,plastic:false,plasticity:.35,pivot:'surface',ghost:false};this.ghost=new PoseGhost(project.view);
  try{const saved=JSON.parse(localStorage.getItem('pose-lab-ragdoll-tools')??'{}');for(const key of ['flick','plastic','ghost'])if(typeof saved[key]==='boolean')this.state[key]=saved[key];if(PIVOTS[saved.pivot])this.state.pivot=saved.pivot;if(Number.isFinite(saved.plasticity))this.state.plasticity=Math.max(.1,Math.min(1,saved.plasticity));}catch{}
  const aids=document.getElementById('ragdoll-aids'),symmetry=document.getElementById('symmetry-tools');this.buttons={};
  for(const [host,keys] of [[aids,['pivot','plastic','flick','resolve','phasing','limitless','ghost']],[symmetry,['mirror','copyL','copyR']]])for(const key of keys){const b=document.createElement('button'),d=BUTTONS[key];b.dataset.rt=key;b.title=d.title;b.setAttribute('aria-label',d.title.split('\n')[0]);b.innerHTML=(d.icon??`<span>${d.text}</span>`)+(d.key?`<kbd>${d.key}</kbd>`:'');if(['phasing','limitless','plastic','flick','ghost'].includes(key))b.setAttribute('aria-pressed','false');if(key==='pivot')b.insertAdjacentHTML('beforeend','<span class="pivot-label"></span>');host.append(b);this.buttons[key]=b;}
  for(const [key,b]of Object.entries(this.buttons))if(key!=='resolve')b.onclick=()=>this.run(key);
  const resolve=this.buttons.resolve;resolve.addEventListener('pointerdown',e=>{e.preventDefault();this.holdResolve(true);});for(const name of ['pointerup','pointerleave','pointercancel'])resolve.addEventListener(name,()=>this.holdResolve(false));
  window.addEventListener('keydown',e=>{
   if(editable(e)||e.ctrlKey||e.metaKey||e.altKey)return;
   if(e.code==='KeyX'){e.preventDefault();if(!e.repeat)this.holdResolve(true);return;}
   if(e.repeat)return;
   if(e.code==='KeyC')this.run('phasing');if(e.code==='KeyL')this.run('limitless');if(e.code==='KeyM')this.run('mirror');if(e.code==='KeyO')this.run('pivot');
  });
  window.addEventListener('keyup',e=>{if(e.code==='KeyX')this.holdResolve(false);});
  window.addEventListener('blur',()=>this.holdResolve(false));
  this.panel();this.apply();this.refresh();this.ghost.setEnabled(this.state.ghost,project.rig);
 }
 // Called every frame: the ghost follows the active figure's last gesture.
 updateGhost(){this.ghost.update(this.project.rig);}
 setPivot(value){if(!PIVOTS[value])return;this.state.pivot=value;this.save();this.apply();this.refresh();}
 panel(){
  const section=document.createElement('section');section.className='inspector-section ragdoll-tool-settings';
  section.innerHTML=`<div class="section-heading"><h2>Рагдолл</h2></div>
   <label class="range-label" for="plasticity">Пластилин · сопротивление <output id="plasticity-value"></output></label><input id="plasticity" type="range" min="10" max="100" step="5">
   <label class="range-label" for="pose-hold">Удержание позы в физике <output id="pose-hold-value"></output></label><input id="pose-hold" type="range" min="0" max="100" step="5" value="0">
   <p class="note">0% — безвольная кукла. Выше — «мышцы» держат позу, с которой включена физика: можно ронять, толкать и тянуть персонажа.</p>
   <div class="section-heading living-heading"><h2>Живое тело</h2></div>
   <label class="toggle-row" title="Как в видео «Improving ragdolls forever»: в конце диапазона сустав вязнет, как растянутые мышцы и связки, и почти не отскакивает от упора. Поза, стоящая на пределе (прямое колено), не меняется">Мягкие пределы суставов<input type="checkbox" id="soft-limits"></label>
   <label class="range-label" for="muscle-tone">Тонус мышц <output id="muscle-tone-value"></output></label><input id="muscle-tone" type="range" min="0" max="100" step="5">
   <p class="note">В физике расслабленные суставы тянутся к позе тела в невесомости (NASA): руки вперёд, локти и колени согнуты. Руку против веса не поднимет — зато падает и ложится фигура естественнее. При гравитации 0 видно лучше всего.</p>
   <label class="toggle-row" title="Держит центр масс над стопами, пока «Удержание позы» больше 0 %. Слабый толчок — качнётся и выпрямится, сильный — упадёт">Держать равновесие<input type="checkbox" id="balance"></label>
   <label class="toggle-row" title="Падая, фигура выставляет руки в сторону падения. Пока «Удержание позы» больше 0 % и фигура не обмякла">Руки страхуют при падении<input type="checkbox" id="brace"></label>
   <button id="go-limp" class="wide" type="button">Обмякнуть</button>
   <p class="note" id="go-limp-note"></p>`;
  document.getElementById('inspector-page-physics')?.append(section);
  const plasticity=section.querySelector('#plasticity'),hold=section.querySelector('#pose-hold');
  plasticity.oninput=()=>{this.state.plasticity=Number(plasticity.value)/100;this.save();this.apply();this.refresh();};
  hold.oninput=()=>{this.project.rig.poseHold=Number(hold.value)/100;section.querySelector('#pose-hold-value').textContent=hold.value+'%';};
  hold.onchange=()=>this.persist();
  // «Живое тело» belongs to the active figure and is saved with the scene:
  // two figures with different settings fall side by side, as in the video.
  const living=(id,apply)=>{const input=section.querySelector('#'+id);input.onchange=()=>{this.record?.();apply(input);this.refresh();this.persist();};return input;};
  living('soft-limits',i=>{this.project.rig.softLimits=i.checked;this.toast(i.checked?'Мягкие пределы: суставы вязнут у края диапазона':'Жёсткие пределы, как в обычных играх');});
  living('balance',i=>{this.project.rig.balance=i.checked;});
  living('brace',i=>{this.project.rig.brace=i.checked;});
  section.querySelector('#go-limp').onclick=()=>{
   const rig=this.project.rig;if(rig.mode!=='physics'){this.toast('«Обмякнуть» работает в режиме «Физика» — переключись вверху');return;}
   if(rig.limp){rig.goLimp(false);this.toast('Мышцы снова держат позу');}
   else if(!(rig.poseHold>0))this.toast('Сначала задай «Удержание позы» выше 0 % — иначе фигура и так безвольная');
   else{rig.goLimp(true);this.toast('Мышцы отпускают позу: голова и руки, корпус, потом ноги');}
   this.refresh();
  };
  const tone=section.querySelector('#muscle-tone');tone.oninput=()=>{this.project.rig.tone=Number(tone.value)/100;section.querySelector('#muscle-tone-value').textContent=tone.value+'%';};tone.onchange=()=>this.persist();
  this.section=section;
 }
 save(){try{localStorage.setItem('pose-lab-ragdoll-tools',JSON.stringify({flick:this.state.flick,plastic:this.state.plastic,plasticity:this.state.plasticity,pivot:this.state.pivot,ghost:this.state.ghost}));}catch{}}
 // New or restored actors pick up the current tool state.
 apply(){for(const a of this.project.actors.values()){const r=a.rig;r.setPhasing(this.state.phasing);if(r.limitless!==this.state.limitless)r.setLimitless(this.state.limitless);r.flick=this.state.flick;r.plasticity=this.state.plastic?this.state.plasticity:0;r.dragPivot=this.state.pivot;}}
 holdResolve(on){
  clearInterval(this.resolveTimer);this.buttons.resolve.classList.toggle('hold',on);
  if(!on)return;const tick=()=>{for(const a of this.project.actors.values())a.rig.resolve(40);};tick();this.resolveTimer=setInterval(tick,120);
 }
 run(action){
  const s=this.state,p=this.project;
  if(action==='pivot'){const keys=Object.keys(PIVOTS);this.setPivot(keys[(keys.indexOf(s.pivot)+1)%keys.length]);this.toast('Точка захвата: '+PIVOTS[s.pivot].toLowerCase());return;}
  if(action==='ghost'){s.ghost=!s.ghost;this.save();this.refresh();this.ghost.setEnabled(s.ghost,p.rig);this.toast(s.ghost?'Призрак: видна поза до последнего движения':'Призрак скрыт');return;}
  if(['phasing','limitless','plastic','flick'].includes(action)){
   s[action]=!s[action];this.save();this.apply();this.refresh();
   const label={phasing:['Сквозь: контакты отключены, пол остаётся','Контакты включены, пересечения мягко разводятся'],limitless:['Пределы суставов сняты','Пределы суставов снова действуют'],plastic:['Пластилин: фигура сопротивляется изменениям','Пластилин выключен'],flick:['Бросок: после отпускания движение продолжается','Бросок выключен']}[action];
   this.toast(label[s[action]?0:1]);return;
  }
  try{
   const rig=p.rig,view=p.view;if(!hasSides(rig.defs))throw new Error('У этого персонажа нет левой и правой стороны');
   this.prepare();this.record();
   const pose=rig.snapshot(),next=action==='mirror'?mirrorPose(pose,rig.defs):copySide(pose,rig.defs,action==='copyL'?'L':'R');rig.restore(next);
   if(!rig.creature&&view.handPoses?.handL){const hands=mirrorHands({handL:view.handPoses.handL,handR:view.handPoses.handR},action==='mirror'?'mirror':action==='copyL'?'L':'R');for(const id of ['handL','handR'])view.setHandPose(id,hands[id]);}
   view.sync();this.changed();this.persist();this.toast({mirror:'Поза отзеркалена',copyL:'Левая сторона скопирована на правую',copyR:'Правая сторона скопирована на левую'}[action]);
  }catch(error){this.toast(error.message);}
 }
 refresh(){
  const s=this.state;this.buttons.pivot.querySelector('.pivot-label').textContent=PIVOTS[s.pivot];this.buttons.pivot.title=BUTTONS.pivot.title+'\nСейчас: '+PIVOTS[s.pivot].toLowerCase();for(const key of ['phasing','limitless','plastic','flick','ghost']){this.buttons[key].classList.toggle('active',s[key]);this.buttons[key].setAttribute('aria-pressed',String(s[key]));}
  const plasticity=this.section.querySelector('#plasticity');plasticity.value=Math.round(s.plasticity*100);this.section.querySelector('#plasticity-value').textContent=Math.round(s.plasticity*100)+'%';
  const hold=Math.round((this.project.rig.poseHold??0)*100);this.section.querySelector('#pose-hold').value=hold;this.section.querySelector('#pose-hold-value').textContent=hold+'%';
  const rig=this.project.rig,$=id=>this.section.querySelector('#'+id),tone=Math.round((rig.tone??0)*100);
  $('soft-limits').checked=rig.softLimits!==false;$('balance').checked=!!rig.balance;$('brace').checked=!!rig.brace;$('muscle-tone').value=tone;$('muscle-tone-value').textContent=tone+'%';
  for(const id of ['balance','brace'])$(id).disabled=rig.creature;
  const limp=$('go-limp'),physics=rig.mode==='physics';limp.textContent=rig.limp?'Напрячь мышцы':'Обмякнуть';limp.classList.toggle('active',!!rig.limp);limp.disabled=!physics;
  $('go-limp-note').textContent=!physics?'«Обмякнуть» — в режиме «Физика»: мышцы отпускают позу сверху вниз, и фигура оседает, как без сознания.':!(rig.poseHold>0)?'Чтобы обмякнуть, фигура должна сначала держать позу: «Удержание позы» выше 0 %.':rig.limp?'Фигура обмякает. «Напрячь мышцы» снова держит исходную позу.':'Голова и руки отпустят первыми, ноги последними.';
  const sided=hasSides(this.project.rig.defs);for(const key of ['mirror','copyL','copyR'])this.buttons[key].disabled=!sided;
 }
}
