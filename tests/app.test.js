// End-to-end checks for the ballot register app.
// Run from the repo folder with:  node tests/app.test.js
// Needs Playwright with Chromium (require("playwright")). Starts its own small web server.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webmanifest": "application/manifest+json" };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html";
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

// Put records straight into the app's IndexedDB, the way older versions of the app stored them.
function seed(page, records, branches) {
  return page.evaluate(([records, branches]) => new Promise((resolve, reject) => {
    const req = indexedDB.open("ballot-register", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("records", { keyPath: "id", autoIncrement: true });
      req.result.createObjectStore("branches", { keyPath: "key" });
    };
    req.onsuccess = () => {
      const tx = req.result.transaction(["records", "branches"], "readwrite");
      records.forEach((r) => tx.objectStore("records").put(r));
      branches.forEach((b) => tx.objectStore("branches").put(b));
      tx.oncomplete = () => { req.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }), [records, branches]);
}
function stored(page) {
  return page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("ballot-register", 1);
    req.onsuccess = () => {
      const g = req.result.transaction("records").objectStore("records").getAll();
      g.onsuccess = () => { req.result.close(); resolve(g.result); };
    };
  }));
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const EAST = { key: "eastside library", name: "Eastside Library" };
const off = (id, date, v, extra) => Object.assign({ id, date, branch: "Eastside Library", v, status: "official", updatedAt: id, officialAt: id }, extra || {});

async function reportRows(page) {
  await page.click('[data-go="report"]');
  await page.waitForTimeout(250);
  return page.$$eval("#screen-report table tr", (trs) => trs.filter((t) => t.offsetParent !== null || t.closest("thead"))
    .map((t) => [...t.children].filter((c) => !c.hidden).map((c) => c.innerText.trim())));
}

test("adds lines 1-4 into the total and Next/Enter move box to box", async (page) => {
  await page.fill("#in-person", "500");
  await page.click('button[data-next="1"]');
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), "spoiled");
  await page.keyboard.type("10"); await page.keyboard.press("Enter");
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), "provisional");
  await page.keyboard.type("8"); await page.keyboard.press("Enter");
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), "unused");
  await page.keyboard.type("482");
  assert.strictEqual(await page.textContent("#total"), "1,000");
  assert.strictEqual(await page.$$eval(".line", (l) => l.length), 5); // 4 lines + box 6
  assert.deepStrictEqual(await page.$$eval(".sheet#screen-count .num", (n) => n.map((x) => x.textContent)), ["1", "2", "3", "4", "5", "6"]);
  assert.strictEqual(await page.$("#damaged"), null);
});

test("refuses decimals and letters", async (page) => {
  await page.type("#spoiled", "8.5");
  assert.strictEqual(await page.inputValue("#spoiled"), "85");
  assert.ok(await page.isVisible("#spoiled-msg"));
  await page.fill("#provisional", ""); await page.type("#provisional", "4a");
  assert.strictEqual(await page.inputValue("#provisional"), "4");
});

