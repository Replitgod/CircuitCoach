// story.js (Arjun)
// Runs the opening 3D world: which chapter you're on, how far the board has assembled,
// the meter readout, the HUD and the headline reveals. The bench below doesn't depend
// on any of it.
//
// It degrades in layers. No WebGL: the flat vector board takes the canvas's place.
// No GSAP, or reduced motion on: chapters still change the board and the readout as
// you scroll, just without the extra movement.

import { mountWorld } from "./scene.js";
import { connectSound } from "./audio.js";
import { CHAPTERS } from "./scene-data.js";

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
const { gsap, ScrollTrigger, SplitText } = window;
const animate = !reduceMotion && Boolean(gsap && ScrollTrigger);

const section = document.querySelector(".world");
const stage = section.querySelector(".world-stage");
const intro = section.querySelector(".world-intro");
const chaptersEl = section.querySelector(".chapters");
const chapters = [...section.querySelectorAll(".chapter")];
const readout = {
  pair: document.getElementById("world-readout-pair"),
  value: document.getElementById("world-readout")
};

// The flat board, used when there's no WebGL.
const flat = stage.querySelector(".world-fallback .model");
const flatChip = {
  pair: flat.querySelector(".chip-pair"),
  value: flat.querySelector(".chip-value"),
  note: flat.querySelector(".chip-note")
};
const flatProbes = { red: flat.querySelector(".m-probe-red"), black: flat.querySelector(".m-probe-black") };
const FLAT_NODES = { A: [180, 60], B: [350, 150], C: [180, 240] }; // in its 400 × 300 drawing
const FLAT_NOTES = { 1: "battery is fine", 2: "2.00 V high", 3: "leads reversed", 4: "on target" };

const current = { step: 0, side: null, progress: 0 };
const shownValue = { v: CHAPTERS[0].value };
let world = null;

// Sound works with or without motion, so it's wired up before anything else.
connectSound(document.getElementById("sound-toggle"));
stampFooter();

// The chapter headings come from the same physics as the bench meter (scene-data.js).
chapters.forEach((chapter) => {
  const data = CHAPTERS[Number(chapter.dataset.step) - 1];
  const label = chapter.querySelector(".chapter-no");
  if (data && label) label.textContent = data.label;
});

stage.dataset.step = "0";
setupFlatProbes();
watchChapters();
watchProgress();
const worldReady = startWorld();
if (animate) setupMotion();

// ---------- chapters ----------

// Shows chapter n (0 is the opening screen, 1 to 4 are the chapters): tells the 3D world
// which probes to land and which side the text is on, and updates the meter readout.
// The numbers come from CHAPTERS, which scene-data.js works out with measureVoltage.
function setStep(n, side) {
  if (current.step === n) return;
  current.step = n;
  current.side = side;
  stage.dataset.step = String(n);
  stage.dataset.phase = n ? "chapters" : "intro";
  world?.setStep(n, side);
  if (!n) return;

  const chapter = CHAPTERS[n - 1];
  readout.pair.textContent = chapter.pair;
  flatChip.pair.textContent = chapter.pair;
  flatChip.note.textContent = FLAT_NOTES[n];
  flat.dataset.step = String(n);
  placeFlatProbe(flatProbes.red, chapter.red);
  placeFlatProbe(flatProbes.black, chapter.black);

  const show = () => {
    const text = `${shownValue.v.toFixed(2)} V`;
    readout.value.textContent = text;
    flatChip.value.textContent = text;
  };
  if (animate) {
    // the readout counts to the new value like a meter settling, instead of jumping
    gsap.to(shownValue, { v: chapter.value, duration: 0.5, ease: "power2.out", overwrite: true, onUpdate: show, onComplete: () => (stage.dataset.reading = chapter.reading) });
  } else {
    shownValue.v = chapter.value;
    show();
    stage.dataset.reading = chapter.reading;
  }
}

// A thin band across the middle of the screen: whatever crosses it is the current chapter.
// Scrolling back up into the opening screen goes back to step 0.
function watchChapters() {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        if (el === intro) setStep(0, null);
        else setStep(Number(el.dataset.step), el.classList.contains("chapter-right") ? "right" : "left");
      }
    },
    { rootMargin: "-45% 0px -45% 0px" }
  );
  [intro, ...chapters].forEach((el) => observer.observe(el));
}

// 0 on the opening screen, 1 once chapter 04 fills the screen. scene.js eases toward it.
function readProgress() {
  const top = section.getBoundingClientRect().top;
  const travel = chaptersEl.getBoundingClientRect().bottom - top - window.innerHeight;
  return travel > 0 ? Math.min(Math.max(-top / travel, 0), 1) : 0;
}

// Keeps scene.js (or the flat board) in step with the scroll, at most once per frame.
function watchProgress() {
  let queued = 0;
  const update = () => {
    queued = 0;
    current.progress = readProgress();
    stage.dataset.progress = current.progress.toFixed(2);
    world?.setProgress(current.progress);
    if (!world && animate) turnFlatBoard(current.progress);
  };
  const schedule = () => {
    if (!queued) queued = requestAnimationFrame(update);
  };
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  update();
}

// ---------- the 3D world, or the flat board if WebGL isn't there ----------

async function startWorld() {
  try {
    world = await mountWorld(stage, { reduceMotion });
  } catch (err) {
    console.warn(`3D world failed to start, using the flat board. ${err.message}`);
    world = null;
  }
  if (!world) {
    stage.dataset.renderer = "fallback";
    if (animate) setupFlatBoardMotion();
    return;
  }
  world.setProgress(current.progress);
  world.setStep(current.step, current.side);
}

// Moves a probe on the flat board to node A, B or C.
function placeFlatProbe(probe, node) {
  const [x, y] = FLAT_NODES[node];
  probe.style.transform = `translate(${x}px, ${y}px)`;
}

