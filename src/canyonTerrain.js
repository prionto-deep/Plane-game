import * as THREE from 'three';
import { SUN_DIRECTION } from './constants.js';
import {
  HEIGHTMAP_RES,
  TERRAIN_HALF,
  TERRAIN_SIZE,
  ensureHeightmap,
  getTerrainHeight,
} from './terrainMath.js';

/**
 * Generates seamless procedural sandstone/basalt rock textures on offscreen Canvas
 * for triplanar texturing (no external image files!).
 */
function createProceduralRockTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  // Periodic tileable hash noise
  const pHash = (x, y, p) => {
    const ix = ((x % p) + p) % p;
    const iy = ((y % p) + p) % p;
    let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };

  const pNoise = (u, v, period) => {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = pHash(ix, iy, period);
    const b = pHash(ix + 1, iy, period);
    const c = pHash(ix, iy + 1, period);
    const e = pHash(ix + 1, iy + 1, period);
    return (a + (b - a) * sx) * (1 - sy) + (c + (e - c) * sx) * sy;
  };

  const heightBuf = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Layered rock + fine grain + cracks
      const n1 = pNoise(u, v, 4);
      const n2 = pNoise(u, v, 8);
      const n3 = pNoise(u, v, 16);
      const n4 = pNoise(u, v, 32);
      const strata = 0.5 + 0.5 * Math.sin((v * 10.0 + n1 * 0.9) * Math.PI * 2);
      const crack = Math.abs(n2 * 2 - 1);
      const h = n1 * 0.34 + n2 * 0.25 + n3 * 0.2 + n4 * 0.1 + strata * 0.11;
      heightBuf[y * size + x] = h * (0.72 + 0.28 * Math.min(1, crack * 2.2));
    }
  }

  // Encode R = luminance albedo detail, G = crack/cavity AO, B = fine grain, A = strata band height
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const h = heightBuf[idx];
      const hL = heightBuf[y * size + ((x - 1 + size) % size)];
      const hR = heightBuf[y * size + ((x + 1) % size)];
      const hU = heightBuf[((y - 1 + size) % size) * size + x];
      const hD = heightBuf[((y + 1) % size) * size + x];
      // Pack tangent gradients in RG and height/cavity in BA
      const gx = (hL - hR) * 3.5 * 0.5 + 0.5;
      const gy = (hU - hD) * 3.5 * 0.5 + 0.5;
      const o = idx * 4;
      d[o] = Math.max(0, Math.min(255, Math.round(gx * 255)));
      d[o + 1] = Math.max(0, Math.min(255, Math.round(gy * 255)));
      d[o + 2] = Math.max(0, Math.min(255, Math.round(h * 255)));
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const TERRAIN_VERT = /* glsl */ `
  out vec3 vWorldPos;
  out vec3 vWorldNormal;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TERRAIN_FRAG = /* glsl */ `
  precision highp float;

  in vec3 vWorldPos;
  in vec3 vWorldNormal;
  out vec4 fragColor;

  uniform sampler2D uRockTex;
  uniform vec3 uSunDir;
  uniform vec3 uCameraPos;
  uniform float uTime;

  // Triplanar sampling weights
  vec3 triplanarBlend(vec3 n) {
    vec3 w = abs(n);
    w = pow(max(w, vec3(1e-4)), vec3(4.5));
    return w / (w.x + w.y + w.z);
  }

  vec3 sampleTriplanar(vec3 wp, vec3 w, float scale) {
    vec3 tx = texture(uRockTex, wp.zy * scale).rgb;
    vec3 ty = texture(uRockTex, wp.xz * scale).rgb;
    vec3 tz = texture(uRockTex, wp.xy * scale).rgb;
    return tx * w.x + ty * w.y + tz * w.z;
  }

  // Smooth procedural hash for sedimentary strata warping
  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.12);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec3 wp = vWorldPos;
    vec3 baseN = normalize(vWorldNormal);
    vec3 blendW = triplanarBlend(baseN);

    // Multi-scale triplanar rock detail (prevents repeating tiling and eliminates cliff stretching!)
    vec3 rockNear = sampleTriplanar(wp, blendW, 0.011);
    vec3 rockMid  = sampleTriplanar(wp, blendW, 0.0024);
    float rockHeight = mix(rockMid.b, rockNear.b, 0.56);

    // Perturb shading normal from triplanar derivative channels (R,G)
    float dist = length(wp - uCameraPos);
    float detailFade = 1.0 - smoothstep(1400.0, 5200.0, dist);
    vec2 bumpNear = (rockNear.rg * 2.0 - 1.0) * 0.65 * detailFade;
    vec2 bumpMid  = (rockMid.rg * 2.0 - 1.0) * 0.45;
    vec3 bump = vec3(bumpNear.x + bumpMid.x, 0.0, bumpNear.y + bumpMid.y);
    // Project cliff-facing perturbation vertically too so sheer walls catch golden sunlight
    vec3 nPerturb = mix(
      vec3(bump.x, 0.0, bump.z),
      vec3(bump.x * (1.0 - abs(baseN.x)), bumpNear.y * 0.7 + bumpMid.y * 0.4, bump.z * (1.0 - abs(baseN.z))),
      smoothstep(0.35, 0.85, 1.0 - baseN.y)
    );
    vec3 N = normalize(baseN + nPerturb * 0.72);

    float slope = 1.0 - clamp(baseN.y, 0.0, 1.0); // 0 = flat, 1 = vertical cliff
    float h = wp.y;

    // Sedimentary rock strata bands along warped elevation (signature Grand Canyon / Monument Valley look!)
    float strataWarp = vnoise(wp.xz * 0.0014) * 34.0 + vnoise(wp.xz * 0.0052) * 8.5;
    float sy = h + strataWarp;
    float bandA = 0.5 + 0.5 * sin(sy * 0.145);
    float bandB = 0.5 + 0.5 * sin(sy * 0.46 + 1.4);
    float bandC = 0.5 + 0.5 * sin(sy * 1.15 - 0.8);
    float strata = bandA * 0.52 + bandB * 0.30 + bandC * 0.18;

    // Rich geological palette
    vec3 redRockDark  = vec3(0.32, 0.12, 0.075);
    vec3 redRockOchre = vec3(0.62, 0.27, 0.14);
    vec3 sandstoneTan = vec3(0.76, 0.50, 0.30);
    vec3 shaleGrey    = vec3(0.28, 0.22, 0.20);
    vec3 cliffCol = mix(redRockDark, redRockOchre, smoothstep(0.18, 0.75, strata));
    cliffCol = mix(cliffCol, sandstoneTan, smoothstep(0.72, 0.96, bandA) * 0.65);
    cliffCol = mix(cliffCol, shaleGrey, smoothstep(0.62, 0.88, bandC) * 0.32);

    // Subtle height & zone coloring
    float forestZone = smoothstep(-1050.0, -300.0, wp.z) * (1.0 - smoothstep(820.0, 1480.0, wp.z)) * (1.0 - smoothstep(50.0, 620.0, wp.x));
    float cityZone = smoothstep(190.0, 460.0, wp.x) * (1.0 - smoothstep(1880.0, 2120.0, wp.x)) * smoothstep(-980.0, -640.0, wp.z) * (1.0 - smoothstep(560.0, 880.0, wp.z));

    vec3 dryPlateau   = vec3(0.68, 0.46, 0.28) * (0.82 + rockHeight * 0.36);
    vec3 forestGround = mix(vec3(0.13, 0.23, 0.10), vec3(0.24, 0.30, 0.13), rockHeight);
    vec3 cityConcrete = mix(vec3(0.24, 0.26, 0.28), vec3(0.32, 0.34, 0.36), rockMid.b);
    vec3 beachSand    = vec3(0.74, 0.58, 0.38) * (0.85 + rockNear.b * 0.28);

    // Flat top albedo based on biome
    vec3 flatCol = mix(dryPlateau, forestGround, forestZone);
    flatCol = mix(flatCol, cityConcrete, cityZone);

    // Slope blending: vertical rock exposes dramatic strata & triplanar rock
    float rockMask = smoothstep(0.11, 0.38, slope + (rockMid.b - 0.5) * 0.14);
    vec3 albedo = mix(flatCol, cliffCol * (0.70 + rockHeight * 0.62), rockMask);

    // High alpine bleached rims on tallest canyon peaks
    albedo = mix(albedo, vec3(0.74, 0.58, 0.43), smoothstep(420.0, 620.0, h) * (1.0 - rockMask * 0.55) * 0.45);

    // Sandy beach & wet shoreline rock just above sea level
    float beachMask = (1.0 - smoothstep(4.0, 22.0, h)) * (1.0 - cityZone) * (1.0 - smoothstep(0.22, 0.48, slope));
    albedo = mix(albedo, beachSand, beachMask * 0.78);
    float wetRock = 1.0 - smoothstep(0.0, 4.5, h);
    albedo *= mix(1.0, 0.42, wetRock);

    // Subtle harbor concrete seawall band near city coastline
    if (cityZone > 0.3 && h < 11.2 && h > -6.0) {
      albedo = mix(albedo, vec3(0.34, 0.35, 0.37), 0.85);
    }

    // Departure runway strip carved cleanly along (-120, 1850..2900)
    float rx = abs(wp.x - (-120.0));
    if (rx < 36.0 && wp.z > 1835.0 && wp.z < 2915.0 && h < 20.0) {
      vec3 asphalt = vec3(0.10, 0.11, 0.13) * (0.85 + rockNear.b * 0.3);
      float edge = smoothstep(28.0, 30.5, rx) * (1.0 - smoothstep(32.5, 34.0, rx));
      float centerDash = step(0.45, fract(wp.z / 65.0)) * (1.0 - smoothstep(1.1, 2.2, rx));
      float threshS = step(2825.0, wp.z) * step(wp.z, 2885.0) * step(0.5, fract(rx / 7.5)) * (1.0 - step(26.0, rx));
      float threshN = step(1865.0, wp.z) * step(wp.z, 1925.0) * step(0.5, fract(rx / 7.5)) * (1.0 - step(26.0, rx));
      albedo = mix(asphalt, vec3(0.92, 0.86, 0.74), clamp(edge + centerDash + threshS + threshN, 0.0, 1.0));
    }

    // Golden-hour directional sun + cool indigo sky hemisphere + warm bounce
    vec3 sunDir = normalize(uSunDir);
    vec3 viewDir = normalize(uCameraPos - wp);
    float ndl = max(dot(N, sunDir), 0.0);
    // Warm wrap lighting simulates sandstone bounce inside canyon corridors
    float wrap = max((dot(N, sunDir) + 0.25) / 1.25, 0.0);
    float hemi = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
    float creviceAO = mix(0.62, 1.0, rockHeight);
    float cliffAO = mix(1.0, 0.76, smoothstep(0.45, 0.9, slope) * smoothstep(220.0, 30.0, h));

    vec3 sunRadiance = vec3(1.55, 1.05, 0.60) * ndl + vec3(0.32, 0.16, 0.08) * wrap * 0.45;
    vec3 ambient = mix(vec3(0.24, 0.16, 0.15), vec3(0.28, 0.38, 0.58), hemi) * creviceAO * cliffAO;

    // Crisp rim specular on rock faces facing low sun + glossy wet coastal edge
    vec3 halfVec = normalize(sunDir + viewDir);
    float roughPow = mix(22.0, 96.0, wetRock);
    float specStr = mix(0.06, 0.55, wetRock);
    float spec = pow(max(dot(N, halfVec), 1e-4), roughPow) * specStr * ndl;

    vec3 col = albedo * (sunRadiance + ambient) + vec3(1.0, 0.76, 0.48) * spec;

    // Golden-hour aerial perspective haze (rich depth separation across canyon ridges!)
    vec3 fragDir = normalize(wp - uCameraPos);
    float mu = max(dot(fragDir, sunDir), 1e-4);
    float heightHaze = exp(-max(wp.y, 0.0) * 0.0022);
    vec3 fogColor = mix(vec3(0.46, 0.40, 0.50), vec3(0.96, 0.54, 0.28), pow(mu, 1.75) * 0.78 + 0.22);
    float fogFactor = 1.0 - exp(-pow(max(dist * (0.000095 + heightHaze * 0.000055), 1e-4), 1.32));
    col = mix(col, fogColor, clamp(fogFactor, 0.0, 0.96));

    // Very subtle ocean caustic tint below waterline (for shallow refraction read)
    if (h < 0.0) {
      float sub = clamp(-h / 28.0, 0.0, 1.0);
      col = mix(col * vec3(0.45, 0.72, 0.78), vec3(0.02, 0.07, 0.12), sub);
    }

    fragColor = vec4(max(col, vec3(0.0)), 1.0);
  }
