import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
try {
 const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
 const errors = [];page.on('pageerror', e => errors.push(e.message));
 await page.goto('http://127.0.0.1:5173/');await page.waitForFunction(() => window.poseStudio);
 const original = await page.evaluate(() => {
  const { project } = poseStudio;
  const actor = project.addActor('octopus');actor.name = 'Мой спрут';
  const scene = project.export();
  const damage = text => new TextDecoder('windows-1251').decode(new TextEncoder().encode(text));
  scene.actors[0].name = damage('Персонаж 1');scene.actors[0].motion.name = damage('Жест · движение рук');
  scene.activeActor = 'actor-1';
  localStorage.setItem('pose-lab-scene-session-v1', JSON.stringify(scene));
  return scene;
 });
 // Seed after the old page's unload autosave, before the editor boots.
 await page.addInitScript(scene => localStorage.setItem('pose-lab-scene-session-v1', JSON.stringify(scene)), original);
 await page.reload();await page.waitForFunction(() => window.poseStudio);
 assert.equal(await page.locator('#character-active option:checked').textContent(), 'Персонаж 1');
 assert.equal(await page.locator('#character-name').inputValue(), 'Персонаж 1');
 assert.equal(await page.locator('.model-card strong').textContent(), 'Персонаж 1');
 const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pose-lab-scene-session-v1')));
 assert.equal(saved.actors[0].name, 'Персонаж 1');assert.equal(saved.actors[0].motion.name, 'Жест · движение рук');
 assert.equal(saved.actors[1].name, 'Мой спрут');
 // Compare persisted input at double precision: restoration may round through Rapier f32.
 for (let i = 0; i < original.actors.length; i++) {
  assert.equal(saved.actors[i].pose.parts.length, original.actors[i].pose.parts.length);
  for (let j = 0; j < original.actors[i].pose.parts.length; j++) {
   const a = original.actors[i].pose.parts[j], b = saved.actors[i].pose.parts[j];
   assert.equal(a.pinned, b.pinned);
   for (const key of ['p', 'q']) a[key].forEach((v, k) => assert.ok(Math.abs(v - b[key][k]) < 1e-5));
  }
 }
 await page.screenshot({ path: 'artifacts/text-encoding-fixed.png' });
 assert.deepEqual(errors, []);
 console.log('PASS: legacy session names repaired in UI and storage; custom name, poses and pins preserved.');
} finally { await browser.close(); }
