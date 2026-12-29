import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { buildNoiseTextures, Sky, TIMES } from './world/atmosphere.js';
import { generateWorld, airports, heightAt } from './world/worldgen.js';
import { Terrain } from './world/terrain.js';
import { Water } from './world/water.js';
import { Clouds } from './world/clouds.js';
import { Scenery } from './world/scenery.js';
import { AIRCRAFT, byId } from './aircraft/specs.js';
import { buildAircraft, animateModel } from './aircraft/models.js';
import { FlightBody } from './physics.js';
import { Effects } from './effects.js';
import { Traffic, RingCourse } from './traffic.js';
import { Input } from './input.js';
import { CameraRig } from './camera.js';
import { Hud } from './hud.js';
import { Sortie, MISSIONS } from './combat.js';
import { Battlefield } from './battlefield.js';
import { setupOperations } from './operations.js';
import { GameAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return localStorage.getItem('openskies.' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('openskies.' + k, v); } catch { /* private mode */ } },
};

const QUALITY = {
  low: { pixelRatio: 1, terrainSegments: 24, lodK: 1.6, treeLevels: 0, cloudCount: 110, bloom: false, shadows: false, msaa: 0 },
  medium: { pixelRatio: 1.5, terrainSegments: 32, lodK: 1.9, treeLevels: 1, cloudCount: 190, bloom: true, shadows: true, msaa: 4 },
  high: { pixelRatio: 2, terrainSegments: 48, lodK: 2.2, treeLevels: 2, cloudCount: 260, bloom: true, shadows: true, msaa: 4 },
};
const params = new URLSearchParams(location.search);
const android = params.get('android') === '1';
const qualityName = QUALITY[params.get('q')] ? params.get('q') : QUALITY[store.get('quality')] ? store.get('quality') : android ? 'low' : 'medium';
const Q = QUALITY[qualityName];

const game = {
  state: 'loading', // loading | menu | flying | paused | crashed | debrief
  combat: true, operation: 0, mission: null, models: new Map(),
  selected: byId[store.get('aircraft', 'kestrel')] ? store.get('aircraft', 'kestrel') : 'kestrel',
  startMode: store.get('start', 'runway'),
  airport: 0,
  model: null, body: null, trails: [],
  time: 0, airborne: 0, landed: false, menuAngle: 0.6,
};

let battlefield, refreshBriefing;
let renderer, scene, camera, composer, bloom, sky, terrain, water, clouds, scenery, effects, traffic, rings, hud, input, rig, audio;

function fatal(msg) {
  const el = $('fatal');
  el.hidden = false;
  el.textContent = msg;
}

async function boot() {
  const progress = async (t, text) => {
    $('loading-fill').style.width = `${t * 100}%`;
    $('loading-text').textContent = text;
    await new Promise((r) => setTimeout(r, 30));
  };
  const canvas = $('gl');
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  } catch (e) {
    if (android) return fatal('WebGL 2 is unavailable. Update Android System WebView or Chrome and reopen Open Skies.');
    return fatal('This browser could not start WebGL 2.\nTry a current version of Chrome, Edge, Firefox or Safari with hardware acceleration on.');
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = Q.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 1.5, 90000);

  await progress(0.08, 'Mixing the weather');
  buildNoiseTextures();
  generateWorld();
  if (!airports.length) return fatal('World generation failed to place an airfield.');
  sky = new Sky(renderer, scene);
  sky.setTime(Number(store.get('time', 1)) || 0, true);

  await progress(0.25, 'Raising mountains');
  terrain = new Terrain(scene, Q);
  water = new Water(scene);

  await progress(0.4, 'Pouring concrete');
  scenery = new Scenery(scene);
  clouds = new Clouds(scene, Q);
  effects = new Effects(scene);
  traffic = new Traffic(scene, effects);
  rings = new RingCourse(scene);

  await progress(0.85, 'Rolling aircraft out');
  const hdr = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: Q.msaa });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  if (Q.bloom && hdr) {
    bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.32, 0.7, 1.0);
    composer.addPass(bloom);
  }
  composer.addPass(new OutputPass());

  hud = new Hud($('hud'));
  input = new Input(canvas);
  rig = new CameraRig(camera);
  audio = new GameAudio();
  audio.muted = store.get('muted', '0') === '1';
  if (android || matchMedia('(pointer: coarse)').matches) { input.bindTouch($('touch')); game.touch = true; }

  document.body.classList.toggle('touch-ui', !!game.touch);
  $('key-guide').open = !game.touch;
  if (android) {
    window.openSkiesBack = () => {
      if (!$('help').hidden) $('help').hidden = true;
      else if (!$('settings').hidden) $('settings').hidden = true;
      else if (game.state === 'flying') setPaused(true);
      else if (game.state === 'paused') setPaused(false);
      else if (game.state === 'crashed' || game.state === 'debrief') showMenu();
      else return false;
      return true;
    };
    window.addEventListener('open-skies-pause', () => {
      setPaused(true);
      input.releaseAll();
      audio.ctx?.suspend();
    });
  }

  battlefield = new Battlefield(scene, effects, audio);
  refreshBriefing = setupOperations(game, store, startFlight, toggleSound, () => audio.click());
  updateSoundButton();
  buildMenu();
  selectAircraft(game.selected);
  onResize();
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.state === 'flying') setPaused(true); });

  await progress(1, 'Ready');
  $('loading').classList.add('done');
  setTimeout(() => { $('loading').hidden = true; }, 700);
  showMenu();
  renderer.setAnimationLoop(frame);
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  hud.resize();
}

