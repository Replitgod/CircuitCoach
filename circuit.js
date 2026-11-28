// circuit.js (Nikhil)
// The board is three numbers: { batteryVoltage, r1, r2 }.
// You can put a lead on three nodes:
//   A = battery +, before R1
//   B = the junction between R1 and R2
//   C = battery -, our 0 V reference

// What the board is supposed to have. Every replacement part matches these.
export const INTENDED = Object.freeze({ batteryVoltage: 9, r1: 100, r2: 200 });

// Component names the UI uses, mapped to keys on the circuit object.
const PARTS = { battery: "batteryVoltage", r1: "r1", r2: "r2" };

const POINTS = Object.freeze(["A", "B", "C"]);

// ---------- input checks ----------
// Bad input gets a sentence a student can read, never NaN or Infinity on the meter.

export class CircuitError extends Error {
  constructor(problems) {
    super(problems.join(" "));
    this.name = "CircuitError";
    this.problems = problems;
  }
}

const VALUES = [
  ["batteryVoltage", "Battery voltage", "V"],
  ["r1", "R1", "Ω"],
  ["r2", "R2", "Ω"]
];

// An empty list means the board is safe to calculate.
export function validateCircuit(circuit) {
  if (!circuit || typeof circuit !== "object") return ["There's no circuit to measure."];
  const problems = [];
  for (const [key, label, unit] of VALUES) {
    const value = circuit[key];
    if (value === undefined || value === null || value === "") {
      problems.push(`${label} is missing.`);
    } else if (typeof value !== "number" || !Number.isFinite(value)) {
      const shown = typeof value === "number" ? String(value) : JSON.stringify(value); // NaN, not "null"
      problems.push(`${label} has to be a number. Got ${shown}.`);
    } else if (value <= 0) {
      problems.push(`${label} has to be more than 0 ${unit}. It's set to ${value} ${unit}.`);
    }
  }
  return problems;
}

// Same idea for the probes: each lead has to be on A, B or C.
export function validatePoints(redPoint, blackPoint) {
  const problems = [];
  for (const [lead, point] of [["red", redPoint], ["black", blackPoint]]) {
    if (point === undefined || point === null || point === "") {
      problems.push(`The ${lead} probe isn't on a point yet. Put it on A, B or C.`);
    } else if (!POINTS.includes(point)) {
      problems.push(`The ${lead} probe is on "${point}", but the only points are A, B and C.`);
    }
  }
  return problems;
}

// The voltage at each node, measured from C (0 V). A is the full battery. B comes from
// the divider formula: the battery's voltage shared between R1 and R2 in proportion to
// their resistance, so B gets the R2 / (R1 + R2) share.
export function getNodeVoltages(circuit) {
  const problems = validateCircuit(circuit);
  if (problems.length) throw new CircuitError(problems);
  const { batteryVoltage, r1, r2 } = circuit;
  return {
    A: batteryVoltage,
    B: batteryVoltage * (r2 / (r1 + r2)),
    C: 0
  };
}

// Red minus black, same as a real meter. Swap the leads and the sign flips.
// Both leads on one point reads 0. Rounded to 0.01 V because that's all the display shows.
export function measureVoltage(circuit, redPoint, blackPoint) {
  const problems = [...validatePoints(redPoint, blackPoint), ...validateCircuit(circuit)];
  if (problems.length) throw new CircuitError(problems);
  const nodes = getNodeVoltages(circuit);
  const reading = Math.round((nodes[redPoint] - nodes[blackPoint]) * 100) / 100;
  return reading === 0 ? 0 : reading; // turns -0 into 0 so the meter never shows "-0.00"
}

// Same as measureVoltage, but hands back { ok, value } or { ok, error } so the UI
// can put the problem on screen instead of crashing.
export function safeMeasure(circuit, redPoint, blackPoint) {
  try {
    return { ok: true, value: measureVoltage(circuit, redPoint, blackPoint) };
  } catch (err) {
    if (err instanceof CircuitError) return { ok: false, error: err.message, problems: err.problems };
    throw err;
  }
}

// Hands back a new circuit with that one part swapped for the specified value.
// The original object isn't touched.
export function repairComponent(circuit, component) {
  const key = PARTS[component];
  if (!key) {
    throw new Error(`Can't replace "${component}". Use battery, r1 or r2.`);
  }
  return { ...circuit, [key]: INTENDED[key] };
}

// True only when all three values match the spec exactly. The missions use this to
// decide whether a repair actually fixed the board.
export function isCircuitHealthy(circuit) {
  return (
    circuit.batteryVoltage === INTENDED.batteryVoltage &&
    circuit.r1 === INTENDED.r1 &&
    circuit.r2 === INTENDED.r2
  );
}

