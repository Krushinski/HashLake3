// ============================================================================
// Bitcoin Lake — debug.js
// The engine room. Hidden behind D / triple-tap top-left / ?debug=1.
// Shows every readout the Master Instruction Set asks for: price, 24h/7d,
// fees, mempool, block age, hashrate/difficulty proxies, per-feed health,
// stormIndex with its full weighted breakdown, current band & dials,
// cache/stale warnings — plus a manual storm slider and force buttons.
// ============================================================================

import { CONFIG } from '../config.js';
import {
  state, health,
  setManualStorm, setManualFire, setManualFireworks, resumeLive,
  triggerWhale, triggerBlock, triggerGust,
} from '../state/engine.js';
import { raw } from '../data/sources.js';
import { trackEvent } from '../analytics/analytics.js';

const $ = (sel) => document.querySelector(sel);
let panel = null;
let timer = null;
let getFps = () => 0;

export function initDebug({ fps } = {}) {
  if (fps) getFps = fps;
  if (new URLSearchParams(location.search).get('debug') === '1') toggleDebug(true);
}

export function toggleDebug(force) {
  if (!CONFIG.DEBUG_MODE_ENABLED) return;
  const show = force != null ? force : !panel;
  if (show && !panel) build();
  else if (!show && panel) destroy();
}

function destroy() {
  clearInterval(timer);
  timer = null;
  panel.remove();
  panel = null;
}

function build() {
  panel = document.createElement('div');
  panel.id = 'debug';
  panel.className = 'glass';
  panel.innerHTML = `
    <div class="dbg-head">
      <b>Bitcoin Lake — Debug</b>
      <span id="dbg-fps"></span>
      <button id="dbg-x">✕</button>
    </div>

    <div class="dbg-grid" id="dbg-readouts"></div>

    <div class="dbg-sec">stormIndex <span id="dbg-si" class="big"></span> <span id="dbg-band"></span></div>
    <div class="dbg-bars" id="dbg-contrib"></div>

    <div class="dbg-sec">Dials</div>
    <div class="dbg-bars" id="dbg-dials"></div>

    <div class="dbg-sec">Feeds</div>
    <div id="dbg-feeds"></div>

    <div class="dbg-sec">Manual override <span id="dbg-mode"></span></div>
    <input type="range" id="dbg-storm" min="0" max="100" step="1" value="0">
    <div class="dbg-btns">
      <button data-act="crash">🔥 Crash</button>
      <button data-act="rally">🎆 Rally</button>
      <button data-act="whale">🐋 Whale</button>
      <button data-act="block">⛓ Block</button>
      <button data-act="gust">⚡ Gust</button>
      <button data-act="live" class="primary">● Resume live</button>
    </div>
  `;
  document.body.appendChild(panel);
  $('#dbg-x').onclick = () => toggleDebug(false);
  $('#dbg-storm').oninput = (e) => setManualStorm(Number(e.target.value));
  panel.querySelectorAll('.dbg-btns button').forEach((b) => {
    b.onclick = () => {
      const act = b.dataset.act;
      if (act === 'crash') setManualFire(0.85);
      if (act === 'rally') setManualFireworks(0.85);
      if (act === 'whale') triggerWhale(5 + Math.random() * 120);
      if (act === 'block') triggerBlock();
      if (act === 'gust') triggerGust();
      if (act === 'live') { setManualStorm(null); resumeLive(); $('#dbg-storm').value = 0; }
    };
  });
  trackEvent('debug_mode_opened');
  timer = setInterval(refresh, 250);
  refresh();
}

const fmt = {
  usd: (v) => v == null ? '—' : '$' + v.toLocaleString('en-US', { maximumFractionDigits: 0 }),
  pct: (v) => v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2) + '%',
  num: (v) => v == null ? '—' : v.toLocaleString('en-US'),
  age: (ms) => {
    if (ms == null) return '—';
    const s = Math.floor(ms / 1000);
    if (s < 60) return s + 's';
    if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
    return Math.floor(s / 3600) + 'h';
  },
};

