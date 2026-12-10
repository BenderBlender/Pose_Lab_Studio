import * as THREE from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {actorColor} from './actor-color.js';
import {updateAvatarRig} from './avatar-rig.js';
import {characterDefinition} from './characters.js';
import {createPartVisual,disposeVisual,jointRadius,showJoint} from './models.js';
import {propGeometry} from './props.js';
import {BLOCKS,buildBlockMesh,blockType} from './blocks.js';
import {buildRagdollSkin,updateRagdollSkin,disposeRagdollSkin} from './ragdoll-skin.js';

const views=[
 ['Спереди · +Z',[0,0,1]],
 ['Сбоку · +X',[1,0,0]],
 ['В три четверти сверху',[.75,.66,1]]
];
const width=720,height=540,header=29;

function reviewedAvatar(avatar,rig,hands){
 const group=clone(avatar.group),copies=new Map();
 const originals=[],cloned=[];
 avatar.group.traverse(object=>originals.push(object));
 group.traverse(object=>cloned.push(object));
 originals.forEach((object,i)=>copies.set(object,cloned[i]));
 const copy={
  root:copies.get(avatar.root),cal:avatar.cal,
  ordered:avatar.ordered.map(([id,bone])=>[id,copies.get(bone)]),
  rest:avatar.rest.map(entry=>({...entry,bone:copies.get(entry.bone)})),
  fingers:avatar.fingers.map(entry=>({...entry,bone:copies.get(entry.bone)}))
 };
 group.traverse(object=>{if(object.isSkinnedMesh){object.frustumCulled=false;object.boundingBox=null;}});
 updateAvatarRig(copy,rig,hands);
 return group;
}

function actorPreview(project,actor,cleanups){
 const definition=characterDefinition(actor.character);
 const defs=new Map(definition.parts.map(def=>[def.id,def]));
 const parts=new Map(actor.pose.parts.map(part=>[part.id,{def:defs.get(part.id),body:{
  translation:()=>new THREE.Vector3(...part.p),rotation:()=>new THREE.Quaternion(...part.q)
 }}]));
 const {appearance}=actor,variant=appearance.variant;
 const hands=appearance.hands??{},state=project.view.actorViews.get(actor.id);
 if(appearance.avatar&&state?.avatarId===appearance.avatar&&state.avatar){
  const group=reviewedAvatar(state.avatar,{parts},hands);
  cleanups.push(()=>group.traverse(object=>{if(object.isSkinnedMesh)object.skeleton.dispose();}));
  return group;
 }
 const group=new THREE.Group(),material=new THREE.MeshStandardMaterial({color:actorColor(actor.id),roughness:.62});
 cleanups.push(()=>material.dispose());
 if(variant==='anatomical'&&definition.parts.some(def=>def.custom)){
  try{
   const skin=buildRagdollSkin(definition,{material,settings:actor.character.ragdoll?.skin,sculpt:actor.character.ragdoll?.sculpt});
   if(skin){
    updateRagdollSkin(skin,{parts});
    group.add(skin.mesh);
    group.updateMatrixWorld(true);skin.mesh.skeleton.update();
    cleanups.push(()=>disposeRagdollSkin(skin));
    return group;
   }
  }catch{ /* Draw the segmented rig if a skin cannot be built. */ }
 }
 for(const [id,{def,body}]of parts){
  if(def.empty)continue;
  const mesh=createPartVisual(def,variant,material,hands[id]);
  mesh.position.copy(body.translation());mesh.quaternion.copy(body.rotation());
  group.add(mesh);
  if(def.parent&&showJoint(def)){
   const parent=parts.get(def.parent),p=parent.body.translation(),q=parent.body.rotation();
   const joint=new THREE.Mesh(new THREE.SphereGeometry(jointRadius(def),16,12),material);
   joint.position.set(...def.anchor).sub(new THREE.Vector3(...parent.def.p)).applyQuaternion(q).add(p);
   if(def.jointScale??def.visualScale)joint.scale.set(...(def.jointScale??def.visualScale));
   group.add(joint);
  }
 }
 cleanups.push(()=>disposeVisual(group));
 return group;
}

function propPreview(project,snapshot,scene,cleanups){
 for(const item of snapshot.props.items??[]){
  let mesh;
  if(item.assetId){
   const asset=project.assetLibrary?.items.get(item.assetId),block=blockType(item.assetId,asset);
   if(block){
    mesh=buildBlockMesh(block,item.size??asset?.defaultSize??BLOCKS[block].size,item.color??asset?.color);
    cleanups.push(()=>mesh.traverse(object=>{object.geometry?.dispose();object.material?.dispose();}));
   }else{
    mesh=project.objects.find(prop=>prop.id===item.id&&prop.assetId===item.assetId)?.mesh.clone();
    if(!mesh)continue;
   }
  }else{
   const definition=project.constructor.STAGES[snapshot.props.preset][Number(item.id.slice(5))-1];
   mesh=new THREE.Mesh(propGeometry(definition),new THREE.MeshStandardMaterial({color:definition.color??'#718078',roughness:.8}));
   cleanups.push(()=>{mesh.geometry.dispose();mesh.material.dispose();});
  }
  mesh.position.fromArray(item.position);mesh.quaternion.fromArray(item.rotation);
  scene.add(mesh);
 }
}

