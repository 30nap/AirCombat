// Cumulus layer built from instanced, sun-lit billboards. Tiles around the camera so it never ends.
import * as THREE from 'three';
import { atmo, ATMO_GLSL } from './atmosphere.js';
import { mulberry32, tileableNoise } from '../noise.js';

const TILE = 44000; // clouds wrap inside a TILE x TILE square centred on the camera

function makePuffAtlas() {
  // 2x2 atlas of soft, lumpy puffs
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S * 2;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(S * 2, S * 2);
  for (let v = 0; v < 4; v++) {
    const noise = tileableNoise(S, 4, 5, 300 + v * 17);
    const rnd = mulberry32(900 + v);
    const blobs = [];
    for (let i = 0; i < 9; i++) blobs.push([0.5 + (rnd() - 0.5) * 0.5, 0.52 + (rnd() - 0.5) * 0.34, 0.13 + rnd() * 0.15]);
    blobs.push([0.5, 0.5, 0.27]);
    const ox = (v % 2) * S, oy = Math.floor(v / 2) * S;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = x / S, w = y / S;
        let d = 0;
        for (const b of blobs) {
          const q = 1 - Math.hypot(u - b[0], w - b[1]) / (b[2] * 1.25);
          if (q > 0) d += q * q * q * 1.3;
        }
        const n = noise[y * S + x];
        const dens = Math.max(0, d * (0.5 + n * 0.95) - 0.05 - n * 0.3);
        const edge = Math.min(u, 1 - u, w, 1 - w) * 6;
        let a = (1 - Math.exp(-dens * 2.4)) * Math.min(1, edge);
        a = Math.pow(a, 1.25);
        const i = ((oy + y) * S * 2 + ox + x) * 4;
        img.data[i] = 255; img.data[i + 1] = Math.min(255, 150 + d * 120); img.data[i + 2] = n * 255; img.data[i + 3] = a * 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

export class Clouds {
  constructor(scene, quality) {
    const rnd = mulberry32(4242);
    const puffs = [];
    const fieldNoise = (x, z) => Math.sin(x / 4100 + 1.3) * Math.cos(z / 3300 - 0.4) + Math.sin((x + z) / 6100);
    const target = quality.cloudCount;
    let guard = 0;
    while (puffs.length < target * 14 && guard++ < target * 30) {
      const cx = (rnd() - 0.5) * TILE, cz = (rnd() - 0.5) * TILE;
      if (fieldNoise(cx, cz) < -0.25 + rnd() * 0.5) continue;
      const big = rnd();
      const base = 1500 + rnd() * 700;
      const w = 500 + big * 1500, d = 400 + big * 1100, hgt = 180 + big * big * 700;
      const count = 8 + Math.floor(big * 14);
      for (let i = 0; i < count; i++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
        const px = cx + Math.cos(a) * r * w * 0.5, pz = cz + Math.sin(a) * r * d * 0.5;
        const vert = rnd() * (1 - r * 0.75); // taller in the middle
        const py = base + vert * hgt;
        const size = (300 + rnd() * 420) * (0.75 + big * 0.7) * (1 - vert * 0.3);
        puffs.push({ x: px, y: py, z: pz, size, shade: vert, tile: Math.floor(rnd() * 4), rot: rnd() * 6.28, flat: base });
      }
    }
    this.puffs = puffs;
    const n = puffs.length;
    this.count = n;
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); // xyz + size
    this.aMisc = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); // shade, tile, rot, alpha
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aMisc.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aMisc', this.aMisc);
    geo.instanceCount = n;

    const mat = new THREE.ShaderMaterial({
      uniforms: { ...atmo, uAtlas: { value: makePuffAtlas() } },
      transparent: true,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        attribute vec4 aPos;
        attribute vec4 aMisc;
        varying vec2 vUv;
        varying vec2 vLocal;
        varying vec4 vMisc;
        varying vec3 vRel;
        varying vec3 vSunScreen;
        varying vec2 vUpScreen;
        uniform vec3 uLightDir;
        void main() {
          vec3 center = aPos.xyz;
          vec2 q = position.xy;
          float c = cos(aMisc.z), s = sin(aMisc.z);
          vec2 qr = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
          vec4 mv = viewMatrix * vec4(center, 1.0);
          mv.xy += qr * aPos.w * vec2(1.25, 0.8);
          vLocal = qr;
          vec2 t = vec2(mod(aMisc.y, 2.0), floor(aMisc.y / 2.0));
          vUv = (uv + t) * 0.5;
          vMisc = aMisc;
          vRel = (vec4(mv.xyz, 0.0) * viewMatrix).xyz;
          vSunScreen = (viewMatrix * vec4(uLightDir, 0.0)).xyz;
          vUpScreen = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy;
          gl_Position = projectionMatrix * mv;
        }`,
    });
    mat.fragmentShader = /* glsl */ `
      ${ATMO_GLSL}
      uniform sampler2D uAtlas;
      varying vec2 vUv;
      varying vec2 vLocal;
      varying vec4 vMisc;
      varying vec3 vRel;
      varying vec3 vSunScreen;
      varying vec2 vUpScreen;
      void main() {
        vec4 tx = texture2D(uAtlas, vUv);
        float dist = length(vRel);
        float a = tx.a * vMisc.w;
        a *= smoothstep(60.0, 420.0, dist);            // dissolve as we fly through
        a *= 1.0 - smoothstep(16500.0, 21500.0, dist); // fade at the edge of the tile
        if (a < 0.004) discard;
        vec3 dir = vRel / dist;
        // lighting: brighter towards the light in screen space and towards the top of the cloud
        float side = dot(normalize(vSunScreen.xy + 1e-4), vLocal) * length(vSunScreen.xy);
        float lit = clamp(0.36 + vMisc.x * 0.42 + side * 0.6 + dot(vLocal, vUpScreen) * 0.55 + (tx.g - 0.6) * 0.3, 0.0, 1.0);
        float fwd = pow(max(dot(dir, uLightDir), 0.0), 5.0);
        vec3 shadowCol = uAmbientCol * 0.5 + uHorizonCol * 0.16;
        vec3 sunCol = uLightCol * 0.36 + uAmbientCol * 0.45;
        vec3 col = mix(shadowCol, sunCol, lit);
        col += uLightCol * fwd * 0.35 * (1.0 - tx.a * 0.6);   // silver lining
        col *= 0.92 + 0.16 * tx.b;
        float f = atmoFogAmount(vRel, cameraPosition.y);
        col = mix(col, atmoSky(dir), f * 0.9);
        gl_FragColor = vec4(col, a * 0.86);
      }`;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);

    this._order = new Uint32Array(n);
    this._dist = new Float32Array(n);
    this._wx = new Float32Array(n);
    this._wz = new Float32Array(n);
    for (let i = 0; i < n; i++) this._order[i] = i;
    this._timer = 0;
    this.density = 0; // 0..1: how deep the camera is inside cloud
  }

  update(dt, cam) {
    this._timer -= dt;
    if (this._timer > 0) return;
    this._timer = 0.2;
    const P = this.puffs, n = this.count;
    const wind = atmo.uTime.value * 6;
    let dens = 0;
    for (let i = 0; i < n; i++) {
      const p = P[i];
      let x = p.x + wind - cam.x, z = p.z - cam.z;
      x -= Math.round(x / TILE) * TILE;
      z -= Math.round(z / TILE) * TILE;
      this._wx[i] = x + cam.x; this._wz[i] = z + cam.z;
      const dy = p.y - cam.y;
      const d2 = x * x + z * z + dy * dy;
      this._dist[i] = d2;
      const r = p.size * 0.45;
      if (d2 < r * r) dens = Math.max(dens, 1 - Math.sqrt(d2) / r);
    }
    this.density = dens;
    const dist = this._dist;
    const order = Array.prototype.slice.call(this._order);
    order.sort((a, b) => dist[b] - dist[a]);
    const ap = this.aPos.array, am = this.aMisc.array;
    for (let k = 0; k < n; k++) {
      const i = order[k], p = P[i];
      this._order[k] = i;
      ap[k * 4] = this._wx[i]; ap[k * 4 + 1] = p.y; ap[k * 4 + 2] = this._wz[i]; ap[k * 4 + 3] = p.size;
      am[k * 4] = p.shade; am[k * 4 + 1] = p.tile; am[k * 4 + 2] = p.rot * 0.15; am[k * 4 + 3] = 1;
    }
    this.aPos.needsUpdate = true;
    this.aMisc.needsUpdate = true;
  }
}
