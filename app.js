// app.js (Sid)
// Glues the mission tabs, schematic, meter, diagnosis, repairs and history together.
// The rules live in missions.js and the physics in circuit.js. This file keeps one
// `attempt` object, passes it through those functions, and draws whatever comes back.

import {
  missions,
  getHint,
  hintAt,
  PART_LABELS,
  REPAIRED_PROMPT,
  partValue,
  repairEventText,
  startAttempt,
  submitDiagnosis,
  applyRepair,
  recordReading,
  recordHint,
  completionStatus,
  isMissionComplete,
  missionStage,
  STAGES,
  NEGATIVE_READING,
  buildMissionReview
} from "./missions.js";
import { INTENDED, measureVoltage, isCircuitHealthy, getTelemetry, generateRandomFault } from "./circuit.js";
import { emptyProgress, loadProgress, saveProgress, recordCompletion, clearProgress, progressSummary } from "./progress.js";

const TARGET = measureVoltage(INTENDED, "B", "C"); // 6.00 V on a healthy board
const HEALTHY = getTelemetry(INTENDED);

// What the inspector says about each part. Only spec values, never the real ones.
const PART_INFO = {
  battery: {
    name: "BT1, battery",
    rating: "9 V DC source",
    role: `Powers the whole divider. A is its + terminal and C is its − terminal, so A to C should read ${HEALTHY.supply.toFixed(2)} V.`
  },
  r1: {
    name: "R1",
    rating: "100 Ω carbon film",
    role: `Upper divider resistor, between A and B. On a healthy board it drops ${HEALTHY.dropR1.toFixed(2)} V with ${HEALTHY.currentMilliamps.toFixed(0)} mA flowing.`
  },
  r2: {
    name: "R2",
    rating: "200 Ω carbon film",
    role: `Lower divider resistor, between B and C. The voltage across it is the output: ${HEALTHY.dropR2.toFixed(2)} V with ${HEALTHY.currentMilliamps.toFixed(0)} mA flowing.`
  }
};

// What each pair of points is actually across, listed top-down (A is highest).
const ACROSS = { AB: "across R1", BC: "across R2, the output", AC: "across the battery" };

const $ = (id) => document.getElementById(id);

const els = {
  tickets: $("mission-tabs"),
  kicker: $("mission-kicker"),
  title: $("mission-title"),
  desc: $("mission-desc"),
  practiceBar: $("practice-bar"),
  streakText: $("streak-text"),
  newFaultBtn: $("new-fault-btn"),
  pcb: $("pcb"),
  battery: $("battery"),
  dropR1: $("drop-r1"),
  dropR2: $("drop-r2"),
  probes: { red: $("red-probe"), black: $("black-probe") },
  inspector: $("inspector"),
  inspectorName: $("inspector-name"),
  inspectorRating: $("inspector-rating"),
  inspectorRole: $("inspector-role"),
  inspectorSwap: $("inspector-swap"),
  inspectorClose: $("inspector-close"),
  lcd: $("lcd"),
  hold: $("lcd-hold"),
  reading: $("meter-reading"),
  bar: $("lcd-bar"),
  probeLabel: $("probe-label"),
  measureBtn: $("measure-btn"),
  statusLed: $("status-led"),
  statusText: $("status-text"),
  live: $("meter-live"),
  history: $("history"),
  historyEmpty: $("history-empty"),
  logCount: $("log-count"),
  conditions: $("conditions"),
  diagnosisPicker: $("diagnosis-picker"),
  diagnosisBtn: $("diagnosis-btn"),
  diagnosisFeedback: $("diagnosis-feedback"),
  picker: $("component-picker"),
  replaceBtn: $("replace-btn"),
  hintBtn: $("hint-btn"),
  resetBtn: $("reset-btn"),
  hintList: $("hint-list"),
  feedback: $("feedback-box"),
  review: $("review"),
  reviewFault: $("review-fault"),
  reviewRepair: $("review-repair"),
  reviewMeasurements: $("review-measurements"),
  reviewHints: $("review-hints"),
  reviewExplanation: $("review-explanation"),
  reviewTelemetry: $("review-telemetry"),
  reviewNext: $("review-next"),
  leds: $("progress-leds"),
  progressText: $("progress-text"),
  doneBadge: $("done-badge"),
  clearProgress: $("clear-progress"),
  stage: $("stage"),
  latestReading: $("latest-reading"),
  latestAction: $("latest-action"),
  meterNote: $("meter-note"),
  storageNotice: $("storage-notice")
};

