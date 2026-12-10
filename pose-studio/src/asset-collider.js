import {Matrix4,Vector3} from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// Static scenery uses the visible surface, retaining gaps and concavities.
// Vertices belong to the prop body, so placement never requires rebuilding it.
export function assetSurface(root,bodyRoot){
 bodyRoot.updateWorldMatrix(true,true);
 const inverse=bodyRoot.matrixWorld.clone().invert(),vertices=[],indices=[];
 const point=new Vector3(),a=new Vector3(),b=new Vector3(),c=new Vector3();
 root.traverseVisible(mesh=>{
  if(!mesh.isMesh||!mesh.geometry.attributes.position)return;
  if(mesh.isSkinnedMesh)mesh.skeleton.update();
  const geometry=mesh.geometry,positions=geometry.attributes.position,index=geometry.index;
  const matrix=new Matrix4().multiplyMatrices(inverse,mesh.matrixWorld),offset=vertices.length/3;
  for(let i=0;i<positions.count;i++){mesh.getVertexPosition(i,point).applyMatrix4(matrix);if(!point.toArray().every(Number.isFinite))throw new Error('Некорректная геометрия коллайдера');vertices.push(point.x,point.y,point.z);}
  const start=geometry.drawRange.start,end=Math.min(index?.count??positions.count,start+geometry.drawRange.count),flipped=matrix.determinant()<0;
  for(let i=start;i+2<end;i+=3){const x=offset+(index?index.getX(i):i),y=offset+(index?index.getX(i+1):i+1),z=offset+(index?index.getX(i+2):i+2);a.fromArray(vertices,x*3);b.fromArray(vertices,y*3);c.fromArray(vertices,z*3);if(b.sub(a).cross(c.sub(a)).lengthSq()<1e-18)continue;indices.push(x,flipped?z:y,flipped?y:z);}
 });
 if(!indices.length)throw new Error('В модели нет поверхности для столкновений');
 return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
}

export function assetCollider(root,bodyRoot,{shape='mesh',size,height}={}){
 if(shape==='box')return RAPIER.ColliderDesc.cuboid(Math.max(.005,size.x/2),height/2,Math.max(.005,size.z/2)).setTranslation(0,height/2,0);
 const surface=assetSurface(root,bodyRoot);
 return RAPIER.ColliderDesc.trimesh(surface.vertices,surface.indices,RAPIER.TriMeshFlags.MERGE_DUPLICATE_VERTICES);
}
