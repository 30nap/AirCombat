// Procedural aircraft models. Each builder returns { group, parts, info }.
import * as THREE from 'three';
import { loft, wing, fuselageTexture, surfaceTexture, makeBurner, makeGlowSprite, propDiscTexture } from './builder.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

const shared = {};
function sharedMats() {
  if (shared.dark) return shared;
  shared.dark = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.7, metalness: 0.2 });
  shared.tire = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.9, metalness: 0 });
  shared.steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.9 });
  shared.nozzle = new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.4, metalness: 0.95, side: THREE.DoubleSide });
  shared.glass = new THREE.MeshStandardMaterial({ color: 0x18242c, roughness: 0.04, metalness: 0.95, transparent: true, opacity: 0.72, envMapIntensity: 1.8 });
  shared.glassGold = new THREE.MeshStandardMaterial({ color: 0x4a3410, roughness: 0.04, metalness: 0.95, transparent: true, opacity: 0.74, envMapIntensity: 1.8 });
  shared.white = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, roughness: 0.4, metalness: 0.1 });
  shared.pilot = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.6, metalness: 0.1 });
  shared.fan = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.3, metalness: 0.9 });
  shared.prop = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.5, metalness: 0.4 });
  shared.propDisc = new THREE.MeshBasicMaterial({ map: propDiscTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.9 });
  shared.wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 14).rotateZ(Math.PI / 2);
  shared.strutGeo = new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, -0.5, 0);
  shared.sphere = new THREE.SphereGeometry(1, 12, 8);
  shared.box = new THREE.BoxGeometry(1, 1, 1);
  return shared;
}

class Kit {
  constructor() {
    this.root = new THREE.Group();
    this.parts = { gear: [], props: [], stabs: [], burners: [], lights: [], missiles: [], engineGlow: [] };
    this.S = sharedMats();
  }
  mesh(geo, mat, x = 0, y = 0, z = 0, parent = this.root) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  wings(opts, mat, x, y, z, { incidence = 0, stab = false } = {}) {
    const out = [];
    for (const side of [1, -1]) {
      const m = this.mesh(wing({ ...opts, side }), mat, x * side, y, z);
      m.rotation.x = incidence;
      if (stab) { m.userData.pivot = true; this.parts.stabs.push({ mesh: m, side }); }
      out.push(m);
    }
    return out;
  }
  fin(opts, mat, x, y, z, cant = 0) {
    const m = this.mesh(wing({ ...opts, side: 1, camber: 0 }), mat, x, y, z);
    m.rotation.z = Math.PI / 2 - cant;
    return m;
  }
  // landing gear leg hanging from (x, y, z); retracts by swinging around X
  gear(x, y, z, len, wheelR, { twin = false, retract = true, swing = 1.45, wheelW = 0.26, fairing = null } = {}) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const strut = this.mesh(this.S.strutGeo, this.S.steel, 0, 0, 0, g);
    strut.scale.set(wheelR * 0.2, len - wheelR, wheelR * 0.2);
    const offs = twin ? [-wheelW * 0.75, wheelW * 0.75] : [0];
    for (const o of offs) {
      const w = this.mesh(this.S.wheelGeo, this.S.tire, o, -(len - wheelR), 0, g);
      w.scale.set(wheelW, wheelR, wheelR);
      const hub = this.mesh(this.S.wheelGeo, this.S.steel, o, -(len - wheelR), 0, g);
      hub.scale.set(wheelW * 1.05, wheelR * 0.45, wheelR * 0.45);
    }
    if (fairing) {
      const f = this.mesh(loft([
        { z: -wheelR * 2.0, w: 0.05, h: 0.05, y: 0.05 }, { z: -wheelR * 1.0, w: wheelW * 1.7, h: wheelR * 1.7 },
        { z: 0, w: wheelW * 1.9, h: wheelR * 1.9 }, { z: wheelR * 1.4, w: wheelW * 1.3, h: wheelR * 1.2, y: 0.03 }, { z: wheelR * 2.6, w: 0.04, h: 0.04, y: 0.08 },
      ], { segs: 10 }), fairing, 0, -(len - wheelR) + wheelR * 0.25, 0, g);
      f.castShadow = true;
    }
    this.root.add(g);
    this.parts.gear.push({ group: g, retract, swing });
    return g;
  }
  nozzle(x, y, z, r, len, { ab = true, glow = 0xff7a2a } = {}) {
    const geo = loft([{ z: 0, w: r * 2.1, h: r * 2.1 }, { z: len * 0.6, w: r * 2.0, h: r * 2.0 }, { z: len, w: r * 1.7, h: r * 1.7 }], { segs: 16 });
    this.mesh(geo, this.S.nozzle, x, y, z);
    const inner = this.mesh(new THREE.CircleGeometry(r * 0.95, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }), x, y, z + len * 0.25);
    inner.castShadow = false;
    this.parts.engineGlow.push(inner.material);
    const burner = makeBurner();
    burner.position.set(x, y, z + len * 0.9);
    this.root.add(burner);
    const sprite = makeGlowSprite(glow, r * 5);
    sprite.position.set(x, y, z + len + 0.2);
    sprite.material.opacity = 0;
    this.root.add(sprite);
    this.parts.burners.push({ mesh: burner, r: r * 0.82, sprite, ab });
  }
  prop(x, y, z, radius, blades, spinnerLen, spinnerR, spinnerMat) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const sp = loft([
      { z: -spinnerLen, w: 0.02, h: 0.02 }, { z: -spinnerLen * 0.8, w: spinnerR * 0.9, h: spinnerR * 0.9 },
      { z: -spinnerLen * 0.4, w: spinnerR * 1.6, h: spinnerR * 1.6 }, { z: 0, w: spinnerR * 2, h: spinnerR * 2 },
    ], { segs: 14 });
    this.mesh(sp, spinnerMat, 0, 0, 0, g);
    const bladeGroup = new THREE.Group();
    const bladeGeo = wing({ span: radius, rootChord: radius * 0.11, tipChord: radius * 0.07, sweep: radius * 0.01, thick: 0.12, roundTip: true, k: 6 });
    for (let i = 0; i < blades; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.z = (i / blades) * Math.PI * 2;
      const b = this.mesh(bladeGeo, this.S.prop, 0, 0, -spinnerLen * 0.35, pivot);
      b.rotation.x = 0.5; // blade pitch
      bladeGroup.add(pivot);
    }
    g.add(bladeGroup);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 32), this.S.propDisc.clone());
    disc.position.z = -spinnerLen * 0.3;
    disc.renderOrder = 7;
    g.add(disc);
    this.root.add(g);
    this.parts.props.push({ group: g, bladeGroup, disc, angle: 0 });
  }
  light(x, y, z, color, type, size = 1.2) {
    const s = makeGlowSprite(color, size);
    s.position.set(x, y, z);
    this.root.add(s);
    this.parts.lights.push({ sprite: s, type, size, phase: Math.random() * 3 });
  }
  pilot(x, y, z) {
    const head = this.mesh(this.S.sphere, this.S.pilot, x, y, z);
    head.scale.setScalar(0.17);
    const seat = this.mesh(this.S.box, this.S.dark, x, y - 0.22, z + 0.28);
    seat.scale.set(0.42, 0.75, 0.16);
    const body = this.mesh(this.S.box, this.S.pilot, x, y - 0.38, z + 0.02);
    body.scale.set(0.42, 0.42, 0.34);
  }
  missile(x, y, z, scale = 1) {
    const m = makeMissileMesh();
    m.position.set(x, y, z);
    m.scale.setScalar(scale);
    this.root.add(m);
    this.parts.missiles.push(m);
    return m;
  }
}

