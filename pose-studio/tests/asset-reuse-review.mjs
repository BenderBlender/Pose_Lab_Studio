import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {startServer} from '../desktop/server.mjs';

const temp=path.resolve(tmpdir()),folder=await mkdtemp(path.join(temp,'pose-lab-block-assets-'));
process.env.POSE_LAB_USER_DIR=folder;
const {assetPlugin,saveGeneratedReference}=await import('../asset-server.js');
const root=fileURLToPath(new URL('../dist',import.meta.url));
const server=await startServer({root,ports:[0],plugins:[assetPlugin()]});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
try{
 const page=await browser.newPage({viewport:{width:2560,height:1440},acceptDownloads:true});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(server.origin);
 await page.waitForFunction(()=>!!window.poseStudio);
 const blocks=[
  ['floor','Дощатый пол',[0,-.18,0],[4,.18,3.6]],
  ['wall','Задняя стена',[0,0,-1.8],[4,2.25,.14]],
  ['sofa','Прямой диван',[0,0,-1.24],[1.95,.85,.8]],
  ['table','Журнальный стол',[0,0,-.45],[.9,.4,.38]],
  ['chair','Деревянный стул',[-1.25,0,-.35],[.46,.9,.48]],
  ['chair','Деревянный стул',[1.25,0,-.35],[.46,.9,.48]]
 ];
 const actions=blocks.flatMap(([value,target,vector,size])=>[
  {type:'block',target,value,vector,amount:0},
  {type:'sizeBlock',target:'selected',value:'',vector:size,amount:0}
 ]);
 actions.push(
  {type:'transform',target:'actor-1',vector:[-.65,0,.75],amount:22},
  {type:'addActor',value:'adult'},
  {type:'transform',target:'actor-2',vector:[0,0,.75],amount:-22}
 );
 await page.route('**/api/assistant/status?*',route=>route.fulfill({json:{ready:true,provider:'Codex',token:'test'}}));
 let review,initial;
 await page.route('**/api/assistant',route=>{
  const data=route.request().postDataJSON();
  if(data.review){
   review=data;
   return route.fulfill({json:{decision:'approve',message:'Гостиная собрана.',actions:[]}});
  }
  initial=data;
  return route.fulfill({json:{message:'Собираю гостиную',actions}});
 });
 await page.click('#open-assistant');
 const pictures=await page.evaluate(()=>{
  const image=document.createElement('canvas');image.width=800;image.height=450;
  const ctx=image.getContext('2d');ctx.fillStyle='#eadcc5';ctx.fillRect(0,0,800,450);
  ctx.fillStyle='#a4775a';ctx.fillRect(65,40,680,250);ctx.fillRect(290,230,240,80);
  ctx.fillStyle='#526960';ctx.fillRect(115,185,76,140);ctx.fillRect(630,185,76,140);
  for(const [x,color]of [[255,'#3487a2'],[565,'#c66b52']]){
   ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,312,18,0,Math.PI*2);ctx.fill();ctx.fillRect(x-14,337,28,65);
  }
  return Array.from({length:9},(_,i)=>{
   ctx.fillStyle=`hsl(${i*37} 70% 50%)`;ctx.fillRect(14,8,35,22);
   return image.toDataURL('image/png').split(',')[1];
  });
 });
 const filesForUpload=pictures.map((content,i)=>({name:`Ракурс гостиной ${i+1}.png`,mimeType:'image/png',buffer:Buffer.from(content,'base64')}));
 const picker=page.locator('#assistant-image'),attachment=page.locator('#assistant-attachment');
 await picker.setInputFiles(filesForUpload);
 await page.waitForFunction(()=>document.querySelector('#assistant-image-count').textContent==='8 / 8');
 assert.match(await attachment.innerText(),/Ракурс гостиной 1/);
 assert.match(await page.locator('#assistant-upload-status').textContent(),/до 8/);
 assert.ok(await page.locator('#assistant-attach').isDisabled());
 await page.getByRole('button',{name:/Удалить изображение 2:/}).click();
 assert.equal(await page.locator('#assistant-image-count').textContent(),'7 / 8');
 assert.doesNotMatch(await attachment.innerText(),/Ракурс гостиной 2/);
 await picker.setInputFiles(filesForUpload[8]);
 await page.waitForFunction(()=>document.querySelector('#assistant-image-count').textContent==='8 / 8');
 const previews=await attachment.locator('img').evaluateAll(items=>items.map(item=>item.src));
 assert.equal(new Set(previews).size,8);
 await page.locator('#assistant-input').press('Enter');
 await page.waitForFunction(()=>!document.querySelector('#assistant-send').disabled);
 assert.match(initial.message,/по приложенным референсам/);
 assert.ok(initial.context.blockTypes.sofa);
 assert.deepEqual(initial.references,previews);
 assert.notEqual(initial.references[0],initial.image);
 assert.deepEqual(review.references,initial.references);
 assert.equal(review.review.candidate.actors.length,2);
 assert.equal(review.review.candidate.props.items.length,6);
 const approve=page.locator('#assistant-approve-image');
 await approve.waitFor({state:'visible'});
 assert.match(await approve.innerText(),/Утвердить план/);
 assert.equal((await readdir(folder)).filter(file=>file.endsWith('.pose-block.json')).length,0);
 assert.equal(await page.evaluate(()=>poseStudio.project.objects.length),0);
 const beforeModeClick=await page.evaluate(()=>poseStudio.assistant.revision());
 await page.locator('[data-mode=pose]').click();
 assert.equal(await page.evaluate(()=>poseStudio.assistant.revision()),beforeModeClick);
 await page.getByRole('button',{name:'Открыть план расстановки'}).click();
 await page.getByRole('dialog',{name:'План расстановки сверху'}).getByRole('button',{name:'Закрыть'}).click();
 await approve.click();
 await attachment.waitFor({state:'hidden'});
 assert.equal(await page.locator('#assistant-messages .chat-reference').count(),8);
 const positions=await page.evaluate(()=>[...poseStudio.project.actors.values()].map(a=>a.rig.parts.get('pelvis').body.translation()));
 assert.equal(positions.length,2);
 assert.ok(positions[0].x<-.6&&positions[1].x>.7&&positions.every(p=>p.z>.7));
 assert.equal(review.review.geometry.overlapCount,0);
 assert.match(await page.locator('#assistant-messages').innerText(),/Отдельные предметы сохранены/);
 await page.click('#close-assistant');
 const files=(await readdir(folder)).filter(file=>file.endsWith('.pose-block.json'));
 assert.equal(files.length,5);
 const models=await Promise.all(files.map(async file=>JSON.parse(await readFile(path.join(folder,file),'utf8'))));
 assert.deepEqual(new Set(models.map(model=>model.block)),new Set(['floor','wall','sofa','table','chair']));
 const objects=()=>page.evaluate(()=>poseStudio.project.objects.map(o=>({
  id:o.id,assetId:o.assetId,name:o.definition.name,size:o.size,parts:o.bodies.values().next().value.numColliders()
 })));
 const scene=await objects();
 assert.equal(scene.length,6);
 assert.ok(scene.every(object=>object.parts>0&&object.assetId.startsWith('user-block-')));
 const chairs=scene.filter(object=>object.name==='Деревянный стул');
 assert.equal(chairs.length,2);assert.equal(chairs[0].assetId,chairs[1].assetId);
 assert.notEqual(chairs[0].id,chairs[1].id);
 const download=page.waitForEvent('download');
 await page.click('#save-pose');
 const sceneFile=path.join(folder,'living-room.scene.json');
 await (await download).saveAs(sceneFile);
 await page.locator('#new-scene').click();
 await page.locator('#new-scene').click();
 assert.deepEqual(await objects(),[]);
 await page.reload();await page.waitForFunction(()=>!!window.poseStudio);
 await page.click('#open-assets');
 await page.selectOption('#asset-pack','user');await page.locator('#asset-search').fill('деревянный стул');
 await page.locator('[title="Добавить: Деревянный стул"]').click();
 const [added]=await objects();
 assert.equal(added.assetId,chairs[0].assetId);assert.deepEqual(added.size,[.46,.9,.48]);
 await page.locator('#asset-save-blocks').locator('..').locator('summary').click();
 await page.locator('#asset-block-name').fill('Пересохранённый стул');
 await page.locator('#asset-save-blocks').click();
 await page.waitForFunction(()=>document.querySelector('#asset-status').textContent.includes('Сохранено в'));
 const manual=(await readdir(folder)).filter(file=>file.endsWith('.pose-block.json')&&!files.includes(file));
 assert.equal(manual.length,1);
 assert.equal(JSON.parse(await readFile(path.join(folder,manual[0]),'utf8')).name,'Пересохранённый стул');
 await page.locator('#file-input').setInputFiles(sceneFile);
 await page.waitForFunction(()=>poseStudio.project.objects.length===6);
 assert.deepEqual(await objects(),scene);
 await page.getByRole('button',{name:'Закрыть библиотеку'}).click();
 await page.locator('#new-scene').click();await page.locator('#new-scene').click();
 assert.deepEqual(await objects(),[]);
 await page.unroute('**/api/assistant');
 const calls=[];
 let releaseRevision;
 const holdRevision=new Promise(resolve=>{releaseRevision=resolve;});
 const png=process.argv[3]?(await readFile(process.argv[3])).toString('base64'):pictures[0];
 await page.route('**/api/assistant/image',async route=>{
  const request=route.request().postDataJSON();
  calls.push({phase:'image',...request});
  const image='data:image/png;base64,'+png;
  const saved=await saveGeneratedReference(image,request.description);
  return route.fulfill({json:{image,saved}});
 });
 await page.route('**/api/assistant',async route=>{
  const payload=route.request().postDataJSON();
  calls.push({phase:payload.review?'review':'scene',...payload});
  const castle=(chestPosition,reuseChair=false)=>[
   {type:'block',value:'wallDoor',target:'Ворота замка',vector:[0,0,-2],amount:0},
   {type:'block',value:'fireplace',target:'Каменный камин',vector:[-2.5,0,-1.4],amount:0},
   {type:'block',value:'chest',target:'Сундук',vector:chestPosition,amount:0},
   {type:'tintBlock',target:'selected',value:'#51425e'},
   ...(reuseChair?[{type:'asset',value:chairs[0].assetId,vector:[-1.3,0,.6],amount:180}]:[])
  ];
  const inventory=[
   {name:'Камин',object:'prop-2',detail:''},
   {name:'Сундук',object:'prop-3',detail:'Подобран цвет дерева',markers:[
    {reference:1,x:.72,y:.61},{reference:2,x:.35,y:.49}
   ]},
   {name:'Лепное панно',object:'',detail:'Форма отсутствует в блоках'}
  ];
  const intersects=payload.review?.layout.issues.some(issue=>issue.type==='door');
  if(!payload.review&&payload.context.previousLayout)await holdRevision;
  return route.fulfill({json:payload.review?
   intersects?{decision:'revise',message:'Освобождаю проход',actions:castle([1.5,0,-1.1]),inventory}:
    {decision:'approve',message:'Постановка у замка собрана.',actions:[],inventory}:
   {message:'Собираю замок',actions:payload.context.previousLayout?castle([1.5,0,-1.1],true):castle([0,0,-2]),inventory}});
 });
 await page.click('#open-assistant');
 await picker.setInputFiles(filesForUpload.slice(0,2));
 await page.waitForFunction(()=>document.querySelector('#assistant-image-count').textContent==='2 / 8');
 await page.locator('#assistant-input').fill('Создай сцену замка и для этого сгенерируй иллюстрацию');
 await page.locator('#assistant-input').press('Enter');
 await page.waitForFunction(()=>!document.querySelector('#assistant-send').disabled);
 await approve.waitFor({state:'visible'});
 assert.match(await approve.innerText(),/составить план/);
 assert.deepEqual(calls.map(call=>call.phase),['image']);
 const firstDownload=page.getByRole('link',{name:'Скачать иллюстрацию'});
 const imageUrl=await firstDownload.getAttribute('href');
 const savedPreview=await page.request.get(server.origin+imageUrl);
 assert.equal(savedPreview.status(),200);assert.equal((await savedPreview.body()).toString('base64'),png);
 if(process.argv[2])await page.locator('#assistant-panel').screenshot({path:path.join(path.dirname(process.argv[2]),'pose-lab-approval-review.png')});
 assert.match(calls[0].description,/сцену замка/);
 assert.equal(calls[0].references.length,2);
 assert.deepEqual(await objects(),[]);
 const filesBeforeApproval=await readdir(folder);
 await picker.setInputFiles(filesForUpload[2]);
 await page.waitForFunction(()=>document.querySelector('#assistant-image-count').textContent==='2 / 8');
 await page.locator('#assistant-input').fill('Исправь: сделай вход шире');
 await page.locator('#assistant-send').click();
 await page.waitForFunction(()=>!document.querySelector('#assistant-send').disabled);
 assert.deepEqual(calls.map(call=>call.phase),['image','image']);
 assert.match(calls[1].description,/сделай вход шире/);
 assert.equal(calls[1].references.length,2);
 assert.deepEqual(await readdir(folder),filesBeforeApproval);
 assert.deepEqual(await objects(),[]);
 await approve.click();
 await page.waitForFunction(()=>!document.querySelector('#assistant-send').disabled);
 assert.deepEqual(calls.map(call=>call.phase),['image','image','scene','review','review']);
 assert.equal(calls[2].context.generatedReference,true);
 assert.match(calls[2].message,/сделай вход шире/);
 assert.match(calls[2].references[0],/^data:image\/jpeg;base64,/);
 assert.deepEqual(calls[3].references,calls[2].references);
 assert.ok(calls[3].review.layout.issues.some(issue=>issue.type==='door'));
 assert.ok(!calls[4].review.layout.issues.some(issue=>issue.type==='door'));
 assert.equal((await objects()).length,0);
 assert.match(await page.locator('.assistant-layout-items').last().innerText(),/Пропущено · Лепное панно/);
 assert.match(await approve.innerText(),/Утвердить план/);
 await page.click('#open-ragdoll-builder');
 assert.equal(await page.locator('#assistant-mode').inputValue(),'ragdoll');
 assert.equal(await page.locator('#assistant-image-count').textContent(),'0 / 8');
 assert.equal(await approve.isHidden(),true);
 await page.click('[data-mode=pose]');
 assert.equal(await page.locator('#assistant-mode').inputValue(),'scene');
 assert.equal(await page.locator('#assistant-image-count').textContent(),'1 / 8');
 assert.match(await approve.innerText(),/Утвердить план/);
 await picker.setInputFiles(filesForUpload[3]);
 await page.waitForFunction(()=>document.querySelector('#assistant-image-count').textContent==='2 / 8');
 await page.locator('#assistant-input').fill('Добавь сохранённый деревянный стул');
 const revisionRequest=page.waitForRequest(request=>request.url().endsWith('/api/assistant')&&!!request.postDataJSON().context.previousLayout);
 await page.locator('#assistant-send').click();
 await revisionRequest;
 try{await page.click('[data-preset=kneel]');}finally{releaseRevision();}
 await page.waitForFunction(()=>!document.querySelector('#assistant-send').disabled);
 assert.deepEqual(calls.map(call=>call.phase),['image','image','scene','review','review','scene','review']);
 assert.ok(calls[5].context.previousLayout.actions.some(action=>action.value==='chest'));
 assert.ok(calls[5].context.assets.some(asset=>asset.id===chairs[0].assetId));
 assert.equal((await objects()).length,0);
 await page.waitForFunction(()=>{
  const map=[...document.querySelectorAll('.assistant-layout-map')].at(-1).getBoundingClientRect();
  const log=document.querySelector('#assistant-messages').getBoundingClientRect(),middle=(map.top+map.bottom)/2;
  return middle>=log.top&&middle<=log.bottom;
 });
 if(process.argv[2])await page.locator('#assistant-panel').screenshot({path:path.join(path.dirname(process.argv[2]),'pose-lab-layout-panel.png')});
 await page.getByRole('button',{name:'Открыть план расстановки'}).last().click();
 const layoutDialog=page.getByRole('dialog',{name:'План расстановки сверху'});
 const chestPin=layoutDialog.locator('.layout-reference-markers').getByRole('button',{name:'3. Сундук'});
 await chestPin.click();
 const propField=layoutDialog.getByRole('combobox',{name:'Предмет на плане'});
 assert.equal(await propField.inputValue(),'prop-3');
 const [mapBox,referenceBox]=await Promise.all([
  layoutDialog.locator('canvas').boundingBox(),layoutDialog.locator('.layout-reference-image').boundingBox()
 ]);
 assert.ok(mapBox.x+mapBox.width<referenceBox.x);
 await layoutDialog.getByRole('combobox',{name:'Выбрать референс'}).selectOption('1');
 assert.equal(await chestPin.evaluate(node=>node.style.left),'35%');
 await layoutDialog.getByRole('spinbutton',{name:'X, м',exact:true}).fill('0');
 await layoutDialog.getByRole('spinbutton',{name:'Z, м',exact:true}).fill('-2');
 await layoutDialog.getByRole('button',{name:'Обновить предмет'}).click();
 assert.match(await layoutDialog.getByRole('list',{name:'Проверка расстановки'}).innerText(),/Проход перекрыт/);
 await layoutDialog.getByRole('spinbutton',{name:'X, м',exact:true}).fill('1.85');
 await layoutDialog.getByRole('spinbutton',{name:'Z, м',exact:true}).fill('-1.15');
 await layoutDialog.getByRole('spinbutton',{name:'Поворот, °',exact:true}).fill('25');
 await layoutDialog.getByRole('button',{name:'Обновить предмет'}).click();
 assert.doesNotMatch(await layoutDialog.getByRole('list',{name:'Проверка расстановки'}).innerText(),/Проход перекрыт/);
 // The right-hand chest is centred near this point in the four-prop fixture.
 const chestX=mapBox.x+mapBox.width*.865,chestY=mapBox.y+mapBox.height*.378;
 await page.mouse.move(chestX,chestY);await page.mouse.down();
 await page.mouse.move(chestX-31,chestY+4,{steps:5});await page.mouse.up();
 const xField=layoutDialog.getByRole('spinbutton',{name:'X, м',exact:true});
 const zField=layoutDialog.getByRole('spinbutton',{name:'Z, м',exact:true});
 assert.equal(await propField.inputValue(),'prop-3');
 assert.ok(Number(await xField.inputValue())<1.72);
 await xField.fill('1.85');await zField.fill('-1.15');
 await layoutDialog.getByRole('button',{name:'Обновить предмет'}).click();
 assert.equal((await objects()).length,0);
 if(process.argv[2])await layoutDialog.screenshot({path:path.join(path.dirname(process.argv[2]),'pose-lab-layout-editor.png')});
 await layoutDialog.getByRole('button',{name:'Закрыть'}).click();
 await page.click('[data-preset=seated]');
 const actorBeforeApproval=await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().y);
 const callsBeforeApproval=calls.length;
 await page.locator('#assistant-input').fill('Да, собирай');
 await page.locator('#assistant-send').click();
 await approve.waitFor({state:'hidden'});
 assert.equal(calls.length,callsBeforeApproval);
 assert.ok(Math.abs(await page.evaluate(()=>poseStudio.rig.parts.get('pelvis').body.translation().y)-actorBeforeApproval)<.015);
 assert.equal(await page.getByText('Скачать иллюстрацию',{exact:true}).count(),2);
 assert.equal((await readdir(path.join(folder,'references'))).length,2);
 assert.deepEqual((await objects()).map(object=>object.name),['Ворота замка','Каменный камин','Сундук','Деревянный стул']);
 assert.equal((await objects()).at(-1).assetId,chairs[0].assetId);
 const placedChest=await page.evaluate(()=>{
  const item=poseStudio.project.exportProps().find(item=>item.id==='prop-3');
  return {position:item.position,yaw:Math.atan2(2*item.rotation[1]*item.rotation[3],1-2*item.rotation[1]**2)};
 });
 assert.deepEqual(placedChest.position,[1.85,0,-1.15]);
 assert.ok(Math.abs(placedChest.yaw-25*Math.PI/180)<1e-8);
 const assetCatalog=(await (await page.request.get(server.origin+'/api/assets/user')).json()).items;
 assert.equal(assetCatalog.find(asset=>asset.name==='Сундук').color,'#51425e');
 await page.unroute('**/api/assistant');
 let recalculated=false;
 await page.route('**/api/assistant',route=>{
  const payload=route.request().postDataJSON();
  if(payload.context.previousLayout?.sceneChanged)recalculated=true;
  if(!payload.review)return route.fulfill({json:{message:'Добавлю ящик',actions:[
   {type:'block',value:'cube',target:'Ящик',vector:[2.4,0,2.3],amount:0}
  ]}});
  return recalculated?route.fulfill({json:{decision:'approve',message:'Место свободно',actions:[]}}):
   route.fulfill({status:503,json:{error:'Тестовый сбой проверки'}});
 });
 await page.locator('#assistant-input').fill('Поставь ящик в свободный угол');
 await page.locator('#assistant-send').click();
 await approve.waitFor({state:'visible'});
 assert.match(await page.locator('#assistant-messages').innerText(),/План доступен для ручной правки/);
 await page.getByRole('button',{name:'Открыть план расстановки'}).last().click();
 assert.equal(await layoutDialog.locator('.layout-editor-reference').isHidden(),true);
 await layoutDialog.getByRole('button',{name:'Закрыть'}).click();
 await page.locator('#new-scene').click();await page.locator('#new-scene').click();
 await approve.click();
 const recalculate=page.getByRole('button',{name:'Пересчитать план'});
 await recalculate.waitFor({state:'visible'});
 assert.deepEqual(await objects(),[]);
 await recalculate.click();
 await page.waitForFunction(()=>!document.querySelector('#assistant-send').disabled);
 assert.ok(recalculated);
 await approve.click();
 await approve.waitFor({state:'hidden'});
 assert.deepEqual((await objects()).map(object=>object.name),['Ящик']);
 await page.click('#assistant-undo');assert.deepEqual(await objects(),[]);
 await page.click('#close-assistant');
 const assistantButton=page.getByRole('button',{name:'Помощник',exact:true});
 const buttonStyle=()=>assistantButton.evaluate(el=>{
  const style=getComputedStyle(el);
  return [style.backgroundImage,style.borderRadius,style.font,style.height,style.right,style.bottom];
 });
 const sceneButtonStyle=await buttonStyle();
 await page.click('#open-ragdoll-builder');
 assert.equal(await page.locator('#creature-workspace .rb-canvas #open-assistant').count(),1);
 assert.deepEqual(await buttonStyle(),sceneButtonStyle);
 await assistantButton.click();
 assert.equal(await page.locator('#assistant-mode').inputValue(),'ragdoll');
 assert.ok(await page.getByRole('dialog',{name:'Помощник конструктора'}).isVisible());
 assert.equal(await assistantButton.getAttribute('aria-expanded'),'true');
 const currentDraft=await page.evaluate(()=>poseStudio.ragdollBuilder.spec);
 let ragdollRequest,ragdollCalls=0,releaseCreature;
 const creatureGate=new Promise(resolve=>{releaseCreature=resolve;});
 await page.route('**/api/assistant/ragdoll',async route=>{
  ragdollRequest=route.request().postDataJSON();
  ragdollCalls++;
  await creatureGate;
  return route.fulfill({json:{message:'Готов блочный рагдолл',name:'Кракен',nodes:[
   {id:'pelvis',label:'Корень',body:true,p:[0,.65,0],r:.16,shape:'box'},
   {id:'head',label:'Голова',parent:'pelvis',body:true,p:[0,1.1,0],r:.12,shape:'box'}
  ]}});
 });
 await picker.setInputFiles(filesForUpload.slice(0,2));
 await page.waitForFunction(()=>document.querySelector('#assistant-image-count').textContent==='2 / 8');
 await page.locator('#assistant-input').fill('Сгенерируй иллюстрацию и собери блочного персонажа');
 await page.locator('#assistant-input').press('Enter');
 await approve.waitFor({state:'visible'});
 assert.match(await approve.innerText(),/собрать рагдолл/);
 assert.equal(calls.at(-1).purpose,'ragdoll');assert.equal(calls.at(-1).references.length,2);
 assert.equal(ragdollRequest,undefined);
 assert.deepEqual(await page.evaluate(()=>poseStudio.ragdollBuilder.spec),currentDraft);
 const creatureResponse=page.waitForRequest(request=>request.url().endsWith('/api/assistant/ragdoll'));
 await approve.click();
 await creatureResponse;
 try{
  await page.click('[data-mode=pose]');
  assert.equal(await page.locator('#viewport #open-assistant').count(),1);
  assert.equal(await page.locator('#assistant-mode').inputValue(),'scene');
  assert.match(await page.locator('#assistant-status').innerText(),/запрос в конструкторе/);
 }finally{releaseCreature();}
 await page.waitForFunction(()=>poseStudio.ragdollBuilder.spec.name==='Кракен');
 await page.waitForFunction(()=>document.querySelector('#cancel-assistant').hidden);
 assert.equal(await page.locator('#creature-workspace').isHidden(),true);
 assert.doesNotMatch(await page.locator('#assistant-messages').innerText(),/Готов блочный рагдолл/);
 assert.deepEqual(ragdollRequest.current,currentDraft);
 assert.equal(ragdollRequest.references.length,1);
 assert.equal(await page.evaluate(()=>poseStudio.project.actors.size),1);
 await page.click('#open-ragdoll-builder');
 await page.getByRole('button',{name:'Добавить в сцену',exact:true}).click();
 const beforeRoom=await page.evaluate(()=>({
  draft:poseStudio.ragdollBuilder.spec,actors:poseStudio.project.export().actors.map(({id,name,character})=>({id,name,character}))
 }));
 assert.equal(beforeRoom.actors.length,2);
 const roomText='Добавь интерьер детской комнаты с соот ассетами';
 const assistantInput=page.locator('#assistant-input');
 await assistantInput.fill(roomText);
 await assistantInput.press('Enter');
 await page.getByRole('button',{name:'Открыть помощник сцены'}).waitFor();
 assert.equal(ragdollCalls,1);
 await page.click('[data-mode=pose]');
 assert.ok(await page.getByRole('dialog',{name:'Помощник сцены'}).isVisible());
 assert.equal(await assistantInput.inputValue(),'');
 await page.unroute('**/api/assistant');
 let roomPayload;
 await page.route('**/api/assistant',route=>{
  const payload=route.request().postDataJSON();
  if(payload.review)return route.fulfill({json:{decision:'approve',message:'Детская комната проверена',actions:[]}});
  roomPayload=payload;
  return route.fulfill({json:{message:'План детской комнаты',actions:[
   {type:'block',value:'bed',target:'Детская кровать',vector:[-2.3,0,-1.6],amount:0},
   {type:'block',value:'chest',target:'Ящик для игрушек',vector:[2.5,0,-1.6],amount:0}
  ]}});
 });
 await assistantInput.fill(roomText);
 await assistantInput.press('Enter');
 await approve.waitFor({state:'visible'});
 assert.equal(roomPayload.message,roomText);
 assert.equal(roomPayload.context.scene.actors.length,2);
 assert.ok(roomPayload.history.every(entry=>!entry.content.includes('блочного персонажа')));
 assert.equal(ragdollCalls,1);
 assert.deepEqual(await objects(),[]);
 await approve.click();
 await approve.waitFor({state:'hidden'});
 assert.deepEqual((await objects()).map(object=>object.name),['Детская кровать','Ящик для игрушек']);
 assert.deepEqual(await page.evaluate(()=>({
  draft:poseStudio.ragdollBuilder.spec,actors:poseStudio.project.export().actors.map(({id,name,character})=>({id,name,character}))
 })),beforeRoom);
 await page.click('#open-ragdoll-builder');
 await page.click('#assistant-undo');
 assert.deepEqual(await page.evaluate(()=>poseStudio.ragdollBuilder.spec),currentDraft);
 assert.deepEqual(errors,[]);
 if(process.argv[2])await writeFile(process.argv[2],Buffer.from(review.image.split(',')[1],'base64'));
 console.log('PASS: editable plans, scene review, isolated assistant drafts and an independent children’s room after generating a creature.');
}finally{
 await browser.close();
 await server.close();
 if(path.dirname(path.resolve(folder))===temp)await rm(folder,{recursive:true,force:true});
}

