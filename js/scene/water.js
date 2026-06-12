// ============================================================================
// Bitcoin Lake — water.js
// Live planar-reflection water. The lake reflects the *actual* scene —
// sky, mountains, fireworks, fire, lightning — which is what sells realism
// (the "reflect something real" lesson from the prototype).
//
// Implementation: a self-contained mirror pass. Before the main render,
// the scene is drawn from a camera reflected across the y=0 plane into a
// half-resolution render target with an oblique near-plane clip. The water
// fragment shader samples that texture through a projective matrix and
// perturbs the lookup with two scrolling tileable normal maps.
// ============================================================================

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { waterNormalTexture } from './lib.js';

export function createWater() {
  // ---- Reflection render target -------------------------------------------
  const rtScale = CONFIG.RENDER.reflectionScale;
  let rtW = Math.max(2, Math.floor(window.innerWidth * rtScale));
  let rtH = Math.max(2, Math.floor(window.innerHeight * rtScale));
  const reflectionRT = new THREE.WebGLRenderTarget(rtW, rtH, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
  });
  reflectionRT.texture.minFilter = THREE.LinearFilter;
  reflectionRT.texture.magFilter = THREE.LinearFilter;

  // ---- Mirror camera & math scratch ---------------------------------------
  const mirrorCamera = new THREE.PerspectiveCamera();
  mirrorCamera.layers.set(0); // layer 1 (camera-attached rain etc.) excluded

  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // y = 0
  const normal = new THREE.Vector3();
  const view = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const target = new THREE.Vector3();
  const camWorldPos = new THREE.Vector3();
  const rotMatrix = new THREE.Matrix4();
  const textureMatrix = new THREE.Matrix4();
  const clipPlane = new THREE.Plane();
  const clipVec = new THREE.Vector4();
  const q = new THREE.Vector4();

  // ---- Geometry & material -------------------------------------------------
  const normA = waterNormalTexture(256, 11);
  const normB = waterNormalTexture(256, 29);

  const uniforms = {
    uReflection:  { value: reflectionRT.texture },
    uTexMatrix:   { value: textureMatrix },
    uNormalA:     { value: normA },
    uNormalB:     { value: normB },
    uTime:        { value: 0 },
    uDistortion:  { value: 0.28 },   // calm 0.28 -> storm ~6.0
    uRippleSpeed: { value: 1.0 },    // activity dial adds restlessness
    uDeepColor:   { value: new THREE.Color(0x123c40) },  // calm teal-glass depths
    uStormColor:  { value: new THREE.Color(0x131a20) },  // storm slate
    uStorm:       { value: 0 },
    uSunDir:      { value: new THREE.Vector3(0, 1, 0) },
    uSunColor:    { value: new THREE.Color(0xffffff) },
    uCamPos:      { value: new THREE.Vector3() },
    uFire:        { value: 0 },
    uFlash:       { value: 0 },
    uNight:       { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      uniform mat4 uTexMatrix;
      varying vec4 vMirrorCoord;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vMirrorCoord = uTexMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uReflection;
      uniform sampler2D uNormalA;
      uniform sampler2D uNormalB;
      uniform float uTime;
      uniform float uDistortion;
      uniform float uRippleSpeed;
      uniform vec3  uDeepColor;
      uniform vec3  uStormColor;
      uniform float uStorm;
      uniform vec3  uSunDir;
      uniform vec3  uSunColor;
      uniform vec3  uCamPos;
      uniform float uFire;
      uniform float uFlash;
      uniform float uNight;
      varying vec4 vMirrorCoord;
      varying vec3 vWorldPos;

      vec3 sampleNormal(vec2 uv) {
        // Two differently-scaled, counter-scrolling layers break up tiling.
        float t = uTime * uRippleSpeed;
        vec3 n1 = texture2D(uNormalA, uv * 0.030 + vec2( t * 0.0065,  t * 0.0042)).rgb;
        vec3 n2 = texture2D(uNormalB, uv * 0.071 + vec2(-t * 0.0104,  t * 0.0061)).rgb;
        vec3 n3 = texture2D(uNormalA, uv * 0.0049 + vec2( t * 0.0021, -t * 0.0015)).rgb;
        vec3 n = (n1 + n2) * 0.5 + (n3 - 0.5) * 0.6;
        n = n * 2.0 - 1.0;
        return normalize(vec3(n.x, 2.2, n.z)); // y-up water normal, softened
      }

      void main() {
        vec3 viewDir = normalize(uCamPos - vWorldPos);
        float dist = length(uCamPos - vWorldPos);

        // Chop scales normal strength; distance fades detail so the far
        // lake stays mirror-glassy (matches the inspiration image).
        float detailFade = exp(-dist * 0.004);
        vec3 n = sampleNormal(vWorldPos.xz);
        float strength = (0.18 + uDistortion * 0.16) * (0.35 + 0.65 * detailFade);
        strength = max(strength, 0.085); // soft wobble floor: hides RT aliasing
        n = normalize(mix(vec3(0.0, 1.0, 0.0), n, strength));

        // Projective reflection sample, perturbed by the normal.
        vec3 coord = vMirrorCoord.xyz / max(vMirrorCoord.w, 1e-5);
        vec2 ruv = coord.xy + n.xz * (0.018 + uDistortion * 0.022);
        ruv = clamp(ruv, vec2(0.001), vec2(0.999));
        vec3 reflection = texture2D(uReflection, ruv).rgb;

        // Fresnel: grazing angles mirror, steep angles show depth color.
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 5.0);
        fresnel = mix(0.06, 1.0, fresnel);
        fresnel = clamp(fresnel + uStorm * 0.05, 0.0, 1.0);

        vec3 deep = mix(uDeepColor, uStormColor, uStorm);
        deep *= (1.0 - uNight * 0.82);
        // Fire stains the depths ember-orange during a crash.
        deep = mix(deep, vec3(0.30, 0.10, 0.03), uFire * 0.45);

        vec3 col = mix(deep, reflection, fresnel);

        // Sun glitter — Blinn specular on the perturbed normal.
        vec3 h = normalize(viewDir + normalize(uSunDir));
        float spec = pow(max(dot(n, h), 0.0), mix(420.0, 80.0, uStorm));
        float sunUp = smoothstep(-0.03, 0.08, uSunDir.y);
        col += uSunColor * spec * sunUp * (1.0 - uStorm * 0.75) * 3.0;

        // Storm foam flecks on wave crests (subtle, soft).
        float crest = smoothstep(0.55, 0.95, n.x * n.x + n.z * n.z + uDistortion * 0.04);
        col += vec3(0.55, 0.6, 0.62) * crest * uStorm * 0.18;

        // Lightning flash catches the whole surface.
        col += vec3(0.75, 0.8, 1.0) * uFlash * 0.35;

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  // Output stays linear HDR for the composer; the colorspace chunk above is a
  // no-op into HalfFloat RTs in r160 (LinearSRGBColorSpace render target).
  material.fog = false;

  const geometry = new THREE.CircleGeometry(5200, 96);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = 0;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();

  // ---- Reflection pass ------------------------------------------------------
  function renderReflection(renderer, scene, camera) {
    camera.getWorldPosition(camWorldPos);
    if (camWorldPos.y < 0.05) return; // camera below plane: skip, keep last frame

    // Mirror the camera across y=0.
    normal.set(0, 1, 0);
    view.copy(camWorldPos);
    view.y = -view.y;

    rotMatrix.extractRotation(camera.matrixWorld);
    lookAt.set(0, 0, -1).applyMatrix4(rotMatrix).add(camWorldPos);
    target.copy(lookAt);
    target.y = -target.y;

    mirrorCamera.position.copy(view);
    mirrorCamera.up.set(0, -1, 0);
    mirrorCamera.lookAt(target);
    mirrorCamera.fov = camera.fov;
    mirrorCamera.aspect = camera.aspect;
    mirrorCamera.near = camera.near;
    mirrorCamera.far = camera.far;
    mirrorCamera.updateProjectionMatrix();
    mirrorCamera.updateMatrixWorld();

    // Texture matrix: NDC -> [0,1] sample space.
    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    textureMatrix.multiply(mirrorCamera.projectionMatrix);
    textureMatrix.multiply(mirrorCamera.matrixWorldInverse);

    // Oblique near-plane clip so geometry below the water never reflects.
    clipPlane.set(new THREE.Vector3(0, 1, 0), 0.0);
    clipPlane.applyMatrix4(mirrorCamera.matrixWorldInverse);
    clipVec.set(clipPlane.normal.x, clipPlane.normal.y, clipPlane.normal.z, clipPlane.constant);
    const projectionMatrix = mirrorCamera.projectionMatrix;
    q.x = (Math.sign(clipVec.x) + projectionMatrix.elements[8]) / projectionMatrix.elements[0];
    q.y = (Math.sign(clipVec.y) + projectionMatrix.elements[9]) / projectionMatrix.elements[5];
    q.z = -1.0;
    q.w = (1.0 + projectionMatrix.elements[10]) / projectionMatrix.elements[14];
    clipVec.multiplyScalar(2.0 / clipVec.dot(q));
    projectionMatrix.elements[2] = clipVec.x;
    projectionMatrix.elements[6] = clipVec.y;
    projectionMatrix.elements[10] = clipVec.z + 1.0;
    projectionMatrix.elements[14] = clipVec.w;

    // Render the mirrored scene with the water hidden.
    mesh.visible = false;
    const prevRT = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.setRenderTarget(reflectionRT);
    renderer.clear();
    renderer.render(scene, mirrorCamera);
    renderer.setRenderTarget(prevRT);
    renderer.xr.enabled = prevXr;
    mesh.visible = true;
  }

  function resize(width, height) {
    rtW = Math.max(2, Math.floor(width * rtScale));
    rtH = Math.max(2, Math.floor(height * rtScale));
    reflectionRT.setSize(rtW, rtH);
  }

  // ---- Per-frame update ------------------------------------------------------
  function update(dt, time, state, env, camera) {
    uniforms.uTime.value = time;
    // distortion: calm glass 0.28 -> storm 6.0, plus mempool "activity"
    const chop = state.dials.chop;
    uniforms.uDistortion.value = 0.28 + chop * chop * 5.7;
    uniforms.uRippleSpeed.value = 0.7 + chop * 1.8 + state.dials.activity * 1.4;
    uniforms.uStorm.value = state.dials.skyDark;
    uniforms.uFire.value = state.fire;
    uniforms.uFlash.value = env.flash;
    uniforms.uNight.value = env.night;
    uniforms.uSunDir.value.copy(env.sunDir);
    uniforms.uSunColor.value.copy(env.sunColor);
    camera.getWorldPosition(uniforms.uCamPos.value);
  }

  return { mesh, uniforms, update, renderReflection, resize };
}
