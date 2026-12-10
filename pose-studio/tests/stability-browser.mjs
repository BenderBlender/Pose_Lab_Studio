import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
try {
 const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });
 const errors = [], results = [];
 page.on('pageerror', e => errors.push(e.message));
 await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
 await page.waitForFunction(() => window.poseStudio);
 await page.selectOption('#character-profile', 'octopus');
 await page.locator('#character-add').click();
 await page.evaluate(() => {
  const { project, view, rig } = poseStudio;
  project.removeActor('actor-1');
  rig.setPreset('neutral');
  rig.togglePin('pelvis');
  view.controls.target.set(0, .3, 0);
  view.camera.position.set(2.5, 2.4, 3);
  view.controls.update();
 });
 await page.waitForTimeout(200);
 const xy = await page.evaluate(() => {
  const view = poseStudio.view, p = view.project('limb2_5'), rect = view.renderer.domElement.getBoundingClientRect();
  return { x: p.x + rect.x, y: p.y + rect.y };
 });
 await page.mouse.move(xy.x, xy.y);
 await page.mouse.down();
 assert.equal(await page.evaluate(() => !!poseStudio.rig.drag), true);
 await page.mouse.move(xy.x - 60, xy.y - 140, { steps: 30 });
 const held = await page.evaluate(() => {
  const rig = poseStudio.rig;
  let speed = 0;
  for (let i = 0; i < 1200; i++) {
   rig.step();
   if (i >= 1080) speed = Math.max(speed, ...[...rig.parts.values()].map(p => Math.hypot(...Object.values(p.body.angvel()))));
  }
  poseStudio.view.sync();
  return { speed, error: rig.maxJointError(), selected: rig.drag.id };
 });
 assert.ok(held.speed < .1, JSON.stringify(held));
 assert.ok(held.error < .002);
 results.push({ scenario: 'mouse drag held steady', ...held });
 await page.screenshot({ path: 'artifacts/physics-octopus-drag-2560.png' });
 await page.mouse.up();
 await page.evaluate(() => { poseStudio.rig.clearPins(); });
 await page.locator('[data-mode="physics"]').click();
 const fallen = await page.evaluate(() => {
  const rig = poseStudio.rig;
  let speed = 0;
  for (let i = 0; i < 1800; i++) {
   rig.step();
   if (i >= 1680) speed = Math.max(speed, ...[...rig.parts.values()].map(p => Math.hypot(...Object.values(p.body.angvel()))));
  }
  rig.paused = true;
  poseStudio.view.sync();
  return { speed, error: rig.maxJointError(), sleeping: [...rig.parts.values()].filter(p => p.body.isSleeping()).length };
 });
 assert.ok(fallen.speed < .1, JSON.stringify(fallen));
 results.push({ scenario: 'physics after mouse posing', ...fallen });
 await page.screenshot({ path: 'artifacts/physics-octopus-settled-2560.png' });
 await page.evaluate(() => {
  const view = poseStudio.view;
  view.camera.position.set(0, 3.8, .01);
  view.controls.target.set(0, 0, 0);
  view.controls.update();
 });
 await page.waitForTimeout(150);
 await page.screenshot({ path: 'artifacts/physics-octopus-top-2560.png' });
 assert.deepEqual(errors, []);
 await writeFile('artifacts/physics-stability-check.json', JSON.stringify({ results, errors }, null, 2));
 console.log(JSON.stringify(results, null, 2));
} finally { await browser.close(); }
