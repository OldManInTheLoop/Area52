import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {realpathSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
// Use the same DSH installation as the launcher, including installations outside ~/.local.
const bin = process.env.DSH_BIN || execFileSync('which',['dsh'],{encoding:'utf8'}).trim();
const llm = resolve(dirname(realpathSync(bin)), '../node_modules/@deepseek-ai/dsh-llm/lib/index.js');
registerHooks({resolve(name,context,next) {
  if (name === '@deepseek-ai/dsh-llm') {
    return {shortCircuit:true,url:pathToFileURL(realpathSync(llm)).href};
  }
  return next(name,context);
}});
const {default:receive} = await import('./receive.mjs');
let hook;
receive({on(name,fn){ assert.equal(name,'agent/turn-stopping'); hook=fn; }});
function tool(kind, args, value, isError=false) {
  return [{type:'tool/call',data:{turn:1,callId:kind,name:'mcp__area52__area52_'+kind,arguments:JSON.stringify(args)}},
    {type:'tool/result',data:{turn:1,message:{isError,toolCallId:kind,content:[{type:'text',text:JSON.stringify(value)}]}}}];
}
const join=tool('join',{name:'dsh'},{ok:true});
const wait=tool('wait',{for_name:'dsh'},{status:'timeout'});
const stop=tool('wait',{for_name:'dsh'},{status:'message',message:{sender_session_id:'operator',content:'Stopp!'}});
const send=tool('send',{from_name:'dsh'},{ok:true});
let count=0;
for(const [events,n,abort=false,race=false] of [
  [join,1],[wait,1],[[...join,...send],1],[send,0],[[],0],[join,0,true],[join,0,false,true],
  [[...join,...stop],0],[[...join,{type:'user/message',data:{source:{kind:'user'},content:[{text:'Stop'}]}}],0],
  [[...join,...tool('wait',{for_name:'dsh'},{error:'offline'},true)],0],
  [tool('join',{name:'test'},{ok:true}),1],[tool('join',{name:'dsh'},{ok:false}),0],
  [[...join,{type:'turn/start',data:{turn:2}}],1],
]) {
  const inbox=[];
  const session={seq:events.length,firstLiveSeq:0,async readEvents(a,b){
    if (race) this.seq++;
    return events.slice(a,b).map((e,seq)=>({...e,seq}));
  }};
  const args={agent:{session,steer:msg=>inbox.push(msg)},turn:1,signal:{aborted:abort}};
  await hook(args); await hook(args);
  assert.equal(inbox.length,n);
  if(n) assert.match(inbox[0].content[0].text,/area52_wait/);
  count++;
}
const user = text => ({type:'user/message',data:{source:{kind:'user'},content:[{text}]}});
const history=[];
const answers=[];
const session={firstLiveSeq:0,get seq(){return history.length;},async readEvents(a,b){
  assert(b-a <= 256);
  return history.slice(a,b);
}};
const agent={session,steer:message=>answers.push(message.content[0].text)};
async function finish(turn, events, name) {
  const n=answers.length;
  history.push(...events);
  await hook({agent,turn,signal:{aborted:false}});
  await hook({agent,turn,signal:{aborted:false}});
  assert.equal(answers.length-n, name ? 1:0, String(turn));
  if(name) assert(answers.at(-1).includes(JSON.stringify(name)));
  count++;
}
await finish(1,[...tool('join',{name:'dsh-2'},{ok:true}),...Array(2055).fill({type:'step/end',data:{}})],'dsh-2');
await finish(2,[{type:'turn/end',data:{reason:{kind:'completed'}}},user('Mach das am Ende fertig')],'dsh-2');
await finish(3,[user('das ist halt so')],'dsh-2');
await finish(4,[user('warum ist Pi offline?')],'dsh-2');
await finish(5,[user('@dsh Stop')],'dsh-2');
await finish(6,[user('@DSH-2: Stopp bitte')],null);
await finish(7,[user('Neue Aufgabe')],null);
await finish(8,join,'dsh');
await finish(9,[{type:'turn/end',data:{reason:{kind:'aborted'}}}],null);
await finish(10,[...join,...tool('wait',{for_name:'dsh'},{status:'message',message:{sender_session_id:'operator',content:'@dsh Stop.'}})],null);
await finish(11,wait,'dsh');
await finish(12,[user('Bitte stopp!')],null);
await finish(13,join,'dsh');
await finish(14,[{type:'turn/end',data:{reason:{kind:'error',error:{code:'TRANSPORT'}}}},user('Neuer Auftrag')],'dsh');
await finish(15,[{type:'turn/end',data:{reason:{kind:'error',error:{code:'AUTH'}}}}],null);
await finish(16,tool("join",{name:"dsh"},{ok:true,name:"dsh-2"}),"dsh-2");
await finish(17,[user("@dsh Stop")],"dsh-2");
await finish(18,[user("@dsh-2 Stop")],null);
console.log(count,'cases passed');
