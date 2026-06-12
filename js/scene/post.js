// ============================================================================
// Bitcoin Lake — post.js
// EffectComposer chain: Render -> UnrealBloom -> Output(ACES + sRGB) -> Grade.
// The Grade pass runs in display space: filmic saturation/contrast, a
// cool-shadow / warm-highlight split tone, a soft vignette, staleness
// desaturation ("oracle uncertainty"), and the lightning flash lift.
// ============================================================================

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse:   { value: null },
    uSaturation:{ value: 1.24 },
    uContrast:  { value: 1.10 },
    uVignette:  { value: 0.22 },
    uDesat:     { value: 0.0 },   // staleness -> muted, uncertain
    uFlash:     { value: 0.0 },
    uWarmth:    { value: 0.0 },   // fireworks/serene golden lift
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignette;
    uniform float uDesat;
    uniform float uFlash;
    uniform float uWarmth;
    varying vec2 vUv;

    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;

      // Contrast around mid-gray.
      col = (col - 0.5) * uContrast + 0.5;

      // Saturation (then staleness desat on top).
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation * (1.0 - uDesat * 0.55));

      // Split tone: cool shadows, warm highlights.
      float shadowM = 1.0 - smoothstep(0.0, 0.45, luma);
      float highM = smoothstep(0.5, 1.0, luma);
      col += vec3(-0.018, 0.004, 0.030) * shadowM;
      col += vec3(0.030, 0.014, -0.018) * highM;

      // Warm lift (serene golden hour / fireworks).
      col += vec3(0.05, 0.026, 0.0) * uWarmth * highM;

      // Vignette.
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette * 2.6;
      col *= clamp(vig, 0.0, 1.0);

      // Lightning flash, display-space lift.
      col += vec3(0.8, 0.86, 1.0) * uFlash * 0.18;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export function createPost(renderer, scene, camera) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.34,   // strength (animated)
    0.55,   // radius
    0.82    // threshold (HDR; sun/lanterns/fireworks bloom, midtones don't)
  );
  composer.addPass(bloom);

  composer.addPass(new OutputPass());

  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  function update(dt, state, env) {
    const i = state.dials.skyDark;
    const calm = Math.max(0, 1 - state.stormIndex / 22);
    // Exposure: calm gets a luminous lift; storm sinks toward dread.
    renderer.toneMappingExposure = THREE.MathUtils.lerp(1.04 + calm * 0.14, 0.62, i)
      + state.fireworks * 0.06;
    bloom.strength = THREE.MathUtils.lerp(0.34 + calm * 0.10, 0.48, i)
      + state.fireworks * 0.18 + state.fire * 0.12;
    grade.uniforms.uDesat.value = state.staleness * 0.85;
    grade.uniforms.uFlash.value = env.flash;
    grade.uniforms.uWarmth.value = Math.max(calm * 0.5, state.fireworks * 0.8) * (1 - env.night);
    grade.uniforms.uVignette.value = 0.22 + i * 0.10;
  }

  function resize(w, h) {
    composer.setSize(w, h);
    bloom.setSize(w, h);
  }

  return { composer, update, resize, bloom };
}