const points = [...document.querySelectorAll(".tp")];
const parts = [...document.querySelectorAll(".part")];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let mode = "mission"; // "mission" or "practice"
let missionIndex = 0;
let mission = null; // the mission object on the bench, core or practice
let practiceFault = null;
let attempt = null; // everything about the current try: circuit, diagnosis, repairs, readings, hints
let missionComplete = false;
let hintsShown = 0;
let armed = "red";
let inspecting = null;
let flickerTimer = null;
let streak = 0;
let nextAction = null;
const leads = { red: "A", black: "C" };
let progress = emptyProgress();
let canSave = true;

// ---------- saved progress (progress.js does the storage work) ----------

const isDone = (id) => progress.completedMissionIds.includes(id);

// Non-blocking: a line of text above the bench, nothing to dismiss.
function showStorageNotice(text) {
  if (!text) return;
  els.storageNotice.textContent = text;
  els.storageNotice.hidden = false;
}

// Loads saved progress once at start-up. If storage is blocked or the save is broken,
// progress.js says so and we show its notice; the bench works either way.
function initProgress() {
  const result = loadProgress({ validIds: missions.map((m) => m.id) });
  progress = result.progress;
  canSave = result.canSave;
  showStorageNotice(result.notice);
}

// Saves progress. After the first failed save we stop trying, so the student sees the
// notice once instead of an error on every mission.
function persist() {
  if (!canSave) return;
  const result = saveProgress(progress);
  if (!result.ok) {
    canSave = false;
    showStorageNotice(result.notice);
  }
}

// ---------- small helpers ----------

function playOnce(node, className) {
  node.classList.remove(className);
  void node.getBoundingClientRect(); // restart the animation if it's mid-play
  node.classList.add(className);
  node.addEventListener("animationend", () => node.classList.remove(className), { once: true });
}

// "across R2 (the output)", or "..., leads reversed" when red is on the lower point.
function describePair(red, black) {
  if (red === black) return "both leads on one point";
  const across = ACROSS[[red, black].sort().join("")];
  return red < black ? across : `${across}, leads reversed`;
}

// Makes an SVG node work like a button: click, Enter or Space all run the handler.
function onActivate(node, handler) {
  node.addEventListener("click", handler);
  node.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handler();
    }
  });
}

// The bench announces what happened; other modules (sound, for one) can listen.
// app.js never imports them, so the bench works the same with or without them.
function announce(name, detail = {}) {
  document.dispatchEvent(new CustomEvent(`cc:${name}`, { detail }));
}

// Tiny element builder for the history, review and tabs.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// If the control someone just used got disabled, move focus somewhere sensible.
function rescueFocus(target) {
  const active = document.activeElement;
  if (!active || active === document.body || active.disabled || active.closest("fieldset:disabled")) target.focus();
}

// ---------- tabs + progress ----------

function buildTabs() {
  missions.forEach((m, index) => {
    const btn = makeTab(() => loadMission(index));
    btn.append(el("span", "ticket-num", String(m.id)), el("span", "ticket-name", m.title), el("span", "ticket-check", "✓"));
    btn.lastChild.setAttribute("aria-hidden", "true");
    els.leds.append(el("span", "progress-led"));
  });
  const practice = makeTab(() => loadPractice(false));
  practice.classList.add("ticket-practice");
  practice.append(el("span", "ticket-name", "Practice fault"));
}

