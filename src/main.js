import './styles/main.css';
import { GameEngine } from './engine/gameEngine.js';
import { LawnScene } from './scene/lawnScene.js';
import { DayNightCycle } from './scene/dayNightCycle.js';
import { LeaderboardStore } from './modes/modeRegistry.js';
import { GameHud } from './ui/hud.js';
import { InputController } from './ui/controls.js';
import { mountAlmanacUI } from './ui/almanacModal.js';
import { mountAudioController } from './audio/audioController.js';

export const HIGH_SCORE_STORAGE_KEY = 'pvz-tetris-3d:highscore';

export function readHighScore() {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

export function writeHighScore(score) {
  try {
    if (typeof localStorage === 'undefined') return false;
    const value = Math.max(0, Math.floor(Number(score) || 0));
    localStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(value));
    return true;
  } catch {
    return false;
  }
}

export function bootstrapApp(options = {}) {
  if (typeof document === 'undefined') return null;
  const canvasContainer = document.getElementById('canvas-container');
  const hudRoot = document.getElementById('hud-root');
  if (!hudRoot) return null;

  let lastPersistedHighScore = readHighScore();
  const engine = new GameEngine({
    mode: options.mode || 'adventure',
    seed: options.seed ?? Date.now(),
    highScore: lastPersistedHighScore,
  });
  const scene = new LawnScene(canvasContainer, options.sceneOptions || {});

  const syncHud = () => {
    const snapshot = engine.getSnapshot();
    hud.update(snapshot);
    return snapshot;
  };

  const startGame = (mode) => {
    engine.start(mode || hud.getSelectedMode());
    hud.showGameplay();
    syncHud();
  };

  const restartGame = () => {
    engine.restart();
    hud.showGameplay();
    syncHud();
  };

  const togglePause = () => {
    if (engine.status === 'playing') engine.pause();
    else if (engine.status === 'paused') engine.resume();
    syncHud();
  };

  const resumeGame = () => {
    engine.resume();
    syncHud();
  };

  const usePowerUp = (id) => {
    engine.usePowerUp(id);
    syncHud();
  };

  const cycleCamera = () => {
    scene.cycleCameraPreset();
    hud.setCameraPreset(scene.cameraPreset);
  };

  const hud = new GameHud(hudRoot, {
    onStart: startGame,
    onRestart: restartGame,
    onTogglePause: togglePause,
    onResume: resumeGame,
    onPowerUp: usePowerUp,
    onCycleCamera: cycleCamera,
  });
  hud.setCameraPreset(scene.cameraPreset);

  const controls = new InputController(engine, {
    onStart: startGame,
    onRestart: restartGame,
    onTogglePause: togglePause,
    onPowerUp: usePowerUp,
    onCycleCamera: cycleCamera,
  });
  controls.attach();

  // Forward engine events into scene VFX and persistence hooks.
  const unsubscribeEngine = engine.on('*', ({ type, payload }) => {
    if (scene && typeof scene.handleEvent === 'function') {
      scene.handleEvent(type, payload);
    }
    if (type === 'gameOver') {
      const stored = Math.max(lastPersistedHighScore, engine.highScore);
      if (stored > lastPersistedHighScore) {
        lastPersistedHighScore = stored;
        writeHighScore(stored);
      }
    }
  });

  // =========================================================================
  // @extension:audio
  // Mount procedural Web Audio here. The engine event emitter is available as
  // `engine` (engine.on('*', ({ type, payload }) => ...)), e.g.:
  //   const audio = createAudioController({ engine, ... });
  // =========================================================================
  const audio = mountAudioController({
    engine,
    mountEl: document.querySelector('[data-testid="hud-extensions"]'),
  });

  // =========================================================================
  // @extension:modes-atmosphere
  // Mount Day/Sunset/Night lighting and Almanac hooks here. The scene exports
  // `scene.getAtmosphereHooks()` => { scene, skyColor, sunLight, hemiLight,
  // fog, wellGroup }. The HUD top-bar mount is [data-testid="hud-extensions"].
  // =========================================================================
  const atmosphere = new DayNightCycle({
    atmosphereHooks: typeof scene.getAtmosphereHooks === 'function' ? scene.getAtmosphereHooks() : null,
  });
  const leaderboard = new LeaderboardStore();
  let almanacPausedByOverlay = false;
  const hudExtensionsMount = hudRoot.querySelector('[data-testid="hud-extensions"]');
  const almanac = mountAlmanacUI({
    mountEl: hudExtensionsMount,
    overlayRoot: hudRoot,
    leaderboardStore: leaderboard,
    onOpen: () => {
      controls.detach();
      if (engine.status === 'playing') {
        engine.pause();
        almanacPausedByOverlay = true;
      }
      syncHud();
    },
    onClose: () => {
      controls.attach();
      if (almanacPausedByOverlay && engine.status === 'paused') {
        engine.resume();
      }
      almanacPausedByOverlay = false;
      syncHud();
    },
  });
  almanac.setAtmosphere(atmosphere.getState());

  const unsubscribeAtmosphereGameOver = engine.on('gameOver', () => {
    const snapshot = engine.getSnapshot();
    leaderboard.recordRun({
      mode: snapshot.mode,
      score: snapshot.score,
      wave: snapshot.wave,
      lines: snapshot.lines,
    });
    leaderboard.evaluateAchievements(snapshot);
    almanac.refresh();
  });
  // =========================================================================

  let rafId = 0;
  let lastFrameTime = 0;
  let disposed = false;

  const frame = (now) => {
    if (disposed) return;
    const timestamp = typeof now === 'number' ? now : Date.now();
    const dtMs = lastFrameTime > 0 ? Math.min(100, Math.max(0, timestamp - lastFrameTime)) : 16;
    lastFrameTime = timestamp;

    controls.update(dtMs);
    engine.tick(dtMs);

    const snapshot = engine.getSnapshot();
    const atmosphereState = atmosphere.update(snapshot.wave ?? 1, dtMs);
    almanac.setAtmosphere(atmosphereState);
    const achievementResult = leaderboard.evaluateAchievements(snapshot);
    if (achievementResult.newlyUnlocked.length > 0) almanac.refresh();
    scene.render(snapshot, dtMs);
    hud.update(snapshot);
    audio.syncState(snapshot);

    if (snapshot.highScore > lastPersistedHighScore) {
      lastPersistedHighScore = snapshot.highScore;
      writeHighScore(lastPersistedHighScore);
    }

    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(frame);
    }
  };

  if (typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(frame);
  } else {
    frame(Date.now());
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    controls.detach();
    unsubscribeEngine();
    unsubscribeAtmosphereGameOver();
    almanac.dispose();
    atmosphere.dispose();
    audio.dispose();
    if (typeof scene.dispose === 'function') scene.dispose();
  };

  const api = {
    getSnapshot: () => engine.getSnapshot(),
    getRendererInfo: () => scene.getRendererInfo(),
    engine,
    scene,
    hud,
    atmosphere,
    almanac,
    leaderboard,
    audio,
    dispose,
  };

  if (typeof window !== 'undefined') {
    window.__PVZ_TETRIS__ = api;
  }

  return api;
}

if (typeof document !== 'undefined') {
  if (typeof window !== 'undefined' && window.__PVZ_TETRIS__ && typeof window.__PVZ_TETRIS__.dispose === 'function') {
    try {
      window.__PVZ_TETRIS__.dispose();
    } catch {
      /* ignore stale app cleanup failures */
    }
  }
  bootstrapApp();
}
