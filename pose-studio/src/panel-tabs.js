// Move existing controls, preserving their handlers, into accessible tab panels.
export function panelTabs(host,key,groups,{before=null,initial=groups[0].id}={}){
 const anchor=document.createComment('tabs');host.insertBefore(anchor,before);before=anchor;
 const bar=document.createElement('div');bar.className='panel-tabs';bar.setAttribute('role','tablist');bar.setAttribute('aria-label',key==='inspector'?'Разделы инспектора':'Разделы панели');host.insertBefore(bar,before);
 let active=initial;try{const saved=localStorage.getItem('pose-lab-tab-'+key);if(groups.some(g=>g.id===saved))active=saved;}catch{}
 const entries=groups.map(g=>{const button=document.createElement('button'),panel=document.createElement('div');button.textContent=g.label;button.id=`${key}-tab-${g.id}`;button.setAttribute('role','tab');button.setAttribute('aria-controls',`${key}-page-${g.id}`);panel.id=`${key}-page-${g.id}`;panel.className='panel-tab-page';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',button.id);bar.append(button);host.insertBefore(panel,before);panel.append(...g.nodes);return {...g,button,panel};});
 const scrollPositions=new Map();let initialized=false;
 function select(id,{focus=false,resetScroll=false}={}){if(!entries.some(e=>e.id===id))return;const previous=active;if(initialized)scrollPositions.set(previous,host.scrollTop);active=id;for(const e of entries){const yes=e.id===id;e.panel.hidden=!yes;e.button.setAttribute('aria-selected',String(yes));e.button.tabIndex=yes?0:-1;if(yes&&focus)e.button.focus({preventScroll:true});}if(resetScroll||!initialized||previous!==id)host.scrollTop=resetScroll?0:scrollPositions.get(id)??0;initialized=true;try{localStorage.setItem('pose-lab-tab-'+key,id);}catch{}}
 for(const e of entries){e.button.onclick=()=>select(e.id);e.button.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();event.stopPropagation();const i=entries.findIndex(e=>e.id===active),next=event.key==='Home'?0:event.key==='End'?entries.length-1:(i+(event.key==='ArrowRight'?1:-1)+entries.length)%entries.length;select(entries[next].id,{focus:true});};}
 anchor.remove();select(active);return {select,showControl(control){const item=entries.find(e=>e.panel.contains(control));if(item)select(item.id);},bar};
}

export function setupPanelTabs({staging,assets}){
 const aside=document.querySelector('aside'),section=id=>document.getElementById(id).closest('.inspector-section');
 const inspector=panelTabs(aside,'inspector',[
  {id:'figure',label:'Фигура',nodes:[section('character-active'),section('model-variant')]},
  {id:'object',label:'Объект',nodes:[section('selection-name')]},
  {id:'physics',label:'Физика',nodes:[section('strength')]},
  {id:'scene',label:'Сцена',nodes:[section('scene-entities'),section('stage'),section('save-slot')]}
 ],{before:aside.querySelector('.inspector-section')});
 const body=staging.panel.querySelector('.staging-body'),sections=[...body.children].filter(e=>e.tagName==='DETAILS');
 staging.tabs=panelTabs(body,'staging',[
  {id:'session',label:'Файл',nodes:[...body.children].filter(e=>e.tagName!=='DETAILS')},
  ...sections.map((s,i)=>{s.open=true;s.classList.add('tab-section');return {id:['camera','shots','attachments','poses'][i],label:['Камера','Шоты','Привязки','Позы'][i],nodes:[s]};})
 ],{initial:'camera'});
 const assetBody=assets.panel.querySelector('.staging-body'),motion=document.getElementById('motion-file-open')?.closest('details'),blender=document.getElementById('asset-import-section');
 for(const s of [motion,blender].filter(Boolean)){s.open=true;s.classList.add('tab-section');}
 assets.tabs=panelTabs(assetBody,'assets',[{id:'models',label:'Блоки и модели',nodes:[...assetBody.children].filter(n=>n!==motion&&n!==blender)},...(blender?[{id:'import',label:'Из Blender',nodes:[blender]}]:[]),...(motion?[{id:'motion',label:'Движения',nodes:[motion]}]:[])]);
 for(const [panel,id]of [[staging.panel,'open-staging'],[assets.panel,'open-assets'],[document.getElementById('hand-editor'),'open-hands'],[document.getElementById('assistant-panel'),'open-assistant']]){const button=document.getElementById(id);const refresh=()=>{button.classList.toggle('panel-open',!panel.hidden);button.setAttribute('aria-expanded',String(!panel.hidden));};new MutationObserver(refresh).observe(panel,{attributes:true,attributeFilter:['hidden']});refresh();}
 return inspector;
}
