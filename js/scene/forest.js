// ============================================================================
// Bitcoin Lake — forest.js
// Instanced conifer forest ringing the lake, shoreline boulders, and the
// scene-wide exponential fog. Trees carry a GPU vertex wind injected via
// onBeforeCompile — cubic height falloff so trunks stay planted and only
// crowns sway (the proven recipe from the prototype).
// ============================================================================

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRNG, makeNoise2D } from './lib.js';

// ---------------------------------------------------------------------------
// One conifer: trunk + five jittered, drooping foliage cones, vertex-colored.
// Built once, merged, then instanced ~500 times.
// ---------------------------------------------------------------------------
function buildConiferGeometry(rng) {
  const parts = [];

  const trunkH = 2.2;
  const trunk = new THREE.CylinderGeometry(0.09, 0.22, trunkH, 7, 1);
  trunk.translate(0, trunkH / 2, 0);
  paintVertexColor(trunk, new THREE.Color(0x3a2a1c), 0.06, rng);
  parts.push(trunk);

  // Foliage: stacked irregular cones — heavy jitter + droop so no clean
  // cone silhouette survives (the #1 "toy tree" tell).
  const layers = 7;
  const baseY = 1.0;
  const topY = 10.2;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const y = baseY + (topY - baseY) * t * 0.84;
    let radius = THREE.MathUtils.lerp(2.6, 0.42, Math.pow(t, 0.8));
    radius *= 0.80 + rng() * 0.40;                  // ragged layer widths
    const height = THREE.MathUtils.lerp(3.0, 2.1, t) * (0.85 + rng() * 0.3);
    const cone = new THREE.ConeGeometry(radius, height, 10, 2);
    // Droop: pull the skirt vertices down for the heavy alpine silhouette.
    const pos = cone.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const vy = pos.getY(v);
      if (vy < 0) {
        const r = Math.hypot(pos.getX(v), pos.getZ(v));
        pos.setY(v, vy - r * (0.18 + rng() * 0.10));
      }
      // jitter — break every straight edge
      pos.setX(v, pos.getX(v) + (rng() - 0.5) * 0.26);
      pos.setY(v, pos.getY(v) + (rng() - 0.5) * 0.10);
      pos.setZ(v, pos.getZ(v) + (rng() - 0.5) * 0.26);
    }
    cone.translate((rng() - 0.5) * 0.26, y + height / 2, (rng() - 0.5) * 0.26);
    // Deep desaturated blue-green, near-black low, cooler bright tips.
    const c = new THREE.Color().setHSL(
      0.355 + (rng() - 0.5) * 0.03,
      0.30,
      THREE.MathUtils.lerp(0.075, 0.145, t)
    );
    paintVertexColor(cone, c, 0.14, rng);
    parts.push(cone);
  }

  const merged = mergeGeometries(parts, false);
  merged.computeVertexNormals();
  parts.forEach((g) => g.dispose());
  return merged;
}

