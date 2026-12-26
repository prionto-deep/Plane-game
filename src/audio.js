/**
 * Procedural Web Audio synthesizer for jet engine, afterburner roar, wind rush,
 * stall warning, autocannon, missile whoosh, IR lock-on tones, RWR warning,
 * flare pops, hit confirmation, explosions, and wave clear chimes.
 * Zero external audio files.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.enabled = true;
    this.unlocked = false;

    this.turbineOsc = null;
    this.turbineGain = null;
    this.jetFilter = null;
    this.jetGain = null;
    this.abFilter = null;
    this.abGain = null;
    this.windFilter = null;
    this.windGain = null;
    this._stallTimer = 0;
    this._rwrTimer = 0;
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.34 : 0.0;
    this.master.connect(this.ctx.destination);

    const sr = this.ctx.sampleRate;
    const len = sr * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, sr);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // 1. High-pitched turbine spool hum
    this.turbineOsc = this.ctx.createOscillator();
    this.turbineOsc.type = 'sawtooth';
    this.turbineOsc.frequency.value = 180;
    const turbineLP = this.ctx.createBiquadFilter();
    turbineLP.type = 'bandpass';
    turbineLP.frequency.value = 420;
    turbineLP.Q.value = 2.5;
    this.turbineGain = this.ctx.createGain();
    this.turbineGain.gain.value = 0.0;
    this.turbineOsc.connect(turbineLP);
    turbineLP.connect(this.turbineGain);
    this.turbineGain.connect(this.master);
    this.turbineOsc.start();

    // 2. Jet exhaust broadband roar
    const jetNoise = this.ctx.createBufferSource();
    jetNoise.buffer = this.noiseBuf;
    jetNoise.loop = true;
    this.jetFilter = this.ctx.createBiquadFilter();
    this.jetFilter.type = 'lowpass';
    this.jetFilter.frequency.value = 400;
    this.jetGain = this.ctx.createGain();
    this.jetGain.gain.value = 0.0;
    jetNoise.connect(this.jetFilter);
    this.jetFilter.connect(this.jetGain);
    this.jetGain.connect(this.master);
    jetNoise.start();

    // 3. Deep afterburner rumble
    const abNoise = this.ctx.createBufferSource();
    abNoise.buffer = this.noiseBuf;
    abNoise.loop = true;
    this.abFilter = this.ctx.createBiquadFilter();
    this.abFilter.type = 'lowpass';
    this.abFilter.frequency.value = 140;
    this.abFilter.Q.value = 1.6;
    this.abGain = this.ctx.createGain();
    this.abGain.gain.value = 0.0;
    abNoise.connect(this.abFilter);
    this.abFilter.connect(this.abGain);
    this.abGain.connect(this.master);
    abNoise.start();

    // 4. Airspeed slipstream wind rush
    const windNoise = this.ctx.createBufferSource();
    windNoise.buffer = this.noiseBuf;
    windNoise.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 900;
    this.windFilter.Q.value = 0.8;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.0;
    windNoise.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    windNoise.start();

    this.unlocked = true;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.34 : 0.0, this.ctx.currentTime, 0.05);
    }
  }

  update(dt, flightState, isPlaying, hasIncomingMissile = false) {
    if (!this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (!isPlaying || flightState.crashed) {
      this.turbineGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.jetGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.abGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.windGain.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    const thr = flightState.throttle;
    const ab = flightState.afterburnerFactor;
    const spdNorm = Math.min(1.0, flightState.speedMs / 440.0);

    this.turbineOsc.frequency.setTargetAtTime(140 + thr * 280 + ab * 90, now, 0.08);
    this.turbineGain.gain.setTargetAtTime(0.035 + thr * 0.06, now, 0.08);

    this.jetFilter.frequency.setTargetAtTime(260 + thr * 950 + ab * 700, now, 0.08);
    this.jetGain.gain.setTargetAtTime(0.11 + thr * 0.2, now, 0.08);

    this.abFilter.frequency.setTargetAtTime(120 + ab * 190, now, 0.06);
    this.abGain.gain.setTargetAtTime(ab * 0.36, now, 0.06);

    this.windFilter.frequency.setTargetAtTime(500 + spdNorm * 1600, now, 0.08);
    this.windGain.gain.setTargetAtTime(0.025 + spdNorm * 0.12, now, 0.08);

    if (flightState.isStalling) {
      this._stallTimer -= dt;
      if (this._stallTimer <= 0) {
        this._stallTimer = 0.28;
        this.playBeep(880, 0.09, 0.2);
      }
    } else {
      this._stallTimer = 0;
    }

    if (hasIncomingMissile) {
      this._rwrTimer -= dt;
      if (this._rwrTimer <= 0) {
        this._rwrTimer = 0.16;
        this.playBeep(1780, 0.065, 0.28);
      }
    } else {
      this._rwrTimer = 0;
    }
  }

  playBeep(freq = 640, duration = 0.08, volume = 0.16, type = 'triangle') {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  playCannonShot() {
    if (!this.unlocked || !this.ctx || !this.enabled || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620 + Math.random() * 180, now);
    bp.Q.value = 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(now, Math.random() * 0.8, 0.06);

    const punch = this.ctx.createOscillator();
    punch.type = 'sawtooth';
    punch.frequency.setValueAtTime(160, now);
    punch.frequency.exponentialRampToValueAtTime(52, now + 0.045);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.18, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    punch.connect(pg);
    pg.connect(this.master);
    punch.start(now);
    punch.stop(now + 0.055);
  }

  playMissileLaunch() {
    if (!this.unlocked || !this.ctx || !this.enabled || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, now);
    bp.frequency.exponentialRampToValueAtTime(320, now + 0.65);
    bp.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.55, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(now, 0, 0.74);
  }

  playFlarePop() {
    if (!this.unlocked || !this.ctx || !this.enabled || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1400, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.master);
    src.start(now, Math.random(), 0.16);
  }

  playLockTone(locked) {
    this.playBeep(locked ? 1320 : 880, locked ? 0.11 : 0.07, locked ? 0.18 : 0.1, 'square');
  }

  playHitTick() {
    this.playBeep(2100, 0.032, 0.14, 'square');
  }

  playWaveClear() {
    this.playBeep(523.25, 0.14, 0.2, 'triangle');
    setTimeout(() => this.playBeep(659.25, 0.14, 0.2, 'triangle'), 120);
    setTimeout(() => this.playBeep(783.99, 0.26, 0.22, 'triangle'), 240);
  }

  playExplosion(distanceMeters = 0) {
    if (!this.unlocked || !this.ctx || !this.enabled || !this.noiseBuf) return;
    const atten = Math.max(0.18, Math.min(1.0, 1.0 - distanceMeters / 4200));
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1100 * atten + 200, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + 0.95);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.75 * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.master);
    src.start(now, 0, 1.1);
  }

  playCrash() {
    this.playExplosion(0);
  }

  dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
