import * as THREE from 'three';
import { SUN_DIRECTION, WORLD } from './constants.js';

const GROUND_VERT = /* glsl */ `
  out vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GROUND_FRAG = /* glsl */ `
  precision highp float;

  in vec3 vWorldPos;
  out vec4 fragColor;

  uniform vec3 uSunDir;
  uniform vec3 uCameraPos;
  uniform float uTime;

  float gridLine(vec2 coord, float spacing, float thickness) {
    vec2 g = abs(fract(coord / spacing - 0.5) - 0.5) / max(fwidth(coord / spacing), vec2(1e-4));
    float line = min(g.x, g.y);
    return 1.0 - min(line / thickness, 1.0);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float dist = length(vWorldPos - uCameraPos);

    // Match coastline formula from src/worldLayout.js
    float coastZ = -880.0 + sin(p.x * 0.00075) * 260.0;
    float eastCoastX = 2050.0 + sin(p.y * 0.0011) * 180.0;
    float isWater = (p.y < coastZ || p.x > eastCoastX) ? 1.0 : 0.0;
    float shoreDist = min(abs(p.y - coastZ), abs(p.x - eastCoastX));
    float shoreLine = smoothstep(32.0, 0.0, shoreDist);

    // Land zone colors (phase 1 spatial map before real canyon/forest/city geometry)
    vec3 canyonBase = vec3(0.42, 0.25, 0.16);
    vec3 forestBase = vec3(0.16, 0.27, 0.16);
    vec3 cityBase = vec3(0.24, 0.28, 0.32);

    float forestMask = smoothstep(1300.0, 750.0, p.y) * smoothstep(-3200.0, -2400.0, p.x) * (1.0 - smoothstep(120.0, 520.0, p.x));
    float cityMask = smoothstep(200.0, 520.0, p.x) * smoothstep(2200.0, 1850.0, p.x) * smoothstep(-1050.0, -680.0, p.y) * smoothstep(900.0, 480.0, p.y);

    vec3 landCol = mix(canyonBase, forestBase, forestMask);
    landCol = mix(landCol, cityBase, cityMask);

    // Subtle multi-scale tactical terrain grid for speed & altitude cueing
    float fineGrid = gridLine(p, 100.0, 1.05) * (1.0 - smoothstep(2200.0, 6200.0, dist));
    float coarseGrid = gridLine(p, 500.0, 1.35) * (1.0 - smoothstep(6500.0, 15000.0, dist));
    float macroGrid = gridLine(p, 2000.0, 1.6);

    landCol += vec3(0.16, 0.11, 0.07) * fineGrid * 0.45;
    landCol += vec3(0.32, 0.21, 0.12) * coarseGrid * 0.55;
    landCol += vec3(0.48, 0.34, 0.22) * macroGrid * 0.42;

    // Simple ocean placeholder with golden sun specular shimmer
    vec3 oceanDeep = vec3(0.03, 0.10, 0.18);
    vec3 viewDir = normalize(uCameraPos - vWorldPos);
    vec3 sunDir = normalize(uSunDir);
    float ripple = sin(p.x * 0.03 + uTime * 0.9) * cos(p.y * 0.035 - uTime * 0.7) * 0.03;
    vec3 waterN = normalize(vec3(ripple, 1.0, ripple * 0.7));
    float fresnel = pow(max(1.0 - max(dot(viewDir, waterN), 0.0), 1e-4), 4.0);
    vec3 halfVec = normalize(viewDir + sunDir);
    float spec = pow(max(dot(waterN, halfVec), 1e-4), 96.0);
    vec3 skyRefl = mix(vec3(0.95, 0.55, 0.28), vec3(0.14, 0.28, 0.52), max(viewDir.y, 0.0));
    vec3 waterCol = mix(oceanDeep, skyRefl, fresnel * 0.75 + 0.12);
    waterCol += vec3(1.0, 0.74, 0.42) * spec * 1.4;
    waterCol += vec3(0.16, 0.32, 0.44) * coarseGrid * 0.32;

    // Storm front zone darkening indicator
    float stormMask = smoothstep(-2300.0, -3400.0, p.y) * smoothstep(-3800.0, -2500.0, p.x) * smoothstep(3200.0, 1800.0, p.x);
    waterCol = mix(waterCol, vec3(0.03, 0.05, 0.09), stormMask * 0.65);

    vec3 col = mix(landCol, waterCol, isWater);

    // Bright sandy shoreline edge
    col = mix(col, vec3(0.86, 0.66, 0.44), shoreLine * 0.72);

    // Departure runway strip at (-120, 1850..2900)
    float rx = abs(p.x - (-120.0));
    if (rx < 38.0 && p.y > 1830.0 && p.y < 2920.0) {
      vec3 asphalt = vec3(0.11, 0.12, 0.14);
      float edge = smoothstep(29.0, 32.0, rx) * (1.0 - smoothstep(33.5, 35.0, rx));
      float centerDash = step(0.45, fract(p.y / 65.0)) * (1.0 - smoothstep(1.2, 2.2, rx));
      float threshold = step(2825.0, p.y) * step(p.y, 2885.0) * step(0.5, fract(rx / 7.5)) * (1.0 - step(27.0, rx));
      float thresholdN = step(1865.0, p.y) * step(p.y, 1925.0) * step(0.5, fract(rx / 7.5)) * (1.0 - step(27.0, rx));
      asphalt = mix(asphalt, vec3(0.92, 0.88, 0.78), clamp(edge + centerDash + threshold + thresholdN, 0.0, 1.0));
      col = asphalt;
    }

    // Distance rings every 2 km from origin
    float originDist = length(p);
    float ring = abs(fract(originDist / 2000.0 + 0.5) - 0.5) / max(fwidth(originDist / 2000.0), 1e-4);
    col += vec3(0.85, 0.58, 0.30) * (1.0 - min(ring / 1.5, 1.0)) * 0.25 * (1.0 - isWater * 0.5);

    // Golden-hour aerial perspective haze matching sky horizon
    vec3 fragDir = normalize(vWorldPos - uCameraPos);
    float mu = max(dot(fragDir, sunDir), 1e-4);
    vec3 fogColor = mix(vec3(0.48, 0.42, 0.50), vec3(0.96, 0.54, 0.28), pow(mu, 1.7) * 0.78 + 0.22);
    float fogFactor = 1.0 - exp(-pow(max(dist * 0.000085, 1e-4), 1.35));
    col = mix(col, fogColor, clamp(fogFactor, 0.0, 1.0));

    fragColor = vec4(col, 1.0);
  }
