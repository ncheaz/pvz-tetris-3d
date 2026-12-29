// Procedural PvZ Web Audio synthesizer: zero external assets, graceful no-op
// when Web Audio is unavailable or still waiting for a user gesture.

export const SFX_NAMES = Object.freeze([
  'move',
  'rotate',
  'hardDrop',
  'pieceLock',
  'peaVolley',
  'lineClear',
  'tetris',
  'tSpin',
  'sunEarned',
  'zombieHit',
  'zombieDefeated',
  'cherryBomb',
  'iceShroom',
  'jalapeno',
  'lawnmower',
  'waveApproaching',
  'gameOver',
]);

const DEFAULT_VOLUME = 0.65;
const MAX_HISTORY = 30;

function clampVolume(value, fallback = DEFAULT_VOLUME) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

function resolveContextClass(explicit, failed) {
  if (failed) return null;
  if (explicit !== undefined) {
    return typeof explicit === 'function' ? explicit : null;
  }
  if (typeof globalThis === 'undefined') return null;
  if (typeof globalThis.AudioContext === 'function') return globalThis.AudioContext;
  if (typeof globalThis.webkitAudioContext === 'function') return globalThis.webkitAudioContext;
  return null;
}

function safeCall(target, method, ...args) {
  if (!target || typeof target[method] !== 'function') return undefined;
  try {
    return target[method](...args);
  } catch {
    return undefined;
  }
}

function clampFreq(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 1;
  return Math.max(1, Math.min(20000, num));
}

export class SoundEngine {
  constructor(options = {}) {
    this._explicitContextClass = Object.prototype.hasOwnProperty.call(
      options,
      'AudioContextClass',
    )
      ? options.AudioContextClass
      : undefined;
    this._initFailed = false;
    this.context = null;
    this.masterGain = null;
    this._noiseBuffer = null;

    this.volume = clampVolume(options.volume, DEFAULT_VOLUME);
    this.muted = Boolean(options.muted);
    this.unlocked = false;
    this.playedCount = 0;
    this.lastSound = null;
    this.playedHistory = [];
  }

