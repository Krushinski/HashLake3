// ============================================================================
// Bitcoin Lake — Cache
// Persists the last successful response per feed so the lake never goes blank.
// Hierarchy enforced upstream: live → cached → stale-uncertainty → neutral.
// ============================================================================

import { CONFIG } from '../config.js';

const PREFIX = 'btclake.v1.';

function safe(fn, fallback) {
  try { return fn(); } catch { return fallback; }
}

export const cache = {
  /** Store a feed's last good value with a timestamp. */
  put(key, value) {
    safe(() => localStorage.setItem(
      PREFIX + key,
      JSON.stringify({ t: Date.now(), v: value })
    ));
  },

  /**
   * Read a feed's cached value. Returns { value, ageMs } or null if absent
   * or older than CACHE_EXPIRATION_MINUTES.
   */
  get(key) {
    const raw = safe(() => localStorage.getItem(PREFIX + key), null);
    if (!raw) return null;
    const rec = safe(() => JSON.parse(raw), null);
    if (!rec || typeof rec.t !== 'number') return null;
    const ageMs = Date.now() - rec.t;
    if (ageMs > CONFIG.CACHE_EXPIRATION_MINUTES * 60 * 1000) return null;
    return { value: rec.v, ageMs };
  },

  /** Small settings store (UI prefs). */
  getSetting(key, fallback) {
    const raw = safe(() => localStorage.getItem(PREFIX + 'set.' + key), null);
    if (raw === null) return fallback;
    return safe(() => JSON.parse(raw), fallback);
  },

  putSetting(key, value) {
    safe(() => localStorage.setItem(PREFIX + 'set.' + key, JSON.stringify(value)));
  },
};
