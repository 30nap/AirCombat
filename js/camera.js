// Camera rig: chase (with mouse orbit), cockpit and fly-by views.
import * as THREE from 'three';
import { heightAt } from './world/worldgen.js';

export const VIEWS = ['chase', 'cockpit', 'flyby'];
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _o = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.view = 'chase';
    this.q = new THREE.Quaternion();
    this.flybyPos = new THREE.Vector3();
    this.flybyTimer = 0;
    this.baseFov = 62;
    this.shakeT = 0;
    this.heightFactor = 1;
  }

  next() {
    this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length];
    this.flybyTimer = 0;
    this.snapFov = true;
    return this.view;
  }

  snap(body) {
    this.q.copy(body.quat);
    this.heightFactor = body.onGround ? 0.8 : 1.55;
  }

  update(dt, body, info, look, shake, crashed) {
    const cam = this.camera;
    let fov = this.baseFov;
    if (this.view === 'cockpit' && !crashed) {
      cam.position.copy(info.pilotEye).applyQuaternion(body.quat).add(body.pos);
      _e.set(look.pitch * 0.8, look.yaw, 0, 'YXZ');
      cam.quaternion.copy(body.quat).multiply(_q.setFromEuler(_e));
      fov = 72;
    } else if (this.view === 'flyby' && !crashed) {
      this.flybyTimer -= dt;
      if (this.flybyTimer <= 0 || this.flybyPos.distanceTo(body.pos) > 900 + info.camDist * 12) {
        // park the camera ahead of the aircraft, off to one side
        _v.copy(body.vel);
        if (_v.lengthSq() < 4) _v.set(0, 0, -1).applyQuaternion(body.quat).multiplyScalar(30);
        const lead = Math.min(3.2, 300 / Math.max(_v.length(), 20));
        this.flybyPos.copy(body.pos).addScaledVector(_v, lead);
        _o.set(_v.z, 0, -_v.x).normalize().multiplyScalar((Math.random() < 0.5 ? -1 : 1) * (info.camDist * 1.2 + 10));
        this.flybyPos.add(_o);
        this.flybyPos.y += (Math.random() - 0.4) * info.camDist;
        const gy = Math.max(0, heightAt(this.flybyPos.x, this.flybyPos.z));
        if (this.flybyPos.y < gy + 2.5) this.flybyPos.y = gy + 2.5;
        this.flybyTimer = 7;
      }
      cam.position.copy(this.flybyPos);
      cam.lookAt(body.pos);
      const d = cam.position.distanceTo(body.pos);
      fov = THREE.MathUtils.clamp((Math.atan((info.radius * 2.2) / Math.max(d, 1)) * 2 * 180) / Math.PI, 13, 55);
    } else {
      // chase: the rig lags the aircraft's attitude so manoeuvres read on screen
      const lag = 1 - Math.exp(-dt * (crashed ? 0.6 : 5.2));
      this.q.slerp(body.quat, lag);
      _e.set(look.pitch - 0.02, look.yaw, 0, 'YXZ');
      _q.copy(this.q).multiply(new THREE.Quaternion().setFromEuler(_e));
      const dist = info.camDist * look.zoom * (crashed ? 2.2 : 1);
      const lift = THREE.MathUtils.smoothstep(body.agl, 1, 24);
      this.heightFactor += (0.8 + lift * 0.75 - this.heightFactor) * (1 - Math.exp(-dt * 3));
      _o.set(0, info.camHeight * this.heightFactor * look.zoom, dist).applyQuaternion(_q);
      cam.position.copy(body.pos).add(_o);
      cam.quaternion.copy(_q);
      // gentle downward tilt keeps the aircraft below the horizon line
      cam.rotateX(-0.085);
      const speedK = THREE.MathUtils.clamp(body.speed / 320, 0, 1);
      fov = this.baseFov + speedK * 10 + body.ab * 5;
    }
    // never go underground
    const gy = Math.max(0, heightAt(cam.position.x, cam.position.z));
    if (cam.position.y < gy + 1.6) cam.position.y = gy + 1.6;
    if (shake > 0.001) {
      this.shakeT += dt * 40;
      const s = shake * (this.view === 'cockpit' ? 0.012 : 0.02);
      cam.rotateX(Math.sin(this.shakeT * 1.7) * s);
      cam.rotateY(Math.cos(this.shakeT * 1.3) * s);
      cam.rotateZ(Math.sin(this.shakeT * 2.1) * s * 0.6);
    }
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov += (fov - cam.fov) * (this.snapFov ? 1 : Math.min(1, dt * 3));
      this.snapFov = false;
      cam.updateProjectionMatrix();
    }
  }
}
