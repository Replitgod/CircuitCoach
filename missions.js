// missions.js (Sid)
// The three missions, their hints, and the rules for finishing one.
// Same divider every time, one bad part per board. A healthy board reads
// 6.00 V from B to C. Hints go from a nudge to a straight answer.
//
// Everything below the mission list is a plain function that takes an attempt
// and hands back a new one, so tests/verify.mjs can check the rules without a browser.

import { INTENDED, safeMeasure, repairComponent, isCircuitHealthy } from "./circuit.js";

export const missions = [
  {
    id: 1,
    title: "Output Too High",
    description:
      "B to C should read 6.00 V. Whoever had this board last wrote \"output way too high??\" on the ticket and left. Measure it and figure out which part is wrong.",
    initialCircuit: Object.freeze({ batteryVoltage: 9, r1: 100, r2: 800 }),
    faultyComponent: "r2",
    hints: [
      "Clip the black lead to C and leave it there. Measure A first, then B. You're trying to find out if it's the battery or the divider.",
      "A reads a full 9.00 V, so the battery's fine. B is 8.00 V, which means R2 is grabbing way more than its share. That happens when R2 is too big.",
      "It's R2. Submit R2 as your diagnosis, then swap in the specified 200 Ω."
    ],
    explanation:
      "R2 had drifted up to 800 Ω, so B sat at 9 × 800/900 = 8 V. With a proper 200 Ω part it's 9 × 200/300 = 6 V."
  },
  {
    id: 2,
    title: "Output Too Low",
    description:
      "Same divider, opposite problem. B to C is sagging well under 6 V. Before you replace anything, work out whether it's the supply or the divider.",
    initialCircuit: Object.freeze({ batteryVoltage: 9, r1: 400, r2: 200 }),
    faultyComponent: "r1",
    hints: [
      "Measure A to C first. If the battery's healthy, the problem is somewhere in the divider.",
      "A to C is 9.00 V but B to C is only 3.00 V. Now try A to B. R1 is dropping 6 V on its own when it should only drop 3.",
      "R1 is too big. Diagnose R1, swap in the specified 100 Ω, and B goes back to 6 V."
    ],
    explanation:
      "R1 had gone up to 400 Ω and was eating two thirds of the supply. Back at 100 Ω, B to C is 9 × 200/300 = 6 V."
  },
  {
    id: 3,
    title: "Weak Supply",
    description:
      "Both resistors look right and the battery label says 9 V. The output is still low, so start where the voltage comes from.",
    initialCircuit: Object.freeze({ batteryVoltage: 4.5, r1: 100, r2: 200 }),
    faultyComponent: "battery",
    hints: [
      "B to C is low, but low compared to what? Check what the divider is being fed before you blame a resistor.",
      "A to C reads 4.50 V even though the label says 9 V. B is still exactly two thirds of A, so the divider is doing its job.",
      "It's the battery. Diagnose the battery, then replace it with the specified 9 V one."
    ],
    explanation:
      "The resistors were fine the whole time. A 2:1 divider turns a tired 4.5 V battery into 3 V. Give it a fresh 9 V and you get 6 V."
  }
];

// Asking past the last hint just gives you the last hint again.
export function getHint(missionId, hintIndex) {
  const mission = missions.find((m) => m.id === missionId);
  if (!mission) {
    throw new Error(`No mission with id ${missionId}`);
  }
  return hintAt(mission.hints, hintIndex);
}

// Same clamping, for any hint list. Practice faults bring their own hints.
export function hintAt(hints, hintIndex) {
  const last = hints.length - 1;
  const asked = Number.isFinite(hintIndex) ? Math.floor(hintIndex) : 0;
  return hints[Math.min(Math.max(asked, 0), last)];
}

// ---------- wording shared by the UI and the tests ----------

export const PART_LABELS = { battery: "Battery", r1: "R1", r2: "R2" };

