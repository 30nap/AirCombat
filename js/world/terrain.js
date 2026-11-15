// Quadtree LOD terrain with a procedural splat shader (fields, forest, rock, snow, runways, city streets).
import * as THREE from 'three';
import { atmo, injectAtmo } from './atmosphere.js';
import { heightAt, forestMask, airports, cities, CITY_BLOCK, CITY_ROAD } from './worldgen.js';
import { hash2 } from '../noise.js';

const LEAF = 256;
const LEVELS = 7; // 256 m .. 16384 m
const ROOT = LEAF << (LEVELS - 1);
const VIEW = 52000;
const TREE_CELL = 14;

const MAX_AIRPORTS = 6;
const MAX_CITIES = 4;

function makeTerrainMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  const uAirports = { value: [] };
  const uCities = { value: [] };
  for (let i = 0; i < MAX_AIRPORTS; i++) {
    const a = airports[i];
    uAirports.value.push(a ? new THREE.Vector4(a.x, a.z, a.cos, a.sin) : new THREE.Vector4(1e9, 1e9, 1, 0));
  }
  for (let i = 0; i < MAX_CITIES; i++) {
    const c = cities[i];
    uCities.value.push(c ? new THREE.Vector3(c.x, c.z, c.radius) : new THREE.Vector3(1e9, 1e9, 1));
  }
  mat.onBeforeCompile = (shader) => {
    injectAtmo(shader);
    shader.uniforms.uAirports = uAirports;
    shader.uniforms.uCities = uCities;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aBiome;
        varying vec3 vWPos;
        varying vec3 vWNormal;
        varying float vBiome;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vWNormal = normal;
        vBiome = aBiome;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;
        varying float vBiome;
        uniform sampler2D uNoiseTex;
        uniform sampler2D uNormalTex;
        uniform float uTime;
        uniform float uStars;
        uniform vec4 uAirports[${MAX_AIRPORTS}];
        uniform vec3 uCities[${MAX_CITIES}];
        float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tBox(vec2 p, vec2 c, vec2 h, float aa) {
          vec2 d = abs(p - c) - h;
          return (1.0 - smoothstep(-aa, aa, d.x)) * (1.0 - smoothstep(-aa, aa, d.y));
        }
        float tSdBox(vec2 p, vec2 h) {
          vec2 d = abs(p) - h;
          return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
        }`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 tp = vWPos.xz;
        float th = vWPos.y;
        vec3 tN = normalize(vWNormal);
        float tSlope = 1.0 - tN.y;
        vec4 n1 = texture2D(uNoiseTex, tp / 2300.0);
        vec4 n2 = texture2D(uNoiseTex, tp / 260.0 + 0.31);
        vec4 n3 = texture2D(uNoiseTex, tp / 27.0 + 0.73);
        float tVary = n1.r * 0.5 + n2.g * 0.32 + n3.b * 0.18;
        float tPix = clamp(length(fwidth(tp)), 0.02, 400.0);
        float tRough = 0.96;
        float tFlat = 0.0;
        vec3 tEmissive = vec3(0.0);

        // meadows
        vec3 tc = mix(vec3(0.085, 0.17, 0.035), vec3(0.23, 0.30, 0.075), smoothstep(0.32, 0.68, tVary));
        tc = mix(tc, vec3(0.33, 0.29, 0.13), smoothstep(0.52, 0.8, n1.a) * 0.55);

        // farmland quilt on flat lowland
        {
          vec2 fp = mat2(0.82, -0.57, 0.57, 0.82) * tp / 240.0 + n1.rg * 1.4;
          vec2 fc = floor(fp), ff = fract(fp);
          float fh = tHash(fc), fh2 = tHash(fc + 19.7);
          vec3 fcol = mix(vec3(0.12, 0.24, 0.045), vec3(0.42, 0.37, 0.12), fh);
          fcol = mix(fcol, vec3(0.20, 0.13, 0.075), step(0.72, fh2));
          fcol = mix(fcol, vec3(0.30, 0.40, 0.08), step(fh2, 0.16));
          float fang = fh2 * 3.1416;
          float rows = sin(dot(tp, vec2(cos(fang), sin(fang))) * 1.3);
          fcol *= 1.0 + 0.10 * rows * clamp(1.0 - tPix * 0.45, 0.0, 1.0);
          float fedge = min(min(ff.x, 1.0 - ff.x), min(ff.y, 1.0 - ff.y));
          fcol = mix(vec3(0.05, 0.10, 0.03), fcol, smoothstep(0.012, 0.035, fedge));
          float farm = smoothstep(0.42, 0.2, vBiome) * smoothstep(0.045, 0.012, tSlope)
                     * smoothstep(7.0, 16.0, th) * smoothstep(330.0, 230.0, th) * smoothstep(0.40, 0.48, n1.g);
          tc = mix(tc, fcol * (0.85 + 0.3 * n2.r), farm);
        }

        // forest canopy
        float tForest = smoothstep(0.35, 0.7, vBiome + (n2.b - 0.5) * 0.35) * smoothstep(1050.0, 820.0, th) * smoothstep(4.0, 10.0, th);
        tc = mix(tc, vec3(0.022, 0.065, 0.022) * (0.6 + 0.9 * n3.r) + vec3(0.02, 0.03, 0.0) * n2.a, tForest * 0.93);

        // alpine tundra, rock, snow
        float tAlp = smoothstep(650.0, 1250.0, th + (n1.r - 0.5) * 500.0);
        tc = mix(tc, mix(vec3(0.30, 0.27, 0.15), vec3(0.20, 0.19, 0.16), n2.g), tAlp);
        float tRock = smoothstep(0.16, 0.36, tSlope + (n2.g - 0.5) * 0.16);
        vec3 rockCol = mix(vec3(0.13, 0.12, 0.115), vec3(0.36, 0.33, 0.30), n3.g * 0.6 + n2.r * 0.4);
        rockCol *= 1.0 + (0.4 * smoothstep(0.3, 0.7, fract(th * 0.02 + n2.a * 2.0)) - 0.2) * clamp(1.0 - tPix * 0.06, 0.0, 1.0);
        tc = mix(tc, rockCol, tRock);
        float snowLine = 1500.0 + (n1.g - 0.5) * 600.0;
        float tSnow = smoothstep(snowLine, snowLine + 260.0, th) * (1.0 - smoothstep(0.42, 0.72, tSlope + (n3.r - 0.5) * 0.2));
        tc = mix(tc, vec3(0.86, 0.90, 0.96), tSnow);
        tRough = mix(tRough, 0.55, tSnow);

        // beaches & seabed
        float tBeach = (1.0 - smoothstep(2.0, 7.5, th + (n2.g - 0.5) * 5.0)) * (1.0 - tRock * 0.7);
        tc = mix(tc, vec3(0.56, 0.48, 0.33) * (0.8 + 0.4 * n3.b), tBeach);
        float tWet = 1.0 - smoothstep(0.2, 1.6, th);
        tc *= 1.0 - 0.35 * tWet;
        tRough = mix(tRough, 0.35, tWet * 0.8);
        tc = mix(tc, vec3(0.03, 0.22, 0.24), smoothstep(0.0, -9.0, th) * 0.85);
        tc = mix(tc, vec3(0.004, 0.03, 0.065), smoothstep(-6.0, -55.0, th));
        // shoreline foam
        {
          float sw = sin(uTime * 0.7 + n2.r * 14.0) * 0.5 + 0.5;
          float foam = smoothstep(1.1, 0.0, abs(th - 0.1 - sw * 0.5)) * smoothstep(0.25, 0.7, n3.r + sw * 0.25);
          tc = mix(tc, vec3(0.85, 0.9, 0.92), foam * 0.75);
        }

        // airports: mown grass, runway, taxiways, apron and painted markings
        for (int i = 0; i < ${MAX_AIRPORTS}; i++) {
          vec4 ap = uAirports[i];
          vec2 ad = tp - ap.xy;
          if (abs(ad.x) + abs(ad.y) > 5200.0) continue;
          vec2 q = vec2(ad.x * ap.z + ad.y * ap.w, -ad.x * ap.w + ad.y * ap.z);
          float aa = tPix * 0.7;
          float fieldM = 1.0 - smoothstep(-60.0, 420.0, tSdBox(q - vec2(0.0, 120.0), vec2(1750.0, 560.0)));
          vec3 mown = mix(vec3(0.13, 0.22, 0.05), vec3(0.20, 0.27, 0.07), n2.r) * (0.94 + 0.06 * sin(q.y * 0.5));
          tc = mix(tc, mown, fieldM * 0.9);
          float rw = tBox(q, vec2(0.0), vec2(1250.0, 28.0), aa);
          float tw = tBox(q, vec2(0.0, 190.0), vec2(1250.0, 11.0), aa);
          tw = max(tw, tBox(q, vec2(-1215.0, 105.0), vec2(11.0, 96.0), aa));
          tw = max(tw, tBox(q, vec2(1215.0, 105.0), vec2(11.0, 96.0), aa));
          tw = max(tw, tBox(q, vec2(-420.0, 105.0), vec2(11.0, 96.0), aa));
          tw = max(tw, tBox(q, vec2(420.0, 105.0), vec2(11.0, 96.0), aa));
          tw = max(tw, tBox(q, vec2(0.0, 240.0), vec2(11.0, 60.0), aa));
          float apron = tBox(q, vec2(0.0, 365.0), vec2(470.0, 95.0), aa);
          float shoulder = tBox(q, vec2(0.0), vec2(1262.0, 36.0), aa);
          tc = mix(tc, vec3(0.20, 0.19, 0.16), shoulder * (1.0 - rw) * fieldM);
          vec3 asphalt = vec3(0.030, 0.031, 0.034) * (0.75 + 0.5 * n3.r) + 0.012 * n2.g;
          // tyre rubber in the touchdown zones
          float rubber = smoothstep(14.0, 2.0, abs(abs(q.y) - 5.0) ) * smoothstep(420.0, 60.0, abs(abs(q.x) - 900.0)) * (0.4 + 0.6 * n3.g);
          asphalt *= 1.0 - 0.55 * rubber;
          vec3 concrete = vec3(0.24, 0.235, 0.22) * (0.85 + 0.3 * n3.b);
          // slab joints on the apron
          vec2 jg = abs(fract(q / 25.0) - 0.5) * 25.0;
          concrete *= 1.0 - 0.25 * (1.0 - smoothstep(0.1, 0.25 + aa, min(jg.x, jg.y))) * clamp(1.0 - aa * 0.5, 0.0, 1.0);
          tc = mix(tc, mix(asphalt, vec3(0.06, 0.06, 0.063), 0.3), tw);
          tc = mix(tc, concrete, apron);
          tc = mix(tc, asphalt, rw);
          float paved = max(rw, max(tw, apron));
          // markings
          vec3 white = vec3(0.78);
          float mk = 0.0;
          float ax = abs(q.x), ay = abs(q.y);
          float lw = max(0.45, aa * 0.6);
          mk = max(mk, (1.0 - smoothstep(lw, lw + aa, ay)) * step(fract((q.x + 1250.0) / 60.0), 0.5) * step(ax, 1130.0));
          mk = max(mk, (1.0 - smoothstep(lw, lw + aa, abs(ay - 25.0))) * step(ax, 1250.0));
          float keys = step(fract(q.y / 3.6), 0.5) * step(ay, 23.0);
          mk = max(mk, tBox(vec2(ax, q.y), vec2(1215.0, 0.0), vec2(18.0, 23.0), aa) * keys);
          mk = max(mk, tBox(vec2(ax, ay), vec2(860.0, 10.0), vec2(26.0, 4.5), aa));
          mk = max(mk, tBox(vec2(ax, ay), vec2(1010.0, 9.0), vec2(11.0, 1.6), aa) );
          mk = max(mk, tBox(vec2(ax, ay), vec2(1010.0, 13.0), vec2(11.0, 1.6), aa));
          mk = max(mk, tBox(vec2(ax, ay), vec2(710.0, 11.0), vec2(11.0, 1.6), aa));
          mk *= clamp(1.6 - aa * 0.12, 0.0, 1.0) * (0.75 + 0.25 * n3.r) * (1.0 - 0.6 * rubber);
          tc = mix(tc, white, mk * rw);
          // taxiway centre line
          float ty = (1.0 - smoothstep(0.22, 0.22 + aa, abs(q.y - 190.0))) * step(ax, 1215.0) * clamp(1.0 - aa * 0.3, 0.0, 1.0);
          tc = mix(tc, vec3(0.75, 0.55, 0.04), ty * tw);
          tRough = mix(tRough, 0.82, paved);
          tFlat = max(tFlat, paved);
        }

        // cities: street grid and plots
        for (int i = 0; i < ${MAX_CITIES}; i++) {
          vec3 ct = uCities[i];
          vec2 cd = tp - ct.xy;
          float cr = length(cd);
          if (cr > ct.z * 1.3) continue;
          float cm = 1.0 - smoothstep(ct.z * 0.92, ct.z * 1.08, cr + (n2.g - 0.5) * 160.0);
          vec2 g = abs(fract(tp / ${CITY_BLOCK.toFixed(1)}) - 0.5) * ${CITY_BLOCK.toFixed(1)};
          float edge = ${(CITY_BLOCK / 2 - CITY_ROAD / 2).toFixed(1)};
          float aa = tPix * 0.7;
          float road = max(smoothstep(edge - aa, edge + aa, g.x), smoothstep(edge - aa, edge + aa, g.y));
          vec3 lot = mix(vec3(0.20, 0.20, 0.19), vec3(0.10, 0.17, 0.06), step(0.6, tHash(floor(tp / ${CITY_BLOCK.toFixed(1)})))) * (0.8 + 0.4 * n3.r);
          float walk = max(smoothstep(edge - 4.0 - aa, edge - 4.0 + aa, g.x), smoothstep(edge - 4.0 - aa, edge - 4.0 + aa, g.y));
          lot = mix(lot, vec3(0.30, 0.29, 0.27), walk);
          vec3 roadCol = vec3(0.035, 0.036, 0.04) * (0.8 + 0.4 * n3.g);
          float gm = max(g.x, g.y);
          float dash = (1.0 - smoothstep(0.2, 0.2 + aa, abs(gm - ${(CITY_BLOCK / 2).toFixed(1)}))) * step(fract((g.x > g.y ? tp.y : tp.x) / 12.0), 0.5) * clamp(1.0 - aa * 0.4, 0.0, 1.0);
          roadCol = mix(roadCol, vec3(0.6, 0.55, 0.3), dash);
          tc = mix(tc, mix(lot, roadCol, road), cm);
          tFlat = max(tFlat, cm);
          tRough = mix(tRough, 0.85, cm);
          // street lighting after dark
          vec2 lp = abs(fract(tp / 32.0) - 0.5) * 32.0;
          float lamp = exp(-dot(lp, lp) * 0.02) * road;
          tEmissive += vec3(1.0, 0.62, 0.25) * (lamp * 1.4 + road * 0.05) * cm * uStars;
        }

        diffuseColor.rgb = tc;
      `)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = tRough;`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        {
          vec3 dn = texture2D(uNormalTex, tp / 37.0).xyz * 2.0 - 1.0;
          vec3 dn2 = texture2D(uNormalTex, tp / 410.0 + 0.4).xyz * 2.0 - 1.0;
          float bump = mix(0.35, 0.9, tRock) * (1.0 - tFlat) * (1.0 - tSnow * 0.6);
          vec3 wn = vec3(dn.x + dn2.x * 0.8, 0.0, dn.y + dn2.y * 0.8) * bump;
          normal = normalize(normal + mat3(viewMatrix) * wn);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += tEmissive;`);
  };
  mat.customProgramCacheKey = () => 'terrain-v1';
  return mat;
}

