"use strict";

const NAME_COLORS = ["#f472b6", "#38bdf8", "#facc15", "#4ade80", "#fb923c", "#c084fc"];
const NAME_COLORS_LIGHT = ["#be185d", "#0369a1", "#92400e", "#15803d", "#c2410c", "#6d28d9"];
const AVATAR_CALLSIGNS = ["Nova", "Orion", "Vega", "Atlas", "Lyra", "Kairo", "Echo", "Mira", "Flux", "Sol", "Nyx", "Aria"];
const ICON_BELL_ON = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;
const ICON_BELL_OFF = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><path d="M2 2l20 20"/></svg>`;
const ICON_REPLY = `<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>`;
const ICON_TASK = `<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`;
const ICON_EDIT = `<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`;
const ICON_TRASH = `<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>`;
const ICON_NOTE = `<svg class="ico ico-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
// Zwei Fassungen: klassisch und Dune Stronghold; styles.css zeigt die passende.
const MAIN_ROOM_ICON_SVG = `<svg class="ico-classic" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true"><g stroke="#06cf9c" stroke-width="3" stroke-linecap="round" fill="none"><g class="radio-wave"><path d="M22 10A14 14 0 0 0 22 28M42 10A14 14 0 0 1 42 28"/></g><g class="radio-wave rw2"><path d="M15 5A22 22 0 0 0 15 33M49 5A22 22 0 0 1 49 33"/></g></g><circle cx="32" cy="19" r="4.5" fill="#06cf9c"/><path d="M32 23.5L21 56M32 23.5L43 56M25.5 42H38.5M23 50H41M28.5 34H35.5" stroke="#f0f5f7" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg><svg class="ico-fort" viewBox="0 0 64 64" aria-hidden="true"><path fill="var(--card)" d="M0 0h64v64H0z"/><g stroke="var(--mint)" stroke-width="3" stroke-linecap="round" fill="none"><g class="radio-wave"><path d="M22 10A14 14 0 0 0 22 28M42 10A14 14 0 0 1 42 28"/></g><g class="radio-wave rw2"><path d="M15 5A22 22 0 0 0 15 33M49 5A22 22 0 0 1 49 33"/></g></g><circle cx="32" cy="19" r="4.5" fill="var(--mint)"/><path d="M32 23.5L21 57M32 23.5L43 57M25.5 42H38.5M23 50H41M28.5 34H35.5" stroke="var(--stone)" stroke-width="3.2" stroke-linejoin="round" fill="none"/><path fill="var(--moon)" d="M0 58L24 54L42 57L64 52V64H0Z"/></svg>`;

const state = {
  expandedMessages: new Set(),
  token: null,
  role: "operator",
  session: null,
  sessions: [],
  rooms: [],
  locks: [],
  lastLocksSig: "",
  nameMap: new Map(), // session_id -> global eindeutiger Anzeigename
  messages: [],
  files: new Map(),
  cursor: 0,
  activeChat: "room", // "room" = Hauptraum (alle) oder session_id für 1:1-Direktchat
  sidebarTab: "online",
  soundEnabled: true,
  unreadCount: 0,
  unreadByChat: new Map(),
  editingMessageId: null,
  mentionMatches: [],
  mentionIndex: 0,
  pendingFile: null,
  replyTo: null,
  lastOnlineAt: new Map(), // Anti-Flacker: merkt sich pro session_id letzten Online-Zeitpunkt
  sessionConnectedAt: new Map(), // Verbindungszeitpunkt pro session_id (nur bei Offline->Online gesetzt)
  unresponsiveCtx: null,
  lastSidebarHtml: "",
  sessionsDebounceTimer: null,
  graceRefreshTimer: null,
  stream: null,
  reconnectTimer: null,
  objectUrls: new Set(),
  generation: 0,
  needsReplyDrafts: new Map(), // message_id -> { open, text, busy, error }
  lastNeedsSig: "",
};

const $ = (id) => document.getElementById(id);
const byId = (id) => state.sessions.find((s) => s.session_id === id);

function authSnapshot() {
  return { generation: state.generation, token: state.token };
}

function authIsCurrent(snapshot) {
  return snapshot.generation === state.generation && snapshot.token === state.token;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function highlightOutsideTags(html, query) {
  const q = (query || "").trim();
  if (!q) return html;
  const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(${escapedQ})`, "gi");
  return html.replace(/(<[^>]+>)|([^<]+)/g, (m, tag, text) => (tag ? tag : text.replace(re, '<mark class="search-hit">$1</mark>')));
}

function renderInlineMarkdown(raw) {
  const inlineCodes = [];
  let text = String(raw ?? "").replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = inlineCodes.push(`<code class="md-inline">${escapeHtml(code)}</code>`) - 1;
    return `\u0000IC${idx}\u0000`;
  });
  text = escapeHtml(text);
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
  text = text.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
    const clean = url.replace(/[.,;:!?)]+$/, "");
    const tail = url.slice(clean.length);
    return `<a class="md-link" href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${tail}`;
  });
  text = text.replace(/\u0000IC(\d+)\u0000/g, (_, i) => inlineCodes[Number(i)] || "");
  return text;
}

function splitTableCells(line, allowSingle = false) {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return null;
  let body = trimmed;
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1);
  const cells = [];
  let cur = "";
  let inCode = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\\" && !inCode && i + 1 < body.length && body[i + 1] === "|") {
      cur += "|";
      i++;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells.length >= (allowSingle ? 1 : 2) ? cells : null;
}

function renderMarkdownTables(src, query, tables) {
  const lines = src.split("\n");
  const out = [];
  let i = 0;
  const parseSep = (line, expectedLen) => {
    const cells = splitTableCells(line);
    if (!cells || cells.length !== expectedLen) return null;
    const aligns = [];
    for (const c of cells) {
      if (!/^:?-{1,}:?$/.test(c)) return null;
      if (c.startsWith(":") && c.endsWith(":")) aligns.push("center");
      else if (c.endsWith(":")) aligns.push("right");
      else aligns.push("left");
    }
    return aligns;
  };
  while (i < lines.length) {
    const header = splitTableCells(lines[i]);
    const aligns = header && i + 1 < lines.length ? parseSep(lines[i + 1], header.length) : null;
    if (header && aligns) {
      const bodyRows = [];
      let j = i + 2;
      while (j < lines.length) {
        const raw = lines[j].trim();
        if (!raw || !raw.includes("|")) break;
        const row = splitTableCells(lines[j], true);
        if (!row) break;
        const padded = row.slice(0, header.length);
        while (padded.length < header.length) padded.push("");
        bodyRows.push(padded);
        j++;
      }
      if (bodyRows.length > 0) {
        const ths = header.map((c, idx) => `<th style="text-align:${aligns[idx]}">${highlightOutsideTags(renderInlineMarkdown(c), query)}</th>`).join("");
        const trs = bodyRows.map((row) =>
          `<tr>${row.map((c, idx) => `<td style="text-align:${aligns[idx]}">${highlightOutsideTags(renderInlineMarkdown(c), query)}</td>`).join("")}</tr>`
        ).join("");
        const tblHtml = `<div class="md-table-wrap"><table class="md-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
        const tIdx = tables.push(tblHtml) - 1;
        out.push(`\u0000TB${tIdx}\u0000`);
        i = j;
        continue;
      }
    }
    out.push(lines[i]);
    i++;
  }
  return out.join("\n");
}

// Überschriften, Trennlinien und Listen; alles andere bleibt Fließtext mit seinen Zeilenumbrüchen.
function renderMarkdownBlocks(src, query) {
  const inline = (s) => highlightOutsideTags(renderInlineMarkdown(s), query);
  const out = [];
  let para = [];
  let items = [];
  const flushPara = () => {
    if (para.length) out.push(`<div class="md-p">${para.map(inline).join("\n")}</div>`);
    para = [];
  };
  const flushList = () => {
    if (items.length) out.push(`<div class="md-list" role="list">${items.map((it) => `<div class="md-li" role="listitem" style="--lvl:${it.lvl}"><span class="md-mark">${escapeHtml(it.mark)} </span><span>${it.lines.map(inline).join("\n")}</span></div>`).join("")}</div>`);
    items = [];
  };
  for (const line of src.split("\n")) {
    const head = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*$/);
    const li = line.match(/^(\s*)([-*•+]|\d{1,3}[.)])\s+(\S.*)$/);
    if (!line.trim()) {
      flushPara();
      flushList();
    } else if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      flushPara();
      flushList();
      out.push('<hr class="md-hr">');
    } else if (head) {
      flushPara();
      flushList();
      out.push(`<div class="md-h md-h${Math.min(head[1].length, 3)}" role="heading" aria-level="${Math.min(head[1].length + 2, 6)}">${inline(head[2])}</div>`);
    } else if (li) {
      flushPara();
      const lvl = Math.min(3, Math.floor(li[1].replace(/\t/g, "  ").length / 2));
      items.push({ lvl, mark: /\d/.test(li[2]) ? li[2] : "•", lines: [li[3]] });
    } else if (items.length && /^\s{2,}/.test(line)) {
      items[items.length - 1].lines.push(line.trim());
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return out.join("");
}

// Sehr lange Nachrichten starten eingeklappt, damit der Verlauf überschaubar bleibt.
function isLongMessage(content) {
  const s = String(content || "");
  return s.length > 1800 || s.split("\n").length > 32;
}

function renderMessageContent(content, query) {
  let src = String(content ?? "");
  let quoteHtml = "";
  const lines = src.split("\n");
  const quoteLines = [];
  let i = 0;
  while (i < lines.length && lines[i].startsWith("> ")) {
    quoteLines.push(lines[i].slice(2));
    i++;
  }
  if (quoteLines.length && i < lines.length) {
    const rawQuote = quoteLines.join("\n");
    const mSender = rawQuote.match(/^\*\*([^*]+?):\*\*\s*([\s\S]*)$/);
    const qSender = mSender ? mSender[1].trim() : "";
    const qExcerpt = (mSender ? mSender[2] : rawQuote).replace(/ \[message-\d+\]$/, "").trim().slice(0, 120);
    quoteHtml = `<button type="button" class="reply-quote" data-quote-sender="${escapeHtml(qSender)}" data-quote-excerpt="${escapeHtml(qExcerpt)}" title="${escapeHtml(t("tip_jump_quote"))}">${highlightOutsideTags(renderInlineMarkdown(rawQuote), query)}</button>`;
    src = lines.slice(i).join("\n").replace(/^\n+/, "");
  }

  const codeBlocks = [];
  const withPlaceholders = src.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const cleanCode = code.replace(/\n$/, "");
    const encoded = encodeURIComponent(cleanCode);
    const label = escapeHtml(lang || "code");
    const block = `<div class="md-codeblock"><div class="md-codehead"><span>${label}</span><button type="button" class="md-copy-btn" data-copy-code="${encoded}">${escapeHtml(t("copy"))}</button></div><pre><code>${escapeHtml(cleanCode)}</code></pre></div>`;
    const idx = codeBlocks.push(block) - 1;
    return `\u0000CB${idx}\u0000`;
  });

  const tables = [];
  const withTables = renderMarkdownTables(withPlaceholders, query, tables);

  let rendered = renderMarkdownBlocks(withTables, query);
  rendered = rendered.replace(/\u0000TB(\d+)\u0000/g, (_, idx) => tables[Number(idx)] || "");
  rendered = rendered.replace(/\u0000CB(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)] || "");
  return `${quoteHtml}<div class="msg-body">${rendered}</div>`;
}

function setReplyTo(info) {
  state.replyTo = info || null;
  updateMentionHint();
  if (info) {
    $("reply-preview-sender").textContent = `${t("replying_to")} ${info.senderName}`;
    $("reply-preview-text").textContent = info.excerpt;
    $("reply-preview").hidden = false;
    autoResizeTextarea($("message-content"));
    $("message-content").focus();
  } else {
    $("reply-preview").hidden = true;
    autoResizeTextarea($("message-content"));
  }
}

function nameColor(key) {
  let h = 0;
  for (const ch of String(key || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pal = document.body?.dataset?.theme === "light" ? NAME_COLORS_LIGHT : NAME_COLORS;
  return pal[h % pal.length];
}

function setStatus(id, text, error = false) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("error", error);
}

function setConnection(online, keyOrText) {
  state.connectionOnline = !!online;
  state.connectionKey = keyOrText;
  $("connection-dot").classList.toggle("online", !!online);
  $("connection-text").textContent = (I18N.de && keyOrText in I18N.de) ? t(keyOrText) : keyOrText;
  const banner = $("disconnect-banner");
  if (!banner) return;
  if (online) {
    clearTimeout(state.disconnectBannerTimer);
    state.disconnectBannerTimer = null;
    banner.hidden = true;
  } else if (state.token && keyOrText !== "conn_disconnected") {
    if (!state.disconnectBannerTimer && banner.hidden) {
      state.disconnectBannerTimer = setTimeout(() => {
        state.disconnectBannerTimer = null;
        if (!state.connectionOnline && state.token) {
          $("disconnect-banner-text").textContent = t("conn_banner_lost");
          banner.hidden = false;
        }
      }, 1500);
    }
  } else {
    clearTimeout(state.disconnectBannerTimer);
    state.disconnectBannerTimer = null;
    banner.hidden = true;
  }
}

const UNRESPONSIVE_MS = 180_000; // 3 Minuten ohne Reaktion auf direkte Operator-Frage

function stripQuotedAndCode(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .split("\n")
    .filter((line) => !/^\s*>/.test(line))
    .join("\n");
}

function dismissedUnresponsiveKey() {
  return `area52_dismissed_unresp_v1_${needsDatasetFingerprint()}`;
}

function getDismissedUnresponsive() {
  try {
    return new Set(JSON.parse(localStorage.getItem(dismissedUnresponsiveKey()) || "[]"));
  } catch {
    return new Set();
  }
}

function isUnresponsiveDismissed(agentKey, messageId) {
  if (!agentKey || !messageId) return false;
  return getDismissedUnresponsive().has(`${String(agentKey).toLowerCase()}:${messageId}`);
}

function dismissUnresponsivePrompt(agentKey, messageId) {
  if (!agentKey || !messageId) return;
  const set = getDismissedUnresponsive();
  set.add(`${String(agentKey).toLowerCase()}:${messageId}`);
  try { localStorage.setItem(dismissedUnresponsiveKey(), JSON.stringify([...set].slice(-200))); } catch {}
  state.lastSidebarHtml = "";
  renderSidebar();
  renderChatHeader();
}

function formatWaitDuration(diffMs) {
  const mins = Math.max(3, Math.floor(Math.max(0, diffMs) / 60_000));
  if (mins < 60) return t("wait_min").replace("{n}", String(mins));
  const hrs = Math.floor(mins / 60);
  return t("wait_hr").replace("{n}", String(hrs));
}

function sessionMatchesAgent(session, candidateSessionId, candidateName = "") {
  if (!session) return false;
  if (candidateSessionId && candidateSessionId === session.session_id) return true;
  const baseName = String(session.agent_id || "").trim().toLowerCase();
  if (!baseName) return false;
  if (candidateName && String(candidateName).trim().toLowerCase() === baseName) return true;
  if (candidateSessionId) {
    const other = byId(candidateSessionId);
    if (other && String(other.agent_id || "").trim().toLowerCase() === baseName) return true;
  }
  return false;
}

function formatReplyAge(tsMs, nowMs = Date.now()) {
  if (!Number.isFinite(tsMs)) return "";
  const diffMs = Math.max(0, nowMs - tsMs);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return t("age_lt_1m");
  if (mins < 60) return t("age_min").replace("{n}", String(mins));
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t("age_hr").replace("{n}", String(hrs));
  const days = Math.floor(hrs / 24);
  if (days === 1) return t("age_yesterday");
  return t("age_days").replace("{n}", String(days));
}

function lastReplyInfo(session) {
  if (!session) return null;
  const baseName = String(session.agent_id || displayName(session) || "").trim().toLowerCase();
  let bestTs = NaN;
  let bestCursor = 0;
  const consider = (iso, cursor) => {
    const ts = iso ? Date.parse(iso) : NaN;
    if (!Number.isNaN(ts) && (Number.isNaN(bestTs) || ts > bestTs)) bestTs = ts;
    if ((cursor || 0) > bestCursor) bestCursor = cursor || 0;
  };
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (!m || m.deleted) continue;
    if (sessionMatchesAgent(session, m.sender_session_id)) {
      consider(m.edited_at || m.created_at, m.cursor);
    }
    if (baseName && m.task_owner && String(m.task_owner).trim().toLowerCase() === baseName) {
      consider(m.edited_at || m.created_at, m.cursor);
    }
    for (const r of (m.task_reviews || [])) {
      if (baseName && r && String(r.reviewer || "").trim().toLowerCase() === baseName) {
        consider(r.created_at, m.cursor);
      }
    }
  }
  return Number.isNaN(bestTs) ? null : { ts: bestTs, cursor: bestCursor };
}

function pendingOperatorPrompt(session, nowMs = Date.now(), immediate = false) {
  if (!session || session.session_id === "operator") return null;
  const name = displayName(session);
  const baseName = String(session.agent_id || name || "").trim();
  if (!baseName) return null;
  const agentKey = baseName.toLowerCase();
  const names = [...new Set([name, baseName].map((x) => x.trim()).filter(Boolean))];
  const mentionRes = names.map((nm) => {
    const esc = nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![a-z0-9._-])@${esc}(?![a-z0-9_-]|\\.[a-z0-9_-])`, "i");
  });

  // Finde die neueste direkte Nachricht oder @Name-Nachricht des Operators an diesen Agenten
  // (Zitate > ... und Codeblöcke/Backticks werden dabei ignoriert)
  let promptIdx = -1;
  let promptMsg = null;
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (!m || m.deleted || m.sender_session_id !== "operator") continue;
    const isDmToAgent = m.type === "direct" && sessionMatchesAgent(session, m.recipient_session_id, m.recipient_agent_id);
    const cleanText = m.type !== "direct" ? stripQuotedAndCode(m.content) : "";
    const isPublicMention = m.type !== "direct" && mentionRes.some((re) => re.test(cleanText));
    if (isDmToAgent || isPublicMention) {
      promptIdx = i;
      promptMsg = m;
      break;
    }
  }
  if (!promptMsg) return null;
  if (isUnresponsiveDismissed(agentKey, promptMsg.message_id)) return null;
  const promptTs = Date.parse(promptMsg.created_at || "");
  if (Number.isNaN(promptTs)) return null;

  // Prüfe, ob der Agent danach geantwortet oder eine Aufgabe/Prüfung bearbeitet hat
  const lowerNames = new Set(names.map((x) => x.toLowerCase()));
  if (promptMsg.task_owner && lowerNames.has(String(promptMsg.task_owner).trim().toLowerCase())) {
    return null;
  }
  for (let j = promptIdx + 1; j < state.messages.length; j++) {
    const later = state.messages[j];
    if (!later || later.deleted) continue;
    // Activity in another room also rules out a stalled agent.
    if (sessionMatchesAgent(session, later.sender_session_id)) return null;
  }
  for (const m of state.messages) {
    if (!m || m.deleted) continue;
    if (m.task_owner && lowerNames.has(String(m.task_owner).trim().toLowerCase())) {
      const tTs = Date.parse(m.edited_at || m.created_at || "");
      if (m.message_id === promptMsg.message_id || (!Number.isNaN(tTs) && tTs >= promptTs)) return null;
    }
    for (const r of (m.task_reviews || [])) {
      if (r && lowerNames.has(String(r.reviewer || "").trim().toLowerCase())) {
        const rTs = Date.parse(r.created_at || "");
        if (!Number.isNaN(rTs) && rTs >= promptTs) return null;
      }
    }
    for (const st of (m.task_stands || [])) {
      const who = String(st?.by || st?.author || "").trim().toLowerCase();
      if (who && lowerNames.has(who)) {
        const sTs = Date.parse(st.created_at || "");
        if (!Number.isNaN(sTs) && sTs >= promptTs) return null;
      }
    }
  }

  // Frühestens ab dem Verbindungszeitpunkt zählen (verhindert sofortiges Orange bei altem Chat)
  const connRaw = session.connected_at ? Date.parse(session.connected_at) : state.sessionConnectedAt.get(session.session_id);
  const waitStartTs = Number.isFinite(connRaw) ? Math.max(promptTs, connRaw) : promptTs;
  const waitedMs = nowMs - waitStartTs;
  if (!immediate && waitedMs < UNRESPONSIVE_MS) return null;
  return {
    waitedMs,
    waitedMin: Math.max(3, Math.floor(waitedMs / 60_000)),
    sinceTs: waitStartTs,
    messageId: promptMsg.message_id,
    agentKey,
  };
}

function unansweredPresence(session, nowMs) {
  const pending = pendingOperatorPrompt(session, nowMs);
  const picked = pending && session.receipts?.has(pending.messageId);
  return pending && {
    state: "unresponsive",
    waves: 2,
    waitedMin: pending.waitedMin,
    waitedMs: pending.waitedMs,
    pendingMessageId: pending.messageId,
    agentKey: pending.agentKey,
    label: `${t(picked ? "pres_no_answer" : "pres_unresponsive")} · ${formatWaitDuration(pending.waitedMs)}`,
  };
}

// Ausgeblendet wird nur im Reiter "Online" und nur bis zur nächsten Aktivität dieser Sitzung.
function hiddenAgents() {
  try { return new Map(JSON.parse(localStorage.getItem(`area52_hidden_agents_v1_${needsDatasetFingerprint()}`) || "[]")); }
  catch { return new Map(); }
}
function canHideAgent(s) {
  return s.session_id !== "operator" && state.role === "operator" && state.sidebarTab === "online" && !isEffectivelyOnline(s);
}
function hideAgent(s) {
  const hidden = hiddenAgents().set(s.session_id, s.last_seen_at || "");
  try { localStorage.setItem(`area52_hidden_agents_v1_${needsDatasetFingerprint()}`, JSON.stringify([...hidden].slice(-200))); } catch { /* ignore */ }
  state.lastSidebarHtml = "";
  renderSidebar();
}

// A connection is not a claim of work, and an acknowledgement is not a reply.
function agentActivity(s, pres) {
  if (s.session_id === "operator" || typeof s.listening !== "boolean") return "";
  const name = s.agent_id.toLowerCase();
  const working = state.messages.some(m => !m.deleted && m.task_status === "claimed" &&
    m.task_owner?.trim().toLowerCase() === name);
  const pending = pendingOperatorPrompt(s, Date.now(), true);
  const parts = [];
  if (pending) {
    const picked = s.receipts.has(pending.messageId);
    parts.push([picked ? "picked" : "pending", t(picked ? "pres_picked" : "pres_pending")]);
  }
  if (working) parts.push(["working", t("pres_working")]);
  if (s.listening) parts.push(["listening", t("pres_listening")]);
  if (!parts.length) parts.push(["idle", pres.state === "away" ? t("pres_disconnected") : t("pres_idle")]);
  const title = pending ? t("pres_receipt_hint") : pres.label;
  return `<div class="agent-activity" title="${escapeHtml(title)}">${parts.map(([kind, label]) =>
    `<span class="activity-${kind}">${escapeHtml(label)}</span>`).join("")}${canHideAgent(s)
    ? `<button type="button" class="agent-hide" data-hide-sid="${escapeHtml(s.session_id)}" title="${escapeHtml(t("agent_hide_tip"))}" aria-label="${escapeHtml(`${displayName(s)}: ${t("agent_hide")}`)}">${escapeHtml(t("agent_hide"))}</button>` : ""}</div>`;
}

function sessionPresence(session, nowMs = Date.now()) {
  if (!session) return { state: "away", waves: 0, label: t("pres_disconnected") };
  if (session.session_id === "operator") {
    return isEffectivelyOnline(session)
      ? { state: "waiting", waves: 3, label: t("pres_listening") }
      : { state: "away", waves: 0, label: t("pres_disconnected") };
  }
  const lastRep = lastReplyInfo(session);
  const replySuffix = lastRep
    ? `${t("pres_last_reply")} ${formatReplyAge(lastRep.ts, nowMs)}`
    : t("pres_no_reply");

  if (isEffectivelyOnline(session)) {
    const silent = unansweredPresence(session, nowMs);
    if (silent) return silent;
    // Nur ältere Server ohne Empfangsstatus brauchen die Schätzung über die letzte Antwort.
    const quiet = session.listening == null && (!lastRep || nowMs - lastRep.ts > 86_400_000);
    return {
      state: "waiting",
      waves: session.listening === false ? 0 : quiet ? 2 : 3,
      label: `${t(session.listening === false ? "pres_idle" : "pres_listening")} · ${replySuffix}`,
    };
  }
  // 10-Minuten-Fenster behalten, damit ein Agent während des Bauens im Online-Reiter bleibt
  const seenTs = session.last_seen_at ? Date.parse(session.last_seen_at) : NaN;
  if (!Number.isNaN(seenTs)) {
    const diffMs = Math.max(0, nowMs - seenTs);
    if (diffMs <= 600_000) {
      const mins = Math.floor(diffMs / 60_000);
      const label = mins < 1 ? t("pres_recent_now") : t("pres_recent_min").replace("{n}", String(mins));
      return { state: "recent", waves: session.listening === false ? 0 : 1, label };
    }
    // Lange Aufträge laufen ohne Kontakt zu Area52. Der Agent bleibt deshalb sichtbar, aber ohne Empfangszeichen.
    if (diffMs <= 7_200_000) {
      // Wer so lange weg ist und dir nicht antwortet, hat wahrscheinlich den Empfang verloren.
      const silent = unansweredPresence(session, nowMs);
      if (silent) return silent;
      const label = t("pres_quiet_min").replace("{n}", String(Math.floor(diffMs / 60_000)));
      return { state: "recent", waves: 0, label };
    }
  }
  return {
    state: "away",
    waves: 0,
    label: `${t("pres_disconnected")} · ${replySuffix}`,
  };
}

function openUnresponsiveModal(sessionId) {
  const modal = $("unresponsive-modal");
  const s = byId(sessionId);
  if (!modal || !s) return;
  const pres = sessionPresence(s);
  const name = displayName(s);
  const agentKey = String(s.agent_id || name || "").trim().toLowerCase();
  state.unresponsiveCtx = {
    sessionId,
    agentKey: pres.agentKey || agentKey,
    messageId: pres.pendingMessageId || null,
  };
  const harness = s.harness || "Agent";
  const model = s.model && s.model !== "unbekannt" ? s.model : "<dein-modell>";
  $("unresponsive-modal-title").textContent = `${name} — ${t("pres_unresponsive")}`;
  $("unresponsive-modal-desc").textContent = t("unresp_desc").replace("{name}", name);
  const promptText = resolvedLang() === "en"
    ? `Call area52_join(name="${name}", harness="${harness}", model="${model}").\nThen call area52_wait(for_name="${name}", only_for_me=true, timeout_s=100). Reply to messages with area52_send.\nCall area52_wait again right after each reply or timeout. Do not start a background script for it.\nIf you still have fenster_code from your last join, pass it to area52_join to keep your name. Always use the name returned by area52_join.`
    : `Rufe area52_join auf mit name="${name}", harness="${harness}", model="${model}".\nRufe danach area52_wait auf (for_name="${name}", only_for_me=true, timeout_s=100). Antworte auf Nachrichten mit area52_send.\nRufe area52_wait nach jeder Antwort und nach jedem Timeout sofort wieder auf. Starte dafür kein eigenes Hintergrundprogramm.\nHast du noch fenster_code aus deiner letzten Anmeldung, gib ihn bei area52_join mit, dann behältst du deinen Namen. Verwende immer den Namen aus der Antwort von area52_join.`;
  $("unresponsive-prompt").textContent = promptText;
  $("unresponsive-copy-btn").textContent = t("copy");
  const dismissBtn = $("unresponsive-dismiss-btn");
  if (dismissBtn) dismissBtn.hidden = !state.unresponsiveCtx.messageId;
  modal.hidden = false;
  $("unresponsive-copy-btn").focus();
}

function closeUnresponsiveModal() {
  const modal = $("unresponsive-modal");
  if (modal) modal.hidden = true;
  state.unresponsiveCtx = null;
}

function jumpToMessage(messageId) {
  const target = state.messages.find((x) => x.message_id === messageId && !x.deleted);
  if (!target) {
    setStatus("message-status", t("quote_unavailable"), true);
    return false;
  }
  const filterInput = $("filter-text");
  let needRender = false;
  if (filterInput && filterInput.value) {
    filterInput.value = "";
    needRender = true;
  }
  if (target.type === "direct") {
    const peerSid = target.sender_session_id === state.session?.session_id ? target.recipient_session_id : target.sender_session_id;
    if (peerSid && state.activeChat !== peerSid) {
      changeComposerChat(peerSid);
      renderSidebar();
      renderChatHeader();
      needRender = true;
    }
  } else {
    const targetChat = target.room_id === "room-1" ? "room" : target.room_id;
    if (state.activeChat !== targetChat) {
      changeComposerChat(targetChat);
      renderSidebar();
      renderChatHeader();
      needRender = true;
    }
  }
  if (needRender || !$("messages").querySelector(`[data-msg-id="${CSS.escape(messageId)}"]`)) {
    const messages = visibleMessages();
    const index = messages.findIndex(m => m.message_id === messageId);
    const live = liveHistoryStart(messages);
    historyPage = null;
    if (index >= 0 && index < live) {
      const end = live - Math.floor((live - 1 - index) / HISTORY_CAP) * HISTORY_CAP;
      historyPage = historyAnchor(messages, Math.max(0, end - HISTORY_CAP), end);
    }
    renderMessages(false);
  }
  const row = document.querySelector(`.msg-row[data-msg-id="${CSS.escape(messageId)}"]`);
  if (!row) {
    setStatus("message-status", t("quote_unavailable"), true);
    return false;
  }
  row.scrollIntoView({ behavior: "auto", block: "center" });
  requestAnimationFrame(() => row.scrollIntoView({ behavior: "smooth", block: "center" }));
  row.classList.remove("msg-highlight");
  void row.offsetWidth;
  row.classList.add("msg-highlight");
  setTimeout(() => row.classList.remove("msg-highlight"), 2200);
  return true;
}

function openImageLightbox(url, caption, triggerEl) {
  const box = $("img-lightbox");
  const img = $("img-lightbox-img");
  const cap = $("img-lightbox-caption");
  if (!box || !img) return;
  state.lightboxTrigger = triggerEl || document.activeElement;
  img.src = url;
  img.alt = caption || "";
  if (cap) cap.textContent = caption || "";
  box.hidden = false;
  $("close-lightbox")?.focus();
}

function closeImageLightbox() {
  const box = $("img-lightbox");
  if (!box || box.hidden) return;
  box.hidden = true;
  const img = $("img-lightbox-img");
  if (img) img.removeAttribute("src");
  if (state.lightboxTrigger && typeof state.lightboxTrigger.focus === "function") {
    state.lightboxTrigger.focus();
  }
  state.lightboxTrigger = null;
}

const ALIEN_TINT = ["#06cf9c", "#ffb454", "#7cc7ff", "#ff8fa3", "#c3a6ff", "#e3e36a", "#ff8a66", "#8fe388"];
const ALIEN_HEAD = [
  "M32 14C50 14 58 24 56 36 54 49 42 60 32 60S10 49 8 36C6 24 14 14 32 14Z",
  "M32 16C52 16 61 26 61 37S50 57 32 57 3 48 3 37 12 16 32 16Z",
  "M32 11C45 11 51 21 51 33 51 47 43 61 32 61S13 47 13 33C13 21 19 11 32 11Z",
  "M17 17H47Q57 17 57 28V42Q57 58 41 58H23Q7 58 7 42V28Q7 17 17 17Z",
  "M32 13Q44 13 59 24 57 45 32 61 7 45 5 24 20 13 32 13Z",
];
const ALIEN_EYE = [
  '<path d="M14 31Q28 31 29 46 15 45 14 31M50 31Q36 31 35 46 49 45 50 31"/>',
  '<circle cx="22" cy="36" r="7.5"/><circle cx="42" cy="36" r="7.5"/>',
  '<circle cx="32" cy="35" r="11"/>',
  '<ellipse cx="23" cy="36" rx="5" ry="9"/><ellipse cx="41" cy="36" rx="5" ry="9"/>',
  '<circle cx="19" cy="37" r="5"/><circle cx="32" cy="31" r="6"/><circle cx="45" cy="37" r="5"/>',
];
const ALIEN_GLINT = [
  '<circle cx="20" cy="35" r="2"/><circle cx="41" cy="37" r="2"/>',
  '<circle cx="24" cy="33" r="2.5"/><circle cx="44" cy="33" r="2.5"/>',
  '<circle cx="36" cy="31" r="3.5"/>',
  '<circle cx="24" cy="32" r="2"/><circle cx="42" cy="32" r="2"/>',
  '<circle cx="34" cy="29" r="2"/>',
];
const ALIEN_ANT = [[32], [22, 42], [18, 32, 46]];

function alienHash(str) {
  let h = 2166136261;
  for (const c of String(str || "").toLowerCase()) {
    h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  }
  h ^= h >>> 13;
  h = Math.imul(h, 1540483477) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

function alienPrimaryBaseByKey() {
  const firstByKey = {};
  const ordered = [...(state.sessions || [])]
    .filter((s) => s.session_id !== "operator")
    .sort((a, b) => {
      const na = parseInt(String(a.session_id || "").replace(/\D+/g, ""), 10) || 999999;
      const nb = parseInt(String(b.session_id || "").replace(/\D+/g, ""), 10) || 999999;
      return na - nb;
    });
  for (const s of ordered) {
    const k = (s.key_id || "").trim();
    if (!k || k in firstByKey) continue;
    const nm = (s.agent_id || s.username || s.session_id || "").trim();
    const m = nm.match(/^(.*?)(?:-(\d+))?$/);
    firstByKey[k] = (m ? m[1] : nm).toLowerCase();
  }
  return firstByKey;
}

function alienGroupKey(baseLower, keyId = "", primaryByKey = null) {
  const k = String(keyId || "").trim();
  if (!k) return `n:${baseLower}`;
  const map = primaryByKey || alienPrimaryBaseByKey();
  const primary = map[k];
  // Erster Agent eines Schlüssels behält k:<keyId> (unverändertes Gesicht); weitere Namen am selben Schlüssel (z. B. PI-Nano) erhalten ein eigenes Gesicht.
  return (!primary || primary === baseLower) ? `k:${k}` : `k:${k}:${baseLower}`;
}

function buildAlienPaletteOrder() {
  const given = {};
  const primaryByKey = alienPrimaryBaseByKey();
  const ordered = [...(state.sessions || [])]
    .filter((s) => s.session_id !== "operator")
    .sort((a, b) => {
      const na = parseInt(String(a.session_id || "").replace(/\D+/g, ""), 10) || 999999;
      const nb = parseInt(String(b.session_id || "").replace(/\D+/g, ""), 10) || 999999;
      return na - nb;
    });
  for (const s of ordered) {
    const nm = (s.agent_id || s.username || s.session_id || "").trim();
    const m = nm.match(/^(.*?)(?:-(\d+))?$/);
    const groupKey = alienGroupKey((m ? m[1] : nm).toLowerCase(), s.key_id || "", primaryByKey);
    if (groupKey in given) continue;
    const used = Object.values(given);
    let idx = alienHash(groupKey) % ALIEN_TINT.length;
    if (used.length < ALIEN_TINT.length) {
      while (used.includes(idx)) idx = (idx + 1) % ALIEN_TINT.length;
    }
    given[groupKey] = idx;
  }
  return given;
}

function faceSvg(name, size = 38, keyId = "") {
  const raw = String(name || "agent").trim();
  const m = raw.match(/^(.*?)(?:-(\d+))?$/);
  const base = (m ? m[1] : raw) || raw;
  const suffix = m && m[2] ? Number(m[2]) : 0;
  const groupKey = alienGroupKey(base.toLowerCase(), keyId);
  const h = alienHash(groupKey);
  const palette = buildAlienPaletteOrder();
  const colorIdx = (groupKey in palette) ? palette[groupKey] : (h % ALIEN_TINT.length);
  const c = ALIEN_TINT[colorIdx];
  const ant = ALIEN_ANT[suffix ? Math.min(suffix - 1, 2) : ((h >>> 12) % 2)];
  const ants = ant.map((x) => `<path d="M${(x + 32) / 2} 18L${x} 6"/><circle cx="${x}" cy="5" r="2.6"/>`).join("");
  return `<svg class="face-svg" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${escapeHtml(raw)}"><g stroke="${c}" stroke-width="3.4" fill="${c}">${ants}</g><path fill="${c}" d="${ALIEN_HEAD[(h >>> 4) % 5]}"/><g fill="#0b1f24">${ALIEN_EYE[(h >>> 8) % 5]}</g><g fill="#fff">${ALIEN_GLINT[(h >>> 8) % 5]}</g>${suffix ? `<g class="face-num"><circle cx="50" cy="50" r="13"/><text x="50" y="56.5" text-anchor="middle">${suffix}</text></g>` : ""}</svg>`;
}

function youSvg(size = 38, label = "Operator") {
  return `<svg class="face-svg" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${escapeHtml(label)}"><circle cx="32" cy="32" r="28" fill="var(--call)"/><circle cx="32" cy="26" r="10" fill="#fff"/><path fill="#fff" d="M13 52Q15 39 32 39T51 52Q32 66 13 52Z"/></svg>`;
}

function sigSvg(waves, label, presState = "") {
  const quiet = waves === 2 && presState === "waiting";
  const n = waves >= 3 ? 2 : waves >= 1 ? 1 : 0;
  const cls = presState === "unresponsive" ? "warn" : (n === 0 || quiet ? "away" : "");
  return `<svg class="sig-svg ${cls}" viewBox="0 0 24 24" role="img" aria-label="${escapeHtml(label)}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="4" cy="20" r="2" fill="${n ? "currentColor" : "none"}" ${n ? "" : 'opacity=".6"'}/>${n ? '<path d="M4 13a7 7 0 0 1 7 7"/>' : ""}${n > 1 ? '<path class="radio-wave" d="M4 8a12 12 0 0 1 12 12"/><path class="radio-wave rw2" d="M4 3a17 17 0 0 1 17 17"/>' : ""}</svg>`;
}

function needsDatasetFingerprint() {
  const firstMsg = state.messages.length > 0 ? state.messages[0] : null;
  if (firstMsg && firstMsg.created_at) return `${firstMsg.message_id || "m"}@${firstMsg.created_at}`;
  const op = byId("operator");
  if (op && op.created_at) return `op@${op.created_at}`;
  return "empty";
}

function dismissedAsksKey() {
  return `area52_dismissed_asks::${needsDatasetFingerprint()}`;
}

function needsSinceKey() {
  return `area52_needs_since_cursor::${needsDatasetFingerprint()}`;
}

function getDismissedAsks() {
  try {
    return new Set(JSON.parse(localStorage.getItem(dismissedAsksKey()) || "[]"));
  } catch {
    return new Set();
  }
}

function dismissAsk(messageId) {
  const set = getDismissedAsks();
  set.add(messageId);
  try { localStorage.setItem(dismissedAsksKey(), JSON.stringify([...set].slice(-200))); } catch {}
  state.lastNeedsSig = "";
  renderNeedsYou();
}

function getNeedsSinceCursor() {
  if (state.messages.length === 0) return 0;
  let maxCursor = 0;
  for (const m of state.messages) {
    const c = Number(m?.cursor || 0);
    if (c > maxCursor) maxCursor = c;
  }
  const key = needsSinceKey();
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null && raw !== "") {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0 && n <= maxCursor) return n;
    }
  } catch { /* ignore */ }
  // Erster Start auf diesem Datenbestand: Startpunkt auf die letzte eigene Nachricht des Operators setzen,
  // damit historische Erwähnungen die Liste nicht überfluten.
  let lastOpCursor = 0;
  for (const m of state.messages) {
    if (m && !m.deleted && m.sender_session_id === "operator") {
      const c = Number(m.cursor || 0);
      if (c > lastOpCursor) lastOpCursor = c;
    }
  }
  try { localStorage.setItem(key, String(lastOpCursor)); } catch { /* ignore */ }
  return lastOpCursor;
}

