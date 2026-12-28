// Keyboard controller for Lawnfall.
// Implements DAS/ARR horizontal auto-repeat, soft-drop repeat, and discrete
// gameplay actions. Decoupled from Three.js and game rendering.

const MOVE_LEFT_KEYS = new Set(['ArrowLeft', 'KeyA']);
const MOVE_RIGHT_KEYS = new Set(['ArrowRight', 'KeyD']);
const SOFT_DROP_KEYS = new Set(['ArrowDown', 'KeyS']);
const ROTATE_CW_KEYS = new Set(['ArrowUp', 'KeyX', 'KeyW']);
const ROTATE_CCW_KEYS = new Set(['KeyZ', 'ControlLeft', 'ControlRight']);
const HOLD_KEYS = new Set(['KeyC', 'ShiftLeft', 'ShiftRight']);
const POWERUP_KEYS = Object.freeze({
  Digit1: 'cherryBomb',
  Numpad1: 'cherryBomb',
  Digit2: 'iceShroom',
  Numpad2: 'iceShroom',
  Digit3: 'jalapeno',
  Numpad3: 'jalapeno',
});

const INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA']);
const ACTIVATION_KEYS = new Set(['Enter', 'NumpadEnter', 'Space']);

function isTypingTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}

function isInteractiveTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  if (INTERACTIVE_TAGS.has(tag)) return true;
  if (typeof target.closest === 'function') {
    try {
      return Boolean(target.closest('button, a, input, select, textarea'));
    } catch {
      return false;
    }
  }
  return false;
}

export class InputController {
  constructor(engine, handlers = {}, options = {}) {
    this.engine = engine;
    this.handlers = handlers || {};
    this.target = options.target || (typeof window !== 'undefined' ? window : null);

    this.dasDelayMs = Number.isFinite(options.dasDelayMs) ? options.dasDelayMs : 170;
    this.arrMs = Number.isFinite(options.arrMs) ? options.arrMs : 45;
    this.softDropMs = Number.isFinite(options.softDropMs) ? options.softDropMs : 45;

    this._attached = false;
    this._activeDir = 0;
    this._leftHeld = false;
    this._rightHeld = false;
    this._dasTimer = 0;
    this._arrTimer = 0;
    this._softHeld = false;
    this._softTimer = 0;

    this._onKeyDown = (event) => {
      if (this.handleKeyDown(event)) event.preventDefault();
    };
    this._onKeyUp = (event) => {
      this.handleKeyUp(event);
    };
    this._onBlur = () => {
      this.releaseAll();
    };
  }

  attach(target = this.target) {
    if (this._attached || !target || typeof target.addEventListener !== 'function') return this;
    this.target = target;
    target.addEventListener('keydown', this._onKeyDown);
    target.addEventListener('keyup', this._onKeyUp);
    target.addEventListener('blur', this._onBlur);
    this._attached = true;
    return this;
  }

  detach() {
    if (!this._attached || !this.target) return this;
    this.target.removeEventListener('keydown', this._onKeyDown);
    this.target.removeEventListener('keyup', this._onKeyUp);
    this.target.removeEventListener('blur', this._onBlur);
    this._attached = false;
    this.releaseAll();
    return this;
  }

  releaseAll() {
    this._leftHeld = false;
    this._rightHeld = false;
    this._activeDir = 0;
    this._dasTimer = 0;
    this._arrTimer = 0;
    this._softHeld = false;
    this._softTimer = 0;
  }

  _status() {
    return this.engine?.status || 'idle';
  }

  _isGameplayKey(code) {
    return (
      MOVE_LEFT_KEYS.has(code) ||
      MOVE_RIGHT_KEYS.has(code) ||
      SOFT_DROP_KEYS.has(code) ||
      ROTATE_CW_KEYS.has(code) ||
      ROTATE_CCW_KEYS.has(code) ||
      HOLD_KEYS.has(code) ||
      code === 'Space' ||
      Boolean(POWERUP_KEYS[code])
    );
  }