let _missileGeo = null, _missileMat = null, _finGeo = null;
export function makeMissileMesh() {
  if (!_missileGeo) {
    _missileGeo = loft([
      { z: -1.5, w: 0.01, h: 0.01 }, { z: -1.35, w: 0.09, h: 0.09 }, { z: -1.1, w: 0.13, h: 0.13 }, { z: 1.4, w: 0.13, h: 0.13 }, { z: 1.5, w: 0.09, h: 0.09 },
    ], { segs: 8, capEnd: true });
    _missileMat = new THREE.MeshStandardMaterial({ color: 0xd4d7da, roughness: 0.35, metalness: 0.5 });
    _finGeo = new THREE.BufferGeometry();
    const p = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
      // rear fin + small canard, as two-sided triangles
      p.push(c * 0.06, s * 0.06, 0.9, c * 0.3, s * 0.3, 1.45, c * 0.06, s * 0.06, 1.45);
      p.push(c * 0.06, s * 0.06, -0.95, c * 0.2, s * 0.2, -0.75, c * 0.06, s * 0.06, -0.7);
    }
    _finGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    _finGeo.computeVertexNormals();
  }
  const g = new THREE.Group();
  const body = new THREE.Mesh(_missileGeo, _missileMat);
  const finMat = sharedMats().finMat || (shared.finMat = new THREE.MeshStandardMaterial({ color: 0x8a8f95, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }));
  g.add(body, new THREE.Mesh(_finGeo, finMat));
  body.castShadow = true;
  return g;
}

function paintMat(tex, o = {}) {
  return new THREE.MeshStandardMaterial({ map: tex, roughness: o.roughness ?? 0.55, metalness: o.metalness ?? 0.25, color: o.color ?? 0xffffff, envMapIntensity: o.env ?? 1 });
}

