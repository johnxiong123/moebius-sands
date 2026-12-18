// Adaptive stereo score and procedural acoustic effects.
const unit = (x) => Math.min(1, Math.max(0, x));
const random = (a, b) => a + Math.random() * (b - a);

// D-Major-9 Pentatonic scale frequencies (Hz): D4..D6
const SCALE = [
  293.66, // D4
  329.63, // E4
  369.99, // F#4
  440.0, // A4
  493.88, // B4
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0, // A5
  987.77, // B5
  1174.66, // D6
];

export class HealingAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.shimmerIn = null;
    this.windFilter = null;
    this.windGain = null;

    this.muted = false;
    this.initialized = false;
    this.awakenedLayers = 0;
    this.birdTimer = random(9, 16);
    this.blend = 0;
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
    } catch {
      return;
    }

    const now = this.ctx.currentTime;

    // Master output bus with soft safety dynamics
    this.master = this.ctx.createGain();
    this.master.gain.setValueAtTime(this.muted ? 0.0001 : 0.68, now);
    this.master.connect(this.ctx.destination);

    // Warm ethereal stereo ping-pong delay shimmer bus for all chimes & harp notes
    const delayL = this.ctx.createDelay(1.2);
    const delayR = this.ctx.createDelay(1.2);
    delayL.delayTime.value = 0.34;
    delayR.delayTime.value = 0.49;

    const fbL = this.ctx.createGain();
    const fbR = this.ctx.createGain();
    fbL.gain.value = 0.42;
    fbR.gain.value = 0.42;

    const dampFilter = this.ctx.createBiquadFilter();
    dampFilter.type = 'lowpass';
    dampFilter.frequency.value = 2600;

    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0.48;

    this.shimmerIn = this.ctx.createGain();
    this.shimmerIn.connect(this.master);
    this.shimmerIn.connect(delayL);
    delayL.connect(dampFilter);
    dampFilter.connect(fbL);
    fbL.connect(delayR);
    delayR.connect(fbR);
    fbR.connect(delayL);
    for (const [delay, pan] of [
      [delayL, -0.62],
      [delayR, 0.62],
    ]) {
      const stereo = this.ctx.createStereoPanner();
      stereo.pan.value = pan;
      delay.connect(stereo).connect(wetGain);
    }
    wetGain.connect(this.master);

    // 1. Pink-noise sculpted desert wind
    const bufLen = this.ctx.sampleRate * 4;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    this.pink = noiseBuf;
    this.gravel = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    this.spray = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const grains = this.gravel.getChannelData(0),
      spray = this.spray.getChannelData(0);
    let brown = 0,
      grit = 0;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      spray[i] = white;
      brown = 0.975 * brown + 0.14 * white;
      grit = Math.random() < 0.006 ? 1 : grit * 0.993;
      grains[i] = Math.tanh(brown) * (0.27 + 0.73 * grit);
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
      b6 = white * 0.115926;
    }

    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.setValueAtTime(340, now);
    this.windFilter.Q.setValueAtTime(1.15, now);

    this.windGain = this.ctx.createGain();
    this.windGain.gain.setValueAtTime(0.06, now);

    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    windSrc.start(now);

    const ctx = this.ctx;
    const bed = (buffer, hz) => {
      const src = ctx.createBufferSource(),
        bp = ctx.createBiquadFilter(),
        gain = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      bp.type = 'bandpass';
      bp.frequency.value = hz;
      gain.gain.value = 0;
      src.connect(bp).connect(gain).connect(this.master);
      src.start(now, random(0, 3));
      return gain.gain;
    };
    this.lapping = bed(this.pink, 620);
    this.sandSkim = bed(this.gravel, 1950);
    this.waterSkim = bed(this.spray, 3200);
    this.bgmFilter = ctx.createBiquadFilter();
    this.bgmFilter.type = 'lowpass';
    this.bgmFilter.Q.value = -0.5;
    this.setPaletteMood(this.paletteId);
    this.bgmMasterGain = ctx.createGain();
    this.bgmMasterGain.gain.value = 0;
    this.bgmFilter.connect(this.bgmMasterGain).connect(this.master);
    this.bgmOasisGain = ctx.createGain();
    this.bgmDunesGain = ctx.createGain();
    this.bgmOasisGain.gain.value = 0;
    this.bgmOasisGain.connect(this.bgmFilter);
    this.bgmDunesGain.connect(this.bgmFilter);
    this.initialized = true;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    this.musicReady = this._startMusic().catch(() => false);
  }

  async _startMusic() {
    const ctx = this.ctx;
    const buffers = await Promise.all(
      ['oasis', 'dunes'].map(async (name) => {
        const response = await fetch('./assets/audio/bgm_' + name + '.mp3');
        if (!response.ok) throw Error('Score unavailable');
        return ctx.decodeAudioData(await response.arrayBuffer());
      }),
    );
    const start = ctx.currentTime + 0.08;
    buffers.forEach((buffer, i) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(i ? this.bgmDunesGain : this.bgmOasisGain);
      src.start(start);
    });
    this.bgmMasterGain.gain.setValueAtTime(0, start).linearRampToValueAtTime(0.36, start + 2.5);
    return true;
  }

  setPaletteMood(id) {
    this.paletteId = id;
    this.bgmFilter?.frequency.setTargetAtTime(
      id === 'night' ? 2200 : id === 'dusk' ? 3400 : 16000,
      this.ctx.currentTime,
      0.65,
    );
  }

  // Synthesizes a crystalline Moebius brass wind-chime / harp tone with airy metallic overtone
  _playBell(freq, startTime, duration = 2.6, gainPeak = 0.12) {
    if (!this.ctx || !this.shimmerIn) return;

    const fund = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    fund.type = 'sine';
    overtone.type = 'triangle';
    fund.frequency.setValueAtTime(freq, startTime);
    // Warm resonant harmonic overtone (~2.76x bell-like partial, softly mixed)
    overtone.frequency.setValueAtTime(freq * 2.0, startTime);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPeak, startTime + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const ovGain = this.ctx.createGain();
    ovGain.gain.setValueAtTime(gainPeak * 0.22, startTime);
    ovGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.45);

    fund.connect(env);
    overtone.connect(ovGain);
    ovGain.connect(env);
    env.connect(this.shimmerIn);

    fund.start(startTime);
    overtone.start(startTime);
    fund.stop(startTime + duration + 0.05);
    overtone.stop(startTime + duration * 0.55);
  }

  // Common attack and release for resonators, filtered noise and modal tones.
  _voice(buffer, hz, gain, attack, decay, time, bus = this.master, type = 'bandpass', q = 1, endHz) {
    const ctx = this.ctx,
      env = ctx.createGain();
    const src = buffer ? ctx.createBufferSource() : ctx.createOscillator();
    if (buffer) {
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = hz;
      filter.Q.value = q;
      src.connect(filter).connect(env);
      src.start(time, random(0, 3), q > 10 ? 0.006 : attack + decay);
    } else {
      src.frequency.setValueAtTime(hz, time);
      if (endHz) src.frequency.exponentialRampToValueAtTime(endHz, time + attack + decay);
      src.connect(env);
      src.start(time);
      src.stop(time + attack + decay + 0.002);
    }
    env.gain
      .setValueAtTime(0, time)
      .linearRampToValueAtTime(gain, time + attack)
      .exponentialRampToValueAtTime(0.00001, time + attack + decay)
      .linearRampToValueAtTime(0, time + attack + decay + 0.001);
    env.connect(bus);
  }

  _drops(t, count, scale) {
    // Soft broadband micro-droplet taps (no cartoon sine chirps).
    for (let i = 0; i < count; i++) {
      this._voice(
        this.spray,
        random(1400, 2600),
        random(0.012, 0.024) * scale,
        0.008,
        0.045,
        t + 0.04 + (0.24 * (i + Math.random())) / Math.max(1, count),
        this.master,
        'bandpass',
        2.4,
      );
    }
  }

  playWaterSplash(strength = 0.6) {
    if (!this.initialized || this.muted) return;
    const t = this.ctx.currentTime,
      k = unit(strength);
    if (t - (this.lastSplash ?? -Infinity) < 0.38) return;
    this.lastSplash = t;
    // Silky low-mid water swell + gentle mist tail (soft attack, zero harsh buzz).
    this._voice(this.pink, 260 + 180 * k, 0.11 + 0.16 * k, 0.055, 0.34, t, this.master, 'lowpass', 0.7);
    this._voice(this.spray, 850 + 900 * k, 0.028 + 0.055 * k, 0.065, 0.42, t, this.master, 'bandpass', 0.9);
    if (k > 0.35) this._drops(t, 2, 0.7 * k);
  }

  playCollisionImpact(surfaceType = 'stone', strength = 0.5) {
    if (!this.initialized || this.muted) return;
    const ctx = this.ctx,
      t = ctx.currentTime;
    if (t - (this.lastImpact ?? -Infinity) < 0.115) return;
    this.lastImpact = t;
    if (surfaceType === 'water') return this.playWaterSplash(strength);
    const bus = ctx.createGain(),
      send = ctx.createGain();
    bus.gain.value = 0.08 + 0.36 * unit(strength) ** 2;
    send.gain.value = 0.18;
    bus.connect(this.master);
    bus.connect(send).connect(this.shimmerIn);
    const tone = (hz, g, d) => this._voice(null, hz, g, 0.002, d, t, bus);
    if (surfaceType.startsWith('wood')) {
      for (const hz of [150, 320]) this._voice(this.spray, hz, 4, 0.005, 0.105, t, bus, 'bandpass', 20);
      tone(150, 0.23, 0.105);
    } else if (surfaceType === 'urn') {
      tone(690, 0.48, 0.135);
      tone(1180, 0.24, 0.135);
      this._voice(this.gravel, 2200, 0.54, 0.003, 0.08, t, bus);
    } else {
      tone(random(95, 150), 0.65, 0.09);
      for (const hz of [540, 890, 1340]) tone(hz, 0.047, 0.042);
      this._voice(this.gravel, random(1400, 2500), 1.2, 0.006, 0.1, t, bus);
    }
  }

  playFootstep(surfaceType, speedNorm = 0.6) {
    if (!this.initialized || this.muted) return;
    const t = this.ctx.currentTime,
      k = 0.44 + 0.56 * unit(speedNorm);
    if (surfaceType === 'water') {
      this._voice(this.pink, 520, 0.48 * k, 0.013, 0.17, t, this.master, 'lowpass');
      this._voice(this.spray, 2180, 0.08 * k, 0.015, 0.16, t);
      this._drops(t, 2, 0.54 * k);
    } else if (surfaceType === 'grass') {
      this._voice(this.spray, random(1800, 4500), 0.12 * k, 0.017, 0.073, t);
    } else if (
      surfaceType.startsWith('wood') ||
      ['rock', 'stone', 'stone_bridge', 'stone_ruin'].includes(surfaceType)
    ) {
      const wood = surfaceType.startsWith('wood');
      for (const f of wood ? [165, 370] : [310, 1080])
        this._voice(null, f, k * (f < 350 ? 0.082 : 0.028), 0.003, wood ? 0.069 : 0.049, t);
    } else {
      this._voice(this.gravel, random(850, 2100), 0.59 * k, 0.013, 0.067, t);
    }
  }

  playDialogueChime() {
    if (!this.initialized || this.muted) return;
    this._playBell(SCALE[2], this.ctx.currentTime, 1.14, 0.055);
    this._playBell(SCALE[5], this.ctx.currentTime + 0.093, 1.48, 0.041);
  }

  playMountToggle(mounted) {
    if (!this.initialized || this.muted) return;
    const t = this.ctx.currentTime;
    this._voice(this.pink, 780, 0.31, 0.064, 0.28, t);
    this._voice(null, mounted ? 440 : 294, 0.066, 0.003, 0.13, t + 0.032);
    this._voice(null, 1206, 0.018, 0.003, 0.09, t + 0.042, this.shimmerIn);
  }

  playMotePickup(count = 1) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const idx = (count + 3) % SCALE.length;
    const f1 = SCALE[idx];
    const f2 = SCALE[Math.min(SCALE.length - 1, idx + 2)];
    this._playBell(f1, now, 1.9, 0.11);
    this._playBell(f2, now + 0.08, 2.2, 0.075);
  }

  playResonancePulse() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    // Ethereal Dmaj9 open chime chord bloom
    const chord = [SCALE[0], SCALE[3], SCALE[5], SCALE[6], SCALE[8]];
    chord.forEach((f, i) => {
      this._playBell(f, now + i * 0.065, 3.4, 0.095 - i * 0.01);
    });
  }

  playTowerAwaken(awakenedCount = 1) {
    this.awakenedLayers = awakenedCount;
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const startIdx = Math.min(3, awakenedCount - 1);
    const notes = [
      SCALE[startIdx],
      SCALE[startIdx + 2],
      SCALE[startIdx + 3],
      SCALE[startIdx + 5],
      SCALE[Math.min(SCALE.length - 1, startIdx + 7)],
    ];
    notes.forEach((f, i) => {
      this._playBell(f, now + i * 0.13, 4.2, 0.125);
    });
  }

  playFinaleChord() {
    this.awakenedLayers = 5;
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    // Full sweeping Dmaj9 harp & cathedral wind-chime cascade
    SCALE.forEach((f, i) => {
      this._playBell(f, now + i * 0.11, 5.2, 0.11);
    });
  }

  playPaletteChime(index = 0) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const f = SCALE[(index * 2 + 2) % SCALE.length];
    this._playBell(f, now, 1.7, 0.065);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.linearRampToValueAtTime(this.muted ? 0.0001 : 0.68, now + 0.18);
    }
    return this.muted;
  }

  update(dt, playerState) {
    if (!this.initialized || !this.ctx || !this.windFilter || !this.windGain) return;

    const now = this.ctx.currentTime;
    const palette = globalThis.document?.body?.dataset.palette;
    if (palette && palette !== this.lastScenePalette) {
      this.lastScenePalette = palette;
      this.setPaletteMood(palette);
    }
    const { position, speed = 0, altitude = 0, isGliding, overWater, onBridge } = playerState ?? {};
    const v = unit(Math.abs(speed) / 34),
      h = unit(altitude / 38);
    const d = position ? Math.hypot(position.x - 85, position.z - 70) : Infinity;
    const x = unit((d - 32) / 42);
    const oasisBlend = 1 - x * x * (3 - 2 * x);
    if (this.blend !== oasisBlend) {
      this.blend = oasisBlend;
      // Equal power at equilibrium, 95% settled in 3.45 seconds.
      this.bgmOasisGain.gain.setTargetAtTime(Math.sin((oasisBlend * Math.PI) / 2), now, 1.15);
      this.bgmDunesGain.gain.setTargetAtTime(Math.cos((oasisBlend * Math.PI) / 2), now, 1.15);
    }
    this.windFilter.frequency.setTargetAtTime(260 + 640 * v + 460 * h + (isGliding ? 240 : 0), now, 0.16);
    this.windGain.gain.setTargetAtTime((0.05 + 0.17 * v + 0.08 * h) * (1 - 0.65 * oasisBlend), now, 0.18);
    const lap = 0.13 + 0.055 * Math.sin(now * 1.8) + 0.036 * Math.sin(now * 2.67);
    this.lapping.setTargetAtTime(lap * oasisBlend, now, 0.23);
    const skim = speed > 4 && !onBridge && h < 0.05;
    this.sandSkim.setTargetAtTime(skim && !overWater ? 0.19 * v : 0, now, 0.15);
    this.waterSkim.setTargetAtTime(skim && overWater ? 0.083 * v : 0, now, 0.15);
    if (!this.muted && oasisBlend > 0.05 && (this.birdTimer -= dt) <= 0) {
      this.birdTimer = random(9, 16);
      const i = Math.floor(random(4, 8));
      for (const [f, t] of [
        [SCALE[i], now],
        [SCALE[i + 2], now + 0.24],
      ]) {
        this._voice(null, 2 * f, 0.013 * oasisBlend, 0.05, 0.19, t, this.shimmerIn, 'bandpass', 1, 2.12 * f);
      }
    }
  }
}