function bar(label, v01, extra = '') {
  const pct = Math.round((v01 || 0) * 100);
  return `<div class="bar-row"><span>${label}</span>
    <div class="bar"><div style="width:${pct}%"></div></div>
    <span class="bar-v">${extra || pct + '%'}</span></div>`;
}

function refresh() {
  if (!panel) return;
  $('#dbg-fps').textContent = Math.round(getFps()) + ' fps';

  $('#dbg-readouts').innerHTML = `
    <div>Price<b>${fmt.usd(state.price)}</b></div>
    <div>24h<b class="${state.chg24 >= 0 ? 'up' : 'down'}">${fmt.pct(state.chg24)}</b></div>
    <div>7d<b class="${state.chg7 >= 0 ? 'up' : 'down'}">${fmt.pct(state.chg7)}</b></div>
    <div>Fastest fee<b>${state.fastestFee == null ? '—' : state.fastestFee + ' sat/vB'}</b></div>
    <div>Mempool<b>${fmt.num(state.mempoolCount)} tx</b></div>
    <div>Block<b>${state.blockHeight == null ? '—' : '#' + fmt.num(state.blockHeight)}</b></div>
    <div>Block age<b>${state.lastBlockAgeMin == null ? '—' : state.lastBlockAgeMin.toFixed(1) + ' min'}</b></div>
    <div>Difficulty Δ<b>${fmt.pct(state.diffChangePct)}</b></div>
    <div>Hashrate dip<b>${fmt.pct(state.hashrateDipPct)}</b></div>
    <div>WebSocket<b class="${raw.wsAlive ? 'up' : 'down'}">${raw.wsAlive ? 'live' : 'down'}</b></div>
    <div>Staleness<b>${Math.round(state.staleness * 100)}%</b></div>
    <div>Fire / FW<b>${state.fire.toFixed(2)} / ${state.fireworks.toFixed(2)}</b></div>
  `;

  $('#dbg-si').textContent = state.stormIndex.toFixed(1);
  $('#dbg-band').textContent = state.band + (state.manual ? ' · MANUAL' : '');
  $('#dbg-mode').textContent = state.manual ? '— ACTIVE (R or Resume to clear)' : '— live';

  const c = state.contributions;
  const w = CONFIG.STORM_INDEX_WEIGHTS;
  $('#dbg-contrib').innerHTML =
    bar(`price trend ×${w.priceTrend}`, c.priceTrend / (w.priceTrend * 100), c.priceTrend.toFixed(1)) +
    bar(`network ×${w.networkHealth}`, c.networkHealth / (w.networkHealth * 100), c.networkHealth.toFixed(1)) +
    bar(`fees ×${w.feePressure}`, c.feePressure / (w.feePressure * 100), c.feePressure.toFixed(1)) +
    bar(`congestion ×${w.mempoolCongestion}`, c.mempoolCongestion / (w.mempoolCongestion * 100), c.mempoolCongestion.toFixed(1)) +
    bar(`freshness ×${w.dataFreshness}`, c.dataFreshness / (w.dataFreshness * 100), c.dataFreshness.toFixed(1));

  const d = state.dials;
  $('#dbg-dials').innerHTML =
    bar('chop', d.chop) + bar('wind', d.wind) + bar('rain', d.rain) +
    bar('lightning', d.lightning) + bar('sky dark', d.skyDark) +
    bar('fog', d.fog) + bar('activity', d.activity);

  $('#dbg-feeds').innerHTML = Object.entries(health).map(([name, h]) => {
    const cls = h.ok ? 'up' : h.usingCache ? 'warn' : 'down';
    const status = h.ok ? 'ok' : h.usingCache ? 'cached' : (h.error || 'down');
    const ago = h.lastOk ? fmt.age(Date.now() - h.lastOk) + ' ago' : 'never';
    return `<div class="feed-row"><span class="dot ${cls}"></span>
      <span>${name}</span><span>${status}</span><span>${ago}</span>
      ${h.backoff > 1 ? `<span class="warn">backoff ×${h.backoff}</span>` : ''}</div>`;
  }).join('');
}
