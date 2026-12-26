import * as THREE from 'three';
import { FLIGHT, WORLD, getAirDensityRatio, getSpeedOfSound } from './constants.js';
import { getSurfaceInfo } from './worldLayout.js';

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const LOCAL_FORWARD = new THREE.Vector3(0, 0, -1);
const LOCAL_RIGHT = new THREE.Vector3(1, 0, 0);
const LOCAL_UP = new THREE.Vector3(0, 1, 0);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class FlightPhysics {
  constructor() {
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.angularVel = new THREE.Vector3(); // local (pitch, yaw, roll) rad/s

    // Reusable scratch objects (zero per-frame GC churn)
    this._qStep = new THREE.Quaternion();
    this._qInv = new THREE.Quaternion();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._prevVel = new THREE.Vector3();
    this._accel = new THREE.Vector3();
    this._vLocal = new THREE.Vector3();

    this.state = {};
    this.reset();
  }

  reset() {
    this.position.copy(WORLD.spawnPos);
    const headingRad = THREE.MathUtils.degToRad(WORLD.spawnHeadingDeg);
    this.quaternion.setFromEuler(new THREE.Euler(0, -headingRad, 0, 'YXZ'));

    this._fwd.copy(LOCAL_FORWARD).applyQuaternion(this.quaternion).normalize();
    this.velocity.copy(this._fwd).multiplyScalar(WORLD.spawnSpeed);
    this.angularVel.set(0, 0, 0);

    this.throttle = 0.68;
    this.health = FLIGHT.maxHealth;
    this.cannonAmmo = FLIGHT.cannonMaxAmmo;
    this.missileAmmo = FLIGHT.missileMaxAmmo;
    this.flareAmmo = FLIGHT.flareMaxAmmo;

    this.crashed = false;
    this.crashCause = '';
    this.flightTime = 0;
    this.distanceTraveled = 0;
    this.peakMach = 0;
    this.peakAlt = WORLD.spawnPos.y;
    this.gLoad = 1.0;

    this.updateTelemetry(0);
  }

  applyDamage(amount, cause = 'COMBAT DAMAGE') {
    if (this.crashed) return;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) {
      this.crashed = true;
      this.crashCause = cause;
    }
    this.updateTelemetry(this.state.afterburnerFactor || 0);
  }

  resupplyWave() {
    this.health = Math.min(FLIGHT.maxHealth, this.health + 28);
    this.cannonAmmo = Math.min(FLIGHT.cannonMaxAmmo, this.cannonAmmo + 220);
    this.missileAmmo = Math.min(FLIGHT.missileMaxAmmo, this.missileAmmo + 4);
    this.flareAmmo = Math.min(FLIGHT.flareMaxAmmo, this.flareAmmo + 6);
  }

  step(dt, input, checkObstacleCollision) {
    if (this.crashed) return;

    this.flightTime += dt;
    this._prevVel.copy(this.velocity);

    // Throttle control (keyboard rate control or direct mobile slider)
    if (Number.isFinite(input.throttleTarget)) {
      this.throttle = THREE.MathUtils.lerp(
        this.throttle,
        clamp(input.throttleTarget, FLIGHT.minThrottle, FLIGHT.maxThrottle),
        clamp(dt * 3.5, 0, 1)
      );
    } else {
      this.throttle = clamp(
        this.throttle + input.throttleDelta * FLIGHT.throttleRate * dt,
        FLIGHT.minThrottle,
        FLIGHT.maxThrottle
      );
    }

    const abRange = 1.0 - FLIGHT.afterburnerThreshold;
    const afterburnerFactor = clamp((this.throttle - FLIGHT.afterburnerThreshold) / abRange, 0, 1);

    // Local basis vectors
    this._fwd.copy(LOCAL_FORWARD).applyQuaternion(this.quaternion).normalize();
    this._right.copy(LOCAL_RIGHT).applyQuaternion(this.quaternion).normalize();
    this._up.copy(LOCAL_UP).applyQuaternion(this.quaternion).normalize();

    const speed = this.velocity.length();
    const alt = Math.max(0, this.position.y);
    const airDensity = getAirDensityRatio(alt);
    const sos = getSpeedOfSound(alt);
    const mach = speed / sos;

    // Effective stall speed increases slightly under load factor (accelerated stall)
    const loadForStall = Math.max(1.0, Math.abs(this.gLoad));
    const stallSpeed = FLIGHT.stallSpeedBase * Math.sqrt(Math.min(loadForStall, 2.8)) / Math.sqrt(Math.max(0.45, airDensity));
    const stallFactor = clamp((stallSpeed - speed) / 22.0, 0, 1); // 0 = flying cleanly, 1 = deep stall
    const isStallWarning = speed < stallSpeed + FLIGHT.stallWarnMargin;
    const isStalling = stallFactor > 0.15;

    // Control authority scales with airspeed (dynamic pressure) and compresses gently past Mach 1
    const qAuthority = clamp(speed / 120.0, 0.22, 1.0);
    const machCompress = mach > 0.9 ? clamp(1.0 - (mach - 0.9) * 0.22, 0.78, 1.0) : 1.0;
    const authority = qAuthority * machCompress * (1.0 - stallFactor * 0.55);

    const targetPitchRate = input.pitch * FLIGHT.pitchRateMax * authority;
    const targetRollRate = input.roll * FLIGHT.rollRateMax * authority;
    const targetYawRate = input.yaw * FLIGHT.yawRateMax * authority;

    // Smooth responsive angular rate damping
    const rotResp = 1.0 - Math.exp(-8.5 * dt);
    this.angularVel.x += (targetPitchRate - this.angularVel.x) * rotResp;
    this.angularVel.z += (targetRollRate - this.angularVel.z) * rotResp;
    this.angularVel.y += (targetYawRate - this.angularVel.y) * rotResp;

    // Subtle stall wing drop + nose pitch-down torque so pilot recovers airspeed naturally
    let stallNoseDropWorld = 0;
    if (isStalling) {
      stallNoseDropWorld = stallFactor * 0.92;
      this.angularVel.z += Math.sin(this.flightTime * 5.7) * stallFactor * 1.15 * dt;
    }

    // Apply local rotation delta using quaternion (zero gimbal lock)
    this._euler.set(
      this.angularVel.x * dt,
      this.angularVel.y * dt,
      this.angularVel.z * dt,
      'YXZ'
    );
    this._qStep.setFromEuler(this._euler);
    this.quaternion.multiply(this._qStep).normalize();

    // Coordinated bank-to-turn world-Y yaw coupling so banking gracefully carves turns
    const bankAngle = Math.atan2(this._right.y, this._up.y);
    const uprightFactor = clamp(this._up.y, -0.35, 1.0);
    const turnYawRate = Math.sin(bankAngle) * FLIGHT.turnCoupling * qAuthority * Math.max(0.25, uprightFactor) * (1.0 - stallFactor * 0.75);
    if (Math.abs(turnYawRate) > 1e-4) {
      this._qStep.setFromAxisAngle(WORLD_UP, turnYawRate * dt);
      this.quaternion.premultiply(this._qStep).normalize();
    }

    // In deep stall, nose gently drops toward earth (-Y) regardless of roll
    if (stallNoseDropWorld > 0 && this._fwd.y > -0.78) {
      const noseDownAxis = this._right.clone();
      if (this._up.y < 0) noseDownAxis.negate();
      this._qStep.setFromAxisAngle(noseDownAxis, -stallNoseDropWorld * dt);
      this.quaternion.premultiply(this._qStep).normalize();
    }

    // Softly guide back inward if pilot exceeds outer patrol zone boundary
    const horizDist = Math.hypot(this.position.x, this.position.z);
    const outOfBounds = horizDist > WORLD.softBoundary;
    if (outOfBounds) {
      const toCenterAngle = Math.atan2(-this.position.x, this.position.z);
      const currHeading = Math.atan2(this._fwd.x, -this._fwd.z);
      let diff = toCenterAngle - currHeading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this._qStep.setFromAxisAngle(WORLD_UP, clamp(-diff, -1, 1) * 0.45 * dt);
      this.quaternion.premultiply(this._qStep).normalize();
    }

    // Recompute basis after orientation update
    this._fwd.copy(LOCAL_FORWARD).applyQuaternion(this.quaternion).normalize();
    this._right.copy(LOCAL_RIGHT).applyQuaternion(this.quaternion).normalize();
    this._up.copy(LOCAL_UP).applyQuaternion(this.quaternion).normalize();

    // Thrust curve (idle -> mil dry -> afterburner) scaled softly by altitude air density
    let thrustAccel;
    if (this.throttle <= FLIGHT.afterburnerThreshold) {
      const t = this.throttle / FLIGHT.afterburnerThreshold;
      thrustAccel = THREE.MathUtils.lerp(FLIGHT.idleThrustAccel, FLIGHT.milThrustAccel, t);
    } else {
      thrustAccel = THREE.MathUtils.lerp(FLIGHT.milThrustAccel, FLIGHT.abThrustAccel, afterburnerFactor);
    }
    const altitudeThrustMult = THREE.MathUtils.lerp(0.62, 1.0, airDensity);
    const thrustVec = this._fwd.clone().multiplyScalar(thrustAccel * altitudeThrustMult);

    // Aerodynamic drag calibrated so dry thrust settles around Mach 0.98 and AB reaches Mach 1.38+
    const effectiveMaxSpeed = THREE.MathUtils.lerp(FLIGHT.maxSpeedMil, FLIGHT.maxSpeedAB, afterburnerFactor);
    const refThrust = THREE.MathUtils.lerp(FLIGHT.milThrustAccel, FLIGHT.abThrustAccel, afterburnerFactor);
    const kDrag = refThrust / (effectiveMaxSpeed * effectiveMaxSpeed);
    // Induced drag rises slightly when pulling hard G or stalling
    const inducedFactor = 1.0 + Math.abs(input.pitch) * 0.22 + stallFactor * 0.85;
    const dragAccel = speed * speed * kDrag * (0.45 + 0.55 * airDensity) * inducedFactor;
    const dragVec = speed > 0.01 ? this.velocity.clone().normalize().multiplyScalar(-dragAccel) : new THREE.Vector3();

    // Gravity + Lift (lift keeps level flight effortless above stall, fades below stall!)
    const gravityVec = new THREE.Vector3(0, -FLIGHT.gravity, 0);
    const liftAbility = clamp((speed - (stallSpeed * 0.62)) / (stallSpeed * 0.45), 0.0, 1.0);
    // Cancel gravity component along world-up scaled by wing lift efficiency and upright orientation
    const wingLiftStrength = FLIGHT.gravity * liftAbility * clamp(Math.abs(this._up.y) * 1.15 + 0.15, 0.15, 1.0);
    const liftVec = this._up.clone().multiplyScalar(wingLiftStrength * Math.sign(this._up.y || 1));

    // Integrate linear velocity
    this.velocity.addScaledVector(thrustVec, dt);
    this.velocity.addScaledVector(dragVec, dt);
    this.velocity.addScaledVector(gravityVec, dt);
    this.velocity.addScaledVector(liftVec, dt);

    // Align velocity vector toward nose (weathervane / lateral wing grip)
    // Weakens during stall so you visibly sink & mush through the air!
    const newSpeed = this.velocity.length();
    if (newSpeed > 1.0) {
      const targetVel = this._fwd.clone().multiplyScalar(newSpeed);
      const grip = THREE.MathUtils.lerp(0.65, 5.2, liftAbility);
      const alignAlpha = 1.0 - Math.exp(-grip * dt);
      this.velocity.lerp(targetVel, alignAlpha);
      // Clamp tiny reverse velocities / preserve energetic airspeed
      const minSpd = 12.0;
      const spdAfter = this.velocity.length();
      if (spdAfter < minSpd) {
        this.velocity.copy(this._fwd).multiplyScalar(minSpd);
      } else if (spdAfter > FLIGHT.maxSpeedAB * 1.08) {
        this.velocity.multiplyScalar((FLIGHT.maxSpeedAB * 1.08) / spdAfter);
      }
    }

    // Soft altitude ceiling
    if (this.position.y > WORLD.ceiling && this.velocity.y > 0) {
      this.velocity.y *= Math.max(0, 1.0 - 2.5 * dt);
      this.position.y = Math.min(this.position.y, WORLD.ceiling + 40);
    }

    // Integrate position
    const stepLen = this.velocity.length() * dt;
    this.position.addScaledVector(this.velocity, dt);
    this.distanceTraveled += stepLen;

    // G-load estimation along jet local +Y axis (gravity felt + normal acceleration)
    this._accel.subVectors(this.velocity, this._prevVel).divideScalar(Math.max(dt, 1e-4));
    const feltAccel = this._accel.sub(gravityVec); // apparent acceleration (minus gravity)
    const rawG = feltAccel.dot(this._up) / FLIGHT.gravity;
    this.gLoad += (clamp(rawG, -4.5, 9.5) - this.gLoad) * (1.0 - Math.exp(-10 * dt));

    // Collision checks (land, sea, reference obstacles)
    const surf = getSurfaceInfo(this.position.x, this.position.z);
    if (this.position.y < surf.height + FLIGHT.minGroundClearance) {
      this.position.y = surf.height + FLIGHT.minGroundClearance;
      this.crashed = true;
      this.crashCause = surf.isWater ? 'OCEAN IMPACT' : 'TERRAIN IMPACT';
      this.health = 0;
    } else if (checkObstacleCollision && checkObstacleCollision(this.position, 3.4)) {
      this.crashed = true;
      this.crashCause = 'STRUCTURAL COLLISION';
      this.health = 0;
    }

    this.updateTelemetry(afterburnerFactor, surf, stallSpeed, stallFactor, isStallWarning, isStalling, outOfBounds);
  }

  updateTelemetry(afterburnerFactor, surfOverride, stallSpeedOverride, stallFactorOverride, warnOverride, stallOverride, outOfBounds = false) {
    this._fwd.copy(LOCAL_FORWARD).applyQuaternion(this.quaternion).normalize();
    this._right.copy(LOCAL_RIGHT).applyQuaternion(this.quaternion).normalize();
    this._up.copy(LOCAL_UP).applyQuaternion(this.quaternion).normalize();

    const speed = this.velocity.length();
    const alt = Math.max(0, this.position.y);
    const surf = surfOverride || getSurfaceInfo(this.position.x, this.position.z);
    const agl = Math.max(0, this.position.y - surf.height);
    const sos = getSpeedOfSound(alt);
    const mach = speed / sos;
    const stallSpeed = stallSpeedOverride ?? FLIGHT.stallSpeedBase;
    const stallFactor = stallFactorOverride ?? clamp((stallSpeed - speed) / 22.0, 0, 1);

    // Heading: 0 = North (-Z), 90 = East (+X), 180 = South (+Z), 270 = West (-X)
    const headingDeg = ((Math.atan2(this._fwd.x, -this._fwd.z) * 180) / Math.PI + 360) % 360;
    const pitchRad = Math.asin(clamp(this._fwd.y, -1, 1));
    // Roll: bank LEFT = +rollRad (right wing up r.y > 0), bank RIGHT = -rollRad
    const rollRad = Math.atan2(this._right.y, this._up.y);

    // Local velocity direction for Flight Path Marker (FPM) & AoA
    this._qInv.copy(this.quaternion).invert();
    this._vLocal.copy(this.velocity).normalize().applyQuaternion(this._qInv);
    const aoaDeg = THREE.MathUtils.radToDeg(Math.atan2(-this._vLocal.y, Math.max(0.01, -this._vLocal.z)));

    this.peakMach = Math.max(this.peakMach, mach);
    this.peakAlt = Math.max(this.peakAlt, alt);

    this.state = {
      speedMs: speed,
      speedKts: speed * 1.94384,
      mach,
      altitudeM: alt,
      aglM: agl,
      verticalSpeedMs: this.velocity.y,
      headingDeg,
      pitchRad,
      pitchDeg: THREE.MathUtils.radToDeg(pitchRad),
      rollRad,
      rollDeg: THREE.MathUtils.radToDeg(rollRad),
      aoaDeg,
      gLoad: this.gLoad,
      throttle: this.throttle,
      afterburnerFactor,
      isAfterburner: afterburnerFactor > 0.05,
      stallSpeed,
      stallFactor,
      isStallWarning: warnOverride ?? speed < stallSpeed + FLIGHT.stallWarnMargin,
      isStalling: stallOverride ?? stallFactor > 0.15,
      isLowAltitude: agl < 75 && this.velocity.y < -8,
      isOverWater: surf.isWater,
      zoneLabel: surf.zoneLabel,
      outOfBounds,
      health: this.health,
      cannonAmmo: this.cannonAmmo,
      missileAmmo: this.missileAmmo,
      flareAmmo: this.flareAmmo,
      flightTime: this.flightTime,
      distanceKm: this.distanceTraveled / 1000,
      peakMach: this.peakMach,
      peakAlt: this.peakAlt,
      localVelDir: this._vLocal.clone(),
      crashed: this.crashed,
      crashCause: this.crashCause,
    };
  }
}
