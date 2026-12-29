// Canvas HUD: tapes, flight-path marker, pitch ladder, moving map, warnings.
import { drawCombat } from './combatHud.js';
import * as THREE from 'three';
import { airports, cities } from './world/worldgen.js';

const FONT = '"Bahnschrift", "DIN Alternate", "Roboto Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const KT = 1.94384, FT = 3.28084;
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();

export class Hud {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.msg = null;
    this.msgT = 0;
    this.sub = null;
    this.color = '#eaf6ff';
    this.accent = '#ffc247';
    this.warn = '#ff5a45';
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.cv.width = Math.round(this.w * dpr); this.cv.height = Math.round(this.h * dpr);
    this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px';
    this.dpr = dpr;
    // scale the whole HUD down on small screens
    this.s = Math.max(0.62, Math.min(1.15, Math.min(this.w / 1280, this.h / 720)));
  }

  toast(text, sub = '', time = 3.5) { this.msg = text; this.sub = sub; this.msgT = time; }

  project(p, camera) {
    _v.copy(p).project(camera);
    return { x: (_v.x * 0.5 + 0.5) * this.w, y: (-_v.y * 0.5 + 0.5) * this.h, front: _v.z < 1 && _v.z > -1 };
  }

  draw(dt, st) {
    const { ctx, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!st) return;
    const s = this.s;
    ctx.lineWidth = 1.6 * s;
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(0,10,20,0.75)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 1;
    ctx.strokeStyle = ctx.fillStyle = this.color;
    const font = (px, weight = 500) => { ctx.font = `${weight} ${Math.round(px * s)}px ${FONT}`; };
    const b = st.body;

    if (st.view !== 'flyby') {
      if (!st.mission || w > 620) this._heading(ctx, w, s, font, b.heading, st);
      if ((!st.mission || w > 620) && !(st.touch && st.mission && h <= 560)) this._tapes(ctx, w, h, s, font, b);
      if (st.view === 'cockpit') this._ladder(ctx, w, h, s, font, st);
      this._markers(ctx, w, h, s, st);
      if (!st.mission) this._labels(ctx, s, font, st);
      if (!st.mission || (!st.touch && w > 620)) this._systems(ctx, w, h, s, font, st);
      this._map(ctx, w, h, s, font, st);
    }
    if (st.mission) drawCombat(this, st);
    this._warnings(ctx, w, h, s, font, st);
    this._rings(ctx, w, h, s, font, st);

    if (this.msgT > 0) {
      this.msgT -= dt;
      const a = Math.min(1, this.msgT * 2, (this.msgT > 0 ? 1 : 0));
      ctx.globalAlpha = Math.max(0, a);
      ctx.textAlign = 'center';
      ctx.fillStyle = this.color;
      font(30, 600);
      ctx.fillText(this.msg, w / 2, h * 0.24);
      if (this.sub) { font(17, 400); ctx.fillText(this.sub, w / 2, h * 0.24 + 28 * s); }
      ctx.globalAlpha = 1;
    }
  }

  _heading(ctx, w, s, font, heading, st) {
    const deg = (heading * 180) / Math.PI;
    const cx = w / 2, y = 34 * s, span = 150 * s, ppd = (span * 2) / 70;
    ctx.save();
    ctx.beginPath(); ctx.rect(cx - span, 0, span * 2, 70 * s); ctx.clip();
    ctx.textAlign = 'center';
    const start = Math.floor((deg - 36) / 5) * 5;
    for (let d = start; d <= deg + 36; d += 5) {
      const x = cx + (d - deg) * ppd;
      const major = d % 10 === 0;
      ctx.globalAlpha = 1 - Math.pow(Math.abs(x - cx) / span, 3);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + (major ? 9 : 5) * s); ctx.stroke();
      if (major) {
        const n = ((d % 360) + 360) % 360;
        const label = n === 0 ? 'N' : n === 90 ? 'E' : n === 180 ? 'S' : n === 270 ? 'W' : String(n / 10).padStart(2, '0');
        font(n % 90 === 0 ? 16 : 13, n % 90 === 0 ? 700 : 500);
        ctx.fillText(label, x, y - 6 * s);
      }
    }
    ctx.restore();
    ctx.beginPath(); ctx.moveTo(cx, y + 12 * s); ctx.lineTo(cx - 6 * s, y + 21 * s); ctx.lineTo(cx + 6 * s, y + 21 * s); ctx.closePath(); ctx.fill();
    font(15, 600); ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(((deg % 360) + 360) % 360)).padStart(3, '0') + '°', cx, y + 40 * s);
  }

  _tapes(ctx, w, h, s, font, b) {
    const cy = h / 2;
    const tape = (x, value, step, pxPer, align, unit, big) => {
      const half = 110 * s;
      ctx.save();
      ctx.beginPath(); ctx.rect(x - 70 * s, cy - half, 140 * s, half * 2); ctx.clip();
      const v0 = Math.floor((value - half / pxPer) / step) * step;
      for (let v = v0; v <= value + half / pxPer; v += step) {
        const y = cy - (v - value) * pxPer;
        const major = Math.round(v / step) % 5 === 0;
        ctx.globalAlpha = (1 - Math.pow(Math.abs(y - cy) / half, 3)) * 0.85;
        const dir = align === 'left' ? 1 : -1;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dir * (major ? 12 : 6) * s, y); ctx.stroke();
        if (major && v >= 0 && Math.abs(y - cy) > 20 * s) {
          font(12); ctx.textAlign = align === 'left' ? 'left' : 'right'; ctx.textBaseline = 'middle';
          ctx.fillText(String(v), x + dir * 17 * s, y);
        }
      }
      ctx.restore();
      // readout box
      ctx.textBaseline = 'middle';
      const bw = 86 * s, bh = 32 * s, bx = align === 'left' ? x - bw - 6 * s : x + 6 * s;
      ctx.save();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.fillStyle = 'rgba(6,16,26,0.55)';
      ctx.beginPath(); ctx.roundRect(bx, cy - bh / 2, bw, bh, 5 * s); ctx.fill();
      ctx.restore();
      ctx.beginPath(); ctx.roundRect(bx, cy - bh / 2, bw, bh, 5 * s); ctx.stroke();
      font(21, 600); ctx.textAlign = 'right';
      ctx.fillText(big, bx + bw - 8 * s, cy + 1);
      font(11, 500); ctx.textAlign = align === 'left' ? 'right' : 'left'; ctx.globalAlpha = 0.8;
      ctx.fillText(unit, align === 'left' ? bx + bw : bx, cy - bh / 2 - 10 * s);
      ctx.globalAlpha = 1;
      ctx.textBaseline = 'alphabetic';
    };
    const kt = b.ias * KT, ft = b.pos.y * FT;
    const xl = Math.max(110 * s, w * 0.2), xr = Math.min(w - 110 * s, w * 0.8);
    tape(xl, kt, 10, 2.2 * s, 'left', 'Speed, kt', String(Math.round(kt)));
    tape(xr, ft, 100, 0.22 * s, 'right', 'Altitude, ft', String(Math.round(ft / 10) * 10));
    // sub-readouts
    font(13); ctx.globalAlpha = 0.9;
    ctx.textAlign = 'right';
    ctx.fillText('Mach ' + b.mach.toFixed(2), xl - 8 * s, h / 2 + 38 * s);
    ctx.fillText('G ' + b.g.toFixed(1), xl - 8 * s, h / 2 + 56 * s);
    ctx.fillText('AoA ' + ((b.alpha * 180) / Math.PI).toFixed(0) + '°', xl - 8 * s, h / 2 + 74 * s);
    ctx.textAlign = 'left';
    const vs = b.vel.y * FT * 60;
    ctx.fillText((vs >= 0 ? '▲ ' : '▼ ') + Math.abs(Math.round(vs / 10) * 10) + ' ft/min', xr + 8 * s, h / 2 + 38 * s);
    ctx.fillText('Radar alt ' + Math.max(0, Math.round((b.agl * FT) / 10) * 10) + ' ft', xr + 8 * s, h / 2 + 56 * s);
    ctx.globalAlpha = 1;
  }

  _ladder(ctx, w, h, s, font, st) {
    // pitch ladder for the cockpit view, drawn from the camera's own attitude
    const cam = st.camera;
    const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ');
    const pitch = e.x, roll = e.z;
    const ppr = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-roll);
    ctx.textBaseline = 'middle';
    font(12);
    for (let d = -90; d <= 90; d += 5) {
      const y = Math.tan(pitch - (d * Math.PI) / 180) * ppr;
      if (Math.abs(y) > h * 0.36) continue;
      ctx.globalAlpha = 0.8 * (1 - Math.pow(Math.abs(y) / (h * 0.36), 4));
      if (d === 0) {
        ctx.beginPath(); ctx.moveTo(-w * 0.32, y); ctx.lineTo(-40 * s, y); ctx.moveTo(40 * s, y); ctx.lineTo(w * 0.32, y); ctx.stroke();
      } else if (d % 10 === 0) {
        const len = 70 * s, gap = 34 * s, tick = d > 0 ? 7 * s : -7 * s;
        if (d < 0) ctx.setLineDash([7 * s, 5 * s]);
        ctx.beginPath();
        ctx.moveTo(-len, y + tick); ctx.lineTo(-len, y); ctx.lineTo(-gap, y);
        ctx.moveTo(len, y + tick); ctx.lineTo(len, y); ctx.lineTo(gap, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.textAlign = 'right'; ctx.fillText(String(Math.abs(d)), -len - 6 * s, y);
        ctx.textAlign = 'left'; ctx.fillText(String(Math.abs(d)), len + 6 * s, y);
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'alphabetic';
  }

  _markers(ctx, w, h, s, st) {
    const b = st.body, cam = st.camera;
    // nose reference
    _f.set(0, 0, -1).applyQuaternion(b.quat).multiplyScalar(2500).add(b.pos);
    const n = this.project(_f, cam);
    if (n.front) {
      ctx.beginPath();
      ctx.moveTo(n.x - 20 * s, n.y); ctx.lineTo(n.x - 8 * s, n.y); ctx.lineTo(n.x - 4 * s, n.y + 6 * s); ctx.lineTo(n.x, n.y); ctx.lineTo(n.x + 4 * s, n.y + 6 * s); ctx.lineTo(n.x + 8 * s, n.y); ctx.lineTo(n.x + 20 * s, n.y);
      ctx.stroke();
    }
    // flight path marker: where the aircraft is actually going
    if (b.speed > 15) {
      _f.copy(b.vel).normalize().multiplyScalar(2500).add(b.pos);
      const p = this.project(_f, cam);
      if (p.front) {
        ctx.strokeStyle = this.accent;
        ctx.beginPath(); ctx.arc(p.x, p.y, 7 * s, 0, Math.PI * 2);
        ctx.moveTo(p.x - 7 * s, p.y); ctx.lineTo(p.x - 18 * s, p.y);
        ctx.moveTo(p.x + 7 * s, p.y); ctx.lineTo(p.x + 18 * s, p.y);
        ctx.moveTo(p.x, p.y - 7 * s); ctx.lineTo(p.x, p.y - 14 * s);
        ctx.stroke();
        ctx.strokeStyle = this.color;
      }
    }
  }

  _labels(ctx, s, font, st) {
    const cam = st.camera, pos = st.body.pos;
    ctx.textAlign = 'center';
    for (const a of airports) {
      const d = Math.hypot(a.x - pos.x, a.z - pos.z);
      if (d < 2500 || d > 60000) continue;
      const p = this.project(_f.set(a.x, a.alt + 60, a.z), cam);
      if (!p.front || p.x < 0 || p.x > this.w || p.y < 120 * s || p.y > this.h) continue;
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 4 * s); ctx.lineTo(p.x - 5 * s, p.y - 12 * s); ctx.lineTo(p.x + 5 * s, p.y - 12 * s); ctx.closePath(); ctx.stroke();
      font(12, 600); ctx.fillText(a.name, p.x, p.y - 30 * s);
      font(11, 400); ctx.fillText((d / 1852).toFixed(1) + ' nm', p.x, p.y - 17 * s);
    }
    ctx.globalAlpha = 1;
  }

  _systems(ctx, w, h, s, font, st) {
    const b = st.body, spec = b.spec;
    let x = 26 * s, y = h - 30 * s;
    const bh = 130 * s, bw = 12 * s;
    if (st.touch) {
      // the on-screen slider already shows the throttle: keep only the read-outs, up in the corner
      x = 22 * s; y = 78 * s;
      font(15, 600); ctx.textAlign = 'left';
      ctx.fillStyle = b.ab > 0.05 ? '#ff8a3c' : this.color;
      ctx.fillText(b.ab > 0.05 ? 'Afterburner' : 'Throttle ' + Math.round(b.throttle * 100) + '%', x, 34 * s);
      ctx.fillStyle = this.color;
      x -= bw + 16 * s;
    } else {
    // throttle
    ctx.save(); ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = 'rgba(6,16,26,0.5)';
    ctx.beginPath(); ctx.roundRect(x, y - bh, bw, bh, 3 * s); ctx.fill();
    const abZone = spec.abThrust ? 0.1 : 0;
    if (abZone) { ctx.fillStyle = 'rgba(255,120,60,0.35)'; ctx.fillRect(x, y - bh, bw, bh * abZone); }
    ctx.fillStyle = b.ab > 0.05 ? '#ff8a3c' : this.accent;
    ctx.fillRect(x, y - bh * b.throttle, bw, bh * b.throttle);
    ctx.restore();
    ctx.beginPath(); ctx.roundRect(x, y - bh, bw, bh, 3 * s); ctx.stroke();
    font(12); ctx.textAlign = 'left';
    ctx.fillText('Throttle', x, y - bh - 24 * s);
    font(17, 600);
    ctx.fillText(b.ab > 0.05 ? 'Afterburner' : Math.round(b.throttle * 100) + '%', x, y - bh - 7 * s);
    }
    // status lamps
    const lamps = [];
    if (!spec.fixedGear) lamps.push(['Gear', b.gearPos > 0.95 ? 'down' : b.gearPos < 0.05 ? 'up' : 'moving', b.gearPos > 0.95]);
    lamps.push(['Flaps', ['up', 'take-off', 'landing'][b.flaps], b.flaps > 0]);
    lamps.push([b.onGround ? 'Brakes' : 'Airbrake', b.brake ? 'on' : 'off', b.brake > 0]);
    let lx = x + bw + 16 * s;
    for (const [name, val, on] of lamps) {
      font(11); ctx.globalAlpha = 0.75; ctx.fillStyle = this.color;
      ctx.fillText(name, lx, y - 20 * s);
      font(15, 600); ctx.globalAlpha = 1; ctx.fillStyle = on ? this.accent : this.color;
      ctx.fillText(val, lx, y - 3 * s);
      lx += Math.max(ctx.measureText(val).width, 44 * s) + 20 * s;
    }
    ctx.fillStyle = this.color;
  }

  _map(ctx, w, h, s, font, st) {
    const R = (st.touch ? 58 : 78) * s, cx = w - R - 26 * s, cy = st.touch ? R + 22 * s : h - R - 34 * s;
    const range = st.mission ? 6000 : 14000, k = R / range;
    const b = st.body, hd = b.heading;
    ctx.save();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = 'rgba(6,16,26,0.5)';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.clip();
    const c = Math.cos(-hd), sn = Math.sin(-hd);
    const tr = (x, z) => {
      const dx = x - b.pos.x, dz = z - b.pos.z;
      return [cx + (dx * c - dz * sn) * k, cy + (dx * sn + dz * c) * k];
    };
    for (const ct of cities) {
      const [x, y] = tr(ct.x, ct.z);
      ctx.fillStyle = 'rgba(234,246,255,0.28)';
      ctx.beginPath(); ctx.arc(x, y, Math.max(3, ct.radius * k), 0, 7); ctx.fill();
    }
    ctx.strokeStyle = this.color; ctx.lineWidth = 3 * s;
    for (const a of airports) {
      const [x0, y0] = tr(a.x - a.cos * 1250, a.z - a.sin * 1250);
      const [x1, y1] = tr(a.x + a.cos * 1250, a.z + a.sin * 1250);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    ctx.lineWidth = 1.6 * s;
    if (st.mission) {
      ctx.strokeStyle = '#c1f9ff55';
      ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx+R,cy);
      ctx.moveTo(cx,cy-R); ctx.lineTo(cx,cy+R); ctx.stroke();
      for (const e of st.mission.enemies) {
        const [x,y] = tr(e.pos.x,e.pos.z);
        ctx.fillStyle = '#ff6045';
        ctx.beginPath(); ctx.arc(x,y,4*s,0,7); ctx.fill();
        if (e === st.mission.target) {
          ctx.strokeStyle = '#ffdc7f';
          ctx.strokeRect(x-7*s,y-7*s,14*s,14*s);
        }
      }
    } else if (st.traffic) for (const f of st.traffic) {
      const [x, y] = tr(f.pos.x, f.pos.z);
      ctx.fillStyle = this.color;
      ctx.beginPath(); ctx.moveTo(x, y - 4 * s); ctx.lineTo(x + 4 * s, y); ctx.lineTo(x, y + 4 * s); ctx.lineTo(x - 4 * s, y); ctx.fill();
    }
    if (st.ringTarget) {
      const [x, y] = tr(st.ringTarget.x, st.ringTarget.z);
      ctx.strokeStyle = this.accent; ctx.beginPath(); ctx.arc(x, y, 5 * s, 0, 7); ctx.stroke();
    }
    ctx.restore();
    // own ship + north tick
    ctx.fillStyle = this.accent;
    ctx.beginPath(); ctx.moveTo(cx, cy - 8 * s); ctx.lineTo(cx + 5.5 * s, cy + 6 * s); ctx.lineTo(cx, cy + 2.5 * s); ctx.lineTo(cx - 5.5 * s, cy + 6 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = this.color;
    font(12, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', cx + Math.sin(-hd) * (R + 10 * s), cy - Math.cos(-hd) * (R + 10 * s));
    ctx.textBaseline = 'alphabetic';
    if (st.mission) return;
    // nearest airport read-out
    let best = null, bd = Infinity;
    for (const a of airports) { const d = Math.hypot(a.x - b.pos.x, a.z - b.pos.z); if (d < bd) { bd = d; best = a; } }
    if (best) {
      const brg = ((Math.atan2(best.x - b.pos.x, -(best.z - b.pos.z)) * 180) / Math.PI + 360) % 360;
      font(12); ctx.textAlign = 'right'; ctx.globalAlpha = 0.9;
      ctx.fillText(`${best.name}  ${String(Math.round(brg)).padStart(3, '0')}°  ${(bd / 1852).toFixed(1)} nm`, w - 26 * s, cy + R + 22 * s);
      ctx.globalAlpha = 1;
    }
  }

  _warnings(ctx, w, h, s, font, st) {
    const b = st.body;
    const list = [];
    if (b.stall > 0.15 && !b.onGround) list.push('Stall. Lower the nose, add power');
    else if (!b.onGround && b.alpha > b.spec.aStall * 0.82 && b.ias < b.spec.vRef) list.push('Angle of attack high');
    const sink = -b.vel.y;
    if (!b.onGround && sink > 8 && b.agl / Math.max(sink, 1) < 6 && b.agl > 2) list.push('Pull up');
    if (!b.spec.fixedGear && !b.onGround && b.gearPos < 0.5 && b.agl < 150 && b.ias < b.spec.vRef * 0.8 && sink > 0) list.push('Gear is up');
    if (!b.onGround && b.gearPos > 0.5 && !b.spec.fixedGear && b.ias * KT > 320) list.push('Gear down at high speed');
    this.warning = list.length > 0 || !!st.mission?.incoming;
    if (!list.length) return;
    const blink = Math.floor(performance.now() / 280) % 2 === 0;
    ctx.textAlign = 'center';
    ctx.fillStyle = this.warn;
    ctx.globalAlpha = blink ? 1 : 0.55;
    font(24, 700);
    list.forEach((t, i) => ctx.fillText(t, w / 2, h * 0.68 + i * 30 * s));
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.color;
  }

  _rings(ctx, w, h, s, font, st) {
    if (!st.rings || !st.rings.active) return;
    const r = st.rings;
    ctx.textAlign = 'center';
    font(13); ctx.globalAlpha = 0.85;
    ctx.fillText(r.finished ? 'Course complete' : `Ring ${Math.min(r.next + 1, r.rings.length)} of ${r.rings.length}`, w / 2, 96 * s);
    ctx.globalAlpha = 1;
    font(26, 600);
    const t = r.time;
    ctx.fillStyle = this.accent;
    ctx.fillText(`${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`, w / 2, 124 * s);
    ctx.fillStyle = this.color;
    if (r.best) { font(12); ctx.globalAlpha = 0.8; ctx.fillText(`Best ${Math.floor(r.best / 60)}:${(r.best % 60).toFixed(1).padStart(4, '0')}`, w / 2, 142 * s); ctx.globalAlpha = 1; }
    const target = st.ringTarget;
    if (!target) return;
    // bracket on the next ring, or an edge arrow when it is off screen
    const p = this.project(target, st.camera);
    const d = target.distanceTo(st.body.pos);
    const on = p.front && p.x > 30 && p.x < w - 30 && p.y > 30 && p.y < h - 30;
    ctx.strokeStyle = ctx.fillStyle = this.accent;
    if (on) {
      const q = 16 * s;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(p.x + sx * q, p.y + sy * q * 0.5); ctx.lineTo(p.x + sx * q, p.y + sy * q); ctx.lineTo(p.x + sx * q * 0.5, p.y + sy * q); }
      ctx.stroke();
      font(12); ctx.fillText((d / 1000).toFixed(1) + ' km', p.x, p.y + q + 16 * s);
    } else {
      let dx = p.x - w / 2, dy = p.y - h / 2;
      if (!p.front) { dx = -dx; dy = -dy; }
      const a = Math.atan2(dy, dx), rr = Math.min(w, h) * 0.36;
      const x = w / 2 + Math.cos(a) * rr, y = h / 2 + Math.sin(a) * rr;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(14 * s, 0); ctx.lineTo(-8 * s, -9 * s); ctx.lineTo(-3 * s, 0); ctx.lineTo(-8 * s, 9 * s); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = ctx.fillStyle = this.color;
  }
}