`;

function buildChunkGeometry(x0, z0, chunkSize, segs, skirtDrop = 45) {
  const n = segs + 1;
  const gridVerts = n * n;
  const skirtVerts = n * 4;
  const totalVerts = gridVerts + skirtVerts;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);

  const step = chunkSize / segs;
  const nEps = Math.max(12, step * 0.75);

  for (let iz = 0; iz <= segs; iz++) {
    const z = z0 + iz * step;
    for (let ix = 0; ix <= segs; ix++) {
      const x = x0 + ix * step;
      const y = getTerrainHeight(x, z);
      const vi = (iz * n + ix) * 3;
      positions[vi] = x;
      positions[vi + 1] = y;
      positions[vi + 2] = z;

      const hL = getTerrainHeight(x - nEps, z);
      const hR = getTerrainHeight(x + nEps, z);
      const hD = getTerrainHeight(x, z - nEps);
      const hU = getTerrainHeight(x, z + nEps);
      const nx = hL - hR;
      const ny = 2.0 * nEps;
      const nz = hD - hU;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      normals[vi] = nx * inv;
      normals[vi + 1] = ny * inv;
      normals[vi + 2] = nz * inv;
    }
  }

  // Triangles for main grid + 4 downward edge skirts (zero cracks between LOD levels!)
  const indices = new Uint32Array(segs * segs * 6 + segs * 4 * 6);
  let ptr = 0;

  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * n + ix;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  let sVert = gridVerts;
  const addSkirt = (edgeIndices, flip) => {
    const startVert = sVert;
    for (let i = 0; i < n; i++) {
      const src = edgeIndices[i] * 3;
      const dst = sVert * 3;
      positions[dst] = positions[src];
      positions[dst + 1] = positions[src + 1] - skirtDrop;
      positions[dst + 2] = positions[src + 2];
      normals[dst] = normals[src];
      normals[dst + 1] = normals[src + 1];
      normals[dst + 2] = normals[src + 2];
      sVert++;
    }
    for (let i = 0; i < segs; i++) {
      const a = edgeIndices[i];
      const b = edgeIndices[i + 1];
      const c = startVert + i;
      const d = startVert + i + 1;
      if (!flip) {
        indices[ptr++] = a;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = d;
        indices[ptr++] = c;
      } else {
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }
  };

  const north = [], south = [], west = [], east = [];
  for (let i = 0; i <= segs; i++) {
    north.push(i);
    south.push(segs * n + i);
    west.push(i * n);
    east.push(i * n + segs);
  }
  addSkirt(north, true);
  addSkirt(south, false);
  addSkirt(west, false);
  addSkirt(east, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

export function createCanyonTerrain() {
  ensureHeightmap();
  const group = new THREE.Group();
  const rockTex = createProceduralRockTexture();

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms: {
      uRockTex: { value: rockTex },
      uSunDir: { value: SUN_DIRECTION.clone() },
      uCameraPos: { value: new THREE.Vector3() },
      uTime: { value: 0 },
    },
  });

  // 10 x 10 grid of chunks (1280m each) covering the full 12.8km world
  // Skip chunks that are completely deep underwater for better GPU efficiency!
  const gridCount = 10;
  const chunkSize = TERRAIN_SIZE / gridCount;
  const chunks = [];

  for (let cz = 0; cz < gridCount; cz++) {
    for (let cx = 0; cx < gridCount; cx++) {
      const x0 = -TERRAIN_HALF + cx * chunkSize;
      const z0 = -TERRAIN_HALF + cz * chunkSize;

      // Sample chunk max height to skip purely deep-ocean tiles
      let maxH = -9999;
      for (let sz = 0; sz <= 6; sz++) {
        for (let sx = 0; sx <= 6; sx++) {
          const h = getTerrainHeight(x0 + (sx / 6) * chunkSize, z0 + (sz / 6) * chunkSize);
          if (h > maxH) maxH = h;
        }
      }
      if (maxH < -18) continue;

      const center = new THREE.Vector3(x0 + chunkSize * 0.5, 0, z0 + chunkSize * 0.5);
      const geoHigh = buildChunkGeometry(x0, z0, chunkSize, 40, 50);
      const geoMed = buildChunkGeometry(x0, z0, chunkSize, 20, 65);
      const geoLow = buildChunkGeometry(x0, z0, chunkSize, 10, 90);

      const mHigh = new THREE.Mesh(geoHigh, material);
      const mMed = new THREE.Mesh(geoMed, material);
      const mLow = new THREE.Mesh(geoLow, material);
      mMed.visible = false;
      mLow.visible = false;
      group.add(mHigh, mMed, mLow);

      chunks.push({ center, mHigh, mMed, mLow, geoHigh, geoMed, geoLow, activeLod: 0 });
    }
  }

  // Reference flight corridor gates & coastal city placeholder towers (Phase 4 replaces city!)
  const propsGroup = new THREE.Group();
  const obstacles = [];
  const gateMarkers = [];

  const gateMat = new THREE.MeshStandardMaterial({
    color: 0xffaa44,
    emissive: 0xff6a1a,
    emissiveIntensity: 0.55,
    roughness: 0.38,
    metalness: 0.4,
  });
  const pylonGeo = new THREE.BoxGeometry(10, 190, 10);
  const archTopGeo = new THREE.BoxGeometry(148, 10, 10);

  const gatePositions = [
    { x: -120, z: 1650, label: 'GATE 1' },
    { x: 105, z: 850, label: 'GATE 2' },
    { x: 180, z: 50, label: 'GATE 3' },
    { x: 820, z: -650, label: 'COAST' },
  ];

  for (const g of gatePositions) {
    const baseY = Math.max(0, getTerrainHeight(g.x, g.z));
    const leftP = new THREE.Mesh(pylonGeo, gateMat);
    leftP.position.set(g.x - 69, baseY + 95, g.z);
    const rightP = new THREE.Mesh(pylonGeo, gateMat);
    rightP.position.set(g.x + 69, baseY + 95, g.z);
    const topBar = new THREE.Mesh(archTopGeo, gateMat);
    topBar.position.set(g.x, baseY + 195, g.z);
    propsGroup.add(leftP, rightP, topBar);

    gateMarkers.push({ x: g.x, z: g.z, type: 'gate', label: g.label });
    obstacles.push({ x: g.x - 69, z: g.z, halfW: 6, halfD: 6, baseY, height: baseY + 195 });
    obstacles.push({ x: g.x + 69, z: g.z, halfW: 6, halfD: 6, baseY, height: baseY + 195 });
  }

  // Coastal city placeholder skyline along the harbor edge — specifically positioned
  // to mirror gloriously in the Phase 2 Screen-Space Water Reflections!
  const cityMatA = new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.25, metalness: 0.72 });
  const cityMatB = new THREE.MeshStandardMaterial({ color: 0x526173, roughness: 0.32, metalness: 0.62 });
  const cityGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd288 });

  const towerSpecs = [
    { x: 640, z: -680, w: 68, d: 64, h: 310 },
    { x: 790, z: -720, w: 72, d: 72, h: 420 },
    { x: 960, z: -630, w: 80, d: 64, h: 360 },
    { x: 1120, z: -690, w: 68, d: 68, h: 495 },
    { x: 1290, z: -610, w: 76, d: 72, h: 380 },
    { x: 1470, z: -640, w: 72, d: 68, h: 450 },
    { x: 1650, z: -580, w: 66, d: 66, h: 340 },
    { x: 1840, z: -520, w: 70, d: 70, h: 280 },
    { x: 860, z: -430, w: 74, d: 74, h: 290 },
    { x: 1080, z: -420, w: 82, d: 74, h: 340 },
    { x: 1320, z: -380, w: 76, d: 76, h: 410 },
    { x: 1580, z: -340, w: 68, d: 68, h: 300 },
    { x: 1820, z: -260, w: 72, d: 68, h: 245 },
    { x: 720, z: -220, w: 66, d: 64, h: 220 },
    { x: 1020, z: -180, w: 74, d: 70, h: 270 },
    { x: 1260, z: -120, w: 78, d: 72, h: 320 },
    { x: 1500, z: -100, w: 68, d: 68, h: 240 },
    { x: 1760, z: -40, w: 74, d: 74, h: 215 },
    { x: 1920, z: -420, w: 62, d: 62, h: 365 },
    { x: 1940, z: -160, w: 62, d: 62, h: 295 },
  ];

  for (let i = 0; i < towerSpecs.length; i++) {
    const t = towerSpecs[i];
    const baseY = Math.max(0, getTerrainHeight(t.x, t.z));
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(t.w, t.h, t.d), i % 2 === 0 ? cityMatA : cityMatB);
    mesh.position.set(t.x, baseY + t.h * 0.5, t.z);
    propsGroup.add(mesh);

    // Crown beacon strip for strong SSR reflection read against the dark sea
    const crown = new THREE.Mesh(new THREE.BoxGeometry(t.w + 1.2, 4.5, t.d + 1.2), cityGlowMat);
    crown.position.set(t.x, baseY + t.h - 14, t.z);
    propsGroup.add(crown);

    obstacles.push({
      x: t.x,
      z: t.z,
      halfW: t.w * 0.5,
      halfD: t.d * 0.5,
      baseY,
      height: baseY + t.h,
    });
  }

  // Runway beacon lights
  const beaconGeo = new THREE.SphereGeometry(2.4, 8, 6);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  for (let z = 1850; z <= 2900; z += 150) {
    const bL = new THREE.Mesh(beaconGeo, beaconMat);
    bL.position.set(-156, 17, z);
    const bR = new THREE.Mesh(beaconGeo, beaconMat);
    bR.position.set(-84, 17, z);
    propsGroup.add(bL, bR);
  }

  group.add(propsGroup);

  return {
    group,
    propsGroup,
    obstacles,
    gateMarkers,
    heightmapRes: HEIGHTMAP_RES,
    checkObstacleCollision(pos, radius = 3.2) {
      for (const o of obstacles) {
        if (
          pos.y - radius < o.height &&
          pos.y + radius > (o.baseY ?? 0) &&
          Math.abs(pos.x - o.x) < o.halfW + radius &&
          Math.abs(pos.z - o.z) < o.halfD + radius
        ) {
          return true;
        }
      }
      return false;
    },
    update(cameraPos, timeSec) {
      material.uniforms.uCameraPos.value.copy(cameraPos);
      material.uniforms.uTime.value = timeSec;

      // Dynamic distance-based chunk LOD switching
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        const dist = c.center.distanceTo(cameraPos);
        const wantLod = dist < 2900 ? 0 : dist < 5600 ? 1 : 2;
        if (wantLod !== c.activeLod) {
          c.activeLod = wantLod;
          c.mHigh.visible = wantLod === 0;
          c.mMed.visible = wantLod === 1;
          c.mLow.visible = wantLod === 2;
        }
      }
    },
    setTerrainEnabled(enabled) {
      for (const c of chunks) {
        if (!enabled) {
          c.mHigh.visible = false;
          c.mMed.visible = false;
          c.mLow.visible = false;
        } else {
          c.mHigh.visible = c.activeLod === 0;
          c.mMed.visible = c.activeLod === 1;
          c.mLow.visible = c.activeLod === 2;
        }
      }
    },
    dispose() {
      rockTex.dispose();
      material.dispose();
      for (const c of chunks) {
        c.geoHigh.dispose();
        c.geoMed.dispose();
        c.geoLow.dispose();
      }
      propsGroup.traverse((child) => {
        if (child.isMesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
    },
  };
}
