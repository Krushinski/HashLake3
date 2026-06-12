# Bitcoin Lake

**A living painting of Bitcoin.** A lone fisherman on an alpine lake whose weather — light, wind, water, rain, lightning, fire, fireworks — is driven in real time by the Bitcoin network. Calm market: a serene, glassy, sunlit lake. Crash: fire rains from an apocalyptic sky. Rally: fireworks bloom over the far ridge. A whale transaction splashes the water; every new block rocks the boat.

It is a **fully static, installable PWA**. No server, no build step, no API keys, no cost. Open the URL, full-screen it on a wall, and let it run.

---

## Quick start (run locally)

ES modules require HTTP (not `file://`), so serve the folder with any static server:

```bash
cd bitcoin-lake
python3 -m http.server 8000
# then open http://localhost:8000
```

(Node alternative: `npx serve .` — anything that serves static files works.)

That's it. There is no build step, bundler, or dependency install. Three.js is loaded from a pinned CDN version and cached by the service worker after first load.

## Deploy to GitHub Pages

1. Create a repository and push this folder's contents to it (the folder **contents** at the repo root, or in `/docs`).
2. Repo → **Settings → Pages** → Source: *Deploy from a branch* → pick your branch and folder.
3. Wait ~1 minute, then open `https://<user>.github.io/<repo>/`.

Notes that make this Just Work:

- **Subpath-safe.** Every path in the app (`index.html`, `manifest.webmanifest`, `sw.js`, all imports) is relative (`./…`), so it works at `https://user.github.io/repo/` without configuration.
- **`.nojekyll`** is included so GitHub Pages serves all files verbatim.
- HTTPS (which Pages provides) is required for service workers and PWA install — so Pages is an ideal host.

Any other static host (Netlify, Cloudflare Pages, an S3 bucket, a Pi running nginx) works identically.

## What's in the box

```
bitcoin-lake/
├── index.html              entry point + import map (three.js pinned @0.160.0)
├── manifest.webmanifest    PWA manifest ("Bitcoin Lake" / "BTC Lake", fullscreen, landscape)
├── sw.js                   service worker: app-shell precache, CDN cache, API passthrough
├── .nojekyll
├── css/app.css             all UI styling (chip, captions, controls, legend, debug, settings)
├── icons/                  192 / 512 / maskable-512 PNG icons
└── js/
    ├── config.js           ★ every tunable in one place
    ├── main.js             boot sequence
    ├── data/
    │   ├── sources.js      all feeds: pollers + mempool.space WebSocket + health
    │   └── cache.js        localStorage wrapper (data cache + settings)
    ├── state/engine.js     ★ the brain: stormIndex 0–100, bands, dials, events
    ├── scene/              the renderer (Three.js)
    │   ├── world.js        composition root, sun/clock, camera life, quality governor
    │   ├── sky.js          shader sky: day/night, storm, fire, fireworks dusk, stale fog
    │   ├── terrain.js      shader mountain ring + instanced shore/ridge forest
    │   ├── water.js        custom planar-reflection water (the hero element)
    │   ├── forest.js       520 wind-swayed instanced conifers + boulders + scene fog
    │   ├── boat.js         plank boat, canopy, lanterns, flag, fisherman, rod + float
    │   ├── effects.js      pooled particles: rain, lightning, fire, fireworks, splashes
    │   ├── post.js         bloom + ACES + cinematic grade (saturation/split-tone/vignette)
    │   └── lib.js          procedural textures, noise, shared GLSL
    ├── ui/
    │   ├── ui.js           chip, captions, control strip, legend, settings, install, wake lock
    │   └── debug.js        full diagnostic panel + manual overrides
    ├── audio/soundscape.js optional generative ambience (off by default)
    └── analytics/analytics.js  optional, disabled by default
```

## Data sources & polling

All feeds are free, CORS-friendly, and keyless:

| Feed | Source | Interval |
|---|---|---|
| Spot price | Coinbase `/v2/prices/BTC-USD/spot` | 6 s |
| Mempool size | mempool.space `/api/mempool` | 6 s |
| Recent txs (whales ≥ 3 BTC) | mempool.space `/api/mempool/recent` | 6 s |
| Recommended fees | mempool.space `/api/v1/fees/recommended` | 20 s |
| 24h / 7d change | CoinGecko `coins/markets` | 90 s |
| Difficulty adjustment | mempool.space `/api/v1/difficulty-adjustment` | 5 min |
| Hashrate (3d) | mempool.space `/api/v1/mining/hashrate/3d` | 10 min |
| Blocks + live stats | mempool.space WebSocket (`want: blocks, stats, mempool-blocks`) | streaming |