// ------------------------------------------------------------------ VF-16 Kestrel
function buildKestrel(scheme) {
  const k = new Kit();
  const enemy = scheme === 'enemy';
  const col = enemy
    ? { base: '#6f5d45', belly: '#a9a79c', camo: ['#4f4332', '#86745a'], nose: '#3b3329', roundel: ['#b1201a', '#e8c53a'] }
    : { base: '#8a939b', belly: '#b6bec5', camo: ['#6c757d', '#79838b'], nose: '#50575d', roundel: ['#1d3f73', '#dfe3e6'] };
  const body = paintMat(fuselageTexture({ ...col, antiGlare: '#22262a', seed: enemy ? 21 : 5, roundelAt: 0.7 }), { roughness: 0.5, metalness: 0.3 });
  const surf = paintMat(surfaceTexture({ base: col.base, camo: col.camo, roundel: col.roundel, seed: 4 }), { roughness: 0.5, metalness: 0.3 });
  k.mesh(loft([
    { z: -7.6, w: 0.04, h: 0.04, y: -0.05 }, { z: -7.1, w: 0.36, h: 0.36, y: -0.04 }, { z: -6.2, w: 0.74, h: 0.74 }, { z: -5.0, w: 1.02, h: 1.12, y: 0.04 },
    { z: -3.6, w: 1.26, h: 1.42, y: 0.08 }, { z: -1.8, w: 1.52, h: 1.56, y: 0.08 }, { z: 0.5, w: 1.72, h: 1.52, y: 0.04 }, { z: 3.0, w: 1.62, h: 1.44 },
    { z: 5.2, w: 1.36, h: 1.32 }, { z: 6.7, w: 1.16, h: 1.16 }, { z: 7.0, w: 1.08, h: 1.08 },
  ], { segs: 24 }), body);
  // chin intake
  k.mesh(loft([
    { z: -3.7, w: 0.95, h: 0.42, y: -0.86, e: 3 }, { z: -3.0, w: 1.12, h: 0.62, y: -0.84, e: 3 }, { z: -1.0, w: 1.2, h: 0.7, y: -0.72, e: 3 }, { z: 1.2, w: 1.0, h: 0.5, y: -0.5 },
  ], { segs: 16 }), body);
  const lip = k.mesh(loft([{ z: -3.71, w: 0.8, h: 0.3, y: -0.86, e: 3 }, { z: -3.5, w: 0.8, h: 0.3, y: -0.86, e: 3 }], { segs: 12, capStart: true }), k.S.dark);
  lip.castShadow = false;
  // canopy
  k.mesh(loft([
    { z: -5.35, w: 0.08, h: 0.06, y: 0.5 }, { z: -4.9, w: 0.56, h: 0.5, y: 0.62 }, { z: -4.1, w: 0.82, h: 0.86, y: 0.72 }, { z: -3.1, w: 0.86, h: 0.92, y: 0.76 },
    { z: -2.2, w: 0.72, h: 0.7, y: 0.74 }, { z: -1.3, w: 0.3, h: 0.3, y: 0.66 },
  ], { segs: 16 }), k.S.glassGold);
  k.pilot(0, 0.86, -3.6);
  // spine fairing behind the canopy
  k.mesh(loft([{ z: -1.9, w: 0.5, h: 0.5, y: 0.6 }, { z: 0.5, w: 0.56, h: 0.5, y: 0.52 }, { z: 3.6, w: 0.3, h: 0.3, y: 0.5 }], { segs: 10 }), body);
  // wings + strakes
  k.wings({ span: 4.2, rootChord: 5.0, tipChord: 1.15, sweep: 3.75, thick: 0.045 }, surf, 0.72, 0.0, -1.7);
  k.wings({ span: 0.75, rootChord: 4.0, tipChord: 0.2, sweep: 3.7, thick: 0.03, roundTip: false }, surf, 0.55, 0.05, -5.3);
  k.wings({ span: 2.35, rootChord: 2.5, tipChord: 0.9, sweep: 1.75, thick: 0.045, dihedral: -0.22 }, surf, 0.6, -0.02, 4.3, { stab: true });
  k.fin({ span: 3.0, rootChord: 3.3, tipChord: 1.1, sweep: 2.5, thick: 0.05 }, surf, 0, 0.62, 3.3);
  k.fin({ span: 0.75, rootChord: 1.3, tipChord: 0.6, sweep: 0.6, thick: 0.05 }, surf, 0.42, -0.62, 4.6, Math.PI + 0.3);
  k.fin({ span: 0.75, rootChord: 1.3, tipChord: 0.6, sweep: 0.6, thick: 0.05 }, surf, -0.42, -0.62, 4.6, Math.PI - 0.3);
  k.nozzle(0, 0, 6.9, 0.52, 1.0);
  // wingtip rails + missiles, underwing pylons
  for (const s of [1, -1]) {
    const rail = k.mesh(k.S.box, k.S.steel, s * 4.98, 0.02, 2.55);
    rail.scale.set(0.09, 0.09, 2.2);
    k.missile(s * 5.1, 0.02, 2.4);
    const py = k.mesh(k.S.box, body, s * 2.9, -0.2, 1.0);
    py.scale.set(0.08, 0.3, 1.4);
    k.missile(s * 2.9, -0.44, 0.9);
  }
  k.gear(0, -0.9, -3.0, 1.15, 0.24, { swing: -1.5 });
  k.gear(1.05, -0.6, 0.9, 1.45, 0.33, { swing: 1.5 });
  k.gear(-1.05, -0.6, 0.9, 1.45, 0.33, { swing: 1.5 });
  k.light(-4.95, 0.05, 1.9, 0xff2a1a, 'steady');
  k.light(4.95, 0.05, 1.9, 0x2aff5a, 'steady');
  k.light(0, 3.65, 5.9, 0xffffff, 'strobe', 1.8);
  return {
    group: k.root, parts: k.parts,
    info: { gearH: 2.05, exhaust: [V3(0, 0, 7.9)], wingtips: [V3(-5.0, 0.05, 2.9), V3(5.0, 0.05, 2.9)], radius: 8, camDist: 21, camHeight: 4.2, pilotEye: V3(0, 1.0, -3.9) },
  };
}

