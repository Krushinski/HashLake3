// ============================================================================
// Bitcoin Lake — Data Sources
// Independent, self-healing pollers + a live WebSocket. Every feed:
//   • polls on its own clock,
//   • is fully try/caught (one failure never touches another feed),
//   • backs off exponentially while failing, recovers instantly on success,
//   • writes its last good value to the cache,
//   • reports health (lastOk, lastError, usingCache) for Debug Mode.
// The WebSocket carries live blocks + mempool stats, reconnects on close,
// and a watchdog force-reconnects if silent for 90 s.
// ============================================================================

import { CONFIG } from '../config.js';
import { cache } from './cache.js';

const EP = CONFIG.API_ENDPOINTS;

/** Raw, latest-known data. The Analyzer reads this; nothing else writes it. */
export const raw = {
  price: null,            // number (USD)
  priceAt: 0,
  prices: [],             // recent ticks [{t, p}] for volatility
  mempoolCount: null,
  mempoolAt: 0,
  mempoolPrev: null,      // for activity delta
  fastestFee: null,
  feesAt: 0,
  chg24: null,            // %
  chg7: null,             // %
  marketAt: 0,
  diffChangePct: null,    // projected difficulty adjustment %
  diffAt: 0,
  hashrateDipPct: null,   // current vs 3d avg, %
  hashAt: 0,
  blockHeight: null,
  lastBlockTime: 0,       // ms epoch of latest block
  wsAlive: false,
};

/** Per-feed health for Debug Mode. */
export const health = {};

const listeners = { whale: [], block: [], price: [] };
export function on(event, fn) { listeners[event].push(fn); }
function emit(event, payload) {
  for (const fn of listeners[event]) { try { fn(payload); } catch (e) { console.warn(e); } }
}

let analyticsHook = null;
export function setAnalyticsHook(fn) { analyticsHook = fn; }
function reportFailure(feed) { if (analyticsHook) analyticsHook('api_failure', { feed }); }

// ----------------------------------------------------------------------------
// Generic poller
// ----------------------------------------------------------------------------
function makePoller(name, intervalSec, fetcher, applier) {
  health[name] = { ok: false, lastOk: 0, lastTry: 0, error: null, usingCache: false, backoff: 1 };

  // Warm-start from cache so the scene has a mood before the first response.
  const cached = cache.get(name);
  if (cached) {
    try {
      applier(cached.value, true);
      health[name].usingCache = true;
      health[name].lastOk = Date.now() - cached.ageMs;
    } catch { /* ignore bad cache */ }
  }

  let stopped = false;
  async function tick() {
    if (stopped) return;
    const h = health[name];
    h.lastTry = Date.now();
    try {
      const value = await fetcher();
      applier(value, false);
      cache.put(name, value);
      h.ok = true; h.lastOk = Date.now(); h.error = null;
      h.usingCache = false; h.backoff = 1;
    } catch (err) {
      h.ok = false;
      h.error = (err && err.message) ? err.message : String(err);
      h.backoff = Math.min(h.backoff * 2, CONFIG.MAX_BACKOFF_MULTIPLIER);
      reportFailure(name);
    }
    const delay = intervalSec * 1000 * health[name].backoff;
    setTimeout(tick, delay);
  }
  tick();
  return { stop() { stopped = true; } };
}

