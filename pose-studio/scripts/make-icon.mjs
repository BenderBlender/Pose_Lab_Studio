// App icon for the desktop build: the studio favicon (lime tile with «P»)
// rendered at every Windows size and packed into desktop/icon.ico (PNG
// entries, Windows Vista and newer) plus desktop/icon.png at 512 px.
// Usage: npm run desktop:icon
import {chromium} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const svg=size=>`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2fa9d"/><stop offset="1" stop-color="#c6ec6f"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#g)"/><path d="M21 47V17h13.5a9.5 9.5 0 0 1 0 19H21" fill="none" stroke="#202722" stroke-width="6.4" stroke-linejoin="round"/></svg>`;
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({deviceScaleFactor:1});
const render=async size=>{await page.setViewportSize({width:size,height:size});await page.setContent(`<html><body style="margin:0;background:transparent">${svg(size)}</body></html>`);return page.screenshot({omitBackground:true,clip:{x:0,y:0,width:size,height:size}});};
const sizes=[16,20,24,32,40,48,64,128,256],images=[];
for(const size of sizes)images.push(await render(size));
await writeFile(path.join(root,'desktop','icon.png'),await render(512));
await browser.close();
// ICONDIR, one ICONDIRENTRY per size, then the PNG data.
const header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(0,0);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);
let offset=header.length;
sizes.forEach((size,i)=>{const e=6+16*i;header.writeUInt8(size>=256?0:size,e);header.writeUInt8(size>=256?0:size,e+1);header.writeUInt8(0,e+2);header.writeUInt8(0,e+3);header.writeUInt16LE(1,e+4);header.writeUInt16LE(32,e+6);header.writeUInt32LE(images[i].length,e+8);header.writeUInt32LE(offset,e+12);offset+=images[i].length;});
await writeFile(path.join(root,'desktop','icon.ico'),Buffer.concat([header,...images]));
console.log('desktop/icon.ico:',sizes.join(', '),'px');