// ------------------------------------------------------------------ SK-27 Zmey (heavy twin)
function buildZmey(scheme) {
  const k = new Kit();
  const enemy = scheme === 'enemy';
  const col = enemy
    ? { base: '#454b52', belly: '#8e959c', camo: ['#2c3036', '#5b626a'], nose: '#d6d6d2', roundel: ['#b1201a', '#e8c53a'] }
    : { base: '#7d93aa', belly: '#c5d0da', camo: ['#48698e', '#aebdcc'], nose: '#e0e2e2', roundel: ['#1d3f73', '#dfe3e6'] };
  const body = paintMat(fuselageTexture({ ...col, noseLen: 0.1, antiGlare: '#1c2024', seed: enemy ? 44 : 9, roundelAt: 0.34 }), { roughness: 0.48, metalness: 0.3 });
  const plain = paintMat(fuselageTexture({ base: col.base, belly: col.belly, camo: col.camo, seed: 12 }), { roughness: 0.48, metalness: 0.3 });
  const surf = paintMat(surfaceTexture({ base: col.base, camo: col.camo, roundel: col.roundel, seed: 8 }), { roughness: 0.48, metalness: 0.3 });
  // forward fuselage with the characteristic drooped nose and humped cockpit
  k.mesh(loft([
    { z: -11.0, w: 0.04, h: 0.04, y: -0.25 }, { z: -10.2, w: 0.5, h: 0.5, y: -0.2 }, { z: -8.8, w: 1.0, h: 1.05, y: -0.05 }, { z: -7.2, w: 1.36, h: 1.5, y: 0.18 },
    { z: -5.2, w: 1.6, h: 1.75, y: 0.36 }, { z: -3.0, w: 1.9, h: 1.5, y: 0.4 }, { z: -0.5, w: 2.3, h: 1.1, y: 0.4 }, { z: 3.0, w: 2.0, h: 0.8, y: 0.36 },
    { z: 7.0, w: 1.1, h: 0.5, y: 0.3 }, { z: 10.6, w: 0.36, h: 0.3, y: 0.28 }, { z: 11.4, w: 0.05, h: 0.05, y: 0.28 },
  ], { segs: 24 }), body);
  // blended centre body
  k.mesh(loft([
    { z: -4.5, w: 1.6, h: 0.3, y: 0.2, e: 3 }, { z: -2.5, w: 4.2, h: 0.5, y: 0.1, e: 3 }, { z: 2.0, w: 4.6, h: 0.56, y: 0.08, e: 3 }, { z: 7.5, w: 4.3, h: 0.4, y: 0.08, e: 3 },
  ], { segs: 16, capEnd: true }), plain);
  // engine nacelles
  for (const s of [1, -1]) {
    k.mesh(loft([
      { z: -3.2, w: 1.2, h: 1.0, y: -0.5, e: 5 }, { z: -2.0, w: 1.3, h: 1.25, y: -0.56, e: 4 }, { z: 1.0, w: 1.36, h: 1.36, y: -0.5, e: 3 },
      { z: 5.0, w: 1.4, h: 1.4, y: -0.4 }, { z: 8.2, w: 1.26, h: 1.26, y: -0.3 },
    ], { segs: 16 }), plain, s * 1.35, 0, 0);
    const lip = k.mesh(loft([{ z: -3.22, w: 1.02, h: 0.82, y: -0.5, e: 5 }, { z: -3.0, w: 1.02, h: 0.82, y: -0.5, e: 5 }], { segs: 12, capStart: true }), k.S.dark, s * 1.35, 0, 0);
    lip.castShadow = false;
    k.nozzle(s * 1.35, -0.3, 8.1, 0.58, 1.1);
  }
  k.mesh(loft([
    { z: -8.3, w: 0.08, h: 0.06, y: 0.72 }, { z: -7.7, w: 0.6, h: 0.5, y: 0.88 }, { z: -6.8, w: 0.86, h: 0.84, y: 1.02 }, { z: -5.7, w: 0.9, h: 0.9, y: 1.1 },
    { z: -4.6, w: 0.78, h: 0.72, y: 1.08 }, { z: -3.4, w: 0.4, h: 0.36, y: 0.98 },
  ], { segs: 16 }), k.S.glass);
  k.pilot(0, 1.2, -6.3);
  k.wings({ span: 5.2, rootChord: 5.6, tipChord: 1.6, sweep: 4.5, thick: 0.045 }, surf, 2.1, 0.1, -2.4);
  k.wings({ span: 1.3, rootChord: 4.6, tipChord: 0.2, sweep: 4.3, thick: 0.03, roundTip: false }, surf, 0.75, 0.22, -6.8);
  k.wings({ span: 2.9, rootChord: 3.0, tipChord: 1.15, sweep: 2.25, thick: 0.045 }, surf, 2.1, -0.05, 6.2, { stab: true });
  k.fin({ span: 3.5, rootChord: 3.6, tipChord: 1.3, sweep: 2.5, thick: 0.045 }, surf, 2.1, 0.2, 4.0);
  k.fin({ span: 3.5, rootChord: 3.6, tipChord: 1.3, sweep: 2.5, thick: 0.045 }, surf, -2.1, 0.2, 4.0);
  for (const s of [1, -1]) {
    const rail = k.mesh(k.S.box, k.S.steel, s * 7.4, 0.12, 3.5);
    rail.scale.set(0.1, 0.1, 2.6);
    k.missile(s * 7.52, 0.12, 3.3);
    for (const [x, z] of [[4.2, 1.4], [5.7, 2.6]]) {
      const py = k.mesh(k.S.box, plain, s * x, -0.12, z);
      py.scale.set(0.08, 0.3, 1.4);
      k.missile(s * x, -0.36, z - 0.1);
    }
  }
  k.gear(0, -0.4, -6.4, 1.9, 0.32, { swing: -1.5 });
  k.gear(2.1, -0.6, 0.6, 1.7, 0.45, { swing: -1.5 });
  k.gear(-2.1, -0.6, 0.6, 1.7, 0.45, { swing: -1.5 });
  k.light(-7.4, 0.15, 2.9, 0xff2a1a, 'steady');
  k.light(7.4, 0.15, 2.9, 0x2aff5a, 'steady');
  k.light(0, 0.4, 11.4, 0xffffff, 'strobe', 1.8);
  return {
    group: k.root, parts: k.parts,
    info: { gearH: 2.3, exhaust: [V3(-1.35, -0.3, 9.3), V3(1.35, -0.3, 9.3)], wingtips: [V3(-7.4, 0.15, 4.4), V3(7.4, 0.15, 4.4)], radius: 11, camDist: 30, camHeight: 6, pilotEye: V3(0, 1.4, -6.6) },
  };
}