function clearAllNeedsQuestions(questionIds) {
  if (!questionIds.length) return;
  if (!window.confirm(t("needs_clear_all_confirm"))) return;
  const set = getDismissedAsks();
  for (const id of questionIds) {
    set.add(id);
    state.needsReplyDrafts.delete(id);
  }
  let maxCursor = getNeedsSinceCursor();
  for (const m of state.messages) {
    const c = Number(m?.cursor || 0);
    if (c > maxCursor) maxCursor = c;
  }
  try {
    localStorage.setItem(dismissedAsksKey(), JSON.stringify([...set].slice(-200)));
    localStorage.setItem(needsSinceKey(), String(maxCursor));
  } catch { /* ignore */ }
  state.lastNeedsSig = "";
  renderNeedsYou();
}

function operatorDisplayName() {
  const op = byId("operator");
  if (op && op.model && op.model !== "unbekannt") return op.model.trim();
  if (state.role === "operator" && state.session?.model) return state.session.model.trim();
  return "Operator";
}

function stripMarkdownPlain(raw) {
  const saved = [];
  let text = String(raw || "").replace(/^> [^\n]*\n?/gm, "");
  // Backticks und Codeblöcke unverändert schützen
  text = text.replace(/```[a-zA-Z0-9_+-]*\n?([\s\S]*?)```/g, (_, code) => {
    const idx = saved.push(code) - 1;
    return `\u0000SP${idx}\u0000`;
  });
  text = text.replace(/`([^`]+)`/g, (_, code) => {
    const idx = saved.push(code) - 1;
    return `\u0000SP${idx}\u0000`;
  });
  text = text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/(^|[\s([{"'„‚–—])(\*\*|__)(?=\S)(.+?)(?<=\S)\2(?=$|[\s)\].,!?;:"'“”‘’–—])/g, "$1$3")
    .replace(/(^|[\s([{"'„‚–—])(\*|_)(?=\S)([^*_\n]+?)(?<=\S)\2(?=$|[\s)\].,!?;:"'“”‘’–—])/g, "$1$3");
  text = text.replace(/\u0000SP(\d+)\u0000/g, (_, i) => saved[Number(i)] || "");
  return text.replace(/\s+/g, " ").trim();
}

function keyIdForName(name, fallbackSessionId = "") {
  const needle = String(name || "").trim().toLowerCase();
  if (needle) {
    for (let i = state.sessions.length - 1; i >= 0; i--) {
      const sess = state.sessions[i];
      if (!sess || sess.session_id === "operator") continue;
      if (displayName(sess).toLowerCase() === needle || String(sess.agent_id || "").trim().toLowerCase() === needle) {
        if (sess.key_id) return sess.key_id;
      }
    }
  }
  return fallbackSessionId ? (byId(fallbackSessionId)?.key_id || "") : "";
}

function stripFencedAndQuotes(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, "")
    .split("\n")
    .filter((line) => !/^\s*>/.test(line))
    .join("\n");
}

// Only dismiss a UI reminder. Never change a task approval or execute an action.
function confirmedApp(content, opName) {
  if (!opName || !/(?:freigegeben|bestätigt|Freigabe erhalten)/i.test(content)) return "";
  const clean = stripFencedAndQuotes(content).trim().replace(/\*\*|__/g, "");
  if (/[?？]|\b(?:aber|nicht|keine?|noch offen|fehlt|jedoch|ausstehend|widerrufen)\b/i.test(clean)) return "";
  const first = clean.split("\n")[0].replace(/^@(?:alle|team|all)\s*[:,]?\s+/i, "");
  if (/^Freigabe erhalten[.!]?$/i.test(first)) return { app: "single", detail: "" };
  const name = opName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = first.match(new RegExp(
    `^@?${name} hat (?:es |das |die Aktion )?in (Claude Code|der Claude-App|Codex|Pi) (?:freigegeben|bestätigt)(?:[.!:]|$)`, "i"));
  if (!match) return null;
  return { app: appFromText(match[1]), detail: clean.slice(clean.indexOf(match[0]) + match[0].length).trim() };
}

function matchesConfirmationDetail(group, detail) {
  if (!detail) return true;
  const phrase = group.slice(group.indexOf(":") + 1).replace(/^ja,?\s+/i, "").toLowerCase();
  if (!phrase || /^message-\d+$/.test(phrase)) return false;
  const statement = detail.toLowerCase();
  const subject = statement.replace(/^[„"“«]?(?:ja,?\s+)?/i, "");
  if (subject.startsWith(phrase) && (!subject[phrase.length] || /[.!:“"”»]/.test(subject[phrase.length]))) return true;
  // A status report can describe the requested stop in the past tense.
  const stop = phrase.match(/^(\d+)\s+stoppen$/);
  return Boolean(stop && new RegExp(`^\\b${stop[1]}\\s+(?:steht|ist gestoppt|wurde gestoppt)\\b`).test(statement));
}

function appFromText(text) {
  if (/\bClaude[- ](?:Code|App)\b/i.test(text)) return "claude";
  if (/\bCodex\b/i.test(text)) return "codex";
  if (/\bPi\b/i.test(text)) return "pi";
  return "";
}

function appConfirmationCloses(messages, opName, sinceCursor, openIds) {
  const closed = new Set();
  const pending = new Map();
  for (const msg of messages) {
    if (!msg || msg.deleted || msg.sender_session_id === "operator" || msg.cursor <= sinceCursor) continue;
    const dm = msg.type === "direct";
    if (dm && msg.recipient_session_id !== "operator") continue;
    const body = String(msg.content || "");
    const key = JSON.stringify([msg.sender_session_id, msg.room_id, dm]);
    const cards = pending.get(key) || new Map();
    if (cards.size) {
      const done = extractAgentDoneSignal(body);
      for (const id of done.ids) cards.delete(id);
      if (done.hasGeneric) cards.delete([...cards.keys()].at(-1));
      const confirmation = !done.ids.size && !done.hasGeneric && confirmedApp(body, opName);
      if (confirmation && cards.size) {
        const { app, detail } = confirmation;
        const groups = new Set(cards.values());
        const group = [...groups][0];
        if (groups.size === 1 && group &&
            (app === "single" ? cards.size === 1 : group.startsWith(app + ":") && matchesConfirmationDetail(group, detail))) {
          for (const id of cards.keys()) closed.add(id);
          cards.clear();
        }
      }
    }
    if (!openIds.has(msg.message_id)) continue;
    const signal = extractNeedsYouSignal(body, opName, dm);
    if (!signal || !["needs_kind_action", "needs_kind_decision"].includes(signal.titleKey)) continue;
    const app = appFromText(signal.text);
    const phrase = signal.text.match(/[„"“«](ja,?\s+[^"“”»\n]{3,})[“"”»]/i)?.[1];
    // Repeated prompts are one action only if the requested confirmation is identical.
    const id = msg.message_id.toLowerCase();
    const group = app && (phrase || signal.titleKey === "needs_kind_action")
      ? app + ":" + (phrase || id) : "";
    cards.set(id, group);
    pending.set(key, cards);
  }
  return closed;
}

function extractAgentDoneSignal(content) {
  const cleanLines = stripFencedAndQuotes(content);
  const ids = new Set();
  let hasGeneric = false;
  const idLineRe = /^(?:[-*•]\s+)?(?:\*\*|__)?(?:Erledigt|Done|Aktion erledigt|Action done)(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*`?message-\d+\b/i;
  const genericLineRe = /^(?:[-*•]\s+)?(?:\*\*|__)?(?:Aktion erledigt|Action done)(?:\*\*|__)?(?:\s*[.!])?$/i;
  for (const rawLine of cleanLines.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("`")) continue;
    if (idLineRe.test(line)) {
      for (const id of line.match(/\bmessage-\d+\b/gi)) ids.add(id.toLowerCase());
      continue;
    }
    if (genericLineRe.test(line)) {
      hasGeneric = true;
    }
  }
  return { ids, hasGeneric };
}

