// ============================================================================
// Bitcoin Lake — State Engine
// Raw feeds → one smoothed stormIndex (0–100) → continuous scene dials,
// plus discrete event beats. The renderer reads `state` and subscribes to
// events; it never touches raw data. (Continuous metrics are the weather;
// discrete events are the punctuation.)
// ============================================================================

import { CONFIG } from '../config.js';
import { raw, health, on as onData } from '../data/sources.js';

const W = CONFIG.STORM_INDEX_WEIGHTS;
const C = CONFIG.CALIBRATION;

// --- math helpers -----------------------------------------------------------
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// --- public state (read-only outside this module) ----------------------------
export const state = {
  // headline
  stormIndex: 8,          // smoothed, 0–100 (what the world expresses)
  stormTarget: 8,         // instantaneous target before smoothing
  storm: 0.08,            // stormIndex / 100
  band: 'Serene',
  bandIndex: 0,

  // continuous dials, all 0..1, derived from the smoothed storm
  dials: { chop: 0, wind: 0, rain: 0, lightning: 0, skyDark: 0, fog: 0, activity: 0 },

  // overlays
  fire: 0,                // 0..1 crash inferno
  fireworks: 0,           // 0..1 rally celebration
  staleness: 0,           // 0..1 oracle uncertainty (fog/desaturation, never apocalypse)

  // world clock
  timeOfDay: 0.5,         // 0..1 local day fraction (serene-biased in renderer)

  // for Debug Mode: which metrics are causing the mood
  contributions: {
    priceTrend: 0, networkHealth: 0, feePressure: 0,
    mempoolCongestion: 0, dataFreshness: 0,
  },
  components: { volatility: 0, drawdown: 0, blockTiming: 0, difficulty: 0, hashrate: 0 },

  // live readouts
  price: null, chg24: null, chg7: null, fastestFee: null,
  mempoolCount: null, blockHeight: null, lastBlockAgeMin: null,
  hashrateDipPct: null, diffChangePct: null,

  // mode
  manual: false,          // true while a demo/override is active
};

const BANDS = [
  { max: 20,  name: 'Serene' },
  { max: 40,  name: 'Uneasy' },
  { max: 60,  name: 'Volatile' },
  { max: 80,  name: 'Storm' },
  { max: 101, name: 'Apocalyptic' },
];

// --- event fan-out ------------------------------------------------------------
const listeners = { whale: [], block: [], gust: [], bandchange: [] };
export function on(event, fn) { listeners[event].push(fn); }
function emit(event, payload) {
  for (const fn of listeners[event]) { try { fn(payload); } catch (e) { console.warn(e); } }
}

// --- manual overrides (Debug Mode demos) --------------------------------------
const manual = { storm: null, fire: null, fireworks: null };
export function setManualStorm(v)     { manual.storm = v; state.manual = anyManual(); }
export function setManualFire(v)      { manual.fire = v; state.manual = anyManual(); }
export function setManualFireworks(v) { manual.fireworks = v; state.manual = anyManual(); }
export function resumeLive() {
  manual.storm = manual.fire = manual.fireworks = null;
  state.manual = false;
}
function anyManual() {
  return manual.storm !== null || manual.fire !== null || manual.fireworks !== null;
}
export function triggerWhale(btc = 8) { emit('whale', { btc }); }
export function triggerBlock()        { emit('block', { height: raw.blockHeight ?? 0 }); }
export function triggerGust()         { emit('gust', {}); }

// --- wire data events ----------------------------------------------------------
let lastGustAt = 0;
export function initEngine() {
  onData('whale', (w) => emit('whale', w));
  onData('block', (b) => emit('block', b));
  onData('price', ({ move }) => {
    if (move >= C.gustPct && Date.now() - lastGustAt > 12_000) {
      lastGustAt = Date.now();
      emit('gust', {});
    }
  });
}

// --- component scores ------------------------------------------------------------
function volatilityScore() {
  const ps = raw.prices;
  if (ps.length < 6) return 0;
  let sumSq = 0, n = 0;
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1].p, b = ps[i].p;
    if (a > 0) { const m = (b - a) / a; sumSq += m * m; n++; }
  }
  if (n === 0) return 0;
  const rms = Math.sqrt(sumSq / n);
  return clamp01(rms / C.volScale);
}

function drawdownScore() {
  const dd24 = raw.chg24 === null ? 0 : smoothstep(0, C.drawdown24Max, raw.chg24);
  const dd7  = raw.chg7  === null ? 0 : smoothstep(0, C.drawdown7Max,  raw.chg7);
  return clamp01(dd24 + 0.4 * dd7);
}

function blockTimingScore() {
  if (!raw.lastBlockTime) return 0;
  const mins = (Date.now() - raw.lastBlockTime) / 60000;
  state.lastBlockAgeMin = mins;
  return smoothstep(C.blockSlowMin, C.blockSlowMax, mins);
}

function freshnessScore() {
  // Average staleness of the two heartbeat feeds. Stale data should read as
  // *uncertainty* (fog), and only mildly as storm — never instant apocalypse.
  const now = Date.now();
  const age = (t) => t ? (now - t) / 1000 : C.deadAfterSec;
  const sPrice = smoothstep(C.staleAfterSec, C.deadAfterSec, age(raw.priceAt));
  const sMem   = smoothstep(C.staleAfterSec, C.deadAfterSec, age(raw.mempoolAt));
  return (sPrice + sMem) / 2;
}

