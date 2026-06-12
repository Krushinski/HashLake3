// ============================================================================
// Bitcoin Lake — Configuration
// Everything an owner might reasonably want to change lives here.
// ============================================================================

export const CONFIG = {

  // --------------------------------------------------------------------------
  // Polling (seconds). Fast but respectful of free public APIs.
  // --------------------------------------------------------------------------
  POLL_INTERVAL_SECONDS: {
    price:      6,    // Coinbase spot — fast tick for volatility + gusts
    mempool:    6,    // mempool.space mempool size — congestion
    whales:     6,    // mempool.space recent txs — whale detection
    fees:       20,   // mempool.space recommended fees — fee pressure
    market:     90,   // CoinGecko 24h / 7d change — crash & rally (rate-limited API)
    difficulty: 300,  // mempool.space difficulty adjustment — network health
    hashrate:   600,  // mempool.space 3-day hashrate — network health
  },

  // On repeated failure a feed backs off exponentially up to this multiple.
  MAX_BACKOFF_MULTIPLIER: 16,

  // --------------------------------------------------------------------------
  // API endpoints (all free, CORS-friendly, no keys)
  // --------------------------------------------------------------------------
  API_ENDPOINTS: {
    price:      'https://api.coinbase.com/v2/prices/BTC-USD/spot',
    mempool:    'https://mempool.space/api/mempool',
    fees:       'https://mempool.space/api/v1/fees/recommended',
    whales:     'https://mempool.space/api/mempool/recent',
    market:     'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin&price_change_percentage=24h%2C7d',
    difficulty: 'https://mempool.space/api/v1/difficulty-adjustment',
    hashrate:   'https://mempool.space/api/v1/mining/hashrate/3d',
    blocksBoot: 'https://mempool.space/api/v1/blocks',
    websocket:  'wss://mempool.space/api/v1/ws',
  },

  // --------------------------------------------------------------------------
  // Storm index — the single 0–100 stress score (see README for the math)
  // --------------------------------------------------------------------------
  STORM_INDEX_WEIGHTS: {
    priceTrend:        0.35,
    networkHealth:     0.25,
    feePressure:       0.20,
    mempoolCongestion: 0.10,
    dataFreshness:     0.10,
  },

  CALIBRATION: {
    volScale:        0.0014,      // RMS of per-tick % moves → 0..1  (proven in prototype)
    drawdown24Max:   -9,          // 24h change (%) that reads as full panic
    drawdown7Max:    -18,         // 7d change (%) that reads as full panic
    congMax:         160000,      // mempool tx count = fully congested
    feeMax:          60,          // sat/vB above 1 = max fee pressure
    blockSlowMin:    18,          // minutes since last block where unease begins
    blockSlowMax:    50,          // minutes = full block-timing stress
    difficultyDrop:  -8,          // projected difficulty change (%) = full stress
    hashrateDip:     -15,         // hashrate vs 3d average (%) = full stress
    gustPct:         0.0016,      // per-tick move that fires a gust + lightning
    whaleBtc:        3,           // a single tx ≥ this many BTC = whale splash
    fireAt:          -3,          // 24h % where fire rain begins
    fireMax:         -11,         // 24h % of maximum inferno
    fireworksAt:     3,           // 24h % where fireworks begin
    fireworksMax:    10,          // 24h % of maximum celebration
    staleAfterSec:   90,          // data older than this begins to read "uncertain"
    deadAfterSec:    600,         // data this old = full oracle uncertainty
  },

  // --------------------------------------------------------------------------
  // Feel
  // --------------------------------------------------------------------------
  TRANSITION_SMOOTHING_SECONDS: 45, // stormIndex easing constant (perceived 30–90 s arcs)
  BAND_HYSTERESIS: 2,               // points the index must cross a band edge by
  CACHE_EXPIRATION_MINUTES: 720,    // cached data older than this is ignored at boot

  // --------------------------------------------------------------------------
  // Modes & UI
  // --------------------------------------------------------------------------
  FRAME_MODE_DEFAULT: true,   // boot straight into clean art mode
  DEBUG_MODE_ENABLED: true,   // allow the hidden debug panel (D key / triple-tap top-left)
  METRIC_CHIP_DEFAULT: true,  // the small bottom-left price/fees/block readout
  CAPTIONS_DEFAULT: true,     // brief auto-fading event captions ("Whale buy — 8.2 ₿")
  SOUND_DEFAULT: false,       // ambient procedural soundscape (M to toggle; needs a tap first)

  // Reload the page quietly at this local hour to keep multi-day memory flat.
  // Set to null to disable.
  DAILY_RELOAD_HOUR: 4,

  // --------------------------------------------------------------------------
  // Analytics (privacy-friendly, optional, OFF by default)
  // --------------------------------------------------------------------------
  ANALYTICS_ENABLED: false,
  ANALYTICS: {
    // 'cloudflare' → set token to your Cloudflare Web Analytics token.
    // 'goatcounter' → set endpoint to e.g. 'https://YOURCODE.goatcounter.com/count'
    provider: 'cloudflare',
    token: '',
    endpoint: '',
  },

  // --------------------------------------------------------------------------
  // Renderer
  // --------------------------------------------------------------------------
  RENDER: {
    maxPixelRatio: 2.0,    // cap on devicePixelRatio
    minPixelRatio: 0.55,   // dynamic resolution floor on weak tablets
    targetFPS: 50,         // quality scaler aims to hold at least this
    reflectionScale: 0.7,  // planar reflection render-target scale
  },

  // --------------------------------------------------------------------------
  // V2 seam — offline-baked cinematic plates (UE5 / Blender image sequences).
  // When provided, the renderer composites these instead of (or over) the
  // procedural sky/backdrop, indexed by storm band. Empty in V1.
  // See README → "The baked-plate fidelity path".
  // --------------------------------------------------------------------------
  PLATES: {
    enabled: false,
    manifest: null, // e.g. './plates/manifest.json'
  },
};

export const VERSION = '1.1.0';
