// Shared atmosphere: sky colours, aerial-perspective fog, sun/moon light, time of day.
import * as THREE from 'three';
import { tileableNoise } from '../noise.js';

// ---- shared uniforms (same {value} objects are handed to every material) ----
export const atmo = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },     // where the sun disc / glow sits
  uLightDir: { value: new THREE.Vector3(0, 1, 0) },   // direction of the key light (sun or moon)
  uLightCol: { value: new THREE.Color(1, 1, 1) },
  uHorizonCol: { value: new THREE.Color(0.6, 0.7, 0.8) },
  uZenithCol: { value: new THREE.Color(0.1, 0.25, 0.6) },
  uSunGlowCol: { value: new THREE.Color(1, 0.8, 0.5) },
  uSunDiscCol: { value: new THREE.Color(10, 9, 7) },
  uAmbientCol: { value: new THREE.Color(0.4, 0.5, 0.6) },
  uFogParams: { value: new THREE.Vector3(0.00004, 1 / 2600, 0.985) }, // density, height falloff, max
  uStars: { value: 0 },
  uTime: { value: 0 },
  uNoiseTex: { value: null },
  uNormalTex: { value: null },
};

export const ATMO_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uLightDir;
uniform vec3 uLightCol;
uniform vec3 uHorizonCol;
uniform vec3 uZenithCol;
uniform vec3 uSunGlowCol;
uniform vec3 uAmbientCol;
uniform vec3 uFogParams;

vec3 atmoSky(vec3 d) {
  float sd = max(dot(d, uSunDir), 0.0);
  float y = max(d.y, 0.0);
  vec3 hz = uHorizonCol + uSunGlowCol * (0.22 * pow(sd, 5.0) + 0.55 * pow(sd, 40.0));
  vec3 zen = uZenithCol + uSunGlowCol * 0.12 * pow(sd, 12.0);
  float t = 1.0 - exp(-y * 3.6);
  return mix(hz, zen, t);
}

float atmoFogAmount(vec3 rel, float camY) {
  float dist = length(rel);
  float dy = rel.y / max(dist, 1e-3);
  float k = dy * uFogParams.y;
  float e = clamp(-dist * k, -40.0, 40.0);
  float integ = abs(k) < 1e-6 ? dist : (1.0 - exp(e)) / k;
  float od = uFogParams.x * exp(-uFogParams.y * max(camY, 0.0)) * integ;
  return min(1.0 - exp(-od), uFogParams.z);
}

vec3 applyAtmosphere(vec3 col, vec3 rel, float camY) {
  float f = atmoFogAmount(rel, camY);
  return mix(col, atmoSky(normalize(rel)), f);
}
`;

// ---- patch three's built-in fog chunks so every standard material gets our fog ----
THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogViewPos;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogViewPos = mvPosition.xyz;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogViewPos;
  ${ATMO_GLSL}
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  {
    vec3 fogRel = (vec4(vFogViewPos, 0.0) * viewMatrix).xyz;
    gl_FragColor.rgb = applyAtmosphere(gl_FragColor.rgb, fogRel, cameraPosition.y);
  }
#endif`;

export function injectAtmo(shader) {
  for (const k in atmo) shader.uniforms[k] = atmo[k];
}
// default hook for every built-in material that does not define its own
THREE.Material.prototype.onBeforeCompile = function (shader) { injectAtmo(shader); };

// ---- procedural tileable textures used by terrain, water, clouds, sky ----
export function buildNoiseTextures() {
  const S = 512;
  const a = tileableNoise(S, 4, 7, 11);
  const b = tileableNoise(S, 8, 6, 23);
  const c = tileableNoise(S, 32, 4, 37);
  const d = tileableNoise(S, 2, 8, 53);
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = a[i] * 255;
    data[i * 4 + 1] = b[i] * 255;
    data[i * 4 + 2] = c[i] * 255;
    data[i * 4 + 3] = d[i] * 255;
  }
  const noiseTex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.anisotropy = 8;
  noiseTex.needsUpdate = true;

  // normal map derived from a wave-like height field
  const h = tileableNoise(S, 8, 6, 71);
  const nd = new Uint8Array(S * S * 4);
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 6.0;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 6.0;
      const il = 1 / Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      nd[i] = (-dx * il * 0.5 + 0.5) * 255;
      nd[i + 1] = (-dy * il * 0.5 + 0.5) * 255;
      nd[i + 2] = (il * 0.5 + 0.5) * 255;
      nd[i + 3] = h[y * S + x] * 255;
    }
  }
  const normalTex = new THREE.DataTexture(nd, S, S, THREE.RGBAFormat);
  normalTex.wrapS = normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.generateMipmaps = true;
  normalTex.anisotropy = 8;
  normalTex.needsUpdate = true;

  atmo.uNoiseTex.value = noiseTex;
  atmo.uNormalTex.value = normalTex;
}

