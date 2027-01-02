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
  const result = await page.evaluate(() => {
    state.role = "operator";
    state.session = {session_id:"operator"};
    const agent = (n, agent_id, online, age) => ({
      session_id: "session-" + n, agent_id, online,
      last_seen_at: age == null ? "" : new Date(Date.now() - age * 60000).toISOString()
    });
    state.sessions = [
      {session_id:"operator",agent_id:"admin",online:true},
      agent(1,"Old",false,130),agent(2,"Working",false,3),
      agent(3,"A",true),agent(4,"Retired",false),agent(5,"a",false),
      agent(6,"B",true)
    ];
    const room = (n,name,members) => ({room_id:"room-"+n,name,members});
    state.rooms = [room(1,"Main",["A"]),room(2,"Edit",["session-3","Retired","Unknown"]),
                   room(3,"<b>Test</b>",["a"]),room(4,"Review",["session-3","Working"])];
    const list = document.querySelector("#room-members-list");
    const values = (filter = "") => [...list.querySelectorAll("[data-room-member]" + filter)]
      .map(input => input.dataset.roomMember).sort();
    const rooms = () => [...list.querySelectorAll(".member-rooms")].map(el => el.textContent);
    openRoomModal();
    const available = values();
    const fresh = rooms();
    openRoomModal(state.rooms[1]);
    const edit = values();
    const checked = values(":checked");
    const labels = rooms();
    const injected = list.querySelector("b") !== null;
    const saved = state.sessions;
    state.sessions = [];
    openRoomModal();
    state.sessions = saved;
    return {available, fresh, edit, checked, labels, injected, empty:!!list.textContent.trim()};
  });
  assert.deepEqual(result.available, ["A","B","Working"]);
  assert.deepEqual(result.edit, ["B","Retired","Unknown","Working","session-3"]);
  assert.deepEqual(result.checked, ["Retired","Unknown","session-3"]);
  assert.equal(result.fresh.length, 2);
  assert(result.fresh.some(text => text.includes("Edit · <b>Test</b> · Review")));
  assert(result.labels.some(text => text.includes("<b>Test</b> · Review")));
  assert(result.labels.every(text => !text.includes("Main") && !text.includes("Edit")));
  assert.equal(result.injected, false);
  assert(result.empty);
  for (const style of ["classic","modern"]) {
    await page.setViewportSize({width:360, height:720});
    await page.evaluate(style => {
      document.body.dataset.style = style;
      openRoomModal(state.rooms[1]);
    }, style);
    for (const selector of ["#room-members-list", "#room-modal .modal-card"]) {
      assert(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth), selector);
    }
    if (process.env.SCREENSHOTS) await page.screenshot({path:resolve(process.env.SCREENSHOTS,style+".png")});
  }
  console.log("Room member filtering, existing IDs, multiple rooms and mobile width passed.");
} finally {
  await browser.close();
}
