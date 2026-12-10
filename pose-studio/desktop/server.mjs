// Built-in studio server of the desktop build. It serves the built page and
// runs the same /api middlewares as the Vite dev server (assistant, model
// import, UniMate), so the page works exactly as in development. It listens on
// 127.0.0.1 only and answers only its own Host, so a web page open in a
// browser cannot reach it by DNS rebinding.
import http from 'node:http';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import path from 'node:path';

const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.wasm':'application/wasm','.gltf':'model/gltf+json','.glb':'model/gltf-binary','.bin':'application/octet-stream','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.zip':'application/zip','.mp4':'video/mp4'};

async function serveFile(root,req,res){
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{Allow:'GET, HEAD'});res.end();return;}
 let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://studio').pathname);}catch{res.writeHead(400);res.end();return;}
 if(pathname.endsWith('/'))pathname+='index.html';
 const file=path.join(root,pathname),rel=path.relative(root,file);
 let info=null;if(rel&&!rel.startsWith('..')&&!path.isAbsolute(rel))try{info=await stat(file);}catch{}
 if(!info?.isFile()){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Не найдено');return;}
 res.writeHead(200,{'Content-Type':TYPES[path.extname(file).toLowerCase()]??'application/octet-stream','Content-Length':info.size,'Cache-Control':pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache','X-Content-Type-Options':'nosniff'});
 if(req.method==='HEAD'){res.end();return;}
 createReadStream(file).on('error',()=>res.destroy()).pipe(res);
}

// plugins: Vite plugin objects; each gets a minimal stand-in for the Vite
// server (middlewares.use, ws.send, httpServer). ports: tried in order; the
// first free one wins, and a random port is the last resort.
export async function startServer({root,plugins,ports,log=()=>{}}){
 const stack=[];let hosts=new Set();
 const server=http.createServer((req,res)=>{
  if(!hosts.has(req.headers.host??'')){res.writeHead(403);res.end();return;}
  let i=0;
  const next=error=>{
   if(error){log('server error',req.method,req.url,error?.stack??String(error));if(!res.headersSent)res.writeHead(500);res.end();return;}
   const handler=stack[i++];if(!handler){serveFile(root,req,res).catch(next);return;}
   try{const result=handler(req,res,next);if(result?.catch)result.catch(next);}catch(e){next(e);}
  };
  next();
 });
 const vite={middlewares:{use:fn=>stack.push(fn)},ws:{send:()=>{}},httpServer:server};
 for(const plugin of plugins)plugin.configureServer?.(vite);
 const listen=port=>new Promise((resolve,reject)=>{
  const fail=error=>{server.off('listening',done);reject(error);},done=()=>{server.off('error',fail);resolve(server.address().port);};
  server.once('error',fail);server.once('listening',done);server.listen(port,'127.0.0.1');
 });
 for(const wanted of [...ports,0]){
  try{
   const port=await listen(wanted);hosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);
   if(port!==ports[0])log(`port ${ports[0]} is busy, using ${port}`);
   return {origin:`http://127.0.0.1:${port}`,port,close:()=>new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.();})};
  }catch(error){if(error.code!=='EADDRINUSE'&&error.code!=='EACCES')throw error;}
 }
}
