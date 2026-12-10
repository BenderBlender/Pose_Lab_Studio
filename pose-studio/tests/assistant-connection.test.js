import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { checkCodexConnection } from '../assistant-server.js';

function processDouble(complete) {
 const child = new EventEmitter();
 child.stdout = new EventEmitter();child.stderr = new EventEmitter();child.killed = false;
 child.kill = () => { child.killed = true; };
 queueMicrotask(() => complete?.(child));
 return child;
}
test('assistant distinguishes a usable login from a server that cannot see credentials', async () => {
 for (const ready of [true, false]) {
  const result = await checkCodexConnection({ spawnProcess: (_exe, args, options) => {
   assert.deepEqual(args, ['-c','cli_auth_credentials_store="auto"','login','status']);assert.equal(options.shell, false);
   return processDouble(child => { child.stderr.emit('data', Buffer.from(ready ? 'Logged in using ChatGPT' : 'Not logged in'));child.emit('close', ready ? 0 : 1); });
  } });
  assert.equal(result.ready, ready);
  assert.equal(result.state, ready ? 'ready' : 'sign_in_required');
  if (!ready) assert.match(result.message, /START_STUDIO/);
 }
});
test('an API key login cannot be mistaken for subscription access',async()=>{
 const result=await checkCodexConnection({spawnProcess:()=>processDouble(child=>{
  child.stdout.emit('data',Buffer.from('Logged in using an API key'));child.emit('close',0);
 })});
 assert.equal(result.ready,false);assert.equal(result.state,'api_key');
});
test('assistant reports missing executable and bounds the connection check', async () => {
 const missing = await checkCodexConnection({ spawnProcess: () => processDouble(child => child.emit('error', new Error('ENOENT'))) });
 assert.equal(missing.state, 'unavailable');
 const child = processDouble();
 const stalled = await checkCodexConnection({ spawnProcess: () => child, timeout: 10 });
 assert.equal(stalled.ready, false);assert.equal(child.killed, true);
});