// Ohm's law for the whole loop. One current flows through both resistors,
// so each drop is just I times that resistor. The two drops add up to the supply.
export function getTelemetry(circuit) {
  const problems = validateCircuit(circuit);
  if (problems.length) throw new CircuitError(problems);
  const { batteryVoltage, r1, r2 } = circuit;
  const amps = batteryVoltage / (r1 + r2);
  return {
    supply: batteryVoltage,
    totalOhms: r1 + r2,
    currentMilliamps: amps * 1000,
    dropR1: amps * r1,
    dropR2: amps * r2
  };
}

// ---------- practice faults ----------
// Every fault knocks one part off spec. The value lists are hand-picked so B to C
// always lands at least 0.5 V away from 6.00 V, which keeps every board solvable
// with the meter. tests/verify.mjs checks that for every value in this table.
export const FAULT_TYPES = [
  { kind: "battery-low", component: "battery", values: [3, 4.5, 6, 7.5] },
  { kind: "battery-high", component: "battery", values: [12, 13.5, 15] },
  { kind: "r1-high", component: "r1", values: [150, 220, 330, 470, 680] },
  { kind: "r1-low", component: "r1", values: [10, 22, 33, 47, 56] },
  { kind: "r2-high", component: "r2", values: [300, 330, 470, 680, 1000] },
  { kind: "r2-low", component: "r2", values: [47, 68, 82, 100, 120, 150] }
];

// rng() should return a number in [0, 1), like Math.random. Tests pass a seeded one.
function pick(list, rng) {
  const n = Number(rng());
  const index = Number.isFinite(n) ? Math.floor(n * list.length) : 0;
  return list[Math.min(Math.max(index, 0), list.length - 1)];
}

// Builds a practice board: picks a fault type, then a value from that type's list, and
// returns it in the same shape as a mission so the rest of the app treats it the same.
// `rng` is a parameter so the tests can pass a seeded one and get repeatable boards.
export function generateRandomFault(rng = Math.random) {
  const type = pick(FAULT_TYPES, rng);
  const value = pick(type.values, rng);
  // frozen, like the missions, so nothing downstream can edit the fault by accident
  const initialCircuit = Object.freeze({ ...INTENDED, [PARTS[type.component]]: value });

  return {
    id: "practice",
    kind: type.kind,
    title: "Practice fault",
    description:
      "One part on this board is out of spec. Measure until you're sure which one, then replace it. B to C should read 6.00 V.",
    initialCircuit,
    faultyComponent: type.component,
    expectedOutput: measureVoltage(INTENDED, "B", "C"),
    faultyOutput: measureVoltage(initialCircuit, "B", "C"),
    ...practiceText(type, value, initialCircuit)
  };
}

// Hints and the explanation are written from the readings this board will actually give.
function practiceText(type, value, circuit) {
  const a = measureVoltage(circuit, "A", "C").toFixed(2);
  const b = measureVoltage(circuit, "B", "C").toFixed(2);
  const first = "Start with A to C. That tells you whether the supply or the divider is the problem.";

  if (type.component === "battery") {
    const how = type.kind === "battery-low" ? `The battery had sagged to ${value} V` : `Someone fitted a ${value} V supply`;
    return {
      hints: [
        first,
        `A to C reads ${a} V, but the battery should give 9.00 V. B is still two thirds of A, so the resistors are fine.`,
        "It's the battery. Diagnose it, then replace it with the specified 9 V one."
      ],
      explanation: `${how}, so B sat at ${value} × 200/300 = ${b} V. The specified 9 V battery puts it back at 6.00 V.`
    };
  }

  const name = type.component.toUpperCase();
  const outputHigh = type.kind === "r1-low" || type.kind === "r2-high";
  const second = outputHigh
    ? `A reads a healthy 9.00 V and B reads ${b} V, more than two thirds of A. Either R1 got smaller or R2 got bigger.`
    : `A reads a healthy 9.00 V but B is only ${b} V, less than two thirds of A. Either R1 got bigger or R2 got smaller.`;
  const math = type.component === "r1" ? `9 × 200/${value + 200}` : `9 × ${value}/${100 + value}`;

  return {
    hints: [first, second, `It's ${name}. Diagnose it, then swap in the specified ${INTENDED[type.component]} Ω.`],
    explanation: `${name} had drifted to ${value} Ω, so B sat at ${math} = ${b} V. With the specified ${INTENDED[type.component]} Ω it's 9 × 200/300 = 6.00 V.`
  };
}