Robustness, by design:

- Every poller is independent and try/caught; one failing feed never affects another.
- Failed feeds back off exponentially (interval ×2 per consecutive failure, capped ×16) and self-heal.
- The WebSocket reconnects 8 s after close, with a 90 s no-message watchdog force-reconnect.
- Every good sample is written to `localStorage`; on next launch the lake **warm-starts from cache** instead of a blank state.
- If data goes stale (> 90 s) the scene drifts into a deliberate "oracle uncertainty" fog and gentle desaturation — it never fakes liveness and **never panics into a false apocalypse**. Fully dead (> 10 min) decays toward neutral. Recovery is automatic the moment a feed returns.

Rate-limit posture: at these intervals the app stays comfortably inside the public limits of all three providers for a single always-on display. If you fork this into something many people open at once, consider lengthening the intervals in `config.js`.

## The stormIndex (0–100)

One number summarizes Bitcoin's condition. It is a weighted blend of five components (each normalized 0–1 internally):

| Component | Weight | What feeds it |
|---|---|---|
| Price trend & volatility | **35** | RMS of recent per-sample % moves (`volScale 0.0014`) blended with 24h drawdown (−9% ⇒ max) and 7d drawdown (−18% ⇒ max) |
| Network health | **25** | Block cadence (time since last block, 18→50 min ⇒ 0→max), difficulty-adjustment drop (≤ −8%), hashrate dip (≤ −15%) |
| Fee pressure | **20** | `fastestFee`, 1→60 sat/vB ⇒ 0→1 |
| Mempool congestion | **10** | mempool count / 160 000 |
| Data freshness | **10** | staleness of the feeds themselves (uncertainty is itself a signal) |

Bands: **0–20 Serene · 20–40 Uneasy · 40–60 Volatile · 60–80 Storm · 80–100 Apocalyptic**, with ±2 hysteresis so the scene never flickers across a boundary.

The displayed index eases toward its target over ~45 s, so weather *rolls in* cinematically rather than snapping. Discrete punctuation rides on top:

- **Fire (crash):** 24h ≤ −3% (max at −11%) — fire rain, and it force-couples the weather toward storm (the stormIndex floor rises with fire) so a crash feels apocalyptic, not decorative.
- **Fireworks (rally):** 24h ≥ +3% (max at +10%); the sky pulls toward dusk so the bursts and their lake reflections read. ~1 in 5 bursts is a "mega."
- **Whale splash:** any single recent tx ≥ 3 BTC; splash size = `clamp(log10(BTC)/1.2, 0.6, 2.6)`.
- **New block:** boat lurch + teal swell + flash.
- **Gust:** a single ≥ 0.16% price tick ⇒ wind gust + lightning strike.

All thresholds, weights, and intervals live in **`js/config.js`** — tune freely.

## Modes & controls

**Frame Mode (default):** pure art. Optional bottom-left metric chip (price, 24h, fee, block height, live dot) and brief auto-fading event captions. Move the mouse to a corner — or **triple-tap the bottom-right corner** on touch — to reveal the control strip (fullscreen, debug, legend, sound, settings, install).

**Debug Mode:** the full diagnostic panel — every raw metric, the stormIndex with per-component weighted contribution bars, all scene dials, per-feed health (ok / cached / down, age, backoff), FPS, plus a manual storm slider and force buttons. Open it via the strip, the **D** key, **triple-tap the top-left corner**, or by loading with **`?debug=1`**.

Keyboard:

| Key | Action |
|---|---|
| `F` | fullscreen |
| `H` | toggle metric chip |
| `C` | toggle captions |
| `L` | legend (the visual language, explained) |
| `M` | sound on/off |
| `D` | debug panel |
| `K` | demo: force crash / fire |
| `U` | demo: force rally / fireworks |
| `W` | demo: whale splash |
| `N` | demo: new block |
| `R` | resume live data |