function makeTab(onClick) {
  const li = el("li");
  const btn = el("button", "ticket");
  btn.type = "button";
  btn.addEventListener("click", onClick);
  li.append(btn);
  els.tickets.append(li);
  return btn;
}

function updateTabs() {
  const tabs = [...els.tickets.querySelectorAll(".ticket")];
  tabs.forEach((btn, index) => {
    const m = missions[index];
    if (m) {
      const isFixed = isDone(m.id);
      btn.classList.toggle("is-fixed", isFixed);
      btn.setAttribute("aria-current", String(mode === "mission" && index === missionIndex));
      btn.setAttribute("aria-label", `Mission ${m.id}: ${m.title}${isFixed ? ", completed" : ""}`);
    } else {
      btn.setAttribute("aria-current", String(mode === "practice"));
    }
  });
}

function updateProgress() {
  [...els.leds.children].forEach((led, i) => led.classList.toggle("is-lit", isDone(missions[i].id)));
  els.progressText.textContent = progressSummary(progress, missions.length);
  els.doneBadge.hidden = progress.completedMissionIds.length !== missions.length;
  els.streakText.textContent = `Streak ${streak}`;
}

// ---------- leads ----------

function placeProbe(lead, animate = true) {
  const probe = els.probes[lead];
  const pad = points.find((p) => p.dataset.point === leads[lead]);
  if (!animate) probe.style.transition = "none";
  probe.style.transform = `translate(${pad.dataset.x}px, ${pad.dataset.y}px)`;
  if (!animate) {
    void probe.getBoundingClientRect();
    probe.style.transition = "";
  }
}

function syncLeadUI() {
  for (const lead of ["red", "black"]) {
    document.querySelector(`input[name="${lead}-point"][value="${leads[lead]}"]`).checked = true;
  }
  document.querySelector(`input[name="active-lead"][value="${armed}"]`).checked = true;
  points.forEach((p) => {
    p.classList.toggle("has-red", p.dataset.point === leads.red);
    p.classList.toggle("has-black", p.dataset.point === leads.black);
    p.setAttribute("aria-label", `Point ${p.dataset.point}, ${p.dataset.name}. Puts the ${armed} lead here and measures.`);
  });
}

function setArmed(lead) {
  armed = lead;
  syncLeadUI();
}

// Moves one lead to a point. The old number is cleared so the meter never shows a
// reading that doesn't match where the leads are.
function moveLead(lead, point) {
  if (leads[lead] === point) return;
  leads[lead] = point;
  announce("probe", { lead, point });
  placeProbe(lead);
  syncLeadUI();
  clearReading("Leads moved. Press Measure.");
}

// Clicking a node on the schematic moves the active lead there and takes a reading right away.
function clickPoint(point) {
  moveLead(armed, point);
  measure();
}

// ---------- meter ----------

function idleLabel() {
  return `Red on ${leads.red}, black on ${leads.black}.`;
}

function clearReading(message) {
  clearInterval(flickerTimer);
  els.reading.textContent = "--.--";
  els.lcd.classList.add("is-idle");
  els.lcd.classList.remove("is-reading");
  els.hold.classList.remove("on");
  els.bar.style.transform = "scaleX(0)";
  els.probeLabel.textContent = `${idleLabel()} ${message}`;
  els.statusLed.className = "led";
  els.statusText.textContent = "waiting";
  els.meterNote.hidden = true;
  points.forEach((p) => p.classList.remove("is-measured"));
}

function setMeterNote(text, tone) {
  els.meterNote.textContent = text;
  els.meterNote.className = `meter-note is-${tone}`;
  els.meterNote.hidden = false;
}

