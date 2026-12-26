import * as THREE from 'three';
import { SUN_DIRECTION } from './constants.js';
import { SKY_EVAL_GLSL } from './sky.js';
import { HEIGHTMAP_RES, TERRAIN_HALF, TERRAIN_SIZE, ensureHeightmap } from './terrainMath.js';

const GRAVITY = 9.81;
const WAVE_COUNT = 30;

/**
 * Generates 30 deterministic Gerstner wave components:
 * - Wavelengths log-spaced from 1 m to 200 m
 * - Amplitudes derived from a Phillips-style spectrum
 * - Phase speeds from the deep-water dispersion relation ω = sqrt(g * k)
 * - Directions spread around the prevailing wind
 * - Total steepness strictly clamped <= 0.78 so crests never loop!
 */
function buildGerstnerWaves() {
  const windAngle = Math.atan2(0.81, 0.58); // Wind blowing SW -> NE toward storm front
  const windDirX = Math.cos(windAngle);
  const windDirZ = Math.sin(windAngle);
  const windSpeed = 23.0; // m/s (dramatic rolling swells + storm energy)
  const L = (windSpeed * windSpeed) / GRAVITY;

  const waves = [];
  let rng = 133791;
  const rand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967295;
  };

  let rawSteepSum = 0;

  for (let i = 0; i < WAVE_COUNT; i++) {
    const t = i / (WAVE_COUNT - 1);
    // Log-spaced wavelengths from 1.0 m to 200.0 m
    const wavelength = 1.0 * Math.pow(200.0, t);
    const k = (Math.PI * 2.0) / wavelength;
    // Deep-water dispersion relation
    const omega = Math.sqrt(GRAVITY * k);

    // Quasi-random spread around wind direction (narrower for long swells, wider for short chop)
    const maxSpread = THREE.MathUtils.lerp(1.15, 0.55, t);
    const spread = ((rand() * 2 - 1) * 0.65 + (((i * 0.6180339) % 1) * 2 - 1) * 0.35) * maxSpread;
    const angle = windAngle + spread;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);

    // Phillips-style spectrum amplitude in log-wavelength band
    const kDotW = dx * windDirX + dz * windDirZ;
    const kl = Math.max(0.05, k * L);
    const phillips = (Math.exp(-1.0 / (kl * kl)) / Math.pow(k, 4.0)) * Math.pow(Math.abs(kDotW), 1.65);
    // Scale by wavenumber bin width (Δk ∝ k) so 1D discrete sum preserves energy shape
    const amplitude = Math.sqrt(phillips * k * k) * 0.032 * (0.85 + rand() * 0.3);
    // Initial random phase
    const phase = rand() * Math.PI * 2.0;
    // Desired steepness weight before global clamp
    const steepnessWeight = THREE.MathUtils.lerp(0.9, 0.55, t);
    rawSteepSum += k * amplitude * steepnessWeight;

    waves.push({ dx, dz, k, omega, amplitude, phase, steepnessWeight, wavelength });
  }

  // Normalize global steepness to GUARANTEE sum(Q_i * k_i * A_i) <= 0.78 (no looping crests!)
  const maxSteepSum = 0.78;
  const ampScale = Math.min(1.0, 2.55 / Math.max(0.001, waves[WAVE_COUNT - 1].amplitude * 1.1));
  const scaledRawSteep = rawSteepSum * ampScale;
  const qGlobal = scaledRawSteep > maxSteepSum ? maxSteepSum / scaledRawSteep : 1.0;

  // Pack into Float32 uniform arrays:
  // uWaveDirK[i] = (dx, dz, k, omega)
  // uWaveAmpQP[i] = (amplitude, Q, phase, wavelength)
  const dirK = [];
  const ampQP = [];
  let verifySteepSum = 0;

  for (const w of waves) {
    const a = w.amplitude * ampScale;
    const q = Math.min(0.95, w.steepnessWeight * qGlobal);
    verifySteepSum += q * w.k * a;
    dirK.push(new THREE.Vector4(w.dx, w.dz, w.k, w.omega));
    ampQP.push(new THREE.Vector4(a, q, w.phase, w.wavelength));
  }

  return { dirK, ampQP, verifySteepSum, waveCount: WAVE_COUNT };
}

/**
 * Packs the shared terrain heightfield into a 16-bit RG-encoded RGBA8 DataTexture
 * so water shaders know exact shoreline water depth everywhere on any WebGL2 GPU!
 */
