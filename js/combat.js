// The simulation emits events for the renderer and sound system. Distances are in metres.
import { Vector3, MathUtils } from 'three';
import { airports, cities, heightAt } from './world/worldgen.js';

export const MISSIONS = [
  { name: 'Coastal Watch', type: 'Intercept', heading: Math.PI, offset: -4800, altitude: 1150, time: 0, level: 'Easy',
    brief: 'Intercept the lead fighter, then take out its wingmen over the Halden coast.',
    waves: [['fighter'], ['fighter', 'fighter']] },
  { name: 'Red Horizon', type: 'Base defense', heading: -1.02, offset: 900, altitude: 1850, time: 2, level: 'Medium',
    brief: 'Stop both strike jets before they reach Saddle Ridge. Then clear the escort.',
    waves: [['strike', 'strike', 'escort']] },
  { name: 'Nightfall', type: 'Dogfight', heading: 1.65, offset: -3100, altitude: 1280, time: 4, level: 'Hard',
    brief: 'Clear the night patrol above Vesper, then hunt down the ace. Expect decoy flares.',
    waves: [['fighter', 'fighter'], ['ace']] },
];
const V = Vector3, clamp = MathUtils.clamp;
const angle = a => Math.atan2(Math.sin(a), Math.cos(a));
const forward = h => new V(Math.sin(h), 0, -Math.cos(h));
const nose = b => new V(0, 0, -1).applyQuaternion(b.quat);
const gunSpeed = 990;

// Predict the intersection with a moving target, including inherited launch velocity.
export function lead(from, target, speed, inherited = new V()) {
  const offset = target.pos.clone().sub(from), dv = target.vel.clone().sub(inherited);
  const a = speed * speed - dv.lengthSq(), b = offset.dot(dv);
  const t = a > 0 ? (b + Math.sqrt(b * b + a * offset.lengthSq())) / a : 0;
  return offset.addScaledVector(dv, t).normalize();
}

// Closest approach over a whole step, so fast rounds cannot skip through a target.
export function crosses(round, target, dt, radius) {
  const delta = round.pos.clone().sub(target.pos);
  const dv = round.vel.clone().sub(target.vel);
  const t = clamp(-delta.dot(dv) / Math.max(1, dv.lengthSq()), -dt, 0);
  return delta.addScaledVector(dv, t).lengthSq() <= radius * radius;
}

export class Sortie {
  constructor(index, body, emit) {
    this.index = index;
    this.mission = MISSIONS[index];
    this.body = body;
    this.emit = emit;
    this.enemies = [];
    this.rounds = [];
    this.time = this.wave = this.kills = this.score = this.lock = 0;
    this.hp = 100;
    this.missiles = 4;
    this.flares = 5;
    this.gunDelay = this.launchDelay = this.flareDelay = this.attackDelay = this.heat = 0;
    this.result = null;
    const base = [airports[0], airports[1], cities[3]][index];
    this.base = new V(base.x, 1300, base.z);
    const { heading, offset, altitude } = this.mission;
    const start = this.base.clone().addScaledVector(forward(heading), offset);
    start.y = Math.max(altitude, heightAt(start.x, start.z) + 600);
    body.place(start, heading, 205);
    body.spool = body.throttle = 0.64;
    body.gearDown = false;
    body.gearPos = 0;
    this.spawnWave();
  }