test("records saved with 4 numbers (before Dec 8) keep their totals", async (page) => {
  await seed(page, [off(1, "2026-12-05", [500, 10, 8, 482])], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  const rows = await reportRows(page);
  assert.deepStrictEqual(rows[0], ["Date", "Branch", "1 In person", "2 Spoiled", "3 Provisional", "4 Unused", "5 Total", "6 Received"]);
  assert.deepStrictEqual(rows[1].slice(2), ["500", "10", "8", "482", "1,000", "—"]);
  assert.strictEqual(await page.textContent("#r-total"), "1,000");
});

test("records saved with the Damaged line keep their numbers and totals", async (page) => {
  await seed(page, [
    off(1, "2026-12-08", [500, 0, 10, 8, 482]),      // damaged left at 0
    off(2, "2026-12-08", [500, 3, 10, 8, 479]),      // 3 damaged
  ], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  const rows = await reportRows(page);
  assert.deepStrictEqual(rows[0], ["Date", "Branch", "1 In person", "2 Spoiled", "3 Provisional", "4 Unused", "Damaged (old line)", "5 Total", "6 Received"]);
  assert.deepStrictEqual(rows[1].slice(2), ["500", "10", "8", "482", "0", "1,000", "—"]);
  assert.deepStrictEqual(rows[2].slice(2), ["500", "10", "8", "479", "3", "1,000", "—"]);
  assert.deepStrictEqual(rows[3].slice(1), ["1,000", "20", "16", "961", "3", "2,000", "—"]);
  assert.strictEqual(await page.textContent("#r-total"), "2,000");
  // Opening the record shows the numbers in the right boxes and explains the damaged ballots.
  await page.click('[data-go="records"]'); await page.waitForTimeout(250);
  await page.click('#list-official [data-open="2"]');
  assert.deepStrictEqual(await Promise.all(["in-person", "spoiled", "provisional", "unused"].map((id) => page.inputValue("#" + id))), ["500", "10", "8", "479"]);
  assert.strictEqual(await page.textContent("#total"), "1,000");
  assert.ok(await page.isVisible("#legacy-damaged"));
  assert.ok(!(await page.isVisible("#btn-drop-damaged")), "official records can't be changed");
  // Nothing on disk was rewritten just by reading.
  const disk = await stored(page);
  assert.deepStrictEqual(disk.find((r) => r.id === 2).v, [500, 3, 10, 8, 479]);
});

test("no Damaged column when no record has damaged ballots", async (page) => {
  await seed(page, [off(1, "2026-12-08", [500, 0, 10, 8, 482])], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  const rows = await reportRows(page);
  assert.strictEqual(rows[0].length, 8);
  assert.deepStrictEqual(rows[1].slice(2), ["500", "10", "8", "482", "1,000", "—"]);
});

test("a draft with damaged ballots keeps them while it is edited and saved", async (page) => {
  await seed(page, [{ id: 1, date: "2026-12-08", branch: "Eastside Library", v: [200, 2, null, 1, null], status: "draft", updatedAt: Date.now(), officialAt: 0 }], [EAST]);
  await page.reload(); await page.waitForTimeout(400);
  assert.strictEqual(await page.inputValue("#in-person"), "200");
  assert.strictEqual(await page.inputValue("#spoiled"), "");
  assert.strictEqual(await page.inputValue("#provisional"), "1");
  assert.strictEqual(await page.textContent("#total"), "203");
  assert.ok(await page.isVisible("#legacy-damaged"));
  assert.match(await page.textContent("#legacy-damaged-text"), /2 damaged ballots/);
  await page.fill("#spoiled", "5"); await page.waitForTimeout(700);
  let disk = (await stored(page))[0];
  assert.deepStrictEqual([disk.v, disk.damaged], [[200, 5, 1, null], 2]);
  await page.reload(); await page.waitForTimeout(400);           // not converted a second time
  assert.strictEqual(await page.inputValue("#spoiled"), "5");
  assert.strictEqual(await page.textContent("#total"), "208");
  // Record card and confirm message agree with the total.
  await page.click('[data-go="records"]'); await page.waitForTimeout(250);
  assert.strictEqual(await page.textContent("#list-drafts .card .sum b"), "208");
  await page.click('#list-drafts [data-open="1"]');
  await page.click("#btn-save");
  assert.match(await page.textContent("#confirm-text"), /Total ballot paper: 208\./);
  await page.click("#btn-yes"); await page.waitForTimeout(300);
  disk = (await stored(page))[0];
  assert.deepStrictEqual([disk.status, disk.v, disk.damaged], ["official", [200, 5, 1, 0], 2]);
});

test("an old official record with damaged ballots survives draft and back", async (page) => {
  await seed(page, [off(1, "2026-12-08", [500, 3, 10, 8, 479])], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  await page.click('[data-go="records"]'); await page.waitForTimeout(250);
  await page.click('#list-official [data-open="1"]');
  await page.click("#btn-unofficial");
  assert.match(await page.textContent("#undo-text"), /total 1,000/);
  await page.click("#btn-undo-yes"); await page.waitForTimeout(300);
  assert.strictEqual(await page.textContent("#total"), "1,000");
  await page.click("#btn-save"); await page.click("#btn-yes"); await page.waitForTimeout(300);
  const disk = (await stored(page))[0];
  assert.deepStrictEqual([disk.status, disk.v, disk.damaged], ["official", [500, 10, 8, 479], 3]);
  const rows = await reportRows(page);
  assert.deepStrictEqual(rows[1].slice(2), ["500", "10", "8", "479", "3", "1,000", "—"]);
});

test("the Damaged column follows the date filter", async (page) => {
  const today = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); });
  await seed(page, [off(1, "2020-01-01", [500, 3, 10, 8, 479]), off(2, today, [100, 0, 0, 100])], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  let rows = await reportRows(page);
  assert.strictEqual(rows[0].length, 9);
  await page.click('[data-range="today"]'); await page.waitForTimeout(250);
  rows = await page.$$eval("#screen-report table tr", (trs) => trs.map((t) => [...t.children].filter((c) => !c.hidden).length));
  assert.deepStrictEqual(rows, [8, 8, 7]); // header, row, footer (its first cell spans 2)
  assert.strictEqual(await page.textContent("#r-total"), "200");
  await page.click('[data-range="all"]'); await page.waitForTimeout(250);
  assert.strictEqual(await page.textContent("#r-total"), "1,200");
});

test("box 6, ballots received, is saved but never added into a total", async (page) => {
  await seed(page, [], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  await page.selectOption("#f-branch", "Eastside Library");
  await page.fill("#in-person", "500"); await page.fill("#spoiled", "10"); await page.fill("#provisional", "8");
  await page.focus("#unused"); await page.keyboard.type("482");
  await page.click('button[data-next="4"]');
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), "received");
  await page.keyboard.type("998");
  assert.strictEqual(await page.textContent("#total"), "1,000");           // not added in
  await page.type("#received", ".");
  assert.strictEqual(await page.inputValue("#received"), "998");          // whole numbers only
  await page.keyboard.press("Enter");
  assert.notStrictEqual(await page.evaluate(() => document.activeElement.id), "received");
  // The Done button moves on to the save button (it must not jump back up to the total).
  await page.focus("#received"); await page.click("#received-done"); await page.waitForTimeout(800);
  const box = await page.evaluate(() => { const r = document.getElementById("btn-save").getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
  assert.ok(box[0] >= 0 && box[1] <= box[2], "Save as official is on screen after Done: " + box);
  // Kept in the draft across a reload.
  await page.waitForTimeout(700);
  await page.reload(); await page.waitForTimeout(400);
  assert.strictEqual(await page.inputValue("#received"), "998");
  assert.strictEqual(await page.textContent("#total"), "1,000");
  // Shown in the confirm message and the record card, saved when official, locked afterwards.
  await page.click("#btn-save");
  assert.match(await page.textContent("#confirm-text"), /Total ballot paper: 1,000\. Ballots received: 998\./);
  await page.click("#btn-yes"); await page.waitForTimeout(300);
  assert.ok(await page.isDisabled("#received"));
  assert.ok(!(await page.isVisible("#received-done")));
  let disk = (await stored(page))[0];
  assert.deepStrictEqual([disk.status, disk.v, disk.received], ["official", [500, 10, 8, 482], 998]);
  await page.click('[data-go="records"]'); await page.waitForTimeout(250);
  assert.match(await page.textContent("#list-official .card .where"), /received 998/);
  assert.strictEqual(await page.textContent("#list-official .card .sum b"), "1,000");
  // Report: own column, own footer total and tile; the blue total is unchanged.
  const rows = await reportRows(page);
  assert.deepStrictEqual(rows[1].slice(2), ["500", "10", "8", "482", "1,000", "998"]);
  assert.deepStrictEqual(rows[2].slice(1), ["500", "10", "8", "482", "1,000", "998"]);
  assert.strictEqual(await page.textContent("#r-total"), "1,000");
  assert.strictEqual(await page.textContent("#r-received"), "998");
  // Back to draft: editable again and the number is kept; a new count starts with it empty.
  await page.click('[data-go="records"]'); await page.waitForTimeout(250);
  await page.click('#list-official [data-open="1"]');
  await page.click("#btn-unofficial"); await page.click("#btn-undo-yes"); await page.waitForTimeout(300);
  assert.ok(!(await page.isDisabled("#received")));
  assert.strictEqual(await page.inputValue("#received"), "998");
  await page.fill("#received", ""); await page.waitForTimeout(700);
  disk = (await stored(page))[0];
  assert.strictEqual(disk.received, null);
  await page.click("#btn-new"); await page.waitForTimeout(300);
  assert.strictEqual(await page.inputValue("#received"), "");
});

test("report mixes records with and without a received count", async (page) => {
  const today = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); });
  await seed(page, [
    off(1, "2026-12-05", [500, 10, 8, 482]),                    // before box 6 existed
    off(2, "2026-12-07", [500, 3, 10, 8, 479]),                 // shaped like the Damaged-line version
    off(3, today, [400, 0, 0, 100], { received: 495 }),        // new, with a hand count
    off(4, today, [100, 0, 0, 0], { received: 0 }),              // a count of zero is still shown
  ], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  const rows = await reportRows(page);
  assert.deepStrictEqual(rows.map((r) => r[r.length - 1]), ["6 Received", "—", "—", "495", "0", "495"]);
  assert.deepStrictEqual(rows[5].slice(-2), ["2,600", "495"]);
  assert.strictEqual(await page.textContent("#r-received"), "495");
  assert.strictEqual(await page.textContent("#r-received-label"), "ballots received (counted), from 2 of 4 records");
  // Today shows only the two records that have a hand count: no "from N of M" note.
  await page.click('[data-range="today"]'); await page.waitForTimeout(250);
  assert.strictEqual(await page.textContent("#r-count"), "2");
  assert.strictEqual(await page.textContent("#r-received-label"), "ballots received (counted)");
  // A draft that only has box 6 filled in still counts as started.
  await page.click('[data-go="count"]'); await page.click("#btn-new"); await page.waitForTimeout(300);
  await page.selectOption("#f-branch", "Eastside Library");
  await page.fill("#received", "12"); await page.waitForTimeout(700);
  const disk = (await stored(page)).find((r) => r.status === "draft");
  assert.deepStrictEqual([disk.v, disk.received], [[null, null, null, null], 12]);
  // ...but box 6 alone can't be saved as official.
  await page.click("#btn-save");
  assert.ok(await page.isVisible("#numbers-error"));
  assert.ok(!(await page.isVisible("#confirm")));
  await page.fill("#in-person", "1");
  assert.ok(!(await page.isVisible("#numbers-error")));
});

test("save as official, change back to draft, delete", async (page) => {
  await seed(page, [], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  await page.selectOption("#f-branch", "Eastside Library");
  await page.fill("#in-person", "500"); await page.fill("#unused", "500");
  await page.click("#btn-save"); await page.click("#btn-yes"); await page.waitForTimeout(250);
  assert.match(await page.textContent("#status-chip"), /Official record #1/);
  assert.ok(await page.isDisabled("#in-person"));
  let rows = await reportRows(page);
  assert.deepStrictEqual(rows[1].slice(2), ["500", "0", "0", "500", "1,000", "—"]);
  await page.click('[data-go="records"]'); await page.waitForTimeout(250);
  await page.click('#list-official [data-open="1"]');
  await page.click("#btn-unofficial"); await page.click("#btn-undo-yes"); await page.waitForTimeout(250);
  assert.match(await page.textContent("#status-chip"), /Draft/);
  assert.strictEqual(await page.textContent("#r-count"), "1"); // report not repainted yet
  rows = await reportRows(page);
  assert.strictEqual(await page.textContent("#r-count"), "0");
  await page.click('[data-go="records"]'); await page.waitForTimeout(250);
  await page.click('#list-drafts [data-del="1"]'); await page.click('#list-drafts [data-del="1"]'); await page.waitForTimeout(250);
  assert.strictEqual((await stored(page)).length, 0);
});

test("branch names must be different, ignoring capitals and spaces", async (page) => {
  await page.selectOption("#f-branch", "__create__");
  await page.fill("#bm-name", "North Library"); await page.click("#bm-add");
  await page.selectOption("#f-branch", "__create__");
  await page.fill("#bm-name", "  north   LIBRARY "); await page.click("#bm-add");
  assert.ok(await page.isVisible("#bm-dup"));
  await page.click("#bm-close");
  assert.strictEqual(await page.inputValue("#f-branch"), "North Library");
});

test("no sideways scrolling on a phone, on any screen", async (page) => {
  await seed(page, [off(1, "2026-12-08", [500, 3, 10, 8, 479])], [EAST]);
  await page.reload(); await page.waitForTimeout(300);
  for (const s of ["count", "records", "report"]) {
    await page.click(`[data-go="${s}"]`); await page.waitForTimeout(200);
    assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth), 390, s);
  }
});

(async () => {
  const server = await serve();
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  let failed = 0;
  for (const t of tests) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } }); // fresh storage per test
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(url); await page.waitForTimeout(300);
      await t.fn(page);
      assert.deepStrictEqual(errors, [], "page errors");
      console.log("ok   " + t.name);
    } catch (e) {
      failed++;
      console.log("FAIL " + t.name + "\n     " + String(e.message).split("\n").join("\n     "));
    }
    await context.close();
  }
  await browser.close(); server.close();
  console.log(`\n${tests.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
