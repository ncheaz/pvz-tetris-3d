import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SoundEngine, SFX_NAMES } from '../src/audio/soundEngine.js';
import { LawnMusicSequencer } from '../src/audio/lawnMusic.js';

class MockParam {
  constructor(value = 0) {
    this.value = value;
    this.calls = [];
  }
  setValueAtTime(value, time) {
    this.value = value;
    this.calls.push(['set', value, time]);
  }
  linearRampToValueAtTime(value, time) {
    this.value = value;
    this.calls.push(['linear', value, time]);
  }
  exponentialRampToValueAtTime(value, time) {
    this.value = value;
    this.calls.push(['exp', value, time]);
  }
}

class MockNode {
  constructor(ctx) {
    this.ctx = ctx;
    this.connections = [];
  }
  connect(target) {
    this.connections.push(target);
    return target;
  }
  disconnect() {
    this.connections.length = 0;
  }
}

class MockOscillator extends MockNode {
  constructor(ctx) {
    super(ctx);
    this.type = 'sine';
    this.frequency = new MockParam(440);
    this.detune = new MockParam(0);
    this.started = false;
    this.stopped = false;
  }
  start(time) {
    this.started = true;
    this.startTime = time;
    this.ctx._stats.oscStarts += 1;
  }
  stop(time) {
    this.stopped = true;
    this.stopTime = time;
  }
}

class MockGain extends MockNode {
  constructor(ctx) {
    super(ctx);
    this.gain = new MockParam(1);
  }
}

class MockFilter extends MockNode {
  constructor(ctx) {
    super(ctx);
    this.type = 'lowpass';
    this.frequency = new MockParam(350);
    this.Q = new MockParam(1);
  }
}

class MockBufferSource extends MockNode {
  constructor(ctx) {
    super(ctx);
    this.buffer = null;
    this.started = false;
  }
  start(time) {
    this.started = true;
    this.startTime = time;
    this.ctx._stats.bufferStarts += 1;
  }
  stop() {}
}

function createMockContextClass({ throwOnConstruct = false, initialState = 'running' } = {}) {
  const stats = {
    constructed: 0,
    oscStarts: 0,
    bufferStarts: 0,
    resumes: 0,
    closed: 0,
    nodes: [],
    instances: [],
  };
  class MockAudioContext {
    constructor() {
      if (throwOnConstruct) throw new Error('AudioContext unavailable');
      stats.constructed += 1;
      stats.instances.push(this);
      this.state = initialState;
      this.sampleRate = 8000;
      this.currentTime = 0;
      this.destination = { id: 'destination' };
      this._stats = stats;
    }
    createOscillator() {
      const node = new MockOscillator(this);
      stats.nodes.push(node);
      return node;
    }
    createGain() {
      const node = new MockGain(this);
      stats.nodes.push(node);
      return node;
    }
    createBiquadFilter() {
      const node = new MockFilter(this);
      stats.nodes.push(node);
      return node;
    }
    createBufferSource() {
      const node = new MockBufferSource(this);
      stats.nodes.push(node);
      return node;
    }
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return { numberOfChannels: channels, length, sampleRate, getChannelData: () => data };
    }
    resume() {
      stats.resumes += 1;
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      stats.closed += 1;
      this.state = 'closed';
      return Promise.resolve();
    }
  }
  return { MockAudioContext, stats };
}

