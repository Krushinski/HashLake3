// ============================================================================
// Bitcoin Lake — ui.js
// Frame Mode by default: the art fills the screen; UI is whisper-quiet.
//  - metric chip (bottom-left): price / 24h / fees / block        [H]
//  - captions: auto-fading event lines so viewers learn the language [C]
//  - control strip: revealed by moving to / triple-tapping the
//    bottom-right corner — fullscreen, legend, sound, settings, install
//  - legend modal [L], settings popover, Wake Lock on fullscreen
// ============================================================================

import { CONFIG } from '../config.js';
import { state, health, setManualFire, setManualFireworks, resumeLive, triggerWhale, triggerBlock } from '../state/engine.js';
import { raw } from '../data/sources.js';
import { cache } from '../data/cache.js';
import { setSoundEnabled, isSoundEnabled } from '../audio/soundscape.js';
import { trackEvent } from '../analytics/analytics.js';

const $ = (sel) => document.querySelector(sel);

let chipOn = cache.getSetting('chip', CONFIG.METRIC_CHIP_DEFAULT);
let captionsOn = cache.getSetting('captions', CONFIG.CAPTIONS_DEFAULT);
let deferredInstall = null;
let wakeLock = null;
let toggleDebugFn = null;

// ---------------------------------------------------------------------------
export function initUI({ onToggleDebug } = {}) {
  toggleDebugFn = onToggleDebug || (() => {});
  buildDom();
  wireCornerReveal();
  wireKeys();
  wireInstall();
  wireWakeLock();
  applySettings();
  trackEvent('frame_mode_enabled');
  setInterval(refreshChip, 2000);
  refreshChip();
}

function buildDom() {
  const root = document.createElement('div');
  root.id = 'ui-root';
  root.innerHTML = `
    <div id="chip" class="glass" aria-live="off">
      <span id="chip-price">—</span>
      <span id="chip-24h">—</span>
      <span id="chip-fee">—</span>
      <span id="chip-block">—</span>
      <span id="chip-live" class="dot"></span>
    </div>

    <div id="captions"></div>

    <div id="strip" class="glass hidden">
      <button id="b-full"  title="Fullscreen (F)">⛶</button>
      <button id="b-debug" title="Debug (D)">⌁</button>
      <button id="b-legend" title="Legend (L)">?</button>
      <button id="b-sound" title="Sound (M)">♪</button>
      <button id="b-set"   title="Settings">⚙</button>
      <button id="b-install" title="Install as app" class="hidden">⤓</button>
    </div>

    <div id="legend" class="glass modal hidden">
      <h2>Bitcoin Lake</h2>
      <p class="sub">The lake <em>is</em> the market. No numbers needed.</p>
      <ul>
        <li><b>Still, sunlit water</b> — Bitcoin is calm.</li>
        <li><b>Wind, chop, graying sky, rain</b> — volatility and congestion are rising.</li>
        <li><b>Storm, lightning</b> — the market is rough; fees and movement are high.</li>
        <li><b>🔥 Fire raining from the sky</b> — price is crashing (24h ≤ −3%).</li>
        <li><b>🎆 Fireworks over the ridge</b> — price is rallying (24h ≥ +3%).</li>
        <li><b>💦 A splash on the lake</b> — a whale moved ≥ 3 BTC in one transaction.</li>
        <li><b>The boat lurches, a swell rings out</b> — a new block was just mined.</li>
        <li><b>A gust and a lightning bolt</b> — a sharp price move, just now.</li>
        <li><b>Haze / muted color</b> — data feeds are stale; the oracle is uncertain.</li>
      </ul>
      <p class="keys">Keys: <b>F</b> fullscreen · <b>H</b> metrics · <b>C</b> captions · <b>L</b> legend · <b>M</b> sound · <b>D</b> debug</p>
      <button id="b-legend-close">Close</button>
    </div>

    <div id="settings" class="glass modal hidden">
      <h2>Settings</h2>
      <label><input type="checkbox" id="s-chip"> Show metric chip</label>
      <label><input type="checkbox" id="s-captions"> Show event captions</label>
      <label><input type="checkbox" id="s-sound"> Ambient sound</label>
      <button id="b-set-close">Close</button>
    </div>
  `;
  document.body.appendChild(root);

  $('#b-full').onclick = toggleFullscreen;
  $('#b-debug').onclick = () => toggleDebugFn();
  $('#b-legend').onclick = () => toggleModal('#legend');
  $('#b-legend-close').onclick = () => toggleModal('#legend', false);
  $('#b-sound').onclick = toggleSound;
  $('#b-set').onclick = () => { syncSettingsUI(); toggleModal('#settings'); };
  $('#b-set-close').onclick = () => toggleModal('#settings', false);
  $('#b-install').onclick = doInstall;

  $('#s-chip').onchange = (e) => { chipOn = e.target.checked; cache.putSetting('chip', chipOn); applySettings(); };
  $('#s-captions').onchange = (e) => { captionsOn = e.target.checked; cache.putSetting('captions', captionsOn); };
  $('#s-sound').onchange = (e) => setSound(e.target.checked);
}

function applySettings() {
  $('#chip').style.display = chipOn ? '' : 'none';
}
function syncSettingsUI() {
  $('#s-chip').checked = chipOn;
  $('#s-captions').checked = captionsOn;
  $('#s-sound').checked = isSoundEnabled();
}