  spawnWave() {
    const b = this.body;
    const h = b.heading + (this.wave ? 1.15 : 0);
    const group = this.mission.waves[this.wave++];
    group.forEach((role, i) => {
      const first = this.index === 0 && this.wave === 1;
      const ace = role === 'ace', strike = role === 'strike';
      const range = first ? 1550 : strike ? 5100 + i * 1200 : role === 'escort' ? 3500 : 2950 + 420 * i;
      const side = first ? 45 : ace ? 1050 : [-480, this.wave > 1 ? 2350 : 730, 1380][i];
      const pos = b.pos.clone().addScaledVector(forward(h), range).addScaledVector(forward(h + Math.PI / 2), side);
      pos.y = Math.max(pos.y + (first ? 12 : i * 220 - 90), heightAt(pos.x, pos.z) + 360);
      const heading = first ? h + 0.18 : h + Math.PI;
      const speed = first ? 153 : strike ? 116 : ace ? 210 : 172;
      const enemy = {
        role, pos, heading, speed, vel: forward(heading).multiplyScalar(speed),
        bank: 0, hp: ace ? 180 : 100, decoy: ace, side: i % 2 ? -1 : 1,
        gunDelay: 0, age: 0, run: first ? 6 : 0, cooldown: 3 + i * 2, evade: 0,
        id: this.kills + i + 1, model: strike ? 'boar' : 'zmey',
      };
      this.enemies.push(enemy);
      this.emit('spawn', enemy);
    });
    this.select(this.enemies[0]);
    this.nextWave = 0;
  }

  select(enemy) {
    this.target = enemy;
    this.lock = 0;
  }

  get incoming() {
    return this.rounds.find(r => r.target === this.body);
  }

  get remaining() {
    const strikes = this.enemies.filter(e => e.role === 'strike');
    return Math.min(...strikes.map(e => (e.pos.distanceTo(this.base) - 450) / e.speed));
  }

  // Optional bank-to-turn guidance. Feed the same limited controls as a pilot.
  steer(input) {
    const b = this.body, target = this.target;
    this.assisting = input.track && target && !b.onGround;
    if (!this.assisting) return input;
    const aim = lead(b.pos, target, gunSpeed, b.vel);
    const headingError = angle(Math.atan2(aim.x, -aim.z) - b.heading);
    const right = new V(1, 0, 0).applyQuaternion(b.quat);
    const up = new V(0, 1, 0).applyQuaternion(b.quat);
    const bank = Math.atan2(-right.y, up.y);
    const desired = clamp(headingError * 2.8, -1.37, 1.37);
    const roll = clamp(angle(desired - bank) * 1.1 + b.omega.z * 0.18, -1, 1);
    const ahead = b.pos.clone().addScaledVector(b.vel, 3);
    const danger = Math.min(b.agl, ahead.y - heightAt(ahead.x, ahead.z)) < 280;
    const vertical = Math.asin(aim.y) - Math.asin(clamp(b.vel.y / Math.max(1, b.speed), -1, 1));
    const pitch = danger ? 0.95 : clamp(vertical * 2.3 + Math.sin(bank) * headingError * 1.4, -0.65, 1);
    return { roll: danger ? clamp(-bank, -1, 1) : roll, pitch,
      yaw: clamp(headingError * 0.9, -0.35, 0.35), throttleRate: input.throttleRate,
      throttleSet: input.throttleSet, brake: input.brake };
  }

