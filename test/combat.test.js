import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Mirror the browser import map with the same vendored Three.js.
registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === 'three' ? new URL('../vendor/three/build/three.module.js', import.meta.url).href : specifier, context);
  },
});
const { Vector3 } = await import('three');
const { Sortie, MISSIONS, crosses, lead } = await import('../js/combat.js');
const { FlightBody } = await import('../js/physics.js');
const { byId } = await import('../js/aircraft/specs.js');
const { generateWorld } = await import('../js/world/worldgen.js');
generateWorld();

function start(index = 0) {
  const b = new FlightBody(byId.kestrel, { gearH: 2.05, wingtips: [-5, 5].map(x => new Vector3(x, 0.05, 2.9)) });
  const events = [];
  const m = new Sortie(index, b, (type, entity) => events.push({ type, entity }));
  const input = { pitch: 0, roll: 0, yaw: 0, throttleRate: 0, take: () => false };
  function step(dt = 1/60) {
    b.update(dt, m.steer(input));
    m.update(dt, input);
    assert.ok(!b.crashed, b.crashReason);
  }
  return { m, b, input, step, events };
}

test('crossing shots lead a moving target and cannot tunnel through it', () => {
  const t = { pos: new Vector3(100, 0, 0), vel: new Vector3(0, 0, 100) };
  const dir = lead(new Vector3(), t, 500);
  assert.ok(Math.abs(dir.z - 0.2) < 1e-6);
  const r = { pos: new Vector3(120, 0, 0), vel: new Vector3(900, 0, 100) };
  assert.ok(crosses(r, t, 0.05, 1));
  assert.ok(!crosses(r, t, 0.01, 1));
});

test('jet thrust spools up and the afterburner engages at high power', () => {
  const { b, step, input } = start();
  input.throttleSet = 1;
  step();
  assert.ok(b.spool > 0.64 && b.spool < 0.9);
  assert.equal(b.ab, 0);
  for (let i = 0; i < 120; i++) step();
  assert.ok(b.ab > 0.9 && b.speed > 205);
});

test('lock requires a sustained track and cycling clears it', () => {
  const { m, step, input } = start(2);
  input.take = action => action === 'missile';
  step();
  assert.equal(m.missiles, 4);
  input.take = () => false;
  for (let i = 0; i < 60; i++) step();
  assert.equal(m.lock, 1);
  const first = m.target;
  input.take = action => action === 'cycle';
  step();
  assert.notEqual(m.target, first);
  assert.ok(m.lock < 0.1);
});

test('flares defeat nearby seekers and have a cooldown', () => {
  const { m, b } = start();
  const r = { pos: b.pos.clone().add(new Vector3(2200, 0, 0)), target: b };
  m.rounds.push(r);
  m.flare();
  assert.equal(m.incoming, r);
  r.pos.x -= 700;
  m.flare();
  assert.equal(m.flares, 4);
  m.flareDelay = 0;
  m.flare();
  assert.equal(m.incoming, undefined);
  assert.equal(m.flares, 3);
});

test('continuous cannon fire overheats, then recovers with a cool barrel', () => {
  const { m, input, step } = start();
  input.gun = true;
  for (let i = 0; i < 200 && !m.hot; i++) step();
  assert.ok(m.hot);
  input.gun = false;
  for (let i = 0; i < 200; i++) step();
  assert.ok(!m.hot);
});

test('an undefended airfield falls and hits reduce hull integrity', () => {
  const { m, step } = start(1);
  for (let i = 0; i < 60 * 60 && !m.result; i++) step();
  assert.match(m.result, /reached Saddle Ridge/);
  assert.ok(m.hp < 100);
});

for (const [index, mission] of MISSIONS.entries()) {
  test(mission.name + ' can be completed using pilot inputs at different frame rates', () => {
    for (const rate of [20, 60, 120]) {
      const { m, b, step, input, events } = start(index);
      input.track = true;
      input.take = action => {
        if (action === 'missile') return m.lock === 1 && !m.launchDelay && !m.rounds.some(r => r.target === m.target);
        if (action === 'flare') return m.incoming?.pos.distanceTo(b.pos) < 1350;
        return false;
      };
      for (let i = 0; i < rate * 120 && !m.result; i++) {
        input.gun = m.target?.pos.distanceTo(b.pos) < 1250;
        step(1 / rate);
      }
      assert.equal(m.result, 'complete');
      assert.equal(m.kills, mission.waves.flat().length);
      assert.ok(m.score > 3000 && m.missiles >= 0);
      assert.equal(events.filter(e => e.type === 'kill').length, m.kills);
      if (index === 2) assert.ok(events.some(e => e.type === 'flare' && e.entity.role === 'ace'));
      const score = m.score;
      m.update(0.05, input);
      assert.equal(m.score, score);
    }
  });
}
