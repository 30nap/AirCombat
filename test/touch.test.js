import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../js/input.js';

// Minimal pointer targets for tests that exercise the production input handlers.
class Target extends EventTarget {
  constructor(act) {
    super();
    this.dataset = { act };
    this.classList = new Set();
    this.classList.remove = this.classList.delete;
    this.style = {};
  }
  setPointerCapture(id) { this.captured = id; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
  send(event, id, x = 50, y = 50) {
    this.dispatchEvent(Object.assign(new Event(event), { pointerId: id, clientX: x, clientY: y }));
  }
}

function controls() {
  const stick = new Target(), throttle = new Target(), knob = new Target();
  const buttons = ['track', 'gun', 'missile', 'yawL', 'yawR'].map(name => new Target(name));
  const touchRoot = {
    querySelector: key => ({ '.stick': stick, '.thr': throttle, '.thr-fill': new Target(), '.stick-knob': knob })[key],
    querySelectorAll: () => buttons,
  };
  globalThis.window = new Target();
  const input = new Input(new Target());
  input.bindTouch(touchRoot);
  input.enabled = true;
  return { input, stick, throttle, ...Object.fromEntries(buttons.map(b => [b.dataset.act, b])) };
}

test('steering and firing have independent pointer owners', () => {
  const { input, gun, stick } = controls();
  stick.send('pointerdown', 1, 75, 50);
  gun.send('pointerdown', 2);
  stick.send('pointerdown', 3, 10, 50);
  stick.send('pointerup', 3);
  input.update(1/60);
  assert.equal(input.roll, 0.5);
  assert.equal(input.gun, true);
  gun.send('lostpointercapture', 2);
  input.update(1/60);
  assert.equal(input.gun, false);
  assert.equal(input.roll, 0.5);
  stick.send('pointercancel', 1);
  assert.equal(input.touch.active, false);
});

test('one-shot buttons fire once while tracking and clear on backgrounding', () => {
  const { input, track, missile, throttle } = controls();
  track.send('pointerdown', 1);
  missile.send('pointerdown', 2);
  missile.send('pointerup', 2);
  input.update(1/60);
  assert.equal(input.track, true);
  assert.equal(input.take('missile'), true);
  assert.equal(input.take('missile'), false);
  throttle.send('pointerdown', 3, 50, 20);
  missile.send('pointerdown', 4);
  window.dispatchEvent(new Event('blur'));
  throttle.send('pointermove', 3, 50, 90);
  input.update(1/60);
  assert.equal(input.throttleSet, null);
  assert.equal(input.track, false);
  assert.equal(input.take('missile'), false);
  assert.equal(track.classList.has('held'), false);
});

test('rudder input survives another finger lifting', () => {
  const { input, yawL, yawR } = controls();
  yawL.send('pointerdown', 1);
  yawR.send('pointerdown', 2);
  input.update(1/60);
  assert.equal(input.yaw, 0);
  yawR.send('pointerup', 2);
  input.update(1/60);
  assert.ok(input.yaw < 0);
});
