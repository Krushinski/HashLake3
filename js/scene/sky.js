// ============================================================================
// Bitcoin Lake — Sky
// A single shader dome carries the whole atmosphere: day/night gradient,
// sun disc + glow, domain-warped FBM clouds whose coverage IS the storm,
// dusk warmth, stars, fire-rain apocalypse glow, and lightning flashes.
// The water reflects this dome live — which is where the realism comes from.
// ============================================================================

import * as THREE from 'three';
import { GLSL_NOISE } from './lib.js';

export function createSky() {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uStorm:  { value: 0 },   // skyDark dial
    uFog:    { value: 0 },
    uFire:   { value: 0 },
    uFw:     { value: 0 },
    uStale:  { value: 0 },
    uFlash:  { value: 0 },
    uTime:   { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 uSunDir;
      uniform float uStorm, uFog, uFire, uFw, uStale, uFlash, uTime;
      ${GLSL_NOISE}

      void main() {
        vec3 dir = normalize(vDir);
        float sunH = uSunDir.y;
        float day  = smoothstep(-0.08, 0.12, sunH);
        float dusk = (1.0 - smoothstep(0.10, 0.45, abs(sunH))) * day;

        // ---- base gradient ----
        vec3 zen = mix(vec3(0.012, 0.020, 0.050), vec3(0.082, 0.240, 0.560), day);
        vec3 hor = mix(vec3(0.050, 0.070, 0.120), vec3(0.640, 0.768, 0.880), day);
        float toSun = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-4),
                              normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + 1e-4)), 0.0);
        hor = mix(hor, vec3(1.00, 0.55, 0.30), dusk * (0.30 + 0.55 * toSun));
        hor = mix(hor, hor * vec3(1.09, 1.01, 0.89), toSun * toSun * 0.5 * day);

        float t = pow(1.0 - clamp(dir.y, 0.0, 1.0), 3.0);
        vec3 col = mix(zen, hor, t);

        // ---- storm collapse toward slate ----
        vec3 stormCol = mix(vec3(0.085, 0.098, 0.118), vec3(0.150, 0.163, 0.180), t)
                        * (0.40 + 0.60 * day);
        col = mix(col, stormCol, uStorm);

        // ---- sun ----
        float d = max(dot(dir, uSunDir), 0.0);
        float disc = smoothstep(0.99930, 0.99965, d);
        float glow = pow(d, 320.0) * 0.95 + pow(d, 22.0) * 0.16 + pow(d, 5.0) * 0.055;
        vec3 sunCol = mix(vec3(1.00, 0.97, 0.90), vec3(1.00, 0.52, 0.26), dusk);
        float sunVis = (1.0 - uStorm * 0.93) * day;
        col += sunCol * (disc * 4.0 + glow) * sunVis;

        // ---- clouds (coverage IS the weather) ----
        float bend = max(dir.y + 0.14, 0.06);
        vec2 p = dir.xz / bend * 1.55 + vec2(uTime * 0.0065, uTime * 0.0026);
        float q = bl_fbm(p * 0.8 + bl_fbm(p * 1.6) * 0.70);
        float cover = mix(0.665, 0.185, uStorm) - uStale * 0.05;
        float cl = smoothstep(cover, cover + 0.24, q);
        float shade = bl_fbm(p * 2.3 + 41.0);
        vec3 cloudLit  = mix(vec3(1.05, 1.01, 0.96), vec3(1.05, 0.72, 0.52), dusk)
                         * (0.50 + 0.50 * day) * (0.90 + 0.18 * toSun);
        vec3 cloudDark = mix(vec3(0.505, 0.560, 0.650), vec3(0.115, 0.125, 0.145), uStorm);
        vec3 cloudCol  = mix(cloudLit, cloudDark,
                             clamp(shade * 1.0 + uStorm * 0.55, 0.0, 1.0));
        float horFade = smoothstep(0.0, 0.12, dir.y);
        col = mix(col, cloudCol, cl * horFade);

        // ---- stars ----
        float night = 1.0 - day;
        if (night > 0.01) {
          vec3 sd = dir * 430.0;
          float star = step(0.9991, bl_hash(floor(sd.xz) + floor(sd.y) * 0.371));
          float tw = 0.55 + 0.45 * sin(uTime * 3.0 + bl_hash(floor(sd.xz)) * 41.0);
          col += vec3(0.85, 0.92, 1.0) * star * tw * night
                 * (1.0 - cl) * smoothstep(0.04, 0.30, dir.y) * (1.0 - uStorm);
        }

        // ---- crash: ember apocalypse ----
        if (uFire > 0.001) {
          float fg = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 2.6);
          float flick = 0.82 + 0.18 * sin(uTime * 6.0 + dir.x * 3.0 + dir.z * 2.0);
          vec3 fireCol = vec3(1.00, 0.30, 0.05) * (fg * 1.0 + 0.10);
          col = mix(col, col * vec3(0.55, 0.30, 0.20) + fireCol * flick, uFire * 0.88);
        }

        // ---- rally: a touch of golden warmth ----
        col = mix(col, col * vec3(1.07, 0.97, 0.88), uFw * 0.5);

        // ---- horizon haze / oracle uncertainty ----
        col = mix(col, hor, clamp(uFog, 0.0, 1.0)
                  * pow(1.0 - clamp(dir.y, 0.0, 1.0), 3.0) * 0.70);

        // ---- lightning sky flash ----
        col += vec3(0.85, 0.92, 1.10) * uFlash;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 28), mat);
  mesh.frustumCulled = false;

  return {
    mesh,
    uniforms,
    update(time, state, env) {
      uniforms.uTime.value = time;
      uniforms.uSunDir.value.copy(env.sunDir);
      uniforms.uStorm.value = state.dials.skyDark;
      uniforms.uFog.value = state.dials.fog;
      uniforms.uFire.value = state.fire;
      uniforms.uFw.value = state.fireworks;
      uniforms.uStale.value = state.staleness;
      uniforms.uFlash.value = env.flash;
    },
  };
}