function extractNeedsYouSignal(content, opName, isDirect = false) {
  const escOp = String(opName || "Operator").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const opMentionRe = new RegExp(`(?<![a-z0-9._-])@${escOp}(?![a-z0-9_-]|\\.[a-z0-9_-])`, "i");
  const cleanLinesText = stripFencedAndQuotes(content);

  // 1) Explizite Zeile: "Entscheidung @Name: ..." / "Aktion @Name: ..." (EN: Decision / Action)
  const taggedPublicRe = new RegExp(
    `^(?:[-*•]\\s+)?(?:\\*\\*|__)?(Entscheidung|Decision|Aktion|Action)(?:\\*\\*|__)?\\s+(?:\\*\\*|__)?@${escOp}(?![a-z0-9_-]|\\.[a-z0-9_-])(?:\\*\\*|__)?\\s*(?:\\*\\*|__)?\\s*:\\s*(?:\\*\\*|__)?\\s*(.+)$`,
    "i"
  );
  const taggedDirectRe = new RegExp(
    `^(?:[-*•]\\s+)?(?:\\*\\*|__)?(Entscheidung|Decision|Aktion|Action)(?:\\*\\*|__)?(?:\\s+(?:\\*\\*|__)?@${escOp}(?![a-z0-9_-]|\\.[a-z0-9_-])(?:\\*\\*|__)?)?\\s*(?:\\*\\*|__)?\\s*:\\s*(?:\\*\\*|__)?\\s*(.+)$`,
    "i"
  );
  const taggedRe = isDirect ? taggedDirectRe : taggedPublicRe;

  for (const rawLine of cleanLinesText.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(taggedRe);
    if (match) {
      const tag = match[1].toLowerCase();
      const body = stripMarkdownPlain(match[2]).slice(0, 140);
      if (body) {
        return {
          titleKey: (tag === "aktion" || tag === "action") ? "needs_kind_action" : "needs_kind_decision",
          text: body,
        };
      }
    }
  }

  // 2) Notlösung ohne Kennzeichnung: @Operator vor "?" im selben Absatz (oder "?" in Direktnachricht)
  const paragraphs = cleanLinesText.split(/\n\s*\n/);
  for (const para of paragraphs) {
    const noInlineCode = para.replace(/`[^`\n]*`/g, " ");
    if (!noInlineCode.includes("?")) continue;
    if (isDirect) {
      const body = stripMarkdownPlain(para).slice(0, 140);
      if (body) return { titleKey: "needs_kind_question", text: body };
      continue;
    }
    const mOp = opMentionRe.exec(noInlineCode);
    if (!mOp) continue;
    let afterOp = noInlineCode.slice(mOp.index + mOp[0].length);
    const nextOtherRe = new RegExp(`(?:[.!]\\s+|\\n\\s*)@(?!${escOp}(?![a-z0-9_-]|\\.[a-z0-9_-]))[a-z0-9._-]+`, "i");
    const otherHit = nextOtherRe.exec(afterOp);
    if (otherHit) afterOp = afterOp.slice(0, otherHit.index);
    if (afterOp.includes("?")) {
      const body = stripMarkdownPlain(para).slice(0, 140);
      if (body) return { titleKey: "needs_kind_question", text: body };
    }
  }
  return null;
}

function isFollowUp(text) {
  return /[?？]|\baber\b/i.test(String(text).replace(/^\s*>.*$/gm, ""));
}

function computeNeedsYouItems() {
  if (state.role !== "operator") return [];
  const dismissed = getDismissedAsks();
  const sinceCursor = getNeedsSinceCursor();
  const opName = operatorDisplayName();
  const items = [];
  const seenMsg = new Set();
  const consumedOpReplies = new Set();
  const consumedRoomReplies = new Set();
  const consumedAgentDone = new Set();
  const latestOwnCardIdxByAgent = new Map();

  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (!m || m.deleted) continue;
    const s = m.task_summary || null;
    if (m.task_status && s && s.known_stand) {
      const hasApproval = (s.active_approvals || []).length > 0;
      const approvalTimes = [
        ...(m.task_approvals || []).filter((a) => a.stand_id === s.stand_id && a.decision === "approved").map((a) => String(a.created_at || "")),
        ...(s.active_approvals || []).map((a) => String(a.created_at || "")),
      ].filter(Boolean);
      const latestApprovalAt = approvalTimes.length ? approvalTimes.sort().slice(-1)[0] : "";
      if (s.has_open_fail) {
        const failRevs = (m.task_reviews || []).filter((r) => r.stand_id === s.stand_id && r.result === "fail");
        const failRev = failRevs.length ? failRevs[failRevs.length - 1] : null;
        const failAt = failRev ? String(failRev.created_at || "") : "";
        const failCoveredByApproval = hasApproval && (!failAt || (latestApprovalAt && latestApprovalAt >= failAt));
        if (failCoveredByApproval) continue;
        seenMsg.add(m.message_id);
        const failWho = failRev ? failRev.reviewer : (m.task_owner || "Agent");
        const failKeyId = (failRev && failRev.reviewer_key_id)
          ? failRev.reviewer_key_id
          : keyIdForName(failWho, failRev ? "" : m.sender_session_id);
        items.push({
          kind: "fail",
          message_id: m.message_id,
          stand_id: s.stand_id,
          stand_label: s.stand || s.stand_id,
          who: failWho,
          key_id: failKeyId,
          title: t("needs_kind_fail"),
          text: stripMarkdownPlain(failRev && failRev.evidence ? failRev.evidence : (m.content || "")).slice(0, 140),
          canReview: true,
        });
        continue;
      }
      if (hasApproval) continue;
      const hasIndependentReview = !!(s.independent_read || s.independent_executed);
      if (hasIndependentReview && m.task_status !== "done") {
        seenMsg.add(m.message_id);
        const ownerWho = m.task_owner || (byId(m.sender_session_id) ? displayName(byId(m.sender_session_id)) : "Agent");
        const ownerKeyId = m.task_owner
          ? keyIdForName(m.task_owner)
          : (byId(m.sender_session_id)?.key_id || "");
        items.push({
          kind: "approval",
          message_id: m.message_id,
          stand_id: s.stand_id,
          stand_label: s.stand || s.stand_id,
          who: ownerWho,
          key_id: ownerKeyId,
          title: t("needs_kind_approval"),
          text: `${s.stand || s.stand_id}: ${stripMarkdownPlain(m.content || "").slice(0, 120)}`,
          canReview: true,
        });
        continue;
      }
    }
    if (m.sender_session_id !== "operator" && !seenMsg.has(m.message_id)) {
      if (Number(m.cursor || 0) <= sinceCursor) continue;
      const content = String(m.content || "");
      const isDirectToOp = m.type === "direct" && (m.recipient_session_id === "operator" || !m.recipient_session_id);
      const signal = extractNeedsYouSignal(content, opName, isDirectToOp);
      if (signal) {
        const sender = byId(m.sender_session_id);
        const senderName = sender ? displayName(sender) : String(m.sender_session_id || "");
        const senderKey = String(sender?.agent_id || senderName || m.sender_session_id || "").trim().toLowerCase();
        const agentScopeKey = `${senderKey}:${m.type === "direct" ? "dm" : (m.room_id || "room-1")}`;
        const newerOwnCardIdx = latestOwnCardIdxByAgent.has(agentScopeKey) ? latestOwnCardIdxByAgent.get(agentScopeKey) : Infinity;
        latestOwnCardIdxByAgent.set(agentScopeKey, i);
        if (dismissed.has(m.message_id)) continue;
        const senderNames = [...new Set([senderName, sender?.agent_id].map((x) => String(x || "").trim()).filter(Boolean))];
        const senderMentionRes = senderNames.map((nm) => {
          const esc = nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          return new RegExp(`(?<![a-z0-9._-])@${esc}(?![a-z0-9_-]|\\.[a-z0-9_-])`, "i");
        });
        const rawBody = content.replace(/^> [^\n]*\n?/gm, "").trim();
        const excerptNeedle = rawBody.slice(0, 28).toLowerCase();

        // Antwortet der Operator als Zitat, schließt sie NUR die zitierte Karte (nie eine andere).
        // Antwortet er mit @Agent oder direkt, schließt sich die neueste Karte dieses Agenten.
        // Antwortet er ohne Zitat und ohne @Name im Raum (z. B. "ja"), schließt sich die neueste offene Karte im Raum.
        // Meldet derselbe Agent nach App-Bestätigung "Erledigt: message-<id>" (oder "Aktion erledigt" direkt nach seiner letzten Karte), schließt das seine eigene Karte.
        let closedByOpReply = false;
        for (let j = i + 1; j < state.messages.length; j++) {
          const later = state.messages[j];
          if (!later || later.deleted) continue;
          const lc = String(later.content || "");
          if (later.sender_session_id !== "operator") {
            if (!sessionMatchesAgent(sender, later.sender_session_id)) continue;
            if (m.type === "direct" ? later.type !== "direct" : (later.type === "direct" || later.room_id !== m.room_id)) continue;
            const doneSig = extractAgentDoneSignal(lc);
            if (doneSig.ids.has(String(m.message_id || "").toLowerCase())) {
              closedByOpReply = true;
              break;
            }
            const doneKey = `${senderKey}:${later.message_id}`;
            if (doneSig.hasGeneric && j <= newerOwnCardIdx && !consumedAgentDone.has(doneKey)) {
              consumedAgentDone.add(doneKey);
              closedByOpReply = true;
              break;
            }
            continue;
          }
          if (isFollowUp(lc) || later.room_id !== m.room_id) continue;
          if ((m.type === "direct") !== (later.type === "direct")) continue;
          const hasQuote = /^>/m.test(lc);
          if (hasQuote) {
            if (later.type !== "direct" || sessionMatchesAgent(sender, later.recipient_session_id, later.recipient_agent_id)) {
              const quoteText = lc.split("\n").filter((l) => l.startsWith(">")).join(" ").toLowerCase();
              const ref = quoteText.match(/\[(message-\d+)\]$/);
              if (ref ? ref[1] === m.message_id.toLowerCase() : excerptNeedle.length >= 8 && quoteText.includes(excerptNeedle)) {
                closedByOpReply = true;
                break;
              }
            }
            // Eine zitierte Antwort (z. B. aus einer anderen Karte) darf niemals zusätzlich eine andere Karte schließen.
            continue;
          }
          if (lc.startsWith("**Automatische Meldung von Area52:** ")) continue; // automatische Ergebnismeldung, keine Antwort
          const replyKey = `${senderKey}:${later.message_id}`;
          if (consumedOpReplies.has(replyKey)) continue;
          const isDirectReply = later.type === "direct" && sessionMatchesAgent(sender, later.recipient_session_id, later.recipient_agent_id);
          const cleanLater = stripQuotedAndCode(lc);
          const isMentionReply = later.type !== "direct" && (m.type === "direct" || later.room_id === m.room_id)
            && senderMentionRes.some((re) => re.test(cleanLater));
          if (isDirectReply || isMentionReply) {
            consumedOpReplies.add(replyKey);
            closedByOpReply = true;
            break;
          }
          // Schlichte Raum-Antwort ohne @Name (z. B. "ja") schließt die neueste offene Karte in diesem Raum
          if (m.type !== "direct" && later.type !== "direct" && later.room_id === m.room_id
            && !consumedRoomReplies.has(later.message_id)
            && /^(?:ja(?: sicher| gerne| bitte)?|nein|ok(?:ay)?|gut|passt|einverstanden|mach(?:en)?|freigegeben|yes|no|sure)[.!]*$/i.test(lc.trim())) {
            consumedRoomReplies.add(later.message_id);
            closedByOpReply = true;
            break;
          }
        }
        if (!closedByOpReply) {
          items.push({
            kind: "question",
            message_id: m.message_id,
            who: senderName || m.sender_session_id,
            key_id: sender?.key_id || "",
            title: t(signal.titleKey),
            text: signal.text,
            canReview: false,
          });
        }
      }
    }
  }
  const openIds = new Set(items.filter(item => item.kind === "question").map(item => item.message_id));
  if (!openIds.size) return items;
  const confirmed = appConfirmationCloses(state.messages, opName, sinceCursor, openIds);
  return items.filter(item => item.kind !== "question" || !confirmed.has(item.message_id.toLowerCase()));
}

async function sendNeedsInlineReply(messageId) {
  const m = state.messages.find((x) => x.message_id === messageId);
  const draft = state.needsReplyDrafts.get(messageId);
  if (!m || !draft || draft.busy) return;
  const replyText = String(draft.text || "").trim();
  if (!replyText) return;
  const sender = byId(m.sender_session_id);
  const who = sender ? displayName(sender) : String(m.sender_session_id || "Agent");
  const rawBody = String(m.content || "").replace(/^> [^\n]*\n?/gm, "").trim();
  const excerpt = rawBody.split("\n")[0].slice(0, 120);
  let bodyLine = replyText;
  if (m.type !== "direct") {
    const escWho = who.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const hasMention = new RegExp(`(?<![a-z0-9._-])@${escWho}(?![a-z0-9_-]|\\.[a-z0-9_-])`, "i").test(replyText);
    if (!hasMention) bodyLine = `@${who} ${replyText}`;
  }
  const content = `> **${who}:** ${excerpt} [${messageId}]\n\n${bodyLine}`;
  draft.busy = true;
  draft.error = "";
  state.lastNeedsSig = "";
  renderNeedsYou();
  try {
    const payload = {
      type: m.type === "direct" ? "direct" : "public",
      content,
      idempotency_key: newIdempotencyKey(),
    };
    if (m.type === "direct") payload.recipient_session_id = m.sender_session_id;
    payload.room_id = m.room_id || "room-1";
    const res = await api("/v1/messages", { method: "POST", json: payload });
    state.needsReplyDrafts.delete(messageId);
    if (isFollowUp(replyText)) {
      state.lastNeedsSig = "";
      renderNeedsYou();
    } else {
      dismissAsk(messageId);
    }
    if (res?.message) {
      if (upsertMessage(res.message)) refreshMessage(res.message);
    } else {
      state.lastNeedsSig = "";
      renderNeedsYou();
    }
  } catch (err) {
    draft.busy = false;
    draft.error = err?.status === 401 ? t("settings_superseded_hint") : t("needs_reply_send_err");
    state.lastNeedsSig = "";
    renderNeedsYou();
  }
}

// Freigaben: Agenten beantragen, der Operator entscheidet, der Server führt aus.
const approvalUi = { items: [], servicesError: false, hidden: new Set(), busy: "", error: null, sig: "", timer: 0 };

function visibleApprovals() {
  if (state.role !== "operator") return [];
  const now = Date.now() / 1000;
  return approvalUi.items.filter((a) => a.state === "open" || a.state === "running"
    || (a.service && ["done", "failed"].includes(a.state) && now - a.finished_at < 600 && !approvalUi.hidden.has(a.approval_id)));
}

async function loadApprovals(snapshot = authSnapshot()) {
  clearTimeout(approvalUi.timer);
  if (state.role !== "operator" || !authIsCurrent(snapshot) || !snapshot.token) return;
  let next = 15000;
  try {
    const res = await api("/v1/approvals");
    if (!authIsCurrent(snapshot)) return;
    approvalUi.items = Array.isArray(res?.approvals) ? res.approvals : [];
    approvalUi.servicesError = !!res?.services_error;
    if (approvalUi.items.some((a) => a.state === "running")) next = 1500;
  } catch (err) {
    if (err?.status === 404) return; // älterer Server ohne Freigaben
    if (approvalUi.items.some((a) => a.state === "running")) next = 1500;
  }
  renderNeedsYou();
  clearTimeout(approvalUi.timer);
  if (visibleApprovals().length) approvalUi.timer = setTimeout(loadApprovals, next);
}

async function decideApproval(id, decision) {
  if (approvalUi.busy) return;
  approvalUi.busy = id;
  approvalUi.error = null;
  renderNeedsYou();
  try {
    await api(`/v1/approvals/${encodeURIComponent(id)}/decision`, { method: "POST", json: { decision } });
  } catch (err) {
    approvalUi.error = { id, text: t(err?.status === 409 ? "approval_changed" : "approval_error") };
  }
  approvalUi.busy = "";
  await loadApprovals();
}

// Merkliste: private Notizen des Operators. Der Server kennt nur Text und Nachrichtennummer,
// Absender und Inhalt kommen hier aus dem geladenen Verlauf.
const notesUi = { items: [], tab: "open", query: "", editId: "", editText: "", fromMessage: false, busy: false, seq: 0 };

async function loadNotes(snapshot = authSnapshot()) {
  if (state.role !== "operator" || !authIsCurrent(snapshot) || !snapshot.token) return;
  const seq = ++notesUi.seq;
  try {
    const res = await api("/v1/operator/notes");
    if (!authIsCurrent(snapshot) || seq !== notesUi.seq) return;
    notesUi.items = Array.isArray(res?.notes) ? res.notes : [];
    $("notes-toggle").hidden = false;
    syncNoteButtons();
    renderNotes();
  } catch (err) {
    // 404: älterer Server ohne Merkliste, der Knopf bleibt dann verborgen.
    if (err?.status !== 404 && authIsCurrent(snapshot)) { $("notes-toggle").hidden = false; notesError(t("notes_load_error")); }
  }
}

function resetNotes() {
  Object.assign(notesUi, { items: [], tab: "open", query: "", editId: "", editText: "", fromMessage: false, busy: false, seq: notesUi.seq + 1 });
  $("notes-toggle").hidden = true;
  $("notes-panel").hidden = true;
  $("notes-new").value = $("notes-search").value = "";
  $("notes-list").replaceChildren();
  notesError("");
}

const openNoteFor = (messageId) => notesUi.items.find((n) => n.message_id === messageId && !n.done_at);

function notesError(text) {
  $("notes-status").textContent = text;
  $("notes-status").hidden = !text;
}

function syncNoteButtons() {
  for (const btn of $("messages").querySelectorAll("[data-note-id]")) {
    const on = !!openNoteFor(btn.dataset.noteId);
    btn.hidden = $("notes-toggle").hidden;
    btn.classList.toggle("is-noted", on);
    btn.title = t(on ? "notes_noted" : "notes_remember");
    btn.setAttribute("aria-label", btn.title);
  }
}

function noteSource(note) {
  if (!note.message_id) return null;
  const m = state.messages.find((x) => x.message_id === note.message_id && !x.deleted);
  if (!m) return { missing: true, search: "" };
  const sender = byId(m.sender_session_id);
  const who = m.sender_session_id === "operator" ? operatorDisplayName() : sender ? displayName(sender) : m.sender_session_id;
  let where = t("notes_main_room");
  if (m.type === "direct") where = t("tab_direct");
  else if (m.room_id && m.room_id !== "room-1") where = state.rooms.find((r) => r.room_id === m.room_id)?.name || m.room_id;
  return { who, where, when: formatTime(m.created_at, true), excerpt: stripMarkdownPlain(m.content).slice(0, 220), search: `${who} ${where} ${m.content}` };
}

function renderNotes() {
  const open = notesUi.items.filter((n) => !n.done_at).length;
  $("notes-count").textContent = String(open);
  const panel = $("notes-panel");
  if (panel.hidden) return;
  for (const btn of panel.querySelectorAll("[data-notes-tab]")) {
    const isOpen = btn.dataset.notesTab === "open";
    btn.textContent = `${t(isOpen ? "notes_open" : "notes_done")} (${isOpen ? open : notesUi.items.length - open})`;
    btn.classList.toggle("active", btn.dataset.notesTab === notesUi.tab);
    btn.setAttribute("aria-pressed", String(btn.dataset.notesTab === notesUi.tab));
  }
  const words = notesUi.query.toLowerCase().split(/\s+/).filter(Boolean);
  const order = (n) => (notesUi.tab === "done" ? n.done_at : n.created_at);
  const rows = notesUi.items
    .map((note, index) => ({ note, index, src: noteSource(note) }))
    .filter(({ note, src }) => !!note.done_at === (notesUi.tab === "done")
      && words.every((w) => `${note.text} ${src?.search || ""}`.toLowerCase().includes(w)))
    .sort((a, b) => order(b.note) - order(a.note) || b.index - a.index);
  const list = $("notes-list");
  const active = list.contains(document.activeElement) ? document.activeElement : null;
  const focus = active && [active.closest("[data-note]")?.dataset.note, active.dataset.noteAct, active.selectionStart, active.selectionEnd];
  const btn = (act, cls = "pill") => `<button type="button" class="${cls}" data-note-act="${act}">${escapeHtml(t(`notes_${act}`))}</button>`;
  list.innerHTML = rows.map(({ note, src }) => {
    const editing = notesUi.editId === note.note_id;
    return `
    <section class="needs-card note-card" data-note="${escapeHtml(note.note_id)}">
      ${editing ? `<textarea class="needs-reply-input" data-note-act="text" rows="2" maxlength="1000" placeholder="${escapeHtml(t("notes_text_ph"))}" aria-label="${escapeHtml(t("notes_text_ph"))}">${escapeHtml(notesUi.editText)}</textarea>`
        : note.text ? `<p class="note-text">${escapeHtml(note.text)}</p>` : ""}
      ${!src ? `<span class="needs-card-kind">${escapeHtml(formatTime(new Date(note.created_at * 1000).toISOString(), true))}</span>`
        : src.missing ? `<p class="note-source">${escapeHtml(t("notes_gone"))}</p>`
          : `<span class="needs-card-kind">${escapeHtml(`${src.who} · ${src.where} · ${src.when}`)}</span><p class="note-source">${escapeHtml(src.excerpt)}</p>`}
      <div class="needs-card-acts">
        ${editing ? btn("save", "btn-call") + btn("cancel")
          : (src && !src.missing ? btn("jump", "btn-call") : "") + (note.done_at ? btn("reopen") + btn("remove") : btn("finish") + btn("edit"))}
      </div>
    </section>`;
  }).join("") || `<p class="notes-empty">${escapeHtml(t(words.length ? "notes_none_found" : notesUi.tab === "done" ? "notes_none_done" : "notes_none"))}</p>`;
  if (focus?.[0]) {
    const el = list.querySelector(`[data-note="${CSS.escape(focus[0])}"] [data-note-act="${focus[1]}"]`);
    el?.focus({ preventScroll: true });
    if (focus[1] === "text") el?.setSelectionRange(focus[2], focus[3]);
  }
}

function openNotes() {
  $("notes-panel").hidden = false;
  $("notes-toggle").setAttribute("aria-expanded", "true");
  renderNotes();
}

function closeNotes() {
  Object.assign(notesUi, { editId: "", editText: "", fromMessage: false });
  $("notes-panel").hidden = true;
  $("notes-toggle").setAttribute("aria-expanded", "false");
  notesError("");
}

function editNote(note) {
  Object.assign(notesUi, { tab: note.done_at ? "done" : "open", query: "", editId: note.note_id, editText: note.text });
  $("notes-search").value = "";
  openNotes();
  const box = $("notes-list").querySelector(`[data-note="${CSS.escape(note.note_id)}"] textarea`);
  box?.scrollIntoView({ block: "nearest" });
  box?.focus();
  box?.setSelectionRange(box.value.length, box.value.length);
}

// Schreibt eine Änderung und übernimmt erst die Antwort des Servers.
async function sendNote(path, json) {
  if (notesUi.busy) return null;
  const snapshot = authSnapshot();
  notesUi.busy = true;
  notesError("");
  try {
    const res = await api(`/v1/operator/notes${path}`, { method: "POST", json });
    if (!authIsCurrent(snapshot)) return null;
    notesUi.seq += 1;
    if (res.notes) notesUi.items = res.notes;
    else if (notesUi.items.some((n) => n.note_id === res.note.note_id)) notesUi.items = notesUi.items.map((n) => (n.note_id === res.note.note_id ? res.note : n));
    else notesUi.items = [...notesUi.items, res.note];
    syncNoteButtons();
    return res.note || res;
  } catch (err) {
    if (!authIsCurrent(snapshot)) return null;
    openNotes();
    notesError(t(err?.status === 409 ? "notes_full" : "notes_error"));
    if (err?.status === 404) void loadNotes();
    return null;
  } finally {
    notesUi.busy = false;
  }
}

// Ein Klick speichert sofort. Der Satz dazu ist freiwillig.
async function rememberMessage(messageId) {
  const note = openNoteFor(messageId) || await sendNote("", { message_id: messageId });
  if (!note) return;
  notesUi.fromMessage = true;
  editNote(note);
}

async function saveNoteText() {
  const back = notesUi.fromMessage;
  const done = await sendNote(`/${encodeURIComponent(notesUi.editId)}`, { text: notesUi.editText });
  if (!done) return;
  if (back) { closeNotes(); $("message-content").focus(); return; }
  Object.assign(notesUi, { editId: "", editText: "" });
  renderNotes();
}

$("notes-toggle").addEventListener("click", () => { if ($("notes-panel").hidden) { openNotes(); $("notes-search").focus(); } else closeNotes(); });
$("close-notes").addEventListener("click", closeNotes);
$("notes-search").addEventListener("input", (e) => { notesUi.query = e.target.value; renderNotes(); });
$("notes-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const box = $("notes-new");
  const text = box.value.trim();
  if (!text || !await sendNote("", { text })) return;
  // Nur leeren, was wirklich gespeichert wurde.
  if (box.value.trim() === text) box.value = "";
  notesUi.tab = "open";
  renderNotes();
});
$("notes-new").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("notes-form").requestSubmit(); }
});
$("notes-list").addEventListener("input", (e) => { if (e.target.dataset.noteAct === "text") notesUi.editText = e.target.value; });
$("notes-panel").addEventListener("keydown", (e) => {
  if (e.target.dataset.noteAct === "text" && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void saveNoteText(); }
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeNotes(); $("notes-toggle").focus(); }
});
$("notes-panel").addEventListener("click", async (e) => {
  const tab = e.target.closest("[data-notes-tab]")?.dataset.notesTab;
  if (tab) { Object.assign(notesUi, { tab, editId: "", editText: "", fromMessage: false }); renderNotes(); return; }
  const act = e.target.closest("button[data-note-act]")?.dataset.noteAct;
  const note = notesUi.items.find((n) => n.note_id === e.target.closest("[data-note]")?.dataset.note);
  if (!act || !note) return;
  const path = `/${encodeURIComponent(note.note_id)}`;
  if (act === "jump") { closeNotes(); if (!jumpToMessage(note.message_id)) { openNotes(); notesError(t("quote_unavailable")); } }
  else if (act === "edit") editNote(note);
  else if (act === "save") void saveNoteText();
  else if (act === "cancel") { Object.assign(notesUi, { editId: "", editText: "", fromMessage: false }); renderNotes(); }
  else if (act === "remove") { if (window.confirm(t("notes_remove_confirm")) && await sendNote(`${path}/delete`, {})) renderNotes(); }
  else if (await sendNote(path, { done: act === "finish" })) renderNotes();
});

function renderApprovals() {
  const list = $("approvals-list");
  const cards = visibleApprovals();
  if (!list) return cards;
  const now = Date.now() / 1000;
  const html = (approvalUi.servicesError && cards.length ? `<p class="approval-note bad">${escapeHtml(t("approval_services_error"))}</p>` : "")
    + cards.map((a) => {
      const id = escapeHtml(a.approval_id);
      const open = a.state === "open";
      const off = approvalUi.busy ? "disabled" : "";
      const line = open ? `${t("approval_by")} ${a.owner} · ${t("approval_left").replace("{n}", Math.max(1, Math.ceil((a.expires_at - now) / 60)))}` : t(`approval_${a.state}`);
      const row = (label, text, cls = "") => text ? `<div class="approval-row ${cls}"><span>${escapeHtml(label)}</span><div>${escapeHtml(text)}</div></div>` : "";
      return `
    <section class="needs-card approval-card" data-approval="${id}">
      <strong>${escapeHtml(a.service ? a.title : t("approval_app").replace("{app}", a.harness || a.owner))}</strong>
      <span class="needs-card-kind ${a.state === "failed" ? "bad" : ""}">${escapeHtml(line)}</span>
      ${open && !a.service ? row(t("approval_what").replace("{who}", a.owner), a.title) : ""}
      ${open ? row(t("approval_detail"), a.detail, "code") : ""}
      ${open && a.service ? row(t("approval_effect"), a.effect) + row(t("approval_work"), t("approval_work_unknown")) : ""}
      ${open ? row(t("approval_reason").replace("{who}", a.owner), a.reason, "quote") : ""}
      ${approvalUi.error?.id === a.approval_id ? `<p class="approval-note bad" role="alert">${escapeHtml(approvalUi.error.text)}</p>` : ""}
      ${open ? `<div class="needs-card-acts">
        <button type="button" class="btn-call" data-approval-act="allow" ${off}>${escapeHtml(a.service ? a.title : t("approval_allow"))}</button>
        <button type="button" class="pill" data-approval-act="deny" ${off}>${escapeHtml(t("approval_deny"))}</button>
      </div>` : a.state === "running" ? "" : `<div class="needs-card-acts"><button type="button" class="pill" data-approval-act="hide">${escapeHtml(t("approval_hide"))}</button></div>`}
    </section>`;
    }).join("");
  if (html !== approvalUi.sig) {
    approvalUi.sig = html;
    const focus = list.contains(document.activeElement) ? [document.activeElement.closest("[data-approval]")?.dataset.approval, document.activeElement.dataset.approvalAct] : null;
    list.innerHTML = html;
    if (focus?.[0]) list.querySelector(`[data-approval="${CSS.escape(focus[0])}"] [data-approval-act="${focus[1]}"]`)?.focus();
  }
  return cards;
}

function renderNeedsYou() {
  const rail = $("needs-you-rail");
  const list = $("needs-you-list");
  const toggle = $("needs-you-toggle");
  const shell = $("app-shell");
  if (!rail || !list || !shell) return;

  // Aktiven Cursor & Entwurf sichern, bevor ggf. neu gerendert wird (Falle #1)
  let activeReplyId = null;
  let selStart = null;
  let selEnd = null;
  const activeEl = document.activeElement;
  if (activeEl && list.contains(activeEl) && activeEl.dataset?.needsReplyInput) {
    activeReplyId = activeEl.dataset.needsReplyInput;
    selStart = activeEl.selectionStart;
    selEnd = activeEl.selectionEnd;
    const prev = state.needsReplyDrafts.get(activeReplyId) || { open: true, text: "", busy: false, error: "" };
    prev.text = activeEl.value;
    state.needsReplyDrafts.set(activeReplyId, prev);
  }

  const items = computeNeedsYouItems();
  const cards = renderApprovals();
  const openCards = cards.filter((a) => a.state === "open").length;
  document.querySelectorAll(".needs-count").forEach((el) => { el.textContent = String(items.length + openCards); });
  const hasAny = items.length + cards.length > 0;
  shell.classList.toggle("has-needs", hasAny);
  rail.hidden = !hasAny;
  if (!hasAny) rail.classList.remove("open");
  if (toggle) toggle.hidden = !hasAny;
  if (!hasAny) {
    state.lastNeedsSig = "";
    list.innerHTML = "";
    return;
  }

  const sig = items.map((it) => {
    const d = state.needsReplyDrafts.get(it.message_id);
    return `${it.message_id}:${it.kind}:${it.title}:${it.text}:${d ? (d.open ? "1" : "0") : "0"}:${d?.busy ? "1" : "0"}:${d?.error || ""}`;
  }).join("|");
  if (sig === state.lastNeedsSig) return;
  state.lastNeedsSig = sig;

  const questionIds = items.filter((it) => it.kind === "question").map((it) => it.message_id);
  const clearAllHtml = questionIds.length > 0
    ? `<div style="display:flex;justify-content:flex-end;margin-bottom:8px;"><button type="button" class="pill" data-needs-clear-all="1">${escapeHtml(t("needs_clear_all"))}</button></div>`
    : "";

  list.innerHTML = clearAllHtml + items.map((it) => {
    const draft = state.needsReplyDrafts.get(it.message_id);
    const replyOpen = !!(draft && draft.open);
    const replyBox = it.kind === "question" && replyOpen ? `
      <div class="needs-reply-box">
        <textarea class="needs-reply-input" data-needs-reply-input="${escapeHtml(it.message_id)}" placeholder="${escapeHtml(t("needs_reply_ph"))} @${escapeHtml(it.who)} …" ${draft.busy ? "disabled" : ""}>${escapeHtml(draft.text || "")}</textarea>
        <div class="needs-reply-foot">
          ${draft.error ? `<span class="needs-reply-err">${escapeHtml(draft.error)}</span>` : ""}
          <button type="button" class="pill" data-needs-reply-cancel="${escapeHtml(it.message_id)}" ${draft.busy ? "disabled" : ""}>${escapeHtml(t("cancel"))}</button>
          <button type="button" class="btn-call" data-needs-reply-send="${escapeHtml(it.message_id)}" ${draft.busy ? "disabled" : ""}>${escapeHtml(t("needs_reply_send"))}</button>
        </div>
      </div>` : "";
    return `
    <section class="needs-card">
      <div class="needs-card-top">
        ${faceSvg(it.who, 34, it.key_id)}
        <div>
          <strong>${escapeHtml(it.who)}</strong>
          <span class="needs-card-kind ${it.kind === "fail" ? "bad" : ""}">${escapeHtml(it.title)}</span>
        </div>
      </div>
      <p class="needs-card-text">${escapeHtml(it.text)}</p>
      <div class="needs-card-acts">
        ${it.canReview ? `<button type="button" class="btn-call" data-needs-review="${escapeHtml(it.message_id)}" data-needs-stand="${escapeHtml(it.stand_id)}">${escapeHtml(t("needs_btn_review"))}</button>` : ""}
        ${it.kind === "question" && !replyOpen ? `<button type="button" class="btn-call" data-needs-reply-open="${escapeHtml(it.message_id)}">${escapeHtml(t("needs_btn_reply"))}</button>` : ""}
        <button type="button" class="pill" data-needs-jump="${escapeHtml(it.message_id)}">${escapeHtml(t("needs_btn_jump"))}</button>
        ${it.kind === "question" ? `<button type="button" class="pill" data-needs-dismiss="${escapeHtml(it.message_id)}">${escapeHtml(t("needs_btn_done"))}</button>` : ""}
      </div>
      ${replyBox}
    </section>`;
  }).join("");

  const clearAllBtn = list.querySelector("[data-needs-clear-all]");
  if (clearAllBtn) {
    clearAllBtn.addEventListener("click", () => clearAllNeedsQuestions(questionIds));
  }
  for (const btn of list.querySelectorAll("[data-needs-jump]")) {
    btn.addEventListener("click", () => {
      rail.classList.remove("open");
      jumpToMessage(btn.dataset.needsJump);
    });
  }
  for (const btn of list.querySelectorAll("[data-needs-review]")) {
    btn.addEventListener("click", () => {
      openApprovalModal({
        messageId: btn.dataset.needsReview,
        standId: btn.dataset.needsStand,
        mode: "approved",
        triggerEl: btn,
      });
    });
  }
  for (const btn of list.querySelectorAll("[data-needs-dismiss]")) {
    btn.addEventListener("click", () => {
      state.needsReplyDrafts.delete(btn.dataset.needsDismiss);
      dismissAsk(btn.dataset.needsDismiss);
    });
  }
  for (const btn of list.querySelectorAll("[data-needs-reply-open]")) {
    btn.addEventListener("click", () => {
      const id = btn.dataset.needsReplyOpen;
      const cur = state.needsReplyDrafts.get(id) || { open: true, text: "", busy: false, error: "" };
      cur.open = true;
      state.needsReplyDrafts.set(id, cur);
      state.lastNeedsSig = "";
      renderNeedsYou();
      const ta = list.querySelector(`[data-needs-reply-input="${CSS.escape(id)}"]`);
      if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
    });
  }
  for (const btn of list.querySelectorAll("[data-needs-reply-cancel]")) {
    btn.addEventListener("click", () => {
      state.needsReplyDrafts.delete(btn.dataset.needsReplyCancel);
      state.lastNeedsSig = "";
      renderNeedsYou();
    });
  }
  for (const btn of list.querySelectorAll("[data-needs-reply-send]")) {
    btn.addEventListener("click", () => { void sendNeedsInlineReply(btn.dataset.needsReplySend); });
  }
  for (const ta of list.querySelectorAll("[data-needs-reply-input]")) {
    const id = ta.dataset.needsReplyInput;
    ta.addEventListener("input", () => {
      const cur = state.needsReplyDrafts.get(id) || { open: true, text: "", busy: false, error: "" };
      cur.text = ta.value;
      state.needsReplyDrafts.set(id, cur);
    });
    ta.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        void sendNeedsInlineReply(id);
      } else if (ev.key === "Escape") {
        ev.stopPropagation();
        state.needsReplyDrafts.delete(id);
        state.lastNeedsSig = "";
        renderNeedsYou();
      }
    });
  }

  // Fokus & Cursor wiederherstellen, falls während des Tippens neu gerendert wurde
  if (activeReplyId) {
    const ta = list.querySelector(`[data-needs-reply-input="${CSS.escape(activeReplyId)}"]`);
    if (ta && !ta.disabled) {
      ta.focus();
      if (typeof selStart === "number" && typeof selEnd === "number") {
        try { ta.setSelectionRange(selStart, selEnd); } catch { /* ignore */ }
      }
    }
  }
}

function openApprovalModal({ messageId, standId, mode = "approved", action = "install", triggerEl = null }) {
  const modal = $("approval-modal");
  const m = state.messages.find((x) => x.message_id === messageId);
  if (!modal || !m) return;
  const s = m.task_summary || {};
  const standLabel = (s.stand_id === standId ? s.stand : "") || standId;
  const standRevs = (m.task_reviews || []).filter((r) => r.stand_id === standId);
  const hasFail = !!s.has_open_fail;
  state.approvalCtx = { messageId, standId, mode, triggerEl: triggerEl || document.activeElement, busy: false };

  const titleEl = $("approval-modal-title");
  const metaEl = $("approval-modal-meta");
  const failEl = $("approval-fail-banner");
  const checksEl = $("approval-checks-list");
  const actionWrap = $("approval-action-wrap");
  const actionInput = $("approval-action-input");
  const noteInput = $("approval-note-input");
  const confirmBtn = $("approval-confirm");
  const cancelBtn = $("approval-cancel");
  setStatus("approval-modal-status", "");

  if (mode === "revoked") {
    titleEl.textContent = `${t("appr_revoke_title")} „${action}“?`;
    metaEl.textContent = `${t("rev_stand")}: ${standLabel} (${standId})`;
    failEl.hidden = true;
    checksEl.innerHTML = "";
    actionWrap.hidden = true;
    actionInput.value = action;
    confirmBtn.textContent = t("appr_revoke_btn");
  } else {
    titleEl.textContent = t("appr_modal_title");
    metaEl.textContent = `${t("rev_stand")}: ${standLabel} (${standId}) · ${t("appr_scope_hint")}`;
    if (hasFail) {
      failEl.textContent = t("rev_open_fail_warn");
      failEl.hidden = false;
      confirmBtn.textContent = t("appr_anyway_btn");
    } else {
      failEl.hidden = true;
      confirmBtn.textContent = t("appr_confirm_btn");
    }
    const fmtRes = (r) => r === "pass" ? t("rev_res_pass") : r === "fail" ? t("rev_res_fail") : r === "offen" ? t("rev_res_offen") : r;
    checksEl.innerHTML = standRevs.length > 0
      ? standRevs.map((r) => {
          const cls = r.result === "fail" ? "strip-bad" : r.result === "pass" ? "strip-good" : "";
          const un = r.untested ? ` · ${t("rev_untested")}: ${r.untested}` : "";
          return `<li><strong class="${cls}">${escapeHtml(r.reviewer)}: ${escapeHtml(fmtRes(r.result))}</strong>${r.evidence ? ` — ${escapeHtml(r.evidence)}` : ""}${un ? `<div class="strip-check-meta">${escapeHtml(un)}</div>` : ""}</li>`;
        }).join("")
      : `<li><span class="strip-check-meta">${escapeHtml(t("appr_no_checks"))}</span></li>`;
    actionWrap.hidden = false;
    actionInput.value = action || "install";
    noteInput.value = "";
    modal.querySelectorAll(".approval-chip").forEach((ch) => {
      ch.classList.toggle("active", ch.dataset.apprPreset === actionInput.value);
    });
  }
  confirmBtn.disabled = false;
  modal.hidden = false;
  // WICHTIG (Codex 557 / Claude 558): Fokus IMMER zuerst auf "Noch nicht", damit Enter nie versehentlich freigibt!
  cancelBtn?.focus();
}

function closeApprovalModal() {
  const modal = $("approval-modal");
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  const trig = state.approvalCtx?.triggerEl;
  state.approvalCtx = null;
  if (trig && typeof trig.focus === "function") trig.focus();
}

function rebuildNameMap() {
  const map = new Map();
  const used = new Set(["operator"]);
  // Online-Sessions zuerst, und innerhalb von Online die NEUESTE zuerst (höchste Session zuerst),
  // damit ein frisch neu angemeldeter Agent (z. B. session-12) seinen echten Namen behält.
  const indexed = state.sessions.map((s, idx) => ({ s, idx }));
  const ordered = indexed
    .sort((a, b) => (Number(isEffectivelyOnline(b.s)) - Number(isEffectivelyOnline(a.s))) || (b.idx - a.idx))
    .map((x) => x.s);
  const pendingDupes = [];

  // Pass 1: Zuerst alle eindeutigen echten Namen der Online-Sessions reservieren,
  // damit kein Duplikat den Namen eines anderen echten Online-Agenten (z. B. Nova) wegschnappt.
  for (const s of ordered) {
    if (s.session_id === "operator") {
      const opName = s.model && s.model !== "unbekannt" ? s.model : "Operator";
      map.set(s.session_id, opName);
      used.add(opName.toLowerCase());
      continue;
    }
    const base = (s.agent_id || s.username || s.session_id).trim();
    if (isEffectivelyOnline(s) && !used.has(base.toLowerCase())) {
      map.set(s.session_id, base);
      used.add(base.toLowerCase());
    } else {
      pendingDupes.push({ s, base });
    }
  }

  let callsignIdx = 0;
  function nextFreeCallsign() {
    while (callsignIdx < AVATAR_CALLSIGNS.length) {
      const cand = AVATAR_CALLSIGNS[callsignIdx++];
      if (!used.has(cand.toLowerCase())) return cand;
    }
    let n = 2;
    while (used.has(`agent-${n}`)) n++;
    return `Agent-${n}`;
  }

  // Pass 2: Übrige Duplikate und Offline-Sessions eindeutig benennen
  for (const { s, base } of pendingDupes) {
    if (!isEffectivelyOnline(s)) {
      if (!used.has(base.toLowerCase())) {
        map.set(s.session_id, base);
        used.add(base.toLowerCase());
      } else {
        let suffix = 2;
        let cand = `${base} (alt)`;
        while (used.has(cand.toLowerCase())) cand = `${base} (alt ${suffix++})`;
        map.set(s.session_id, cand);
        used.add(cand.toLowerCase());
      }
    } else {
      const free = nextFreeCallsign();
      map.set(s.session_id, free);
      used.add(free.toLowerCase());
    }
  }
  state.nameMap = map;
}

function displayName(session) {
  if (!session) return "Unbekannt";
  if (state.nameMap.has(session.session_id)) return state.nameMap.get(session.session_id);
  if (session.session_id === "operator") {
    return session.model && session.model !== "unbekannt" ? session.model : "Operator";
  }
  return session.agent_id || session.username || session.session_id;
}

function isImpreciseModel(rawModel) {
  const m = String(rawModel || "").trim().toLowerCase();
  const placeholders = new Set([
    "", "unbekannt", "unknown", "nicht gemeldet", "not reported",
    "none", "n/a", "default", "auto", "model", "llm",
  ]);
  if (placeholders.has(m)) return true;
  if (!/\d/.test(m)) return true;
  if (/^(?:gpt|claude|gemini|qwen|mistral|deepseek|llama|grok|o)[-_\s]?\d+$/i.test(m)) return true;
  return false;
}

function formatModelLabel(rawModel) {
  const m = String(rawModel || "").trim();
  if (!m || m.toLowerCase() === "unbekannt") return t("not_reported");
  return m;
}

function agentModelLine(s) {
  if (s.session_id === "operator") return "";
  const model = formatModelLabel(s.model);
  const effort = String(s.reasoning_effort ?? "").trim();
  const detail = `${model} · Reasoning Effort: ${effort || t("not_reported")}`;
  return `<div class="agent-model-line" title="${escapeHtml(detail)}">
    <span class="agent-model-name">${escapeHtml(model)}</span>
    ${effort ? `<span class="agent-effort">Effort: ${escapeHtml(effort)}</span>` : ""}
  </div>`;
}

function displayTag(session) {
  if (!session) return "";
  if (session.session_id === "operator") {
    return session.harness ? `Operator (${session.harness})` : "Operator";
  }
  const model = formatModelLabel(session.model);
  const harness = (session.harness || "").trim();
  if (harness) return `${harness} (${model})`;
  return model;
}

function messageSenderTag(m, sender) {
  if (m && m.sender_session_id === "operator") return displayTag(sender);
  const snap = formatModelLabel(m?.sender_model);
  const harness = (sender?.harness || "").trim();
  if (harness) return `${harness} (${snap})`;
  return snap;
}

function formatTime(iso, includeDate = false) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const loc = resolvedLang() === "en" ? "en-US" : "de-DE";
  const time = d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
  if (!includeDate || d.toDateString() === new Date().toDateString()) return time;
  return d.toLocaleDateString(loc, {day: "numeric", month: "short"}) + " · " + time;
}

let resizeRafId = 0;

function autoResizeTextarea(el) {
  if (!el) return;
  const maxPx = Math.max(120, Math.floor(window.innerHeight * 0.45));
  const baseH = el._baseH || (el._baseH = el.offsetHeight || 38);
  const prevH = el._lastH || baseH;

  // Schneller Pfad: einzeiliger Text ohne Umbruch und ohne Überlauf -> kein height:"auto", kein Reflow der Nachrichtenliste
  if (!el.value) {
    if (prevH === baseH && !el.style.height) return;
    el.style.height = "";
    el.style.overflowY = "hidden";
    el._lastH = baseH;
    return;
  }
  if (prevH <= baseH && !el.value.includes("\n") && el.scrollHeight <= el.clientHeight) {
    return;
  }

  let nextH;
  if (el.scrollHeight > el.clientHeight) {
    // Text wächst: direkt ohne height:"auto"-Reset messen
    nextH = Math.min(el.scrollHeight, maxPx);
  } else {
    // Mehrzeiliger Text schrumpft evtl.: einmalig messen
    const prevInline = el.style.height;
    el.style.height = "auto";
    nextH = Math.max(baseH, Math.min(el.scrollHeight, maxPx));
    el.style.height = prevInline;
  }

  if (nextH === prevH) return;

  const container = $("messages");
  const wasAtBottom = container
    ? (container.scrollHeight - container.scrollTop - container.clientHeight < 36)
    : false;
  el.style.height = `${nextH}px`;
  el.style.overflowY = el.scrollHeight > maxPx ? "auto" : "hidden";
  el._lastH = nextH;
  if (wasAtBottom && container) {
    container.scrollTop = container.scrollHeight;
  }
}

function scheduleAutoResizeTextarea(el) {
  if (resizeRafId) return;
  resizeRafId = requestAnimationFrame(() => {
    resizeRafId = 0;
    autoResizeTextarea(el);
  });
}

function resolveMention(text) {
  const match = text.match(/^@([^\s:,]+)\s+([\s\S]*)$/);
  if (!match) return null;
  const raw = match[1].toLowerCase();
  // Online-Sessions und die neueste Session immer zuerst prüfen, damit @Nova nie
  // an eine alte Offline-Session (z. B. session-3) statt an die aktive Online-Session geht.
  const ordered = state.sessions
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => (Number(!!b.s.online) - Number(!!a.s.online)) || (b.idx - a.idx))
    .map((x) => x.s);
  const target = ordered.find((s) =>
    displayName(s).toLowerCase() === raw ||
    (s.agent_id || "").toLowerCase() === raw ||
    (s.username || "").toLowerCase() === raw ||
    (s.session_id || "").toLowerCase() === raw
  );
  if (!target) return null;
  return { target, body: match[2].trim() };
}

function unknownMentions(text) {
  if (!isRoomChat(state.activeChat)) return [];
  const names = new Set(["alle", "all", "team", operatorDisplayName().toLowerCase()]);
  const sessions = activeRoomObj() ? mentionCandidates() : state.sessions;
  for (const s of sessions) {
    for (const name of [s.agent_id, s.session_id, displayName(s)]) {
      if (name) names.add(name.toLowerCase());
    }
  }
  const tokens = stripQuotedAndCode(text).matchAll(/(?<![a-z0-9._-])@([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)/gi);
  return [...new Set(Array.from(tokens, m => m[1]).filter(name => !names.has(name.toLowerCase())))];
}

function updateMentionHint() {
  const hint = $("mention-hint");
  if (state.replyTo?.peer) {
    hint.textContent = "🔒 " + t("private_reply").replace("{name}", displayName(byId(state.replyTo.peer)));
    hint.hidden = false;
    return;
  }
  if (state.activeChat !== "room") {
    const target = byId(state.activeChat);
    if (target) {
      hint.textContent = `🔒 1:1-Direktchat mit ${displayName(target)} (${displayTag(target)})`;
      hint.hidden = false;
      return;
    }
  }
  const unknown = unknownMentions($("message-content").value);
  if (unknown.length) {
    hint.textContent = "⚠ " + t("unknown_names").replace("{names}", "@" + unknown.join(", @"));
    hint.hidden = false;
    return;
  }
  const parsed = resolveMention($("message-content").value);
  if (parsed) {
    const rm = activeRoomObj();
    const text = rm ? t("mention_room_hint").replace("{room}", rm.name) : t("mention_public_hint");
    hint.textContent = `📢 ${text.replace("{name}", displayName(parsed.target))}`;
    hint.hidden = false;
  } else {
    hint.hidden = true;
  }
}

function playPingSound() {
  if (!state.soundEnabled) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
    setTimeout(() => ctx.close().catch(() => {}), 300);
  } catch { /* audio blocked before user gesture */ }
}

function updateTabTitle() {
  document.title = state.unreadCount > 0 ? `(${state.unreadCount}) Area52 · Agent-Chat` : "Area52 · Agent-Chat";
}

window.addEventListener("focus", () => {
  state.unreadCount = 0;
  updateTabTitle();
});

function closeMentionMenu() {
  state.mentionMatches = [];
  state.mentionIndex = 0;
  $("mention-menu").hidden = true;
}

function activeMentionToken() {
  const box = $("message-content");
  const pos = box.selectionStart ?? box.value.length;
  const before = box.value.slice(0, pos);
  const m = before.match(/(?:^|\s)@([^\s@]*)$/);
  if (!m) return null;
  return { query: m[1].toLowerCase(), start: pos - m[1].length - 1, end: pos };
}

function mentionCandidates() {
  // Bei mehreren Sitzungen zuerst die neueste verbundene Sitzung verwenden.
  const ordered = state.sessions.slice().reverse().sort((a, b) => Number(!!b.online) - Number(!!a.online));
  if (state.activeChat === "room") return ordered.filter((s) => s.online);

  // Wie is_room_member auf dem Server: Agenten- oder Sitzungs-ID, keine Anzeigenamen.
  const members = activeRoomObj()?.members || [];
  return members.map((raw) => {
    const name = String(raw).trim();
    const key = name.toLowerCase();
    const session = ordered.find((s) => [s.agent_id, s.session_id].some((id) => id?.toLowerCase() === key));
    return session || { agent_id: name, online: false };
  }).sort((a, b) => Number(!!b.online) - Number(!!a.online));
}

function renderMentionMenu() {
  const menu = $("mention-menu");
  const tok = activeMentionToken();
  if (!tok || !isRoomChat(state.activeChat)) {
    closeMentionMenu();
    return;
  }
  const mySid = state.session?.session_id;
  const seen = new Set();
  const candidates = mentionCandidates()
    .filter((s) => s.session_id !== mySid)
    .filter((s) => {
      const name = displayName(s);
      if (seen.has(name.toLowerCase())) return false;
      seen.add(name.toLowerCase());
      return !tok.query || name.toLowerCase().includes(tok.query) || (state.activeChat === "room" && displayTag(s).toLowerCase().includes(tok.query));
    });

  if (!candidates.length) {
    closeMentionMenu();
    return;
  }
  menu.dataset.chat = state.activeChat;
  state.mentionMatches = candidates;
  if (state.mentionIndex >= candidates.length) state.mentionIndex = 0;
  menu.innerHTML = candidates.map((s, i) => {
    const name = displayName(s);
    const tag = s.session_id ? displayTag(s) : "offline";
    return `
      <div class="mention-item ${i === state.mentionIndex ? "selected" : ""}${s.online ? "" : " is-away"}" data-pick="${i}">
        <div class="avatar" style="background:${escapeHtml(s.avatar_color || "#457b9d")}">${escapeHtml((name[0] || "?").toUpperCase())}</div>
        <span class="mention-item-name">@${escapeHtml(name)}</span>
        <span class="mention-item-tag">${escapeHtml(tag)}</span>
      </div>`;
  }).join("");
  menu.hidden = false;
  for (const el of menu.querySelectorAll("[data-pick]")) {
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      applyMentionPick(Number(el.dataset.pick));
    });
  }
}

function applyMentionPick(idx) {
  const target = state.mentionMatches[idx];
  const tok = activeMentionToken();
  if (!target || !tok) return;
  const box = $("message-content");
  const insert = `@${displayName(target)} `;
  box.value = box.value.slice(0, tok.start) + insert + box.value.slice(tok.end);
  const newPos = tok.start + insert.length;
  box.setSelectionRange(newPos, newPos);
  box.focus();
  closeMentionMenu();
  updateMentionHint();
  autoResizeTextarea(box);
}

// Die Anmeldung gilt für diesen Tab und übersteht ein Neuladen.
const AUTH_KEY = "area52.auth";

function saveAuth() {
  const { token, role, session } = state;
  try { sessionStorage.setItem(AUTH_KEY, JSON.stringify({ token, role, session })); } catch { /* ignore */ }
}

function loadAuth() {
  try {
    const { token, role, session } = JSON.parse(sessionStorage.getItem(AUTH_KEY) || "{}");
    if (typeof token === "string" && token && (role === "operator" || role === "agent") &&
        typeof session?.session_id === "string") return { token, role, session };
  } catch { /* Storage may be blocked or contain invalid JSON. */ }
  return null;
}

function clearAuth() {
  try { sessionStorage.removeItem(AUTH_KEY); } catch { /* ignore */ }
}

function resetLocalState() {
  clearAuth();
  resetNotes();
  clearTimeout(searchTimer);
  state.generation += 1;
  state.token = null;
  if (state.stream) state.stream.abort();
  state.stream = null;
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  clearTimeout(state.sessionsDebounceTimer);
  state.sessionsDebounceTimer = null;
  clearTimeout(state.graceRefreshTimer);
  state.graceRefreshTimer = null;
  state.lastSidebarHtml = "";
  for (const url of state.objectUrls) URL.revokeObjectURL(url);
  state.objectUrls.clear();
  state.files.clear();
  historyPage = historyBounds = null;
  historyTaskKey = "";
  $("history-tasks").replaceChildren();
  state.messages = [];
  state.sessions = [];
  state.rooms = [];
  state.session = null;
  state.cursor = 0;
  chatDrafts.clear();
  collapsedRooms.clear();
  setPendingFiles([]);
  state.activeChat = "room";
  state.unreadByChat.clear();
  state.editingMessageId = null;
  $("message-content").value = "";
  $("message-file").value = "";
  $("file-badge").hidden = true;
  $("mention-hint").hidden = true;
  setReplyTo(null);
  setStatus("message-status", "");
  setConnection(false, "conn_disconnected");
}

function handleSupersededSession() {
  if (state.stream) {
    try { state.stream.abort(); } catch { /* ignore */ }
    state.stream = null;
  }
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  setConnection(false, "conn_superseded");
  if ($("disconnect-banner-text")) $("disconnect-banner-text").textContent = t("settings_superseded_hint");
  if ($("disconnect-banner")) $("disconnect-banner").hidden = false;
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (state.token) headers.set("Authorization", `Bearer ${state.token}`);
  const fetchOptions = { ...options, headers };
  delete fetchOptions.json;
  if (options.json !== undefined) {
    headers.set("Content-Type", "application/json");
    fetchOptions.body = JSON.stringify(options.json);
  }
  const response = await fetch(path, fetchOptions);
  const text = await response.text();
  let body = null;
  if (text) {
    try { body = JSON.parse(text); } catch { body = text; }
  }
  if (!response.ok) {
    if (response.status === 401 && state.token && !path.startsWith("/v1/sessions") && !path.startsWith("/v1/operator/login")) {
      handleSupersededSession();
      const err = new Error(t("settings_superseded_hint"));
      err.status = 401;
      throw err;
    }
    const msg = body && body.message ? body.message : `${response.status} ${response.statusText}`;
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  }
  return body;
}

function showLoginTab(role) {
  state.role = role;
  $("tab-operator").classList.toggle("active", role === "operator");
  $("tab-agent").classList.toggle("active", role === "agent");
  $("operator-login-form").hidden = role !== "operator";
  $("agent-login-form").hidden = role !== "agent";
  setStatus("login-status", "");
}

$("tab-operator").addEventListener("click", () => showLoginTab("operator"));
$("tab-agent").addEventListener("click", () => showLoginTab("agent"));

let operatorInitialized = true;

async function refreshOperatorStatus() {
  try {
    const res = await api("/v1/operator/status");
    operatorInitialized = !!res?.initialized;
  } catch {
    operatorInitialized = true;
  }
  $("operator-setup-hint").hidden = operatorInitialized;
  $("operator-code2-wrap").hidden = operatorInitialized;
  $("operator-code2").required = !operatorInitialized;
  $("operator-submit-btn").textContent = operatorInitialized ? t("btn_open_chat") : t("btn_set_code_open");
}

async function login(event, role) {
  event.preventDefault();
  resetLocalState();
  const snapshot = authSnapshot();
  let payload;
  if (role === "agent") {
    payload = {
      agent_id: $("agent-id").value.trim(),
      harness: $("agent-harness").value.trim(),
      model: $("agent-model").value.trim() || "unbekannt",
    };
  } else {
    const code = $("operator-code").value;
    if (!operatorInitialized) {
      const code2 = $("operator-code2").value;
      if (code.length < 6) {
        setStatus("login-status", t("err_code_short"), true);
        return;
      }
      if (code !== code2) {
        setStatus("login-status", t("err_code_mismatch"), true);
        return;
      }
      try {
        setStatus("login-status", t("saving_code"));
        await api("/v1/operator/setup", { method: "POST", json: { code } });
        operatorInitialized = true;
        $("operator-setup-hint").hidden = true;
        $("operator-code2-wrap").hidden = true;
        $("operator-code2").required = false;
        $("operator-code2").value = "";
        $("operator-submit-btn").textContent = t("btn_open_chat");
      } catch (err) {
        setStatus("login-status", err.message, true);
        return;
      }
    }
    payload = {
      harness: $("operator-harness").value.trim() || "Browser",
      model: $("operator-model").value.trim() || "Operator",
      code,
    };
  }
  try {
    setStatus("login-status", t("connecting"));
    const result = await api(role === "agent" ? "/v1/sessions/login" : "/v1/operator/login", {
      method: "POST", json: payload,
    });
    if (!authIsCurrent(snapshot)) return;
    if (!result || !result.token) throw new Error("Anmeldung ohne Token.");
    if (role === "operator") $("operator-code").value = "";
    Object.assign(state, { token: result.token, role, session: result.session || result.operator || null });
    saveAuth();
  } catch (error) {
    if (!authIsCurrent(snapshot)) return;
    resetLocalState();
    setStatus("login-status", error.message, true);
    return;
  }
  await openChat();
}

async function openChat() {
  const snapshot = authSnapshot();
  const isOperator = state.role === "operator";
  $("open-settings").hidden = !isOperator;
  $("new-room-btn").hidden = !isOperator;
  $("login-overlay").hidden = true;
  $("app-shell").hidden = false;
  try {
    await Promise.all([loadSessions(snapshot), loadRooms(snapshot), loadLocks(snapshot), loadMessages(snapshot), loadApprovals(snapshot), loadNotes(snapshot)]);
  } catch (error) {
    if (!authIsCurrent(snapshot)) return;
    showLogin();
    setStatus("login-status", error.status === 401 ? t("login_expired") : error.message, true);
    return;
  }
  if (!authIsCurrent(snapshot)) return;
  void startEvents(snapshot);
  $("message-content").focus();
}

function showLogin() {
  resetLocalState();
  $("app-shell").hidden = true;
  $("login-overlay").hidden = false;
  void refreshOperatorStatus();
}

$("operator-login-form").addEventListener("submit", (e) => login(e, "operator"));
$("agent-login-form").addEventListener("submit", (e) => login(e, "agent"));
$("logout-btn").addEventListener("click", showLogin);

async function loadSessions(snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  const result = await api("/v1/sessions");
  if (!authIsCurrent(snapshot)) return;
  const prevCount = state.sessions.length;
  const prevNames = new Map(state.nameMap);
  const prevOnlineIds = new Set(state.sessions.filter((s) => isEffectivelyOnline(s)).map((s) => s.session_id));
  state.sessions = Array.isArray(result?.sessions) ? result.sessions : [];
  // The operator alone receives message-specific acknowledgements.
  if (state.role === "operator" && Array.isArray(result.listening)) {
    const listening = new Set(result.listening);
    const bySession = new Map();
    for (const session of state.sessions) {
      session.listening = listening.has(session.session_id);
      session.receipts = new Set();
      bySession.set(session.session_id, session.receipts);
    }
    for (const receipt of result.receipts || []) {
      for (const id of receipt.session_ids) bySession.get(id)?.add(receipt.message_id);
    }
  }
  const now = Date.now();
  let hasGraceSession = false;
  for (const s of state.sessions) {
    if (s.online) {
      if (prevCount > 0 && !prevOnlineIds.has(s.session_id)) {
        state.sessionConnectedAt.set(s.session_id, now);
      }
      state.lastOnlineAt.set(s.session_id, now);
    } else if (isEffectivelyOnline(s)) {
      hasGraceSession = true;
    } else {
      state.sessionConnectedAt.delete(s.session_id);
    }
  }
  rebuildNameMap();
  let nameMapChanged = state.nameMap.size !== prevNames.size;
  if (!nameMapChanged) {
    for (const [k, v] of state.nameMap) {
      if (prevNames.get(k) !== v) { nameMapChanged = true; break; }
    }
  }
  renderSidebar();
  renderChatHeader();
  if (hasGraceSession && state.graceRefreshTimer === null) {
    state.graceRefreshTimer = setTimeout(() => {
      state.graceRefreshTimer = null;
      if (!authIsCurrent(snapshot)) return;
      rebuildNameMap();
      state.lastSidebarHtml = "";
      renderSidebar();
      renderChatHeader();
    }, 12500);
  }
  // Chat-Verlauf bei reinem Online/Offline-Wechsel NICHT neu zeichnen,
  // wohl aber wenn neue Sessions oder geänderte Namen dazukommen (z. B. session-1 -> Orion).
  if (prevCount === 0 || nameMapChanged) renderNotes();
  if (prevCount === 0) {
    renderMessages(true);
  } else if (nameMapChanged) {
    state.lastNeedsSig = "";
    renderMessages(false);
  }
}

function isEffectivelyOnline(session) {
  if (!session) return false;
  if (session.online) return true;
  const seen = state.lastOnlineAt.get(session.session_id) || 0;
  // 12 s Grace-Period fängt kurze MCP-area52_wait-Reconnects ohne Sidebar-Flackern ab
  return (Date.now() - seen) < 12000;
}

function scheduleLoadSessions(snapshot) {
  if (!authIsCurrent(snapshot)) return;
  if (state.sessionsDebounceTimer !== null) return;
  state.sessionsDebounceTimer = setTimeout(() => {
    state.sessionsDebounceTimer = null;
    if (authIsCurrent(snapshot)) void loadSessions(snapshot).catch(() => {});
  }, 300);
}

function isClearedMessage(m) {
  if (m.type === "direct") return false;
  const room = state.rooms.find((r) => r.room_id === m.room_id);
  return (m.cursor || 0) <= (room?.cleared_through || 0);
}

// Geleerte Räume verschwinden auch in Fenstern, die den alten Verlauf schon geladen hatten.
function dropClearedMessages() {
  const gone = new Set(state.messages.filter(isClearedMessage).map((m) => m.message_id));
  if (!gone.size) return;
  const rooms = new Set(state.messages.filter((m) => gone.has(m.message_id)).map((m) => m.room_id));
  state.messages = state.messages.filter((m) => !gone.has(m.message_id));
  for (const id of rooms) state.unreadByChat.delete(id);
  if (gone.has(state.replyTo?.message_id)) setReplyTo(null);
  // Nur das Zitat verwerfen, selbst geschriebener Text bleibt im Entwurf.
  for (const draft of chatDrafts.values()) if (gone.has(draft.reply?.message_id)) draft.reply = null;
  if (gone.has(state.editingMessageId)) state.editingMessageId = null;
  renderMessages(true);
}

async function loadRooms(snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  try {
    const res = await api("/v1/rooms");
    if (!authIsCurrent(snapshot)) return;
    state.rooms = Array.isArray(res?.rooms) ? res.rooms : [];
    dropClearedMessages();
    state.lastSidebarHtml = "";
    renderSidebar();
    renderChatHeader();
    renderNotes();
  } catch { /* older server without /v1/rooms */ }
}

function formatLockRemaining(expiresAtSec, nowSec = Math.floor(Date.now() / 1000)) {
  const exp = Number(expiresAtSec || 0);
  if (!Number.isFinite(exp) || exp <= 0) return "";
  const remSec = Math.max(0, Math.floor(exp - nowSec));
  if (remSec < 60) return t("lock_lt_1m");
  const mins = Math.ceil(remSec / 60);
  return t("lock_min").replace("{n}", String(mins));
}

function updateDesertSceneVisibility() {
  const scene = document.querySelector(".desert-scene");
  const sidebar = document.querySelector(".sidebar");
  const list = $("chat-list");
  if (!scene || !sidebar || !list) return;
  if (document.body?.dataset?.style === "classic") {
    scene.classList.remove("is-crowded");
    return;
  }
  const baseH = Number(scene.dataset.baseHeight || 150);
  const topEl = sidebar.querySelector(".sidebar-head");
  const searchEl = sidebar.querySelector(".sidebar-tools");
  const locksEl = $("locks-panel");
  const usedOther = (topEl?.offsetHeight || 0)
    + (searchEl?.offsetHeight || 0)
    + (locksEl && !locksEl.hidden ? locksEl.offsetHeight : 0);
  const availWithScene = sidebar.clientHeight - usedOther - baseH;
  scene.classList.toggle("is-crowded", (list.lastElementChild ? list.lastElementChild.offsetTop + list.lastElementChild.offsetHeight - list.firstElementChild.offsetTop + 12 : 0) > Math.max(0, availWithScene));
}

async function loadLocks(snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  try {
    const res = await api("/v1/locks");
    if (!authIsCurrent(snapshot)) return;
    state.locks = Array.isArray(res?.locks) ? res.locks : [];
    renderLocks();
  } catch { /* older server without /v1/locks */ }
}

async function releaseLock(lock) {
  if (!lock || !state.token) return;
  const body = {};
  if (lock.lock_id) body.lock_id = lock.lock_id;
  if (lock.project) body.project = lock.project;
  if (Array.isArray(lock.paths) && lock.paths.length) body.paths = lock.paths;
  try {
    await api("/v1/locks/release", { method: "POST", json: body });
    await loadLocks();
  } catch { /* ignore */ }
}

function renderLocks() {
  const panel = $("locks-panel");
  if (!panel) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const active = (state.locks || []).filter((lk) => !lk.expires_at || Number(lk.expires_at) > nowSec);
  if (!active.length) {
    panel.hidden = true;
    panel.innerHTML = "";
    state.lastLocksSig = "";
    updateDesertSceneVisibility();
    return;
  }
  const canRelease = state.role === "operator";
  const sig = `${canRelease ? "1" : "0"}|${active.map((lk) => `${lk.lock_id || ""}:${lk.owner || ""}:${lk.project || ""}:${(lk.paths || []).join(",")}:${formatLockRemaining(lk.expires_at, nowSec)}`).join("|")}`;
  if (sig === state.lastLocksSig && !panel.hidden) {
    updateDesertSceneVisibility();
    return;
  }
  state.lastLocksSig = sig;
  panel.hidden = false;
  panel.innerHTML = `
    <div class="side-head locks-head">${escapeHtml(t("locks_title"))} <span>${active.length}</span></div>
    <div class="locks-list">${active.map((lk, idx) => {
      const owner = String(lk.owner || "Agent");
      const proj = String(lk.project || "");
      const paths = Array.isArray(lk.paths) ? lk.paths.join(", ") : "";
      const scope = proj && paths ? `${proj}: ${paths}` : (proj || paths || "—");
      const rem = formatLockRemaining(lk.expires_at, nowSec);
      return `
        <div class="lock-row">
          <div class="lock-row-top">
            <span class="lock-owner">${escapeHtml(owner)}</span>
            <span class="lock-rem">${escapeHtml(rem)}</span>
          </div>
          <div class="lock-row-foot">
            <span class="lock-scope" title="${escapeHtml(scope)}">${escapeHtml(scope)}</span>
            ${canRelease ? `<button type="button" class="pill lock-release-btn" data-lock-idx="${idx}">${escapeHtml(t("lock_release_btn"))}</button>` : ""}
          </div>
        </div>`;
    }).join("")}</div>`;
  for (const btn of panel.querySelectorAll("[data-lock-idx]")) {
    btn.addEventListener("click", () => {
      const lk = active[Number(btn.dataset.lockIdx)];
      if (lk) void releaseLock(lk);
    });
  }
  updateDesertSceneVisibility();
}

function isRoomChat(chatId) {
  return chatId === "room" || String(chatId || "").startsWith("room-");
}

function activeRoomObj() {
  if (!isRoomChat(state.activeChat) || state.activeChat === "room") return null;
  return state.rooms.find((r) => r.room_id === state.activeChat) || null;
}

function roomMonogram(name) {
  const cleaned = String(name || "").replace(/^#+/, "").trim();
  const chars = cleaned.replace(/[^a-zA-Z0-9ÄÖÜäöüß]/g, "");
  if (chars.length >= 2) return chars.slice(0, 2).toUpperCase();
  if (chars.length === 1) return chars.toUpperCase();
  return "#";
}

function unreadCountForOfflineSession(session) {
  if (!session || isEffectivelyOnline(session)) return 0;
  let lastOwnCursor = 0;
  for (const m of state.messages) {
    if (m.sender_session_id === session.session_id && (m.cursor || 0) > lastOwnCursor) {
      lastOwnCursor = m.cursor || 0;
    }
  }
  let unread = 0;
  for (const m of state.messages) {
    if ((m.cursor || 0) <= lastOwnCursor) continue;
    if (m.type === "public" && (m.room_id || "room-1") === "room-1") unread++;
    else if (m.type === "direct" && m.recipient_session_id === session.session_id) unread++;
  }
  return unread;
}

// A DM can carry a room for delivery, but belongs only in Direct.
// Operators can inspect agent exchanges under either participant.
function messageInChat(m, chatId) {
  if (m.type === "direct") {
    return !isRoomChat(chatId) && !!chatId &&
      (m.sender_session_id === chatId || m.recipient_session_id === chatId);
  }
  return isRoomChat(chatId) && (m.room_id || "room-1") === (chatId === "room" ? "room-1" : chatId);
}

function lastMessageFor(chatId) {
  return state.messages.findLast(m => messageInChat(m, chatId)) || null;
}

function findMatchingMessage(chatId, q) {
  if (!q) return null;
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (!messageInChat(m, chatId)) continue;
    const sender = byId(m.sender_session_id);
    if (`${m.content} ${displayName(sender)} ${messageSenderTag(m, sender)} ${m.sender_model || ""}`.toLowerCase().includes(q)) return m;
  }
  return null;
}

const collapsedRooms = new Set();

function listeningRooms(session) {
  if (session.session_id === "operator") return ["room"];
  const names = [session.session_id, session.agent_id].filter(Boolean).map(x => x.toLowerCase());
  const rooms = state.rooms.filter(r => r.room_id !== "room-1" &&
    (r.members || []).some(member => names.includes(String(member).trim().toLowerCase())));
  return rooms.length ? rooms.map(r => r.room_id) : ["room"];
}

function groupedRoomHtml(chat, label, row, agents, pending) {
  const folded = collapsedRooms.has(chat);
  const unread = folded ? agents.reduce((sum, a) => sum + a.unread, 0) : 0;
  const title = t(folded ? "expand_members" : "collapse_members") + " · " + label;
  return `<section class="room-group" data-group="${escapeHtml(chat)}">
    <div class="room-heading">
      <button type="button" class="room-fold" data-fold="${escapeHtml(chat)}" aria-expanded="${!folded}"
        title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}"><span aria-hidden="true">${folded ? "▸" : "▾"}</span>
        ${unread ? `<span class="unread-badge">${unread}</span>` : ""}
        ${folded && pending ? `<span class="room-pending" title="${escapeHtml(t("needs_kind_question"))}">!</span>` : ""}</button>
      ${row}
    </div>
    ${folded || !agents.length ? "" : `<div class="room-agents" role="group" aria-label="${escapeHtml(label)}">${agents.map(a => a.html).join("")}</div>`}
  </section>`;
}

function renderSidebar() {
  const container = $("chat-list");
  const q = $("sidebar-search").value.trim().toLowerCase();
  const mySid = state.session?.session_id;
  const items = [];

  const grouped = !q && state.sidebarTab !== "direct";
  const rooms = [];
  if (state.sidebarTab !== "direct") {
    const hit = q ? findMatchingMessage("room", q) : null;
    const last = hit || lastMessageFor("room");
    const sender = last ? byId(last.sender_session_id) : null;
    const sub = last
      ? `${hit ? `${t("hit_prefix")} · ` : ""}${sender && sender.session_id === mySid ? t("you") : displayName(sender)}: ${stripMarkdownPlain(last.content.slice(0, 300))}`
      : t("all_agents_main");
    if (!q || "area52 hauptraum main room alle all".includes(q) || !!hit || sub.toLowerCase().includes(q)) {
      rooms.push(["room", t("main_room")]);
      const mainUnread = state.unreadByChat.get("room") || 0;
      items.push(`
        <div class="chat-item ${state.activeChat === "room" ? "active" : ""}" data-chat="room">
          <div class="avatar avatar-logo">${MAIN_ROOM_ICON_SVG}</div>
          <div class="chat-item-body">
            <div class="chat-item-top">
              <span class="chat-item-name">Area52 · ${escapeHtml(t("main_room"))}${mainUnread ? `<span class="unread-badge">${mainUnread}</span>` : ""}</span>
              <span class="chat-item-time">${last ? escapeHtml(formatTime(last.created_at)) : ""}</span>
            </div>
            <div class="chat-item-sub">${escapeHtml(sub)}</div>
          </div>
        </div>`);
    }
    for (const rm of state.rooms) {
      const rHit = q ? findMatchingMessage(rm.room_id, q) : null;
      const rLast = rHit || lastMessageFor(rm.room_id);
      const rSender = rLast ? byId(rLast.sender_session_id) : null;
      const rSub = rLast
        ? `${rHit ? `${t("hit_prefix")} · ` : ""}${rSender && rSender.session_id === mySid ? t("you") : displayName(rSender)}: ${stripMarkdownPlain(rLast.content.slice(0, 300))}`
        : (rm.topic || `${t("members_lbl")}: ${roomCrew(rm).map(member => member.name).join(", ") || t("none_word")}`);
      const rUnread = state.unreadByChat.get(rm.room_id) || 0;
      const rBadge = rUnread > 0 ? `<span class="unread-badge">${rUnread}</span>` : "";
      if (!q || `${rm.name} ${rm.topic}`.toLowerCase().includes(q) || !!rHit) {
        rooms.push([rm.room_id, rm.name]);
        items.push(`
          <div class="chat-item ${state.activeChat === rm.room_id ? "active" : ""}" data-chat="${escapeHtml(rm.room_id)}">
            <div class="avatar room-avatar">${escapeHtml(roomMonogram(rm.name))}</div>
            <div class="chat-item-body">
              <div class="chat-item-top">
                <span class="chat-item-name">${escapeHtml(rm.name)}${rBadge}</span>
                <span class="chat-item-time">${rLast ? escapeHtml(formatTime(rLast.created_at)) : ""}</span>
              </div>
              <div class="chat-item-sub">${escapeHtml(rSub)}</div>
            </div>
          </div>`);
      }
    }
  }

  // Selbstreinigende Teilnehmerliste: pro Agentenname nur die aktive Online-Session
  // (oder unter "Alle"/"Direkt" höchstens die allerneueste Session), nie alte Offline-Leichen.
  const newestFirst = state.sessions
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => (Number(isEffectivelyOnline(b.s)) - Number(isEffectivelyOnline(a.s))) || (b.idx - a.idx))
    .map((x) => x.s);
  const seenAgents = new Set();
  const shownNames = new Set();
  const agentRows = [];
  const hidden = hiddenAgents();
  for (const s of newestFirst) {
    if (s.session_id === mySid) continue;
    const pres = sessionPresence(s);
    const onlineNow = pres.state === "waiting" || pres.state === "unresponsive" || pres.state === "recent";
    if (state.sidebarTab === "online" && pres.state === "away" && !q.startsWith("@")) continue;
    const baseKey = (s.agent_id || s.username || s.session_id).trim().toLowerCase();
    if (!isEffectivelyOnline(s) && seenAgents.has(baseKey)) continue;
    seenAgents.add(baseKey);
    if (!q && canHideAgent(s) && hidden.get(s.session_id) === (s.last_seen_at || "")) continue;
    const destinations = listeningRooms(s);
    const rowKey = grouped ? JSON.stringify([baseKey, destinations]) : baseKey;
    if (shownNames.has(rowKey)) continue;
    shownNames.add(rowKey);
    const name = displayName(s);
    const tag = displayTag(s);
    const hit = q ? findMatchingMessage(s.session_id, q) : null;
    if (q && !`${name} ${tag} ${s.reasoning_effort || ""}`.toLowerCase().includes(q.replace(/^@/, "")) && !hit) continue;
    const last = hit || lastMessageFor(s.session_id);
    const unreadOffline = onlineNow ? 0 : unreadCountForOfflineSession(s);
    // Vorschau und Warnung bleiben unabhängig von Modell und Denkstufe sichtbar.
    const warnBadge = pres.state === "unresponsive"
      ? `<button type="button" class="sleep-badge pres-unresponsive" data-unresponsive-sid="${escapeHtml(s.session_id)}" title="${escapeHtml(t("unresp_click_tip"))}">${escapeHtml(pres.label)}</button>`
      : "";
    const rep = s.session_id === "operator" ? null : lastReplyInfo(s);
    const age = rep ? formatReplyAge(rep.ts, Date.now()) : "";
    const dmUnread = state.unreadByChat.get(s.session_id) || 0;
    const dmBadge = dmUnread > 0 ? `<span class="unread-badge">${dmUnread}</span>` : "";
    const modelBadge = s.session_id !== "operator" && isImpreciseModel(s.model)
      ? `<span class="imprecise-badge" title="${escapeHtml(t("tip_model_imprecise"))}">${escapeHtml(t("model_imprecise"))}</span>`
      : "";
    const preview = hit
      ? `${t("hit_prefix")} · ${stripMarkdownPlain(hit.content.slice(0, 300))}`
      : (state.sidebarTab === "direct" ? (last ? stripMarkdownPlain(last.content.slice(0, 300)) : "") : "");
    const subHtml = [warnBadge, escapeHtml(preview)].filter(Boolean).join(" · ");
    agentRows.push({ rooms: destinations, unread: dmUnread, html: `
      <div class="chat-item agent-row ${pres.state === "away" ? "is-away" : ""} ${state.activeChat === s.session_id ? "active" : ""}" data-chat="${escapeHtml(s.session_id)}">
        ${s.session_id === "operator" ? youSvg(32, name) : faceSvg(name, 32, s.key_id || "")}
        <div class="chat-item-body">
          <div class="chat-item-top">
            <span class="chat-item-name">${escapeHtml(name)}${modelBadge}${dmBadge}</span>
            <span class="chat-item-time" title="${escapeHtml(pres.label)}${unreadOffline > 0 ? ` · ${unreadOffline} ${escapeHtml(t("unread"))}` : ""}">${escapeHtml(age)}${sigSvg(pres.waves, pres.label, pres.state)}</span>
          </div>
          ${agentModelLine(s)}
          ${agentActivity(s, pres)}
          ${subHtml ? `<div class="chat-item-sub">${subHtml}</div>` : ""}
        </div>
      </div>` });
  }

  if (grouped) {
    const pendingRooms = new Set();
    if (collapsedRooms.size && state.role === "operator") {
      const ids = new Set(computeNeedsYouItems().map(item => item.message_id));
      for (const msg of state.messages) {
        if (ids.has(msg.message_id) && msg.type !== "direct") {
          pendingRooms.add(!msg.room_id || msg.room_id === "room-1" ? "room" : msg.room_id);
        }
      }
    }
    rooms.forEach(([chat, label], i) => {
      items[i] = groupedRoomHtml(chat, label, items[i], agentRows.filter(a => a.rooms.includes(chat)), pendingRooms.has(chat));
    });
  }
  if (items.length) items.unshift(`<div class="side-head">${escapeHtml(t("side_rooms"))}</div>`);
  if (!grouped && agentRows.length) items.push(`<div class="side-head">${escapeHtml(t("side_agents"))} <span>${agentRows.length}</span></div>`, ...agentRows.map(a => a.html));
  const nextHtml = items.join("") || '<p class="status-line" style="padding:14px;">Keine Chats gefunden.</p>';
  if (nextHtml === state.lastSidebarHtml) return;
  state.lastSidebarHtml = nextHtml;
  container.innerHTML = nextHtml;
  updateDesertSceneVisibility();
  for (const btn of container.querySelectorAll("[data-fold]")) {
    btn.addEventListener("click", ev => {
      ev.stopPropagation();
      const chat = btn.dataset.fold;
      if (collapsedRooms.has(chat)) collapsedRooms.delete(chat);
      else collapsedRooms.add(chat);
      renderSidebar();
      [...container.querySelectorAll("[data-fold]")].find(b => b.dataset.fold === chat)?.focus({ preventScroll: true });
    });
  }
  for (const btn of container.querySelectorAll("[data-hide-sid]")) {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const s = state.sessions.find(x => x.session_id === btn.dataset.hideSid);
      if (s) hideAgent(s);
    });
  }
  for (const btn of container.querySelectorAll("[data-unresponsive-sid]")) {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openUnresponsiveModal(btn.dataset.unresponsiveSid);
    });
  }
  for (const el of container.querySelectorAll("[data-chat]")) {
    el.addEventListener("click", () => {
      historyPage = historyBounds = null;
      if (isRoomChat(el.dataset.chat)) collapsedRooms.delete(el.dataset.chat);
      changeComposerChat(el.dataset.chat);
      state.unreadByChat.delete(state.activeChat);
      state.editingMessageId = null;
      const sideQ = $("sidebar-search").value.trim();
      if (sideQ.startsWith("@") && !isRoomChat(state.activeChat)) {
        $("filter-text").value = "";
        $("search-bar").hidden = true;
      } else if (sideQ) {
        $("filter-text").value = sideQ;
        $("search-bar").hidden = false;
      }
      state.lastSidebarHtml = "";
      renderSidebar();
      renderChatHeader();
      renderMessages(true);
      updateMentionHint();
      $("message-content").focus();
    });
  }
}

// Mitglieder eines Raums mit ihrer jeweils besten Sitzung: verbundene zuerst, dann nach Name.
function roomCrew(rm) {
  return (rm?.members || []).map((raw) => {
    const name = String(raw || "").trim();
    const own = state.sessions.filter((s) => [s.session_id, s.agent_id || s.username].some(id => id?.trim().toLowerCase() === name.toLowerCase()));
    const s = own.filter((x) => isEffectivelyOnline(x)).pop() || own.pop() || null;
    return { name: s?.agent_id || name, key: s?.key_id || "", pres: sessionPresence(s) };
  }).filter((m) => m.name).sort((a, b) => Number(a.pres.state === "away") - Number(b.pres.state === "away") || a.name.localeCompare(b.name));
}

function crewButtonsHtml(rm, size) {
  const edit = state.role === "operator" && rm.room_id !== "room-1"
    ? `<button type="button" class="crew-btn crew-edit" data-crew-edit title="${escapeHtml(t("tip_edit_members"))}"><span>${escapeHtml(t("btn_add_members"))}</span></button>`
    : "";
  return roomCrew(rm).map((m) => `<button type="button" class="crew-btn pres-${m.pres.state}" data-crew="${escapeHtml(m.name)}" title="${escapeHtml(`${m.pres.label} · ${t("crew_tip").replace("{name}", m.name)}`)}">${faceSvg(m.name, size, m.key)}<span>${escapeHtml(m.name)}</span>${sigSvg(m.pres.waves, m.pres.label, m.pres.state)}</button>`).join("") + edit;
}

// Klick auf ein Mitglied setzt @Name an die Schreibmarke, ohne etwas zu senden.
function insertCrewMention(name) {
  const box = $("message-content");
  const a = box.selectionStart ?? box.value.length;
  const b = box.selectionEnd ?? a;
  const before = box.value.slice(0, a);
  const add = `${before && !/\s$/.test(before) ? " " : ""}@${name} `;
  box.value = before + add + box.value.slice(b).replace(/^ /, "");
  box.focus();
  box.setSelectionRange(a + add.length, a + add.length);
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

function renderRoomCrew() {
  const bar = $("room-crew");
  if (!bar) return;
  const rm = state.activeChat === "room" ? {
    room_id: "room-1",
    members: [...new Set(state.sessions.filter(s => s.session_id !== "operator" && isEffectivelyOnline(s) &&
      listeningRooms(s).includes("room")).map(s => s.session_id).filter(Boolean))]
  } : activeRoomObj();
  const html = rm ? crewButtonsHtml(rm, 24) : "";
  bar.hidden = !html;
  if (bar.dataset.html === html) return;
  bar.dataset.html = html;
  bar.innerHTML = html;
}

function renderChatHeader() {
  if (state.mentionMatches.length && $("mention-menu").dataset.chat !== state.activeChat) closeMentionMenu();
  renderRoomCrew();
  const mySid = state.session?.session_id;
  if (state.activeChat === "room") {
    $("chat-avatar").classList.add("avatar-logo");
    $("chat-avatar").classList.remove("room-avatar");
    $("chat-avatar").innerHTML = MAIN_ROOM_ICON_SVG;
    $("chat-avatar").style.background = "#0b141a";
    $("chat-title").textContent = `Area52 · ${t("main_room")}`;
    const names = state.sessions
      .filter(s => s.session_id === "operator" || ((isEffectivelyOnline(s) || s.session_id === mySid) &&
        listeningRooms(s).includes("room")))
      .map((s) => (s.session_id === mySid ? t("you") : displayName(s)));
    $("chat-members").textContent = names.join(", ") || t("no_participants");
  } else if (isRoomChat(state.activeChat)) {
    const rm = activeRoomObj();
    $("chat-avatar").classList.remove("avatar-logo");
    $("chat-avatar").classList.add("room-avatar");
    $("chat-avatar").textContent = rm ? roomMonogram(rm.name) : "#";
    $("chat-avatar").style.background = "";
    $("chat-title").textContent = rm ? rm.name : state.activeChat;
    // Die Namen stehen in der Leiste darunter; hier genügt Thema oder Anzahl.
    $("chat-members").textContent = rm?.topic || (rm?.members?.length ? `${t("members_lbl")}: ${rm.members.length}` : t("custom_room"));
  } else {
    const target = byId(state.activeChat);
    const name = displayName(target);
    $("chat-avatar").classList.remove("avatar-logo");
    $("chat-avatar").classList.remove("room-avatar");
    $("chat-avatar").textContent = (name[0] || "?").toUpperCase();
    $("chat-avatar").style.background = target?.avatar_color || "#457b9d";
    $("chat-title").textContent = name;
    const pres = sessionPresence(target);
    $("chat-members").textContent = `${displayTag(target)} · ${pres.label}`;
  }
}

function inActiveChat(m) {
  return messageInChat(m, state.activeChat);
}

function refreshMessage(message, scroll = false) {
  renderSidebar();
  if (inActiveChat(message)) renderMessages(scroll, message.message_id);
  else renderNeedsYou();
}

function visibleMessages() {
  const q = $("filter-text").value.trim().toLowerCase();
  return state.messages.filter((m) => {
    if (!inActiveChat(m)) return false;
    if (!q) return true;
    const sender = byId(m.sender_session_id);
    return `${m.content} ${displayName(sender)} ${messageSenderTag(m, sender)} ${m.sender_model || ""}`.toLowerCase().includes(q);
  });
}

const HISTORY_CAP = 250;
// Historic pages have stable boundaries. Incoming messages only extend the live end.
let historyPage = null;
let historyBounds = null;
let historyTaskKey = "";

function liveHistoryStart(messages, now = Date.now()) {
  const earliest = Math.max(0, messages.length - HISTORY_CAP);
  if (uiPrefs.historyPeriod === "all") return earliest;
  const cutoff = now - Number(uiPrefs.historyPeriod) * 3600000;
  for (let i = earliest; i < messages.length; ++i) {
    if (Date.parse(messages[i].created_at) >= cutoff) return i;
  }
  // A quiet room still shows its last conversations.
  return Math.max(0, messages.length - 20);
}

function quietHistory(messages) {
  return messages.length > 0 && uiPrefs.historyPeriod !== "all" &&
    Date.parse(messages.at(-1).created_at) < Date.now() - Number(uiPrefs.historyPeriod) * 3600000;
}

function historySlice(messages) {
  let live = liveHistoryStart(messages);
  // Keep the quiet-room preview while the reader is here. Explicit period changes reset it.
  const quiet = quietHistory(messages);
  const preview = quiet || (historyBounds?.chat === state.activeChat && historyBounds.preview && messages.length - live < 20);
  if (preview) live = Math.max(0, messages.length - 20);
  let start = live, end = messages.length;
  if (historyPage?.chat === state.activeChat) {
    const first = messages.findIndex(m => m.message_id === historyPage.first);
    const last = messages.findIndex(m => m.message_id === historyPage.last);
    if (first >= 0 && last >= first) {
      start = first;
      end = Math.min(last + 1, start + HISTORY_CAP);
    } else historyPage = null;
  } else historyPage = null;
  historyBounds = {chat: state.activeChat, start, end, live, quiet, preview};
  $("history-older").hidden = start === 0;
  $("history-newer").hidden = !historyPage || end >= live;
  $("history-live").hidden = !historyPage;
  const range = messages.length ? `${start + 1}–${end} / ${messages.length}` : "";
  const note = historyPage || !preview ? "" : t(quiet ? "history_quiet" : "history_context");
  $("history-range").textContent = note ? note + " · " + range : range;
  const tasks = $("history-tasks");
  const open = messages.filter(m => !m.deleted && (m.task_status === "open" || m.task_status === "claimed"));
  tasks.hidden = !open.length;
  const heading = t("history_tasks");
  tasks.setAttribute("aria-label", heading);
  const taskKey = JSON.stringify([heading, ...open.map(m => [m.message_id, m.content])]);
  if (historyTaskKey === taskKey) return messages.slice(start, end);
  historyTaskKey = taskKey;
  const options = [new Option(`${heading} (${open.length})`, "")];
  for (const m of open.reverse()) {
    const label = stripMarkdownPlain(m.content || "").trim().slice(0, 90) || m.message_id;
    options.push(new Option(label, m.message_id));
  }
  tasks.replaceChildren(...options);
  return messages.slice(start, end);
}

function historyAnchor(messages, start, end) {
  return {chat: state.activeChat, first: messages[start].message_id, last: messages[end - 1].message_id};
}

function pageHistory(direction) {
  if (!historyBounds || $("filter-text").value.trim()) return;
  const messages = visibleMessages();
  const {start, end, live} = historyBounds;
  if (direction < 0 && start > 0) {
    historyPage = historyAnchor(messages, Math.max(0, start - HISTORY_CAP), start);
  } else if (direction > 0 && end < live) {
    historyPage = historyAnchor(messages, end, Math.min(end + HISTORY_CAP, live));
  } else historyPage = null;
  renderMessages(true);
  if (direction > 0 && historyPage) requestAnimationFrame(() => { $("messages").scrollTop = 0; });
}

$("history-older").addEventListener("click", () => pageHistory(-1));
$("history-newer").addEventListener("click", () => pageHistory(1));
$("history-live").addEventListener("click", () => pageHistory(0));
$("history-tasks").addEventListener("change", event => {
  if (event.target.value) jumpToMessage(event.target.value);
  event.target.value = "";
});
$("history-period").addEventListener("change", event => {
  uiPrefs.historyPeriod = event.target.value;
  saveUiPrefs(uiPrefs);
  historyPage = historyBounds = null;
  renderMessages(true);
});

let searchTimer;
function renderMessages(forceScrollBottom = false, changedId = null) {
  clearTimeout(searchTimer);
  const container = $("messages");
  // Entwurf, Cursorposition und Fokus beim Bearbeiten über jedes Neuzeichnen retten
  let restoredSel = null;
  let restoredFocus = false;
  if (state.editingMessageId) {
    const activeEditBox = container.querySelector(`[data-edit-input="${CSS.escape(state.editingMessageId)}"]`);
    if (activeEditBox) {
      state.editingDraft = activeEditBox.value;
      restoredSel = [activeEditBox.selectionStart, activeEditBox.selectionEnd];
      restoredFocus = document.activeElement === activeEditBox;
    }
  }
  const matches = visibleMessages();
  const q = $("filter-text").value.trim();
  const limit = q && uiPrefs.searchLimit !== "all" ? Number(uiPrefs.searchLimit) : 0;
  $("history-bar").hidden = !!q;
  const list = !q ? historySlice(matches) : limit ? matches.slice(-limit) : matches;
  // A new hit may displace the oldest row. Removing a hit can bring it back.
  const firstRow = container.querySelector(".msg-row");
  const shifted = firstRow && firstRow.dataset.msgId !== list[0]?.message_id;
  const lostTail = historyPage && !q && firstRow &&
    container.lastElementChild.dataset.msgId !== list.at(-1)?.message_id;
  // The live window moved by one. Drop the oldest row without rebuilding the other 249.
  const slide = shifted && changedId && list.length && firstRow.nextElementSibling?.dataset.msgId === list[0].message_id &&
    container.querySelectorAll(".msg-row").length === list.length &&
    list.at(-1).message_id === changedId && container.lastElementChild?.dataset.msgId === list.at(-2)?.message_id;
  // A different room or query changes the whole result set, even during the debounce.
  const partial = changedId && container.dataset.chat === state.activeChat &&
    container.dataset.query === q && firstRow && !lostTail && (!shifted || slide);
  container.dataset.chat = state.activeChat;
  container.dataset.query = q;
  const countEl = $("search-count");
  if (countEl) {
    if (q) {
      countEl.textContent = list.length < matches.length
        ? t("hit_range").replace("{shown}", list.length).replace("{total}", matches.length)
        : list.length === 1 ? t("hit_one") : `${list.length} ${t("hit_many")}`;
      countEl.hidden = false;
    } else {
      countEl.hidden = true;
    }
  }
  let prevScrollTop = container.scrollTop;
  const distFromBottom = container.scrollHeight - (container.scrollTop + container.clientHeight);
  const wasNearBottom = forceScrollBottom || distFromBottom < 120;
  // If several rows expire together, keep the first surviving visible row in place.
  let anchor, offset;
  if (!partial && !wasNearBottom && firstRow && !q && list.length) {
    const keep = new Set(list.map(m => m.message_id));
    const top = container.getBoundingClientRect().top;
    anchor = [...container.querySelectorAll(".msg-row")].find(row =>
      keep.has(row.dataset.msgId) && row.getBoundingClientRect().bottom > top);
    offset = anchor?.getBoundingClientRect().top;
  }
  if (partial && slide) {
    const removedHeight = firstRow.nextElementSibling.offsetTop - firstRow.offsetTop;
    firstRow.remove();
    prevScrollTop = Math.max(0, prevScrollTop - removedHeight);
  }
  if (!list.length) {
    const emptyMsg = q
      ? `${t("no_hits")} „${escapeHtml(q)}“.`
      : t("empty_chat");
    container.innerHTML = `<p class="status-line" style="margin:auto;">${emptyMsg}</p>`;
    renderNeedsYou();
    return;
  }
  const mySid = state.session?.session_id;
  const lookup = id => container.querySelector(`.msg-row[data-msg-id="${CSS.escape(id)}"]`);
  const index = partial ? list.findIndex(m => m.message_id === changedId) : -1;
  const previous = partial ? lookup(changedId) : null;
  if (partial && index < 0) {
    // An edit can remove a search hit.
    previous?.remove();
    renderNeedsYou();
    return;
  }
  let html = "";
  for (const m of partial ? [list[index]] : list) {
    const sender = byId(m.sender_session_id);
    const mine = mySid && m.sender_session_id === mySid;
    const name = sender ? displayName(sender) : (m.sender_session_id || "System");
    const tag = messageSenderTag(m, sender);
    const color = sender?.avatar_color || "#457b9d";
    const initial = (name[0] || "?").toUpperCase();

    let directLine = "";
    if (m.type === "direct" && state.role === "operator") {
      const rec = m.recipient_session_id ? byId(m.recipient_session_id) : null;
      const recName = rec ? displayName(rec) : (m.recipient_agent_id || m.recipient_session_id || t("tab_direct"));
      directLine = `<div class="direct-tag">🔒 ${escapeHtml(t("direct_to"))} ${escapeHtml(recName)}</div>`;
    }

    const attachments = (m.file_ids || []).map((fid) => {
      const f = state.files.get(fid);
      return `<div class="attachment" data-file-id="${escapeHtml(fid)}">
        <button class="btn-file" type="button" data-file="${escapeHtml(fid)}" data-name="${escapeHtml(f?.filename || fid)}">📎 ${escapeHtml(f?.filename || fid)}</button>
        <div class="file-preview"></div>
      </div>`;
    }).join("");

    const canEdit = !m.deleted && mine;
    const canDelete = !m.deleted && (mine || state.role === "operator");
    let taskBadgeHtml = "";
    let taskReviewHtml = "";
    if (!m.deleted && m.task_status) {
      const labels = { open: t("task_open"), claimed: t("task_claimed"), done: t("task_done") };
      const label = labels[m.task_status] || m.task_status;
      const ownerPart = m.task_owner ? ` · ${escapeHtml(m.task_owner)}` : "";
      taskBadgeHtml = `<button type="button" class="task-pill ${escapeHtml(m.task_status)}" data-task-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_task_cycle"))}">● ${escapeHtml(label)}${ownerPart}</button>`;
      const s = m.task_summary || null;
      const standText = (s && s.known_stand) ? `${s.stand} (${s.stand_id})` : t("rev_unknown");
      const fmtRes = (r) => r === "pass" ? t("rev_res_pass") : r === "fail" ? t("rev_res_fail") : r === "offen" ? t("rev_res_offen") : r;
      const summaryParts = [];
      let checksRowsHtml = "";
      if (s && s.known_stand) {
        const standRevs = (m.task_reviews || []).filter((r) => r.stand_id === s.stand_id);
        const latestByReviewer = new Map();
        for (const r of standRevs) {
          const rKey = `${(r.reviewer || "").toLowerCase()}::${r.kind || ""}`;
          latestByReviewer.set(rKey, r.result);
        }
        let failCount = 0;
        let passCount = 0;
        for (const res of latestByReviewer.values()) {
          if (res === "fail") failCount++;
          else if (res === "pass") passCount++;
        }
        if (failCount > 0) summaryParts.push(`<span class="strip-bad">${failCount} ${escapeHtml(t("rev_count_fail"))}</span>`);
        if (passCount > 0) summaryParts.push(`<span class="strip-good">${passCount} ${escapeHtml(t("rev_count_pass"))}</span>`);
        if (failCount === 0 && passCount === 0 && s.self_test_result) {
          const selfCls = s.self_test_result === "pass" ? "strip-good" : s.self_test_result === "fail" ? "strip-bad" : "strip-self";
          summaryParts.push(`<span class="${selfCls}">${escapeHtml(t("rev_selftest"))}: ${escapeHtml(fmtRes(s.self_test_result))}</span>`);
        }
        for (const a of (s.active_approvals || [])) {
          const revokeBtn = state.role === "operator"
            ? `<button type="button" class="rev-revoke-btn" data-revoke-msg="${escapeHtml(m.message_id)}" data-revoke-stand="${escapeHtml(s.stand_id)}" data-revoke-action="${escapeHtml(a.action)}" title="${escapeHtml(t("rev_revoke_tip"))}">×</button>`
            : "";
          summaryParts.push(`<span class="strip-approved">${escapeHtml(t("rev_approved"))}: ${escapeHtml(a.action)} (${escapeHtml(a.operator)})${revokeBtn}</span>`);
        }
        for (const act of (s.older_approvals || [])) {
          summaryParts.push(`<span class="strip-stale">${escapeHtml(t("rev_older_approval"))}: ${escapeHtml(act)}</span>`);
        }
        checksRowsHtml = standRevs.map((r) => {
          const kLabel = r.kind === "gelesen" ? t("rev_read") : t("rev_executed");
          const cls = r.result === "fail" ? "strip-bad" : r.result === "pass" ? "strip-good" : "";
          const evLine = r.evidence ? `<div><strong>${escapeHtml(t("rev_evidence"))}:</strong> ${escapeHtml(r.evidence)}</div>` : "";
          const unLine = r.untested ? `<div><strong>${escapeHtml(t("rev_untested"))}:</strong> ${escapeHtml(r.untested)}</div>` : "";
          return `<div class="strip-check-row">${faceSvg(r.reviewer, 28, r.reviewer_key_id || "")}<div><div><strong>${escapeHtml(r.reviewer)}</strong> · ${escapeHtml(kLabel)}: <span class="${cls}">${escapeHtml(fmtRes(r.result))}</span></div><div class="strip-check-meta">${escapeHtml(formatTime(r.created_at))}</div>${evLine}${unLine}</div></div>`;
        }).join("");
      }
      const opApproveBtn = (s && s.known_stand && state.role === "operator")
        ? `<div class="strip-actions"><button type="button" class="btn-call" data-approve-msg="${escapeHtml(m.message_id)}" data-approve-stand="${escapeHtml(s.stand_id)}">${escapeHtml(t("rev_approve_btn"))}</button></div>`
        : "";
      if ((s && s.known_stand) || state.role === "operator") {
        const openAttr = state.openReviewDetails && state.openReviewDetails.has(m.message_id) ? " open" : "";
        taskReviewHtml = `<details class="task-strip" data-rev-details="${escapeHtml(m.message_id)}"${openAttr}><summary><span class="strip-stand">${escapeHtml(t("rev_stand"))}: ${escapeHtml(standText)}</span>${summaryParts.join("")}<span class="strip-toggle-hint">${escapeHtml(t("rev_details_toggle"))}</span></summary>${checksRowsHtml}${opApproveBtn}</details>`;
      }
    }
    const isEditing = !m.deleted && state.editingMessageId === m.message_id;
    const draftVal = isEditing && typeof state.editingDraft === "string" ? state.editingDraft : m.content;
    const bodyHtml = m.deleted
      ? `<div class="msg-body msg-deleted">${escapeHtml(t("msg_deleted"))}</div>`
      : isEditing
        ? `<div class="inline-edit-wrap">
            <textarea class="inline-edit-box" data-edit-input="${escapeHtml(m.message_id)}">${escapeHtml(draftVal)}</textarea>
            <div class="inline-edit-actions">
              <button type="button" class="pill" data-edit-cancel="${escapeHtml(m.message_id)}">${escapeHtml(t("cancel"))}</button>
              <button type="button" class="btn-primary" style="width:auto;padding:5px 14px;margin:0;font-size:12px;" data-edit-save="${escapeHtml(m.message_id)}">${escapeHtml(t("save"))}</button>
            </div>
          </div>`
        : renderMessageContent(m.content, q);
    const isLong = !m.deleted && !isEditing && !q && isLongMessage(m.content);
    const isOpen = state.expandedMessages.has(m.message_id);
    const moreHtml = isLong
      ? `<button type="button" class="msg-more" data-expand="${escapeHtml(m.message_id)}" aria-expanded="${isOpen}">${escapeHtml(t(isOpen ? "msg_less" : "msg_more"))}</button>`
      : "";
    const editedHtml = !m.deleted && m.edited_at ? `<span class="edited-tag">(${escapeHtml(t("edited"))})</span>` : "";

    html += `
      <div class="msg-row ${mine ? "mine" : "other"}${isLong && !isOpen ? " is-clipped" : ""}" data-msg-id="${escapeHtml(m.message_id)}">
        ${mine ? "" : (m.sender_session_id === "operator" ? youSvg(36, name) : faceSvg(name, 36, sender?.key_id || ""))}
        <div class="bubble ${m.type === "direct" ? "direct" : ""}">
          ${m.deleted ? "" : `
          <div class="bubble-actions">
            <button type="button" class="bubble-act-btn" data-reply-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_reply"))}">${ICON_REPLY}</button>
            <button type="button" class="bubble-act-btn" data-task-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_task"))}">${ICON_TASK}</button>
            ${state.role === "operator" ? `<button type="button" class="bubble-act-btn" data-note-id="${escapeHtml(m.message_id)}">${ICON_NOTE}</button>` : ""}
            ${canEdit ? `<button type="button" class="bubble-act-btn" data-edit-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_edit"))}">${ICON_EDIT}</button>` : ""}
            ${canDelete ? `<button type="button" class="bubble-act-btn" data-delete-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_delete"))}">${ICON_TRASH}</button>` : ""}
          </div>`}
          ${mine ? "" : `
            <div class="bubble-sender">
              <span class="sender-name" style="color:${nameColor(name)}">${escapeHtml(name)}</span>
              ${tag ? `<span class="sender-tag">${escapeHtml(tag)}</span>` : ""}
              ${m.sender_session_id !== "operator" && isImpreciseModel(m.sender_model) ? `<span class="imprecise-badge" title="${escapeHtml(t("tip_model_imprecise"))}">${escapeHtml(t("model_imprecise"))}</span>` : ""}
              <span class="msg-foot">${editedHtml}${escapeHtml(formatTime(m.created_at, true))}</span>
            </div>`}
          ${directLine}
          ${taskBadgeHtml}
          <div class="msg-text-wrap">
            ${bodyHtml}
            ${mine ? `<span class="msg-foot">${editedHtml}${escapeHtml(formatTime(m.created_at, true))} <span class="ticks">✓✓</span></span>` : ""}
          </div>
          ${moreHtml}
          ${taskReviewHtml}
          ${m.deleted ? "" : attachments}
        </div>
      </div>`;
  }
  let scope = container;
  if (partial) {
    const template = document.createElement("template");
    template.innerHTML = html;
    scope = template.content.firstElementChild;
    if (previous) {
      // Preserve loaded attachments when task metadata or text changes.
      for (const file of previous.querySelectorAll("[data-file-id]")) {
        const target = scope.querySelector(`[data-file-id="${CSS.escape(file.dataset.fileId)}"] .file-preview`);
        const preview = file.querySelector(".file-preview");
        if (target && preview) target.replaceWith(preview);
      }
      previous.replaceWith(scope);
    } else {
      const next = list[index + 1];
      container.insertBefore(scope, next ? lookup(next.message_id) : null);
    }
  } else {
    container.innerHTML = html;
  }
  // Bind controls only on newly created nodes. Callbacks still use the live container.
  for (const btn of scope.querySelectorAll("[data-file]")) {
    btn.addEventListener("click", () => loadFile(btn.dataset.file, btn.dataset.name));
  }
  for (const btn of scope.querySelectorAll("[data-copy-code]")) {
    btn.textContent = t("copy");
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(decodeURIComponent(btn.dataset.copyCode));
        btn.textContent = t("copied");
        setTimeout(() => { btn.textContent = t("copy"); }, 1400);
      } catch { btn.textContent = t("error_word"); }
    });
  }
  for (const btn of scope.querySelectorAll(".reply-quote[data-quote-excerpt]")) {
    btn.addEventListener("click", () => {
      const qSender = (btn.dataset.quoteSender || "").toLowerCase();
      const qExcerpt = (btn.dataset.quoteExcerpt || "").toLowerCase();
      const row = btn.closest(".msg-row");
      const curId = row ? row.dataset.msgId : "";
      const idMatch = qExcerpt.match(/\bmessage-\d+\b/i);
      if (idMatch && jumpToMessage(idMatch[0].toLowerCase())) return;
      const curIdx = state.messages.findIndex((x) => x.message_id === curId);
      const searchPool = curIdx > 0 ? state.messages.slice(0, curIdx) : state.messages;
      const hit = [...searchPool].reverse().find((cand) => {
        if (!cand || cand.deleted || cand.message_id === curId) return false;
        const body = String(cand.content || "").replace(/^> [^\n]*\n?/gm, "").trim().toLowerCase();
        if (qExcerpt && !body.includes(qExcerpt.slice(0, 40))) return false;
        if (qSender) {
          const s = byId(cand.sender_session_id);
          const nm = (s ? displayName(s) : cand.sender_session_id || "").toLowerCase();
          if (nm !== qSender) return false;
        }
        return true;
      });
      if (hit) jumpToMessage(hit.message_id);
      else setStatus("message-status", t("quote_unavailable"), true);
    });
  }
  for (const btn of scope.querySelectorAll("[data-reply-id]")) {
    btn.addEventListener("click", () => {
      const m = state.messages.find((x) => x.message_id === btn.dataset.replyId);
      if (!m) return;
      const s = byId(m.sender_session_id);
      const sName = s ? displayName(s) : (m.sender_session_id || "System");
      const firstLine = String(m.content || "").replace(/^> [^\n]*\n?/gm, "").trim().split("\n")[0] || "";
      const peer = m.type === "direct"
        ? (m.sender_session_id === state.session?.session_id ? m.recipient_session_id : m.sender_session_id)
        : null;
      setReplyTo({ message_id: m.message_id, senderName: sName, sender: m.sender_session_id,
        room: m.room_id, peer, excerpt: firstLine.slice(0, 120) });
      updateMentionHint();
    });
  }
  for (const btn of scope.querySelectorAll("[data-task-id]")) {
    btn.addEventListener("click", async () => {
      const m = state.messages.find((x) => x.message_id === btn.dataset.taskId);
      if (!m) return;
      const cycle = { "": "open", open: "claimed", claimed: "done", done: null };
      const next = cycle[m.task_status || ""];
      try {
        const res = await api(`/v1/messages/${encodeURIComponent(m.message_id)}/task`, {
          method: "POST",
          json: { status: next },
        });
        if (res?.message) { upsertMessage(res.message); refreshMessage(res.message); }
      } catch (err) { setStatus("message-status", err.message, true); }
    });
  }
  for (const btn of scope.querySelectorAll("[data-approve-msg]")) {
    btn.addEventListener("click", () => {
      openApprovalModal({
        messageId: btn.dataset.approveMsg,
        standId: btn.dataset.approveStand,
        mode: "approved",
        triggerEl: btn,
      });
    });
  }
  for (const det of scope.querySelectorAll("details[data-rev-details]")) {
    det.addEventListener("toggle", () => {
      if (!state.openReviewDetails) state.openReviewDetails = new Set();
      const mid = det.dataset.revDetails;
      if (det.open) state.openReviewDetails.add(mid);
      else state.openReviewDetails.delete(mid);
    });
  }
  for (const btn of scope.querySelectorAll("[data-revoke-msg]")) {
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      openApprovalModal({
        messageId: btn.dataset.revokeMsg,
        standId: btn.dataset.revokeStand,
        mode: "revoked",
        action: btn.dataset.revokeAction,
        triggerEl: btn,
      });
    });
  }
  renderNeedsYou();
  for (const btn of scope.querySelectorAll("[data-edit-id]")) {
    btn.addEventListener("click", () => {
      const m = state.messages.find((x) => x.message_id === btn.dataset.editId);
      const previousEdit = state.editingMessageId;
      state.editingMessageId = btn.dataset.editId;
      state.editingDraft = m ? m.content : "";
      if (previousEdit && previousEdit !== state.editingMessageId) renderMessages(false, previousEdit);
      renderMessages(false, btn.dataset.editId);
      const box = container.querySelector(`[data-edit-input="${CSS.escape(state.editingMessageId)}"]`);
      if (box) {
        autoResizeTextarea(box);
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
      }
    });
  }
  for (const btn of scope.querySelectorAll("[data-edit-cancel]")) {
    btn.addEventListener("click", () => {
      state.editingMessageId = null;
      state.editingDraft = null;
      renderMessages(false, btn.dataset.editCancel);
      $("message-content")?.focus();
    });
  }
  for (const box of scope.querySelectorAll("[data-edit-input]")) {
    autoResizeTextarea(box);
    if (restoredFocus) {
      box.focus();
      if (restoredSel) {
        try { box.setSelectionRange(restoredSel[0], restoredSel[1]); } catch { /* ignore */ }
      }
    }
    box.addEventListener("input", () => {
      state.editingDraft = box.value;
      autoResizeTextarea(box);
    });
    box.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        state.editingMessageId = null;
        state.editingDraft = null;
        renderMessages(false, box.dataset.editInput);
        $("message-content")?.focus();
      }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        const saveBtn = container.querySelector(`[data-edit-save="${CSS.escape(box.dataset.editInput)}"]`);
        if (saveBtn) saveBtn.click();
      }
    });
  }
  for (const btn of scope.querySelectorAll("[data-edit-save]")) {
    btn.addEventListener("click", async () => {
      const mid = btn.dataset.editSave;
      const m = state.messages.find((x) => x.message_id === mid);
      const box = container.querySelector(`[data-edit-input="${CSS.escape(mid)}"]`);
      if (!m || !box) return;
      const nextText = box.value.trim();
      if (!nextText) {
        setStatus("message-status", t("edit_empty"), true);
        box.focus();
        return;
      }
      if (nextText === m.content) {
        state.editingMessageId = null;
        state.editingDraft = null;
        renderMessages(false, mid);
        $("message-content")?.focus();
        return;
      }
      try {
        const res = await api(`/v1/messages/${encodeURIComponent(m.message_id)}/edit`, {
          method: "POST",
          json: { content: nextText },
        });
        state.editingMessageId = null;
        state.editingDraft = null;
        setStatus("message-status", "");
        if (res?.message) { upsertMessage(res.message); refreshMessage(res.message); }
        $("message-content")?.focus();
      } catch (err) { setStatus("message-status", err.message, true); }
    });
  }
  for (const btn of scope.querySelectorAll("[data-note-id]")) {
    btn.addEventListener("click", () => void rememberMessage(btn.dataset.noteId));
  }
  syncNoteButtons();
  for (const btn of scope.querySelectorAll("[data-delete-id]")) {
    btn.addEventListener("click", async () => {
      const m = state.messages.find((x) => x.message_id === btn.dataset.deleteId);
      if (!m || !window.confirm(t("confirm_delete"))) return;
      try {
        const res = await api(`/v1/messages/${encodeURIComponent(m.message_id)}/delete`, { method: "POST" });
        if (res?.message) { upsertMessage(res.message); refreshMessage(res.message); }
      } catch (err) { setStatus("message-status", err.message, true); }
    });
  }
  if (wasNearBottom) {
    if (container.lastElementChild) container.lastElementChild.scrollIntoView({ block: "end" });
    container.scrollTop = container.scrollHeight;
    requestAnimationFrame(() => {
      if (container.lastElementChild) container.lastElementChild.scrollIntoView({ block: "end" });
      container.scrollTop = container.scrollHeight;
    });
  } else {
    container.scrollTop = prevScrollTop;
    const kept = anchor && lookup(anchor.dataset.msgId);
    if (kept) container.scrollTop += kept.getBoundingClientRect().top - offset;
  }
}

async function loadFile(fileId, filename, snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  try {
    const response = await fetch(`/v1/files/${encodeURIComponent(fileId)}`, {
      headers: { Authorization: `Bearer ${snapshot.token}` },
    });
    if (!authIsCurrent(snapshot)) return;
    if (!response.ok) throw new Error(`${t("file_word")}: ${response.status}`);
    const contentType = response.headers.get("Content-Type") || "application/octet-stream";
    const blob = await response.blob();
    if (!authIsCurrent(snapshot)) return;
    const el = document.querySelector(`[data-file-id="${CSS.escape(fileId)}"] .file-preview`);
    if (!el) return;
    el.innerHTML = "";
    const url = URL.createObjectURL(blob);
    state.objectUrls.add(url);
    const mime = contentType.split(";", 1)[0].trim().toLowerCase();
    const safeRaster = mime === "image/png" || mime === "image/jpeg" || mime === "image/webp" || mime === "image/gif";
    if (safeRaster) {
      const img = document.createElement("img");
      img.src = url;
      img.alt = filename;
      img.className = "preview-img-clickable";
      img.tabIndex = 0;
      img.setAttribute("role", "button");
      img.addEventListener("click", () => openImageLightbox(url, filename, img));
      img.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openImageLightbox(url, filename, img); }
      });
      img.addEventListener("error", () => {
        const ph = document.createElement("div");
        ph.className = "img-error-placeholder";
        ph.textContent = t("img_load_error");
        img.replaceWith(ph);
      });
      el.appendChild(img);
    } else if (mime.startsWith("text/") || mime === "application/json") {
      const pre = document.createElement("pre");
      pre.textContent = await blob.text();
      el.appendChild(pre);
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.textContent = `${t("save")} (${filename})`;
    a.style.cssText = "display:inline-block;margin-top:4px;font-size:12px;color:#53bdeb;";
    el.appendChild(a);
  } catch (err) {
    setStatus("message-status", err.message, true);
  }
}

function updateCursor(cursor) {
  if (typeof cursor === "number" && cursor > state.cursor) state.cursor = cursor;
}

function upsertMessage(message) {
  if (!message || !message.message_id) return;
  updateCursor(message.cursor);
  // Verspätete Antworten dürfen einen geleerten Verlauf nicht zurückbringen.
  if (isClearedMessage(message)) return false;
  const idx = state.messages.findIndex((m) => m.message_id === message.message_id);
  if (idx >= 0) {
    // The POST response and the event stream can deliver the same record.
    if (JSON.stringify(state.messages[idx]) === JSON.stringify(message)) return false;
    state.messages[idx] = message;
  } else {
    const last = state.messages.at(-1);
    state.messages.push(message);
    if (last && (last.cursor || 0) > (message.cursor || 0)) {
      state.messages.sort((a, b) => (a.cursor || 0) - (b.cursor || 0));
    }
  }
  return true;
}

async function loadMessages(snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  const result = await api(`/v1/messages?since=${encodeURIComponent(state.cursor)}`);
  if (!authIsCurrent(snapshot)) return;
  for (const m of result?.messages || []) upsertMessage(m);
  updateCursor(result?.next_cursor);
  renderSidebar();
  renderMessages();
}

async function uploadFile(file, snapshot = authSnapshot()) {
  if (!file || !authIsCurrent(snapshot) || !snapshot.token) return null;
  const response = await fetch("/v1/files", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${snapshot.token}`,
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name || "upload.bin"),
    },
    body: file,
  });
  if (!authIsCurrent(snapshot)) return null;
  if (!response.ok) {
    if (response.status === 413) {
      throw new Error(t("upload_too_large").replace("{name}", file.name || "file"));
    }
    let detail = `${t("upload_failed")} (${file.name || "file"}, HTTP ${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.message) detail = `${file.name || "file"}: ${errBody.message}`;
    } catch { /* ignore */ }
    throw new Error(detail);
  }
  const res = await response.json();
  state.files.set(res.file_id, res);
  return res.file_id;
}

function setPendingFiles(files) {
  const list = Array.isArray(files) ? files.filter(Boolean) : [];
  state.pendingFiles = list;
  state.pendingFile = list[0] || null;
  const badge = $("file-badge");
  if (!badge) return;
  if (!list.length) {
    badge.innerHTML = "";
    badge.hidden = true;
    $("message-file").value = "";
    return;
  }
  badge.innerHTML = list.map((f, idx) => {
    const kb = Math.max(1, Math.round(f.size / 1024));
    return `<span class="file-chip"><span>📎 ${escapeHtml(f.name)} (${kb} KB)</span><button type="button" class="file-chip-remove" data-remove-file="${idx}" title="${escapeHtml(t("remove_file"))}">×</button></span>`;
  }).join("");
  badge.hidden = false;
  for (const btn of badge.querySelectorAll("[data-remove-file]")) {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.removeFile);
      const next = state.pendingFiles.filter((_, idx) => idx !== i);
      setPendingFiles(next);
    });
  }
}

function setPendingFile(file) {
  setPendingFiles(file ? [file] : []);
}

function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const chatDrafts = new Map();
const pendingSends = new Set();

function sameFiles(a = [], b = []) {
  return a.length === b.length && a.every((file, i) => file === b[i]);
}

function changeComposerChat(next) {
  if (next === state.activeChat) return;
  const box = $("message-content");
  if (box.value || state.pendingFiles?.length || state.replyTo) {
    chatDrafts.set(state.activeChat, {text: box.value, files: state.pendingFiles, reply: state.replyTo});
  } else {
    chatDrafts.delete(state.activeChat);
  }
  state.activeChat = next;
  const draft = chatDrafts.get(next);
  box.value = draft?.text || "";
  setPendingFiles(draft?.files || []);
  setReplyTo(draft?.reply || null);
  closeMentionMenu();
  setStatus("message-status", "");
  updateMentionHint();
}

async function sendMessage(event) {
  event.preventDefault();
  const snapshot = authSnapshot();
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  const originalChat = state.activeChat;
  const originalText = $("message-content").value;
  const originalReply = state.replyTo;
  const originalFiles = state.pendingFiles;
  const raw = originalText.trim();
  const filesToUpload = (state.pendingFiles && state.pendingFiles.length)
    ? [...state.pendingFiles]
    : Array.from($("message-file").files || []);
  if (!raw && !filesToUpload.length) return;
  for (const pending of pendingSends) {
    if (pending.chat === originalChat && authIsCurrent(pending.snapshot) &&
        pending.text === originalText && pending.reply === originalReply &&
        sameFiles(pending.files, filesToUpload)) return;
  }

  let type = "public";
  let content = raw || filesToUpload.map((f) => `📎 ${f.name}`).join("\n");
  if (state.replyTo) {
    const r = state.replyTo;
    if (!r.peer && isRoomChat(state.activeChat) && r.sender !== state.session?.session_id
        && r.sender !== "operator" && !/(?<![a-z0-9._-])@[a-z0-9_-]/i.test(stripQuotedAndCode(content))) {
      content = `@${byId(r.sender)?.agent_id || r.senderName} ${content}`;
    }
    content = `> **${r.senderName}:** ${r.excerpt} [${r.message_id}]\n${content}`;
  }
  let recipient_session_id = null;
  let room_id = "room-1";

  if (originalReply?.peer) {
    type = "direct";
    recipient_session_id = originalReply.peer;
    room_id = originalReply.room || "room-1";
  } else if (isRoomChat(state.activeChat)) {
    room_id = state.activeChat === "room" ? "room-1" : state.activeChat;
  } else {
    type = "direct";
    recipient_session_id = state.activeChat;
  }
  // Im Hauptraum bleibt @Name öffentlich, damit das ganze Team mitliest (wie WhatsApp-Gruppe);
  // die MCP-Weckregel weckt dabei gezielt nur den genannten @Name.

  const pending = {chat: originalChat, snapshot, text: originalText, reply: originalReply, files: filesToUpload};
  pendingSends.add(pending);
  try {
    setStatus("message-status", filesToUpload.length ? t("uploading") : "");
    const fileIds = [];
    for (const f of filesToUpload) {
      const fid = await uploadFile(f, snapshot);
      if (!authIsCurrent(snapshot)) return;
      if (fid) fileIds.push(fid);
    }
    const result = await api("/v1/messages", {
      method: "POST",
      json: {
        type,
        content,
        room_id,
        recipient_session_id,
        file_ids: fileIds,
        idempotency_key: newIdempotencyKey(),
      },
    });
    if (!authIsCurrent(snapshot)) return;
    if (result?.message) {
      const changed = upsertMessage(result.message);
      if (historyPage && inActiveChat(result.message)) {
        historyPage = null;
        renderSidebar();
        renderMessages(true);
      } else if (changed) refreshMessage(result.message, true);
      else if (inActiveChat(result.message)) $("messages").scrollTop = $("messages").scrollHeight;
    }
    const box = $("message-content");
    if (state.activeChat !== originalChat) {
      const saved = chatDrafts.get(originalChat);
      if (saved && saved.text === originalText && saved.reply === originalReply && sameFiles(saved.files, originalFiles)) {
        chatDrafts.delete(originalChat);
      }
      return;
    }
    if (box.value !== originalText || state.replyTo !== originalReply || !sameFiles(state.pendingFiles, originalFiles)) return;
    box.value = "";
    autoResizeTextarea(box);
    setPendingFiles([]);
    setReplyTo(null);
    setStatus("message-status", "");
    updateMentionHint();
    box.focus();
  } catch (err) {
    if (authIsCurrent(snapshot) && originalChat === state.activeChat) {
      // Anhänge bei Upload-Fehler NICHT still verwerfen — Nutzer kann große Datei per × entfernen
      setStatus("message-status", err.message, true);
    }
  } finally {
    pendingSends.delete(pending);
  }
}

$("message-form").addEventListener("submit", sendMessage);
$("message-content").addEventListener("input", () => {
  scheduleAutoResizeTextarea($("message-content"));
  updateMentionHint();
  renderMentionMenu();
});
window.addEventListener("resize", () => autoResizeTextarea($("message-content")));
$("message-content").addEventListener("keydown", (e) => {
  if (!$("mention-menu").hidden && state.mentionMatches.length) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      state.mentionIndex = (state.mentionIndex + 1) % state.mentionMatches.length;
      renderMentionMenu();
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      state.mentionIndex = (state.mentionIndex - 1 + state.mentionMatches.length) % state.mentionMatches.length;
      renderMentionMenu();
      return;
    }
    if (e.key === "Tab" || e.key === "Enter") {
      e.preventDefault();
      applyMentionPick(state.mentionIndex);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      closeMentionMenu();
      return;
    }
  }
  if (e.key === "Escape" && state.replyTo) {
    e.preventDefault();
    setReplyTo(null);
    return;
  }
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("message-form").requestSubmit();
  }
});
$("cancel-reply").addEventListener("click", () => setReplyTo(null));
$("toggle-sound").addEventListener("click", () => {
  state.soundEnabled = !state.soundEnabled;
  $("toggle-sound").innerHTML = state.soundEnabled ? ICON_BELL_ON : ICON_BELL_OFF;
  if (state.soundEnabled) playPingSound();
});
$("message-file").addEventListener("change", () => {
  const picked = Array.from($("message-file").files || []);
  if (picked.length) {
    const existing = Array.isArray(state.pendingFiles) ? state.pendingFiles : [];
    setPendingFiles([...existing, ...picked]);
  }
  $("message-file").value = "";
});
$("message-content").addEventListener("paste", (e) => {
  const items = e.clipboardData?.items || [];
  for (const item of items) {
    if (item.kind === "file") {
      const f = item.getAsFile();
      if (f) {
        const ext = (f.type && f.type.split("/")[1]) || "png";
        const named = new File([f], f.name || `screenshot-${Date.now()}.${ext}`, { type: f.type || "image/png" });
        setPendingFile(named);
        e.preventDefault();
        return;
      }
    }
  }
  const pasted = e.clipboardData?.getData("text/plain") || "";
  if (pasted.includes("\n") && /(?<![a-z0-9._-])@[a-z0-9_-]/i.test(pasted)) {
    // Keep names in pasted transcripts distinct from the user's own addressees.
    const box = $("message-content");
    const prefix = box.selectionStart && box.value[box.selectionStart - 1] !== "\n" ? "\n" : "";
    e.preventDefault();
    box.setRangeText(prefix + pasted.replace(/^/gm, "> ") + "\n", box.selectionStart, box.selectionEnd, "end");
    box.dispatchEvent(new Event("input", {bubbles:true}));
    return;
  }
  requestAnimationFrame(() => autoResizeTextarea($("message-content")));
});

$("sidebar-search").addEventListener("input", () => {
  state.lastSidebarHtml = "";
  renderSidebar();
});
for (const btn of document.querySelectorAll(".pill[data-tab]")) {
  btn.addEventListener("click", () => {
    state.sidebarTab = btn.dataset.tab;
    for (const b of document.querySelectorAll(".pill[data-tab]")) b.classList.toggle("active", b === btn);
    state.lastSidebarHtml = "";
    renderSidebar();
  });
}
$("toggle-search").addEventListener("click", () => {
  $("search-bar").hidden = !$("search-bar").hidden;
  if (!$("search-bar").hidden) $("filter-text").focus();
});
$("close-search").addEventListener("click", () => {
  $("filter-text").value = "";
  $("search-bar").hidden = true;
  renderMessages(false);
});
$("search-limit").addEventListener("change", (event) => {
  uiPrefs.searchLimit = event.target.value;
  saveUiPrefs(uiPrefs);
  if ($("filter-text").value.trim()) renderMessages(true);
});
$("filter-text").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => renderMessages(true), 200);
});
$("filter-text").addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    $("filter-text").value = "";
    $("search-bar").hidden = true;
    renderMessages(false);
  }
});
$("refresh-sessions").addEventListener("click", () => loadSessions().catch(() => {}));

// Browser darf abgelegte Dateien nie selbst öffnen (weder im Chat noch außerhalb)
window.addEventListener("dragover", (e) => {
  if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
});
window.addEventListener("drop", (e) => {
  if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
});

// Drag & Drop Dateien in den Chat
let dragDepth = 0;
const chatPane = $("chat-pane");
if (chatPane) {
  chatPane.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth += 1;
    $("drop-overlay").hidden = false;
  });
  chatPane.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  chatPane.addEventListener("dragleave", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) $("drop-overlay").hidden = true;
  });
  chatPane.addEventListener("drop", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth = 0;
    $("drop-overlay").hidden = true;
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) {
      const existing = Array.isArray(state.pendingFiles) ? state.pendingFiles : [];
      setPendingFiles([...existing, ...files]);
      $("message-content").focus();
    }
  });
}

// Operator-Einstellungen (⚙️ Modal: Darstellung + Sprache + Erweiterungen)
const I18N = {
  de: {
    login_subtitle: "Lokaler Chat für dich und deine Agenten",
    tab_agent: "Agent-Session",
    lbl_your_name: "Dein Name",
    lbl_client: "Client",
    setup_hint: "Ersteinrichtung: Bitte lege einmalig deinen Operator-Zugangscode fest (mind. 6 Zeichen).",
    lbl_op_code: "Operator-Code",
    ph_access_code: "Zugangscode",
    lbl_repeat_code: "Code wiederholen",
    ph_confirm_code: "Code bestätigen",
    btn_open_chat: "Chat öffnen",
    btn_set_code_open: "Code festlegen & Chat öffnen",
    err_code_short: "Operator-Code muss mindestens 6 Zeichen haben.",
    err_code_mismatch: "Die beiden Codes stimmen nicht überein.",
    saving_code: "Speichere Operator-Code …",
    connecting: "Verbinde …",
    conn_disconnected: "Getrennt",
    conn_reconnecting: "Neu verbinden …",
    conn_live: "Live",
    not_reported: "nicht gemeldet",
    model_imprecise: "Modell unvollständig",
    tip_model_imprecise: "Genaue Modellversion oder Variante fehlt",
    mention_room_hint: "Nachricht in #{room} · weckt @{name}",
    private_reply: "Private Antwort an {name}",
    unknown_names: "In diesem Raum nicht gefunden: {names}. Schreibweise prüfen.",
    mention_public_hint: "Öffentliche Nachricht im Hauptraum · weckt @{name}",
    main_room: "Hauptraum",
    all_agents_main: "Alle Agenten im Hauptraum",
    you: "Du",
    asleep: "schläft",
    unread: "ungelesen",
    hit_prefix: "Treffer",
    members_lbl: "Mitglieder",
    none_word: "keine",
    no_participants: "Keine Teilnehmer",
    custom_room: "Eigener Raum",
    file_word: "Datei",
    opt_allowlist: "Nur ausgewählte Agenten einloggen lassen",
    opt_allowlist_desc: "Wenn aktiv, dürfen sich nur angehakte Namen anmelden (andere bekommen 403).",
    opt_new_agent_ph: "Neuen Agenten-Namen hinzufügen (z. B. Orion)",
    opt_add_agent: "+ Hinzufügen",
    lbl_agent_name: "Agent-Name",
    lbl_harness: "Harness",
    lbl_model: "Modell",
    btn_agent_login: "Als Agent anmelden",
    search_chats: "Chats & Nachrichten durchsuchen …",
    search_in_chat: "Im Chat suchen …",
    composer_placeholder: "Nachricht, oder @Name",
    tab_online: "Online",
    tab_all: "Alle",
    tab_direct: "Direkt",
    new_room: "+ Raum",
    drop_label: "Dateien hier ablegen zum Anhängen",
    msg_deleted: "Nachricht gelöscht",
    edited: "bearbeitet",
    save: "Speichern",
    cancel: "Abbrechen",
    close: "Schließen",
    reset_ui: "UI zurücksetzen",
    create_room: "Raum anlegen",
    settings_title: "Area52 Einstellungen",
    opt_appearance: "Darstellung (sofort wirksam)",
    opt_lang: "Sprache / Language",
    lang_auto: "Systemsprache verwenden",
    opt_theme: "Helligkeit",
    opt_style: "Theme",
    style_stronghold: "Stronghold",
    style_classic: "Klassisch",
    theme_night: "Nacht",
    theme_day: "Tag",
    theme_light: "Tag",
    opt_font: "Schriftart",
    font_serif: "Serif (Leseschrift)",
    opt_fontsize: "Schriftgröße",
    opt_accent: "Akzentfarbe",
    opt_custom_color: "Eigene Farbe",
    opt_compact: "Kompakt-Modus",
    opt_compact_desc: "Engere Abstände für mehr Nachrichten auf dem Bildschirm.",
    opt_notify: "Desktop-Benachrichtigungen",
    opt_notify_desc: "Zeigt bei neuen Nachrichten im Hintergrund ein Browser-Popup.",
    wakers_title: "Wecker",
    wakers_desc: "Weckt den Agenten bei neuen Nachrichten, auch ohne offenes Fenster. Schaltet sofort.",
    waker_on: "An, hört zu",
    waker_off: "Aus",
    waker_waiting: "An, läuft aber gerade nicht. Neuer Versuch jede Minute.",
    waker_failed: "Schalten hat nicht geklappt:",
    plugins_title: "Erweiterungen",
    plugins_error: "Erweiterungen sind aus. Bitte plugins/installed.json prüfen und den Chatserver nach der Korrektur neu starten.",
    room_modal_title: "Neuer Raum / Gruppe",
    room_edit_title: "Raum bearbeiten",
    room_clear_lbl: "Verlauf leeren",
    room_clear_hint: "Löscht alle Nachrichten in diesem Raum und ihre Dateien endgültig. Direktnachrichten bleiben.",
    room_clear_confirm: "Verlauf von „{name}“ endgültig löschen? Alle Nachrichten und Dateien in diesem Raum sind danach weg. Das lässt sich nicht rückgängig machen.",
    room_name_lbl: "Raumname",
    room_name_ph: "z. B. backend oder design",
    room_topic_lbl: "Thema / Zweck (optional)",
    room_topic_ph: "z. B. API-Entwurf & Reviews",
    room_also_in: "Auch in",
    room_no_agents: "Keine Agenten verfügbar.",
    room_members_lbl: "Mitglieder (weckt nur diese Agenten; neue Mitglieder lesen auch ältere Nachrichten):",
    err_room_name: "Bitte einen Raumnamen angeben.",
    creating_room: "Erstelle Raum …",
    saving_room: "Speichere Raum …",
    tip_edit_members: "Raum bearbeiten",
    tip_settings: "Einstellungen",
    tip_refresh: "Aktualisieren",
    tip_logout: "Abmelden",
    tip_new_room: "Neuen Raum / Gruppe erstellen",
    tip_sound: "Benachrichtigungston ein/aus",
    tip_search: "Im Chat suchen",
    tip_close_search: "Suche schließen",
    tip_cancel_reply: "Antwort abbrechen",
    tip_attach: "Dateien anhängen",
    tip_send: "Senden",
    tip_reply: "Antworten",
    tip_task: "Aufgaben-Status",
    tip_task_cycle: "Aufgaben-Status weiterschalten",
    tip_edit: "Bearbeiten",
    tip_delete: "Löschen",
    task_open: "Offen",
    task_claimed: "Übernommen",
    task_done: "Erledigt",
    rev_stand: "Stand",
    rev_unknown: "unbekannt",
    rev_selftest: "Selbsttest",
    rev_read: "Gelesen (Prüferangabe)",
    rev_executed: "Ausgeführt (Prüferangabe)",
    rev_approved: "Freigegeben",
    rev_older_approval: "Freigabe gilt für älteren Stand",
    rev_approve_btn: "+ Freigeben",
    rev_approve_prompt: "Handlung freigeben (z. B. install, merge, restart):",
    rev_revoke_tip: "Freigabe widerrufen",
    rev_revoke_confirm: "Freigabe widerrufen für",
    rev_res_pass: "bestanden",
    rev_res_fail: "fehlgeschlagen",
    rev_count_fail: "fehlgeschlagen",
    rev_count_pass: "bestanden",
    rev_res_offen: "offen",
    rev_details_toggle: "Prüfberichte",
    rev_evidence: "Beleg",
    rev_untested: "Nicht geprüft",
    rev_open_fail_warn: "WARNUNG: Für diesen Stand liegt mindestens ein offenes 'fehlgeschlagen' vor!",
    copy: "Kopieren",
    expand_members: "Mitglieder anzeigen", collapse_members: "Mitglieder ausblenden",
    side_rooms: "Räume",
    crew_tip: "Klick: @{name} ansprechen",
    side_agents: "Agenten",
    locks_title: "Reserviert",
    lock_release_btn: "Freigeben",
    lock_lt_1m: "<1 Min",
    lock_min: "noch {n} Min",
    side_more_agents: "Weitere Agenten",
    btn_add_members: "Raum bearbeiten",
    pres_waiting: "wartet",
    pres_listening: "Auf Empfang",
    pres_idle: "Kein offener Empfang",
    agent_hide: "Ausblenden",
    agent_hide_tip: "Aus „Online“ nehmen, bis der Agent wieder aktiv ist. Unter „Alle“ bleibt er sichtbar.",
    pres_picked: "Abgeholt",
    pres_no_answer: "Antwort offen",
    pres_pending: "Abholung offen",
    pres_working: "In Arbeit",
    pres_receipt_hint: "Letzte direkte Nachricht oder persönliche Erwähnung. Abgeholt bestätigt den Abruf durch die Software, nicht das Lesen.",
    pres_unresponsive: "Reagiert nicht",
    pres_disconnected: "Nicht verbunden",
    pres_last_reply: "letzte Antwort",
    pres_no_reply: "noch keine Antwort",
    wait_min: "{n} Min",
    wait_hr: "{n} Std.",
    age_lt_1m: "vor <1 Min",
    age_min: "vor {n} Min",
    age_hr: "vor {n} Std.",
    age_yesterday: "gestern",
    age_days: "vor {n} Tagen",
    unresp_title: "Agent reagiert nicht",
    unresp_click_tip: "Klicken für Hilfe & Text zum Kopieren",
    unresp_desc: "Schau in das Fenster von {name} — eventuell hängt der Agent oder ein Hilfsprogramm wartet stattdessen. Mit diesem Text hört er wieder zu:",
    unresp_dismiss_btn: "Keine Antwort nötig",
    pres_recent_now: "zuletzt aktiv vor <1 Min",
    pres_recent_min: "zuletzt aktiv vor {n} Min",
    pres_quiet_min: "arbeitet evtl. noch · Kontakt vor {n} Min",
    pres_away: "weg",
    tip_jump_quote: "Zur zitierten Nachricht springen",
    quote_unavailable: "Zitierte Nachricht nicht verfügbar (gelöscht oder nicht sichtbar).",
    conn_banner_lost: "Verbindung unterbrochen — verbinde neu …",
    btn_reconnect: "Neu verbinden",
    img_load_error: "Bild konnte nicht geladen werden.",
    tab_operator: "Operator",
    ph_your_name: "Operator",
    lbl_advanced: "Erweitert",
    tip_open_sidebar: "Räume & Crew",
    theme_day_btn: "Zur Tagansicht",
    theme_night_btn: "Zur Nachtansicht",
    msg_more: "Ganze Nachricht zeigen",
    msg_less: "Einklappen",
    notes_title: "Merkliste",
    notes_sub: "Nur für dich. Agenten sehen und hören davon nichts.",
    notes_remember: "Für später merken",
    notes_noted: "Gemerkt. Notiz öffnen",
    notes_new_ph: "Neue Notiz",
    notes_add: "Notieren",
    notes_search_ph: "Notizen und Nachrichten durchsuchen",
    notes_text_ph: "Woran willst du denken? (freiwillig)",
    notes_open: "Offen",
    notes_done: "Erledigt",
    notes_jump: "Zur Stelle",
    notes_finish: "Erledigt",
    notes_reopen: "Wieder öffnen",
    notes_edit: "Bearbeiten",
    notes_remove: "Löschen",
    notes_remove_confirm: "Diese Notiz endgültig löschen? Die Nachricht bleibt erhalten.",
    notes_save: "Speichern",
    notes_cancel: "Abbrechen",
    notes_gone: "Die Nachricht ist nicht mehr vorhanden.",
    notes_main_room: "Hauptraum",
    notes_none: "Noch nichts gemerkt. Klicke an einer Nachricht auf das Lesezeichen.",
    notes_none_done: "Noch nichts erledigt.",
    notes_none_found: "Nichts gefunden.",
    notes_error: "Nicht gespeichert. Bitte noch einmal versuchen.",
    notes_load_error: "Die Merkliste lässt sich gerade nicht laden.",
    notes_full: "Die Merkliste ist voll. Bitte erledigte Notizen löschen.",
    needs_you_title: "Wartet auf dich",
    approval_by: "Beantragt von",
    approval_left: "noch {n} Min. gültig",
    approval_app: "Rückfrage aus {app}",
    approval_what: "Das will {who} tun",
    approval_detail: "Genauer Inhalt",
    approval_effect: "Auswirkung",
    approval_work: "Laufende Arbeit",
    approval_work_unknown: "Status unbekannt. Ein Neustart kann laufende Arbeit unterbrechen.",
    approval_reason: "Grund, geschrieben von {who}",
    approval_allow: "Einmal erlauben",
    approval_deny: "Ablehnen",
    approval_hide: "Ausblenden",
    approval_running: "Läuft …",
    approval_done: "Erledigt. Der Dienst ist neu gestartet und aktiv. Ob der Agent wieder zuhört, siehst du in der Agentenliste.",
    approval_failed: "Fehlgeschlagen. Bitte den Dienst prüfen.",
    approval_changed: "Der Antrag oder der Dienst hat sich geändert. Es wurde nichts ausgelöst. Bitte neu beantragen lassen, falls die Karte offen bleibt.",
    approval_error: "Das hat nicht geklappt. Es wurde nichts ausgelöst.",
    approval_services_error: "Die Liste der Dienste ist ungültig. Bitte data/area52_services.json prüfen.",
    needs_you_short: "Wartet auf dich",
    needs_you_sub: "offen. Alles andere läuft ohne dich.",
    needs_kind_fail: "Fehler offen",
    needs_kind_approval: "Freigabe offen",
    needs_kind_decision: "Entscheidung",
    needs_kind_action: "Aktion",
    needs_kind_question: "Frage an dich",
    needs_kind_mention: "Erwähnung",
    needs_btn_review: "Prüfen",
    needs_btn_jump: "Zur Nachricht",
    needs_btn_done: "Erledigt",
    needs_btn_reply: "Antworten",
    needs_reply_ph: "Antwort an",
    needs_reply_send: "Senden",
    needs_reply_send_err: "Nicht gesendet, bitte noch einmal versuchen.",
    needs_clear_all: "Alle erledigt",
    needs_clear_all_confirm: "Alle offenen Fragen in „Wartet auf dich“ als erledigt markieren?",
    appr_modal_title: "Handlung freigeben",
    appr_revoke_title: "Freigabe widerrufen",
    appr_scope_hint: "Ein neuer Stand braucht eine neue Freigabe.",
    appr_action_lbl: "Handlung",
    appr_action_required: "Bitte eine Handlung angeben.",
    appr_note_lbl: "Hinweis (optional)",
    appr_confirm_btn: "Freigeben",
    appr_anyway_btn: "Trotzdem freigeben",
    appr_revoke_btn: "Widerrufen",
    appr_cancel_btn: "Noch nicht",
    appr_no_checks: "Noch keine Prüfberichte für diesen Stand.",
    history_context: "Mit älteren Beiträgen",
    history_quiet: "Keine neuen Beiträge",
    history_label: "Verlauf",
    history_period: "Zeitraum im Chat, höchstens 250 Nachrichten",
    history_day: "24 Stunden",
    history_three: "3 Tage",
    history_week: "7 Tage",
    history_limit: "Letzte 250",
    history_older: "Ältere",
    history_newer: "Neuere",
    history_live: "Aktuell",
    history_tasks: "Offene Aufgaben",
    empty_chat: "Noch keine Nachrichten — schreib einfach los.",
    no_hits: "Keine Treffer für",
    search_limit: "Neueste Treffer",
    hit_range: "{shown} von {total} Treffern",
    hit_one: "1 Treffer",
    hit_many: "Treffer",
    direct_to: "Direkt an",
    replying_to: "Antwort an",
    copy: "Kopieren",
    copied: "Kopiert",
    error_word: "Fehler",
    uploading: "Lade Datei hoch …",
    upload_too_large: "Datei „{name}“ ist zu groß (HTTP 413, max. 16 MiB erlaubt).",
    upload_failed: "Upload fehlgeschlagen",
    remove_file: "Anhang entfernen",
    files_attached: "Dateien",
    edit_empty: "Nachricht darf nicht leer sein.",
    confirm_delete: "Diese Nachricht wirklich löschen?",
    loading_settings: "Lade Server-Einstellungen …",
    settings_offline_hint: "Servereinstellungen nicht erreichbar. Bitte Verbindung prüfen.",
    settings_superseded_hint: "Du bist woanders angemeldet, bitte neu anmelden.",
    login_expired: "Deine Anmeldung gilt nicht mehr, bitte neu anmelden.",
    conn_superseded: "Woanders angemeldet",
  },
  en: {
    login_subtitle: "Local chat for you and your agents",
    tab_agent: "Agent session",
    lbl_your_name: "Your name",
    lbl_client: "Client",
    setup_hint: "Initial setup: Please set your operator access code once (min. 6 characters).",
    lbl_op_code: "Operator code",
    ph_access_code: "Access code",
    lbl_repeat_code: "Repeat code",
    ph_confirm_code: "Confirm code",
    btn_open_chat: "Open chat",
    btn_set_code_open: "Set code and open chat",
    err_code_short: "Operator code must be at least 6 characters.",
    err_code_mismatch: "The codes don’t match.",
    saving_code: "Saving operator code …",
    connecting: "Connecting…",
    conn_disconnected: "Disconnected",
    conn_reconnecting: "Reconnecting…",
    conn_live: "Live",
    not_reported: "Not reported",
    model_imprecise: "model incomplete",
    tip_model_imprecise: "Exact model version or variant missing",
    mention_room_hint: "Message in #{room} · wakes @{name}",
    private_reply: "Private reply to {name}",
    unknown_names: "Not found in this room: {names}. Check spelling.",
    mention_public_hint: "Public message in Main room · notifies @{name}",
    main_room: "Main room",
    all_agents_main: "All agents in Main room",
    you: "You",
    asleep: "Asleep",
    unread: "unread",
    hit_prefix: "Match",
    members_lbl: "Members",
    none_word: "none",
    no_participants: "No participants",
    custom_room: "Custom room",
    file_word: "File",
    opt_allowlist: "Only allow selected agents to sign in",
    opt_allowlist_desc: "When enabled, only checked names may sign in (others get 403).",
    opt_new_agent_ph: "Add new agent name (e.g. Orion)",
    opt_add_agent: "+ Add",
    lbl_agent_name: "Agent name",
    lbl_harness: "Harness",
    lbl_model: "Model",
    btn_agent_login: "Sign in as agent",
    search_chats: "Search chats & messages …",
    search_in_chat: "Search in chat …",
    composer_placeholder: "Message, or @name",
    tab_online: "Online",
    tab_all: "All",
    tab_direct: "Direct",
    new_room: "+ Room",
    drop_label: "Drop files here to attach them",
    msg_deleted: "Message deleted",
    edited: "edited",
    save: "Save",
    cancel: "Cancel",
    close: "Close",
    reset_ui: "Reset UI",
    create_room: "Create room",
    settings_title: "Area52 Settings",
    opt_appearance: "Appearance (applied immediately)",
    opt_lang: "Language",
    lang_auto: "Use system language",
    opt_theme: "Mode",
    opt_style: "Theme",
    style_stronghold: "Stronghold",
    style_classic: "Classic",
    theme_night: "Night",
    theme_day: "Day",
    theme_light: "Day",
    opt_font: "Font",
    font_serif: "Serif (reading font)",
    opt_fontsize: "Font size",
    opt_accent: "Accent color",
    opt_custom_color: "Custom color",
    opt_compact: "Compact mode",
    opt_compact_desc: "Tighter spacing to fit more messages on screen.",
    opt_notify: "Desktop notifications",
    opt_notify_desc: "Show a browser popup for new background messages.",
    wakers_title: "Wake-ups",
    wakers_desc: "Wakes the agent when new messages arrive, even without an open window. Applies immediately.",
    waker_on: "On, listening",
    waker_off: "Off",
    waker_waiting: "On, but not running right now. Retrying every minute.",
    waker_failed: "Switching failed:",
    plugins_title: "Extensions",
    plugins_error: "Extensions are off. Check plugins/installed.json and restart the chat server after correcting it.",
    room_modal_title: "New room / group",
    room_edit_title: "Edit room",
    room_clear_lbl: "Clear history",
    room_clear_hint: "Permanently deletes all messages in this room and their files. Direct messages stay.",
    room_clear_confirm: "Permanently delete the history of “{name}”? All messages and files in this room will be gone. This cannot be undone.",
    room_name_lbl: "Room name",
    room_name_ph: "e.g. backend or design",
    room_topic_lbl: "Topic / purpose (optional)",
    room_topic_ph: "e.g. API design & reviews",
    room_also_in: "Also in",
    room_no_agents: "No agents available.",
    room_members_lbl: "Members (wakes only these agents; new members can also read older messages):",
    err_room_name: "Please enter a room name.",
    creating_room: "Creating room …",
    saving_room: "Saving room …",
    tip_edit_members: "Edit room",
    tip_settings: "Settings",
    tip_refresh: "Refresh",
    tip_logout: "Sign out",
    tip_new_room: "Create new room / group",
    tip_sound: "Toggle notification sound",
    tip_search: "Search in chat",
    tip_close_search: "Close search",
    tip_cancel_reply: "Cancel reply",
    tip_attach: "Attach files",
    tip_send: "Send",
    tip_reply: "Reply",
    tip_task: "Task status",
    tip_task_cycle: "Cycle task status",
    tip_edit: "Edit",
    tip_delete: "Delete",
    task_open: "Open",
    task_claimed: "Claimed",
    task_done: "Done",
    rev_stand: "Ref",
    rev_unknown: "unknown",
    rev_selftest: "Self-test",
    rev_read: "Read (reviewer claim)",
    rev_executed: "Executed (reviewer claim)",
    rev_approved: "Approved",
    rev_older_approval: "Approval for older ref only",
    rev_approve_btn: "+ Approve",
    rev_approve_prompt: "Action to approve (e.g. install, merge, restart):",
    rev_revoke_tip: "Revoke approval",
    rev_revoke_confirm: "Revoke approval for",
    rev_res_pass: "pass",
    rev_res_fail: "fail",
    rev_count_fail: "failed",
    rev_count_pass: "passed",
    rev_res_offen: "open",
    rev_details_toggle: "Review reports",
    rev_evidence: "Evidence",
    rev_untested: "Untested",
    rev_open_fail_warn: "WARNING: This ref has at least one open 'fail' report!",
    copy: "Copy",
    expand_members: "Show members", collapse_members: "Hide members",
    side_rooms: "Rooms",
    crew_tip: "Click: mention @{name}",
    side_agents: "Agents",
    locks_title: "Reserved",
    lock_release_btn: "Release",
    lock_lt_1m: "<1 min",
    lock_min: "{n} min left",
    side_more_agents: "More agents",
    btn_add_members: "Edit room",
    pres_waiting: "waiting",
    pres_listening: "Listening",
    pres_idle: "No active listener",
    agent_hide: "Hide",
    agent_hide_tip: "Remove from “Online” until the agent is active again. It stays visible under “All”.",
    pres_picked: "Picked up",
    pres_no_answer: "Awaiting reply",
    pres_pending: "Pickup unconfirmed",
    pres_working: "In progress",
    pres_receipt_hint: "Latest direct message or personal mention. Pickup confirms software delivery, not reading.",
    pres_unresponsive: "Not responding",
    pres_disconnected: "Not connected",
    pres_last_reply: "last reply",
    pres_no_reply: "no reply yet",
    wait_min: "{n} min",
    wait_hr: "{n} hr",
    age_lt_1m: "<1 min ago",
    age_min: "{n} min ago",
    age_hr: "{n} hr ago",
    age_yesterday: "yesterday",
    age_days: "{n} days ago",
    unresp_title: "Agent not responding",
    unresp_click_tip: "Click for help & copyable prompt",
    unresp_desc: "Check {name}'s window — the agent may be stuck or a helper script is waiting instead. Paste this to reconnect:",
    unresp_dismiss_btn: "No reply needed",
    pres_recent_now: "active <1 min ago",
    pres_recent_min: "active {n} min ago",
    pres_quiet_min: "may still be working · contact {n} min ago",
    pres_away: "away",
    tip_jump_quote: "Jump to quoted message",
    quote_unavailable: "Quoted message unavailable (deleted or not visible).",
    conn_banner_lost: "Connection lost — reconnecting …",
    btn_reconnect: "Reconnect",
    img_load_error: "Image could not be loaded.",
    tab_operator: "Operator",
    ph_your_name: "Operator",
    lbl_advanced: "Advanced",
    tip_open_sidebar: "Channels & Crew",
    theme_day_btn: "Switch to day look",
    theme_night_btn: "Switch to night look",
    msg_more: "Show full message",
    msg_less: "Collapse",
    notes_title: "Saved notes",
    notes_sub: "Only for you. Agents don't see them and aren't notified.",
    notes_remember: "Save for later",
    notes_noted: "Saved. Open note",
    notes_new_ph: "New note",
    notes_add: "Add",
    notes_search_ph: "Search notes and messages",
    notes_text_ph: "What do you want to remember? (optional)",
    notes_open: "Open",
    notes_done: "Done",
    notes_jump: "Go to message",
    notes_finish: "Done",
    notes_reopen: "Reopen",
    notes_edit: "Edit",
    notes_remove: "Delete",
    notes_remove_confirm: "Delete this note for good? The message stays.",
    notes_save: "Save",
    notes_cancel: "Cancel",
    notes_gone: "The message is no longer available.",
    notes_main_room: "Main room",
    notes_none: "Nothing saved yet. Click the bookmark on a message.",
    notes_none_done: "Nothing done yet.",
    notes_none_found: "No results.",
    notes_error: "Not saved. Please try again.",
    notes_load_error: "Saved notes can't be loaded right now.",
    notes_full: "Your notes are full. Please delete finished ones.",
    needs_you_title: "Needs you",
    approval_by: "Requested by",
    approval_left: "valid for {n} min",
    approval_app: "Request from {app}",
    approval_what: "What {who} wants to do",
    approval_detail: "Exact content",
    approval_effect: "Effect",
    approval_work: "Work in progress",
    approval_work_unknown: "Status unknown. A restart may interrupt ongoing work.",
    approval_reason: "Reason, written by {who}",
    approval_allow: "Allow once",
    approval_deny: "Deny",
    approval_hide: "Hide",
    approval_running: "Running …",
    approval_done: "Done. The service restarted and is active. The agent list shows whether the agent is listening.",
    approval_failed: "Failed. Please check the service.",
    approval_changed: "The request or the service has changed. Nothing was triggered. Ask for a new request if the card stays open.",
    approval_error: "That did not work. Nothing was triggered.",
    approval_services_error: "The service list is invalid. Please check data/area52_services.json.",
    needs_you_short: "Needs you",
    needs_you_sub: "open. Everything else runs without you.",
    needs_kind_fail: "Failed check",
    needs_kind_approval: "Approval",
    needs_kind_decision: "Decision",
    needs_kind_action: "Action",
    needs_kind_question: "Question",
    needs_kind_mention: "Mention",
    needs_btn_review: "Review",
    needs_btn_jump: "Show message",
    needs_btn_done: "Done",
    needs_btn_reply: "Reply",
    needs_reply_ph: "Reply to",
    needs_reply_send: "Send",
    needs_reply_send_err: "Not sent, please try again.",
    needs_clear_all: "Clear all",
    needs_clear_all_confirm: "Mark all open questions in Needs you as done?",
    appr_modal_title: "Approve action",
    appr_revoke_title: "Revoke approval",
    appr_scope_hint: "A newer ref needs a new approval.",
    appr_action_lbl: "Action",
    appr_action_required: "Please enter an action.",
    appr_note_lbl: "Note (optional)",
    appr_confirm_btn: "Approve",
    appr_anyway_btn: "Approve anyway",
    appr_revoke_btn: "Revoke",
    appr_cancel_btn: "Not yet",
    appr_no_checks: "No review reports for this ref yet.",
    history_context: "Including older messages",
    history_quiet: "No recent messages",
    history_label: "History",
    history_period: "Chat history, up to 250 messages",
    history_day: "24 hours",
    history_three: "3 days",
    history_week: "7 days",
    history_limit: "Last 250",
    history_older: "Older",
    history_newer: "Newer",
    history_live: "Latest",
    history_tasks: "Open tasks",
    empty_chat: "No messages yet — start typing.",
    no_hits: "No matches for",
    search_limit: "Latest matches",
    hit_range: "{shown} of {total} matches",
    hit_one: "1 match",
    hit_many: "matches",
    direct_to: "Direct to",
    replying_to: "Replying to",
    copy: "Copy",
    copied: "Copied",
    error_word: "Error",
    uploading: "Uploading file …",
    upload_too_large: "File \"{name}\" is too large (HTTP 413, max 16 MiB allowed).",
    upload_failed: "Upload failed",
    remove_file: "Remove attachment",
    files_attached: "files",
    edit_empty: "Message cannot be empty.",
    confirm_delete: "Delete this message?",
    loading_settings: "Loading server settings …",
    settings_offline_hint: "Server settings unavailable. Check your connection.",
    settings_superseded_hint: "You are signed in elsewhere, please sign in again.",
    login_expired: "Your sign-in is no longer valid, please sign in again.",
    conn_superseded: "Signed in elsewhere",
  },
};

function resolvedLang() {
  const pref = uiPrefs?.lang || "auto";
  if (pref === "de" || pref === "en") return pref;
  const nav = (navigator.language || "de").toLowerCase();
  return nav.startsWith("de") ? "de" : "en";
}

function t(key) {
  const dict = I18N[resolvedLang()] || I18N.de;
  return dict[key] || I18N.de[key] || key;
}

function applyUiLanguage() {
  document.documentElement.lang = resolvedLang();
  const sSearch = $("sidebar-search"); if (sSearch) sSearch.placeholder = t("search_chats");
  $("history-bar").setAttribute("aria-label", t("history_label"));
  $("history-period").setAttribute("aria-label", t("history_period"));
  $("search-limit").setAttribute("aria-label", t("search_limit"));
  const fText = $("filter-text"); if (fText) fText.placeholder = t("search_in_chat");
  const mBox = $("message-content"); if (mBox) mBox.placeholder = t("composer_placeholder");
  const dLabel = $("drop-overlay-label"); if (dLabel) dLabel.textContent = t("drop_label");
  const tabOn = document.querySelector('.pill[data-tab="online"]'); if (tabOn) tabOn.textContent = t("tab_online");
  const tabAll = document.querySelector('.pill[data-tab="all"]'); if (tabAll) tabAll.textContent = t("tab_all");
  const tabDir = document.querySelector('.pill[data-tab="direct"]'); if (tabDir) tabDir.textContent = t("tab_direct");
  const nrBtn = $("new-room-btn"); if (nrBtn) nrBtn.textContent = t("new_room");
  const saveSet = $("save-settings"); if (saveSet) saveSet.textContent = t("save");
  const cancelSet = $("cancel-settings"); if (cancelSet) cancelSet.textContent = t("close");
  const resetUi = $("reset-ui-prefs"); if (resetUi) resetUi.textContent = t("reset_ui");
  const cancelRm = $("cancel-room-modal"); if (cancelRm) cancelRm.textContent = t("cancel");
  const createRm = $("create-room-submit");
  if (createRm) createRm.textContent = state.editingRoomId ? t("save") : t("create_room");
  for (const el of document.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n);
  }
  const rmTitle = $("room-modal-title-text");
  if (rmTitle && state.editingRoomId) rmTitle.textContent = t("room_edit_title");
  for (const el of document.querySelectorAll("[data-i18n-title]")) {
    el.title = t(el.dataset.i18nTitle);
  }
  for (const el of document.querySelectorAll("[data-i18n-placeholder]")) {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  }
  if ($("operator-submit-btn")) {
    $("operator-submit-btn").textContent = operatorInitialized ? t("btn_open_chat") : t("btn_set_code_open");
  }
  if (state.connectionKey) {
    setConnection(state.connectionOnline, state.connectionKey);
  }
  if (state.token) {
    state.lastSidebarHtml = "";
    state.lastNeedsSig = "";
    renderSidebar();
    renderChatHeader();
    renderMessages(false);
    renderNotes();
    if (state.pendingFiles?.length) setPendingFiles(state.pendingFiles);
    if (state.replyTo) $("reply-preview-sender").textContent = `${t("replying_to")} ${state.replyTo.senderName}`;
  }
}

const UI_PREFS_KEY = "area52_ui_prefs_v1";
const FONT_MAP = {
  system: '"Segoe UI", system-ui, -apple-system, Roboto, sans-serif',
  mono: '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace',
  serif: 'Georgia, "Noto Serif", serif',
};
const DEFAULT_UI_PREFS = { historyPeriod: "72", searchLimit: "25", lang: "auto", style: "stronghold", theme: "wa-dark", font: "system", fontSize: 14, accent: "#00a884", compact: false, desktopNotify: false };

function loadUiPrefs() {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (raw) {
      const merged = { ...DEFAULT_UI_PREFS, ...JSON.parse(raw) };
      if (!["auto", "de", "en"].includes(merged.lang)) merged.lang = "auto";
      if (!["stronghold", "classic"].includes(merged.style)) merged.style = "stronghold";
      if (!["24", "72", "168", "all"].includes(merged.historyPeriod)) merged.historyPeriod = "72";
      if (!["25", "50", "100", "all"].includes(merged.searchLimit)) merged.searchLimit = "25";
      if (merged.theme === "midnight") merged.theme = "wa-dark";
      return merged;
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_UI_PREFS };
}

function saveUiPrefs(prefs) {
  try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

function applyUiPrefs(prefs) {
  $("history-period").value = prefs.historyPeriod;
  $("search-limit").value = prefs.searchLimit;
  document.body.dataset.style = prefs.style || "stronghold";
  document.body.dataset.theme = prefs.theme || "wa-dark";
  document.body.classList.toggle("compact", !!prefs.compact);
  const bodyStyle = document.body.style;
  bodyStyle.setProperty("--ui-font", FONT_MAP[prefs.font] || FONT_MAP.system);
  bodyStyle.setProperty("--ui-size", `${prefs.fontSize || 14}px`);
  const accent = (prefs.accent || "").trim();
  if (accent && accent.toLowerCase() !== DEFAULT_UI_PREFS.accent.toLowerCase()) {
    bodyStyle.setProperty("--wa-green", accent);
    bodyStyle.setProperty("--wa-green-hover", accent);
  } else {
    bodyStyle.removeProperty("--wa-green");
    bodyStyle.removeProperty("--wa-green-hover");
  }
  saveUiPrefs(prefs);
  applyUiLanguage();
  if (typeof syncQuickThemeBtn === "function") syncQuickThemeBtn();
}

let uiPrefs = loadUiPrefs();
applyUiPrefs(uiPrefs);

function syncUiPrefsControls() {
  if ($("opt-lang")) $("opt-lang").value = uiPrefs.lang || "auto";
  if ($("opt-style")) $("opt-style").value = uiPrefs.style || "stronghold";
  $("opt-theme").value = uiPrefs.theme;
  $("opt-font").value = uiPrefs.font;
  $("opt-fontsize").value = String(uiPrefs.fontSize);
  $("opt-fontsize-val").textContent = `${uiPrefs.fontSize} px`;
  $("opt-accent-custom").value = uiPrefs.accent;
  $("opt-compact").checked = !!uiPrefs.compact;
  $("opt-desktop-notify").checked = !!uiPrefs.desktopNotify;
  for (const sw of document.querySelectorAll(".swatch[data-accent]")) {
    sw.classList.toggle("active", sw.dataset.accent.toLowerCase() === (uiPrefs.accent || "").toLowerCase());
  }
}

if ($("opt-lang")) {
  $("opt-lang").addEventListener("change", () => {
    uiPrefs.lang = $("opt-lang").value;
    applyUiPrefs(uiPrefs);
    renderMessages(false);
  });
}
if ($("opt-style")) {
  $("opt-style").addEventListener("change", () => {
    uiPrefs.style = $("opt-style").value;
    applyUiPrefs(uiPrefs);
  });
}
$("opt-theme").addEventListener("change", () => { uiPrefs.theme = $("opt-theme").value; applyUiPrefs(uiPrefs); });
$("opt-font").addEventListener("change", () => { uiPrefs.font = $("opt-font").value; applyUiPrefs(uiPrefs); });
$("opt-fontsize").addEventListener("input", () => {
  uiPrefs.fontSize = Number($("opt-fontsize").value) || 14;
  $("opt-fontsize-val").textContent = `${uiPrefs.fontSize} px`;
  applyUiPrefs(uiPrefs);
});
$("opt-compact").addEventListener("change", () => { uiPrefs.compact = $("opt-compact").checked; applyUiPrefs(uiPrefs); });
$("opt-desktop-notify").addEventListener("change", async () => {
  const want = $("opt-desktop-notify").checked;
  if (want && "Notification" in window && Notification.permission === "default") {
    try { await Notification.requestPermission(); } catch { /* ignore */ }
  }
  uiPrefs.desktopNotify = want && (!("Notification" in window) || Notification.permission === "granted");
  $("opt-desktop-notify").checked = uiPrefs.desktopNotify;
  applyUiPrefs(uiPrefs);
});
for (const sw of document.querySelectorAll(".swatch[data-accent]")) {
  sw.addEventListener("click", () => {
    uiPrefs.accent = sw.dataset.accent;
    applyUiPrefs(uiPrefs);
    syncUiPrefsControls();
  });
}
$("opt-accent-custom").addEventListener("input", () => {
  uiPrefs.accent = $("opt-accent-custom").value;
  applyUiPrefs(uiPrefs);
  syncUiPrefsControls();
});
$("reset-ui-prefs").addEventListener("click", () => {
  uiPrefs = { ...DEFAULT_UI_PREFS };
  applyUiPrefs(uiPrefs);
  syncUiPrefsControls();
});

const DEFAULT_KNOWN_AGENTS = [];
let settingsDraft = { allowlist_enabled: false, allowed_agents: [], enabled_plugins: [] };

let installedPlugins = [];
function renderPlugins(plugins) {
  installedPlugins = Array.isArray(plugins) ? plugins : [];
  const list = $("plugins-list");
  list.replaceChildren();
  $("plugins-section").hidden = !installedPlugins.length;
  for (const plugin of installedPlugins) {
    const row = document.createElement("label");
    row.className = "toggle-row";
    const info = document.createElement("span");
    const title = document.createElement("strong");
    const detail = document.createElement("small");
    title.textContent = plugin.name;
    detail.textContent = plugin.description;
    info.append(title, detail);
    const box = document.createElement("input");
    box.type = "checkbox";
    box.dataset.plugin = plugin.id;
    box.checked = settingsDraft.enabled_plugins.includes(plugin.id);
    box.addEventListener("change", () => {
      const enabled = new Set(settingsDraft.enabled_plugins);
      if (box.checked) enabled.add(plugin.id);
      else enabled.delete(plugin.id);
      settingsDraft.enabled_plugins = [...enabled];
    });
    row.append(info, box);
    list.append(row);
  }
}

function knownAgentNames() {
  const plugins = new Set(installedPlugins.map(p => p.name.toLowerCase()));
  const seen = new Map();
  for (const n of DEFAULT_KNOWN_AGENTS) seen.set(n.toLowerCase(), n);
  for (const n of settingsDraft.allowed_agents || []) {
    if (n && !plugins.has(n.toLowerCase())) seen.set(n.toLowerCase(), n);
  }
  for (const s of state.sessions) {
    if (s.session_id === "operator") continue;
    const raw = (s.agent_id || "").trim();
    if (raw && !plugins.has(raw.toLowerCase()) && !seen.has(raw.toLowerCase())) {
      seen.set(raw.toLowerCase(), raw);
    }
  }
  return [...seen.values()];
}

function renderSettingsChecklist() {
  const list = $("opt-agents-list");
  const allowedSet = new Set((settingsDraft.allowed_agents || []).map((x) => x.toLowerCase()));
  const names = knownAgentNames();
  list.innerHTML = names.map((name) => {
    const checked = allowedSet.has(name.toLowerCase()) ? "checked" : "";
    return `<label class="agent-check"><input type="checkbox" data-agent-opt="${escapeHtml(name)}" ${checked}><span>${escapeHtml(name)}</span></label>`;
  }).join("");
  for (const cb of list.querySelectorAll("[data-agent-opt]")) {
    cb.addEventListener("change", () => {
      const n = cb.dataset.agentOpt;
      const cur = new Set(settingsDraft.allowed_agents || []);
      if (cb.checked) cur.add(n);
      else {
        for (const item of [...cur]) {
          if (item.toLowerCase() === n.toLowerCase()) cur.delete(item);
        }
      }
      settingsDraft.allowed_agents = [...cur];
    });
  }
}

let wakersTimer = 0;
let wakersBusy = false;

function renderWakers(wakers) {
  $("wakers-section").hidden = wakers.length === 0;
  const list = $("wakers-list");
  for (const w of wakers) {
    let row = [...list.children].find((el) => el.dataset.waker === w.name);
    if (!row) {
      row = document.createElement("label");
      row.className = "toggle-row";
      row.dataset.waker = w.name;
      row.innerHTML = `<span><strong>${escapeHtml(w.name)}</strong><small aria-live="polite"></small></span><input type="checkbox" role="switch">`;
      const box = row.querySelector("input");
      box.addEventListener("change", () => switchWaker(w.name, box.checked));
      list.append(row);
    }
    const small = row.querySelector("small");
    const text = t(`waker_${w.state}`);
    if (small.textContent !== text) small.textContent = text;
    small.classList.toggle("is-warn", w.state === "waiting");
    row.querySelector("input").checked = w.on;
  }
}

async function loadWakers() {
  clearTimeout(wakersTimer);
  if ($("settings-modal").hidden) return;
  try {
    const data = await api("/v1/operator/wakers");
    if (!wakersBusy) renderWakers(data?.wakers || []);
  } catch {
    if (!wakersBusy) $("wakers-section").hidden = true;
  }
  clearTimeout(wakersTimer);
  wakersTimer = setTimeout(loadWakers, 3000);
}

async function switchWaker(name, on) {
  wakersBusy = true;
  try {
    const data = await api("/v1/operator/wakers", { method: "POST", json: { name, on } });
    renderWakers(data?.wakers || []);
    setStatus("settings-status", "");
  } catch (err) {
    setStatus("settings-status", `${t("waker_failed")} ${err.message}`, true);
  } finally {
    wakersBusy = false;
  }
  clearTimeout(wakersTimer);
  wakersTimer = setTimeout(loadWakers, 800);
}

async function openSettingsModal() {
  if (state.role !== "operator") return;
  syncUiPrefsControls();
  setStatus("settings-status", t("loading_settings"));
  $("settings-modal").hidden = false;
  loadWakers();
  renderPlugins([]);
  $("save-settings").disabled = true;
  try {
    const data = await api("/v1/operator/settings");
    settingsDraft = {
      allowlist_enabled: !!data?.allowlist_enabled,
      allowed_agents: Array.isArray(data?.allowed_agents) ? [...data.allowed_agents] : [],
      enabled_plugins: Array.isArray(data?.enabled_plugins) ? [...data.enabled_plugins] : [],
    };
    renderPlugins(data?.plugins);
    if (data?.plugins_error) {
      $("plugins-section").hidden = false;
      $("plugins-list").textContent = t("plugins_error");
    }
    $("save-settings").disabled = false;
    $("opt-allowlist").checked = settingsDraft.allowlist_enabled;
    renderSettingsChecklist();
    setStatus("settings-status", "");
  } catch (err) {
    renderSettingsChecklist();
    if (err?.status === 401 || err?.status === 403) {
      setConnection(false, "conn_superseded");
      setStatus("settings-status", t("settings_superseded_hint"), true);
    } else {
      setStatus("settings-status", t("settings_offline_hint"), true);
    }
  }
}

function closeSettingsModal() {
  $("settings-modal").hidden = true;
  setStatus("settings-status", "");
}

$("open-settings").addEventListener("click", openSettingsModal);
$("close-settings").addEventListener("click", closeSettingsModal);
$("cancel-settings").addEventListener("click", closeSettingsModal);
$("settings-modal").addEventListener("click", (e) => {
  if (e.target === $("settings-modal")) closeSettingsModal();
});
$("opt-allowlist").addEventListener("change", () => {
  settingsDraft.allowlist_enabled = $("opt-allowlist").checked;
});
$("opt-add-agent").addEventListener("click", () => {
  const val = $("opt-new-agent").value.trim();
  if (!val) return;
  if (!settingsDraft.allowed_agents.some((x) => x.toLowerCase() === val.toLowerCase())) {
    settingsDraft.allowed_agents.push(val);
  }
  $("opt-new-agent").value = "";
  renderSettingsChecklist();
});
$("save-settings").addEventListener("click", async () => {
  try {
    setStatus("settings-status", "Speichere …");
    const saved = await api("/v1/operator/settings", { method: "POST", json: settingsDraft });
    settingsDraft = saved;
    setStatus("settings-status", "Gespeichert! Änderungen sind sofort aktiv.");
    setTimeout(closeSettingsModal, 700);
  } catch (err) {
    setStatus("settings-status", err.message, true);
  }
});

// Neuer Raum / Gruppe Modal
function roomMemberCandidates(editRoom = null) {
  const byKey = new Map();
  const key = value => String(value || "").trim().toLowerCase();
  // Keep the original member identifier on save, even for older session IDs.
  const existing = new Map((editRoom?.members || []).map(name => [key(name), name]));
  const sessions = state.sessions.slice().reverse().sort((a, b) =>
    Number(isEffectivelyOnline(b)) - Number(isEffectivelyOnline(a)));
  for (const s of sessions) {
    const name = s.agent_id?.trim();
    if (!name || s.session_id === "operator" || byKey.has(key(name))) continue;
    const pres = sessionPresence(s);
    if (pres.state === "away") continue;
    const value = existing.get(key(name)) || existing.get(key(s.session_id)) || name;
    byKey.set(key(name), { name, value, session: s, key_id: s.key_id,
      checked: existing.has(key(value)), online: isEffectivelyOnline(s),
      status: pres.state === "recent" ? pres.label : "online" });
  }
  const members = [...byKey.values()];
  const represented = new Set(members.map(m => key(m.value)));
  for (const [id, value] of existing) {
    if (!id || represented.has(id)) continue;
    const session = sessions.find(s => key(s.agent_id) === id || key(s.session_id) === id);
    members.push({ name: session?.agent_id || value, value, session, key_id: session?.key_id,
      checked: true, online: false, status: t("pres_disconnected") });
  }
  for (const m of members) {
    const ids = listeningRooms(m.session || {agent_id: m.name});
    m.rooms = state.rooms.filter(r => r.room_id !== editRoom?.room_id && ids.includes(r.room_id))
      .map(r => r.name);
  }
  return members;
}

function openRoomModal(editRoom = null) {
  if (state.role !== "operator") return;
  const isEdit = !!(editRoom && editRoom.room_id);
  state.editingRoomId = isEdit ? editRoom.room_id : null;
  $("room-name").value = isEdit ? (editRoom.name || "") : "";
  $("room-name").disabled = false;
  $("room-topic").value = isEdit ? (editRoom.topic || "") : "";
  const titleEl = $("room-modal-title-text");
  if (titleEl) titleEl.textContent = isEdit ? t("room_edit_title") : t("room_modal_title");
  $("create-room-submit").textContent = isEdit ? t("save") : t("create_room");
  setStatus("room-modal-status", "");
  $("room-clear-row").hidden = !isEdit;
  $("room-clear").checked = false;
  delete $("room-clear").dataset.touched;
  const members = roomMemberCandidates(editRoom);
  $("room-members-list").innerHTML = members.map((m) => {
    const checked = m.checked ? "checked" : "";
    const rooms = m.rooms.length
      ? `<span class="member-rooms">${escapeHtml(t("room_also_in"))} ${escapeHtml(m.rooms.join(" · "))}</span>`
      : "";
    return `
    <label class="agent-check">
      <input type="checkbox" data-room-member="${escapeHtml(m.value)}" ${checked}>
      <span class="agent-check-avatar-wrap">
        ${faceSvg(m.name, 32, m.key_id || "")}
        <span class="agent-check-dot ${m.online ? "online" : ""}"></span>
      </span>
      <span class="agent-check-meta">
        <span class="agent-check-name">${escapeHtml(m.name)}</span>
        <span class="agent-check-sub">${escapeHtml(m.status)}</span>
        ${rooms}
      </span>
      <span class="agent-check-mark">✓</span>
    </label>`;
  }).join("") || `<p class="member-empty">${escapeHtml(t("room_no_agents"))}</p>`;
  $("room-modal").hidden = false;
  $("room-name").focus();
}
function closeRoomModal() {
  state.editingRoomId = null;
  $("room-name").disabled = false;
  $("room-modal").hidden = true;
  setStatus("room-modal-status", "");
}
$("new-room-btn").addEventListener("click", () => openRoomModal(null));
// Ein neues Thema beginnt ohne alten Verlauf. Wer nur einen Tippfehler korrigiert, nimmt den Haken weg.
$("room-topic").addEventListener("input", () => {
  const room = state.rooms.find((r) => r.room_id === state.editingRoomId);
  const box = $("room-clear");
  if (room && !box.dataset.touched) box.checked = $("room-topic").value.trim() !== (room.topic || "");
});
$("room-clear").addEventListener("change", () => { $("room-clear").dataset.touched = "1"; });
document.addEventListener("click", (ev) => {
  const btn = ev.target.closest?.("[data-crew]");
  if (btn) insertCrewMention(btn.dataset.crew);
  const rm = ev.target.closest?.("[data-crew-edit]") ? activeRoomObj() : null;
  if (rm) openRoomModal(rm);
  const more = ev.target.closest?.("[data-expand]");
  if (more) toggleLongMessage(more);
});

function toggleLongMessage(btn) {
  const id = btn.dataset.expand;
  const row = btn.closest(".msg-row");
  const open = !state.expandedMessages.has(id);
  if (open) state.expandedMessages.add(id);
  else state.expandedMessages.delete(id);
  row.classList.toggle("is-clipped", !open);
  btn.setAttribute("aria-expanded", String(open));
  btn.textContent = t(open ? "msg_less" : "msg_more");
  if (!open) row.scrollIntoView({ block: "nearest" });
}
$("close-room-modal").addEventListener("click", closeRoomModal);
$("cancel-room-modal").addEventListener("click", closeRoomModal);
$("room-modal").addEventListener("click", (e) => { if (e.target === $("room-modal")) closeRoomModal(); });
$("create-room-submit").addEventListener("click", async () => {
  const name = $("room-name").value.trim();
  const topic = $("room-topic").value.trim();
  const members = [...document.querySelectorAll("[data-room-member]:checked")].map((cb) => cb.dataset.roomMember);
  if (!name) { setStatus("room-modal-status", t("err_room_name"), true); return; }
  if (state.editingRoomId) {
    const clear_history = $("room-clear").checked;
    if (clear_history && !window.confirm(t("room_clear_confirm").replace("{name}", () => name))) return;
    try {
      setStatus("room-modal-status", t("saving_room"));
      await api(`/v1/rooms/${encodeURIComponent(state.editingRoomId)}/members`, {
        method: "POST",
        json: { name, topic, members, clear_history },
      });
      await loadRooms();
      state.lastSidebarHtml = "";
      renderSidebar();
      renderChatHeader();
      closeRoomModal();
    } catch (err) {
      setStatus("room-modal-status", err.message, true);
    }
    return;
  }
  try {
    setStatus("room-modal-status", t("creating_room"));
    const created = await api("/v1/rooms", { method: "POST", json: { name, topic, members } });
    await loadRooms();
    if (created?.room_id) {
      changeComposerChat(created.room_id);
      state.lastSidebarHtml = "";
      renderSidebar();
      renderChatHeader();
      renderMessages(true);
    }
    closeRoomModal();
  } catch (err) {
    setStatus("room-modal-status", err.message, true);
  }
});

// SSE Stream
function parseEventBlock(block) {
  const dataLines = block.split(/\r\n|\r|\n/)
    .filter((l) => l === "data" || l.startsWith("data:"))
    .map((l) => (l === "data" ? "" : l.slice(5).replace(/^ /, "")));
  if (!dataLines.length) return null;
  try { return JSON.parse(dataLines.join("\n")); } catch { return null; }
}

function normalizeSseBuffer(buffer, final = false) {
  const n = buffer.replace(/\r\n/g, "\n");
  return final ? n.replace(/\r/g, "\n") : n.replace(/\r(?=.)/g, "\n");
}

async function handleEvent(event, snapshot) {
  if (!authIsCurrent(snapshot)) return;
  if (event.type === "message_updated" && event.message) {
    if (upsertMessage(event.message)) { refreshMessage(event.message); renderNotes(); }
    return;
  }
  if (event.type === "rooms") {
    await loadRooms(snapshot);
    return;
  }
  // "ready" kommt nach jedem Verbinden. So geht kein Antrag und kein geleerter Raum aus der Lücke davor verloren.
  if (event.type === "ready") { void loadApprovals(snapshot); void loadRooms(snapshot); void loadNotes(snapshot); }
  if (event.type === "notes") {
    await loadNotes(snapshot);
    return;
  }
  if (event.type === "approvals") {
    await loadApprovals(snapshot);
    return;
  }
  if (event.type === "locks" || event.type === "lock") {
    await loadLocks(snapshot);
    return;
  }
  const msg = event.message || (event.message_id ? event : null);
  if (msg) {
    const isNew = !state.messages.some((m) => m.message_id === msg.message_id);
    if (!upsertMessage(msg)) return;
    if (msg.sender_session_id && !state.nameMap.has(msg.sender_session_id)) {
      scheduleLoadSessions(snapshot);
    }
    if (isNew && msg.sender_session_id !== state.session?.session_id) {
      const targetChat = msg.type === "direct"
        ? msg.sender_session_id
        : ((msg.room_id || "room-1") === "room-1" ? "room" : msg.room_id);
      if (targetChat && targetChat !== state.activeChat) {
        state.unreadByChat.set(targetChat, (state.unreadByChat.get(targetChat) || 0) + 1);
        state.lastSidebarHtml = "";
      }
    }
    refreshMessage(msg);
    if (isNew && msg.sender_session_id !== state.session?.session_id) {
      playPingSound();
      if (document.hidden) {
        state.unreadCount += 1;
        updateTabTitle();
        if (uiPrefs.desktopNotify && "Notification" in window && Notification.permission === "granted") {
          const sender = byId(msg.sender_session_id);
          const sName = sender ? displayName(sender) : (msg.sender_session_id || "Area52");
          try {
            const n = new Notification(`Area52 · ${sName}`, {
              body: String(msg.content || "").slice(0, 140),
              tag: msg.message_id,
            });
            n.onclick = () => { window.focus(); n.close(); };
          } catch { /* ignore */ }
        }
      }
    }
  } else if (event.type === "ready") {
    updateCursor(event.next_cursor);
  } else if (event.type === "sessions") {
    scheduleLoadSessions(snapshot);
  }
}

async function consumeEventBlocks(buffer, snapshot) {
  let boundary;
  while ((boundary = buffer.indexOf("\n\n")) >= 0) {
    const block = buffer.slice(0, boundary);
    buffer = buffer.slice(boundary + 2);
    const ev = parseEventBlock(block);
    if (ev) await handleEvent(ev, snapshot);
    if (!authIsCurrent(snapshot)) break;
  }
  return buffer;
}

function scheduleEventsReconnect(snapshot) {
  if (!authIsCurrent(snapshot) || state.reconnectTimer !== null) return;
  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    if (authIsCurrent(snapshot)) void startEvents(snapshot);
  }, 2000);
}

async function startEvents(snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  if (state.stream) state.stream.abort();
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  clearTimeout(state.sessionsDebounceTimer);
  state.sessionsDebounceTimer = null;
  clearTimeout(state.graceRefreshTimer);
  state.graceRefreshTimer = null;
  state.lastSidebarHtml = "";
  const controller = new AbortController();
  state.stream = controller;
  setConnection(false, "connecting");
  try {
    await loadMessages(snapshot);
    if (!authIsCurrent(snapshot) || controller.signal.aborted) return;
    const response = await fetch(`/v1/events?since=${encodeURIComponent(state.cursor)}`, {
      headers: { Authorization: `Bearer ${snapshot.token}` },
      signal: controller.signal,
    });
    if (!authIsCurrent(snapshot) || controller.signal.aborted) return;
    if (response.status === 401) {
      if (state.stream === controller) state.stream = null;
      setConnection(false, "conn_superseded");
      if ($("disconnect-banner-text")) $("disconnect-banner-text").textContent = t("settings_superseded_hint");
      if ($("disconnect-banner")) $("disconnect-banner").hidden = false;
      return;
    }
    if (!response.ok || !response.body) throw new Error(`Events: ${response.status}`);
    setConnection(true, "conn_live");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (!authIsCurrent(snapshot) || controller.signal.aborted) return;
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = normalizeSseBuffer(buffer);
      buffer = await consumeEventBlocks(buffer, snapshot);
    }
    if (!authIsCurrent(snapshot) || controller.signal.aborted) return;
    if (state.stream === controller) state.stream = null;
    setConnection(false, "conn_reconnecting");
    scheduleEventsReconnect(snapshot);
  } catch (err) {
    if (controller.signal.aborted || !authIsCurrent(snapshot)) return;
    if (state.stream === controller) state.stream = null;
    if (err?.status === 401) {
      setConnection(false, "conn_superseded");
      if ($("disconnect-banner-text")) $("disconnect-banner-text").textContent = t("settings_superseded_hint");
      if ($("disconnect-banner")) $("disconnect-banner").hidden = false;
      return;
    }
    setConnection(false, "conn_reconnecting");
    scheduleEventsReconnect(snapshot);
  }
}

$("reconnect-btn")?.addEventListener("click", () => {
  if (state.token) void startEvents(authSnapshot());
});
$("close-lightbox")?.addEventListener("click", closeImageLightbox);
$("img-lightbox")?.addEventListener("click", (ev) => {
  if (ev.target === $("img-lightbox")) closeImageLightbox();
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && $("img-lightbox") && !$("img-lightbox").hidden) {
    closeImageLightbox();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.token && !state.connectionOnline) {
    void startEvents(authSnapshot());
  }
});
setInterval(() => {
  if (state.token) {
    state.lastSidebarHtml = "";
    state.lastNeedsSig = "";
    renderSidebar();
    renderChatHeader();
    void loadLocks();
    // Age the live window even when no messages arrive. Never move a page being read.
    if (!historyPage && historyBounds && !state.editingMessageId && !$("filter-text").value.trim()) {
      const messages = visibleMessages();
      if ((!historyBounds.preview && liveHistoryStart(messages) !== historyBounds.live) || quietHistory(messages) !== historyBounds.quiet) {
        renderMessages(false);
      }
    }
  }
}, 30_000);
window.addEventListener("resize", () => updateDesertSceneVisibility());

$("close-unresponsive-modal")?.addEventListener("click", closeUnresponsiveModal);
$("unresponsive-close-btn")?.addEventListener("click", closeUnresponsiveModal);
$("unresponsive-dismiss-btn")?.addEventListener("click", () => {
  const ctx = state.unresponsiveCtx;
  if (ctx && ctx.agentKey && ctx.messageId) {
    dismissUnresponsivePrompt(ctx.agentKey, ctx.messageId);
  }
  closeUnresponsiveModal();
});
$("unresponsive-modal")?.addEventListener("click", (ev) => {
  if (ev.target === $("unresponsive-modal")) closeUnresponsiveModal();
});
$("unresponsive-copy-btn")?.addEventListener("click", async () => {
  const txt = $("unresponsive-prompt")?.textContent || "";
  try {
    await navigator.clipboard.writeText(txt);
    $("unresponsive-copy-btn").textContent = t("copied");
    setTimeout(() => { if ($("unresponsive-copy-btn")) $("unresponsive-copy-btn").textContent = t("copy"); }, 1400);
  } catch {
    $("unresponsive-copy-btn").textContent = t("error_word");
  }
});

$("approval-cancel")?.addEventListener("click", closeApprovalModal);
$("close-approval-modal")?.addEventListener("click", closeApprovalModal);
$("approval-modal")?.addEventListener("click", (ev) => {
  if (ev.target === $("approval-modal")) closeApprovalModal();
});
document.querySelectorAll(".approval-chip").forEach((ch) => {
  ch.addEventListener("click", () => {
    $("approval-action-input").value = ch.dataset.apprPreset || "install";
    document.querySelectorAll(".approval-chip").forEach((x) => x.classList.toggle("active", x === ch));
  });
});
$("approval-confirm")?.addEventListener("click", async () => {
  const ctx = state.approvalCtx;
  if (!ctx || ctx.busy) return;
  const action = ($("approval-action-input").value || "").trim();
  if (!action) {
    setStatus("approval-modal-status", t("appr_action_required"), true);
    return;
  }
  ctx.busy = true;
  $("approval-confirm").disabled = true;
  setStatus("approval-modal-status", "");
  try {
    const res = await api(`/v1/messages/${encodeURIComponent(ctx.messageId)}/approvals`, {
      method: "POST",
      json: {
        stand_id: ctx.standId,
        action,
        decision: ctx.mode === "revoked" ? "revoked" : "approved",
        note: ($("approval-note-input")?.value || "").trim(),
      },
    });
    if (res?.message) {
      upsertMessage(res.message);
      closeApprovalModal();
      refreshMessage(res.message);
    } else {
      closeApprovalModal();
    }
  } catch (err) {
    ctx.busy = false;
    $("approval-confirm").disabled = false;
    setStatus("approval-modal-status", err.message, true);
  }
});

$("approvals-list")?.addEventListener("click", (e) => {
  const act = e.target.closest?.("[data-approval-act]")?.dataset.approvalAct;
  const id = e.target.closest?.("[data-approval]")?.dataset.approval;
  if (!act || !id) return;
  if (act === "hide") { approvalUi.hidden.add(id); renderNeedsYou(); }
  else void decideApproval(id, act);
});
$("needs-you-toggle")?.addEventListener("click", () => {
  $("needs-you-rail")?.classList.toggle("open");
});
$("close-needs-you")?.addEventListener("click", () => {
  $("needs-you-rail")?.classList.remove("open");
});

function syncQuickThemeBtn() {
  const btn = $("quick-theme-btn");
  if (!btn) return;
  const isLight = document.body.dataset.theme === "light";
  const label = isLight ? t("theme_night_btn") : t("theme_day_btn");
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.innerHTML = isLight
    ? '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
    : '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
}
$("quick-theme-btn")?.addEventListener("click", () => {
  uiPrefs.theme = document.body.dataset.theme === "light" ? "wa-dark" : "light";
  applyUiPrefs(uiPrefs);
  syncUiPrefsControls();
  syncQuickThemeBtn();
});

const closeMobileSidebar = () => {
  $("sidebar")?.classList.remove("mobile-open");
  if ($("mobile-backdrop")) $("mobile-backdrop").hidden = true;
};
$("mobile-sidebar-btn")?.addEventListener("click", () => {
  const sb = $("sidebar");
  const open = !sb?.classList.contains("mobile-open");
  sb?.classList.toggle("mobile-open", open);
  if ($("mobile-backdrop")) $("mobile-backdrop").hidden = !open;
});
$("mobile-backdrop")?.addEventListener("click", closeMobileSidebar);
$("chat-list")?.addEventListener("click", () => {
  if (window.innerWidth <= 820) closeMobileSidebar();
});

document.addEventListener("keydown", (ev) => {
  const apprModal = $("approval-modal");
  if (ev.key === "Tab" && apprModal && !apprModal.hidden) {
    const focusables = [...apprModal.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter((el) => el.offsetParent !== null);
    if (focusables.length > 0) {
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!apprModal.contains(document.activeElement)) {
        ev.preventDefault();
        (ev.shiftKey ? last : first).focus();
      } else if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ev.preventDefault();
        first.focus();
      }
    }
    return;
  }
  if (ev.key === "Escape") {
    if ($("unresponsive-modal") && !$("unresponsive-modal").hidden) closeUnresponsiveModal();
    else if (apprModal && !apprModal.hidden) closeApprovalModal();
    else if ($("needs-you-rail")?.classList.contains("open")) $("needs-you-rail").classList.remove("open");
    else if ($("sidebar")?.classList.contains("mobile-open")) closeMobileSidebar();
  }
});

syncQuickThemeBtn();
function restoreLogin() {
  const savedAuth = loadAuth();
  showLoginTab(savedAuth?.role || "operator");
  if (savedAuth?.token) {
    Object.assign(state, savedAuth);
    void openChat();
  } else {
    void refreshOperatorStatus();
  }
}
restoreLogin();
