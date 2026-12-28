import * as THREE from 'three';
import { buildAircraft, animateModel, makeMissileMesh } from './aircraft/models.js';

// Reuse aircraft and projectile meshes across waves and retries.
export class Battlefield {
  constructor(scene, effects, audio) {
    this.scene = scene;
    this.fx = effects;
    this.audio = audio;
    this.pool = new Map();
    this.tracer = new THREE.BoxGeometry(0.18, 0.18, 21);
    this.glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(10, 4, 0.8) });
    this.active = new Map();
    this.fading = [];
  }

  add(entity, kind) {
    if (!this.pool.has(kind)) this.pool.set(kind, []);
    let item = this.pool.get(kind).pop();
    if (!item) {
      if (kind === 'gun') item = { group: new THREE.Mesh(this.tracer, this.glow) };
      else if (kind === 'launch') item = { group: makeMissileMesh() };
      else item = buildAircraft(kind, 'enemy');
      item.kind = kind;
    }
    if (kind === 'launch') item.trail = this.fx.addTrail({ max: 140, width: 0.85, grow: 7, life: 3, minDist: 8, opacity: 0.75 });
    this.scene.add(item.group);
    this.active.set(entity, item);
  }

  remove(entity) {
    const item = this.active.get(entity);
    this.scene.remove(item.group);
    if (item.trail) this.fading.push({ trail: item.trail, left: 3 });
    this.pool.get(item.kind).push(item);
    this.active.delete(entity);
  }

  clear() {
    for (const entity of this.active.keys()) this.remove(entity);
    for (const f of this.fading) this.fx.removeTrail(f.trail);
    this.fading.length = 0;
    this.fx.shake = this.fx.fire.count = this.fx.smoke.count = 0;
    for (const f of this.fx.flashes) { f.t = 1; f.light.visible = false; }
  }

  event(type, e, camera, mission) {
    const fx = this.fx;
    switch (type) {
      case 'spawn': this.add(e, e.model); break;
      case 'remove': this.remove(e); break;
      case 'launch':
        this.add(e, type);
        if (!e.hostile) fx.shake = Math.max(fx.shake, 0.18);
        break;
      case 'gun':
        this.add(e, type);
        if (e.hostile) return;
        fx.shake = Math.max(fx.shake, 0.09);
        fx.flash(e.pos, 60);
        break;
      case 'hit':
        fx.explosion(e.pos, 0.18);
        mission.hitTime = mission.time;
        break;
      case 'kill':
        fx.explosion(e.pos, 2.8, camera.position);
        this.remove(e);
        break;
      case 'damage':
        if (mission.time - mission.damageTime < 0.12) return;
        mission.damageTime = mission.time;
        fx.shake = 0.88;
        fx.explosion(e.pos, 0.65);
        break;
      case 'flare':
        for (let i = 0; i < 22; i++) {
          const v = e.vel.clone().multiplyScalar(0.56);
          v.x += 115 * Math.cos(i * 2.4);
          v.z += 115 * Math.sin(i * 2.4);
          fx.fire.spawn({ ...e.pos, vx: v.x, vy: v.y - 15 - Math.random() * 75, vz: v.z,
            life: 1.8, drag: 0.55, grav: 9, s0: 4.5, s1: 1, c0: [15, 8, 3, 1], c1: [5, 1, 0.1, 0] });
          fx.smokePuff(e.pos, v, 1.5, false, 1.6);
        }
        break;
      case 'notice':
        mission.notice = e;
        mission.noticeUntil = mission.time + 1.9;
        break;
    }
    this.audio.combat(type, e?.hostile);
  }

  update(dt, time, night, mission, model) {
    for (const [e, item] of this.active) {
      const g = item.group;
      g.position.copy(e.pos);
      if (e.model) {
        g.rotation.set(Math.asin(e.vel.y / e.speed), -e.heading, -e.bank, 'YXZ');
        animateModel(item, { gear: 0, throttle: 0.94, ab: e.evade > 0 ? 1 : 0.27, pitch: 0, roll: e.bank, time, night }, dt);
        if (e.hp < 100) this.fx.smokePuff(e.pos, e.vel, 2.6, true);
      } else {
        g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), e.vel.clone().normalize());
        if (!e.gun) {
          item.trail.emit(e.pos, 1);
          this.fx.fire.spawn({ ...e.pos, life: 0.09, s0: 4, s1: 0.6, c0: [13, 6, 1, 1], c1: [5, 1, 0.2, 0] });
        }
      }
    }
    for (let i = this.fading.length - 1; i >= 0; i--) {
      if ((this.fading[i].left -= dt) <= 0) this.fx.removeTrail(this.fading.splice(i, 1)[0].trail);
    }
    // Kestrel rail order is right outer, right inner, left outer, left inner.
    model.parts.missiles.forEach((m, i) => { m.visible = mission.missiles >= [2, 4, 1, 3][i]; });
    if (mission.hp < 40) this.fx.smokePuff(mission.body.pos, mission.body.vel, 1.5, true, 1.4);
  }
}
