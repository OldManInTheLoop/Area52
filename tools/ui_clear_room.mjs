// Raum leeren in Firefox prüfen. Eigene Daten, nachgestelltes systemctl.
import {spawn} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, mkdirSync, cpSync} from 'node:fs';
import {resolve} from 'node:path'; import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises'; import {execFileSync} from 'node:child_process'; import assert from 'node:assert/strict';
const bin = resolve(process.argv[2]), out = resolve(process.argv[3]), port = 18393, wd = 18394;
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
// Die Oberfläche hält ihren Zustand in Modulvariablen. Nur Code der Seite selbst sieht sie.
const js = (script,...args) => w('/execute/sync',{script:'return window.wrappedJSObject ? window.wrappedJSObject.eval(arguments[0]) : window.eval(arguments[0])',args:[`(function(){${script}}).apply(null,${JSON.stringify(args)})`]});
const shot = async n => writeFileSync(out+'/'+n,Buffer.from(await w('/screenshot'),'base64'));
const until = async (f,n='') => { for(let i=0;i<80;i++){ const v=await f().catch(()=>0); if(v) return v; await sleep(100);} throw Error('Zeit abgelaufen: '+n); };
const text = () => js('return document.querySelector("#approvals-list").innerText');
try {
  await until(()=>fetch(url)); await until(()=>fetch(`http://127.0.0.1:${wd}/status`));
  await api('operator/setup',{code:'nur-ein-test'});
  let op=(await api('operator/login',{harness:'browser',model:'Operator',code:'nur-ein-test'})).token;
  const a=(await api('sessions/login',{agent_id:'Codex',harness:'Codex',model:'test'})).token;
  sid=(await w('',{capabilities:{alwaysMatch:{'moz:firefoxOptions':{args:['-headless','--width=1400','--height=900'],prefs:{'intl.accept_languages':'de'}}}}})).sessionId;
  await w('/url',{url});
  await until(()=>js('return !!document.querySelector("#operator-code, [type=password]")'),'Anmeldung');
  await sleep(500);
  await js(`document.querySelector('#operator-model').value='Operator'; document.querySelector('#operator-code').value='nur-ein-test'; document.querySelector('#operator-login-form').requestSubmit();`);
  await until(()=>js('return !document.querySelector("#app-shell").hidden && !!document.querySelector("#composer-input, textarea")?.offsetParent'),'Chat');
  // Die Anmeldung im Browser löst die erste ab, deshalb gilt ab hier deren Schlüssel.
  op=await js('return state.token');
  const room=(await api('rooms',{name:'Labor',topic:'alt',members:['Codex']},op)).room_id;
  for (let n=1;n<4;n++) await api('messages',{type:'public',room_id:room,content:'alter Satz '+n},a);
  await api('messages',{type:'public',content:'Hauptraum bleibt'},op);
  const has = s => js('return state.messages.some(m=>m.content.startsWith(arguments[0]))',s);
  const box = () => js('return document.querySelector("#room-clear").checked');
  const topic = v => js('const e=document.querySelector("#room-topic"); e.value=arguments[0]; e.dispatchEvent(new Event("input",{bubbles:true}))',v);
  const save = ok => js('window.frage=null; window.confirm=q=>{window.frage=q; return arguments[0]}; document.querySelector("#create-room-submit").click()',ok);
  const open = async () => { await js('openRoomModal(state.rooms.find(r=>r.room_id===arguments[0]))',room); };
  await until(()=>has('alter Satz 3'),'Nachrichten'); await until(()=>js('return state.rooms.length>0'),'Raum');
  await js('openRoomModal(null)'); assert.equal(await js('return getComputedStyle(document.querySelector("#room-clear-row")).display'),'none'); await js('closeRoomModal()');
  await js('changeComposerChat(arguments[0]); renderSidebar(); renderChatHeader(); renderMessages(true)',room);
  await open(); assert.equal(await box(),false);
  await topic('neu'); assert.equal(await box(),true); await topic('alt'); assert.equal(await box(),false);
  await topic('neu'); await sleep(200); await shot('dialog.png');
  await js('document.body.dataset.theme="light"'); await sleep(200); await shot('dialog-hell.png');
  await save(false); assert.match(await js('return window.frage'),/Labor/); await sleep(300); assert.ok(await has('alter Satz'),'Abbruch hat geleert');
  // Haken weg, Thema trotzdem speichern
  await js('document.querySelector("#room-clear").click()'); await topic('alt!'); assert.equal(await box(),false);
  await save(false); await until(()=>js('return state.rooms[0].topic==="alt!"'),'Thema'); assert.equal(await js('return window.frage'),null); assert.ok(await has('alter Satz'));
  await js('setReplyTo({message_id:state.messages.find(m=>m.content==="alter Satz 1").message_id,senderName:"Codex",excerpt:"x",room:arguments[0]})',room);
  await js('chatDrafts.set("room",{text:"mein Text",files:[],reply:{message_id:state.replyTo.message_id}})');
  await js('window.alt=state.messages.find(m=>m.content==="alter Satz 1")');
  await open(); await topic('neu'); await save(true);
  await until(async()=>!(await has('alter Satz')),'geleert'); await sleep(400);
  assert.ok(!(await js('return document.querySelector("#messages, .messages, main").innerText')).includes('alter Satz'));
  assert.equal(await js('return state.replyTo'),null); assert.equal(await js('const d=chatDrafts.get("room"); return d.text+"|"+d.reply'),'mein Text|null'); assert.ok(await has('Hauptraum bleibt')); await shot('geleert.png');
  await api('messages',{type:'public',room_id:room,content:'frisch'},a); await until(()=>has('frisch'),'neue Nachricht');
  await js('handleEvent({type:"message_updated",message:window.alt},authSnapshot()); handleEvent({type:"message",message:window.alt},authSnapshot())'); await sleep(200);
  assert.ok(!(await has('alter Satz')),'verspätete Nachricht kam zurück');
  // Zweites Fenster leert über die Schnittstelle, dieses Fenster folgt von selbst
  await api('rooms/'+room+'/members',{clear_history:true},op); await until(async()=>!(await has('frisch')),'folgt');
  // Lange Arbeit ohne Kontakt: bis zwei Stunden sichtbar, danach getrennt
  const pres = min => js('const s={session_id:"session-77",agent_id:"Lang",online:false,last_seen_at:new Date(Date.now()-arguments[0]*60000).toISOString()}; const p=sessionPresence(s); return [p.state,p.waves,p.label].join("|")',min);
  assert.match(await pres(5),/^recent\|1\|/); assert.match(await pres(45),/^recent\|0\|.*45/); assert.match(await pres(121),/^away\|0\|/);
  await js('const s=state.sessions.find(s=>s.agent_id==="Codex"); s.online=false; s.last_seen_at=new Date(Date.now()-45*60000).toISOString(); state.lastOnlineAt.clear(); state.lastSidebarHtml=""; renderSidebar()'); await sleep(200); await shot('lange-arbeit.png');
  assert.match(await js('return document.querySelector("#chat-list").innerText'),/Codex/);
  // Verstummt und eine Nachricht des Operators offen: Warnung statt "arbeitet evtl. noch"
  const codex = min => js('const s={...state.sessions.find(s=>s.agent_id==="Codex"),online:false,last_seen_at:new Date(Date.now()-arguments[0]*60000).toISOString()}; return sessionPresence(s).state',min);
  assert.equal(await codex(45),'recent');
  await js('state.messages.push({...state.messages.at(-1),message_id:"message-9999",cursor:9999,type:"public",room_id:"room-1",deleted:false,sender_session_id:"operator",content:"@Codex bist du da?",created_at:new Date(Date.now()-20*60000).toISOString()})');
  assert.equal(await codex(45),'unresponsive'); assert.equal(await codex(5),'recent'); assert.equal(await codex(130),'away');
  console.log('ok: Raum leeren im Browser');
} catch(e) { if(sid) await shot('fehler.png').catch(()=>{}); throw e; }
finally { if(sid) await w('',undefined,'DELETE').catch(()=>{}); endGd(); srv.kill('SIGKILL'); }