// ---- time of day presets (linear colour) ----
const c = (r, g, b) => new THREE.Color(r, g, b);
export const TIMES = [
  {
    id: 'morning', name: 'Morning',
    sunElev: 15, sunAz: 151, moon: false,
    zenith: c(0.045, 0.175, 0.43), horizon: c(0.4, 0.52, 0.64), glow: c(1.0, 0.62, 0.30),
    light: c(1.0, 0.78, 0.52), lightI: 3.3, ambient: c(0.42, 0.50, 0.62), env: 0.85,
    exposure: 0.92, fog: 0.000042, stars: 0, disc: c(40, 30, 18),
  },
  {
    id: 'day', name: 'Midday',
    sunElev: 52, sunAz: 160, moon: false,
    zenith: c(0.065, 0.20, 0.56), horizon: c(0.56, 0.70, 0.86), glow: c(0.9, 0.8, 0.62),
    light: c(1.0, 0.96, 0.88), lightI: 3.1, ambient: c(0.45, 0.56, 0.72), env: 0.9,
    exposure: 0.85, fog: 0.000032, stars: 0, disc: c(50, 46, 38),
  },
  {
    id: 'sunset', name: 'Golden hour',
    sunElev: 5.5, sunAz: 262, moon: false,
    zenith: c(0.07, 0.13, 0.36), horizon: c(0.72, 0.48, 0.32), glow: c(1.5, 0.55, 0.14),
    light: c(1.0, 0.60, 0.32), lightI: 2.5, ambient: c(0.40, 0.38, 0.50), env: 0.85,
    exposure: 1.0, fog: 0.000055, stars: 0, disc: c(45, 22, 7),
  },
  {
    id: 'dusk', name: 'Dusk',
    sunElev: -5, sunAz: 268, moon: true, moonElev: 38, moonAz: 120,
    zenith: c(0.012, 0.022, 0.075), horizon: c(0.16, 0.13, 0.20), glow: c(0.95, 0.28, 0.08),
    light: c(0.55, 0.65, 0.95), lightI: 0.5, ambient: c(0.13, 0.15, 0.26), env: 0.9,
    exposure: 1.25, fog: 0.00005, stars: 0.7, disc: c(0, 0, 0),
  },
  {
    id: 'night', name: 'Moonlit night',
    sunElev: -40, sunAz: 300, moon: true, moonElev: 46, moonAz: 150,
    zenith: c(0.004, 0.008, 0.026), horizon: c(0.022, 0.032, 0.06), glow: c(0.05, 0.07, 0.12),
    light: c(0.55, 0.68, 1.0), lightI: 0.42, ambient: c(0.05, 0.065, 0.12), env: 1.0,
    exposure: 1.5, fog: 0.00004, stars: 1, disc: c(3.2, 3.4, 4.0),
  },
];

function dirFrom(elevDeg, azDeg, out) {
  const e = THREE.MathUtils.degToRad(elevDeg), a = THREE.MathUtils.degToRad(azDeg);
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}

export class Sky {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.timeIndex = 1;
    this.exposure = 1;
    this.envIntensity = 1;
    this.nightFactor = 0;

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 10; sc.far = 4000;
    scene.add(this.sun, this.sun.target);