export const DIAGNOSIS_FEEDBACK = {
  wrong: "That diagnosis doesn't match the fault. Check your measurements and try again.",
  correct: "Correct diagnosis. Replace the component, then verify the output."
};

export const REPAIRED_PROMPT = "Circuit repaired. Measure the output to verify your repair.";

export const NEGATIVE_READING = "The red probe is at a lower voltage than the black probe.";

// The stage badge above the bench. Exact wording is from the assignment spec.
export const STAGES = Object.freeze({
  investigating: "Investigating",
  diagnosed: "Diagnosis correct",
  repaired: "Repair complete — verify output",
  complete: "Mission complete"
});

const CIRCUIT_KEY = { battery: "batteryVoltage", r1: "r1", r2: "r2" };

// "9 V", "4.5 V", "800 Ω"
export function partValue(component, circuit) {
  const value = circuit[CIRCUIT_KEY[component]];
  return component === "battery" ? `${value} V` : `${value} Ω`;
}

// The line added to the history after a swap, e.g. "R2 replaced with its specified 200 Ω component."
export function repairEventText(component) {
  return `${PART_LABELS[component]} replaced with its specified ${partValue(component, INTENDED)} component.`;
}

// "1. Red B, black C: 8.00 V"
export function readingText(number, reading) {
  return `${number}. Red ${reading.red}, black ${reading.black}: ${reading.value.toFixed(2)} V`;
}

// ---------- one attempt at one mission ----------
// A mission is finished only when all three are true:
//   1. a correct diagnosis was submitted
//   2. the circuit is back to its intended values
//   3. the output was measured after the latest repair
// A repair on its own never finishes anything.

// A fresh attempt: copies of the faulty board, nothing diagnosed, measured or repaired yet.
export function startAttempt(mission) {
  return {
    missionId: mission.id,
    faultyComponent: mission.faultyComponent,
    initialCircuit: { ...mission.initialCircuit },
    circuit: { ...mission.initialCircuit },
    diagnosisSubmitted: false,
    wrongDiagnoses: 0,
    outputVerifiedAfterRepair: false,
    repairs: [],
    readings: [],
    hintsUsed: 0
  };
}

// Checks the student's answer to "What do you think is faulty?". A right answer ticks
// condition 1 and stays ticked; a wrong one is counted for the review but costs nothing else.
export function submitDiagnosis(attempt, component) {
  if (!(component in PART_LABELS)) {
    throw new Error(`Can't diagnose "${component}". Use battery, r1 or r2.`);
  }
  const correct = component === attempt.faultyComponent;
  return {
    correct,
    message: correct ? DIAGNOSIS_FEEDBACK.correct : DIAGNOSIS_FEEDBACK.wrong,
    attempt: {
      ...attempt,
      diagnosisSubmitted: attempt.diagnosisSubmitted || correct,
      wrongDiagnoses: attempt.wrongDiagnoses + (correct ? 0 : 1)
    }
  };
}

// Any swap, right or wrong, means the output has to be checked again.
export function applyRepair(attempt, component) {
  const circuit = repairComponent(attempt.circuit, component);
  const changed = Object.keys(CIRCUIT_KEY).some((part) => circuit[CIRCUIT_KEY[part]] !== attempt.circuit[CIRCUIT_KEY[part]]);
  const healthy = isCircuitHealthy(circuit);
  return {
    changed,
    healthy,
    attempt: {
      ...attempt,
      circuit,
      outputVerifiedAfterRepair: false,
      repairs: [...attempt.repairs, { component, changed, fixedIt: changed && healthy }]
    }
  };
}

