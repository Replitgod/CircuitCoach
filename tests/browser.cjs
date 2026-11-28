// tests/browser.cjs (Sid)
// Full click-through in a real headless Chrome: the 3D opening world and its four chapters,
// sound, the Guide and Specs drawers, all three missions, practice mode, saved progress,
// reduced motion, the page with GSAP blocked, the flat board without WebGL, and the
// "didn't start" notice when app.js can't load.
//
//   npm install            (once, pulls in playwright-core)
//   npm run test:browser   (add -- --shots to save screenshots in tests/screenshots/)
//
// Uses the Chrome already installed on the machine. Set BROWSER_CHANNEL=msedge to use Edge.

const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright-core");
const ROOT = path.join(__dirname, "..");
const SHOTS = process.argv.includes("--shots");
const OUT = path.join(__dirname, "screenshots");
if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split("?")[0]);
  const f = path.join(ROOT, urlPath === "/" ? "index.html" : urlPath);
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": types[path.extname(f)] || "text/plain" });
    res.end(d);
  });
});
let fails = 0;
const check = (cond, msg) => { console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) fails++; };

(async () => {
  await new Promise((r) => server.listen(8123, r));
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  const outside = []; // every request that tried to leave localhost
  const watch = (p, { ignoreResources = false } = {}) => {
    p.on("request", (r) => {
      const url = r.url();
      if (!url.startsWith("http://localhost:8123/") && !url.startsWith("data:")) outside.push(url);
    });
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() !== "error") return;
      if (ignoreResources && m.text().startsWith("Failed to load resource")) return;
      errors.push(m.text());
    });
  };
  watch(page);
  await page.goto("http://localhost:8123/", { waitUntil: "domcontentloaded" });

  const settle = () => page.waitForTimeout(260);
  const reading = async () => { await settle(); return page.textContent("#meter-reading"); };
  const setLead = (lead, p) => page.click(`.lead-${lead} label:has(input[value="${p}"])`);
  const measure = async (red, black) => {
    await setLead("red", red);
    await setLead("black", black);
    await page.click("#measure-btn");
    return reading();
  };
  const clickNode = async (p) => { await page.click(`.tp[data-point="${p}"] .tp-pad`); return reading(); };
  const activeLead = (lead) => page.click(`.lead-toggle .is-${lead}`);
  const diagnose = async (comp) => {
    await page.click(`.choice-row label:has(input[value="${comp}"])`);
    await page.click("#diagnosis-btn");
    return page.textContent("#diagnosis-feedback");
  };
  const replace = async (comp) => { await page.click(`.drawer:has(input[value="${comp}"])`); await page.click("#replace-btn"); };
  const fb = () => page.textContent("#feedback-box");
  const historyTexts = () => page.$$eval("#history li", (l) => l.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  const hintTexts = () => page.$$eval("#hint-list li", (l) => l.map((x) => x.textContent));
  const checked = (name) => page.$eval(`input[name="${name}"]:checked`, (e) => e.value);
  const conditions = () => page.$$eval("#conditions li", (l) => l.map((x) => x.classList.contains("is-done")));
  const reviewVisible = () => page.isVisible("#review");
  const progress = () => page.textContent("#progress-text");
  const healthyClass = () => page.$eval("#pcb", (e) => e.classList.contains("is-healthy"));

  // ---------- start-up ----------
  await page.waitForLoadState("networkidle");
  check(await page.$("#boot-notice") === null, "the bench started, so the \"didn't start\" notice is gone");
  await page.waitForTimeout(1300); // let the HUD lines finish coming in

  // ---------- the 3D world: opening screen ----------
  const box = (sel, p = page) => p.$eval(sel, (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, right: b.right, bottom: b.bottom }; });
  const worldState = (p = page) => p.$eval(".world-stage", (e) => ({ ...e.dataset }));
  await page.waitForFunction(() => document.querySelector(".world-stage").dataset.renderer, null, { timeout: 8000 });
  await page.waitForTimeout(1200); // canvas fade-in and the HUD lines
  const w0 = await worldState();
  const webgl = w0.renderer === "webgl";
  check(webgl || w0.renderer === "fallback", `3D world is up (${w0.renderer}${webgl ? `, quality ${w0.quality} of 2` : ""})`);
  const cv = await box(".world-canvas");
  check(cv.x === 0 && cv.y === 0 && cv.w === 1440 && cv.h === 900, `canvas fills the screen edge to edge (${cv.w} × ${cv.h})`);
  check(await page.$(".site-nav, .site-links, header") === null, "no navbar on the opening screen");
  if (webgl) {
    const f1 = Number((await worldState()).frames || 0);
    await page.waitForTimeout(600);
    const f2 = Number((await worldState()).frames || 0);
    check(f2 > f1, `the world keeps drawing frames (${f1} → ${f2})`);
    check(await page.$eval(".world-fallback", (e) => getComputedStyle(e).display) === "none", "the flat fallback board stays hidden");
    const shown = await page.$$eval(".callout", (l) => l.filter((c) => getComputedStyle(c).opacity === "1").map((c) => c.textContent));
    check(["A", "B", "C", "9.00 V"].every((t) => shown.includes(t)), `callouts track A, B, C and the battery (${shown.join(", ")})`);
    const strokes = await page.$$eval(".callout-lines line", (l) => l.map((x) => getComputedStyle(x).strokeWidth));
    check(strokes.length === 4 && strokes.every((w) => w === "1px"), "each callout hangs off a 1px line");
  }

  // four corners: mono, 12px, white, no boxes
  const hud = await page.evaluate(() => Object.fromEntries(["tl", "tr", "bl", "br"].map((k) => [k, [...document.querySelectorAll(`.hud-${k} > *`)].map((e) => e.textContent.trim())])));
  check(JSON.stringify(hud.tl) === JSON.stringify(["CircuitCoach", "// Voltage Divider Lab", "Built by Nikhil, Arjun & Sid"]), `top left: ${hud.tl.join(" | ")}`);
  check(hud.tr[0] === "/////// Mission Brief" && hud.tr.length === 5 && hud.tr[4] === "It only counts when B to C reads 6.00 V.", `top right: mission brief plus 4 lines`);
  check(JSON.stringify(hud.bl) === JSON.stringify(["Scroll to Inspect ↓", "Sound: Off"]), `bottom left: ${hud.bl.join(" | ")}`);
  check(JSON.stringify(hud.br) === JSON.stringify(["3D Orbit: Drag", "Enter Workbench →"]), `bottom right: ${hud.br.join(" | ")}`);
  check(await page.$eval("h1", (e) => getComputedStyle(e).textTransform) === "uppercase", "the wordmark is set in capitals");
  const hudStyle = await page.$$eval(".hud", (l) => l.map((h) => { const c = getComputedStyle(h); return [c.fontFamily.split(",")[0].replace(/"/g, ""), c.fontSize, c.color, c.backgroundColor, c.borderTopWidth]; }));
  check(hudStyle.every(([f, size, color, bg, border]) => f === "JetBrains Mono" && size === "12px" && color === "rgb(255, 255, 255)" && bg === "rgba(0, 0, 0, 0)" && border === "0px"), "HUD is 12px JetBrains Mono in white, with no boxes");
  const corners = await page.$$eval(".hud", (l) => l.map((h) => { const b = h.getBoundingClientRect(); return Math.min(b.left, innerWidth - b.right) < 40 && Math.min(b.top, innerHeight - b.bottom) < 40; }));
  check(corners.length === 4 && corners.every(Boolean), "the four HUD blocks sit in the four corners");
  check(await page.$eval(".hud-tl p", (e) => getComputedStyle(e).opacity) === "1", "HUD lines finished coming in");

  // drag to orbit
  await page.mouse.move(720, 470, { steps: 6 });
  if (webgl) {
    const yaw0 = Number((await worldState()).yaw);
    await page.mouse.down();
    await page.mouse.move(920, 470, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const yaw1 = Number((await worldState()).yaw);
    await page.waitForTimeout(600);
    const yaw2 = Number((await worldState()).yaw);
    check(Math.abs(yaw1 - yaw0) > 0.5, `dragging orbits the camera (yaw ${yaw0} → ${yaw1})`);
    check(Math.abs(yaw2) > Math.abs(yaw1), `and it keeps gliding a little after you let go (${yaw1} → ${yaw2})`);
  }

  // sound: off until asked, then on
  check(await page.getAttribute("#sound-toggle", "aria-pressed") === "false", "sound starts off");
  await page.click("#sound-toggle");
  await page.waitForTimeout(100);
  check(await page.textContent("#sound-toggle") === "Sound: On" && await page.getAttribute("#sound-toggle", "aria-pressed") === "true", "the toggle turns sound on");
  if (SHOTS) await page.screenshot({ path: OUT + "/world-intro.png" });

  // ---------- the four chapters ----------
  const stepAt = async (n) => {
    await page.$eval(`.chapter[data-step="${n}"]`, (e) => e.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(1400);
    return page.$eval(".world-stage", (e) => ({
      step: e.dataset.step,
      phase: e.dataset.phase,
      pair: document.getElementById("world-readout-pair").textContent,
      value: document.getElementById("world-readout").textContent,
      assembly: Number(e.dataset.assembly ?? -1),
      progress: Number(e.dataset.progress),
      top: e.getBoundingClientRect().top
    }));
  };
  // A probe point is covered if its dot sits inside the chapter's text block.
  const coveredPoints = (n) => page.evaluate((step) => {
    const kids = [...document.querySelector(`.chapter[data-step="${step}"]`).children].map((k) => k.getBoundingClientRect());
    const text = { l: Math.min(...kids.map((r) => r.left)), r: Math.max(...kids.map((r) => r.right)), t: Math.min(...kids.map((r) => r.top)), b: Math.max(...kids.map((r) => r.bottom)) };
    return [...document.querySelectorAll(".callout-lines circle")].filter((c) => {
      const x = Number(c.getAttribute("cx")), y = Number(c.getAttribute("cy"));
      return x > text.l && x < text.r && y > text.t && y < text.b;
    }).length;
  }, n);
  await page.click('.hud-link[href="#story"]');
  await page.waitForTimeout(1600);
  check(await page.evaluate(() => document.activeElement.id) === "story" && (await worldState()).step === "1", "Scroll to Inspect glides down to chapter 01 and moves focus there");
  const labels = await page.$$eval(".chapter-no", (l) => l.map((x) => x.textContent));
  check(JSON.stringify(labels) === JSON.stringify(["01 / NOMINAL 9.00 V", "02 / OVER-VOLTAGE 8.00 V", "03 / POLARITY -8.00 V", "04 / CALIBRATION 6.00 V"]), `chapter labels (${labels.join(" | ")})`);
  const c1 = await stepAt(1);
  check(c1.step === "1" && c1.phase === "chapters" && c1.pair === "A → C" && c1.value === "9.00 V", `chapter 01 reads A → C 9.00 V (${c1.pair} ${c1.value})`);
  check(c1.top === 0, "the 3D stage stays pinned to the top while the chapters scroll");
  check(await page.$eval(".hud-tr", (e) => getComputedStyle(e).opacity) === "0", "the mission brief steps aside for the chapters");
  const c2 = await stepAt(2);
  check(c2.step === "2" && c2.pair === "B → C" && c2.value === "8.00 V", `chapter 02 reads B → C 8.00 V (${c2.pair} ${c2.value})`);
  if (webgl) check(await coveredPoints(2) === 0, "chapter 02's text doesn't cover A, B or C");
  const c3 = await stepAt(3);
  check(c3.step === "3" && c3.pair === "C → B" && c3.value === "-8.00 V", `chapter 03 flips the leads: C → B -8.00 V (${c3.pair} ${c3.value})`);
  if (webgl) check(await coveredPoints(3) === 0, "chapter 03's text doesn't cover A, B or C");
  if (SHOTS) await page.screenshot({ path: OUT + "/world-chapter3.png" });
  const c4 = await stepAt(4);
  check(c4.step === "4" && c4.pair === "B → C" && c4.value === "6.00 V", `chapter 04 reads B → C 6.00 V after the swap (${c4.pair} ${c4.value})`);
  check(c1.progress < c2.progress && c2.progress < c3.progress && c3.progress < c4.progress && c4.progress === 1, `scroll progress climbs to 1 (${[c1, c2, c3, c4].map((c) => c.progress).join(", ")})`);
  if (webgl) check(c1.assembly < 0.3 && c2.assembly > c1.assembly && c4.assembly === 1, `the board assembles as you scroll (${[c1, c2, c3, c4].map((c) => c.assembly).join(", ")})`);
  const ch4 = await page.$$eval('.chapter[data-step="4"] h3 .line', (l) => l.length && l.every((x) => { const t = getComputedStyle(x).transform; return t === "none" || t === "matrix(1, 0, 0, 1, 0, 0)"; }));
  check(ch4, "chapter headline lines rise into place from behind their masks");
  const masks = await page.$$eval('.chapter h3 .line-mask', (m) => m.map((x) => getComputedStyle(x).overflow));
  check(masks.length >= 4 && masks.every((o) => o === "clip" || o === "hidden"), `chapter headlines are split into ${masks.length} masked lines`);
  await page.$eval("#bench", (e) => e.scrollIntoView());
  await page.waitForTimeout(400);
  check((await box(".world-stage")).bottom <= 1, "once the bench is up, the 3D stage is fully out of the way");
  check(await page.$eval("body", (e) => getComputedStyle(e).backgroundColor) === "rgb(247, 245, 240)", "the bench is on warm paper (#F7F5F0)");

  // ---------- bench: initial state ----------
  await page.$eval("#bench", (e) => e.scrollIntoView());
  await page.waitForTimeout(300);
  const tabs = await page.$$eval(".ticket", (t) => t.map((x) => x.textContent.replace("✓", "").trim()));
  check(JSON.stringify(tabs) === JSON.stringify(["1Output Too High", "2Output Too Low", "3Weak Supply", "Practice fault"]), `numbered mission selector: ${tabs}`);
  check(await page.$eval(".ticket", (e) => e.getAttribute("aria-label")) === "Mission 1: Output Too High", "tab accessible name");
  check(await progress() === "0 of 3 missions completed.", "0 of 3 missions completed.");
  check(JSON.stringify(await conditions()) === "[false,false,false]", "no conditions met yet");
  check(!(await reviewVisible()), "review hidden at start");

  const steps = await page.$$eval(".how-to-steps li", (l) => l.map((x) => x.textContent));
  check(JSON.stringify(steps) === JSON.stringify([
    "Read the expected circuit behavior.",
    "Choose red and black probe points.",
    "Measure and compare readings with expectations.",
    "Submit a diagnosis.",
    "Replace the faulty component.",
    "Measure the output again to verify the repair."
  ]), "How to play lists the six steps word for word");
  const ref = await page.$$eval(".reference-list > div", (d) => d.map((x) => `${x.querySelector("dt").textContent}: ${x.querySelector("dd").textContent}`));
  check(JSON.stringify(ref) === JSON.stringify([
    "A: Battery positive.",
    "B: Junction between resistors.",
    "C: Battery negative, defined as 0 V.",
    "Intended battery: 9 V",
    "Intended R1: 100 Ω",
    "Intended R2: 200 Ω",
    "Expected B-to-C output: 6 V"
  ]), `Circuit reference panel (${ref.join(" | ")})`);

  // ---------- Guide [?] and Specs [S] drawers ----------
  const isOpen = (id) => page.$eval(`#${id}`, (d) => d.open);
  check(!(await isOpen("guide-drawer")) && !(await isOpen("specs-drawer")), "both drawers start closed");
  await page.click("#guide-btn");
  await page.waitForTimeout(400);
  check(await isOpen("guide-drawer"), "the Guide button opens How to play");
  const sheet = await box("#guide-drawer");
  check(Math.round(sheet.right) === 1440 && sheet.w <= 481 && sheet.h === 900, `it slides over from the right (${sheet.w}px wide)`);
  check(await page.evaluate(() => document.activeElement.closest("#guide-drawer") !== null), "focus moves into the drawer");
  check(await page.isVisible(".how-to-steps li:nth-child(6)"), "all six steps are readable in the drawer");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  check(!(await isOpen("guide-drawer")) && await page.evaluate(() => document.activeElement.id) === "guide-btn", "Esc closes it and focus goes back to the Guide button");
  await page.keyboard.press("?");
  await page.waitForTimeout(100);
  check(await isOpen("guide-drawer"), "pressing ? opens the guide");
  await page.keyboard.press("s");
  await page.waitForTimeout(100);
  check(!(await isOpen("guide-drawer")) && await isOpen("specs-drawer"), "pressing S swaps it for the specs");
  check(await page.isVisible('.reference-list dd:has-text("6 V")'), "the circuit reference is readable in the specs drawer");
  await page.click("#specs-drawer .sheet-close");
  await page.waitForTimeout(100);
  check(!(await isOpen("specs-drawer")), "the × button closes it");
  await page.click("#specs-btn");
  await page.waitForTimeout(400);
  await page.mouse.click(200, 450);
  await page.waitForTimeout(100);
  check(!(await isOpen("specs-drawer")), "clicking the dimmed page beside the drawer closes it");
  const stageText = () => page.textContent("#stage");
  check(await stageText() === "Investigating", "stage starts at Investigating");
  check(await page.textContent("#latest-reading") === "Nothing measured yet.", "latest reading starts empty");
  check(await page.textContent(".lead-red legend") === "Red probe" && await page.textContent(".lead-black legend") === "Black probe", "probe selectors are labeled Red probe and Black probe");
  const fontsOk = await page.evaluate(async () => {
    await document.fonts.ready;
    const loaded = [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, ""));
    return ["Bricolage Grotesque", "Plus Jakarta Sans", "JetBrains Mono"].every((f) => loaded.includes(f));
  });
  check(fontsOk, "all three fonts load from vendor/fonts");

  // ---------- Nikhil's readings in the browser ----------
  check(await measure("A", "C") === "9.00", "M1 A→C 9.00");
  const sound = () => page.$eval("#sound-toggle", (e) => ({ last: e.dataset.lastSound, count: Number(e.dataset.sounds || 0) }));
  const s0 = await sound();
  check(await measure("B", "C") === "8.00", "M1 B→C 8.00");
  const s1 = await sound();
  check(s1.last === "reading" && s1.count === s0.count + 2, `with sound on, moving a probe clicks and the meter blips (${s0.count} → ${s1.count} sounds, last ${s1.last})`);
  check(await measure("A", "B") === "1.00", "M1 A→B 1.00");
  check(await measure("C", "B") === "-8.00", "M1 C→B -8.00");
  check(await page.textContent("#meter-note") === "The red probe is at a lower voltage than the black probe.", "negative reading gets the exact explanation");
  check(await page.textContent("#latest-reading") === "Red C, black B: -8.00 V", "latest reading shows at the top");
  check((await page.textContent("#latest-action")).includes("The red probe is at a lower voltage than the black probe."), "latest action mentions it too");
  check(await measure("B", "B") === "0.00", "M1 B→B 0.00");
  check(await page.isHidden("#meter-note"), "the note goes away for a non-negative reading");
  const h1 = await historyTexts();
  check(h1[0] === "1. Red A, black C: 9.00 V" && h1[1] === "2. Red B, black C: 8.00 V", `history is numbered and oldest first (${h1[0]})`);
  check(h1.length === 5 && h1[4] === "5. Red B, black B: 0.00 V", "five readings logged in order");

  // ---------- node clicks still measure ----------
  await setLead("red", "A");
  await setLead("black", "C");
  check(await clickNode("B") === "8.00", "clicking B moves the red lead and measures");
  await activeLead("black");
  check(await clickNode("B") === "0.00", "black lead active: B→B 0.00");
  await activeLead("red");

  // ---------- diagnosis ----------
  check(await diagnose("r1") === "That diagnosis doesn't match the fault. Check your measurements and try again.", "wrong diagnosis message");
  check(JSON.stringify(await conditions()) === "[false,false,false]", "wrong diagnosis doesn't tick condition 1");
  check(!(await page.$eval("#diagnosis-btn", (e) => e.disabled)), "can try again after a wrong diagnosis");
  check(await page.textContent("#latest-action") === "That diagnosis doesn't match the fault. Check your measurements and try again.", "diagnosis feedback shows at the top too");
  check(await stageText() === "Investigating", "wrong diagnosis: still Investigating");

  // ---------- repair alone does not finish ----------
  await page.click("#r2 .part-hit");
  check(await page.textContent("#inspector-rating") === "200 Ω carbon film", "inspector still works");
  await page.click("#inspector-swap");
  check((await fb()).trim() === "Circuit repaired. Measure the output to verify your repair.", "post-repair prompt");
  const h2 = await historyTexts();
  check(h2.length === 8 && h2[7] === "R2 replaced with its specified 200 Ω component.", "repair event sits in the timeline after earlier readings");
  check(await healthyClass(), "current flow shows on the healthy board");
  check(JSON.stringify(await conditions()) === "[false,true,false]", "only condition 2 after the repair");
  check(await stageText() === "Repair complete \u2014 verify output", "stage: Repair complete \u2014 verify output");
  check(await progress() === "0 of 3 missions completed." && !(await reviewVisible()), "repair alone doesn't complete the mission");

  // ---------- verify output (reversed) without diagnosis ----------
  check(await measure("C", "B") === "-6.00", "C→B after repair -6.00");
  check((await sound()).last === "chime", "hitting 6.00 V on the output plays the chime");
  const neg = await fb();
  check(neg.includes("Output verified: -6.00 V.") && neg.includes("reversed") && neg.includes("still 6.00 V"), "negative polarity explained");
  check(neg.includes("Submit your diagnosis to finish the mission."), "asks for the diagnosis that's missing");
  check(JSON.stringify(await conditions()) === "[false,true,true]", "conditions 2 and 3 met");
  check(!(await reviewVisible()), "still not complete without a diagnosis");

  // ---------- another swap resets condition 3 ----------
  await replace("r1");
  check((await fb()).includes("measure the output again"), "swap after the fix asks for a re-measure");
  check(JSON.stringify(await conditions()) === "[false,true,false]", "condition 3 reset by the extra swap");
  check((await historyTexts()).at(-1) === "R1 replaced with its specified 100 Ω component.", "second repair event in the timeline");

  // ---------- correct diagnosis, then verify forward ----------
  check(await diagnose("r2") === "Correct diagnosis. Replace the component, then verify the output.", "correct diagnosis message");
  check(await page.$eval("#diagnosis-btn", (e) => e.disabled), "diagnosis locks once it's right");
  check(JSON.stringify(await conditions()) === "[true,true,false]", "conditions 1 and 2");
  check(await measure("B", "C") === "6.00", "B→C 6.00");
  check(await reviewVisible(), "review appears once all three are met");
  check(await progress() === "1 of 3 missions completed.", "summary goes to 1 of 3 missions completed.");
  check(JSON.stringify(await conditions()) === "[true,true,true]", "all three ticked");
  check(await stageText() === "Mission complete", "stage: Mission complete");
  const review = {
    fault: await page.textContent("#review-fault"),
    repair: await page.textContent("#review-repair"),
    meas: await page.textContent("#review-measurements"),
    hints: await page.textContent("#review-hints"),
    why: await page.textContent("#review-explanation")
  };
  check(review.fault === "R2 (800 Ω instead of 200 Ω)", `review fault: ${review.fault}`);
  check(review.repair.startsWith("R2 replaced with its specified 200 Ω component.") && review.repair.includes("R1"), `review repair: ${review.repair}`);
  check(review.meas.startsWith("9 readings.") && review.meas.includes("Before the repair:") && review.meas.includes("After: C → B -6.00 V, B → C 6.00 V."), `review measurements: ${review.meas}`);
  check(review.hints === "0 of 3 (your best: 0)", `review hint count 0 with best (${review.hints})`);
  check(review.why.includes("R2 had drifted up to 800 Ω"), "review explanation");
  check((await page.textContent("#review-telemetry")).includes("30.0 mA"), "telemetry inside the review");
  check(await page.$eval("#replace-btn", (e) => e.disabled) && await page.$eval("#inspector-swap", (e) => e.disabled), "repairs lock once complete");
  await page.waitForTimeout(400);
  await page.$eval("#bench", (e) => e.scrollIntoView());
  await page.waitForTimeout(400);
  if (SHOTS) await page.screenshot({ path: OUT + "/bench-m1-done.png" });

  // ---------- reset clears everything ----------
  await page.click("#reset-btn");
  check((await historyTexts()).length === 0, "reset clears the timeline");
  check(await page.isHidden("#diagnosis-feedback") && await page.isHidden("#feedback-box") && !(await reviewVisible()), "reset clears diagnosis, feedback and review");
  check(JSON.stringify(await conditions()) === "[false,false,false]", "reset clears the conditions");
  check(!(await page.$eval("#diagnosis-btn", (e) => e.disabled)), "reset unlocks diagnosis");
  check(await measure("B", "C") === "8.00", "reset restores the fault");
  check(await progress() === "1 of 3 missions completed.", "completed missions stay completed");

  // ---------- switching away and back ----------
  await replace("r2");
  check(await measure("B", "C") === "6.00", "M1 repaired again before switching away");
  await page.click(".ticket >> nth=2");
  await page.click(".ticket >> nth=0");
  check(await measure("B", "C") === "8.00", "back on Mission 1, the original fault is there again");
  check(await stageText() === "Investigating", "and the stage starts over");

  // ---------- mission 2 with hints ----------
  await page.click(".ticket >> nth=1");
  check(await page.textContent("#mission-title") === "Output Too Low", "mission 2 loads");
  for (let i = 0; i < 4; i++) await page.click("#hint-btn");
  check((await hintTexts()).length === 3, "three hints, no more");
  check(await measure("A", "B") === "6.00" && await measure("B", "C") === "3.00", "M2 A→B 6.00, B→C 3.00");
  await diagnose("r1");
  check(await stageText() === "Diagnosis correct", "stage: Diagnosis correct");
  await replace("r1");
  check(await measure("B", "C") === "6.00", "M2 verified");
  const pos = await fb();
  check(pos.includes("Output verified: +6.00 V.") && pos.includes("Red is on B"), "positive polarity explained");
  check(await page.textContent("#review-hints") === "3 of 3 (your best: 3)", "review counts 3 hints");
  check(await page.textContent("#review-fault") === "R1 (400 Ω instead of 100 Ω)", "M2 review fault");

  // ---------- mission 3 ----------
  await page.click("#review-next");
  check(await page.textContent("#mission-title") === "Weak Supply", "review button opens the next mission");
  check(await measure("A", "C") === "4.50" && await measure("A", "B") === "1.50", "M3 A→C 4.50, A→B 1.50");
  await replace("battery");
  await diagnose("battery");
  check(!(await reviewVisible()), "diagnosis + repair without measuring isn't complete");
  await measure("B", "C");
  check(await page.textContent("#review-fault") === "Battery (4.5 V instead of 9 V)", "M3 review fault");
  check(await progress() === "3 of 3 missions completed." && await page.isVisible("#done-badge"), "3 of 3 and bench cleared");
  check(await page.textContent("#review-next") === "Try a practice fault", "offers practice at the end");

  // ---------- practice ----------
  await page.click("#review-next");
  check(await page.textContent("#mission-title") === "Practice fault", "practice loads");
  const solve = async () => {
    for (let i = 0; i < 3; i++) await page.click("#hint-btn");
    const last = (await hintTexts())[2];
    const comp = last.includes("battery") ? "battery" : last.includes("R1") ? "r1" : "r2";
    await diagnose(comp);
    await replace(comp);
    await measure("B", "C");
    return comp;
  };
  await solve();
  check(await reviewVisible() && await page.textContent("#streak-text") === "Streak 1", "practice completes through all three conditions, streak 1");
  check(/^(Battery|R1|R2) \(.+ instead of .+\)$/.test(await page.textContent("#review-fault")), "practice review names the fault");
  await page.click("#review-next");
  await page.click("#hint-btn"); await page.click("#hint-btn"); await page.click("#hint-btn");
  const last = (await hintTexts())[2];
  const answer = last.includes("battery") ? "battery" : last.includes("R1") ? "r1" : "r2";
  await diagnose(["battery", "r1", "r2"].find((c) => c !== answer));
  check(await page.textContent("#streak-text") === "Streak 0", "a wrong diagnosis resets the streak");

  // ---------- persistence ----------
  await page.reload({ waitUntil: "networkidle" });
  const stamp = await page.$eval("#last-changed", (e) => ({ text: e.textContent, iso: e.dateTime }));
  check(stamp.text !== "recently" && !Number.isNaN(Date.parse(stamp.iso)), `footer shows when the page last changed (${stamp.text})`);
  check(await progress() === "3 of 3 missions completed.", "progress survives a reload");
  check(await page.$$eval(".ticket.is-fixed", (e) => e.length) === 3, "completed missions are marked in the selector");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("circuitcoach.progress")));
  check(JSON.stringify(saved) === JSON.stringify({ version: 1, completedMissionIds: [1, 2, 3], bestHintsByMission: { 1: 0, 2: 3, 3: 0 } }), `saved record is versioned (${JSON.stringify(saved)})`);
  await page.click(".ticket >> nth=0");
  check(await measure("B", "C") === "8.00", "a completed mission still starts with its original fault");

  let asked = "";
  page.once("dialog", (d) => { asked = d.message(); d.dismiss(); });
  await page.click("#clear-progress");
  check(asked.startsWith("Clear your saved progress?") && await progress() === "3 of 3 missions completed.", "clearing asks first, and Cancel keeps everything");
  page.once("dialog", (d) => d.accept());
  await page.click("#clear-progress");
  check(await progress() === "0 of 3 missions completed." && await page.$$eval(".ticket.is-fixed", (e) => e.length) === 0, "OK clears completions and check marks");
  check(await page.evaluate(() => localStorage.getItem("circuitcoach.progress")) === null, "and removes the saved record");

  // ---------- responsive ----------
  for (const [w, hgt] of [[900, 1000], [375, 812]]) {
    await page.setViewportSize({ width: w, height: hgt });
    await page.waitForTimeout(400);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    check(sw <= w, `no horizontal scroll at ${w}px (scrollWidth ${sw})`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    if (SHOTS) await page.screenshot({ path: `${OUT}/w${w}-top.png` });
    await page.$eval("#bench", (e) => e.scrollIntoView());
    await page.waitForTimeout(300);
    if (SHOTS) await page.screenshot({ path: `${OUT}/w${w}-bench.png` });
  }

  // ---------- Nikhil's validation errors on screen ----------
  const dbg = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  watch(dbg);
  await dbg.goto("http://localhost:8123/?debug", { waitUntil: "networkidle" });
  for (const [board, message] of [
    [{ batteryVoltage: 9, r1: 100, r2: -5 }, "R2 has to be more than 0 Ω. It's set to -5 Ω."],
    [{ batteryVoltage: 9, r1: 0, r2: 200 }, "R1 has to be more than 0 Ω. It's set to 0 Ω."],
    [{ batteryVoltage: "nine", r1: 100, r2: 200 }, 'Battery voltage has to be a number. Got "nine".'],
    [{ r1: 100, r2: 200 }, "Battery voltage is missing."]
  ]) {
    await dbg.evaluate((b) => window.circuitCoach.loadBoard(b), board);
    await dbg.click("#measure-btn");
    const shown = await dbg.evaluate(() => ({
      meter: document.getElementById("meter-reading").textContent,
      note: document.getElementById("meter-note").textContent,
      action: document.getElementById("latest-action").textContent,
      last: [...document.querySelectorAll("#history li")].at(-1)?.textContent
    }));
    check(shown.meter === "Err" && shown.note === message && shown.action === message && shown.last === `Reading failed: ${message}`, `error on screen: ${message}`);
    check(!/NaN|Infinity/.test(JSON.stringify(shown)), "  never NaN or Infinity");
  }
  await dbg.close();

  // ---------- keyboard only ----------
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.$eval("#bench", (e) => e.scrollIntoView());
  const press = async (selector, key = "Enter") => { await page.focus(selector); await page.keyboard.press(key); };
  await press(".ticket >> nth=1");
  check(await page.textContent("#mission-title") === "Output Too Low", "keyboard: Enter on a mission tab opens it");
  await page.focus('input[name="red-point"][value="A"]');
  await page.keyboard.press("ArrowRight");
  check(await checked("red-point") === "B", "keyboard: arrow keys move the red probe");
  await press("#measure-btn", "Space");
  check(await reading() === "3.00", "keyboard: Space on Measure takes a reading");
  await press('.tp[data-point="A"]', "Enter");
  check(await reading() === "9.00", "keyboard: Enter on node A measures");
  await press("#r1", "Space");
  check(await page.isVisible("#inspector"), "keyboard: Space on R1 opens the inspector");
  await press("#inspector-close", "Enter");
  await page.focus('input[name="diagnosis"][value="r1"]');
  await page.keyboard.press("Space");
  await press("#diagnosis-btn", "Enter");
  check(await stageText() === "Diagnosis correct", "keyboard: choose and submit a diagnosis");
  await page.focus('input[name="component"][value="r1"]');
  await page.keyboard.press("Space");
  await press("#replace-btn", "Enter");
  check(await stageText() === "Repair complete \u2014 verify output", "keyboard: choose and replace a part");
  await press("#hint-btn", "Space");
  check((await hintTexts()).length === 1, "keyboard: Space opens a hint");
  await press(".lead-toggle .is-black input", "Space");
  check(await checked("active-lead") === "black", "keyboard: Space switches the active lead");
  await press("#reset-btn", "Enter");
  check(await stageText() === "Investigating" && (await historyTexts()).length === 0, "keyboard: Enter on Reset starts the mission over");
  const unreachable = await page.$$eval(
    "#bench button:not([hidden]), #bench a[href], #bench input, #bench [role=button]",
    (els) => els.filter((e) => e.offsetParent !== null || e.closest("svg")).filter((e) => e.tabIndex < 0 && e.type !== "radio").map((e) => e.id || e.className)
  );
  check(unreachable.length === 0, `every bench control can take focus (${unreachable.join(", ") || "none missed"})`);

  // ---------- nothing overlaps, nothing cut off ----------
  for (const [w, hgt] of [[1440, 900], [375, 812]]) {
    await page.setViewportSize({ width: w, height: hgt });
    await page.waitForTimeout(300);
    const problems = await page.evaluate(() => {
      const sel = "#bench .btn, #bench .ticket, #bench .seg label, #bench .choice-row label, #bench .drawer, #bench .lead-toggle label, #bench .link-btn, #bench .tp .tp-pad, #bench .part .part-hit, #bench .icon-btn";
      const boxes = [...document.querySelectorAll(sel)]
        .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden")
        .map((e) => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0);
      const out = [];
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].r, b = boxes[j].r;
          const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (x > 1 && y > 1 && !boxes[i].e.contains(boxes[j].e) && !boxes[j].e.contains(boxes[i].e)) {
            out.push(`overlap: ${boxes[i].e.textContent.trim().slice(0, 20)} / ${boxes[j].e.textContent.trim().slice(0, 20)}`);
          }
        }
      }
      for (const { e } of boxes) {
        if (e.closest("svg")) continue;
        if (e.scrollWidth > e.clientWidth + 1) out.push(`cut off: ${e.textContent.trim().slice(0, 30)}`);
      }
      return out;
    });
    check(problems.length === 0, `no overlapping or cut-off controls at ${w}px ${problems.length ? JSON.stringify(problems) : ""}`);
  }

  // ---------- storage blocked or corrupted ----------
  const blocked = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  watch(blocked);
  await blocked.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("The operation is insecure.", "SecurityError"); } });
  });
  await blocked.goto("http://localhost:8123/", { waitUntil: "networkidle" });
  check(await blocked.isVisible("#storage-notice") && (await blocked.textContent("#storage-notice")).startsWith("This browser isn't letting CircuitCoach save anything"), "blocked storage shows a notice");
  await blocked.click('.tp[data-point="B"] .tp-pad');
  check(await blocked.textContent("#meter-reading") === "8.00", "and the bench keeps working");
  await blocked.close();

  const corrupt = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  watch(corrupt);
  await corrupt.addInitScript(() => localStorage.setItem("circuitcoach.progress", "{oops this is not json"));
  await corrupt.goto("http://localhost:8123/", { waitUntil: "networkidle" });
  check(await corrupt.textContent("#storage-notice") === "Your saved progress couldn't be read, so it was cleared.", "corrupted save shows a notice");
  check(await corrupt.textContent("#progress-text") === "0 of 3 missions completed.", "and starts from zero");
  await corrupt.close();

  // ---------- reduced motion ----------
  const rm = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  watch(rm);
  await rm.goto("http://localhost:8123/", { waitUntil: "networkidle" });
  check(await rm.$eval(".hud-tl p", (e) => getComputedStyle(e).opacity) === "1" && await rm.$eval(".chapter-no", (e) => getComputedStyle(e).opacity) === "1", "reduced motion: HUD and chapter text are simply there");
  await rm.waitForFunction(() => document.querySelector(".world-stage").dataset.renderer, null, { timeout: 8000 });
  await rm.$eval('.chapter[data-step="3"]', (e) => e.scrollIntoView({ block: "start" }));
  await rm.waitForTimeout(400);
  const rmState = await rm.$eval(".world-stage", (e) => ({ step: e.dataset.step, value: document.getElementById("world-readout").textContent, renderer: e.dataset.renderer, frames: e.dataset.frames }));
  check(rmState.step === "3" && rmState.value === "-8.00 V", `reduced motion: chapters still change the board and the readout (${rmState.value})`);
  if (rmState.renderer === "webgl") {
    await rm.waitForTimeout(800);
    const still = await rm.$eval(".world-stage", (e) => e.dataset.frames);
    check(Number(still) > 0 && still === rmState.frames, `reduced motion: the 3D world only draws when something changes (frames held at ${still})`);
  }
  await rm.$eval("#bench", (e) => e.scrollIntoView());
  await rm.click('.tp[data-point="B"] .tp-pad');
  check(await rm.textContent("#meter-reading") === "8.00", "reduced motion: reading is immediate");

  // ---------- libraries blocked ----------
  const nolib = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  watch(nolib, { ignoreResources: true });
  await nolib.route("**/vendor/*.js", (r) => r.abort());
  await nolib.goto("http://localhost:8123/", { waitUntil: "load" });
  await nolib.waitForTimeout(300);
  await nolib.$eval('.chapter[data-step="2"]', (e) => e.scrollIntoView({ block: "start" }));
  await nolib.waitForTimeout(400);
  const nolibState = await nolib.$eval(".world-stage", (e) => ({ step: e.dataset.step, value: document.getElementById("world-readout").textContent }));
  check(nolibState.step === "2" && nolibState.value === "8.00 V", `without GSAP: chapters still step (${nolibState.value})`);
  check(await nolib.$eval("h1", (e) => getComputedStyle(e).opacity) === "1" && await nolib.$eval(".hud-tr p", (e) => getComputedStyle(e).opacity) === "1", "without GSAP: the HUD is visible");
  await nolib.click('.tp[data-point="B"] .tp-pad');
  await nolib.waitForTimeout(260);
  check(await nolib.textContent("#meter-reading") === "8.00", "without GSAP: the bench works");

  // ---------- app.js can't load: the page says so ----------
  const broken = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  watch(broken, { ignoreResources: true });
  await broken.route("**/app.js", (r) => r.abort());
  await broken.goto("http://localhost:8123/", { waitUntil: "load" });
  check(!(await broken.isVisible("#boot-notice")), "the \"didn't start\" notice stays hidden for the first few seconds");
  await broken.waitForTimeout(3400);
  check(await broken.isVisible("#boot-notice") && (await broken.textContent("#boot-notice")).startsWith("The bench didn't start."), "if the bench never starts, the notice explains how to open it properly");
  await broken.close();

  // ---------- no WebGL: the flat vector board ----------
  const flat = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  watch(flat);
  const threeRequests = [];
  flat.on("request", (r) => r.url().includes("/vendor/three/") && threeRequests.push(r.url()));
  await flat.goto("http://localhost:8123/?nowebgl", { waitUntil: "networkidle" });
  await flat.waitForFunction(() => document.querySelector(".world-stage").dataset.renderer === "fallback", null, { timeout: 4000 });
  check(await flat.$eval(".world-fallback", (e) => getComputedStyle(e).display) === "grid" && await flat.$eval(".world-canvas", (e) => getComputedStyle(e).display) === "none", "no WebGL: the flat board takes the canvas's place");
  check(threeRequests.length === 0, "no WebGL: Three.js is never downloaded");
  check(await flat.$eval(".callouts", (e) => getComputedStyle(e).display) === "none", "no WebGL: the 3D callouts stay hidden");
  const fb0 = await box(".world-fallback .model-card", flat);
  await flat.mouse.move(fb0.x + fb0.w / 2, fb0.y + fb0.h / 2);
  await flat.mouse.down();
  await flat.mouse.move(fb0.x + fb0.w / 2 + 140, fb0.y + fb0.h / 2, { steps: 10 });
  await flat.waitForTimeout(400);
  const spun = await flat.evaluate(() => window.gsap.getProperty(".world-fallback .model-spin", "rotationY"));
  check(Math.abs(spun) > 20, `no WebGL: dragging still spins the flat board (${spun.toFixed(1)}°)`);
  await flat.mouse.up();
  await flat.waitForTimeout(1500);
  const settled = await flat.evaluate(() => window.gsap.getProperty(".world-fallback .model-spin", "rotationY"));
  check(Math.abs(settled) < 1, `and springs back when you let go (${settled.toFixed(2)}°)`);
  await flat.$eval('.chapter[data-step="2"]', (e) => e.scrollIntoView({ block: "start" }));
  await flat.waitForTimeout(1200);
  const flatStep = await flat.$eval(".world-fallback .model", (e) => ({ step: e.dataset.step, value: e.querySelector(".chip-value").textContent }));
  check(flatStep.step === "2" && flatStep.value === "8.00 V", `no WebGL: the flat board follows the chapters (${JSON.stringify(flatStep)})`);
  if (SHOTS) await flat.screenshot({ path: OUT + "/world-flat.png" });
  await flat.close();

  check(outside.length === 0, `zero requests outside localhost ${outside.length ? JSON.stringify(outside) : "(fonts, scripts and styles are all local)"}`);
  check(errors.length === 0, "no console/page errors " + JSON.stringify(errors));
  await browser.close();
  server.close();
  console.log(fails ? `${fails} FAILED` : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