// ------------------------------------------------------------------ menu
function updateSoundButton() {
  const button = $('btn-sound');
  button.setAttribute('aria-pressed', audio.muted);
  button.title = audio.muted ? 'Enable sound' : 'Mute sound';
  button.setAttribute('aria-label', button.title);
}

function toggleSound() {
  audio.setMuted(!audio.muted);
  store.set('muted', audio.muted ? '1' : '0');
  updateSoundButton();
  if (game.state === 'flying') hud.toast(audio.muted ? 'Sound off' : 'Sound on', '', 1.5);
}

function buildMenu() {
  const strips = $('strips');
  for (const spec of AIRCRAFT) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'strip ' + spec.category;
    b.dataset.id = spec.id;
    b.innerHTML = `<span class="holder"></span><span class="body"><span class="name">${spec.name}</span><span class="role">${spec.role}</span></span>
      <span class="cell"><b>${spec.topSpeed}</b>${spec.category === 'combat' ? 'Military' : 'Civil'}</span>`;
    b.addEventListener('click', () => { selectAircraft(spec.id); audio.click(); });
    strips.appendChild(b);
  }
  const apSel = $('opt-airport');
  airports.forEach((a, i) => apSel.add(new Option(`${a.name} (${a.code})`, i)));
  apSel.value = game.airport;
  apSel.addEventListener('change', () => { game.airport = Number(apSel.value); parkModel(); terrain.update(game.model.group.position, Infinity); });
  const tSel = $('opt-time');
  TIMES.forEach((t, i) => tSel.add(new Option(t.name, i)));
  tSel.value = sky.timeIndex;
  tSel.addEventListener('change', () => { sky.setTime(Number(tSel.value)); store.set('time', tSel.value); });
  $('opt-start').value = game.startMode;
  $('opt-start').addEventListener('change', (e) => { game.startMode = e.target.value; store.set('start', game.startMode); });
  $('opt-quality').value = qualityName;
  $('opt-quality').addEventListener('change', (e) => { store.set('quality', e.target.value);
    const url = new URL(location.href);
    url.searchParams.delete('q');
    location.replace(url); });

  $('btn-fly').addEventListener('click', () => startFlight());
  $('btn-controls').addEventListener('click', () => { $('help').hidden = false; });
  $('btn-controls2').addEventListener('click', () => { $('help').hidden = false; });
  $('btn-help-close').addEventListener('click', () => { $('help').hidden = true; });
  $('btn-resume').addEventListener('click', () => setPaused(false));
  $('btn-restart').addEventListener('click', () => { $('pause').hidden = true; startFlight(); });
  $('btn-hangar').addEventListener('click', showMenu);
  $('btn-hangar2').addEventListener('click', showMenu);
  $('btn-again').addEventListener('click', () => startFlight());
}

function clearTrails() {
  for (const t of game.trails) effects.removeTrail(t.trail);
  game.trails = [];
}