function buildTerrainHeightTexture() {
  const src = ensureHeightmap();
  const rgba = new Uint8Array(HEIGHTMAP_RES * HEIGHTMAP_RES * 4);
  for (let i = 0; i < src.length; i++) {
    const norm = Math.max(0, Math.min(1, (src[i] + 180.0) / 1100.0));
    const q = Math.round(norm * 65535);
    const o = i * 4;
    rgba[o] = (q >> 8) & 255;
    rgba[o + 1] = q & 255;
    rgba[o + 2] = 0;
    rgba[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(rgba, HEIGHTMAP_RES, HEIGHTMAP_RES, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared ACES Filmic tone mapping + sRGB conversion used by both the fullscreen
 * scene blit AND the ocean overlay so reflections and terrain match identically.
 */
export const ACES_TONEMAP_GLSL = /* glsl */ `
  vec3 acesFilm(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSRGB(vec3 c) {
    return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
  }
`;

const BLIT_VERT = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BLIT_FRAG = /* glsl */ `
  precision highp float;
  in vec2 vUv;
  out vec4 fragColor;
  uniform sampler2D uSceneColor;
  uniform float uExposure;
  ${ACES_TONEMAP_GLSL}
  void main() {
    vec3 hdr = texture(uSceneColor, vUv).rgb * uExposure;
    fragColor = vec4(linearToSRGB(acesFilm(hdr)), 1.0);
  }
`;

const OCEAN_VERT = /* glsl */ `
  uniform vec3 uCameraPos;
  uniform float uTime;
  uniform int uOceanEnabled;
  uniform vec4 uWaveDirK[30];
  uniform vec4 uWaveAmpQP[30];

  out vec3 vWorldPos;
  out vec3 vUndisplaced;
  out float vClipZ;

  void main() {
    // Anchor grid center smoothly on camera XZ so high mesh density follows the jet
    // while snapping slightly to prevent wave swimming!
    float snap = 8.0;
    vec2 centerXZ = floor(uCameraPos.xz / snap) * snap;
    vec3 p = vec3(position.x + centerXZ.x, 0.0, position.z + centerXZ.y);
    vUndisplaced = p;

    float dist = length(p.xz - uCameraPos.xz);
    vec3 disp = vec3(0.0);

    if (uOceanEnabled == 1) {
      // Attenuate displacement smoothly far from camera to prevent horizon aliasing
      float macroFade = 1.0 - smoothstep(4500.0, 14500.0, dist);
      for (int i = 0; i < 30; i++) {
        vec4 dk = uWaveDirK[i];
        vec4 aq = uWaveAmpQP[i];
        float wavelength = aq.w;
        // Skip sub-grid waves in vertex displacement (they run analytically in fragment normals!)
        float vertMask = smoothstep(3.5, 16.0, wavelength) * macroFade;
        if (vertMask > 0.001) {
          float k = dk.z;
          float omega = dk.w;
          float a = aq.x * vertMask;
          float q = aq.y;
          float phase = dot(dk.xy, p.xz) * k - omega * uTime + aq.z;
          float s = sin(phase);
          float c = cos(phase);
          disp.x += q * a * dk.x * c;
          disp.z += q * a * dk.y * c;
          disp.y += a * s;
        }
      }
    }

    vec3 wp = p + disp;
    vWorldPos = wp;
    vec4 clipPos = projectionMatrix * viewMatrix * vec4(wp, 1.0);
    vClipZ = clipPos.z;
    gl_Position = clipPos;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  precision highp float;

  in vec3 vWorldPos;
  in vec3 vUndisplaced;
  in float vClipZ;
  out vec4 fragColor;

  uniform sampler2D uSceneColor;
  uniform sampler2D uSceneDepth;
  uniform sampler2D uTerrainHeightTex;
  uniform vec2 uResolution;
  uniform vec3 uCameraPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uNear;
  uniform float uFar;
  uniform float uExposure;
  uniform mat4 uViewMatrix;
  uniform mat4 uProjMatrix;
  uniform mat4 uInvProjMatrix;
  uniform int uOceanEnabled;
  uniform int uSsrEnabled;
  uniform int uSsrSteps;
  uniform vec4 uWaveDirK[30];
  uniform vec4 uWaveAmpQP[30];

  ${SKY_EVAL_GLSL}
  ${ACES_TONEMAP_GLSL}

  float linearizeDepth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-4);
  }

  float sampleTerrainHeight(vec2 xz) {
    vec2 uv = (xz + ${TERRAIN_HALF.toFixed(1)}) / ${TERRAIN_SIZE.toFixed(1)};
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return -90.0;
    vec2 rg = texture(uTerrainHeightTex, uv).rg;
    float norm = (rg.r * 256.0 + rg.g) / 257.0;
    return norm * 1100.0 - 180.0;
  }

  // Analytical 30-wave Gerstner surface normal + Jacobian crest compression for whitecap foam
  void evaluateWaves(vec2 xz, float dist, out vec3 normal, out float foamCrest) {
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 bitangent = vec3(0.0, 0.0, 1.0);
    float jxx = 1.0;
    float jzz = 1.0;
    float jxz = 0.0;

    if (uOceanEnabled == 1) {
      for (int i = 0; i < 30; i++) {
        vec4 dk = uWaveDirK[i];
        vec4 aq = uWaveAmpQP[i];
        float wl = aq.w;
        // Nyquist fade per wavelength based on camera distance (zero shimmering horizon noise!)
        float fade = 1.0 - smoothstep(wl * 42.0 + 380.0, wl * 110.0 + 1100.0, dist);
        if (fade < 0.01) continue;

        float k = dk.z;
        float omega = dk.w;
        float a = aq.x * fade;
        float q = aq.y;
        float wa = k * a;
        float phase = dot(dk.xy, xz) * k - omega * uTime + aq.z;
        float s = sin(phase);
        float c = cos(phase);

        tangent += vec3(
          -q * dk.x * dk.x * wa * s,
          dk.x * wa * c,
          -q * dk.x * dk.y * wa * s
        );
        bitangent += vec3(
          -q * dk.x * dk.y * wa * s,
          dk.y * wa * c,
          -q * dk.y * dk.y * wa * s
        );

        jxx -= q * dk.x * dk.x * wa * s;
        jzz -= q * dk.y * dk.y * wa * s;
        jxz -= q * dk.x * dk.y * wa * s;
      }
    }

    normal = normalize(cross(bitangent, tangent));
    float jacobian = jxx * jzz - jxz * jxz;
    foamCrest = clamp((0.68 - jacobian) * 2.25, 0.0, 1.0);
  }

  vec3 viewPosFromDepth(vec2 uv, float depth) {
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 vp = uInvProjMatrix * ndc;
    return vp.xyz / vp.w;
  }

  // Screen-Space Reflection ray marcher with binary hit refinement & smooth border fade
  bool traceSSR(vec3 worldPos, vec3 reflWorldDir, out vec3 reflColor, out float confidence) {
    reflColor = vec3(0.0);
    confidence = 0.0;
    if (uSsrEnabled == 0 || uSsrSteps <= 0) return false;

    vec3 startView = (uViewMatrix * vec4(worldPos, 1.0)).xyz;
    vec3 dirView = normalize(mat3(uViewMatrix) * reflWorldDir);
    if (dirView.z > 0.25) return false; // ray heading behind camera

    float distCam = length(startView);
    float stepSize = clamp(distCam * 0.045, 9.0, 62.0);
    vec3 p = startView + dirView * (stepSize * 0.6);

    float prevDiff = -1.0;
    vec3 prevP = startView;

    for (int i = 0; i < 32; i++) {
      if (i >= uSsrSteps) break;
      p += dirView * stepSize;
      stepSize *= 1.11;

      vec4 proj = uProjMatrix * vec4(p, 1.0);
      if (proj.w <= 0.001) break;
      vec2 uv = (proj.xy / proj.w) * 0.5 + 0.5;
      if (uv.x < 0.005 || uv.x > 0.995 || uv.y < 0.005 || uv.y > 0.995) break;

      float rawSceneD = texture(uSceneDepth, uv).r;
      if (rawSceneD >= 0.9999) {
        prevP = p;
        continue;
      }

      float sceneZ = -viewPosFromDepth(uv, rawSceneD).z;
      float rayZ = -p.z;
      float diff = rayZ - sceneZ;

      float maxThickness = 35.0 + rayZ * 0.14;
      if (diff > 0.0 && diff < maxThickness) {
        // Binary refinement (4 steps) for crisp skyscraper & cliff edges
        vec3 lo = prevP;
        vec3 hi = p;
        vec2 hitUv = uv;
        for (int b = 0; b < 4; b++) {
          vec3 mid = (lo + hi) * 0.5;
          vec4 mp = uProjMatrix * vec4(mid, 1.0);
          vec2 muv = (mp.xy / mp.w) * 0.5 + 0.5;
          float md = texture(uSceneDepth, clamp(muv, 0.001, 0.999)).r;
          float mSceneZ = -viewPosFromDepth(muv, md).z;
          if (-mid.z > mSceneZ) {
            hi = mid;
            hitUv = muv;
          } else {
            lo = mid;
          }
        }

        // Reject hits behind near edge or near frame border smoothly
        vec2 edgeFadeXY = smoothstep(0.0, 0.10, hitUv) * (1.0 - smoothstep(0.90, 1.0, hitUv));
        float edgeFade = edgeFadeXY.x * edgeFadeXY.y;
        float distFade = 1.0 - smoothstep(3200.0, 9000.0, rayZ);
        confidence = edgeFade * distFade;
        if (confidence > 0.01) {
          reflColor = texture(uSceneColor, hitUv).rgb;
          return true;
        }
        break;
      }

      prevP = p;
      prevDiff = diff;
    }

    return false;
  }

  void main() {
    vec2 screenUv = gl_FragCoord.xy / uResolution;
    float rawSceneDepth = texture(uSceneDepth, screenUv).r;

    // Explicit depth test against offscreen Pass 1 (keeps cliffs, city, jet, missiles crisp!)
    if (rawSceneDepth < gl_FragCoord.z) {
      discard;
    }

    float waterLinDepth = linearizeDepth(gl_FragCoord.z);
    float sceneLinDepth = linearizeDepth(rawSceneDepth);
    float thickness = max(0.0, sceneLinDepth - waterLinDepth);

    vec3 viewVec = uCameraPos - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 1e-4);
    vec3 sunDir = normalize(uSunDir);

    // 30-wave analytical Gerstner normal + Jacobian foam
    vec3 N;
    float foamCrest;
    evaluateWaves(vUndisplaced.xz, dist, N, foamCrest);

    // Slight gentle micro-ripple normal breakup close to water
    float microFade = 1.0 - smoothstep(200.0, 1800.0, dist);
    if (uOceanEnabled == 1 && microFade > 0.01) {
      float m1 = sin(vUndisplaced.x * 1.45 + vUndisplaced.z * 0.9 + uTime * 3.1);
      float m2 = cos(vUndisplaced.x * 0.85 - vUndisplaced.z * 1.7 - uTime * 2.7);
      N = normalize(N + vec3(m1 * 0.025, 0.0, m2 * 0.025) * microFade);
    }

    // Terrain-based true shoreline depth
    float terrainH = sampleTerrainHeight(vWorldPos.xz);
    float waterDepth = max(0.0, vWorldPos.y - terrainH);

    // Schlick Fresnel (water IOR ~1.333 => F0 = 0.02)
    float NdotV = max(dot(N, V), 0.0);
    float fresnel = clamp(0.02 + 0.98 * pow(max(1.0 - NdotV, 1e-4), 5.0), 0.02, 0.96);

    // Reflection direction (clamped slightly above horizon for graceful sky mirroring)
    vec3 reflDir = reflect(-V, N);
    if (reflDir.y < 0.015) reflDir.y = 0.015;
    reflDir = normalize(reflDir);

    // Sky map fallback evaluation matching sky dome 100%
    vec3 skyFallback = evaluateGoldenHourSky(reflDir, sunDir, uTime);

    // Screen-Space Reflections with wave distortion & sky fallback!
    vec3 ssrCol;
    float ssrConf;
    vec3 reflection = skyFallback;
    if (traceSSR(vWorldPos, reflDir, ssrCol, ssrConf)) {
      reflection = mix(skyFallback, ssrCol, ssrConf);
    }

    // Underwater refraction tint & coastal shallow turquoise absorption
    vec2 refrOffset = N.xz * 0.012 * clamp(thickness / 24.0, 0.0, 1.0);
    vec2 refrUv = clamp(screenUv + refrOffset, 0.001, 0.999);
    vec3 sceneBehind = texture(uSceneColor, refrUv).rgb;
    float absorb = 1.0 - exp(-min(thickness, waterDepth * 2.2) * 0.068);
    vec3 shallowCol = vec3(0.04, 0.24, 0.29);
    vec3 deepCol = vec3(0.008, 0.036, 0.075);

    // Darken ocean dramatically under the northern storm front
    float stormMask = smoothstep(-2150.0, -3500.0, vWorldPos.z) * smoothstep(-3800.0, -2400.0, vWorldPos.x) * smoothstep(3200.0, 1750.0, vWorldPos.x);
    deepCol = mix(deepCol, vec3(0.006, 0.014, 0.028), stormMask * 0.72);
    reflection = mix(reflection, reflection * 0.42, stormMask * 0.65);

    vec3 bodyCol = mix(sceneBehind * vec3(0.55, 0.85, 0.90), mix(shallowCol, deepCol, clamp(waterDepth / 45.0, 0.0, 1.0)), absorb);

    // Subsurface sunlight scattering glowing warm green-gold through thin wave crests!
    float sss = pow(max(dot(V, -sunDir + N * 0.65), 1e-4), 3.0) * smoothstep(0.5, 3.8, vWorldPos.y) * (1.0 - stormMask * 0.6);
    bodyCol += vec3(0.08, 0.34, 0.28) * sss * 0.55;

    vec3 col = mix(bodyCol, reflection, fresnel * 0.92 + 0.06);

    // Crisp sun glitter specular highlight across wave facets
    vec3 halfVec = normalize(V + sunDir);
    float specTight = pow(max(dot(N, halfVec), 1e-4), 220.0) * 3.8;
    float specBroad = pow(max(dot(N, halfVec), 1e-4), 28.0) * 0.32;
    col += vec3(1.4, 0.88, 0.46) * (specTight + specBroad) * (1.0 - stormMask * 0.55);

    // Foam: Jacobian wave whitecaps + rolling shoreline surf bands
    float surfNoise = skyFbm(vUndisplaced.xz * 0.085 + vec2(uTime * 0.14, -uTime * 0.11));
    float shoreBand = smoothstep(11.0, 0.4, waterDepth) * (0.45 + 0.55 * sin(waterDepth * 1.45 - uTime * 2.6 + surfNoise * 4.5));
    float foamMask = clamp(foamCrest * smoothstep(0.25, 0.72, surfNoise + 0.22) * 0.95 + shoreBand * 0.85, 0.0, 1.0);
    // Crisp soft foam near contact with seawall/cliffs
    foamMask = max(foamMask, smoothstep(5.5, 0.3, thickness) * 0.72);
    vec3 foamLit = mix(vec3(0.32, 0.38, 0.46), vec3(1.05, 0.82, 0.62), max(dot(N, sunDir), 0.0) * 0.75 + 0.25);
    col = mix(col, foamLit, foamMask * 0.82);

    // Aerial perspective haze matching golden-hour sky horizon
    vec3 fragDir = normalize(vWorldPos - uCameraPos);
    float mu = max(dot(fragDir, sunDir), 1e-4);
    vec3 fogColor = mix(vec3(0.42, 0.36, 0.48), vec3(1.05, 0.50, 0.22), pow(mu, 1.75) * 0.78 + 0.22);
    fogColor = mix(fogColor, vec3(0.09, 0.11, 0.16), stormMask * 0.55);
    float fogFactor = 1.0 - exp(-pow(max(dist * 0.00009, 1e-4), 1.32));
    col = mix(col, fogColor, clamp(fogFactor, 0.0, 0.96));

    // Unified ACES Filmic tone map + sRGB encoding matching blit pass
    fragColor = vec4(linearToSRGB(acesFilm(col * uExposure)), 1.0);
  }
`;

/**
 * Builds a radial-density ocean grid (very dense near jet, stretching smoothly to 22km horizon)
 */
function buildAdaptiveOceanGeometry(segs = 176, maxRadius = 21000) {
  const geo = new THREE.PlaneGeometry(2, 2, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i); // -1..1
    const uz = pos.getZ(i); // -1..1
    // Exponential radial stretch keeps ~4-8m vertices right under camera while reaching 21km!
    const ax = Math.sign(ux) * Math.pow(Math.abs(ux), 2.35) * maxRadius;
    const az = Math.sign(uz) * Math.pow(Math.abs(uz), 2.35) * maxRadius;
    pos.setXYZ(i, ax, 0, az);
  }
  pos.needsUpdate = true;
  return geo;
}

export function createOceanSystem(renderer, camera) {
  const waveData = buildGerstnerWaves();
  const terrainHeightTex = buildTerrainHeightTexture();

  // Offscreen render target for Pass 1 (scene color + hardware DepthTexture for SSR)
  const w = Math.max(2, Math.floor(window.innerWidth * renderer.getPixelRatio()));
  const h = Math.max(2, Math.floor(window.innerHeight * renderer.getPixelRatio()));

  const depthTex = new THREE.DepthTexture(w, h);
  depthTex.format = THREE.DepthFormat;
  depthTex.type = THREE.UnsignedIntType;

  const sceneRT = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    depthTexture: depthTex,
    stencilBuffer: false,
  });

  // Fullscreen blit scene (draws Pass 1 linear HDR color through ACES -> sRGB)
  const blitScene = new THREE.Scene();
  const blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const blitGeo = new THREE.PlaneGeometry(2, 2);
  const blitMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: BLIT_VERT,
    fragmentShader: BLIT_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uSceneColor: { value: sceneRT.texture },
      uExposure: { value: 1.05 },
    },
  });
  blitScene.add(new THREE.Mesh(blitGeo, blitMat));

  // Ocean overlay scene (renders right after blit, using explicit depth compare against uSceneDepth)
  const oceanScene = new THREE.Scene();
  const oceanGeo = buildAdaptiveOceanGeometry(176, 21000);
  const oceanMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uSceneColor: { value: sceneRT.texture },
      uSceneDepth: { value: sceneRT.depthTexture },
      uTerrainHeightTex: { value: terrainHeightTex },
      uResolution: { value: new THREE.Vector2(w, h) },
      uCameraPos: { value: new THREE.Vector3() },
      uSunDir: { value: SUN_DIRECTION.clone() },
      uTime: { value: 0 },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uExposure: { value: 1.05 },
      uViewMatrix: { value: new THREE.Matrix4() },
      uProjMatrix: { value: new THREE.Matrix4() },
      uInvProjMatrix: { value: new THREE.Matrix4() },
      uOceanEnabled: { value: 1 },
      uSsrEnabled: { value: 1 },
      uSsrSteps: { value: 28 },
      uWaveDirK: { value: waveData.dirK },
      uWaveAmpQP: { value: waveData.ampQP },
    },
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.frustumCulled = false;
  oceanScene.add(oceanMesh);

  return {
    sceneRT,
    waveData,
    setSize(pixelW, pixelH) {
      const rw = Math.max(2, Math.round(pixelW));
      const rh = Math.max(2, Math.round(pixelH));
      sceneRT.setSize(rw, rh);
      oceanMat.uniforms.uResolution.value.set(rw, rh);
    },
    configure({ oceanEnabled, ssrEnabled, qualityPreset }) {
      oceanMat.uniforms.uOceanEnabled.value = oceanEnabled ? 1 : 0;
      oceanMat.uniforms.uSsrEnabled.value = ssrEnabled ? 1 : 0;
      oceanMat.uniforms.uSsrSteps.value = qualityPreset === 'low' ? 0 : qualityPreset === 'medium' ? 16 : 28;
    },
    /**
     * Two-pass render:
     * 1) Render opaque/additive world (sky, terrain, city, jets, particles) into sceneRT
     * 2) Blit sceneRT to default framebuffer with unified ACES tone map + sRGB
     * 3) Render 30-wave Gerstner ocean on top with real SSR ray-marching & sky fallback
     */
    renderFrame(scene, activeCamera, timeSec) {
      activeCamera.updateMatrixWorld();

      // Pass 1: World -> offscreen linear HDR RT + DepthTexture
      renderer.setRenderTarget(sceneRT);
      renderer.clear();
      renderer.render(scene, activeCamera);

      // Update ocean uniforms
      oceanMat.uniforms.uCameraPos.value.copy(activeCamera.position);
      oceanMat.uniforms.uTime.value = timeSec;
      oceanMat.uniforms.uNear.value = activeCamera.near;
      oceanMat.uniforms.uFar.value = activeCamera.far;
      oceanMat.uniforms.uViewMatrix.value.copy(activeCamera.matrixWorldInverse);
      oceanMat.uniforms.uProjMatrix.value.copy(activeCamera.projectionMatrix);
      oceanMat.uniforms.uInvProjMatrix.value.copy(activeCamera.projectionMatrixInverse);

      // Pass 2: Blit sceneRT -> screen, then Ocean overlay -> screen (without clearing!)
      renderer.setRenderTarget(null);
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clear();
      renderer.render(blitScene, blitCam);
      renderer.render(oceanScene, activeCamera);
      renderer.autoClear = prevAutoClear;
    },
    dispose() {
      sceneRT.dispose();
      depthTex.dispose();
      terrainHeightTex.dispose();
      blitGeo.dispose();
      blitMat.dispose();
      oceanGeo.dispose();
      oceanMat.dispose();
    },
  };
}
