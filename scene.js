// scene.js (Arjun)
// The 3D world at the top of the page: misty terrain, an exploded voltage divider that
// assembles as you scroll, probes that land on A, B and C, and labels tracked to the parts.
//
// Three.js lives in vendor/three and is loaded with import() inside mountWorld, so a
// computer without WebGL never downloads it.
//
// If WebGL isn't there (old hardware, some headless browsers) or anything fails to load,
// mountWorld returns null and story.js shows the flat vector board instead.

import { PARTS, CHAPTERS, partPose, assemblyAt, cameraAt, CAMERA, colorBands, BAND_HEX, lerp } from "./scene-data.js";

// True if this browser can make a WebGL canvas. Old hardware and some locked-down school
// computers can't, and asking first is cheaper than failing halfway through the build.
export function webglAvailable() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

// ---------- the world ----------

const BOARD_HALF_WIDTH = 2.9; // half the board plus room for pad B and a probe, in scene units
const SLATE = 0x1c2229;
const MIST = 0x8a96a3;

// Cheap value noise for the terrain. Deterministic, so the hills are the same every visit.
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y) {
  let total = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    total += valueNoise(x * freq, y * freq) * amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return total;
}

/**
 * Builds the WebGL world inside `stage` (the sticky full-screen element) and starts drawing.
 * Returns { setProgress, setStep } for story.js to drive, or null if WebGL can't be used,
 * in which case story.js shows the flat vector board instead.
 */