// ------------------------------------------------------------------ A-9 Boar (attacker)
function buildBoar(scheme) {
  const k = new Kit();
  const col = { base: '#59645b', belly: '#8b948d', camo: ['#3c4840', '#6e7667'], nose: '#2c322d', roundel: ['#1d3f73', '#dfe3e6'] };
  const body = paintMat(fuselageTexture({ ...col, noseLen: 0.05, seed: 31, roundelAt: 0.5 }), { roughness: 0.62, metalness: 0.2 });
  const surf = paintMat(surfaceTexture({ base: col.base, camo: col.camo, roundel: col.roundel, seed: 14 }), { roughness: 0.62, metalness: 0.2 });
  k.mesh(loft([
    { z: -8.2, w: 0.2, h: 0.24, y: -0.1 }, { z: -7.6, w: 0.76, h: 0.84, y: -0.05 }, { z: -6.2, w: 1.2, h: 1.36, y: 0.02, e: 2.8 }, { z: -4.2, w: 1.36, h: 1.66, y: 0.08, e: 2.8 },
    { z: -1.0, w: 1.4, h: 1.66, y: 0.08, e: 2.8 }, { z: 2.5, w: 1.24, h: 1.4, y: 0.1 }, { z: 5.5, w: 0.86, h: 1.0, y: 0.2 }, { z: 7.9, w: 0.4, h: 0.5, y: 0.3 }, { z: 8.3, w: 0.05, h: 0.08, y: 0.32 },
  ], { segs: 20 }), body);
  // nose probe fairing
  const gun = k.mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.6, 10).rotateX(Math.PI / 2), k.S.dark, 0.08, -0.38, -8.3);
  gun.castShadow = false;
  k.mesh(loft([
    { z: -6.6, w: 0.08, h: 0.06, y: 0.6 }, { z: -6.1, w: 0.6, h: 0.56, y: 0.78 }, { z: -5.2, w: 0.84, h: 0.9, y: 0.92 }, { z: -4.2, w: 0.82, h: 0.84, y: 0.92 }, { z: -3.2, w: 0.5, h: 0.44, y: 0.84 },
  ], { segs: 14 }), k.S.glass);
  k.pilot(0, 1.0, -5.0);
  // straight wing: flat inner panel, cranked outer panel
  k.wings({ span: 2.6, rootChord: 3.3, tipChord: 3.0, sweep: 0.15, thick: 0.15, roundTip: false }, surf, 0.55, -0.42, -1.9);
  for (const s of [1, -1]) {
    const o = k.mesh(wing({ span: 5.6, rootChord: 3.0, tipChord: 1.9, sweep: 0.45, dihedral: 0.72, thick: 0.14, tipThick: 0.12, side: s }), surf, s * 3.15, -0.42, -1.75);
    o.castShadow = true;
    // main gear pods
    k.mesh(loft([
      { z: -3.0, w: 0.1, h: 0.1 }, { z: -2.3, w: 0.6, h: 0.6 }, { z: -1.0, w: 0.74, h: 0.74 }, { z: 0.8, w: 0.66, h: 0.6 }, { z: 1.6, w: 0.1, h: 0.1 },
    ], { segs: 10 }), body, s * 2.95, -0.72, 0.0);
    // high-mounted turbofans
    k.mesh(loft([
      { z: -1.9, w: 1.42, h: 1.42 }, { z: -1.4, w: 1.56, h: 1.56 }, { z: 0.6, w: 1.5, h: 1.5 }, { z: 1.8, w: 1.1, h: 1.1 },
    ], { segs: 18 }), body, s * 1.62, 1.26, 3.9);
    const fan = k.mesh(new THREE.CircleGeometry(0.66, 18).rotateY(Math.PI), k.S.fan, s * 1.62, 1.26, 2.06);
    fan.castShadow = false;
    const hub = k.mesh(new THREE.ConeGeometry(0.18, 0.4, 10).rotateX(-Math.PI / 2), k.S.steel, s * 1.62, 1.26, 1.95);
    hub.castShadow = false;
    const py = k.mesh(k.S.box, body, s * 0.95, 0.9, 3.8);
    py.scale.set(1.0, 0.3, 1.9);
    py.rotation.z = s * 0.35;
    k.nozzle(s * 1.62, 1.26, 5.5, 0.42, 0.5, { ab: false });
    // twin fins at the tailplane tips
    k.fin({ span: 2.7, rootChord: 2.3, tipChord: 1.5, sweep: 0.5, thick: 0.08 }, surf, s * 2.85, -0.45, 6.2);
    // stores
    for (const [x, z] of [[1.9, -0.6], [4.4, -0.3], [5.9, -0.1]]) {
      const pylon = k.mesh(k.S.box, body, s * x, -0.62 + (x > 3 ? (x - 3.15) * 0.128 : 0), z);
      pylon.scale.set(0.08, 0.34, 1.2);
      if (x > 4) k.missile(s * x, -0.86 + (x - 3.15) * 0.128, z - 0.1);
    }
  }
  k.wings({ span: 2.85, rootChord: 2.1, tipChord: 2.0, sweep: 0.05, thick: 0.1, roundTip: false }, surf, 0.2, 0.32, 6.2, { stab: true });
  k.gear(0.2, -0.7, -5.6, 1.3, 0.3, { swing: -1.5 });
  k.gear(2.95, -0.9, -0.6, 1.1, 0.42, { swing: -1.4 });
  k.gear(-2.95, -0.9, -0.6, 1.1, 0.42, { swing: -1.4 });
  k.light(-8.7, 0.3, -0.6, 0xff2a1a, 'steady');
  k.light(8.7, 0.3, -0.6, 0x2aff5a, 'steady');
  k.light(0, 0.9, 8.3, 0xffffff, 'strobe', 1.8);
  return {
    group: k.root, parts: k.parts,
    info: { gearH: 2.0, exhaust: [V3(-1.62, 1.26, 6.2), V3(1.62, 1.26, 6.2)], wingtips: [V3(-8.7, 0.3, 0.2), V3(8.7, 0.3, 0.2)], radius: 9.5, camDist: 25, camHeight: 5, pilotEye: V3(0, 1.2, -5.3) },
  };
}

