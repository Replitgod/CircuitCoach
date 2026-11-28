// scene-data.js (Nikhil)
// Everything the 3D world needs that isn't Three.js: where each part sits when the
// board is exploded and when it's assembled, how far along the assembly is for a
// given scroll position, and what the meter reads in each chapter.
//
// No DOM and no Three.js in here, so tests/verify.mjs checks all of it in Node.

import { measureVoltage, repairComponent } from "./circuit.js";
import { missions } from "./missions.js";

// ---------- chapter readings come from the physics, not from typing numbers in ----------

const broken = missions[0].initialCircuit; // Mission 1: R2 drifted to 800 Ω
const fixed = repairComponent(broken, "r2");

export const CHAPTERS = Object.freeze(
  [
    { step: 1, name: "NOMINAL", red: "A", black: "C", circuit: broken },
    { step: 2, name: "OVER-VOLTAGE", red: "B", black: "C", circuit: broken },
    { step: 3, name: "POLARITY", red: "C", black: "B", circuit: broken },
    { step: 4, name: "CALIBRATION", red: "B", black: "C", circuit: fixed }
  ].map(({ circuit, ...c }) => {
    const value = measureVoltage(circuit, c.red, c.black);
    const reading = `${value.toFixed(2)} V`;
    return Object.freeze({
      ...c,
      value,
      reading,
      pair: `${c.red} → ${c.black}`,
      label: `0${c.step} / ${c.name} ${reading}`
    });
  })
);

// ---------- scroll position to story state ----------

export const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
// written this way so t = 0 gives exactly a and t = 1 gives exactly b
export const lerp = (a, b, t) => a * (1 - t) + b * t;
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// p is progress through the whole 3D section: 0 at the opening screen, 1 at the end of
// chapter 04. The parts start drifting together just after the intro and lock by 0.72,
// so chapter 04 always shows a finished board.
export const ASSEMBLY_START = 0.12;
export const ASSEMBLY_END = 0.72;

// Scroll progress (0 to 1) to assembly (0 = pulled apart, 1 = locked together).
export function assemblyAt(progress) {
  return easeInOutCubic(clamp01((progress - ASSEMBLY_START) / (ASSEMBLY_END - ASSEMBLY_START)));
}

// Camera on a sphere around the board. Wide and low at the start, close and square-on at the end.
export const CAMERA = Object.freeze({
  target: [0, 1.9, 0],
  from: { azimuth: -0.55, elevation: 0.2, radius: 11 },
  to: { azimuth: 0.06, elevation: 0.07, radius: 8.4 }
});

// Where the camera sits for a given scroll progress, eased so it starts and stops gently.
export function cameraAt(progress) {
  const t = easeInOutCubic(clamp01(progress));
  return {
    azimuth: lerp(CAMERA.from.azimuth, CAMERA.to.azimuth, t),
    elevation: lerp(CAMERA.from.elevation, CAMERA.to.elevation, t),
    radius: lerp(CAMERA.from.radius, CAMERA.to.radius, t)
  };
}

// ---------- the parts ----------
// Positions are on the board's front face (x across, y up, z out toward the camera).
// `explode` is where the part floats before assembly, as an offset plus a rotation.
// `delay` staggers them so they arrive one after another instead of all at once.

const BOARD_FACE = 0.08;

