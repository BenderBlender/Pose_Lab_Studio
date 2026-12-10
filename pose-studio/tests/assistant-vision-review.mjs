import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const [port='5198',out=join(tmpdir(),'pose-lab-assistant-vision')]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
try{
 const page=await browser.newPage({viewport:{width:2560,height:1440}});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto('http://127.0.0.1:'+port);
 await page.waitForFunction(()=>!!window.poseStudio);
 await page.click('#character-add');
 await page.route('**/api/assistant/status?*',route=>route.fulfill({json:{ready:true,provider:'Codex',token:'test'}}));
 const actorPose=id=>page.evaluate(id=>poseStudio.project.actors.get(id).rig.snapshot(),id);
 const root=pose=>pose.parts.find(part=>part.id==='pelvis');
 const samePose=(actual,expected)=>{
  assert.deepEqual(actual.parts.map(part=>part.id),expected.parts.map(part=>part.id));
  for(const [i,part]of actual.parts.entries())for(const field of ['p','q']){
   assert.ok(Math.hypot(...part[field].map((value,j)=>value-expected.parts[i][field][j]))<.00001);
  }
 };
 const start=await actorPose('actor-2'),base=await actorPose('actor-1');
 const head=base.parts.find(part=>part.id==='head').p;
 const intersect=head.map((value,i)=>value-root(start).p[i]);
 const action=(type,target='',value='',vector=[0,0,0],amount=0)=>({type,target,value,vector,amount});
 const initial=[action('transform','actor-2','',intersect)];
 const corrected=[action('preset','','neutral'),action('transform','actor-2','',[.45,0,0],20)];
 const requests=[];
 await page.route('**/api/assistant',async route=>{
  const payload=route.request().postDataJSON(),review=payload.review;
  requests.push(payload);
  if(!review){await route.fulfill({json:{message:'Предлагаю постановку',actions:initial}});return;}
  if(payload.message==='Проверить отклонение'){
   await route.fulfill({json:{decision:'approve',message:'Ложное одобрение',actions:[]}});return;
  }
  await route.fulfill({json:review.canRevise?
   {decision:'revise',message:'Фигуры пересеклись. Уточняю положение и разворот.',actions:corrected}:
   {decision:'approve',message:'Вторая фигура стоит рядом и опирается на пол.',actions:[]}});
 });
 await page.click('#open-assistant');
 const ask=async text=>{
  await page.locator('#assistant-input').fill(text);
  await page.locator('#assistant-input').press('Enter');
  await page.waitForFunction(()=>!document.querySelector('#assistant-send').disabled);
 };
 await ask('Поставь второго рядом с первым, естественная поза');
 assert.equal(requests.length,3);
 for(const [i,{image}] of requests.entries()){
  assert.match(image,/^data:image\/jpeg;base64,/);
  const bytes=Buffer.from(image.split(',')[1],'base64');
  assert.ok(bytes.length>10000);
  await writeFile(join(out,['original','intersections','corrected'][i]+'.jpg'),bytes);
 }
 assert.ok(requests[1].review.geometry.overlapCount>0,JSON.stringify(requests[1].review.geometry));
 assert.ok(requests[1].review.geometry.overlaps.some(hit=>hit.actor==='actor-1'&&hit.other==='actor-2'));
 assert.deepEqual(requests[2].review.actions,corrected);
 assert.equal(requests[2].review.geometry.overlapCount,0);
 assert.ok(requests[2].review.geometry.support['actor-2'].some(contact=>contact.on==='floor'));
 assert.match(await page.locator('#assistant-messages').innerText(),/проверен с трёх ракурсов и применён/);
 samePose(await actorPose('actor-1'),base);
 assert.ok(root(await actorPose('actor-2')).p[0]>root(start).p[0]+.4);
 await page.click('#assistant-undo');
 samePose(await actorPose('actor-2'),start);
 await ask('Проверить отклонение');
 assert.match(await page.locator('#assistant-messages').innerText(),/Сцена сохранена в исходном состоянии/);
 samePose(await actorPose('actor-2'),start);
 await page.click('#close-assistant');
 await page.click('[data-preset=contrapposto]');
 await page.click('#save-library-pose');
 assert.equal(await page.locator('#saved-poses .pose-card').count(),1);
 const placed=async()=>{
  await page.evaluate(async()=>{
   const {transformPlacement}=await import('/src/placement.js');
   const {project}=poseStudio;
   project.applyPlacement(transformPlacement(project.export(),[project.activeId],{translation:[2,0,1],yaw:Math.PI/3}),[project.activeId]);
  });
 };
 await placed();
 const position=async()=>page.evaluate(()=>({p:poseStudio.rig.parts.get('pelvis').body.translation(),q:poseStudio.rig.parts.get('pelvis').body.rotation(),camera:poseStudio.view.camera.position.toArray(),target:poseStudio.view.controls.target.toArray()}));
 const standing=await position();
 const samePlacement=after=>{
  assert.ok(Math.hypot(standing.p.x-after.p.x,standing.p.z-after.p.z)<.00001);
  const yaw=({x,y,z,w})=>Math.atan2(2*(x*z+w*y),1-2*(x*x+y*y));
  assert.ok(Math.abs(yaw(after.q)-yaw(standing.q))<.00001);
  assert.deepEqual(after.camera,standing.camera);
  assert.deepEqual(after.target,standing.target);
 };
 await page.click('[data-preset=seated]');const sitting=await position();
 samePlacement(sitting);assert.ok(sitting.p.y<standing.p.y-.3);
 await page.locator('#saved-poses .pose-card').click();const restored=await position();
 samePlacement(restored);assert.ok(Math.abs(restored.p.y-standing.p.y)<.06);
 await page.reload();await page.waitForFunction(()=>!!window.poseStudio);
 assert.equal(await page.locator('#saved-poses .pose-card').count(),1);
 const profiles=['orc','ogre','gremlin','barbarian','elf'],names=['Орк','Огр','Гремлин','Варвар','Эльф'];
 const specs=[];
 for(const [i,profile] of profiles.entries()){
  await page.selectOption('#character-profile','fantasy:'+profile);
  await page.click('#character-add');
  const data=await page.evaluate(()=>{
   const {project,rig}=poseStudio,actor=project.actors.get(project.activeId);
   return {spec:actor.config.ragdoll,error:rig.maxJointError(),count:rig.parts.size};
  });
  assert.equal(data.spec.name,names[i]);assert.ok(data.error<.00001);assert.ok(data.count>=15);
  specs.push(data.spec);
 }
 assert.equal(new Set(specs.map(spec=>JSON.stringify(spec.nodes.map(node=>[node.p,node.r])))).size,5);
 const gallery=await page.evaluate(async()=>{
  const {captureAssistantViews}=await import('/src/assistant-vision.js'),{project}=poseStudio;
  const scene=project.export();scene.actors=scene.actors.filter(actor=>actor.character.ragdoll);
  return captureAssistantViews(project,scene);
 });
 await writeFile(join(out,'fantasy-gallery.jpg'),Buffer.from(gallery.split(',')[1],'base64'));
 await page.click('#open-ragdoll-builder');
 await page.locator('.rb-create > summary').click();await page.locator('[data-rb=edit-active]').click();
 assert.equal(await page.evaluate(()=>poseStudio.ragdollBuilder.spec.name),'Эльф');
 await page.selectOption('#rb-variant','block');
 for(const view of ['front','side','perspective']){
  await page.selectOption('#rb-camera',view);
  await page.click('[data-rb=frame]');
  await page.screenshot({path:join(out,'elf-'+view+'.png')});
 }
 assert.deepEqual(errors,[]);
 console.log('PASS: three rendered angles, contact rejection, reviewed replacement, undo, pose library placement and five editable fantasy profiles.');
}finally{await browser.close();}

