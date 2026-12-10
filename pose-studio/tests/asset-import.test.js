import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

// Pack a .gltf + .bin fixture into a GLB the way Blender's exporter does.
async function glbFromFixture(){
 const json=JSON.parse(await readFile(new URL('./fixtures/Anvil.gltf',import.meta.url),'utf8')),bin=await readFile(new URL('./fixtures/Anvil.bin',import.meta.url));
 delete json.images;delete json.textures;delete json.samplers;for(const m of json.materials??[]){delete m.pbrMetallicRoughness?.baseColorTexture;delete m.pbrMetallicRoughness?.metallicRoughnessTexture;delete m.normalTexture;}
 json.buffers=[{byteLength:bin.length}];
 const pad=(b,fill)=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,fill)]),text=pad(Buffer.from(JSON.stringify(json)),0x20),data=pad(bin,0);
 const header=Buffer.alloc(12),jh=Buffer.alloc(8),bh=Buffer.alloc(8);header.writeUInt32LE(0x46546C67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(12+8+text.length+8+data.length,8);jh.writeUInt32LE(text.length,0);jh.writeUInt32LE(0x4E4F534A,4);bh.writeUInt32LE(data.length,0);bh.writeUInt32LE(0x004E4942,4);
 return Buffer.concat([header,jh,text,bh,data]);
}
test('Blender bridge stores self-contained GLBs, updates by name and refuses external files',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'pose-lab-assets-'));process.env.POSE_LAB_USER_DIR=dir;
 try{
  const {importAsset,removeAsset,inspectGlb}=await import('../asset-server.js?test='+Date.now());
  const glb=await glbFromFixture();assert.equal(inspectGlb(glb).meshes>0,true);
  const first=await importAsset({bytes:glb,name:'Наковальня',kind:'prop',collision:'mesh',dimensions:'0.9,0.556,0.4'});
  assert.match(first.id,/^user-/);assert.equal(first.defaultHeight,.556);assert.ok((await stat(path.join(dir,first.id+'.glb'))).size===glb.length);
  const again=await importAsset({bytes:glb,name:'Наковальня',kind:'prop',collision:'box'});assert.equal(again.id,first.id);assert.equal(again.replaced,true);
  const catalog=JSON.parse(await readFile(path.join(dir,'catalog.json'),'utf8'));assert.equal(catalog.items.length,1);assert.equal(catalog.items[0].collision,'box');
  await assert.rejects(importAsset({bytes:glb,name:'Кукла',kind:'character'}),/скелета/);
  const external=Buffer.from(glb);const length=external.readUInt32LE(12),json=JSON.parse(external.subarray(20,20+length).toString());json.images=[{uri:'texture.png'}];
  const text=Buffer.from(JSON.stringify(json).padEnd(length,' '));if(text.length===length){text.copy(external,20);assert.throws(()=>inspectGlb(external),/внешний файл/);}
  assert.throws(()=>inspectGlb(Buffer.from('{"asset":{}}')),/glTF Binary/);
  await removeAsset(first.id);assert.equal(JSON.parse(await readFile(path.join(dir,'catalog.json'),'utf8')).items.length,0);
 }finally{delete process.env.POSE_LAB_USER_DIR;await rm(dir,{recursive:true,force:true});}
});
