import * as THREE from 'three';
import { SUN_DIRECTION } from './constants.js';

/**
 * Shared GLSL golden-hour sky evaluation used by BOTH the sky dome AND
 * the Ocean SSR sky-map fallback so reflections match the sky 100%.
 */
export const SKY_EVAL_GLSL = /* glsl */ `
  float skyHash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float skyNoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(skyHash21(i), skyHash21(i + vec2(1.0, 0.0)), u.x),
      mix(skyHash21(i + vec2(0.0, 1.0)), skyHash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float skyFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * skyNoise2(p);
      p = rot * p * 2.07;
      a *= 0.5;
    }
    return v;
  }

  vec3 evaluateGoldenHourSky(vec3 dir, vec3 sunDir, float timeSec) {
    dir = normalize(dir);
    sunDir = normalize(sunDir);

    float elev = dir.y;
    float h = max(clamp(elev, 0.0, 1.0), 1e-4);
    float mu = max(dot(dir, sunDir), 1e-4);

    // Linear HDR golden-hour sky palette
    vec3 zenith = vec3(0.032, 0.088, 0.25);
    vec3 midSky = vec3(0.14, 0.22, 0.42);
    vec3 horizon = vec3(0.95, 0.40, 0.14);
    vec3 sunHorizon = vec3(1.55, 0.62, 0.18);

    vec3 col = mix(horizon, midSky, pow(h, 0.36));
    col = mix(col, zenith, pow(h, 0.92));

    float horizonBand = exp(-abs(elev) * 6.5);
    col = mix(col, sunHorizon, horizonBand * pow(mu, 1.8) * 0.72);

    // Storm bank mood tint toward North horizon (hinting Phase 5 volumetric storm clouds)
    float stormAzimuth = smoothstep(-0.15, -0.82, dir.z) * smoothstep(0.45, 0.0, abs(elev - 0.14));
    col = mix(col, vec3(0.07, 0.09, 0.14), stormAzimuth * 0.48);

    // Mie forward-scattering glow halo
    float mieWide = pow(mu, 6.5) * 0.48;
    float mieTight = pow(mu, 84.0) * 1.45;
    col += vec3(1.15, 0.56, 0.20) * mieWide * (0.45 + 0.55 * horizonBand);
    col += vec3(1.4, 0.92, 0.48) * mieTight;

    // Crisp solar disc
    float sunDisc = smoothstep(0.99935, 0.99972, dot(dir, sunDir));
    col += vec3(10.0, 7.6, 4.2) * sunDisc;

    // Subtle golden cirrus wisps
    if (elev > 0.035) {
      vec2 cloudUv = dir.xz / (elev + 0.15) * 0.85 + vec2(timeSec * 0.0022, -timeSec * 0.0011);
      float wisp = skyFbm(cloudUv * vec2(1.1, 2.2));
      float wispMask = smoothstep(0.54, 0.80, wisp) * smoothstep(0.035, 0.24, elev) * (1.0 - smoothstep(0.52, 0.94, elev));
      vec3 cirrusCol = mix(vec3(0.42, 0.36, 0.44), vec3(1.25, 0.68, 0.32), pow(mu, 1.5) * 0.85 + 0.15);
      col = mix(col, cirrusCol, wispMask * 0.38);
    }

    if (elev < 0.0) {
      float below = clamp(-elev * 5.0, 0.0, 1.0);
      vec3 groundBounce = mix(vec3(0.42, 0.20, 0.11), vec3(0.025, 0.045, 0.08), below);
      col = mix(col, groundBounce, below * 0.88);
    }

    return max(col, vec3(0.0));
  }
`;

const SKY_VERT = /* glsl */ `
  out vec3 vWorldDir;
  void main() {
    vWorldDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;
  in vec3 vWorldDir;
  out vec4 fragColor;
  uniform vec3 uSunDir;
  uniform float uTime;

  ${SKY_EVAL_GLSL}

  void main() {
    vec3 col = evaluateGoldenHourSky(vWorldDir, uSunDir, uTime);
    float dither = (skyHash21(gl_FragCoord.xy) - 0.5) / 512.0;
    fragColor = vec4(max(col + dither, vec3(0.0)), 1.0);
  }
`;

export function createSkyDome() {
  const geo = new THREE.SphereGeometry(28000, 48, 28);
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: SUN_DIRECTION.clone() },
      uTime: { value: 0 },
    },
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;

  return {
    mesh,
    material: mat,
    /**
     * Bakes a crisp golden-hour environment cubemap via PMREMGenerator so
     * metallic PBR jet panels, heat-stained nozzles, and glass canopy catch
     * authentic sliding sky & sun reflections as the jet rolls!
     */
    bakeEnvironment(renderer) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();

      const envScene = new THREE.Scene();
      const envGeo = new THREE.SphereGeometry(100, 40, 24);
      const envMat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uSunDir: { value: SUN_DIRECTION.clone() },
          uTime: { value: 0 },
        },
      });
      const envMesh = new THREE.Mesh(envGeo, envMat);
      envScene.add(envMesh);

      const envRT = pmrem.fromScene(envScene, 0.018);
      envGeo.dispose();
      envMat.dispose();
      pmrem.dispose();
      return envRT;
    },
    update(cameraPos, timeSec) {
      mesh.position.copy(cameraPos);
      mat.uniforms.uTime.value = timeSec;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
