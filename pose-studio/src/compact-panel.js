// Small, movable palettes with locally remembered positions and folding sections.
export function compactPanel(panel,key,{width=340,height=620}={}){
 const title=panel.querySelector('.floating-title');panel.classList.add('compact-palette');panel.style.width=width+'px';panel.style.height=height+'px';panel.style.bottom='auto';
 let prefs={};try{prefs=JSON.parse(localStorage.getItem('pose-lab-panel-'+key)||'{}');}catch{}
 if(Number.isFinite(prefs.width)&&prefs.width>=280)panel.style.width=prefs.width+'px';if(Number.isFinite(prefs.height)&&prefs.height>=150)panel.style.height=prefs.height+'px';
 const save=()=>{try{localStorage.setItem('pose-lab-panel-'+key,JSON.stringify(prefs));}catch{}};
 const clamp=()=>{const rect=panel.getBoundingClientRect();if(panel.hidden)return;panel.style.left=Math.max(8,Math.min(rect.left,innerWidth-Math.min(rect.width,innerWidth-16)-8))+'px';panel.style.top=Math.max(76,Math.min(rect.top,innerHeight-100))+'px';panel.style.right='auto';};
 if(prefs.x!==undefined){panel.style.left=prefs.x+'px';panel.style.right='auto';panel.style.top=prefs.y+'px';}
 const fold=document.createElement('button');fold.textContent='−';fold.title='Свернуть панель';fold.setAttribute('aria-label','Свернуть панель');title.insertBefore(fold,title.lastElementChild);fold.onclick=()=>{panel.classList.toggle('palette-folded');fold.textContent=panel.classList.contains('palette-folded')?'+':'−';};
 const home=document.createElement('button');home.textContent='↗';home.title='Вернуть панель вправо';home.setAttribute('aria-label','Вернуть панель вправо');title.insertBefore(home,fold);home.onclick=()=>{panel.style.left='auto';panel.style.right='18px';panel.style.top='88px';delete prefs.x;delete prefs.y;save();};
 let resizing=false;panel.addEventListener('pointerdown',e=>{const r=panel.getBoundingClientRect();resizing=e.button===0&&!panel.classList.contains('palette-folded')&&e.clientX>=r.right-20&&e.clientY>=r.bottom-20;});window.addEventListener('pointerup',()=>{if(!resizing)return;resizing=false;const r=panel.getBoundingClientRect();prefs.width=Math.round(r.width);prefs.height=Math.round(r.height);save();});window.addEventListener('pointercancel',()=>resizing=false);
 let drag;title.addEventListener('pointerdown',e=>{if(e.target.closest('button')||e.button!==0)return;const r=panel.getBoundingClientRect();drag={x:e.clientX-r.left,y:e.clientY-r.top};title.setPointerCapture(e.pointerId);e.preventDefault();});title.addEventListener('pointermove',e=>{if(!drag)return;panel.style.left=(e.clientX-drag.x)+'px';panel.style.top=(e.clientY-drag.y)+'px';panel.style.right='auto';clamp();});title.addEventListener('pointerup',()=>{if(!drag)return;drag=null;const r=panel.getBoundingClientRect();prefs.x=r.left;prefs.y=r.top;save();});window.addEventListener('resize',clamp);
 const body=panel.querySelector('.staging-body');for(const heading of [...body.children].filter(n=>n.tagName==='H2')){const name=heading.textContent,details=document.createElement('details'),summary=document.createElement('summary');summary.textContent=name;details.open=prefs[name]??['Камера','Шоты'].includes(name);heading.before(details);details.append(summary);let next=heading.nextSibling;heading.remove();while(next&&next.nodeName!=='H2'){const node=next;next=next.nextSibling;details.append(node);}details.ontoggle=()=>{prefs[name]=details.open;save();};}
 return clamp;
}

// A floating window moved by its title bar; the position is remembered.
export function floatingPanel(panel,key){
 const title=panel.querySelector('.floating-title');title.style.cursor='move';title.style.touchAction='none';
 let prefs={};try{prefs=JSON.parse(localStorage.getItem('pose-lab-panel-'+key)||'{}');}catch{}
 const place=(x,y)=>{const r=panel.getBoundingClientRect();panel.style.left=Math.max(8,Math.min(x,innerWidth-r.width-8))+'px';panel.style.top=Math.max(60,Math.min(y,innerHeight-r.height-8))+'px';panel.style.right='auto';panel.style.bottom='auto';};
 const restore=()=>{if(Number.isFinite(prefs.x)&&!panel.hidden)place(prefs.x,prefs.y);};
 new MutationObserver(restore).observe(panel,{attributes:true,attributeFilter:['hidden']});restore();
 let drag=null;
 title.addEventListener('pointerdown',e=>{if(e.target.closest('button')||e.button!==0)return;const r=panel.getBoundingClientRect();drag={x:e.clientX-r.left,y:e.clientY-r.top};title.setPointerCapture(e.pointerId);panel.classList.add('dragging');e.preventDefault();});
 title.addEventListener('pointermove',e=>{if(drag)place(e.clientX-drag.x,e.clientY-drag.y);});
 const end=()=>{if(!drag)return;drag=null;panel.classList.remove('dragging');const r=panel.getBoundingClientRect();prefs={x:Math.round(r.left),y:Math.round(r.top)};try{localStorage.setItem('pose-lab-panel-'+key,JSON.stringify(prefs));}catch{}};
 title.addEventListener('pointerup',end);title.addEventListener('pointercancel',end);
 title.addEventListener('dblclick',e=>{if(e.target.closest('button'))return;prefs={};try{localStorage.removeItem('pose-lab-panel-'+key);}catch{}panel.style.left=panel.style.top=panel.style.right=panel.style.bottom='';});
 window.addEventListener('resize',restore);
}