function paintVertexColor(geometry, color, jitter, rng) {
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const j = 1 + (rng() - 0.5) * jitter * 2;
    colors[i * 3 + 0] = color.r * j;
    colors[i * 3 + 1] = color.g * j;
    colors[i * 3 + 2] = color.b * j;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

// ---------------------------------------------------------------------------
export function createForest(scene) {
  const group = new THREE.Group();
  const rng = makeRNG(4242);

  // Shared wind uniforms (live objects, mutated per frame).
  const uTime = { value: 0 };
  const uWind = { value: 0 };

  // ---- Trees ----------------------------------------------------------------
  const treeGeo = buildConiferGeometry(rng);
  const treeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    flatShading: false,
  });
  treeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uWind = uWind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uWind;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         {
           // Per-instance phase from the instance translation column.
           vec3 ipos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
           float phase = ipos.x * 0.083 + ipos.z * 0.117;
           float hgt = clamp(position.y / 9.0, 0.0, 1.0);
           float sway = hgt * hgt * hgt * uWind;
           float g = sin(uTime * 1.7 + phase) + 0.5 * sin(uTime * 3.9 + phase * 1.7);
           transformed.x += g * sway * 0.55;
           transformed.z += cos(uTime * 1.3 + phase * 0.8) * sway * 0.34;
         }`
      );
  };

  const TREES = 520;
  const trees = new THREE.InstancedMesh(treeGeo, treeMat, TREES);
  trees.frustumCulled = false;
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const qt = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const colorJit = new THREE.Color();

  let placed = 0;
  let guard = 0;
  const clusterNoise = makeNoise2D(777);
  while (placed < TREES && guard++ < TREES * 40) {
    const theta = rng() * Math.PI * 2;
    // Noise-gated density: dense stands and open gaps, never an even picket line.
    const stand = clusterNoise.fbm(Math.cos(theta) * 2.7 + 5.1, Math.sin(theta) * 2.7 + 2.3, 3);
    if (rng() > 0.22 + Math.min(Math.max(stand * 1.5 + 0.5, 0), 1) * 0.78) continue;
    const r = 236 + Math.pow(rng(), 0.75) * 470;
    const x = Math.cos(theta) * r;
    const z = Math.sin(theta) * r;
    // Keep the avenue toward the camera (z+ behind boat) sparser.
    if (z > 120 && Math.abs(x) < 130 && rng() < 0.7) continue;
    let scale = 0.7 + rng() * 1.9;
    if (rng() < 0.06) scale *= 1.45;               // occasional giants anchor the line
    p.set(x, -0.35 + (r - 236) * 0.045 * rng(), z);
    qt.setFromAxisAngle(up, rng() * Math.PI * 2);
    s.set(scale * (0.85 + rng() * 0.3), scale, scale * (0.85 + rng() * 0.3));
    m.compose(p, qt, s);
    trees.setMatrixAt(placed, m);
    // Dark multiplier with hue drift: blue-green spruce to olive pine.
    colorJit.setHSL(
      0.33 + (rng() - 0.5) * 0.10,
      0.16 + rng() * 0.18,
      0.38 + (rng() - 0.5) * 0.16
    );
    trees.setColorAt(placed, colorJit);
    placed++;
  }
  trees.instanceMatrix.needsUpdate = true;
  if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
  group.add(trees);

  // ---- Shoreline boulders ----------------------------------------------------
  const rockGeo = new THREE.DodecahedronGeometry(1, 1);
  {
    const pos = rockGeo.attributes.position;
    const rrng = makeRNG(99);
    for (let v = 0; v < pos.count; v++) {
      pos.setXYZ(
        v,
        pos.getX(v) * (0.8 + rrng() * 0.5),
        pos.getY(v) * (0.55 + rrng() * 0.35),
        pos.getZ(v) * (0.8 + rrng() * 0.5)
      );
    }
    rockGeo.computeVertexNormals();
  }
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.95 });
  const ROCKS = 90;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
  rocks.frustumCulled = false;
  for (let i = 0; i < ROCKS; i++) {
    const theta = rng() * Math.PI * 2;
    const r = 231 + rng() * 30;
    const sc = 0.5 + rng() * 2.4;
    p.set(Math.cos(theta) * r, -1.15 + rng() * 0.6, Math.sin(theta) * r);
    qt.setFromEuler(new THREE.Euler(rng() * 0.6, rng() * Math.PI * 2, rng() * 0.6));
    s.set(sc, sc * (0.6 + rng() * 0.5), sc);
    m.compose(p, qt, s);
    rocks.setMatrixAt(i, m);
    rocks.setColorAt(i, colorJit.setHSL(0.58, 0.03 + rng() * 0.04, 0.24 + rng() * 0.12));
  }
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  group.add(rocks);

  // ---- Scene fog (standard materials only; shaders do their own haze) -------
  const fog = new THREE.FogExp2(0xbfd3dc, 0.00012);
  scene.fog = fog;

  // ---- Per-frame update -------------------------------------------------------
  function update(dt, time, state, env) {
    uTime.value = time;
    uWind.value = 0.15 + state.dials.wind * 1.35;
    fog.color.copy(env.horizonColor);
    fog.density = 0.00012 + state.dials.fog * 0.00078;
    // Trees darken under the storm, warm under fire light.
    const d = 1 - state.dials.skyDark * 0.55 - env.night * 0.7;
    treeMat.color.setScalar(Math.max(0.12, d));
    rockMat.color.setHSL(0.58, 0.04, Math.max(0.07, 0.4 * d));
    if (state.fire > 0.01) {
      treeMat.color.lerp(_fireTint, state.fire * 0.3);
    }
  }

  return { group, update };
}

const _fireTint = new THREE.Color(1.0, 0.45, 0.2);
