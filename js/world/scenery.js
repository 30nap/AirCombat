// Man-made scenery: airport buildings and lights, city blocks, parked aircraft.
import * as THREE from 'three';
import { atmo, injectAtmo } from './atmosphere.js';
import { airports, cities, heightAt, airportWorld, registerBuilding, clearBuildings, CITY_BLOCK, CITY_ROAD } from './worldgen.js';
import { mulberry32 } from '../noise.js';
import { buildAircraft, animateModel } from '../aircraft/models.js';

// Procedural facade: window grid computed in the shader from the scaled box position.
function facadeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    injectAtmo(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBP; varying vec3 vBN; varying float vBSeed;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 bsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vBSeed = fract(instanceMatrix[3].x * 0.0137 + instanceMatrix[3].z * 0.0271);
        #else
          vec3 bsc = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
          vBSeed = fract(modelMatrix[3].x * 0.0137 + modelMatrix[3].z * 0.0271);
        #endif
        vBP = position * bsc; vBN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBP; varying vec3 vBN; varying float vBSeed;
        uniform float uStars;
        float bHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float bWall = step(abs(vBN.y), 0.5);
        float bSide = step(0.5, abs(vBN.x));
        vec2 wuv = mix(vec2(vBP.x, vBP.y), vec2(vBP.z, vBP.y), bSide);
        vec2 wc = wuv / vec2(3.1, 3.4);
        vec2 wf = fract(wc);
        float bWin = step(0.16, wf.x) * step(wf.x, 0.84) * step(0.22, wf.y) * step(wf.y, 0.78);
        float bFade = clamp(1.0 - max(fwidth(wc.x), fwidth(wc.y)) * 1.3, 0.0, 1.0);
        bWin = mix(0.42, bWin, bFade) * bWall * step(1.5, vBP.y);
        float bH = bHash(floor(wc) + vBSeed * 91.0 + bSide * 13.0);
        float bLitCell = step(0.74, bH);
        vec3 bGlass = mix(vec3(0.02, 0.035, 0.055), vec3(0.07, 0.12, 0.17), bH);
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.9 + 0.2 * bHash(floor(wuv.yy / 3.4))), bGlass, bWin);
        diffuseColor.rgb *= mix(1.0, 0.75 + 0.5 * bHash(floor(vBP.xz / 6.0) + vBSeed), 1.0 - bWall);
        float bLit = mix(0.26, bLitCell, bFade) * bWin * uStars;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.88, 0.12, bWin);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(0.0, 0.85, bWin);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += mix(vec3(1.0, 0.72, 0.36), vec3(0.75, 0.85, 1.0), step(0.93, bH)) * bLit * (0.5 + 1.4 * fract(bH * 17.0));`);
  };
  mat.customProgramCacheKey = () => 'facade-v1';
  return mat;
}

function lightPoints(list) {
  // list: [x, y, z, r, g, b, size]
  const n = list.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    pos.set(list[i].slice(0, 3), i * 3);
    col.set(list[i].slice(3, 7), i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aCol', new THREE.BufferAttribute(col, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...atmo, uScale: { value: 600 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: /* glsl */ `
      attribute vec4 aCol; varying vec3 vCol; varying float vA;
      uniform float uScale; uniform float uStars;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        float px = aCol.a * uScale / d;
        float night = 0.25 + 0.75 * uStars;
        gl_PointSize = clamp(px, 2.2, 26.0);
        // lights smaller than a pixel keep their energy instead of vanishing
        vA = night * clamp(px / 2.2, 0.12, 1.0) * exp(-d / 16000.0);
        vCol = aCol.rgb;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-r * r * 5.0) * step(r, 1.0);
        gl_FragColor = vec4(vCol * a * vA * 4.0, 1.0);
      }`,
  });
  const p = new THREE.Points(geo, mat);
  p.renderOrder = 12;
  return p;
}

function buildAirport(a, scene, facade, rnd, index) {
  const g = new THREE.Group();
  g.position.set(a.x, a.alt, a.z);
  g.rotation.y = -a.heading;
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9c9a, roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x6f7780, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide });
  const hangarMat = new THREE.MeshStandardMaterial({ color: 0xb9bdc0, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x15303a, roughness: 0.05, metalness: 0.9, emissive: 0x2a5560, emissiveIntensity: 0.0 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = false; m.receiveShadow = true; g.add(m); return m; };
  const reg = (u, v, hw, hd, h) => {
    const w = airportWorld(a, u, v);
    const r = Math.max(hw, hd) * 0.85;
    registerBuilding({ x: w.x, z: w.z, hw: r, hd: r, top: a.alt + h });
  };

  // control tower
  const tu = -600, tv = 505;
  add(new THREE.CylinderGeometry(3.4, 4.6, 34, 12), concrete, tu, 17, tv);
  add(new THREE.CylinderGeometry(7.6, 5.4, 2.4, 12), concrete, tu, 35, tv);
  const cab = add(new THREE.CylinderGeometry(8.2, 7.0, 5.2, 12), glass, tu, 38.8, tv);
  add(new THREE.CylinderGeometry(8.8, 8.8, 0.8, 12), dark, tu, 41.8, tv);
  add(new THREE.CylinderGeometry(0.15, 0.15, 9, 5), dark, tu, 46.5, tv);
  reg(tu, tv, 8, 8, 46);

  // terminal with a curved roof
  const term = add(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), facade, 0, -0.5, 520);
  term.scale.set(260, 15, 44);
  const roof = add(new THREE.CylinderGeometry(26, 26, 264, 20, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), roofMat, 0, 14.5, 520);
  roof.scale.set(1, 0.32, 1);
  reg(0, 520, 130, 24, 22);
  // jet bridges
  for (const u of [-80, 0, 80]) { const jb = add(new THREE.BoxGeometry(4, 3.4, 30), concrete, u, 5.2, 484); jb.castShadow = false; }

  // hangars
  for (let i = 0; i < 4; i++) {
    const hu = 250 + i * 62, hv = 505;
    const sh = add(new THREE.CylinderGeometry(24, 24, 52, 18, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), hangarMat, hu, 0, hv);
    sh.scale.set(1, 0.62, 1);
    const back = add(new THREE.CircleGeometry(24, 18, 0, Math.PI), hangarMat, hu, 0, hv + 26);
    back.scale.set(1, 0.62, 1);
    const door = add(new THREE.BoxGeometry(34, 10.5, 0.6), dark, hu, 5.2, hv - 26);
    door.visible = i % 2 === 0;
    reg(hu, hv, 24, 26, 16);
  }
  // fuel farm
  for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(7, 7, 9, 16), new THREE.MeshStandardMaterial({ color: 0xe6e6e2, roughness: 0.4, metalness: 0.3 }), -380 - i * 20, 4.5, 540);

  // lights
  const L = [];
  const W = [1.0, 0.92, 0.75], Gc = [0.2, 1.0, 0.3], Rc = [1.0, 0.12, 0.08], Bc = [0.15, 0.3, 1.0], Am = [1.0, 0.6, 0.15];
  for (let u = -1250; u <= 1250; u += 60) for (const v of [-29.5, 29.5]) L.push([u, 0.6, v, ...W, 1.6]);
  for (let v = -24; v <= 24; v += 4) { L.push([-1252, 0.6, v, ...Gc, 1.8]); L.push([1252, 0.6, v, ...Rc, 1.8]); L.push([1254, 0.6, v, ...Gc, 0.01]); }
  for (const dir of [-1, 1]) for (let k = 1; k <= 14; k++) { // approach lighting
    const u = dir * (1250 + k * 30);
    for (const v of k % 5 === 0 ? [-12, -6, 0, 6, 12] : [0]) L.push([u, 1.2, v, ...W, 2.2]);
  }
  for (const dir of [-1, 1]) for (let k = 0; k < 4; k++) L.push([dir * 900, 0.8, -(40 + k * 4) * dir, ...(k < 2 ? Rc : W), 2.4]); // PAPI
  for (let u = -1240; u <= 1240; u += 50) L.push([u, 0.4, 202, ...Bc, 1.0], [u, 0.4, 178, ...Bc, 1.0]);
  for (let u = -460; u <= 460; u += 46) L.push([u, 14, 462, ...Am, 3.0]); // apron floodlights
  L.push([tu, 51.5, tv, ...Rc, 3.5]);
  g.add(lightPoints(L));

  scene.add(g);

  // parked aircraft on the apron
  const parked = [];
  const spots = [
    ['meridian', -80, 438, Math.PI, index],
    ['meridian', 80, 438, Math.PI, index + 1],
    ['skylark', 250, 420, Math.PI * 0.85, index],
    ['skylark', 290, 425, Math.PI * 1.1, index + 1],
    ['skylark', 350, 418, Math.PI, index + 2],
  ];
  if (index % 2 === 0) spots.push(['stallion', 410, 420, Math.PI * 0.9, 0]);
  for (const [id, u, v, rot, variant] of spots) {
    if (id === 'meridian' && index > 2 && variant > index) continue;
    const m = buildAircraft(id, 'player', variant);
    animateModel(m, { gear: 1, throttle: 0, ab: 0, rpm: 0, pitch: 0, roll: 0, time: 0, night: 0 }, 0);
    m.group.position.set(u, m.info.gearH, v);
    m.group.rotation.y = rot + Math.PI / 2;
    if (m.info.groundPitch) m.group.rotation.x = 0; // parked level is fine at a distance
    g.add(m.group);
    parked.push(m);
    reg(u, v, m.info.radius * 0.6, m.info.radius * 0.6, m.info.gearH + 3);
  }
  return { group: g, glass: glass, parked };
}

function buildCity(c, scene, facade, rnd) {
  const boxes = [];
  const R = c.radius;
  const i0 = Math.floor((c.x - R) / CITY_BLOCK), i1 = Math.ceil((c.x + R) / CITY_BLOCK);
  const j0 = Math.floor((c.z - R) / CITY_BLOCK), j1 = Math.ceil((c.z + R) / CITY_BLOCK);
  const lot = CITY_BLOCK - CITY_ROAD - 10;
  const palette = [0xb9b2a4, 0x9da3a8, 0xc8c2b6, 0x8d8478, 0xa39a8c, 0x7b848d, 0xd5d2cb, 0x93705c];
  for (let j = j0; j < j1; j++) {
    for (let i = i0; i < i1; i++) {
      const cx = (i + 0.5) * CITY_BLOCK, cz = (j + 0.5) * CITY_BLOCK;
      const d = Math.hypot(cx - c.x, cz - c.z) / R;
      if (d > 0.93) continue;
      const core = Math.max(0, 1 - d / 0.42);
      const r = rnd();
      let n, hMin, hMax;
      if (core > 0 && r < 0.35 + core * 0.5) { n = 1; hMin = 45 + core * 60; hMax = 90 + core * 170; }
      else if (d < 0.6) { n = 2; hMin = 14; hMax = 38 + core * 40; }
      else { n = 3; hMin = 5; hMax = 11; }
      if (r > 0.93) continue; // open plot / car park
      const cell = lot / n;
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n; b++) {
          if (n === 3 && rnd() < 0.25) continue;
          const w = cell * (0.62 + rnd() * 0.3), dp = cell * (0.62 + rnd() * 0.3);
          const x = cx - lot / 2 + cell * (a + 0.5) + (rnd() - 0.5) * cell * 0.1;
          const z = cz - lot / 2 + cell * (b + 0.5) + (rnd() - 0.5) * cell * 0.1;
          const h = hMin + Math.pow(rnd(), 1.6) * (hMax - hMin);
          const gy = heightAt(x, z);
          if (gy < 3) continue;
          boxes.push({ x, z, y: gy - 2, w, d: dp, h: h + 2, color: palette[Math.floor(rnd() * palette.length)] });
          if (n === 1 && h > 90 && rnd() < 0.7) boxes.push({ x, z, y: gy + h, w: w * 0.55, d: dp * 0.55, h: 8 + rnd() * 26, color: 0x8a8f95 });
          registerBuilding({ x, z, hw: w / 2, hd: dp / 2, top: gy + h });
        }
      }
    }
  }
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), facade, boxes.length);
  const dmy = new THREE.Object3D(), col = new THREE.Color();
  const beacons = [];
  boxes.forEach((b, k) => {
    dmy.position.set(b.x - c.x, b.y, b.z - c.z);
    dmy.scale.set(b.w, b.h, b.d);
    dmy.updateMatrix();
    im.setMatrixAt(k, dmy.matrix);
    im.setColorAt(k, col.setHex(b.color));
    if (b.h > 110) beacons.push([b.x - c.x, b.y + b.h + 1.5, b.z - c.z, 1.0, 0.1, 0.06, 3.5]);
  });
  im.position.set(c.x, 0, c.z);
  im.castShadow = false;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  scene.add(im);
  if (beacons.length) { const p = lightPoints(beacons); p.position.copy(im.position); scene.add(p); }
  return im;
}

export class Scenery {
  constructor(scene) {
    clearBuildings();
    const rnd = mulberry32(555);
    const facade = facadeMaterial();
    this.airports = airports.map((a, i) => buildAirport(a, scene, facade, rnd, i));
    this.cities = cities.map((c) => buildCity(c, scene, facade, rnd));
  }

  update(night) {
    for (const a of this.airports) a.glass.emissiveIntensity = night * 1.2;
  }
}
