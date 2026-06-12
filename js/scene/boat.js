// ============================================================================
// Bitcoin Lake — boat.js
// The hero: a weathered wooden canopy boat, two hanging lanterns, a red flag,
// and the lone fisherman. The figure follows the 04 guardrail: a dark,
// hooded/atmospheric treatment with smooth-shaded lathe geometry — silhouette
// and light over facets — never a subdivided low-poly mesh.
// ============================================================================

import * as THREE from 'three';
import { woodTexture, canopyTexture } from './lib.js';

export function createBoat() {
  const group = new THREE.Group();          // bobs/rolls as one body
  const wood = woodTexture(5);
  const woodDark = new THREE.MeshStandardMaterial({
    map: wood, color: 0xbba98e, roughness: 0.82, metalness: 0.02,
  });
  const woodWeathered = new THREE.MeshStandardMaterial({
    map: wood, color: 0x9fb2ad, roughness: 0.86, metalness: 0.0,
  });

  // ---- Hull: parametric plank shell -----------------------------------------
  // Built as a lofted strip surface: stations along the length, each a U
  // cross-section. Smooth normals, painted by the wood texture.
  const L = 5.2, ROWS = 22, SEGS = 18, DEPTH = 0.62;
  const hullGeo = new THREE.BufferGeometry();
  {
    const verts = [], uvs = [], idx = [];
    for (let i = 0; i <= ROWS; i++) {
      const t = i / ROWS;                       // 0 stern -> 1 bow
      const zPos = (t - 0.5) * L;
      const halfW = 0.92 * Math.pow(Math.sin(Math.PI * Math.min(0.999, Math.max(0.001, t))), 0.6);
      const keelRise = Math.pow(Math.abs(t - 0.5) * 2, 2.4) * 0.34;  // ends sweep up
      for (let jx = 0; jx <= SEGS; jx++) {
        const u = jx / SEGS;                    // 0 port rail -> 1 starboard rail
        const a = u * Math.PI;                  // U-shaped section
        const x = Math.cos(a) * halfW;
        const y = (1 - Math.sin(a)) * 0 + (-Math.sin(a)) * DEPTH + DEPTH * 0.55 + keelRise;
        verts.push(x, y, zPos);
        uvs.push(u * 2.0, t * 4.0);
      }
    }
    const W = SEGS + 1;
    for (let i = 0; i < ROWS; i++) {
      for (let jx = 0; jx < SEGS; jx++) {
        const a = i * W + jx, b = a + 1, c = a + W, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    hullGeo.setIndex(idx);
    hullGeo.computeVertexNormals();
  }
  const hull = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({
    map: wood, color: 0xc8d4cd, roughness: 0.8, metalness: 0.02, side: THREE.DoubleSide,
  }));
  group.add(hull);

  // Gunwale rails: tubes along the two rail curves.
  function railCurve(side) {
    const pts = [];
    for (let i = 0; i <= ROWS; i++) {
      const t = i / ROWS;
      const zPos = (t - 0.5) * L;
      const halfW = 0.92 * Math.pow(Math.sin(Math.PI * Math.min(0.999, Math.max(0.001, t))), 0.6);
      const keelRise = Math.pow(Math.abs(t - 0.5) * 2, 2.4) * 0.34;
      pts.push(new THREE.Vector3(side * halfW, DEPTH * 0.55 + keelRise + 0.02, zPos));
    }
    return new THREE.CatmullRomCurve3(pts);
  }
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve(side), 48, 0.045, 7), woodDark);
    group.add(rail);
  }

  // Floor + benches.
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.05, 3.6), woodWeathered);
  floor.position.y = -0.18;
  group.add(floor);
  for (const zb of [-0.95, 0.75]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.07, 0.34), woodDark);
    bench.position.set(0, 0.22, zb);
    group.add(bench);
  }
  // Bow post.
  const bowPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.5, 7), woodDark);
  bowPost.position.set(0, 0.55, L / 2 - 0.28);
  group.add(bowPost);

  // ---- Canopy ----------------------------------------------------------------
  const poleMat = woodDark;
  const polePos = [
    [-0.62, -0.30], [0.62, -0.30],
    [-0.55, -1.65], [0.55, -1.65],
  ];
  for (const [px, pz] of polePos) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.95, 6), poleMat);
    pole.position.set(px, 1.05, pz);
    group.add(pole);
  }
  // Cross beams.
  for (const pz of [-0.30, -1.65]) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.45, 6), poleMat);
    beam.rotation.z = Math.PI / 2;
    beam.position.set(0, 2.0, pz);
    group.add(beam);
  }
  // Sagged cloth: plane with CPU-set sag baked into geometry.
  const clothGeo = new THREE.PlaneGeometry(1.6, 1.7, 12, 10);
  {
    const pos = clothGeo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), y = pos.getY(v);
      const sag = (1 - Math.pow(Math.abs(x) / 0.8, 2)) * (1 - Math.pow(Math.abs(y) / 0.85, 2));
      pos.setZ(v, -sag * 0.17);
    }
    clothGeo.computeVertexNormals();
  }
  const cloth = new THREE.Mesh(clothGeo, new THREE.MeshStandardMaterial({
    map: canopyTexture(), roughness: 0.9, side: THREE.DoubleSide,
  }));
  cloth.rotation.x = -Math.PI / 2;
  cloth.position.set(0, 2.06, -0.975);
  group.add(cloth);

  // ---- Mast + red flag (CPU traveling-wave cloth) -----------------------------
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.7, 7), woodDark);
  mast.position.set(0, 1.35, -2.18);
  group.add(mast);

  const FLAG_W = 12, FLAG_H = 7;
  const flagGeo = new THREE.PlaneGeometry(0.85, 0.5, FLAG_W, FLAG_H);
  const flagBase = flagGeo.attributes.position.array.slice(); // pristine copy
  const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({
    color: 0xb6271e, roughness: 0.85, side: THREE.DoubleSide,
    emissive: 0x320906, emissiveIntensity: 0.5,
  }));
  flag.position.set(0.46, 2.52, -2.18);
  group.add(flag);

  // ---- Lanterns ----------------------------------------------------------------
  const lanterns = [];
  const lanternCoreMat = new THREE.MeshStandardMaterial({
    color: 0xffd9a0, emissive: 0xffb24d, emissiveIntensity: 0,
  });
  function makeLantern(x, z) {
    const holder = new THREE.Group();
    const cage = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.105, 0.22, 6, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x2c2620, roughness: 0.7, side: THREE.DoubleSide })
    );
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.08, 6), woodDark);
    cap.position.y = 0.15;
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), lanternCoreMat);
    const light = new THREE.PointLight(0xffb24d, 0, 11, 2);
    holder.add(cage, cap, core, light);
    holder.position.set(x, 1.84, z);
    group.add(holder);
    lanterns.push({ holder, light, phase: Math.random() * 9 });
    return holder;
  }
  makeLantern(-0.78, -0.95);
  makeLantern(0.78, -0.95);

  // ---- The fisherman -------------------------------------------------------------
  // Sanctioned treatment: dark cloaked silhouette, smooth lathe surfaces,
  // wide conical straw hat. He reads as a presence, not a mannequin.
  const fisherman = new THREE.Group();
  const cloakMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.96 });
  const strawMat = new THREE.MeshStandardMaterial({ color: 0x8a7752, roughness: 0.9 });

  // Cloak: lathe profile — pooled hem, shoulders, neck.
  const cloakPts = [];
  const prof = [
    [0.46, 0.00], [0.45, 0.06], [0.40, 0.18], [0.34, 0.34],
    [0.30, 0.50], [0.27, 0.66], [0.25, 0.78], [0.21, 0.88],
    [0.155, 0.95], [0.10, 0.99], [0.045, 1.01],
  ];
  for (const [r, y] of prof) cloakPts.push(new THREE.Vector2(r, y));
  const cloak = new THREE.Mesh(new THREE.LatheGeometry(cloakPts, 24), cloakMat);
  cloak.scale.set(1, 1.05, 0.88);
  fisherman.add(cloak);

  const torsoPivot = new THREE.Group();      // for the storm hunch
  fisherman.add(torsoPivot);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), cloakMat);
  head.position.y = 1.1;
  head.scale.set(0.92, 1.06, 0.95);
  torsoPivot.add(head);

  // Conical straw hat with a soft brim curve.
  const hatPts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    hatPts.push(new THREE.Vector2(
      0.38 * (1 - t),
      t * 0.24 + Math.sin(t * Math.PI) * 0.012
    ));
  }
  const hat = new THREE.Mesh(new THREE.LatheGeometry(hatPts, 26), strawMat);
  hat.position.y = 1.18;
  hat.rotation.x = 0.10;
  torsoPivot.add(hat);

  // Arms: two soft tubes reaching to the rod grip.
  function arm(side) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.21, 0.86, 0.02),
      new THREE.Vector3(side * 0.24, 0.70, 0.18),
      new THREE.Vector3(side * 0.10, 0.62, 0.34),
    ]);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.05, 7), cloakMat);
  }
  torsoPivot.add(arm(-1), arm(1));

  // Rod: thin tapered cylinder angled over the bow, line to a float.
  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0075, 0.016, 2.3, 6),
    new THREE.MeshStandardMaterial({ color: 0x4a3b28, roughness: 0.8 })
  );
  rod.position.set(0.05, 0.92, 1.32);
  rod.rotation.x = Math.PI / 2 - 0.52;
  torsoPivot.add(rod);

  // Fishing line + float (kept simple; a Line costs nothing).
  const rodTipLocal = new THREE.Vector3(0.05, 0.92 + Math.cos(0.52) * 1.15, 1.32 + Math.sin(Math.PI / 2 - 0.52) * 1.15);
  const lineGeo = new THREE.BufferGeometry().setFromPoints([
    rodTipLocal, new THREE.Vector3(0.05, -0.4, 2.7),
  ]);
  const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({
    color: 0xcfd8da, transparent: true, opacity: 0.35,
  }));
  fisherman.add(line);
  const float = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xc23b21, roughness: 0.6 }));
  float.position.set(0.05, -0.4, 2.7);
  fisherman.add(float);

  fisherman.position.set(0, 0.02, 0.18);
  fisherman.rotation.y = Math.PI;            // faces the bow... toward camera
  group.add(fisherman);

  // ---- Motion state -------------------------------------------------------------
  let lurch = 0;            // block-beat impulse, decays
  let lurchVel = 0;
  let hunch = 0;            // eased storm hunch 0..1

  function blockLurch() { lurchVel += 1.0; }

  const linePosAttr = line.geometry.attributes.position;

  function update(dt, time, state, env) {
    const chop = state.dials.chop;
    const wind = state.dials.wind;

    // Block-beat: a damped spring impulse.
    lurchVel -= lurch * 9 * dt;
    lurchVel *= Math.exp(-2.2 * dt);
    lurch += lurchVel * dt * 6;

    // Bob & roll scale with chop; always a faint breath of motion.
    const bobAmp = 0.045 + chop * 0.34;
    group.position.y = -0.06
      + Math.sin(time * (0.55 + chop * 1.1)) * bobAmp
      + Math.sin(time * 1.31 + 2.1) * bobAmp * 0.4
      + lurch * 0.22;
    group.rotation.z = Math.sin(time * (0.42 + chop * 0.9)) * (0.012 + chop * 0.085) + lurch * 0.05;
    group.rotation.x = Math.sin(time * (0.36 + chop * 0.7) + 1.3) * (0.008 + chop * 0.06) - lurch * 0.07;

    // Flag: CPU traveling wave, free edge whips, amplitude by wind.
    const pos = flagGeo.attributes.position;
    const amp = 0.035 + wind * 0.16;
    const speed = 5 + wind * 9;
    for (let v = 0; v < pos.count; v++) {
      const bx = flagBase[v * 3];               // -0.425 (mast) .. +0.425 (free)
      const by = flagBase[v * 3 + 1];
      const edge = (bx + 0.425) / 0.85;          // 0 at mast, 1 at free edge
      const w = Math.sin(bx * 7.5 - time * speed + by * 2.2) * amp * (0.12 + edge * edge);
      pos.setZ(v, w);
      pos.setY(v, by + Math.sin(bx * 4.8 - time * speed * 0.7) * amp * 0.35 * edge);
    }
    pos.needsUpdate = true;
    flagGeo.computeVertexNormals();

    // Lanterns: glow up at dusk/storm, swing with the wind.
    const glow = Math.max(state.dials.skyDark * 0.9, env ? env.night : 0, env ? env.dusk * 0.7 : 0);
    for (const ln of lanterns) {
      const flick = 0.88 + Math.sin(time * 11 + ln.phase) * 0.06 + Math.sin(time * 23 + ln.phase * 2) * 0.06;
      ln.light.intensity = glow * 3.5 * flick;
      lanternCoreMat.emissiveIntensity = glow * 2.4 * flick;
      ln.holder.rotation.x = Math.sin(time * (1.1 + wind) + ln.phase) * (0.02 + wind * 0.16);
      ln.holder.rotation.z = Math.cos(time * (0.9 + wind * 0.8) + ln.phase) * (0.02 + wind * 0.13);
    }

    // Fisherman: breathing idle + rod bob; hunches as the storm builds.
    const targetHunch = state.dials.skyDark * 0.8 + state.fire * 0.2;
    hunch += (targetHunch - hunch) * Math.min(1, dt * 0.6);
    torsoPivot.rotation.x = 0.04 + hunch * 0.25 + Math.sin(time * 0.9) * 0.012; // breath
    torsoPivot.position.y = -hunch * 0.06;
    rod.rotation.x = Math.PI / 2 - 0.52 + Math.sin(time * 1.7) * 0.014;

    // Float rides the (approximate) local water surface; line follows.
    const fy = -group.position.y - 0.02 + Math.sin(time * 1.9 + 0.7) * (0.02 + chop * 0.12);
    float.position.y = fy;
    linePosAttr.setY(1, fy);
    linePosAttr.needsUpdate = true;
  }

  return { group, update, blockLurch };
}
