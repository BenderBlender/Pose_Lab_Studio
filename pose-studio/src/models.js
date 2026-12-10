import * as THREE from 'three';
import {handPreset} from './hands.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

// HAELE reference study: featureless head, long torso shell, pelvic wedge,
// flush circular limb cuts and embedded, same-material spherical joints.
// All surfaces below use metres in the existing rigid body's local frame.
function loft(source,{segments=40,subdivisions=5,power=1,modify}={}){
 let rings=source;
 if(subdivisions>1){
  const curve=new THREE.CatmullRomCurve3(source.map(r=>new THREE.Vector3(r[1],r[0],r[2])),false,'centripetal');
  rings=curve.getPoints((source.length-1)*subdivisions).map((p,i,all)=>{
   const t=i/(all.length-1)*(source.length-1),j=Math.min(source.length-2,Math.floor(t)),u=t-j;
   return [p.y,Math.max(.0001,p.x),Math.max(.0001,p.z),(source[j][3]??0)*(1-u)+(source[j+1][3]??0)*u];
  });
 }
 const positions=[],indices=[],uv=[];
 const point=(r,angle,t)=>{
  const co=Math.cos(angle),si=Math.sin(angle);
  const p=new THREE.Vector3(Math.sign(co)*Math.pow(Math.abs(co),power)*r[1],r[0],Math.sign(si)*Math.pow(Math.abs(si),power)*r[2]+(r[3]??0));
  return modify?modify(p,t,angle):p;
 };
 for(let j=0;j<rings.length;j++)for(let i=0;i<=segments;i++){
  const p=point(rings[j],i/segments*Math.PI*2,j/(rings.length-1));positions.push(p.x,p.y,p.z);uv.push(i/segments,j/(rings.length-1));
 }
 for(let j=0;j<rings.length-1;j++)for(let i=0;i<segments;i++){const a=j*(segments+1)+i,b=a+segments+1;indices.push(a,b,a+1,b,b+1,a+1);}
 // Duplicate the perimeter so the cap has an actual flat cut and a readable rim.
 for(const top of [false,true]){
  const row=top?rings.at(-1):rings[0],t=top?1:0,base=positions.length/3;
  const center=new THREE.Vector3();const points=[];
  for(let i=0;i<segments;i++){const p=point(row,i/segments*Math.PI*2,t);points.push(p);center.add(p);}
  center.multiplyScalar(1/segments);positions.push(center.x,center.y,center.z);uv.push(.5,.5);
  for(const p of points){positions.push(p.x,p.y,p.z);uv.push(0,0);}
  for(let i=0;i<segments;i++){const a=base+1+i,b=base+1+(i+1)%segments;indices.push(...(top?[base,b,a]:[base,a,b]));}
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();return g;
}
function add(group,geometry,material,position=[0,0,0],rotation=[0,0,0]){
 const mesh=new THREE.Mesh(geometry,material);mesh.position.set(...position);mesh.rotation.set(...rotation);mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.id=group.userData.id;group.add(mesh);return mesh;
}
function sphere(group,mat,r,position,scale=[1,1,1]){const m=add(group,new THREE.SphereGeometry(r,32,24),mat,position);m.scale.set(...scale);return m;}
function box(group,mat,size,position=[0,0,0],rotation=[0,0,0]){return add(group,new THREE.BoxGeometry(...size),mat,position,rotation);}
function taperedBox(wBottom,wTop,yBottom,yTop,depthBottom,depthTop){
 const shape=new THREE.BufferGeometry();
 const points=[[-wBottom,yBottom,-depthBottom],[wBottom,yBottom,-depthBottom],[wBottom,yBottom,depthBottom],[-wBottom,yBottom,depthBottom],[-wTop,yTop,-depthTop],[wTop,yTop,-depthTop],[wTop,yTop,depthTop],[-wTop,yTop,depthTop]];
 const faces=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]],positions=[];
 for(const [a,b,c,d]of faces)for(const idx of[a,c,b,a,d,c])positions.push(...points[idx]);
 shape.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));shape.computeVertexNormals();return shape;
}
export function showJoint(def){return def.empty||!def.creature&&!def.custom&& !['head','spine','chest','neck'].includes(def.id)&&!/^(thigh|clavicle|toes)/.test(def.id);}
export function jointRadius(def){
 const id=def.id;
 if(id.startsWith('upperArm'))return .060;
 if(id.startsWith('forearm'))return .041;
 if(id.startsWith('hand'))return .028;
 if(id.startsWith('thigh'))return .074;
 if(id.startsWith('shin'))return .053;
 if(id.startsWith('foot'))return .036;
 if(id==='head')return .045;
 if(id==='neck')return .04;
 if(id.startsWith('clavicle'))return .03;
 if(id.startsWith('toes'))return .02;
 return id==='spine'?.09:.105;
}
const limbProfiles={
 upperArm:[[-.116,.042,.044],[-.100,.045,.045],[-.045,.052,.053],[.025,.059,.060],[.071,.060,.060],[.098,.056,.055]],
 forearm:[[-.098,.025,.025],[-.075,.027,.027],[-.025,.032,.034],[.028,.043,.042],[.069,.047,.043],[.094,.041,.039]],
 thigh:[[-.162,.060,.063],[-.127,.063,.066],[-.057,.076,.076],[.035,.092,.09],[.103,.099,.095],[.156,.083,.080],[.198,.060,.060]],
 shin:[[-.165,.029,.030],[-.12,.032,.034],[-.052,.039,.042],[.024,.053,.062],[.09,.061,.065],[.15,.052,.052]]
};
function makeLimb(group,d,mat,variant){
 const type=d.id.replace(/[LR]$/,'');const profile=limbProfiles[type];
 if(variant==='block'){
  const bottom=profile[0],top=profile.at(-1);
  add(group,new THREE.CylinderGeometry(type==='thigh'?.083:top[1],bottom[1],top[0]-bottom[0],32,1),mat,[0,(top[0]+bottom[0])/2,0]);
 }else{
  add(group,loft(profile,{segments:40,subdivisions:7,modify:(p,t,angle)=>{
   // The calf sits towards the rear, and the shin keeps a quieter anterior edge.
   if(type==='shin')p.z-=.008*Math.sin(t*Math.PI);
   if(type==='forearm')p.x+=(d.id.endsWith('L')?-1:1)*.004*Math.sin(t*Math.PI);
   return p;
  }}),mat);
 }
}
function makeHead(group,mat,variant){
 if(variant==='block'){
  box(group,mat,[.175,.255,.18],[0,.003,-.004]);
 }else{
  // Flat lower edge and an egg-shaped cranium; deliberately no invented facial features.
  const rings=[[-.126,.066,.073,.007],[-.113,.075,.078,.004],[-.059,.088,.091,0],[.018,.094,.099,-.008],[.075,.087,.094,-.012],[.118,.065,.072,-.012],[.139,.03,.038,-.011],[.145,.002,.003,-.01]];
  add(group,loft(rings,{segments:48,subdivisions:6,power:.86,modify:(p,t,angle)=>{if(Math.sin(angle)>0)p.z=Math.min(p.z,.087);return p;}}),mat);
 }
}
// The neck is its own segment since skeleton v4: the head pivots at the skull
// base, the neck at the seventh vertebra, as in the reference mannequins.
function makeNeck(group,mat,variant){
 if(variant==='block')box(group,mat,[.067,.115,.071],[0,.012,-.006]);
 else add(group,new THREE.CylinderGeometry(.033,.037,.105,32),mat,[0,.017,-.005]);
}
function makeClavicle(group,d,mat,variant){
 const length=Math.abs(d.anchor[0]-d.p[0])/(d.visualScale?.[0]??1)*2+.02;
 if(variant==='block')box(group,mat,[length,.034,.04]);
 else add(group,new THREE.CapsuleGeometry(.02,length-.04,4,16),mat,[0,0,0],[0,0,Math.PI/2]);
}
function makeTorso(group,mat,variant){
 if(variant==='block'){
  box(group,mat,[.435,.34,.22],[0,-.065,0]);
 }else{
  const rings=[[-.233,.142,.095,0],[-.226,.149,.099,0],[-.17,.17,.109,.003],[-.085,.207,.122,0],[.005,.218,.127,-.004],[.073,.218,.118,-.009],[.110,.195,.098,-.007],[.137,.151,.078,-.003],[.151,.067,.054,0]];
  add(group,loft(rings,{segments:64,subdivisions:6,power:.87,modify:(p,t,angle)=>{
   // One continuous rib-cage shell: shallow sternum, broad scapular plane.
   if(p.z>0){const chest=Math.exp(-Math.pow((p.y-.01)/.10,2));p.z+=.006*chest*(1-Math.exp(-Math.pow(p.x/.036,2)));}
   else p.z-=.006*Math.exp(-Math.pow((Math.abs(p.x)-.105)/.06,2)-Math.pow((p.y-.012)/.09,2));
   return p;
  }}),mat);
 }
}
function makePelvis(group,mat,variant){
 if(variant==='block'){
  add(group,taperedBox(.155,.193,-.087,.10,.105,.117),mat);
 }else{
  const rings=[[-.155,.136,.084,.003],[-.117,.16,.106,-.008],[-.055,.191,.129,-.012],[.025,.201,.132,-.009],[.079,.188,.118,-.001],[.095,.179,.113,0]];
  add(group,loft(rings,{segments:56,subdivisions:5,power:.79,modify:(p,t,angle)=>{
   // Raised lateral leg openings and low centre make a pelvic wedge, not an oval.
   p.y+=.113*Math.pow(1-t,3)*Math.pow(Math.abs(Math.cos(angle)),1.2);
   return p;
  }}),mat);
 }
}
function makeHand(group,d,mat,variant,pose=handPreset()){
 const block=variant==='block',side=d.id.endsWith('L')?1:-1;
 if(block)add(group,taperedBox(.039,.029,-.031,.055,.020,.018),mat);
 else add(group,loft([[-.032,.039,.018,.001],[-.016,.043,.021,0],[.011,.041,.022,0],[.037,.033,.021,0],[.058,.025,.018,0]],{segments:28,power:.72,subdivisions:5}),mat);
 const lengths=[.082,.071,.08,.075,.06];
 for(let i=0;i<5;i++){
  const finger=new THREE.Group();finger.userData={id:d.id,fingerIndex:i,fingerRoot:true};
  const x=i===0?side*.034:side*(2.5-i)*.0205;
  finger.position.set(x,i===0?.024:-.03,i===0?.012:0);
  finger.rotation.z=side*THREE.MathUtils.degToRad(pose.fingers[i].spread);if(i===0)finger.rotation.y=side*.4;
  group.add(finger);let parent=finger;
  for(let j=0;j<3;j++){
   const joint=new THREE.Group();joint.userData={id:d.id,fingerIndex:i,jointIndex:j};joint.rotation.x=THREE.MathUtils.degToRad(pose.fingers[i].curl[j]);parent.add(joint);
   const length=lengths[i]*[.45,.32,.23][j],radius=(i===0?.010:i===4?.0073:.0082)-j*.0007;
   if(block)box(joint,mat,[radius*1.8,length-.0015,radius*1.8],[0,-length/2,0]);
   else add(joint,loft([[-length/2,radius*.82,radius*.76],[-length/2+.002,radius*.94,radius*.91],[length/2-.002,radius,radius],[length/2,radius*.9,radius*.85]],{segments:16,subdivisions:3}),mat,[0,-length/2,0]);
   for(const mesh of joint.children)if(mesh.isMesh)Object.assign(mesh.userData,{fingerIndex:i,jointIndex:j});
   const end=new THREE.Group();end.position.y=-length;if(j===2)end.userData={fingerIndex:i,fingerTip:true};joint.add(end);parent=end;
  }
 }
}
function hexahedron(points){
 const faces=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]],data=[];for(const[a,b,c,e]of faces)for(const i of[a,c,b,a,e,c])data.push(...points[i]);const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(data,3));geo.computeVertexNormals();return geo;
}
// Foot and toes share one surface, cut flush at the ball of the foot. Rings are
// authored in the v3 foot frame and shifted into each v4 segment.
const FOOT_RINGS=[[-.119,.027,.028,-.025],[-.11,.045,.04,-.016],[-.074,.05,.065,.006],[-.032,.058,.059,0],[.025,.071,.041,-.02],[.06,.0738,.0333,-.027]];
const TOE_RINGS=[[.06,.0738,.0333,-.027],[.075,.075,.03,-.03],[.112,.066,.023,-.036],[.124,.053,.018,-.04]];
const V3_FOOT=[0,.085,.065];
function footLoft(rings,offset){
 const geo=loft(rings,{segments:40,subdivisions:5,power:.86}),pos=geo.attributes.position;
 for(let i=0;i<pos.count;i++){const z=pos.getY(i),y=Math.max(-.060,pos.getZ(i));pos.setXYZ(i,pos.getX(i)+offset[0],y+offset[1],z+offset[2]);}
 const ix=geo.index;for(let i=0;i<ix.count;i+=3){const b=ix.getX(i+1);ix.setX(i+1,ix.getX(i+2));ix.setX(i+2,b);}geo.computeVertexNormals();return geo;
}
function makeFoot(group,d,mat,variant){
 const o=[0,V3_FOOT[1]-d.p[1]/(d.visualScale?.[1]??1),V3_FOOT[2]-d.p[2]/(d.visualScale?.[2]??1)];
 if(variant==='block'){
  add(group,hexahedron([[-.061,-.058,-.118],[.061,-.058,-.118],[.0692,-.058,.06],[-.0692,-.058,.06],[-.058,.06,-.112],[.058,.06,-.112],[.067,-.0045,.06],[-.067,-.0045,.06]].map(p=>p.map((v,i)=>v+o[i]))),mat);
 }else add(group,footLoft(FOOT_RINGS,o),mat);
}
function makeToes(group,d,mat,variant){
 const o=[0,V3_FOOT[1]-d.p[1]/(d.visualScale?.[1]??1),V3_FOOT[2]-d.p[2]/(d.visualScale?.[2]??1)],s=d.id.endsWith('L')?1:-1;
 if(variant==='block'){
  add(group,hexahedron([[-.0692,-.058,.06],[.0692,-.058,.06],[.072,-.058,.12],[-.072,-.058,.12],[-.067,-.0045,.06],[.067,-.0045,.06],[.070,-.027,.12],[-.070,-.027,.12]].map(p=>p.map((v,i)=>v+o[i]))),mat);
  for(let i=0;i<5;i++)box(group,mat,[.021,.028,.034],[(i-2)*.026,-.043+o[1],.13+o[2]]);
 }else{
  add(group,footLoft(TOE_RINGS,o),mat);
  for(let i=0;i<5;i++){const x=(i-2)*.025,big=(s>0?i===4:i===0),length=big?.037:.026;sphere(group,mat,1,[x,-.038+o[1],.122+length*.30+o[2]],[big?.016:.0105,.017,length*.6]);}
 }
}
// Constructor ragdolls: tapered links with a sphere at each node (smooth) or
// tapered blocks (block variant). Geometry follows the link in its rest frame.
function makeCustom(group,d,mat,variant){
 const c=d.custom,block=variant==='block';
 if(c.root){if(c.shape==='sphere')block?box(group,mat,d.size.map(v=>v*2)):sphere(group,mat,d.size[0],[0,0,0]);else add(group,block?new THREE.BoxGeometry(...d.size.map(v=>v*2)):new RoundedBoxGeometry(...d.size.map(v=>v*2),3,Math.min(...d.size)*.45),mat);return;}
 const length=c.length,turn=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(...d.visualDirection).normalize());
 if(d.restFrame)turn.fromArray(d.restFrame);
 let geometry;
 if(c.shape==='sphere')geometry=block?new THREE.BoxGeometry(...d.size.map(v=>v*2)):new THREE.SphereGeometry(d.size[0],24,16);
 else if(!block&&c.shape==='box'){const w=c.r1*c.sx,z=c.r1*c.sz;geometry=new RoundedBoxGeometry(w*2,length,z*2,3,Math.min(w,z,length/2)*.45);}
 else if(block||c.shape==='box'){const w0=c.r0*(c.shape==='box'?c.sx:1),w1=c.r1*(c.shape==='box'?c.sx:1),z0=c.r0*(c.shape==='box'?c.sz:1),z1=c.r1*(c.shape==='box'?c.sz:1);geometry=taperedBox(w0,w1,-length/2,length/2,z0,z1);}
 else geometry=new THREE.CylinderGeometry(c.r1,c.r0,length,20,1);
 const mesh=add(group,geometry,mat);mesh.quaternion.copy(turn);
 if(!block&&c.shape==='capsule'){const end=sphere(group,mat,c.r1,new THREE.Vector3(0,length/2,0).applyQuaternion(turn).toArray());end.userData.id=d.id;}
}
export function createPartVisual(d,variant,mat,handPose){
 const group=new THREE.Group();group.userData.id=d.id;
 if(d.empty)return group;
 if(d.custom){makeCustom(group,d,mat,variant);if(d.custom.root&&d.restFrame)for(const child of group.children)child.quaternion.fromArray(d.restFrame);return group;}
 if(d.shape==='creatureBody'){sphere(group,mat,1,[0,0,0],d.size);for(const side of [-1,1])sphere(group,mat,.025,[side*d.size[0]*.6,d.size[1]*.2,d.size[2]*.85]);return group;}
 if(d.creature){const length=Math.hypot(...d.visualDirection),mesh=add(group,new THREE.CapsuleGeometry(d.size[0],Math.max(.001,length-d.size[0]),6,16),mat);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(...d.visualDirection).normalize());return group;}
 if(d.id==='head')makeHead(group,mat,variant);
 else if(d.id==='chest')makeTorso(group,mat,variant);
 else if(d.id==='pelvis')makePelvis(group,mat,variant);
 else if(d.id==='spine'){
  if(variant==='block')box(group,mat,[.14,.135,.14],[0,-.026,0]);
  else add(group,new THREE.CylinderGeometry(.109,.098,.143,40),mat,[0,-.026,0]);
 }
 else if(d.shape==='hand')makeHand(group,d,mat,variant,handPose);
 else if(d.shape==='foot')makeFoot(group,d,mat,variant);
 else if(d.shape==='toes')makeToes(group,d,mat,variant);
 else if(d.shape==='neck')makeNeck(group,mat,variant);
 else if(d.shape==='clavicle')makeClavicle(group,d,mat,variant);
 else makeLimb(group,d,mat,variant);
 const transverse=d.id==='chest'?.81:d.id==='pelvis'?.86:d.id==='spine'?.90:d.id==='head'?1:d.shape==='hand'?.93:d.shape==='foot'||d.shape==='toes'?.88:d.shape==='neck'||d.shape==='clavicle'?1:.88;
 // Shape width changes around each physical segment centre; pivots stay on the rig.
 for(const child of group.children){child.scale.x*=transverse;child.position.x*=transverse;}
 if(d.visualScale)group.scale.set(...d.visualScale);
 return group;
}
export function disposeVisual(group){group.traverse(o=>{o.geometry?.dispose();});}
