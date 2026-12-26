import * as THREE from 'three';
import { PTYPE_AB_SPARK, PTYPE_FLARE, PTYPE_SMOKE } from './gpuParticles.js';
import { getTerrainHeight } from './terrainMath.js';

export const BULLET_SPEED = 760; // m/s
const MISSILE_SPEED_START = 260;
const MISSILE_SPEED_MAX = 560;
const LOCK_RANGE = 2800;
const LOCK_CONE_COS = Math.cos(THREE.MathUtils.degToRad(24));
const LOCK_DURATION = 0.9; // seconds to lock

export class WeaponsSystem {
  constructor(scene, particles, sound) {
    this.scene = scene;
    this.particles = particles;
    this.sound = sound;

    this.bullets = [];
    this.missiles = [];
    this.flares = [];

    this.bulletGeo = new THREE.BoxGeometry(0.32, 0.32, 9.5);
    this.playerBulletMat = new THREE.MeshBasicMaterial({ color: 0xffe29a });
    this.enemyBulletMat = new THREE.MeshBasicMaterial({ color: 0xff5a42 });

    this.missileGeo = new THREE.CylinderGeometry(0.14, 0.16, 3.2, 8);
    this.missileGeo.rotateX(Math.PI / 2);
    this.missileMat = new THREE.MeshStandardMaterial({ color: 0xe6eaf0, metalness: 0.45, roughness: 0.3 });
    this.enemyMissileMat = new THREE.MeshStandardMaterial({ color: 0xff5238, metalness: 0.4, roughness: 0.35 });

    this.flareGeo = new THREE.SphereGeometry(0.65, 8, 6);
    this.flareMat = new THREE.MeshBasicMaterial({ color: 0xfff3c8 });

    // Lock-on state
    this.lockTarget = null;
    this.lockProgress = 0; // 0..1
    this.isLocked = false;
    this._lockBeepTimer = 0;

    // Cooldowns & stats
    this.cannonCooldown = 0;
    this.missileCooldown = 0;
    this.flareCooldown = 0;
    this.hitMarkerTimer = 0;
    this.muzzleSide = 0;
    this.missilesDodged = 0;
    this.shotsHit = 0;
    this.shotsFired = 0;
    this.incomingMissile = null;

    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpFwd = new THREE.Vector3();
  }

  reset() {
    for (const b of this.bullets) this.scene.remove(b.mesh);
    for (const m of this.missiles) this.scene.remove(m.mesh);
    for (const f of this.flares) this.scene.remove(f.mesh);
    this.bullets.length = 0;
    this.missiles.length = 0;
    this.flares.length = 0;

    this.lockTarget = null;
    this.lockProgress = 0;
    this.isLocked = false;
    this._lockBeepTimer = 0;
    this.cannonCooldown = 0;
    this.missileCooldown = 0;
    this.flareCooldown = 0;
    this.hitMarkerTimer = 0;
    this.missilesDodged = 0;
    this.shotsHit = 0;
    this.shotsFired = 0;
    this.incomingMissile = null;
  }

  firePlayerCannon(jetModel, flightPhysics) {
    if (this.cannonCooldown > 0 || flightPhysics.cannonAmmo <= 0) return;
    this.cannonCooldown = 0.075; // ~13.3 rounds/sec
    flightPhysics.cannonAmmo -= 1;
    this.shotsFired += 1;

    const anchor = this.muzzleSide === 0 ? jetModel.muzzleLAnchor : jetModel.muzzleRAnchor;
    this.muzzleSide = 1 - this.muzzleSide;

    const pos = this._tmpA;
    anchor.getWorldPosition(pos);
    const fwd = this._tmpFwd.set(0, 0, -1).applyQuaternion(flightPhysics.quaternion).normalize();

    // Small realistic dispersion
    const spread = 0.008;
    fwd.x += (Math.random() - 0.5) * spread;
    fwd.y += (Math.random() - 0.5) * spread;
    fwd.z += (Math.random() - 0.5) * spread;
    fwd.normalize();

    const vel = fwd.clone().multiplyScalar(BULLET_SPEED + flightPhysics.velocity.length() * 0.45);
    const mesh = new THREE.Mesh(this.bulletGeo, this.playerBulletMat);
    mesh.position.copy(pos);
    mesh.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
    this.scene.add(mesh);

    this.bullets.push({ mesh, pos: pos.clone(), vel, life: 2.2, owner: 'player', dmg: 13 });
    this.particles.emit(pos.x, pos.y, pos.z, vel.x * 0.12, vel.y * 0.12, vel.z * 0.12, 0.09, 1.4, 0.3, PTYPE_FLARE);
    this.sound.playCannonShot();
  }

