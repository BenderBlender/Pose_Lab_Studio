// Earlier builds saved UTF-8 text decoded as a Windows code page. Repair only
// known generated labels so intentional custom names remain exactly as entered.
const generatedLabels = ['Персонаж', 'Взрослый', 'Ребёнок', 'Подросток', 'Девушка', 'Высокий', 'Крепкий', 'Спрут', 'Паук', 'Жест · движение рук'];
const legacyLabels = new Map();
const encoder = new TextEncoder();
const decoders = ['windows-1251', 'windows-1252'].map(name => new TextDecoder(name));
for (const label of generatedLabels) {
 let previous = [label];
 for (let depth = 0; depth < 3; depth++) {
  previous = previous.flatMap(value => decoders.map(decoder => decoder.decode(encoder.encode(value))));
  for (const damaged of previous) legacyLabels.set(damaged, label);
 }
}

export function repairLegacyLabel(value) {
 if (typeof value !== 'string') return value;
 const suffix = value.match(/ \d+$/)?.[0] ?? '';
 const label = suffix ? value.slice(0, -suffix.length) : value;
 return legacyLabels.has(label) ? legacyLabels.get(label) + suffix : value;
}
