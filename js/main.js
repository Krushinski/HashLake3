// ============================================================================
// Bitcoin Lake — main.js
// Boot order: service worker -> data feeds -> state engine -> world ->
// UI / debug / analytics -> loading veil fade. Also schedules the daily
// hygiene reload (wall pieces run for months; a quiet 4 AM refresh keeps
// memory pristine without anyone ever seeing it).
// ============================================================================

import { CONFIG } from './config.js';
import { startFeeds, setAnalyticsHook } from './data/sources.js';
import { initEngine, on as onEngine, state } from './state/engine.js';
import { createWorld } from './scene/world.js';
import {
  initUI, caption, captionWhale, captionBlock, captionGust, captionBand,
} from './ui/ui.js';
import { initDebug, toggleDebug } from './ui/debug.js';
import { initAnalytics, trackEvent } from './analytics/analytics.js';
import { setSoundEnabled, updateSound, thunder, fireworkPop, whaleThud, blockBeatSound } from './audio/soundscape.js';
import { cache } from './data/cache.js';

// ---- Service worker ----------------------------------------------------------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) =>
      console.warn('[btclake] SW registration failed:', e));
  });
}

// ---- Analytics (no-op unless enabled in config) --------------------------------
initAnalytics();
setAnalyticsHook((event, data) => trackEvent(event, data));

// ---- Data + state ----------------------------------------------------------------
startFeeds();
initEngine();

// ---- World -----------------------------------------------------------------------
const canvas = document.getElementById('lake');
const world = createWorld(canvas, {
  onWhale: (e) => { captionWhale(e.btc); whaleThud(e.btc); },
  onBlock: (e) => { captionBlock(e.height); blockBeatSound(); },
  onGust: () => { captionGust(); },
  onLightning: () => { thunder(); },
  onFireworkBurst: (mega) => { fireworkPop(mega); },
  onBandChange: (e) => {
    captionBand(e.band);
    if (e.band === 'Apocalyptic') trackEvent('storm_state_extreme');
    if (e.band === 'Serene') trackEvent('storm_state_serene');
  },
  onFrame: () => { updateSound(); },
});

// ---- UI ----------------------------------------------------------------------------
initUI({ onToggleDebug: () => toggleDebug() });
initDebug({ fps: () => world.fps });

// Restore the sound preference (will arm on the first user gesture).
if (cache.getSetting('sound', CONFIG.SOUND_DEFAULT)) {
  const arm = () => { setSoundEnabled(true); window.removeEventListener('pointerdown', arm); };
  window.addEventListener('pointerdown', arm, { once: true });
}

// ---- Start + loading veil -------------------------------------------------------------
world.start();
let veilDone = false;
const veil = document.getElementById('veil');
const hideVeil = () => {
  if (veilDone || !veil) return;
  veilDone = true;
  veil.classList.add('gone');
  setTimeout(() => veil.remove(), 2400);
};
// Fade once the first real frames have rendered.
setTimeout(hideVeil, 1800);

// ---- Daily hygiene reload ----------------------------------------------------------------
// At DAILY_RELOAD_HOUR local time, after >6h uptime, quietly reload.
// The SW serves the shell instantly and feeds warm-start from cache,
// so the wall never shows more than a ~2s veil in the middle of the night.
const bootAt = Date.now();
setInterval(() => {
  const now = new Date();
  const uptimeH = (Date.now() - bootAt) / 3.6e6;
  if (now.getHours() === CONFIG.DAILY_RELOAD_HOUR && uptimeH > 6) {
    location.reload();
  }
}, 60_000);

// Surface fatal errors in dev; never let them paint the wall white.
window.addEventListener('error', (e) => console.error('[btclake]', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => console.error('[btclake]', e.reason));