// Swap the SVG transform attributes for CSS transforms once, without a transition,
// so the first real move slides from where the probe already is.
function setupFlatProbes() {
  for (const [lead, probe] of Object.entries(flatProbes)) {
    probe.removeAttribute("transform");
    probe.style.transition = "none";
    placeFlatProbe(probe, CHAPTERS[0][lead]);
    void probe.getBoundingClientRect();
    probe.style.transition = "";
  }
}

// The flat board turns a little as you scroll, so it doesn't feel pasted on.
function turnFlatBoard(p) {
  gsap.set(flat, { rotationX: 14 - 8 * p, rotationY: -14 + 24 * p });
}

// The flat board leans toward the mouse and spins when dragged sideways.
function setupFlatBoardMotion() {
  const tilt = stage.querySelector(".world-fallback .model-tilt");
  const spin = stage.querySelector(".world-fallback .model-spin");
  turnFlatBoard(current.progress);

  if (finePointer) {
    const toY = gsap.quickTo(tilt, "rotationY", { duration: 0.6, ease: "power3.out" });
    const toX = gsap.quickTo(tilt, "rotationX", { duration: 0.6, ease: "power3.out" });
    stage.addEventListener("pointermove", (event) => {
      const box = stage.getBoundingClientRect();
      toY(((event.clientX - box.left) / box.width - 0.5) * 14);
      toX(-((event.clientY - box.top) / box.height - 0.5) * 10);
    });
    stage.addEventListener("pointerleave", () => {
      toY(0);
      toX(0);
    });
  }

  let dragStartX = null;
  const spinTo = gsap.quickTo(spin, "rotationY", { duration: 0.35, ease: "power3.out" });
  stage.addEventListener("pointerdown", (event) => {
    if (event.target.closest("a, button, .hud")) return;
    dragStartX = event.clientX;
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("is-dragging");
  });
  stage.addEventListener("pointermove", (event) => {
    if (dragStartX === null) return;
    spinTo(gsap.utils.clamp(-70, 70, (event.clientX - dragStartX) * 0.45));
  });
  const release = () => {
    if (dragStartX === null) return;
    dragStartX = null;
    stage.classList.remove("is-dragging");
    gsap.to(spin, { rotationY: 0, duration: 1.1, ease: "elastic.out(1, 0.45)", overwrite: true });
  };
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
}

// ---------- motion (GSAP, ScrollTrigger, SplitText) ----------

function setupMotion() {
  gsap.registerPlugin(ScrollTrigger, ...(SplitText ? [SplitText] : []));
  document.documentElement.classList.add("has-motion");

  setupJumpLinks();
  setupHud();
  setupHeadlines();
  setupChapterFades();

  // Fonts change line breaks, which changes where triggers start and end.
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

// In-page links (Scroll to Inspect, Enter Workbench, Try it yourself) glide instead of
// jumping, so you see the board assemble on the way. Keyboard focus still lands on the
// section the link points to.
function setupJumpLinks() {
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    link.addEventListener("click", (event) => {
      const target = document.querySelector(link.getAttribute("href"));
      if (!target) return;
      event.preventDefault();
      target.scrollIntoView({ behavior: "smooth" });
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    });
  }
}

// The corners come in a line at a time, together with the world fading up (or after
// 2.5 s if a slow machine is still building it). The opacity is cleared at the end so
// the CSS can fade the brief out again during the chapters.
function setupHud() {
  const reveal = gsap.from(".hud > *", { opacity: 0, y: 10, duration: 0.7, stagger: 0.04, ease: "power3.out", paused: true, clearProps: "opacity" });
  const tooSlow = new Promise((resolve) => setTimeout(resolve, 2500));
  Promise.race([worldReady, tooSlow]).then(() => reveal.play());
}

// Headings come in a line at a time from behind a mask when they scroll into view.
function setupHeadlines() {
  if (!SplitText) return; // no plugin: headings just sit there, which is fine
  for (const heading of document.querySelectorAll("[data-split]")) {
    SplitText.create(heading, {
      type: "lines",
      mask: "lines",
      linesClass: "line",
      autoSplit: true,
      onSplit(self) {
        return gsap.from(self.lines, {
          yPercent: 110,
          duration: 0.9,
          stagger: 0.08,
          ease: "power4.out",
          scrollTrigger: { trigger: heading, start: "top 80%", once: true }
        });
      }
    });
  }

  gsap.from(".bench-intro p", {
    opacity: 0,
    y: 16,
    duration: 0.6,
    ease: "power2.out",
    scrollTrigger: { trigger: ".bench-intro", start: "top 85%", once: true }
  });
}

// Each chapter fades in as it rises and out before it reaches the HUD at the top, so the
// words never sit on top of the wordmark. Opacity only: the button stays focusable.
function setupChapterFades() {
  for (const chapter of chapters) {
    const bits = chapter.children;
    gsap
      .timeline({ scrollTrigger: { trigger: chapter, start: "top bottom", end: "bottom top", scrub: true } })
      .fromTo(bits, { opacity: 0, y: 48 }, { opacity: 1, y: 0, duration: 0.25, stagger: 0.02, ease: "none" }, 0.12)
      .to(bits, { opacity: 0, y: -48, duration: 0.25, stagger: 0.02, ease: "none" }, 0.62);
  }
}

// ---------- footer ----------

// The "last changed" date comes from the server's copy of index.html, so it's real.
function stampFooter() {
  const stamp = document.getElementById("last-changed");
  if (!stamp) return;
  const date = new Date(document.lastModified);
  if (Number.isNaN(date.getTime())) return;
  stamp.dateTime = date.toISOString();
  stamp.textContent = date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
