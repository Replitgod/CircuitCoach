// audio.js (Sid)
// A tiny synth for the bench, built from oscillators and a noise burst. No sound files,
// so nothing to download, nothing to license, and it works offline.
//
// It starts muted. The AudioContext isn't created until someone turns sound on, since
// browsers block audio until there's a click anyway.
//
// createSoundEngine takes the AudioContext class as a parameter so the Node tests can
// hand it a fake one and check what gets played.

// Volumes are deliberately low: this sits under the work, it isn't a game soundtrack.
export const RECIPES = Object.freeze({
  ambient: { gain: 0.035, freqs: [55, 82.4, 110.3], filter: 520, fadeIn: 1.6, fadeOut: 0.4 },
  click: { gain: 0.06, duration: 0.03, band: 3400 },
  reading: { gain: 0.045, duration: 0.09, freqs: [1240, 1860] },
  chime: { gain: 0.05, duration: 1.4, freqs: [1318.5, 1975.5] }
});

export function createSoundEngine({ AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext } = {}) {
  let ctx = null;
  let master = null;
  let noise = null;
  let ambient = null;
  let enabled = false;
  const played = [];

  function ensureContext() {
    if (ctx) return ctx;
    ctx = new AudioContextClass();
    master = ctx.createGain();
    master.gain.value = 1;
    master.connect(ctx.destination);

    // 50 ms of white noise, reused for every click
    const length = Math.floor(ctx.sampleRate * 0.05);
    noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  // A quiet, slowly breathing drone: three detuned sines through a low-pass filter.
  function startAmbient() {
    if (ambient) return;
    const r = RECIPES.ambient;
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(r.gain, now + r.fadeIn);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = r.filter;
    filter.connect(gain);
    gain.connect(master);

    const oscillators = r.freqs.map((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? "sine" : "triangle";
      osc.frequency.value = f;
      osc.detune.value = (i - 1) * 6;
      osc.connect(filter);
      osc.start(now);
      return osc;
    });
    ambient = { gain, oscillators };
  }

  function stopAmbient() {
    if (!ambient) return;
    const { gain, oscillators } = ambient;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + RECIPES.ambient.fadeOut);
    for (const osc of oscillators) osc.stop(now + RECIPES.ambient.fadeOut + 0.05);
    ambient = null;
  }

  // Short envelope: up fast, then an exponential fall so nothing ends on a pop.
  function envelope(peak, duration) {
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    gain.connect(master);
    return { gain, now };
  }

  const players = {
    // a probe touching down: a filtered tick of noise
    click() {
      const r = RECIPES.click;
      const { gain, now } = envelope(r.gain, r.duration);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = r.band;
      filter.connect(gain);
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.connect(filter);
      source.start(now);
      source.stop(now + r.duration);
    },
    // the meter settling: two quick high blips
    reading() {
      const r = RECIPES.reading;
      r.freqs.forEach((f, i) => {
        const { gain, now } = envelope(r.gain, r.duration);
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = f;
        osc.connect(gain);
        osc.start(now + i * 0.05);
        osc.stop(now + i * 0.05 + r.duration);
      });
    },
    // the board hitting 6.00 V: a soft two-note bell
    chime() {
      const r = RECIPES.chime;
      r.freqs.forEach((f, i) => {
        const { gain, now } = envelope(r.gain / (i + 1), r.duration);
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = f;
        osc.connect(gain);
        osc.start(now + i * 0.12);
        osc.stop(now + i * 0.12 + r.duration);
      });
    }
  };

  return {
    get supported() {
      return Boolean(AudioContextClass);
    },
    get enabled() {
      return enabled;
    },
    get played() {
      return [...played];
    },

    async setEnabled(on) {
      if (!AudioContextClass) return false;
      enabled = Boolean(on);
      if (enabled) {
        ensureContext();
        // Not awaited: some browsers hold this promise until they're happy with the
        // gesture, and the button shouldn't wait on that. Sounds queue until it resumes.
        ctx.resume?.()?.catch?.(() => {});
        startAmbient();
      } else if (ctx) {
        stopAmbient();
      }
      return enabled;
    },

    // Returns true if something played. Does nothing at all while muted.
    play(name) {
      if (!enabled || !ctx || !players[name]) return false;
      players[name]();
      played.push(name);
      return true;
    }
  };
}

// Hooks the engine up to the page: the HUD toggle, plus the events app.js sends
// when a probe moves, the meter reads, or the output is verified at 6.00 V.
export function connectSound(button, engine = createSoundEngine()) {
  if (!button) return engine;
  if (!engine.supported) {
    button.disabled = true;
    button.textContent = "Sound: Not available";
    return engine;
  }

  const render = () => {
    button.textContent = `Sound: ${engine.enabled ? "On" : "Off"}`;
    button.setAttribute("aria-pressed", String(engine.enabled));
    document.documentElement.dataset.sound = engine.enabled ? "on" : "off";
  };

  button.addEventListener("click", async () => {
    await engine.setEnabled(!engine.enabled);
    render();
  });

  const cue = (name) => {
    if (engine.play(name)) {
      button.dataset.lastSound = name;
      button.dataset.sounds = String(engine.played.length);
    }
  };
  document.addEventListener("cc:probe", () => cue("click"));
  document.addEventListener("cc:reading", () => cue("reading"));
  document.addEventListener("cc:verified", () => cue("chime"));

  render();
  return engine;
}
