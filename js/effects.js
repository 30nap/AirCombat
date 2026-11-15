// Particles (smoke, fire, sparks), ribbon trails and explosions.
import * as THREE from 'three';
import { atmo, ATMO_GLSL } from './world/atmosphere.js';
import { tileableNoise } from './noise.js';

function puffTexture() {
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(S, S);
  const n = tileableNoise(S, 4, 4, 77);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x / S - 0.5, y / S - 0.5) * 2;
      let a = Math.max(0, 1 - d);
      a = Math.pow(a, 1.3) * (0.55 + n[y * S + x] * 0.9);
      a = Math.min(1, a * 1.5);
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 200 + n[y * S + x] * 55;
      img.data[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

class ParticleSystem {
  constructor(scene, max, additive, tex) {
    this.max = max;
    this.count = 0;
    this.additive = additive;
    this.px = new Float32Array(max * 3);
    this.pv = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max * 2);
    this.col = new Float32Array(max * 8); // start rgba, end rgba
    this.phys = new Float32Array(max * 2); // drag, gravity
    this.rot = new Float32Array(max * 2);
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aRot = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aCol', this.aCol);
    geo.setAttribute('aRot', this.aRot);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...atmo, uTex: { value: tex } },
      transparent: true, depthWrite: false, fog: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aPos; attribute vec4 aCol; attribute float aRot;
        varying vec2 vUv; varying vec4 vCol; varying vec3 vRel;
        void main() {
          float c = cos(aRot), s = sin(aRot);
          vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
          mv.xy += q * aPos.w;
          vUv = uv; vCol = aCol;
          vRel = (vec4(mv.xyz, 0.0) * viewMatrix).xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        ${ATMO_GLSL}
        uniform sampler2D uTex;
        varying vec2 vUv; varying vec4 vCol; varying vec3 vRel;
        void main() {
          vec4 t = texture2D(uTex, vUv);
          float a = t.a * vCol.a;
          if (a < 0.003) discard;
          ${additive
            ? `float f = atmoFogAmount(vRel, cameraPosition.y);
               gl_FragColor = vec4(vCol.rgb * t.r * a * (1.0 - f), 1.0);`
            : `vec3 light = uLightCol * 0.30 + uAmbientCol * 0.62;
               vec3 col = vCol.rgb * t.rgb * light;
               col = applyAtmosphere(col, vRel, cameraPosition.y);
               gl_FragColor = vec4(col, a);`}
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 11 : 10;
    scene.add(this.mesh);
  }

  // o: {x,y,z, vx,vy,vz, life, s0, s1, c0:[r,g,b,a], c1:[r,g,b,a], drag, grav}
  spawn(o) {
    let i = this.count;
    if (i >= this.max) i = (Math.random() * this.max) | 0; else this.count++;
    this.px[i * 3] = o.x; this.px[i * 3 + 1] = o.y; this.px[i * 3 + 2] = o.z;
    this.pv[i * 3] = o.vx || 0; this.pv[i * 3 + 1] = o.vy || 0; this.pv[i * 3 + 2] = o.vz || 0;
    this.life[i] = 0; this.maxLife[i] = o.life;
    this.size[i * 2] = o.s0; this.size[i * 2 + 1] = o.s1;
    this.col.set(o.c0, i * 8); this.col.set(o.c1, i * 8 + 4);
    this.phys[i * 2] = o.drag || 0; this.phys[i * 2 + 1] = o.grav || 0;
    this.rot[i * 2] = Math.random() * 6.28; this.rot[i * 2 + 1] = (Math.random() - 0.5) * 1.2;
  }

  update(dt) {
    const { px, pv, life, maxLife, size, col, phys, rot } = this;
    const ap = this.aPos.array, ac = this.aCol.array, ar = this.aRot.array;
    let n = this.count;
    for (let i = 0; i < n; i++) {
      life[i] += dt;
      if (life[i] >= maxLife[i]) {
        // swap-remove
        n--;
        if (i !== n) {
          px.copyWithin(i * 3, n * 3, n * 3 + 3); pv.copyWithin(i * 3, n * 3, n * 3 + 3);
          life[i] = life[n]; maxLife[i] = maxLife[n];
          size.copyWithin(i * 2, n * 2, n * 2 + 2); col.copyWithin(i * 8, n * 8, n * 8 + 8);
          phys.copyWithin(i * 2, n * 2, n * 2 + 2); rot.copyWithin(i * 2, n * 2, n * 2 + 2);
        }
        i--;
        continue;
      }
      const t = life[i] / maxLife[i];
      const d = Math.exp(-phys[i * 2] * dt);
      pv[i * 3] *= d; pv[i * 3 + 1] = pv[i * 3 + 1] * d - phys[i * 2 + 1] * dt; pv[i * 3 + 2] *= d;
      px[i * 3] += pv[i * 3] * dt; px[i * 3 + 1] += pv[i * 3 + 1] * dt; px[i * 3 + 2] += pv[i * 3 + 2] * dt;
      rot[i * 2] += rot[i * 2 + 1] * dt;
      const e = 1 - (1 - t) * (1 - t);
      ap[i * 4] = px[i * 3]; ap[i * 4 + 1] = px[i * 3 + 1]; ap[i * 4 + 2] = px[i * 3 + 2];
      ap[i * 4 + 3] = size[i * 2] + (size[i * 2 + 1] - size[i * 2]) * e;
      const k = i * 8;
      ac[i * 4] = col[k] + (col[k + 4] - col[k]) * t;
      ac[i * 4 + 1] = col[k + 1] + (col[k + 5] - col[k + 1]) * t;
      ac[i * 4 + 2] = col[k + 2] + (col[k + 6] - col[k + 2]) * t;
      const fadeIn = Math.min(1, t * 12);
      ac[i * 4 + 3] = (col[k + 3] + (col[k + 7] - col[k + 3]) * t) * fadeIn;
      ar[i] = rot[i * 2];
    }
    this.count = n;
    this.mesh.geometry.instanceCount = n;
    this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; this.aRot.needsUpdate = true;
  }
}

// Camera-facing ribbon (wingtip vapour, contrails).
export class Trail {
  constructor(scene, { max = 80, width = 0.5, grow = 2, life = 2.5, color = [1, 1, 1], opacity = 0.5, minDist = 2 }) {
    this.max = max; this.width = width; this.grow = grow; this.lifeSpan = life; this.minDist = minDist;
    this.pts = []; // {x,y,z,t,a}
    this.time = 0;
    const geo = new THREE.BufferGeometry();
    this.posArr = new Float32Array(max * 2 * 3);
    this.dataArr = new Float32Array(max * 2 * 2); // side(-1/1), alpha
    geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aData', new THREE.BufferAttribute(this.dataArr, 2).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < max - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...atmo, uColor: { value: new THREE.Vector3(...color) }, uOpacity: { value: opacity } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      vertexShader: /* glsl */ `
        attribute vec2 aData; varying vec2 vData; varying vec3 vRel;
        void main() { vData = aData; vRel = position - cameraPosition; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        ${ATMO_GLSL}
        uniform vec3 uColor; uniform float uOpacity;
        varying vec2 vData; varying vec3 vRel;
        void main() {
          float edge = 1.0 - vData.x * vData.x;
          float a = edge * vData.y * uOpacity;
          vec3 col = uColor * (uLightCol * 0.32 + uAmbientCol * 0.6);
          col = applyAtmosphere(col, vRel, cameraPosition.y);
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
    this._emitting = false;
  }

  emit(p, strength) {
    if (strength <= 0.01) { this._emitting = false; return; }
    const last = this.pts[this.pts.length - 1];
    const start = !this._emitting;
    if (!start && last && Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) < this.minDist) return;
    this.pts.push({ x: p.x, y: p.y, z: p.z, t: this.time, a: start ? 0 : strength });
    if (this.pts.length > this.max) this.pts.shift();
    this._emitting = true;
  }

  update(dt, cam) {
    this.time += dt;
    const pts = this.pts;
    while (pts.length && this.time - pts[0].t > this.lifeSpan) pts.shift();
    const n = pts.length;
    if (n < 2) { this.mesh.geometry.setDrawRange(0, 0); return; }
    const P = this.posArr, D = this.dataArr;
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const cx = cam.x - p.x, cy = cam.y - p.y, cz = cam.z - p.z;
      let sx = dy * cz - dz * cy, sy = dz * cx - dx * cz, sz = dx * cy - dy * cx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const age = (this.time - p.t) / this.lifeSpan;
      const w = (this.width + this.grow * age) / sl;
      sx *= w; sy *= w; sz *= w;
      P[i * 6] = p.x + sx; P[i * 6 + 1] = p.y + sy; P[i * 6 + 2] = p.z + sz;
      P[i * 6 + 3] = p.x - sx; P[i * 6 + 4] = p.y - sy; P[i * 6 + 5] = p.z - sz;
      const al = p.a * (1 - age) * Math.min(1, (n - 1 - i) / 2 + 0.3);
      D[i * 4] = 1; D[i * 4 + 1] = al; D[i * 4 + 2] = -1; D[i * 4 + 3] = al;
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aData.needsUpdate = true;
    g.setDrawRange(0, (n - 1) * 6);
  }

  clear() { this.pts.length = 0; this._emitting = false; }
  dispose(scene) { scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    const tex = puffTexture();
    this.smoke = new ParticleSystem(scene, 5000, false, tex);
    this.fire = new ParticleSystem(scene, 3000, true, tex);
    this.flashes = [];
    this.trails = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffa040, 0, 900, 1.6);
      l.visible = false;
      scene.add(l);
      this.flashes.push({ light: l, t: 1 });
    }
    this.shake = 0;
  }

  addTrail(opts) { const t = new Trail(this.scene, opts); this.trails.push(t); return t; }
  removeTrail(t) { const i = this.trails.indexOf(t); if (i >= 0) this.trails.splice(i, 1); t.dispose(this.scene); }

  update(dt, cam) {
    this.smoke.update(dt);
    this.fire.update(dt);
    for (const t of this.trails) t.update(dt, cam);
    for (const f of this.flashes) {
      if (f.t < 1) {
        f.t += dt * 2.2;
        f.light.intensity = Math.max(0, 1 - f.t) * f.power;
        if (f.t >= 1) f.light.visible = false;
      }
    }
    this.shake = Math.max(0, this.shake - dt * 1.6);
  }

  flash(p, power) {
    const f = this.flashes.reduce((a, b) => (a.t > b.t ? a : b));
    f.t = 0; f.power = power; f.light.position.copy(p); f.light.visible = true; f.light.intensity = power;
  }

  explosion(p, scale = 1, camPos = null) {
    const R = Math.random;
    for (let i = 0; i < 26 * Math.min(scale, 2); i++) {
      const a = R() * 6.28, b = Math.acos(2 * R() - 1), sp = (8 + R() * 22) * scale;
      const vx = Math.sin(b) * Math.cos(a) * sp, vy = Math.cos(b) * sp * 0.8 + 4 * scale, vz = Math.sin(b) * Math.sin(a) * sp;
      this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx, vy, vz, life: 0.5 + R() * 0.7, s0: 5 * scale, s1: (14 + R() * 12) * scale, c0: [9, 5.2, 1.6, 1], c1: [2.2, 0.35, 0.03, 0], drag: 2.2 });
      this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: vx * 0.7, vy: vy * 0.7 + 3, vz: vz * 0.7, life: 3 + R() * 3.5, s0: 6 * scale, s1: (30 + R() * 26) * scale, c0: [0.10, 0.09, 0.08, 0.85], c1: [0.28, 0.27, 0.26, 0], drag: 1.3, grav: -1.5 });
    }
    for (let i = 0; i < 34; i++) {
      const a = R() * 6.28, b = Math.acos(2 * R() - 1), sp = (40 + R() * 90) * scale;
      this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.sin(b) * Math.cos(a) * sp, vy: Math.cos(b) * sp, vz: Math.sin(b) * Math.sin(a) * sp, life: 0.7 + R() * 1.1, s0: 1.4 * scale, s1: 0.3, c0: [12, 7, 2, 1], c1: [3, 0.6, 0.05, 0], drag: 1.1, grav: 9 });
    }
    this.fire.spawn({ x: p.x, y: p.y, z: p.z, life: 0.22, s0: 20 * scale, s1: 70 * scale, c0: [10, 8, 5, 1], c1: [4, 1.5, 0.3, 0] });
    this.flash(p, 60000 * scale);
    if (camPos) this.shake = Math.max(this.shake, Math.min(1.2, (260 * scale) / Math.max(40, camPos.distanceTo(p))));
  }

  groundPuff(p, water) {
    const R = Math.random;
    const c0 = water ? [0.85, 0.9, 0.95, 0.8] : [0.36, 0.3, 0.22, 0.75];
    const c1 = water ? [0.9, 0.95, 1, 0] : [0.45, 0.4, 0.32, 0];
    for (let i = 0; i < 3; i++) {
      this.smoke.spawn({ x: p.x, y: p.y + 0.5, z: p.z, vx: (R() - 0.5) * 6, vy: 6 + R() * 10, vz: (R() - 0.5) * 6, life: 0.8 + R() * 0.8, s0: 1.5, s1: 7 + R() * 5, c0, c1, drag: 1.5, grav: water ? 9 : 2 });
    }
  }

  smokePuff(p, vel, size, dark, life = 2.2) {
    const R = Math.random;
    const g = dark ? 0.07 : 0.75;
    this.smoke.spawn({
      x: p.x, y: p.y, z: p.z, vx: vel.x + (R() - 0.5) * 3, vy: vel.y + (R() - 0.5) * 3, vz: vel.z + (R() - 0.5) * 3,
      life: life * (0.7 + R() * 0.6), s0: size, s1: size * (4 + R() * 3), c0: [g, g, g, dark ? 0.8 : 0.55], c1: [g * 1.6 + 0.1, g * 1.6 + 0.1, g * 1.6 + 0.1, 0], drag: 2.2, grav: -0.6,
    });
  }
}
