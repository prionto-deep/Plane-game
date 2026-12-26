import * as THREE from 'three';

/**
 * GPU-simulated Fire, Smoke, Flare & Spark Particle System.
 * - Uses a circular ring-buffer of InstancedBufferAttributes; birth state is uploaded once per emit.
 * - Vertex shader computes drag, buoyancy, 3D curl-like turbulence advection, expansion, and rotation on GPU!
 * - Fragment shader renders soft billowing fBM alpha clouds (zero squares or cubes!) using
 *   premultiplied alpha so blazing WHITE-HOT -> YELLOW -> ORANGE -> EMBER FIRE cools seamlessly
 *   into dark billowing SMOKE in a SINGLE draw call!
 */

const MAX_PARTICLES = 5000;

// Particle types
export const PTYPE_FIRE_SMOKE = 0; // Explosion fireball cooling into dark rolling smoke
export const PTYPE_SMOKE = 1;      // Missile contrail / damage dark smoke
export const PTYPE_AB_SPARK = 2;   // Afterburner exhaust plasma / shock wisps
export const PTYPE_FLARE = 3;      // White-hot blinding flare core + ember sparks
export const PTYPE_SPLASH = 4;     // Ocean water spray plume

const PARTICLE_VERT = /* glsl */ `
  in vec3 aBirthPos;
  in vec3 aBirthVel;
  in vec4 aParams;   // x = birthTime, y = life, z = sizeStart, w = sizeEnd
  in vec2 aMeta;     // x = type, y = seed

  uniform float uTime;

  out vec2 vUv;
  out float vAge;
  out float vType;
  out float vSeed;

  // Deterministic smooth trig turbulence (fast GPU 3D curl-like drift)
  vec3 turbulence(vec3 p, float t, float seed) {
    return vec3(
      sin(p.y * 0.09 + t * 2.1 + seed * 13.7) * cos(p.z * 0.08 - t * 1.4),
      cos(p.x * 0.09 - t * 1.9 + seed * 7.3) * sin(p.z * 0.09 + t * 1.7),
      sin(p.x * 0.08 + t * 1.6 - seed * 19.1) * cos(p.y * 0.09 + t * 1.2)
    );
  }

  void main() {
    float birthTime = aParams.x;
    float life = max(aParams.y, 0.001);
    float rawAge = uTime - birthTime;

    if (rawAge < 0.0 || rawAge >= life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAge = 1.0;
      return;
    }

    float ageNorm = clamp(rawAge / life, 0.0, 1.0);
    float pType = aMeta.x;
    float seed = aMeta.y;

    // Closed-form GPU drag integration: x(t) = x0 + v0 * (1 - exp(-k*t)) / k
    float dragK = pType == 1.0 ? 1.8 : pType == 2.0 ? 3.2 : pType == 3.0 ? 0.9 : 1.4;
    float dragDisp = (1.0 - exp(-dragK * rawAge)) / dragK;

    // Buoyancy (hot fire/smoke rises!) & gravity (flares/splash arc downward)
    float accelY = 0.0;
    if (pType == 0.0) accelY = 14.5 * (1.0 - ageNorm * 0.45);
    else if (pType == 1.0) accelY = 5.2;
    else if (pType == 3.0) accelY = -12.0;
    else if (pType == 4.0) accelY = -18.0;

    vec3 pos = aBirthPos + aBirthVel * dragDisp;
    pos.y += 0.5 * accelY * rawAge * rawAge;

    // GPU turbulence advection scaled by age so smoke billows organically
    float turbAmp = pType == 0.0 ? 14.0 : pType == 1.0 ? 6.5 : pType == 4.0 ? 5.0 : 2.2;
    pos += turbulence(pos, uTime, seed) * turbAmp * pow(max(ageNorm, 1e-4), 1.25);

    // Particle size expansion over lifetime
    float size = mix(aParams.z, aParams.w, pow(max(ageNorm, 1e-4), 0.72));

    // Rotate billboard softly in screen plane
    float rot = seed * 6.28318 + rawAge * (seed - 0.5) * (pType == 2.0 ? 4.0 : 1.2);
    float sr = sin(rot);
    float cr = cos(rot);
    vec2 corner = vec2(
      position.x * cr - position.y * sr,
      position.x * sr + position.y * cr
    ) * size;

    // True camera-facing billboard in view space (zero quad distortion!)
    vec4 mvCenter = modelViewMatrix * vec4(pos, 1.0);
    mvCenter.xy += corner;

    gl_Position = projectionMatrix * mvCenter;
    vUv = uv;
    vAge = ageNorm;
    vType = pType;
    vSeed = seed;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  precision highp float;

  in vec2 vUv;
  in float vAge;
  in float vType;
  in float vSeed;
  out vec4 fragColor;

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

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float r = length(centered);
    if (r >= 1.0) discard;

    // Soft organic turbulent mask (completely hides billboard edges!)
    vec2 noiseUv = centered * 1.9 + vec2(vSeed * 19.3, vSeed * 7.7) + vec2(0.0, -vAge * 1.4);
    float n = fbm3(noiseUv);
    float radial = smoothstep(1.0, 0.14, r + (n - 0.5) * 0.42);
    float lifeFade = smoothstep(0.0, 0.06, vAge) * smoothstep(1.0, 0.52, vAge);

    vec3 col = vec3(0.0);
    float alpha = 0.0;

    if (vType < 0.5) {
      // FIRE -> COOLING SMOKE (Explosion / Damage fireball)
      // Blackbody thermal ramp: white-hot -> gold -> orange -> crimson ember -> dark soot!
      float heat = clamp(1.0 - vAge * 1.95 + (n - 0.45) * 0.5, 0.0, 1.0);
      vec3 darkSmoke = mix(vec3(0.06, 0.055, 0.055), vec3(0.24, 0.19, 0.16), smoothstep(0.1, 0.9, vUv.y));
      vec3 emberRed = vec3(1.5, 0.22, 0.04);
      vec3 orange = vec3(2.8, 0.92, 0.14);
      vec3 whiteHot = vec3(5.2, 4.4, 3.0);

      vec3 fireCol = mix(emberRed, orange, smoothstep(0.05, 0.5, heat));
      fireCol = mix(fireCol, whiteHot, smoothstep(0.55, 0.98, heat));

      float isFire = smoothstep(0.18, 0.55, heat) * (1.0 - smoothstep(0.32, 0.65, vAge));
      col = mix(darkSmoke, fireCol, isFire);
      // Premultiplied alpha: fire glows additively (low alpha, bright RGB), smoke absorbs opaquely!
      float outAlpha = radial * lifeFade * mix(0.68, 0.28, isFire);
      fragColor = vec4(col * radial * lifeFade * mix(0.68, 1.0, isFire), outAlpha);
      return;
    } else if (vType < 1.5) {
      // MISSILE & DAMAGE SMOKE TRAIL
      float lit = smoothstep(-0.6, 0.85, centered.y * 0.7 - centered.x * 0.4);
      vec3 smokeShade = mix(vec3(0.20, 0.20, 0.22), vec3(0.82, 0.68, 0.54), lit * 0.75 + 0.15);
      // Tiny hot ember core only near birth
      float birthGlow = (1.0 - smoothstep(0.0, 0.14, vAge)) * smoothstep(0.7, 0.0, r);
      col = mix(smokeShade, vec3(2.6, 1.25, 0.35), birthGlow * 0.8);
      alpha = radial * lifeFade * mix(0.52, 0.32, vAge);
      fragColor = vec4(col * alpha, alpha);
      return;
    } else if (vType < 2.5) {
      // AFTERBURNER PLASMA WISPS
      float core = smoothstep(0.85, 0.0, r);
      vec3 abCol = mix(vec3(2.4, 0.72, 0.12), vec3(2.8, 3.8, 5.2), smoothstep(0.0, 0.45, core * (1.0 - vAge)));
      float a = core * (1.0 - vAge) * 0.55;
      // Pure additive contribution via premultiplied alpha (rgb > 0, alpha near 0)
      fragColor = vec4(abCol * a, a * 0.22);
      return;
    } else if (vType < 3.5) {
      // BLINDING FLARE (white-hot magnesium glow + crisp star burst)
      float core = pow(max(1.0 - r, 1e-4), 2.4);
      vec3 flareCol = mix(vec3(3.4, 1.8, 0.55), vec3(6.8, 6.2, 5.0), smoothstep(0.25, 0.9, core));
      float a = core * (1.0 - vAge * 0.75);
      fragColor = vec4(flareCol * a, a * 0.28);
      return;
    } else {
      // WATER SPLASH SPRAY
      vec3 sprayCol = mix(vec3(0.45, 0.58, 0.68), vec3(1.1, 0.95, 0.82), smoothstep(-0.3, 0.7, vUv.y));
      alpha = radial * lifeFade * 0.58;
      fragColor = vec4(sprayCol * alpha, alpha);
      return;
    }
  }
`;

