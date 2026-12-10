import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion } from 'three';
import { Ragdoll } from '../src/physics.js';
import { jointAngles, setJointPose } from '../src/scene-commands.js';

test('both wrists preserve bend and deviation through a full axial half-turn', async () => {
 const rig = await Ragdoll.create();
 try {
  for (const side of ['handL', 'handR']) for (const twist of [-180, -150, -91, -90, 90, 91, 150, 180]) {
   const wanted = [35, twist, 15];
   const pose = setJointPose(rig.snapshot(), side, wanted, rig.defs);
   const angles = jointAngles(pose, side, rig.defs);
   assert.ok(Math.abs(angles[0] - wanted[0]) < 1e-5);
   assert.ok(Math.abs(angles[2] - wanted[2]) < 1e-5);
   assert.ok(Math.abs(angles[1] - twist) < 1e-5);
   rig.restore(pose);
   assert.ok(rig.maxJointError() < 1e-5);
   // Isolate the rotational limiter: a legal pose must not kick the wrist back.
   for (const p of rig.parts.values()) if (p.def.id !== side) rig.togglePin(p.def.id);
   rig.setCollision(false);rig.frozen = false;
   const initial = new Quaternion().copy(rig.parts.get(side).body.rotation());
   for (let i = 0; i < 120; i++) rig.step();
   assert.ok(initial.angleTo(new Quaternion().copy(rig.parts.get(side).body.rotation())) < .002, `${side}, ${twist}`);
   rig.clearPins();
  }
 } finally { rig.dispose(); }
});
