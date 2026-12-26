import * as THREE from 'three';
import { createEnemyJetModel } from './enemyJetModel.js';
import { PTYPE_SMOKE } from './gpuParticles.js';
import { getTerrainHeight } from './terrainMath.js';

const WAVES = [
  {
    name: 'WAVE 1 · CANYON PATROL',
    count: 3,
    aces: 0,
    speed: 148,
    hp: 65,
    turnRate: 1.05,
    missileChance: 0.12,
    flareChance: 0.12,
    spawnZ: 850,
    spreadX: 900,
    altBase: 520,
  },
  {
    name: 'WAVE 2 · COASTAL INTERCEPT',
    count: 4,
    aces: 1,
    speed: 174,
    hp: 85,
    turnRate: 1.32,
    missileChance: 0.35,
    flareChance: 0.28,
    spawnZ: -350,
    spreadX: 1300,
    altBase: 600,
  },
  {
    name: 'WAVE 3 · STORM VANGUARD',
    count: 5,
    aces: 2,
    speed: 196,
    hp: 110,
    turnRate: 1.58,
    missileChance: 0.55,
    flareChance: 0.45,
    spawnZ: -1650,
    spreadX: 1600,
    altBase: 680,
  },
];

export const TOTAL_WAVES = WAVES.length;

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const LOCAL_FWD = new THREE.Vector3(0, 0, -1);

export class EnemyManager {
  constructor(scene, particles) {
    this.scene = scene;
    this.particles = particles;
    this.enemies = [];
    this.waveIndex = 0; // 0..2
    this.totalKills = 0;
    this.betweenWaveTimer = 0;
    this.allWavesCleared = false;
    this.waveJustSpawned = '';

    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._lookMat = new THREE.Matrix4();
    this._targetQ = new THREE.Quaternion();
  }

  reset() {
    for (const e of this.enemies) {
      this.scene.remove(e.model.root);
      e.model.dispose();
    }
    this.enemies.length = 0;
    this.waveIndex = 0;
    this.totalKills = 0;
    this.betweenWaveTimer = 0;
    this.allWavesCleared = false;
    this.spawnWave(0);
  }

  getActiveWaveName() {
    return WAVES[Math.min(this.waveIndex, WAVES.length - 1)].name;
  }

  getAliveCount() {
    let c = 0;
    for (const e of this.enemies) if (e.alive) c++;
    return c;
  }

  spawnWave(idx, playerPos = null) {
    const cfg = WAVES[idx];
    if (!cfg) return;
    this.waveIndex = idx;
    this.waveJustSpawned = cfg.name;

    for (let i = 0; i < cfg.count; i++) {
      const isAce = i < cfg.aces;
      const model = createEnemyJetModel(isAce);
      const frac = cfg.count === 1 ? 0 : (i / (cfg.count - 1)) * 2 - 1;
      const x = (playerPos ? playerPos.x * 0.4 : -120) + frac * cfg.spreadX;
      const z = (playerPos ? Math.min(playerPos.z - 1250, cfg.spawnZ) : cfg.spawnZ) - Math.abs(frac) * 320;
      const terrH = Math.max(0, getTerrainHeight(x, z));
      const y = Math.max(terrH + 220, cfg.altBase + (i % 2) * 140);

      const pos = new THREE.Vector3(x, y, z);
      const vel = new THREE.Vector3(0, 0, cfg.speed);
      const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0, 'YXZ'));
      model.root.position.copy(pos);
      model.root.quaternion.copy(quat);
      this.scene.add(model.root);