  handleKeyDown(event) {
    if (!event || !event.code) return false;
    if (isTypingTarget(event.target)) return false;
    if (event.metaKey || event.altKey) return false;

    const code = event.code;
    const status = this._status();
    const isCtrlModifier = code === 'ControlLeft' || code === 'ControlRight';
    if (event.ctrlKey && !isCtrlModifier) return false;

    // REV-001: never hijack native Enter/Space activation of focused controls
    // while outside active gameplay (start screen, pause/game-over buttons).
    if (status !== 'playing' && ACTIVATION_KEYS.has(code) && isInteractiveTarget(event.target)) {
      return false;
    }

    // Global controls available outside active gameplay.
    if (code === 'KeyV') {
      if (!event.repeat) this.handlers.onCycleCamera?.();
      return true;
    }
    if (code === 'KeyP' || code === 'Escape') {
      if (status === 'playing' || status === 'paused') {
        if (!event.repeat) this.handlers.onTogglePause?.();
        return true;
      }
      return false;
    }
    if ((code === 'Enter' || code === 'NumpadEnter') && status === 'idle') {
      if (!event.repeat) this.handlers.onStart?.();
      return true;
    }
    if (code === 'KeyR' && (status === 'gameover' || status === 'paused')) {
      if (!event.repeat) this.handlers.onRestart?.();
      return true;
    }

    if (status !== 'playing') {
      if (this._isGameplayKey(code)) return true;
      return false;
    }

    if (event.repeat) {
      // Our own update() handles DAS/ARR and soft-drop repeats deterministically.
      return this._isGameplayKey(code);
    }

    if (MOVE_LEFT_KEYS.has(code)) {
      this._leftHeld = true;
      this._startHorizontal(-1);
      return true;
    }
    if (MOVE_RIGHT_KEYS.has(code)) {
      this._rightHeld = true;
      this._startHorizontal(1);
      return true;
    }
    if (SOFT_DROP_KEYS.has(code)) {
      this._softHeld = true;
      this._softTimer = 0;
      this.engine.softDrop?.();
      return true;
    }
    if (ROTATE_CW_KEYS.has(code)) {
      this.engine.rotateCW?.();
      return true;
    }
    if (ROTATE_CCW_KEYS.has(code)) {
      this.engine.rotateCCW?.();
      return true;
    }
    if (HOLD_KEYS.has(code)) {
      this.engine.hold?.();
      return true;
    }
    if (code === 'Space') {
      this.engine.hardDrop?.();
      return true;
    }
    const powerUpId = POWERUP_KEYS[code];
    if (powerUpId) {
      if (this.handlers.onPowerUp) this.handlers.onPowerUp(powerUpId);
      else this.engine.usePowerUp?.(powerUpId);
      return true;
    }
    return false;
  }

  handleKeyUp(event) {
    if (!event || !event.code) return;
    const code = event.code;
    if (MOVE_LEFT_KEYS.has(code)) {
      this._leftHeld = false;
      if (this._activeDir === -1) {
        this._activeDir = this._rightHeld ? 1 : 0;
        this._dasTimer = this.dasDelayMs;
        this._arrTimer = 0;
      }
    } else if (MOVE_RIGHT_KEYS.has(code)) {
      this._rightHeld = false;
      if (this._activeDir === 1) {
        this._activeDir = this._leftHeld ? -1 : 0;
        this._dasTimer = this.dasDelayMs;
        this._arrTimer = 0;
      }
    } else if (SOFT_DROP_KEYS.has(code)) {
      this._softHeld = false;
      this._softTimer = 0;
    }
  }

  _startHorizontal(direction) {
    this._activeDir = direction;
    this._dasTimer = this.dasDelayMs;
    this._arrTimer = 0;
    if (direction < 0) this.engine.moveLeft?.();
    else this.engine.moveRight?.();
  }

  _applyHorizontalRepeats() {
    const arr = Math.max(1, this.arrMs);
    while (this._arrTimer >= arr) {
      this._arrTimer -= arr;
      if (this._activeDir < 0) this.engine.moveLeft?.();
      else this.engine.moveRight?.();
    }
  }

  update(dtMs) {
    const delta = Math.max(0, Number(dtMs) || 0);
    if (delta <= 0 || this._status() !== 'playing') return;

    if (this._activeDir !== 0) {
      if (this._dasTimer > 0) {
        this._dasTimer -= delta;
        if (this._dasTimer <= 0) {
          // DAS just expired: schedule the first ARR repeat at the DAS
          // boundary and carry only the remaining overrun forward.
          const overrun = -this._dasTimer;
          this._dasTimer = 0;
          this._arrTimer += overrun + this.arrMs;
          this._applyHorizontalRepeats();
        }
      } else {
        this._arrTimer += delta;
        this._applyHorizontalRepeats();
      }
    }

    if (this._softHeld) {
      this._softTimer += delta;
      while (this._softTimer >= this.softDropMs) {
        this._softTimer -= this.softDropMs;
        this.engine.softDrop?.();
      }
    }
  }
}