  firePlayerMissile(jetModel, flightPhysics) {
    if (this.missileCooldown > 0 || flightPhysics.missileAmmo <= 0) return;
    this.missileCooldown = 0.65;
    flightPhysics.missileAmmo -= 1;
    jetModel.setMissileCount(flightPhysics.missileAmmo);

    const railSide = flightPhysics.missileAmmo % 2 === 0 ? -3.4 : 3.4;
    const offset = new THREE.Vector3(railSide, -0.6, 1.2).applyQuaternion(flightPhysics.quaternion);
    const pos = flightPhysics.position.clone().add(offset);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(flightPhysics.quaternion).normalize();
    const vel = fwd.clone().multiplyScalar(Math.max(MISSILE_SPEED_START, flightPhysics.velocity.length() + 90));

    const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
    mesh.position.copy(pos);
    mesh.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
    this.scene.add(mesh);

    this.missiles.push({
      mesh,
      pos,
      vel,
      life: 9.0,
      owner: 'player',
      target: this.isLocked ? this.lockTarget : null,
      dmg: 100,
      turnRate: 3.4,
      smokeTimer: 0,
      decoysChecked: false,
    });

    this.sound.playMissileLaunch();
    this.particles.emit(pos.x, pos.y, pos.z, -fwd.x * 20, -fwd.y * 20, -fwd.z * 20, 0.8, 3.2, 12.0, PTYPE_SMOKE);
  }

