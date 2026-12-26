import * as THREE from 'three';

/**
 * Generates procedural 1024x1024 PBR fighter skin maps entirely in code:
 * - Albedo (tactical stealth-slate splinter camo, bare metal edge panels, orange squadron markings, panel lines, rivets, stencils, grime)
 * - Metalness map (bare metal panels, rivets, leading edges vs satin stealth paint)
 * - Roughness map (gloss-satin paint variation, micro-scratches, oil streaks, worn leading edges)
 * - Tangent-space Normal map derived from height canvas (crisp panel grooves & raised/flush rivet rings)
 */
function createAirframePBRTextures() {
  const S = 1024;

  // Color canvas
  const cCol = document.createElement('canvas');
  cCol.width = S;
  cCol.height = S;
  const ctxC = cCol.getContext('2d');

  // Metalness canvas
  const cMet = document.createElement('canvas');
  cMet.width = S;
  cMet.height = S;
  const ctxM = cMet.getContext('2d');

  // Roughness canvas
  const cRgh = document.createElement('canvas');
  cRgh.width = S;
  cRgh.height = S;
  const ctxR = cRgh.getContext('2d');

  // Height canvas -> normal map
  const cHgt = document.createElement('canvas');
  cHgt.width = S;
  cHgt.height = S;
  const ctxH = cHgt.getContext('2d');

  // Deterministic PRNG
  let seed = 42071;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967295;
  };

  // Base stealth air-superiority blue-grey paint
  ctxC.fillStyle = '#6f7c8a';
  ctxC.fillRect(0, 0, S, S);
  ctxM.fillStyle = '#6e6e6e'; // ~0.43 semi-metallic satin RAM coating
  ctxM.fillRect(0, 0, S, S);
  ctxR.fillStyle = '#5c5c5c'; // ~0.36 smooth satin so sun highlights slide sharply!
  ctxR.fillRect(0, 0, S, S);
  ctxH.fillStyle = '#808080';
  ctxH.fillRect(0, 0, S, S);

  // Subtle tactical splinter camo patches
  const patches = [
    { pts: [[0, 0], [420, 0], [280, 310], [0, 240]], col: '#566270', rgh: '#686868' },
    { pts: [[480, 120], [920, 0], [1024, 380], [640, 410]], col: '#7d8a98', rgh: '#525252' },
    { pts: [[180, 440], [560, 360], [680, 740], [220, 820]], col: '#4a5562', rgh: '#6e6e6e' },
    { pts: [[700, 560], [1024, 480], [1024, 1024], [580, 920]], col: '#637180', rgh: '#595959' },
  ];
  for (const p of patches) {
    ctxC.beginPath();
    ctxR.beginPath();
    p.pts.forEach(([x, y], i) => {
      if (i === 0) { ctxC.moveTo(x, y); ctxR.moveTo(x, y); }
      else { ctxC.lineTo(x, y); ctxR.lineTo(x, y); }
    });
    ctxC.closePath();
    ctxR.closePath();
    ctxC.fillStyle = p.col;
    ctxC.fill();
    ctxR.fillStyle = p.rgh;
    ctxR.fill();
  }

  // Bare brushed aluminum/titanium inspection panels (high metalness, low roughness!)
  const barePanels = [
    [64, 64, 160, 120],
    [544, 64, 180, 110],
    [320, 620, 170, 130],
    [760, 260, 160, 160],
  ];
  for (const [x, y, w, h] of barePanels) {
    const grad = ctxC.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#b5bdc6');
    grad.addColorStop(0.5, '#9ea7b2');
    grad.addColorStop(1, '#c6cdd4');
    ctxC.fillStyle = grad;
    ctxC.fillRect(x, y, w, h);

    ctxM.fillStyle = '#e8e8e8'; // ~0.91 bare metal!
    ctxM.fillRect(x, y, w, h);

    ctxR.fillStyle = '#383838'; // ~0.22 glossy specular sheen!
    ctxR.fillRect(x, y, w, h);
  }

  // Brushed directional airflow streaks & subtle grime
  for (let i = 0; i < 420; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const len = 30 + rand() * 140;
    const alpha = 0.02 + rand() * 0.045;
    const dark = rand() > 0.4;
    ctxC.strokeStyle = dark ? `rgba(22, 26, 32, ${alpha})` : `rgba(220, 230, 242, ${alpha * 0.8})`;
    ctxC.lineWidth = 0.6 + rand() * 1.4;
    ctxC.beginPath();
    ctxC.moveTo(x, y);
    ctxC.lineTo(x, y + len);
    ctxC.stroke();

    ctxR.strokeStyle = dark ? `rgba(170, 170, 170, ${alpha * 2.2})` : `rgba(45, 45, 45, ${alpha * 2.0})`;
    ctxR.beginPath();
    ctxR.moveTo(x, y);
    ctxR.lineTo(x, y + len);
    ctxR.stroke();
  }

  // Fine metallic scratches breaking up paint edges (clearly visible on rolling highlights!)
  for (let i = 0; i < 260; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const ang = (rand() - 0.5) * 0.8 + Math.PI * 0.5;
    const len = 8 + rand() * 34;
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    ctxC.strokeStyle = `rgba(215, 224, 235, ${0.14 + rand() * 0.22})`;
    ctxC.lineWidth = 0.7;
    ctxC.beginPath();
    ctxC.moveTo(x, y);
    ctxC.lineTo(ex, ey);
    ctxC.stroke();

    ctxM.strokeStyle = 'rgba(240, 240, 240, 0.7)';
    ctxM.lineWidth = 0.9;
    ctxM.beginPath();
    ctxM.moveTo(x, y);
    ctxM.lineTo(ex, ey);
    ctxM.stroke();

    ctxR.strokeStyle = 'rgba(40, 40, 40, 0.65)';
    ctxR.lineWidth = 0.9;
    ctxR.beginPath();
    ctxR.moveTo(x, y);
    ctxR.lineTo(ex, ey);
    ctxR.stroke();
  }

  // Crisp recessed aircraft panel lines + flush rivet rows along every panel seam
  const panelXs = [0, 128, 256, 384, 512, 640, 768, 896, 1024];
  const panelYs = [0, 160, 320, 480, 640, 800, 1024];

  ctxC.strokeStyle = 'rgba(20, 26, 32, 0.72)';
  ctxC.lineWidth = 2.0;
  ctxH.strokeStyle = '#323232';
  ctxH.lineWidth = 2.6;
  ctxR.strokeStyle = '#b4b4b4';
  ctxR.lineWidth = 2.4;

  const drawSeam = (x1, y1, x2, y2) => {
    ctxC.beginPath(); ctxC.moveTo(x1, y1); ctxC.lineTo(x2, y2); ctxC.stroke();
    ctxH.beginPath(); ctxH.moveTo(x1, y1); ctxH.lineTo(x2, y2); ctxH.stroke();
    ctxR.beginPath(); ctxR.moveTo(x1, y1); ctxR.lineTo(x2, y2); ctxR.stroke();

    // Oil seepage whisper next to seams
    ctxC.strokeStyle = 'rgba(28, 24, 20, 0.14)';
    ctxC.lineWidth = 8.0;
    ctxC.beginPath(); ctxC.moveTo(x1, y1); ctxC.lineTo(x2, y2); ctxC.stroke();
    ctxC.strokeStyle = 'rgba(20, 26, 32, 0.72)';
    ctxC.lineWidth = 2.0;

    // Rivets along both sides of seam
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const nx = -dy / dist;
    const ny = dx / dist;
    const step = 18;
    for (let d = 10; d < dist - 8; d += step) {
      const bx = x1 + (dx / dist) * d;
      const by = y1 + (dy / dist) * d;
      for (const side of [-6, 6]) {
        const rx = bx + nx * side;
        const ry = by + ny * side;
        ctxC.fillStyle = 'rgba(34, 40, 48, 0.65)';
        ctxC.beginPath(); ctxC.arc(rx, ry, 1.55, 0, Math.PI * 2); ctxC.fill();
        ctxH.fillStyle = '#a8a8a8';
        ctxH.beginPath(); ctxH.arc(rx, ry, 1.8, 0, Math.PI * 2); ctxH.fill();
        ctxH.fillStyle = '#505050';
        ctxH.beginPath(); ctxH.arc(rx, ry, 0.9, 0, Math.PI * 2); ctxH.fill();
        ctxM.fillStyle = '#dcdcdc';
        ctxM.beginPath(); ctxM.arc(rx, ry, 1.6, 0, Math.PI * 2); ctxM.fill();
      }
    }
  };

  for (const x of panelXs) drawSeam(x, 0, x, S);
  for (const y of panelYs) drawSeam(0, y, S, y);

  // Subtle stencil markings & amber warning accents
  ctxC.fillStyle = 'rgba(230, 128, 38, 0.88)';
  ctxC.fillRect(0, 446, S, 24);
  ctxC.fillStyle = 'rgba(235, 240, 246, 0.82)';
  ctxC.font = 'bold 28px monospace';
  ctxC.fillText('STRATOS 01', 155, 245);
  ctxC.font = 'bold 16px monospace';
  ctxC.fillText('NO STEP', 420, 560);
  ctxC.fillText('DANGER JET INTAKE', 680, 195);

  // Build tangent-space normal map from height canvas
  const hData = ctxH.getImageData(0, 0, S, S).data;
  const cNrm = document.createElement('canvas');
  cNrm.width = S;
  cNrm.height = S;
  const ctxN = cNrm.getContext('2d');
  const nImg = ctxN.createImageData(S, S);
  const nd = nImg.data;
  const strength = 2.6;
  for (let y = 0; y < S; y++) {
    const yU = (y - 1 + S) % S;
    const yD = (y + 1) % S;
    for (let x = 0; x < S; x++) {
      const xL = (x - 1 + S) % S;
      const xR = (x + 1) % S;
      const hL = hData[(y * S + xL) * 4] / 255;
      const hR = hData[(y * S + xR) * 4] / 255;
      const hU = hData[(yU * S + x) * 4] / 255;
      const hD = hData[(yD * S + x) * 4] / 255;
      let nx = (hL - hR) * strength;
      let ny = (hU - hD) * strength;
      let nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const o = (y * S + x) * 4;
      nd[o] = Math.round((nx * 0.5 + 0.5) * 255);
      nd[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nd[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nd[o + 3] = 255;
    }
  }
  ctxN.putImageData(nImg, 0, 0);

  const mkTex = (canvas, isColor = false) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };

  return {
    map: mkTex(cCol, true),
    metalnessMap: mkTex(cMet, false),
    roughnessMap: mkTex(cRgh, false),
    normalMap: mkTex(cNrm, false),
  };
}

