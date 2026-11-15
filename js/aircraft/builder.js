// Geometry + texture helpers for building aircraft procedurally (forward = -Z, up = +Y, right = +X).
import * as THREE from 'three';
import { mulberry32 } from '../noise.js';

// Lofted body through elliptical / super-elliptical stations.
// station: { z, w, h, y = 0, x = 0, e = exponent (2 = ellipse, higher = boxier) }
export function loft(stations, { segs = 20, exp = 2.3, capStart = false, capEnd = false } = {}) {
  const rings = stations.length, row = segs + 1;
  const pos = [], uv = [], idx = [];
  const z0 = stations[0].z, z1 = stations[rings - 1].z;
  for (let i = 0; i < rings; i++) {
    const s = stations[i];
    const ex = 2 / (s.e || exp);
    for (let j = 0; j <= segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      const cs = Math.cos(th), sn = Math.sin(th);
      const px = (s.x || 0) + (s.w / 2) * Math.sign(cs) * Math.pow(Math.abs(cs), ex);
      const py = (s.y || 0) + (s.h / 2) * Math.sign(sn) * Math.pow(Math.abs(sn), ex);
      pos.push(px, py, s.z);
      uv.push((s.z - z0) / (z1 - z0), j / segs);
    }
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const cap = (ringIndex, flip) => {
    const s = stations[ringIndex];
    const center = pos.length / 3;
    pos.push(s.x || 0, s.y || 0, s.z);
    uv.push((s.z - z0) / (z1 - z0), 0.5);
    const base = pos.length / 3;
    for (let j = 0; j <= segs; j++) {
      const k = (ringIndex * row + j) * 3;
      pos.push(pos[k], pos[k + 1], pos[k + 2]);
      uv.push((s.z - z0) / (z1 - z0), j / segs);
    }
    for (let j = 0; j < segs; j++) {
      if (flip) idx.push(center, base + j + 1, base + j);
      else idx.push(center, base + j, base + j + 1);
    }
  };
  if (capStart) cap(0, true);
  if (capEnd) cap(rings - 1, false);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // weld the normals across the seam
  const n = geo.attributes.normal;
  for (let i = 0; i < rings; i++) {
    const a = i * row, b = i * row + segs;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  return geo;
}

function airfoil(c, thick, camber) {
  const yt = 5 * thick * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1036 * c * c * c * c);
  const yc = camber * 4 * c * (1 - c);
  return [yc + yt, yc - yt];
}

// A wing half. Root leading edge at the origin, chord runs towards +Z, span towards +X * side.
export function wing({ span, rootChord, tipChord, sweep = 0, dihedral = 0, thick = 0.08, tipThick, camber = 0.012, side = 1, k = 9, roundTip = true }) {
  tipThick = tipThick ?? thick;
  const sections = [
    { x: 0, z: 0, y: 0, chord: rootChord, t: thick },
    { x: span, z: sweep, y: dihedral, chord: tipChord, t: tipThick },
  ];
  if (roundTip) {
    const ext = Math.max(0.05, tipChord * 0.12);
    sections.push({ x: span + ext, z: sweep + tipChord * 0.18 + (sweep / span) * ext, y: dihedral + (dihedral / span) * ext, chord: tipChord * 0.62, t: tipThick * 0.35 });
  }
  const ring = 2 * k;
  const pos = [], uv = [], idx = [];
  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s];
    const pts = [];
    for (let i = 0; i < k; i++) {
      const c = 0.5 * (1 - Math.cos((i / (k - 1)) * Math.PI));
      pts.push([c, airfoil(c, sec.t, camber)[0]]);
    }
    for (let i = k - 1; i >= 0; i--) {
      const c = 0.5 * (1 - Math.cos((i / (k - 1)) * Math.PI));
      pts.push([c, airfoil(c, sec.t, camber)[1]]);
    }
    for (const [c, y] of pts) {
      pos.push(sec.x * side, sec.y + y * sec.chord, sec.z + c * sec.chord);
      uv.push(Math.min(1, sec.x / span), c);
    }
  }
  for (let s = 0; s < sections.length - 1; s++) {
    for (let i = 0; i < ring - 1; i++) {
      const a = s * ring + i, b = a + 1, c = a + ring, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  // close the tip
  const last = (sections.length - 1) * ring;
  for (let i = 1; i < k - 1; i++) {
    const a = last + i, b = last + i + 1, c = last + ring - 1 - i, d = last + ring - 2 - i;
    if (side > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  for (let s = 0; s < sections.length; s++) {
    const a = s * ring, b = s * ring + ring - 1;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  return geo;
}

// ---------- textures ----------
function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function blobs(ctx, w, h, rnd, color, count, y0, y1, sizeMin, sizeMax) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const x = rnd() * w, y = y0 + rnd() * (y1 - y0);
    const rx = sizeMin + rnd() * (sizeMax - sizeMin), ry = rx * (0.35 + rnd() * 0.5);
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    // wrap horizontally-adjacent blobs around the seam
    ctx.beginPath();
    ctx.ellipse(x, y + h, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function panelLines(ctx, w, h, rnd, alpha, nLong, nRing) {
  ctx.strokeStyle = `rgba(0,0,0,${alpha})`;
  ctx.lineWidth = 1.2;
  for (let i = 0; i < nRing; i++) {
    const x = ((i + 0.5 + (rnd() - 0.5) * 0.5) / nRing) * w;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let i = 0; i < nLong; i++) {
    const y = ((i + 0.5) / nLong) * h;
    const x0 = rnd() * w * 0.3, x1 = w * (0.6 + rnd() * 0.4);
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  }
  // weathering streaks
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.04})`;
    ctx.fillRect(rnd() * w, rnd() * h, 20 + rnd() * 90, 1 + rnd() * 3);
  }
}

// Fuselage livery. u (canvas x) runs nose -> tail; v runs around: 0 right side, .25 top, .5 left, .75 belly.
// canvas y = (1 - v) * h because textures are flipped.
export function fuselageTexture(o) {
  return canvasTex(1024, 512, (ctx, w, h) => {
    const rnd = mulberry32(o.seed || 7);
    const Y = (v) => (1 - v) * h;
    ctx.fillStyle = o.base; ctx.fillRect(0, 0, w, h);
    if (o.belly) { ctx.fillStyle = o.belly; ctx.fillRect(0, Y(0.94), w, Y(0.56) - Y(0.94)); }
    if (o.camo) {
      for (let i = 0; i < o.camo.length; i++) blobs(ctx, w, h, rnd, o.camo[i], 16, Y(0.5), Y(0.0), 40, 130);
      if (o.belly) { ctx.fillStyle = o.belly; ctx.fillRect(0, Y(0.9), w, Y(0.6) - Y(0.9)); }
    }
    if (o.nose) { ctx.fillStyle = o.nose; ctx.fillRect(0, 0, w * (o.noseLen || 0.07), h); }
    if (o.antiGlare) { ctx.fillStyle = o.antiGlare; ctx.fillRect(w * 0.07, Y(0.33), w * 0.17, Y(0.17) - Y(0.33)); }
    if (o.stripe) {
      for (const v of [0.0, 0.5, 1.0]) {
        ctx.fillStyle = o.stripe;
        ctx.fillRect(w * (o.stripeFrom ?? 0.04), Y(v + (o.stripeW || 0.025)), w * ((o.stripeTo ?? 1) - (o.stripeFrom ?? 0.04)), (o.stripeW || 0.025) * 2 * h);
      }
    }
    if (o.band) { ctx.fillStyle = o.band; ctx.fillRect(w * 0.72, 0, w * 0.035, h); }
    if (o.tailColor) {
      const g = ctx.createLinearGradient(w * 0.74, 0, w * 0.9, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.02, o.tailColor); g.addColorStop(1, o.tailColor);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(w * 0.74, h); ctx.lineTo(w * 0.88, 0); ctx.lineTo(w, 0); ctx.lineTo(w, h); ctx.fill();
    }
    panelLines(ctx, w, h, rnd, o.lineAlpha ?? 0.22, 9, o.rings || 16);
    if (o.windows) {
      // passenger windows along both sides, slightly above the centre line
      ctx.fillStyle = '#0c1118';
      const n = o.windows.count, x0 = o.windows.from * w, x1 = o.windows.to * w;
      for (const v of [0.045, 0.455]) {
        for (let i = 0; i < n; i++) {
          const x = x0 + ((x1 - x0) * i) / (n - 1);
          ctx.beginPath(); ctx.roundRect(x - 2, Y(v) - 4, 4.4, 7.5, 2); ctx.fill();
        }
      }
      // doors
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
      for (const xf of [o.windows.from - 0.035, o.windows.to + 0.03]) for (const v of [0.02, 0.48]) ctx.strokeRect(xf * w - 5, Y(v) - 20, 12, 30);
    }
    if (o.cockpitGlass) {
      // airliner / GA windscreen wrapped over the top of the nose
      const c = o.cockpitGlass;
      ctx.fillStyle = '#0a0f16';
      ctx.beginPath();
      ctx.moveTo(c.from * w, Y(0.5 - c.side)); ctx.lineTo(c.to * w, Y(0.5 - c.side - c.drop));
      ctx.lineTo(c.to * w, Y(c.side + c.drop)); ctx.lineTo(c.from * w, Y(c.side));
      ctx.lineTo(c.from * w - c.rake * w, Y(0.25));
      ctx.fill();
    }
    if (o.sideGlass) {
      const c = o.sideGlass;
      ctx.fillStyle = '#0a0f16';
      for (const v of [c.v, 0.5 - c.v]) { ctx.beginPath(); ctx.roundRect(c.from * w, Y(v + c.h / 2), (c.to - c.from) * w, c.h * h, 6); ctx.fill(); }
    }
    if (o.roundel) {
      for (const v of [0.02, 0.48]) {
        const x = w * (o.roundelAt || 0.66), y = Y(v);
        ctx.fillStyle = o.roundel[0]; ctx.beginPath(); ctx.ellipse(x, y, 15, 26, 0, 0, 7); ctx.fill();
        ctx.fillStyle = o.roundel[1]; ctx.beginPath(); ctx.ellipse(x, y, 9, 16, 0, 0, 7); ctx.fill();
      }
    }
    if (o.invasion) {
      // black / white identification bands
      for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#111' : '#e8e8e8'; ctx.fillRect(w * (0.6 + i * 0.022), 0, w * 0.022, h); }
    }
  });
}

// Wing / tail surface texture: u spanwise, v chordwise.
export function surfaceTexture(o) {
  return canvasTex(512, 256, (ctx, w, h) => {
    const rnd = mulberry32(o.seed || 3);
    ctx.fillStyle = o.base; ctx.fillRect(0, 0, w, h);
    if (o.camo) for (const c of o.camo) blobs(ctx, w, h, rnd, c, 8, 0, h, 30, 90);
    if (o.leading) { ctx.fillStyle = o.leading; ctx.fillRect(0, h * 0.94, w, h * 0.06); }
    if (o.tip) { ctx.fillStyle = o.tip; ctx.fillRect(w * 0.9, 0, w * 0.1, h); }
    if (o.bands) for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#111' : '#e8e8e8'; ctx.fillRect(w * (0.3 + i * 0.05), 0, w * 0.05, h); }
    ctx.strokeStyle = `rgba(0,0,0,${o.lineAlpha ?? 0.25})`; ctx.lineWidth = 1.3;
    // control surface hinge + ribs
    ctx.beginPath(); ctx.moveTo(w * 0.08, h * 0.26); ctx.lineTo(w * 0.95, h * 0.26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w * 0.5, 0); ctx.lineTo(w * 0.5, h * 0.26); ctx.stroke();
    for (let i = 1; i < 7; i++) { ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo((w * i) / 7, h * 0.26); ctx.lineTo((w * i) / 7, h); ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (o.roundel) {
      ctx.fillStyle = o.roundel[0]; ctx.beginPath(); ctx.ellipse(w * 0.68, h * 0.55, 34, 34 * (h / w) * 2.2, 0, 0, 7); ctx.fill();
      ctx.fillStyle = o.roundel[1]; ctx.beginPath(); ctx.ellipse(w * 0.68, h * 0.55, 20, 20 * (h / w) * 2.2, 0, 0, 7); ctx.fill();
    }
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.04})`; ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 20 + rnd() * 60); }
  });
}

