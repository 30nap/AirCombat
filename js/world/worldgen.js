// Procedural world definition: height function, airports, cities.
import { simplex, fbm, ridged, smoothstep, mulberry32 } from '../noise.js';

export const SEA_LEVEL = 0;
export const RUNWAY_HALF_LEN = 1250;
export const RUNWAY_HALF_WID = 28;

export const airports = []; // {name, code, x, z, alt, cos, sin, heading}
export const cities = [];   // {name, x, z, alt, radius}

function landMaskAt(x, z) {
  const c = fbm(x / 15000 + 3.1, z / 15000 - 1.7, 4);
  return smoothstep(-0.26, 0.16, c);
}
function mountainMaskAt(x, z) {
  return smoothstep(0.05, 0.6, fbm(x / 10000 + 40.5, z / 10000 - 77.2, 3));
}

// Terrain before airports / cities are flattened in.
export function rawHeight(x, z) {
  const land = landMaskAt(x, z);
  const mtn = mountainMaskAt(x, z) * land * land;
  let h = -140 + land * 175;
  h += fbm(x / 2600 - 5.5, z / 2600 + 8.3, 4) * 55 * (0.25 + land);
  if (mtn > 0.001) {
    const r = ridged(x / 5600 + 1.3, z / 5600 + 9.7, 6);
    h += mtn * Math.pow(r, 1.2) * 3400;
  }
  h += fbm(x / 340 + 21, z / 340 - 13, 3) * (5 + mtn * 30) * smoothstep(-30, 20, h);
  return h;
}

function boxSdf(u, v, hu, hv) {
  const du = Math.abs(u) - hu, dv = Math.abs(v) - hv;
  const ox = Math.max(du, 0), oy = Math.max(dv, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(du, dv), 0);
}

export function heightAt(x, z) {
  let h = rawHeight(x, z);
  for (let i = 0; i < airports.length; i++) {
    const a = airports[i];
    const dx = x - a.x, dz = z - a.z;
    if (Math.abs(dx) > 4200 || Math.abs(dz) > 4200) continue;
    const u = dx * a.cos + dz * a.sin;
    const v = -dx * a.sin + dz * a.cos;
    const d = boxSdf(u, v - 120, 1750, 560);
    const w = 1 - smoothstep(0, 1100, d);
    h += (a.alt - h) * w;
  }
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    const dx = x - c.x, dz = z - c.z;
    const r2 = dx * dx + dz * dz;
    const R = c.radius * 1.9;
    if (r2 > R * R) continue;
    const w = (1 - smoothstep(c.radius * 0.85, R, Math.sqrt(r2))) * 0.94;
    h += (c.alt - h) * w;
  }
  return h;
}

export function forestMask(x, z) {
  return smoothstep(-0.05, 0.3, fbm(x / 1900 + 71, z / 1900 - 33, 3) + simplex(x / 260, z / 260) * 0.18);
}

// Local (u along runway, v across) coordinates relative to an airport
export function airportLocal(a, x, z) {
  const dx = x - a.x, dz = z - a.z;
  return { u: dx * a.cos + dz * a.sin, v: -dx * a.sin + dz * a.cos };
}
export function airportWorld(a, u, v) {
  return { x: a.x + u * a.cos - v * a.sin, z: a.z + u * a.sin + v * a.cos };
}

function roughness(x, z, r) {
  let mn = Infinity, mx = -Infinity;
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const h = rawHeight(x + i * r, z + j * r);
      if (h < mn) mn = h;
      if (h > mx) mx = h;
    }
  }
  return { mn, mx };
}

function farFromAll(x, z, minDist) {
  for (const a of airports) if (Math.hypot(a.x - x, a.z - z) < minDist) return false;
  for (const c of cities) if (Math.hypot(c.x - x, c.z - z) < minDist) return false;
  return true;
}

