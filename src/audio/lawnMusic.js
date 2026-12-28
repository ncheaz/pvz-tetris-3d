// Whimsical looping PvZ-style backyard lawn melody sequencer.
// Schedules a jaunty pizzicato bass + marimba-ish melody into the shared
// SoundEngine AudioContext with its own low sub-gain so SFX stay crisp.

const STEP_COUNT = 16;
const BASE_BPM = 112;
const MAX_BPM = 136;
const FROZEN_TEMPO_FACTOR = 0.82;
const FROZEN_PITCH_FACTOR = 0.86;
const SUB_GAIN = 0.22;
const LOOKAHEAD = 0.02;

// 16-step loop: bouncy minor-major garden groove (MIDI note numbers, null = rest).
const BASS_PATTERN = Object.freeze([
  48, null, null, 55, null, 48, null, null,
  53, null, null, 57, null, 55, null, null,
]);

const MELODY_PATTERN = Object.freeze([
  72, 76, 79, null, 76, 74, 72, null,
  74, 77, 81, null, 79, 76, 74, 72,
]);

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function clampWave(wave) {
  const num = Number(wave);
  if (!Number.isFinite(num)) return 1;
  return Math.max(1, Math.min(99, Math.round(num)));
}

export class LawnMusicSequencer {
  constructor(options = {}) {
    this.soundEngine = options.soundEngine || null;
    this.subGainValue = Number.isFinite(options.subGain)
      ? Math.max(0, Math.min(1, Number(options.subGain)))
      : SUB_GAIN;
    this.wave = 1;
    this.frozen = false;
    this.playing = false;
    this.stepIndex = 0;
    this._timer = null;
    this._bus = null;
    this._busContext = null;
    this._stepCount = 0;
  }

  getBpm() {
    const waveBpm = BASE_BPM + Math.min(MAX_BPM - BASE_BPM, Math.max(0, this.wave - 1) * 4);
    return this.frozen ? waveBpm * FROZEN_TEMPO_FACTOR : waveBpm;
  }

  getStepMs() {
    const bpm = this.getBpm();
    // Two steps per beat (8th-note pulse) over a 16-step, 2-bar phrase.
    return (60 / bpm / 2) * 1000;
  }

  getState() {
    return {
      playing: this.playing,
      wave: this.wave,
      frozen: this.frozen,
      bpm: this.getBpm(),
      stepMs: this.getStepMs(),
      stepCount: this._stepCount,
    };
  }

  isPlaying() {
    return this.playing;
  }

  setWave(wave) {
    const next = clampWave(wave);
    if (next === this.wave) return this.wave;
    this.wave = next;
    if (this.playing) this._reschedule();
    return this.wave;
  }

  setFrozen(frozen) {
    const next = Boolean(frozen);
    if (next === this.frozen) return this.frozen;
    this.frozen = next;
    if (this.playing) this._reschedule();
    return this.frozen;
  }

  start() {
    if (this.playing) return true;
    this.playing = true;
    this.stepIndex = 0;
    this._reschedule();
    return true;
  }

  stop() {
    if (!this.playing && this._timer === null) return false;
    this.playing = false;
    this._clearTimer();
    return true;
  }

  dispose() {
    this.stop();
    if (this._bus && typeof this._bus.disconnect === 'function') {
      try {
        this._bus.disconnect();
      } catch {
        /* ignore */
      }
    }
    this._bus = null;
    this._busContext = null;
    this.soundEngine = null;
  }

  _clearTimer() {
    if (this._timer !== null) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  _reschedule() {
    this._clearTimer();
    if (!this.playing) return;
    this._timer = setInterval(() => this._step(), this.getStepMs());
    if (this._timer && typeof this._timer.unref === 'function') this._timer.unref();
  }

  _isSilent() {
    const engine = this.soundEngine;
    if (!engine) return true;
    if (typeof engine.isMuted === 'function' && engine.isMuted()) return true;
    const state = typeof engine.getState === 'function' ? engine.getState() : null;
    if (state && state.muted) return true;
    return false;
  }

  _ensureBus(ctx) {
    if (!ctx) return null;
    if (this._busContext === ctx && this._bus) return this._bus;
    if (typeof ctx.createGain !== 'function') return null;
    try {
      const bus = ctx.createGain();
      if (!bus) return null;
      if (bus.gain) bus.gain.value = this.subGainValue;
      const master =
        typeof this.soundEngine.getMasterGain === 'function'
          ? this.soundEngine.getMasterGain()
          : null;
      const destination = master || ctx.destination;
      if (destination && typeof bus.connect === 'function') bus.connect(destination);
      this._bus = bus;
      this._busContext = ctx;
      return bus;
    } catch {
      return null;
    }
  }

  _step() {
    const index = this.stepIndex % STEP_COUNT;
    this.stepIndex = (this.stepIndex + 1) % STEP_COUNT;
    this._stepCount += 1;

    if (!this.playing || this._isSilent()) return;

    const engine = this.soundEngine;
    const ctx = typeof engine.getContext === 'function' ? engine.getContext() : engine.context;
    if (!ctx || typeof ctx.createOscillator !== 'function') return;
    const bus = this._ensureBus(ctx);
    if (!bus) return;

    const pitchFactor = this.frozen ? FROZEN_PITCH_FACTOR : 1;
    const bassMidi = BASS_PATTERN[index];
    const melodyMidi = MELODY_PATTERN[index];

    if (bassMidi !== null && bassMidi !== undefined) {
      this._scheduleNote(ctx, bus, {
        freq: midiToFreq(bassMidi) * pitchFactor,
        type: 'triangle',
        duration: 0.22,
        peak: 0.26,
        attack: 0.008,
      });
    }
    if (melodyMidi !== null && melodyMidi !== undefined) {
      this._scheduleNote(ctx, bus, {
        freq: midiToFreq(melodyMidi) * pitchFactor,
        type: this.frozen ? 'sine' : 'sine',
        duration: 0.16,
        peak: 0.2,
        attack: 0.004,
      });
    }
  }

  _scheduleNote(ctx, destination, { freq, type, duration, peak, attack }) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      if (!osc || !gain) return;
      const now = Number(ctx.currentTime) || 0;
      const t0 = now + LOOKAHEAD;
      const end = t0 + duration;
      osc.type = type;
      if (osc.frequency) {
        if (typeof osc.frequency.setValueAtTime === 'function') {
          osc.frequency.setValueAtTime(freq, t0);
        } else {
          osc.frequency.value = freq;
        }
      }
      if (gain.gain) {
        if (typeof gain.gain.setValueAtTime === 'function') {
          gain.gain.setValueAtTime(0.0001, t0);
          gain.gain.linearRampToValueAtTime(peak, t0 + attack);
          gain.gain.exponentialRampToValueAtTime(0.0001, end);
        } else {
          gain.gain.value = peak;
        }
      }
      osc.connect(gain);
      gain.connect(destination);
      if (typeof osc.start === 'function') osc.start(t0);
      if (typeof osc.stop === 'function') osc.stop(end + 0.02);
    } catch {
      /* ignore scheduling failures */
    }
  }
}

export function createLawnMusicSequencer(options = {}) {
  return new LawnMusicSequencer(options);
}