  isSupported() {
    return Boolean(resolveContextClass(this._explicitContextClass, this._initFailed));
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyMasterGain();
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  setVolume(value) {
    this.volume = clampVolume(value, this.volume);
    this._applyMasterGain();
    return this.volume;
  }

  getVolume() {
    return this.volume;
  }

  getState() {
    return {
      supported: this.isSupported(),
      unlocked: this.unlocked,
      muted: this.muted,
      volume: this.volume,
      playedCount: this.playedCount,
      lastSound: this.lastSound,
    };
  }

  getContext() {
    return this.context;
  }

  getMasterGain() {
    return this.masterGain;
  }

  unlock() {
    if (this._initFailed) return false;
    const Ctx = resolveContextClass(this._explicitContextClass, this._initFailed);
    if (!Ctx) return false;
    try {
      if (!this.context) {
        const ctx = new Ctx();
        if (!ctx || typeof ctx !== 'object') {
          this._initFailed = true;
          return false;
        }
        this.context = ctx;
        this._noiseBuffer = null;
        if (typeof ctx.createGain === 'function') {
          try {
            this.masterGain = ctx.createGain();
            if (this.masterGain && this.masterGain.gain) {
              this.masterGain.gain.value = this.muted ? 0 : this.volume;
            }
            if (typeof this.masterGain.connect === 'function') {
              this.masterGain.connect(ctx.destination);
            }
          } catch {
            this.masterGain = null;
          }
        }
      }
      if (this.context.state === 'suspended' && typeof this.context.resume === 'function') {
        try {
          const pending = this.context.resume();
          if (pending && typeof pending.catch === 'function') pending.catch(() => {});
        } catch {
          /* Autoplay lock is expected until a later gesture. */
        }
      }
      this.unlocked = true;
      this._applyMasterGain();
      return true;
    } catch {
      this._initFailed = true;
      this.context = null;
      this.masterGain = null;
      this.unlocked = false;
      return false;
    }
  }

  async resume() {
    if (!this.unlock()) return false;
    const ctx = this.context;
    if (!ctx || typeof ctx.resume !== 'function') return true;
    try {
      if (ctx.state === 'suspended') await ctx.resume();
    } catch {
      /* Resume can be rejected without a user gesture; heartbeat stays safe. */
    }
    return true;
  }

  _applyMasterGain() {
    if (!this.masterGain || !this.masterGain.gain) return;
    const target = this.muted ? 0 : this.volume;
    try {
      this.masterGain.gain.value = target;
    } catch {
      /* ignore readonly mock gain */
    }
  }

  play(soundName, options = {}) {
    this.playedCount += 1;
    this.lastSound = soundName;
    this.playedHistory.push(soundName);
    if (this.playedHistory.length > MAX_HISTORY) this.playedHistory.shift();

    if (this.muted) return false;
    const ctx = this.context;
    if (!ctx || typeof ctx !== 'object') return false;

    const recipe = this._recipes[soundName];
    if (typeof recipe !== 'function') return false;
    try {
      recipe.call(this, options || {});
      return true;
    } catch {
      return false;
    }
  }

  _output() {
    return this.masterGain || (this.context ? this.context.destination : null);
  }

  _getNoiseBuffer() {
    if (this._noiseBuffer) return this._noiseBuffer;
    const ctx = this.context;
    if (!ctx || typeof ctx.createBuffer !== 'function') return null;
    try {
      const sampleRate = Number(ctx.sampleRate) > 0 ? Number(ctx.sampleRate) : 44100;
      const length = Math.max(1, Math.floor(sampleRate * 0.5));
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer && typeof buffer.getChannelData === 'function' ? buffer.getChannelData(0) : null;
      if (data) {
        for (let i = 0; i < data.length; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
      }
      this._noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }

  _tone({
    type = 'sine',
    freq = 440,
    freqEnd = null,
    start = 0,
    duration = 0.08,
    peak = 0.18,
    attack = 0.005,
    filterType = null,
    filterFreq = 1200,
    filterFreqEnd = null,
    filterQ = 0.8,
    detune = 0,
  } = {}) {
    const ctx = this.context;
    const out = this._output();
    if (!ctx || !out || typeof ctx.createOscillator !== 'function') return;
    const osc = ctx.createOscillator();
    if (!osc) return;
    const gain = typeof ctx.createGain === 'function' ? ctx.createGain() : null;
    if (!gain) return;

    const now = Number(ctx.currentTime) || 0;
    const t0 = now + Math.max(0, start);
    const dur = Math.max(0.01, duration);
    const end = t0 + dur;
    const safePeak = Math.max(0.0002, Math.min(1, peak));

    try {
      osc.type = type;
      if (osc.detune && detune) osc.detune.value = detune;
      if (osc.frequency) {
        safeCall(osc.frequency, 'setValueAtTime', clampFreq(freq), t0);
        if (freqEnd !== null && freqEnd !== undefined) {
          safeCall(osc.frequency, 'exponentialRampToValueAtTime', clampFreq(freqEnd), end);
        }
      }
      if (gain.gain) {
        safeCall(gain.gain, 'setValueAtTime', 0.0001, t0);
        safeCall(gain.gain, 'linearRampToValueAtTime', safePeak, t0 + Math.min(attack, dur * 0.5));
        safeCall(gain.gain, 'exponentialRampToValueAtTime', 0.0001, end);
      }

      if (filterType && typeof ctx.createBiquadFilter === 'function') {
        const filter = ctx.createBiquadFilter();
        if (filter) {
          filter.type = filterType;
          if (filter.frequency) {
            safeCall(filter.frequency, 'setValueAtTime', clampFreq(filterFreq), t0);
            if (filterFreqEnd !== null && filterFreqEnd !== undefined) {
              safeCall(filter.frequency, 'exponentialRampToValueAtTime', clampFreq(filterFreqEnd), end);
            }
          }
          if (filter.Q) filter.Q.value = filterQ;
          osc.connect(filter);
          filter.connect(gain);
        } else {
          osc.connect(gain);
        }
      } else {
        osc.connect(gain);
      }
      gain.connect(out);
      safeCall(osc, 'start', t0);
      safeCall(osc, 'stop', end + 0.03);
    } catch {
      /* Scheduling failures stay silent and never break gameplay. */
    }
  }

  _noise({
    start = 0,
    duration = 0.1,
    peak = 0.16,
    attack = 0.004,
    filterType = null,
    filterFreq = 900,
    filterFreqEnd = null,
    filterQ = 1,
  } = {}) {
    const ctx = this.context;
    const out = this._output();
    if (!ctx || !out || typeof ctx.createBufferSource !== 'function') return;
    const buffer = this._getNoiseBuffer();
    if (!buffer) return;

    try {
      const source = ctx.createBufferSource();
      if (!source) return;
      source.buffer = buffer;
      const gain = ctx.createGain();
      if (!gain) return;

      const now = Number(ctx.currentTime) || 0;
      const t0 = now + Math.max(0, start);
      const dur = Math.max(0.01, duration);
      const end = t0 + dur;
      const safePeak = Math.max(0.0002, Math.min(1, peak));

      if (gain.gain) {
        safeCall(gain.gain, 'setValueAtTime', 0.0001, t0);
        safeCall(gain.gain, 'linearRampToValueAtTime', safePeak, t0 + Math.min(attack, dur * 0.5));
        safeCall(gain.gain, 'exponentialRampToValueAtTime', 0.0001, end);
      }

      if (filterType && typeof ctx.createBiquadFilter === 'function') {
        const filter = ctx.createBiquadFilter();
        if (filter) {
          filter.type = filterType;
          if (filter.frequency) {
            safeCall(filter.frequency, 'setValueAtTime', clampFreq(filterFreq), t0);
            if (filterFreqEnd !== null && filterFreqEnd !== undefined) {
              safeCall(filter.frequency, 'exponentialRampToValueAtTime', clampFreq(filterFreqEnd), end);
            }
          }
          if (filter.Q) filter.Q.value = filterQ;
          source.connect(filter);
          filter.connect(gain);
        } else {
          source.connect(gain);
        }
      } else {
        source.connect(gain);
      }
      gain.connect(out);
      safeCall(source, 'start', t0);
      safeCall(source, 'stop', end + 0.02);
    } catch {
      /* ignore */
    }
  }

  get _recipes() {
    return {
      move() {
        this._tone({ type: 'triangle', freq: 260, freqEnd: 180, duration: 0.035, peak: 0.16 });
      },
      rotate() {
        this._tone({ type: 'sine', freq: 380, freqEnd: 580, duration: 0.055, peak: 0.15 });
        this._tone({ type: 'triangle', freq: 720, freqEnd: 840, duration: 0.03, peak: 0.05, start: 0.02 });
      },
      hardDrop() {
        this._tone({ type: 'triangle', freq: 150, freqEnd: 48, duration: 0.095, peak: 0.28 });
        this._noise({ duration: 0.055, peak: 0.12, filterType: 'lowpass', filterFreq: 700 });
      },
      pieceLock() {
        this._tone({ type: 'sine', freq: 190, freqEnd: 120, duration: 0.06, peak: 0.18 });
      },
      peaVolley() {
        this._tone({ type: 'sine', freq: 520, freqEnd: 780, duration: 0.045, peak: 0.16 });
        this._tone({ type: 'sine', freq: 780, freqEnd: 420, duration: 0.05, peak: 0.14, start: 0.042 });
      },
      lineClear(options) {
        const rawCount = Number(options.count ?? options.lines ?? 1);
        const count = Math.max(1, Math.min(4, Number.isFinite(rawCount) ? Math.round(rawCount) : 1));
        const notes = [523.25, 659.25, 783.99, 1046.5];
        for (let i = 0; i < count; i += 1) {
          this._tone({
            type: 'triangle',
            freq: notes[i],
            duration: 0.1,
            peak: 0.14,
            start: i * 0.055,
          });
        }
      },
      tetris() {
        const chord = [523.25, 659.25, 783.99, 1046.5];
        chord.forEach((freq) => {
          this._tone({ type: 'triangle', freq, duration: 0.34, peak: 0.12, attack: 0.01 });
        });
        [1046.5, 1318.51, 1567.98, 2093].forEach((freq, i) => {
          this._tone({
            type: 'sine',
            freq,
            duration: 0.12,
            peak: 0.08,
            start: 0.16 + i * 0.045,
          });
        });
      },
      tSpin() {
        this._tone({ type: 'triangle', freq: 1567.98, freqEnd: 2093, duration: 0.14, peak: 0.1 });
        this._tone({ type: 'sine', freq: 1046.5, duration: 0.22, peak: 0.08, start: 0.03 });
        this._tone({ type: 'sine', freq: 1567.98, duration: 0.22, peak: 0.06, start: 0.06 });
      },
      sunEarned() {
        this._tone({ type: 'sine', freq: 880, duration: 0.28, peak: 0.13 });
        this._tone({ type: 'sine', freq: 1320, duration: 0.34, peak: 0.09, start: 0.03 });
        this._tone({ type: 'triangle', freq: 1760, duration: 0.16, peak: 0.04, start: 0.09 });
      },
      zombieHit() {
        this._tone({ type: 'triangle', freq: 130, freqEnd: 62, duration: 0.08, peak: 0.22 });
        this._noise({ duration: 0.05, peak: 0.08, filterType: 'lowpass', filterFreq: 420 });
      },
      zombieDefeated() {
        this._tone({
          type: 'sawtooth',
          freq: 240,
          freqEnd: 95,
          duration: 0.24,
          peak: 0.14,
          filterType: 'lowpass',
          filterFreq: 1100,
          filterFreqEnd: 380,
        });
        this._noise({ duration: 0.12, peak: 0.08, start: 0.12, filterType: 'lowpass', filterFreq: 600 });
      },
      cherryBomb() {
        this._tone({ type: 'sine', freq: 95, freqEnd: 32, duration: 0.32, peak: 0.34 });
        this._noise({
          duration: 0.32,
          peak: 0.22,
          filterType: 'lowpass',
          filterFreq: 1800,
          filterFreqEnd: 160,
        });
      },
      iceShroom() {
        this._tone({ type: 'triangle', freq: 1760, freqEnd: 880, duration: 0.28, peak: 0.11 });
        this._tone({ type: 'sine', freq: 2637, duration: 0.14, peak: 0.06, start: 0.1 });
        this._tone({ type: 'sine', freq: 3520, duration: 0.1, peak: 0.04, start: 0.18 });
      },
      jalapeno() {
        this._noise({
          duration: 0.26,
          peak: 0.18,
          filterType: 'bandpass',
          filterFreq: 1400,
          filterFreqEnd: 2200,
          filterQ: 1.2,
        });
        this._tone({ type: 'sawtooth', freq: 180, freqEnd: 420, duration: 0.26, peak: 0.06 });
      },
      lawnmower() {
        this._tone({
          type: 'sawtooth',
          freq: 75,
          freqEnd: 165,
          duration: 0.35,
          peak: 0.16,
          filterType: 'lowpass',
          filterFreq: 520,
        });
        this._noise({ duration: 0.35, peak: 0.06, filterType: 'bandpass', filterFreq: 280, filterQ: 0.8 });
      },
      waveApproaching() {
        [110, 164.81].forEach((freq, i) => {
          this._tone({
            type: 'sawtooth',
            freq,
            freqEnd: freq * 0.96,
            duration: 0.5,
            peak: 0.12,
            start: i * 0.04,
            filterType: 'lowpass',
            filterFreq: 900,
            filterFreqEnd: 600,
          });
        });
      },
      gameOver() {
        const notes = [392, 349.23, 311.13, 261.63];
        notes.forEach((freq, i) => {
          this._tone({
            type: 'triangle',
            freq,
            duration: 0.2,
            peak: 0.15,
            start: i * 0.2,
          });
        });
      },
    };
  }

  dispose() {
    const ctx = this.context;
    this.context = null;
    this.masterGain = null;
    this._noiseBuffer = null;
    this.unlocked = false;
    if (ctx && typeof ctx.close === 'function') {
      try {
        const pending = ctx.close();
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch {
        /* ignore */
      }
    }
  }
}

export function createSoundEngine(options = {}) {
  return new SoundEngine(options);
}
