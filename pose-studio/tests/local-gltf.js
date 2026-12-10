import fs from 'node:fs/promises';
import path from 'node:path';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// Geometry/skeleton fixtures without image decoding or network requests.
export async function localGltf(file){
 const bytes=await fs.readFile(file);let gltf;
 if(path.extname(String(file)).toLowerCase()==='.glb'){
  const size=bytes.readUInt32LE(12);gltf=JSON.parse(bytes.subarray(20,20+size).toString());
  const offset=20+size;if(gltf.buffers?.[0])gltf.buffers[0].uri='data:application/octet-stream;base64,'+bytes.subarray(offset+8,offset+8+bytes.readUInt32LE(offset)).toString('base64');
 }else gltf=JSON.parse(bytes.toString('utf8'));
 for(const buffer of gltf.buffers??[])if(buffer.uri&&!buffer.uri.startsWith('data:'))buffer.uri='data:application/octet-stream;base64,'+(await fs.readFile(path.resolve(path.dirname(file),decodeURIComponent(buffer.uri)))).toString('base64');
 delete gltf.materials;delete gltf.images;delete gltf.textures;
 for(const mesh of gltf.meshes??[])for(const p of mesh.primitives)delete p.material;
 globalThis.ProgressEvent??=class ProgressEvent{constructor(type,data){Object.assign(this,{type},data);}};
 return new GLTFLoader().parseAsync(JSON.stringify(gltf),'');
}