  update(dt, input) {
    if (this.result) return;
    this.time += dt;
    for (const key of ['gunDelay','launchDelay','flareDelay','attackDelay']) this[key] = Math.max(0, this[key] - dt);
    this.heat = Math.max(0, this.heat - dt * 0.33);
    if (this.heat < 0.23) this.hot = false;
    if (input.take('cycle') && this.enemies.length > 1)
      this.select(this.enemies[(this.enemies.indexOf(this.target) + 1) % this.enemies.length]);
    if (input.take('flare')) this.flare();
    for (const e of this.enemies) this.flyEnemy(e, dt);
    if (this.enemies.some(e => crosses(e, this.body, dt, 11))) {
      this.hp = 0;
      this.result = 'Midair collision';
      return;
    }
    this.weapons(input, dt);
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const r = this.rounds[i];
      if (this.advance(r, dt)) {
        this.emit('remove', r);
        this.rounds.splice(i, 1);
      }
    }
    if (this.hp <= 0) this.result = 'Shot down';
    else if (this.remaining <= 0) this.result = 'Strike aircraft reached Saddle Ridge';
    else if (!this.enemies.length) {
      if (this.wave === this.mission.waves.length) {
        this.result = 'complete';
        this.score += this.hp * 5 + Math.max(0, 900 - Math.floor(this.time * 6));
      } else if (!this.nextWave) this.nextWave = this.time + 3;
      else if (this.time >= this.nextWave) this.spawnWave();
    }
  }

  flyEnemy(e, dt) {
    const b = this.body, strike = e.role === 'strike', ace = e.role === 'ace';
    const offset = (strike ? this.base : b.pos).clone().sub(e.pos);
    const d = offset.length();
    e.age += dt;
    e.cooldown -= dt;
    e.gunDelay -= dt;
    // Accelerate in a stern chase so a bandit can rejoin a fast player.
    if (!strike && d > 2000 && e.vel.dot(b.vel) > 0) {
      e.speed = Math.min(ace ? 355 : 335, e.speed + 9 * dt);
    } else if (!strike && d < 1800) {
      e.speed = Math.max(ace ? 210 : 160, e.speed - 12 * dt);
    }
    e.evade -= dt;
    e.run -= dt;
    if (!strike && e.run <= 0 && (d < 380 || (d < 1600 && e.age > 12 + e.id))) {
      e.run = ace ? 6.5 : 5;
      e.side *= -1;
      e.age = 0;
    }
    let err = angle(Math.atan2(offset.x, -offset.z) - e.heading);
    if (!strike && e.run > 0) err = 0.06 * e.side;
    if (!strike && e.evade > 0) err = e.side * 1.2;
    const limit = ace ? 0.29 : strike ? 0.16 : 0.24;
    const turn = clamp(err * 1.3, -limit, limit);
    e.heading += turn * dt;
    e.bank += (Math.atan(turn * e.speed / 9.81) - e.bank) * Math.min(1, dt * 3);
    const dir = forward(e.heading);
    const ahead = e.pos.clone().addScaledVector(dir, e.speed * 4);
    const floor = Math.max(heightAt(ahead.x, ahead.z), heightAt(e.pos.x, e.pos.z)) + 300;
    const altitude = strike ? this.base.y : Math.max(680, b.pos.y + Math.sin(e.age * 0.45) * (ace ? 320 : 100) * e.side);
    const vs = clamp((Math.max(floor, altitude) - e.pos.y) * 0.36, -52, 72);
    e.vel.copy(dir).multiplyScalar(Math.sqrt(e.speed ** 2 - vs ** 2));
    e.vel.y = vs;
    e.pos.addScaledVector(e.vel, dt);
    e.pos.y = Math.max(e.pos.y, heightAt(e.pos.x, e.pos.z) + 60);
    if (!strike && e.gunDelay <= 0 && e.evade < 0 && d > 220 && d < 950 &&
        dir.dot(offset.clone().normalize()) > 0.968) {
      e.gunDelay = ace ? 1.3 : 2;
      const aim = lead(e.pos, b, gunSpeed, e.vel).multiplyScalar(gunSpeed).add(e.vel);
      for (let i = -1; i <= 1; i++) {
        const pos = e.pos.clone().addScaledVector(dir, i * 32);
        const round = { gun: true, hostile: true, pos, vel: aim.clone(), life: 1.1 };
        this.rounds.push(round);
        this.emit('gun', round);
      }
    }
    if (!strike && !this.attackDelay && e.cooldown <= 0 && d > 950 && d < 4300 &&
        dir.dot(offset.normalize()) > 0.91 && e.evade < 0) {
      this.launch(e, b, e.pos.clone(), dir);
      e.cooldown = ace ? 7 : 12;
      this.attackDelay = 5;
    }
  }

  weapons(input, dt) {
    const b = this.body, target = this.target, dir = nose(b);
    const fire = input.take('missile');
    let assist = false;
    if (target) {
      const offset = target.pos.clone().sub(b.pos);
      const dist = offset.length();
      const tracked = dist < 4500 && dist > 180 && dir.dot(offset.normalize()) > 0.86;
      const prev = this.lock;
      this.lock = tracked ? Math.min(1, this.lock + dt / 0.85) : 0;
      if (this.lock === 1 && prev < 1) this.emit('locked');
      this.aim = lead(b.pos, target, gunSpeed, b.vel);
      assist = dist < 1450 && dir.dot(this.aim) > 0.997;
      if (fire && this.lock === 1 && this.missiles && !this.launchDelay) {
        const rail = b.info.wingtips[1 - this.missiles % 2].clone().multiplyScalar(this.missiles > 2 ? 0.58 : 1);
        rail.y -= 0.5;
        this.launch(b, target, rail.applyQuaternion(b.quat).add(b.pos), dir);
        this.missiles--;
        this.launchDelay = 1.25;
        this.lock = 0;
        target.evade = 2.4;
      } else if (fire) this.emit('notice', !this.missiles ? 'Missiles depleted' : this.launchDelay ? 'Launcher cycling' : 'Hold target in the lock cone');
    }
    if (input.gun && !this.gunDelay && !this.hot) {
      const pos = b.pos.clone().addScaledVector(dir, 7);
      const vel = (assist ? this.aim : dir).clone().multiplyScalar(gunSpeed).add(b.vel);
      const round = { pos, vel, life: 1.45, gun: true };
      this.rounds.push(round);
      this.emit('gun', round);
      this.gunDelay = 0.06;
      this.heat += 0.057;
      if (this.heat >= 1) this.hot = true;
    }
  }

  launch(source, target, pos, dir) {
    const hostile = target === this.body;
    const r = { pos, vel: dir.clone().multiplyScalar(source.vel.length() + 135),
      hostile, target, life: hostile ? 10 : 12 };
    this.rounds.push(r);
    this.emit('launch', r);
  }

  flare() {
    if (!this.flares || this.flareDelay) return;
    this.flares--;
    this.flareDelay = 2.5;
    this.emit('flare', this.body);
    for (const r of this.rounds) {
      if (r.target === this.body && r.pos.distanceTo(this.body.pos) < 1900) {
        r.target = null;
        r.life = 1.5;
        this.emit('notice', 'Missile evaded');
      }
    }
  }

  advance(r, dt) {
    r.life -= dt;
    const t = r.target;
    if (t && t.hp <= 0) return true;
    if (t) {
      const speed = Math.min(r.hostile ? 530 : 790, r.vel.length() + 250 * dt);
      const want = lead(r.pos, t, speed);
      const turn = (r.hostile ? 0.42 : 1.65) * dt;
      const error = r.vel.angleTo(want);
      r.vel.normalize().lerp(want, Math.min(1, turn / Math.max(error, 0.001))).setLength(speed);
      const d = r.pos.distanceTo(t.pos);
      if (t.decoy && d < 900) {
        t.decoy = false;
        this.emit('flare', t);
        this.emit('notice', 'Ace deployed flares');
        return true;
      }
    }
    r.pos.addScaledVector(r.vel, dt);
    if (r.life <= 0 || r.pos.y < Math.max(0, heightAt(r.pos.x, r.pos.z))) return true;
    if (r.gun) {
      if (r.hostile) {
        if (!crosses(r, this.body, dt, 10)) return false;
        this.hp = Math.max(0, this.hp - 4);
        this.emit('damage', this.body);
        return true;
      }
      const victim = this.enemies.find(e => crosses(r, e, dt, 18));
      if (!victim) return false;
      this.hit(victim, 25);
      return true;
    }
    if (!t) return false;
    if (crosses(r, t, dt, 32)) {
      if (r.hostile) {
        this.hp = Math.max(0, this.hp - 35);
        this.emit('damage', this.body);
      } else this.hit(t, 100);
      return true;
    }
    return r.vel.dot(t.pos.clone().sub(r.pos)) < 0;
  }

  hit(e, damage) {
    e.hp -= damage;
    if (e.hp > 0) return this.emit('hit', e);
    this.kills++;
    const points = (e.role === 'ace' ? 1800 : 1000) + (damage === 25 ? 350 : 0);
    this.score += points;
    this.enemies.splice(this.enemies.indexOf(e), 1);
    if (this.target === e) this.select(this.enemies[0]);
    this.emit('kill', e);
    this.emit('notice', 'Splash ' + String(e.id).padStart(2, '0') + '   +' + points);
  }
}