function selectAircraft(id, remember = true) {
  game.selected = id;
  if (remember) store.set('aircraft', id);
  const spec = byId[id];
  for (const b of $('strips').children) b.setAttribute('aria-pressed', b.dataset.id === id ? 'true' : 'false');
  $('sheet').className = spec.category;
  $('sheet-role').textContent = spec.role;
  $('sheet-name').textContent = spec.name;
  $('sheet-blurb').textContent = spec.blurb;
  const labels = { speed: 'Speed', agility: 'Agility', climb: 'Climb', ease: 'Easy to fly' };
  $('sheet-stats').innerHTML = Object.entries(labels).map(([k, l]) => `<dt>${l}</dt><dd><i style="width:${Math.round(spec.stats[k] * 100)}%"></i></dd>`).join('');
  const stallKt = Math.round(Math.sqrt((2 * spec.mass * 9.81) / (1.225 * spec.wingArea * spec.clMax)) * 1.944);
  const engine = spec.type === 'prop' ? `${Math.round(spec.power / 745.7).toLocaleString()} hp piston` : spec.abThrust ? `${Math.round(spec.abThrust / 1000)} kN with afterburner` : `${Math.round(spec.thrust / 1000)} kN turbofan`;
  $('sheet-facts').innerHTML = `Top speed ${spec.topSpeed}<br>Stalls at ${stallKt} kt, clean<br>${(spec.mass / 1000).toFixed(1)} t, ${engine}`;

  if (game.model) { scene.remove(game.model.group); }
  clearTrails();
  if (!game.models.has(id)) game.models.set(id, buildAircraft(id));
  game.model = game.models.get(id);
  for (const m of game.model.parts.missiles) m.visible = true;
  scene.add(game.model.group);
  const info = game.model.info;
  for (const tip of info.wingtips) game.trails.push({ trail: effects.addTrail({ max: 70, width: 0.1, grow: 0.55, life: 1.3, opacity: 0.38, minDist: 1.5 }), local: tip, kind: 'tip' });
  for (const ex of info.exhaust) game.trails.push({ trail: effects.addTrail({ max: 160, width: 1.2, grow: 14, life: 22, opacity: 0.4, minDist: 40 }), local: ex, kind: 'contrail' });
  parkModel();
}

function spawnPoint() {
  const a = airports[game.airport];
  const u = -1150;
  return { a, x: a.x + u * a.cos, z: a.z + u * a.sin, heading: Math.atan2(a.cos, -a.sin) };
}

function parkModel() {
  const sp = spawnPoint();
  const info = game.model.info;
  const g = game.model.group;
  g.visible = true;
  g.position.set(sp.x, sp.a.alt + info.gearH, sp.z);
  g.rotation.set(info.groundPitch || 0, -sp.heading, 0, 'YXZ');
  animateModel(game.model, { gear: 1, throttle: 0, ab: 0, rpm: 0.12, pitch: 0, roll: 0, time: game.time, night: sky.nightFactor }, 0);
}

function showMenu() {
  input.releaseAll();
  game.state = 'menu';
  battlefield.clear();
  if (game.mission) {
    game.mission = null;
    selectAircraft(game.freeAircraft, false);
    sky.setTime(Number($('opt-time').value), true);
  }
  refreshBriefing();
  $('help').hidden = true;
  $('menu').hidden = false;
  $('pause').hidden = true; $('crash').hidden = true; $('touch').hidden = true;
  input.enabled = false;
  rings.stop();
  clearTrailPoints();
  parkModel();
  if (!game.combat) terrain.update(game.model.group.position, Infinity);
  audio.update({ throttle: 0, ab: 0, speed: 0, rpm: 0, external: true, paused: true });
}

function clearTrailPoints() { for (const t of game.trails) t.trail.clear(); }

