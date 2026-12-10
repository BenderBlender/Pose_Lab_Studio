import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
try {
 const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });
 const errors = [];
 page.on('pageerror', e => errors.push(e.message));
 await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
 await page.waitForFunction(() => window.poseStudio);
 await page.locator('#open-hands').click();
 const hand = () => page.evaluate(() => structuredClone(poseStudio.view.handPoses[poseStudio.handEditor.side]));
 for (const variant of ['anatomical', 'block']) {
  await page.selectOption('#model-variant', variant);
  for (const side of ['handL', 'handR']) {
   await page.selectOption('#hand-side', side);
   for (let finger = 0; finger < 5; finger++) {
    await page.locator('[data-hand-preset="open"]').click();
    const start = await hand();
    const p = await page.evaluate(finger => {
     const editor = poseStudio.handEditor;editor.render();
     const point = editor.screenPoint(editor.handles[finger].position), axis = editor.bendAxis(finger);
     return { x: point.x, y: point.y, dx: axis.x * 45, dy: axis.y * 45, camera: editor.camera.position.toArray() };
    }, finger);
    await page.mouse.move(p.x, p.y);await page.mouse.down();
    await page.mouse.move(p.x + p.dx, p.y + p.dy, { steps: 12 });
    const bent = await hand();
    assert.ok(bent.fingers[finger].curl.every(x => x > 25), `${variant} ${side} finger ${finger}`);
    for (let i = 0; i < 5; i++) if (i !== finger) assert.deepEqual(bent.fingers[i], start.fingers[i]);
    assert.deepEqual(await page.evaluate(() => poseStudio.handEditor.camera.position.toArray()), p.camera);
    assert.equal(await page.locator('#hand-finger').inputValue(), String(finger));
    await page.mouse.move(p.x, p.y, { steps: 12 });await page.mouse.up();
    assert.ok((await hand()).fingers[finger].curl.every(x => Math.abs(x) < 1e-5));
   }
  }
 }
 // A phalanx changes one joint; undo restores the whole gesture in one step.
 await page.locator('[data-hand-preset="open"]').click();
 const before = await hand();
 const p = await page.evaluate(async () => {
  const { Vector3 } = await import('/node_modules/three/build/three.module.js');
  const editor = poseStudio.handEditor;editor.camera.position.set(0, -.022, .34);editor.controls.target.set(0, -.022, 0);editor.controls.update();editor.render();
  let mesh;editor.model.traverse(o => { if (o.isMesh && o.userData.fingerIndex === 2 && o.userData.jointIndex === 0) mesh = o; });
  const point = editor.screenPoint(mesh.getWorldPosition(new Vector3())), axis = editor.bendAxis(2);
  return { x: point.x, y: point.y, dx: axis.x * 30, dy: axis.y * 30, hit: editor.pickFinger(point.x, point.y) };
 });
 assert.deepEqual(p.hit, { finger: 2, joint: 0 });
 await page.mouse.move(p.x, p.y);await page.mouse.down();await page.mouse.move(p.x + p.dx, p.y + p.dy, { steps: 10 });await page.mouse.up();
 const after = await hand();
 assert.ok(after.fingers[2].curl[0] > 25);assert.equal(after.fingers[2].curl[1], 0);assert.equal(after.fingers[2].curl[2], 0);
 await page.locator('#undo').click();assert.deepEqual(await hand(), before);
 await page.locator('#redo').click();assert.deepEqual(await hand(), after);
 for (const twist of [-150, 150]) {
  await page.locator('[data-wrist="1"]').fill(String(twist));
  await page.locator('[data-wrist="1"]').dispatchEvent('change');
  assert.equal(Number(await page.locator('[data-wrist="1"]').inputValue()), twist);
  const actual = await page.evaluate(async () => {
   const { jointAngles } = await import('/src/scene-commands.js');
   return jointAngles(poseStudio.rig.snapshot(), poseStudio.handEditor.side, poseStudio.rig.defs)[1];
  });
  assert.ok(Math.abs(actual - twist) < 1e-4);
 }
 const cameraBefore = await page.evaluate(() => poseStudio.handEditor.camera.position.toArray());
 const handBeforeOrbit = await hand();
 const preview = await page.locator('#hand-preview').boundingBox();
 await page.mouse.move(preview.x + preview.width / 2, preview.y + preview.height / 2);
 await page.mouse.down({ button: 'right' });await page.mouse.move(preview.x + preview.width / 2 + 25, preview.y + preview.height / 2, { steps: 5 });await page.mouse.up({ button: 'right' });
 assert.notDeepEqual(await page.evaluate(() => poseStudio.handEditor.camera.position.toArray()), cameraBefore);
 assert.deepEqual(await hand(), handBeforeOrbit);
 await page.selectOption('#model-variant', 'anatomical');
 await page.screenshot({ path: 'artifacts/hand-direct-control-2560.png' });
 assert.deepEqual(errors, []);
 console.log('PASS: drag and reverse every fingertip on both hands and both models; individual phalanx; sliders; camera isolation; one-step undo/redo; wrist ±150°; no browser errors.');
} finally { await browser.close(); }