// A reading circuit.js refused to calculate. The meter says Err, never NaN.
function showReadingError(message) {
  clearInterval(flickerTimer);
  els.reading.textContent = "Err";
  els.lcd.classList.remove("is-idle", "is-reading");
  els.hold.classList.remove("on");
  els.bar.style.transform = "scaleX(0)";
  setMeterNote(message, "error");
  els.latestReading.textContent = "No reading. The meter couldn't calculate that.";
  setAction(message);
  logEvent(`Reading failed: ${message}`, "is-error");
  els.live.textContent = `Reading failed. ${message}`;
}

// The Measure button. missions.js does the work (recordReading calls circuit.js, logs the
// reading and checks whether it verified the output); this function only shows the result:
// the digits, the negative-reading note, the history line and the status at the top.
function measure() {
  const { red, black } = leads;
  const result = recordReading(attempt, red, black);
  attempt = result.attempt;
  if (result.error) {
    showReadingError(result.error);
    return;
  }
  const { value } = result.reading;
  const text = value.toFixed(2);

  els.latestReading.textContent = `Red ${red}, black ${black}: ${text} V`;
  announce("reading", { red, black, value });
  if (value < 0) setMeterNote(NEGATIVE_READING, "info");
  else els.meterNote.hidden = true;

  clearInterval(flickerTimer);
  els.lcd.classList.remove("is-idle");
  els.hold.classList.add("on");
  els.bar.style.transform = `scaleX(${Math.min(Math.abs(value) / 10, 1)})`;
  els.probeLabel.textContent = `${idleLabel()} That's ${describePair(red, black)}.`;
  setStatus(red, black, value);
  logReading(attempt.readings.length, result.reading);
  points.forEach((p) => p.classList.toggle("is-measured", p.dataset.point === red));

  const settle = () => {
    els.reading.textContent = text;
    els.lcd.classList.remove("is-reading");
    els.live.textContent = `Red on ${red}, black on ${black}: ${text} volts${value < 0 ? `. ${NEGATIVE_READING}` : ""}`;
  };

  if (reduceMotion.matches) {
    settle();
  } else {
    // Real meters hunt for a moment before the digits settle.
    let framesLeft = 4;
    els.lcd.classList.add("is-reading");
    flickerTimer = setInterval(() => {
      framesLeft -= 1;
      if (framesLeft === 0) {
        clearInterval(flickerTimer);
        settle();
        return;
      }
      const noise = (Math.random() - 0.5) * 0.6 * (framesLeft / 4);
      els.reading.textContent = (value + noise).toFixed(2);
    }, 45);
  }

  if (result.verification.verified) announce("verified", { value });
  if (result.verification.verified && !missionComplete) {
    const waiting = attempt.diagnosisSubmitted ? "" : " Submit your diagnosis to finish the mission.";
    showFeedback("success", result.verification.title, result.verification.detail + waiting);
  } else if (value < 0) {
    setAction(`Measured ${text} V. ${NEGATIVE_READING}`);
  } else {
    setAction(`Measured ${text} V from ${red} to ${black}.`);
  }
  updateConditions();
  maybeComplete();
}

function setStatus(red, black, value) {
  const pair = red + black;
  if (pair !== "BC" && pair !== "CB") {
    els.statusLed.className = "led is-neutral";
    els.statusText.textContent = "measure B → C";
    return;
  }

  const output = pair === "BC" ? value : -value;
  const diff = output - TARGET;
  const reversed = pair === "CB" ? " (reversed)" : "";

  if (Math.abs(diff) < 0.005) {
    els.statusLed.className = "led is-ok";
    els.statusText.textContent = `on target${reversed}`;
  } else {
    els.statusLed.className = "led is-off";
    els.statusText.textContent = `${Math.abs(diff).toFixed(2)} V ${diff > 0 ? "high" : "low"}${reversed}`;
  }
}

// ---------- measurement history (oldest first, repairs in line) ----------

function addHistory(li) {
  els.history.append(li);
  els.historyEmpty.hidden = true;
  els.history.scrollTop = els.history.scrollHeight;
}