let _glow = null;
export function glowTexture() {
  if (_glow) return _glow;
  _glow = canvasTex(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }, false);
  return _glow;
}

let _propDisc = null;
export function propDiscTexture() {
  if (_propDisc) return _propDisc;
  _propDisc = canvasTex(256, 256, (ctx, w, h) => {
    const cx = w / 2;
    for (let r = cx; r > 4; r -= 1) {
      const t = r / cx;
      const a = (t > 0.96 ? (1 - t) / 0.04 : 1) * (0.10 + 0.18 * t) * (t < 0.14 ? 0 : 1);
      ctx.strokeStyle = t > 0.9 ? `rgba(230,200,60,${a * 1.5})` : `rgba(30,30,32,${a})`;
      ctx.beginPath(); ctx.arc(cx, cx, r, 0, 7); ctx.stroke();
    }
  });
  return _propDisc;
}

// Afterburner / exhaust plume. Unit cone along +Z (length 1, radius 1), scaled per engine.
export function makeBurner() {
  const geo = new THREE.CylinderGeometry(1, 0.25, 1, 20, 8, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: /* glsl */ `
      varying float vZ; varying vec3 vN; varying vec3 vV;
      void main() {
        vZ = position.z;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower; uniform float uTime;
      varying float vZ; varying vec3 vN; varying vec3 vV;
      void main() {
        float rim = abs(dot(normalize(vN), normalize(vV)));
        float core = pow(rim, 1.6);
        float fade = pow(1.0 - vZ, 1.7);
        float diamonds = 0.65 + 0.35 * sin(vZ * 30.0 - uTime * 40.0) * (1.0 - vZ);
        vec3 hot = mix(vec3(1.0, 0.42, 0.10), vec3(0.75, 0.80, 1.0), smoothstep(0.55, 1.0, fade));
        float flick = 0.9 + 0.1 * sin(uTime * 73.0 + vZ * 11.0);
        gl_FragColor = vec4(hot * core * fade * diamonds * flick * uPower * 5.0, 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 8;
  return m;
}

export function makeGlowSprite(color, size) {
  const mat = new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  s.renderOrder = 9;
  return s;
}
