// Flight dynamics: lift / drag / thrust from angle of attack and dynamic pressure, alpha-command pitch,
// rate-command roll, weathervane yaw, plus simple wheel-on-ground handling.
import * as THREE from 'three';
import { heightAt, airports, obstacleTopAt } from './world/worldgen.js';

const G = 9.81;
const RHO0 = 1.225;
const _qi = new THREE.Quaternion();
const _vl = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _lift = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _vh = new THREE.Vector3();
const _dq = new THREE.Quaternion();
const _eul = new THREE.Euler(0, 0, 0, 'YXZ');
const _n = new THREE.Vector3();

export function airDensity(alt) { return RHO0 * Math.exp(-Math.max(alt, 0) / 9000); }

export function onPavement(x, z) {
  for (const a of airports) {
    const dx = x - a.x, dz = z - a.z;
    if (Math.abs(dx) > 2000 || Math.abs(dz) > 2000) continue;
    const u = dx * a.cos + dz * a.sin, v = -dx * a.sin + dz * a.cos;
    if (Math.abs(u) < 1262 && Math.abs(v) < 36) return true;
    if (Math.abs(u) < 1262 && v > 20 && v < 205) return true;
    if (Math.abs(u) < 470 && v > 200 && v < 460) return true;
  }
  return false;
}

export class FlightBody {
  constructor(spec, info) {
    this.spec = spec;
    this.info = info;
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.omega = new THREE.Vector3(); // body rates: x pitch-up, y yaw-left, z roll-left
    this.throttle = 0;
    this.spool = 0;
    this.gearDown = true;
    this.gearPos = 1;
    this.flaps = 0;
    this.flapPos = 0;
    this.brake = 0;
    this.onGround = false;
    this.crashed = false;
    this.crashReason = '';
    this.g = 1;
    this.alpha = 0;
    this.beta = 0;
    this.speed = 0;
    this.ias = 0;
    this.mach = 0;
    this.stall = 0;
    this.ab = 0;
    this.agl = 0;
    this.groundY = 0;
    this.rough = 0;
    this.time = 0;
    this.clA = (spec.clMax - spec.cl0) / spec.aStall;
    this.qRef = 0.5 * RHO0 * spec.vRef * spec.vRef;
    this.touchdown = null; // set for one frame when the wheels meet the ground
  }

  place(pos, heading, speed, pitch = 0) {
    this.pos.copy(pos);
    _eul.set(pitch, -heading, 0, 'YXZ');
    this.quat.setFromEuler(_eul);
    this.speed = speed;
    this.groundY = Math.max(0, heightAt(pos.x, pos.z));
    this.agl = pos.y - this.groundY - this.info.gearH;
    this.vel.set(0, 0, -1).applyQuaternion(this.quat).multiplyScalar(speed);
    this.omega.set(0, 0, 0);
    this.crashed = false;
    this.onGround = false;
    this.stall = 0;
  }

  get heading() {
    _fwd.set(0, 0, -1).applyQuaternion(this.quat);
    return (Math.atan2(_fwd.x, -_fwd.z) + Math.PI * 2) % (Math.PI * 2);
  }

