import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const port=process.argv[2]??'5198',out=process.argv[3]??join(tmpdir(),'pose-lab-creature-review');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
try{
 const page=await browser.newPage({viewport:{width:2560,height:1440},acceptDownloads:true});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('http://127.0.0.1:'+port);
 await page.waitForFunction(()=>!!window.poseStudio);
 const click=action=>page.locator('[data-rb="'+action+'"]').click();
 const select=id=>page.locator('[data-node="'+id+'"] .rb-node').click();
 const field=async(id,v)=>{const input=page.locator('#rb-'+id);await input.fill(String(v));await input.press('Tab');};
 const spec=()=>page.evaluate(()=>structuredClone(poseStudio.ragdollBuilder.spec));
 const controls=()=>page.evaluate(()=>{const b=poseStudio.ragdollBuilder;return [b.selected,b.camera.position.toArray(),b.controls.target.toArray()];});
 const openMenu=()=>page.locator('.rb-create > summary').click();
 const root='pelvis';
 await page.click('#open-ragdoll-builder');
 await openMenu();await click('new');
 assert.equal(await page.locator('[data-rb="add-actor"]').isDisabled(),true);
 const rootDownload=page.waitForEvent('download');await click('save');const rootFile=join(out,'one-node.ragdoll.json');await (await rootDownload).saveAs(rootFile);
 await click('add');await page.locator('#rb-file').setInputFiles(rootFile);
 await page.waitForFunction(()=>poseStudio.ragdollBuilder.spec.nodes.length===1);
 await field('name','Крылатое существо');await click('add-empty');
 const pivot=await page.evaluate(()=>poseStudio.ragdollBuilder.selected);
 await field('label','Основание крыла');await field('px',.25);await field('py',.45);
 const feathers=[];
 for(const [i,z] of [-.22,0,.22].entries()){
  await select(pivot);await click('add');
  feathers.push(await page.evaluate(()=>poseStudio.ragdollBuilder.selected));
  await field('label','Перо '+(i+1));await field('px',.62);await field('py',.48);await field('pz',z);
 }
 await select(pivot);await click('frame');
 const before=await spec();
 assert.equal(await page.locator('#rb-joint').inputValue(),'ball');
 assert.equal(await page.locator('#rb-limit').inputValue(),'180');
 assert.equal(await page.locator('#rb-geometry').isHidden(),true);
 await page.selectOption('#rb-joint','stiff');
 assert.equal(await page.evaluate(id=>poseStudio.ragdollBuilder.previewDef.parts.find(p=>p.id===id).angularLimit,pivot),4);
 await click('ragdoll');assert.equal(await page.evaluate(id=>poseStudio.ragdollBuilder.preview.rig.parts.get(id).def.angularLimit,pivot),4);
 await click('preview-exit');await click('undo');assert.deepEqual(await spec(),before);
 const shadow=await page.evaluate(()=>{
  const b=poseStudio.ragdollBuilder;
  const ground=b.scene.children.find(child=>child.material?.isShadowMaterial);
  b.render();
  const withShadow=b.renderer.domElement.toDataURL();
  ground.visible=false;b.render();
  const withoutShadow=b.renderer.domElement.toDataURL();
  ground.visible=true;b.render();
  return withShadow!==withoutShadow;
 });
 assert.equal(shadow,true,'visible floor shadow in the constructor');
 await click('rotate');
 // Locate the Z ring in screen coordinates, then exercise the normal pointer path.
 const ring=await page.evaluate(()=>{
  const b=poseStudio.ragdollBuilder,g=b.gizmo,r=b.host.getBoundingClientRect();
  b.render();const center=b.gizmoTarget.position.clone().project(b.camera);
  const cx=r.x+(center.x+1)*r.width/2,cy=r.y+(1-center.y)*r.height/2;
  const ray=g.getRaycaster(),picker=g._gizmo.picker.rotate;
  const axisAt=(x,y)=>{ray.setFromCamera({x:(x-r.x)/r.width*2-1,y:1-(y-r.y)/r.height*2},b.camera);return ray.intersectObject(picker,true).find(h=>h.object.visible)?.object.name;};
  for(let angle=0;angle<Math.PI*2;angle+=.1)for(let radius=24;radius<150;radius+=3){
   const x=Math.round(cx+radius*Math.cos(angle)),y=Math.round(cy+radius*Math.sin(angle));
   if([[0,0],[-3,0],[3,0],[0,3],[0,-3]].every(([dx,dy])=>axisAt(x+dx,y+dy)==='Z'))return {x,y,endX:x-(y-cy)*.42,endY:y+(x-cx)*.42};
  }
  throw Error('Не найдена ось вращения Z');
 });
 await page.mouse.move(ring.x,ring.y);await page.mouse.down();await page.mouse.move(ring.endX,ring.endY,{steps:12});await page.mouse.up();
 const dragged=await spec();assert.deepEqual(dragged.nodes[0],before.nodes[0]);
 for(const id of feathers)assert.notDeepEqual(dragged.nodes.find(n=>n.id===id).p,before.nodes.find(n=>n.id===id).p);
 await click('undo');assert.deepEqual(await spec(),before);
 await field('rz',30);
 const after=await spec();assert.deepEqual(after.nodes[0],before.nodes[0]);
 for(const id of feathers){const a=before.nodes.find(n=>n.id===id).p,b=after.nodes.find(n=>n.id===id).p;
  const angle=Math.PI/6,x=a[0]-.25,y=a[1]-.45;
  assert.ok(Math.hypot(b[0]-(.25+x*Math.cos(angle)-y*Math.sin(angle)),b[1]-(.45+x*Math.sin(angle)+y*Math.cos(angle)),b[2]-a[2])<.0002);
 }
 await click('delete');assert.match(await page.locator('#rb-delete-preview p').innerText(),/Перо 3/);await click('cancel-delete');
 await select(feathers[0]);await page.locator('.rb-actions details summary').click();await click('insert-empty');
 const inserted=await spec();assert.equal(inserted.nodes.length,after.nodes.length+1);
 assert.deepEqual(inserted.nodes.find(n=>n.id===feathers[0]).p,after.nodes.find(n=>n.id===feathers[0]).p);
 await page.locator('.rb-canvas').focus();await page.keyboard.press('Control+z');assert.deepEqual(await spec(),after);
 await page.keyboard.press('Control+Shift+z');assert.deepEqual(await spec(),inserted);await page.keyboard.press('Control+z');
 await select(pivot);await page.locator('[data-node="'+pivot+'"] .rb-fold').click();assert.equal(await page.locator('[data-node="'+feathers[0]+'"]').count(),0);await page.locator('[data-node="'+pivot+'"] .rb-fold').click();
 await click('frame');const state=await controls();
 const creatureDownload=page.waitForEvent('download');await click('save');await (await creatureDownload).saveAs(join(out,'wing.ragdoll.json'));
 await page.screenshot({path:join(out,'workspace.png')});
 await page.click('[data-mode=pose]');assert.equal(await page.evaluate(()=>poseStudio.project.actors.size),1);
 await page.click('#open-ragdoll-builder');assert.deepEqual(await controls(),state);assert.deepEqual(await spec(),after);
 const sceneBeforePreview=await page.evaluate(()=>JSON.stringify(poseStudio.project.export()));
 await page.locator('#rb-search').fill('Перо 3');
 assert.equal(await page.locator('[data-node="'+feathers[0]+'"]').count(),0);
 assert.equal(await page.locator('[data-node="'+feathers[2]+'"]').count(),1);
 await page.locator('#rb-search').fill('');
 await select(pivot);await page.locator('.rb-mirror > summary').click();await click('mirror-branch');
 assert.equal((await spec()).nodes.filter(n=>n.empty).length,2);
 assert.equal(await page.locator('.rb-side-badge').count(),8);
 await click('undo');assert.deepEqual(await spec(),after);
 await click('ragdoll');
 assert.equal(await page.locator('[data-rb=ragdoll]').getAttribute('aria-pressed'),'true');
 const testPose=()=>page.evaluate(()=>poseStudio.ragdollBuilder.preview.rig.snapshot());
 const startTest=await testPose();
 assert.equal(await page.evaluate(()=>poseStudio.ragdollBuilder.preview.rig.mode),'pose');
 await page.waitForTimeout(250);assert.deepEqual(await testPose(),startTest);
 await page.locator('#rb-show-colliders').check();
 for(const view of ['front','side','perspective']){
  await page.selectOption('#rb-camera',view);
  await click('frame');
  await page.screenshot({path:join(out,'pose-test-'+view+'.png')});
 }
 await page.selectOption('#rb-camera','front');
 await click('frame');
 const grab=await page.evaluate(()=>{
  const b=poseStudio.ragdollBuilder,part=b.preview.rig.parts.get('pelvis');
  const vector=b.camera.position.clone().copy(part.body.translation()).project(b.camera),rect=b.host.getBoundingClientRect();
  return {x:rect.x+(vector.x+1)*rect.width/2,y:rect.y+(1-vector.y)*rect.height/2};
 });
 await page.mouse.move(grab.x,grab.y);await page.mouse.down();
 assert.equal(await page.evaluate(()=>poseStudio.ragdollBuilder.preview.rig.drag?.id),'pelvis');
 await page.mouse.move(grab.x+65,grab.y-70,{steps:8});await page.mouse.up();
 assert.equal(await page.evaluate(()=>poseStudio.ragdollBuilder.preview.rig.drag),null);
 assert.notDeepEqual(await testPose(),startTest);
 await click('preview-restart');assert.deepEqual(await testPose(),startTest);
 await select(pivot);await click('preview-rotate');
 const rotateRing=await page.evaluate(()=>{
  const b=poseStudio.ragdollBuilder,g=b.gizmo,r=b.host.getBoundingClientRect();
  b.render();const center=b.gizmoTarget.position.clone().project(b.camera);
  const cx=r.x+(center.x+1)*r.width/2,cy=r.y+(1-center.y)*r.height/2;
  const ray=g.getRaycaster(),picker=g._gizmo.picker.rotate;
  const axisAt=(x,y)=>{ray.setFromCamera({x:(x-r.x)/r.width*2-1,y:1-(y-r.y)/r.height*2},b.camera);return ray.intersectObject(picker,true).find(h=>h.object.visible)?.object.name;};
  for(let angle=0;angle<Math.PI*2;angle+=.1)for(let radius=24;radius<150;radius+=3){
   const x=Math.round(cx+radius*Math.cos(angle)),y=Math.round(cy+radius*Math.sin(angle));
   if([[0,0],[-3,0],[3,0],[0,3],[0,-3]].every(([dx,dy])=>axisAt(x+dx,y+dy)==='Z'))return {x,y,endX:x-(y-cy)*.42,endY:y+(x-cx)*.42};
  }
  throw Error('Не найдена ось Z тестового рагдолла');
 });
 await page.mouse.move(rotateRing.x,rotateRing.y);await page.mouse.down();
 await page.mouse.move(rotateRing.endX,rotateRing.endY,{steps:12});await page.mouse.up();
 const posed=(await testPose()).parts;
 for(const id of feathers){const original=startTest.parts.find(n=>n.id===id);assert.notDeepEqual(posed.find(n=>n.id===id).p,original.p);}
 await click('preview-pin');
 const pinnedAt=await page.evaluate(()=>{
  const b=poseStudio.ragdollBuilder,p=b.preview.rig.parts.get('pelvis');
  const v=b.camera.position.clone().copy(p.body.translation()).project(b.camera),r=b.host.getBoundingClientRect();
  return [r.x+(v.x+1)*r.width/2,r.y+(1-v.y)*r.height/2];
 });
 await page.mouse.click(...pinnedAt);
 assert.ok((await testPose()).parts.find(n=>n.id==='pelvis').anchor);
 await click('preview-restart');assert.deepEqual(await testPose(),startTest);
 await click('preview-exit');
 assert.deepEqual(await spec(),after);
 assert.equal(await page.evaluate(()=>JSON.stringify(poseStudio.project.export())),sceneBeforePreview);
 await click('add-actor');await page.waitForFunction(()=>poseStudio.project.actors.size===2);
 await page.click('[data-mode=pose]');
 const creatureActor=await page.evaluate(()=>poseStudio.project.activeId);
 await page.selectOption('#material','actor-color');
 await page.locator('#character-color').fill('#cc3366');
 await page.selectOption('#character-active','actor-1');await page.selectOption('#material','actor-color');
 await page.locator('#character-color').fill('#3388dd');
 assert.deepEqual(await page.evaluate(()=>[...poseStudio.project.export().actors.map(a=>a.appearance.indexColor)]),['#3388dd','#cc3366']);
 assert.equal(await page.evaluate(()=>poseStudio.view.meshes.get('pelvis').material.color.getHexString()),'3388dd');
 await page.selectOption('#character-active',creatureActor);
 assert.equal(await page.locator('#character-color').inputValue(),'#cc3366');
 await page.click('#character-color-reset');
 assert.notEqual(await page.locator('#character-color').inputValue(),'#cc3366');
 await page.click('#undo');assert.equal(await page.locator('#character-color').inputValue(),'#cc3366');
 await page.click('[data-tool=rotate]');
 const snapshot=()=>page.evaluate(()=>poseStudio.rig.snapshot().parts);
 const start=await snapshot();
 // Frame the small test animal, then click and drag its empty joint in the scene canvas.
 const pt=await page.evaluate(id=>{
  const s=poseStudio,v=s.view,p=s.rig.pivotOf(id);v.controls.target.copy(p);
  v.camera.position.copy(p);v.camera.position.z+=1.8;v.camera.position.y+=.08;v.controls.update();v.render();
  const local=v.project(id),bounds=v.renderer.domElement.getBoundingClientRect();
  return {x:bounds.x+local.x+4,y:bounds.y+local.y};
 },pivot);
 await page.mouse.move(pt.x,pt.y);await page.mouse.down();await page.mouse.move(pt.x+48,pt.y-40,{steps:12});await page.waitForTimeout(200);await page.mouse.up();
 assert.equal(await page.evaluate(()=>poseStudio.getState().selected),pivot);
 const finish=await snapshot(),dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 assert.ok(dist(start[0].p,finish[0].p)<.012,'корпус остаётся на месте');
 for(const id of feathers)assert.ok(dist(start.find(n=>n.id===id).p,finish.find(n=>n.id===id).p)>.015,'повёрнуто '+id);
 const geometry=await page.evaluate(id=>{
  const p=poseStudio.rig.parts.get(id),s=poseStudio.view.actorViews.get(poseStudio.project.activeId);
  return {colliders:p.body.numColliders(),primitives:s.meshes.get(id).group.children.length,skin:!!s.skin};
 },pivot);
 assert.deepEqual(geometry,{colliders:0,primitives:0,skin:true});
 const sceneDownload=page.waitForEvent('download');await page.click('#save-pose');const sceneFile=join(out,'wing.scene.json');await (await sceneDownload).saveAs(sceneFile);
 const scene=JSON.parse(await readFile(sceneFile,'utf8'));assert.deepEqual(scene.actors.find(a=>a.character.profile==='custom').character.ragdoll,after);
 await page.locator('#file-input').setInputFiles(sceneFile);
 await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('открыта'));
 assert.equal(await page.locator('#character-color').inputValue(),'#cc3366');
 const restored=await snapshot();for(const n of finish){const x=restored.find(r=>r.id===n.id);assert.ok(dist(n.p,x.p)<.001);assert.ok(dist(n.q,x.q)<.001);}
 assert.deepEqual(await page.evaluate(id=>poseStudio.rig.subtree(id),pivot),[pivot,...feathers]);
 await page.evaluate(()=>{const c=document.querySelector('#collision-debug');c.checked=true;c.dispatchEvent(new Event('change'));});
 for(const view of ['front','side','perspective']){
  await page.click('[data-view="'+view+'"]');await page.evaluate(()=>{poseStudio.view.sync();poseStudio.view.render();});await page.screenshot({path:join(out,'wing-'+view+'.png')});
 }
 await page.click('#open-ragdoll-builder');await openMenu();await click('edit-active');assert.deepEqual(await spec(),after);
 await field('name','Крыло после правки');await click('apply');
 assert.equal(await page.evaluate(()=>poseStudio.project.actors.size),2);
 assert.equal(await page.evaluate(()=>poseStudio.project.actors.get(poseStudio.project.activeId).config.ragdoll.name),'Крыло после правки');
 await openMenu();await page.locator('.rb-menu details summary').click();await page.selectOption('#rb-template','goblin');await click('template');
 assert.ok((await spec()).nodes.some(n=>!n.body&&!n.empty));
 await page.selectOption('#rb-variant','skin');assert.equal(await page.evaluate(()=>!!poseStudio.ragdollBuilder.previewSkin),true);
 // A deterministic provider reply exercises the assistant's normal UI entry point.
 await page.click('[data-mode=pose]');
 const sceneBefore=await page.evaluate(()=>JSON.stringify(poseStudio.project.export()));
 await page.route('**/api/assistant/status?*',r=>r.fulfill({json:{ready:true,provider:'Codex',token:'test'}}));
 await page.route('**/api/assistant/ragdoll',r=>r.fulfill({json:{message:'Готово',name:'Крыло из помощника',nodes:after.nodes}}));
 await page.click('#open-assistant');await page.selectOption('#assistant-mode','ragdoll');
 await page.locator('#assistant-input').fill('Продолжить сборку крыла');await page.locator('#assistant-input').press('Enter');
 await page.waitForFunction(()=>!poseStudio.ragdollBuilder.panel.hidden&&poseStudio.ragdollBuilder.spec.name==='Крыло из помощника');
 assert.equal(await page.evaluate(()=>JSON.stringify(poseStudio.project.export())),sceneBefore);
 assert.equal((await spec()).nodes.find(n=>n.id===pivot).empty,true);
 await page.locator('.rb-assistant > summary').click();
 await page.selectOption('#rb-provider','bridge');
 assert.equal(await page.locator('#assistant-provider').inputValue(),'bridge');
 await page.selectOption('#rb-provider','codex');
 await page.locator('#rb-description').fill('Добавь пустой шарнир');
 const reply=page.waitForRequest(r=>r.url().endsWith('/api/assistant/ragdoll')&&r.postDataJSON()?.description==='Добавь пустой шарнир');
 await click('ai');assert.equal((await reply).postDataJSON().provider,'codex');
 await page.waitForFunction(()=>!document.querySelector('.rb-assistant').open);
 await page.click('[data-mode=pose]');
 if(!(await page.locator('#assistant-panel').isVisible()))await page.click('#open-assistant');
 await page.selectOption('#assistant-mode','scene');
 let release;
 let gate=new Promise(resolve=>{release=resolve;});
 await page.route('**/api/assistant',async route=>{
  await gate;
  const review=route.request().postDataJSON().review;
  await route.fulfill({json:review?
   {decision:'approve',message:'Поза получена',actions:[]}:
   {message:'Поза получена',actions:[{type:'preset',value:'neutral'}]}});
 
 });
 const ask=async message=>{
  const sent=page.waitForRequest(r=>r.url().endsWith('/api/assistant')&&r.postDataJSON()?.message===message);
  await page.locator('#assistant-input').fill(message);await page.locator('#assistant-input').press('Enter');await sent;
 };
 await ask('Проверь обычное обновление сцены');
 await page.evaluate(()=>{
  const {view,rig}=poseStudio;
  view.setView('side');
  const body=rig.parts.get('pelvis').body,position=body.translation();
  body.setTranslation({x:position.x,y:position.y+.005,z:position.z},true);
 });
 release();
 await page.waitForFunction(()=>document.querySelector('#assistant-messages').textContent.includes('проверен с трёх ракурсов и применён'));
 await page.waitForFunction(()=>!document.querySelector('#assistant-send').disabled);
 gate=new Promise(resolve=>{release=resolve;});
 await ask('Проверь запрос при редактировании');
 await page.locator('#inspector-tab-figure').click();
 await page.locator('#character-name').fill('Сохранённая ручная правка');
 await page.locator('#character-name').press('Tab');
 release();
 await page.waitForFunction(()=>document.querySelector('#assistant-messages').textContent.includes('Сцена была отредактирована после отправки'));
 assert.equal(await page.locator('#character-name').inputValue(),'Сохранённая ручная правка');
 await page.click('#close-assistant');await page.click('#open-ragdoll-builder');
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);console.log('PASS: creature editing, mirrored branches, isolated ragdoll preview, dragging and collider overlays, per-actor colors with undo and scene round-trip.');
}finally{await browser.close();}