async function getJSON(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ----------------------------------------------------------------------------
// Feeds
// ----------------------------------------------------------------------------
export function startFeeds() {
  const P = CONFIG.POLL_INTERVAL_SECONDS;
  const C = CONFIG.CALIBRATION;

  // --- Spot price (Coinbase) — drives volatility + gusts ---------------------
  makePoller('price', P.price,
    async () => {
      const j = await getJSON(EP.price);
      const p = parseFloat(j?.data?.amount);
      if (!isFinite(p) || p <= 0) throw new Error('bad price payload');
      return p;
    },
    (p, fromCache) => {
      const prev = raw.price;
      raw.price = p;
      raw.priceAt = fromCache ? raw.priceAt : Date.now();
      if (!fromCache) {
        raw.prices.push({ t: Date.now(), p });
        if (raw.prices.length > 60) raw.prices.shift();
        if (prev && prev > 0) {
          const move = Math.abs(p - prev) / prev;
          emit('price', { price: p, move });
        }
      }
    });

  // --- Mempool size (mempool.space) — congestion + activity ------------------
  makePoller('mempool', P.mempool,
    async () => {
      const j = await getJSON(EP.mempool);
      const count = j?.count;
      if (!isFinite(count)) throw new Error('bad mempool payload');
      return count;
    },
    (count, fromCache) => {
      raw.mempoolPrev = raw.mempoolCount;
      raw.mempoolCount = count;
      if (!fromCache) raw.mempoolAt = Date.now();
    });

  // --- Recommended fees ------------------------------------------------------
  makePoller('fees', P.fees,
    async () => {
      const j = await getJSON(EP.fees);
      const f = j?.fastestFee;
      if (!isFinite(f)) throw new Error('bad fees payload');
      return f;
    },
    (f, fromCache) => {
      raw.fastestFee = f;
      if (!fromCache) raw.feesAt = Date.now();
    });

  // --- Whale watch (recent mempool txs) --------------------------------------
  const seenWhales = new Set();
  makePoller('whales', P.whales,
    async () => {
      const j = await getJSON(EP.whales);
      if (!Array.isArray(j)) throw new Error('bad recent-tx payload');
      return j;
    },
    (txs, fromCache) => {
      if (fromCache) return; // never replay cached whales
      for (const tx of txs) {
        const sats = tx?.value;
        if (!isFinite(sats)) continue;
        const btc = sats / 1e8;
        if (btc >= C.whaleBtc && tx.txid && !seenWhales.has(tx.txid)) {
          seenWhales.add(tx.txid);
          if (seenWhales.size > 600) {
            // keep the set bounded for week-long runs
            const it = seenWhales.values();
            for (let i = 0; i < 300; i++) seenWhales.delete(it.next().value);
          }
          emit('whale', { btc, txid: tx.txid });
        }
      }
    });

  // --- Market (CoinGecko) — 24h / 7d change ----------------------------------
  makePoller('market', P.market,
    async () => {
      const j = await getJSON(EP.market);
      const row = Array.isArray(j) ? j[0] : null;
      const c24 = row?.price_change_percentage_24h_in_currency ?? row?.price_change_percentage_24h;
      const c7 = row?.price_change_percentage_7d_in_currency;
      if (!isFinite(c24)) throw new Error('bad market payload');
      return { c24, c7: isFinite(c7) ? c7 : null };
    },
    (m, fromCache) => {
      raw.chg24 = m.c24;
      raw.chg7 = m.c7;
      if (!fromCache) raw.marketAt = Date.now();
    });

  // --- Difficulty adjustment --------------------------------------------------
  makePoller('difficulty', P.difficulty,
    async () => {
      const j = await getJSON(EP.difficulty);
      const d = j?.difficultyChange;
      if (!isFinite(d)) throw new Error('bad difficulty payload');
      return d;
    },
    (d, fromCache) => {
      raw.diffChangePct = d;
      if (!fromCache) raw.diffAt = Date.now();
    });

  // --- Hashrate vs 3-day average ----------------------------------------------
  makePoller('hashrate', P.hashrate,
    async () => {
      const j = await getJSON(EP.hashrate);
      const cur = j?.currentHashrate;
      const series = j?.hashrates;
      if (!isFinite(cur) || !Array.isArray(series) || series.length === 0) {
        throw new Error('bad hashrate payload');
      }
      let sum = 0, n = 0;
      for (const s of series) { if (isFinite(s?.avgHashrate)) { sum += s.avgHashrate; n++; } }
      if (n === 0) throw new Error('empty hashrate series');
      const avg = sum / n;
      return ((cur - avg) / avg) * 100;
    },
    (pct, fromCache) => {
      raw.hashrateDipPct = pct;
      if (!fromCache) raw.hashAt = Date.now();
    });

  // --- Boot: latest block timestamp (so block-timing stress is sane at start) -
  (async () => {
    try {
      const blocks = await getJSON(EP.blocksBoot);
      const tip = Array.isArray(blocks) ? blocks[0] : null;
      if (tip && isFinite(tip.timestamp)) {
        raw.lastBlockTime = tip.timestamp * 1000;
        raw.blockHeight = tip.height;
      }
    } catch { /* WS will fill this in on the next block */ }
  })();

  startWebSocket();
}

// ----------------------------------------------------------------------------
// WebSocket — live blocks + mempool stats, with reconnect + watchdog
// ----------------------------------------------------------------------------
let ws = null;
let lastWsMessage = 0;
let wsTimer = null;

function startWebSocket() {
  health.websocket = { ok: false, lastOk: 0, lastTry: Date.now(), error: null, usingCache: false, backoff: 1 };
  connectWS();
  // Watchdog: silent 90 s → assume a half-dead socket and rebuild it.
  if (wsTimer) clearInterval(wsTimer);
  wsTimer = setInterval(() => {
    if (raw.wsAlive && Date.now() - lastWsMessage > 90_000) {
      try { ws && ws.close(); } catch { /* noop */ }
    }
  }, 15_000);
}

function connectWS() {
  try {
    ws = new WebSocket(EP.websocket);
  } catch (e) {
    health.websocket.error = String(e);
    setTimeout(connectWS, 8000);
    return;
  }

  ws.onopen = () => {
    raw.wsAlive = true;
    lastWsMessage = Date.now();
    health.websocket.ok = true;
    health.websocket.lastOk = Date.now();
    health.websocket.error = null;
    try { ws.send(JSON.stringify({ action: 'want', data: ['blocks', 'stats', 'mempool-blocks'] })); }
    catch { /* will recover on next message cycle */ }
  };

  ws.onmessage = (msg) => {
    lastWsMessage = Date.now();
    health.websocket.lastOk = lastWsMessage;
    let data;
    try { data = JSON.parse(msg.data); } catch { return; }

    const blocks = data.block ? [data.block] : (Array.isArray(data.blocks) ? data.blocks : null);
    if (blocks) {
      for (const b of blocks) {
        if (b && isFinite(b.height) && (raw.blockHeight === null || b.height > raw.blockHeight)) {
          raw.blockHeight = b.height;
          raw.lastBlockTime = isFinite(b.timestamp) ? b.timestamp * 1000 : Date.now();
          emit('block', { height: b.height });
        }
      }
    }
    if (data.mempoolInfo && isFinite(data.mempoolInfo.size)) {
      raw.mempoolPrev = raw.mempoolCount;
      raw.mempoolCount = data.mempoolInfo.size;
      raw.mempoolAt = Date.now();
      if (health.mempool) { health.mempool.ok = true; health.mempool.lastOk = Date.now(); }
    }
  };

  ws.onclose = () => {
    raw.wsAlive = false;
    health.websocket.ok = false;
    setTimeout(connectWS, 8000);
  };

  ws.onerror = () => {
    health.websocket.error = 'socket error';
    try { ws.close(); } catch { /* triggers onclose → reconnect */ }
  };
}
