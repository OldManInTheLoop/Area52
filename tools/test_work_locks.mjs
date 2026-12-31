// Run after blood build. Servers run only for this test with isolated data.
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';

const cwd = mkdtempSync(tmpdir() + '/area52-locks-');
const children = [];
async function launch(command, args, env = {}) {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(done => socket.close(done));
  const child = spawn(command, [...args, '--port', String(port)], {
    cwd, env: {...process.env, HOME:cwd, ...env}, stdio: ['ignore','ignore','inherit']
  });
  children.push(child);
  const url = 'http://127.0.0.1:' + port;
  for(let n = 0; n < 100 && child.exitCode === null; ++n) {
    try { await fetch(url); return {url, port}; } catch { await sleep(50); }
  }
  throw Error('startup failed');
}

try {
  const {url, port} = await launch(resolve('area52'), []);
  async function api(path, body, token) {
    const response = await fetch(url + '/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {'Content-Type':'application/json', ...(token ? {Authorization:'Bearer '+token} : {})},
      body: JSON.stringify(body)
    });
    return {status:response.status, data:await response.json()};
  }
  const agents = [];
  for(const name of ['Alice','Bob']) {
    const r = await api('sessions/login',{agent_id:name,harness:'test',model:'test'});
    assert.ok(r.data.token);
    agents.push(r.data.token);
  }
  const q = {project:'Area52',paths:['public/','tools/file'],ttl_s:600};
  assert.equal((await api('locks',q)).status,401);
  const pair = await Promise.all(agents.map(t=>api('locks',q,t)));
  assert.deepEqual(pair.map(x=>x.status).sort(),[201,409]);
  const index = pair.findIndex(x=>x.status===201);
  const winner = agents[index], loser = agents[1-index];
  const {lock_id,expires_at} = pair[index].data.locks[0];
  assert.ok(lock_id && Math.abs(expires_at - Date.now()/1000 - 600)<5);
  assert.equal(pair[1-index].data.locks[0].lock_id,'');
  assert.equal((await api('locks',undefined,loser)).data.locks[0].lock_id,'');
  assert.equal((await api('locks/renew',{lock_id},loser)).status,403);
  assert.equal((await api('locks/release',{lock_id},loser)).status,403);
  assert.equal((await api('locks/renew',{lock_id},winner)).status,200);
  const check = await api('locks/check',{project:'area52',paths:['public/app.js'],lock_id});
  assert.equal(check.data.ok,true);
  assert.ok(!JSON.stringify(check).includes(lock_id));
  assert.equal((await api('locks/check',q)).data.ok,false);
  const code='test-only-48913';
  await api('operator/setup',{code});
  const op=(await api('operator/login',{harness:'test',model:'test',code})).data.token;
  assert.ok(op);
  assert.equal((await api('locks',undefined,op)).data.locks[0].lock_id,lock_id);
  assert.equal((await api('locks/release',{lock_id},op)).status,200);
  assert.equal((await api('locks/renew',{lock_id},winner)).status,404);
  const m=await api('messages',{type:'public',content:'task'},winner);
  const task='messages/'+m.data.message.message_id+'/task';
  const claims=await Promise.all(agents.map(t=>api(task,{status:'claimed'},t)));
  assert.deepEqual(claims.map(x=>x.status).sort(),[200,409]);
  console.log('HTTP: concurrent claims, locks, expiry timestamp, owner, hook, operator OK');
  const mcp = await launch('python3',['-B',resolve('tools/area52_mcp.py')],{AREA52_PORT:String(port),AREA52_HOST:'127.0.0.1'});
  async function call(name,args,key,expectError=false) {
    const resp = await fetch(mcp.url+'/mcp',{
      method:'POST',headers:{'Content-Type':'application/json',...(key?{'X-Area52-Key':key}:{})},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
    });
    const {result} = await resp.json();
    assert.equal(result.isError,expectError,name+' '+(result.structuredContent.error||''));
    return result.structuredContent;
  }
  const join = name=>call('area52_join',{name,model:'test-1',harness:'test'});
  const a = (await join('TestA')).relogin_key;
  const b = (await join('TestB')).relogin_key;
  const me = {for_name:'TestA'};
  await call('area52_lock',{...me,...q},b,true);
  const first = (await call('area52_lock',{...me,...q},a)).locks[0];
  const conflict = await call('area52_lock',{for_name:'TestB',...q},b,true);
  assert.equal(conflict.error,'lock_conflict');
  assert.equal(conflict.locks[0].lock_id,'');
  assert.equal(conflict.locks[0].owner,'TestA');
  await sleep(1100);
  await call('area52_send',{from_name:'TestA',room_id:'room-1',text:'work'},a);
  const renewed = (await call('area52_locks',me,a)).locks[0];
  assert.ok(renewed.expires_at>first.expires_at);
  const lease={...me,lock_id:first.lock_id};
  await call('area52_renew',lease,a);
  await call('area52_unlock',lease,a);
  assert.deepEqual((await call('area52_locks',me,a)).locks,[]);
  console.log('MCP: auth, acquire, conflict, automatic and explicit renewal, release OK');
} finally {
  for(const child of children.reverse()) if(child.exitCode===null) child.kill();
}