describe('SoundEngine', () => {
  let mock;
  let engine;

  beforeEach(() => {
    mock = createMockContextClass();
    engine = new SoundEngine({ AudioContextClass: mock.MockAudioContext });
  });

  afterEach(() => {
    engine.dispose();
    vi.useRealTimers();
  });

  it('reports defaults and supports lazy unlock creating one AudioContext', () => {
    const state = engine.getState();
    expect(state).toEqual({
      supported: true,
      unlocked: false,
      muted: false,
      volume: 0.65,
      playedCount: 0,
      lastSound: null,
    });
    expect(mock.stats.constructed).toBe(0);

    expect(engine.unlock()).toBe(true);
    expect(engine.unlock()).toBe(true);
    expect(mock.stats.constructed).toBe(1);
    expect(engine.getState().unlocked).toBe(true);
    expect(engine.getContext()).toBe(mock.stats.instances[0]);
    expect(engine.getMasterGain()).toBeTruthy();
  });

  it('resumes a suspended context during unlock without throwing', () => {
    const suspended = createMockContextClass({ initialState: 'suspended' });
    const local = new SoundEngine({ AudioContextClass: suspended.MockAudioContext });
    expect(local.unlock()).toBe(true);
    expect(suspended.stats.resumes).toBe(1);
    expect(local.getState().unlocked).toBe(true);
    local.dispose();
  });

  it('synthesizes every catalogued SFX with Web Audio nodes and tracks telemetry', () => {
    engine.unlock();
    for (const name of SFX_NAMES) {
      const beforeOsc = mock.stats.oscStarts;
      const beforeBuf = mock.stats.bufferStarts;
      const result = engine.play(name);
      expect(result).toBe(true);
      expect(mock.stats.oscStarts + mock.stats.bufferStarts).toBeGreaterThan(
        beforeOsc + beforeBuf,
      );
    }
    const state = engine.getState();
    expect(state.playedCount).toBe(SFX_NAMES.length);
    expect(state.lastSound).toBe('gameOver');
    expect(engine.playedHistory).toHaveLength(SFX_NAMES.length);
  });

  it('scales lineClear arpeggio notes with options.count', () => {
    engine.unlock();
    const before1 = mock.stats.oscStarts;
    engine.play('lineClear', { count: 1 });
    const oneNote = mock.stats.oscStarts - before1;
    const before4 = mock.stats.oscStarts;
    engine.play('lineClear', { count: 4 });
    const fourNotes = mock.stats.oscStarts - before4;
    expect(oneNote).toBe(1);
    expect(fourNotes).toBe(4);
  });

  it('records triggers while muted but suppresses all node scheduling', () => {
    engine.unlock();
    engine.play('cherryBomb');
    const afterFirst = mock.stats.oscStarts + mock.stats.bufferStarts;
    expect(engine.getState().playedCount).toBe(1);
    expect(engine.getState().lastSound).toBe('cherryBomb');

    expect(engine.toggleMute()).toBe(true);
    expect(engine.getState().muted).toBe(true);
    const silent = engine.play('cherryBomb');
    expect(silent).toBe(false);
    expect(mock.stats.oscStarts + mock.stats.bufferStarts).toBe(afterFirst);
    expect(engine.getState().playedCount).toBe(2);
    expect(engine.getState().lastSound).toBe('cherryBomb');
    expect(engine.getMasterGain().gain.value).toBe(0);

    engine.toggleMute();
    expect(engine.getMasterGain().gain.value).toBeCloseTo(0.65, 5);
  });

  it('clamps volume into 0..1 and reflects it on master gain', () => {
    engine.unlock();
    expect(engine.setVolume(2)).toBe(1);
    expect(engine.getState().volume).toBe(1);
    expect(engine.getMasterGain().gain.value).toBe(1);
    expect(engine.setVolume(-3)).toBe(0);
    expect(engine.getState().volume).toBe(0);
    expect(engine.setVolume('0.4')).toBe(0.4);
    expect(engine.getState().volume).toBe(0.4);
    expect(engine.setVolume(Number.NaN)).toBe(0.4);
  });

  it('degrades gracefully without Web Audio support', () => {
    const headless = new SoundEngine({ AudioContextClass: null });
    expect(headless.isSupported()).toBe(false);
    expect(headless.unlock()).toBe(false);
    expect(headless.play('move')).toBe(false);
    expect(headless.getState().playedCount).toBe(1);
    expect(headless.getState().lastSound).toBe('move');
    expect(() => headless.setVolume(0.5)).not.toThrow();
    expect(() => headless.dispose()).not.toThrow();
  });

  it('degrades gracefully when AudioContext construction or scheduling throws', () => {
    const broken = createMockContextClass({ throwOnConstruct: true });
    const local = new SoundEngine({ AudioContextClass: broken.MockAudioContext });
    expect(local.unlock()).toBe(false);
    expect(local.isSupported()).toBe(false);
    expect(() => local.play('hardDrop')).not.toThrow();
    expect(local.getState().unlocked).toBe(false);

    // Scheduling failures inside a live context stay contained.
    const live = createMockContextClass();
    const flaky = new SoundEngine({ AudioContextClass: live.MockAudioContext });
    flaky.unlock();
    flaky.getContext().createOscillator = () => {
      throw new Error('node failure');
    };
    expect(() => flaky.play('move')).not.toThrow();
    expect(flaky.getState().playedCount).toBe(1);
  });

  it('does not schedule anything before unlock', () => {
    expect(engine.play('rotate')).toBe(false);
    expect(mock.stats.oscStarts).toBe(0);
    expect(engine.getState().playedCount).toBe(1);
  });
});