function reviewCamera(box,direction){
 const camera=new THREE.OrthographicCamera(-1,1,1,-1,.01,500);
 const center=box.getCenter(new THREE.Vector3());
 camera.position.copy(center).addScaledVector(new THREE.Vector3(...direction).normalize(),box.getSize(new THREE.Vector3()).length()+4);
 camera.lookAt(center);camera.updateMatrixWorld(true);
 const extent=box.clone().applyMatrix4(camera.matrixWorldInverse);
 const mid=extent.getCenter(new THREE.Vector3()),size=extent.getSize(new THREE.Vector3());
 const halfHeight=Math.max(size.y,size.x*height/width,.5)*.61,halfWidth=halfHeight*width/height;
 camera.left=mid.x-halfWidth;camera.right=mid.x+halfWidth;camera.top=mid.y+halfHeight;camera.bottom=mid.y-halfHeight;
 camera.updateProjectionMatrix();
 return camera;
}

function drawView(renderer,target,scene,camera,tile,pixels){
 renderer.setRenderTarget(target);
 renderer.render(scene,camera);
 renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
 const data=tile.createImageData(width,height),stride=width*4;
 for(let y=0;y<height;y++)data.data.set(pixels.subarray(y*stride,(y+1)*stride),(height-1-y)*stride);
 tile.putImageData(data,0,0);
}

export async function captureAssistantViews(project,snapshot,annotated,layout){
 const renderer=project.view.renderer;
 const sheet=document.createElement('canvas'),tile=document.createElement('canvas');
 sheet.width=width*2;sheet.height=(height+header)*2;
 tile.width=width;tile.height=height;
 const context=sheet.getContext('2d'),tileContext=tile.getContext('2d');
 context.fillStyle='#1b2525';context.fillRect(0,0,sheet.width,sheet.height);
 const label=(text,x,y)=>{context.font='bold 15px system-ui';context.fillStyle='#f8f4eb';context.fillText(text,x,y);};
 if(annotated||layout){
  const image=new Image();image.src=layout??annotated;await image.decode();
  const scale=Math.min(width/image.width,height/image.height),w=image.width*scale,h=image.height*scale;
  context.drawImage(image,width+(width-w)/2,height+header*2+(height-h)/2,w,h);
  label(layout?'План расстановки · вид сверху':'Текущая камера · разметка',width+10,height+header+20);
 }
 const scene=new THREE.Scene(),cleanups=[],previousTarget=renderer.getRenderTarget();
 scene.background=new THREE.Color('#b4c2ba');
 const target=new THREE.WebGLRenderTarget(width,height,{colorSpace:THREE.SRGBColorSpace});
 const pixels=new Uint8Array(width*height*4);
 const light=new THREE.DirectionalLight('#fff5e5',2.6);light.position.set(-3,6,4);
 scene.add(light,new THREE.HemisphereLight('#f4f1dc','#697d73',1.6));
 const actors=[],box=new THREE.Box3();
 try{
  for(const actor of snapshot.actors){
   const group=actorPreview(project,actor,cleanups);scene.add(group);
   const bounds=new THREE.Box3().setFromObject(group,true);
   if(bounds.isEmpty())continue;
   box.union(bounds);actors.push({id:actor.id,bounds});
  }
  propPreview(project,snapshot,scene,cleanups);
  for(const object of scene.children.filter(object=>object.isMesh||object.isGroup)){
   const propBounds=new THREE.Box3().setFromObject(object,true);
   // Very remote scenery should not shrink the visible characters.
   if(propBounds.distanceToPoint(box.getCenter(new THREE.Vector3()))<Math.max(4,box.getSize(new THREE.Vector3()).length()))box.union(propBounds);
  }
  box.min.y=Math.min(0,box.min.y);
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(230,230),new THREE.MeshStandardMaterial({color:'#9eb3a8'}));
  floor.rotation.x=-Math.PI/2;floor.position.y=-.005;scene.add(floor);
  const grid=new THREE.GridHelper(180,360,'#59776c','#849e91');scene.add(grid);
  cleanups.push(()=>{floor.geometry.dispose();floor.material.dispose();grid.dispose();});
  for(const [i,[title,direction]]of views.entries()){
   const x=i%2*width,y=Math.floor(i/2)*(height+header);
   const camera=reviewCamera(box,direction);
   drawView(renderer,target,scene,camera,tileContext,pixels);
   context.drawImage(tile,x,y+header);
   label(title,x+10,y+20);
   if(i<2){
    const floorY=y+header+Math.round((1-new THREE.Vector3().project(camera).y)*height/2);
    context.strokeStyle='#59776c';context.beginPath();context.moveTo(x,floorY);context.lineTo(x+width,floorY);context.stroke();
   }
   for(const {id,bounds}of actors){
    const p=bounds.getCenter(new THREE.Vector3());p.y=bounds.max.y;
    p.project(camera);const text=id;
    const px=x+Math.round((p.x+1)*width/2),py=y+header+Math.round((1-p.y)*height/2)-5;
    context.font='bold 13px monospace';const w=context.measureText(text).width+8;
    context.fillStyle='#1b2525';context.fillRect(px-w/2,py-14,w,17);
    context.fillStyle=actorColor(id);context.fillText(text,px-w/2+4,py-1);
   }
  }
  if(!annotated&&!layout){
   label('Персонажи',width+10,height+header+20);
   actors.forEach(({id},i)=>{
    context.fillStyle=actorColor(id);context.fillRect(width+12,height+header+42+i*24,12,12);
    label(id,width+34,height+header+53+i*24);
   });
  }
  return sheet.toDataURL('image/jpeg',.88);
 }finally{
  renderer.setRenderTarget(previousTarget);
  target.dispose();
  for(const dispose of cleanups)dispose();
 }
}

