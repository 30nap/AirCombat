// Ambient air traffic and the ring course.
import * as THREE from 'three';
import { airports, heightAt } from './world/worldgen.js';
import { buildAircraft, animateModel } from './aircraft/models.js';
import { mulberry32 } from './noise.js';

const _e = new THREE.Euler(0, 0, 0, 'YXZ');

class Flyer {
  constructor(scene, effects, id, variant, route, speed, alt, offset = null) {
    this.model = buildAircraft(id, 'player', variant);
    this.model.group.traverse((o) => { o.castShadow = false; });
    scene.add(this.model.group);
    this.route = route;
    this.wp = 0;
    this.speed = speed;
    this.alt = alt;
    this.offset = offset; // formation offset in the leader's frame
    this.pos = new THREE.Vector3(route[0].x, alt, route[0].z);
    this.heading = Math.atan2(route[1].x - route[0].x, -(route[1].z - route[0].z));
    this.bank = 0;
    this.pitch = 0;
    this.maxTurn = id === 'meridian' ? 0.035 : id === 'skylark' ? 0.09 : 0.12;
    this.trails = [];
    if (id === 'meridian') {
      for (const ex of this.model.info.exhaust) this.trails.push({ t: effects.addTrail({ max: 140, width: 2.5, grow: 16, life: 26, opacity: 0.42, minDist: 60 }), local: ex });
    }
    this.id = id;
  }

  update(dt, time, night, leader) {
    if (leader && this.offset) {
      // hold station on the leader
      const c = Math.cos(leader.heading), s = Math.sin(leader.heading);
      const o = this.offset;
      const tx = leader.pos.x + o.x * c - o.z * s, tz = leader.pos.z + o.x * s + o.z * c;
      this.pos.x += (tx - this.pos.x) * Math.min(1, dt * 2);
      this.pos.z += (tz - this.pos.z) * Math.min(1, dt * 2);
      this.pos.y += (leader.pos.y + o.y - this.pos.y) * Math.min(1, dt * 2);
      this.heading = leader.heading;
      this.bank += (leader.bank - this.bank) * Math.min(1, dt * 3);
      this.pitch = leader.pitch;
    } else {
      const w = this.route[this.wp];
      const dx = w.x - this.pos.x, dz = w.z - this.pos.z;
      if (dx * dx + dz * dz < 1500 * 1500) this.wp = (this.wp + 1) % this.route.length;
      const want = Math.atan2(dx, -dz);
      let d = want - this.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const turn = THREE.MathUtils.clamp(d * 0.6, -this.maxTurn, this.maxTurn);
      this.heading += turn * dt;
      const bankT = Math.atan((turn * this.speed) / 9.81);
      this.bank += (bankT - this.bank) * Math.min(1, dt * 0.8);
      // stay well clear of terrain ahead
      const ahead = heightAt(this.pos.x + Math.sin(this.heading) * 2500, this.pos.z - Math.cos(this.heading) * 2500);
      const targetAlt = Math.max(this.alt, ahead + 500);
      const vs = THREE.MathUtils.clamp((targetAlt - this.pos.y) * 0.08, -12, 14);
      this.pitch += (Math.atan2(vs, this.speed) - this.pitch) * Math.min(1, dt);
      this.pos.x += Math.sin(this.heading) * this.speed * dt;
      this.pos.z -= Math.cos(this.heading) * this.speed * dt;
      this.pos.y += vs * dt;
    }
    const g = this.model.group;
    g.position.copy(this.pos);
    _e.set(this.pitch, -this.heading, -this.bank, 'YXZ');
    g.quaternion.setFromEuler(_e);
    animateModel(this.model, { gear: 0, throttle: 0.7, ab: 0, rpm: 0.9, pitch: 0, roll: 0, time, night }, dt);
    for (const tr of this.trails) {
      const p = tr.local.clone().applyQuaternion(g.quaternion).add(this.pos);
      tr.t.emit(p, this.pos.y > 2400 ? 1 : 0);
    }
  }
}

