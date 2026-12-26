import * as THREE from 'three';

/**
 * Distinct crimson/obsidian aggressor fighter jet model for enemy squadrons.
 * Local axes: Forward = -Z, Right = +X, Up = +Y.
 */
export function createEnemyJetModel(isAce = false) {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: isAce ? 0x1b1e24 : 0x2f343d,
    metalness: 0.65,
    roughness: 0.34,
    envMapIntensity: 1.25,
  });

  const redMat = new THREE.MeshStandardMaterial({
    color: isAce ? 0xd92626 : 0xb5372e,
    metalness: 0.35,
    roughness: 0.38,
    envMapIntensity: 1.1,
  });

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0xff6e40,
    metalness: 0.25,
    roughness: 0.08,
    clearcoat: 1.0,
    envMapIntensity: 1.9,
  });

  const glowMat = new THREE.MeshBasicMaterial({
    color: isAce ? 0xff3b1f : 0xff7722,
  });

  // Fuselage
  const fuse = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.85, 11.2), bodyMat);
  fuse.position.set(0, 0, 0.5);
  root.add(fuse);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.95, 5.2, 8).rotateX(-Math.PI / 2), redMat);
  nose.scale.set(1.05, 0.56, 1.0);
  nose.position.set(0, -0.02, -7.5);
  root.add(nose);

  // Aggressive forward-swept wings (unmistakable hostile silhouette!)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.0);
  wingShape.lineTo(6.1, -2.1);
  wingShape.lineTo(6.1, -0.6);
  wingShape.lineTo(0, 2.8);
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.06,
    bevelSegments: 1,
  });
  wingGeo.rotateX(Math.PI / 2);

  const wR = new THREE.Mesh(wingGeo, bodyMat);
  wR.position.set(0.95, 0.02, 0.2);
  const wL = wR.clone();
  wL.scale.x = -1;
  wL.position.x = -0.95;
  root.add(wR, wL);

  // Crimson wingtips & dorsal stripe
  const tipGeo = new THREE.BoxGeometry(0.35, 0.18, 1.6);
  const tipL = new THREE.Mesh(tipGeo, redMat);
  tipL.position.set(-6.95, 0, -1.1);
  const tipR = tipL.clone();
  tipR.position.x = 6.95;
  root.add(tipL, tipR);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.12, 5.5), redMat);
  stripe.position.set(0, 0.48, 2.1);
  root.add(stripe);

  // Twin vertical tails
  const finGeo = new THREE.BoxGeometry(0.14, 2.1, 1.65);
  const finL = new THREE.Mesh(finGeo, redMat);
  finL.position.set(-1.35, 1.15, 4.9);
  finL.rotation.z = 0.28;
  const finR = finL.clone();
  finR.position.x = 1.35;
  finR.rotation.z = -0.28;
  root.add(finL, finR);

  // Canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.82, 14, 10), canopyMat);
  canopy.scale.set(0.82, 0.65, 2.4);
  canopy.position.set(0, 0.68, -2.5);
  root.add(canopy);

  // Twin glowing crimson exhaust rings
  const exGeo = new THREE.ConeGeometry(0.38, 4.6, 10);
  exGeo.rotateX(Math.PI / 2);
  exGeo.translate(0, 0, 2.3);
  const exL = new THREE.Mesh(exGeo, glowMat);
  exL.position.set(-0.62, 0, 6.1);
  const exR = exL.clone();
  exR.position.x = 0.62;
  root.add(exL, exR);

  // Slight scale-up so enemies read clearly at dogfight range
  root.scale.setScalar(1.18);

  return {
    root,
    exhaustL: exL,
    exhaustR: exR,
    dispose() {
      root.traverse((child) => {
        if (child.isMesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
    },
  };
}
