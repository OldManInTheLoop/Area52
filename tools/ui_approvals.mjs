// Karten in Firefox prüfen. Eigene Daten, nachgestelltes systemctl.
import {spawn} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, mkdirSync, cpSync} from 'node:fs';
import {resolve} from 'node:path'; import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises'; import {execFileSync} from 'node:child_process'; import assert from 'node:assert/strict';
const bin = resolve(process.argv[2]), out = resolve(process.argv[3]), port = 18391, wd = 18392;
const cwd = mkdtempSync(tmpdir()+'/area52-ui-'); mkdirSync(cwd+'/bin'); mkdirSync(cwd+'/data'); cpSync(resolve('public'), cwd+'/public', {recursive:true});
writeFileSync(cwd+'/log',''); writeFileSync(cwd+'/state','ActiveState=active\nInvocationID=alt\n');
writeFileSync(cwd+'/bin/systemctl',`#!/bin/sh\necho "$*" >>'${cwd}/log'\ncase "$*" in *show*) cat '${cwd}/state';; *restart*) printf 'ActiveState=active\\nInvocationID=neu\\n' >'${cwd}/state';; esac\n`,{mode:0o755});
writeFileSync(cwd+'/data/area52_services.json',JSON.stringify({services:[{id:'dsh',name:'DSH Web neu starten',unit:'area52-probe-gibt-es-nicht.service',effect:'Das Fenster von dsh ist kurz weg. dsh muss sich danach neu melden.'}]}));
const srv = spawn(bin,['--port',String(port)],{cwd,env:{...process.env,HOME:cwd,PATH:cwd+'/bin:'+process.env.PATH},stdio:['ignore','ignore','inherit']});
setTimeout(()=>{console.error('Frist');endGd();srv.kill('SIGKILL');process.exit(2)},50000).unref();
const gd = spawn('geckodriver',['--port',String(wd),'--profile-root',process.env.HOME+'/snap/firefox/common/a52wd'],{stdio:['ignore','ignore','ignore']});
const endGd = () => { try { const u=readFileSync(`/proc/${gd.pid}/cgroup`,'utf8').trim().split('/').at(-1); if(/^snap\.firefox\.geckodriver-[\w-]+\.scope$/.test(u)) execFileSync('systemctl',['--user','stop',u]); else gd.kill(); } catch { gd.kill(); } };
const url=`http://127.0.0.1:${port}`; let sid;
const api = async (p,b,t) => (await fetch(url+'/v1/'+p,{method:b?'POST':'GET',headers:{'Content-Type':'application/json',Origin:url,...(t?{Authorization:'Bearer '+t}:{})},body:JSON.stringify(b)})).json();
const w = async (p,b,m) => { const r=await fetch(`http://127.0.0.1:${wd}/session${sid?'/'+sid:''}${p}`,{method:m??(b?'POST':'GET'),headers:{'Content-Type':'application/json'},body:b&&JSON.stringify(b),signal:AbortSignal.timeout(25000)}); const j=await r.json(); if(j.value?.error) throw Error(j.value.message); return j.value; };
const js = (script,...args) => w('/execute/sync',{script,args});
const shot = async n => writeFileSync(out+'/'+n,Buffer.from(await w('/screenshot'),'base64'));
const until = async (f,n='') => { for(let i=0;i<80;i++){ const v=await f().catch(()=>0); if(v) return v; await sleep(100);} throw Error('Zeit abgelaufen: '+n); };
const text = () => js('return document.querySelector("#approvals-list").innerText');
try {
  await until(()=>fetch(url)); await until(()=>fetch(`http://127.0.0.1:${wd}/status`));
  await api('operator/setup',{code:'nur-ein-test'});
  const op=(await api('operator/login',{harness:'browser',model:'Operator',code:'nur-ein-test'})).token;
  const a=(await api('sessions/login',{agent_id:'Codex',harness:'Codex',model:'test'})).token;
  sid=(await w('',{capabilities:{alwaysMatch:{'moz:firefoxOptions':{args:['-headless','--width=1400','--height=900'],prefs:{'intl.accept_languages':'de'}}}}})).sessionId;
  await w('/url',{url});
  await until(()=>js('return !!document.querySelector("#operator-code, [type=password]")'),'Anmeldung');
  await sleep(500);
  await js(`document.querySelector('#operator-model').value='Operator'; document.querySelector('#operator-code').value='nur-ein-test'; document.querySelector('#operator-login-form').requestSubmit();`);
  await until(()=>js('return !document.querySelector("#app-shell").hidden && !!document.querySelector("#composer-input, textarea")?.offsetParent'),'Chat');
  await api('approvals',{service:'dsh',reason:'Die neue Empfangserweiterung ist erst nach einem Neustart aktiv. <b>x</b>'},a);
  await api('approvals',{title:'Befehl im Terminal ausführen',detail:'cargo test --release -p area52',reason:'Ich prüfe meine Änderung.',notify:false},a);
  await until(async()=>(await text()).includes('cargo test'),'Karten'); await sleep(400);
  assert.ok((await text()).includes('<b>x</b>'),'HTML nicht entschärft'); await shot('karten.png');
  await js(`const b=document.querySelector('[data-approval-act=allow]'); b.click(); b.click();`);
  await until(async()=>(await text()).includes('Läuft'),'läuft'); await shot('laeuft.png');
  await until(async()=>(await text()).includes('neu gestartet'),'erledigt'); await sleep(500); await shot('erledigt.png');
  assert.equal(readFileSync(cwd+'/log','utf8').split('\n').filter(l=>l.includes('restart')).length,1);
  await js(`[...document.querySelectorAll('[data-approval-act=deny]')].at(-1).click()`);
  await until(async()=>!(await text()).includes('cargo test'),'abgelehnt');
  await js(`document.querySelector('[data-approval-act=hide]').click()`);
  assert.equal(await js('return document.querySelector("#needs-you-rail").hidden'),true);
  console.log('ok: Karten', (await api('messages?since=0',undefined,a)).messages.map(m=>m.content));
} catch(e) { if(sid) await shot('fehler.png').catch(()=>{}); throw e; }
finally { if(sid) await w('',undefined,'DELETE').catch(()=>{}); endGd(); srv.kill('SIGKILL'); }