export class Traffic {
  constructor(scene, effects) {
    this.flyers = [];
    const ap = airports;
    if (ap.length < 2) return;
    const pts = ap.map((a) => ({ x: a.x, z: a.z }));
    // airliners circulate between airports at cruise level
    this.flyers.push(new Flyer(scene, effects, 'meridian', 2, [pts[0], pts[1 % pts.length], pts[2 % pts.length], pts[3 % pts.length]], 215, 3300));
    this.flyers.push(new Flyer(scene, effects, 'meridian', 3, [pts[2 % pts.length], pts[0], pts[4 % pts.length], pts[1 % pts.length]], 225, 4100));
    this.flyers[1].pos.set(pts[2 % pts.length].x + 6000, 4100, pts[2 % pts.length].z - 4000);
    // a light aircraft doing circuits around the home field
    const h = ap[0];
    const circuit = [[2600, -1800], [2600, 1800], [-2600, 1800], [-2600, -1800]].map(([u, v]) => ({ x: h.x + u * h.cos - v * h.sin, z: h.z + u * h.sin + v * h.cos }));
    this.flyers.push(new Flyer(scene, effects, 'skylark', 1, circuit, 52, h.alt + 420));
    // a pair of fighters on a wide patrol
    const patrol = [[9000, 3000], [2000, 11000], [-9000, 4000], [-7000, -8000], [5000, -9000]].map(([x, z]) => ({ x: h.x + x, z: h.z + z }));
    const lead = new Flyer(scene, effects, 'kestrel', 0, patrol, 210, 1900);
    this.flyers.push(lead);
    const wing = new Flyer(scene, effects, 'kestrel', 0, patrol, 210, 1900, { x: 22, y: -3, z: 26 });
    wing.leader = lead;
    this.flyers.push(wing);
  }

  update(dt, time, night) {
    for (const f of this.flyers) f.update(dt, time, night, f.leader);
  }
}

// ---------------------------------------------------------------- ring course
export class RingCourse {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.rings = [];
    this.active = false;
    this.next = 0;
    this.time = 0;
    this.best = null;
    try { this.best = Number(localStorage.getItem('openskies.bestRing') || 0) || null; } catch { /* storage unavailable */ }
    this.finished = false;
    const rnd = mulberry32(2024);
    const a = airports[0];
    if (!a) return;
    let heading = Math.atan2(a.cos, -a.sin);
    let x = a.x + a.cos * 3200, z = a.z + a.sin * 3200, y = a.alt + 260;
    const geo = new THREE.TorusGeometry(46, 2.2, 10, 40);
    for (let i = 0; i < 14; i++) {
      const gy = Math.max(0, heightAt(x, z));
      y = THREE.MathUtils.clamp(y + (rnd() - 0.5) * 220, gy + 140, gy + 650);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.y = -heading;
      this.group.add(m);
      this.rings.push({ mesh: m, pos: m.position, normal: new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading)) });
      heading += (rnd() - 0.5) * 1.5;
      const step = 1300 + rnd() * 900;
      x += Math.sin(heading) * step; z -= Math.cos(heading) * step;
    }
    this.group.visible = false;
    this._prev = new THREE.Vector3();
  }

  start(playerPos) {
    this.active = true; this.next = 0; this.time = 0; this.finished = false; this.started = false;
    this.group.visible = true;
    this._prev.copy(playerPos);
    this._paint();
  }

  stop() { this.active = false; this.group.visible = false; }

  _paint() {
    this.rings.forEach((r, i) => {
      const m = r.mesh.material;
      if (i < this.next) { m.color.setRGB(0.1, 0.5, 0.2); m.opacity = 0.25; }
      else if (i === this.next) { m.color.setRGB(6, 3.2, 0.5); m.opacity = 1; }
      else { m.color.setRGB(0.5, 1.2, 1.6); m.opacity = 0.55; }
    });
  }

  // returns 'ring' | 'finish' | null
  update(dt, pos) {
    if (!this.active || this.finished) return null;
    if (this.started) this.time += dt;
    const r = this.rings[this.next];
    let out = null;
    const d0 = this._prev.clone().sub(r.pos).dot(r.normal), d1 = pos.clone().sub(r.pos).dot(r.normal);
    if (d0 < 0 !== d1 < 0) {
      const t = d0 / (d0 - d1);
      const hit = this._prev.clone().lerp(pos, t);
      if (hit.distanceTo(r.pos) < 50) {
        this.started = true;
        this.next++;
        out = 'ring';
        if (this.next >= this.rings.length) {
          this.finished = true;
          out = 'finish';
          if (!this.best || this.time < this.best) {
            this.best = this.time;
            try { localStorage.setItem('openskies.bestRing', String(this.time)); } catch { /* storage unavailable */ }
          }
        }
        this._paint();
      }
    }
    this._prev.copy(pos);
    const cur = this.rings[Math.min(this.next, this.rings.length - 1)];
    cur.mesh.scale.setScalar(1 + 0.04 * Math.sin(performance.now() * 0.006));
    return out;
  }

  get target() { return this.active && !this.finished ? this.rings[this.next].pos : null; }
}