  firePlayerFlares(flightPhysics) {
    if (this.flareCooldown > 0 || flightPhysics.flareAmmo <= 0) return false;
    this.flareCooldown = 0.55;
    flightPhysics.flareAmmo = Math.max(0, flightPhysics.flareAmmo - 2);

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(flightPhysics.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(flightPhysics.quaternion);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(flightPhysics.quaternion);

    for (const side of [-1, 1]) {
      const pos = flightPhysics.position.clone()
        .addScaledVector(right, side * 1.4)
        .addScaledVector(back, 5.2)
        .addScaledVector(up, -0.5);
      const vel = flightPhysics.velocity.clone()
        .multiplyScalar(0.55)
        .addScaledVector(right, side * (22 + Math.random() * 14))
        .addScaledVector(up, -14 - Math.random() * 10);

      const mesh = new THREE.Mesh(this.flareGeo, this.flareMat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.flares.push({ mesh, pos, vel, life: 3.6, owner: 'player', smokeTimer: 0 });
    }

    // Immediate chance to spoof nearby incoming enemy missiles toward the new flare!
    const newestFlare = this.flares[this.flares.length - 1];
    let deflected = false;
    for (const m of this.missiles) {
      if (m.owner === 'enemy' && m.target === 'player') {
        const d = m.pos.distanceTo(flightPhysics.position);
        if (d < 850) {
          m.target = newestFlare;
          m.isDecoyed = true;
          this.missilesDodged += 1;
          deflected = true;
        }
      }
    }

    this.sound.playFlarePop();
    return deflected;
  }

  fireEnemyCannon(enemy, playerPos, playerVel) {
    const pos = enemy.pos.clone();
    const dist = pos.distanceTo(playerPos);
    const tFlight = dist / (BULLET_SPEED * 0.72);
    const aimPoint = playerPos.clone().addScaledVector(playerVel, tFlight * 0.85);
    const dir = aimPoint.sub(pos).normalize();
    dir.x += (Math.random() - 0.5) * 0.045;
    dir.y += (Math.random() - 0.5) * 0.045;
    dir.z += (Math.random() - 0.5) * 0.045;
    dir.normalize();

    const vel = dir.multiplyScalar(BULLET_SPEED * 0.72);
    const mesh = new THREE.Mesh(this.bulletGeo, this.enemyBulletMat);
    mesh.position.copy(pos);
    mesh.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
    this.scene.add(mesh);

    this.bullets.push({ mesh, pos, vel, life: 2.4, owner: 'enemy', dmg: 6 });
  }

  fireEnemyMissile(enemy, playerPos) {
    const pos = enemy.pos.clone();
    const fwd = playerPos.clone().sub(pos).normalize();
    const vel = fwd.clone().multiplyScalar(Math.max(220, enemy.speed + 40));
    const mesh = new THREE.Mesh(this.missileGeo, this.enemyMissileMat);
    mesh.position.copy(pos);
    mesh.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
    this.scene.add(mesh);

    this.missiles.push({
      mesh,
      pos,
      vel,
      life: 7.5,
      owner: 'enemy',
      target: 'player',
      dmg: 34,
      turnRate: 1.95, // dodgeable with hard break turn or flares!
      smokeTimer: 0,
      isDecoyed: false,
    });

    this.particles.emit(pos.x, pos.y, pos.z, 0, 0, 0, 0.9, 3.0, 12.0, PTYPE_SMOKE);
  }

  emitEnemyFlare(enemy) {
    const pos = enemy.pos.clone();
    const vel = enemy.vel.clone().multiplyScalar(0.5);
    vel.x += (Math.random() - 0.5) * 35;
    vel.y -= 18;
    vel.z += (Math.random() - 0.5) * 35;
    const mesh = new THREE.Mesh(this.flareGeo, this.flareMat);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    const flare = { mesh, pos, vel, life: 3.0, owner: 'enemy', smokeTimer: 0 };
    this.flares.push(flare);

    for (const m of this.missiles) {
      if (m.owner === 'player' && m.target === enemy && m.pos.distanceTo(enemy.pos) < 550) {
        if (Math.random() < 0.45) {
          m.target = flare;
          m.isDecoyed = true;
        }
      }
    }
  }

  update(dt, flightPhysics, enemies, onPlayerHit, onEnemyKilled) {
    if (this.cannonCooldown > 0) this.cannonCooldown -= dt;
    if (this.missileCooldown > 0) this.missileCooldown -= dt;
    if (this.flareCooldown > 0) this.flareCooldown -= dt;
    if (this.hitMarkerTimer > 0) this.hitMarkerTimer -= dt;

    // 1. Update IR Seeker Lock-On
    const fwd = this._tmpFwd.set(0, 0, -1).applyQuaternion(flightPhysics.quaternion).normalize();
    let bestTarget = null;
    let bestScore = Infinity;

    for (const e of enemies) {
      if (!e.alive) continue;
      const toE = this._tmpA.subVectors(e.pos, flightPhysics.position);
      const dist = toE.length();
      if (dist > LOCK_RANGE || dist < 40) continue;
      const cosA = toE.divideScalar(dist).dot(fwd);
      if (cosA < LOCK_CONE_COS) continue;
      // Favor centered targets slightly over raw distance
      const score = (1.0 - cosA) * 4500 + dist;
      if (score < bestScore) {
        bestScore = score;
        bestTarget = e;
      }
    }

    if (bestTarget && bestTarget === this.lockTarget) {
      this.lockProgress = Math.min(1, this.lockProgress + dt / LOCK_DURATION);
      this.isLocked = this.lockProgress >= 1;
      this._lockBeepTimer -= dt;
      if (this._lockBeepTimer <= 0) {
        this._lockBeepTimer = this.isLocked ? 0.14 : 0.28;
        this.sound.playLockTone(this.isLocked);
      }
    } else {
      this.lockTarget = bestTarget;
      this.lockProgress = bestTarget ? dt / LOCK_DURATION : 0;
      this.isLocked = false;
      this._lockBeepTimer = 0.08;
    }

    // 2. Update Bullets
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);

      let remove = b.life <= 0;
      const terrH = getTerrainHeight(b.pos.x, b.pos.z);
      if (!remove && b.pos.y <= Math.max(0, terrH)) {
        if (terrH < 0) this.particles.emitSplash(b.pos);
        else this.particles.emitHitSparks(b.pos);
        remove = true;
      }

      if (!remove && b.owner === 'player') {
        for (const e of enemies) {
          if (!e.alive) continue;
          if (b.pos.distanceToSquared(e.pos) < 16 * 16) {
            e.hp -= b.dmg;
            this.shotsHit += 1;
            this.hitMarkerTimer = 0.18;
            this.particles.emitHitSparks(b.pos);
            this.sound.playHitTick();
            if (e.hp <= 0) {
              e.alive = false;
              this.particles.emitExplosion(e.pos, e.isAce ? 1.5 : 1.15);
              this.sound.playExplosion(e.pos.distanceTo(flightPhysics.position));
              onEnemyKilled(e);
            }
            remove = true;
            break;
          }
        }
      } else if (!remove && b.owner === 'enemy' && !flightPhysics.crashed) {
        if (b.pos.distanceToSquared(flightPhysics.position) < 9.5 * 9.5) {
          this.particles.emitHitSparks(b.pos);
          onPlayerHit(b.dmg, 'HOSTILE CANNON FIRE');
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(b.mesh);
        this.bullets.splice(i, 1);
      }
    }

    // 3. Update Flares
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      f.vel.y -= 9.2 * dt;
      f.vel.multiplyScalar(1.0 - Math.min(0.4, dt * 0.55));
      f.pos.addScaledVector(f.vel, dt);
      f.mesh.position.copy(f.pos);

      f.smokeTimer -= dt;
      if (f.smokeTimer <= 0) {
        f.smokeTimer = 0.035;
        this.particles.emit(f.pos.x, f.pos.y, f.pos.z, (Math.random() - 0.5) * 4, 2, (Math.random() - 0.5) * 4, 0.25, 2.2, 5.2, PTYPE_FLARE);
        this.particles.emit(f.pos.x, f.pos.y, f.pos.z, (Math.random() - 0.5) * 3, 4, (Math.random() - 0.5) * 3, 1.8, 1.8, 9.5, PTYPE_SMOKE);
      }

      if (f.life <= 0 || f.pos.y < 0) {
        this.scene.remove(f.mesh);
        this.flares.splice(i, 1);
      }
    }

    // 4. Update Homing Missiles (PN-style steering + GPU smoke plumes)
    this.incomingMissile = null;
    let closestIncomingDist = Infinity;

    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;

      let targetPos = null;
      if (m.target === 'player' && !flightPhysics.crashed) {
        targetPos = flightPhysics.position;
        const dPlayer = m.pos.distanceTo(targetPos);
        if (dPlayer < closestIncomingDist) {
          closestIncomingDist = dPlayer;
          this.incomingMissile = m;
        }
      } else if (m.target && m.target.pos && (m.target.alive !== false) && (m.target.life === undefined || m.target.life > 0)) {
        targetPos = m.target.pos;
      }

      // Smooth guidance turn toward target
      const speed = Math.min(MISSILE_SPEED_MAX, m.vel.length() + 185 * dt);
      const curDir = this._tmpA.copy(m.vel).normalize();
      if (targetPos) {
        const toT = this._tmpB.subVectors(targetPos, m.pos);
        const dist = toT.length();
        if (dist > 0.1) {
          toT.divideScalar(dist);
          const maxTurn = m.turnRate * dt;
          const dot = Math.max(-1, Math.min(1, curDir.dot(toT)));
          const angle = Math.acos(dot);
          if (angle > 0.001) {
            const blend = Math.min(1, maxTurn / angle);
            curDir.lerp(toT, blend).normalize();
          }
        }
      }
      m.vel.copy(curDir).multiplyScalar(speed);
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(m.pos.x + curDir.x * 10, m.pos.y + curDir.y * 10, m.pos.z + curDir.z * 10);

      // Rich GPU missile exhaust & curling smoke trail
      m.smokeTimer -= dt;
      if (m.smokeTimer <= 0) {
        m.smokeTimer = 0.018;
        this.particles.emit(
          m.pos.x - curDir.x * 1.8, m.pos.y - curDir.y * 1.8, m.pos.z - curDir.z * 1.8,
          (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4,
          0.14, 1.8, 0.4, PTYPE_AB_SPARK
        );
        this.particles.emit(
          m.pos.x - curDir.x * 2.2, m.pos.y - curDir.y * 2.2, m.pos.z - curDir.z * 2.2,
          (Math.random() - 0.5) * 3, 2.5, (Math.random() - 0.5) * 3,
          2.6, 2.4, 14.5, PTYPE_SMOKE
        );
      }

      let exploded = m.life <= 0;
      const terrH = getTerrainHeight(m.pos.x, m.pos.z);
      if (!exploded && m.pos.y <= Math.max(0, terrH)) {
        if (terrH < 0) this.particles.emitSplash(m.pos);
        else this.particles.emitExplosion(m.pos, 0.85);
        this.sound.playExplosion(m.pos.distanceTo(flightPhysics.position));
        exploded = true;
      }

      if (!exploded && m.owner === 'player') {
        for (const e of enemies) {
          if (!e.alive) continue;
          if (m.pos.distanceTo(e.pos) < 28) {
            e.hp -= m.dmg;
            this.shotsHit += 1;
            this.hitMarkerTimer = 0.25;
            this.particles.emitExplosion(e.pos, e.isAce ? 1.55 : 1.25);
            this.sound.playExplosion(e.pos.distanceTo(flightPhysics.position));
            if (e.hp <= 0) {
              e.alive = false;
              onEnemyKilled(e);
            }
            exploded = true;
            break;
          }
        }
      } else if (!exploded && m.owner === 'enemy' && !flightPhysics.crashed) {
        if (m.isDecoyed && m.target && m.target.pos && m.pos.distanceTo(m.target.pos) < 24) {
          this.particles.emitExplosion(m.pos, 0.7);
          this.sound.playExplosion(m.pos.distanceTo(flightPhysics.position));
          exploded = true;
        } else if (m.pos.distanceTo(flightPhysics.position) < 22) {
          this.particles.emitExplosion(m.pos, 1.0);
          this.sound.playExplosion(0);
          onPlayerHit(m.dmg, 'MISSILE IMPACT');
          exploded = true;
        }
      }

      if (exploded) {
        this.scene.remove(m.mesh);
        this.missiles.splice(i, 1);
      }
    }
  }

  dispose() {
    this.reset();
    this.bulletGeo.dispose();
    this.playerBulletMat.dispose();
    this.enemyBulletMat.dispose();
    this.missileGeo.dispose();
    this.missileMat.dispose();
    this.enemyMissileMat.dispose();
    this.flareGeo.dispose();
    this.flareMat.dispose();
  }
}