    const skyMat = new THREE.ShaderMaterial({
      uniforms: { ...atmo },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        ${ATMO_GLSL}
        uniform vec3 uSunDiscCol;
        uniform float uStars;
        uniform float uTime;
        uniform sampler2D uNoiseTex;
        varying vec3 vDir;
        float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = atmoSky(d);
          float sd = dot(d, uSunDir);
          // sun / moon disc with soft limb
          float disc = smoothstep(0.99985, 0.99996, sd);
          col += uSunDiscCol * disc;
          col += uSunGlowCol * pow(max(sd, 0.0), 350.0) * 1.6;
          // high cirrus layer
          if (d.y > 0.02) {
            vec2 uv = d.xz / (d.y + 0.12) * 0.11 + vec2(uTime * 0.0006, 0.0);
            float n1 = texture2D(uNoiseTex, uv * vec2(0.6, 1.7)).r;
            float n2 = texture2D(uNoiseTex, uv * vec2(2.3, 5.1) + 0.37).g;
            float ci = smoothstep(0.52, 0.86, n1 * 0.72 + n2 * 0.42);
            ci *= smoothstep(0.02, 0.25, d.y) * 0.5;
            vec3 cirrusCol = uAmbientCol * 0.55 + uLightCol * (0.28 + 0.5 * pow(max(sd, 0.0), 6.0));
            col = mix(col, cirrusCol, ci);
          }
          // stars
          if (uStars > 0.0 && d.y > -0.05) {
            vec3 sp = d * 190.0;
            vec3 g = floor(sp);
            float h = hash(g);
            float core = 1.0 - smoothstep(0.0, 0.16 + 0.2 * fract(h * 37.0), length(fract(sp) - 0.5));
            float st = step(0.985, h) * core * (0.65 + 0.35 * sin(uTime * 2.0 + h * 400.0));
            col += mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), fract(h * 91.0)) * st * uStars * 2.4 * smoothstep(-0.02, 0.25, d.y);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1000;
    scene.add(this.dome);

    // separate scene for the environment map
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(this.dome.geometry, skyMat);
    this.envDome.scale.setScalar(100);
    this.envScene.add(this.envDome);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;

    scene.fog = new THREE.FogExp2(0xffffff, 0.00001); // only enables USE_FOG; our chunks do the work
    this.cur = null;
    this.setTime(this.timeIndex, true);
  }

  setTime(index, instant = false) {
    if (this.cur && this.timeIndex === index && this.blend === 1) return;
    this.timeIndex = (index + TIMES.length) % TIMES.length;
    this.target = TIMES[this.timeIndex];
    if (instant || !this.cur) {
      this.cur = this._clone(this.target);
      this._apply();
      // The mission menu is static. Delay GPU environment capture until a 3D view is visible.
      this.needsEnv = true;
      this.blend = 1;
    } else {
      this.from = this._clone(this.cur);
      this.blend = 0;
      this._envTimer = 0;
    }
  }

  _clone(t) {
    const o = { ...t };
    for (const k of ['zenith', 'horizon', 'glow', 'light', 'ambient', 'disc']) o[k] = t[k].clone();
    o.sunDir = dirFrom(t.sunElev, t.sunAz, new THREE.Vector3());
    o.lightDir = t.moon ? dirFrom(t.moonElev, t.moonAz, new THREE.Vector3()) : o.sunDir.clone();
    return o;
  }

  _apply() {
    const s = this.cur;
    atmo.uSunDir.value.copy(s.moon && s.sunElev < -20 ? s.lightDir : s.sunDir);
    atmo.uLightDir.value.copy(s.lightDir);
    atmo.uLightCol.value.copy(s.light).multiplyScalar(s.lightI);
    atmo.uHorizonCol.value.copy(s.horizon);
    atmo.uZenithCol.value.copy(s.zenith);
    atmo.uSunGlowCol.value.copy(s.glow);
    atmo.uSunDiscCol.value.copy(s.disc);
    atmo.uAmbientCol.value.copy(s.ambient);
    atmo.uFogParams.value.x = s.fog;
    atmo.uStars.value = s.stars;
    this.sun.color.copy(s.light);
    this.sun.intensity = s.lightI;
    this.exposure = s.exposure;
    this.envIntensity = s.env;
    this.nightFactor = THREE.MathUtils.clamp(s.stars, 0, 1);
    this.scene.environmentIntensity = s.env;
  }

  _updateEnv() {
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 1000);
    this.scene.environment = this.envRT.texture;
    if (old) old.dispose();
  }

  update(dt, focus) {
    if (this.needsEnv) { this._updateEnv(); this.needsEnv = false; }
    atmo.uTime.value += dt;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 2.5);
      const t = this.blend * this.blend * (3 - 2 * this.blend);
      const a = this.from, b = this._clone(this.target), s = this.cur;
      for (const k of ['zenith', 'horizon', 'glow', 'light', 'ambient', 'disc']) s[k].copy(a[k]).lerp(b[k], t);
      for (const k of ['lightI', 'env', 'exposure', 'fog', 'stars']) s[k] = a[k] + (b[k] - a[k]) * t;
      s.sunDir.copy(a.sunDir).lerp(b.sunDir, t).normalize();
      s.lightDir.copy(a.lightDir).lerp(b.lightDir, t).normalize();
      s.moon = t > 0.5 ? b.moon : a.moon;
      s.sunElev = a.sunElev + (b.sunElev - a.sunElev) * t;
      this._apply();
      this._envTimer -= dt;
      if (this._envTimer <= 0 || this.blend >= 1) { this._updateEnv(); this._envTimer = 0.3; }
    }
    // keep the shadow frustum centred on the focus object
    const L = atmo.uLightDir.value;
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(L, 1500);
    this.sun.target.updateMatrixWorld();
  }
}
