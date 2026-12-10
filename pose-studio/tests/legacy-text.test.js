import test from 'node:test';
import assert from 'node:assert/strict';
import { repairLegacyLabel } from '../src/legacy-text.js';

test('repairs saved generated labels without renaming custom characters', () => {
 const damage = (text, encoding) => new TextDecoder(encoding).decode(new TextEncoder().encode(text));
 for (const name of ['Персонаж 1', 'Взрослый 1', 'Ребёнок 3', 'Спрут 2', 'Жест · движение рук']) {
  assert.equal(repairLegacyLabel(name), name);
  for (const encoding of ['windows-1251', 'windows-1252']) {
   let broken = name;
   for (let i = 0; i < 3; i++) {
    broken = damage(broken, encoding);
    assert.equal(repairLegacyLabel(broken), name);
   }
  }
 }
 for (const name of ['Роман 1', 'Сергей', 'Герой · дубль 2', 'Alice', 'Robot Р2', 'Рџ специально', 'Спрут Семён']) assert.equal(repairLegacyLabel(name), name);
});