// B to C in either direction counts, as long as the board is healthy.
export function checkOutputVerification(circuit, red, black, value) {
  const pair = red + black;
  if (!isCircuitHealthy(circuit) || (pair !== "BC" && pair !== "CB")) {
    return { verified: false };
  }
  const size = Math.abs(value).toFixed(2);
  const result = (polarity, title, detail) => ({ verified: true, polarity, title, detail, message: `${title} ${detail}` });
  if (pair === "BC") {
    return result(
      "positive",
      `Output verified: +${size} V.`,
      `Red is on B, the output junction, and black is on C, ground. B sits ${size} V above C, so the reading is positive.`
    );
  }
  return result(
    "negative",
    `Output verified: -${size} V.`,
    `Your leads are reversed: red is on C, ground, and black is on B. The minus sign just means red is on the lower point. The output itself is still ${size} V.`
  );
}

// A reading that can't be calculated comes back as { error } and leaves the attempt as it was.
export function recordReading(attempt, red, black) {
  const result = safeMeasure(attempt.circuit, red, black);
  if (!result.ok) return { error: result.error, attempt };
  const { value } = result;
  const verification = checkOutputVerification(attempt.circuit, red, black, value);
  const reading = { red, black, value, boardHealthy: isCircuitHealthy(attempt.circuit) };
  return {
    reading,
    verification,
    attempt: {
      ...attempt,
      readings: [...attempt.readings, reading],
      outputVerifiedAfterRepair: attempt.outputVerifiedAfterRepair || verification.verified
    }
  };
}

// Counts a hint, never past the number of hints the board has.
export function recordHint(attempt, totalHints = 3) {
  return { ...attempt, hintsUsed: Math.min(attempt.hintsUsed + 1, totalHints) };
}

// The three conditions as true/false, plus whether all three are met. The checklist on
// the bench and the "mission complete" decision both read from this one place.
export function completionStatus(attempt) {
  const diagnosis = attempt.diagnosisSubmitted === true;
  const repaired = isCircuitHealthy(attempt.circuit);
  const verified = attempt.outputVerifiedAfterRepair === true;
  return { diagnosis, repaired, verified, complete: diagnosis && repaired && verified };
}

// Furthest stage reached. If the board was fixed and checked but nobody has named the
// fault yet, it still says Investigating: the checklist shows what's missing.
export function missionStage(attempt) {
  const s = completionStatus(attempt);
  if (s.complete) return STAGES.complete;
  if (s.repaired && !s.verified) return STAGES.repaired;
  if (s.diagnosis) return STAGES.diagnosed;
  return STAGES.investigating;
}

// Shorthand for completionStatus(attempt).complete.
export function isMissionComplete(attempt) {
  return completionStatus(attempt).complete;
}

// ---------- the review shown once a mission is finished ----------

// Each probe pair once, with the first value it read, e.g. "B → C 8.00 V".
function uniquePairs(readings) {
  const seen = new Map();
  for (const r of readings) {
    const key = `${r.red} → ${r.black}`;
    if (!seen.has(key)) seen.set(key, `${key} ${r.value.toFixed(2)} V`);
  }
  return [...seen.values()];
}

// The five things the review shows once a mission is done: the fault, the repair, the
// readings before and after, the hints used, and why the repair worked.
export function buildMissionReview(mission, attempt) {
  const fault = mission.faultyComponent;
  const before = uniquePairs(attempt.readings.filter((r) => !r.boardHealthy));
  const after = uniquePairs(attempt.readings.filter((r) => r.boardHealthy));
  const count = attempt.readings.length;

  const parts = [];
  if (before.length) parts.push(`Before the repair: ${before.join(", ")}.`);
  if (after.length) parts.push(`After: ${after.join(", ")}.`);

  const wrongSwaps = attempt.repairs.filter((r) => !r.changed).map((r) => PART_LABELS[r.component]);

  return {
    faultIdentified: `${PART_LABELS[fault]} (${partValue(fault, mission.initialCircuit)} instead of ${partValue(fault, INTENDED)})`,
    repairPerformed: repairEventText(fault),
    otherSwaps: wrongSwaps,
    measurements: {
      count,
      summary: `${count} reading${count === 1 ? "" : "s"}. ${parts.join(" ")}`.trim()
    },
    hintsUsed: attempt.hintsUsed,
    explanation: mission.explanation
  };
}
