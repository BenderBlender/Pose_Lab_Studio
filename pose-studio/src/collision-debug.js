import {BufferGeometry,BufferAttribute,LineBasicMaterial,LineSegments} from 'three';
// Rapier also draws body axes and joint frames; only contact shapes are shown here.
const HIDDEN=['0.20,0.20,0.60','0.60,0.20,0.20','0.50,0.00,0.00','0.00,0.20,0.00','0.00,0.00,0.40'];
function shapesOnly({vertices,colors}){const keep=[];for(let i=0,j=0;i<vertices.length;i+=6,j+=8){const key=colors[j].toFixed(2)+','+colors[j+1].toFixed(2)+','+colors[j+2].toFixed(2);if(!HIDDEN.includes(key))for(let k=0;k<6;k++)keep.push(vertices[i+k]);}return new Float32Array(keep);}

export class CollisionDebug{
 constructor(project,{interval=100}={}){this.project=project;this.interval=interval;this.lines=new LineSegments(new BufferGeometry(),new LineBasicMaterial({color:'#4dd5ff',transparent:true,opacity:.8,depthTest:false}));this.lines.userData.editorOverlay=true;this.lines.visible=false;this.lines.frustumCulled=false;this.lines.renderOrder=8;project.view.scene.add(this.lines);this.last=-Infinity;}
 dispose(){this.lines.removeFromParent();this.lines.geometry.dispose();this.lines.material.dispose();}
 setEnabled(value){this.lines.visible=!!value;this.last=-Infinity;this.update(performance.now());}
 update(now){if(!this.lines.visible||now-this.last<this.interval)return;this.last=now;
  const world=this.project.world;world.propagateModifiedBodyPositionsToColliders();
  const vertices=shapesOnly(world.debugRender(undefined,c=>{const half=c.halfExtents();return !(half&&half.x>=29&&half.z>=29);}));
  const geometry=this.lines.geometry,position=geometry.getAttribute('position');
  if(position?.array.length===vertices.length){position.array.set(vertices);position.needsUpdate=true;}else{geometry.dispose();this.lines.geometry=new BufferGeometry();this.lines.geometry.setAttribute('position',new BufferAttribute(vertices,3));}
 }
}