function startFlight() {
  battlefield.clear();
  if (game.combat) {
    if (!game.mission) game.freeAircraft = game.selected;
    selectAircraft('kestrel', false);
    sky.setTime(MISSIONS[game.operation].time, true);
  }
  $('touch').classList.toggle('combat', game.combat);
  $('btn-next').hidden = true;
  $('debrief').textContent = '';
  $('crash-title').textContent = 'Aircraft lost';
  hud.msgT = 0;
  warnTimer = 0;
  hud.warning = false;
  const spec = byId[game.selected], info = game.model.info;
  const sp = spawnPoint();
  const body = (game.body = new FlightBody(spec, info));
  if (game.combat) {
    game.mission = new Sortie(game.operation, body, (event, entity) => battlefield.event(event, entity, camera, game.mission));
  } else if (game.startMode === 'air') {
    const back = 3500;
    const x = sp.a.x - sp.a.cos * back, z = sp.a.z - sp.a.sin * back;
    const y = Math.max(sp.a.alt + 900, heightAt(x, z) + 600);
    body.place(new THREE.Vector3(x, y, z), sp.heading, spec.startSpeed);
    body.throttle = 0.75;
    body.gearDown = !!spec.fixedGear;
    body.gearPos = spec.fixedGear ? 1 : 0;
  } else {
    body.place(new THREE.Vector3(sp.x, sp.a.alt + info.gearH, sp.z), sp.heading, 0, info.groundPitch || 0);
    body.throttle = 0;
    body.gearDown = true; body.gearPos = 1;
    body.onGround = true;
  }
  body.spool = body.throttle;
  game.model.group.visible = true;
  game.state = 'flying';
  game.airborne = 0; game.landed = false; game.stopToast = false;
  $('menu').hidden = true; $('crash').hidden = true; $('pause').hidden = true; $('help').hidden = true;
  $('touch').hidden = !game.touch;
  input.enabled = true;
  input.releaseAll();
  input.look.yaw = 0; input.look.pitch = 0; input.look.zoom = 1;
  input.pitch = input.roll = input.yaw = 0;
  rig.view = 'chase';
  rig.snap(body);
  rig.snapFov = true;
  clearTrailPoints();
  rings.stop();
  if (terrain.pending) terrain.update(body.pos, Infinity);
  terrain.update(body.pos, Infinity);
  audio.start(spec.type);
  audio.setMuted(audio.muted);
  if (game.combat) return;
  hud.toast(game.startMode === 'air' ? `${sp.a.name} ahead` : `${sp.a.name}, runway ${String(Math.round(body.heading * 18 / Math.PI) || 36).padStart(2, '0')}`,
    game.touch ? (game.startMode === 'air' ? 'Rings starts the ring course, View changes the camera' : 'Slide the throttle up, then ease the stick back')
      : game.startMode === 'air' ? 'Press R for the ring course, C to change view' : 'Hold Shift for full throttle, then ease back on S', 6);
}

function setPaused(p) {
  if (p && game.state === 'flying') {
    input.releaseAll();
    game.state = 'paused';
    $('pause').hidden = false;
    $('touch').hidden = true;
  } else if (!p && game.state === 'paused') {
    audio.ctx?.resume();
    game.state = 'flying';
    $('touch').hidden = !game.touch;
    $('pause').hidden = true;
    $('help').hidden = true;
  }
}

function debrief() {
  const m = game.mission;
  const won = m.result === 'complete';
  const key = 'best.' + m.index;
  const previous = Number(store.get(key, 0));
  if (won && m.score > previous) store.set(key, m.score);
  $('crash-title').textContent = won ? 'Mission complete' : 'Mission failed';
  $('crash-reason').textContent = won ? m.mission.name + '  /  ' + m.score + ' pts' + (m.score > previous ? '  ·  New best' : '') : m.result;
  $('debrief').textContent = m.kills + ' destroyed  ·  ' + Math.round(m.time) + ' s  ·  ' + m.hp + '% hull';
  $('btn-next').hidden = !won || m.index === MISSIONS.length - 1;
  $('touch').hidden = true;
  if (won) audio.finish();
}

function crash() {
  const b = game.body;
  game.state = 'crashed';
  effects.explosion(b.pos, 1.6 + Math.min(2, game.model.info.radius / 10), camera.position);
  for (let i = 0; i < 10; i++) effects.smokePuff(b.pos, new THREE.Vector3((Math.random() - 0.5) * 20, 8 + Math.random() * 14, (Math.random() - 0.5) * 20), 8, true, 7);
  game.model.group.visible = false;
  audio.crash();
  $('crash-reason').textContent = b.crashReason + '.';
  $('touch').hidden = true;
  if (game.mission) {
    game.mission.hp = 0;
    game.mission.result = b.crashReason;
    debrief();
  }
  setTimeout(() => { if (game.state === 'crashed' && b === game.body) $('crash').hidden = false; }, 1400);
  rings.stop();
}

// ------------------------------------------------------------------ per-frame
const _p = new THREE.Vector3();
const _vel = new THREE.Vector3();
let last = performance.now();
let warnTimer = 0;

