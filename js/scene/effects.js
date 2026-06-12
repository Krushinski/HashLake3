// ============================================================================
// Bitcoin Lake — effects.js
// Every dramatic Bitcoin moment, as pooled zero-allocation particle systems.
// The house recipe (hard-won in the prototype): soft, additive,
// size-attenuated glow sprites with real 3D motion. Never flat, never hard.
//
//   rain        <- rain dial            (camera-following, layer 1: no mirror)
//   lightning   <- lightning dial + gust events
//   fire rain   <- fire (24h crash)
//   fireworks   <- fireworks (24h rally), bloom behind the far ridge
//   whale splash<- whale events, sized by log10(BTC)
//   block swell <- new-block events
// ============================================================================

import * as THREE from 'three';
import { softSpriteTexture, streakSpriteTexture, makeRNG } from './lib.js';

const soft = () => softSpriteTexture(64);

// ---------------------------------------------------------------------------
// Generic glow-points pool helper
// ---------------------------------------------------------------------------
function makePoints(count, { size = 1, color = 0xffffff, vertexColors = false, map = null, opacity = 1, depthWrite = false } = {}) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  let colors = null;
  if (vertexColors) {
    colors = new Float32Array(count * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const mat = new THREE.PointsMaterial({
    size, map: map || soft(), color: vertexColors ? 0xffffff : color,
    vertexColors, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite, sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return { pts, geo, mat, positions, colors };
}

// ===========================================================================
export function createEffects(scene, camera, env, hooks = {}) {
  const rng = makeRNG(777);
  const group = new THREE.Group();
  scene.add(group);

  // =========================================================================
  // RAIN — droplets + faint streaks, parented to the camera, layer 1 so the
  // water's mirror camera (layer 0) never reflects them.
  // =========================================================================
  const RAIN_N = 1600, STREAK_N = 500, RAIN_BOX = 46, RAIN_H = 30;
  const rainVel = new Float32Array(RAIN_N);
  const rain = makePoints(RAIN_N, { size: 0.34, color: 0xaec6d8, opacity: 0.0 });
  rain.pts.layers.set(1);
  const streaks = makePoints(STREAK_N, {
    size: 1.5, color: 0x9db8cc, opacity: 0.0, map: streakSpriteTexture(16, 64),
  });
  streaks.pts.layers.set(1);
  const streakVel = new Float32Array(STREAK_N);

  const rainRig = new THREE.Group();
  rainRig.add(rain.pts, streaks.pts);
  scene.add(rainRig);

  function seedDrop(arr, i, box, h) {
    arr[i * 3 + 0] = (rng() - 0.5) * box;
    arr[i * 3 + 1] = rng() * h;
    arr[i * 3 + 2] = (rng() - 0.5) * box;
  }
  for (let i = 0; i < RAIN_N; i++) { seedDrop(rain.positions, i, RAIN_BOX, RAIN_H); rainVel[i] = 14 + rng() * 10; }
  for (let i = 0; i < STREAK_N; i++) { seedDrop(streaks.positions, i, RAIN_BOX, RAIN_H); streakVel[i] = 22 + rng() * 12; }

  // =========================================================================
  // LIGHTNING — pool of 3 branched bolts (additive line segments + flash).
  // =========================================================================
  const boltPool = [];
  const BOLT_SEG_MAX = 160;
  for (let b = 0; b < 3; b++) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(BOLT_SEG_MAX * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xcfe4ff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    lines.visible = false;
    group.add(lines);
    boltPool.push({ lines, geo, mat, pos, life: 0, segCount: 0 });
  }
  const boltLight = new THREE.PointLight(0xbfd6ff, 0, 2400, 1.4);
  boltLight.position.set(0, 320, -500);
  group.add(boltLight);
  let nextBoltAt = 0;

  function strikeBolt(now) {
    const bolt = boltPool.find((b) => b.life <= 0);
    if (!bolt) return;
    // Random strike point on the far half of the lake.
    const theta = (rng() - 0.5) * Math.PI * 1.4 - Math.PI / 2; // biased toward -z
    const r = 250 + rng() * 900;
    const sx = Math.cos(theta) * r, sz = Math.sin(theta) * r;
    const topY = 480 + rng() * 260;

    let seg = 0;
    function branch(x, y, z, dirX, dirZ, drop, width, depth) {
      while (y > 2 && seg < BOLT_SEG_MAX - 2) {
        const nx = x + dirX * drop * (0.3 + rng() * 0.7) + (rng() - 0.5) * width;
        const nz = z + dirZ * drop * (0.3 + rng() * 0.7) + (rng() - 0.5) * width;
        const ny = y - drop * (0.6 + rng() * 0.8);
        const o = seg * 6;
        bolt.pos[o] = x; bolt.pos[o + 1] = y; bolt.pos[o + 2] = z;
        bolt.pos[o + 3] = nx; bolt.pos[o + 4] = ny; bolt.pos[o + 5] = nz;
        seg++;
        if (depth < 2 && rng() < 0.16 && seg < BOLT_SEG_MAX - 10) {
          branch(x, y, z, (rng() - 0.5) * 2, (rng() - 0.5) * 2, drop * 0.7, width * 1.6, depth + 1);
        }
        x = nx; y = ny; z = nz;
      }
    }
    branch(sx, topY, sz, (rng() - 0.5) * 0.4, (rng() - 0.5) * 0.4, 26 + rng() * 16, 16, 0);
    bolt.segCount = seg;
    bolt.geo.setDrawRange(0, seg * 2);
    bolt.geo.attributes.position.needsUpdate = true;
    bolt.life = 0.55;
    bolt.lines.visible = true;
    boltLight.position.set(sx, 220, sz);
    env.flash = Math.min(1, env.flash + 0.55 + rng() * 0.3);
    if (hooks.onLightning) hooks.onLightning();
  }

  // =========================================================================
  // FIRE RAIN — fireballs + embers falling around the boat. Vertex-colored
  // white->orange->red heat ramp; an orange flicker light grounds it.
  // =========================================================================
  const FIRE_N = 240, EMBER_N = 220, FIRE_R = 64;
  const fire = makePoints(FIRE_N, { size: 1.9, vertexColors: true });
  const embers = makePoints(EMBER_N, { size: 0.7, vertexColors: true });
  const fireVel = new Float32Array(FIRE_N * 2);   // [fallSpeed, driftPhase]
  const emberVel = new Float32Array(EMBER_N * 2);
  fire.mat.opacity = 0; embers.mat.opacity = 0;
  group.add(fire.pts, embers.pts);

  function seedFire(p, c, i, isEmber) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * FIRE_R;
    p[i * 3] = Math.cos(a) * r;
    p[i * 3 + 1] = 20 + rng() * 70;
    p[i * 3 + 2] = Math.sin(a) * r;
    const heat = rng();
    if (isEmber) { c[i * 3] = 1.0; c[i * 3 + 1] = 0.28 + heat * 0.3; c[i * 3 + 2] = 0.05; }
    else if (heat > 0.7) { c[i * 3] = 1.0; c[i * 3 + 1] = 0.92; c[i * 3 + 2] = 0.72; }
    else if (heat > 0.3) { c[i * 3] = 1.0; c[i * 3 + 1] = 0.5; c[i * 3 + 2] = 0.10; }
    else { c[i * 3] = 0.9; c[i * 3 + 1] = 0.16; c[i * 3 + 2] = 0.03; }
  }
  for (let i = 0; i < FIRE_N; i++) { seedFire(fire.positions, fire.colors, i, false); fireVel[i * 2] = 9 + rng() * 14; fireVel[i * 2 + 1] = rng() * 9; }
  for (let i = 0; i < EMBER_N; i++) { seedFire(embers.positions, embers.colors, i, true); emberVel[i * 2] = 4 + rng() * 7; emberVel[i * 2 + 1] = rng() * 9; }
  const fireLight = new THREE.PointLight(0xff7726, 0, 260, 1.7);
  fireLight.position.set(0, 26, -14);
  group.add(fireLight);

  // =========================================================================
  // FIREWORKS — rockets rise from behind the far ridge, burst into
  // drag-arc twinkling sparks. The planar reflection mirrors them for free.
  // =========================================================================
  const FW_ROCKETS = 10, FW_SPARKS = 220;
  const fwPalette = [
    new THREE.Color(1.0, 0.78, 0.36),  // gold
    new THREE.Color(0.42, 0.95, 0.86), // teal
    new THREE.Color(1.0, 0.45, 0.78),  // magenta
    new THREE.Color(0.96, 0.97, 1.0),  // white
  ];
  const rockets = [];
  for (let rIdx = 0; rIdx < FW_ROCKETS; rIdx++) {
    const burst = makePoints(FW_SPARKS, { size: 2.3, vertexColors: true });
    burst.mat.opacity = 0;
    group.add(burst.pts);
    rockets.push({
      burst,
      vel: new Float32Array(FW_SPARKS * 3),
      tw: new Float32Array(FW_SPARKS),
      phase: 'idle',          // idle -> rising -> bursting
      x: 0, y: 0, z: 0, vy: 0,
      life: 0, mega: false, hue: 0,
    });
  }
  let nextFwAt = 0;

  function launchRocket(now) {
    const r = rockets.find((k) => k.phase === 'idle');
    if (!r) return;
    r.phase = 'rising';
    r.x = (rng() - 0.5) * 1200;
    r.z = -650 - rng() * 450;
    r.y = 40;
    r.vy = 95 + rng() * 50;
    r.mega = rng() < 0.2;
    r.life = 0;
    const col = fwPalette[(rng() * fwPalette.length) | 0];
    // Rising: a single bright head spark.
    const p = r.burst.positions, c = r.burst.colors;
    for (let i = 0; i < FW_SPARKS; i++) {
      p[i * 3] = r.x; p[i * 3 + 1] = r.y; p[i * 3 + 2] = r.z;
      c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b;
      r.tw[i] = rng() * Math.PI * 2;
    }
    r.col = col;
    r.burst.geo.attributes.position.needsUpdate = true;
    r.burst.geo.attributes.color.needsUpdate = true;
    r.burst.mat.opacity = 0.9;
    r.burst.geo.setDrawRange(0, 1);
  }

  function burstRocket(r) {
    r.phase = 'bursting';
    r.life = 0;
    const n = r.mega ? FW_SPARKS : Math.floor(FW_SPARKS * 0.55);
    r.activeSparks = n;
    const speed = r.mega ? 64 : 40;
    for (let i = 0; i < n; i++) {
      // Uniform sphere distribution.
      const u = rng() * 2 - 1, a = rng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u) * (0.55 + rng() * 0.45) * speed;
      r.vel[i * 3] = Math.cos(a) * s;
      r.vel[i * 3 + 1] = u * speed * (0.55 + rng() * 0.45);
      r.vel[i * 3 + 2] = Math.sin(a) * s;
      r.burst.positions[i * 3] = r.x;
      r.burst.positions[i * 3 + 1] = r.y;
      r.burst.positions[i * 3 + 2] = r.z;
    }
    r.burst.geo.setDrawRange(0, n);
    if (hooks.onFireworkBurst) hooks.onFireworkBurst(r.mega);
  }

  // =========================================================================
  // WHALE SPLASH — pooled spout + crown bursts, plus expanding ripple rings.
  // =========================================================================
  const SPLASH_POOL = 4, SPLASH_N = 160;
  const splashes = [];
  for (let sIdx = 0; sIdx < SPLASH_POOL; sIdx++) {
    const pts = makePoints(SPLASH_N, { size: 1.3, color: 0xd9eef4 });
    pts.mat.opacity = 0;
    group.add(pts.pts);
    splashes.push({ ...pts, vel: new Float32Array(SPLASH_N * 3), life: -1, scale: 1, x: 0, z: 0 });
  }
  const RIPPLE_POOL = 6;
  const ripples = [];
  const rippleMat0 = new THREE.MeshBasicMaterial({
    color: 0xbfe8ee, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  for (let i = 0; i < RIPPLE_POOL; i++) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 48), rippleMat0.clone());
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.12;
    ring.visible = false;
    group.add(ring);
    ripples.push({ ring, life: -1, speed: 1, color: null });
  }

  function spawnRipple(x, z, scale, color = 0xbfe8ee, speed = 1) {
    const rp = ripples.find((k) => k.life < 0);
    if (!rp) return;
    rp.ring.position.x = x; rp.ring.position.z = z;
    rp.ring.scale.setScalar(scale * 1.4);
    rp.ring.material.color.set(color);
    rp.ring.material.opacity = 0.5;
    rp.ring.visible = true;
    rp.life = 0;
    rp.speed = speed;
    rp.baseScale = scale * 1.4;
  }

  function whaleSplash(btc) {
    const sp = splashes.find((k) => k.life < 0);
    if (!sp) return;
    const scale = THREE.MathUtils.clamp(Math.log10(Math.max(1.01, btc)) / 1.2, 0.6, 2.6);
    // Land somewhere on the visible mid-lake.
    const a = rng() * Math.PI * 2, rr = 22 + rng() * 70;
    sp.x = Math.cos(a) * rr;
    sp.z = Math.sin(a) * rr - 18;
    sp.scale = scale;
    for (let i = 0; i < SPLASH_N; i++) {
      sp.positions[i * 3] = sp.x + (rng() - 0.5) * 1.2 * scale;
      sp.positions[i * 3 + 1] = 0.15;
      sp.positions[i * 3 + 2] = sp.z + (rng() - 0.5) * 1.2 * scale;
      if (i < SPLASH_N * 0.4) {
        // Spout: straight up with slight spread.
        sp.vel[i * 3] = (rng() - 0.5) * 3.5 * scale;
        sp.vel[i * 3 + 1] = (13 + rng() * 13) * scale;
        sp.vel[i * 3 + 2] = (rng() - 0.5) * 3.5 * scale;
      } else {
        // Crown: outward ring.
        const ca = rng() * Math.PI * 2;
        const cs = (5 + rng() * 6) * scale;
        sp.vel[i * 3] = Math.cos(ca) * cs;
        sp.vel[i * 3 + 1] = (5 + rng() * 5.5) * scale;
        sp.vel[i * 3 + 2] = Math.sin(ca) * cs;
      }
    }
    sp.geo.attributes.position.needsUpdate = true;
    sp.mat.opacity = 0.95;
    sp.mat.size = 1.0 * scale;
    sp.life = 0;
    spawnRipple(sp.x, sp.z, scale * 2.2);
    spawnRipple(sp.x, sp.z, scale * 1.1, 0xdff6f8, 1.5);
  }

  // Block beat: a teal swell ring around the boat + sky tick.
  function blockBeat() {
    spawnRipple(0, 0, 5, 0x7fd8c8, 0.8);
    env.flash = Math.min(1, env.flash + 0.15);
  }

  // =========================================================================
  // FRAME UPDATE
  // =========================================================================
  const camPos = new THREE.Vector3();

  function update(dt, time, state) {
    dt = Math.min(dt, 0.1);
    camera.getWorldPosition(camPos);

    // ---- Rain --------------------------------------------------------------
    const rainAmt = state.dials.rain;
    rainRig.position.copy(camPos);
    rain.mat.opacity = rainAmt * 0.85;
    streaks.mat.opacity = rainAmt * 0.16;
    if (rainAmt > 0.003) {
      const windPush = state.dials.wind * 6;
      for (let i = 0; i < RAIN_N; i++) {
        let y = rain.positions[i * 3 + 1] - rainVel[i] * dt;
        rain.positions[i * 3] += windPush * dt * 0.6;
        if (y < -2 || Math.abs(rain.positions[i * 3]) > RAIN_BOX) {
          seedDrop(rain.positions, i, RAIN_BOX, RAIN_H);
          y = RAIN_H * (0.7 + rng() * 0.3);
        }
        rain.positions[i * 3 + 1] = y;
      }
      rain.geo.attributes.position.needsUpdate = true;
      for (let i = 0; i < STREAK_N; i++) {
        let y = streaks.positions[i * 3 + 1] - streakVel[i] * dt;
        streaks.positions[i * 3] += windPush * dt;
        if (y < -2 || Math.abs(streaks.positions[i * 3]) > RAIN_BOX) {
          seedDrop(streaks.positions, i, RAIN_BOX, RAIN_H);
          y = RAIN_H * (0.7 + rng() * 0.3);
        }
        streaks.positions[i * 3 + 1] = y;
      }
      streaks.geo.attributes.position.needsUpdate = true;
    }

    // ---- Lightning -----------------------------------------------------------
    for (const bolt of boltPool) {
      if (bolt.life > 0) {
        bolt.life -= dt;
        bolt.mat.opacity = Math.max(0, bolt.life / 0.55) * 0.9;
        if (bolt.life <= 0) bolt.lines.visible = false;
      }
    }
    boltLight.intensity = Math.max(0, env.flash) * 60;
    const lightningDial = state.dials.lightning;
    if (lightningDial > 0.01 && time > nextBoltAt && rng() < lightningDial * 0.5 * dt * 10) {
      strikeBolt(time);
      nextBoltAt = time + 1.5 + rng() * 3;
    }

    // ---- Fire rain --------------------------------------------------------------
    const f = state.fire;
    fire.mat.opacity = Math.min(1, f * 1.6);
    embers.mat.opacity = Math.min(1, f * 1.5);
    if (f > 0.01) {
      for (let i = 0; i < FIRE_N; i++) {
        let y = fire.positions[i * 3 + 1] - fireVel[i * 2] * dt * (0.6 + f * 0.8);
        fire.positions[i * 3] += Math.sin(time * 1.3 + fireVel[i * 2 + 1]) * dt * 2.2;
        if (y < 0.2) { seedFire(fire.positions, fire.colors, i, false); y = 60 + rng() * 40; }
        fire.positions[i * 3 + 1] = y;
      }
      fire.geo.attributes.position.needsUpdate = true;
      for (let i = 0; i < EMBER_N; i++) {
        let y = embers.positions[i * 3 + 1] - emberVel[i * 2] * dt * (0.5 + f * 0.7);
        embers.positions[i * 3] += Math.sin(time * 0.9 + emberVel[i * 2 + 1]) * dt * 3.4;
        if (y < 0.2) { seedFire(embers.positions, embers.colors, i, true); y = 50 + rng() * 40; }
        embers.positions[i * 3 + 1] = y;
      }
      embers.geo.attributes.position.needsUpdate = true;
      fireLight.intensity = f * (26 + Math.sin(time * 9.7) * 7 + Math.sin(time * 23.3) * 5);
    } else {
      fireLight.intensity = 0;
    }

    // ---- Fireworks ----------------------------------------------------------------
    const fw = state.fireworks;
    if (fw > 0.02 && time > nextFwAt) {
      launchRocket(time);
      nextFwAt = time + THREE.MathUtils.lerp(6, 1.2, fw) * (0.7 + rng() * 0.6);
    }
    for (const r of rockets) {
      if (r.phase === 'rising') {
        r.vy -= 26 * dt;
        r.y += r.vy * dt;
        r.x += Math.sin(time * 3 + r.z) * dt * 4;
        r.burst.positions[0] = r.x; r.burst.positions[1] = r.y; r.burst.positions[2] = r.z;
        r.burst.geo.attributes.position.needsUpdate = true;
        if (r.vy < 14) burstRocket(r);
      } else if (r.phase === 'bursting') {
        r.life += dt;
        const n = r.activeSparks;
        const p = r.burst.positions, v = r.vel;
        for (let i = 0; i < n; i++) {
          v[i * 3] *= 0.985; v[i * 3 + 1] = v[i * 3 + 1] * 0.985 - 18 * dt; v[i * 3 + 2] *= 0.985;
          p[i * 3] += v[i * 3] * dt;
          p[i * 3 + 1] += v[i * 3 + 1] * dt;
          p[i * 3 + 2] += v[i * 3 + 2] * dt;
        }
        r.burst.geo.attributes.position.needsUpdate = true;
        const fade = Math.max(0, 1 - r.life / (r.mega ? 3.4 : 2.6));
        r.burst.mat.opacity = fade * (0.75 + Math.sin(time * 19 + r.z) * 0.25); // twinkle
        r.burst.mat.size = (r.mega ? 3.0 : 2.3) * (0.5 + fade * 0.5);
        if (fade <= 0) { r.phase = 'idle'; r.burst.mat.opacity = 0; }
      }
    }

    // ---- Whale splashes --------------------------------------------------------------
    for (const sp of splashes) {
      if (sp.life < 0) continue;
      sp.life += dt;
      const p = sp.positions, v = sp.vel;
      for (let i = 0; i < SPLASH_N; i++) {
        v[i * 3 + 1] -= 24 * dt;
        p[i * 3] += v[i * 3] * dt;
        p[i * 3 + 1] += v[i * 3 + 1] * dt;
        p[i * 3 + 2] += v[i * 3 + 2] * dt;
        if (p[i * 3 + 1] < 0) { p[i * 3 + 1] = 0; v[i * 3 + 1] = 0; v[i * 3] *= 0.9; v[i * 3 + 2] *= 0.9; }
      }
      sp.geo.attributes.position.needsUpdate = true;
      const fade = Math.max(0, 1 - sp.life / 2.4);
      sp.mat.opacity = fade * 0.95;
      if (fade <= 0) sp.life = -1;
    }

    // ---- Ripples --------------------------------------------------------------
    for (const rp of ripples) {
      if (rp.life < 0) continue;
      rp.life += dt;
      const t = rp.life * rp.speed;
      rp.ring.scale.setScalar(rp.baseScale * (1 + t * 9));
      rp.ring.material.opacity = Math.max(0, 0.5 * (1 - t / 2.2));
      if (t > 2.2) { rp.life = -1; rp.ring.visible = false; }
    }
  }

  return { update, whaleSplash, blockBeat, strikeBolt: () => strikeBolt(performance.now() / 1000), fireLight };
}