// Renders as "1. Red B, black C: 8.00 V"
function logReading(number, reading) {
  const li = el("li", "log-row");
  const label = el("span", "log-label");
  label.append(`${number}. Red `, el("b", "t-red", reading.red), ", black ", el("b", "t-black", reading.black), ":");
  li.append(label, " ", el("span", "log-v", `${reading.value.toFixed(2)} V`));
  addHistory(li);
  const n = attempt.readings.length;
  els.logCount.textContent = `${n} reading${n === 1 ? "" : "s"}`;
}

function logEvent(text, extraClass = "") {
  addHistory(el("li", `log-event ${extraClass}`.trim(), text));
}

function clearHistory() {
  els.history.replaceChildren();
  els.historyEmpty.hidden = false;
  els.logCount.textContent = "0 readings";
}

// ---------- hints ----------

function updateHintButton() {
  const total = mission.hints.length;
  if (hintsShown === 0) els.hintBtn.textContent = "Stuck? Get a hint";
  else if (hintsShown < total) els.hintBtn.textContent = `Next hint (${hintsShown + 1} of ${total})`;
  else els.hintBtn.textContent = "That's every hint";
}

function showNextHint() {
  const text = mode === "practice" ? hintAt(mission.hints, hintsShown) : getHint(mission.id, hintsShown);

  if (hintsShown < mission.hints.length) {
    els.hintList.append(el("li", "", text));
    hintsShown += 1;
    attempt = recordHint(attempt, mission.hints.length);
    setAction(`Hint ${hintsShown} of ${mission.hints.length} is open below the repair buttons.`);
  } else {
    // Out of hints: the clamp keeps returning the last one, so point back at it.
    playOnce(els.hintList.lastElementChild, "is-again");
  }

  els.hintList.hidden = false;
  updateHintButton();
}

// ---------- feedback ----------

// Whatever just happened, in one line at the top of the bench.
function setAction(text) {
  els.latestAction.textContent = text;
}

function showFeedback(tone, title, body = "") {
  setAction(body ? `${title} ${body}` : title);
  els.feedback.className = `feedback is-${tone}`;
  els.feedback.replaceChildren(el("strong", "feedback-title", title));
  if (body) els.feedback.append(el("p", "", body));
  els.feedback.hidden = false;
}

function hideFeedback() {
  els.feedback.hidden = true;
  els.feedback.replaceChildren();
}

const STAGE_KEYS = Object.fromEntries(Object.entries(STAGES).map(([key, label]) => [label, key]));

function updateConditions() {
  const status = completionStatus(attempt);
  for (const li of els.conditions.children) {
    li.classList.toggle("is-done", status[li.dataset.cond]);
  }
  const stage = missionStage(attempt);
  els.stage.textContent = stage;
  els.stage.dataset.stage = STAGE_KEYS[stage];
}

// ---------- diagnosis ----------

function setDiagnosisLocked(locked) {
  els.diagnosisPicker.disabled = locked;
  els.diagnosisBtn.disabled = locked;
}

// "Submit diagnosis". missions.js decides if it's right; we lock the choice once it is,
// and move focus to Replace so a keyboard user can carry straight on.
function diagnose() {
  if (missionComplete) return;
  const choice = els.diagnosisPicker.querySelector("input:checked")?.value;
  if (!choice) {
    showDiagnosisFeedback("miss", "Pick the part you think is faulty first.");
    return;
  }

  const result = submitDiagnosis(attempt, choice);
  attempt = result.attempt;
  showDiagnosisFeedback(result.correct ? "success" : "miss", result.message);

  if (result.correct) {
    setDiagnosisLocked(true);
    rescueFocus(els.replaceBtn);
  } else if (mode === "practice") {
    resetStreak();
  }
  updateConditions();
  maybeComplete();
}

function showDiagnosisFeedback(tone, text) {
  setAction(text);
  els.diagnosisFeedback.className = `inline-feedback is-${tone}`;
  els.diagnosisFeedback.textContent = text;
  els.diagnosisFeedback.hidden = false;
}