Manual demo states are clearly flagged (chip dot turns violet, debug shows MANUAL) and never write to cache.

## Installing as an app (PWA)

- **Chrome / Edge desktop:** an install icon appears in the address bar (or use the strip's Install button when offered).
- **Android:** Chrome menu → *Add to Home screen* / *Install app*.
- **iOS / iPadOS:** Safari → Share → *Add to Home Screen*. (iOS doesn't fire install prompts; this is the supported path. Installed mode runs fullscreen.)

After first load the service worker precaches the entire app shell, so the art (with cached data) survives offline; live data resumes when the network does.

## Wall-mount / tablet guidance

- Install as a PWA (fullscreen, no browser chrome), or open the URL and press `F`.
- The app requests a **screen Wake Lock** when fullscreen/visible; also disable the device's sleep timer in OS settings for belt-and-braces.
- A **quality governor** measures FPS every few seconds and scales render resolution (pixel ratio 0.55–2.0) toward a 50 fps target, so modest tablets stay smooth and fast GPUs get full crispness.
- The tab is paused when hidden (no background battery burn) and resumes cleanly.
- Once per day at **4 AM local** (configurable: `DAILY_RELOAD_HOUR`) the app quietly reloads itself — a long-run hygiene measure against browser memory drift.
- Landscape orientation is the intended composition.

## Optional analytics (off by default)

`ANALYTICS_ENABLED: false` ships as the default — no tracking, no third-party requests. To enable, edit `js/config.js` and choose a privacy-friendly provider:

- **Cloudflare Web Analytics:** set `provider: 'cloudflare'` and your beacon `token`.
- **GoatCounter:** set `provider: 'goatcounter'` and your `endpoint` (e.g. `https://yoursite.goatcounter.com/count`).

Events tracked when enabled: `app_loaded`, `pwa_installed`, `fullscreen_entered`, `debug_opened`, `data_all_feeds_down`, `data_recovered`, `storm_state_extreme`, `storm_state_serene`. Nothing personal, no cookies; failures are swallowed silently and can never affect the art.

## Known limitations (honest list)

- **V1 fidelity is procedural.** Everything — sky, mountains, water, boat, fisherman — is generated in-browser (shaders + geometry), tuned hard toward the inspiration image's mood: cinematic light, aerial perspective, live planar reflections, soft volumetric-feeling effects. It is the best a hand-built, asset-free WebGL scene can be; it is not literally a UE5 frame. The architecture has a first-class seam (`CONFIG.PLATES`) for compositing offline-baked hero plates — that is the V2 fidelity leap.
- **Three.js loads from a pinned CDN** (jsdelivr, `0.160.0`) and is service-worker cached after first load. First-ever load needs the network. For a fully self-contained build, vendor `three/` into the repo and update the import map in `index.html` — no other change needed.
- Public APIs can throttle or hiccup; the app degrades gracefully (cache → stale fog → neutral) but cannot show data the providers don't serve.
- iOS Safari imposes its own PWA quirks (no install prompt, occasional WebGL context limits on very old devices).
- A single whale dedupe window means an identical txid won't splash twice; distinct whales in the same poll all land.

## Roadmap (the architecture is already shaped for this)

- **Baked plates (V2 fidelity leap):** render UE5/Blender hero loops offline (serene noon, storm, fire, dusk-fireworks), ship as image/video sequences, and let `CONFIG.PLATES` composite them — the engine's dials and beats drive plate crossfades + live effect overlays. Runtime stays a static PWA.
- **More data → more world:** Fear & Greed → ambient color temperature; new all-time-high → a one-off aurora; volume spikes → a flock of birds; difficulty epochs → seasons. (Difficulty + hashrate are already polled and contribute to network health.)
- **Sound** is already in (generative, state-driven, off by default) — richer sampled ambience is a natural upgrade.
- **Camera life** exists (drift, storm handheld, push-in); rack-focus moments on whale splashes is the next beat.
- WebGPU renderer swap when tablet support matures.

## Credits & license notes

- No third-party art assets are used — all geometry, textures, and sounds are generated procedurally in-code. (No CC-BY attributions required.)
- Three.js — MIT license, © three.js authors.
- Data graciously provided by the public APIs of Coinbase, mempool.space, and CoinGecko. This is an art piece and ambient readout — **not financial advice, and it never trades.**
