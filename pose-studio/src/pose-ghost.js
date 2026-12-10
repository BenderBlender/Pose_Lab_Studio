import * as THREE from 'three';
import {partAxis} from './physics.js';

// «Призрак» (Ragdoll «Draw Last Animated Position»): a see-through copy of the
// pose before the last gesture, so the change is easy to judge. It follows the
// active figure's `dragRecovery` snapshot and is rebuilt only when it changes.
export class PoseGhost{
 constructor(view){
  this.view=view;this.enabled=false;this.source=null;this.group=new THREE.Group();this.group.visible=false;this.group.userData.editorOverlay=true;view.scene.add(this.group);
  this.fill=new THREE.MeshBasicMaterial({color:'#9fd8ff',transparent:true,opacity:.16,depthWrite:false});
  this.edges=new THREE.LineBasicMaterial({color:'#6cbbe9',transparent:true,opacity:.6,depthWrite:false});
 }
 setEnabled(on,rig){this.enabled=!!on;this.update(rig,true);}
 geometry(def){
  const [x,y,z]=def.size,capsule=['limb','neck','clavicle'].includes(def.shape);
  return capsule?new THREE.CapsuleGeometry(x,Math.max(.005,2*(y-x)),4,10):def.shape==='sphere'?new THREE.SphereGeometry(x,14,10):new THREE.BoxGeometry(x*2,y*2,z*2);
 }
 clear(){for(const child of [...this.group.children]){this.group.remove(child);child.traverse(o=>o.geometry?.dispose());}}
 update(rig,force=false){
  const pose=this.enabled?rig?.dragRecovery??null:null;if(!force&&pose===this.source)return false;this.source=pose;this.clear();
  if(pose){
   const parts=new Map(pose.parts.map(p=>[p.id,p]));
   for(const def of rig.defs){
    const p=parts.get(def.id);if(!p)continue;const holder=new THREE.Group();holder.position.fromArray(p.p);holder.quaternion.fromArray(p.q);
    const geometry=this.geometry(def),mesh=new THREE.Mesh(geometry,this.fill),edges=new THREE.LineSegments(new THREE.EdgesGeometry(geometry,25),this.edges);
    const direction=partAxis(def);for(const o of [mesh,edges]){if(direction)o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(...direction).normalize());if(def.colliderOffset)o.position.fromArray(def.colliderOffset);o.renderOrder=4;holder.add(o);}
    this.group.add(holder);
   }
  }
  this.group.visible=!!pose;this.view.invalidate?.();return true;
 }
}