// ---------- schematic state ----------

function updateSchematic() {
  const healthy = isCircuitHealthy(attempt.circuit);
  els.pcb.classList.toggle("is-healthy", healthy);
  if (healthy) {
    const t = getTelemetry(attempt.circuit);
    els.dropR1.textContent = `ΔV ${t.dropR1.toFixed(2)} V`;
    els.dropR2.textContent = `ΔV ${t.dropR2.toFixed(2)} V`;
  }
}

// ---------- inspector ----------

function openInspector(component) {
  const info = PART_INFO[component];
  inspecting = component;
  els.inspectorName.textContent = info.name;
  els.inspectorRating.textContent = info.rating;
  els.inspectorRole.textContent = info.role;
  els.inspectorSwap.disabled = missionComplete;
  parts.forEach((p) => p.classList.toggle("is-selected", p.dataset.part === component));
  els.inspector.hidden = false;
}

function closeInspector() {
  inspecting = null;
  els.inspector.hidden = true;
  parts.forEach((p) => p.classList.remove("is-selected"));
}

// ---------- repairs ----------

function setPartsLocked(locked) {
  els.picker.disabled = locked;
  els.replaceBtn.disabled = locked;
  els.inspectorSwap.disabled = locked;
}

function resetStreak() {
  if (streak === 0) return;
  streak = 0;
  updateProgress();
}

// Swaps one part for its specified value and explains what that did. Every swap clears
// the meter, because the old reading no longer describes this board.
function replacePart(component) {
  if (missionComplete) return;

  if (!component) {
    showFeedback("miss", "Pick a part first.", "Choose the battery, R1 or R2, then hit replace. You can also click a part on the schematic.");
    return;
  }

  const result = applyRepair(attempt, component);
  attempt = result.attempt;

  const partEl = component === "battery" ? els.battery : $(component);
  playOnce(partEl, "is-swapping");
  partEl.classList.add("is-fresh");
  logEvent(repairEventText(component));
  clearReading("Board changed. Measure again.");
  updateSchematic();
  updateConditions();

  const name = PART_LABELS[component];
  const spec = partValue(component, INTENDED);

  if (result.healthy && result.changed) {
    showFeedback("info", REPAIRED_PROMPT);
  } else if (result.healthy) {
    showFeedback("info", "No change.", `${name} was already the specified ${spec}. The board is still repaired, so measure the output again to verify it.`);
  } else if (!result.changed) {
    if (mode === "practice") resetStreak();
    showFeedback("miss", "No change.", `${name} was already the specified ${spec}, so swapping it didn't do anything. The fault is somewhere else.`);
  } else {
    showFeedback("miss", "That part was off, but the board still isn't right.", "Keep measuring. There's another problem.");
  }
}

// ---------- finishing a mission ----------

// Runs after every action. Does nothing until all three conditions are met, then locks
// the board, saves progress (missions only) and shows the review.
function maybeComplete() {
  if (missionComplete || !isMissionComplete(attempt)) return;
  missionComplete = true;
  setDiagnosisLocked(true);
  setPartsLocked(true);

  if (mode === "practice") {
    streak += 1;
    nextAction = () => openTab("practice");
    els.reviewNext.textContent = "New random fault";
  } else if (mode === "mission") {
    // Only now, after all three conditions, does anything get saved.
    progress = recordCompletion(progress, mission.id, attempt.hintsUsed);
    persist();
    const next = nextUnfixed();
    nextAction = next >= 0 ? () => openTab(next) : () => openTab("practice");
    els.reviewNext.textContent = next >= 0 ? `Open mission ${missions[next].id}: ${missions[next].title}` : "Try a practice fault";
  }
  updateTabs();
  updateProgress();
  renderReview();

  els.live.textContent = "Mission complete. Your review is ready.";
  els.review.scrollIntoView({ block: "nearest", behavior: reduceMotion.matches ? "auto" : "smooth" });
  rescueFocus(els.review);
}