function makeTreeGeometries() {
  const paint = (geo, bottom, top, yMin, yMax) => {
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp((pos.getY(i) - yMin) / (yMax - yMin), 0, 1);
      col[i * 3] = bottom[0] + (top[0] - bottom[0]) * t;
      col[i * 3 + 1] = bottom[1] + (top[1] - bottom[1]) * t;
      col[i * 3 + 2] = bottom[2] + (top[2] - bottom[2]) * t;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  };
  const merge = (list) => {
    let n = 0, ni = 0;
    for (const g of list) { n += g.attributes.position.count; ni += g.index.count; }
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const idx = new Uint16Array(ni);
    let o = 0, oi = 0;
    for (const g of list) {
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      col.set(g.attributes.color.array, o * 3);
      for (let i = 0; i < g.index.count; i++) idx[oi + i] = g.index.array[i] + o;
      o += g.attributes.position.count; oi += g.index.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
  };
  // conifer: three stacked cones (unit height 1)
  const c1 = paint(new THREE.ConeGeometry(0.30, 0.55, 7, 1, true).translate(0, 0.40, 0), [0.25, 0.45, 0.25], [0.8, 1.0, 0.7], 0.12, 0.68);
  const c2 = paint(new THREE.ConeGeometry(0.23, 0.48, 7, 1, true).translate(0, 0.64, 0), [0.3, 0.5, 0.3], [0.9, 1.0, 0.8], 0.4, 0.88);
  const c3 = paint(new THREE.ConeGeometry(0.15, 0.40, 6, 1, true).translate(0, 0.84, 0), [0.4, 0.6, 0.4], [1.0, 1.1, 0.9], 0.64, 1.04);
  const trunk = paint(new THREE.CylinderGeometry(0.035, 0.05, 0.2, 5, 1, true).translate(0, 0.08, 0), [0.35, 0.25, 0.18], [0.35, 0.25, 0.18], 0, 1);
  const conifer = merge([c1, c2, c3, trunk]);
  // broadleaf: lumpy crown
  const crown = new THREE.IcosahedronGeometry(0.36, 1);
  const cp = crown.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const s = 0.82 + 0.36 * hash2(Math.round(cp.getX(i) * 91), Math.round(cp.getY(i) * 53 + cp.getZ(i) * 17));
    cp.setXYZ(i, cp.getX(i) * s * 1.15, cp.getY(i) * s * 0.9 + 0.62, cp.getZ(i) * s * 1.15);
  }
  const crownI = new THREE.BufferGeometry();
  crownI.setAttribute('position', cp);
  const ci = new Uint16Array(cp.count);
  for (let i = 0; i < cp.count; i++) ci[i] = i;
  crownI.setIndex(new THREE.BufferAttribute(ci, 1));
  crownI.computeVertexNormals();
  // smooth the normals towards a sphere so the crown shades softly
  const cn = crownI.attributes.normal;
  for (let i = 0; i < cp.count; i++) {
    const v = new THREE.Vector3(cp.getX(i), cp.getY(i) - 0.55, cp.getZ(i)).normalize();
    cn.setXYZ(i, v.x, v.y, v.z);
  }
  paint(crownI, [0.3, 0.42, 0.25], [1.0, 1.05, 0.8], 0.3, 0.95);
  const trunk2 = paint(new THREE.CylinderGeometry(0.04, 0.06, 0.4, 5, 1, true).translate(0, 0.2, 0), [0.3, 0.22, 0.16], [0.3, 0.22, 0.16], 0, 1);
  const broadleaf = merge([crownI, trunk2]);
  return { conifer, broadleaf };
}

