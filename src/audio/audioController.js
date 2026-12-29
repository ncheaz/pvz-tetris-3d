// Event-bus bridge + compact HUD audio widget for the procedural PvZ audio
// layer. Persists mute/volume preferences, lazily unlocks Web Audio on the
// first user gesture, and degrades into a silent HUD control when Web Audio
// is unavailable.

import '../styles/audio.css';
import { SoundEngine, createSoundEngine } from './soundEngine.js';
import { LawnMusicSequencer, createLawnMusicSequencer } from './lawnMusic.js';

export const AUDIO_STORAGE_KEY = 'pvz-tetris-3d:audio';
export const DEFAULT_AUDIO_PREFS = Object.freeze({ muted: false, volume: 0.65 });

function clampVolume(value, fallback = DEFAULT_AUDIO_PREFS.volume) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

function resolveStorage(explicit) {
  if (explicit !== undefined) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    /* localStorage can be blocked (private mode / sandboxed iframe). */
  }
  return null;
}

function readPrefs(storage) {
  const prefs = { ...DEFAULT_AUDIO_PREFS };
  if (!storage || typeof storage.getItem !== 'function') return prefs;
  let raw = null;
  try {
    raw = storage.getItem(AUDIO_STORAGE_KEY);
  } catch {
    return prefs;
  }
  if (!raw) return prefs;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return prefs;
  }
  if (!parsed || typeof parsed !== 'object') return prefs;
  if (typeof parsed.muted === 'boolean') prefs.muted = parsed.muted;
  if (parsed.volume !== undefined && parsed.volume !== null) {
    const num = Number(parsed.volume);
    if (Number.isFinite(num)) prefs.volume = Math.max(0, Math.min(1, num));
  }
  return prefs;
}

