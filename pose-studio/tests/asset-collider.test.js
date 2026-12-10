import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Box3,Group,Scene,Vector3,Quaternion} from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {assetCollider} from '../src/asset-collider.js';
import {localGltf} from './local-gltf.js';
import {AssetLibrary} from '../src/asset-library.js';
import {SceneProject} from '../src/project.js';
import fs from 'node:fs/promises';
import {assetDefaultHeight,validAssetHeight} from '../src/asset-library.js';
import {blockCatalog,buildBlockMesh,blockColliders} from '../src/blocks.js';

test('block catalog keeps human scale and every collider matches its block',async()=>{
 await RAPIER.init();const items=blockCatalog(),find=id=>items.find(a=>a.id==='block:'+id);
 for(const a of items){assert.ok(validAssetHeight(a.defaultHeight),a.name);const mesh=buildBlockMesh(a.id.slice(6),a.defaultSize),size=new Box3().setFromObject(mesh).getSize(new Vector3());assert.ok(size.toArray().every((v,i)=>Math.abs(v-a.defaultSize[i])<.02),a.name+' mesh size '+size.toArray());assert.ok(blockColliders(a.id.slice(6),a.defaultSize).length>0,a.name);}
 assert.ok(Math.abs(find('table').defaultHeight-.75)<.01);assert.ok(Math.abs(find('wallDoor').defaultHeight-2.7)<.01);assert.ok(Math.abs(find('stairs').defaultSize[1]/5-.17)<1e-9,'stair riser 17 cm');
 const installed=JSON.parse(await fs.readFile(new URL('../public/library/catalog.json',import.meta.url),'utf8'));for(const a of installed.items)assert.ok(validAssetHeight(a.defaultHeight),a.name);
});

test('models keep floor origin when resized; blocks stretch per axis with exact colliders',async()=>{
 await RAPIER.init();
 const world=new RAPIER.World({x:0,y:0,z:0}),project={world,objects:[],attachments:[],actors:new Map([['actor-1',{id:'actor-1'}]]),view:{scene:new Scene(),renderer:{shadowMap:{}}}};
 try{const library=new AssetLibrary({project,changed(){},toast(){}});library.rebuildCatalog();library.items.set('anvil',{id:'anvil',name:'Anvil',url:'fixture'});
  const loaded=await localGltf(fileURLToPath(new URL('./fixtures/Anvil.gltf',import.meta.url))),height=.556;
  const o=library.create({id:'prop-1',assetId:'anvil',height,collision:true,position:[2,1,-1],rotation:[0,0,0,1]},loaded),body=o.bodies.get('actor-1'),initial=new Box3().setFromObject(o.mesh),count=world.colliders.len();
  project.attachments=[{propId:o.id,position:[.1,.2,.3]}];library.resize(o,height*1.5);world.propagateModifiedBodyPositionsToColliders();
  const bounds=new Box3().setFromObject(o.mesh);assert.ok(Math.abs(bounds.getSize(new Vector3()).y-height*1.5)<1e-4);assert.ok(Math.abs(bounds.min.y-initial.min.y)<1e-5,'base');assert.equal(body,o.bodies.get('actor-1'));assert.equal(world.colliders.len(),count);
  assert.ok(Math.abs(project.attachments[0].position[1]-.3)<1e-8);assert.equal(SceneProject.prototype.exportProps.call(project).find(p=>p.id===o.id).height,height*1.5);
  const before=o.height;assert.throws(()=>library.resize(o,NaN));assert.equal(o.height,before);
  const block=library.create({id:'prop-2',assetId:'block:table',collision:true,position:[0,0,0],rotation:[0,0,0,1],size:[1.4,.75,.8]});const blockBody=block.bodies.get('actor-1'),colliders=blockBody.numColliders();
  project.attachments=[{propId:'prop-2',position:[.5,.75,.2]}];library.resizeBlock(block,[2.8,.75,.4]);
  const size=new Box3().setFromObject(block.mesh).getSize(new Vector3());assert.ok(Math.abs(size.x-2.8)<1e-3&&Math.abs(size.z-.4)<1e-3&&Math.abs(size.y-.75)<1e-3);
  assert.equal(blockBody.numColliders(),colliders,'same number of exact parts');assert.deepEqual(project.attachments[0].position.map(v=>+v.toFixed(6)),[1,.75,.1]);
  assert.deepEqual(SceneProject.prototype.exportProps.call(project).find(p=>p.id==='prop-2').size,[2.8,.75,.4]);
  const missing=library.create({id:'prop-3',assetId:'village-removed',height:1,collision:true,position:[0,0,0],rotation:[0,0,0,1]});assert.equal(missing.missing,true);assert.equal(SceneProject.prototype.exportProps.call(project).find(p=>p.id==='prop-3').assetId,'village-removed');
 }finally{world.free();}
});

