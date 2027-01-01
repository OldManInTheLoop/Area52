// Run from the package root with Playwright and Chromium available.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ["--disable-gpu"] });
try {
  const page = await browser.newPage();
  await page.route("http://area52.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/v1/")) return route.fulfill({json:{}});
    return route.fulfill({path:resolve("public", path === "/" ? "index.html" : path.slice(1))});
  });
  await page.goto("http://area52.test/");
  const result = await page.evaluate(async () => {
    state.role = "operator";
    state.session = {session_id:"operator"};
    state.rooms = [{room_id:"room-3", name:"Side", members:[]}];
    const make = (n, room_id, type) => ({
      cursor:n, message_id:"message-"+n, room_id, type,
      sender_session_id:"session-1", recipient_session_id:type === "direct" ? "session-2" : null,
      created_at:new Date().toISOString(), content:"sample"+n, file_ids:[]
    });
    state.messages = [make(1,"room-1","public"), make(2,"room-3","public"),
                      make(3,"room-1","direct"), make(4,"room-3","direct")];
    const rows = () => [...document.querySelectorAll("#messages .msg-row")].map(el => el.dataset.msgId);
    function show(id) {
      changeComposerChat(id);
      renderMessages(true);
      return rows();
    }
    const main = show("room");
    const side = show("room-3");
    const previews = ["room","room-3"].map(id => lastMessageFor(id)?.cursor);
    const hits = ["room","room-3"].map(id => findMatchingMessage(id,"sample3"));
    const direct = show("session-1");
    const labels = document.querySelectorAll("#messages .direct-tag").length;
    show("room");
    for (const m of [make(5,"room-3","public"),make(6,"room-1","direct"),make(7,"room-1","public")]) {
      upsertMessage(m);
      refreshMessage(m);
    }
    const live = rows();
    document.getElementById("filter-text").value = "sample6";
    renderMessages(true);
    return {main, side, previews, hits, direct, labels, live, filtered:rows()};
  });
  assert.deepEqual(result, {main:["message-1"], side:["message-2"], previews:[1,2],
    hits:[null,null], direct:["message-3","message-4"], labels:2,
    live:["message-1","message-7"], filtered:[]});
  console.log("Room isolation, direct labels, previews, search and live updates passed.");
} finally {
  await browser.close();
}