function handleActions(body) {
  if (input.take('pause')) {
    if (!$('help').hidden) $('help').hidden = true;
    else if (!$('settings').hidden) $('settings').hidden = true;
    else setPaused(game.state === 'flying');
  }
  if (input.take('mute')) toggleSound();
  if (input.take('help') && $('settings').hidden && ['flying', 'paused', 'menu'].includes(game.state)) {
    if (game.state === 'flying') setPaused(true);
    $('help').hidden = !$('help').hidden;
  }
  if (game.state !== 'flying') {
    if (['crashed', 'debrief'].includes(game.state) && input.take('respawn')) startFlight();
    input.pressed.clear();
    return;
  }
  if (input.take('time') && !game.mission) {
    sky.setTime(sky.timeIndex + 1);
    store.set('time', sky.timeIndex);
    $('opt-time').value = sky.timeIndex;
    hud.toast(TIMES[sky.timeIndex].name, '', 2);
  }
  if (input.take('gear')) {
    if (body.spec.fixedGear) hud.toast('This one has fixed gear', '', 1.8);
    else if (body.onGround) hud.toast('Gear stays down on the ground', '', 1.8);
    else { body.gearDown = !body.gearDown; audio.gear(); }
  }
  if (input.take('flaps')) { body.flaps = (body.flaps + 1) % 3; audio.click(); }
  if (input.take('camera')) { const v = rig.next(); hud.toast({ chase: 'Chase view', cockpit: 'Cockpit view', flyby: 'Fly-by view' }[v], '', 1.4); }
  if (input.take('rings') && !game.mission) {
    if (rings.active) { rings.stop(); hud.toast('Ring course off', '', 1.8); }
    else { rings.start(body.pos); hud.toast('Ring course', 'The clock starts at the first ring, off the end of the runway at ' + airports[0].name, 5); }
  }
  if (input.take('respawn') || input.take('reset')) startFlight();
}

function updateFlight(dt) {
  const body = game.body, model = game.model, info = model.info;
  const m = game.mission;
  const controls = m ? m.steer(input) : input;
  body.update(dt, controls);
  if (game.touch) input.showThrottle(body.throttle);
  model.group.position.copy(body.pos);
  model.group.quaternion.copy(body.quat);
  const rpm = body.spec.type === 'prop' ? 0.25 + body.spool * 0.75 : body.spool;
  animateModel(model, { gear: body.gearPos, throttle: body.spool, ab: body.ab, rpm, pitch: controls.pitch, roll: controls.roll, time: game.time, night: sky.nightFactor }, dt);

  if (body.crashed) return crash();
  if (m) {
    m.update(dt, input);
    battlefield.update(dt, game.time, sky.nightFactor, m, model);
    if (m.hp <= 0) { body.crashReason = m.result; return crash(); }
    if (m.result) {
      game.state = 'debrief';
      debrief();
      $('crash').hidden = false;
      return;
    }
  }

  // vapour off the wingtips under load, contrails up high
  const compression = Math.max(0, 1 - Math.abs(body.mach - 0.97) / 0.075);
  const vap = compression * 0.65 + THREE.MathUtils.clamp((Math.abs(body.g) - 3.5) / 3, 0, 1) * THREE.MathUtils.clamp(body.ias / 120, 0, 1) + (body.stall > 0.1 ? 0 : THREE.MathUtils.clamp((body.alpha - 0.2) * 4, 0, 0.6) * (body.ias > 70 ? 1 : 0));
  for (const t of game.trails) {
    _p.copy(t.local).applyQuaternion(body.quat).add(body.pos);
    if (t.kind === 'tip') t.trail.emit(_p, vap);
    else t.trail.emit(_p, body.pos.y > 6500 && body.throttle > 0.3 ? 1 : 0);
  }

  // ground interaction
  if (body.onGround) {
    if (body.rough > 0.25 && Math.random() < body.rough * 0.6) {
      _p.copy(body.pos); _p.y -= info.gearH;
      effects.groundPuff(_p, false);
    }
    effects.shake = Math.max(effects.shake, body.rough * 0.5);
  } else if (body.agl < 14 && body.groundY < 0.3 && body.speed > 50 && Math.random() < 0.7) {
    // rooster tail when skimming the sea
    _p.set(body.pos.x, 0.2, body.pos.z).addScaledVector(body.vel, -0.05);
    effects.groundPuff(_p, true);
  }
  if (body.touchdown) {
    const fpm = Math.round((body.touchdown.sink * 196.85) / 10) * 10;
    audio.touchdown(Math.min(1, body.touchdown.sink / 5));
    _p.copy(body.pos); _p.y -= info.gearH;
    for (let i = 0; i < 4; i++) effects.smokePuff(_p, _vel.copy(body.vel).multiplyScalar(0.2), 1.5, false, 1.6);
    if (game.airborne > 6) {
      const grade = fpm < 130 ? 'Greased it' : fpm < 320 ? 'Good landing' : fpm < 620 ? 'Firm landing' : 'Hard landing';
      hud.toast(grade, `${fpm} ft/min at touchdown`, 4);
      game.landed = true; game.stopToast = false;
    }
    game.airborne = 0;
  }
  if (!body.onGround) game.airborne += dt;
  if (game.landed && body.onGround && body.speed < 1.5 && !game.stopToast) {
    game.stopToast = true;
    let best = airports[0], bd = Infinity;
    for (const a of airports) { const d = Math.hypot(a.x - body.pos.x, a.z - body.pos.z); if (d < bd) { bd = d; best = a; } }
    hud.toast(bd < 2200 ? `Stopped at ${best.name}` : 'Stopped. Not exactly an airport, though', 'Throttle up to go again', 5);
  }
  // high-G and afterburner rumble
  effects.shake = Math.max(effects.shake, body.ab * 0.12 + compression * 0.13 + Math.max(0, Math.abs(body.g) - 5) * 0.06 + body.stall * 0.25);

  const r = rings.update(dt, body.pos);
  if (r === 'ring') audio.ring();
  else if (r === 'finish') {
    audio.finish();
    const t = rings.time;
    hud.toast('Course complete', `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}${rings.best === t ? ', a new best' : ''}`, 7);
  }
}

