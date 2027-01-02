import {createUserMessage} from '@deepseek-ai/dsh-llm';

function parse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function stop(text, name) {
  const line = String(text || '').trim();
  const addressed = line.match(/^@([^\s,:]+)[,:]?\s*/u);
  if (addressed && addressed[1].toLowerCase() !== name?.toLowerCase()) return false;
  return /^(?:bitte\s+)?stopp?(?=$|[\s.!?,:;])/iu.test(line.slice(addressed?.[0].length || 0));
}

function accept(state, {type, data}) {
  if (type === 'turn/end') {
    state.calls.clear();
    const transport = data.reason?.kind === 'error' && data.reason.error?.code === 'TRANSPORT';
    if (!transport && data.reason?.kind !== 'completed') state.name = null;
  }
  if (type === 'user/message' && data.source?.kind === 'user'
      && data.content?.some(c => stop(c.text, state.name))) {
    state.name = null;
    state.calls.clear();
  }
  if (type === 'tool/call' && /^mcp__area52__area52_(join|wait)$/.test(data.name)) {
    const join = data.name.endsWith('_join');
    const args = parse(data.arguments);
    const name = (join ? args?.name : args?.for_name)?.trim?.();
    // Never retain the raw arguments or credentials.
    state.calls.set(data.callId, {join, name});
  }
  if (type !== 'tool/result') return;
  const message = data.message;
  const call = state.calls.get(message?.toolCallId);
  if (!call) return;
  state.calls.delete(message.toolCallId);
  const value = parse(message.content?.find(c => c.type === 'text')?.text);
  if (message.isError || !value || value.error || !call.name ||
      (call.join ? value.ok !== true : !['message','timeout'].includes(value.status))) {
    state.name = null;
    return;
  }
  if (value.message?.sender_session_id === 'operator' && stop(value.message.content, call.name)) {
    state.name = null;
    return;
  }
  // Area52 may allocate a suffix when another window is already using the requested name.
  state.name = call.join && typeof value.name === "string" && value.name.trim()
    ? value.name.trim() : call.name;
  state.reminded = null;
}

export default function receive(ctx) {
  const sessions = new WeakMap();
  ctx.on('agent/turn-stopping', async ({agent, turn, signal}) => {
    if (signal.aborted) return;
    const session = agent.session;
    const end = session.seq;
    const state = sessions.get(session) || {
      next:session.firstLiveSeq, name:null, calls:new Map(), reminded:null,
    };
    sessions.set(session, state);
    while (state.next < end) {
      const to = Math.min(state.next + 256, end);
      const events = await session.readEvents(state.next, to);
      if (signal.aborted || session.seq !== end || events.length !== to - state.next) return;
      for (const event of events) accept(state, event);
      state.next = to;
    }
    if (!state.name || state.reminded === turn || signal.aborted) return;
    state.reminded = turn;
    const text = 'Area52: Falls kein Stopp oder anderer Auftrag vorliegt, jetzt area52_wait(for_name='
      + JSON.stringify(state.name) + ', only_for_me=true, timeout_s=100) direkt aufrufen. '
      + 'Jede Nachricht vollständig bearbeiten. Nur einen Empfangsweg nutzen.';
    agent.steer(createUserMessage({source:{kind:'area52-receive'},content:[{type:'text',text}]}));
  });
}
