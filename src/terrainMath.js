/**
 * Shared deterministic terrain heightfield module.
 * Generates 7-octave ridged multifractal noise with domain warping once into a
 * high-resolution Float32 heightmap so rendered LOD chunks, flight collisions,
 * enemy terrain avoidance, and camera clearance match 100%.
 */

export const TERRAIN_SIZE = 12800; // meters (-6400 .. +6400)
export const TERRAIN_HALF = TERRAIN_SIZE * 0.5;
export const HEIGHTMAP_RES = 513; // ~25m texel spacing + GLSL micro-rock triplanar detail

function hash2i(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = hash2i(ix, iz);
  const b = hash2i(ix + 1, iz);
  const c = hash2i(ix, iz + 1);
  const d = hash2i(ix + 1, iz + 1);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}

function fbm(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq);
    norm += amp;
    const nx = x * 0.8 + z * 0.6;
    const nz = -x * 0.6 + z * 0.8;
    x = nx;
    z = nz;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * 7-octave ridged multifractal noise with domain warping.
 * Produces dramatic sharp canyon ridges, mesas, and natural stepped valleys.
 */
function ridgedMultifractalWarped(x, z, octaves = 7) {
  // Two-stage domain warping for organic twisted strata and meandering ridges
  const wx = fbm(x * 0.00042 + 13.7, z * 0.00042 - 7.3, 3) - 0.5;
  const wz = fbm(x * 0.00042 - 21.1, z * 0.00042 + 19.4, 3) - 0.5;
  let px = (x + wx * 1150) * 0.00058;
  let pz = (z + wz * 1150) * 0.00058;

  // Fine secondary warp
  const wx2 = valueNoise2D(px * 1.9 + 5.1, pz * 1.9 - 3.7) - 0.5;
  const wz2 = valueNoise2D(px * 1.9 - 8.3, pz * 1.9 + 2.9) - 0.5;
  px += wx2 * 0.38;
  pz += wz2 * 0.38;

  let result = 0;
  let amp = 0.58;
  let weight = 1.0;
  let freq = 1.0;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    let n = valueNoise2D(px * freq + i * 17.3, pz * freq - i * 11.7);
    n = 1.0 - Math.abs(n * 2.0 - 1.0); // sharp ridge crest
    n = n * n; // accentuate ridges & flat valleys
    n *= weight;
    weight = clamp(n * 1.95, 0.18, 1.0);
    result += n * amp;
    norm += amp;

    // Slight domain rotation per octave eliminates axial grid artifacts
    const rx = px * 0.8 + pz * 0.6;
    const rz = -px * 0.6 + pz * 0.8;
    px = rx;
    pz = rz;
    freq *= 2.08;
    amp *= 0.52;
  }

  return clamp(result / norm, 0, 1);
}

/**
 * Shared coastline boundary curve.
 * Returns signed water mask in [0 = land, 1 = deep ocean] and raw signed distance estimate.
 */
export function getCoastDistance(x, z) {
  const coastWarp = Math.sin(x * 0.00072) * 260 + Math.cos(x * 0.0017) * 110;
  const northCoastZ = -860 + coastWarp;
  const eastWarp = Math.sin(z * 0.00105) * 190 + Math.cos(z * 0.0023) * 85;
  const eastCoastX = 2020 + eastWarp;

  // Positive = inland, Negative = ocean
  const dNorth = z - northCoastZ;
  const dEast = eastCoastX - x;
  // Smooth minimum so the harbor peninsula curves naturally
  const k = 420;
  const h = clamp(0.5 + (0.5 * (dEast - dNorth)) / k, 0, 1);
  return lerp(dEast, dNorth, h) - k * h * (1 - h);
}

