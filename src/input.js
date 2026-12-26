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

    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleKeyUp = this.handleKeyUp.bind(this);
    this.handleBlur = this.handleBlur.bind(this);

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  handleKeyDown(e) {
    if (PREVENT_DEFAULT_CODES.has(e.code)) {
      e.preventDefault();
    }
    if (!e.repeat && !this.held.has(e.code)) {
      this.pressed.add(e.code);
    }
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

  getFlightInput(invertPitch = true) {
    const w = this.held.has('KeyW') || this.held.has('ArrowUp');
    const s = this.held.has('KeyS') || this.held.has('ArrowDown');
    const a = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const d = this.held.has('KeyD') || this.held.has('ArrowRight');
    const q = this.held.has('KeyQ');
    const e = this.held.has('KeyE');
    const shift = this.held.has('ShiftLeft') || this.held.has('ShiftRight');
    const z = this.held.has('KeyZ');

    // Positive pitch = nose UP; negative pitch = nose DOWN
    const pitchRaw = (s ? 1 : 0) - (w ? 1 : 0);
    const pitch = invertPitch ? pitchRaw : -pitchRaw;

    // Positive roll = roll LEFT (CCW from tail); negative roll = roll RIGHT
    const roll = (a ? 1 : 0) - (d ? 1 : 0);

    // Positive yaw = yaw LEFT; negative yaw = yaw RIGHT
    const yaw = (q ? 1 : 0) - (e ? 1 : 0);

    const throttleDelta = (shift ? 1 : 0) - (z ? 1 : 0);

    return {
      pitch,
      roll,
      yaw,
      throttleDelta,
      cannon: this.held.has('Space'),
      missilePressed: this.pressed.has('KeyF'),
      flarePressed: this.pressed.has('KeyX'),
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
