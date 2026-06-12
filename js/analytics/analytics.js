// ============================================================================
// Bitcoin Lake — analytics.js
// Optional, privacy-friendly, OFF by default (CONFIG.ANALYTICS_ENABLED).
// Supports Cloudflare Web Analytics (script beacon, no cookies) or a
// GoatCounter-style pixel endpoint. When disabled, every call is a no-op —
// zero network, zero scripts, zero tracking.
// ============================================================================

import { CONFIG } from '../config.js';

let active = false;

export function initAnalytics() {
  if (!CONFIG.ANALYTICS_ENABLED) return;

  const { provider, token, endpoint } = CONFIG.ANALYTICS;
  if (provider === 'cloudflare' && token) {
    const s = document.createElement('script');
    s.defer = true;
    s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.setAttribute('data-cf-beacon', JSON.stringify({ token }));
    document.head.appendChild(s);
    active = true;
  } else if (provider === 'goatcounter' && endpoint) {
    active = true;
  }
}

/**
 * Track a named event. Events used by the app:
 *   frame_mode_enabled, debug_mode_opened, api_failure,
 *   storm_state_extreme, storm_state_serene,
 *   pwa_install_prompt_shown, pwa_install_accepted
 */
export function trackEvent(name, data = {}) {
  if (!active) return;
  try {
    const { provider, endpoint } = CONFIG.ANALYTICS;
    if (provider === 'goatcounter' && endpoint) {
      const url = `${endpoint}/count?p=/event/${encodeURIComponent(name)}&t=${encodeURIComponent(name)}`;
      if (navigator.sendBeacon) navigator.sendBeacon(url);
      else new Image().src = url;
    }
    // Cloudflare Web Analytics is pageview-based; custom events ride as
    // virtual pageviews only if its SPA hook is present.
    if (provider === 'cloudflare' && window.__cfBeacon) {
      // no public custom-event API; intentionally a no-op beyond pageviews
    }
  } catch (_) { /* analytics must never break the art */ }
}