export async function mountWorld(stage, { reduceMotion = false } = {}) {
  const canvas = stage.querySelector(".world-canvas");
  if (!canvas || new URLSearchParams(window.location.search).has("nowebgl") || !webglAvailable()) return null;

  let THREE;
  let post;
  try {
    THREE = await import("three");
    const [ec, rp, bloom, out, rounded] = await Promise.all([
      import("three/addons/postprocessing/EffectComposer.js"),
      import("three/addons/postprocessing/RenderPass.js"),
      import("three/addons/postprocessing/UnrealBloomPass.js"),
      import("three/addons/postprocessing/OutputPass.js"),
      import("three/addons/geometries/RoundedBoxGeometry.js")
    ]);
    post = { ...ec, ...rp, ...bloom, ...out, ...rounded };
  } catch (err) {
    console.warn(`3D libraries didn't load, using the flat board. ${err.message}`);
    return null;
  }

  // Wait for a quiet moment so the page can paint first. Compiling the shaders is the
  // heaviest part of the build, and it would hold up the first paint.
  await new Promise((resolve) => (window.requestIdleCallback ? requestIdleCallback(resolve, { timeout: 300 }) : setTimeout(resolve, 50)));

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }

  const { Vector2, Vector3, Color } = THREE;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(SLATE);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Our shaders are fixed, so skip reading back each compile log. Reading it forces the
  // browser to wait for the compile, and on Windows it prints harmless driver warnings.
  renderer.debug.checkShaderErrors = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(MIST, 0.026);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);

  // ---------- sky and terrain ----------

  // A dome that fades from the mist colour at the horizon to dark slate overhead, so the
  // fogged terrain never meets a hard line.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(160, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { horizon: { value: new Color(MIST) }, top: { value: new Color(SLATE) } },
      vertexShader: "varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader:
        "uniform vec3 horizon; uniform vec3 top; varying vec3 vDir; void main(){ float h = smoothstep(-0.02, 0.5, vDir.y); gl_FragColor = vec4(mix(horizon, top, h), 1.0); }"
    })
  );
  scene.add(sky);

  const terrainGeo = new THREE.PlaneGeometry(160, 160, 170, 170);
  terrainGeo.rotateX(-Math.PI / 2);
  const pos = terrainGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r2 = x * x + z * z;
    let h = fbm(x * 0.045 + 7, z * 0.045 + 3) * 4.2 - 1.6;
    h -= 2.0 * Math.exp(-r2 / 90); // a shallow basin under the board
    h += Math.min(r2 / 900, 2.5); // hills rise toward the edges
    pos.setY(i, h - 1.8);
  }
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ color: 0x35404b, roughness: 0.95, metalness: 0 }));
  scene.add(terrain);

  // ---------- lights ----------

  const key = new THREE.DirectionalLight(0xd9e2ec, 1.8);
  key.position.set(-6, 9, 7);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xb8c4d0, 0.7);
  fill.position.set(4, 1, 9);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0x9fb3c4, 1.1);
  rim.position.set(7, 3, -8);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight(0x9aa6b2, 0x1c2229, 0.9));

  // Metal finishes. A real reflection map costs about a second of shader compiling on
  // Windows (Direct3D), so the metals use matcaps instead: a small painted sphere,
  // drawn here on a canvas, that stands in for studio lighting. No image files.
  function matcap(light, base, dark) {
    const size = 128;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    const body = g.createRadialGradient(size * 0.38, size * 0.32, 2, size / 2, size / 2, size / 2);
    body.addColorStop(0, light);
    body.addColorStop(0.42, base);
    body.addColorStop(1, dark);
    g.fillStyle = body;
    g.fillRect(0, 0, size, size);
    // a second, softer highlight low on the right, like a rim light
    const rimSpot = g.createRadialGradient(size * 0.74, size * 0.78, 0, size * 0.74, size * 0.78, size * 0.24);
    rimSpot.addColorStop(0, "rgba(255, 255, 255, 0.35)");
    rimSpot.addColorStop(1, "rgba(255, 255, 255, 0)");
    g.fillStyle = rimSpot;
    g.fillRect(0, 0, size, size);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshMatcapMaterial({ matcap: texture });
  }

  // ---------- the board and its parts ----------

  const rig = new THREE.Group();
  rig.position.fromArray(CAMERA.target);
  scene.add(rig);

  const mat = {
    pcb: new THREE.MeshPhysicalMaterial({ color: 0x10302c, roughness: 0.5, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.35 }),
    copper: matcap("#ffe0b8", "#c07a3e", "#3b1c0a"),
    silver: matcap("#ffffff", "#b9bfc6", "#3a3f45"),
    gold: matcap("#fff1c4", "#d2a24a", "#4a3410"),
    battery: new THREE.MeshStandardMaterial({ color: 0x1b2027, roughness: 0.45, metalness: 0.25 }),
    resistor: new THREE.MeshStandardMaterial({ color: 0xd8c6a0, roughness: 0.6 }),
    padGlow: new THREE.MeshStandardMaterial({ color: 0x0f766e, emissive: 0x2dd4bf, emissiveIntensity: 2.4 }),
    red: new THREE.MeshStandardMaterial({ color: 0xd63a2f, roughness: 0.4 }),
    black: new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.4 }),
    edge: new THREE.LineBasicMaterial({ color: 0x5fd4c4, transparent: true, opacity: 0.35 })
  };

  function makePart(part) {
    const g = new THREE.Group();
    if (part.kind === "board") {
      g.add(new THREE.Mesh(new post.RoundedBoxGeometry(4.4, 3.0, 0.16, 4, 0.06), mat.pcb));
      g.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(4.4, 3.0, 0.16)), mat.edge));
    } else if (part.kind === "battery") {
      g.add(new THREE.Mesh(new post.RoundedBoxGeometry(0.56, 1.1, 0.46, 3, 0.06), mat.battery));
      const band = new THREE.Mesh(new post.RoundedBoxGeometry(0.58, 0.18, 0.48, 2, 0.04), mat.copper);
      band.position.y = 0.36;
      g.add(band);
      for (const x of [-0.12, 0.12]) {
        const terminal = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 20), mat.silver);
        terminal.position.set(x, 0.6, 0);
        g.add(terminal);
      }
    } else if (part.kind === "resistor") {
      // dog-bone body, turned on a lathe
      const profile = [[0, -0.3], [0.07, -0.3], [0.09, -0.26], [0.09, -0.2], [0.075, -0.15], [0.075, 0.15], [0.09, 0.2], [0.09, 0.26], [0.07, 0.3], [0, 0.3]].map(([r, y]) => new Vector2(r, y));
      g.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 28), mat.resistor));
      colorBands(part.ohms).forEach((color, i) => {
        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(0.079, 0.079, 0.035, 28),
          new THREE.MeshStandardMaterial({ color: BAND_HEX[color], roughness: 0.5, metalness: color === "gold" ? 0.8 : 0 })
        );
        band.position.y = [-0.12, -0.05, 0.02, 0.15][i];
        g.add(band);
      });
      for (const sign of [1, -1]) {
        const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.14, 8), mat.silver);
        lead.position.y = sign * 0.37;
        g.add(lead);
      }
    } else if (part.kind === "bus") {
      const length = Math.hypot(part.to[0] - part.from[0], part.to[1] - part.from[1]) + 0.07;
      const horizontal = part.from[1] === part.to[1];
      g.add(new THREE.Mesh(new post.RoundedBoxGeometry(horizontal ? length : 0.07, horizontal ? 0.07 : length, 0.05, 2, 0.02), mat.copper));
    } else if (part.kind === "pad") {
      g.add(new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 12, 32), mat.gold));
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.045, 24), mat.padGlow);
      dot.position.z = 0.005;
      g.add(dot);
    }
    return g;
  }

  const assembly = new THREE.Group();
  rig.add(assembly);
  const parts = PARTS.map((part, index) => {
    const object = makePart(part);
    assembly.add(object);
    return { part, object, index };
  });
  const byId = Object.fromEntries(parts.map((p) => [p.part.id, p]));

  // The warm core: a bright bead that the bloom turns into a glow, plus the light it gives off.
  const core = new THREE.Group();
  core.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 16), new THREE.MeshBasicMaterial({ color: new Color(0xfff1d6).multiplyScalar(3) })));
  const coreLight = new THREE.PointLight(0xffe2b8, 22, 9, 2);
  core.add(coreLight);
  rig.add(core);

  // Probes: the tip sits at the group's origin and the handle leans back toward the camera.
  function makeProbe(handle) {
    const probe = new THREE.Group();
    const body = new THREE.Group();
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.16, 16), mat.silver);
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = 0.08;
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 10, 24), handle);
    guard.position.z = 0.2;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.62, 20), handle);
    grip.rotation.x = Math.PI / 2;
    grip.position.z = 0.52;
    body.add(tip, guard, grip);
    body.rotation.x = -0.55;
    probe.add(body);
    rig.add(probe);
    return probe;
  }
  const probes = { red: makeProbe(mat.red), black: makeProbe(mat.black) };
  const probeLean = { red: -0.35, black: 0.35 };
  const probeFloat = { red: [2.8, 1.4, 2.2], black: [-2.9, -1.2, 2.4] };

  // ---------- post-processing ----------

  const composer = new post.EffectComposer(renderer);
  composer.addPass(new post.RenderPass(scene, camera));
  const bloomPass = new post.UnrealBloomPass(new Vector2(256, 256), 0.55, 0.6, 0.86);
  composer.addPass(bloomPass);
  composer.addPass(new post.OutputPass());

  // Compile the scene's shaders off the main thread where the browser can (Chrome and
  // Edge can). Without this the first frame freezes the page while they compile.
  try {
    await renderer.compileAsync?.(scene, camera);
  } catch {
    // falls back to compiling on the first frame
  }

  // ---------- callouts: HTML labels tracked to 3D points ----------

  const calloutLayer = stage.querySelector(".callouts");
  const lineLayer = stage.querySelector(".callout-lines");
  const callouts = [...(calloutLayer?.querySelectorAll(".callout") ?? [])].map((label) => {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    dot.setAttribute("r", "2.5");
    lineLayer.append(line, dot);
    const anchor = label.dataset.anchor;
    return { label, line, dot, object: anchor === "battery" ? byId.battery.object : byId[`pad-${anchor}`].object, offset: anchor === "battery" ? [0, 0.62, 0] : [0, 0, 0] };
  });

  // ---------- state, input and sizing ----------

  const state = {
    progress: 0,
    shownProgress: 0,
    step: 0,
    yaw: 0,
    yawVelocity: 0,
    pitch: 0,
    tilt: { x: 0, y: 0 },
    tiltShown: { x: 0, y: 0 },
    // where the board sits on screen, as a fraction of the stage: it moves away from
    // whichever side the chapter text is on, so the words never cover it
    shift: { x: 0, y: 0 },
    shiftShown: { x: 0, y: 0 },
    textSide: null,
    dragging: null,
    frames: 0,
    running: false,
    visible: true,
    dirty: true
  };

  let size = { w: 1, h: 1 };
  function resize() {
    const w = stage.clientWidth || window.innerWidth;
    const h = stage.clientHeight || window.innerHeight;
    size = { w, h };
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(w, h);
    bloomPass.resolution.set(w / 2, h / 2);
    camera.aspect = w / h;
    // narrow screens: pull back so the whole board fits
    camera.fov = w < h ? 46 : 34;
    camera.updateProjectionMatrix();
    aimShift();
    state.dirty = true;
  }

  // Wide screens: slide sideways, away from the text. Narrow screens put the text at the
  // bottom, so the board lifts up instead.
  function aimShift() {
    const side = state.step ? state.textSide : null;
    if (size.w > 900) state.shift = { x: side === "left" ? 0.13 : side === "right" ? -0.13 : 0, y: 0 };
    else state.shift = { x: 0, y: side ? 0.17 : 0 };
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  resize();

  const ignoreTarget = (target) => target.closest("a, button, .hud, .chapter");

  function onPointerDown(event) {
    if (event.button !== 0 || ignoreTarget(event.target)) return;
    state.dragging = { x: event.clientX, y: event.clientY, pointerType: event.pointerType };
    state.yawVelocity = 0;
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("is-dragging");
    wake();
  }
  function onPointerMove(event) {
    const box = stage.getBoundingClientRect();
    state.tilt.x = (event.clientX - box.left) / box.width - 0.5;
    state.tilt.y = (event.clientY - box.top) / box.height - 0.5;
    if (state.dragging) {
      const dx = event.clientX - state.dragging.x;
      const dy = event.clientY - state.dragging.y;
      state.dragging.x = event.clientX;
      state.dragging.y = event.clientY;
      state.yawVelocity = -dx * 0.006;
      state.yaw += state.yawVelocity;
      // touch only orbits sideways, so a vertical swipe still scrolls the page
      if (state.dragging.pointerType !== "touch") state.pitch = Math.min(Math.max(state.pitch + dy * 0.004, -0.2), 0.35);
    }
    wake();
  }
  function onPointerUp() {
    if (!state.dragging) return;
    state.dragging = null;
    stage.classList.remove("is-dragging");
    if (reduceMotion) state.yawVelocity = 0;
  }
  stage.addEventListener("pointerdown", onPointerDown);
  stage.addEventListener("pointermove", onPointerMove);
  stage.addEventListener("pointerup", onPointerUp);
  stage.addEventListener("pointercancel", onPointerUp);

  // Stop drawing when the world is off screen or the tab is hidden. The bench below
  // shouldn't pay for a 3D scene nobody can see.
  const section = stage.closest(".world") ?? stage;
  const visibility = new IntersectionObserver(([entry]) => {
    state.visible = entry.isIntersecting;
    if (state.visible) wake();
  });
  visibility.observe(section);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) wake();
  });

  // ---------- per-frame update ----------

  const tmp = new Vector3();
  const tipTarget = new Vector3();
  // seconds since the last frame, and since the world started (for the floating drift)
  const clock = { last: performance.now(), elapsed: 0 };
  function tickClock() {
    const now = performance.now();
    const dt = (now - clock.last) / 1000;
    clock.last = now;
    clock.elapsed += dt;
    return dt;
  }
  const frameTimes = [];
  let quality = 2; // 2 = full, 1 = lower resolution, 0 = no bloom

  function nodePosition(node, out) {
    const pad = byId[`pad-${node}`].object;
    pad.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(pad.matrixWorld);
    rig.worldToLocal(out);
    out.z += 0.06;
    return out;
  }

  function update(dt, time) {
    const ease = reduceMotion ? 1 : 1 - Math.exp(-dt * 4);
    state.shownProgress += (state.progress - state.shownProgress) * ease;
    state.tiltShown.x += (state.tilt.x - state.tiltShown.x) * (reduceMotion ? 1 : 1 - Math.exp(-dt * 3));
    state.tiltShown.y += (state.tilt.y - state.tiltShown.y) * (reduceMotion ? 1 : 1 - Math.exp(-dt * 3));
    const glide = reduceMotion ? 1 : 1 - Math.exp(-dt * 2.5);
    state.shiftShown.x += (state.shift.x - state.shiftShown.x) * glide;
    state.shiftShown.y += (state.shift.y - state.shiftShown.y) * glide;

    // inertia after a drag
    if (!state.dragging && Math.abs(state.yawVelocity) > 0.0001) {
      state.yaw += state.yawVelocity;
      state.yawVelocity *= Math.pow(0.9, dt * 60);
    }

    const t = assemblyAt(state.shownProgress);
    for (const { part, object, index } of parts) {
      const pose = partPose(part, t);
      object.position.fromArray(pose.position);
      object.rotation.set(...pose.rotation);
      // weightless drift while a part is still floating
      if (!reduceMotion && pose.settled < 1) {
        const drift = (1 - pose.settled) * 0.05;
        object.position.y += Math.sin(time * 0.9 + index * 1.7) * drift;
        object.rotation.z += Math.sin(time * 0.6 + index) * drift * 0.6;
      }
    }

    // the core sits in front of the cluster, then tucks behind the board as it locks
    core.position.set(0, 0, lerp(0.9, -0.45, t));
    coreLight.intensity = lerp(22, 14, t);

    // probes float until chapter 1, then sit on whatever nodes the chapter uses
    const chapter = CHAPTERS[state.step - 1];
    for (const lead of ["red", "black"]) {
      const probe = probes[lead];
      if (chapter) nodePosition(chapter[lead], tipTarget);
      else tipTarget.fromArray(probeFloat[lead]).add(tmp.set(0, Math.sin(time * 0.8 + (lead === "red" ? 0 : 2)) * 0.08, 0));
      probe.position.lerp(tipTarget, reduceMotion ? 1 : 1 - Math.exp(-dt * 6));
      probe.rotation.set(0, probeLean[lead], chapter ? 0 : Math.sin(time * 0.5) * 0.1);
    }

    // camera: scroll sets the base angle, dragging adds to it, the mouse nudges it a little
    const cam = cameraAt(state.shownProgress);
    const azimuth = cam.azimuth + state.yaw + state.tiltShown.x * 0.08;
    const elevation = cam.elevation + state.pitch - state.tiltShown.y * 0.04;
    // never closer than the distance where the whole board (and pad B) fits across, which
    // only matters on tall phone screens
    const fit = BOARD_HALF_WIDTH / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
    const radius = Math.max(cam.radius, fit);
    const target = tmp.fromArray(CAMERA.target);
    camera.position.set(
      target.x + radius * Math.cos(elevation) * Math.sin(azimuth),
      target.y + radius * Math.sin(elevation),
      target.z + radius * Math.cos(elevation) * Math.cos(azimuth)
    );
    camera.lookAt(target);
    camera.setViewOffset(size.w, size.h, -state.shiftShown.x * size.w, state.shiftShown.y * size.h, size.w, size.h);

    stage.dataset.assembly = t.toFixed(2);
  }

  function placeCallouts() {
    if (!callouts.length) return;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    for (const c of callouts) {
      c.object.updateWorldMatrix(true, false);
      tmp.fromArray(c.offset).applyMatrix4(c.object.matrixWorld).project(camera);
      const visible = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
      const x = (tmp.x * 0.5 + 0.5) * w;
      const y = (-tmp.y * 0.5 + 0.5) * h;
      const lx = x + 46;
      const ly = y - 34;
      c.label.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
      c.label.style.opacity = visible ? "1" : "0";
      c.line.setAttribute("x1", x.toFixed(1));
      c.line.setAttribute("y1", y.toFixed(1));
      c.line.setAttribute("x2", (lx - 4).toFixed(1));
      c.line.setAttribute("y2", (ly + 9).toFixed(1));
      c.dot.setAttribute("cx", x.toFixed(1));
      c.dot.setAttribute("cy", y.toFixed(1));
      c.line.style.opacity = c.dot.style.opacity = visible ? "1" : "0";
    }
  }

  // Slow machine? Drop the resolution first, then the glow. Checked once every 45 frames.
  function adaptQuality(dt) {
    frameTimes.push(dt);
    if (frameTimes.length < 45) return;
    const average = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
    frameTimes.length = 0;
    if (average > 1 / 30 && quality > 0) {
      quality -= 1;
      if (quality === 1) {
        pixelRatio = Math.max(0.6, pixelRatio * 0.7);
        resize();
      } else {
        bloomPass.enabled = false;
      }
      stage.dataset.quality = String(quality);
    }
  }

  function frame() {
    if (!state.running) return;
    if (!state.visible || document.hidden) {
      state.running = false;
      return;
    }
    const dt = Math.min(tickClock(), 0.1);
    const time = clock.elapsed;
    const settling =
      Math.abs(state.progress - state.shownProgress) > 0.0005 ||
      Math.abs(state.yawVelocity) > 0.0001 ||
      Math.abs(state.shift.x - state.shiftShown.x) + Math.abs(state.shift.y - state.shiftShown.y) > 0.0005;
    if (reduceMotion && !state.dirty && !settling) {
      state.running = false; // nothing moves on its own with reduced motion, so stop until something changes
      stage.dataset.frames = String(state.frames);
      return;
    }
    state.dirty = false;
    update(dt, time);
    composer.render(dt);
    placeCallouts();
    adaptQuality(dt);
    state.frames += 1;
    if (state.frames % 10 === 0) {
      stage.dataset.frames = String(state.frames);
      stage.dataset.yaw = state.yaw.toFixed(3);
    }
    requestAnimationFrame(frame);
  }

  function wake() {
    state.dirty = true;
    if (state.running || !state.visible || document.hidden) return;
    state.running = true;
    tickClock(); // so the first frame after a pause doesn't jump
    requestAnimationFrame(frame);
  }

  stage.dataset.renderer = "webgl";
  stage.dataset.quality = String(quality);
  update(0, 0);
  wake();

  return {
    setProgress(p) {
      state.progress = Math.min(Math.max(p, 0), 1);
      wake();
    },
    // n is 0 before the first chapter, then 1 to 4. textSide is "left" or "right".
    setStep(n, textSide = null) {
      state.step = n;
      state.textSide = textSide;
      aimShift();
      wake();
    }
  };
}
