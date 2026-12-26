import * as THREE from 'three';
import { getGroundHeight } from './worldLayout.js';

export class CameraController {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase'; // 'chase' | 'cockpit'

    this._chasePos = new THREE.Vector3();
    this._chaseLook = new THREE.Vector3();
    this._chaseUp = new THREE.Vector3(0, 1, 0);
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._desiredUp = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._cockpitPos = new THREE.Vector3();
    this._cockpitQuat = new THREE.Quaternion();
    this._headOffset = new THREE.Vector3();

    this._initialized = false;
    this._orbitAngle = 0.55;
    this._shakeImpulse = 0;
  }

  addShake(amount) {
    this._shakeImpulse = Math.min(2.2, this._shakeImpulse + amount);
  }

  toggleMode() {
    this.mode = this.mode === 'chase' ? 'cockpit' : 'chase';
    this._initialized = false;
    return this.mode;
  }

  reset(jetPos, jetQuat) {
    this._initialized = false;
    this._headOffset.set(0, 0, 0);
    this.updateChase(0.016, jetPos, jetQuat, { afterburnerFactor: 0, stallFactor: 0, speedMs: 195 }, 0, true);
  }

  updateStartOrbit(dt, jetPos, jetQuat, timeSec) {
    this._orbitAngle += dt * 0.14;
    this._fwd.set(0, 0, -1).applyQuaternion(jetQuat).normalize();
    const radius = 26;
    const height = 6.2 + Math.sin(timeSec * 0.4) * 1.4;
    const camX = jetPos.x + Math.sin(this._orbitAngle) * radius;
    const camZ = jetPos.z + Math.cos(this._orbitAngle) * radius * 0.85 + 4;
    this.camera.position.set(camX, jetPos.y + height, camZ);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(jetPos.x, jetPos.y + 0.5, jetPos.z - 2);
    this.camera.fov += (54 - this.camera.fov) * (1 - Math.exp(-5 * dt));
    this.camera.updateProjectionMatrix();
  }

  update(dt, jetPos, jetQuat, cockpitAnchor, flightState, input, timeSec) {
    if (this.mode === 'cockpit') {
      this.updateCockpit(dt, cockpitAnchor, jetQuat, flightState, input, timeSec);
    } else {
      this.updateChase(dt, jetPos, jetQuat, flightState, timeSec, false);
    }
  }

  updateChase(dt, jetPos, jetQuat, flightState, timeSec, instant) {
    this._fwd.set(0, 0, -1).applyQuaternion(jetQuat).normalize();
    this._right.set(1, 0, 0).applyQuaternion(jetQuat).normalize();
    this._up.set(0, 1, 0).applyQuaternion(jetQuat).normalize();

    // Dynamic FOV widens smoothly with airspeed & afterburner kick
    const speedRatio = Math.min(1, Math.max(0, (flightState.speedMs - 100) / 360));
    const targetFov = 58 + speedRatio * 12 + flightState.afterburnerFactor * 5.5;
    if (instant) {
      this.camera.fov = targetFov;
    } else {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-5.0 * dt));
    }
    this.camera.updateProjectionMatrix();

    // Behind & slightly above the jet; pulls back subtly in afterburner for visceral thrust feel
    const backDist = 17.5 + flightState.afterburnerFactor * 2.8;
    const upDist = 4.6;
    this._desiredPos
      .copy(jetPos)
      .addScaledVector(this._fwd, -backDist)
      .addScaledVector(this._up, upDist);

    // Look ahead of the jet nose so horizon & incoming terrain read clearly
    this._desiredLook.copy(jetPos).addScaledVector(this._fwd, 46).addScaledVector(this._up, 1.4);

    // Gentle roll-follow (blend 62% of jet up with world up so highlights roll dramatically across wings)
    this._desiredUp.set(0, 1, 0).lerp(this._up, 0.62).normalize();

    if (!this._initialized || instant) {
      this._chasePos.copy(this._desiredPos);
      this._chaseLook.copy(this._desiredLook);
      this._chaseUp.copy(this._desiredUp);
      this._initialized = true;
    } else {
      const posK = 1 - Math.exp(-9.5 * dt);
      const lookK = 1 - Math.exp(-13.0 * dt);
      const upK = 1 - Math.exp(-6.0 * dt);
      this._chasePos.lerp(this._desiredPos, posK);
      this._chaseLook.lerp(this._desiredLook, lookK);
      this._chaseUp.lerp(this._desiredUp, upK).normalize();
    }

    // Prevent camera from clipping under ground/sea
    const minCamY = getGroundHeight(this._chasePos.x, this._chasePos.z) + 3.0;
    if (this._chasePos.y < minCamY) {
      this._chasePos.y = minCamY;
    }

    // Subtle procedural shake from afterburner roar, stall buffet & combat hits/explosions
    this._shakeImpulse = Math.max(0, this._shakeImpulse - dt * 3.8);
    const abShake = flightState.afterburnerFactor * 0.14;
    const stallShake = flightState.stallFactor * 0.34;
    const shakeAmp = abShake + stallShake + this._shakeImpulse * 0.85;

    this.camera.position.copy(this._chasePos);
    if (shakeAmp > 0.002) {
      this.camera.position.x += Math.sin(timeSec * 53.7) * shakeAmp;
      this.camera.position.y += Math.cos(timeSec * 61.3) * shakeAmp;
    }
    this.camera.up.copy(this._chaseUp);
    this.camera.lookAt(this._chaseLook);
  }

  updateCockpit(dt, cockpitAnchor, jetQuat, flightState, input, timeSec) {
    cockpitAnchor.getWorldPosition(this._cockpitPos);
    cockpitAnchor.getWorldQuaternion(this._cockpitQuat);

    // Subtle pilot G-load & control inertia inside cockpit
    const targetHeadX = -input.roll * 0.055;
    const targetHeadY = Math.max(-0.07, Math.min(0.05, -(flightState.gLoad - 1) * 0.012));
    const headK = 1 - Math.exp(-10 * dt);
    this._headOffset.x += (targetHeadX - this._headOffset.x) * headK;
    this._headOffset.y += (targetHeadY - this._headOffset.y) * headK;

    this.camera.position.copy(this._cockpitPos);
    const localShift = this._headOffset.clone().applyQuaternion(this._cockpitQuat);
    this.camera.position.add(localShift);

    const shakeAmp = flightState.afterburnerFactor * 0.014 + flightState.stallFactor * 0.05;
    if (shakeAmp > 0.001) {
      this.camera.position.x += Math.sin(timeSec * 58.1) * shakeAmp;
      this.camera.position.y += Math.cos(timeSec * 67.4) * shakeAmp;
    }

    this.camera.quaternion.copy(this._cockpitQuat);

    const targetFov = 66 + flightState.afterburnerFactor * 4.5;
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
    this.camera.updateProjectionMatrix();
  }
}