// ------------------------------------------------------------------ Stallion Mk IV (warbird)
function buildStallion(scheme) {
  const k = new Kit();
  const enemy = scheme === 'enemy';
  const body = paintMat(fuselageTexture({
    base: enemy ? '#6d7166' : '#c4c8cc', nose: enemy ? '#d4b21f' : '#b3261e', noseLen: 0.1, antiGlare: '#33372b', invasion: !enemy, band: enemy ? '#d4b21f' : null,
    roundel: enemy ? ['#111', '#e8e8e8'] : ['#1d3f73', '#dfe3e6'], roundelAt: 0.52, seed: 61, lineAlpha: 0.3, rings: 12,
    camo: enemy ? ['#4f5548', '#585a4c'] : null, belly: enemy ? '#9fb0bd' : null,
  }), enemy ? { roughness: 0.6, metalness: 0.2 } : { roughness: 0.24, metalness: 0.92, env: 1.2 });
  const surf = paintMat(surfaceTexture({
    base: enemy ? '#6d7166' : '#c4c8cc', camo: enemy ? ['#4f5548'] : null, bands: !enemy, tip: enemy ? '#d4b21f' : '#b3261e',
    roundel: enemy ? ['#111', '#e8e8e8'] : ['#1d3f73', '#dfe3e6'], seed: 62, lineAlpha: 0.3,
  }), enemy ? { roughness: 0.6, metalness: 0.2 } : { roughness: 0.26, metalness: 0.9, env: 1.2 });
  k.mesh(loft([
    { z: -4.1, w: 0.72, h: 0.78, y: 0.02 }, { z: -3.4, w: 0.9, h: 1.08, y: -0.02, e: 2.6 }, { z: -1.8, w: 0.98, h: 1.36, y: -0.04, e: 2.6 }, { z: 0.0, w: 0.96, h: 1.4, y: -0.02, e: 2.5 },
    { z: 1.6, w: 0.8, h: 1.2, y: 0.04 }, { z: 3.2, w: 0.5, h: 0.84, y: 0.14 }, { z: 4.6, w: 0.22, h: 0.5, y: 0.24 }, { z: 5.3, w: 0.04, h: 0.1, y: 0.3 },
  ], { segs: 20 }), body);
  // belly radiator scoop
  k.mesh(loft([
    { z: -0.4, w: 0.5, h: 0.2, y: -0.72, e: 3 }, { z: 0.2, w: 0.62, h: 0.5, y: -0.82, e: 3 }, { z: 1.6, w: 0.56, h: 0.46, y: -0.74, e: 3 }, { z: 2.8, w: 0.3, h: 0.16, y: -0.5 },
  ], { segs: 12 }), body);
  k.mesh(loft([
    { z: -1.75, w: 0.1, h: 0.06, y: 0.6 }, { z: -1.3, w: 0.56, h: 0.5, y: 0.74 }, { z: -0.5, w: 0.7, h: 0.72, y: 0.82 }, { z: 0.4, w: 0.66, h: 0.66, y: 0.8 }, { z: 1.4, w: 0.3, h: 0.24, y: 0.68 },
  ], { segs: 14 }), k.S.glass);
  k.pilot(0, 0.85, -0.4);
  k.wings({ span: 5.2, rootChord: 2.7, tipChord: 1.3, sweep: 0.42, dihedral: 0.5, thick: 0.14, tipThick: 0.11, camber: 0.02 }, surf, 0.36, -0.5, -2.0);
  k.wings({ span: 2.0, rootChord: 1.5, tipChord: 0.8, sweep: 0.42, thick: 0.1 }, surf, 0.12, 0.3, 3.7, { stab: true });
  k.fin({ span: 1.7, rootChord: 1.75, tipChord: 0.8, sweep: 0.75, thick: 0.1 }, surf, 0, 0.4, 3.5);
  // exhaust stacks
  for (const s of [1, -1]) {
    const st = k.mesh(k.S.box, k.S.dark, s * 0.47, 0.18, -2.9);
    st.scale.set(0.06, 0.1, 1.3);
  }
  const spinner = new THREE.MeshStandardMaterial({ color: enemy ? 0xd4b21f : 0xb3261e, roughness: 0.3, metalness: 0.5 });
  k.prop(0, 0.02, -4.1, 1.7, 4, 0.85, 0.36, spinner);
  k.gear(1.85, -0.36, -1.1, 1.5, 0.36, { swing: 0, retract: true }).userData.roll = -1.45;
  k.gear(-1.85, -0.36, -1.1, 1.5, 0.36, { swing: 0, retract: true }).userData.roll = 1.45;
  k.gear(0, -0.1, 4.5, 0.55, 0.13, { retract: false });
  k.light(-5.5, 0.05, -1.2, 0xff2a1a, 'steady');
  k.light(5.5, 0.05, -1.2, 0x2aff5a, 'steady');
  k.light(0, 0.4, 5.3, 0xffffff, 'steady', 0.8);
  return {
    group: k.root, parts: k.parts,
    info: { gearH: 1.86, groundPitch: 0.2, exhaust: [], wingtips: [V3(-5.55, 0.02, -0.9), V3(5.55, 0.02, -0.9)], radius: 6, camDist: 15, camHeight: 3.2, pilotEye: V3(0, 1.0, -0.6) },
  };
}

// ------------------------------------------------------------------ Skylark 172 (light aircraft)
function buildSkylark(scheme, variant = 0) {
  const k = new Kit();
  const accents = [['#1f5fae', '#d9a514'], ['#a8261c', '#1c1c1c'], ['#1e7a52', '#e3e3e3']][variant % 3];
  const body = paintMat(fuselageTexture({
    base: '#eef0f1', stripe: accents[0], stripeW: 0.035, stripeFrom: 0.12, tailColor: accents[0], seed: 81, lineAlpha: 0.14, rings: 8,
    cockpitGlass: { from: 0.2, to: 0.31, side: 0.1, drop: 0.02, rake: 0.03 }, sideGlass: { from: 0.31, to: 0.52, v: 0.085, h: 0.09 },
  }), { roughness: 0.3, metalness: 0.1 });
  const surf = paintMat(surfaceTexture({ base: '#eef0f1', tip: accents[0], seed: 82, lineAlpha: 0.16 }), { roughness: 0.32, metalness: 0.1 });
  k.mesh(loft([
    { z: -3.3, w: 0.66, h: 0.7, y: -0.05, e: 3 }, { z: -2.5, w: 1.02, h: 1.0, y: -0.06, e: 3.2 }, { z: -1.6, w: 1.14, h: 1.3, y: 0.08, e: 3.4 }, { z: 0.2, w: 1.12, h: 1.34, y: 0.1, e: 3.4 },
    { z: 1.2, w: 0.9, h: 1.0, y: 0.16, e: 3 }, { z: 2.8, w: 0.44, h: 0.56, y: 0.26 }, { z: 4.4, w: 0.16, h: 0.3, y: 0.34 }, { z: 4.8, w: 0.03, h: 0.06, y: 0.36 },
  ], { segs: 20 }), body);
  // high wing, one piece
  k.wings({ span: 5.5, rootChord: 1.65, tipChord: 1.15, sweep: 0.12, dihedral: 0.16, thick: 0.13, camber: 0.03 }, surf, 0, 0.78, -1.75);
  for (const s of [1, -1]) {
    // wing strut
    const a = V3(s * 0.5, -0.42, -0.9), b = V3(s * 2.4, 0.84, -0.95);
    const st = k.mesh(k.S.strutGeo, k.S.white, a.x, a.y, a.z);
    st.scale.set(0.05, a.distanceTo(b), 0.09);
    st.quaternion.setFromUnitVectors(V3(0, -1, 0), b.clone().sub(a).normalize());
    // main gear leg (spring steel) + wheel fairing
    const leg = k.mesh(k.S.strutGeo, k.S.white, s * 0.45, -0.5, -0.35);
    const foot = V3(s * 1.25, -1.18, -0.3);
    leg.scale.set(0.05, V3(s * 0.45, -0.5, -0.35).distanceTo(foot), 0.14);
    leg.quaternion.setFromUnitVectors(V3(0, -1, 0), foot.clone().sub(V3(s * 0.45, -0.5, -0.35)).normalize());
    k.gear(s * 1.25, -0.86, -0.3, 0.6, 0.2, { retract: false, fairing: body, wheelW: 0.16 });
  }
  k.gear(0, -0.5, -2.75, 0.96, 0.18, { retract: false, fairing: body, wheelW: 0.14 });
  k.wings({ span: 1.75, rootChord: 1.25, tipChord: 0.8, sweep: 0.3, thick: 0.09 }, surf, 0.06, 0.36, 3.5, { stab: true });
  k.fin({ span: 1.65, rootChord: 1.6, tipChord: 0.7, sweep: 1.0, thick: 0.09 }, surf, 0, 0.4, 3.1);
  const spinner = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.25, metalness: 0.6 });
  k.prop(0, -0.05, -3.3, 0.95, 2, 0.42, 0.18, spinner);
  k.light(-5.55, 0.95, -1.1, 0xff2a1a, 'steady', 0.9);
  k.light(5.55, 0.95, -1.1, 0x2aff5a, 'steady', 0.9);
  k.light(0, 2.05, 4.3, 0xff3020, 'beacon', 1.3);
  return {
    group: k.root, parts: k.parts,
    info: { gearH: 1.46, exhaust: [], wingtips: [V3(-5.55, 0.95, -0.7), V3(5.55, 0.95, -0.7)], radius: 5.5, camDist: 13, camHeight: 3, pilotEye: V3(-0.25, 0.55, -1.2) },
  };
}

