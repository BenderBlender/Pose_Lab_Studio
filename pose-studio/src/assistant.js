import {creatureFromReply} from './ragdoll-builder.js';
import {floatingPanel} from './compact-panel.js';
import {planCommands} from './scene-commands.js';
import {inspectPose} from './assistant-pose-check.js';
import {captureAssistantViews} from './assistant-vision.js';
import {captureCamera} from './staging-data.js';
import {BLOCKS,blockType} from './blocks.js';
import {inspectSceneLayout,renderSceneLayout,inventoryRows,placeLayoutObject} from './scene-layout.js';
import {openLayoutEditor} from './scene-layout-editor.js';
import {imageForAssistant,isSceneLayoutRequest,wantsReferenceImage,MAX_ASSISTANT_REFERENCES,MAX_ASSISTANT_IMAGE_LENGTH} from './assistant-image.js';
import {getProvider,setProvider,PROVIDERS,assistantConnection} from './llm-provider.js';
import {requestText,composeRequest,copyText,pasteBox} from './manual-llm.js';

const referenceEncoding={maxSide:1600,type:'image/jpeg',maxLength:MAX_ASSISTANT_IMAGE_LENGTH};
const reviewedActions=new Set(['addActor','character','preset','joint','hand','transform','stage','block','sizeBlock','tintBlock','asset']);
const confirmLayout=/^(?:да[,.!]?\s*)?(?:собирай|применяй|утверждаю|подтверждаю)[.!]?$/iu;
function checkedActions(reply){
 if(!reply||!Array.isArray(reply.actions)||typeof reply.message!=='string')throw new Error('Нужен JSON с полями message и actions');
 return reply.actions;
}
export class AssistantPanel{
 constructor({project,placement,annotations,record,persist,changed,prepare,revision,switchWorkspace}){
  Object.assign(this,{project,placement,annotations,record,persist,changed,prepare,revision,switchWorkspace});this.panel=document.getElementById('assistant-panel');floatingPanel(this.panel,'assistant');
  this.input=document.getElementById('assistant-input');this.status=document.getElementById('assistant-status');
  this.log=document.getElementById('assistant-messages');
  this.chats=Object.fromEntries(['scene','ragdoll'].map(mode=>[mode,{
   mode,log:document.createElement('div'),draft:'',history:[],references:[],approval:null,pendingLayout:null,
   generate:false,status:'Codex · локальное подключение',notice:''
  }]));
  document.getElementById('open-assistant').onclick=()=>{if(this.panel.hidden)this.open();else this.panel.hidden=true;};
  document.getElementById('close-assistant').onclick=()=>this.panel.hidden=true;
  this.panel.addEventListener('keydown',event=>event.stopPropagation());
  this.panel.addEventListener('keyup',event=>event.stopPropagation());
  document.getElementById('assistant-form').onsubmit=e=>{e.preventDefault();void this.send();};
  this.input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void this.send();}};
  this.input.oninput=()=>{this.chat.draft=this.input.value;};
  const fileInput=this.panel.querySelector('#assistant-image'),attachment=this.panel.querySelector('#assistant-attachment');
  this.upload={
   choose:this.panel.querySelector('#assistant-attach'),attachment,count:this.panel.querySelector('#assistant-image-count'),
   status:this.panel.querySelector('#assistant-upload-status'),send:this.panel.querySelector('#assistant-send'),
   generate:this.panel.querySelector('#assistant-generate-image'),approval:this.panel.querySelector('#assistant-approval'),
   approve:this.panel.querySelector('#assistant-approve-image'),approvalNote:this.panel.querySelector('#assistant-approval-note'),
   discardLayout:this.panel.querySelector('#assistant-discard-layout')
  };
  this.upload.choose.onclick=()=>fileInput.click();
  this.upload.approve.onclick=()=>this.chat.pendingLayout?void this.applyPendingLayout():void this.send({approved:true});
  this.upload.discardLayout.onclick=()=>{this.clearReferences(this.chat);this.setStatus(this.chat,'План отклонён');};
  fileInput.onchange=()=>{const files=[...fileInput.files];fileInput.value='';if(files.length)void this.attachImages(files);};
  document.getElementById('assistant-input').onpaste=event=>{
   const files=[...(event.clipboardData?.files??[])].filter(file=>file.type.startsWith('image/'));
   if(files.length&&!this.controller){event.preventDefault();void this.attachImages(files);}
  };
  document.getElementById('cancel-assistant').onclick=()=>this.controller?.abort();document.getElementById('assistant-undo').onclick=()=>{
   const builder=window.poseStudio?.ragdollBuilder;
   if(builder&&!builder.panel.hidden)void builder.run('undo');else document.getElementById('undo').click();
  };
  for(const b of this.panel.querySelectorAll('[data-suggestion]'))b.onclick=()=>{this.setDraft(this.chat,b.dataset.suggestion);this.input.focus();};
  // Provider and task menus: which LLM answers, and whether it edits the scene or builds a ragdoll.
  const menu=document.createElement('div');menu.className='assistant-menu';menu.innerHTML=`<label>Модель<select id="assistant-provider" aria-label="Подключённая модель">${Object.entries(PROVIDERS).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><label>Задача<select id="assistant-mode" aria-label="Что делает помощник"><option value="scene">Сцена и позы</option><option value="ragdoll">Создать или изменить рагдолл</option></select></label>`;
  document.getElementById('assistant-status').before(menu);this.providerSelect=menu.querySelector('#assistant-provider');this.modeSelect=menu.querySelector('#assistant-mode');this.providerSelect.value=getProvider();
  this.providerSelect.onchange=()=>setProvider(this.providerSelect.value);
  window.addEventListener('pose-assistant-provider',()=>{this.providerSelect.value=getProvider();if(!this.panel.hidden)void this.checkConnection();});
  this.providerSelect.title='Codex использует вход в ChatGPT через codex login. Claude использует отдельный API-ключ.';
  this.modeSelect.onchange=()=>{this.switchWorkspace(this.modeSelect.value);this.input.focus();};
  this.upload.generate.onchange=()=>{this.chat.generate=this.upload.generate.checked;};
  this.setWorkspace('scene');
  this.add('assistant','Опиши постановку или прикрепи изображения, чтобы собрать блочную сцену и расставить персонажей. Для правки в текущей сцене можно нарисовать стрелку и написать «перенеси по стрелке».');
  this.add('assistant','Опиши существо или приложи референсы. Результат появится в черновике конструктора.',null,[],this.chats.ragdoll);
 }
 setWorkspace(mode){
  if(this.chat?.mode===mode)return;
  if(this.chat)this.chat.draft=this.input.value;
  this.chat=this.chats[mode];this.modeSelect.value=mode;
  const ragdoll=mode==='ragdoll',title=ragdoll?'Помощник конструктора':'Помощник сцены';
  this.panel.querySelector('.floating-title strong').textContent=title;this.panel.setAttribute('aria-label',title);
  document.getElementById('open-assistant').title=title;
  this.panel.querySelector('label[for=assistant-input]').textContent=ragdoll?'Что изменить в существе?':'Что изменить в сцене?';
  this.input.value=this.chat.draft;
  this.log.replaceChildren(this.chat.log);this.log.scrollTop=this.log.scrollHeight;
  this.refreshReferences();
 }
 setDraft(chat,text){chat.draft=text;if(this.chat===chat)this.input.value=text;}
 setStatus(chat,text){chat.status=text;if(this.chat===chat)this.status.textContent=text;}
 setNotice(chat,text){chat.notice=text;if(this.chat===chat)this.upload.status.textContent=text;}
 open(){
  this.panel.hidden=false;
  document.getElementById('assistant-input').focus();
  void this.checkConnection();
 }
 refreshReferences(){
  const chat=this.chat,{references,approval:illustration,pendingLayout}=chat;
  const {choose,attachment,count,send,generate,approval,approve,approvalNote,discardLayout}=this.upload;
  const busy=!!this.controller||!!this.loadingReferences;
  const ragdoll=chat.mode==='ragdoll',awaitingLayout=!!pendingLayout;
  const awaitingImage=!!illustration,awaiting=awaitingLayout||awaitingImage;
  this.status.textContent=this.inFlight&&this.inFlight!==chat?
   (ragdoll?'Выполняется запрос помощника сцены':'Выполняется запрос в конструкторе'):chat.status;
  this.upload.status.textContent=chat.notice;generate.checked=chat.generate;
  approval.hidden=!awaiting;
  this.panel.querySelector('.chat-suggestions').hidden=ragdoll||awaiting;
  approve.textContent=awaitingLayout?'Утвердить план':ragdoll?'Утвердить и собрать рагдолл':'Утвердить и составить план';
  approvalNote.textContent=awaitingLayout?
   'Открой план, чтобы двигать и поворачивать предметы. Для правки через помощника опиши изменения или добавь референсы.':
   'Проверь иллюстрацию в чате. Можно описать правки для 2D или приложить дополнительные референсы.';
  discardLayout.hidden=!awaitingLayout;
  approve.disabled=discardLayout.disabled=busy;
  this.modeSelect.disabled=this.providerSelect.disabled=busy;
  generate.parentElement.hidden=awaiting;
  send.textContent=awaitingLayout?(pendingLayout.refresh?'Пересчитать план':'Доработать план'):awaitingImage?'Доработать 2D':'Отправить ↑';
  send.classList.toggle('accent',!awaiting);
  this.input.placeholder=awaitingLayout?'Что переставить или добавить?':awaitingImage?'Что исправить на иллюстрации?':ragdoll?
   'Опиши существо или изменения черновика…':'Подними левую руку и поверни персонажа ко мне…';
  attachment.hidden=!references.length;
  count.textContent=`${references.length} / ${MAX_ASSISTANT_REFERENCES}`;
  choose.disabled=busy||references.length>=MAX_ASSISTANT_REFERENCES;
  send.disabled=generate.disabled=busy;
  attachment.replaceChildren(...references.map(({image,name},index)=>{
   const card=document.createElement('li');card.className='assistant-reference-card';
   const thumb=document.createElement('img');thumb.src=image;thumb.alt='';
   const caption=document.createElement('span');caption.textContent=`${index+1}. ${name}`;caption.title=name;
   const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.disabled=busy;
   remove.setAttribute('aria-label',`Удалить изображение ${index+1}: ${name}`);
   remove.onclick=()=>{
    const [removed]=references.splice(index,1);
    if(removed===chat.approval?.reference){
     if(!chat.draft.trim())this.setDraft(chat,chat.approval.description);
     chat.approval=null;
    }
    this.setNotice(chat,'');
    this.refreshReferences();
    const next=attachment.children[Math.min(index,references.length-1)]?.querySelector('button');
    (next??choose).focus();
   };
   card.append(thumb,caption,remove);return card;
  }));
 }
 async attachImages(files){
  if(this.controller||this.loadingReferences)return;
  const chat=this.chat;
  this.loadingReferences=true;this.setNotice(chat,'Открываю изображения…');this.refreshReferences();
  const notes=[];
  try{
   for(const file of files){
    if(chat.references.length>=MAX_ASSISTANT_REFERENCES){
     notes.push(`Можно приложить до ${MAX_ASSISTANT_REFERENCES} изображений.`);break;
    }
    try{
     const image=await imageForAssistant(file,referenceEncoding);
     chat.references.push({image,name:file.name||'Иллюстрация'});
    }catch(error){if(!notes.length)notes.push(`${file.name||'Изображение'}: ${error.message}`);}
   }
  }finally{
   this.loadingReferences=false;this.setNotice(chat,notes.join(' '));this.refreshReferences();
  }
 }
 clearReferences(chat){
  chat.references=[];chat.approval=null;chat.pendingLayout=null;this.setNotice(chat,'');this.refreshReferences();
 }
 async generateReference(description,references,provider,status,signal,purpose){
  const response=await fetch('/api/assistant/image',{method:'POST',
   headers:{'Content-Type':'application/json','X-Pose-Token':status.token},
   body:JSON.stringify({description,references:references.map(item=>item.image),provider,purpose}),signal});
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'Codex не создал иллюстрацию.');
  if(typeof result.image!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,/.test(result.image))throw Error('Codex не вернул иллюстрацию.');
  const blob=await (await fetch(result.image,{signal})).blob();
  const image=await imageForAssistant(blob,{...referenceEncoding,maxBytes:20*1024*1024});
  signal.throwIfAborted();
  return {image,name:'Иллюстрация Codex',generatedFor:description,saved:result.saved};
 }
 ragdollTarget(){
  const builder=window.poseStudio?.ragdollBuilder,active=this.project.actors.get(this.project.activeId);
  const draft=builder?.spec,fromDraft=builder&&!builder.panel.hidden;
  const current=fromDraft?draft:active?.config.ragdoll??draft??null;
  return {builder,active,draft,current};
 }
 applyRagdollReply(reply,{builder,draft,current}){
  if(builder&&(builder.spec!==draft||builder.preview))throw Error('Черновик изменился или открыт тест рагдолла. Вернись к сборке и повтори запрос.');
  const spec=creatureFromReply(reply,current);
  if(builder){
   builder.proportions={};
   if(!builder.commit(spec))throw Error('Не удалось применить результат к черновику.');
   builder.framed=false;builder.rebuild();
  }
  return spec;
 }
 async sendRagdoll(message,status,controller,chat,target,setPhase,setPending,provider,references){
  const {builder,active,current}=target;
  this.add('user',message,null,references,chat);this.setDraft(chat,'');
  const pending=this.add('assistant',status.provider+' собирает рагдолл…',null,[],chat);
  setPending(pending);setPhase(status.provider+' собирает рагдолл');
  const response=await fetch('/api/assistant/ragdoll',{method:'POST',headers:{'Content-Type':'application/json','X-Pose-Token':status.token},body:JSON.stringify({description:message,references:references.map(item=>item.image),current,provider}),signal:controller.signal});
  const reply=await response.json();if(!response.ok)throw Error(reply.error||'Не удалось получить ответ');
  controller.signal.throwIfAborted();
  const spec=this.applyRagdollReply(reply,target);
  const item=this.add('assistant',(reply.message||'Готово')+` · «${spec.name}», ${spec.nodes.filter(n=>n.body).length} звеньев. Результат сохранён в черновике конструктора.`,null,[],chat);
  const actions=document.createElement('div');actions.className='chat-actions';const add=document.createElement('button');add.type='button';add.textContent='Добавить в сцену';add.onclick=()=>{builder?.run('add-actor');add.disabled=true;};actions.append(add);
  if(active?.config.ragdoll){const replace=document.createElement('button');replace.type='button';replace.textContent=`Заменить «${active.name}»`;replace.onclick=()=>{builder?.run('apply');replace.disabled=true;};actions.append(replace);}
  item.append(actions);
  this.setStatus(chat,status.provider+' · готов');
 }
 sceneRequest(){
  const base=this.project.export(),scene=structuredClone(base),selection=[...this.placement.selection];
  delete scene.workspace;
  const context={scene,propTargets:this.project.propTargets(),selection,annotations:this.annotations.context(),rig:this.project.rig.schema,
   blockTypes:Object.fromEntries(Object.entries(BLOCKS).map(([id,block])=>[id,{name:block.name,size:block.size}])),
   assets:[...(this.project.assetLibrary?.items.values()??[])].filter(asset=>asset.pack==='user'&&blockType(asset.id,asset)).slice(0,96)
    .map(({id,name,block,defaultSize,color})=>({id,name,block,size:defaultSize,color}))};
  for(const actor of scene.actors){
   const {name,frames}=actor.motion;
   actor.motion={name,duration:frames.at(-1).time,frameCount:frames.length};
   for(const edge of actor.poseGraph?.edges??[])if(edge.result)edge.result={ready:true};
  }
  return {base,context,revision:this.revision(),active:scene.activeActor};
 }
 isCurrent(request){
  // Rendering, camera damping and Rapier settle between request and reply.
  // Only authoring commands and a different active actor invalidate the request.
  return this.revision()===request.revision&&this.project.activeId===request.active;
 }
 ensureCurrent(request){
  if(!this.isCurrent(request))
   throw new Error('Сцена была отредактирована после отправки запроса. Повтори просьбу для текущей сцены.');
 }
 async applyScenePlan(plan,request,signal){
  this.ensureCurrent(request);
  signal?.throwIfAborted();
  let saved='';
  if(plan.blocks.length){
   const assets=await this.project.assetLibrary.saveBlocks(plan.blocks,{signal});
   this.ensureCurrent(request);
   signal?.throwIfAborted();
   const ids=new Map(plan.blocks.map(({id},i)=>[id,assets[i].id]));
   for(const item of plan.scene.props.items)if(ids.has(item.id))item.assetId=ids.get(item.id);
   saved='\nОтдельные предметы сохранены в «Ассеты» → «Мои ассеты»: '+[...new Set(assets.map(asset=>asset.name))].join(', ')+'.';
  }
  plan.scene.camera=captureCamera(this.project);
  this.record();
  this.project.restore(plan.scene);
  if(plan.cameraView)this.project.view.setView(plan.cameraView);
  this.placement.selection=new Set(plan.selection);
  this.annotations.clear();this.changed();this.persist();
  return saved;
 }
 makeLayoutPreview(plan,request,inventory,geometry,{force=false}={}){
  const layout=inspectSceneLayout(this.project,request.base,plan,inventory,{force});
  if(!layout)return null;
  geometry??=inspectPose(this.project,request.base,plan.scene);
  for(const hit of geometry.overlaps){
   const actor=plan.scene.actors.find(entry=>entry.id===hit.actor)?.name??hit.actor;
   const other=layout.objects.find(item=>item.id===hit.other)?.name??
    plan.scene.actors.find(entry=>entry.id===hit.other)?.name??(hit.other==='floor'?'пол':hit.other);
   layout.issues.push({type:'actor-overlap',ids:[hit.other],message:`${actor}: пересечение с «${other}» на ${Math.round(hit.depth*100)} см.`});
  }
  return {layout,image:renderSceneLayout(layout),geometry};
 }
 showLayout(result,request,message,references,chat){
  const {preview,plan,actions,inventory}=result,{layout,image}=preview;
  const pending=chat.pendingLayout={plan,request,message,actions,inventory,layout,files:references,
   references:references.map(item=>item.image),adjustments:new Map()};
  chat.approval=null;
  this.refreshReferences();
  const item=this.add('assistant',result.text,null,[],chat);
  const map=document.createElement('button');map.type='button';map.className='assistant-layout-map';map.setAttribute('aria-label','Открыть план расстановки');
  const img=document.createElement('img');img.width=920;img.height=620;img.src=image;
  img.alt='План расстановки сверху. Номера подписаны в списке предметов.';
  const caption=document.createElement('span');caption.textContent='Открыть план расстановки';map.append(img,caption);
  const issues=document.createElement('ul');issues.className='assistant-layout-issues';
  pending.drawPreview=({layout,image})=>{
   pending.layout=layout;img.src=image;
   issues.replaceChildren(...layout.issues.map(issue=>{
    const li=document.createElement('li');li.textContent=issue.message;return li;
   }));
  };
  map.onclick=()=>openLayoutEditor(pending.layout,pending.files,{
   onClose:()=>map.focus(),
   edit:chat.pendingLayout===pending&&!this.controller?(object,position,yaw)=>{
    if(!placeLayoutObject(pending.plan,object,position,yaw))return;
    const item=pending.plan.scene.props.items.find(entry=>entry.id===object.id);
    pending.adjustments.set(object.id,{object:object.id,position:item.position,yaw:Math.round(yaw*1800/Math.PI)/10});
    const updated=this.makeLayoutPreview(pending.plan,pending.request,pending.inventory,null,{force:true});
    if(updated){pending.drawPreview(updated);return updated.layout;}
   }:null
  });
  item.append(map);
  item.append(issues);pending.drawPreview(preview);
  const details=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('ul');
  const skipped=layout.inventory.filter(entry=>entry.number===null).length;
  details.className='assistant-layout-inventory';details.open=skipped>0;
  summary.textContent=`Предметы на плане · ${layout.inventory.length}`+(skipped?` · пропущено ${skipped}`:'');
  list.className='assistant-layout-items';
  for(const {name,number,template,detail} of layout.inventory){
   const li=document.createElement('li');
   if(number===null)li.setAttribute('data-missing','');
   li.textContent=[number===null?`Пропущено · ${name}`:`${number}. ${name}`,template&&template!==name?template:null,detail].filter(Boolean).join(' · ');
   list.append(li);
  }
  details.append(summary,list);item.append(details);
  requestAnimationFrame(()=>{
   if(this.chat!==chat||chat.pendingLayout?.plan!==plan||this.panel.hidden)return;
   this.log.scrollTop+=map.getBoundingClientRect().top-this.log.getBoundingClientRect().top-50;
  });
 }
 async applyPendingLayout(){
  const chat=this.chat,{pendingLayout:pending}=chat,cancel=document.getElementById('cancel-assistant');
  if(!pending||this.controller||this.loadingReferences)return;
  this.controller=new AbortController();this.inFlight=chat;this.refreshReferences();
  this.setStatus(chat,'Применяю утверждённый план');cancel.hidden=false;
  try{
   if(!this.isCurrent(pending.request)){
    const {base}=pending.request,current=this.project.export();
    const editsOtherThanProps=Object.keys(base).some(key=>
     key!=='props'&&JSON.stringify(base[key])!==JSON.stringify(pending.plan.scene[key]));
    if(editsOtherThanProps||JSON.stringify(base.props)!==JSON.stringify(current.props)){
     pending.refresh=true;
     throw Error('Сцена изменилась. План и референсы сохранены. Нажми «Пересчитать план», чтобы сверить расстановку с текущей сценой.');
    }
    pending.plan.scene={...current,props:pending.plan.scene.props};
    pending.request={...pending.request,base:current,revision:this.revision(),active:current.activeActor};
    this.project.validate(pending.plan.scene);
   }
   const preview=this.makeLayoutPreview(pending.plan,pending.request,pending.inventory,null,{force:true});
   pending.drawPreview(preview);
   if(preview.geometry.overlapCount)throw Error('На плане есть пересечения с персонажами. Открой план и передвинь отмеченные предметы или попроси помощника поправить расстановку.');
   const saved=await this.applyScenePlan(pending.plan,pending.request,this.controller.signal);
   this.clearReferences(chat);this.setStatus(chat,'План применён');
   this.add('assistant','План применён. Изменения можно отменить.'+saved,null,[],chat);
  }catch(error){this.setStatus(chat,'План ожидает применения');this.add('assistant',error.name==='AbortError'?'Применение отменено.':error.message,null,[],chat);}
  finally{this.controller=null;this.inFlight=null;cancel.hidden=true;this.refreshReferences();}
 }
 async reviewScene(reply,request,ask,setPhase,originalImage,signal){
  let actions=checkedActions(reply),inventory=reply.inventory;
  if(!actions.length)return {text:reply.message,applied:false};
  let reviewRequired=actions.some(action=>reviewedActions.has(action?.type));
  for(let attempt=0;attempt<2;attempt++){
   let plan,commandError;
   try{plan=planCommands(this.project,actions,request.context.selection,request.base);}
   catch(error){commandError=error.message;reviewRequired=true;}
   if(plan&&!reviewRequired){
    const saved=await this.applyScenePlan(plan,request,signal);
    return {text:reply.message+'\nИзменения применены. Можно отменить.'+saved,applied:true};
   }
   // One initial plan and, if needed, one replacement with a separate review.
   const canRevise=attempt===0;
   setPhase(canRevise?'Проверяю результат с трёх ракурсов':'Перепроверяю исправления');
   const geometry=plan?inspectPose(this.project,request.base,plan.scene):null;
   const preview=plan?this.makeLayoutPreview(plan,request,inventory,geometry):null;
   const layout=preview?.layout;
   const review={actions,canRevise,error:commandError??null,geometry,
    ...(layout?{layout:{objects:layout.objects.map(({id,number,name,template,role,size,position,yaw})=>({id,number,name,template,role,size,position,yaw})),issues:layout.issues,inventory:layout.inventory}}:{}),
    candidate:plan?{
    actors:plan.scene.actors.map(({id,name,pose})=>({id,name,pose})),props:plan.scene.props,createdBlocks:plan.blocks
   }:null};
   const image=plan?await captureAssistantViews(this.project,plan.scene,null,preview?.image):originalImage;
   let result;
   try{result=await ask(image,review);}
   catch(error){
    if(!preview||signal.aborted)throw error;
    return {text:`Проверка помощником прервалась. План доступен для ручной правки.\n${error.message}`,
     applied:false,preview,plan,actions,inventory};
   }
   if(result.decision==='approve'&&plan&&geometry.overlapCount===0){
    if(preview){
     if(Array.isArray(result.inventory)&&result.inventory.length){inventory=result.inventory;layout.inventory=inventoryRows(layout.objects,inventory);}
     return {text:result.message+'\nПроверь расположение и список предметов перед сборкой.',applied:false,preview,plan,actions,inventory};
    }
    if(plan.blocks.length)setPhase('Сохраняю отдельные ассеты');
    const saved=await this.applyScenePlan(plan,request,signal);
    return {text:result.message+'\nРезультат проверен с трёх ракурсов и применён. Можно отменить.'+saved,applied:true};
   }
   if(canRevise&&result.decision==='revise'){
    actions=checkedActions(result);inventory=result.inventory??inventory;
    if(actions.length)continue;
   }
   if(preview){
    return {text:result.message+'\nПлан можно поправить вручную перед утверждением.',applied:false,preview,plan,actions,inventory};
   }
   const overlap=geometry?.overlaps[0];
   const detail=overlap?`Пересечение ${overlap.actor} (${overlap.part}) и ${overlap.other} (${overlap.otherPart??'пол'}), ${Math.round(overlap.depth*100)} см.`:commandError;
   return {text:[result.decision==='blocked'?result.message:null,detail,'Не удалось подтвердить результат. Сцена сохранена в исходном состоянии.'].filter(Boolean).join('\n'),applied:false};
  }
 }
 // Manual path: compose the same request, copy it, accept the pasted answer.
 async sendManual(message,chat,target,references,previousLayout,sceneRequest){
  const ragdoll=chat.mode==='ragdoll';
  const prompt=await requestText(ragdoll?'ragdoll':'scene');let payload,sceneImage;
  const files=references.map(({image},index)=>[image,`reference-${index+1}.jpg`,`Скачать референс ${index+1}`]);
  if(ragdoll)payload={description:message,current:target.current};
  else{
   if(files.length)sceneImage=await captureAssistantViews(this.project,sceneRequest.base,await this.annotations.capture());
   payload={message,context:sceneRequest.context,history:chat.history.slice(-12)};
   if(previousLayout)payload.context.previousLayout=previousLayout;
   if(references.some(item=>item.generatedFor))payload.context.generatedReference=true;
  }
  if(files.length)payload.references=files.map(([,file])=>file+' · uploaded reference image');
  if(sceneImage){payload.image='scene.jpg · current scene views';files.unshift([sceneImage,'scene.jpg','Скачать ракурсы сцены']);}
  const request=composeRequest(prompt,payload),copied=await copyText(request);this.add('user',message,sceneImage,references,chat);this.setDraft(chat,'');
  const instructions=copied?'Запрос скопирован. Вставь его в чат и верни ответ сюда.':'Скопируй запрос из поля ниже и верни ответ из чата сюда.';
  const item=this.add('assistant',instructions+(files.length?' Приложи к запросу файлы ниже.':''),null,[],chat);
  if(files.length){
   const links=document.createElement('div');links.className='chat-attachments';
   for(const [url,file,label] of files){
    const link=document.createElement('a');link.href=url;link.download=file;link.textContent=label;links.append(link);
   }
   item.append(links);
  }
  const box=pasteBox(item,{hint:ragdoll?'Ответ — JSON с полями message, name, nodes.':'Ответ — JSON с полями message и actions.',onApply:async reply=>{
   if(ragdoll){const spec=this.applyRagdollReply(reply,target);this.add('assistant',(reply.message||'Готово')+` · «${spec.name}» открыт в конструкторе: «Добавить в сцену» или «Заменить выбранного».`,null,[],chat);return;}
   const actions=checkedActions(reply);
   let saved='';
   if(actions.length){
    const plan=planCommands(this.project,actions,sceneRequest.context.selection,sceneRequest.base);
    const preview=this.makeLayoutPreview(plan,sceneRequest,reply.inventory);
    if(preview){
     chat.references=references;
     this.showLayout({preview,plan,actions,inventory:reply.inventory,text:reply.message},sceneRequest,message,references,chat);
     return 'План готов к утверждению.';
    }
    if(actions.some(action=>reviewedActions.has(action.type))&&inspectPose(this.project,sceneRequest.base,plan.scene).overlapCount)
     throw new Error('В предложенной позе есть пересечения. Попроси модель исправить положение персонажей.');
    saved=await this.applyScenePlan(plan,sceneRequest);
   }
   this.add('assistant',reply.message+(actions.length?'\nИзменения применены. Можно отменить.':'')+saved,null,[],chat);
   chat.history.push({role:'user',content:message},{role:'assistant',content:reply.message});chat.history=chat.history.slice(-12);}});
  if(!copied){const source=document.createElement('textarea');source.rows=6;source.readOnly=true;source.value=request;box.box.prepend(source);}
  box.copyButton.onclick=async()=>{box.status.textContent=(await copyText(request))?'Скопировано.':'Не удалось скопировать.';};
 }
 add(role,text,image,references=[],chat=this.chat){
  const item=document.createElement('div');item.className=`chat-message ${role}`;
  const label=document.createElement('small');label.textContent=role==='user'?'Ты':'Помощник';
  const p=document.createElement('p');p.textContent=text;item.append(label,p);
  if(references.length){
   const gallery=document.createElement('div');
   if(references.length>1)gallery.className='chat-reference-gallery';
   for(const [index,reference] of references.entries()){
    const cell=document.createElement('div');
    const caption=document.createElement('small');caption.className='chat-image-label';caption.title=reference.name;
    caption.textContent=references.length>1?`${index+1}. ${reference.name}`:reference.name;
    const img=document.createElement('img');img.className='chat-reference';img.src=reference.image;img.alt=`Референс ${index+1}`;
    cell.append(caption,img);
    if(role==='assistant'&&reference.generatedFor){
     const link=document.createElement('a');link.className='chat-attachments';link.href=reference.saved?.url??reference.image;
     link.download=reference.saved?.name??'pose-lab-reference.jpg';link.textContent='Скачать иллюстрацию';cell.append(link);
    }
    gallery.append(cell);
   }
   item.append(gallery);
  }
  if(image){const img=document.createElement('img');img.src=image;img.alt='Ракурсы сцены и разметка';item.append(img);}
  chat.log.append(item);if(this.chat===chat&&!this.panel.hidden)item.scrollIntoView({block:'nearest'});return item;
 }
 async checkConnection(){
  if(this.controller)return;
  const chat=this.chat,provider=getProvider();
  if(provider==='manual'){this.setStatus(chat,'Вручную: скопируй запрос, приложи картинки в чате и вставь ответ сюда.');return;}
  this.setStatus(chat,'Проверяю подключение…');
  try{const status=await assistantConnection(provider);if(!this.controller&&getProvider()===provider)this.setStatus(chat,status.message??status.provider+' · готов');}
  catch(error){if(!this.controller&&getProvider()===provider)this.setStatus(chat,error.message);}
 }
 async send({approved=false}={}){
  const chat=this.chat,draft=this.input.value.trim(),references=[...chat.references];
  const {mode,approval,pendingLayout:layoutDraft}=chat,ragdoll=mode==='ragdoll';
  if((!draft&&!references.length&&!layoutDraft)||this.controller||this.loadingReferences)return;
  if(ragdoll&&!approved&&isSceneLayoutRequest(draft)){
   const hint=this.add('assistant','Интерьер собирается в помощнике сцены. Там мебель появится на плане отдельными предметами.');
   const actions=document.createElement('div');actions.className='chat-actions';
   const move=document.createElement('button');move.type='button';move.textContent='Открыть помощник сцены';
   move.onclick=()=>{
    this.switchWorkspace('scene');
    const scene=this.chat;
    if(!scene.draft.trim())this.setDraft(scene,draft);
    if(!scene.references.length&&!scene.approval&&!scene.pendingLayout){
     scene.references=references.filter(reference=>!reference.generatedFor);
     this.refreshReferences();
    }
    this.open();
   };
   actions.append(move);hint.append(actions);
   return;
  }
  const referenceChanged=layoutDraft&&(layoutDraft.references.length!==references.length||references.some(({image},i)=>image!==layoutDraft.references[i]));
  if(layoutDraft&&!referenceChanged&&!layoutDraft.refresh&&confirmLayout.test(draft)){
   this.setDraft(chat,'');await this.applyPendingLayout();return;
  }
  if(layoutDraft&&!draft&&!referenceChanged&&!layoutDraft.refresh){
   this.setNotice(chat,'Открой план для ручной правки или опиши изменения в чате.');
   this.input.focus();return;
  }
  const previousLayout=layoutDraft?{actions:layoutDraft.actions,inventory:layoutDraft.inventory,
   adjustments:[...layoutDraft.adjustments.values()],sceneChanged:!this.isCurrent(layoutDraft.request)}:null;
  if(approved&&!approval)return;
  if(approval&&!approved&&!draft&&references.length<2){
   this.setNotice(chat,'Опиши, что изменить в 2D, или добавь референсы.');
   this.input.focus();return;
  }
  const brief=approval?.description||layoutDraft?.message||draft||(ragdoll?'Собери блочный рагдолл по приложенным референсам.':'Собери по приложенным референсам блочную сцену с отдельными ассетами и расставь персонажей.');
  const continuation=approved?(ragdoll?'Иллюстрация утверждена. Собери блочный рагдолл.':'Иллюстрация утверждена. Собери блочную сцену.'):'';
  const message=[brief,(approval||layoutDraft)&&draft?`Уточнение: ${draft}`:referenceChanged?'Пересмотри план с учётом обновлённых референсов.':null,
   layoutDraft?.refresh?'Пересчитай расстановку для текущей сцены, сохраняя её ручные изменения.':null,continuation].filter(Boolean).join('\n');
  if(message.length>4000){this.setNotice(chat,'Сократи уточнение: вместе с описанием должно быть до 4000 символов.');return;}
  const generate=!approved&&!layoutDraft&&(!!approval||chat.generate||wantsReferenceImage(draft));
  const target=ragdoll&&!generate?this.ragdollTarget():null;
  this.controller=new AbortController();this.inFlight=chat;
  const controller=this.controller,provider=getProvider();
  this.refreshReferences();
  const started=Date.now();let phase='Проверяю подключение',timedOut=false,pending;
  const progress=()=>{const seconds=Math.floor((Date.now()-started)/1000);this.setStatus(chat,`${phase} · ${seconds} с`);if(pending)pending.querySelector('p').textContent=`${phase}… ${seconds} с`;};
  document.getElementById('cancel-assistant').hidden=false;
  progress();const ticker=setInterval(progress,1000),deadline=setTimeout(()=>{timedOut=true;controller.abort();},generate?920000:ragdoll?150000:380000);
  try{
  const setPhase=value=>{phase=value;progress();};
  let request;
  if(!ragdoll&&!generate){
   this.prepare();
   request=this.sceneRequest();
   if(provider!=='manual')this.annotations.setMode(null);
  }
  let status;
  if(provider!=='manual'||generate){
   status=await assistantConnection(provider==='manual'?'codex':provider,controller.signal);
   if(status.ready===false)throw Error(status.message);
   if(status.busy)throw Error('Уже выполняется запрос. Дождись ответа или отмени его.');
  }
  if(generate){
   this.add('user',draft||brief,null,references,chat);
   pending=this.add('assistant','Генерирую иллюстрацию через Codex…',null,[],chat);pending.setAttribute('aria-live','polite');
   setPhase('Генерирую иллюстрацию через Codex');
   const reference=await this.generateReference(message,references,provider,status,controller.signal,mode);
   chat.references=[reference];
   chat.approval={description:message,reference};
   chat.generate=false;this.setNotice(chat,'');this.setDraft(chat,'');
   pending.remove();pending=null;this.refreshReferences();
   this.add('assistant',reference.saved?'Иллюстрация готова и сохранена. Проверь её перед сборкой.':'Иллюстрация готова. Проверь её перед сборкой.',null,chat.references,chat);
   this.setStatus(chat,'Жду утверждения иллюстрации');
   return;
  }
  if(provider==='manual'){await this.sendManual(message,chat,target,references,previousLayout,request);if(!layoutDraft)this.clearReferences(chat);return;}
  if(ragdoll){await this.sendRagdoll(message,status,controller,chat,target,setPhase,item=>{pending=item;},provider,references);this.clearReferences(chat);return;}
  setPhase('Снимаю сцену с трёх ракурсов');
  const {context}=request;
  if(references.some(item=>item.generatedFor))context.generatedReference=true;
  if(previousLayout)context.previousLayout=previousLayout;
  const annotated=await this.annotations.capture();
  const image=await captureAssistantViews(this.project,request.base,annotated);
  this.add('user',approved?continuation:message,image,approved?[]:references,chat);this.setDraft(chat,'');
  pending??=this.add('assistant',status.provider+' рассматривает сцену…',null,[],chat);pending.setAttribute('aria-live','polite');
  setPhase(status.provider+' рассматривает сцену');
  const ask=async (image,review)=>{
   const response=await fetch('/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','X-Pose-Token':status.token},
    body:JSON.stringify({message,context,image,references:references.map(item=>item.image),history:chat.history.slice(-12),provider,review}),signal:controller.signal});
   const reply=await response.json();
   if(!response.ok)throw Error(reply.error||'Не удалось получить ответ');
   controller.signal.throwIfAborted();
   return reply;
  };
  const reply=await ask(image);
  const result=await this.reviewScene(reply,request,ask,setPhase,image,controller.signal);
  if(result.preview){
   pending.remove();pending=null;this.showLayout(result,request,message,references,chat);
  }else this.add('assistant',result.text,null,[],chat);
  if(result.applied)this.clearReferences(chat);
  chat.history.push({role:'user',content:message},{role:'assistant',content:result.text});chat.history=chat.history.slice(-12);
  this.setStatus(chat,result.preview?'Жду утверждения плана':status.provider+' · готов');
  }catch(error){if(!chat.draft.trim())this.setDraft(chat,draft);this.add('assistant',timedOut?'Время ожидания истекло. Проверь подключение и повтори запрос.':error.name==='AbortError'?'Запрос отменён.':error.name==='TimeoutError'?'Сервер студии не ответил на проверку подключения. Перезапусти START_STUDIO.cmd.':error.message,null,[],chat);this.setStatus(chat,'Запрос не выполнен · просьба сохранена');}
  finally{clearInterval(ticker);clearTimeout(deadline);pending?.remove();this.controller=null;this.inFlight=null;this.refreshReferences();document.getElementById('cancel-assistant').hidden=true;}
 }
}