export class Terrain {
  constructor(scene, quality) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.n = quality.terrainSegments;
    this.K = quality.lodK;
    this.treeLevels = quality.treeLevels;
    this.material = makeTerrainMaterial();
    this.chunks = new Map();
    this.pending = null;
    this.toBuild = [];
    this.index = this._buildIndex(this.n);
    const tg = makeTreeGeometries();
    this.treeGeo = tg;
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._lastCam = new THREE.Vector3(1e9, 0, 0);
  }

  _buildIndex(n) {
    const row = n + 1;
    const skirtStart = row * row;
    const idx = [];
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const a = z * row + x, b = a + 1, c = a + row, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // skirts: 4 edges, each with row extra vertices
    const edge = (e, i) => {
      switch (e) {
        case 0: return i;                       // z = 0
        case 1: return n * row + i;             // z = n
        case 2: return i * row;                 // x = 0
        default: return i * row + n;            // x = n
      }
    };
    for (let e = 0; e < 4; e++) {
      for (let i = 0; i < n; i++) {
        const a = edge(e, i), b = edge(e, i + 1);
        const sa = skirtStart + e * row + i, sb = sa + 1;
        if (e === 0 || e === 3) idx.push(a, b, sa, b, sb, sa);
        else idx.push(a, sa, b, b, sa, sb);
      }
    }
    return new THREE.BufferAttribute(new Uint32Array(idx), 1);
  }

  _buildChunk(node) {
    const n = this.n, row = n + 1, size = LEAF << node.level, step = size / n;
    const gw = n + 3;
    const H = new Float32Array(gw * gw);
    for (let j = 0; j < gw; j++) {
      const wz = node.z0 + (j - 1) * step;
      for (let i = 0; i < gw; i++) H[j * gw + i] = heightAt(node.x0 + (i - 1) * step, wz);
    }
    const vcount = row * row + 4 * row;
    const pos = new Float32Array(vcount * 3);
    const nor = new Float32Array(vcount * 3);
    const bio = new Float32Array(vcount);
    let minH = Infinity, maxH = -Infinity;
    for (let j = 0; j < row; j++) {
      for (let i = 0; i < row; i++) {
        const k = j * row + i;
        const h = H[(j + 1) * gw + i + 1];
        pos[k * 3] = i * step; pos[k * 3 + 1] = h; pos[k * 3 + 2] = j * step;
        const dx = (H[(j + 1) * gw + i + 2] - H[(j + 1) * gw + i]) / (2 * step);
        const dz = (H[(j + 2) * gw + i + 1] - H[j * gw + i + 1]) / (2 * step);
        const il = 1 / Math.hypot(dx, 1, dz);
        nor[k * 3] = -dx * il; nor[k * 3 + 1] = il; nor[k * 3 + 2] = -dz * il;
        bio[k] = h > 3 ? forestMask(node.x0 + i * step, node.z0 + j * step) : 0;
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    const skirt = size * 0.045 + 6;
    const edgeIdx = (e, i) => (e === 0 ? i : e === 1 ? n * row + i : e === 2 ? i * row : i * row + n);
    for (let e = 0; e < 4; e++) {
      for (let i = 0; i < row; i++) {
        const s = edgeIdx(e, i), k = row * row + e * row + i;
        pos[k * 3] = pos[s * 3]; pos[k * 3 + 1] = pos[s * 3 + 1] - skirt; pos[k * 3 + 2] = pos[s * 3 + 2];
        nor[k * 3] = nor[s * 3]; nor[k * 3 + 1] = nor[s * 3 + 1]; nor[k * 3 + 2] = nor[s * 3 + 2];
        bio[k] = bio[s];
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('aBiome', new THREE.BufferAttribute(bio, 1));
    geo.setIndex(this.index);
    const half = size / 2;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(half, (minH + maxH) / 2, half), Math.hypot(half * 1.42, (maxH - minH) / 2 + skirt));
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, minH - skirt, 0), new THREE.Vector3(size, maxH, size));
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(node.x0, 0, node.z0);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.visible = false;
    const chunk = { mesh, trees: [], level: node.level };
    if (node.level <= this.treeLevels && maxH > 6) this._buildTrees(node, chunk, pos, nor, bio, step);
    this.group.add(mesh);
    return chunk;
  }

  _buildTrees(node, chunk, pos, nor, bio, step) {
    const n = this.n, row = n + 1, size = LEAF << node.level;
    const keep = node.level === 0 ? 1.0 : node.level === 1 ? 0.5 : 0.24;
    const scaleUp = node.level === 0 ? 1.0 : node.level === 1 ? 1.25 : 1.6;
    const i0 = Math.ceil(node.x0 / TREE_CELL), i1 = Math.ceil((node.x0 + size) / TREE_CELL);
    const j0 = Math.ceil(node.z0 / TREE_CELL), j1 = Math.ceil((node.z0 + size) / TREE_CELL);
    const con = [], brd = [];
    let dev = false;
    for (const a of airports) if (Math.abs(a.x - node.x0 - size / 2) < 2600 + size && Math.abs(a.z - node.z0 - size / 2) < 2600 + size) dev = true;
    for (const c of cities) if (Math.abs(c.x - node.x0 - size / 2) < c.radius * 1.2 + size && Math.abs(c.z - node.z0 - size / 2) < c.radius * 1.2 + size) dev = true;
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const hsh = hash2(i, j);
        if (hsh > keep) continue;
        const r1 = hash2(i + 7919, j - 104729), r2 = hash2(i - 31337, j + 271);
        const wx = (i + r1 * 0.9) * TREE_CELL, wz = (j + r2 * 0.9) * TREE_CELL;
        const lx = (wx - node.x0) / step, lz = (wz - node.z0) / step;
        if (lx < 0 || lz < 0 || lx >= n || lz >= n) continue;
        const gx = Math.floor(lx), gz = Math.floor(lz), fx = lx - gx, fz = lz - gz;
        const k00 = gz * row + gx, k10 = k00 + 1, k01 = k00 + row, k11 = k01 + 1;
        const b = (bio[k00] * (1 - fx) + bio[k10] * fx) * (1 - fz) + (bio[k01] * (1 - fx) + bio[k11] * fx) * fz;
        if (b < 0.42 + r1 * 0.4) continue;
        if (nor[k00 * 3 + 1] < 0.86) continue;
        // match the triangle split used by the mesh so trees sit on the surface
        let h;
        const h00 = pos[k00 * 3 + 1], h10 = pos[k10 * 3 + 1], h01 = pos[k01 * 3 + 1], h11 = pos[k11 * 3 + 1];
        if (fx + fz <= 1) h = h00 + (h10 - h00) * fx + (h01 - h00) * fz;
        else h = h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
        if (h < 6 || h > 1000) continue;
        if (dev && this._developed(wx, wz)) continue;
        const t = { x: wx - node.x0, y: h - 0.3, z: wz - node.z0, r: r2, s: scaleUp };
        if (h > 420 + r1 * 260) con.push(t); else (r2 > 0.78 ? con : brd).push(t);
      }
    }
    const make = (list, geo, baseH, tint) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, this.treeMat, list.length);
      const d = this._dummy, c = this._color;
      for (let k = 0; k < list.length; k++) {
        const t = list[k];
        const s = baseH * (0.7 + t.r * 0.7) * t.s;
        d.position.set(t.x, t.y, t.z);
        d.rotation.set(0, t.r * 40, 0);
        d.scale.set(s * (0.85 + ((t.r * 7) % 1) * 0.4), s, s * (0.85 + ((t.r * 13) % 1) * 0.4));
        d.updateMatrix();
        im.setMatrixAt(k, d.matrix);
        const v = (t.r * 5) % 1;
        c.setRGB(tint[0] * (0.7 + v * 0.6), tint[1] * (0.75 + v * 0.45), tint[2] * (0.7 + v * 0.5));
        im.setColorAt(k, c);
      }
      im.position.copy(chunk.mesh.position);
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.visible = false;
      this.group.add(im);
      chunk.trees.push(im);
    };
    make(con, this.treeGeo.conifer, 19, [0.05, 0.13, 0.055]);
    make(brd, this.treeGeo.broadleaf, 15, [0.085, 0.18, 0.045]);
  }

  _developed(x, z) {
    for (const a of airports) {
      const dx = x - a.x, dz = z - a.z;
      const u = dx * a.cos + dz * a.sin, v = -dx * a.sin + dz * a.cos;
      if (Math.abs(u) < 2000 && v > -420 && v < 760) return true;
    }
    for (const c of cities) if (Math.hypot(x - c.x, z - c.z) < c.radius * 1.1) return true;
    return false;
  }

  _select(cam, out) {
    const r0x = Math.floor((cam.x - VIEW) / ROOT), r1x = Math.floor((cam.x + VIEW) / ROOT);
    const r0z = Math.floor((cam.z - VIEW) / ROOT), r1z = Math.floor((cam.z + VIEW) / ROOT);
    const alt = Math.max(0, cam.y - 300) * 0.75;
    const visit = (x0, z0, level) => {
      const size = LEAF << level;
      const dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + size));
      const dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + size));
      const d = Math.hypot(dx, dz, alt);
      if (level > 0 && d < size * this.K) {
        const h = size / 2;
        visit(x0, z0, level - 1); visit(x0 + h, z0, level - 1);
        visit(x0, z0 + h, level - 1); visit(x0 + h, z0 + h, level - 1);
      } else {
        out.set(level + ':' + x0 + ':' + z0, { x0, z0, level, d });
      }
    };
    for (let rz = r0z; rz <= r1z; rz++) for (let rx = r0x; rx <= r1x; rx++) visit(rx * ROOT, rz * ROOT, LEVELS - 1);
  }

  _dispose(chunk) {
    this.group.remove(chunk.mesh);
    chunk.mesh.geometry.setIndex(null);
    chunk.mesh.geometry.dispose();
    for (const t of chunk.trees) { this.group.remove(t); t.dispose(); }
  }

  // budgetMs: time allowed for building this frame (Infinity = finish now)
  update(cam, budgetMs = 5) {
    if (!this.pending) {
      if (this._lastCam.distanceToSquared(cam) < 30 * 30 && this.chunks.size) return;
      this._lastCam.copy(cam);
      const want = new Map();
      this._select(cam, want);
      const build = [];
      for (const [k, node] of want) if (!this.chunks.has(k)) { node.key = k; build.push(node); }
      let changed = build.length > 0;
      if (!changed) for (const k of this.chunks.keys()) if (!want.has(k)) { changed = true; break; }
      if (!changed) return;
      build.sort((a, b) => b.d - a.d); // pop() takes nearest first
      this.pending = want;
      this.toBuild = build;
      this.built = new Map();
    }
    const t0 = performance.now();
    while (this.toBuild.length) {
      const node = this.toBuild.pop();
      this.built.set(node.key, this._buildChunk(node));
      if (performance.now() - t0 > budgetMs) break;
    }
    if (this.toBuild.length === 0) {
      for (const [k, ch] of this.chunks) if (!this.pending.has(k)) { this._dispose(ch); this.chunks.delete(k); }
      for (const [k, ch] of this.built) {
        ch.mesh.visible = true;
        for (const t of ch.trees) t.visible = true;
        this.chunks.set(k, ch);
      }
      this.pending = null;
      this.built = null;
    }
  }
}
