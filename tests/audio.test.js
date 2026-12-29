// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SoundEngine, SFX_NAMES } from '../src/audio/soundEngine.js';
import { LawnMusicSequencer } from '../src/audio/lawnMusic.js';
import {
  mountAudioController,
  createAudioController,
  AUDIO_STORAGE_KEY,
  DEFAULT_AUDIO_PREFS,
} from '../src/audio/audioController.js';
import { GameEngine } from '../src/engine/gameEngine.js';
import { TIMING } from '../src/engine/constants.js';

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

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function readStoredPrefs(storage) {
  return JSON.parse(storage.getItem(AUDIO_STORAGE_KEY));
}

function queryTestId(root, testId) {
  return root.querySelector(`[data-testid="${testId}"]`);
}

describe('AudioController HUD widget and engine wiring', () => {
  let mountEl;
  let engine;
  let mock;
  let storage;
  let controller;

  beforeEach(() => {
    vi.useFakeTimers();
    mountEl = document.createElement('div');
    mountEl.dataset.testid = 'hud-extensions';
    document.body.appendChild(mountEl);
    engine = new GameEngine({ mode: 'adventure', seed: 7 });
    mock = createMockContextClass();
    storage = createMemoryStorage();
    controller = null;
  });

  afterEach(() => {
    if (controller) controller.dispose();
    controller = null;
    mountEl.remove();
    vi.useRealTimers();
  });

  function mount(overrides = {}) {
    controller = mountAudioController({
      engine,
      mountEl,
      storage,
      AudioContextClass: mock.MockAudioContext,
      ...overrides,
    });
    return controller;
  }

  it('mounts controls in hud-extensions with accessible defaults', () => {
    mount();
    const controls = queryTestId(mountEl, 'audio-controls');
    const toggle = queryTestId(mountEl, 'audio-toggle-btn');
    const slider = queryTestId(mountEl, 'volume-slider');

    expect(controls).toBeTruthy();
    expect(mountEl.contains(controls)).toBe(true);
    expect(toggle).toBeTruthy();
    expect(slider).toBeTruthy();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.textContent).toContain('SFX ON');
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('100');
    expect(slider.value).toBe('65');
    expect(slider.getAttribute('aria-label')).toBe('Master Volume');
    expect(controller.getState().muted).toBe(false);
    expect(controller.getState().volume).toBeCloseTo(DEFAULT_AUDIO_PREFS.volume, 5);
    expect(typeof createAudioController).toBe('function');
  });

  it('toggles mute, reflects aria-pressed/label, and persists preferences', () => {
    mount();
    const toggle = queryTestId(mountEl, 'audio-toggle-btn');

    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.textContent).toMatch(/MUTED/);
    expect(controller.getState().muted).toBe(true);
    expect(readStoredPrefs(storage)).toEqual({ muted: true, volume: 0.65 });

    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.textContent).toContain('SFX ON');
    expect(controller.getState().muted).toBe(false);
    expect(readStoredPrefs(storage)).toEqual({ muted: false, volume: 0.65 });
  });

  it('updates volume from the slider and persists 0..1 volume', () => {
    mount();
    const slider = queryTestId(mountEl, 'volume-slider');

    slider.value = '35';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(controller.getState().volume).toBeCloseTo(0.35, 5);
    expect(readStoredPrefs(storage)).toEqual({ muted: false, volume: 0.35 });
    expect(slider.getAttribute('aria-valuetext')).toBe('35%');

    slider.value = '100';
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    expect(controller.getState().volume).toBe(1);
    expect(readStoredPrefs(storage).volume).toBe(1);
  });

  it('restores saved mute and volume preferences on mount', () => {
    storage = createMemoryStorage({
      [AUDIO_STORAGE_KEY]: JSON.stringify({ muted: true, volume: 0.3 }),
    });
    mount();
    const toggle = queryTestId(mountEl, 'audio-toggle-btn');
    const slider = queryTestId(mountEl, 'volume-slider');

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.textContent).toMatch(/MUTED/);
    expect(slider.value).toBe('30');
    expect(controller.getState().muted).toBe(true);
    expect(controller.getState().volume).toBeCloseTo(0.3, 5);
  });

  it('falls back to defaults on corrupt or throwing storage without throwing', () => {
    storage = createMemoryStorage({ [AUDIO_STORAGE_KEY]: '{broken json' });
    expect(() => mount()).not.toThrow();
    expect(controller.getState().muted).toBe(false);
    expect(controller.getState().volume).toBeCloseTo(0.65, 5);

    controller.dispose();
    controller = null;
    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => mount({ storage: throwingStorage })).not.toThrow();
    expect(() => controller.toggleMute()).not.toThrow();
    expect(() => controller.setVolume(0.2)).not.toThrow();
  });

  it('maps engine events to matching procedural SFX and music state', () => {
    mount();
    engine.start('adventure');

    engine.moveLeft();
    expect(controller.getState().lastSound).toBe('move');
    engine.rotateCW();
    expect(controller.getState().lastSound).toBe('rotate');
    engine.hardDrop();
    expect(controller.getState().lastSound).toBe('hardDrop');

    engine._emit('lineClear', { lines: 2 });
    expect(controller.getState().lastSound).toBe('lineClear');
    engine._emit('lineClear', { count: 4 });
    expect(controller.getState().lastSound).toBe('tetris');
    engine._emit('peaVolley', {});
    expect(controller.getState().lastSound).toBe('peaVolley');
    engine._emit('tSpin', {});
    expect(controller.getState().lastSound).toBe('tSpin');
    engine._emit('sunEarned', {});
    expect(controller.getState().lastSound).toBe('sunEarned');
    engine._emit('zombieDefeated', {});
    expect(controller.getState().lastSound).toBe('zombieDefeated');

    engine.addSun(300, 'test');
    expect(engine.usePowerUp('cherryBomb')).toBe(true);
    expect(controller.getState().lastSound).toBe('cherryBomb');
    engine._emit('powerUpUsed', { id: 'iceShroom' });
    expect(controller.getState().lastSound).toBe('iceShroom');
    expect(controller.music.frozen).toBe(true);
    engine._emit('freezeEnd', {});
    expect(controller.music.frozen).toBe(false);
    engine._emit('powerUpUsed', { id: 'jalapeno' });
    expect(controller.getState().lastSound).toBe('jalapeno');

    engine._emit('lawnmowerTriggered', {});
    expect(controller.getState().lastSound).toBe('lawnmower');
    engine._emit('waveStart', { wave: 4 });
    expect(controller.getState().lastSound).toBe('waveApproaching');
    expect(controller.music.wave).toBe(4);

    engine._emit('gameOver', {});
    expect(controller.getState().lastSound).toBe('gameOver');
    expect(controller.music.isPlaying()).toBe(false);

    const state = controller.getState();
    expect(state.playedCount).toBeGreaterThanOrEqual(16);
    expect(state.storageKey).toBe(AUDIO_STORAGE_KEY);
  });

  it('plays pieceLock on gravity locks and triggers hardDrop exactly once via real engine actions', () => {
    mount();
    engine.start('adventure');
    const soundEngine = controller.soundEngine;

    while (engine.softDrop()) {
      /* settle the active piece on the stack */
    }
    engine.tick(TIMING.lockDelayMs);
    expect(controller.getState().lastSound).toBe('pieceLock');

    const beforeHardDrop = soundEngine.playedHistory.length;
    expect(engine.hardDrop()).toBe(true);
    const droppedSounds = soundEngine.playedHistory.slice(beforeHardDrop);
    expect(droppedSounds.filter((name) => name === 'hardDrop')).toHaveLength(1);
    expect(droppedSounds).not.toContain('pieceLock');
    expect(controller.getState().lastSound).toBe('hardDrop');
  });

  it('plays zombieHit for non-lethal damage and zombieDefeated on kills via real engine actions', () => {
    mount();
    engine.start('adventure');
    const soundEngine = controller.soundEngine;

    const hits = [];
    engine.on('zombieHit', (payload) => hits.push(payload));
    const survivor = engine.spawnZombie({
      type: 'buckethead',
      lane: 1,
      x: 0.8,
      hp: 200,
      maxHp: 200,
    });

    engine.addSun(300, 'test');
    expect(engine.usePowerUp('cherryBomb')).toBe(true);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      id: survivor.id,
      type: 'buckethead',
      lane: 1,
      hp: 50,
      maxHp: 200,
      damage: 150,
      cause: 'cherryBomb',
    });
    expect(soundEngine.playedHistory).toContain('zombieHit');

    const defeated = [];
    engine.on('zombieDefeated', (payload) => defeated.push(payload));
    const doomed = engine.spawnZombie({ type: 'basic', lane: 2, x: 0.8, hp: 30 });
    expect(engine.usePowerUp('cherryBomb')).toBe(true);
    expect(defeated.map((payload) => payload.id)).toContain(doomed.id);
    expect(hits).toHaveLength(1);
    expect(soundEngine.playedHistory).toContain('zombieDefeated');
  });

  it('unlocks on first user gesture and drives music lifecycle with game state', () => {
    mount();
    expect(controller.getState().unlocked).toBe(false);
    expect(controller.music.isPlaying()).toBe(false);

    // Idle state stays silent even after unlock.
    window.dispatchEvent(new Event('pointerdown'));
    expect(controller.getState().unlocked).toBe(true);
    expect(controller.music.isPlaying()).toBe(false);

    engine.start('adventure');
    expect(controller.music.isPlaying()).toBe(true);

    controller.syncState({ status: 'paused', wave: 2, freezeTimer: 0 });
    expect(controller.music.isPlaying()).toBe(false);
    controller.syncState({ status: 'playing', wave: 2, freezeTimer: 0 });
    expect(controller.music.isPlaying()).toBe(true);
    expect(controller.music.wave).toBe(2);

    controller.syncState({ status: 'playing', wave: 2, freezeTimer: 2500 });
    expect(controller.music.frozen).toBe(true);
    controller.syncState({ status: 'playing', wave: 2, freezeTimer: 0 });
    expect(controller.music.frozen).toBe(false);

    controller.toggleMute();
    expect(controller.music.isPlaying()).toBe(false);
    controller.toggleMute();
    expect(controller.music.isPlaying()).toBe(true);

    controller.syncState({ status: 'gameover', wave: 3, freezeTimer: 0 });
    expect(controller.music.isPlaying()).toBe(false);
  });

  it('disposes listeners and DOM cleanly and stays silent without Web Audio', () => {
    document.body.appendChild(mountEl);
    mount({ AudioContextClass: null });
    const controls = queryTestId(mountEl, 'audio-controls');
    expect(controls).toBeTruthy();
    expect(controller.getState().supported).toBe(false);
    expect(() => window.dispatchEvent(new Event('pointerdown'))).not.toThrow();
    expect(() => controller.toggleMute()).not.toThrow();
    expect(() => controller.syncState({ status: 'playing', wave: 1, freezeTimer: 0 })).not.toThrow();

    // Gesture listeners are removed on dispose and controls unmount.
    controller.dispose();
    expect(queryTestId(mountEl, 'audio-controls')).toBeNull();
    expect(() => window.dispatchEvent(new Event('keydown'))).not.toThrow();
    expect(controller.music.isPlaying()).toBe(false);
    controller = null;
  });
});
