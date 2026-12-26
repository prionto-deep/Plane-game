import { EFFECTS_META, GAME_PHASE, QUALITY_PRESETS } from './constants.js';

export class SettingsManager {
  constructor() {
    this.preset = 'high';
    this.state = {
      ...QUALITY_PRESETS.high,
      invertPitch: true, // Standard flight control: W = nose down, S = nose up
      audioEnabled: true,
      tiltEnabled: false,
    };
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) {
      fn(this.state, this.preset);
    }
  }

  setPreset(name) {
    if (!QUALITY_PRESETS[name]) return;
    this.preset = name;
    const presetConfig = QUALITY_PRESETS[name];
    for (const [k, v] of Object.entries(presetConfig)) {
      this.state[k] = v;
    }
    this.syncUI();
    this.emit();
  }

  setOption(key, value) {
    this.state[key] = Boolean(value);
    if (EFFECTS_META.some((e) => e.key === key)) {
      this.preset = 'custom';
    }
    this.syncUI();
    this.emit();
  }

  get(key) {
    return this.state[key];
  }

  bindUI() {
    // Build dynamic effect toggles list
    const container = document.getElementById('effect-toggles');
    if (container) {
      container.innerHTML = '';
      for (const meta of EFFECTS_META) {
        const isActiveInPhase = meta.phase <= GAME_PHASE;
        const label = document.createElement('label');
        label.className = `toggle-row${isActiveInPhase ? '' : ' inactive'}`;

        const titleWrap = document.createElement('span');
        titleWrap.className = 'toggle-title';
        titleWrap.textContent = meta.label;

        const tag = document.createElement('em');
        tag.className = 'tag';
        tag.textContent = isActiveInPhase ? 'LIVE' : `P${meta.phase}`;
        titleWrap.appendChild(tag);

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.id = `opt-${meta.key}`;
        input.checked = Boolean(this.state[meta.key]);
        input.addEventListener('change', () => {
          this.setOption(meta.key, input.checked);
        });

        label.appendChild(titleWrap);
        label.appendChild(input);
        container.appendChild(label);
      }
    }

    // Preset buttons (both start screen and settings modal)
    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setPreset(btn.dataset.preset);
      });
    });

    // Flight & Audio switches
    for (const key of ['invertPitch', 'audioEnabled', 'letterbox', 'tiltEnabled']) {
      const el = document.getElementById(`opt-${key}`);
      if (!el) continue;
      el.checked = Boolean(this.state[key]);
      el.addEventListener('change', () => {
        this.setOption(key, el.checked);
      });
    }

    this.syncUI();
  }

  syncUI() {
    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === this.preset);
    });

    for (const key of ['invertPitch', 'audioEnabled', 'letterbox', 'tiltEnabled']) {
      const el = document.getElementById(`opt-${key}`);
      if (el) el.checked = Boolean(this.state[key]);
    }

    for (const meta of EFFECTS_META) {
      const el = document.getElementById(`opt-${meta.key}`);
      if (el) el.checked = Boolean(this.state[meta.key]);
    }

    // Update letterbox bars visibility immediately
    const topBar = document.getElementById('letterbox-top');
    const botBar = document.getElementById('letterbox-bottom');
    if (topBar && botBar) {
      topBar.classList.toggle('hidden', !this.state.letterbox);
      botBar.classList.toggle('hidden', !this.state.letterbox);
    }

    // Update mute button label
    const muteBtn = document.getElementById('btn-mute');
    if (muteBtn) {
      muteBtn.textContent = this.state.audioEnabled ? 'SFX ON' : 'SFX OFF';
    }
  }
}

