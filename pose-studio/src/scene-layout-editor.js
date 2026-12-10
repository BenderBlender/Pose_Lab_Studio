import {MathUtils} from 'three';
import {drawSceneLayout} from './scene-layout.js';

export function openLayoutEditor(initialLayout,references,{edit,onClose}){
 const dialog=document.createElement('dialog');
 dialog.className='assistant-layout-dialog';dialog.setAttribute('aria-label','План расстановки сверху');
 dialog.innerHTML=`<header><strong>План расстановки</strong><button type="button">Закрыть</button></header>
  <div class="layout-editor-columns">
   <section class="layout-editor-plan" aria-label="Вид сверху">
    <canvas width="920" height="620" aria-label="Предметы на плане сверху"></canvas>
    <form class="layout-editor-controls">
     <label>Предмет<select aria-label="Предмет на плане"></select></label>
     <label>X, м<input type="number" aria-label="X, м" step="any" min="-100" max="100" required></label>
     <label>Высота, м<input type="number" aria-label="Высота, м" step="any" min="-100" max="100" required></label>
     <label>Z, м<input type="number" aria-label="Z, м" step="any" min="-100" max="100" required></label>
     <label>Поворот, °<input type="number" aria-label="Поворот, °" step="any" required></label>
     <button type="submit">Обновить предмет</button>
    </form>
    <ul class="assistant-layout-issues" aria-live="polite" aria-label="Проверка расстановки"></ul>
   </section>
   <section class="layout-editor-reference" aria-label="Референсы">
    <div class="layout-reference-heading"><strong>Референс</strong><select aria-label="Выбрать референс"></select></div>
    <div class="layout-reference-image"><img alt=""><div class="layout-reference-markers"></div></div>
    <ul class="layout-reference-key" aria-label="Номера предметов на референсе"></ul>
   </section>
  </div>`;
 const canvas=dialog.querySelector('canvas'),form=dialog.querySelector('form'),select=form.querySelector('select');
 const fields=[...form.querySelectorAll('input')],warningList=dialog.querySelector('.assistant-layout-issues');
 const referenceSelect=dialog.querySelector('.layout-reference-heading select');
 const referenceImage=dialog.querySelector('.layout-reference-image img'),pins=dialog.querySelector('.layout-reference-markers');
 const key=dialog.querySelector('.layout-reference-key');
 let layout=initialLayout,selected,view,drag;
 const selectedItem=()=>layout.objects.find(item=>item.id===selected);
 const specs=layout.objects.map(item=>new Option(item.number+'. '+item.name,item.id));
 select.replaceChildren(new Option('Выбрать на плане',''),...specs);
 form.hidden=!edit||!specs.length;
 if(edit)canvas.classList.add('layout-editor-interactive');
 dialog.querySelector('.layout-editor-reference').hidden=!references.length;
 referenceSelect.hidden=references.length<2;
 referenceSelect.replaceChildren(...references.map(({name},i)=>new Option(`${i+1}. ${name||'Референс'}`,String(i))));
 function showReference(){
  const index=referenceSelect.selectedIndex,reference=references[index];
  if(!reference)return;
  if(referenceImage.getAttribute('src')!==reference.image)referenceImage.src=reference.image;
  referenceImage.alt=reference.name||'Референс '+(index+1);
  const entries=layout.inventory.filter(row=>row.id);
  const numbered=row=>{
   const button=document.createElement('button');button.type='button';button.textContent=row.number;
   button.title=row.name;button.setAttribute('aria-label',row.number+'. '+row.name);
   button.setAttribute('aria-pressed',String(row.id===selected));button.onclick=()=>pick(row.id);
   return button;
  };
  pins.replaceChildren(...entries.flatMap(row=>row.markers.filter(marker=>marker.reference===index+1).map(marker=>{
   const button=numbered(row);
   button.style.left=(marker.x*100)+'%';button.style.top=(marker.y*100)+'%';return button;
  })));
  const rows=entries.filter((row,i)=>entries.findIndex(entry=>entry.id===row.id)===i).sort((a,b)=>a.number-b.number);
  key.replaceChildren(...rows.map(row=>{
   const li=document.createElement('li');li.append(numbered(row),document.createTextNode(' '+row.name));return li;
  }));
 }
 function redraw(projection,display=layout){
  view=drawSceneLayout(canvas,display,{projection,selected});
 }
 function displaySelection(){
  const item=selectedItem();
  select.value=selected??'';
  fields.forEach((field,i)=>{
   field.disabled=!item;
   field.value=item?String(i<3?item.position[i]:Math.round(MathUtils.radToDeg(item.yaw)*10)/10):'';
  });
  form.querySelector('button').disabled=!item;
  showReference();
 }
 function showWarnings(){
  warningList.replaceChildren(...layout.issues.map(({message})=>{
   const li=document.createElement('li');li.textContent=message;return li;
  }));
 }
 function pick(id){
  selected=id||undefined;displaySelection();redraw(view?.projection);
 }
 function apply(position,yaw,projection){
  const result=edit?.(selectedItem(),position,yaw);
  if(result)layout=result;
  displaySelection();showWarnings();redraw(projection);
 }
 form.onsubmit=event=>{
  event.preventDefault();
  if(!selectedItem())return;
  const [x,y,z,yaw]=fields.map(field=>field.valueAsNumber);
  apply([x,y,z],MathUtils.degToRad(yaw));
 };
 select.onchange=()=>pick(select.value);
 referenceSelect.onchange=showReference;
 const pointer=event=>{
  const rect=canvas.getBoundingClientRect();
  return [(event.clientX-rect.left)*canvas.width/rect.width,(event.clientY-rect.top)*canvas.height/rect.height];
 };
 canvas.onpointerdown=event=>{
  if(event.button!==0||drag)return;
  const start=pointer(event),id=view.hit(...start);
  pick(id);
  if(!id||!edit)return;
  drag={id:event.pointerId,start,item:selectedItem(),projection:view.projection,position:null};
  canvas.setPointerCapture(event.pointerId);
 };
 canvas.onpointermove=event=>{
  if(!drag||drag.id!==event.pointerId)return;
  const [x,y]=pointer(event),dx=x-drag.start[0],dz=y-drag.start[1];
  if(!drag.position&&Math.hypot(dx,dz)<3)return;
  const {scale}=drag.projection,[px,py,pz]=drag.item.position;
  drag.position=[px+dx/scale,py,pz+dz/scale];
  const objects=layout.objects.map(item=>item===drag.item?{...item,position:drag.position}:item);
  redraw(drag.projection,{...layout,objects});
 };
 canvas.onpointerup=event=>{
  if(!drag||drag.id!==event.pointerId)return;
  const {position,item}=drag;drag=null;
  if(position)apply(position,item.yaw);
 };
 canvas.onlostpointercapture=()=>{if(drag){drag=null;redraw(view.projection);}};
 for(const type of ['keydown','keyup'])dialog.addEventListener(type,event=>event.stopPropagation());
 dialog.querySelector('header button').onclick=()=>dialog.close();
 dialog.onclose=()=>{dialog.remove();onClose();};
 displaySelection();showWarnings();redraw();
 document.body.append(dialog);dialog.showModal();
}
