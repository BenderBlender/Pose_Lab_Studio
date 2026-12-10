import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion } from 'three';
import { Ragdoll } from '../src/physics.js';
import { characterConfig, characterDefinition } from '../src/characters.js';
import { setJointPose } from '../src/scene-commands.js';

const angularSpeed = rig => Math.max(...[...rig.parts.values()].map(p => new Vector3().copy(p.body.angvel()).length()));
const create = (profile, options) => Ragdoll.create(characterDefinition(characterConfig(profile, options)));

test('creatures settle with self collisions and joint limits enabled', async () => {
 for (const profile of ['octopus', 'spider']) {
  const rig = await create(profile);
  try {
   rig.setMode('physics');
   let lateSpeed = 0;
   for (let i = 0; i < 1200; i++) {
    rig.step();
    if (i >= 1080) lateSpeed = Math.max(lateSpeed, angularSpeed(rig));
   }
   // Finite transforms and intact anchors alone don't detect self-excited jitter.
   assert.ok(lateSpeed < .1, `${profile}: residual angular speed ${lateSpeed}`);
   assert.ok(rig.maxJointError() < .002, profile);
  } finally { rig.dispose(); }
 }
});

test('off-centre dragging settles, preserves pins and freezes on release', async () => {
 for (const profile of ['adult', 'child', 'octopus', 'spider']) {
  const rig = await create(profile);
  try {
   rig.togglePin('pelvis');
   const pin = { ...rig.parts.get('pelvis').body.translation() };
   const part = [...rig.parts.values()].at(-1);
   const offset = new Vector3(...(part.def.visualDirection ?? [0, part.def.size[1], 0])).multiplyScalar(.4);
   const point = new Vector3().copy(part.body.translation()).add(offset);
   rig.beginDrag(part.def.id, point);
   rig.drag.target.add(new Vector3(.15, .3, .15));
   let lateSpeed = 0;
   for (let i = 0; i < 1200; i++) {
    rig.step();
    if (i >= 1080) lateSpeed = Math.max(lateSpeed, angularSpeed(rig));
   }
   const heldPoint = rig.drag.local.clone().applyQuaternion(new Quaternion().copy(part.body.rotation())).add(part.body.translation());
   assert.ok(lateSpeed < .1, `${profile}: held angular speed ${lateSpeed}`);
   assert.ok(heldPoint.distanceTo(rig.drag.target) < .12, profile);
   assert.ok(rig.maxJointError() < .002, profile);
   assert.deepEqual({ ...rig.parts.get('pelvis').body.translation() }, pin);
   rig.endDrag();
   const released = rig.snapshot();
   for (let i = 0; i < 120; i++) rig.step();
   assert.deepEqual(rig.snapshot(), released);
  } finally { rig.dispose(); }
 }
});

test('custom creature proportions do not sustain explosive angular oscillations', async () => {
 for (const profile of ['octopus', 'spider']) for (const scale of [.5, 1.6]) {
  const rig = await create(profile, { scale, width: scale });
  try {
   rig.setMode('physics');
   let lateSpeed = 0;
   for (let i = 0; i < 1800; i++) {
    rig.step();
    if (i >= 1680) lateSpeed += angularSpeed(rig) / 120;
   }
   assert.ok(lateSpeed < 1, `${profile}, scale ${scale}: ${lateSpeed}`);
   assert.ok(rig.maxJointError() < .002, profile);
  } finally { rig.dispose(); }
 }
});

test('creature rotation limits are exposed and respected by assistant joint commands', async () => {
 const rig = await create('octopus');
 try {
  assert.deepEqual(rig.schema.joints.find(j => j.id === 'limb1_1').limitsDegrees, { rotationAngle: 100 });
  assert.doesNotThrow(() => setJointPose(rig.snapshot(), 'limb1_1', [0, 95, 0], rig.defs));
  assert.throws(() => setJointPose(rig.snapshot(), 'limb1_1', [0, 120, 0], rig.defs), /Угол/);
 } finally { rig.dispose(); }
});