export function createGpuParticles() {
  const baseQuad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = baseQuad.index;
  geo.attributes.position = baseQuad.attributes.position;
  geo.attributes.uv = baseQuad.attributes.uv;

  const birthPosArr = new Float32Array(MAX_PARTICLES * 3);
  const birthVelArr = new Float32Array(MAX_PARTICLES * 3);
  const paramsArr = new Float32Array(MAX_PARTICLES * 4);
  const metaArr = new Float32Array(MAX_PARTICLES * 2);

  // Initialize dead particles far in the past
  for (let i = 0; i < MAX_PARTICLES; i++) {
    paramsArr[i * 4] = -999;
    paramsArr[i * 4 + 1] = 0.001;
  }

  const birthPosAttr = new THREE.InstancedBufferAttribute(birthPosArr, 3);
  const birthVelAttr = new THREE.InstancedBufferAttribute(birthVelArr, 3);
  const paramsAttr = new THREE.InstancedBufferAttribute(paramsArr, 4);
  const metaAttr = new THREE.InstancedBufferAttribute(metaArr, 2);

  birthPosAttr.setUsage(THREE.DynamicDrawUsage);
  birthVelAttr.setUsage(THREE.DynamicDrawUsage);
  paramsAttr.setUsage(THREE.DynamicDrawUsage);
  metaAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute('aBirthPos', birthPosAttr);
  geo.setAttribute('aBirthVel', birthVelAttr);
  geo.setAttribute('aParams', paramsAttr);
  geo.setAttribute('aMeta', metaAttr);
  geo.instanceCount = MAX_PARTICLES;

  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTime: { value: 0 },
    },
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;

  let cursor = 0;
  let dirty = false;
  let enabled = true;

  function emit(x, y, z, vx, vy, vz, life, sizeStart, sizeEnd, type) {
    if (!enabled) return;
    const i = cursor;
    cursor = (cursor + 1) % MAX_PARTICLES;

    const i3 = i * 3;
    birthPosArr[i3] = x;
    birthPosArr[i3 + 1] = y;
    birthPosArr[i3 + 2] = z;

    birthVelArr[i3] = vx;
    birthVelArr[i3 + 1] = vy;
    birthVelArr[i3 + 2] = vz;

    const i4 = i * 4;
    paramsArr[i4] = mat.uniforms.uTime.value;
    paramsArr[i4 + 1] = life;
    paramsArr[i4 + 2] = sizeStart;
    paramsArr[i4 + 3] = sizeEnd;

    const i2 = i * 2;
    metaArr[i2] = type;
    metaArr[i2 + 1] = Math.random();

    dirty = true;
  }

  function emitExplosion(pos, scale = 1.0) {
    if (!enabled) return;
    const count = Math.min(72, Math.round(46 * scale));
    for (let i = 0; i < count; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const spd = (18 + Math.random() * 68) * scale;
      const vx = Math.sin(ph) * Math.cos(th) * spd;
      const vy = Math.abs(Math.cos(ph)) * spd * 0.9 + 8;
      const vz = Math.sin(ph) * Math.sin(th) * spd;
      const life = (1.6 + Math.random() * 2.8) * Math.sqrt(scale);
      const s0 = (5 + Math.random() * 11) * scale;
      const s1 = (24 + Math.random() * 34) * scale;
      emit(
        pos.x + (Math.random() - 0.5) * 4 * scale,
        pos.y + (Math.random() - 0.5) * 4 * scale,
        pos.z + (Math.random() - 0.5) * 4 * scale,
        vx, vy, vz, life, s0, s1, PTYPE_FIRE_SMOKE
      );
    }
    // Blinding flash burst core
    for (let i = 0; i < 6; i++) {
      emit(pos.x, pos.y, pos.z, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, 0.35 + Math.random() * 0.25, 22 * scale, 58 * scale, PTYPE_FLARE);
    }
  }

  function emitHitSparks(pos) {
    if (!enabled) return;
    for (let i = 0; i < 12; i++) {
      emit(
        pos.x, pos.y, pos.z,
        (Math.random() - 0.5) * 85,
        (Math.random() - 0.5) * 85,
        (Math.random() - 0.5) * 85,
        0.35 + Math.random() * 0.45,
        2.6, 8.0, PTYPE_FIRE_SMOKE
      );
    }
  }

  function emitSplash(pos) {
    if (!enabled) return;
    for (let i = 0; i < 16; i++) {
      emit(
        pos.x + (Math.random() - 0.5) * 6,
        Math.max(0.5, pos.y),
        pos.z + (Math.random() - 0.5) * 6,
        (Math.random() - 0.5) * 24,
        26 + Math.random() * 38,
        (Math.random() - 0.5) * 24,
        1.1 + Math.random() * 0.8,
        4.5, 20.0, PTYPE_SPLASH
      );
    }
  }

  return {
    mesh,
    emit,
    emitExplosion,
    emitHitSparks,
    emitSplash,
    setEnabled(flag) {
      enabled = Boolean(flag);
      mesh.visible = enabled;
    },
    update(timeSec) {
      mat.uniforms.uTime.value = timeSec;
      if (dirty) {
        birthPosAttr.needsUpdate = true;
        birthVelAttr.needsUpdate = true;
        paramsAttr.needsUpdate = true;
        metaAttr.needsUpdate = true;
        dirty = false;
      }
    },
    clear() {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        paramsArr[i * 4] = -999;
      }
      paramsAttr.needsUpdate = true;
      dirty = false;
    },
    dispose() {
      baseQuad.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
