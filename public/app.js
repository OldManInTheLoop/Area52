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
const MAIN_ROOM_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true"><path d="M22 10A14 14 0 0 0 22 28M42 10A14 14 0 0 1 42 28" stroke="#06cf9c" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M15 5A22 22 0 0 0 15 33M49 5A22 22 0 0 1 49 33" stroke="#06cf9c" stroke-width="3" stroke-linecap="round" fill="none" opacity="0.65"/><circle cx="32" cy="19" r="4.5" fill="#06cf9c"/><path d="M32 23.5L21 56M32 23.5L43 56M25.5 42H38.5M23 50H41M28.5 34H35.5" stroke="#f0f5f7" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;

const state = {
  token: null,
  role: "operator",
  session: null,
  sessions: [],
  rooms: [],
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
    const qExcerpt = (mSender ? mSender[2] : rawQuote).trim().slice(0, 120);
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

  let rendered = renderInlineMarkdown(withTables);
  rendered = highlightOutsideTags(rendered, query);
  rendered = rendered.replace(/\u0000TB(\d+)\u0000/g, (_, idx) => tables[Number(idx)] || "");
  rendered = rendered.replace(/\u0000CB(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)] || "");
  return `${quoteHtml}<div class="msg-body">${rendered}</div>`;
}

function setReplyTo(info) {
  state.replyTo = info || null;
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

function sessionPresence(session) {
  if (!session) return { state: "away", waves: 0, label: t("pres_away") };
  if (isEffectivelyOnline(session)) {
    return { state: "waiting", waves: 3, label: t("pres_waiting") };
  }
  const ts = session.last_seen_at ? Date.parse(session.last_seen_at) : NaN;
  if (!Number.isNaN(ts)) {
    const diffMs = Math.max(0, Date.now() - ts);
    if (diffMs <= 600_000) {
      const mins = Math.floor(diffMs / 60_000);
      const label = mins < 1 ? t("pres_recent_now") : t("pres_recent_min").replace("{n}", String(mins));
      return { state: "recent", waves: 1, label };
    }
  }
  return { state: "away", waves: 0, label: t("pres_away") };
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
      state.activeChat = peerSid;
      renderSidebar();
      renderChatHeader();
      needRender = true;
    }
  } else {
    const targetChat = target.room_id === "room-1" ? "room" : target.room_id;
    if (state.activeChat !== targetChat) {
      state.activeChat = targetChat;
      renderSidebar();
      renderChatHeader();
      needRender = true;
    }
  }
  if (needRender) renderMessages(false);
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

function buildAlienPaletteOrder() {
  const given = {};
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
    const groupKey = (s.key_id && s.key_id.trim()) ? `k:${s.key_id.trim()}` : `n:${(m ? m[1] : nm).toLowerCase()}`;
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
  const groupKey = (keyId && keyId.trim()) ? `k:${keyId.trim()}` : `n:${base.toLowerCase()}`;
  const h = alienHash(groupKey);
  const palette = buildAlienPaletteOrder();
  const colorIdx = (groupKey in palette) ? palette[groupKey] : (h % ALIEN_TINT.length);
  const c = ALIEN_TINT[colorIdx];
  const ant = ALIEN_ANT[suffix ? Math.min(suffix - 1, 2) : ((h >>> 12) % 2)];
  const ants = ant.map((x) => `<path d="M${(x + 32) / 2} 18L${x} 6"/><circle cx="${x}" cy="5" r="2.6"/>`).join("");
  return `<svg class="face-svg" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${escapeHtml(raw)}"><g stroke="${c}" stroke-width="3.4" fill="${c}">${ants}</g><path fill="${c}" d="${ALIEN_HEAD[(h >>> 4) % 5]}"/>${suffix ? '<path d="M25 53h14" stroke="#0b1f24" stroke-width="3.5" stroke-linecap="round"/>' : ""}<g fill="#0b1f24">${ALIEN_EYE[(h >>> 8) % 5]}</g><g fill="#fff">${ALIEN_GLINT[(h >>> 8) % 5]}</g></svg>`;
}

function youSvg(size = 38, label = "Operator") {
  return `<svg class="face-svg" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${escapeHtml(label)}"><circle cx="32" cy="32" r="28" fill="var(--call)"/><circle cx="32" cy="26" r="10" fill="#fff"/><path fill="#fff" d="M13 52Q15 39 32 39T51 52Q32 66 13 52Z"/></svg>`;
}