// ------------------------------------------------------------------ Meridian 320 (airliner)
function buildMeridian(scheme, variant = 0) {
  const k = new Kit();
  const tail = ['#0d4f8b', '#b3261e', '#e09a12', '#1c6b57'][variant % 4];
  const body = paintMat(fuselageTexture({
    base: '#f1f2f3', belly: '#b9bec5', tailColor: tail, seed: 91, lineAlpha: 0.12, rings: 22,
    windows: { from: 0.115, to: 0.8, count: 44 }, cockpitGlass: { from: 0.028, to: 0.05, side: 0.12, drop: 0.03, rake: 0.004 },
    stripe: variant % 2 ? tail : null, stripeW: 0.012, stripeFrom: 0.06, stripeTo: 0.82,
  }), { roughness: 0.28, metalness: 0.15, env: 1.1 });
  const surf = paintMat(surfaceTexture({ base: '#c9cdd2', leading: '#9fa4aa', seed: 92, lineAlpha: 0.2 }), { roughness: 0.3, metalness: 0.45 });
  const tailSurf = paintMat(surfaceTexture({ base: tail, seed: 93, lineAlpha: 0.2 }), { roughness: 0.3, metalness: 0.15 });
  const white = paintMat(surfaceTexture({ base: '#eceeef', leading: '#a9aeb4', seed: 94, lineAlpha: 0.16 }), { roughness: 0.3, metalness: 0.15 });
  k.mesh(loft([
    { z: -18.8, w: 0.16, h: 0.16, y: -0.55 }, { z: -18.3, w: 1.1, h: 1.1, y: -0.48 }, { z: -17.2, w: 2.3, h: 2.35, y: -0.3 }, { z: -15.6, w: 3.4, h: 3.5, y: -0.1 },
    { z: -13.4, w: 3.95, h: 3.95, y: 0 }, { z: 8.5, w: 3.95, h: 3.95, y: 0 }, { z: 12.5, w: 3.3, h: 3.4, y: 0.34 }, { z: 15.8, w: 2.0, h: 2.3, y: 0.86 },
    { z: 18.0, w: 0.8, h: 1.1, y: 1.3 }, { z: 18.8, w: 0.1, h: 0.2, y: 1.46 },
  ], { segs: 28 }), body);
  // wing-to-body fairing
  k.mesh(loft([
    { z: -7.5, w: 0.5, h: 0.2, y: -1.6 }, { z: -5.5, w: 4.3, h: 1.5, y: -1.45, e: 3 }, { z: 2.5, w: 4.5, h: 1.6, y: -1.45, e: 3 }, { z: 6.0, w: 0.5, h: 0.2, y: -1.5 },
  ], { segs: 14 }), white);
  k.wings({ span: 15.4, rootChord: 7.0, tipChord: 1.6, sweep: 8.2, dihedral: 1.65, thick: 0.13, tipThick: 0.1, camber: 0.02, roundTip: false }, surf, 1.5, -1.25, -5.0);
  for (const s of [1, -1]) {
    // winglet
    const wl = k.mesh(wing({ span: 2.3, rootChord: 1.6, tipChord: 0.6, sweep: 1.3, thick: 0.08, side: 1, camber: 0 }), tailSurf, s * 16.9, 0.4, 3.2);
    wl.rotation.z = Math.PI / 2 - s * 0.14;
    // engine
    k.mesh(loft([
      { z: -2.3, w: 2.0, h: 2.0 }, { z: -1.9, w: 2.26, h: 2.26 }, { z: -0.3, w: 2.3, h: 2.3 }, { z: 1.5, w: 1.8, h: 1.8 }, { z: 2.3, w: 1.2, h: 1.2 },
    ], { segs: 20 }), white, s * 5.75, -2.25, -5.0);
    const fan = k.mesh(new THREE.CircleGeometry(0.94, 20).rotateY(Math.PI), k.S.fan, s * 5.75, -2.25, -7.2);
    fan.castShadow = false;
    const hub = k.mesh(new THREE.ConeGeometry(0.3, 0.6, 12).rotateX(-Math.PI / 2), k.S.steel, s * 5.75, -2.25, -7.3);
    hub.castShadow = false;
    k.mesh(new THREE.ConeGeometry(0.5, 1.5, 12).rotateX(Math.PI / 2), k.S.nozzle, s * 5.75, -2.25, -2.3);
    const py = k.mesh(k.S.box, white, s * 5.75, -1.3, -4.2);
    py.scale.set(0.3, 0.9, 3.6);
    // flap track fairings
    for (const x of [4.0, 8.0, 11.5]) {
      const f = k.mesh(loft([{ z: -1.2, w: 0.1, h: 0.1 }, { z: 0, w: 0.4, h: 0.5 }, { z: 1.8, w: 0.06, h: 0.1, y: 0.1 }], { segs: 8 }), surf, s * x, -1.45 + (x - 1.5) * 0.107, -5.0 + (x - 1.5) * 0.532 + 4.6 - (x - 1.5) * 0.25);
      f.castShadow = false;
    }
    k.parts.burners.push({ contrailOnly: true });
  }
  k.wings({ span: 6.2, rootChord: 4.2, tipChord: 1.4, sweep: 3.7, dihedral: 0.55, thick: 0.09, roundTip: false }, white, 0.8, 1.0, 14.0, { stab: true });
  k.fin({ span: 6.2, rootChord: 6.0, tipChord: 2.0, sweep: 4.9, thick: 0.09 }, tailSurf, 0, 1.6, 11.6);
  k.gear(0, -1.6, -14.4, 2.4, 0.4, { twin: true, swing: -1.5 });
  k.gear(3.7, -1.9, 1.0, 2.1, 0.58, { twin: true, swing: 0 }).userData.roll = -1.45;
  k.gear(-3.7, -1.9, 1.0, 2.1, 0.58, { twin: true, swing: 0 }).userData.roll = 1.45;
  k.light(-17.0, 0.5, 3.6, 0xff2a1a, 'steady', 2);
  k.light(17.0, 0.5, 3.6, 0x2aff5a, 'steady', 2);
  k.light(-17.0, 0.5, 4.0, 0xffffff, 'strobe', 4);
  k.light(17.0, 0.5, 4.0, 0xffffff, 'strobe', 4);
  k.light(0, 2.1, 0, 0xff3020, 'beacon', 2.6);
  k.light(0, -2.1, 0, 0xff3020, 'beacon', 2.6);
  return {
    group: k.root, parts: k.parts,
    info: { gearH: 4.0, exhaust: [V3(-5.75, -2.25, -1.5), V3(5.75, -2.25, -1.5)], wingtips: [V3(-16.9, 0.45, 4.2), V3(16.9, 0.45, 4.2)], radius: 20, camDist: 62, camHeight: 13, pilotEye: V3(-0.5, 0.6, -16.6) },
  };
}

