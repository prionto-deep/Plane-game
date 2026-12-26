import { WORLD } from './constants.js';
import { getTerrainHeight } from './terrainMath.js';

/**
 * Shared world surface/zone query API backed by terrainMath.js (7-octave ridged
 * multifractal noise with domain warping). Terrain collision, camera ground
 * clearance, and enemy terrain avoidance all read the exact same heightfield.
 */
export function isOverWater(x, z) {
  return getTerrainHeight(x, z) < WORLD.seaLevel;
}

export function getGroundHeight(x, z) {
  return Math.max(WORLD.seaLevel, getTerrainHeight(x, z));
}

export function getSurfaceInfo(x, z) {
  const th = getTerrainHeight(x, z);
  const water = th < WORLD.seaLevel;
  return {
    height: water ? WORLD.seaLevel : th,
    terrainHeight: th,
    isWater: water,
    zoneLabel: getZoneLabel(x, z, water),
  };
}

export function getZoneLabel(x, z, waterFlag = null) {
  const water = waterFlag === null ? isOverWater(x, z) : waterFlag;
  if (z < -2550 && x > -3400 && x < 2600) return 'STORM FRONT';
  if (water) return 'OPEN OCEAN';
  if (x > 250 && x < 2050 && z > -1050 && z < 780) return 'COASTAL CITY';
  if (z > -1050 && z < 1150 && x < 350) return 'FOREST';
  return 'CANYONS';
}
