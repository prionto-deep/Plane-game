const PREVENT_DEFAULT_CODES = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

export class InputManager {
  constructor() {
    this.held = new Set();
    this.pressed = new Set();
    this.touchPitch = 0;
    this.touchRoll = 0;
    this.touchThrottle = null;
    this.touchCannon = false;
    this.tiltEnabled = false;
    this.tiltBetaBase = null;
    this.tiltGammaBase = null;
    this.handleOrientation = this.handleOrientation.bind(this);

    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.handleBlur = this.handleBlur.bind(this);

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('touchmove', (event) => {
      if (event.target.closest?.('.touch-control')) event.preventDefault();
    }, { passive: false });
    this.bindTouchControls();
  }

  handleKeyDown(e) {
    if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();
    if (!e.repeat && !this.held.has(e.code)) this.pressed.add(e.code);
    this.held.add(e.code);
  }

  handleKeyUp(e) {
    this.held.delete(e.code);
  }

  handleBlur() {
    this.held.clear();
    this.pressed.clear();
  }

  isDown(code) {
    return this.held.has(code);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  bindTouchControls() {
    const joystick = document.getElementById('touch-stick');
    const knob = document.getElementById('touch-stick-knob');
    if (joystick && knob) {
      const updateStick = (event) => {
        const touch = [...event.changedTouches].find((item) => item.identifier === joystick._touchId)
          || [...event.touches].find((item) => item.identifier === joystick._touchId);
        if (!touch) return;
        const rect = joystick.getBoundingClientRect();
        const dx = touch.clientX - (rect.left + rect.width / 2);
        const dy = touch.clientY - (rect.top + rect.height / 2);
        const radius = rect.width * 0.34;
        const length = Math.hypot(dx, dy) || 1;
        const scale = Math.min(1, radius / length);
        const x = dx * scale;
        const y = dy * scale;
        knob.style.transform = `translate(${x}px, ${y}px)`;
        this.touchRoll = x / radius;
        this.touchPitch = -y / radius;
      };
      joystick.addEventListener('touchstart', (event) => {
        if (joystick._touchId != null) return;
        const touch = event.changedTouches[0];
        joystick._touchId = touch.identifier;
        updateStick(event);
      }, { passive: true });
      joystick.addEventListener('touchmove', updateStick, { passive: true });
      const releaseStick = (event) => {
        if (![...event.changedTouches].some((item) => item.identifier === joystick._touchId)) return;
        joystick._touchId = null;
        knob.style.transform = 'translate(0px, 0px)';
        this.touchPitch = 0;
        this.touchRoll = 0;
      };
      joystick.addEventListener('touchend', releaseStick);
      joystick.addEventListener('touchcancel', releaseStick);
    }

    const throttle = document.getElementById('touch-throttle');
    if (throttle) {
      const updateThrottle = (event) => {
        const touch = event.changedTouches?.[0] || event.touches?.[0];
        if (!touch) return;
        const rect = throttle.getBoundingClientRect();
        this.touchThrottle = 1 - Math.max(0, Math.min(1, (touch.clientY - rect.top) / rect.height));
        throttle.style.setProperty('--throttle', `${this.touchThrottle * 100}%`);
      };
      throttle.addEventListener('touchstart', updateThrottle, { passive: true });
      throttle.addEventListener('touchmove', updateThrottle, { passive: true });
    }

    for (const [id, flag] of [
      ['touch-cannon', 'touchCannon'], ['touch-missile', null], ['touch-flare', null],
    ]) {
      const button = document.getElementById(id);
      if (!button) continue;
      if (id === 'touch-cannon') {
        button.addEventListener('touchstart', () => { this.touchCannon = true; }, { passive: true });
        button.addEventListener('touchend', () => { this.touchCannon = false; });
        button.addEventListener('touchcancel', () => { this.touchCannon = false; });
      } else {
        button.addEventListener('touchstart', () => {
          this.pressed.add(id === 'touch-missile' ? 'KeyF' : 'KeyX');
        }, { passive: true });
      }
    }
  }

  async setTiltEnabled(enabled) {
    if (enabled && !this.tiltEnabled) {
      try {
        if (typeof DeviceOrientationEvent !== 'undefined'
          && typeof DeviceOrientationEvent.requestPermission === 'function') {
          const permission = await DeviceOrientationEvent.requestPermission();
          if (permission !== 'granted') return;
        }
        this.tiltBetaBase = null;
        this.tiltGammaBase = null;
        window.addEventListener('deviceorientation', this.handleOrientation);
        this.tiltEnabled = true;
      } catch {
        this.tiltEnabled = false;
      }
    } else if (!enabled) {
      window.removeEventListener('deviceorientation', this.handleOrientation);
      this.tiltEnabled = false;
    }
  }

  handleOrientation(event) {
    if (!this.tiltEnabled || event.beta == null || event.gamma == null) return;
    if (this.tiltBetaBase == null) {
      this.tiltBetaBase = event.beta;
      this.tiltGammaBase = event.gamma;
    }
    this.touchPitch = Math.max(-1, Math.min(1, (event.beta - this.tiltBetaBase) / 24));
    this.touchRoll = Math.max(-1, Math.min(1, (event.gamma - this.tiltGammaBase) / 24));
  }

  getFlightInput(invertPitch = true) {
    const w = this.held.has('KeyW') || this.held.has('ArrowUp');
    const s = this.held.has('KeyS') || this.held.has('ArrowDown');
    const a = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const d = this.held.has('KeyD') || this.held.has('ArrowRight');
    const keyboardPitch = (s ? 1 : 0) - (w ? 1 : 0);
    const keyboardRoll = (a ? 1 : 0) - (d ? 1 : 0);
    const pitchRaw = this.touchPitch !== 0 ? this.touchPitch : keyboardPitch;
    const pitch = invertPitch ? pitchRaw : -pitchRaw;
    const roll = this.touchRoll !== 0 ? this.touchRoll : keyboardRoll;
    const yaw = (this.held.has('KeyQ') ? 1 : 0) - (this.held.has('KeyE') ? 1 : 0);
    const throttleDelta = (this.held.has('ShiftLeft') || this.held.has('ShiftRight') ? 1 : 0)
      - (this.held.has('KeyZ') ? 1 : 0);

    return {
      pitch,
      roll,
      yaw,
      throttleDelta,
      throttleTarget: this.touchThrottle,
      cannon: this.held.has('Space') || this.touchCannon,
      missilePressed: this.pressed.has('KeyF') || this.pressed.has('touch-missile'),
      flarePressed: this.pressed.has('KeyX') || this.pressed.has('touch-flare'),
      cameraPressed: this.pressed.has('KeyC'),
      pausePressed: this.pressed.has('Escape') || this.pressed.has('KeyP'),
      mutePressed: this.pressed.has('KeyM'),
    };
  }

  clearPressed() {
    this.pressed.clear();
  }

  dispose() {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }
}
