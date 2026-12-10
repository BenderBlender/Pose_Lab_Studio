// Windows build for testers: builds the page, assembles the app in
// .desktop-app (built page + built-in server bundled with the Electron main
// process) and packs a one-click installer into release/.
// Usage: npm run desktop            installer release/POSE-LAB-Setup-<version>.exe
//        npm run desktop -- --dir   only release/win-unpacked (quick check)
// Only CC0 library packs are shipped: the Quaternius Asset License (QAL) of
// the monsters pack forbids passing the asset files on, so it is left out.
// .env.local and the user's Blender imports (public/library/user) never get in.
import {build} from 'vite';
import {build as pack,Platform,Arch} from 'electron-builder';
import {copyFile,cp,mkdir,readFile,rm,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const stage=path.join(root,'.desktop-app'),web=path.join(stage,'web'),out=path.join(root,'release');
const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
const dirOnly=process.argv.includes('--dir');
const step=text=>console.log('\n» '+text);

step('Страница студии (vite build)');
await build({root,logLevel:'warn'});

step('Сборка приложения в .desktop-app');
await rm(stage,{recursive:true,force:true});await mkdir(stage,{recursive:true});
const dist=path.join(root,'dist'),library=path.join(dist,'library');
const catalog=JSON.parse(await readFile(path.join(library,'catalog.json'),'utf8'));
const shipped=new Set(catalog.packs.filter(p=>p.license==='CC0').map(p=>p.id));
for(const p of catalog.packs.filter(p=>!shipped.has(p.id)))console.log(`  без пака «${p.name}» (${p.license}): лицензия запрещает раздавать сами файлы`);
await cp(dist,web,{recursive:true,filter:src=>{
 const rel=path.relative(library,src);if(rel.startsWith('..')||path.isAbsolute(rel)||rel==='')return true;
 const top=rel.split(path.sep)[0];return top==='catalog.json'||shipped.has(top);
}});
const items=catalog.items.filter(i=>shipped.has(i.pack));
await writeFile(path.join(web,'library','catalog.json'),JSON.stringify({...catalog,packs:catalog.packs.filter(p=>shipped.has(p.id)),items}));
console.log(`  библиотека: ${items.length} из ${catalog.items.length} моделей`);
for(const name of ['.env','.env.local'])if(await stat(path.join(web,name)).catch(()=>null))throw new Error(name+' попал в сборку');
// Electron main process with the studio server, three.js and the scene
// validators bundled into it: the app needs no node_modules.
await build({configFile:false,root,logLevel:'warn',publicDir:false,
 build:{ssr:path.join(root,'desktop','main.mjs'),outDir:stage,emptyOutDir:false,target:'node22',minify:false,copyPublicDir:false,
  rolldownOptions:{external:['electron'],output:{format:'es',entryFileNames:'main.js',chunkFileNames:'chunks/[name]-[hash].js'}}},
 ssr:{noExternal:true}});
await writeFile(path.join(stage,'package.json'),JSON.stringify({name:'pose-lab',productName:'POSE LAB',version:pkg.version,description:'POSE / LAB — студия поз с физикой',author:'POSE / LAB',private:true,type:'module',main:'main.js'},null,1));

step(dirOnly?'Папка приложения (release/win-unpacked)':'Установщик (release)');
const version=pkg.version;
await pack({projectDir:root,targets:Platform.WINDOWS.createTarget(dirOnly?'dir':'nsis',Arch.x64),config:{
 appId:'local.poselab.studio',productName:'POSE LAB',copyright:'POSE / LAB',
 electronVersion:pkg.devDependencies.electron,
 directories:{app:stage,output:out,buildResources:path.join(root,'desktop')},
 files:['**/*','!**/node_modules{,/**}'],asar:true,compression:'normal',npmRebuild:false,nodeGypRebuild:false,
 win:{icon:path.join(root,'desktop','icon.ico'),executableName:'POSE LAB'},
 nsis:{oneClick:true,perMachine:false,createDesktopShortcut:'always',createStartMenuShortcut:true,shortcutName:'POSE LAB',runAfterFinish:true,
  deleteAppDataOnUninstall:false,differentialPackage:false,artifactName:'POSE-LAB-Setup-${version}.${ext}',installerLanguages:['ru_RU'],language:'1049',uninstallDisplayName:'POSE LAB ${version}'},
}});
await copyFile(path.join(root,'desktop','ДЛЯ ТЕСТЕРОВ.txt'),path.join(out,'ДЛЯ ТЕСТЕРОВ.txt'));
if(!dirOnly){const file=path.join(out,`POSE-LAB-Setup-${version}.exe`),size=(await stat(file)).size;console.log(`\nГотово: ${file} · ${(size/1048576).toFixed(0)} МБ`);}
else console.log('\nГотово: '+path.join(out,'win-unpacked','POSE LAB.exe'));
