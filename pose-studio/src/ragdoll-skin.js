import * as THREE from 'three';
import {MarchingCubes} from 'three/addons/objects/MarchingCubes.js';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';

// Smooth skin for constructor ragdolls, in the spirit of ZBrush's adaptive
// skin: the capsules and blocks of a definition blend into one implicit
// surface (smooth minimum of signed distances), which marching cubes turns
// into a mesh. Each vertex is skinned to the nearest rigid parts, so the skin
// follows the ragdoll like a character shell.
const UP=new THREE.Vector3(0,1,0);
// Adjustable look of the generated skin; stored with the ragdoll spec.
export const SKIN_DEFAULTS={round:.9,blend:1,inflate:0,resolution:96,smooth:3};
export const SKIN_RANGES={round:[0,1],blend:[0,1.5],inflate:[-.03,.06],resolution:[40,128],smooth:[0,5]};
export function validateSkinSettings(skin){
 if(skin===undefined)return undefined;if(!skin||typeof skin!=='object')throw new Error('Некорректные настройки скина');const out={};
 for(const [key,[min,max]]of Object.entries(SKIN_RANGES)){if(skin[key]===undefined)continue;const v=Number(skin[key]);if(!Number.isFinite(v)||v<min||v>max)throw new Error('Настройка скина вне диапазона: '+key);if(Math.abs(v-SKIN_DEFAULTS[key])>1e-9)out[key]=key==='resolution'||key==='smooth'?Math.round(v):v;}
 return Object.keys(out).length?out:undefined;
}
function primitives(def,settings){
 const roundK=settings.round,blendK=settings.blend;
 return def.parts.flatMap((d,index)=>{
  if(!d.custom)return [];
  const c=d.custom,centre=new THREE.Vector3(...d.p);
  if(c.root){const r=d.size[0];return {index,id:d.id,kind:c.shape==='sphere'?'sphere':'box',centre,half:new THREE.Vector3(...d.size),radius:r,q:new THREE.Quaternion(...(d.restFrame??[0,0,0,1])),round:Math.min(...d.size)*roundK,blend:Math.min(...d.size)*.7*blendK+1e-4,bounds:new THREE.Box3().setFromCenterAndSize(centre,new THREE.Vector3(...d.size).multiplyScalar(2))};}
  const dir=new THREE.Vector3(...d.visualDirection).normalize(),length=c.length,start=centre.clone().addScaledVector(dir,-length/2),end=centre.clone().addScaledVector(dir,length/2);
  const q=new THREE.Quaternion().setFromUnitVectors(UP,dir),r0=c.r0,r1=c.r1;
  if(d.restFrame)q.fromArray(d.restFrame);
  const kind=c.shape==='box'?'box':c.shape==='sphere'?'sphere':'capsule',radius=kind==='sphere'?d.size[0]:Math.max(r0,r1);
  const bounds=new THREE.Box3().setFromPoints([start,end]).expandByScalar(kind==='box'?Math.max(d.size[0],d.size[2]):radius);
  return {index,id:d.id,kind,centre,start,end,dir,length,r0,r1,q,half:new THREE.Vector3(...d.size),radius,round:Math.min(d.size[0],d.size[2])*roundK,blend:Math.min(Math.max(r0,r1),.1)*.9*blendK+1e-4,bounds};
 });
}
const tmp=new THREE.Vector3(),tmp2=new THREE.Vector3();
// Signed distance of a point to one primitive, negative inside.
function distance(p,point){
 if(p.kind==='sphere')return point.distanceTo(p.centre)-p.radius;
 if(p.kind==='capsule'){tmp.copy(point).sub(p.start);const t=Math.max(0,Math.min(1,tmp.dot(p.dir)/p.length));tmp2.copy(p.start).addScaledVector(p.dir,t*p.length);return point.distanceTo(tmp2)-(p.r0+(p.r1-p.r0)*t);}
 tmp.copy(point).sub(p.centre).applyQuaternion(qInv(p));
 const dx=Math.abs(tmp.x)-p.half.x+p.round,dy=Math.abs(tmp.y)-p.half.y+p.round,dz=Math.abs(tmp.z)-p.half.z+p.round;
 const outside=Math.hypot(Math.max(dx,0),Math.max(dy,0),Math.max(dz,0)),inside=Math.min(Math.max(dx,dy,dz),0);return outside+inside-p.round;
}
const inverses=new WeakMap();
function qInv(p){let q=inverses.get(p);if(!q){q=p.q.clone().invert();inverses.set(p,q);}return q;}
// Polynomial smooth minimum: joints read as one continuous body.
function smin(a,b,k){const h=Math.max(k-Math.abs(a-b),0)/k;return Math.min(a,b)-h*h*k*.25;}