// ---------------------------------------------------------------------------
// Metric chip
// ---------------------------------------------------------------------------
function refreshChip() {
  if (!chipOn) return;
  const fmt$ = (v) => v == null ? '—' :
    '$' + v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  $('#chip-price').textContent = fmt$(state.price);
  const c = state.chg24;
  const el24 = $('#chip-24h');
  el24.textContent = c == null ? '—' : (c >= 0 ? '+' : '') + c.toFixed(2) + '%';
  el24.className = c == null ? '' : c >= 0 ? 'up' : 'down';
  $('#chip-fee').textContent = state.fastestFee == null ? '—' : state.fastestFee + ' s/vB';
  $('#chip-block').textContent = state.blockHeight == null ? '—' : '#' + state.blockHeight.toLocaleString('en-US');
  const anyLive = Object.values(health).some((h) => h.ok);
  const liveEl = $('#chip-live');
  liveEl.className = 'dot ' + (state.manual ? 'manual' : anyLive ? 'live' : 'dead');
  liveEl.title = state.manual ? 'Manual demo mode' : anyLive ? 'Live' : 'Feeds offline — showing cached mood';
}

// ---------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------
export function caption(text, cls = '') {
  if (!captionsOn) return;
  const box = $('#captions');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'caption glass ' + cls;
  el.textContent = text;
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 900);
  }, 5200);
}

// ---------------------------------------------------------------------------
// Corner reveal: mouse into / triple-tap the bottom-right corner.
// ---------------------------------------------------------------------------
function wireCornerReveal() {
  const strip = $('#strip');
  let hideTimer = null;
  const show = () => {
    strip.classList.remove('hidden');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => strip.classList.add('hidden'), 6000);
  };
  window.addEventListener('mousemove', (e) => {
    if (e.clientX > window.innerWidth - 140 && e.clientY > window.innerHeight - 140) show();
  });
  // Triple-tap corners (touch): bottom-right = controls, top-left = debug.
  let taps = [], dtaps = [];
  window.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    const now = Date.now();
    if (t.clientX > window.innerWidth - 170 && t.clientY > window.innerHeight - 170) {
      taps = taps.filter((x) => now - x < 1300); taps.push(now);
      if (taps.length >= 3) { taps = []; show(); }
    }
    if (t.clientX < 170 && t.clientY < 170) {
      dtaps = dtaps.filter((x) => now - x < 1300); dtaps.push(now);
      if (dtaps.length >= 3) { dtaps = []; toggleDebugFn(); }
    }
  }, { passive: true });
}

// ---------------------------------------------------------------------------
function toggleModal(sel, force) {
  const el = $(sel);
  const showing = force != null ? force : el.classList.contains('hidden');
  el.classList.toggle('hidden', !showing);
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}

function toggleSound() { setSound(!isSoundEnabled()); }
function setSound(on) {
  setSoundEnabled(on);
  cache.putSetting('sound', on);
  caption(on ? '♪ Sound on' : '♪ Sound off');
  const b = $('#b-sound');
  if (b) b.classList.toggle('active', on);
}

// ---------------------------------------------------------------------------
// Keyboard
// ---------------------------------------------------------------------------
function wireKeys() {
  window.addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    switch (e.key.toLowerCase()) {
      case 'f': toggleFullscreen(); break;
      case 'h': chipOn = !chipOn; cache.putSetting('chip', chipOn); applySettings(); break;
      case 'c': captionsOn = !captionsOn; cache.putSetting('captions', captionsOn); break;
      case 'l': toggleModal('#legend'); break;
      case 'm': toggleSound(); break;
      case 'd': toggleDebugFn(); break;
      case 'k': setManualFire(0.8); caption('🔥 Demo: crash', 'fire'); break;
      case 'u': setManualFireworks(0.8); caption('🎆 Demo: rally', 'fw'); break;
      case 'w': triggerWhale(8 + Math.random() * 40); break;
      case 'n': triggerBlock(); break;
      case 'r': resumeLive(); caption('● Live data resumed'); break;
    }
  });
}

// ---------------------------------------------------------------------------
// PWA install prompt
// ---------------------------------------------------------------------------
function wireInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    $('#b-install').classList.remove('hidden');
    trackEvent('pwa_install_prompt_shown');
  });
  window.addEventListener('appinstalled', () => {
    $('#b-install').classList.add('hidden');
    trackEvent('pwa_install_accepted');
    caption('✓ Installed — find Bitcoin Lake on your home screen');
  });
}
async function doInstall() {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  const choice = await deferredInstall.userChoice;
  if (choice.outcome === 'accepted') trackEvent('pwa_install_accepted');
  deferredInstall = null;
  $('#b-install').classList.add('hidden');
}

// ---------------------------------------------------------------------------
// Wake Lock — a wall piece must never sleep while fullscreen/installed.
// ---------------------------------------------------------------------------
function wireWakeLock() {
  const acquire = async () => {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (_) { /* not granted; fine */ }
  };
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) acquire();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) acquire();
  });
  acquire();
}

// ---------------------------------------------------------------------------
// Event-beat captions, wired by main.js
// ---------------------------------------------------------------------------
export function captionWhale(btc) { caption(`🐋 Whale moved — ${btc.toFixed(1)} ₿`, 'whale'); }
export function captionBlock(height) { caption(`⛓ New block${height ? ' #' + height.toLocaleString('en-US') : ''}`); }
export function captionGust() { caption('⚡ Sharp price move'); }
export function captionBand(band) {
  const lines = {
    'Serene': '☀ The lake settles — Bitcoin is calm',
    'Uneasy': '🌤 A breeze picks up',
    'Volatile': '🌊 The water turns restless',
    'Storm': '⛈ Storm over the lake',
    'Apocalyptic': '🔥 The sky breaks open',
  };
  if (lines[band]) caption(lines[band], band === 'Apocalyptic' ? 'fire' : '');
}
