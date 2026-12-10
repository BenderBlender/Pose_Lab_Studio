// «Тело»: man / woman / child proportions on the standard mannequin rig.
import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {PARTS} from '../src/rig.js';import {Ragdoll} from '../src/physics.js';
import {humanParts,defaultBody,typicalBody,validateBody,bodyFromProfile,REF} from '../src/body-model.js';
import {characterDefinition,characterConfig} from '../src/characters.js';
import {createPartVisual} from '../src/models.js';
const material=new THREE.MeshStandardMaterial();
function visualBox(parts,variant='anatomical'){const box=new THREE.Box3();for(const d of parts){const g=createPartVisual(d,variant,material);g.position.set(...d.p);g.updateMatrixWorld(true);box.union(new THREE.Box3().setFromObject(g));}return box;}
const headHeight=parts=>{const d=parts.find(p=>p.id==='head'),g=createPartVisual(d,'anatomical',material);g.position.set(...d.p);g.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(g);return b.max.y-b.min.y;};

test('a 190 cm man with default sliders is exactly the reference rig',()=>{
 const {parts,rootScale}=humanParts(PARTS,{...defaultBody('male'),height:REF.height});
 for(const d of parts){const ref=PARTS.find(p=>p.id===d.id);for(const key of ['p','anchor','size'])if(ref[key])ref[key].forEach((v,i)=>assert.ok(Math.abs(d[key][i]-v)<1e-9,`${d.id}.${key}`));assert.ok(Math.abs(d.mass-ref.mass)<1e-3,d.id);}
 assert.ok(Math.abs(rootScale-1)<1e-9);
});

test('man, woman and children reach their height and head proportion',()=>{
 for(const [label,body] of [['man',defaultBody('male')],['woman',defaultBody('female')],['1 year',defaultBody('child',{age:1})],['6 years',defaultBody('child',{age:6})],['12 year girl',defaultBody('child',{age:12,sex:'female'})],['tall man',{...defaultBody('male'),height:2.05}]]){
  const {parts}=humanParts(PARTS,body),box=visualBox(parts),height=box.max.y,units=height/headHeight(parts),t=typicalBody(body.type,body.sex,body.age);
  assert.ok(Math.abs(height-body.height)<.03,`${label}: ${height.toFixed(3)} vs ${body.height}`);
  assert.ok(Math.abs(units-t.headUnits)<.25,`${label}: ${units.toFixed(2)} heads vs ${t.headUnits}`);
 }
 // A toddler has relatively shorter legs than an adult.
 const ratio=b=>{const {parts}=humanParts(PARTS,b);return parts.find(d=>d.id==='thighL').anchor[1]/b.height;};
 assert.ok(ratio(defaultBody('child',{age:1}))<ratio(defaultBody('child',{age:10}))&&ratio(defaultBody('child',{age:10}))<ratio(defaultBody('male'))+.01);
 // Women: narrower shoulders, wider hips than men of the same height.
 const width=(b,id)=>humanParts(PARTS,{...b,height:1.7}).parts.find(d=>d.id===id).size[0];
 assert.ok(width(defaultBody('female'),'chest')<width(defaultBody('male'),'chest'));assert.ok(width(defaultBody('female'),'pelvis')>width(defaultBody('male'),'pelvis'));
});

test('sliders change proportions and the rig stays connected in every preset',async()=>{
 const base=defaultBody('male'),measure=b=>{const {parts}=humanParts(PARTS,b);const y=id=>parts.find(d=>d.id===id);return {legs:y('thighL').anchor[1],arm:y('upperArmL').anchor[1]-y('handL').anchor[1],shoulders:y('upperArmL').anchor[0],head:y('head').size[1],thigh:y('thighL').size[0]};};
 const m=measure(base);
 assert.ok(measure({...base,legs:1.15}).legs>m.legs*1.04,'longer legs at the same height');assert.ok(measure({...base,arms:1.12}).arm>m.arm*1.08);assert.ok(Math.abs(measure({...base,shoulders:.85}).shoulders)<Math.abs(m.shoulders)*.9);
 assert.ok(measure({...base,head:1.2}).head>m.head*1.1);assert.ok(measure({...base,build:1.3}).thigh>m.thigh*1.2);
 for(const body of [defaultBody('child',{age:2}),{...defaultBody('female'),legs:1.2,arms:.85,neck:1.4},{...defaultBody('male'),build:1.45,shoulders:1.25,hips:.8,head:.8}]){
  const r=await Ragdoll.create(characterDefinition(characterConfig('adult',{body})));try{for(const name of ['neutral','contrapposto','seated','reach','kneel']){r.setPreset(name);assert.ok(r.maxJointError()<1e-5,name);}
   r.setPreset('neutral');const feet=Math.min(...['footL','footR'].map(id=>r.parts.get(id).body.translation().y-r.parts.get(id).def.size[1]));assert.ok(feet>-.01&&feet<.06,`feet on the floor: ${feet}`);
   r.setMode('physics');for(let i=0;i<240;i++)r.step();assert.ok(r.maxJointError()<.04);
  }finally{r.dispose();}
 }
});

test('body is validated, old profiles convert, creatures ignore it',()=>{
 assert.throws(()=>validateBody({type:'robot',height:1.7}));assert.throws(()=>validateBody({...defaultBody('male'),height:3}));assert.throws(()=>validateBody({...defaultBody('child'),age:30}));assert.throws(()=>validateBody({...defaultBody('male'),legs:2}));
 assert.equal(characterConfig('octopus',{body:defaultBody('male')}).body,undefined);assert.equal(characterConfig('adult',{body:defaultBody('female')}).body.type,'female');
 assert.equal(bodyFromProfile('adult',{height:REF.height}).height,REF.height);assert.equal(bodyFromProfile('child').type,'child');assert.equal(bodyFromProfile('woman').type,'female');
 const legacy=characterDefinition(characterConfig('adult')),body=characterDefinition(characterConfig('adult',{body:bodyFromProfile('adult',{height:REF.height})}));
 legacy.parts.forEach((d,i)=>assert.ok(Math.hypot(...d.p.map((v,j)=>v-body.parts[i].p[j]))<1e-9,d.id));
});
