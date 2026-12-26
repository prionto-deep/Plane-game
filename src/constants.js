import * as THREE from 'three';

export const GAME_PHASE = 3;
export const THREE_VERSION = '0.170.0';

// Low golden-hour sun positioned ahead-left of the initial northward heading (-Z)
// so cliffs, jet wings, city towers, ocean reflections, and god rays are dramatic from frame 1.
export const SUN_DIRECTION = new THREE.Vector3(-0.78, 0.185, -0.597).normalize();
export const SUN_COLOR = new THREE.Color(1.0, 0.72, 0.40);
export const SKY_ZENITH_COLOR = new THREE.Color(0.08, 0.19, 0.42);
export const SKY_HORIZON_COLOR = new THREE.Color(0.95, 0.56, 0.30);

// World layout bounds (meters; sea level is Y = 0; North = -Z; East = +X)
export const WORLD = {
  halfSize: 7000,
  softBoundary: 5800,
  ceiling: 5200,
  seaLevel: 0,
  spawnPos: new THREE.Vector3(-120, 440, 2650),
  spawnHeadingDeg: 0, // North (-Z)
  spawnSpeed: 195, // m/s (~380 kts, ~Mach 0.58)
  runway: {
    x: -120,
    zStart: 2900,
    zEnd: 1850,
    width: 68,
  },
  zones: [
    { id: 'canyon', label: 'CANYONS', color: '#c8734b', x: -1250, z: 2200, rx: 2200, rz: 1900 },
    { id: 'forest', label: 'FOREST', color: '#4d7c4f', x: -1100, z: 150, rx: 2100, rz: 1200 },
    { id: 'city', label: 'CITY', color: '#6ea2c4', x: 1050, z: -150, rx: 1050, rz: 1050 },
    { id: 'ocean', label: 'OCEAN', color: '#27648a', x: 1800, z: -2600, rx: 3800, rz: 2600 },
    { id: 'storm', label: 'STORM FRONT', color: '#7d8ba3', x: -450, z: -3650, rx: 3100, rz: 1200 },
  ],
};

// Flight physics constants (SI units: meters, seconds, radians)
export const FLIGHT = {
  gravity: 9.81,
  minThrottle: 0.0,
  maxThrottle: 1.0,
  afterburnerThreshold: 0.85,
  throttleRate: 0.48, // per second
  idleThrustAccel: 6.5, // m/s^2
  milThrustAccel: 30.0, // m/s^2 at 85% throttle
  abThrustAccel: 54.0, // m/s^2 at 100% throttle (full afterburner)
  baseSpeed: 180,
  minGroundClearance: 2.6, // jet belly height before surface impact
  stallSpeedBase: 64.0, // m/s (~124 kts) at 1G
  stallWarnMargin: 16.0, // m/s above stall speed triggers caution
  maxSpeedMil: 335, // ~Mach 1.00 sea level dry thrust
  maxSpeedAB: 475, // ~Mach 1.40 sea level full AB
  pitchRateMax: 1.55, // rad/s
  rollRateMax: 3.15, // rad/s
  yawRateMax: 0.85, // rad/s
  turnCoupling: 0.58, // coordinated bank-to-turn yaw rate factor
  maxHealth: 100,
  cannonMaxAmmo: 600,
  missileMaxAmmo: 8,
  flareMaxAmmo: 16,
  fixedDt: 1 / 120,
};

// Graphics effects catalog (all 11 required effects with phase activation markers)
export const EFFECTS_META = [
  { key: 'pbrJet', label: 'PBR Jet & Reflections', phase: 3 },
  { key: 'terrain', label: 'Canyon Terrain & LOD', phase: 2 },
  { key: 'forest', label: 'L-System Forest', phase: 4 },
  { key: 'particles', label: 'GPU Fire & Smoke Particles', phase: 3 },
  { key: 'city', label: 'Procedural City & Interiors', phase: 4 },
  { key: 'ssr', label: 'Water SSR Reflections', phase: 2 },
  { key: 'ocean', label: '30-Wave Gerstner Ocean', phase: 2 },
  { key: 'vaporCone', label: 'Transonic Vapor Cone', phase: 5 },
  { key: 'clouds', label: 'Ray-Marched Storm Clouds', phase: 5 },
  { key: 'godRays', label: 'Volumetric God Rays', phase: 5 },
  { key: 'anamorphic', label: 'Anamorphic Lens & Bloom', phase: 5 },
];

export const QUALITY_PRESETS = {
  low: {
    pixelRatioCap: 1.0,
    shadows: false,
    pbrJet: true,
    terrain: true,
    forest: false,
    particles: true,
    city: true,
    ssr: false,
    ocean: true,
    vaporCone: false,
    clouds: false,
    godRays: false,
    anamorphic: false,
    letterbox: false,
  },
  medium: {
    pixelRatioCap: 1.25,
    shadows: true,
    pbrJet: true,
    terrain: true,
    forest: true,
    particles: true,
    city: true,
    ssr: true,
    ocean: true,
    vaporCone: true,
    clouds: true,
    godRays: false,
    anamorphic: true,
    letterbox: false,
  },
  high: {
    pixelRatioCap: 1.5,
    shadows: true,
    pbrJet: true,
    terrain: true,
    forest: true,
    particles: true,
    city: true,
    ssr: true,
    ocean: true,
    vaporCone: true,
    clouds: true,
    godRays: true,
    anamorphic: true,
    letterbox: false,
  },
};

export function getSpeedOfSound(altitudeMeters) {
  // Troposphere lapse rate approximation: 340.29 m/s at sea level, ~295 m/s at 11 km
  const h = Math.max(0, Math.min(altitudeMeters, 11000));
  return 340.29 - 0.0041 * h;
}

export function getAirDensityRatio(altitudeMeters) {
  const h = Math.max(0, altitudeMeters);
  return Math.exp(-h / 8500);
}
