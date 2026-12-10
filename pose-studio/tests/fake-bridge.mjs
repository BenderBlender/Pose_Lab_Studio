// Stand-in for the Codex API Bridge (Start-Bridge.cmd): answers /v1/models and
// /v1/chat/completions in JSON mode with a fixed ragdoll or scene reply, so the
// studio's bridge provider can be exercised without a Codex login.
// Usage: node tests/fake-bridge.mjs [port]
import http from 'node:http';
const port=Number(process.argv[2]??8799);
const ragdoll={message:'Собрал краба (тестовый мост)',name:'Краб с моста',nodes:[
 {id:'pelvis',label:'Панцирь',parent:'',p:[0,.2,0],r:.12,shape:'box',body:true,joint:'ball',limit:0,hingeAxis:'x',hingeMin:0,hingeMax:0,sx:2,sz:1.2,color:''},
 {id:'legBaseL',label:'',parent:'pelvis',p:[-.2,.2,0],r:.03,shape:'capsule',body:false,joint:'ball',limit:0,hingeAxis:'x',hingeMin:0,hingeMax:0,sx:1,sz:1,color:''},
 {id:'legL',label:'Левая нога',parent:'legBaseL',p:[-.5,.05,0],r:.025,shape:'capsule',body:true,joint:'ball',limit:60,hingeAxis:'x',hingeMin:0,hingeMax:0,sx:1,sz:1,color:''},
 {id:'legBaseR',label:'',parent:'pelvis',p:[.2,.2,0],r:.03,shape:'capsule',body:false,joint:'ball',limit:0,hingeAxis:'x',hingeMin:0,hingeMax:0,sx:1,sz:1,color:''},
 {id:'legR',label:'Правая нога',parent:'legBaseR',p:[.5,.05,0],r:.025,shape:'capsule',body:true,joint:'ball',limit:60,hingeAxis:'x',hingeMin:0,hingeMax:0,sx:1,sz:1,color:''}]};
const scene={message:'Поза сброшена (тестовый мост)',actions:[{type:'preset',target:'',value:'neutral',vector:[0,0,0],amount:0}]};
http.createServer((req,res)=>{
 res.setHeader('content-type','application/json');
 if(req.headers.authorization!=='Bearer codex-local'){res.statusCode=401;res.end(JSON.stringify({error:{message:'bad key'}}));return;}
 if(req.method==='GET'&&req.url.endsWith('/models')){res.end(JSON.stringify({object:'list',data:[{id:'codex'}]}));return;}
 if(req.method==='POST'&&req.url.endsWith('/chat/completions')){let body='';req.on('data',c=>body+=c);req.on('end',()=>{const data=JSON.parse(body);const system=data.messages[0]?.content??'';const reply=/ZSphere/i.test(system)?ragdoll:scene;globalThis.lastRequest=data;res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify(reply)},finish_reason:'stop'}]}));});return;}
 res.statusCode=404;res.end('{}');
}).listen(port,'127.0.0.1',()=>console.log('fake bridge on',port));