function frame() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game.state === 'loading') return;
  input.update(dt);
  handleActions(game.body);
  if (game.state === 'menu' && game.combat) return;
  const running = game.state !== 'paused';
  input.enabled = game.state === 'flying';

  let focus;
  if (game.state === 'menu') {
    if (!terrain.chunks.size) terrain.update(game.model.group.position, Infinity);
    game.time += dt;
    const g = game.model.group, info = game.model.info;
    animateModel(game.model, { gear: 1, throttle: 0.1, ab: 0, rpm: 0.3, pitch: 0, roll: 0, time: game.time, night: sky.nightFactor }, dt);
    game.menuAngle += dt * 0.11;
    const narrow = window.innerWidth < 900;
    const d = info.camDist * (narrow ? 1.5 : 1.02);
    camera.position.set(g.position.x + Math.sin(game.menuAngle) * d, g.position.y + info.camHeight * 0.34 + 0.6, g.position.z + Math.cos(game.menuAngle) * d);
    camera.lookAt(g.position.x, g.position.y + info.camHeight * 0.1, g.position.z);
    if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
    focus = g.position;
  } else {
    const body = game.body;
    if (game.state === 'flying') { game.time += dt; updateFlight(dt); }
    else if (game.state === 'crashed') game.time += dt;
    rig.update(running ? dt : 0, body, game.model.info, input.look, effects.shake, game.state === 'crashed');
    focus = body.pos;
    audio.update({
      throttle: body.spool, ab: body.ab, speed: body.speed, rpm: 0.25 + body.throttle * 0.75,
      external: rig.view !== 'cockpit', paused: game.state !== 'flying',
    });
    if (game.state === 'flying' && hud.warning) { warnTimer -= dt; if (warnTimer <= 0) { audio.warn(); warnTimer = 0.55; } }
  }

  if (running) {
    sky.update(dt, focus);
    for (const f of traffic.flyers) f.model.group.visible = !game.mission;
    if (!game.mission) traffic.update(dt, game.time, sky.nightFactor);
    effects.update(dt, camera.position);
    clouds.update(dt, camera.position);
    scenery.update(sky.nightFactor);
  }
  terrain.update(camera.position, 5);
  water.update(camera.position);
  sky.dome.position.copy(camera.position);
  renderer.toneMappingExposure = sky.exposure;
  if (bloom) bloom.strength = 0.095 + sky.nightFactor * 0.35;

  const fog = $('cloudfog');
  const dens = clouds.density;
  if (dens > 0.01 || fog.style.opacity !== '0') {
    fog.style.opacity = String(Math.min(0.9, dens * 1.1));
    const v = Math.round(225 - sky.nightFactor * 190);
    fog.style.background = `rgb(${v},${v + 4},${v + 8})`;
  }

  composer.render();

  if (game.state === 'menu') hud.draw(dt, null);
  else {
    hud.draw(running ? dt : 0, ['crashed','debrief'].includes(game.state) ? null : {
      mission: game.mission,
      body: game.body, camera, view: rig.view, traffic: traffic.flyers, rings, ringTarget: rings.target, touch: game.touch,
    });
  }
}

boot().catch((e) => { console.error(e); fatal('Something went wrong while starting the game.\n' + (e && e.message ? e.message : e)); });