function sigSvg(waves, label) {
  const n = waves >= 3 ? 2 : waves >= 1 ? 1 : 0;
  return `<svg class="sig-svg ${n === 0 ? "away" : ""}" viewBox="0 0 24 24" role="img" aria-label="${escapeHtml(label)}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="4" cy="20" r="2" fill="${n ? "currentColor" : "none"}" ${n ? "" : 'opacity=".6"'}/>${n ? '<path d="M4 13a7 7 0 0 1 7 7"/>' : ""}${n > 1 ? '<path class="radio-wave" d="M4 8a12 12 0 0 1 12 12"/><path class="radio-wave rw2" d="M4 3a17 17 0 0 1 17 17"/>' : ""}</svg>`;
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

function computeNeedsYouItems() {
  if (state.role !== "operator") return [];
  const dismissed = getDismissedAsks();
  const sinceCursor = getNeedsSinceCursor();
  const opName = operatorDisplayName();
  const escOp = opName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mentionRe = new RegExp(`(?<![a-z0-9._-])@${escOp}(?![a-z0-9_-]|\\.[a-z0-9_-])`, "i");
  const items = [];
  const seenMsg = new Set();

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
    if (m.sender_session_id !== "operator" && !dismissed.has(m.message_id) && !seenMsg.has(m.message_id)) {
      if (Number(m.cursor || 0) <= sinceCursor) continue;
      const content = String(m.content || "");
      if (mentionRe.test(content)) {
        const sender = byId(m.sender_session_id);
        const senderName = sender ? displayName(sender) : String(m.sender_session_id || "");
        const rawBody = content.replace(/^> [^\n]*\n?/gm, "").trim();
        const excerptNeedle = rawBody.slice(0, 28).toLowerCase();
        // Direktnachricht: jede spätere Operator-Antwort zählt.
        // Öffentlicher Raum: nur exaktes Zitat dieser Nachricht (Antwort aus Karte oder „Erledigt“ geht über dismissed).
        const hasLaterOpReply = state.messages.slice(i + 1).some((later) => {
          if (!later || later.deleted || later.sender_session_id !== "operator") return false;
          if (m.type === "direct") return later.type === "direct" && later.recipient_session_id === m.sender_session_id;
          if (later.room_id !== m.room_id) return false;
          const lc = String(later.content || "");
          if (/^>/m.test(lc)) {
            const quoteText = lc.split("\n").filter((l) => l.startsWith(">")).join(" ").toLowerCase();
            if (quoteText.includes(m.message_id.toLowerCase())) return true;
            if (excerptNeedle.length >= 8 && quoteText.includes(excerptNeedle)) return true;
          }
          return false;
        });
        if (!hasLaterOpReply) {
          const plainText = stripMarkdownPlain(content);
          const isQuestion = plainText.includes("?");
          items.push({
            kind: "question",
            message_id: m.message_id,
            who: senderName || m.sender_session_id,
            key_id: sender?.key_id || "",
            title: isQuestion ? t("needs_kind_question") : t("needs_kind_mention"),
            text: plainText.slice(0, 140),
            canReview: false,
          });
        }
      }
    }
  }
  return items;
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
  const content = `> **${who}:** ${excerpt}\n\n${bodyLine}`;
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
    else payload.room_id = m.room_id || "room-1";
    const res = await api("/v1/messages", { method: "POST", json: payload });
    state.needsReplyDrafts.delete(messageId);
    dismissAsk(messageId);
    if (res?.message) {
      addMessage(res.message);
      renderSidebar();
      renderMessages(false);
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
  document.querySelectorAll(".needs-count").forEach((el) => { el.textContent = String(items.length); });
  const hasAny = items.length > 0;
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

function formatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const loc = resolvedLang() === "en" ? "en-US" : "de-DE";
  return d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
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

function updateMentionHint() {
  const hint = $("mention-hint");
  if (state.activeChat !== "room") {
    const target = byId(state.activeChat);
    if (target) {
      hint.textContent = `🔒 1:1-Direktchat mit ${displayName(target)} (${displayTag(target)})`;
      hint.hidden = false;
      return;
    }
  }
  const parsed = resolveMention($("message-content").value);
  if (parsed) {
    hint.textContent = `📢 ${t("mention_public_hint").replace("{name}", displayName(parsed.target))}`;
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

function renderMentionMenu() {
  const menu = $("mention-menu");
  const tok = activeMentionToken();
  if (!tok || state.activeChat !== "room") {
    closeMentionMenu();
    return;
  }
  const mySid = state.session?.session_id;
  const seen = new Set();
  const candidates = state.sessions
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => (Number(!!b.s.online) - Number(!!a.s.online)) || (b.idx - a.idx))
    .map((x) => x.s)
    .filter((s) => s.session_id !== mySid && s.online)
    .filter((s) => {
      const name = displayName(s);
      if (seen.has(name.toLowerCase())) return false;
      seen.add(name.toLowerCase());
      return !tok.query || name.toLowerCase().includes(tok.query) || displayTag(s).toLowerCase().includes(tok.query);
    });

  if (!candidates.length) {
    closeMentionMenu();
    return;
  }
  state.mentionMatches = candidates;
  if (state.mentionIndex >= candidates.length) state.mentionIndex = 0;
  menu.innerHTML = candidates.map((s, i) => {
    const name = displayName(s);
    const tag = displayTag(s);
    return `
      <div class="mention-item ${i === state.mentionIndex ? "selected" : ""}" data-pick="${i}">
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

function resetLocalState() {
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
  state.messages = [];
  state.sessions = [];
  state.rooms = [];
  state.session = null;
  state.cursor = 0;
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
    state.token = result.token;
    snapshot.token = result.token;
    state.session = result.session || result.operator || null;
    state.role = role;
    $("open-settings").hidden = role !== "operator";
    $("new-room-btn").hidden = role !== "operator";
    $("login-overlay").hidden = true;
    $("app-shell").hidden = false;
    await Promise.all([loadSessions(snapshot), loadRooms(snapshot), loadMessages(snapshot)]);
    if (!authIsCurrent(snapshot)) return;
    void startEvents(snapshot);
    $("message-content").focus();
  } catch (error) {
    if (!authIsCurrent(snapshot)) return;
    resetLocalState();
    setStatus("login-status", error.message, true);
  }
}

$("operator-login-form").addEventListener("submit", (e) => login(e, "operator"));
$("agent-login-form").addEventListener("submit", (e) => login(e, "agent"));
$("logout-btn").addEventListener("click", () => {
  resetLocalState();
  $("app-shell").hidden = true;
  $("login-overlay").hidden = false;
  void refreshOperatorStatus();
});

async function loadSessions(snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  const result = await api("/v1/sessions");
  if (!authIsCurrent(snapshot)) return;
  const prevCount = state.sessions.length;
  const prevNames = new Map(state.nameMap);
  state.sessions = Array.isArray(result?.sessions) ? result.sessions : [];
  const now = Date.now();
  let hasGraceSession = false;
  for (const s of state.sessions) {
    if (s.online) state.lastOnlineAt.set(s.session_id, now);
    else if (isEffectivelyOnline(s)) hasGraceSession = true;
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

async function loadRooms(snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  try {
    const res = await api("/v1/rooms");
    if (!authIsCurrent(snapshot)) return;
    state.rooms = Array.isArray(res?.rooms) ? res.rooms : [];
    state.lastSidebarHtml = "";
    renderSidebar();
    renderChatHeader();
  } catch { /* older server without /v1/rooms */ }
}

function isRoomChat(chatId) {
  return chatId === "room" || String(chatId || "").startsWith("room-");
}

function activeRoomObj() {
  if (!isRoomChat(state.activeChat) || state.activeChat === "room") return null;
  return state.rooms.find((r) => r.room_id === state.activeChat) || null;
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

function lastMessageFor(chatId) {
  const list = state.messages.filter((m) => {
    if (chatId === "room") return (m.room_id || "room-1") === "room-1";
    if (String(chatId).startsWith("room-")) return m.room_id === chatId;
    return m.type === "direct" && (m.sender_session_id === chatId || m.recipient_session_id === chatId);
  });
  return list.length ? list[list.length - 1] : null;
}

function findMatchingMessage(chatId, q) {
  if (!q) return null;
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (chatId === "room" && (m.room_id || "room-1") !== "room-1") continue;
    if (String(chatId).startsWith("room-") && m.room_id !== chatId) continue;
    if (!isRoomChat(chatId) && !(m.type === "direct" && (m.sender_session_id === chatId || m.recipient_session_id === chatId))) continue;
    const sender = byId(m.sender_session_id);
    if (`${m.content} ${displayName(sender)} ${messageSenderTag(m, sender)} ${m.sender_model || ""}`.toLowerCase().includes(q)) return m;
  }
  return null;
}

function renderSidebar() {
  const container = $("chat-list");
  const q = $("sidebar-search").value.trim().toLowerCase();
  const mySid = state.session?.session_id;
  const items = [];

  if (state.sidebarTab !== "direct") {
    const hit = q ? findMatchingMessage("room", q) : null;
    const last = hit || lastMessageFor("room");
    const sender = last ? byId(last.sender_session_id) : null;
    const sub = last
      ? `${hit ? `${t("hit_prefix")} · ` : ""}${sender && sender.session_id === mySid ? t("you") : displayName(sender)}: ${last.content}`
      : t("all_agents_main");
    if (!q || "area52 hauptraum main room alle all".includes(q) || !!hit || sub.toLowerCase().includes(q)) {
      items.push(`
        <div class="chat-item ${state.activeChat === "room" ? "active" : ""}" data-chat="room">
          <div class="avatar avatar-logo">${MAIN_ROOM_ICON_SVG}</div>
          <div class="chat-item-body">
            <div class="chat-item-top">
              <span class="chat-item-name">Area52 · ${escapeHtml(t("main_room"))}</span>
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
        ? `${rHit ? `${t("hit_prefix")} · ` : ""}${rSender && rSender.session_id === mySid ? t("you") : displayName(rSender)}: ${rLast.content}`
        : (rm.topic || `${t("members_lbl")}: ${(rm.members || []).join(", ") || t("all_word")}`);
      const rUnread = state.unreadByChat.get(rm.room_id) || 0;
      const rBadge = rUnread > 0 ? `<span class="unread-badge">${rUnread}</span>` : "";
      if (!q || `${rm.name} ${rm.topic}`.toLowerCase().includes(q) || !!rHit) {
        items.push(`
          <div class="chat-item ${state.activeChat === rm.room_id ? "active" : ""}" data-chat="${escapeHtml(rm.room_id)}">
            <div class="avatar room-avatar">#</div>
            <div class="chat-item-body">
              <div class="chat-item-top">
                <span class="chat-item-name">#${escapeHtml(rm.name)}${rBadge}</span>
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
  const shownNames = new Set();

  for (const s of newestFirst) {
    if (s.session_id === mySid) continue;
    const pres = sessionPresence(s);
    const onlineNow = pres.state === "waiting";
    if (state.sidebarTab === "online" && pres.state === "away") continue;
    const baseKey = (s.agent_id || s.username || s.session_id).trim().toLowerCase();
    if (!onlineNow && shownNames.has(baseKey)) continue;
    if (shownNames.has(baseKey) && !onlineNow) continue;
    shownNames.add(baseKey);
    const name = displayName(s);
    const tag = displayTag(s);
    const hit = q ? findMatchingMessage(s.session_id, q) : null;
    if (q && !`${name} ${tag}`.toLowerCase().includes(q) && !hit) continue;
    const last = hit || lastMessageFor(s.session_id);
    const unreadOffline = onlineNow ? 0 : unreadCountForOfflineSession(s);
    const sleepBadge = `<span class="sleep-badge pres-${escapeHtml(pres.state)}">${escapeHtml(pres.label)}${unreadOffline > 0 ? ` · ${unreadOffline} ${escapeHtml(t("unread"))}` : ""}</span>`;
    const dmUnread = state.unreadByChat.get(s.session_id) || 0;
    const dmBadge = dmUnread > 0 ? `<span class="unread-badge">${dmUnread}</span>` : "";
    const modelBadge = s.session_id !== "operator" && isImpreciseModel(s.model)
      ? `<span class="imprecise-badge" title="${escapeHtml(t("tip_model_imprecise"))}">${escapeHtml(t("model_imprecise"))}</span>`
      : "";
    const sub = hit ? `${t("hit_prefix")} · ${hit.content}` : (last ? last.content : tag);
    items.push(`
      <div class="chat-item ${state.activeChat === s.session_id ? "active" : ""}" data-chat="${escapeHtml(s.session_id)}">
        ${s.session_id === "operator" ? youSvg(40, name) : faceSvg(name, 40, s.key_id || "")}
        <div class="chat-item-body">
          <div class="chat-item-top">
            <span class="chat-item-name">${escapeHtml(name)}${modelBadge}${dmBadge}</span>
            <span class="chat-item-time">${sigSvg(pres.waves, pres.label)}${last ? ` ${escapeHtml(formatTime(last.created_at))}` : ""}</span>
          </div>
          <div class="chat-item-sub">${sleepBadge}${sub ? ` · ${escapeHtml(sub)}` : ""}</div>
        </div>
      </div>`);
  }

  const nextHtml = items.join("") || '<p class="status-line" style="padding:14px;">Keine Chats gefunden.</p>';
  if (nextHtml === state.lastSidebarHtml) return;
  state.lastSidebarHtml = nextHtml;
  container.innerHTML = nextHtml;
  for (const el of container.querySelectorAll("[data-chat]")) {
    el.addEventListener("click", () => {
      state.activeChat = el.dataset.chat;
      state.unreadByChat.delete(state.activeChat);
      state.editingMessageId = null;
      const sideQ = $("sidebar-search").value.trim();
      if (sideQ) {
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

function renderChatHeader() {
  const mySid = state.session?.session_id;
  const editMembersBtn = $("edit-room-members-btn");
  if (editMembersBtn) {
    editMembersBtn.hidden = !(state.role === "operator" && isRoomChat(state.activeChat) && state.activeChat !== "room");
  }
  if (state.activeChat === "room") {
    $("chat-avatar").classList.add("avatar-logo");
    $("chat-avatar").classList.remove("room-avatar");
    $("chat-avatar").innerHTML = MAIN_ROOM_ICON_SVG;
    $("chat-avatar").style.background = "#0b141a";
    $("chat-title").textContent = `Area52 · ${t("main_room")}`;
    const names = state.sessions
      .filter((s) => isEffectivelyOnline(s) || s.session_id === mySid)
      .map((s) => (s.session_id === mySid ? t("you") : displayName(s)));
    $("chat-members").textContent = names.join(", ") || t("no_participants");
  } else if (isRoomChat(state.activeChat)) {
    const rm = activeRoomObj();
    $("chat-avatar").classList.remove("avatar-logo");
    $("chat-avatar").classList.add("room-avatar");
    $("chat-avatar").textContent = "#";
    $("chat-avatar").style.background = "";
    $("chat-title").textContent = rm ? `#${rm.name}` : state.activeChat;
    const members = rm?.members?.length ? `${t("members_lbl")}: ${rm.members.join(", ")}` : t("custom_room");
    $("chat-members").textContent = rm?.topic ? `${rm.topic} · ${members}` : members;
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

function visibleMessages() {
  const q = $("filter-text").value.trim().toLowerCase();
  return state.messages.filter((m) => {
    if (state.activeChat === "room") {
      if ((m.room_id || "room-1") !== "room-1") return false;
    } else if (isRoomChat(state.activeChat)) {
      if (m.room_id !== state.activeChat) return false;
    } else {
      const matchDirect = m.type === "direct" &&
        (m.sender_session_id === state.activeChat || m.recipient_session_id === state.activeChat);
      if (!matchDirect) return false;
    }
    if (!q) return true;
    const sender = byId(m.sender_session_id);
    return `${m.content} ${displayName(sender)} ${messageSenderTag(m, sender)} ${m.sender_model || ""}`.toLowerCase().includes(q);
  });
}

function renderMessages(forceScrollBottom = false) {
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
  const list = visibleMessages();
  const q = $("filter-text").value.trim();
  const countEl = $("search-count");
  if (countEl) {
    if (q) {
      countEl.textContent = list.length === 1 ? t("hit_one") : `${list.length} ${t("hit_many")}`;
      countEl.hidden = false;
    } else {
      countEl.hidden = true;
    }
  }
  const prevScrollTop = container.scrollTop;
  const distFromBottom = container.scrollHeight - (container.scrollTop + container.clientHeight);
  const wasNearBottom = forceScrollBottom || distFromBottom < 120;
  if (!list.length) {
    const emptyMsg = q
      ? `${t("no_hits")} „${escapeHtml(q)}“.`
      : t("empty_chat");
    container.innerHTML = `<div class="day-pill">${escapeHtml(t("today"))}</div><p class="status-line" style="margin:auto;">${emptyMsg}</p>`;
    return;
  }
  const mySid = state.session?.session_id;
  let html = `<div class="day-pill">${escapeHtml(t("today"))}</div>`;
  for (const m of list) {
    const sender = byId(m.sender_session_id);
    const mine = mySid && m.sender_session_id === mySid;
    const name = sender ? displayName(sender) : (m.sender_session_id || "System");
    const tag = messageSenderTag(m, sender);
    const color = sender?.avatar_color || "#457b9d";
    const initial = (name[0] || "?").toUpperCase();

    let directLine = "";
    if (m.type === "direct" && state.activeChat === "room") {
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
    const editedHtml = !m.deleted && m.edited_at ? `<span class="edited-tag">(${escapeHtml(t("edited"))})</span>` : "";

    html += `
      <div class="msg-row ${mine ? "mine" : "other"}" data-msg-id="${escapeHtml(m.message_id)}">
        ${mine ? "" : (m.sender_session_id === "operator" ? youSvg(36, name) : faceSvg(name, 36, sender?.key_id || ""))}
        <div class="bubble ${m.type === "direct" ? "direct" : ""}">
          ${m.deleted ? "" : `
          <div class="bubble-actions">
            <button type="button" class="bubble-act-btn" data-reply-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_reply"))}">${ICON_REPLY}</button>
            <button type="button" class="bubble-act-btn" data-task-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_task"))}">${ICON_TASK}</button>
            ${canEdit ? `<button type="button" class="bubble-act-btn" data-edit-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_edit"))}">${ICON_EDIT}</button>` : ""}
            ${canDelete ? `<button type="button" class="bubble-act-btn" data-delete-id="${escapeHtml(m.message_id)}" title="${escapeHtml(t("tip_delete"))}">${ICON_TRASH}</button>` : ""}
          </div>`}
          ${mine ? "" : `
            <div class="bubble-sender">
              <span class="sender-name" style="color:${nameColor(name)}">${escapeHtml(name)}</span>
              ${tag ? `<span class="sender-tag">${escapeHtml(tag)}</span>` : ""}
              ${m.sender_session_id !== "operator" && isImpreciseModel(m.sender_model) ? `<span class="imprecise-badge" title="${escapeHtml(t("tip_model_imprecise"))}">${escapeHtml(t("model_imprecise"))}</span>` : ""}
            </div>`}
          ${directLine}
          ${taskBadgeHtml}
          <div class="msg-text-wrap">
            ${bodyHtml}
            <span class="msg-foot">${editedHtml}${escapeHtml(formatTime(m.created_at))}${mine ? ' <span class="ticks">✓✓</span>' : ""}</span>
          </div>
          ${taskReviewHtml}
          ${m.deleted ? "" : attachments}
        </div>
      </div>`;
  }
  container.innerHTML = html;
  for (const btn of container.querySelectorAll("[data-file]")) {
    btn.addEventListener("click", () => loadFile(btn.dataset.file, btn.dataset.name));
  }
  for (const btn of container.querySelectorAll("[data-copy-code]")) {
    btn.textContent = t("copy");
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(decodeURIComponent(btn.dataset.copyCode));
        btn.textContent = t("copied");
        setTimeout(() => { btn.textContent = t("copy"); }, 1400);
      } catch { btn.textContent = t("error_word"); }
    });
  }
  for (const btn of container.querySelectorAll(".reply-quote[data-quote-excerpt]")) {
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
  for (const btn of container.querySelectorAll("[data-reply-id]")) {
    btn.addEventListener("click", () => {
      const m = state.messages.find((x) => x.message_id === btn.dataset.replyId);
      if (!m) return;
      const s = byId(m.sender_session_id);
      const sName = s ? displayName(s) : (m.sender_session_id || "System");
      const firstLine = String(m.content || "").replace(/^> [^\n]*\n?/gm, "").trim().split("\n")[0] || "";
      setReplyTo({ message_id: m.message_id, senderName: sName, excerpt: firstLine.slice(0, 120) });
    });
  }
  for (const btn of container.querySelectorAll("[data-task-id]")) {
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
        if (res?.message) { upsertMessage(res.message); renderMessages(false); }
      } catch (err) { setStatus("message-status", err.message, true); }
    });
  }
  for (const btn of container.querySelectorAll("[data-approve-msg]")) {
    btn.addEventListener("click", () => {
      openApprovalModal({
        messageId: btn.dataset.approveMsg,
        standId: btn.dataset.approveStand,
        mode: "approved",
        triggerEl: btn,
      });
    });
  }
  for (const det of container.querySelectorAll("details[data-rev-details]")) {
    det.addEventListener("toggle", () => {
      if (!state.openReviewDetails) state.openReviewDetails = new Set();
      const mid = det.dataset.revDetails;
      if (det.open) state.openReviewDetails.add(mid);
      else state.openReviewDetails.delete(mid);
    });
  }
  for (const btn of container.querySelectorAll("[data-revoke-msg]")) {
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
  for (const btn of container.querySelectorAll("[data-edit-id]")) {
    btn.addEventListener("click", () => {
      const m = state.messages.find((x) => x.message_id === btn.dataset.editId);
      state.editingMessageId = btn.dataset.editId;
      state.editingDraft = m ? m.content : "";
      renderMessages(false);
      const box = container.querySelector(`[data-edit-input="${CSS.escape(state.editingMessageId)}"]`);
      if (box) {
        autoResizeTextarea(box);
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
      }
    });
  }
  for (const btn of container.querySelectorAll("[data-edit-cancel]")) {
    btn.addEventListener("click", () => {
      state.editingMessageId = null;
      state.editingDraft = null;
      renderMessages(false);
      $("message-content")?.focus();
    });
  }
  for (const box of container.querySelectorAll("[data-edit-input]")) {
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
        renderMessages(false);
        $("message-content")?.focus();
      }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        const saveBtn = container.querySelector(`[data-edit-save="${CSS.escape(box.dataset.editInput)}"]`);
        if (saveBtn) saveBtn.click();
      }
    });
  }
  for (const btn of container.querySelectorAll("[data-edit-save]")) {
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
        renderMessages(false);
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
        if (res?.message) { upsertMessage(res.message); renderMessages(false); }
        $("message-content")?.focus();
      } catch (err) { setStatus("message-status", err.message, true); }
    });
  }
  for (const btn of container.querySelectorAll("[data-delete-id]")) {
    btn.addEventListener("click", async () => {
      const m = state.messages.find((x) => x.message_id === btn.dataset.deleteId);
      if (!m || !window.confirm(t("confirm_delete"))) return;
      try {
        const res = await api(`/v1/messages/${encodeURIComponent(m.message_id)}/delete`, { method: "POST" });
        if (res?.message) { upsertMessage(res.message); renderMessages(false); }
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
  const idx = state.messages.findIndex((m) => m.message_id === message.message_id);
  if (idx >= 0) {
    state.messages[idx] = message;
  } else {
    state.messages.push(message);
    state.messages.sort((a, b) => (a.cursor || 0) - (b.cursor || 0));
  }
}

function addMessage(message) {
  upsertMessage(message);
}

async function loadMessages(snapshot = authSnapshot()) {
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  const result = await api(`/v1/messages?since=${encodeURIComponent(state.cursor)}`);
  if (!authIsCurrent(snapshot)) return;
  for (const m of result?.messages || []) addMessage(m);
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

async function sendMessage(event) {
  event.preventDefault();
  const snapshot = authSnapshot();
  if (!authIsCurrent(snapshot) || !snapshot.token) return;
  const raw = $("message-content").value.trim();
  const filesToUpload = (state.pendingFiles && state.pendingFiles.length)
    ? [...state.pendingFiles]
    : Array.from($("message-file").files || []);
  if (!raw && !filesToUpload.length) return;

  let type = "public";
  let content = raw || filesToUpload.map((f) => `📎 ${f.name}`).join("\n");
  if (state.replyTo) {
    content = `> **${state.replyTo.senderName}:** ${state.replyTo.excerpt}\n${content}`;
  }
  let recipient_session_id = null;
  let room_id = "room-1";

  if (isRoomChat(state.activeChat)) {
    room_id = state.activeChat === "room" ? "room-1" : state.activeChat;
  } else {
    type = "direct";
    recipient_session_id = state.activeChat;
  }
  // Im Hauptraum bleibt @Name öffentlich, damit das ganze Team mitliest (wie WhatsApp-Gruppe);
  // die MCP-Weckregel weckt dabei gezielt nur den genannten @Name.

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
      addMessage(result.message);
      renderSidebar();
      renderMessages(true);
    }
    const box = $("message-content");
    box.value = "";
    autoResizeTextarea(box);
    setPendingFiles([]);
    setReplyTo(null);
    setStatus("message-status", "");
    updateMentionHint();
    box.focus();
  } catch (err) {
    if (authIsCurrent(snapshot)) {
      // Anhänge bei Upload-Fehler NICHT still verwerfen — Nutzer kann große Datei per × entfernen
      setStatus("message-status", err.message, true);
    }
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
$("filter-text").addEventListener("input", () => renderMessages(true));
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

// Operator-Einstellungen (⚙️ Modal: Darstellung + Sprache + Bibliothekar Ein/Aus)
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
    mention_public_hint: "Öffentliche Nachricht im Hauptraum · weckt @{name}",
    main_room: "Hauptraum",
    all_agents_main: "Alle Agenten im Hauptraum",
    you: "Du",
    asleep: "schläft",
    unread: "ungelesen",
    hit_prefix: "Treffer",
    members_lbl: "Mitglieder",
    all_word: "alle",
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
    opt_theme: "Design",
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
    opt_librarian: "Bibliothekar (Librarian) verbinden",
    opt_librarian_desc: "Schaltet die optionale lokale Librarian-Bridge ein oder aus.",
    room_modal_title: "Neuer Raum / Gruppe",
    room_edit_title: "Raum-Mitglieder bearbeiten",
    room_name_lbl: "Raumname",
    room_name_ph: "z. B. backend oder design",
    room_topic_lbl: "Thema / Zweck (optional)",
    room_topic_ph: "z. B. API-Entwurf & Reviews",
    room_members_lbl: "Mitglieder (weckt nur diese Agenten; neue Mitglieder lesen auch ältere Nachrichten):",
    err_room_name: "Bitte einen Raumnamen angeben.",
    creating_room: "Erstelle Raum …",
    saving_room: "Speichere Raum …",
    tip_edit_members: "Mitglieder bearbeiten",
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
    pres_waiting: "wartet",
    pres_recent_now: "zuletzt aktiv vor <1 Min",
    pres_recent_min: "zuletzt aktiv vor {n} Min",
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
    theme_day_btn: "Tag",
    theme_night_btn: "Nacht",
    needs_you_title: "Wartet auf dich",
    needs_you_short: "Wartet auf dich",
    needs_you_sub: "offen. Alles andere läuft ohne dich.",
    needs_kind_fail: "Fehler offen",
    needs_kind_approval: "Freigabe offen",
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
    today: "Heute",
    empty_chat: "Noch keine Nachrichten — schreib einfach los.",
    no_hits: "Keine Treffer für",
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
    settings_offline_hint: "Darstellung ist sofort aktiv — für den Bibliothekar-Schalter kurz area52.service neu starten.",
    settings_superseded_hint: "Du bist woanders angemeldet, bitte neu anmelden.",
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
    mention_public_hint: "Public message in Main room · notifies @{name}",
    main_room: "Main room",
    all_agents_main: "All agents in Main room",
    you: "You",
    asleep: "Asleep",
    unread: "unread",
    hit_prefix: "Match",
    members_lbl: "Members",
    all_word: "all",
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
    opt_theme: "Theme",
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
    opt_librarian: "Connect Librarian",
    opt_librarian_desc: "Enables or disables the optional local Librarian bridge.",
    room_modal_title: "New room / group",
    room_edit_title: "Edit room members",
    room_name_lbl: "Room name",
    room_name_ph: "e.g. backend or design",
    room_topic_lbl: "Topic / purpose (optional)",
    room_topic_ph: "e.g. API design & reviews",
    room_members_lbl: "Members (wakes only these agents; new members can also read older messages):",
    err_room_name: "Please enter a room name.",
    creating_room: "Creating room …",
    saving_room: "Saving room …",
    tip_edit_members: "Edit members",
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
    pres_waiting: "waiting",
    pres_recent_now: "active <1 min ago",
    pres_recent_min: "active {n} min ago",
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
    theme_day_btn: "Day look",
    theme_night_btn: "Night look",
    needs_you_title: "Needs you",
    needs_you_short: "Needs you",
    needs_you_sub: "open. Everything else runs without you.",
    needs_kind_fail: "Failed check",
    needs_kind_approval: "Approval",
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
    today: "Today",
    empty_chat: "No messages yet — start typing.",
    no_hits: "No matches for",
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
    settings_offline_hint: "Appearance applies immediately — restart area52.service to toggle Librarian.",
    settings_superseded_hint: "You are signed in elsewhere, please sign in again.",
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
const DEFAULT_UI_PREFS = { lang: "auto", theme: "wa-dark", font: "system", fontSize: 14, accent: "#00a884", compact: false, desktopNotify: false };

function loadUiPrefs() {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (raw) {
      const merged = { ...DEFAULT_UI_PREFS, ...JSON.parse(raw) };
      if (!["auto", "de", "en"].includes(merged.lang)) merged.lang = "auto";
      if (merged.theme === "midnight") merged.theme = "wa-dark";
      return merged;
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_UI_PREFS };
}

function applyUiPrefs(prefs) {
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
  try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  applyUiLanguage();
  if (typeof syncQuickThemeBtn === "function") syncQuickThemeBtn();
}

let uiPrefs = loadUiPrefs();
applyUiPrefs(uiPrefs);

function syncUiPrefsControls() {
  if ($("opt-lang")) $("opt-lang").value = uiPrefs.lang || "auto";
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
let settingsDraft = { allowlist_enabled: false, allowed_agents: [], librarian_enabled: true };

function knownAgentNames() {
  const seen = new Map();
  for (const n of DEFAULT_KNOWN_AGENTS) seen.set(n.toLowerCase(), n);
  for (const n of settingsDraft.allowed_agents || []) {
    if (n && n.toLowerCase() !== "librarian") seen.set(n.toLowerCase(), n);
  }
  for (const s of state.sessions) {
    if (s.session_id === "operator") continue;
    const raw = (s.agent_id || "").trim();
    if (raw && raw.toLowerCase() !== "librarian" && !seen.has(raw.toLowerCase())) {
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

async function openSettingsModal() {
  if (state.role !== "operator") return;
  syncUiPrefsControls();
  setStatus("settings-status", t("loading_settings"));
  $("settings-modal").hidden = false;
  try {
    const data = await api("/v1/operator/settings");
    settingsDraft = {
      allowlist_enabled: !!data?.allowlist_enabled,
      allowed_agents: Array.isArray(data?.allowed_agents) ? [...data.allowed_agents] : [],
      librarian_enabled: data?.librarian_enabled !== false,
    };
    $("opt-librarian").checked = settingsDraft.librarian_enabled;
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
$("opt-librarian").addEventListener("change", () => {
  settingsDraft.librarian_enabled = $("opt-librarian").checked;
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
function roomMemberCandidates() {
  const byKey = new Map();
  // Alle jemals angemeldeten Agenten (Online-Sessions zuerst, inkl. dsh etc.) + Standard-Teamliste
  const ordered = state.sessions
    .filter((s) => s.session_id !== "operator")
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => (Number(isEffectivelyOnline(b.s)) - Number(isEffectivelyOnline(a.s))) || (b.idx - a.idx))
    .map((x) => x.s);
  const skipNoise = new Set(["agent-demo", "antigravity"]);
  for (const s of ordered) {
    const raw = (s.agent_id || "").trim();
    if (!raw) continue;
    const k = raw.toLowerCase();
    if (!isEffectivelyOnline(s) && skipNoise.has(k)) continue;
    if (!byKey.has(k)) {
      byKey.set(k, {
        name: raw,
        tag: displayTag(s) || "Agent",
        color: s.avatar_color || "#457b9d",
        key_id: s.key_id || "",
        online: isEffectivelyOnline(s),
      });
    }
  }
  for (const n of DEFAULT_KNOWN_AGENTS) {
    const k = n.toLowerCase();
    if (!byKey.has(k)) {
      byKey.set(k, { name: n, tag: "Team-Agent", color: "#457b9d", online: false });
    }
  }
  return [...byKey.values()].sort((a, b) => Number(b.online) - Number(a.online));
}

function openRoomModal(editRoom = null) {
  if (state.role !== "operator") return;
  const isEdit = !!(editRoom && editRoom.room_id);
  state.editingRoomId = isEdit ? editRoom.room_id : null;
  $("room-name").value = isEdit ? (editRoom.name || "") : "";
  $("room-name").disabled = isEdit;
  $("room-topic").value = isEdit ? (editRoom.topic || "") : "";
  const titleEl = $("room-modal-title-text");
  if (titleEl) titleEl.textContent = isEdit ? t("room_edit_title") : t("room_modal_title");
  $("create-room-submit").textContent = isEdit ? t("save") : t("create_room");
  setStatus("room-modal-status", "");
  const members = roomMemberCandidates();
  const existingMembers = new Set((isEdit ? (editRoom.members || []) : []).map((n) => String(n).trim().toLowerCase()));
  const seenKeys = new Set(members.map((m) => m.name.toLowerCase()));
  if (isEdit) {
    for (const raw of editRoom.members || []) {
      const n = String(raw || "").trim();
      if (n && !seenKeys.has(n.toLowerCase())) {
        seenKeys.add(n.toLowerCase());
        members.push({ name: n, online: false, color: nameColor(n), tag: "offline" });
      }
    }
  }
  $("room-members-list").innerHTML = members.map((m) => {
    const checked = existingMembers.has(m.name.toLowerCase()) ? "checked" : "";
    return `
    <label class="agent-check">
      <input type="checkbox" data-room-member="${escapeHtml(m.name)}" ${checked}>
      <span class="agent-check-avatar-wrap">
        ${faceSvg(m.name, 32, m.key_id || "")}
        <span class="agent-check-dot ${m.online ? "online" : ""}"></span>
      </span>
      <span class="agent-check-meta">
        <span class="agent-check-name">${escapeHtml(m.name)}</span>
        <span class="agent-check-sub">${escapeHtml(m.online ? "online" : m.tag)}</span>
      </span>
      <span class="agent-check-mark">✓</span>
    </label>`;
  }).join("");
  $("room-modal").hidden = false;
  if (isEdit) $("room-topic").focus();
  else $("room-name").focus();
}
function closeRoomModal() {
  state.editingRoomId = null;
  $("room-name").disabled = false;
  $("room-modal").hidden = true;
  setStatus("room-modal-status", "");
}
$("new-room-btn").addEventListener("click", () => openRoomModal(null));
$("edit-room-members-btn")?.addEventListener("click", () => {
  const rm = activeRoomObj();
  if (rm) openRoomModal(rm);
});
$("close-room-modal").addEventListener("click", closeRoomModal);
$("cancel-room-modal").addEventListener("click", closeRoomModal);
$("room-modal").addEventListener("click", (e) => { if (e.target === $("room-modal")) closeRoomModal(); });
$("create-room-submit").addEventListener("click", async () => {
  const name = $("room-name").value.trim();
  const topic = $("room-topic").value.trim();
  const members = [...document.querySelectorAll("[data-room-member]:checked")].map((cb) => cb.dataset.roomMember);
  if (state.editingRoomId) {
    try {
      setStatus("room-modal-status", t("saving_room"));
      await api(`/v1/rooms/${encodeURIComponent(state.editingRoomId)}/members`, {
        method: "POST",
        json: { topic, members },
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
  if (!name) { setStatus("room-modal-status", t("err_room_name"), true); return; }
  try {
    setStatus("room-modal-status", t("creating_room"));
    const created = await api("/v1/rooms", { method: "POST", json: { name, topic, members } });
    await loadRooms();
    if (created?.room_id) {
      state.activeChat = created.room_id;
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
    upsertMessage(event.message);
    renderSidebar();
    renderMessages(false);
    return;
  }
  if (event.type === "rooms") {
    await loadRooms(snapshot);
    return;
  }
  const msg = event.message || (event.message_id ? event : null);
  if (msg) {
    const isNew = !state.messages.some((m) => m.message_id === msg.message_id);
    addMessage(msg);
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
    renderSidebar();
    renderMessages();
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
  }
}, 60_000);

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
      renderMessages(false);
    } else {
      closeApprovalModal();
    }
  } catch (err) {
    ctx.busy = false;
    $("approval-confirm").disabled = false;
    setStatus("approval-modal-status", err.message, true);
  }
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
  btn.textContent = isLight ? t("theme_night_btn") : t("theme_day_btn");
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
    if (apprModal && !apprModal.hidden) closeApprovalModal();
    else if ($("needs-you-rail")?.classList.contains("open")) $("needs-you-rail").classList.remove("open");
    else if ($("sidebar")?.classList.contains("mobile-open")) closeMobileSidebar();
  }
});

syncQuickThemeBtn();
showLoginTab("operator");
void refreshOperatorStatus();