const BUILDERS = { kestrel: buildKestrel, zmey: buildZmey, boar: buildBoar, stallion: buildStallion, skylark: buildSkylark, meridian: buildMeridian };

export function buildAircraft(id, scheme = 'player', variant = 0) {
  const model = BUILDERS[id](scheme, variant);
  model.id = id;
  model.group.traverse((o) => { if (o.isSprite) o.castShadow = false; });
  return model;
}

// Drive the animated parts of a model. state: { gear 0..1 (1 = down), throttle, ab, rpm, pitch, roll, time, speed }
export function animateModel(model, state, dt) {
  const P = model.parts;
  for (const g of P.gear) {
    if (!g.retract) continue;
    const up = 1 - state.gear;
    if (g.group.userData.roll !== undefined) g.group.rotation.z = up * g.group.userData.roll;
    else g.group.rotation.x = up * g.swing;
    g.group.visible = up < 0.97;
  }
  for (const s of P.stabs) s.mesh.rotation.x = -state.pitch * 0.28 + s.side * state.roll * 0.12;
  for (const b of P.burners) {
    if (b.contrailOnly) continue;
    const dry = state.throttle;
    const ab = b.ab ? state.ab : 0;
    const len = b.r * (1.5 + dry * 2.0 + ab * 11);
    b.mesh.scale.set(b.r, b.r, len);
    b.mesh.material.uniforms.uPower.value = b.ab ? 0.05 + dry * 0.12 + ab * 0.95 : dry * 0.08;
    b.mesh.material.uniforms.uTime.value = state.time;
    b.sprite.material.opacity = b.ab ? dry * 0.06 + ab * 0.75 : dry * 0.05;
    b.sprite.scale.setScalar(b.r * (3 + ab * 6));
  }
  for (const m of P.engineGlow) {
    const v = 0.008 + state.throttle * 0.05 + state.ab * 2.5;
    m.color.setRGB(v * 1.0, v * 0.42, v * 0.12);
  }
  for (const p of P.props) {
    const rpm = state.rpm; // 0..1
    p.angle += dt * (6 + rpm * 55);
    p.bladeGroup.rotation.z = p.angle;
    const blur = THREE.MathUtils.smoothstep(rpm, 0.12, 0.45);
    p.disc.material.opacity = blur * 0.85;
    p.disc.visible = blur > 0.01;
    p.bladeGroup.visible = blur < 0.9;
  }
  for (const l of P.lights) {
    let v = 1;
    if (l.type === 'strobe') v = (state.time + l.phase) % 1.4 < 0.07 ? 3 : 0;
    else if (l.type === 'beacon') v = Math.pow(Math.max(0, Math.sin((state.time + l.phase) * 4.2)), 6) * 2;
    const night = 0.35 + state.night * 1.0;
    l.sprite.material.opacity = Math.min(1, v * night);
    l.sprite.scale.setScalar(l.size * (0.7 + state.night * 0.5) * (l.type === 'steady' ? 1 : 1.5));
  }
}
