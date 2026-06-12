// ============================================================================
// Bitcoin Lake — Scene Library
// Seeded randomness, a shared GLSL noise chunk, and procedural textures.
// Everything visual in Bitcoin Lake is generated in code — zero downloaded
// assets, zero broken links, fully offline after first load.
// ============================================================================

import * as THREE from 'three';

// --- deterministic RNG (so the world is the same world every boot) -----------
export function makeRNG(seed = 1337) {
  let s = seed >>> 0;
  return function rng() {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17; s >>>= 0;
    s ^= s << 5;  s >>>= 0;
    return s / 4294967296;
  };
}

// --- 1D/2D value noise on the CPU (for terrain building) ----------------------
export function makeNoise2D(seed = 7) {
  const rng = makeRNG(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const fade = (t) => t * t * (3 - 2 * t);
  const grad = (h, x, y) => ((h & 1) ? -x : x) + ((h & 2) ? -y : y);
  function noise(x, y) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = fade(x), v = fade(y);
    const a = perm[X + perm[Y]], b = perm[X + 1 + perm[Y]];
    const c = perm[X + perm[Y + 1]], d = perm[X + 1 + perm[Y + 1]];
    return (
      (1 - v) * ((1 - u) * grad(a, x, y) + u * grad(b, x - 1, y)) +
      v * ((1 - u) * grad(c, x, y - 1) + u * grad(d, x - 1, y - 1))
    ) * 0.7;
  }
  noise.fbm = (x, y, oct = 4) => {
    let v = 0, a = 0.5, f = 1;
    for (let k = 0; k < oct; k++) { v += a * noise(x * f, y * f); f *= 2.03; a *= 0.5; }
    return v;
  };
  return noise;
}

// --- shared GLSL noise (for sky / mountains / terrain fragment shaders) -------
export const GLSL_NOISE = /* glsl */`
  float bl_hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float bl_noise(vec2 p){
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(bl_hash(i), bl_hash(i + vec2(1.0, 0.0)), u.x),
               mix(bl_hash(i + vec2(0.0, 1.0)), bl_hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float bl_fbm(vec2 p){
    float v = 0.0; float a = 0.5;
    for (int k = 0; k < 5; k++) { v += a * bl_noise(p); p = p * 2.02 + 19.19; a *= 0.5; }
    return v;
  }
`;

// ============================================================================
// Procedural textures
// ============================================================================
function canvasTexture(w, h, draw, { repeat = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  if (repeat) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; }
  tex.anisotropy = 4;
  return tex;
}

/** Soft round glow sprite — the proven recipe for 3D-reading particles. */
export function softSpriteTexture(size = 64) {
  return canvasTexture(size, size, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0.0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.28)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

/** Vertical streak sprite for falling rain. */
export function streakSpriteTexture(w = 16, h = 64) {
  return canvasTexture(w, h, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(255,255,255,0)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.7)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    const gx = ctx.createLinearGradient(0, 0, w, 0);
    gx.addColorStop(0, 'rgba(255,255,255,0)');
    gx.addColorStop(0.5, 'rgba(255,255,255,1)');
    gx.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = gx;
    ctx.fillRect(0, 0, w, h);
  });
}

/**
 * Tileable water normal map: a sum of directional sinusoid waves with integer
 * frequencies (perfectly periodic), converted to normals. Two copies scrolled
 * against each other in the water shader give living, non-repeating ripples.
 */
export function waterNormalTexture(size = 256, seed = 11) {
  const rng = makeRNG(seed);
  const waves = [];
  for (let i = 0; i < 14; i++) {
    const fx = Math.floor(rng() * 7) - 3;
    const fy = Math.floor(rng() * 7) - 3;
    if (fx === 0 && fy === 0) continue;
    waves.push({ fx, fy, ph: rng() * Math.PI * 2, amp: 0.5 + rng() });
  }
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      let hgt = 0;
      for (const wv of waves) {
        hgt += wv.amp * Math.sin(2 * Math.PI * (wv.fx * u + wv.fy * v) + wv.ph);
      }
      height[y * size + x] = hgt;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const H = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  const strength = 2.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = (-dx * inv * 0.5 + 0.5) * 255;
      data[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      data[i + 2] = (inv * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Weathered plank wood for the boat hull. */
export function woodTexture(seed = 5) {
  const rng = makeRNG(seed);
  return canvasTexture(256, 512, (ctx, w, h) => {
    const plankH = h / 8;
    for (let p = 0; p < 8; p++) {
      const base = 96 + rng() * 38;          // weathered tan
      const y0 = p * plankH;
      for (let y = 0; y < plankH; y++) {
        for (let x = 0; x < w; x += 2) {
          const grain = Math.sin(x * 0.11 + p * 9 + Math.sin(y * 0.25) * 2.2) * 11;
          const speck = (rng() - 0.5) * 14;
          const v = base + grain + speck;
          ctx.fillStyle = `rgb(${v | 0},${(v * 0.78) | 0},${(v * 0.55) | 0})`;
          ctx.fillRect(x, y0 + y, 2, 1);
        }
      }
      // plank seam
      ctx.fillStyle = 'rgba(28,20,14,0.85)';
      ctx.fillRect(0, y0 + plankH - 2, w, 2);
      // a few nail heads
      ctx.fillStyle = 'rgba(35,30,26,0.9)';
      for (let n = 0; n < 3; n++) {
        ctx.beginPath();
        ctx.arc(20 + rng() * (w - 40), y0 + plankH * 0.5 + (rng() - 0.5) * 6, 1.6, 0, 7);
        ctx.fill();
      }
    }
  }, { repeat: true });
}

/** Sun-bleached canvas cloth with a single woad-blue stripe, for the canopy. */
export function canopyTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#d9cfb6';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) {
      const v = 200 + Math.random() * 30;
      ctx.fillStyle = `rgba(${v},${v - 12},${v - 36},0.12)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 1);
    }
    ctx.fillStyle = 'rgba(70,98,128,0.85)';
    ctx.fillRect(0, h * 0.42, w, h * 0.16);
  }, { repeat: true });
}
