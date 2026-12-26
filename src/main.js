import * as THREE from 'three';
import { FLIGHT, SUN_COLOR, SUN_DIRECTION, THREE_VERSION } from './constants.js';
import { SettingsManager } from './settings.js';
import { InputManager } from './input.js';
import { createSkyDome } from './sky.js';
import { createCanyonTerrain } from './canyonTerrain.js';
import { createSimpleGround } from './simpleGround.js';
import { createOceanSystem } from './oceanSystem.js';
import { createJetPBRModel } from './jetPBR.js';
import { createGpuParticles, PTYPE_AB_SPARK, PTYPE_SMOKE } from './gpuParticles.js';
import { WeaponsSystem } from './weapons.js';
import { EnemyManager, TOTAL_WAVES } from './enemies.js';
import { FlightPhysics } from './flightPhysics.js';
import { CameraController } from './cameraController.js';
import { TacticalHUD } from './hud.js';
import { SoundEngine } from './audio.js';

const SCREEN_IDS = ['start', 'pause', 'gameover', 'win', 'settings', 'error'];

class StratosGame {
  constructor() {
    this.mode = 'start';
    this.settingsOpen = false;
    this.returnModeFromSettings = 'start';

    this.settings = new SettingsManager();
    this.input = new InputManager();
    this.sound = new SoundEngine();
    this.physics = new FlightPhysics();

    this.webglCanvas = document.getElementById('webgl-canvas');
    this.hudCanvas = document.getElementById('hud-canvas');
    this.hud = new TacticalHUD(this.hudCanvas);

    this.initRenderer();
    if (!this.renderer) return;

    this.accumulator = 0;
    this.lastFrameTime = performance.now();
    this.elapsedSec = 0;
    this.toastTimer = 0;
    this.abEmitTimer = 0;
    this.damageSmokeTimer = 0;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.hitFlash = 0;
    this._lastWaveAnnounced = '';
    this.renderScale = 1;
    this.adaptiveSamples = [];
    window.addEventListener('resize', () => this.handleResize());
    this.bindUI();
    requestAnimationFrame(() => requestAnimationFrame(() => this.initialize()));
  }

  setLoading(progress, status) {
    const bar = document.getElementById('loading-progress');
    const label = document.getElementById('loading-status');
    if (bar) bar.style.width = `${progress}%`;
    if (label) label.textContent = status;
  }

  async initialize() {
    try {
      this.setLoading(18, 'Building city and world…');
      await new Promise((resolve) => setTimeout(resolve, 0));
      this.initScene();

      const coarse = matchMedia('(pointer: coarse)').matches;
      if (coarse) {
        const memory = navigator.deviceMemory || 4;
        this.settings.setPreset(memory <= 4 ? 'low' : 'medium');
      }
      this.setLoading(72, 'Compiling shaders…');
      if (typeof this.renderer.compileAsync === 'function') {
        await this.renderer.compileAsync(this.scene, this.camera);
      } else {
        this.renderer.compile(this.scene, this.camera);
      }

      this.settings.onChange((state) => this.applySettings(state));
      this.applySettings(this.settings.state);
      this.handleResize();
      this.updateScreens();
      this.setLoading(100, 'Ready');
      const loading = document.getElementById('loading-screen');
      if (loading) {
        loading.classList.add('done');
        loading.setAttribute('aria-hidden', 'true');
      }
      this.animate = this.animate.bind(this);
      requestAnimationFrame(this.animate);
    } catch (err) {
      this.showFatalError(`Initialization failed: ${err?.message || err}`);
    }
  }

  initRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.webglCanvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      this.showFatalError(`WebGL2 context could not be initialized: ${err.message}`);
      this.renderer = null;
      return;
    }

    if (!this.renderer.capabilities.isWebGL2) {
      this.showFatalError('Your browser or GPU does not support WebGL2.');
      this.renderer.dispose();
      this.renderer = null;
      return;
    }

    // Tone mapping & sRGB encoding are applied uniformly inside oceanSystem's
    // ACES Filmic blit + ocean shaders so SSR reflections match scene 100%!
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  }

  showFatalError(msg) {
    document.getElementById('error-message').textContent = msg;
    document.getElementById('loading-screen')?.classList.add('done');
    this.setOnlyScreen('error');
  }

  initScene() {
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 34000);
    this.cameraCtrl = new CameraController(this.camera);

    // Golden-hour sunlight & sky/canyon hemisphere bounce (linear HDR intensities)
    this.sunLight = new THREE.DirectionalLight(SUN_COLOR, 4.2);
    this.sunLight.position.copy(SUN_DIRECTION).multiplyScalar(2000);
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0x6b92d1, 0x995533, 1.05);
    this.scene.add(this.hemiLight);

    this.fillLight = new THREE.DirectionalLight(0x8bb2e6, 0.85);
    this.fillLight.position.set(1.0, 0.5, 1.0);
    this.scene.add(this.fillLight);

    // Golden-hour Sky Dome + baked PMREM environment cubemap for real rolling PBR reflections!
    this.sky = createSkyDome();
    this.scene.add(this.sky.mesh);
    this.envRT = this.sky.bakeEnvironment(this.renderer);
    this.scene.environment = this.envRT.texture;

    // Phase 2: Chunked LOD canyon terrain + triplanar rock strata (with simple ground fallback toggle)
    this.terrain = createCanyonTerrain();
    this.scene.add(this.terrain.group);
    this.simpleFallback = createSimpleGround();
    this.simpleFallback.group.visible = false;
    this.scene.add(this.simpleFallback.group);

    // Phase 2: 30-wave Gerstner ocean + two-pass Screen-Space Reflections (SSR)
    this.ocean = createOceanSystem(this.renderer, this.camera);

    // Phase 3: Detailed PBR fighter jet with panel lines, rivets, scratches, heat-stained nozzles & shock diamonds
    this.jet = createJetPBRModel();
    this.jet.root.position.copy(this.physics.position);
    this.jet.root.quaternion.copy(this.physics.quaternion);
    this.scene.add(this.jet.root);

    // Phase 3: GPU fire, smoke, afterburner plasma, flare & splash particle system
    this.particles = createGpuParticles();
    this.scene.add(this.particles.mesh);

    // Phase 3: Weapons (autocannon, IR lock missiles, flares) & Enemy Wave AI
    this.weapons = new WeaponsSystem(this.scene, this.particles, this.sound);
    this.enemies = new EnemyManager(this.scene, this.particles);
    this.enemies.spawnWave(0);

    this.cameraCtrl.reset(this.physics.position, this.physics.quaternion);
    this._exL = new THREE.Vector3();
    this._exR = new THREE.Vector3();
    this._jetBack = new THREE.Vector3();
  }

  applySettings(state) {
    this.input.setTiltEnabled(Boolean(state.tiltEnabled));
    this.renderScale = Math.max(0.55, Math.min(1, this.renderScale || 1));
    this.updateRenderResolution();
    this.sound.setEnabled(state.audioEnabled);

    this.terrain.setTerrainEnabled(state.terrain);
    this.simpleFallback.group.visible = !state.terrain;
    this.jet.setPbrEnabled(state.pbrJet);
    this.particles.setEnabled(state.particles);
    this.ocean.configure({
      oceanEnabled: state.ocean,
      ssrEnabled: state.ssr,
      qualityPreset: this.settings.preset,
    });
  }

  updateRenderResolution() {
    if (!this.renderer || !this.ocean) return;
    const cap = this.settings.state.pixelRatioCap || 1.5;
    const pr = Math.min(window.devicePixelRatio || 1, cap) * this.renderScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.ocean.setSize(window.innerWidth * pr, window.innerHeight * pr);
  }

  handleResize() {
    if (!this.renderer || !this.camera) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.updateRenderResolution();
    this.hud.resize(w, h);
  }

  bindUI() {
    this.settings.bindUI();

    document.getElementById('btn-start').addEventListener('click', () => {
      this.sound.unlock();
      this.startNewSortie();
    });
    document.getElementById('btn-start-settings').addEventListener('click', () => this.openSettings());
    document.getElementById('btn-open-settings').addEventListener('click', () => this.openSettings());
    document.getElementById('btn-pause-settings').addEventListener('click', () => this.openSettings());

    document.getElementById('btn-close-settings').addEventListener('click', () => this.closeSettings());
    document.getElementById('btn-settings-done').addEventListener('click', () => this.closeSettings());

    document.getElementById('btn-pause').addEventListener('click', () => this.togglePause());
    document.getElementById('btn-resume').addEventListener('click', () => this.togglePause());
    document.getElementById('btn-restart-pause').addEventListener('click', () => {
      this.sound.unlock();
      this.startNewSortie();
    });
    document.getElementById('btn-retry').addEventListener('click', () => {
      this.sound.unlock();
      this.startNewSortie();
    });
    document.getElementById('btn-win-replay').addEventListener('click', () => {
      this.sound.unlock();
      this.startNewSortie();
    });

    const goMenu = () => {
      this.settingsOpen = false;
      this.resetWorld();
      this.jet.setCockpitMode(false);
      this.cameraCtrl.mode = 'chase';
      this.mode = 'start';
      this.hud.clear();
      this.updateScreens();
    };
    document.getElementById('btn-quit').addEventListener('click', goMenu);
    document.getElementById('btn-gameover-menu').addEventListener('click', goMenu);
    document.getElementById('btn-win-menu').addEventListener('click', goMenu);

    document.getElementById('btn-mute').addEventListener('click', () => {
      this.sound.unlock();
      this.settings.setOption('audioEnabled', !this.settings.get('audioEnabled'));
    });

    window.__STRATOS__ = {
      version: THREE_VERSION,
      phase: 3,
      getMode: () => this.mode,
      getCameraMode: () => this.cameraCtrl.mode,
      getFlightState: () => this.physics.state,
      getWaveInfo: () => ({
        wave: this.enemies.waveIndex + 1,
        alive: this.enemies.getAliveCount(),
        kills: this.enemies.totalKills,
      }),
      getOceanSteepnessSum: () => this.ocean.waveData.verifySteepSum,
    };
  }

  resetWorld() {
    this.physics.reset();
    this.particles.clear();
    this.weapons.reset();
    this.enemies.reset();
    this.jet.root.visible = true;
    this.jet.root.position.copy(this.physics.position);
    this.jet.root.quaternion.copy(this.physics.quaternion);
    this.jet.setMissileCount(this.physics.missileAmmo);
    this.hitFlash = 0;
    this._lastWaveAnnounced = '';
  }

  startNewSortie() {
    this.settingsOpen = false;
    this.resetWorld();
    this.jet.setCockpitMode(this.cameraCtrl.mode === 'cockpit');
    this.cameraCtrl.reset(this.physics.position, this.physics.quaternion);
    this.accumulator = 0;
    this.mode = 'playing';
    this.updateScreens();
    this.showToast('WAVE 1 · CANYON PATROL — ENGAGE HOSTILES', 3.4);
  }

  togglePause() {
    if (this.mode === 'playing') {
      this.mode = 'paused';
      this.populateStats('pause-stats');
      this.updateScreens();
    } else if (this.mode === 'paused' && !this.settingsOpen) {
      this.mode = 'playing';
      this.lastFrameTime = performance.now();
      this.updateScreens();
    }
  }

  openSettings() {
    this.returnModeFromSettings = this.mode;
    this.settingsOpen = true;
    if (this.mode === 'playing') this.mode = 'paused';
    this.updateScreens();
  }

  closeSettings() {
    this.settingsOpen = false;
    if (this.returnModeFromSettings === 'playing') {
      this.mode = 'playing';
      this.lastFrameTime = performance.now();
    }
    this.updateScreens();
  }

  setOnlyScreen(name) {
    for (const id of SCREEN_IDS) {
      const el = document.getElementById(`screen-${id}`);
      if (el) el.classList.toggle('hidden', id !== name);
    }
  }

  updateScreens() {
    if (this.settingsOpen) this.setOnlyScreen('settings');
    else if (this.mode === 'playing') this.setOnlyScreen(null);
    else this.setOnlyScreen(this.mode);

    const inFlightChrome = this.mode === 'playing' && !this.settingsOpen;
    document.getElementById('top-bar').classList.toggle('hidden', !inFlightChrome);
    document.getElementById('controls-strip').classList.toggle('hidden', !inFlightChrome);
    document.getElementById('camera-chip').textContent = this.cameraCtrl.mode.toUpperCase();
  }

  populateStats(containerId) {
    const s = this.physics.state;
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = `
      <div class="stat-item"><span class="stat-label">KILLS / WAVE</span><span class="stat-val">${this.enemies.totalKills} · W${this.enemies.waveIndex + 1}/${TOTAL_WAVES}</span></div>
      <div class="stat-item"><span class="stat-label">MISSILES DODGED</span><span class="stat-val">${this.weapons.missilesDodged}</span></div>
      <div class="stat-item"><span class="stat-label">PEAK MACH</span><span class="stat-val">M ${s.peakMach.toFixed(2)}</span></div>
      <div class="stat-item"><span class="stat-label">FLIGHT TIME</span><span class="stat-val">${s.flightTime.toFixed(1)}s</span></div>
    `;
  }

  showToast(msg, duration = 2.2) {
    const el = document.getElementById('toast-banner');
    el.textContent = msg;
    el.classList.remove('hidden');
    this.toastTimer = duration;
  }

  handlePlayerHit(damage, cause) {
    if (this.physics.crashed) return;
    this.physics.applyDamage(damage, cause);
    this.hitFlash = Math.min(1.0, this.hitFlash + 0.65);
    this.cameraCtrl.addShake(damage > 20 ? 1.5 : 0.6);
    if (this.physics.crashed) {
      this.particles.emitExplosion(this.physics.position, 1.55);
      this.sound.playExplosion(0);
    } else {
      this.sound.playHitTick();
    }
  }

  animate(now) {
    requestAnimationFrame(this.animate);

    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsedSec += dt;

    this.fpsAccum += rawDt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.45) {
      const fps = Math.round(this.fpsFrames / this.fpsAccum);
      const chip = document.getElementById('fps-chip');
      if (chip) chip.textContent = `${fps} FPS`;
      if (fps < 32 && this.renderScale > 0.55) {
        this.renderScale = Math.max(0.55, this.renderScale - 0.12);
        this.updateRenderResolution();
        this.showToast(`AUTO RESOLUTION ${Math.round(this.renderScale * 100)}%`, 1.5);
      } else if (fps >= 58 && this.renderScale < 1) {
        this.renderScale = Math.min(1, this.renderScale + 0.025);
        this.updateRenderResolution();
      }
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    const flightInput = this.input.getFlightInput(this.settings.get('invertPitch'));

    if (flightInput.mutePressed) {
      this.sound.unlock();
      this.settings.setOption('audioEnabled', !this.settings.get('audioEnabled'));
      this.showToast(this.settings.get('audioEnabled') ? 'AUDIO ENABLED' : 'AUDIO MUTED', 1.4);
    }

    if (flightInput.pausePressed && (this.mode === 'playing' || this.mode === 'paused')) {
      if (this.settingsOpen) this.closeSettings();
      else this.togglePause();
    }

    if (this.mode === 'playing' && !this.settingsOpen) {
      if (flightInput.cameraPressed) {
        const nextCam = this.cameraCtrl.toggleMode();
        this.jet.setCockpitMode(nextCam === 'cockpit');
        document.getElementById('camera-chip').textContent = nextCam.toUpperCase();
        this.sound.playBeep(760, 0.05, 0.14);
        this.showToast(`CAMERA: ${nextCam.toUpperCase()}`, 1.3);
      }

      // Active weapon firing
      if (flightInput.cannon) {
        this.weapons.firePlayerCannon(this.jet, this.physics);
      }
      if (flightInput.missilePressed) {
        this.weapons.firePlayerMissile(this.jet, this.physics);
      }
      if (flightInput.flarePressed) {
        const decoyed = this.weapons.firePlayerFlares(this.physics);
        if (decoyed) this.showToast('MISSILE DECOYED!', 1.5);
      }

      // Fixed-step flight physics
      this.accumulator += dt;
      while (this.accumulator >= FLIGHT.fixedDt) {
        this.physics.step(
          FLIGHT.fixedDt,
          flightInput,
          (pos, radius) => this.terrain.checkObstacleCollision(pos, radius)
        );
        this.accumulator -= FLIGHT.fixedDt;
        if (this.physics.crashed) {
          this.particles.emitExplosion(this.physics.position, 1.5);
          break;
        }
      }

      this.jet.root.position.copy(this.physics.position);
      this.jet.root.quaternion.copy(this.physics.quaternion);
      this.jet.update(dt, flightInput, this.physics.state, this.elapsedSec);

      // Update enemy AI & weapons
      this.enemies.update(dt, this.physics, this.weapons, (nextWaveIdx) => {
        this.physics.resupplyWave();
        this.jet.setMissileCount(this.physics.missileAmmo);
        this.sound.playWaveClear();
        this.showToast(`WAVE ${nextWaveIdx} CLEARED · REARMING FOR WAVE ${nextWaveIdx + 1}`, 3.0);
      });

      if (this.enemies.waveJustSpawned && this.enemies.waveJustSpawned !== this._lastWaveAnnounced) {
        this._lastWaveAnnounced = this.enemies.waveJustSpawned;
        if (this.enemies.waveIndex > 0) {
          this.showToast(`${this.enemies.waveJustSpawned} INBOUND`, 3.0);
        }
      }

      this.weapons.update(
        dt,
        this.physics,
        this.enemies.enemies,
        (dmg, cause) => this.handlePlayerHit(dmg, cause),
        (enemy) => {
          this.enemies.onEnemyKilled(enemy);
          this.cameraCtrl.addShake(0.45);
          this.showToast(enemy.isAce ? 'ACE DESTROYED!' : 'BANDIT SPLASHED', 1.8);
        }
      );

      // Emit GPU afterburner exhaust sparks/wisps & player damage smoke
      if (!this.physics.crashed) {
        this.abEmitTimer -= dt;
        const ab = this.physics.state.afterburnerFactor;
        if (ab > 0.1 && this.abEmitTimer <= 0) {
          this.abEmitTimer = 0.024;
          this.jet.exhaustLAnchor.getWorldPosition(this._exL);
          this.jet.exhaustRAnchor.getWorldPosition(this._exR);
          this._jetBack.set(0, 0, 1).applyQuaternion(this.physics.quaternion).multiplyScalar(110 + ab * 90);
          for (const p of [this._exL, this._exR]) {
            this.particles.emit(
              p.x, p.y, p.z,
              this._jetBack.x + (Math.random() - 0.5) * 14,
              this._jetBack.y + (Math.random() - 0.5) * 14,
              this._jetBack.z + (Math.random() - 0.5) * 14,
              0.22 + Math.random() * 0.12,
              1.6, 3.8, PTYPE_AB_SPARK
            );
          }
        }
        if (this.physics.health < 65) {
          this.damageSmokeTimer -= dt;
          if (this.damageSmokeTimer <= 0) {
            this.damageSmokeTimer = 0.055;
            this.jet.exhaustLAnchor.getWorldPosition(this._exL);
            this.particles.emit(this._exL.x, this._exL.y, this._exL.z, (Math.random() - 0.5) * 6, 4, (Math.random() - 0.5) * 6, 2.0, 2.5, 13.0, PTYPE_SMOKE);
          }
        }
      }

      this.cameraCtrl.update(
        dt,
        this.physics.position,
        this.physics.quaternion,
        this.jet.cockpitAnchor,
        this.physics.state,
        flightInput,
        this.elapsedSec
      );

      // Update wave HUD chip
      const waveChip = document.getElementById('wave-chip');
      if (waveChip) {
        waveChip.textContent = `WAVE ${this.enemies.waveIndex + 1}/${TOTAL_WAVES} · ${this.enemies.getAliveCount()} HOSTILES`;
      }

      if (this.physics.crashed) {
        this.mode = 'gameover';
        this.jet.root.visible = false;
        this.sound.playCrash();
        document.getElementById('gameover-title').textContent = this.physics.crashCause;
        document.getElementById('gameover-reason').textContent =
          this.physics.crashCause === 'OCEAN IMPACT'
            ? 'The aircraft struck the ocean surface.'
            : this.physics.crashCause === 'MISSILE IMPACT'
              ? 'An enemy heat-seeking missile brought down your jet.'
              : this.physics.crashCause === 'HOSTILE CANNON FIRE'
                ? 'Sustained enemy cannon fire crippled the airframe.'
                : this.physics.crashCause === 'STRUCTURAL COLLISION'
                  ? 'The aircraft collided with a structure.'
                  : 'The aircraft impacted the canyon terrain.';
        this.populateStats('gameover-stats');
        this.hud.clear();
        this.updateScreens();
        document.getElementById('damage-vignette').style.opacity = '0.8';
      } else if (this.enemies.allWavesCleared) {
        this.mode = 'win';
        this.sound.playWaveClear();
        this.populateStats('win-stats');
        this.hud.clear();
        this.updateScreens();
      } else {
        this.hitFlash = Math.max(0, this.hitFlash - dt * 2.2);
        const vig = Math.max(
          this.hitFlash * 0.65,
          this.physics.state.isStalling ? 0.25 + 0.16 * Math.sin(this.elapsedSec * 12) : this.physics.state.isLowAltitude ? 0.22 : 0
        );
        document.getElementById('damage-vignette').style.opacity = String(vig);

        this.camera.updateMatrixWorld();
        this.hud.render(
          dt,
          this.physics.state,
          this.physics.position,
          this.terrain.gateMarkers,
          this.cameraCtrl.mode,
          this.elapsedSec,
          this.camera,
          { enemies: this.enemies.enemies, weapons: this.weapons, enemyMgr: this.enemies }
        );
      }
    } else if (this.mode === 'start') {
      document.getElementById('damage-vignette').style.opacity = '0';
      this.jet.update(dt, { pitch: 0, roll: 0, yaw: 0 }, this.physics.state, this.elapsedSec);
      this.cameraCtrl.updateStartOrbit(dt, this.physics.position, this.physics.quaternion, this.elapsedSec);
      this.hud.clear();
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        document.getElementById('toast-banner').classList.add('hidden');
      }
    }

    // Update sky, terrain LOD chunks, GPU particles, and audio
    this.sky.update(this.camera.position, this.elapsedSec);
    this.terrain.update(this.camera.position, this.elapsedSec);
    if (!this.settings.get('terrain')) {
      this.simpleFallback.update(this.camera.position, this.elapsedSec);
    }
    this.particles.update(this.elapsedSec);
    this.sound.update(
      dt,
      this.physics.state,
      this.mode === 'playing' && !this.settingsOpen,
      Boolean(this.weapons.incomingMissile)
    );

    this.input.clearPressed();

    // Two-pass WebGL2 render: Offscreen Scene RT + DepthTexture -> Unified ACES Blit -> Ocean SSR Overlay!
    this.ocean.renderFrame(this.scene, this.camera, this.elapsedSec);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new StratosGame();
});
