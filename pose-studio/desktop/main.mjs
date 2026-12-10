// POSE / LAB for Windows: one window with the studio, served by the built-in
// loopback server (desktop/server.mjs). Everything the studio keeps lives in
// %APPDATA%\POSE LAB: browser storage (autosave, pose slots, settings), models
// imported from files or Blender (library\user), the optional key file
// .env.local and logs\pose-lab.log for bug reports.
// Built by scripts/build-desktop.mjs; POSE_LAB_DATA_DIR overrides the data
// folder (tests use it so they never touch a tester's scenes).
import {app,BrowserWindow,dialog,session,shell} from 'electron';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {appendFileSync,mkdirSync,renameSync,statSync} from 'node:fs';
import {startServer} from './server.mjs';

const APP_ID='local.poselab.studio';
// The page origin includes the port, and browser storage is kept per origin:
// a fixed port keeps a tester's autosave between launches. 5173 is Vite's
// default, so the desktop build stays off it.
const PORTS=[5273,5274,5275,5276,5277,5278,5279];
const here=path.dirname(fileURLToPath(import.meta.url));
if(process.env.POSE_LAB_DATA_DIR)app.setPath('userData',path.resolve(process.env.POSE_LAB_DATA_DIR));
const data=app.getPath('userData'),logs=path.join(data,'logs'),logFile=path.join(logs,'pose-lab.log');

function log(...parts){
 try{
  mkdirSync(logs,{recursive:true});
  try{if(statSync(logFile).size>2*1024*1024)renameSync(logFile,logFile+'.old');}catch{}
  appendFileSync(logFile,`[${new Date().toISOString()}] ${parts.map(p=>typeof p==='string'?p:p instanceof Error?p.stack:JSON.stringify(p)).join(' ')}\n`);
 }catch{}
}
process.on('uncaughtException',error=>log('main error',error));
process.on('unhandledRejection',error=>log('main rejection',error));

// Read before the server modules load: where imported models go, where the
// optional Claude key file is, and that hints should talk about the app.
process.env.POSE_LAB_DESKTOP='1';
process.env.POSE_LAB_USER_DIR??=path.join(data,'library','user');
process.env.POSE_LAB_ENV_FILE??=path.join(data,'.env.local');

// WebGL on as many machines as possible, including old or blocklisted GPUs.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

let win=null,server=null;
const title=()=>`POSE / LAB · бета ${app.getVersion()}`;

function createWindow(origin){
 win=new BrowserWindow({width:1600,height:1000,minWidth:1024,minHeight:660,show:false,backgroundColor:'#1b211f',title:title(),autoHideMenuBar:true,
  webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,spellcheck:false}});
 win.setMenu(null);
 win.once('ready-to-show',()=>{win.maximize();win.show();});
 win.on('page-title-updated',e=>{e.preventDefault();win.setTitle(title());});
 const wc=win.webContents;
 // Links to the web open in the system browser; the window never leaves the studio.
 wc.setWindowOpenHandler(({url})=>{if(/^https?:\/\//i.test(url)&&!url.startsWith(origin+'/'))void shell.openExternal(url);return {action:'deny'};});
 wc.on('will-navigate',(e,url)=>{if(url.startsWith(origin+'/'))return;e.preventDefault();if(/^https?:\/\//i.test(url))void shell.openExternal(url);});
 wc.on('before-input-event',(e,input)=>{
  if(input.type!=='keyDown')return;
  if(input.key==='F12'){wc.toggleDevTools();e.preventDefault();}
  else if(input.key==='F11'){win.setFullScreen(!win.isFullScreen());e.preventDefault();}
 });
 wc.on('console-message',(event,...legacy)=>{
  const level=event.level??legacy[0],message=event.message??legacy[1],line=event.lineNumber??legacy[2],source=event.sourceId??legacy[3];
  // Shader compiler notes from ANGLE (THREE.WebGLProgram … warning X4122) are harmless noise.
  const text=String(message);if(/^THREE\.WebGLProgram: Program Info Log/.test(text)&&!/error/i.test(text))return;
  if(level==='warning'||level==='error'||level===2||level===3)log(`page ${level}:`,text.slice(0,2000),source?`(${source}:${line})`:'');
 });
 wc.on('render-process-gone',(_e,details)=>{
  log('page crashed',details);
  if(details.reason==='clean-exit')return;
  const choice=dialog.showMessageBoxSync(win,{type:'error',title:'POSE / LAB',message:'Студия неожиданно закрылась.',detail:'После перезагрузки откроется последняя автосохранённая сцена. Журнал: '+logFile,buttons:['Перезагрузить','Закрыть'],defaultId:0,cancelId:1});
  if(choice===0)wc.reload();else win.close();
 });
 win.on('unresponsive',()=>log('page unresponsive'));
 void win.loadURL(origin+'/');
}

// No top-level await: Electron finishes loading this module before it emits
// «ready», so awaiting «ready» here would wait forever.
async function start(){
 log(`start ${app.getVersion()} · Electron ${process.versions.electron} · Windows ${process.getSystemVersion?.()??''}`);
 try{
  const [{assistantPlugin},{unimatePlugin},{assetPlugin}]=await Promise.all([import('../assistant-server.js'),import('../unimate-server.js'),import('../asset-server.js')]);
  server=await startServer({root:path.join(here,'web'),plugins:[assistantPlugin(),unimatePlugin(),assetPlugin()],ports:PORTS,log});
  log('server',server.origin);
 }catch(error){
  log('server failed',error);
  dialog.showErrorBox('POSE / LAB','Не удалось запустить встроенный сервер студии.\n\n'+(error?.message??error)+'\n\nЖурнал: '+logFile);
  app.exit(1);
 }
 // Only what the studio uses: clipboard for «Вручную», fullscreen, pointer lock in flight.
 const allowed=new Set(['clipboard-read','clipboard-sanitized-write','fullscreen','pointerLock']);
 session.defaultSession.setPermissionRequestHandler((_wc,permission,callback)=>callback(allowed.has(permission)));
 session.defaultSession.setPermissionCheckHandler((_wc,permission)=>allowed.has(permission));
 // «Сохранить» and exports ask where to save, starting in Documents.
 session.defaultSession.on('will-download',(_e,item)=>{
  item.setSaveDialogOptions({title:'Сохранить файл',defaultPath:path.join(app.getPath('documents'),item.getFilename())});
  item.once('done',(_d,state)=>{if(state!=='completed'&&state!=='cancelled')log('download',state,item.getFilename());});
 });
 if(server)createWindow(server.origin);
}

if(!app.requestSingleInstanceLock())app.quit();
else{
 app.on('second-instance',()=>{if(!win)return;if(win.isMinimized())win.restore();win.focus();});
 app.on('window-all-closed',()=>app.quit());
 app.on('before-quit',()=>{void server?.close();});
 app.setAppUserModelId(APP_ID);
 app.whenReady().then(start).catch(error=>{log('start failed',error);dialog.showErrorBox('POSE / LAB','Студия не запустилась.\n\n'+(error?.message??error)+'\n\nЖурнал: '+logFile);app.exit(1);});
}