`;

export function createSimpleGround() {
  const group = new THREE.Group();

  const planeGeo = new THREE.PlaneGeometry(42000, 42000, 1, 1);
  planeGeo.rotateX(-Math.PI / 2);

  const groundMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: GROUND_VERT,
    fragmentShader: GROUND_FRAG,
    uniforms: {
      uSunDir: { value: SUN_DIRECTION.clone() },
      uCameraPos: { value: new THREE.Vector3() },
      uTime: { value: 0 },
    },
  });

  const groundMesh = new THREE.Mesh(planeGeo, groundMat);
  groundMesh.position.y = WORLD.seaLevel;
  group.add(groundMesh);

  // Reference flight gates & skyline placeholder towers along the corridor
  // so players immediately feel altitude, parallax, speed, and can test collisions.
  const obstacles = [];
  const gateMarkers = [];

  const gateMat = new THREE.MeshStandardMaterial({
    color: 0xffaa44,
    emissive: 0xff6a1a,
    emissiveIntensity: 0.45,
    roughness: 0.4,
    metalness: 0.35,
  });

  const towerMat = new THREE.MeshStandardMaterial({
    color: 0x3b4859,
    roughness: 0.55,
    metalness: 0.45,
  });

  const canyonBlockMat = new THREE.MeshStandardMaterial({
    color: 0x9b5a3c,
    roughness: 0.88,
    metalness: 0.05,
  });

  const pylonGeo = new THREE.BoxGeometry(10, 180, 10);
  const archTopGeo = new THREE.BoxGeometry(140, 10, 10);

  // 4 course gates heading North toward the coast
  const gatePositions = [
    { x: -120, z: 1650, label: 'GATE 1' },
    { x: -120, z: 850, label: 'GATE 2' },
    { x: 180, z: 50, label: 'GATE 3' },
    { x: 820, z: -650, label: 'COAST' },
  ];

  for (const g of gatePositions) {
    const leftP = new THREE.Mesh(pylonGeo, gateMat);
    leftP.position.set(g.x - 65, 90, g.z);
    const rightP = new THREE.Mesh(pylonGeo, gateMat);
    rightP.position.set(g.x + 65, 90, g.z);
    const topBar = new THREE.Mesh(archTopGeo, gateMat);
    topBar.position.set(g.x, 185, g.z);
    group.add(leftP, rightP, topBar);

    gateMarkers.push({ x: g.x, z: g.z, type: 'gate', label: g.label });
    obstacles.push({ x: g.x - 65, z: g.z, halfW: 6, halfD: 6, height: 185 });
    obstacles.push({ x: g.x + 65, z: g.z, halfW: 6, halfD: 6, height: 185 });
  }

  // Simple canyon mesas on the left flank (West) for scale & parallax
  const mesaSpecs = [
    { x: -780, z: 2250, w: 320, d: 380, h: 360 },
    { x: -1150, z: 1700, w: 410, d: 340, h: 480 },
    { x: -640, z: 1350, w: 260, d: 280, h: 290 },
    { x: 520, z: 2150, w: 290, d: 320, h: 310 },
    { x: 780, z: 1480, w: 340, d: 300, h: 380 },
  ];
  for (const m of mesaSpecs) {
    const geo = new THREE.BoxGeometry(m.w, m.h, m.d);
    const mesh = new THREE.Mesh(geo, canyonBlockMat);
    mesh.position.set(m.x, m.h * 0.5, m.z);
    group.add(mesh);
    obstacles.push({ x: m.x, z: m.z, halfW: m.w * 0.5, halfD: m.d * 0.5, height: m.h });
  }

  // Simple placeholder coastal city skyline blocks (Phase 4 replaces with procedural city + interior mapping)
  const towerSpecs = [
    { x: 820, z: -260, w: 72, d: 72, h: 240 },
    { x: 960, z: -180, w: 68, d: 68, h: 340 },
    { x: 1120, z: -310, w: 80, d: 64, h: 290 },
    { x: 1260, z: -220, w: 70, d: 70, h: 410 },
    { x: 1050, z: -470, w: 75, d: 75, h: 210 },
    { x: 1390, z: -360, w: 64, d: 64, h: 265 },
    { x: 900, z: -40, w: 65, d: 65, h: 175 },
    { x: 1190, z: -40, w: 76, d: 62, h: 230 },
  ];
  for (const t of towerSpecs) {
    const geo = new THREE.BoxGeometry(t.w, t.h, t.d);
    const mesh = new THREE.Mesh(geo, towerMat);
    mesh.position.set(t.x, t.h * 0.5, t.z);
    group.add(mesh);
    obstacles.push({ x: t.x, z: t.z, halfW: t.w * 0.5, halfD: t.d * 0.5, height: t.h });
  }

  // Subtle runway beacon lights
  const beaconGeo = new THREE.SphereGeometry(2.2, 8, 6);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  for (let z = WORLD.runway.zEnd; z <= WORLD.runway.zStart; z += 150) {
    const bL = new THREE.Mesh(beaconGeo, beaconMat);
    bL.position.set(WORLD.runway.x - 36, 3.5, z);
    const bR = new THREE.Mesh(beaconGeo, beaconMat);
    bR.position.set(WORLD.runway.x + 36, 3.5, z);
    group.add(bL, bR);
  }

  return {
    group,
    obstacles,
    gateMarkers,
    checkObstacleCollision(pos, radius = 3.2) {
      for (const o of obstacles) {
        if (
          pos.y - radius < o.height &&
          Math.abs(pos.x - o.x) < o.halfW + radius &&
          Math.abs(pos.z - o.z) < o.halfD + radius
        ) {
          return true;
        }
      }
      return false;
    },
    update(cameraPos, timeSec) {
      groundMat.uniforms.uCameraPos.value.copy(cameraPos);
      groundMat.uniforms.uTime.value = timeSec;
    },
    dispose() {
      group.traverse((child) => {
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