describe('LawnMusicSequencer', () => {
  let mock;
  let engine;
  let music;

  beforeEach(() => {
    vi.useFakeTimers();
    mock = createMockContextClass();
    engine = new SoundEngine({ AudioContextClass: mock.MockAudioContext });
    engine.unlock();
    music = new LawnMusicSequencer({ soundEngine: engine });
  });

  afterEach(() => {
    music.dispose();
    engine.dispose();
    vi.useRealTimers();
  });

  it('schedules looping melody notes while playing and stops cleanly', () => {
    expect(music.isPlaying()).toBe(false);
    expect(music.start()).toBe(true);
    expect(music.isPlaying()).toBe(true);

    vi.advanceTimersByTime(2000);
    const state = music.getState();
    expect(state.stepCount).toBeGreaterThan(0);
    expect(mock.stats.oscStarts).toBeGreaterThan(0);

    expect(music.stop()).toBe(true);
    expect(music.isPlaying()).toBe(false);
    const countAfterStop = mock.stats.oscStarts;
    vi.advanceTimersByTime(2000);
    expect(mock.stats.oscStarts).toBe(countAfterStop);
  });

  it('scales tempo across waves within 112..136 BPM', () => {
    expect(music.getBpm()).toBe(112);
    music.setWave(1);
    expect(music.getBpm()).toBe(112);
    music.setWave(4);
    expect(music.getBpm()).toBe(124);
    music.setWave(50);
    expect(music.getBpm()).toBe(136);
    expect(music.getStepMs()).toBeCloseTo((60 / 136 / 2) * 1000, 5);
  });

  it('modulates tempo and pitch while frozen and restores afterwards', () => {
    const normalBpm = music.getBpm();
    music.setFrozen(true);
    expect(music.frozen).toBe(true);
    expect(music.getBpm()).toBeLessThan(normalBpm);
    music.setFrozen(false);
    expect(music.getBpm()).toBe(normalBpm);
  });

  it('skips scheduling while muted and resumes when unmuted', () => {
    engine.setMuted(true);
    music.start();
    vi.advanceTimersByTime(1000);
    expect(music.getState().stepCount).toBeGreaterThan(0);
    expect(mock.stats.oscStarts).toBe(0);

    engine.setMuted(false);
    vi.advanceTimersByTime(500);
    expect(mock.stats.oscStarts).toBeGreaterThan(0);
  });

  it('does not throw without an unlocked engine and disposes safely', () => {
    const headless = new LawnMusicSequencer({
      soundEngine: new SoundEngine({ AudioContextClass: null }),
    });
    headless.start();
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
    expect(() => headless.dispose()).not.toThrow();
    expect(headless.isPlaying()).toBe(false);
  });
});