function evaluateExactHeight(x, z) {
  const coastDist = getCoastDistance(x, z);

  // Beneath the open ocean: smoothly descend to seabed (-85m .. -145m)
  if (coastDist < -220) {
    const seaNoise = fbm(x * 0.0008, z * 0.0008, 3);
    return -78 - seaNoise * 65;
  }

  // Raw 7-octave domain-warped ridged multifractal
  const ridge = ridgedMultifractalWarped(x, z, 7);
  // Subtle terraced sandstone mesas in canyon country
  const mesaSteps = 6.5;
  const terraced = (Math.floor(ridge * mesaSteps) + smoothstep(0.18, 0.82, (ridge * mesaSteps) % 1)) / mesaSteps;
  const detail = fbm(x * 0.0022 + 3.1, z * 0.0022 - 4.7, 3);

  // Zone weights
  // 1) Canyon highlands in South & West (dramatic 260-690m mesas & gorge!)
  const canyonWeight = smoothstep(400, 1450, z) * (1.0 - smoothstep(1400, 2200, x) * 0.55);
  // 2) Forest rolling highlands in Central-West
  const forestWeight =
    smoothstep(-980, -350, z) *
    (1.0 - smoothstep(850, 1550, z)) *
    (1.0 - smoothstep(100, 720, x));
  // 3) Flat coastal city peninsula (mirrors cleanly in ocean water!)
  const cityMask =
    smoothstep(180, 480, x) *
    (1.0 - smoothstep(1820, 2120, x)) *
    smoothstep(-980, -640, z) *
    (1.0 - smoothstep(580, 920, z));

  // Base terrain profile across biomes
  const canyonH = (lerp(ridge, terraced, 0.62) * 610 + 48 + (detail - 0.5) * 44);
  const forestH = 38 + Math.pow(ridge, 1.35) * 245 + detail * 42;
  const foothillH = 26 + Math.pow(ridge, 1.2) * 320;

  let h = foothillH;
  h = lerp(h, forestH, forestWeight);
  h = lerp(h, canyonH, canyonWeight);

  // Carve a sweeping cinematic canyon gorge down the central northward flight corridor
  // starting near the spawn runway (-120, 2650) weaving North toward the forest & harbor!
  if (z > 450 && z < 4400) {
    const gorgeCenterX = -120 + Math.sin((z - 1800) * 0.00145) * 260 + Math.cos((z - 2600) * 0.00075) * 110;
    const distFromGorge = Math.abs(x - gorgeCenterX);
    const gorgeFadeZ = smoothstep(450, 1050, z) * (1.0 - smoothstep(3750, 4400, z));
    // Floor stays wide ~280m, walls shoot up sharply past 220m..520m!
    const gorgeCarve = (1.0 - smoothstep(190, 560, distFromGorge)) * gorgeFadeZ;
    const riverFloor = 14 + fbm(x * 0.003, z * 0.003, 2) * 14;
    h = lerp(h, riverFloor, gorgeCarve);
  }

  // Flat elevated plateau strictly for departure runway strip (-120, 1850..2900)
  const runDx = Math.abs(x - (-120));
  const runDz = z < 1850 ? 1850 - z : z > 2900 ? z - 2900 : 0;
  const runwayFlat =
    (1.0 - smoothstep(55, 165, runDx)) *
    (1.0 - smoothstep(30, 150, runDz));
  h = lerp(h, 14.0, runwayFlat);

  // Flatten coastal city terrace cleanly at Y = 12m right down to harbor wall
  h = lerp(h, 12.0, cityMask);

  // Western perimeter mountain amphitheater backdrop for dramatic golden-hour rim & god rays
  const westRim = smoothstep(-3200, -5400, x) * smoothstep(-1050, 200, z);
  h += westRim * (240 + ridge * 380);

  // Smooth coastal shoreline transition down into sea level
  const shoreMask = smoothstep(-180, 320, coastDist);
  const seabed = -22 - smoothstep(-180, -320, coastDist) * 70;
  h = lerp(seabed, h, shoreMask);

  // Guarantee clean seawall/harbor cliff edge along city waterfront
  if (cityMask > 0.35 && coastDist > -20 && coastDist < 120) {
    const wallT = smoothstep(-15, 25, coastDist);
    h = lerp(-12, 12.0, wallT);
  }

  return h;
}

let heightData = null;

export function ensureHeightmap() {
  if (heightData) return heightData;
  heightData = new Float32Array(HEIGHTMAP_RES * HEIGHTMAP_RES);
  const step = TERRAIN_SIZE / (HEIGHTMAP_RES - 1);
  for (let iz = 0; iz < HEIGHTMAP_RES; iz++) {
    const z = -TERRAIN_HALF + iz * step;
    const rowOff = iz * HEIGHTMAP_RES;
    for (let ix = 0; ix < HEIGHTMAP_RES; ix++) {
      const x = -TERRAIN_HALF + ix * step;
      heightData[rowOff + ix] = evaluateExactHeight(x, z);
    }
  }
  return heightData;
}

export function getTerrainHeight(x, z) {
  const data = ensureHeightmap();
  const u = clamp((x + TERRAIN_HALF) / TERRAIN_SIZE, 0, 1) * (HEIGHTMAP_RES - 1);
  const v = clamp((z + TERRAIN_HALF) / TERRAIN_SIZE, 0, 1) * (HEIGHTMAP_RES - 1);

  const ix = Math.min(HEIGHTMAP_RES - 2, Math.floor(u));
  const iz = Math.min(HEIGHTMAP_RES - 2, Math.floor(v));
  const fx = u - ix;
  const fz = v - iz;

  const row0 = iz * HEIGHTMAP_RES;
  const row1 = row0 + HEIGHTMAP_RES;
  const h00 = data[row0 + ix];
  const h10 = data[row0 + ix + 1];
  const h01 = data[row1 + ix];
  const h11 = data[row1 + ix + 1];

  return lerp(lerp(h00, h10, fx), lerp(h01, h11, fx), fz);
}

export function getTerrainNormal(x, z, outVec) {
  const eps = 18.0;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const invLen = 1.0 / Math.hypot(nx, ny, nz);
  if (outVec) {
    outVec.set(nx * invLen, ny * invLen, nz * invLen);
    return outVec;
  }
  return { x: nx * invLen, y: ny * invLen, z: nz * invLen };
}

export function isPointOverWater(x, z) {
  return getTerrainHeight(x, z) < 0.0;
}
