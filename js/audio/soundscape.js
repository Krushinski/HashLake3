// ============================================================================
// Bitcoin Lake — soundscape.js
// A fully procedural ambient layer (no audio files): filtered-noise water
// and wind that deepen with the storm, distant thunder after each flash,
// firework pops, and a low sub-thump for whales and blocks.
// Off by default; browsers require a user gesture, so it arms on toggle.
// ============================================================================

import { state } from '../state/engine.js';

let ctx = null;
let master = null;
let bed = null;            // { noiseSrc, filter, gain, lfoGain }
let enabled = false;

function ensureContext() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = 0.0;
  master.connect(ctx.destination);

  // --- Noise bed: pink-ish noise -> lowpass (storm opens it up) -> slow lap LFO
  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.013;
    b2 = 0.950 * b2 + white * 0.009;
    data[i] = (b0 + b1 + b2) * 2.2;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 320;
  filter.Q.value = 0.4;

  const bedGain = ctx.createGain();
  bedGain.gain.value = 0.07;

  // Lap LFO: a slow amplitude swell, like water against a hull.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.13;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.025;
  lfo.connect(lfoDepth);
  lfoDepth.connect(bedGain.gain);

  src.connect(filter).connect(bedGain).connect(master);
  src.start();
  lfo.start();

  bed = { src, filter, gain: bedGain };
}

export function setSoundEnabled(on) {
  enabled = on;
  if (on) {
    ensureContext();
    if (ctx.state === 'suspended') ctx.resume();
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 1.2);
  } else if (ctx) {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.0, ctx.currentTime + 0.6);
  }
}

export function isSoundEnabled() { return enabled; }

// Call ~per frame (cheap; just retargets params).
export function updateSound() {
  if (!enabled || !ctx || !bed) return;
  const storm = state.dials.skyDark;
  const t = ctx.currentTime;
  bed.filter.frequency.setTargetAtTime(320 + storm * 1700 + state.dials.wind * 600, t, 0.8);
  bed.gain.gain.setTargetAtTime(0.05 + storm * 0.20 + state.dials.rain * 0.06, t, 0.8);
}

// ---- One-shots -------------------------------------------------------------

function noiseBurst({ dur = 2.5, freq = 120, gain = 0.5, attack = 0.02, type = 'lowpass' }) {
  if (!enabled || !ctx) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  const t = ctx.currentTime;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start();
  src.stop(t + dur + 0.1);
}

function subThump(freq = 55, gain = 0.55, dur = 0.7) {
  if (!enabled || !ctx) return;
  const o = ctx.createOscillator();
  o.type = 'sine';
  const t = ctx.currentTime;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start();
  o.stop(t + dur + 0.1);
}

/** Distant thunder: delayed low rumble after the visual flash. */
export function thunder() {
  if (!enabled || !ctx) return;
  const delay = 0.5 + Math.random() * 1.6;
  setTimeout(() => {
    noiseBurst({ dur: 2.6 + Math.random() * 1.4, freq: 120, gain: 0.5 });
    subThump(42, 0.35, 1.6);
  }, delay * 1000);
}

/** Firework pop (mega = bigger). */
export function fireworkPop(mega = false) {
  noiseBurst({ dur: mega ? 1.1 : 0.5, freq: mega ? 900 : 1400, gain: mega ? 0.35 : 0.2 });
  if (mega) subThump(60, 0.3, 0.8);
}

/** Whale: deep displacement thud + watery splash hiss. */
export function whaleThud(btc = 5) {
  const size = Math.min(1.6, 0.6 + Math.log10(Math.max(2, btc)) * 0.5);
  subThump(55, 0.5 * size, 0.9);
  noiseBurst({ dur: 1.2 * size, freq: 2600, gain: 0.16 * size, type: 'bandpass' });
}

/** New block: a single resonant low beat. */
export function blockBeatSound() {
  subThump(72, 0.32, 0.5);
}