function writePrefs(storage, prefs) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(
      AUDIO_STORAGE_KEY,
      JSON.stringify({
        muted: Boolean(prefs.muted),
        volume: clampVolume(prefs.volume),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

function resolveMountEl(mountEl) {
  if (mountEl && typeof mountEl.appendChild === 'function') return mountEl;
  if (typeof document !== 'undefined') {
    return document.querySelector('[data-testid="hud-extensions"]');
  }
  return null;
}

function resolveWindowTarget(explicit) {
  if (explicit !== undefined) return explicit;
  if (typeof window !== 'undefined') return window;
  return null;
}

export function mountAudioController(options = {}) {
  const {
    engine = null,
    storage,
    AudioContextClass,
    onDispose,
  } = options;
  const resolvedStorage = resolveStorage(storage);
  const savedPrefs = readPrefs(resolvedStorage);
  const explicitMuted = options.muted;
  const explicitVolume = options.volume;

  let soundEngine = options.soundEngine || null;
  if (!soundEngine) {
    const engineOptions = {
      muted: explicitMuted !== undefined ? Boolean(explicitMuted) : savedPrefs.muted,
      volume:
        explicitVolume !== undefined ? clampVolume(explicitVolume) : savedPrefs.volume,
    };
    if (Object.prototype.hasOwnProperty.call(options, 'AudioContextClass')) {
      engineOptions.AudioContextClass = AudioContextClass;
    }
    soundEngine =
      typeof createSoundEngine === 'function'
        ? createSoundEngine(engineOptions)
        : new SoundEngine(engineOptions);
  } else if (options.soundEngine) {
    if (explicitMuted !== undefined) soundEngine.setMuted(Boolean(explicitMuted));
    else soundEngine.setMuted(savedPrefs.muted);
    if (explicitVolume !== undefined) soundEngine.setVolume(clampVolume(explicitVolume));
    else soundEngine.setVolume(savedPrefs.volume);
  }

  let music = options.music || null;
  if (!music) {
    music =
      typeof createLawnMusicSequencer === 'function'
        ? createLawnMusicSequencer({ soundEngine })
        : new LawnMusicSequencer({ soundEngine });
  }

  const mountEl = resolveMountEl(options.mountEl || options.hudExtensionsEl);
  const windowTarget = resolveWindowTarget(options.windowTarget);

  const controls = typeof document !== 'undefined' ? document.createElement('div') : null;
  let toggleBtn = null;
  let slider = null;
  let iconEl = null;
  let labelEl = null;
  let disposed = false;

  if (controls) {
    controls.className = 'audio-controls';
    controls.dataset.testid = 'audio-controls';

    toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'audio-toggle-btn';
    toggleBtn.dataset.testid = 'audio-toggle-btn';
    toggleBtn.title = 'Toggle sound';

    iconEl = document.createElement('span');
    iconEl.className = 'audio-icon';
    iconEl.setAttribute('aria-hidden', 'true');

    labelEl = document.createElement('span');
    labelEl.className = 'audio-label';

    toggleBtn.append(iconEl, document.createTextNode(' '), labelEl);

    slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'audio-volume-slider';
    slider.dataset.testid = 'volume-slider';
    slider.min = '0';
    slider.max = '100';
    slider.step = '1';
    slider.setAttribute('aria-label', 'Master Volume');
    slider.title = 'Master Volume';

    controls.append(toggleBtn, slider);

    if (mountEl) mountEl.appendChild(controls);
  }

  const getSoundState = () => {
    if (typeof soundEngine.getState === 'function') return soundEngine.getState();
    return {
      supported: Boolean(soundEngine.isSupported && soundEngine.isSupported()),
      unlocked: Boolean(soundEngine.unlocked),
      muted: Boolean(soundEngine.muted),
      volume: clampVolume(soundEngine.volume),
      playedCount: Number(soundEngine.playedCount) || 0,
      lastSound: soundEngine.lastSound ?? null,
    };
  };

  const persist = () => {
    const state = getSoundState();
    writePrefs(resolvedStorage, {
      muted: Boolean(state.muted),
      volume: clampVolume(state.volume),
    });
  };

  const updateUi = () => {
    const state = getSoundState();
    const muted = Boolean(state.muted);
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      toggleBtn.classList.toggle('muted', muted);
      toggleBtn.title = muted ? 'Unmute sound' : 'Mute sound';
      toggleBtn.setAttribute(
        'aria-label',
        muted ? 'Unmute sound effects and music' : 'Mute sound effects and music',
      );
    }
    if (iconEl) iconEl.textContent = muted ? '🔇' : '🔊';
    if (labelEl) labelEl.textContent = muted ? 'MUTED' : 'SFX ON';
    if (slider) {
      const percent = Math.round(clampVolume(state.volume) * 100);
      slider.value = String(percent);
      slider.setAttribute('aria-valuetext', `${percent}%`);
    }
  };

  const hasStatusPlaying = () => {
    if (!engine) return false;
    if (engine.status === 'playing') return true;
    if (typeof engine.getSnapshot === 'function') {
      try {
        return engine.getSnapshot()?.status === 'playing';
      } catch {
        return false;
      }
    }
    return false;
  };

  const maybeStartMusic = () => {
    const state = getSoundState();
    if (hasStatusPlaying() && state.unlocked && !state.muted) {
      music.start();
      return true;
    }
    return false;
  };

  const toggleMute = () => {
    const next = typeof soundEngine.toggleMute === 'function'
      ? soundEngine.toggleMute()
      : soundEngine.setMuted(!getSoundState().muted);
    if (next) music.stop();
    else maybeStartMusic();
    updateUi();
    persist();
    return Boolean(next);
  };

  const setVolume = (value) => {
    const next =
      typeof soundEngine.setVolume === 'function'
        ? soundEngine.setVolume(clampVolume(value, getSoundState().volume))
        : clampVolume(value, getSoundState().volume);
    updateUi();
    persist();
    return next;
  };

  const handleToggleClick = () => {
    toggleMute();
  };

  const handleSliderInput = () => {
    if (!slider) return;
    setVolume(Number(slider.value) / 100);
  };

  if (toggleBtn) toggleBtn.addEventListener('click', handleToggleClick);
  if (slider) {
    slider.addEventListener('input', handleSliderInput);
    slider.addEventListener('change', handleSliderInput);
  }

  const handleGesture = () => {
    if (disposed) return;
    try {
      if (typeof soundEngine.unlock === 'function') soundEngine.unlock();
    } catch {
      /* never throw from a global gesture listener */
    }
    maybeStartMusic();
  };

  if (windowTarget && typeof windowTarget.addEventListener === 'function') {
    try {
      windowTarget.addEventListener('pointerdown', handleGesture, { passive: true });
      windowTarget.addEventListener('keydown', handleGesture, { passive: true });
    } catch {
      try {
        windowTarget.addEventListener('pointerdown', handleGesture);
        windowTarget.addEventListener('keydown', handleGesture);
      } catch {
        /* ignore environments with restricted event targets */
      }
    }
  }

  const handleEngineEvent = (event) => {
    if (disposed || !event || typeof event !== 'object') return;
    const { type, payload = {} } = event;
    const data = payload && typeof payload === 'object' ? payload : {};
    switch (type) {
      case 'move':
        soundEngine.play('move');
        break;
      case 'rotate':
        soundEngine.play('rotate');
        break;
      case 'hardDrop':
        // hardDrop() locks immediately and emits pieceLock with hardDrop: true,
        // so the single hard-drop SFX is owned by the pieceLock branch below.
        break;
      case 'pieceLock':
        soundEngine.play(data.hardDrop ? 'hardDrop' : 'pieceLock');
        break;
      case 'lineClear': {
        const rawCount = Number(data.count ?? data.lines ?? data.lineCount ?? 1);
        const count = Number.isFinite(rawCount) ? Math.max(1, Math.round(rawCount)) : 1;
        if (count >= 4) soundEngine.play('tetris');
        else soundEngine.play('lineClear', { count });
        break;
      }
      case 'peaVolley':
        soundEngine.play('peaVolley');
        break;
      case 'tSpin':
        soundEngine.play('tSpin');
        break;
      case 'sunEarned':
      case 'sunCollected':
        soundEngine.play('sunEarned');
        break;
      case 'zombieHit':
        soundEngine.play('zombieHit');
        break;
      case 'zombieDefeated':
        soundEngine.play('zombieDefeated');
        break;
      case 'powerUpUsed': {
        const id = data.id ?? data.powerUp ?? data.type;
        if (id === 'cherryBomb' || id === 'iceShroom' || id === 'jalapeno') {
          soundEngine.play(id);
          if (id === 'iceShroom') music.setFrozen(true);
        }
        break;
      }
      case 'freeze':
        music.setFrozen(true);
        break;
      case 'freezeEnd':
        music.setFrozen(false);
        break;
      case 'lawnmowerTriggered':
        soundEngine.play('lawnmower');
        break;
      case 'waveStart':
      case 'waveStarted':
      case 'waveCleared': {
        let wave = data.wave;
        if ((wave === undefined || wave === null) && engine && typeof engine.getSnapshot === 'function') {
          try {
            wave = engine.getSnapshot()?.wave;
          } catch {
            wave = undefined;
          }
        }
        if (wave !== undefined && wave !== null) music.setWave(wave);
        soundEngine.play('waveApproaching');
        break;
      }
      case 'gameOver':
        soundEngine.play('gameOver');
        music.stop();
        break;
      case 'pause':
        music.stop();
        break;
      case 'start':
      case 'restart':
      case 'resume':
        maybeStartMusic();
        break;
      default:
        break;
    }
  };

  let unsubscribe = () => {};
  if (engine && typeof engine.on === 'function') {
    const off = engine.on('*', handleEngineEvent);
    if (typeof off === 'function') unsubscribe = off;
  }

  const syncState = (snapshot) => {
    if (disposed || !snapshot) return;
    if (snapshot.wave !== undefined && snapshot.wave !== null) {
      music.setWave(snapshot.wave);
    }
    const frozen = Number(snapshot.freezeTimer) > 0;
    music.setFrozen(frozen);
    if (snapshot.status === 'playing') maybeStartMusic();
    else music.stop();
  };

  const getState = () => {
    const state = getSoundState();
    return {
      ...state,
      music: typeof music.getState === 'function' ? music.getState() : null,
      musicPlaying: Boolean(music.isPlaying && music.isPlaying()),
      storageKey: AUDIO_STORAGE_KEY,
    };
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (toggleBtn) toggleBtn.removeEventListener('click', handleToggleClick);
    if (slider) {
      slider.removeEventListener('input', handleSliderInput);
      slider.removeEventListener('change', handleSliderInput);
    }
    if (windowTarget && typeof windowTarget.removeEventListener === 'function') {
      try {
        windowTarget.removeEventListener('pointerdown', handleGesture);
        windowTarget.removeEventListener('keydown', handleGesture);
      } catch {
        /* ignore */
      }
    }
    unsubscribe();
    if (typeof music.dispose === 'function') music.dispose();
    if (typeof soundEngine.dispose === 'function') soundEngine.dispose();
    if (controls && controls.parentNode) controls.parentNode.removeChild(controls);
    if (typeof onDispose === 'function') {
      try {
        onDispose();
      } catch {
        /* ignore teardown hook failures */
      }
    }
  };

  updateUi();

  const controller = {
    soundEngine,
    music,
    controls,
    syncState,
    toggleMute,
    setVolume,
    getState,
    dispose,
  };

  return controller;
}

export function createAudioController(options = {}) {
  return mountAudioController(options);
}

export default mountAudioController;