/**
 * Generates heat-stained titanium/inconel engine nozzle texture (blue-purple-straw-bronze tempering!).
 */
function createHeatStainedNozzleTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0.0, '#3a393c'); // soot base
  grad.addColorStop(0.28, '#4a3d58'); // violet heat tempering
  grad.addColorStop(0.46, '#2f4e78'); // deep titanium blue
  grad.addColorStop(0.65, '#8a6b3c'); // straw bronze
  grad.addColorStop(0.84, '#6b4730'); // burnt copper
  grad.addColorStop(1.0, '#1e1b1b'); // carbon exhaust lip
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Longitudinal nozzle petal seams & rivets
  const petals = 12;
  const pw = S / petals;
  for (let i = 0; i < petals; i++) {
    const x = i * pw;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, 0, pw, S);
    ctx.strokeStyle = 'rgba(10, 10, 14, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, S);
    ctx.stroke();
    ctx.fillStyle = 'rgba(210, 200, 185, 0.65)';
    for (let y = 32; y < S; y += 44) {
      ctx.beginPath(); ctx.arc(x + pw * 0.5, y, 2.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Custom GLSL volumetric Afterburner plume shader with visible oscillating
 * Mach SHOCK DIAMONDS (blue-white inner cores wrapped in incandescent amber-orange!).
 */
const PLUME_VERT = /* glsl */ `
  out vec2 vUv;
  out vec3 vLocalPos;
  out vec3 vNormalView;
  out vec3 vViewDir;

  void main() {
    vUv = uv;
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PLUME_FRAG = /* glsl */ `
  precision highp float;

  in vec2 vUv;
  in vec3 vLocalPos;
  in vec3 vNormalView;
  in vec3 vViewDir;
  out vec4 fragColor;

  uniform float uTime;
  uniform float uThrottle;
  uniform float uAfterburner;

  void main() {
    // vLocalPos.z goes 0 (nozzle exit) -> +1 (plume tail tip)
    float t = clamp(vLocalPos.z, 0.0, 1.0);
    float edgeFade = pow(max(abs(dot(vNormalView, vViewDir)), 1e-4), 1.35);
    float axialFade = smoothstep(0.0, 0.05, t) * pow(max(1.0 - t, 1e-4), 1.45);

    // High-speed exhaust flutter
    float flutter = 0.88 + 0.12 * sin(t * 24.0 - uTime * 78.0);

    // Crisp Mach shock diamonds spaced along exhaust axis during afterburner!
    float diamondWave = pow(max(0.5 + 0.5 * cos(t * 36.0 - uTime * 22.0), 1e-4), 7.5);
    float diamonds = diamondWave * (1.0 - t * 0.85) * smoothstep(0.03, 0.12, t) * uAfterburner;

    vec3 dryCol = vec3(1.8, 0.72, 0.22) * (0.28 + uThrottle * 0.72);
    vec3 abOuter = mix(vec3(2.8, 1.15, 0.22), vec3(1.8, 0.35, 0.08), t);
    vec3 diamondCol = vec3(3.8, 4.4, 6.2); // hot blue-white Mach diamonds!

    vec3 col = mix(dryCol, abOuter, uAfterburner) * (0.65 + 0.35 * flutter);
    col += diamondCol * diamonds * 1.65;

    float alpha = edgeFade * axialFade * (0.22 + uThrottle * 0.34 + uAfterburner * 0.62);
    alpha = clamp(alpha + diamonds * edgeFade * 0.55, 0.0, 1.0);
    fragColor = vec4(col * alpha, alpha);
  }
`;

export function createJetPBRModel() {
  const root = new THREE.Group();
  const pbrTex = createAirframePBRTextures();
  const nozzleTex = createHeatStainedNozzleTexture();

  // Full PBR materials
  const bodyPBR = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pbrTex.map,
    metalness: 0.92,
    metalnessMap: pbrTex.metalnessMap,
    roughness: 1.0,
    roughnessMap: pbrTex.roughnessMap,
    normalMap: pbrTex.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    envMapIntensity: 1.45,
  });

  const trimPBR = new THREE.MeshStandardMaterial({
    color: 0x3b444f,
    metalness: 0.88,
    metalnessMap: pbrTex.metalnessMap,
    roughness: 0.32,
    roughnessMap: pbrTex.roughnessMap,
    normalMap: pbrTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    envMapIntensity: 1.35,
  });

  const bareMetalPBR = new THREE.MeshStandardMaterial({
    color: 0xd0d7de,
    metalness: 0.98,
    roughness: 0.21,
    normalMap: pbrTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    envMapIntensity: 1.85,
  });

  const accentPBR = new THREE.MeshStandardMaterial({
    color: 0xe67a22,
    metalness: 0.35,
    roughness: 0.34,
    normalMap: pbrTex.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    envMapIntensity: 1.15,
  });

  const nozzlePBR = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: nozzleTex,
    metalness: 0.96,
    roughness: 0.26,
    normalMap: pbrTex.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    envMapIntensity: 1.75,
    side: THREE.DoubleSide,
  });

  // Gold-tinted radar-absorbent glass canopy reflecting sky & sun brightly
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x8cc8e6,
    emissive: 0x201808,
    emissiveIntensity: 0.15,
    metalness: 0.22,
    roughness: 0.04,
    transparent: true,
    opacity: 0.48,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 1.0,
    envMapIntensity: 2.3,
  });

  // Fallback matte material when PBR effect toggle is OFF (for clean A/B comparison!)
  const bodyFlat = new THREE.MeshStandardMaterial({ color: 0x626c78, metalness: 0.15, roughness: 0.8 });
  const trimFlat = new THREE.MeshStandardMaterial({ color: 0x2c3239, metalness: 0.15, roughness: 0.82 });
  const nozzleFlat = new THREE.MeshStandardMaterial({ color: 0x353230, metalness: 0.25, roughness: 0.72, side: THREE.DoubleSide });

  const pbrSwaps = [];
  const registerSwap = (mesh, pbrMat, flatMat) => {
    pbrSwaps.push({ mesh, pbrMat, flatMat });
  };

  // --- Sculpted Fuselage Body ---
  const addPart = (geo, mat, pos, rot = [0, 0, 0], flatMat = bodyFlat) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    root.add(m);
    if (mat === bodyPBR || mat === trimPBR || mat === nozzlePBR) {
      registerSwap(m, mat, flatMat);
    }
    return m;
  };

  // Forward cockpit fuselage lofted profile
  const spineGeo = new THREE.CylinderGeometry(0.84, 1.15, 7.6, 12);
  spineGeo.rotateX(Math.PI / 2);
  spineGeo.scale(1.18, 0.56, 1.0);
  addPart(spineGeo, bodyPBR, [0, 0.06, -1.6]);

  // Mid/aft blended lifting body fuselage
  const midGeo = new THREE.BoxGeometry(2.65, 0.82, 7.4);
  addPart(midGeo, bodyPBR, [0, 0.04, 2.0]);

  // Tapered stealth chines flanking fuselage
  const chineShape = new THREE.Shape();
  chineShape.moveTo(0, -4.4);
  chineShape.lineTo(1.15, -1.2);
  chineShape.lineTo(1.58, 3.6);
  chineShape.lineTo(0, 3.6);
  chineShape.closePath();
  const chineGeo = new THREE.ExtrudeGeometry(chineShape, { depth: 0.24, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.09, bevelSegments: 2 });
  chineGeo.rotateX(Math.PI / 2);
  const chineR = addPart(chineGeo, bodyPBR, [0.75, 0.04, 0.65]);
  const chineL = addPart(chineGeo, bodyPBR, [-0.75, 0.04, 0.65]);
  chineL.scale.x = -1;

  // Sleek radar nose cone + bare titanium pitot probe
  const noseGeo = new THREE.ConeGeometry(0.92, 5.1, 16);
  noseGeo.rotateX(-Math.PI / 2);
  noseGeo.scale(1.06, 0.56, 1.0);
  addPart(noseGeo, trimPBR, [0, -0.02, -7.2], [0, 0, 0], trimFlat);

  const pitotGeo = new THREE.CylinderGeometry(0.015, 0.045, 1.1, 6);
  pitotGeo.rotateX(-Math.PI / 2);
  addPart(pitotGeo, bareMetalPBR, [0, -0.02, -10.2]);

  // Dorsal spine fairing & squadron stripe
  const dorsalGeo = new THREE.CylinderGeometry(0.32, 0.58, 6.8, 8);
  dorsalGeo.rotateX(Math.PI / 2);
  dorsalGeo.scale(1.15, 0.65, 1.0);
  addPart(dorsalGeo, bodyPBR, [0, 0.58, 1.45]);
  addPart(new THREE.BoxGeometry(0.72, 0.07, 4.1), accentPBR, [0, 0.84, 1.8]);

  // Diverterless supersonic twin engine intakes (angled stealth lips + dark interior tunnels)
  const intakeOuterGeo = new THREE.BoxGeometry(0.98, 0.78, 5.2);
  const intakeLipGeo = new THREE.BoxGeometry(1.02, 0.14, 0.45);
  const intakeDarkMat = new THREE.MeshBasicMaterial({ color: 0x05070a });
  for (const side of [-1, 1]) {
    addPart(intakeOuterGeo, trimPBR, [side * 1.38, -0.14, -0.45], [0, side * 0.05, 0], trimFlat);
    addPart(intakeLipGeo, bareMetalPBR, [side * 1.44, 0.22, -3.05], [0.22, side * 0.1, 0]);
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.58), intakeDarkMat);
    hole.position.set(side * 1.44, -0.14, -3.07);
    hole.rotation.y = Math.PI + side * 0.05;
    root.add(hole);
  }

  // Swept diamond-delta main wings with beveled bare-metal leading edges!
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, -2.55);
  wingShape.lineTo(5.85, 2.35);
  wingShape.lineTo(5.85, 3.85);
  wingShape.lineTo(0, 3.35);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  wingGeo.rotateX(Math.PI / 2);
  const wR = addPart(wingGeo, bodyPBR, [1.0, 0.02, 0.85]);
  const wL = addPart(wingGeo, bodyPBR, [-1.0, 0.02, 0.85]);
  wL.scale.x = -1;

  // Bare titanium leading-edge slat strips (catch sharp sliding golden sun glints!)
  const slatGeo = new THREE.BoxGeometry(7.65, 0.075, 0.26);
  addPart(slatGeo, bareMetalPBR, [3.95, -0.02, 0.72], [0, -0.69, 0]);
  addPart(slatGeo, bareMetalPBR, [-3.95, -0.02, 0.72], [0, 0.69, 0]);

  // Wingtip launch rails & strobes
  const railGeo = new THREE.BoxGeometry(0.16, 0.16, 2.25);
  addPart(railGeo, bareMetalPBR, [-6.88, -0.02, 3.9]);
  addPart(railGeo, bareMetalPBR, [6.88, -0.02, 3.9]);
  addPart(new THREE.BoxGeometry(0.18, 0.2, 1.3), accentPBR, [-6.85, 0.02, 4.15]);
  addPart(new THREE.BoxGeometry(0.18, 0.2, 1.3), accentPBR, [6.85, 0.02, 4.15]);

  const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.095, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff3b3b }));
  navRed.position.set(-6.94, 0.08, 3.15);
  const navGreen = new THREE.Mesh(new THREE.SphereGeometry(0.095, 6, 6), new THREE.MeshBasicMaterial({ color: 0x35ff7a }));
  navGreen.position.set(6.94, 0.08, 3.15);
  root.add(navRed, navGreen);

  // Underwing missile pylons & removable AIM-style heat-seeking missiles (8 total!)
  const wingMissiles = [];
  const pylonXList = [-2.45, 2.45, -3.55, 3.55, -4.65, 4.65, -6.88, 6.88];
  const pylonZList = [1.85, 1.85, 2.65, 2.65, 3.45, 3.45, 3.95, 3.95];
  const mslBodyGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.35, 8);
  mslBodyGeo.rotateX(Math.PI / 2);
  const mslConeGeo = new THREE.ConeGeometry(0.08, 0.42, 8);
  mslConeGeo.rotateX(-Math.PI / 2);
  const mslMat = new THREE.MeshStandardMaterial({ color: 0xdce2e8, metalness: 0.4, roughness: 0.35 });
  const mslBandMat = new THREE.MeshStandardMaterial({ color: 0xe67a22, metalness: 0.3, roughness: 0.4 });
  const pylonGeo = new THREE.BoxGeometry(0.1, 0.28, 1.15);

  for (let i = 0; i < 8; i++) {
    const px = pylonXList[i];
    const pz = pylonZList[i];
    const isTip = i >= 6;
    if (!isTip) {
      addPart(pylonGeo, trimPBR, [px, -0.22, pz], [0, 0, 0], trimFlat);
    }
    const mg = new THREE.Group();
    mg.position.set(px, isTip ? -0.14 : -0.4, pz - 0.15);
    mg.add(new THREE.Mesh(mslBodyGeo, mslMat));
    const cone = new THREE.Mesh(mslConeGeo, trimPBR);
    cone.position.z = -1.35;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.084, 0.18, 8).rotateX(Math.PI / 2), mslBandMat);
    band.position.z = -0.75;
    mg.add(cone, band);
    root.add(mg);
    wingMissiles.push(mg);
  }

  // --- Animated Control Surfaces ---
  const aileronGeo = new THREE.BoxGeometry(2.35, 0.09, 0.65);
  const leftAileronPivot = new THREE.Group();
  leftAileronPivot.position.set(-4.35, -0.04, 4.35);
  const lAil = new THREE.Mesh(aileronGeo, trimPBR);
  lAil.position.set(0, 0, 0.32);
  registerSwap(lAil, trimPBR, trimFlat);
  leftAileronPivot.add(lAil);
  root.add(leftAileronPivot);

  const rightAileronPivot = new THREE.Group();
  rightAileronPivot.position.set(4.35, -0.04, 4.35);
  const rAil = new THREE.Mesh(aileronGeo, trimPBR);
  rAil.position.set(0, 0, 0.32);
  registerSwap(rAil, trimPBR, trimFlat);
  rightAileronPivot.add(rAil);
  root.add(rightAileronPivot);

  const canardGeo = new THREE.BoxGeometry(1.78, 0.08, 0.92);
  const leftCanardPivot = new THREE.Group();
  leftCanardPivot.position.set(-1.32, 0.09, -3.55);
  const lCan = new THREE.Mesh(canardGeo, bodyPBR);
  lCan.position.set(-0.78, 0, 0.18);
  lCan.rotation.y = 0.28;
  registerSwap(lCan, bodyPBR, bodyFlat);
  leftCanardPivot.add(lCan);
  root.add(leftCanardPivot);

  const rightCanardPivot = new THREE.Group();
  rightCanardPivot.position.set(1.32, 0.09, -3.55);
  const rCan = new THREE.Mesh(canardGeo, bodyPBR);
  rCan.position.set(0.78, 0, 0.18);
  rCan.rotation.y = -0.28;
  registerSwap(rCan, bodyPBR, bodyFlat);
  rightCanardPivot.add(rCan);
  root.add(rightCanardPivot);

  const hStabGeo = new THREE.BoxGeometry(2.25, 0.09, 1.35);
  const leftElevPivot = new THREE.Group();
  leftElevPivot.position.set(-1.72, -0.05, 5.45);
  const lEl = new THREE.Mesh(hStabGeo, trimPBR);
  lEl.position.set(-0.98, 0, 0.32);
  lEl.rotation.y = 0.24;
  registerSwap(lEl, trimPBR, trimFlat);
  leftElevPivot.add(lEl);
  root.add(leftElevPivot);

  const rightElevPivot = new THREE.Group();
  rightElevPivot.position.set(1.72, -0.05, 5.45);
  const rEl = new THREE.Mesh(hStabGeo, trimPBR);
  rEl.position.set(0.98, 0, 0.32);
  rEl.rotation.y = -0.24;
  registerSwap(rEl, trimPBR, trimFlat);
  rightElevPivot.add(rEl);
  root.add(rightElevPivot);

  // Twin canted vertical tails with moving rudders
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.65, 0);
  finShape.lineTo(2.75, 2.45);
  finShape.lineTo(1.48, 2.45);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 1 });
  finGeo.rotateY(Math.PI / 2);

  const leftFinGroup = new THREE.Group();
  leftFinGroup.position.set(-1.35, 0.42, 4.9);
  leftFinGroup.rotation.z = 0.34;
  const leftFin = new THREE.Mesh(finGeo, bodyPBR);
  leftFin.position.x = -0.06;
  registerSwap(leftFin, bodyPBR, bodyFlat);
  const leftRudderPivot = new THREE.Group();
  leftRudderPivot.position.set(0, 0.9, 1.48);
  const leftRudder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.65, 0.56), accentPBR);
  leftRudder.position.set(0, 0.24, 0.28);
  leftRudderPivot.add(leftRudder);
  leftFinGroup.add(leftFin, leftRudderPivot);
  root.add(leftFinGroup);

  const rightFinGroup = new THREE.Group();
  rightFinGroup.position.set(1.35, 0.42, 4.9);
  rightFinGroup.rotation.z = -0.34;
  const rightFin = new THREE.Mesh(finGeo, bodyPBR);
  rightFin.position.x = -0.06;
  registerSwap(rightFin, bodyPBR, bodyFlat);
  const rightRudderPivot = new THREE.Group();
  rightRudderPivot.position.set(0, 0.9, 1.48);
  const rightRudder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.65, 0.56), accentPBR);
  rightRudder.position.set(0, 0.24, 0.28);
  rightRudderPivot.add(rightRudder);
  rightFinGroup.add(rightFin, rightRudderPivot);
  root.add(rightFinGroup);

  // --- Glass Canopy & Cockpit Interior ---
  const canopyGroup = new THREE.Group();
  const canopyGeo = new THREE.SphereGeometry(0.86, 28, 18);
  canopyGeo.scale(0.88, 0.72, 2.85);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.74, -2.55);
  canopyGroup.add(canopy);

  const archGeo = new THREE.TorusGeometry(0.75, 0.042, 8, 22, Math.PI);
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1a212b, metalness: 0.78, roughness: 0.34 });
  const frontBow = new THREE.Mesh(archGeo, frameMat);
  frontBow.position.set(0, 0.52, -3.52);
  const midBow = new THREE.Mesh(archGeo, frameMat);
  midBow.position.set(0, 0.68, -2.05);
  canopyGroup.add(frontBow, midBow);
  root.add(canopyGroup);

  // Cockpit dash, glowing MFDs & HUD glass combiner
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.26, 0.64), frameMat);
  dash.position.set(0, 0.54, -3.98);
  root.add(dash);
  const mfdMat = new THREE.MeshBasicMaterial({ color: 0x1fd1a5 });
  const mfdL = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.16), mfdMat);
  mfdL.position.set(-0.26, 0.61, -3.65);
  const mfdR = mfdL.clone();
  mfdR.position.x = 0.26;
  root.add(mfdL, mfdR);
  const combiner = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.22),
    new THREE.MeshBasicMaterial({ color: 0x67f2c8, transparent: true, opacity: 0.2, side: THREE.DoubleSide })
  );
  combiner.position.set(0, 0.84, -3.72);
  combiner.rotation.x = -0.35;
  root.add(combiner);

  // Ejection seat headrest visible in chase view
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.22), frameMat);
  seat.position.set(0, 0.66, -1.95);
  root.add(seat);

  // --- Heat-Stained Variable-Geometry Twin Engine Nozzles ---
  const nozzleGeo = new THREE.CylinderGeometry(0.48, 0.56, 1.32, 18, 1, true);
  nozzleGeo.rotateX(Math.PI / 2);
  const nozzleL = addPart(nozzleGeo, nozzlePBR, [-0.68, -0.02, 6.22], [0, 0, 0], nozzleFlat);
  const nozzleR = addPart(nozzleGeo, nozzlePBR, [0.68, -0.02, 6.22], [0, 0, 0], nozzleFlat);

  // Glowing inner burner rings
  const innerBurnerMat = new THREE.MeshBasicMaterial({ color: 0xffaa44 });
  const ringGeo = new THREE.CircleGeometry(0.44, 16);
  ringGeo.rotateY(Math.PI);
  const burnerL = new THREE.Mesh(ringGeo, innerBurnerMat);
  burnerL.position.set(-0.68, -0.02, 5.75);
  const burnerR = burnerL.clone();
  burnerR.position.x = 0.68;
  root.add(burnerL, burnerR);

  // Volumetric Shock-Diamond Afterburner Plume Cones (GLSL3 shader!)
  const plumeMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: PLUME_VERT,
    fragmentShader: PLUME_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uThrottle: { value: 0.6 },
      uAfterburner: { value: 0 },
    },
  });

  const plumeGeo = new THREE.CylinderGeometry(0.08, 0.44, 1.0, 16, 8, true);
  plumeGeo.rotateX(-Math.PI / 2);
  plumeGeo.translate(0, 0, 0.5);

  const plumeL = new THREE.Mesh(plumeGeo, plumeMat);
  plumeL.position.set(-0.68, -0.02, 6.68);
  const plumeR = new THREE.Mesh(plumeGeo, plumeMat);
  plumeR.position.set(0.68, -0.02, 6.68);
  root.add(plumeL, plumeR);

  // World-space anchors for GPU afterburner particles, gun muzzle & cockpit view
  const cockpitAnchor = new THREE.Object3D();
  cockpitAnchor.position.set(0, 0.98, -2.92);
  const exhaustLAnchor = new THREE.Object3D();
  exhaustLAnchor.position.set(-0.68, -0.02, 6.85);
  const exhaustRAnchor = new THREE.Object3D();
  exhaustRAnchor.position.set(0.68, -0.02, 6.85);
  const muzzleLAnchor = new THREE.Object3D();
  muzzleLAnchor.position.set(-1.12, -0.06, -4.1);
  const muzzleRAnchor = new THREE.Object3D();
  muzzleRAnchor.position.set(1.12, -0.06, -4.1);
  root.add(cockpitAnchor, exhaustLAnchor, exhaustRAnchor, muzzleLAnchor, muzzleRAnchor);

  const surf = { pitch: 0, roll: 0, yaw: 0 };

  return {
    root,
    cockpitAnchor,
    exhaustLAnchor,
    exhaustRAnchor,
    muzzleLAnchor,
    muzzleRAnchor,
    wingMissiles,
    setPbrEnabled(enabled) {
      for (const s of pbrSwaps) {
        s.mesh.material = enabled ? s.pbrMat : s.flatMat;
      }
      canopyMat.envMapIntensity = enabled ? 2.3 : 0.3;
    },
    setMissileCount(count) {
      for (let i = 0; i < wingMissiles.length; i++) {
        wingMissiles[i].visible = i < count;
      }
    },
    update(dt, input, flightState, timeSec) {
      const k = 1 - Math.exp(-13 * dt);
      surf.pitch += (input.pitch - surf.pitch) * k;
      surf.roll += (input.roll - surf.roll) * k;
      surf.yaw += (input.yaw - surf.yaw) * k;

      const elevDefl = -surf.pitch * 0.44;
      const aileronDiff = surf.roll * 0.38;
      leftElevPivot.rotation.x = elevDefl - aileronDiff * 0.32;
      rightElevPivot.rotation.x = elevDefl + aileronDiff * 0.32;
      leftAileronPivot.rotation.x = -aileronDiff;
      rightAileronPivot.rotation.x = aileronDiff;

      leftCanardPivot.rotation.x = surf.pitch * 0.34;
      rightCanardPivot.rotation.x = surf.pitch * 0.34;

      const rudderDefl = -surf.yaw * 0.45;
      leftRudderPivot.rotation.y = rudderDefl;
      rightRudderPivot.rotation.y = rudderDefl;

      const ab = flightState.afterburnerFactor;
      const thr = flightState.throttle;

      // Variable nozzle petals expand noticeably when afterburner engages!
      const nozzleScale = 0.86 + ab * 0.24;
      nozzleL.scale.set(nozzleScale, nozzleScale, 1.0);
      nozzleR.scale.set(nozzleScale, nozzleScale, 1.0);

      // Update inner burner glow color & shock-diamond plumes
      innerBurnerMat.color.setRGB(
        0.5 + thr * 1.4 + ab * 1.5,
        0.18 + thr * 0.55 + ab * 1.15,
        0.04 + ab * 0.95
      );
      plumeMat.uniforms.uTime.value = timeSec;
      plumeMat.uniforms.uThrottle.value = thr;
      plumeMat.uniforms.uAfterburner.value = ab;

      const len = 1.6 + thr * 3.0 + ab * 9.8 + Math.sin(timeSec * 61.0) * 0.35 * (0.2 + ab);
      const rad = 0.78 + thr * 0.14 + ab * 0.26;
      plumeL.scale.set(rad, rad, len);
      plumeR.scale.set(rad, rad, len);
    },
    setCockpitMode(isCockpit) {
      canopy.visible = !isCockpit;
      seat.visible = !isCockpit;
    },
    dispose() {
      pbrTex.map.dispose();
      pbrTex.metalnessMap.dispose();
      pbrTex.roughnessMap.dispose();
      pbrTex.normalMap.dispose();
      nozzleTex.dispose();
      plumeMat.dispose();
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