test('real Anvil surface leaves side recesses open and follows full prop placement',async()=>{
 await RAPIER.init();const root=(await localGltf(fileURLToPath(new URL('./fixtures/Anvil.gltf',import.meta.url)))).scene;
 const bounds=new Box3().setFromObject(root),size=bounds.getSize(new Vector3()),center=bounds.getCenter(new Vector3()),scale=1/size.y;
 root.scale.multiplyScalar(scale);root.position.add(new Vector3(-center.x,-bounds.min.y,-center.z).multiplyScalar(scale));const group=new Group();group.add(root);
 const world=new RAPIER.World({x:0,y:0,z:0});
 try{
  const body=world.createRigidBody(RAPIER.RigidBodyDesc.fixed()),surface=world.createCollider(assetCollider(root,group),body);
  const box=world.createCollider(assetCollider(root,group,{shape:'box',size:size.clone().multiplyScalar(scale),height:1}));
  let largestGap=0,check;
  for(let yi=1;yi<19;yi++)for(let zi=-8;zi<=8;zi++){
   const origin=new Vector3(3,yi/20,zi/20),direction=new Vector3(-1,0,0),ray=new RAPIER.Ray(origin,direction),actual=surface.castRay(ray,6,true),coarse=box.castRay(ray,6,true);
   if(actual>=0&&coarse>=0&&actual-coarse>largestGap){largestGap=actual-coarse;check={origin,direction,actual,coarse};}
  }
  assert.ok(largestGap>.1,'anvil waist must not collide with the full bounding box');
  const freePoint=check.origin.clone().addScaledVector(check.direction,(check.actual+check.coarse)/2),ball=new RAPIER.Ball(.06),identity={x:0,y:0,z:0,w:1};
  const contact=surface.contactShape(ball,freePoint,identity,0);
  assert.ok(!contact||contact.distance>=0,'a limb-sized probe can enter the side recess');
  assert.ok(box.contactShape(ball,freePoint,identity,0)?.distance<0,'old bounding box obstructed that same position');
  const contactPoint=check.origin.clone().addScaledVector(check.direction,check.actual+.01);
  assert.ok(surface.contactShape(ball,contactPoint,identity,0)?.distance<0,'actual surface still collides');
  const translation=new Vector3(2,1,-3),rotation=new Quaternion().setFromAxisAngle(new Vector3(0,0,1),.7);body.setTranslation(translation,true);body.setRotation(rotation,true);world.propagateModifiedBodyPositionsToColliders();
  const ray=new RAPIER.Ray(check.origin.clone().applyQuaternion(rotation).add(translation),check.direction.clone().applyQuaternion(rotation));assert.ok(Math.abs(surface.castRay(ray,6,true)-check.actual)<1e-4);
 }finally{world.free();}
});

test('legacy asset saves default to surface collision and retain the setting on export',async()=>{
 await RAPIER.init();const world=new RAPIER.World({x:0,y:0,z:0}),project={world,objects:[],actors:new Map([['actor-1',{id:'actor-1'}]]),view:{scene:new Scene(),renderer:{shadowMap:{}}}};
 try{
  const library=new AssetLibrary({project,changed(){},toast(){}});library.items.set('anvil',{name:'Anvil'});
  const input={id:'prop-1',assetId:'anvil',height:1,collision:true,position:[2,0,1],rotation:new Quaternion().setFromAxisAngle(new Vector3(0,1,0),.6).toArray()};
  const gltf=await localGltf(fileURLToPath(new URL('./fixtures/Anvil.gltf',import.meta.url)));
  const object=library.create(input,gltf);await object.ready;
  assert.equal(object.collisionShape,'mesh');assert.equal(object.bodies.get('actor-1').collider(0).shapeType(),RAPIER.ShapeType.TriMesh);
  const saved=SceneProject.prototype.exportProps.call(project)[0];assert.equal(saved.collisionShape,'mesh');assert.deepEqual(saved.position,input.position);library.validate(saved);
  assert.throws(()=>library.validate({...saved,collisionShape:'invalid'}));
 }finally{world.free();}
});