// Fills in the five review items from buildMissionReview, plus the telemetry.
function renderReview() {
  const review = buildMissionReview(mission, attempt);
  const others = review.otherSwaps.length
    ? ` You also swapped ${review.otherSwaps.join(" and ")}, which didn't change anything.`
    : "";

  els.reviewFault.textContent = review.faultIdentified;
  els.reviewRepair.textContent = review.repairPerformed + others;
  els.reviewMeasurements.textContent = review.measurements.summary;
  const best = mode === "mission" ? progress.bestHintsByMission[mission.id] : undefined;
  els.reviewHints.textContent = `${review.hintsUsed} of ${mission.hints.length}${best === undefined ? "" : ` (your best: ${best})`}`;
  els.reviewExplanation.textContent = review.explanation;
  els.reviewTelemetry.replaceChildren(...telemetryParts(attempt.circuit));
  els.review.hidden = false;
}

// The numbers behind the readings: one loop current, two drops that add up to the supply.
function telemetryParts(c) {
  const t = getTelemetry(c);
  const list = el("dl");
  for (const [label, value] of [
    ["Loop current", `${t.supply.toFixed(2)} V / ${t.totalOhms} Ω = ${t.currentMilliamps.toFixed(1)} mA`],
    ["Across R1 (A → B)", `${t.dropR1.toFixed(2)} V`],
    ["Across R2 (B → C)", `${t.dropR2.toFixed(2)} V`]
  ]) {
    const row = el("div");
    row.append(el("dt", "", label), el("dd", "", value));
    list.append(row);
  }
  return [
    el("p", "telemetry-title", "Circuit telemetry"),
    list,
    el("p", "telemetry-kvl", `${t.dropR1.toFixed(2)} V + ${t.dropR2.toFixed(2)} V = ${t.supply.toFixed(2)} V, the whole supply.`)
  ];
}

// Next mission that still needs finishing, starting after the current one.
function nextUnfixed() {
  for (let step = 1; step < missions.length; step++) {
    const index = (missionIndex + step) % missions.length;
    if (!isDone(missions[index].id)) return index;
  }
  return -1;
}

// Used by the review's button, which disappears when the board reloads.
function openTab(target) {
  if (target === "practice") loadPractice(true);
  else loadMission(target);
  const tabs = els.tickets.querySelectorAll(".ticket");
  tabs[target === "practice" ? tabs.length - 1 : target].focus();
}

// ---------- loading a board ----------

// Puts a board on the bench and resets everything else: leads back to A and C, empty
// history, no hints, no diagnosis. Used by missions and practice faults alike.
function setupBoard(m) {
  mission = m;
  attempt = startAttempt(m);
  missionComplete = false;
  hintsShown = 0;

  els.kicker.textContent = mode === "practice" ? "Practice mode" : `Mission ${m.id} of ${missions.length}`;
  els.title.textContent = m.title;
  els.desc.textContent = m.description;
  els.practiceBar.hidden = mode !== "practice";
  parts.forEach((p) => p.classList.remove("is-fresh"));

  leads.red = "A";
  leads.black = "C";
  placeProbe("red", false);
  placeProbe("black", false);
  setArmed("red");
  clearReading("Press Measure, or click a node.");
  clearHistory();
  updateSchematic();
  closeInspector();

  els.hintList.replaceChildren();
  els.hintList.hidden = true;
  updateHintButton();

  hideFeedback();
  els.diagnosisFeedback.hidden = true;
  els.review.hidden = true;
  for (const input of document.querySelectorAll('input[name="diagnosis"], input[name="component"]')) input.checked = false;
  setDiagnosisLocked(false);
  setPartsLocked(false);
  updateConditions();
  updateTabs();

  els.latestReading.textContent = "Nothing measured yet.";
  setAction(`${m.title} is on the bench with its original fault. Start by measuring.`);
}

