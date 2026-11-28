// tests/verify.mjs (Sid)
// Run with:  node tests/verify.mjs
//      or:  node tests/verify.mjs --record   (also prints Nikhil's expected vs actual table)
// No test framework, just node:assert and a tiny runner, so it works on any Node 18+.

import assert from "node:assert/strict";
import {
  INTENDED,
  FAULT_TYPES,
  getNodeVoltages,
  measureVoltage,
  repairComponent,
  isCircuitHealthy,
  getTelemetry,
  generateRandomFault
} from "../circuit.js";
import {
  missions,
  getHint,
  hintAt,
  DIAGNOSIS_FEEDBACK,
  REPAIRED_PROMPT,
  repairEventText,
  readingText,
  startAttempt,
  submitDiagnosis,
  applyRepair,
  recordReading,
  recordHint,
  completionStatus,
  isMissionComplete,
  checkOutputVerification,
  buildMissionReview
} from "../missions.js";

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL  ${name}\n        ${err.message}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

const fmt = (v) => v.toFixed(2);
const healthy = { batteryVoltage: 9, r1: 100, r2: 200 };
const byId = (id) => missions.find((m) => m.id === id);

// Small seeded PRNG (mulberry32) so random-fault tests are repeatable.
function seeded(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------

section("Node voltages");

test("healthy board: A = 9, B = 6, C = 0", () => {
  const v = getNodeVoltages(healthy);
  assert.equal(v.A, 9);
  assert.equal(fmt(v.B), "6.00");
  assert.equal(v.C, 0);
});

const expectedNodes = {
  1: { A: "9.00", B: "8.00" },
  2: { A: "9.00", B: "3.00" },
  3: { A: "4.50", B: "3.00" }
};

for (const m of missions) {
  test(`mission ${m.id} (${m.title}): A = ${expectedNodes[m.id].A}, B = ${expectedNodes[m.id].B}, C = 0`, () => {
    const v = getNodeVoltages(m.initialCircuit);
    assert.equal(fmt(v.A), expectedNodes[m.id].A);
    assert.equal(fmt(v.B), expectedNodes[m.id].B);
    assert.equal(v.C, 0);
  });
}

// ---------------------------------------------------------------

section("Probe math (red minus black)");

const bc = { healthy: "6.00", 1: "8.00", 2: "3.00", 3: "3.00" };

test("healthy B → C = 6.00, A → B = 3.00, A → C = 9.00", () => {
  assert.equal(fmt(measureVoltage(healthy, "B", "C")), bc.healthy);
  assert.equal(fmt(measureVoltage(healthy, "A", "B")), "3.00");
  assert.equal(fmt(measureVoltage(healthy, "A", "C")), "9.00");
});

for (const m of missions) {
  test(`mission ${m.id}: B → C = ${bc[m.id]} and C → B = -${bc[m.id]}`, () => {
    assert.equal(fmt(measureVoltage(m.initialCircuit, "B", "C")), bc[m.id]);
    assert.equal(fmt(measureVoltage(m.initialCircuit, "C", "B")), `-${bc[m.id]}`);
  });
}

test("every reversed pair is the negative of the forward pair", () => {
  for (const c of [healthy, ...missions.map((m) => m.initialCircuit)]) {
    for (const [r, b] of [["A", "B"], ["A", "C"], ["B", "C"]]) {
      assert.equal(measureVoltage(c, b, r), -measureVoltage(c, r, b));
    }
  }
});

test("same point on both leads reads 0.00, never -0.00", () => {
  for (const c of [healthy, ...missions.map((m) => m.initialCircuit)]) {
    for (const p of ["A", "B", "C"]) {
      const v = measureVoltage(c, p, p);
      assert.equal(fmt(v), "0.00");
      assert.equal(Object.is(v, -0), false);
    }
  }
});

test("bad point names throw", () => {
  assert.throws(() => measureVoltage(healthy, "D", "C"));
  assert.throws(() => measureVoltage(healthy, "A", undefined));
});

// ---------------------------------------------------------------

section("Repairs and health check");

test("healthy board passes, one ohm off fails", () => {
  assert.equal(isCircuitHealthy(healthy), true);
  assert.equal(isCircuitHealthy({ ...healthy, r2: 201 }), false);
  assert.equal(isCircuitHealthy({ ...healthy, batteryVoltage: 8.99 }), false);
});

test("repairComponent restores each part to spec", () => {
  assert.deepEqual(repairComponent({ batteryVoltage: 4.5, r1: 1, r2: 2 }, "battery"), { batteryVoltage: 9, r1: 1, r2: 2 });
  assert.deepEqual(repairComponent({ batteryVoltage: 1, r1: 400, r2: 2 }, "r1"), { batteryVoltage: 1, r1: 100, r2: 2 });
  assert.deepEqual(repairComponent({ batteryVoltage: 1, r1: 1, r2: 800 }, "r2"), { batteryVoltage: 1, r1: 1, r2: 200 });
});

test("repairComponent returns a new object and leaves the input alone", () => {
  const before = { batteryVoltage: 9, r1: 100, r2: 800 };
  const after = repairComponent(before, "r2");
  assert.notEqual(after, before);
  assert.equal(before.r2, 800);
});

test("repairComponent rejects unknown parts", () => {
  assert.throws(() => repairComponent(healthy, "r3"));
});

for (const m of missions) {
  test(`mission ${m.id}: only ${m.faultyComponent} fixes it, then B → C = 6.00`, () => {
    for (const comp of ["battery", "r1", "r2"]) {
      const next = repairComponent(m.initialCircuit, comp);
      assert.equal(isCircuitHealthy(next), comp === m.faultyComponent, comp);
      if (comp === m.faultyComponent) assert.equal(fmt(measureVoltage(next, "B", "C")), "6.00");
    }
  });
}

// ---------------------------------------------------------------

section("Telemetry (Ohm's law)");

test("healthy board: 30.0 mA, 3.00 V across R1, 6.00 V across R2", () => {
  const t = getTelemetry(healthy);
  assert.equal(t.currentMilliamps.toFixed(1), "30.0");
  assert.equal(fmt(t.dropR1), "3.00");
  assert.equal(fmt(t.dropR2), "6.00");
});

test("drops always add up to the supply (KVL)", () => {
  for (const c of [healthy, ...missions.map((m) => m.initialCircuit)]) {
    const t = getTelemetry(c);
    assert.ok(Math.abs(t.dropR1 + t.dropR2 - t.supply) < 1e-9);
  }
});

test("telemetry drops match what the meter reads", () => {
  for (const c of [healthy, ...missions.map((m) => m.initialCircuit)]) {
    const t = getTelemetry(c);
    assert.equal(fmt(t.dropR1), fmt(measureVoltage(c, "A", "B")));
    assert.equal(fmt(t.dropR2), fmt(measureVoltage(c, "B", "C")));
  }
});

// ---------------------------------------------------------------

section("Missions and hints");

test("each mission has the required keys and three hints", () => {
  for (const m of missions) {
    for (const key of ["id", "title", "description", "initialCircuit", "faultyComponent", "hints", "explanation"]) {
      assert.ok(key in m, `mission ${m.id} missing ${key}`);
    }
    assert.equal(m.hints.length, 3);
  }
});

test("core mission data is unchanged", () => {
  assert.deepEqual(byId(1).initialCircuit, { batteryVoltage: 9, r1: 100, r2: 800 });
  assert.deepEqual(byId(2).initialCircuit, { batteryVoltage: 9, r1: 400, r2: 200 });
  assert.deepEqual(byId(3).initialCircuit, { batteryVoltage: 4.5, r1: 100, r2: 200 });
  assert.deepEqual(missions.map((m) => m.faultyComponent), ["r2", "r1", "battery"]);
});

test("getHint steps 0, 1, 2 and clamps at both ends", () => {
  for (const m of missions) {
    assert.equal(getHint(m.id, 0), m.hints[0]);
    assert.equal(getHint(m.id, 1), m.hints[1]);
    assert.equal(getHint(m.id, 2), m.hints[2]);
    assert.equal(getHint(m.id, 3), m.hints[2]);
    assert.equal(getHint(m.id, 99), m.hints[2]);
    assert.equal(getHint(m.id, -1), m.hints[0]);
    assert.equal(getHint(m.id, NaN), m.hints[0]);
  }
});

test("hintAt clamps the same way for practice hints", () => {
  const hints = ["one", "two", "three"];
  assert.equal(hintAt(hints, 5), "three");
  assert.equal(hintAt(hints, 1.7), "two");
});

test("getHint throws for a mission that doesn't exist", () => {
  assert.throws(() => getHint(42, 0));
});

// ---------------------------------------------------------------

section("Random practice faults");

test("every value in the fault table moves B → C at least 0.50 V off 6.00", () => {
  for (const type of FAULT_TYPES) {
    for (const value of type.values) {
      const key = type.component === "battery" ? "batteryVoltage" : type.component;
      const c = { ...INTENDED, [key]: value };
      const off = Math.abs(measureVoltage(c, "B", "C") - 6);
      assert.ok(off >= 0.5, `${type.kind} ${value} is only ${off.toFixed(2)} V off`);
    }
  }
});

test("fault directions match their names (high/low output)", () => {
  for (const type of FAULT_TYPES) {
    for (const value of type.values) {
      const key = type.component === "battery" ? "batteryVoltage" : type.component;
      const out = measureVoltage({ ...INTENDED, [key]: value }, "B", "C");
      const shouldBeHigh = ["battery-high", "r1-low", "r2-high"].includes(type.kind);
      assert.equal(out > 6, shouldBeHigh, `${type.kind} ${value}`);
    }
  }
});

test("2,000 seeded faults: exactly one bad part, only that repair fixes it", () => {
  const rng = seeded(2026);
  for (let i = 0; i < 2000; i++) {
    const f = generateRandomFault(rng);
    const offSpec = ["batteryVoltage", "r1", "r2"].filter((k) => f.initialCircuit[k] !== INTENDED[k]);
    assert.equal(offSpec.length, 1);
    assert.equal(isCircuitHealthy(f.initialCircuit), false);
    for (const comp of ["battery", "r1", "r2"]) {
      assert.equal(isCircuitHealthy(repairComponent(f.initialCircuit, comp)), comp === f.faultyComponent);
    }
  }
});

test("each fault has 3 hints, an explanation with its real reading, and the right outputs", () => {
  const rng = seeded(7);
  for (let i = 0; i < 500; i++) {
    const f = generateRandomFault(rng);
    assert.equal(f.hints.length, 3);
    assert.ok(f.hints.every((h) => typeof h === "string" && h.length > 20));
    assert.equal(f.expectedOutput, 6);
    assert.equal(f.faultyOutput, measureVoltage(f.initialCircuit, "B", "C"));
    assert.ok(f.explanation.includes(`${f.faultyOutput.toFixed(2)} V`), f.explanation);
    assert.ok(!/undefined|NaN/.test(f.hints.join(" ") + f.explanation));
  }
});

test("all six fault kinds show up", () => {
  const rng = seeded(99);
  const seen = new Set();
  for (let i = 0; i < 600; i++) seen.add(generateRandomFault(rng).kind);
  assert.equal(seen.size, FAULT_TYPES.length);
});

test("edge rng values (0, just under 1, 1, NaN) still give a valid fault", () => {
  for (const n of [0, 0.999999, 1, NaN, -3]) {
    const f = generateRandomFault(() => n);
    assert.ok(FAULT_TYPES.some((t) => t.kind === f.kind));
    assert.equal(isCircuitHealthy(repairComponent(f.initialCircuit, f.faultyComponent)), true);
  }
});

test("works with the default Math.random", () => {
  const f = generateRandomFault();
  assert.equal(isCircuitHealthy(repairComponent(f.initialCircuit, f.faultyComponent)), true);
});

// ---------------------------------------------------------------

section("Nikhil's expected vs actual record");

const m1 = byId(1).initialCircuit;
const m2 = byId(2).initialCircuit;
const m3 = byId(3).initialCircuit;

const RECORD = [
  ["Healthy (9 V, 100 Ω, 200 Ω)", healthy, "A", "C", "9.00"],
  ["Healthy (9 V, 100 Ω, 200 Ω)", healthy, "B", "C", "6.00"],
  ["Healthy (9 V, 100 Ω, 200 Ω)", healthy, "A", "B", "3.00"],
  ["Mission 1 (R2 = 800 Ω)", m1, "A", "C", "9.00"],
  ["Mission 1 (R2 = 800 Ω)", m1, "B", "C", "8.00"],
  ["Mission 1 (R2 = 800 Ω)", m1, "A", "B", "1.00"],
  ["Mission 2 (R1 = 400 Ω)", m2, "A", "C", "9.00"],
  ["Mission 2 (R1 = 400 Ω)", m2, "B", "C", "3.00"],
  ["Mission 2 (R1 = 400 Ω)", m2, "A", "B", "6.00"],
  ["Mission 3 (battery = 4.5 V)", m3, "A", "C", "4.50"],
  ["Mission 3 (battery = 4.5 V)", m3, "B", "C", "3.00"],
  ["Mission 3 (battery = 4.5 V)", m3, "A", "B", "1.50"]
];

for (const [label, c, red, black, expected] of RECORD) {
  test(`${label}: ${red} → ${black} = ${expected} V, and ${black} → ${red} = -${expected} V`, () => {
    assert.equal(fmt(measureVoltage(c, red, black)), expected);
    assert.equal(fmt(measureVoltage(c, black, red)), `-${expected}`);
  });
}

test("swapping a part that's already good leaves every mission broken", () => {
  for (const m of missions) {
    for (const comp of ["battery", "r1", "r2"].filter((c) => c !== m.faultyComponent)) {
      assert.equal(isCircuitHealthy(repairComponent(m.initialCircuit, comp)), false, `mission ${m.id} / ${comp}`);
    }
  }
});

test("repairs never touch mission.initialCircuit, so reset always gets the original fault back", () => {
  for (const m of missions) {
    const snapshot = JSON.stringify(m.initialCircuit);
    let a = startAttempt(m);
    for (const comp of ["battery", "r1", "r2"]) a = applyRepair(a, comp).attempt;
    assert.equal(isCircuitHealthy(a.circuit), true);
    assert.equal(JSON.stringify(m.initialCircuit), snapshot);
    assert.deepEqual(startAttempt(m).circuit, m.initialCircuit);
    assert.notEqual(startAttempt(m).circuit, m.initialCircuit);
  }
});

// ---------------------------------------------------------------

section("Diagnosis and repair wording");

test("diagnosis messages match the spec word for word", () => {
  const m = byId(1);
  assert.equal(submitDiagnosis(startAttempt(m), "r1").message, "That diagnosis doesn't match the fault. Check your measurements and try again.");
  assert.equal(submitDiagnosis(startAttempt(m), "r2").message, "Correct diagnosis. Replace the component, then verify the output.");
  assert.equal(DIAGNOSIS_FEEDBACK.correct, "Correct diagnosis. Replace the component, then verify the output.");
});

test("each mission accepts only its own faulty part as the diagnosis", () => {
  for (const m of missions) {
    for (const comp of ["battery", "r1", "r2"]) {
      const r = submitDiagnosis(startAttempt(m), comp);
      assert.equal(r.correct, comp === m.faultyComponent);
      assert.equal(r.attempt.diagnosisSubmitted, comp === m.faultyComponent);
    }
  }
  assert.throws(() => submitDiagnosis(startAttempt(byId(1)), "r9"));
});

test("a wrong diagnosis after a right one doesn't undo it", () => {
  let a = submitDiagnosis(startAttempt(byId(1)), "r2").attempt;
  a = submitDiagnosis(a, "battery").attempt;
  assert.equal(a.diagnosisSubmitted, true);
  assert.equal(a.wrongDiagnoses, 1);
});

test("repair events and readings use the agreed wording", () => {
  assert.equal(repairEventText("battery"), "Battery replaced with its specified 9 V component.");
  assert.equal(repairEventText("r1"), "R1 replaced with its specified 100 Ω component.");
  assert.equal(repairEventText("r2"), "R2 replaced with its specified 200 Ω component.");
  assert.equal(readingText(1, { red: "B", black: "C", value: 8 }), "1. Red B, black C: 8.00 V");
  assert.equal(readingText(12, { red: "C", black: "B", value: -6 }), "12. Red C, black B: -6.00 V");
  assert.equal(REPAIRED_PROMPT, "Circuit repaired. Measure the output to verify your repair.");
});

// ---------------------------------------------------------------

section("Three conditions to finish a mission");

// Runs a list of steps against a fresh attempt: ["diagnose", "r2"], ["repair", "r2"], ["measure", "B", "C"]
function play(mission, steps) {
  let a = startAttempt(mission);
  for (const [kind, x, y] of steps) {
    if (kind === "diagnose") a = submitDiagnosis(a, x).attempt;
    if (kind === "repair") a = applyRepair(a, x).attempt;
    if (kind === "measure") a = recordReading(a, x, y).attempt;
  }
  return a;
}

for (const m of missions) {
  const fault = m.faultyComponent;

  test(`mission ${m.id}: the repair on its own never finishes it`, () => {
    const a = play(m, [["repair", fault]]);
    assert.deepEqual(completionStatus(a), { diagnosis: false, repaired: true, verified: false, complete: false });
  });

  test(`mission ${m.id}: diagnosis + repair still needs the output measured`, () => {
    const a = play(m, [["diagnose", fault], ["repair", fault]]);
    assert.equal(isMissionComplete(a), false);
    assert.equal(completionStatus(a).verified, false);
  });

  test(`mission ${m.id}: repair + verified output still needs the diagnosis`, () => {
    const a = play(m, [["repair", fault], ["measure", "B", "C"]]);
    assert.deepEqual(completionStatus(a), { diagnosis: false, repaired: true, verified: true, complete: false });
  });

  test(`mission ${m.id}: all three, in any order, finishes it`, () => {
    assert.equal(isMissionComplete(play(m, [["diagnose", fault], ["repair", fault], ["measure", "B", "C"]])), true);
    assert.equal(isMissionComplete(play(m, [["repair", fault], ["measure", "C", "B"], ["diagnose", fault]])), true);
  });
}

test("measuring B → C before the repair doesn't count as verifying it", () => {
  const m = byId(1);
  const a = play(m, [["diagnose", "r2"], ["measure", "B", "C"], ["repair", "r2"]]);
  assert.equal(a.outputVerifiedAfterRepair, false);
  assert.equal(isMissionComplete(a), false);
});

test("measuring some other pair after the repair doesn't verify the output", () => {
  const m = byId(1);
  for (const [r, b] of [["A", "C"], ["A", "B"], ["B", "B"], ["C", "A"]]) {
    const a = play(m, [["diagnose", "r2"], ["repair", "r2"], ["measure", r, b]]);
    assert.equal(a.outputVerifiedAfterRepair, false, `${r} → ${b}`);
  }
});

test("another swap after verifying resets condition 3 until the output is measured again", () => {
  const m = byId(1);
  let a = play(m, [["diagnose", "r2"], ["repair", "r2"], ["measure", "B", "C"]]);
  assert.equal(isMissionComplete(a), true);
  a = applyRepair(a, "r1").attempt; // swap a good part after the fact
  assert.equal(isCircuitHealthy(a.circuit), true);
  assert.equal(a.outputVerifiedAfterRepair, false);
  assert.equal(isMissionComplete(a), false);
  a = recordReading(a, "B", "C").attempt;
  assert.equal(isMissionComplete(a), true);
});

test("a wrong swap reports no change and leaves the board broken", () => {
  const r = applyRepair(startAttempt(byId(2)), "r2");
  assert.equal(r.changed, false);
  assert.equal(r.healthy, false);
  const fix = applyRepair(r.attempt, "r1");
  assert.equal(fix.changed, true);
  assert.equal(fix.healthy, true);
});

// ---------------------------------------------------------------

section("Output verification in both directions");

test("red B, black C on a healthy board: +6.00 V, positive polarity explained", () => {
  const v = checkOutputVerification(healthy, "B", "C", measureVoltage(healthy, "B", "C"));
  assert.equal(v.verified, true);
  assert.equal(v.polarity, "positive");
  assert.ok(v.message.startsWith("Output verified: +6.00 V."));
  assert.ok(v.message.includes("Red is on B") && v.message.includes("black is on C"));
});

test("red C, black B on a healthy board: -6.00 V, reversed leads explained, still 6.00 V across the output", () => {
  const v = checkOutputVerification(healthy, "C", "B", measureVoltage(healthy, "C", "B"));
  assert.equal(v.verified, true);
  assert.equal(v.polarity, "negative");
  assert.ok(v.message.startsWith("Output verified: -6.00 V."));
  assert.ok(v.message.includes("reversed") && v.message.includes("still 6.00 V"));
});

test("no verification on a broken board, even across B and C", () => {
  for (const m of missions) {
    for (const [r, b] of [["B", "C"], ["C", "B"]]) {
      assert.equal(checkOutputVerification(m.initialCircuit, r, b, measureVoltage(m.initialCircuit, r, b)).verified, false);
    }
  }
});

// ---------------------------------------------------------------

section("Mission review (5 items)");

const EXPECTED_FAULT = {
  1: "R2 (800 Ω instead of 200 Ω)",
  2: "R1 (400 Ω instead of 100 Ω)",
  3: "Battery (4.5 V instead of 9 V)"
};

for (const m of missions) {
  test(`mission ${m.id}: review has all five items with the right content`, () => {
    let a = startAttempt(m);
    a = recordReading(a, "A", "C").attempt;
    a = recordReading(a, "B", "C").attempt;
    a = recordHint(a);
    a = recordHint(a);
    a = submitDiagnosis(a, m.faultyComponent).attempt;
    a = applyRepair(a, m.faultyComponent).attempt;
    a = recordReading(a, "B", "C").attempt;
    assert.equal(isMissionComplete(a), true);

    const review = buildMissionReview(m, a);
    assert.equal(review.faultIdentified, EXPECTED_FAULT[m.id]);
    assert.equal(review.repairPerformed, repairEventText(m.faultyComponent));
    assert.equal(review.measurements.count, 3);
    assert.ok(review.measurements.summary.startsWith("3 readings."));
    assert.ok(review.measurements.summary.includes("After: B → C 6.00 V."));
    assert.equal(review.hintsUsed, 2);
    assert.equal(review.explanation, m.explanation);
  });
}

test("review splits readings into before and after the repair", () => {
  const m = byId(1);
  const a = play(m, [["measure", "B", "C"], ["measure", "A", "C"], ["measure", "B", "C"], ["diagnose", "r2"], ["repair", "r2"], ["measure", "C", "B"]]);
  const { summary, count } = buildMissionReview(m, a).measurements;
  assert.equal(count, 4);
  assert.equal(summary, "4 readings. Before the repair: B → C 8.00 V, A → C 9.00 V. After: C → B -6.00 V.");
});

test("review mentions swaps that didn't change anything", () => {
  const m = byId(3);
  const a = play(m, [["diagnose", "battery"], ["repair", "r1"], ["repair", "battery"], ["measure", "B", "C"]]);
  assert.deepEqual(buildMissionReview(m, a).otherSwaps, ["R1"]);
});

test("hint count stops at the number of hints", () => {
  let a = startAttempt(byId(1));
  for (let i = 0; i < 6; i++) a = recordHint(a, 3);
  assert.equal(a.hintsUsed, 3);
});

test("practice faults go through the same three conditions and review", () => {
  const rng = seeded(31);
  for (let i = 0; i < 200; i++) {
    const f = generateRandomFault(rng);
    const a = play(f, [["repair", f.faultyComponent], ["measure", "B", "C"]]);
    assert.equal(isMissionComplete(a), false);
    const done = submitDiagnosis(a, f.faultyComponent).attempt;
    assert.equal(isMissionComplete(done), true);
    const review = buildMissionReview(f, done);
    assert.ok(/^(Battery|R1|R2) \(.+ instead of .+\)$/.test(review.faultIdentified), review.faultIdentified);
  }
});

// ---------------------------------------------------------------

section("Input checks (Nikhil)");

const { validateCircuit, validatePoints, safeMeasure, CircuitError } = await import("../circuit.js");

test("bad probe points give a readable error, never a number", () => {
  for (const [red, black] of [["D", "C"], ["A", undefined], [null, "B"], ["", "C"], ["a", "C"], [1, "C"]]) {
    const r = safeMeasure(healthy, red, black);
    assert.equal(r.ok, false, `${red}/${black}`);
    assert.ok(r.error.includes("probe"), r.error);
  }
  assert.equal(validatePoints("A", "C").length, 0);
});

test("missing, non-numeric, zero and negative part values are all caught", () => {
  const cases = [
    [{ r1: 100, r2: 200 }, "Battery voltage is missing."],
    [{ batteryVoltage: "9", r1: 100, r2: 200 }, 'Battery voltage has to be a number. Got "9".'],
    [{ batteryVoltage: 9, r1: NaN, r2: 200 }, "R1 has to be a number. Got NaN."],
    [{ batteryVoltage: 9, r1: Infinity, r2: 200 }, "R1 has to be a number. Got Infinity."],
    [{ batteryVoltage: 9, r1: 100, r2: 0 }, "R2 has to be more than 0 Ω. It's set to 0 Ω."],
    [{ batteryVoltage: -9, r1: 100, r2: 200 }, "Battery voltage has to be more than 0 V. It's set to -9 V."],
    [{ batteryVoltage: 9, r1: -100, r2: 200 }, "R1 has to be more than 0 Ω. It's set to -100 Ω."]
  ];
  for (const [circuit, message] of cases) {
    assert.deepEqual(validateCircuit(circuit), [message]);
    const r = safeMeasure(circuit, "B", "C");
    assert.equal(r.ok, false);
    assert.equal(r.error, message);
  }
  assert.deepEqual(validateCircuit(null), ["There's no circuit to measure."]);
});

test("measureVoltage, getNodeVoltages and getTelemetry throw a CircuitError on bad input", () => {
  const bad = { batteryVoltage: 9, r1: 0, r2: 0 };
  assert.throws(() => measureVoltage(bad, "B", "C"), CircuitError);
  assert.throws(() => getNodeVoltages(bad), CircuitError);
  assert.throws(() => getTelemetry(bad), CircuitError);
});

test("a valid reading is always a finite number, and reversed leads stay negative", () => {
  for (const c of [healthy, ...missions.map((m) => m.initialCircuit)]) {
    for (const red of ["A", "B", "C"]) {
      for (const black of ["A", "B", "C"]) {
        const r = safeMeasure(c, red, black);
        assert.equal(r.ok, true);
        assert.ok(Number.isFinite(r.value));
      }
    }
  }
  assert.equal(safeMeasure(byId(1).initialCircuit, "C", "B").value, -8);
});

test("recordReading turns a bad board into { error } and records nothing", () => {
  const a = startAttempt({ ...byId(1), initialCircuit: { batteryVoltage: 9, r1: 100, r2: -5 } });
  const r = recordReading(a, "B", "C");
  assert.equal(r.error, "R2 has to be more than 0 Ω. It's set to -5 Ω.");
  assert.equal(r.attempt.readings.length, 0);
});

test("mission initialCircuits are frozen and survive repairs, resets and switching", () => {
  const before = JSON.stringify(missions.map((m) => m.initialCircuit));
  for (const m of missions) {
    assert.ok(Object.isFrozen(m.initialCircuit));
    assert.throws(() => { "use strict"; m.initialCircuit.r2 = 1; }, TypeError);
  }
  // play every mission, "switch away", come back, reset, repeat
  for (let round = 0; round < 3; round++) {
    for (const m of missions) {
      let a = startAttempt(m);
      for (const part of ["battery", "r1", "r2"]) a = applyRepair(a, part).attempt;
      a.circuit.r1 = 12345; // even scribbling on the attempt's copy can't reach the mission
      assert.notEqual(startAttempt(m).circuit.r1, 12345);
    }
  }
  assert.equal(JSON.stringify(missions.map((m) => m.initialCircuit)), before);
  assert.ok(Object.isFrozen(generateRandomFault(seeded(5)).initialCircuit));
});

// ---------------------------------------------------------------

section("Stage labels and the negative-reading note");

const { missionStage, STAGES, NEGATIVE_READING } = await import("../missions.js");

test("stage labels match the spec exactly", () => {
  assert.deepEqual(Object.values(STAGES), ["Investigating", "Diagnosis correct", "Repair complete — verify output", "Mission complete"]);
  assert.equal(NEGATIVE_READING, "The red probe is at a lower voltage than the black probe.");
});

test("stage follows the attempt through a mission", () => {
  const m = byId(1);
  let a = startAttempt(m);
  assert.equal(missionStage(a), "Investigating");
  a = recordReading(a, "B", "C").attempt;
  assert.equal(missionStage(a), "Investigating");
  a = submitDiagnosis(a, "r1").attempt;
  assert.equal(missionStage(a), "Investigating");
  a = submitDiagnosis(a, "r2").attempt;
  assert.equal(missionStage(a), "Diagnosis correct");
  a = applyRepair(a, "r2").attempt;
  assert.equal(missionStage(a), "Repair complete — verify output");
  a = recordReading(a, "B", "C").attempt;
  assert.equal(missionStage(a), "Mission complete");
});

test("repair before diagnosis: verify-output stage, then complete once diagnosed", () => {
  const m = byId(3);
  let a = applyRepair(startAttempt(m), "battery").attempt;
  assert.equal(missionStage(a), "Repair complete — verify output");
  a = recordReading(a, "C", "B").attempt;
  assert.equal(missionStage(a), "Investigating"); // checked, but nobody has named the fault yet
  a = submitDiagnosis(a, "battery").attempt;
  assert.equal(missionStage(a), "Mission complete");
});

// ---------------------------------------------------------------

section("Saved progress (progress.js)");

const P = await import("../progress.js");

// A stand-in for localStorage. `blocked` makes every call throw, like a locked-down browser.
function fakeStorage({ blocked = false, blockWrites = false, initial = {} } = {}) {
  const data = { ...initial };
  const guard = () => { if (blocked) throw new Error("SecurityError: storage is disabled"); };
  return {
    data,
    getItem: (k) => (guard(), k in data ? data[k] : null),
    setItem: (k, v) => { guard(); if (blockWrites) throw new Error("QuotaExceededError"); data[k] = String(v); },
    removeItem: (k) => (guard(), delete data[k])
  };
}
const ids = missions.map((m) => m.id);

test("fresh storage loads empty, versioned progress", () => {
  const r = P.loadProgress({ storage: fakeStorage(), validIds: ids });
  assert.deepEqual(r.progress, { version: 1, completedMissionIds: [], bestHintsByMission: {} });
  assert.equal(r.canSave, true);
  assert.equal(r.notice, null);
  assert.equal(P.progressSummary(r.progress, 3), "0 of 3 missions completed.");
});

test("save then load gives back the same record", () => {
  const store = fakeStorage();
  let progress = P.recordCompletion(P.emptyProgress(), 2, 1);
  progress = P.recordCompletion(progress, 1, 3);
  assert.equal(P.saveProgress(progress, { storage: store }).ok, true);
  const saved = JSON.parse(store.data[P.STORAGE_KEY]);
  assert.deepEqual(saved, { version: 1, completedMissionIds: [1, 2], bestHintsByMission: { 1: 3, 2: 1 } });
  assert.deepEqual(P.loadProgress({ storage: store, validIds: ids }).progress, saved);
  assert.equal(P.progressSummary(saved, 3), "2 of 3 missions completed.");
});

test("best hint count only ever goes down", () => {
  let p = P.recordCompletion(P.emptyProgress(), 1, 2);
  assert.equal(p.bestHintsByMission[1], 2);
  p = P.recordCompletion(p, 1, 3); // worse run
  assert.equal(p.bestHintsByMission[1], 2);
  p = P.recordCompletion(p, 1, 2); // same
  assert.equal(p.bestHintsByMission[1], 2);
  p = P.recordCompletion(p, 1, 0); // better
  assert.equal(p.bestHintsByMission[1], 0);
  assert.deepEqual(p.completedMissionIds, [1]);
  assert.throws(() => P.recordCompletion(p, 1, -1));
});

test("recordCompletion doesn't change the object it's given", () => {
  const p = P.emptyProgress();
  const next = P.recordCompletion(p, 1, 1);
  assert.notEqual(next, p);
  assert.deepEqual(p.completedMissionIds, []);
});

test("corrupted JSON resets to empty and says so", () => {
  for (const junk of ["{not json", "[]", "null", '"hello"', '{"version":99,"completedMissionIds":[1]}', '{"version":1}']) {
    const r = P.loadProgress({ storage: fakeStorage({ initial: { [P.STORAGE_KEY]: junk } }), validIds: ids });
    assert.deepEqual(r.progress, P.emptyProgress(), junk);
    assert.equal(r.notice, P.NOTICES.reset);
  }
});

test("unknown ids and silly hint counts are dropped, not trusted", () => {
  const raw = JSON.stringify({ version: 1, completedMissionIds: [3, 1, 1, 99, "2"], bestHintsByMission: { 1: 2, 3: -4, 99: 0 } });
  const r = P.loadProgress({ storage: fakeStorage({ initial: { [P.STORAGE_KEY]: raw } }), validIds: ids });
  assert.deepEqual(r.progress, { version: 1, completedMissionIds: [1, 3], bestHintsByMission: { 1: 2 } });
});

test("blocked storage: loading still works, with a notice and no saving", () => {
  const store = fakeStorage({ blocked: true });
  const r = P.loadProgress({ storage: store, validIds: ids });
  assert.deepEqual(r.progress, P.emptyProgress());
  assert.equal(r.canSave, false);
  assert.equal(r.notice, P.NOTICES.blocked);
  assert.deepEqual(P.saveProgress(P.emptyProgress(), { storage: store }), { ok: false, notice: P.NOTICES.blocked });
  assert.equal(P.clearProgress({ storage: store }).ok, false);
});

test("storage that reads fine but refuses writes is reported on save", () => {
  const r = P.saveProgress(P.emptyProgress(), { storage: fakeStorage({ blockWrites: true }) });
  assert.equal(r.ok, false);
  assert.equal(r.notice, P.NOTICES.blocked);
});

test("clearProgress removes the record", () => {
  const store = fakeStorage();
  P.saveProgress(P.recordCompletion(P.emptyProgress(), 1, 0), { storage: store });
  const r = P.clearProgress({ storage: store });
  assert.equal(r.ok, true);
  assert.equal(store.data[P.STORAGE_KEY], undefined);
  assert.deepEqual(P.loadProgress({ storage: store, validIds: ids }).progress, P.emptyProgress());
});

// ---------------------------------------------------------------

section("3D story data (scene-data.js)");

const SD = await import("../scene-data.js");

test("the four chapter labels are worked out from the circuit, not typed in", () => {
  assert.deepEqual(
    SD.CHAPTERS.map((c) => c.label),
    ["01 / NOMINAL 9.00 V", "02 / OVER-VOLTAGE 8.00 V", "03 / POLARITY -8.00 V", "04 / CALIBRATION 6.00 V"]
  );
  const broken = missions[0].initialCircuit;
  const fixed = repairComponent(broken, "r2");
  for (const c of SD.CHAPTERS.slice(0, 3)) assert.equal(c.value, measureVoltage(broken, c.red, c.black));
  assert.equal(SD.CHAPTERS[3].value, measureVoltage(fixed, "B", "C"));
});

test("chapter 03 is chapter 02 with the leads swapped", () => {
  const [, two, three] = SD.CHAPTERS;
  assert.equal(three.red, two.black);
  assert.equal(three.black, two.red);
  assert.equal(three.value, -two.value);
  assert.equal(three.pair, "C → B");
});

test("chapters and their data are frozen", () => {
  assert.ok(Object.isFrozen(SD.CHAPTERS) && SD.CHAPTERS.every(Object.isFrozen));
  assert.ok(Object.isFrozen(SD.PARTS) && Object.isFrozen(SD.CAMERA) && Object.isFrozen(SD.NODE_HOME));
});

test("assembly is 0 on the opening screen, 1 by the end, and never goes backwards", () => {
  assert.equal(SD.assemblyAt(0), 0);
  assert.equal(SD.assemblyAt(SD.ASSEMBLY_START), 0);
  assert.equal(SD.assemblyAt(SD.ASSEMBLY_END), 1);
  assert.equal(SD.assemblyAt(1), 1);
  let last = -1;
  for (let p = 0; p <= 1.0001; p += 0.01) {
    const t = SD.assemblyAt(p);
    assert.ok(t >= last, `went backwards at ${p.toFixed(2)}`);
    last = t;
  }
});

test("every part starts away from home and lands exactly on it", () => {
  for (const part of SD.PARTS) {
    const home = SD.partHome(part);
    const start = SD.partPose(part, 0);
    const end = SD.partPose(part, 1);
    assert.deepEqual(end.position, home, part.id);
    assert.ok(end.rotation.every((r) => r === 0), `${part.id} should end square to the board`);
    assert.equal(end.settled, 1, part.id);
    assert.ok(start.position.some((v, i) => Math.abs(v - home[i]) > 0.5), `${part.id} should start exploded`);
  }
});

test("parts arrive one after another, in delay order", () => {
  const halfway = SD.PARTS.map((p) => SD.partPose(p, 0.5).settled);
  for (let i = 1; i < halfway.length; i++) assert.ok(halfway[i] <= halfway[i - 1] + 1e-9, SD.PARTS[i].id);
  assert.ok(halfway[0] > halfway.at(-1));
});

test("the probe landing spots are the three pads", () => {
  assert.deepEqual(Object.keys(SD.NODE_HOME).sort(), ["A", "B", "C"]);
  assert.deepEqual(SD.NODE_HOME.B, SD.PARTS.find((p) => p.id === "pad-B").at);
});

test("camera starts wide and ends close and square-on", () => {
  assert.deepEqual(SD.cameraAt(0), { ...SD.CAMERA.from });
  assert.deepEqual(SD.cameraAt(1), { ...SD.CAMERA.to });
  assert.ok(SD.CAMERA.to.radius < SD.CAMERA.from.radius);
  assert.deepEqual(SD.cameraAt(-3), SD.cameraAt(0));
  assert.deepEqual(SD.cameraAt(7), SD.cameraAt(1));
});

test("resistor bands follow the 4-band color code", () => {
  assert.deepEqual(SD.colorBands(100), ["brown", "black", "brown", "gold"]);
  assert.deepEqual(SD.colorBands(200), ["red", "black", "brown", "gold"]);
  assert.deepEqual(SD.colorBands(800), ["grey", "black", "brown", "gold"]);
  assert.deepEqual(SD.colorBands(47), ["yellow", "violet", "black", "gold"]);
  assert.throws(() => SD.colorBands(5));
  for (const ohms of [100, 200]) for (const c of SD.colorBands(ohms)) assert.match(SD.BAND_HEX[c], /^#[0-9a-f]{6}$/);
});

// ---------------------------------------------------------------

section("Sound (audio.js)");

const { createSoundEngine, connectSound, RECIPES } = await import("../audio.js");

// Just enough of the Web Audio API to see what the engine builds and how loud it is.
function fakeAudio() {
  const log = { contexts: 0, oscillators: [], gains: [], sources: 0, resumed: 0 };
  const param = () => {
    const p = { value: 0, peak: 0 };
    const note = (v) => (p.peak = Math.max(p.peak, v));
    Object.assign(p, {
      setValueAtTime: note,
      linearRampToValueAtTime: note,
      exponentialRampToValueAtTime: note,
      cancelScheduledValues() {}
    });
    return p;
  };
  const node = (extra = {}) => ({ connect() {}, ...extra });
  class FakeContext {
    constructor() {
      log.contexts += 1;
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = node();
    }
    resume() {
      log.resumed += 1;
      return Promise.resolve();
    }
    createGain() {
      const g = node({ gain: param() });
      log.gains.push(g);
      return g;
    }
    createOscillator() {
      const o = node({ frequency: param(), detune: param(), type: "sine", start() {}, stop() {} });
      log.oscillators.push(o);
      return o;
    }
    createBiquadFilter() {
      return node({ type: "lowpass", frequency: param() });
    }
    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      log.sources += 1;
      return node({ buffer: null, start() {}, stop() {} });
    }
  }
  return { FakeContext, log };
}

test("sound starts muted and doesn't touch the audio system until it's switched on", () => {
  const { FakeContext, log } = fakeAudio();
  const engine = createSoundEngine({ AudioContextClass: FakeContext });
  assert.equal(engine.supported, true);
  assert.equal(engine.enabled, false);
  assert.equal(engine.play("click"), false);
  assert.equal(log.contexts, 0);
});

test("switching on starts the quiet ambient drone, switching off stops it", async () => {
  const { FakeContext, log } = fakeAudio();
  const engine = createSoundEngine({ AudioContextClass: FakeContext });
  assert.equal(await engine.setEnabled(true), true);
  assert.equal(log.contexts, 1);
  assert.equal(log.resumed, 1);
  assert.equal(log.oscillators.length, RECIPES.ambient.freqs.length);
  assert.equal(await engine.setEnabled(false), false);
  assert.equal(engine.play("chime"), false);
  await engine.setEnabled(true);
  assert.equal(log.contexts, 1, "the same context is reused");
});

test("probe clicks, meter readings and the 6.00 V chime each make a sound", async () => {
  const { FakeContext, log } = fakeAudio();
  const engine = createSoundEngine({ AudioContextClass: FakeContext });
  await engine.setEnabled(true);
  assert.equal(engine.play("click"), true);
  assert.equal(log.sources, 1, "the click is a burst of noise");
  const before = log.oscillators.length;
  assert.equal(engine.play("reading"), true);
  assert.equal(engine.play("chime"), true);
  assert.equal(log.oscillators.length - before, RECIPES.reading.freqs.length + RECIPES.chime.freqs.length);
  assert.equal(engine.play("kazoo"), false);
  assert.deepEqual(engine.played, ["click", "reading", "chime"]);
});

test("nothing gets louder than 0.1 (it sits under the work)", async () => {
  const { FakeContext, log } = fakeAudio();
  const engine = createSoundEngine({ AudioContextClass: FakeContext });
  await engine.setEnabled(true);
  for (const name of ["click", "reading", "chime"]) engine.play(name);
  const loudest = Math.max(...log.gains.slice(1).map((g) => g.gain.peak)); // [0] is the master at 1
  assert.ok(loudest > 0 && loudest <= 0.1, `loudest ${loudest}`);
});

test("no Web Audio: the engine says so and plays nothing", async () => {
  const engine = createSoundEngine({ AudioContextClass: undefined });
  assert.equal(engine.supported, false);
  assert.equal(await engine.setEnabled(true), false);
  assert.equal(engine.play("click"), false);
  const button = { disabled: false, textContent: "Sound: Off" };
  connectSound(button, engine);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, "Sound: Not available");
});

// ---------------------------------------------------------------

if (process.argv.includes("--record")) {
  console.log("\n| Circuit | Probe (red → black) | Expected | Actual | Result |");
  console.log("|---|---|---|---|---|");
  for (const [label, c, red, black, expected] of RECORD) {
    const actual = fmt(measureVoltage(c, red, black));
    console.log(`| ${label} | ${red} → ${black} | ${expected} V | ${actual} V | ${actual === expected ? "Pass" : "FAIL"} |`);
  }
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log(failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
