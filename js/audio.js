// Procedural audio: engine, wind and a few cues. Everything is synthesised, no files.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  start(type) {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = last * 0.6 + w * 0.4; d[i] = w * 0.5 + last * 0.5; }
      this.noiseBuf = buf;
      const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
      // wind
      this.windF = ctx.createBiquadFilter(); this.windF.type = 'lowpass'; this.windF.frequency.value = 400;
      this.windG = ctx.createGain(); this.windG.gain.value = 0;
      noise().connect(this.windF).connect(this.windG).connect(this.master);
      // jet: roar (band-passed noise) + rumble + turbine whine
      this.jetF = ctx.createBiquadFilter(); this.jetF.type = 'bandpass'; this.jetF.Q.value = 0.6;
      this.jetG = ctx.createGain(); this.jetG.gain.value = 0;
      noise().connect(this.jetF).connect(this.jetG).connect(this.master);
      this.rumF = ctx.createBiquadFilter(); this.rumF.type = 'lowpass'; this.rumF.frequency.value = 110;
      this.rumG = ctx.createGain(); this.rumG.gain.value = 0;
      noise().connect(this.rumF).connect(this.rumG).connect(this.master);
      this.whine = ctx.createOscillator(); this.whine.type = 'sawtooth';
      this.whineF = ctx.createBiquadFilter(); this.whineF.type = 'bandpass'; this.whineF.Q.value = 6;
      this.whineG = ctx.createGain(); this.whineG.gain.value = 0;
      this.whine.connect(this.whineF).connect(this.whineG).connect(this.master); this.whine.start();
      // piston engine: two detuned saws through a low-pass
      this.propA = ctx.createOscillator(); this.propA.type = 'sawtooth';
      this.propB = ctx.createOscillator(); this.propB.type = 'square';
      this.propF = ctx.createBiquadFilter(); this.propF.type = 'lowpass'; this.propF.frequency.value = 600;
      this.propG = ctx.createGain(); this.propG.gain.value = 0;
      this.propA.connect(this.propF); this.propB.connect(this.propF); this.propF.connect(this.propG).connect(this.master);
      this.propA.start(); this.propB.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.type = type;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  update(o) {
    // o: { throttle, ab, speed, rpm, external, paused }
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.08;
    const on = o.paused ? 0 : 1;
    const ext = o.external ? 1 : 0.55;
    this.windG.gain.setTargetAtTime(on * Math.min(0.5, (o.speed / 340) * 0.5) * (o.external ? 0.7 : 1), t, k);
    this.windF.frequency.setTargetAtTime(250 + o.speed * 4.5, t, k);
    if (this.type === 'jet') {
      const th = o.throttle;
      this.jetF.frequency.setTargetAtTime(500 + th * 1500, t, k);
      this.jetG.gain.setTargetAtTime(on * ext * (0.05 + th * 0.2 + o.ab * 0.3), t, k);
      this.rumG.gain.setTargetAtTime(on * ext * (0.1 + th * 0.35 + o.ab * 0.9), t, k);
      this.whine.frequency.setTargetAtTime(900 + th * 2600, t, 0.3);
      this.whineF.frequency.setTargetAtTime(900 + th * 2600, t, 0.3);
      this.whineG.gain.setTargetAtTime(on * 0.022 * (1 - o.ab * 0.5), t, k);
      this.propG.gain.setTargetAtTime(0, t, k);
    } else {
      const f = 38 + o.rpm * 62;
      this.propA.frequency.setTargetAtTime(f, t, 0.12);
      this.propB.frequency.setTargetAtTime(f * 1.503, t, 0.12);
      this.propF.frequency.setTargetAtTime(300 + o.rpm * 900, t, k);
      this.propG.gain.setTargetAtTime(on * ext * (0.05 + o.rpm * 0.14), t, k);
      this.jetG.gain.setTargetAtTime(0, t, k); this.rumG.gain.setTargetAtTime(on * o.rpm * 0.2, t, k); this.whineG.gain.setTargetAtTime(0, t, k);
    }
  }

  _burst(dur, f0, f1, gain, type = 'lowpass') {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  _tone(freq, dur, gain, type = 'sine', when = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }

  combat(type, hostile) {
    switch (type) {
      case 'locked': this._tone(1150, 0.22, 0.16); break;
      case 'launch':
        if (hostile) { this.warn(); this._tone(730, 0.23, 0.14, 'square', 0.13); }
        else { this._burst(1.05, 3800, 120, 0.95); this._tone(75, 0.32, 0.35); }
        break;
      case 'gun': this._burst(0.13, 2400, 100, 0.75); this._tone(95, 0.1, 0.33); break;
      case 'flare': this._burst(0.62, 4200, 490, 0.68, 'bandpass'); break;
      case 'hit': this._tone(780, 0.07, 0.15); break;
      case 'damage': this._burst(0.9, 2900, 45, 1.25); this._tone(62, 0.45, 0.73); break;
      case 'kill': this._burst(1.6, 870, 48, 0.9); this._tone(56, 1, 0.5); break;
    }
  }

  crash() { this._burst(2.4, 1400, 40, 1.4); this._tone(48, 1.2, 0.9); }
  touchdown(hard) { this._burst(0.35, 900, 200, 0.25 + hard * 0.5, 'bandpass'); this._tone(70, 0.25, 0.3 + hard * 0.4); }
  gear() { this._burst(0.5, 300, 120, 0.25); this._tone(90, 0.4, 0.15, 'square'); }
  ring() { this._tone(880, 0.18, 0.2, 'triangle'); this._tone(1320, 0.3, 0.2, 'triangle', 0.09); }
  finish() { [660, 880, 1100, 1320].forEach((f, i) => this._tone(f, 0.35, 0.2, 'triangle', i * 0.11)); }
  warn() { this._tone(520, 0.12, 0.12, 'square'); }
  click() { this._tone(1500, 0.04, 0.06, 'square'); }
}
