import { Vector3 } from 'three';

const green = '#61ffc1', red = '#ff6551', amber = '#ffd173', white = '#f6faff';
const panel = 'rgba(5, 21, 33, .77)';
const local = new Vector3();
const km = d => (d / 1000).toFixed(1) + ' KM';

export function drawCombat(hud, st) {
  const { ctx: c, w, h } = hud;
  const { mission: m, camera, body: b, touch } = st;
  const portrait = w <= 620, compact = touch || portrait;
  const s = Math.max(0.7, hud.s);
  c.save();
  c.scale(s, s);
  const W = w / s, H = h / s;
  c.lineWidth = 2;
  c.textBaseline = 'middle';
  const label = (text, x, y, size, color = white, align = 'left') => {
    c.font = '700 ' + size + 'px Barlow, sans-serif';
    c.textAlign = align;
    c.fillStyle = color;
    c.fillText(text, x, y);
  };
  const rect = (x, y, width, height, color = panel) => {
    c.fillStyle = color;
    c.fillRect(x, y, width, height);
  };
  const center = (text, y, color, size = 17) => {
    c.font = '700 ' + size + 'px Barlow, sans-serif';
    const width = c.measureText(text).width + 36;
    rect((W - width) / 2, y - 16, width, 32);
    label(text, W / 2, y, size, color, 'center');
  };
  const hit = Math.max(0, 1 - (m.time - (m.damageTime ?? -1)) * 1.7);
  const stress = Math.min(0.78, Math.max(0, b.g - 5) * 0.18);
  if (hit || stress) {
    const shade = c.createRadialGradient(W/2, H/2, H*0.17, W/2, H/2, W*0.59);
    shade.addColorStop(0, 'transparent');
    shade.addColorStop(1, hit ? 'rgba(246,35,6,' + hit + ')' : 'rgba(0,0,0,' + stress + ')');
    rect(0, 0, W, H, shade);
  }

  for (const e of m.enemies) {
    const selected = e === m.target;
    const p = hud.project(e.pos, camera);
    const x = p.x / s, y = p.y / s;
    const distance = b.pos.distanceTo(e.pos);
    const color = selected && m.lock === 1 ? green : selected ? amber : red;
    c.strokeStyle = color;
    if (!p.front || x < 42 || x > W - 42 || y < 70 || y > H - 70) {
      if (!selected) continue;
      local.copy(e.pos).applyMatrix4(camera.matrixWorldInverse);
      const a = Math.atan2(-local.y, local.x);
      const radius = Math.min(W, H) * 0.33;
      const ax = W/2 + Math.cos(a)*radius, ay = H/2 + Math.sin(a)*radius;
      c.save();
      c.translate(ax, ay);
      c.rotate(a);
      c.fillStyle = color;
      c.beginPath(); c.moveTo(15, 0); c.lineTo(-8, -9); c.lineTo(-3, 0); c.lineTo(-8, 9); c.fill();
      c.restore();
      label(km(distance), ax, ay + 23, 14, color, 'center');
      continue;
    }
    const r = selected ? 22 : 12;
    c.beginPath();
    for (const u of [-1, 1]) for (const v of [-1, 1]) {
      c.moveTo(x + u*r*0.5, y + v*r);
      c.lineTo(x + u*r, y + v*r);
      c.lineTo(x + u*r, y + v*r*0.5);
    }
    c.stroke();
    if (selected) {
      if (m.lock > 0) {
        c.beginPath();
        c.arc(x, y, r+7, -Math.PI/2, Math.PI*(2*m.lock - 0.5));
        c.stroke();
      }
      const state = !m.missiles ? 'GUNS' : m.lock === 1 ? (touch ? 'LOCK' : 'LOCK   [K]') : distance > 4500 ? 'OUT OF RANGE' : 'TRACK';
      rect(x - 54, y - 59, 108, 23);
      label(state, x, y - 47, 14, color, 'center');
      if (m.aim && distance < 1450) {
        const a = hud.project(local.copy(m.aim).multiplyScalar(distance).add(b.pos), camera);
        if (a.front) {
          c.strokeStyle = white;
          c.beginPath(); c.arc(a.x/s, a.y/s, 7, 0, 7); c.stroke();
        }
      }
    }
    const tag = e.role.toUpperCase() + '  ' + km(distance);
    label(tag, x, y + r + 21, 14, color, 'center');
    if (e.hp < 100 || e.role === 'ace') rect(x - 30, y + r + 34, 60 * e.hp / (e.role === 'ace' ? 180 : 100), 3, red);
  }

  // Mission, hull and weapon status stay outside the gunsight.
  c.shadowBlur = 0;
  const pad = compact ? 12 : 27;
  const timer = Number.isFinite(m.remaining);
  const goal = timer ? 'DEFEND BASE   ' + Math.ceil(m.remaining) + ' s' :
    m.nextWave ? 'INBOUND   ' + Math.ceil(m.nextWave - m.time) + ' s' :
    'WAVE  0' + m.wave + ' / 0' + m.mission.waves.length + '     •     ' + m.kills + ' DOWN';
  rect(pad, pad, 214, 64);
  rect(pad, pad, 3, 64, '#ff612c');
  label(m.mission.name.toUpperCase(), pad+15, pad+19, 19);
  label(goal, pad+15, pad+44, 14, timer ? amber : green);
  const lx = compact ? pad : W - pad - 214, ly = compact ? pad+67 : pad;
  rect(lx, ly, 214, 64);
  label('HULL  ' + m.hp + '%', lx+14, ly+18, 14, m.hp < 40 ? red : white);
  rect(lx+99, ly+16, 99, 5, '#465866');
  rect(lx+99, ly+16, m.hp*0.99, 5, m.hp < 40 ? red : green);
  label('MSL  ' + m.missiles, lx+14, ly+42, 14, m.launchDelay ? amber : white);
  label('FLR  ' + m.flares, lx+80, ly+42, 14, m.flareDelay ? amber : white);
  label(m.hot ? 'HOT' : 'GUN', lx+152, ly+42, 14, m.hot ? red : white);
  rect(lx+152, ly+54, Math.min(1,m.heat)*45, 3, m.hot ? red : amber);
  if (!compact) {
    label(String(m.score).padStart(6,'0') + '  PTS', pad, pad+86, 17);
    center('T   PURSUIT     /     TAB   TARGET     /     J   GUN     /     K   MISSILE     /     L   FLARES', H - 38, white, 14);
  } else {
    label('THR  ' + Math.round(b.throttle*100) + '%', pad, ly+81, 15);
    if (portrait || h <= 560) label(Math.round(b.ias*1.944) + ' KT    ' + Math.round(b.agl*3.281) + ' FT AGL', pad, ly+103, 15);
  }
  if (m.assisting && !compact) center('PURSUIT', H * 0.79, green, 14);
  const incoming = m.incoming;
  const top = portrait ? H*0.2 : Math.max(91, H*0.17);
  if (incoming) {
    const d = incoming.pos.distanceTo(b.pos);
    center('MISSILE  ' + km(d) + (d < 1900 ? (touch ? '   FLARE' : '   FLARE [L]') : '   INBOUND'), top, red, 19);
  } else if (m.noticeUntil > m.time) center(m.notice.toUpperCase(), top, white);
  else if (m.time < 7 && !m.assisting) center(touch ? 'HOLD TRACK TO PURSUE' : 'HOLD T TO PURSUE', top, white, 15);
  if (m.time - m.hitTime < 0.2) label('HIT', W/2, H/2+68, 17, green, 'center');
  c.restore();
}