function loadMission(index) {
  mode = "mission";
  missionIndex = index;
  setupBoard(missions[index]);
}

// fresh = true rolls a new fault; false reopens the one you were on (if any).
function loadPractice(fresh) {
  mode = "practice";
  if (fresh || !practiceFault) practiceFault = generateRandomFault();
  setupBoard(practiceFault);
}

// ---------- wiring ----------

points.forEach((p) => onActivate(p, () => clickPoint(p.dataset.point)));
parts.forEach((p) => onActivate(p, () => openInspector(p.dataset.part)));

for (const lead of ["red", "black"]) {
  document.querySelectorAll(`input[name="${lead}-point"]`).forEach((input) => {
    input.addEventListener("change", () => moveLead(lead, input.value));
  });
}

document.querySelectorAll('input[name="active-lead"]').forEach((input) => {
  input.addEventListener("change", () => setArmed(input.value));
});

els.measureBtn.addEventListener("click", measure);
els.diagnosisBtn.addEventListener("click", diagnose);
els.replaceBtn.addEventListener("click", () => replacePart(els.picker.querySelector("input:checked")?.value));
els.inspectorSwap.addEventListener("click", () => {
  els.picker.querySelector(`input[value="${inspecting}"]`).checked = true;
  replacePart(inspecting);
});
els.inspectorClose.addEventListener("click", closeInspector);
els.hintBtn.addEventListener("click", showNextHint);
els.resetBtn.addEventListener("click", () => setupBoard(mission));
els.newFaultBtn.addEventListener("click", () => loadPractice(true));
els.reviewNext.addEventListener("click", () => nextAction?.());
els.clearProgress.addEventListener("click", () => {
  const sure = window.confirm("Clear your saved progress? This removes every completed mission and best hint count. It can't be undone.");
  if (!sure) return;
  const result = clearProgress();
  progress = result.progress;
  streak = 0;
  showStorageNotice(result.notice);
  updateProgress();
  updateTabs();
  setAction("Saved progress cleared.");
});

// ---------- Guide [?] and Specs [S] drawers ----------
// Native <dialog>: it traps focus, closes on Esc, and hands focus back to the button.

const drawers = { guide: $("guide-drawer"), specs: $("specs-drawer") };

// Opens one drawer and closes the other, so only one is ever open.
function openDrawer(name) {
  for (const [key, dialog] of Object.entries(drawers)) {
    if (key !== name && dialog.open) dialog.close();
  }
  if (!drawers[name].open) drawers[name].showModal();
}

$("guide-btn").addEventListener("click", () => openDrawer("guide"));
$("specs-btn").addEventListener("click", () => openDrawer("specs"));
for (const dialog of Object.values(drawers)) {
  dialog.querySelector(".sheet-close").addEventListener("click", () => dialog.close());
  // the sheet's content fills the dialog, so a click that lands on the dialog itself hit the backdrop
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest?.("input[type=text], input[type=search], textarea, [contenteditable]")) return;
  if (event.key === "?") {
    event.preventDefault();
    openDrawer("guide");
  } else if (event.key === "s" || event.key === "S") {
    event.preventDefault();
    openDrawer("specs");
  }
});

// Test hook, only with ?debug in the address: lets tests/browser.cjs load a broken board
// with bad values to check that errors show up on screen. Not reachable otherwise.
if (new URLSearchParams(window.location.search).has("debug")) {
  window.circuitCoach = {
    loadBoard(initialCircuit) {
      mode = "practice";
      setupBoard({ ...missions[0], id: "debug", title: "Test board", initialCircuit });
    }
  };
}

initProgress();
buildTabs();
updateProgress();
loadMission(0);

// Everything above ran without throwing, so the bench is working. Remove the notice in
// index.html that would otherwise tell the user the app didn't start.
document.getElementById("boot-notice")?.remove();