export function buildRagdollSkin(def,{settings={},sculpt=[],minCell=.01,material=null,maxPolyCount=200000}={}){
 const s={...SKIN_DEFAULTS,...settings},maxResolution=Math.round(s.resolution),prims=primitives(def,s);if(!prims.length)return null;
 // Sculpt blobs: spheres in a part's frame; positive ones join the body, negative ones carve it.
 const partIndex=new Map(def.parts.map((d,i)=>[d.id,i])),carves=[];
 for(const b of sculpt??[]){const i=partIndex.get(b.part);if(i===undefined||def.parts[i].empty)continue;const d=def.parts[i],centre=new THREE.Vector3(...d.p).add(new THREE.Vector3(...b.p));const prim={index:i,id:d.id,kind:'sphere',centre,radius:b.r,blend:b.r*.8*s.blend+1e-4,bounds:new THREE.Box3().setFromCenterAndSize(centre,new THREE.Vector3(b.r*2,b.r*2,b.r*2)),sculpt:true};if(b.k>0)prims.push(prim);else carves.push(prim);}
 const bounds=new THREE.Box3();for(const p of prims)bounds.union(p.bounds);
 for(const p of prims)if(p.kind==='box'&&def.parts[p.index].restFrame){
  p.bounds=new THREE.Box3(p.half.clone().negate(),p.half.clone()).applyMatrix4(new THREE.Matrix4().compose(p.centre,p.q,new THREE.Vector3(1,1,1)));
  bounds.union(p.bounds);
 }
 const margin=Math.max(.05,...prims.map(p=>p.blend*2));bounds.expandByScalar(margin);
 const size=bounds.getSize(new THREE.Vector3()),maxDim=Math.max(size.x,size.y,size.z);
 const cell=Math.max(minCell,maxDim/(maxResolution-4)),n=Math.min(maxResolution,Math.ceil(maxDim/cell)+4);
 const origin=bounds.getCenter(new THREE.Vector3()).addScalar(-n/2*cell);
 const mc=new MarchingCubes(n,material??new THREE.MeshStandardMaterial(),false,false,maxPolyCount);mc.isolation=0;
 const field=mc.field;field.fill(-margin);
 // Distances are written only inside each primitive's expanded box, so the
 // cost grows with the creature, not with the grid cube.
 const point=new THREE.Vector3(),n2=n*n;
 for(const p of prims){
  const pad=p.blend*2+cell,lo=p.bounds.min.clone().addScalar(-pad).sub(origin).divideScalar(cell).floor().clampScalar(1,n-2),hi=p.bounds.max.clone().addScalar(pad).sub(origin).divideScalar(cell).ceil().clampScalar(1,n-2);
  for(let z=lo.z;z<=hi.z;z++)for(let y=lo.y;y<=hi.y;y++)for(let x=lo.x;x<=hi.x;x++){
   point.set(origin.x+x*cell,origin.y+y*cell,origin.z+z*cell);const d=distance(p,point)-s.inflate,i=z*n2+y*n+x,current=-field[i];
   field[i]=-(current>=margin?d:smin(current,d,p.blend));
  }
 }
 for(const p of carves){
  const pad=p.blend*2+cell,lo=p.bounds.min.clone().addScalar(-pad).sub(origin).divideScalar(cell).floor().clampScalar(1,n-2),hi=p.bounds.max.clone().addScalar(pad).sub(origin).divideScalar(cell).ceil().clampScalar(1,n-2);
  for(let z=lo.z;z<=hi.z;z++)for(let y=lo.y;y<=hi.y;y++)for(let x=lo.x;x<=hi.x;x++){point.set(origin.x+x*cell,origin.y+y*cell,origin.z+z*cell);const i=z*n2+y*n+x;field[i]=-(-smin(-(-field[i]),-(distance(p,point)),p.blend));}
 }
 mc.update();
 const count=mc.count,positions=new Float32Array(count*3);
 // Marching cubes works in [-1,1]³ over the whole grid; map back to metres.
 for(let i=0;i<count*3;i+=3){positions[i]=origin.x+(mc.positionArray[i]+1)*(n/2)*cell;positions[i+1]=origin.y+(mc.positionArray[i+1]+1)*(n/2)*cell;positions[i+2]=origin.z+(mc.positionArray[i+2]+1)*(n/2)*cell;}
 mc.geometry.dispose();
 let geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
 geometry=mergeVertices(geometry,cell*.05);smoothGeometry(geometry,Math.round(s.smooth));geometry.computeVertexNormals();
 // Skinning by proximity: the three nearest primitives share each vertex.
 const vertexCount=geometry.attributes.position.count,skinIndex=new Uint16Array(vertexCount*4),skinWeight=new Float32Array(vertexCount*4),dominant=new Uint16Array(vertexCount),pos=geometry.attributes.position;
 for(let v=0;v<vertexCount;v++){
  point.fromBufferAttribute(pos,v);const near=[];
  for(const p of prims){if(!p.bounds.containsPoint(point)&&p.bounds.distanceToPoint(point)>p.blend*3)continue;near.push([distance(p,point),p.index]);}
  if(!near.length)for(const p of prims)near.push([distance(p,point),p.index]);
  near.sort((a,b)=>a[0]-b[0]);const chosen=near.slice(0,3),base=chosen[0][0];
  let total=0;const weights=chosen.map(([d])=>{const w=1/Math.pow(Math.max(d-base,0)+.012,2);total+=w;return w;});
  chosen.forEach(([,index],k)=>{skinIndex[v*4+k]=index;skinWeight[v*4+k]=weights[k]/total;});dominant[v]=chosen[0][1];
 }
 geometry.setAttribute('skinIndex',new THREE.BufferAttribute(skinIndex,4));geometry.setAttribute('skinWeight',new THREE.BufferAttribute(skinWeight,4));
 geometry.setAttribute('color',new THREE.BufferAttribute(new Float32Array(vertexCount*3).fill(1),3));
 const bones=def.parts.map(d=>{const bone=new THREE.Bone();bone.name=d.id;bone.position.set(...d.p);return bone;}),root=new THREE.Group();root.add(...bones);
 const mesh=new THREE.SkinnedMesh(geometry,material??new THREE.MeshStandardMaterial({color:'#d9d9d1',roughness:.57}));mesh.add(root);mesh.bind(new THREE.Skeleton(bones));mesh.castShadow=true;mesh.receiveShadow=true;mesh.frustumCulled=false;
 return {mesh,bones,partIds:def.parts.map(d=>d.id),dominant,triangles:count/3,cell,settings:s};
}
// Taubin smoothing: takes the marching-cubes staircase off without shrinking.
function smoothGeometry(geometry,iterations){
 if(!iterations||!geometry.index)return;const index=geometry.index.array,pos=geometry.attributes.position.array,count=pos.length/3,neighbours=Array.from({length:count},()=>new Set());
 for(let i=0;i<index.length;i+=3){const a=index[i],b=index[i+1],c=index[i+2];neighbours[a].add(b).add(c);neighbours[b].add(a).add(c);neighbours[c].add(a).add(b);}
 const next=new Float32Array(pos.length),pass=lambda=>{for(let v=0;v<count;v++){const ns=neighbours[v];if(!ns.size){next[v*3]=pos[v*3];next[v*3+1]=pos[v*3+1];next[v*3+2]=pos[v*3+2];continue;}let x=0,y=0,z=0;for(const nb of ns){x+=pos[nb*3];y+=pos[nb*3+1];z+=pos[nb*3+2];}const k=1/ns.size;next[v*3]=pos[v*3]+lambda*(x*k-pos[v*3]);next[v*3+1]=pos[v*3+1]+lambda*(y*k-pos[v*3+1]);next[v*3+2]=pos[v*3+2]+lambda*(z*k-pos[v*3+2]);}pos.set(next);};
 for(let i=0;i<iterations;i++){pass(.5);pass(-.53);}
 geometry.attributes.position.needsUpdate=true;
}
// Bones are flat under the mesh, so each one simply mirrors its rigid body.
export function updateRagdollSkin(skin,rig){
 let i=0;for(const part of rig.parts.values()){const bone=skin.bones[i++];if(!bone)break;bone.position.copy(part.body.translation());bone.quaternion.copy(part.body.rotation());}
}
// Per-vertex colours: regions, selection highlight or plain.
export function paintRagdollSkin(skin,colorFor){
 const colors=skin.mesh.geometry.attributes.color,c=new THREE.Color();
 for(let v=0;v<colors.count;v++){c.set(colorFor(skin.partIds[skin.dominant[v]]));colors.setXYZ(v,c.r,c.g,c.b);}
 colors.needsUpdate=true;
}
export function disposeRagdollSkin(skin){if(!skin)return;skin.mesh.geometry.dispose();skin.mesh.skeleton?.dispose?.();}