// --- main update (called every frame with dt seconds) -----------------------------
let mempoolDeltaEMA = 0;

export function updateEngine(dt) {
  // ---- component scores ----
  const vol    = volatilityScore();
  const dd     = drawdownScore();
  const priceT = clamp01(0.55 * vol + 0.45 * dd);

  const bt     = blockTimingScore();
  const diffS  = raw.diffChangePct === null ? 0 : smoothstep(0, C.difficultyDrop, raw.diffChangePct);
  const hashS  = raw.hashrateDipPct === null ? 0 : smoothstep(0, C.hashrateDip, raw.hashrateDipPct);
  const netT   = clamp01(0.6 * bt + 0.25 * diffS + 0.15 * hashS);

  const feeT   = raw.fastestFee === null ? 0 : clamp01((raw.fastestFee - 1) / C.feeMax);
  const congT  = raw.mempoolCount === null ? 0 : clamp01(raw.mempoolCount / C.congMax);
  const freshT = freshnessScore();

  state.components.volatility = vol;
  state.components.drawdown   = dd;
  state.components.blockTiming = bt;
  state.components.difficulty = diffS;
  state.components.hashrate   = hashS;

  state.contributions.priceTrend        = W.priceTrend * priceT * 100;
  state.contributions.networkHealth     = W.networkHealth * netT * 100;
  state.contributions.feePressure       = W.feePressure * feeT * 100;
  state.contributions.mempoolCongestion = W.mempoolCongestion * congT * 100;
  state.contributions.dataFreshness     = W.dataFreshness * freshT * 100;

  // ---- fire / fireworks from 24h change ----
  let fireTarget = 0, fwTarget = 0;
  if (raw.chg24 !== null) {
    if (raw.chg24 <= C.fireAt)      fireTarget = smoothstep(C.fireAt, C.fireMax, raw.chg24);
    if (raw.chg24 >= C.fireworksAt) fwTarget   = smoothstep(C.fireworksAt, C.fireworksMax, raw.chg24);
  }
  if (manual.fire !== null)      fireTarget = manual.fire;
  if (manual.fireworks !== null) fwTarget   = manual.fireworks;

  // ---- storm target ----
  let target = 100 * clamp01(
    W.priceTrend * priceT +
    W.networkHealth * netT +
    W.feePressure * feeT +
    W.mempoolCongestion * congT +
    W.dataFreshness * freshT
  );

  // A crash must feel apocalyptic, not just "orange particles":
  // fire force-couples the weather toward storm.
  if (fireTarget > 0) target = Math.max(target, 55 + 35 * fireTarget);
  if (manual.storm !== null) target = manual.storm;

  state.stormTarget = target;

  // ---- smoothing (30–90 s perceived transitions) ----
  const tau = CONFIG.TRANSITION_SMOOTHING_SECONDS;
  const k = 1 - Math.exp(-dt / tau);
  state.stormIndex += (target - state.stormIndex) * k;
  state.storm = state.stormIndex / 100;

  // fire/fireworks ramp faster (they're punctuation) but still ease
  const kFx = 1 - Math.exp(-dt / 6);
  state.fire      += (fireTarget - state.fire) * kFx;
  state.fireworks += (fwTarget - state.fireworks) * kFx;
  if (state.fire < 0.004) state.fire = fireTarget > 0 ? state.fire : 0;
  if (state.fireworks < 0.004) state.fireworks = fwTarget > 0 ? state.fireworks : 0;

  state.staleness += (freshT - state.staleness) * k;

  // ---- band with hysteresis (no flicker at edges) ----
  const h = CONFIG.BAND_HYSTERESIS;
  const idx = state.bandIndex;
  let next = idx;
  // move up only if we clear the upper edge by +h, down only past lower edge −h
  while (next < BANDS.length - 1 && state.stormIndex > BANDS[next].max + h) next++;
  while (next > 0 && state.stormIndex < BANDS[next - 1].max - h) next--;
  if (next !== idx) {
    state.bandIndex = next;
    state.band = BANDS[next].name;
    emit('bandchange', { band: state.band, index: next });
  }

  // ---- dials from smoothed storm ----
  const i = state.storm;
  const d = state.dials;
  d.chop      = i;
  d.wind      = smoothstep(0.05, 1.0, i);
  d.rain      = smoothstep(0.34, 0.88, i);
  d.lightning = smoothstep(0.62, 1.0, i);
  d.skyDark   = smoothstep(0.28, 0.95, i);
  d.fog       = smoothstep(0.42, 1.0, i) * 0.85 + state.staleness * 0.35; // oracle haze

  // activity: how fast the mempool is changing → restless water, mood-free
  if (raw.mempoolPrev !== null && raw.mempoolCount !== null) {
    const delta = Math.abs(raw.mempoolCount - raw.mempoolPrev);
    mempoolDeltaEMA += (delta - mempoolDeltaEMA) * Math.min(1, dt * 0.4);
  }
  d.activity = clamp01(mempoolDeltaEMA / 5000);

  // ---- clock ----
  const now = new Date();
  state.timeOfDay = (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400;

  // ---- readouts ----
  state.price = raw.price;
  state.chg24 = raw.chg24;
  state.chg7 = raw.chg7;
  state.fastestFee = raw.fastestFee;
  state.mempoolCount = raw.mempoolCount;
  state.blockHeight = raw.blockHeight;
  state.hashrateDipPct = raw.hashrateDipPct;
  state.diffChangePct = raw.diffChangePct;
}

export { health };
