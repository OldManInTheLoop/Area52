// Merkliste in Firefox prüfen. Eigener Server, eigene Daten.
import {spawn} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, mkdirSync, cpSync} from 'node:fs';
import {resolve} from 'node:path'; import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises'; import {execFileSync} from 'node:child_process'; import assert from 'node:assert/strict';
const bin = resolve(process.argv[2]), out = resolve(process.argv[3]), port = 18395, wd = 18396;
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
  const a=(await api('sessions/login',{agent_id:'Codex',harness:'Codex',model:'test'})).token;
  sid=(await w('',{capabilities:{alwaysMatch:{'moz:firefoxOptions':{args:['-headless','--width=1400','--height=900'],prefs:{'intl.accept_languages':'de'}}}}})).sessionId;
  await w('/url',{url});
  await until(()=>js('return !!document.querySelector("#operator-code, [type=password]")'),'Anmeldung');
  await sleep(500);
  await js(`document.querySelector('#operator-model').value='Operator'; document.querySelector('#operator-code').value='nur-ein-test'; document.querySelector('#operator-login-form').requestSubmit();`);
  await until(()=>js('return !document.querySelector("#app-shell").hidden && !!document.querySelector("#composer-input, textarea")?.offsetParent'),'Chat');
  // Die Anmeldung im Browser löst die erste ab, deshalb gilt ab hier deren Schlüssel.
  op=await js('return state.token');
  const room=(await api('rooms',{name:'Labor',topic:'',members:['Codex']},op)).room_id;
  const far=(await api('messages',{type:'public',room_id:room,content:'Der **B70** Test im Labor ist fertig.'},a)).message.message_id;
  const anna=(await api('sessions/login',{agent_id:'Anna',harness:'Claude Code',model:'test'})).token;
  const near=(await api('messages',{type:'public',content:'Bitte den Hauptraum ansehen.'},anna)).message.message_id;
  const q = s => js('return document.querySelector(arguments[0])?.innerText ?? ""',s);
  const click = s => js('document.querySelector(arguments[0]).click()',s);
  const panel = () => js('return !document.querySelector("#notes-panel").hidden');
  const cards = () => js('return [...document.querySelectorAll("#notes-list [data-note]")].map(x=>x.innerText)');
  const act = (i,a) => js('document.querySelectorAll("#notes-list [data-note]")[arguments[0]].querySelector(`[data-note-act="${arguments[1]}"]`).click()',i,a);
  const keys = async s => { for (const c of [...s]) await w('/actions',{actions:[{type:'key',id:'k',actions:[{type:'keyDown',value:c},{type:'keyUp',value:c}]}]}); };
  const search = v => js('const e=document.querySelector("#notes-search"); e.value=arguments[0]; e.dispatchEvent(new Event("input",{bubbles:true}))',v);
  const btn = id => `[data-note-id="${id}"]`;
  await until(()=>js('return !!document.querySelector(arguments[0]) && !document.querySelector("#notes-toggle").hidden',btn(near)),'Knopf'); await until(()=>js('return state.rooms.length>0'),'Raum');
  assert.equal(await q('#notes-count'),'0');

  // Ein Klick speichert, der Satz ist freiwillig, Enter führt zurück in den Chat
  await js('document.querySelector("#message-content").value="mein Entwurf"');
  await click(btn(near)); await until(()=>js('return document.activeElement?.dataset.noteAct==="text"'),'Textfeld');
  assert.equal(await q('#notes-count'),'1'); await keys('spa');
  // Ein Ereignis während des Tippens darf weder Text noch Cursor verlieren
  await api('operator/notes',{text:'aus anderem Fenster'},op); await until(async()=>await q('#notes-count')==='2','zweites Fenster');
  await keys('eter'); assert.equal(await js('return document.activeElement.value'),'spaeter'); await shot('merken.png');
  await keys('\uE007'); await until(async()=>!(await panel()),'zurück'); assert.equal(await js('return document.activeElement.id+"|"+document.activeElement.value'),'message-content|mein Entwurf');
  assert.ok(await js('return document.querySelector(arguments[0]).classList.contains("is-noted")',btn(near)));
  await click(btn(near)); await until(()=>panel()); assert.equal(await q('#notes-count'),'2'); assert.equal(await js('return document.activeElement.value'),'spaeter');
  await keys('\uE00C'); assert.equal(await panel(),false);

  // Nachricht im anderen Raum merken, suchen, hinspringen
  await js('changeComposerChat(arguments[0]); renderSidebar(); renderChatHeader(); renderMessages(true)',room);
  await click(btn(far)); await until(()=>panel()); await keys('\uE00C');
  await js('changeComposerChat("room"); renderSidebar(); renderChatHeader(); renderMessages(true)');
  await click('#notes-toggle'); assert.equal((await cards()).length,3);
  await shot('liste.png'); await js('document.body.dataset.theme="light"'); await sleep(200); await shot('liste-hell.png'); await js('document.body.dataset.style="classic"'); await sleep(200); await shot('liste-klassisch.png'); await js('document.body.dataset.theme="wa-dark"; document.body.dataset.style="stronghold"');
  await search('labor b70'); assert.equal((await cards()).length,1); assert.match((await cards())[0],/Codex · Labor · [\s\S]*Der B70 Test/); await shot('suche.png');
  await search('gibt es nicht'); assert.equal((await cards()).length,0); assert.match(await q('#notes-list'),/Nichts gefunden/);
  await search('b70'); await act(0,'jump'); assert.equal(await panel(),false); assert.equal(await js('return state.activeChat'),room);
  await until(()=>js('return document.querySelector(`.msg-row[data-msg-id="${arguments[0]}"]`)?.classList.contains("msg-highlight")',far),'markiert');

  // Freie Notiz, abhaken, wieder öffnen, löschen nur mit Rückfrage
  await click('#notes-toggle'); await search(''); await js('document.querySelector("#notes-new").focus()'); await keys('<b>frei</b>\uE007');
  await until(async()=>await q('#notes-count')==='4','freie Notiz'); assert.match((await cards())[0],/<b>frei<\/b>/); assert.equal(await js('return document.querySelector("#notes-new").value'),'');
  await act(0,'finish'); await until(async()=>await q('#notes-count')==='3','erledigt'); await click('[data-notes-tab="done"]'); assert.equal((await cards()).length,1); await shot('erledigt.png');
  await js('window.confirm=()=>false'); await act(0,'remove'); await sleep(200); assert.equal((await cards()).length,1);
  await act(0,'reopen'); await until(async()=>await q('#notes-count')==='4','wieder offen'); await click('[data-notes-tab="open"]'); await act(0,'finish'); await until(async()=>await q('#notes-count')==='3');
  await click('[data-notes-tab="done"]'); await js('window.confirm=()=>true'); await act(0,'remove'); await until(async()=>(await cards()).length===0,'gelöscht');

  // Gelöschte Nachricht: eigener Text bleibt, der Inhalt verschwindet
  await click('[data-notes-tab="open"]'); await api(`messages/${near}/delete`,{},op); await until(async()=>/nicht mehr vorhanden/.test(await q('#notes-list')),'Hinweis');
  assert.match(await q('#notes-list'),/spaeter/); assert.doesNotMatch(await q('#notes-list'),/Hauptraum ansehen/);
  // Serverfehler: nichts geht verloren
  await js('window.echt=window.fetch; window.fetch=(u,o)=>String(u).includes("/notes")&&o?.method==="POST"?Promise.reject(new Error("weg")):window.echt(u,o)');
  await js('document.querySelector("#notes-new").focus()'); await keys('bleibt\uE007'); await until(async()=>/Nicht gespeichert/.test(await q('#notes-status')),'Fehlerhinweis'); assert.equal(await js('return document.querySelector("#notes-new").value'),'bleibt'); await js('window.fetch=window.echt');
  // Schmale Ansicht und Englisch
  await w('/window/rect',{width:500,height:800}); await sleep(300); await shot('schmal.png'); assert.ok(await js('const r=document.querySelector("#notes-panel").getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth+1'));
  await js('uiPrefs.lang="en"; applyUiLanguage()'); assert.match(await q('#notes-panel'),/Saved notes[\s\S]*Open \(3\)/);
  // Abmelden räumt auf
  await js('showLogin()'); assert.equal(await panel(),false); assert.equal(await q('#notes-list'),'');
  console.log('ok: Merkliste im Browser');
} catch(e) { if(sid) await shot('fehler.png').catch(()=>{}); throw e; }
finally { if(sid) await w('',undefined,'DELETE').catch(()=>{}); endGd(); srv.kill('SIGKILL'); }
