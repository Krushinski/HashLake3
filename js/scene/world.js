// ============================================================================
// Bitcoin Lake — world.js
// The conductor. Owns the renderer, scene, camera and the shared `env`
// (sun direction/colors, flash, night/dusk), builds every scene module,
// runs the render loop with an adaptive-quality governor, and wires
// Bitcoin events (whale / block / gust) into cinematic beats.
// ============================================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { state, updateEngine, on as onEngine } from '../state/engine.js';
import { createSky } from './sky.js';
import { createTerrain } from './terrain.js';
import { createWater } from './water.js';
import { createForest } from './forest.js';
import { createBoat } from './boat.js';
import { createEffects } from './effects.js';
import { createPost } from './post.js';

export function createWorld(canvas, callbacks = {}) {
  // ---- Renderer ---------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,                  // composer MSAA / resolution handles AA
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setSize(window.innerWidth, window.innerHeight);
  let pixelRatio = Math.min(window.devicePixelRatio || 1, CONFIG.RENDER.maxPixelRatio);
  renderer.setPixelRatio(pixelRatio);

  const scene = new THREE.Scene();

  // ---- Camera -------------------------------------------------------------------
  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.5, 20000);
  const camBase = new THREE.Vector3(0, 2.9, 36);
  const camLook = new THREE.Vector3(0, 2.35, 0);
  camera.position.copy(camBase);
  camera.lookAt(camLook);

  // ---- Shared environment (mutated per frame, read by every module) -------------
  const env = {
    sunDir: new THREE.Vector3(0, 1, 0),
    sunColor: new THREE.Color(0xfff2dc),
    horizonColor: new THREE.Color(0xcfe0e8),
    ambientColor: new THREE.Color(0x9fb4c4),
    flash: 0,
    night: 0,
    dusk: 0,
  };

  // ---- Lights (no shadow maps: planar reflection + AO-free look is cheaper
  //      and the art direction leans on atmosphere, not contact shadows) -------
  const sun = new THREE.DirectionalLight(0xfff2dc, 3.6);
  scene.add(sun);
  const hemi = new THREE.HemisphereLight(0xbcd6e8, 0x232d28, 0.8);
  scene.add(hemi);
  const amb = new THREE.AmbientLight(0x8898a8, 0.18);
  scene.add(amb);

  // ---- Scene modules ----------------------------------------------------------------
  const sky = createSky();
  scene.add(sky.mesh);

  const terrain = createTerrain();
  scene.add(terrain.group);

  const water = createWater();
  scene.add(water.mesh);

  const forest = createForest(scene);
  scene.add(forest.group);

  const boat = createBoat();
  scene.add(boat.group);

  const effects = createEffects(scene, camera, env, {
    onLightning: () => callbacks.onLightning && callbacks.onLightning(),
    onFireworkBurst: (mega) => callbacks.onFireworkBurst && callbacks.onFireworkBurst(mega),
  });

  const post = createPost(renderer, scene, camera);

  camera.layers.enable(1);   // main camera sees rain; mirror camera doesn't

  // ---- Sun position from timeOfDay, with the serene golden-hour bias -------------
  // Calm pulls the clock toward bright late-morning so serene *glows*;
  // storms keep the honest local clock and can go truly dark.
  function updateSun() {
    const calmPull = Math.max(0, 1 - state.stormIndex / 30) * 0.65;
    const ideal = 14.9 / 24; // calm pulls toward a low golden afternoon sun
    let t = state.timeOfDay;
    // circular lerp (shortest way around the clock)
    let d = ideal - t;
    if (d > 0.5) d -= 1;
    if (d < -0.5) d += 1;
    t = (t + d * calmPull + 1) % 1;

    const h = t * 24;
    const tDay = (h - 6) / 12;                       // 0 sunrise -> 1 sunset
    const elev = Math.sin(Math.PI * THREE.MathUtils.clamp(tDay, -0.3, 1.3)) * THREE.MathUtils.degToRad(38);
    const az = (tDay - 0.5) * THREE.MathUtils.degToRad(230);
    env.sunDir.set(
      Math.sin(az) * Math.cos(elev),
      Math.sin(elev),
      -Math.cos(az) * Math.cos(elev)
    ).normalize();

    const sunH = env.sunDir.y;
    const day = THREE.MathUtils.smoothstep(sunH, -0.08, 0.12);
    env.night = 1 - day;
    env.dusk = Math.max(0, 1 - Math.abs(sunH - 0.05) / 0.16) * day;

    // Color script: noon white-gold, dusk ember, night moon-slate; storms flatten.
    const storm = state.dials.skyDark;
    env.sunColor.setHSL(
      THREE.MathUtils.lerp(0.105, 0.045, env.dusk),
      THREE.MathUtils.lerp(0.35, 0.74, env.dusk) * (1 - storm * 0.7),
      THREE.MathUtils.lerp(0.74, 0.55, env.dusk) * (1 - storm * 0.55) * (0.25 + day * 0.75)
    );
    env.horizonColor.setHSL(
      THREE.MathUtils.lerp(0.55, 0.07, env.dusk * 0.8),
      THREE.MathUtils.lerp(0.30, 0.45, env.dusk) * (1 - storm * 0.75),
      (THREE.MathUtils.lerp(0.80, 0.62, env.dusk) - storm * 0.42) * (0.16 + day * 0.84)
    );
    env.ambientColor.setHSL(0.58, 0.25 * (1 - storm * 0.5),
      (0.52 - storm * 0.3) * (0.2 + day * 0.8));

    // Drive the actual lights.
    sun.position.copy(env.sunDir).multiplyScalar(1000);
    sun.color.copy(env.sunColor);
    sun.intensity = (0.4 + day * 3.4) * (1 - storm * 0.82) + state.fire * 0.4;
    hemi.color.copy(env.horizonColor);
    hemi.intensity = (0.35 + day * 0.85) * (1 - storm * 0.55);
    amb.intensity = 0.18 + day * 0.16 + storm * 0.05;
    if (state.fire > 0.01) {
      sun.color.lerp(_fireSun, state.fire * 0.5);
      hemi.color.lerp(_fireSun, state.fire * 0.35);
    }
  }

  // ---- Bitcoin event beats ---------------------------------------------------------
  onEngine('whale', (e) => {
    effects.whaleSplash(e.btc);
    if (callbacks.onWhale) callbacks.onWhale(e);
  });
  onEngine('block', (e) => {
    effects.blockBeat();
    boat.blockLurch();
    if (callbacks.onBlock) callbacks.onBlock(e);
  });
  onEngine('gust', () => {
    gustKick = 1;
    effects.strikeBolt();
    if (callbacks.onGust) callbacks.onGust();
  });
  onEngine('bandchange', (e) => {
    if (callbacks.onBandChange) callbacks.onBandChange(e);
  });
  let gustKick = 0;

  // ---- Camera life: slow Lissajous drift + storm handheld sway + push-in -------------
  function updateCamera(time) {
    const storm = state.dials.skyDark;
    const sway = 0.08 + storm * 0.85 + gustKick * 0.6;
    camera.position.set(
      camBase.x + Math.sin(time * 0.021) * 3.5 + Math.sin(time * 1.7) * 0.05 * sway,
      camBase.y + Math.sin(time * 0.013) * 0.35 + Math.sin(time * 2.3) * 0.04 * sway,
      camBase.z + Math.sin(time * 0.009) * 2.5 - storm * 6
    );
    camera.lookAt(
      camLook.x + Math.sin(time * 1.1) * 0.05 * sway,
      camLook.y + Math.sin(time * 1.9) * 0.04 * sway,
      camLook.z
    );
  }

  // ---- Adaptive quality governor -------------------------------------------------------
  let frameAcc = 0, frameN = 0, lastGovern = 0;
  function govern(dt, time) {
    frameAcc += dt; frameN++;
    if (time - lastGovern < 2.5) return;
    const avgFps = frameN / Math.max(frameAcc, 1e-4);
    frameAcc = 0; frameN = 0; lastGovern = time;
    const target = CONFIG.RENDER.targetFPS;
    let changed = false;
    if (avgFps < target - 7 && pixelRatio > CONFIG.RENDER.minPixelRatio) {
      pixelRatio = Math.max(CONFIG.RENDER.minPixelRatio, pixelRatio - 0.15);
      changed = true;
    } else if (avgFps > target + 8 && pixelRatio < Math.min(window.devicePixelRatio || 1, CONFIG.RENDER.maxPixelRatio)) {
      pixelRatio = Math.min(Math.min(window.devicePixelRatio || 1, CONFIG.RENDER.maxPixelRatio), pixelRatio + 0.1);
      changed = true;
    }
    if (changed) {
      renderer.setPixelRatio(pixelRatio);
      post.resize(window.innerWidth, window.innerHeight);
    }
    world.fps = avgFps;
  }

  // ---- Main loop ----------------------------------------------------------------------
  const clock = new THREE.Clock();
  let running = true;
  let time = 0;

  function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.25);
    time += dt;

    updateEngine(dt);
    updateSun();

    env.flash = Math.max(0, env.flash - dt * 2.4);
    gustKick = Math.max(0, gustKick - dt * 0.8);

    sky.update(time, state, env);
    terrain.update(state, env, camera);
    forest.update(dt, time, state, env);
    boat.update(dt, time, state, env);
    effects.update(dt, time, state);
    water.update(dt, time, state, env, camera);
    updateCamera(time);

    water.renderReflection(renderer, scene, camera);
    post.update(dt, state, env);
    post.composer.render();

    govern(dt, time);
    if (callbacks.onFrame) callbacks.onFrame(time);
  }

  // ---- Resize / visibility ----------------------------------------------------------------
  window.addEventListener('resize', () => {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.resize(w, h);
    water.resize(w, h);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      running = false;
    } else if (!running) {
      running = true;
      clock.getDelta();      // swallow the hidden gap
      frame();
    }
  });

  const world = {
    renderer, scene, camera, env, effects, boat, fps: 60,
    start() { clock.getDelta(); frame(); },
  };
  return world;
}

const _fireSun = new THREE.Color(1.0, 0.42, 0.16);