      this.enemies.push({
        id: `${idx}-${i}`,
        model,
        pos,
        vel,
        quat,
        speed: cfg.speed + (isAce ? 18 : 0),
        hp: cfg.hp + (isAce ? 45 : 0),
        maxHp: cfg.hp + (isAce ? 45 : 0),
        turnRate: cfg.turnRate + (isAce ? 0.25 : 0),
        missileChance: cfg.missileChance + (isAce ? 0.15 : 0),
        flareChance: cfg.flareChance + (isAce ? 0.18 : 0),
        isAce,
        alive: true,
        state: 'pursue', // 'pursue' | 'evade'
        stateTimer: 2 + Math.random() * 3,
        fireTimer: 2.0 + Math.random() * 2.5,
        missileTimer: 7.0 + Math.random() * 6.0,
        flareTimer: 3.0,
        smokeTimer: 0,
        evadeSide: i % 2 === 0 ? 1 : -1,
        bankVisual: 0,
      });
    }
  }

  onEnemyKilled(enemy) {
    if (enemy._counted) return;
    enemy._counted = true;
    this.totalKills += 1;
  }

  update(dt, flightPhysics, weapons, onWaveComplete) {
    if (this.allWavesCleared) return;

    // Clean up any dead entries already exploded by weapons
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.alive) {
        this.scene.remove(e.model.root);
        e.model.dispose();
        this.enemies.splice(i, 1);
      }
    }

    // Check wave completion
    if (this.enemies.length === 0) {
      if (this.waveIndex + 1 >= WAVES.length) {
        this.allWavesCleared = true;
        return;
      }
      if (this.betweenWaveTimer <= 0) {
        this.betweenWaveTimer = 2.8;
        if (onWaveComplete) onWaveComplete(this.waveIndex + 1);
      } else {
        this.betweenWaveTimer -= dt;
        if (this.betweenWaveTimer <= 0) {
          this.spawnWave(this.waveIndex + 1, flightPhysics.position);
        }
      }
      return;
    }

    const playerPos = flightPhysics.position;
    const playerVel = flightPhysics.velocity;
    const playerFwd = this._tmpB.copy(LOCAL_FWD).applyQuaternion(flightPhysics.quaternion).normalize();

    for (const e of this.enemies) {
      e.stateTimer -= dt;
      e.fireTimer -= dt;
      e.missileTimer -= dt;
      e.flareTimer -= dt;

      const toPlayer = this._tmpA.subVectors(playerPos, e.pos);
      const dist = toPlayer.length();
      const dirToPlayer = toPlayer.clone().divideScalar(Math.max(dist, 0.001));
      const enemyFwd = LOCAL_FWD.clone().applyQuaternion(e.quat).normalize();

      // Check if player missile is targeting this enemy -> evade & possibly pop flare!
      let underMissileThreat = false;
      for (const m of weapons.missiles) {
        if (m.owner === 'player' && m.target === e && m.pos.distanceTo(e.pos) < 950) {
          underMissileThreat = true;
          if (e.flareTimer <= 0 && Math.random() < e.flareChance * dt * 2.5) {
            e.flareTimer = 7.5;
            weapons.emitEnemyFlare(e);
          }
          break;
        }
      }

      // Check if player is right behind enemy lining up guns
      const playerAimingAtMe = dist < 1100 && playerFwd.dot(dirToPlayer.clone().negate()) > 0.88;

      if ((underMissileThreat || playerAimingAtMe || dist < 310) && e.state !== 'evade') {
        e.state = 'evade';
        e.stateTimer = 2.2 + Math.random() * 1.8;
        e.evadeSide = Math.random() < 0.5 ? 1 : -1;
      } else if (e.stateTimer <= 0) {
        e.state = e.state === 'evade' ? 'pursue' : dist < 420 ? 'evade' : 'pursue';
        e.stateTimer = e.state === 'evade' ? 2.1 : 4.5 + Math.random() * 3.0;
        e.evadeSide = Math.random() < 0.5 ? 1 : -1;
      }

      // Compute desired flight direction
      let desiredDir;
      if (e.state === 'evade') {
        // Hard break turn perpendicular to player + gentle climb
        const perp = new THREE.Vector3(-dirToPlayer.z, 0.25, dirToPlayer.x).normalize();
        desiredDir = perp.multiplyScalar(e.evadeSide).addScaledVector(dirToPlayer, -0.35).normalize();
      } else {
        // Lead pursuit!
        const leadPos = playerPos.clone().addScaledVector(playerVel, Math.min(1.4, dist / 580));
        desiredDir = leadPos.sub(e.pos).normalize();
      }

      // Hard terrain & sea avoidance floor so AI never suicides into canyon cliffs
      const aheadX = e.pos.x + enemyFwd.x * 260;
      const aheadZ = e.pos.z + enemyFwd.z * 260;
      const floorH = Math.max(0, getTerrainHeight(e.pos.x, e.pos.z), getTerrainHeight(aheadX, aheadZ)) + 165;
      if (e.pos.y < floorH) {
        desiredDir.y = Math.max(desiredDir.y, Math.min(0.9, (floorH - e.pos.y) / 90));
        desiredDir.normalize();
      }
      if (e.pos.y > 2400) {
        desiredDir.y = Math.min(desiredDir.y, -0.3);
        desiredDir.normalize();
      }

      // Softly steer back into combat arena if drifting far away
      if (Math.hypot(e.pos.x, e.pos.z) > 4800) {
        desiredDir.lerp(new THREE.Vector3(-e.pos.x, 0, -e.pos.z).normalize(), 0.55).normalize();
      }

      // Turn smoothly toward desiredDir
      const dotTurn = Math.max(-1, Math.min(1, enemyFwd.dot(desiredDir)));
      const angle = Math.acos(dotTurn);
      if (angle > 0.002) {
        const blend = Math.min(1, (e.turnRate * dt) / angle);
        enemyFwd.lerp(desiredDir, blend).normalize();
      }

      // Compute realistic roll bank angle based on cross-product yaw rate (lean INTO the turn!)
      const crossY = enemyFwd.z * desiredDir.x - enemyFwd.x * desiredDir.z;
      const targetBank = THREE.MathUtils.clamp(-crossY * 2.8, -1.2, 1.2);
      e.bankVisual += (targetBank - e.bankVisual) * (1 - Math.exp(-5 * dt));

      // Move enemy
      e.vel.copy(enemyFwd).multiplyScalar(e.speed);
      e.pos.addScaledVector(e.vel, dt);

      // Update orientation matrix with visual roll bank
      this._lookMat.lookAt(e.pos, e.pos.clone().add(enemyFwd), WORLD_UP);
      this._targetQ.setFromRotationMatrix(this._lookMat);
      const bankQ = new THREE.Quaternion().setFromAxisAngle(LOCAL_FWD, e.bankVisual);
      e.quat.copy(this._targetQ).multiply(bankQ);

      e.model.root.position.copy(e.pos);
      e.model.root.quaternion.copy(e.quat);

      // Emit dark damage smoke if injured!
      if (e.hp < e.maxHp * 0.65) {
        e.smokeTimer -= dt;
        if (e.smokeTimer <= 0) {
          e.smokeTimer = 0.05;
          this.particles.emit(e.pos.x, e.pos.y, e.pos.z, (Math.random() - 0.5) * 6, 4, (Math.random() - 0.5) * 6, 2.2, 3.2, 16.0, PTYPE_SMOKE);
        }
      }

      // Combat firing: cannon bursts + telegraphable heat-seeking missiles
      const alignPlayer = enemyFwd.dot(dirToPlayer);
      if (!flightPhysics.crashed && dist < 1350 && alignPlayer > 0.87 && e.fireTimer <= 0) {
        weapons.fireEnemyCannon(e, playerPos, playerVel);
        e.fireTimer = e.isAce ? 0.24 : 0.38;
      }
      if (!flightPhysics.crashed && dist < 2100 && dist > 380 && alignPlayer > 0.84 && e.missileTimer <= 0) {
        if (Math.random() < e.missileChance) {
          weapons.fireEnemyMissile(e, playerPos);
          e.missileTimer = e.isAce ? 9.5 : 13.5;
        } else {
          e.missileTimer = 4.5;
        }
      }
    }
  }

  dispose() {
    for (const e of this.enemies) {
      this.scene.remove(e.model.root);
      e.model.dispose();
    }
    this.enemies.length = 0;
  }
}
