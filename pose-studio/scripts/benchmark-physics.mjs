import {performance} from 'node:perf_hooks';
import {writeFileSync} from 'node:fs';
import {Vector3} from 'three';
import {Ragdoll} from '../src/physics.js';
import {characterConfig,characterDefinition} from '../src/characters.js';
const results=[];
for(const profile of ['adult','octopus','spider']) for(const contacts of ['all','environment','off']) {
 const samples=[];
 for(let run=0;run<4;run++) {
  const r=await Ragdoll.create(characterDefinition(characterConfig(profile)));
  if(r.setCollisionMode)r.setCollisionMode(contacts);else {r.setCollision(contacts==='all');if(contacts==='off')for(const p of r.parts.values())p.collider.setCollisionGroups(0);}
  r.togglePin('pelvis');const part=[...r.parts.values()].at(-1);r.beginDrag(part.def.id,new Vector3().copy(part.body.translation()));
  for(let i=0;i<120;i++)r.step();
  const start=performance.now();
  for(let i=0;i<600;i++){r.drag.target.x+=Math.sin(i*.07)*.003;r.step();}
  if(run)samples.push((performance.now()-start)/600);
  r.dispose();
 }
 samples.sort((a,b)=>a-b);results.push({profile,contacts,msPerStep:Number(samples[1].toFixed(4)),msPer60HzFrame:Number((samples[1]*2).toFixed(4))});
}
const label=process.argv[2]??'current';writeFileSync(`artifacts/physics-${label}.json`,JSON.stringify(results,null,2));console.table(results);
