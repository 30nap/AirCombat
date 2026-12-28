// Keyboard, mouse, gamepad and touch input folded into one control state.
export class Input {
  constructor(dom) {
    this.keys = new Set();
    this.pitch = 0; this.roll = 0; this.yaw = 0;
    this.throttleRate = 0;
    this.brake = false;
    this.pressed = new Set(); // one-shot actions consumed by the game each frame
    this.look = { yaw: 0, pitch: 0, zoom: 1, dragging: false };
    this.touch = { active: false, x: 0, y: 0, throttle: null, brake: false, yaw: 0 };
    this.enabled = false;
    this.invertY = false;

    const actionKeys = {
      KeyK: 'missile', KeyL: 'flare', Tab: 'cycle', KeyG: 'gear', KeyF: 'flaps', KeyC: 'camera', KeyN: 'time', KeyR: 'rings', KeyM: 'mute', KeyH: 'help',
      Enter: 'respawn', Escape: 'pause', KeyP: 'pause', Backspace: 'reset',
    };
    window.addEventListener('keydown', (e) => {
      if (e.repeat) { if (this.enabled && e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); return; }
      this.keys.add(e.code);
      if (actionKeys[e.code]) this.pressed.add(actionKeys[e.code]);
      if (this.enabled && (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    let lx = 0, ly = 0;
    dom.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.look.dragging = true; lx = e.clientX; ly = e.clientY;
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.look.dragging) return;
      this.look.yaw -= (e.clientX - lx) * 0.006;
      this.look.pitch = Math.max(-1.3, Math.min(1.3, this.look.pitch - (e.clientY - ly) * 0.005));
      lx = e.clientX; ly = e.clientY;
    });
    const end = () => { this.look.dragging = false; };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('wheel', (e) => {
      this.look.zoom = Math.max(0.5, Math.min(3, this.look.zoom * (e.deltaY > 0 ? 1.1 : 0.9)));
      e.preventDefault();
    }, { passive: false });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindTouch(root) {
    const stick = root.querySelector('.stick'), knob = root.querySelector('.stick-knob');
    const thr = root.querySelector('.thr'), thrFill = root.querySelector('.thr-fill');
    const setStick = (e) => {
      const r = stick.getBoundingClientRect();
      let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      this.touch.x = x; this.touch.y = y; this.touch.active = true;
      knob.style.transform = `translate(${x * 38}%, ${y * 38}%)`;
    };
    stick.addEventListener('pointerdown', (e) => { stick.setPointerCapture(e.pointerId); setStick(e); });
    stick.addEventListener('pointermove', (e) => { if (this.touch.active) setStick(e); });
    const rel = () => { this.touch.active = false; this.touch.x = this.touch.y = 0; knob.style.transform = ''; };
    stick.addEventListener('pointerup', rel);
    stick.addEventListener('pointercancel', rel);
    const setThr = (e) => {
      const r = thr.getBoundingClientRect();
      const v = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      this.touch.throttle = v;
      thrFill.style.height = `${v * 100}%`;
    };
    let thrDown = false;
    thr.addEventListener('pointerdown', (e) => { thrDown = true; thr.setPointerCapture(e.pointerId); setThr(e); });
    thr.addEventListener('pointermove', (e) => { if (thrDown) setThr(e); });
    thr.addEventListener('pointerup', () => { thrDown = false; });
    this._thrFill = thrFill;
    for (const b of root.querySelectorAll('[data-act]')) {
      const act = b.dataset.act;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (act === 'gun' || act === 'track') this.touch[act] = true;
        else if (act === 'brake') this.touch.brake = true;
        else if (act === 'yawL') this.touch.yaw = -1;
        else if (act === 'yawR') this.touch.yaw = 1;
        else this.pressed.add(act);
      });
      const up = () => { this.touch[act] = false; if (act === 'brake') this.touch.brake = false; if (act === 'yawL' || act === 'yawR') this.touch.yaw = 0; };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', up);
    }
  }

  showThrottle(v) { if (this._thrFill) this._thrFill.style.height = `${v * 100}%`; }

  take(action) {
    if (this.pressed.has(action)) { this.pressed.delete(action); return true; }
    return false;
  }

  update(dt) {
    const k = this.keys;
    const axis = (neg, pos) => (neg.some((c) => k.has(c)) ? -1 : 0) + (pos.some((c) => k.has(c)) ? 1 : 0);
    let tp = axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
    if (this.invertY) tp = -tp;
    let tr = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    let ty = axis(['KeyQ'], ['KeyE']);
    let thr = axis(['KeyX', 'Minus', 'NumpadSubtract', 'PageDown'], ['ShiftLeft', 'ShiftRight', 'Equal', 'NumpadAdd', 'PageUp']);
    let brake = k.has('KeyB') || k.has('Space');
    let throttleSet = null;
    let analog = false;

    this.gun = k.has('KeyJ') || this.touch.gun;
    this.track = k.has('KeyT') || this.touch.track;
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
    if (pad) {
      const dz = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
      const px = dz(pad.axes[0] || 0), py = dz(pad.axes[1] || 0), rx = dz(pad.axes[2] || 0);
      if (px || py || rx) { tr = px; tp = py; ty = rx; analog = true; }
      const b = (i) => (pad.buttons[i] ? pad.buttons[i].value : 0);
      if (b(7) || b(6)) thr = b(7) - b(6);
      if (b(1)) brake = true;
      const edge = (i, act) => { const d = b(i) > 0.5; if (d && !this['_pb' + i]) this.pressed.add(act); this['_pb' + i] = d; };
      this.gun ||= b(5) > 0.5;
      this.track ||= b(4) > 0.5;
      edge(12, 'cycle'); edge(14, 'flare'); edge(15, 'missile');
      edge(0, 'gear'); edge(2, 'flaps'); edge(3, 'camera'); edge(9, 'pause');
    }
    if (this.touch.active) { tr = this.touch.x; tp = this.touch.y; analog = true; }
    if (this.touch.yaw) ty = this.touch.yaw;
    if (this.touch.brake) brake = true;
    if (this.touch.throttle !== null) { throttleSet = this.touch.throttle; this.touch.throttle = null; }

    // keyboard input ramps so taps give small corrections; analogue devices pass straight through
    const ramp = (cur, target, up, down) => {
      if (analog) return target;
      const rate = (target === 0 || Math.sign(target) !== Math.sign(cur)) && cur !== 0 ? down : up;
      const d = target - cur;
      return Math.abs(d) < rate * dt ? target : cur + Math.sign(d) * rate * dt;
    };
    this.pitch = ramp(this.pitch, tp, 2.6, 5);
    this.roll = ramp(this.roll, tr, 3.4, 6);
    this.yaw = ramp(this.yaw, ty, 3, 6);
    this.throttleRate = thr;
    this.throttleSet = throttleSet;
    this.brake = brake;
  }
}
