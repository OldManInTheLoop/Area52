// Ausblenden verwaister Agenten in Firefox prüfen. Eigener Server, eigene Daten.
import {spawn} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, mkdirSync, cpSync} from 'node:fs';
import {resolve} from 'node:path'; import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises'; import {execFileSync} from 'node:child_process'; import assert from 'node:assert/strict';
const bin = resolve(process.argv[2]), out = resolve(process.argv[3]), port = 18397, wd = 18398;
const cwd = mkdtempSync(tmpdir()+'/area52-ui-'); mkdirSync(cwd+'/bin'); mkdirSync(cwd+'/data'); cpSync(resolve('public'), cwd+'/public', {recursive:true});
const srv = spawn(bin,['--port',String(port)],{cwd,env:{...process.env,HOME:cwd,PATH:cwd+'/bin:'+process.env.PATH},stdio:['ignore','ignore','inherit']});
setTimeout(()=>{console.error('Frist');endGd();srv.kill('SIGKILL');process.exit(2)},50000).unref();
const gd = spawn('geckodriver',['--port',String(wd),'--profile-root',process.env.HOME+'/snap/firefox/common/a52wd'],{stdio:['ignore','ignore','ignore']});
const endGd = () => { try { const u=readFileSync(`/proc/${gd.pid}/cgroup`,'utf8').trim().split('/').at(-1); if(/^snap\.firefox\.geckodriver-[\w-]+\.scope$/.test(u)) execFileSync('systemctl',['--user','stop',u]); else gd.kill(); } catch { gd.kill(); } };
const url=`http://127.0.0.1:${port}`; let sid;
const api = async (p,b,t) => (await fetch(url+'/v1/'+p,{method:b?'POST':'GET',headers:{'Content-Type':'application/json',Origin:url,...(t?{Authorization:'Bearer '+t}:{})},body:JSON.stringify(b)})).json();
const w = async (p,b,m) => { const r=await fetch(`http://127.0.0.1:${wd}/session${sid?'/'+sid:''}${p}`,{method:m??(b?'POST':'GET'),headers:{'Content-Type':'application/json'},body:b&&JSON.stringify(b),signal:AbortSignal.timeout(25000)}); const j=await r.json(); if(j.value?.error) throw Error(j.value.message); return j.value; };
// Die Oberfläche hält ihren Zustand in Modulvariablen. Nur Code der Seite selbst sieht sie.
const js = (script,...args) => w('/execute/sync',{script:'return window.wrappedJSObject ? window.wrappedJSObject.eval(arguments[0]) : window.eval(arguments[0])',args:[`(function(){${script}}).apply(null,${JSON.stringify(args)})`]});
const shot = async n => writeFileSync(out+'/'+n,Buffer.from(await w('/screenshot'),'base64'));
const until = async (f,n='') => { for(let i=0;i<80;i++){ const v=await f().catch(()=>0); if(v) return v; await sleep(100);} throw Error('Zeit abgelaufen: '+n); };
try {
  await until(()=>fetch(url)); await until(()=>fetch(`http://127.0.0.1:${wd}/status`));
  await api('operator/setup',{code:'nur-ein-test'});
  let op=(await api('operator/login',{harness:'browser',model:'Operator',code:'nur-ein-test'})).token;
  const a=(await api('sessions/login',{agent_id:'Codex',harness:'Codex',model:'gpt-6.3-astra'})).token;
  sid=(await w('',{capabilities:{alwaysMatch:{'moz:firefoxOptions':{args:['-headless','--width=1400','--height=900'],prefs:{'intl.accept_languages':'de'}}}}})).sessionId;
  await w('/url',{url});
  await until(()=>js('return !!document.querySelector("#operator-code, [type=password]")'),'Anmeldung');
  await sleep(500);
  await js(`document.querySelector('#operator-model').value='Operator'; document.querySelector('#operator-code').value='nur-ein-test'; document.querySelector('#operator-login-form').requestSubmit();`);
  await until(()=>js('return !document.querySelector("#app-shell").hidden && !!document.querySelector("#composer-input, textarea")?.offsetParent'),'Chat');
  // Die Anmeldung im Browser löst die erste ab, deshalb gilt ab hier deren Schlüssel.
  op=await js('return state.token');
  const q = s => js('return document.querySelector(arguments[0])?.innerText ?? ""',s);
  const names = () => js('return [...document.querySelectorAll("#chat-list .agent-row .chat-item-name")].map(x=>x.innerText)');
  const btn = '[data-hide-sid]', tab = n => js('document.querySelector(`.pill[data-tab="${arguments[0]}"]`).click()',n);
  const post = (text,t) => api('messages',{type:'public',content:text},t);
  const b=(await api('sessions/login',{agent_id:'Busy',harness:'Test',model:'gpt-6.3-astra'})).token;
  await post('von Codex',a); await post('von Busy',b);
  // Busy hört zu und darf keinen Knopf bekommen
  const stream = new AbortController(); void fetch(url+'/v1/events?since=0',{headers:{Authorization:'Bearer '+b},signal:stream.signal}).then(r=>r.body.getReader().read()).catch(()=>{});
  await sleep(300); await js('return void loadSessions()');
  // Der Anmeldezustand ohne Empfang beginnt für die Oberfläche nach der Übergangszeit
  const settle = () => js('const on=state.sessions.find(s=>s.agent_id==="Codex"); on.online=false; state.lastOnlineAt.delete(on.session_id); state.lastSidebarHtml=""; renderSidebar()');
  await settle(); await until(()=>js('return document.querySelectorAll("[data-hide-sid]").length===1'),'Knopf');
  assert.deepEqual((await names()).sort(),['Busy','Codex']); await shot('vorher.png');
  const active = await js('return state.activeChat');
  await js('document.querySelector(arguments[0]).click()',btn); assert.deepEqual(await names(),['Busy']);
  assert.equal(await js('return state.activeChat'),active,'Ausblenden darf den Chat nicht wechseln'); await shot('nachher.png');
  await tab('all'); assert.ok((await names()).includes('Codex')); assert.equal(await js('return document.querySelectorAll("[data-hide-sid]").length'),0);
  await tab('online'); await settle(); assert.deepEqual(await names(),['Busy']);
  // Suche findet den Eintrag weiter, Neuladen vergisst das Ausblenden nicht
  await js('const e=document.querySelector("#sidebar-search"); e.value="Codex"; e.dispatchEvent(new Event("input",{bubbles:true}))'); await until(async()=>(await names()).includes('Codex'),'Suche');
  await w('/refresh',{}); await until(()=>js('return state.sessions.length>1 && !document.querySelector("#app-shell").hidden'),'neu geladen'); await settle(); assert.deepEqual(await names(),['Busy']);
  // Neue Aktivität holt den Agenten zurück
  await sleep(1100); await post('wieder da',a); await js('return void loadSessions()'); await until(async()=>(await names()).includes('Codex'),'zurück');
  await settle(); assert.ok((await names()).includes('Codex'));
  stream.abort(); console.log('ok: Ausblenden im Browser');
} catch(e) { if(sid) await shot('fehler.png').catch(()=>{}); throw e; }
finally { if(sid) await w('',undefined,'DELETE').catch(()=>{}); endGd(); srv.kill('SIGKILL'); }