  update(dt, ctrl) {
    this.touchdown = null;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps && !this.crashed; i++) this._step(h, ctrl);
  }

  _crash(reason) {
    this.crashed = true;
    this.crashReason = reason;
  }

  _step(dt, c) {
    const s = this.spec;
    this.time += dt;
    // --- slow systems
    this.throttle = THREE.MathUtils.clamp(this.throttle + c.throttleRate * dt * 0.55, 0, 1);
    if (c.throttleSet !== undefined && c.throttleSet !== null) this.throttle = c.throttleSet;
    // A cold turbine takes longer to respond than one already near military power.
    const response = s.type === 'prop' ? 12 : this.throttle < this.spool ? 2.4 : 1.15 + 2.2 * this.spool;
    this.spool += (this.throttle - this.spool) * (1 - Math.exp(-response * dt));
    const gearTarget = s.fixedGear ? 1 : this.gearDown ? 1 : 0;
    this.gearPos += THREE.MathUtils.clamp(gearTarget - this.gearPos, -dt / 2.2, dt / 2.2);
    this.flapPos += THREE.MathUtils.clamp(this.flaps / 2 - this.flapPos, -dt / 2.5, dt / 2.5);
    this.brake = c.brake ? 1 : 0;

    _qi.copy(this.quat).invert();
    _fwd.set(0, 0, -1).applyQuaternion(this.quat);
    _up.set(0, 1, 0).applyQuaternion(this.quat);
    _right.set(1, 0, 0).applyQuaternion(this.quat);
    const speed = this.vel.length();
    _vl.copy(this.vel).applyQuaternion(_qi);
    const fs = Math.max(-_vl.z, 0.5);
    const alpha = Math.atan2(-_vl.y, fs);
    const beta = Math.atan2(_vl.x, fs);
    const rho = airDensity(this.pos.y);
    const q = 0.5 * rho * speed * speed;
    const mach = speed / (340 - Math.min(this.pos.y, 11000) * 0.004);
    const flapCl = s.flapCl * this.flapPos;

    // --- lift coefficient with stall
    let cl = s.cl0 + flapCl + this.clA * alpha;
    const aS = s.aStall, aN = -s.aStall * 0.75;
    let stall = 0;
    if (alpha > aS) {
      stall = THREE.MathUtils.smoothstep(alpha, aS, aS + 0.22);
      cl = (s.cl0 + flapCl + this.clA * aS) * (1 - 0.5 * stall) * Math.max(0.2, Math.cos(alpha - aS));
    } else if (alpha < aN) {
      stall = THREE.MathUtils.smoothstep(-alpha, -aN, -aN + 0.22);
      cl = (s.cl0 + flapCl + this.clA * aN) * (1 - 0.5 * stall);
    }
    const sa = Math.sin(alpha), sb = Math.sin(beta);
    let cd = s.cd0 + s.kInd * cl * cl + this.gearPos * (s.fixedGear ? 0 : 0.018) + this.flapPos * 0.04
      + (this.brake && !this.onGround ? 0.06 : 0)
      + 1.4 * sa * sa * THREE.MathUtils.smoothstep(Math.abs(alpha), aS * 0.8, aS * 1.6) + 0.9 * sb * sb
      + 0.04 * THREE.MathUtils.smoothstep(mach, 0.86, 1.15);
    const S = s.wingArea, m = s.mass;

    // --- thrust
    let thrust = 0, ab = 0;
    const dens = Math.pow(rho / RHO0, 0.7);
    if (s.type === 'jet') {
      const dry = Math.min(this.spool / 0.9, 1);
      ab = s.abThrust ? THREE.MathUtils.clamp((this.spool - 0.9) / 0.1, 0, 1) : 0;
      const t0 = s.abThrust ? s.thrust * dry + (s.abThrust - s.thrust) * ab : s.thrust * this.spool;
      thrust = t0 * dens * Math.max(0.25, 1 - speed * s.lapse);
    } else {
      thrust = Math.min((s.power * s.propEff) / Math.max(speed, 15), s.staticThrust) * this.spool * dens;
    }
    this.ab += (ab - this.ab) * Math.min(1, dt * 6);

    // --- forces
    _acc.set(0, -G, 0);
    let liftAcc = 0;
    if (speed > 0.5) {
      _vh.copy(this.vel).multiplyScalar(1 / speed);
      _lift.crossVectors(_right, _vh);
      const ll = _lift.length();
      if (ll > 1e-4) {
        liftAcc = (q * S * cl) / m;
        _acc.addScaledVector(_lift, liftAcc / ll);
      }
      _acc.addScaledVector(_vh, -(q * S * cd) / m);
      _acc.addScaledVector(_right, -(q * S * 1.3 * beta) / m);
    }
    _acc.addScaledVector(_fwd, thrust / m);
    this.g = (_acc.x * _up.x + (_acc.y + G) * _up.y + _acc.z * _up.z) / G;

    // --- attitude control
    const auth = THREE.MathUtils.clamp(q / this.qRef, 0, 1);
    const nTrim = this.onGround ? 0 : Math.max(_up.y, 0);
    const qS = Math.max(q * S, 1);
    let aTrim = this.onGround ? 0 : THREE.MathUtils.clamp(((nTrim * m * G) / qS - s.cl0 - flapCl) / this.clA, -0.08, aS * 0.9);
    const aMax = s.fbw ? s.alphaMax : s.aStall * 1.2;
    let aCmd = c.pitch >= 0 ? aTrim + (aMax - aTrim) * c.pitch : aTrim + (aTrim + 0.2) * c.pitch;
    const aG = ((s.gLimit * m * G) / qS - s.cl0 - flapCl) / this.clA;
    const aGn = ((-0.35 * s.gLimit * m * G) / qS - s.cl0 - flapCl) / this.clA;
    aCmd = THREE.MathUtils.clamp(aCmd, Math.max(aGn, -0.25), Math.max(aG, 0.0));
    const ff = this.onGround ? 0 : (liftAcc - G * _up.y) / Math.max(speed, 40);
    let wx = THREE.MathUtils.clamp(7 * (aCmd - alpha), -s.pitchRate, s.pitchRate) * Math.max(auth, 0.04) + ff * auth;
    let wz = -c.roll * s.rollRate * auth;
    let wy = -c.yaw * s.yawRate * auth - 2.6 * beta * Math.max(auth, 0.05);
    if (stall > 0.2 && !this.onGround) {
      // wing drop and buffet when stalled
      wz += Math.sin(this.time * 2.3) * 0.9 * stall;
      wx -= 0.5 * stall;
    }
    if (this.onGround) {
      wz = 0;
      const sp = Math.min(1, speed / 10);
      wy = -c.yaw * (speed < 45 ? 0.55 : 0.2) * sp;
    }
    const resp = Math.min(1, dt * 7);
    this.omega.x += (wx - this.omega.x) * resp;
    this.omega.y += (wy - this.omega.y) * resp;
    this.omega.z += (wz - this.omega.z) * Math.min(1, dt * 9);

    const wl = this.omega.length();
    if (wl > 1e-6) {
      _n.copy(this.omega).multiplyScalar(1 / wl);
      _dq.setFromAxisAngle(_n, wl * dt);
      this.quat.multiply(_dq).normalize();
    }

    // --- integrate
    this.vel.addScaledVector(_acc, dt);
    this.pos.addScaledVector(this.vel, dt);

    // --- ground
    const gy = heightAt(this.pos.x, this.pos.z);
    const water = gy < 0.2;
    const surface = water ? 0 : gy;
    const gearOff = this.gearPos > 0.5 ? this.info.gearH : this.info.gearH * 0.45;
    const bottom = this.pos.y - gearOff;
    this.groundY = surface;
    this.agl = bottom - surface;
    const top = obstacleTopAt(this.pos.x, this.pos.z);
    if (top > -1e8 && this.pos.y - gearOff * 0.5 < top) return this._crash('Hit a building');

    if (bottom <= surface) {
      // terrain normal
      const e = 4;
      const hx = heightAt(this.pos.x + e, this.pos.z) - heightAt(this.pos.x - e, this.pos.z);
      const hz = heightAt(this.pos.x, this.pos.z + e) - heightAt(this.pos.x, this.pos.z - e);
      _n.set(-hx / (2 * e), 1, -hz / (2 * e)).normalize();
      if (water) _n.set(0, 1, 0);
      const vn = this.vel.dot(_n);
      _eul.setFromQuaternion(this.quat, 'YXZ');
      if (!this.onGround) {
        const sink = -vn;
        if (water) return this._crash('Ditched in the water');
        if (this.gearPos < 0.5) return this._crash('Landed with the gear up');
        if (sink > s.maxSink) return this._crash('Touched down too hard');
        if (Math.abs(_eul.z) > 0.5 || _eul.x < -0.22 || _eul.x > 0.6) return this._crash('Hit the ground');
        if (_n.y < 0.93 && speed > 30) return this._crash('Hit a slope');
        this.touchdown = { sink, speed };
      }
      if (_n.y < 0.86 && speed > 20) return this._crash('Hit a slope');
      this.onGround = true;
      this.pos.y = surface + gearOff;
      if (vn < 0) this.vel.addScaledVector(_n, -vn);
      // wheels: kill sideways slip, rolling resistance, brakes
      _right.set(1, 0, 0).applyQuaternion(this.quat);
      const side = this.vel.dot(_right);
      this.vel.addScaledVector(_right, -side * Math.min(1, dt * 9));
      const paved = onPavement(this.pos.x, this.pos.z);
      this.rough = paved ? 0 : Math.min(1, speed / 30);
      const mu = 0.018 + (paved ? 0 : 0.07) + this.brake * 0.45;
      const sp = this.vel.length();
      if (sp > 0.01) {
        const dec = Math.min(sp, mu * G * dt);
        this.vel.multiplyScalar((sp - dec) / sp);
      }
      if (!paved && speed > 75) return this._crash('Lost it on rough ground');
      // attitude: wings level, nose no lower than the gear allows
      const gp = (this.info.groundPitch || 0) * (1 - THREE.MathUtils.smoothstep(speed, 14, 32));
      _eul.z *= Math.exp(-dt * 10);
      if (_eul.x < gp) { _eul.x += Math.min(gp - _eul.x, dt * 1.2 + (gp - _eul.x) * dt * 8); if (this.omega.x < 0) this.omega.x = 0; }
      this.quat.setFromEuler(_eul);
      this.omega.z = 0;
    } else if (this.agl > 0.25) {
      this.onGround = false;
      this.rough = 0;
    }

    this.alpha = alpha;
    this.beta = beta;
    this.speed = speed;
    this.mach = mach;
    this.ias = speed * Math.sqrt(rho / RHO0);
    this.stall = stall;
  }
}
