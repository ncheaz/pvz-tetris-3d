// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GameEngine } from '../src/engine/gameEngine.js';
import { GameHud } from '../src/ui/hud.js';
import { InputController } from '../src/ui/controls.js';
import { PLANTS, PIECE_TYPES, POWER_UPS } from '../src/engine/constants.js';

function pressKey(code, options = {}) {
  const event = new KeyboardEvent('keydown', {
    code,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  window.dispatchEvent(event);
  return event;
}

function releaseKey(code) {
  window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, cancelable: true }));
}

function query(root, testId) {
  return root.querySelector(`[data-testid="${testId}"]`);
}

describe('GameHud', () => {
  let root;
  let engine;
  let controls;
  let hud;

  beforeEach(() => {
    root = document.createElement('div');
    root.id = 'hud-root';
    document.body.appendChild(root);
    engine = new GameEngine({ mode: 'adventure', seed: 42 });
    controls = null;
  });

  afterEach(() => {
    if (controls) controls.detach();
    if (hud) hud.showStartScreen();
    root.remove();
  });

  function mountHud() {
    hud = new GameHud(root, {
      onStart: (mode) => engine.start(mode),
      onRestart: () => engine.restart(),
      onTogglePause: () => engine.togglePause(),
      onResume: () => engine.resume(),
      onPowerUp: (id) => engine.usePowerUp(id),
      onCycleCamera: () => {},
    });
    hud.update(engine.getSnapshot());
    return hud;
  }

  it('transitions from start screen to gameplay HUD with initial Sun and HUD extension slot', () => {
    mountHud();
    const startScreen = query(root, 'start-screen');
    const gameplayHud = query(root, 'gameplay-hud');

    expect(startScreen.hidden).toBe(false);
    expect(gameplayHud.hidden).toBe(true);

    query(root, 'start-game-btn').click();
    hud.update(engine.getSnapshot());

    expect(startScreen.hidden).toBe(true);
    expect(gameplayHud.hidden).toBe(false);
    expect(query(root, 'sun-count').textContent).toBe('50');

    const waveProgress = query(root, 'wave-progress');
    expect(waveProgress).toBeTruthy();
    expect(waveProgress.getAttribute('role')).toBe('progressbar');

    const extensionSlot = query(root, 'hud-extensions');
    expect(extensionSlot).toBeTruthy();
    expect(gameplayHud.contains(extensionSlot)).toBe(true);

    // Pressing Space hard-drops the active piece and awards score.
    controls = new InputController(engine, {}).attach(window);
    const before = engine.score;
    pressKey('Space');
    controls.detach();
    controls = null;
    expect(engine.score).toBeGreaterThan(before);
    hud.update(engine.getSnapshot());
    expect(Number(query(root, 'score-value').textContent)).toBeGreaterThan(0);
  });

  it('updates power-up seed packet disabled states based on Sun and activates on click', () => {
    mountHud();
    query(root, 'start-game-btn').click();
    hud.update(engine.getSnapshot());

    const cherry = query(root, 'powerup-cherry');
    const ice = query(root, 'powerup-ice');
    const jalapeno = query(root, 'powerup-jalapeno');

    // Starting Sun is 50: only Ice-Shroom (50) is affordable.
    expect(cherry.disabled).toBe(true);
    expect(ice.disabled).toBe(false);
    expect(jalapeno.disabled).toBe(true);
    expect(cherry.classList.contains('insufficient')).toBe(true);

    engine.addSun(150, 'test');
    hud.update(engine.getSnapshot());
    expect(cherry.disabled).toBe(false);
    expect(jalapeno.disabled).toBe(false);
    expect(cherry.textContent).toContain(String(POWER_UPS.cherryBomb.cost));

    const sunBefore = engine.sun;
    ice.click();
    hud.update(engine.getSnapshot());
    expect(engine.sun).toBe(sunBefore - POWER_UPS.iceShroom.cost);
    expect(engine.freezeTimer).toBe(6000);
    expect(query(root, 'sun-count').textContent).toBe(String(engine.sun));
    expect(ice.classList.contains('active')).toBe(true);
  });

  it('toggles pause overlay via pause button and resume flow', () => {
    mountHud();
    query(root, 'start-game-btn').click();
    hud.update(engine.getSnapshot());

    const pauseOverlay = query(root, 'pause-overlay');
    expect(pauseOverlay.hidden).toBe(true);

    query(root, 'pause-btn').click();
    hud.update(engine.getSnapshot());
    expect(engine.status).toBe('paused');
    expect(pauseOverlay.hidden).toBe(false);

    // Ticks while paused must not advance gameplay.
    const snapshotBefore = JSON.stringify(engine.getSnapshot());
    engine.tick(3000);
    expect(engine.status).toBe('paused');
    expect(engine.getSnapshot().active).toEqual(JSON.parse(snapshotBefore).active);

    query(root, 'resume-btn').click();
    hud.update(engine.getSnapshot());
    expect(engine.status).toBe('playing');
    expect(pauseOverlay.hidden).toBe(true);
  });

  it('renders game over overlay with reason title and restarts cleanly', () => {
    mountHud();
    query(root, 'start-game-btn').click();
    hud.update(engine.getSnapshot());

    engine._gameOver('zombies');
    hud.update(engine.getSnapshot());

    const overlay = query(root, 'gameover-overlay');
    expect(overlay.hidden).toBe(false);
    expect(query(root, 'gameover-title').textContent).toContain('ZOMBIES ATE YOUR BRAINS');

    query(root, 'restart-btn').click();
    hud.update(engine.getSnapshot());
    expect(engine.status).toBe('playing');
    expect(overlay.hidden).toBe(true);
    expect(query(root, 'pause-overlay').hidden).toBe(true);
    expect(query(root, 'score-value').textContent).toBe('0');
  });

  it('REV-001: Enter starts the HUD selected mode and focused buttons keep native activation', () => {
    hud = new GameHud(root, {
      onStart: (mode) => {
        const resolved = mode || hud.getSelectedMode();
        startedModes.push(resolved);
        engine.start(resolved);
      },
      onRestart: () => engine.restart(),
      onTogglePause: () => engine.togglePause(),
      onResume: () => engine.resume(),
      onPowerUp: (id) => engine.usePowerUp(id),
      onCycleCamera: () => {},
    });
    const startedModes = [];
    hud.update(engine.getSnapshot());
    expect(hud.getSelectedMode()).toBe('adventure');

    query(root, 'mode-zen').click();
    expect(hud.getSelectedMode()).toBe('zen');

    controls = new InputController(engine, {
      onStart: () => {
        const resolved = hud.getSelectedMode();
        startedModes.push(resolved);
        engine.start(resolved);
        hud.showGameplay();
        hud.update(engine.getSnapshot());
      },
    }).attach(window);

    // A focused mode button must receive native keyboard activation, not a
    // hijacked global Enter/Space shortcut.
    const zenButton = query(root, 'mode-zen');
    zenButton.focus();
    const enterOnButton = new KeyboardEvent('keydown', {
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    zenButton.dispatchEvent(enterOnButton);
    expect(enterOnButton.defaultPrevented).toBe(false);
    expect(engine.status).toBe('idle');
    expect(startedModes).toEqual([]);

    const spaceOnButton = new KeyboardEvent('keydown', {
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    zenButton.dispatchEvent(spaceOnButton);
    expect(spaceOnButton.defaultPrevented).toBe(false);
    expect(engine.status).toBe('idle');

    zenButton.blur();
    const enterEvent = pressKey('Enter');
    expect(enterEvent.defaultPrevented).toBe(true);
    expect(engine.status).toBe('playing');
    expect(engine.mode).toBe('zen');
    expect(startedModes).toEqual(['zen']);
  });

  it('renders Hold and Next previews for all seven PvZ plant pieces', () => {
    engine.start('adventure');
    engine.hold();
    hud = new GameHud(root, {});
    hud.update(engine.getSnapshot());

    const holdPreview = query(root, 'hold-preview');
    const nextPreview = query(root, 'next-preview');
    const holdGrid = holdPreview.querySelector('.piece-grid');
    expect(holdGrid).toBeTruthy();
    expect(holdGrid.dataset.piece).toBe(engine.holdPiece);
    expect(holdGrid.querySelectorAll('.piece-cell.filled').length).toBe(4);
    expect(nextPreview.querySelectorAll('.next-slot').length).toBe(4);

    // Sanity: all 7 plant identities are available for preview coloring.
    for (const type of PIECE_TYPES) {
      expect(PLANTS[type]).toBeTruthy();
      expect(PLANTS[type].color).toMatch(/^#/);
    }
  });
});

describe('InputController', () => {
  let engine;
  let controls;
  let handlers;

  beforeEach(() => {
    engine = new GameEngine({ mode: 'adventure', seed: 7 });
    handlers = {
      onCycleCamera: vi.fn(),
      onTogglePause: vi.fn(() => engine.togglePause()),
      onRestart: vi.fn(() => engine.restart()),
      onPowerUp: vi.fn((id) => engine.usePowerUp(id)),
    };
    controls = new InputController(engine, handlers).attach(window);
  });

  afterEach(() => {
    if (controls) controls.detach();
    controls = null;
  });

  it('routes keyboard controls to engine actions with DAS/ARR repeating', () => {
    engine.start('adventure');
    const startX = engine.active.x;

    pressKey('ArrowLeft');
    expect(engine.active.x).toBe(startX - 1);
    releaseKey('ArrowLeft');

    // Hold ArrowRight through DAS delay and several ARR repeats.
    engine.active.x = 4;
    pressKey('ArrowRight');
    expect(engine.active.x).toBe(5);
    controls.update(200);
    expect(engine.active.x).toBeGreaterThan(5);
    releaseKey('ArrowRight');

    const rotatedBefore = engine.active.rotation;
    pressKey('ArrowUp');
    expect(engine.active.rotation).not.toBe(rotatedBefore);

    const heldType = engine.active.type;
    pressKey('KeyC');
    expect(engine.holdPiece).toBe(heldType);
    const scoreBefore = engine.score;
    pressKey('Space');
    expect(engine.score).toBeGreaterThan(scoreBefore);
  });

  it('does not over-repeat horizontal moves after a frame spike crosses DAS', () => {
    const stub = {
      status: 'playing',
      moveLeft: vi.fn(),
      moveRight: vi.fn(),
    };
    const controller = new InputController(stub, {}, { dasDelayMs: 170, arrMs: 45 });
    controller.handleKeyDown({ code: 'ArrowRight' });
    expect(stub.moveRight).toHaveBeenCalledTimes(1);

    // A single 200ms frame crosses DAS with 30ms overrun: exactly one ARR repeat.
    controller.update(200);
    expect(stub.moveRight).toHaveBeenCalledTimes(2);
    expect(controller._arrTimer).toBeCloseTo(30, 5);
  });

  it('advances ARR cadence across multiple frames after DAS expires', () => {
    const stub = {
      status: 'playing',
      moveLeft: vi.fn(),
      moveRight: vi.fn(),
    };
    const controller = new InputController(stub, {}, { dasDelayMs: 170, arrMs: 45 });
    controller.handleKeyDown({ code: 'ArrowLeft' });
    expect(stub.moveLeft).toHaveBeenCalledTimes(1);

    controller.update(170); // DAS expires -> one repeat
    expect(stub.moveLeft).toHaveBeenCalledTimes(2);
    controller.update(44); // not yet due
    expect(stub.moveLeft).toHaveBeenCalledTimes(2);
    controller.update(1); // 45ms elapsed -> one repeat
    expect(stub.moveLeft).toHaveBeenCalledTimes(3);
    controller.update(90); // two more repeats
    expect(stub.moveLeft).toHaveBeenCalledTimes(5);
  });

  it('does not hijack Enter/Space on interactive targets outside gameplay and calls onStart without a mode override', () => {
    const onStart = vi.fn();
    const controller = new InputController(engine, { ...handlers, onStart });
    const button = document.createElement('button');
    document.body.appendChild(button);

    for (const code of ['Enter', 'Space']) {
      const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
      button.dispatchEvent(event);
      expect(controller.handleKeyDown(event)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(onStart).not.toHaveBeenCalled();

    const windowEnter = new KeyboardEvent('keydown', {
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    expect(controller.handleKeyDown(windowEnter)).toBe(true);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.calls[0]).toEqual([]);

    button.remove();
  });

  it('handles camera cycling, pause toggling, power-up hotkeys, and ignores typing targets', () => {
    engine.start('adventure');

    pressKey('KeyV');
    expect(handlers.onCycleCamera).toHaveBeenCalledTimes(1);

    pressKey('KeyP');
    expect(handlers.onTogglePause).toHaveBeenCalledTimes(1);
    expect(engine.status).toBe('paused');

    pressKey('KeyP');
    expect(engine.status).toBe('playing');

    pressKey('Digit2');
    expect(handlers.onPowerUp).toHaveBeenCalledWith('iceShroom');
    expect(engine.freezeTimer).toBe(6000);

    // Inputs inside text fields are ignored.
    const input = document.createElement('input');
    document.body.appendChild(input);
    const event = new KeyboardEvent('keydown', { code: 'KeyV', bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    expect(handlers.onCycleCamera).toHaveBeenCalledTimes(1);
    input.remove();

    controls.releaseAll();
    controls.detach();
    controls = null;
    expect(engine.status).toBe('playing');
  });
});
