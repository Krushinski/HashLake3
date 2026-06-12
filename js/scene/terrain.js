// ============================================================================
// Bitcoin Lake — Terrain
// Two FBM-sculpted mountain rings (hero peaks composed into frame) and a
// grassy shore bank. Realism strategy per the handoff: atmosphere beats
// geometry — heavy, honest aerial perspective blending into the live sky
// horizon, sun-driven lighting, snow by altitude+slope, forest tinting low.
// ============================================================================

import * as THREE from 'three';
import { GLSL_NOISE, makeNoise2D } from './lib.js';

const VIEW_THETA = -Math.PI / 2; // camera looks toward −z

function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

// ----------------------------------------------------------------------------
// Shared terrain shader (mountains + shore differ only by uniforms/zone mix)
// ----------------------------------------------------------------------------
function terrainMaterial(shared, { snowLine, forestAmount, isShore }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir:   shared.uSunDir,
      uSunColor: shared.uSunColor,
      uHorizon:  shared.uHorizon,
      uAmbient:  shared.uAmbient,
      uCamPos:   shared.uCamPos,
      uHazeDen:  shared.uHazeDen,
      uFire:     shared.uFire,
      uSnowLine: { value: snowLine },
      uForest:   { value: forestAmount },
      uShore:    { value: isShore ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vElev;
      attribute float elev;
      void main() {
        vElev = elev;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vElev;
      uniform vec3 uSunDir, uSunColor, uHorizon, uAmbient, uCamPos;
      uniform float uHazeDen, uFire, uSnowLine, uForest, uShore;
      ${GLSL_NOISE}

      void main() {
        vec3 n = normalize(vNormal);
        float slope = clamp(n.y, 0.0, 1.0);

        // --- material zones ---
        float rn  = bl_fbm(vWorldPos.xz * 0.012);
        float rn2 = bl_fbm(vWorldPos.xz * 0.0028 + 7.0);
        vec3 rock = mix(vec3(0.355, 0.340, 0.325), vec3(0.205, 0.205, 0.215), rn)
                    * (0.82 + 0.34 * rn2);

        float forest = smoothstep(0.45, 0.16, vElev) * smoothstep(0.34, 0.62, slope) * uForest;
        vec3 forestCol = vec3(0.060, 0.110, 0.065)
                         * (0.75 + 0.55 * bl_fbm(vWorldPos.xz * 0.022 + 3.0));
        vec3 alb = mix(rock, forestCol, forest);

        if (uShore > 0.5) {
          // dark alpine scrub with rocky patches and a wet dark waterline
          vec3 grass = mix(vec3(0.050, 0.080, 0.038), vec3(0.106, 0.130, 0.056),
                           bl_fbm(vWorldPos.xz * 0.06));
          float rocky = smoothstep(0.55, 0.8, bl_fbm(vWorldPos.xz * 0.025 + 11.0));
          alb = mix(grass, rock * 0.8, rocky * 0.6);
          float wet = smoothstep(3.0, 0.3, vWorldPos.y);
          alb = mix(alb, alb * 0.32, wet);
        }

        float snow = smoothstep(uSnowLine, uSnowLine + 0.13, vElev + rn * 0.07)
                     * smoothstep(0.18, 0.46, slope);
        alb = mix(alb, vec3(0.93, 0.95, 0.985), snow);

        // --- light ---
        float diff = max(dot(n, uSunDir), 0.0);
        vec3 col = alb * (uSunColor * diff * 1.7 + uAmbient * (0.45 + 0.55 * slope));
        col *= (0.72 + 0.28 * slope); // crevice shading: steep faces sit darker

        // crash ember light from above
        col += alb * vec3(1.0, 0.32, 0.07) * uFire * 0.45;

        // --- aerial perspective into the live horizon ---
        float dist = distance(vWorldPos, uCamPos);
        float haze = 1.0 - exp(-pow(dist * uHazeDen, 1.45));
        col = mix(col, uHorizon, clamp(haze, 0.0, 0.965));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// ----------------------------------------------------------------------------
// Ridge-ring geometry
// ----------------------------------------------------------------------------
function buildRidgeRing({ rInner, rOuter, peakMin, peakMax, seed, ridgeFreq, hero }) {
  const noise = makeNoise2D(seed);
  const segT = 280, segR = 22;
  const verts = [], elevs = [], idx = [];

  for (let it = 0; it <= segT; it++) {
    const th = (it / segT) * Math.PI * 2;
    const cx = Math.cos(th), sz = Math.sin(th);

    // ridge profile around the circle (periodic by construction)
    let ridge = noise.fbm(cx * ridgeFreq + 9.2, sz * ridgeFreq + 4.7, 4) * 0.9 + 0.55;
    ridge = Math.pow(Math.max(0, Math.min(1, ridge)), 1.35);

    if (hero) {
      // compose hero peaks into the camera's frame (center + right of view)
      const d0 = angDiff(th, VIEW_THETA + 0.10);
      const d1 = angDiff(th, VIEW_THETA - 0.62);
      ridge += 0.55 * Math.exp(-(d0 * d0) / (0.34 * 0.34));
      ridge += 0.38 * Math.exp(-(d1 * d1) / (0.26 * 0.26));
      ridge = Math.min(ridge, 1.35);
    }
    const peakH = peakMin + (peakMax - peakMin) * ridge;

    for (let ir = 0; ir <= segR; ir++) {
      const rn = ir / segR;
      const r = rInner + (rOuter - rInner) * rn;
      // rise to a crest near rn=0.78, fall beyond (back side hides behind crest)
      const shape = Math.pow(Math.sin(Math.PI * Math.min(rn / 0.78, 1.0) * 0.5), 1.25)
                  * (rn < 0.78 ? 1 : 1 - (rn - 0.78) / 0.30);
      let y = peakH * Math.max(shape, 0);
      // 2D detail
      y += noise.fbm(cx * r * 0.004 + 31, sz * r * 0.004 + 17, 4) * peakH * 0.16 * Math.max(shape, 0);
      y = Math.max(y, 0);
      verts.push(cx * r, y, sz * r);
      elevs.push(y / peakMax);
    }
  }
  const cols = segR + 1;
  for (let it = 0; it < segT; it++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = it * cols + ir, b = a + cols;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('elev', new THREE.Float32BufferAttribute(elevs, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildShoreRing({ rInner, rOuter, seed }) {
  const noise = makeNoise2D(seed);
  const segT = 240, segR = 14;
  const verts = [], elevs = [], idx = [];
  for (let it = 0; it <= segT; it++) {
    const th = (it / segT) * Math.PI * 2;
    const cx = Math.cos(th), sz = Math.sin(th);
    for (let ir = 0; ir <= segR; ir++) {
      const rn = ir / segR;
      const r = rInner + (rOuter - rInner) * rn;
      const rise = Math.pow(rn, 1.5) * 30;
      const bump = (noise.fbm(cx * r * 0.01 + 3, sz * r * 0.01 + 8, 4) + 0.4) * 7 * rn;
      const y = (rn === 0 ? -0.4 : Math.max(rise + bump, 0.05));
      verts.push(cx * r, y, sz * r);
      elevs.push(Math.min(y / 40, 1));
    }
  }
  const cols = segR + 1;
  for (let it = 0; it < segT; it++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = it * cols + ir, b = a + cols;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('elev', new THREE.Float32BufferAttribute(elevs, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ----------------------------------------------------------------------------
export function createTerrain() {
  const shared = {
    uSunDir:   { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uHorizon:  { value: new THREE.Color(0.7, 0.8, 0.9) },
    uAmbient:  { value: new THREE.Color(0.4, 0.45, 0.55) },
    uCamPos:   { value: new THREE.Vector3() },
    uHazeDen:  { value: 0.0003 },
    uFire:     { value: 0 },
  };

  const group = new THREE.Group();

  const far = new THREE.Mesh(
    buildRidgeRing({ rInner: 2600, rOuter: 5200, peakMin: 360, peakMax: 1150,
                     seed: 21, ridgeFreq: 2.4, hero: true }),
    terrainMaterial(shared, { snowLine: 0.44, forestAmount: 0.9, isShore: false })
  );
  const mid = new THREE.Mesh(
    buildRidgeRing({ rInner: 1350, rOuter: 2750, peakMin: 90, peakMax: 430,
                     seed: 53, ridgeFreq: 3.1, hero: false }),
    terrainMaterial(shared, { snowLine: 0.76, forestAmount: 1.0, isShore: false })
  );
  const shore = new THREE.Mesh(
    buildShoreRing({ rInner: 228, rOuter: 1400, seed: 87 }),
    terrainMaterial(shared, { snowLine: 2.0, forestAmount: 0, isShore: true })
  );
  far.frustumCulled = mid.frustumCulled = shore.frustumCulled = false;
  group.add(far, mid, shore);

  return {
    group,
    shared,
    update(state, env, camera) {
      shared.uSunDir.value.copy(env.sunDir);
      shared.uSunColor.value.copy(env.sunColor);
      shared.uHorizon.value.copy(env.horizonColor);
      shared.uAmbient.value.copy(env.ambientColor);
      shared.uCamPos.value.copy(camera.position);
      shared.uHazeDen.value = 0.00017 + state.dials.fog * 0.00078;
      shared.uFire.value = state.fire;
    },
  };
}