export const PARTS = Object.freeze([
  { id: "board", kind: "board", at: [0, 0, 0], explode: { offset: [0, -0.25, -0.9], rotation: [0.3, -0.4, 0.06] }, delay: 0 },
  { id: "battery", kind: "battery", at: [-1.35, 0, BOARD_FACE + 0.24], explode: { offset: [-1.5, 0.5, 2.2], rotation: [0.5, 0.9, -0.35] }, delay: 0.05 },
  { id: "r1", kind: "resistor", ohms: 100, at: [0.75, 0.62, BOARD_FACE + 0.09], explode: { offset: [0.9, 1.2, 2.6], rotation: [-0.7, 0.3, 1.2] }, delay: 0.12 },
  { id: "r2", kind: "resistor", ohms: 200, at: [0.75, -0.62, BOARD_FACE + 0.09], explode: { offset: [1.4, -1.0, 2.0], rotation: [0.6, -0.8, -1.0] }, delay: 0.18 },
  { id: "bus-left-top", kind: "bus", from: [-1.35, 0.55], to: [-1.35, 1.15], explode: { offset: [-0.5, 0.4, 1.1], rotation: [0, 0, 0.3] }, delay: 0.22 },
  { id: "bus-top", kind: "bus", from: [-1.35, 1.15], to: [0.75, 1.15], explode: { offset: [0, 0.8, 1.4], rotation: [0.2, 0, -0.12] }, delay: 0.25 },
  { id: "bus-r1-top", kind: "bus", from: [0.75, 1.15], to: [0.75, 0.95], explode: { offset: [0.4, 0.6, 1.7], rotation: [0, 0, 0.5] }, delay: 0.28 },
  { id: "bus-junction", kind: "bus", from: [0.75, 0.3], to: [0.75, -0.3], explode: { offset: [0.6, 0, 1.5], rotation: [0, 0.3, 0.4] }, delay: 0.31 },
  { id: "bus-out", kind: "bus", from: [0.75, 0], to: [1.6, 0], explode: { offset: [1.1, 0.2, 1.2], rotation: [0.3, 0, 0.2] }, delay: 0.34 },
  { id: "bus-r2-bottom", kind: "bus", from: [0.75, -0.95], to: [0.75, -1.15], explode: { offset: [0.5, -0.6, 1.6], rotation: [0, 0, -0.5] }, delay: 0.37 },
  { id: "bus-bottom", kind: "bus", from: [0.75, -1.15], to: [-1.35, -1.15], explode: { offset: [0, -0.8, 1.3], rotation: [-0.2, 0, 0.1] }, delay: 0.4 },
  { id: "bus-left-bottom", kind: "bus", from: [-1.35, -1.15], to: [-1.35, -0.55], explode: { offset: [-0.6, -0.4, 1.0], rotation: [0, 0, -0.3] }, delay: 0.43 },
  { id: "pad-A", kind: "pad", node: "A", at: [-0.3, 1.15, BOARD_FACE + 0.05], explode: { offset: [-0.2, 1.1, 2.9], rotation: [1.0, 0, 0] }, delay: 0.46 },
  { id: "pad-B", kind: "pad", node: "B", at: [1.6, 0, BOARD_FACE + 0.05], explode: { offset: [1.3, 0.3, 2.7], rotation: [0.6, 0.8, 0] }, delay: 0.49 },
  { id: "pad-C", kind: "pad", node: "C", at: [-0.3, -1.15, BOARD_FACE + 0.05], explode: { offset: [-0.4, -1.1, 2.5], rotation: [-0.9, 0, 0] }, delay: 0.52 }
]);

// Bus bars are drawn from two points on the face; this gives their centre.
export function partHome(part) {
  if (part.kind !== "bus") return part.at;
  return [(part.from[0] + part.to[0]) / 2, (part.from[1] + part.to[1]) / 2, BOARD_FACE + 0.03];
}

// Where a part is at assembly t (0 = exploded, 1 = on the board).
// The last part starts moving at t = STAGGER_SPAN; everyone else starts proportionally
// earlier. Each part then takes the same amount of t to travel, so all of them land by t = 1.
const STAGGER_SPAN = 0.45;
const MAX_DELAY = Math.max(...PARTS.map((p) => p.delay));

// Returns { position, rotation, settled } for one part at assembly t.
export function partPose(part, t) {
  const start = (part.delay / MAX_DELAY) * STAGGER_SPAN;
  const local = easeInOutCubic(clamp01((t - start) / (1 - STAGGER_SPAN)));
  const home = partHome(part);
  const away = 1 - local;
  return {
    position: home.map((v, i) => v + part.explode.offset[i] * away),
    rotation: part.explode.rotation.map((r) => r * away),
    settled: local
  };
}

// Where a lead touches down, for each node, on the assembled board.
export const NODE_HOME = Object.freeze(
  Object.fromEntries(PARTS.filter((p) => p.kind === "pad").map((p) => [p.node, p.at]))
);

// ---------- resistor color code ----------

const BAND_COLORS = ["black", "brown", "red", "orange", "yellow", "green", "blue", "violet", "grey", "white"];

export const BAND_HEX = Object.freeze({
  black: "#1b1b1b",
  brown: "#6b3d1f",
  red: "#c8312a",
  orange: "#e8762b",
  yellow: "#f2c832",
  green: "#2f8f4e",
  blue: "#2f62c4",
  violet: "#7b4fb8",
  grey: "#8b9096",
  white: "#f2f2f2",
  gold: "#c9a24a"
});

// Standard 4-band code: two digits, a multiplier, then gold for 5% tolerance.
export function colorBands(ohms) {
  let digits = ohms;
  let multiplier = 0;
  while (digits >= 100) {
    digits /= 10;
    multiplier += 1;
  }
  if (!Number.isInteger(digits) || digits < 10) throw new Error(`${ohms} Ω doesn't fit a 4-band code`);
  return [BAND_COLORS[Math.floor(digits / 10)], BAND_COLORS[digits % 10], BAND_COLORS[multiplier], "gold"];
}