const AIRPORT_NAMES = [
  ['Port Halden', 'PHD'], ['Saddle Ridge', 'SDR'], ['Cape Lorne', 'CLN'], ['Vesper Bay', 'VSB'], ['Kestrel Field', 'KSF'], ['Northwatch', 'NWT'],
];
const CITY_NAMES = ['Halden', 'Marlow', 'Lorne', 'Vesper'];

export function generateWorld() {
  airports.length = 0;
  cities.length = 0;
  const rnd = mulberry32(90210);

  // Airports: random candidates in a slowly widening disc, kept if they sit on flat-ish lowland.
  let guard = 0;
  while (airports.length < AIRPORT_NAMES.length && guard++ < 40000) {
    const R = Math.sqrt(rnd()) * Math.min(52000, 7000 + guard * 6);
    const ang = rnd() * Math.PI * 2;
    const x = Math.cos(ang) * R, z = Math.sin(ang) * R;
    const h = rawHeight(x, z);
    if (h < 14 || h > 260) continue;
    if (!farFromAll(x, z, 11000)) continue;
    const { mn, mx } = roughness(x, z, 700);
    if (mn < 4 || mx - mn > 150) continue;
    if (airports.length < 2) {
      // the first fields sit on a proper landmass so there is room for a town and some countryside
      let land = 0;
      for (let k = 0; k < 16; k++) {
        const hh = rawHeight(x + Math.cos(k * 0.3927) * 5500, z + Math.sin(k * 0.3927) * 5500);
        if (hh > 8 && hh < 500) land++;
      }
      if (land < 9) continue;
    }
    const heading = rnd() * Math.PI;
    const [name, code] = AIRPORT_NAMES[airports.length];
    airports.push({ name, code, x, z, alt: Math.max(16, (mn + mx) * 0.5), heading, cos: Math.cos(heading), sin: Math.sin(heading) });
  }

  // Cities: gentle lowland a few km from an airfield, tried airport by airport so the home field gets one first.
  for (const a of airports) {
    if (cities.length >= CITY_NAMES.length) break;
    for (let tries = 0; tries < 900; tries++) {
      const ang = rnd() * Math.PI * 2;
      const R = 4800 + rnd() * 3600;
      const x = a.x + Math.cos(ang) * R, z = a.z + Math.sin(ang) * R;
      const h = rawHeight(x, z);
      if (h < 10 || h > 260) continue;
      if (!farFromAll(x, z, 4700)) continue;
      const { mn, mx } = roughness(x, z, 300);
      if (mn < -6 || mx - mn > 170) continue;
      cities.push({ name: CITY_NAMES[cities.length], x, z, alt: Math.max(10, (mn + mx) * 0.5), radius: 700 + rnd() * 350 });
      break;
    }
  }
}

// ---- city block layout shared by the terrain shader (roads) and scenery (buildings) ----
export const CITY_BLOCK = 96;
export const CITY_ROAD = 16;

const buildingIndex = new Map(); // "cx,cz" grid of 64 m cells -> list of buildings

export function registerBuilding(b) {
  const r = Math.max(b.hw, b.hd) + 4;
  for (let gx = Math.floor((b.x - r) / 64); gx <= Math.floor((b.x + r) / 64); gx++) {
    for (let gz = Math.floor((b.z - r) / 64); gz <= Math.floor((b.z + r) / 64); gz++) {
      const k = gx + ',' + gz;
      let l = buildingIndex.get(k);
      if (!l) buildingIndex.set(k, (l = []));
      l.push(b);
    }
  }
}
export function clearBuildings() { buildingIndex.clear(); }

// Highest obstacle top at a point (0 when nothing there). Buildings are axis-aligned boxes.
export function obstacleTopAt(x, z, margin = 3) {
  const l = buildingIndex.get(Math.floor(x / 64) + ',' + Math.floor(z / 64));
  if (!l) return -Infinity;
  let top = -Infinity;
  for (let i = 0; i < l.length; i++) {
    const b = l[i];
    if (Math.abs(x - b.x) < b.hw + margin && Math.abs(z - b.z) < b.hd + margin && b.top > top) top = b.top;
  }
  return top;
}
