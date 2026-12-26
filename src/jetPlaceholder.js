import * as THREE from 'three';

/**
 * Clean Phase 1 fighter jet airframe (original twin-tail delta-canard stealth design).
 * Local axes: Forward = -Z, Right = +X, Up = +Y.
 * Animated control surfaces respond accurately to pilot pitch/roll/yaw inputs.
 * Phase 3 replaces/upgrades this with full procedural PBR textures (panel lines, rivets,
 * scratches, heat-stained nozzles, reflections) and GPU afterburner/shock-diamond plumes.
 */
export function createJetModel() {
  const root = new THREE.Group();

  // Materials
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x5c6876,
    metalness: 0.58,
    roughness: 0.34,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x2a313a,
    metalness: 0.72,
    roughness: 0.28,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xe6842c,
    metalness: 0.25,
    roughness: 0.42,
  });

  const nozzleMat = new THREE.MeshStandardMaterial({
    color: 0x3b3532,
    metalness: 0.88,
    roughness: 0.26,
  });

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x8ad2f0,
    metalness: 0.12,
    roughness: 0.06,
    transmission: 0.0,
    transparent: true,
    opacity: 0.42,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x1a2029,
    metalness: 0.65,
    roughness: 0.4,
  });

  // Main fuselage spine
  const fuselageGeo = new THREE.BoxGeometry(2.15, 0.92, 10.6);
  const fuselage = new THREE.Mesh(fuselageGeo, bodyMat);
  fuselage.position.set(0, 0.05, 0.4);
  root.add(fuselage);

  // Chined side shoulders
  const chineGeo = new THREE.BoxGeometry(3.15, 0.42, 7.6);
  const chine = new THREE.Mesh(chineGeo, bodyMat);
  chine.position.set(0, -0.05, 0.9);
  root.add(chine);

  // Tapered nose cone pointing along -Z
  const noseGeo = new THREE.ConeGeometry(0.96, 5.2, 6);
  noseGeo.rotateX(-Math.PI / 2);
  noseGeo.scale(1.08, 0.56, 1.0);
  const nose = new THREE.Mesh(noseGeo, trimMat);
  nose.position.set(0, -0.04, -7.2);
  root.add(nose);

  // Dorsal spine behind canopy
  const spineGeo = new THREE.BoxGeometry(0.92, 0.48, 6.2);
  const spine = new THREE.Mesh(spineGeo, bodyMat);
  spine.position.set(0, 0.58, 1.6);
  root.add(spine);

  // High-visibility squadron stripe along dorsal spine
  const stripeGeo = new THREE.BoxGeometry(0.96, 0.08, 4.2);
  const stripe = new THREE.Mesh(stripeGeo, accentMat);
  stripe.position.set(0, 0.82, 2.0);
  root.add(stripe);

  // Side engine intakes
  const intakeGeo = new THREE.BoxGeometry(0.92, 0.72, 4.9);
  const intakeL = new THREE.Mesh(intakeGeo, trimMat);
  intakeL.position.set(-1.38, -0.14, -0.6);
  const intakeR = intakeL.clone();
  intakeR.position.x = 1.38;
  root.add(intakeL, intakeR);

  // Main swept delta wings
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, -2.5); // root leading edge
  wingShape.lineTo(5.6, 2.2); // wingtip leading edge
  wingShape.lineTo(5.6, 3.6); // wingtip trailing edge
  wingShape.lineTo(0, 3.2); // root trailing edge
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  wingGeo.rotateX(Math.PI / 2);

  const rightWing = new THREE.Mesh(wingGeo, bodyMat);
  rightWing.position.set(1.05, 0.02, 0.8);
  root.add(rightWing);

  const leftWing = rightWing.clone();
  leftWing.scale.x = -1;
  leftWing.position.x = -1.05;
  root.add(leftWing);

  // Orange wingtip trim markers
  const tipGeo = new THREE.BoxGeometry(0.18, 0.22, 1.55);
  const tipL = new THREE.Mesh(tipGeo, accentMat);
  tipL.position.set(-6.68, -0.02, 3.7);
  const tipR = tipL.clone();
  tipR.position.x = 6.68;
  root.add(tipL, tipR);

  // Navigation strobes (Red port / Green starboard)
  const navRed = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xff3b3b })
  );
  navRed.position.set(-6.75, 0.04, 3.2);
  const navGreen = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0x35ff7a })
  );
  navGreen.position.set(6.75, 0.04, 3.2);
  root.add(navRed, navGreen);

  // Control surface pivots
  // 1. Ailerons (trailing edges of outer wings)
  const aileronGeo = new THREE.BoxGeometry(2.2, 0.1, 0.68);
  const leftAileronPivot = new THREE.Group();
  leftAileronPivot.position.set(-4.35, -0.04, 4.15);
  const leftAileron = new THREE.Mesh(aileronGeo, trimMat);
  leftAileron.position.set(0, 0, 0.34);
  leftAileronPivot.add(leftAileron);
  root.add(leftAileronPivot);

  const rightAileronPivot = new THREE.Group();
  rightAileronPivot.position.set(4.35, -0.04, 4.15);
  const rightAileron = new THREE.Mesh(aileronGeo, trimMat);
  rightAileron.position.set(0, 0, 0.34);
  rightAileronPivot.add(rightAileron);
  root.add(rightAileronPivot);

  // 2. Foreplane canards
  const canardGeo = new THREE.BoxGeometry(1.75, 0.09, 0.92);
  const leftCanardPivot = new THREE.Group();
  leftCanardPivot.position.set(-1.35, 0.08, -3.55);
  const leftCanard = new THREE.Mesh(canardGeo, bodyMat);
  leftCanard.position.set(-0.75, 0, 0.15);
  leftCanard.rotation.y = 0.25;
  leftCanardPivot.add(leftCanard);
  root.add(leftCanardPivot);

  const rightCanardPivot = new THREE.Group();
  rightCanardPivot.position.set(1.35, 0.08, -3.55);
  const rightCanard = new THREE.Mesh(canardGeo, bodyMat);
  rightCanard.position.set(0.75, 0, 0.15);
  rightCanard.rotation.y = -0.25;
  rightCanardPivot.add(rightCanard);
  root.add(rightCanardPivot);

  // 3. Horizontal stabilizers (elevators)
  const hStabGeo = new THREE.BoxGeometry(2.15, 0.1, 1.35);
  const leftElevPivot = new THREE.Group();
  leftElevPivot.position.set(-1.65, -0.05, 5.25);
  const leftElev = new THREE.Mesh(hStabGeo, trimMat);
  leftElev.position.set(-0.95, 0, 0.3);
  leftElev.rotation.y = 0.22;
  leftElevPivot.add(leftElev);
  root.add(leftElevPivot);

  const rightElevPivot = new THREE.Group();
  rightElevPivot.position.set(1.65, -0.05, 5.25);
  const rightElev = new THREE.Mesh(hStabGeo, trimMat);
  rightElev.position.set(0.95, 0, 0.3);
  rightElev.rotation.y = -0.22;
  rightElevPivot.add(rightElev);
  root.add(rightElevPivot);

  // 4. Twin canted vertical tails with moving rudders
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.5, 0);
  finShape.lineTo(2.45, 2.25);
  finShape.lineTo(1.35, 2.25);
  finShape.closePath();

  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.12,
    bevelEnabled: false,
  });
  finGeo.rotateY(Math.PI / 2);

  const leftFinGroup = new THREE.Group();
  leftFinGroup.position.set(-1.25, 0.45, 4.95);
  leftFinGroup.rotation.z = 0.32;
  const leftFin = new THREE.Mesh(finGeo, bodyMat);
  leftFin.position.set(-0.06, 0, 0);
  const leftRudderPivot = new THREE.Group();
  leftRudderPivot.position.set(0, 0.85, 1.35);
  const leftRudder = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.55, 0.58), accentMat);
  leftRudder.position.set(0, 0.2, 0.28);
  leftRudderPivot.add(leftRudder);
  leftFinGroup.add(leftFin, leftRudderPivot);
  root.add(leftFinGroup);

  const rightFinGroup = new THREE.Group();
  rightFinGroup.position.set(1.25, 0.45, 4.95);
  rightFinGroup.rotation.z = -0.32;
  const rightFin = new THREE.Mesh(finGeo, bodyMat);
  rightFin.position.set(-0.06, 0, 0);
  const rightRudderPivot = new THREE.Group();
  rightRudderPivot.position.set(0, 0.85, 1.35);
  const rightRudder = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.55, 0.58), accentMat);
  rightRudder.position.set(0, 0.2, 0.28);
  rightRudderPivot.add(rightRudder);
  rightFinGroup.add(rightFin, rightRudderPivot);
  root.add(rightFinGroup);

  // Glass canopy bubble & cockpit frame (visible from cockpit camera!)
  const canopyGroup = new THREE.Group();
  const canopyGeo = new THREE.SphereGeometry(0.86, 20, 14);
  canopyGeo.scale(0.88, 0.72, 2.75);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.76, -2.55);
  canopyGroup.add(canopy);

  // Canopy bow rail for authentic cockpit silhouette
  const archGeo = new THREE.TorusGeometry(0.75, 0.045, 6, 18, Math.PI);
  const frontBow = new THREE.Mesh(archGeo, frameMat);
  frontBow.position.set(0, 0.52, -3.45);
  const midBow = new THREE.Mesh(archGeo, frameMat);
  midBow.position.set(0, 0.68, -2.1);
  canopyGroup.add(frontBow, midBow);
  root.add(canopyGroup);

  // Simple cockpit dashboard glare shield seen in cockpit view
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.24, 0.6), frameMat);
  dash.position.set(0, 0.54, -3.95);
  root.add(dash);

  // Twin engine nozzles at tail (+Z)
  const nozzleGeo = new THREE.CylinderGeometry(0.46, 0.56, 1.15, 14, 1, true);
  nozzleGeo.rotateX(Math.PI / 2);

  const nozzleL = new THREE.Mesh(nozzleGeo, nozzleMat);
  nozzleL.position.set(-0.62, -0.02, 5.95);
  const nozzleR = nozzleL.clone();
  nozzleR.position.x = 0.62;
  root.add(nozzleL, nozzleR);

  // Simple placeholder exhaust glow cones (Phase 3 replaces with GPU particle afterburner + shock diamonds)
  const plumeMat = new THREE.MeshBasicMaterial({
    color: 0xffaa44,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const plumeCoreMat = new THREE.MeshBasicMaterial({
    color: 0xdff4ff,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const plumeGeo = new THREE.ConeGeometry(0.42, 4.2, 12);
  plumeGeo.rotateX(Math.PI / 2);
  plumeGeo.translate(0, 0, 2.1);

  const plumeCoreGeo = new THREE.ConeGeometry(0.24, 2.4, 10);
  plumeCoreGeo.rotateX(Math.PI / 2);
  plumeCoreGeo.translate(0, 0, 1.2);

  const plumeL = new THREE.Group();
  plumeL.position.set(-0.62, -0.02, 6.42);
  plumeL.add(new THREE.Mesh(plumeGeo, plumeMat), new THREE.Mesh(plumeCoreGeo, plumeCoreMat));

  const plumeR = new THREE.Group();
  plumeR.position.set(0.62, -0.02, 6.42);
  plumeR.add(new THREE.Mesh(plumeGeo, plumeMat), new THREE.Mesh(plumeCoreGeo, plumeCoreMat));
  root.add(plumeL, plumeR);

  // Cockpit anchor (inside canopy just above glare shield)
  const cockpitAnchor = new THREE.Object3D();
  cockpitAnchor.position.set(0, 0.96, -2.85);
  root.add(cockpitAnchor);

  // Smoothed visual control surface deflection state
  const surf = { pitch: 0, roll: 0, yaw: 0 };

  return {
    root,
    cockpitAnchor,
    canopyGroup,
    update(dt, input, flightState, timeSec) {
      const k = 1 - Math.exp(-12 * dt);
      surf.pitch += (input.pitch - surf.pitch) * k;
      surf.roll += (input.roll - surf.roll) * k;
      surf.yaw += (input.yaw - surf.yaw) * k;

      // Trailing edge UP = negative X rotation (nose up uses +pitch input)
      const elevDefl = -surf.pitch * 0.42;
      const aileronDiff = surf.roll * 0.36; // roll left (+1) -> left wing aileron UP (-), right DOWN (+)
      leftElevPivot.rotation.x = elevDefl - aileronDiff * 0.35;
      rightElevPivot.rotation.x = elevDefl + aileronDiff * 0.35;
      leftAileronPivot.rotation.x = -aileronDiff;
      rightAileronPivot.rotation.x = aileronDiff;

      // Front canards deflect leading edge UP (+X rotation) on nose-up command
      const canardDefl = surf.pitch * 0.32;
      leftCanardPivot.rotation.x = canardDefl;
      rightCanardPivot.rotation.x = canardDefl;

      // Yaw right (-1) -> rudder trailing edge right (+Y rotation)
      const rudderDefl = -surf.yaw * 0.45;
      leftRudderPivot.rotation.y = rudderDefl;
      rightRudderPivot.rotation.y = rudderDefl;

      // Scale placeholder afterburner plumes with throttle & AB pulse
      const ab = flightState.afterburnerFactor;
      const thr = flightState.throttle;
      const flicker = 0.92 + Math.sin(timeSec * 52.0) * 0.08;
      const len = (0.18 + thr * 0.65 + ab * 1.95) * flicker;
      const rad = 0.65 + thr * 0.25 + ab * 0.35;
      plumeL.scale.set(rad, rad, len);
      plumeR.scale.set(rad, rad, len);
      plumeMat.opacity = Math.min(0.95, 0.12 + thr * 0.38 + ab * 0.5);
      plumeCoreMat.opacity = Math.min(0.95, 0.05 + thr * 0.2 + ab * 0.72);
      plumeMat.color.setHex(ab > 0.2 ? 0xff7b29 : 0xffaa44);
    },
    setCockpitMode(isCockpit) {
      // Hide glass tint mesh slightly in cockpit view so view isn't hazy while keeping canopy frame
      canopy.visible = !isCockpit;
    },
    dispose() {
      root.traverse((child) => {
        if (child.isMesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      });
    },
  };
}
