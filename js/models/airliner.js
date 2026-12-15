// Aurora Atlantic AX-900: fictional widebody twin-jet, built in the Airliner Frame (nose at -Z, origin at the centre).
import * as THREE from 'three';
import { G } from '../state.js';
import { lazyMatrices } from '../scenepass.js';
import { CONFIG } from '../config.js';
import { loftSections, latheZ, airfoil, airfoilSection, merge, box, xform } from './geom.js';
import { makeLivery, makePanelNormal, makePaintWear, makeLogo, makeHatchDecal, makeSpinner, makeGlow } from '../textures.js';
import { clamp, lerp, smoothstep, DEG } from '../utils.js';

const A = CONFIG.airliner;

// Fuselage cross-section at z: radius and centre height (exact numbers from the spec).
export function fuselage(z) {
  if (z < -25) { const t = (-25 - z) / 7; return { r: 2.95 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.min(t, 1), 2.2))), cy: -0.25 * t * t }; }
  if (z > 18) { const t = Math.min((z - 18) / 14, 1); return { r: 2.95 * (1 - 0.85 * Math.pow(t, 1.4)), cy: 1.8 * Math.pow(t, 1.6) }; }
  return { r: 2.95, cy: 0 };
}
// Surface point and outward normal at (theta from top towards -X, z).
const _fs = { r: 0, cy: 0 };
export function fuselageSurface(theta, z, outP, outN) {
  const f = fuselage(z);
  const s = Math.sin(theta), c = Math.cos(theta);
  if (outP) outP.set(-f.r * s, f.cy + f.r * c, z);
  if (outN) {
    const e = 0.05;
    const f0 = fuselage(z - e), f1 = fuselage(z + e);
    const dr = (f1.r - f0.r) / (2 * e), dcy = (f1.cy - f0.cy) / (2 * e);
    // n = dP/dtheta x dP/dz
    const tx = -f.r * c, ty = -f.r * s;
    const zx = -dr * s, zy = dcy + dr * c;
    outN.set(ty * 1 - 0 * zy, 0 * zx - tx * 1, tx * zy - ty * zx).normalize();
  }
  return f;
}

function zSamples() {
  const zs = [];
  const push = (a, b, n, ease) => { for (let i = 0; i < n; i++) { const t = i / n; zs.push(lerp(a, b, ease ? ease(t) : t)); } };
  push(-32, -25, 40, (t) => 1 - Math.pow(1 - t, 1.6));
  push(-25, 18, 70);
  push(18, 32, 50);
  zs.push(32);
  return zs;
}

export function buildAirliner(qualityName = 'medium') {
  const q = G.qualityCfg || { livery: 2048 };
  const group = lazyMatrices(new THREE.Group()); group.name = 'airliner';   // hidden while Mission 2 is played
  const body = new THREE.Group(); body.name = 'airlinerBody';
  group.add(body);
  const interior = new THREE.Group(); interior.name = 'airlinerInterior';
  group.add(interior);

  // ---------------- Materials (one shared instance per row of the materials table)
  const livery = makeLivery(q.livery || 2048);
  const panelN = makePanelNormal(512, 4, 8, [5, 16]);
  const panelW = makePanelNormal(256, 4, 4, [6, 6]);
  const wear = makePaintWear(256);
  const mats = {
    paint: new THREE.MeshPhysicalMaterial({ color: 0xFFFFFF, map: livery.map, normalMap: panelN, normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 1, roughnessMap: wear, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.12, emissive: new THREE.Color('#FFB46B'), emissiveMap: livery.emissive, emissiveIntensity: 0.6 }),
    belly: new THREE.MeshPhysicalMaterial({ color: '#14213D', roughness: 0.35, metalness: 0, clearcoat: 0.6 }),
    wing: new THREE.MeshStandardMaterial({ color: '#B9BEC5', roughness: 0.45, metalness: 0.2, normalMap: panelW, normalScale: new THREE.Vector2(0.15, 0.15) }),
    nacelle: new THREE.MeshPhysicalMaterial({ color: '#E3E6EA', roughness: 0.3, metalness: 0.1, clearcoat: 0.5 }),
    lip: new THREE.MeshStandardMaterial({ color: '#C8CCD2', roughness: 0.18, metalness: 1.0 }),
    fan: new THREE.MeshStandardMaterial({ color: '#6E737A', roughness: 0.35, metalness: 0.9, side: THREE.DoubleSide }),
    exhaust: new THREE.MeshStandardMaterial({ color: '#4A4D52', roughness: 0.5, metalness: 0.8 }),
    duct: new THREE.MeshStandardMaterial({ color: '#2A2D31', roughness: 0.6, metalness: 0.5, side: THREE.BackSide }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#122232', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.9, emissive: new THREE.Color('#1E4060'), emissiveIntensity: 0.3,
      clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.4 }),
    frame: new THREE.MeshPhysicalMaterial({ color: '#141619', roughness: 0.35, metalness: 0.1, clearcoat: 0.5, clearcoatRoughness: 0.15 }),
    spinner: new THREE.MeshStandardMaterial({ map: makeSpinner(128), roughness: 0.4, metalness: 0.6 }),
    blur: new THREE.MeshBasicMaterial({ color: '#8A9099', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: '#1A1C1F', roughness: 0.7, metalness: 0.3 }),
    hatch: new THREE.MeshStandardMaterial({ map: makeHatchDecal(256), roughness: 0.5, metalness: 0.2 }),
    logo: new THREE.MeshStandardMaterial({ map: makeLogo(512), transparent: true, roughness: 0.4, emissive: new THREE.Color('#FFFFFF'), emissiveMap: null, emissiveIntensity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    opening: new THREE.MeshBasicMaterial({ color: '#020304' })
  };
  mats.logo.emissiveMap = mats.logo.map;
  mats.logo.emissiveIntensity = 0.55;

  // ---------------- Fuselage loft (48 radial x 160 lengthwise, denser at the nose and tail)
  {
    const zs = zSamples();
    const RAD = 48;
    const cols = RAD + 1;
    const pos = new Float32Array(zs.length * cols * 3), nrm = new Float32Array(zs.length * cols * 3), uv = new Float32Array(zs.length * cols * 2);
    const P = new THREE.Vector3(), N = new THREE.Vector3();
    for (let i = 0; i < zs.length; i++) {
      for (let j = 0; j < cols; j++) {
        const theta = (j / RAD) * Math.PI * 2;
        fuselageSurface(theta, zs[i], P, N);
        if (i === 0) N.set(0, 0, -1);
        const k = i * cols + j;
        pos[k * 3] = P.x; pos[k * 3 + 1] = P.y; pos[k * 3 + 2] = P.z;
        nrm[k * 3] = N.x; nrm[k * 3 + 1] = N.y; nrm[k * 3 + 2] = N.z;
        uv[k * 2] = j / RAD; uv[k * 2 + 1] = (zs[i] + 32) / 64;
      }
    }
    const idx = [];
    for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < RAD; j++) {
      const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    const fus = new THREE.Mesh(g, mats.paint);
    fus.name = 'fuselage';
    fus.castShadow = true; fus.receiveShadow = true;
    body.add(fus);
    // tail cone APU cap
    const fe = fuselage(32);
    const cap = new THREE.Mesh(xform(latheZ([[fe.r, 31.99], [fe.r * 0.7, 32.15], [0.18, 32.3], [0.001, 32.31]], 24), { pos: [0, fe.cy, 0] }), mats.exhaust);
    body.add(cap);
  }

  // ---------------- Belly fairing (wing-to-body)
  {
    const g = xform(new THREE.SphereGeometry(1, 32, 16), { pos: [0, -2.05, -1.8], scale: [2.75, 1.05, 9.5] });
    const m = new THREE.Mesh(g, mats.belly);
    m.receiveShadow = true;
    body.add(m);
  }

  // ---------------- Wings, flaps, slats, flap-track fairings, winglets
  const wingGeos = [], wingColliders = [];
  const af = airfoil(24, 0.12, 0.022, 0.4);
  const afTip = airfoil(24, 0.09, 0.018, 0.4);
  const afThin = airfoil(16, 0.06, 0.0, 0.4);
  for (const side of [1, -1]) {
    const secs = [];
    const N = 10;
    const mids = [];
    for (let i = 0; i <= N; i++) {
      const s = i / N;
      const x = side * lerp(2.6, 31, s), y = lerp(-1.2, 1.8, s), zle = lerp(-7.0, 11.4, s), chord = lerp(10.5, 2.2, s);
      const t = lerp(0.12, 0.09, s);
      const afs = af.map(([u, v], k) => [u, lerp(v, afTip[k][1], s) * (t / lerp(0.12, 0.09, s))]);
      secs.push(airfoilSection(afs, new THREE.Vector3(x, y, zle), chord, -3 * DEG * s));
      mids.push({ x, y, zle, chord, t });
    }
    wingGeos.push(loftSections(secs, { closedLoop: true, capEnd: true, flipWinding: side > 0 }));
    // collision boxes along the span
    for (let i = 0; i < N; i += 2) {
      const m0 = mids[i], m1 = mids[i + 2];
      wingColliders.push({ a: new THREE.Vector3(m0.x, m0.y, m0.zle + m0.chord * 0.45), b: new THREE.Vector3(m1.x, m1.y, m1.zle + m1.chord * 0.45),
        halfChord: (m0.chord + m1.chord) * 0.25, halfThick: Math.max(m0.chord * m0.t, 0.25) * 0.6, part: 'wing' });
    }
    // flaps (setting 5): inboard and mid, behind the trailing edge with a visible gap
    for (const [s0, s1] of [[0.04, 0.3], [0.33, 0.62]]) {
      const fs = [];
      for (let i = 0; i <= 4; i++) {
        const s = lerp(s0, s1, i / 4);
        const x = side * lerp(2.6, 31, s), y = lerp(-1.2, 1.8, s), zle = lerp(-7.0, 11.4, s), chord = lerp(10.5, 2.2, s);
        const fc = chord * 0.2;
        fs.push(airfoilSection(afThin, new THREE.Vector3(x, y - 0.12, zle + chord * 0.985 + 0.06), fc, -10 * DEG));
      }
      wingGeos.push(loftSections(fs, { closedLoop: true, capStart: true, capEnd: true, flipWinding: side > 0 }));
    }
    // slats along the leading edge, outboard of the engine
    {
      const ss = [];
      for (let i = 0; i <= 6; i++) {
        const s = lerp(0.3, 0.95, i / 6);
        const x = side * lerp(2.6, 31, s), y = lerp(-1.2, 1.8, s), zle = lerp(-7.0, 11.4, s), chord = lerp(10.5, 2.2, s);
        ss.push(airfoilSection(afThin, new THREE.Vector3(x, y - chord * 0.015, zle - chord * 0.07), chord * 0.1, -8 * DEG));
      }
      wingGeos.push(loftSections(ss, { closedLoop: true, capStart: true, capEnd: true, flipWinding: side > 0 }));
    }
    // 4 canoe flap-track fairings per wing
    for (const s of [0.12, 0.26, 0.42, 0.56]) {
      const x = side * lerp(2.6, 31, s), y = lerp(-1.2, 1.8, s), zle = lerp(-7.0, 11.4, s), chord = lerp(10.5, 2.2, s);
      const L = chord * 0.55;
      const prof = [];
      for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push([Math.max(0.001, 0.26 * Math.pow(Math.sin(Math.PI * t), 0.6) * (1 - t * 0.35)), t * L]); }
      const g = latheZ(prof, 10);
      xform(g, { pos: [x, y - 0.22, zle + chord * 0.62], scale: [1, 1.4, 1] });
      wingGeos.push(g);
    }
    // curved winglet: 3.2 m tall, canted 35 degrees outward, swept 40 degrees
    {
      const ws = [];
      const W = 8;
      let px = side * 31, py = 1.8, h = 0;
      for (let k = 0; k <= W; k++) {
        const t = k / W;
        const alpha = smoothstep(0, 0.45, t) * (55 * DEG);
        const chord = lerp(2.2, 0.75, t);
        const up = new THREE.Vector3(-Math.sin(alpha) * side, Math.cos(alpha), 0);
        ws.push(airfoilSection(afTip, new THREE.Vector3(px, py, 11.4 + Math.tan(40 * DEG) * h + (2.2 - chord) * 0.5 * t), chord, 0, up));
        const ds = 3.4 / W;
        px += side * Math.cos(alpha) * ds; py += Math.sin(alpha) * ds; h = py - 1.8;
      }
      wingGeos.push(loftSections(ws, { closedLoop: true, capEnd: true, flipWinding: side > 0 }));
    }
  }
  const wingMesh = new THREE.Mesh(merge(wingGeos), mats.wing);
  wingMesh.castShadow = true; wingMesh.receiveShadow = true;
  body.add(wingMesh);

  // ---------------- Tail: fin and tailplane
  const tailGeos = [];
  const finColliders = [], tailplaneColliders = [];
  {
    const afSym = airfoil(24, 0.1, 0, 0.4);
    const secs = [];
    const N = 8;
    for (let i = 0; i <= N; i++) {
      const s = i / N;
      const y = lerp(2.2, 11.95, s);
      const zle = 22 + Math.tan(40 * DEG) * (y - 2.45);
      const chord = lerp(9, 2.4, s);
      secs.push(airfoilSection(afSym, new THREE.Vector3(0, y, Math.max(zle, 22)), chord, 0, new THREE.Vector3(1, 0, 0)));
    }
    tailGeos.push(loftSections(secs, { closedLoop: true, capEnd: true, flipWinding: false }));
    for (let i = 0; i < 3; i++) {
      const y0 = lerp(2.6, 11.95, i / 3), y1 = lerp(2.6, 11.95, (i + 1) / 3);
      const c0 = lerp(9, 2.4, (y0 - 2.2) / 9.75), c1 = lerp(9, 2.4, (y1 - 2.2) / 9.75);
      const z0 = 22 + Math.tan(40 * DEG) * (y0 - 2.45), z1 = 22 + Math.tan(40 * DEG) * (y1 - 2.45);
      finColliders.push({ a: new THREE.Vector3(0, y0, z0 + c0 * 0.5), b: new THREE.Vector3(0, y1, z1 + c1 * 0.5), halfChord: (c0 + c1) * 0.25, halfThick: 0.35, part: 'fin' });
    }
    const afTp = airfoil(20, 0.09, -0.01, 0.4);
    for (const side of [1, -1]) {
      const ts = [];
      for (let i = 0; i <= 5; i++) {
        const s = i / 5;
        const span = lerp(1.4, 11.2, s);
        const x = side * span, y = 0.9 + Math.tan(5 * DEG) * (span - 1.4);
        const zle = 24 + Math.tan(33 * DEG) * (span - 1.4);
        ts.push(airfoilSection(afTp, new THREE.Vector3(x, y, zle), lerp(5.5, 2.0, s), 0));
      }
      tailGeos.push(loftSections(ts, { closedLoop: true, capEnd: true, flipWinding: side > 0 }));
      tailplaneColliders.push({ a: new THREE.Vector3(side * 2.2, 0.95, 24 + 2.75), b: new THREE.Vector3(side * 11.2, 0.9 + Math.tan(5 * DEG) * 9.8, 24 + Math.tan(33 * DEG) * 9.8 + 1.0), halfChord: 1.9, halfThick: 0.3, part: 'tailplane' });
    }
  }
  const tailMesh = new THREE.Mesh(merge(tailGeos), mats.wing);
  tailMesh.castShadow = true; tailMesh.receiveShadow = true;
  body.add(tailMesh);
  // aurora-swirl logo on both sides of the fin, lit by the logo lights
  for (const side of [1, -1]) {
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), mats.logo);
    logo.position.set(side * 0.42, 6.4, 27.4);
    logo.rotation.y = side * Math.PI / 2;
    logo.rotation.z = -0.35 * side;
    body.add(logo);
  }

  // ---------------- Engines
  const engines = [];
  const nacGeos = [], lipGeos = [], exhaustGeos = [], pylonGeos = [], ductGeos = [];
  const fanBladeGeo = (() => {
    const gs = [];
    for (let b = 0; b < 22; b++) {
      const pos = [], idx = [];
      const R0 = 0.5, R1 = 1.36, steps = 4;
      for (let i = 0; i <= steps; i++) {
        const r = lerp(R0, R1, i / steps);
        const twist = lerp(55, 25, i / steps) * DEG;
        const w = lerp(0.32, 0.42, i / steps);
        const a0 = (b / 22) * Math.PI * 2;
        const sweep = (i / steps) * 0.18;
        for (const e of [-0.5, 0.5]) {
          const ang = a0 + sweep + e * w * Math.cos(twist) / r;
          pos.push(Math.cos(ang) * r, Math.sin(ang) * r, e * w * Math.sin(twist));
        }
      }
      for (let i = 0; i < steps; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      gs.push(g);
    }
    return merge(gs);
  })();
  for (const [ex, ey, ez] of A.ENGINES) {
    const off = [ex, ey, 0];
    // outer nacelle and fan cowl, then the core cowl
    nacGeos.push(xform(latheZ([[1.62, -7.05], [1.65, -6.6], [1.66, -5.6], [1.63, -4.4], [1.52, -3.0], [1.36, -2.05], [1.33, -1.95]], 40), { pos: off }));
    nacGeos.push(xform(latheZ([[1.0, -2.3], [0.98, -1.6], [0.88, -0.9], [0.72, -0.4], [0.7, -0.35]], 32), { pos: off }));
    // chevrons: a serrated ring at the fan exhaust
    {
      const pos = [], idx = [];
      const n = 14;
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * Math.PI * 2;
        const tip = i % 2 === 1;
        const r0 = 1.33, z0 = -1.95, r1 = tip ? 1.24 : 1.31, z1 = tip ? -1.62 : -1.9;
        pos.push(Math.cos(a) * r0 + ex, Math.sin(a) * r0 + ey, z0, Math.cos(a) * r1 + ex, Math.sin(a) * r1 + ey, z1);
      }
      for (let i = 0; i < n * 2; i++) { const a = i * 2, b = ((i + 1) % (n * 2)) * 2; idx.push(a, b, a + 1, b, b + 1, a + 1, a, a + 1, b, b, a + 1, b + 1); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx); g.computeVertexNormals();
      nacGeos.push(g);
    }
    lipGeos.push(xform(latheZ([[1.37, -6.85], [1.355, -7.02], [1.39, -7.16], [1.47, -7.22], [1.56, -7.18], [1.62, -7.05]], 40), { pos: off }));
    ductGeos.push(xform(latheZ([[1.37, -6.85], [1.38, -6.4], [1.0, -2.3]], 32), { pos: off }));
    exhaustGeos.push(xform(latheZ([[0.7, -0.35], [0.66, -0.3], [0.52, -0.3], [0.45, 0.0], [0.2, 0.35], [0.001, 0.45]], 24), { pos: off }));
    // pylon from the nacelle to the wing's lower surface
    const pylon = box(0.42, 1.05, 6.4, [ex, ey + 1.75, -3.6]);
    pylonGeos.push(pylon);
    pylonGeos.push(xform(new THREE.CylinderGeometry(0.21, 0.21, 6.4, 10), { pos: [ex, ey + 2.25, -3.6], rot: [Math.PI / 2, 0, 0] }));
    // fan + spinner group (spins)
    const fan = new THREE.Group();
    fan.position.set(ex, ey, -6.4);
    const blades = new THREE.Mesh(fanBladeGeo, mats.fan);
    fan.add(blades);
    const spin = latheZ([[0.001, -0.66], [0.18, -0.55], [0.36, -0.36], [0.48, -0.12], [0.5, 0.05]], 24);
    // planar UVs for the spiral mark
    const sp = spin.attributes.position, suv = spin.attributes.uv;
    for (let i = 0; i < sp.count; i++) suv.setXY(i, sp.getX(i) / 1.05 + 0.5, sp.getY(i) / 1.05 + 0.5);
    fan.add(new THREE.Mesh(spin, mats.spinner));
    const blur = new THREE.Mesh(new THREE.RingGeometry(0.5, 1.36, 40), mats.blur);
    blur.position.z = -0.05;
    fan.add(blur);
    body.add(fan);
    engines.push({ fan, blur, centre: new THREE.Vector3(ex, ey, ez), intake: new THREE.Vector3(ex, ey, A.INTAKE_Z), exhaust: new THREE.Vector3(ex, ey, A.EXHAUST_Z), rpm: A.FAN_RPM });
  }
  const nac = new THREE.Mesh(merge(nacGeos), mats.nacelle); nac.castShadow = true; body.add(nac);
  body.add(new THREE.Mesh(merge(lipGeos), mats.lip));
  body.add(new THREE.Mesh(merge(ductGeos), mats.duct));
  body.add(new THREE.Mesh(merge(exhaustGeos), mats.exhaust));
  const pyl = new THREE.Mesh(merge(pylonGeos), mats.wing); pyl.castShadow = true; body.add(pyl);

  // heat haze behind each core (Ultra): faint animated shimmer sheet
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float time; varying vec2 vUv;
      void main(){ float w = sin(vUv.y * 40.0 - time * 30.0 + sin(vUv.x * 20.0 + time * 9.0) * 2.0) * 0.5 + 0.5;
        float a = w * (1.0 - vUv.y) * smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x) * 0.05;
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.9), a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
  });
  const hazes = [];
  for (const e of engines) {
    const h = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 9), hazeMat);
    h.rotation.x = -Math.PI / 2;
    h.position.set(e.exhaust.x, e.exhaust.y, e.exhaust.z + 4.8);
    h.visible = false;
    body.add(h);
    hazes.push(h);
  }

  // ---------------- Cockpit windows: 6 glass panels on the nose skin (FrontSide: clear from inside), each in a dark
  // painted frame; the frames merge into the black band that runs round the flight deck.
  {
    const gs = [], fs = [];
    const P = new THREE.Vector3(), Nn = new THREE.Vector3();
    const panels = A.COCKPIT_WINDOWS; // shared with the cockpit's inner shell, so the openings line up
    const patch = (side, t0, t1, z0, z1, off, nu = 6, nv = 4) => {
      const pos = [], idx = [];
      for (let i = 0; i <= nv; i++) for (let j = 0; j <= nu; j++) {
        const th = lerp(t0, t1, j / nu) * DEG * side;
        const z = lerp(z0, z1, i / nv);
        fuselageSurface(side > 0 ? th : 2 * Math.PI + th, z, P, Nn);
        P.addScaledVector(Nn, off);
        pos.push(P.x, P.y, P.z);
      }
      for (let i = 0; i < nv; i++) for (let j = 0; j < nu; j++) {
        const a = i * (nu + 1) + j, b = a + 1, c = a + nu + 1, d = c + 1;
        if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx); g.computeVertexNormals();
      return g;
    };
    const FW = 2.6, FZ = 0.07; // frame width: degrees round the nose, metres along it
    for (const side of [1, -1]) {
      for (const [t0, t1, z0, z1] of panels) {
        gs.push(patch(side, t0, t1, z0, z1, 0.02));
        fs.push(patch(side, t0 - FW, t0, z0 - FZ, z1 + FZ, 0.016, 2, 4), patch(side, t1, t1 + FW, z0 - FZ, z1 + FZ, 0.016, 2, 4),
          patch(side, t0, t1, z0 - FZ, z0, 0.016, 6, 1), patch(side, t0, t1, z1, z1 + FZ, 0.016, 6, 1));
      }
    }
    const glass = new THREE.Mesh(merge(gs), mats.glass);
    glass.renderOrder = 1;
    body.add(glass);
    const frames = new THREE.Mesh(merge(fs), mats.frame);
    frames.castShadow = false;
    body.add(frames);
  }

  // ---------------- Roof details: blade antennas, satcom radome, service hatch
  const roofGeos = [];
  const antennaShape = new THREE.Shape();
  antennaShape.moveTo(-0.16, 0); antennaShape.lineTo(0.16, 0); antennaShape.lineTo(0.12, 0.05); antennaShape.lineTo(0.02, 0.3); antennaShape.lineTo(-0.06, 0.3); antennaShape.lineTo(-0.02, 0.06); antennaShape.closePath();
  const antennas = [];
  for (const z of [-10, 2, 18]) {
    const f = fuselage(z);
    const g = new THREE.ExtrudeGeometry(antennaShape, { depth: 0.035, bevelEnabled: false });
    g.translate(0, 0, -0.0175);
    g.rotateY(-Math.PI / 2);
    xform(g, { pos: [0, f.cy + f.r - 0.01, z] });
    roofGeos.push(g);
    antennas.push(new THREE.Vector3(0, f.cy + f.r + 0.15, z));
  }
  roofGeos.push(xform(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), { pos: [0, 2.9, -4], scale: [0.9, 0.32, 1.8] }));
  const roofMesh = new THREE.Mesh(merge(roofGeos), mats.nacelle);
  roofMesh.castShadow = true;
  body.add(roofMesh);

  // service hatch (crew-rest hatch) at z +14: a hinged plate on the crown, plus a dark opening shown when open
  const hatchPivot = new THREE.Group();
  const hf = fuselage(A.HATCH_Z);
  hatchPivot.position.set(0, hf.cy + hf.r + 0.012, A.HATCH_Z - A.HATCH_SIZE / 2);
  const hatchPlate = new THREE.Mesh(new THREE.BoxGeometry(A.HATCH_SIZE, 0.02, A.HATCH_SIZE), [mats.dark, mats.dark, mats.hatch, mats.dark, mats.dark, mats.dark]);
  hatchPlate.position.set(0, 0, A.HATCH_SIZE / 2);
  hatchPivot.add(hatchPlate);
  body.add(hatchPivot);
  const opening = new THREE.Mesh(new THREE.PlaneGeometry(A.HATCH_SIZE * 0.94, A.HATCH_SIZE * 0.94).rotateX(-Math.PI / 2), mats.opening);
  opening.position.set(0, hf.cy + hf.r + 0.006, A.HATCH_Z);
  opening.visible = false;
  body.add(opening);

  // ---------------- Lights: nav, beacons, strobes (one shared PointLight moves to the active strobe)
  const glowTex = makeGlow(64);
  const lightSprites = [];
  const mkLight = (p, colour, size, name) => {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: colour }));
    bulb.position.set(p[0], p[1], p[2]);
    body.add(bulb);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: colour, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    spr.position.copy(bulb.position);
    spr.scale.setScalar(size);
    spr.renderOrder = 5;
    body.add(spr);
    const o = { bulb, spr, base: size, name, colour: new THREE.Color(colour) };
    lightSprites.push(o);
    return o;
  };
  const nav = {
    left: mkLight(A.NAV.left, new THREE.Color(3, 0.15, 0.1), 1.6, 'navL'),
    right: mkLight(A.NAV.right, new THREE.Color(0.1, 3, 0.25), 1.6, 'navR'),
    tail: mkLight(A.NAV.tail, new THREE.Color(2.5, 2.5, 2.4), 1.4, 'navT')
  };
  const beacons = A.BEACONS.map((p, i) => mkLight([p[0], p[1] + (i === 0 ? 0.12 : -0.12), p[2]], new THREE.Color(4, 0.12, 0.08), 2.2, 'beacon'));
  const strobes = [mkLight([-31.1, 1.85, 12.9], new THREE.Color(6, 6, 6.2), 0.01, 'strobeL'), mkLight([31.1, 1.85, 12.9], new THREE.Color(6, 6, 6.2), 0.01, 'strobeR')];
  const strobeLight = new THREE.PointLight(0xF2F4FF, 0, 90, 2);
  body.add(strobeLight);
  const beaconLight = new THREE.PointLight(0xFF2A1A, 0, 18, 2);
  beaconLight.position.set(0, 3.4, -2);
  body.add(beaconLight);
  // logo lights: soft glow on the fin from the tailplane
  const logoLight = new THREE.PointLight(0xFFF2DD, 18, 14, 2);
  logoLight.position.set(0, 3.2, 28.5);
  body.add(logoLight);

  // ---------------- Collision data (airliner-local)
  const colliders = {
    fuselage,
    wings: wingColliders,
    fin: finColliders,
    tailplane: tailplaneColliders,
    engines: engines.map((e) => ({ a: new THREE.Vector3(e.centre.x, e.centre.y, A.INTAKE_Z), b: new THREE.Vector3(e.centre.x, e.centre.y, -0.2), r: 1.66 })),
    antennas: antennas.map((p) => ({ p, half: new THREE.Vector3(0.05, 0.17, 0.18) })),
    radome: { p: new THREE.Vector3(0, 2.95, -4), scale: new THREE.Vector3(0.9, 0.35, 1.8) }
  };
  const claws = A.CLAW_POINTS.map((p, i) => ({ id: i < 3 ? 'antenna' + i : 'finRoot', pos: new THREE.Vector3(p[0], p[1], p[2]), claw: true }));

  // ---------------- Sway and update
  const state = { t: 0, pitch: 0, roll: 0, turbPitch: 0, turbRoll: 0, turbHeave: 0, fanAngle: 0, rpm: A.FAN_RPM, strobeT: 0, beaconT: 0,
    diveExtra: 0, extraRoll: 0, hatchOpen: 0, cough: 0, interiorView: false };
  // the frame's inverse and rotation, recomputed only when the group's world matrix has changed (a step, or the replay
  // posing it), instead of on every toLocal call
  const _seen = new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  const _sc = new THREE.Vector3(), _ps = new THREE.Vector3();
  function syncFrame() {
    if (_seen.equals(group.matrixWorld)) return;
    _seen.copy(group.matrixWorld);
    _inv.copy(_seen).invert();
    _seen.decompose(_ps, _qW, _sc);
    _qInv.copy(_qW).invert();
  }
  const airliner = {
    group, body, interior, mats, colliders, claws, engines, hatchPivot, opening, nav, strobes, beacons, strobeLight, livery, state,
    fuselage, fuselageSurface,
    hatchWorldPos: new THREE.Vector3(0, hf.cy + hf.r, A.HATCH_Z),
    setHatch(t) { state.hatchOpen = t; hatchPivot.rotation.x = -t * 115 * DEG; opening.visible = t > 0.05; },
    setHaze(on) { for (const h of hazes) h.visible = on; },
    // Seen from the cabin: the beacon and logo lights would shine through the skin, so they go dark and the strobe dims.
    // from inside, the exterior lights would only add shading cost to every cabin pixel: the strobe's flash reaches the
    // cabin through the light fields instead (cabin.update reads strobeOn)
    setInteriorView(on) {
      state.interiorView = on;
      logoLight.intensity = on ? 0 : 18;
      logoLight.visible = beaconLight.visible = strobeLight.visible = !on;
    },
    // Seconds of a red mist plume out of an engine (ingestion); handled by gore, but the engine coughs here.
    cough(i) { state.cough = 1.5; state.coughEngine = i; },
    update(dt) {
      state.t += dt;
      const t = state.t;
      state.pitch = (A.PITCH_DEG + A.PITCH_WOBBLE_DEG * Math.sin(A.PITCH_WOBBLE_FREQ * t)) * DEG + state.turbPitch + state.diveExtra;
      state.roll = (A.ROLL_A_DEG * Math.sin(A.ROLL_A_FREQ * t) + A.ROLL_B_DEG * Math.sin(A.ROLL_B_FREQ * t)) * DEG + state.turbRoll + state.extraRoll;
      group.rotation.set(state.pitch, 0, state.roll, 'ZXY');
      group.position.y = state.turbHeave;
      // only the frame itself is needed between steps (toWorld/toLocal); the renderer updates the descendants once a frame
      group.updateMatrix();
      if (group.parent) group.matrixWorld.multiplyMatrices(group.parent.matrixWorld, group.matrix); else group.matrixWorld.copy(group.matrix);
      syncFrame();
      // fans: stroboscopic slow visual spin plus a blur disc at cruise RPM
      const rpmK = clamp(state.rpm / A.FAN_RPM, 0, 1.2);
      state.fanAngle += dt * (2.2 + rpmK * 4.5) * (state.cough > 0 ? 0.6 : 1);
      for (const e of engines) { e.fan.rotation.z = state.fanAngle; e.blur.material.opacity = 0.32 * smoothstep(0.4, 0.9, rpmK); }
      if (state.cough > 0) state.cough -= dt;
      hazeMat.uniforms.time.value = t;
      // strobes: double flash every 1.2 s (50 ms on, 80 ms off, 50 ms on)
      state.strobeT = (state.strobeT + dt) % A.STROBE_PERIOD;
      const st = state.strobeT;
      const on = (st < 0.05) || (st > 0.13 && st < 0.18);
      for (const s of strobes) s.spr.scale.setScalar(on ? 9 : 0.01);
      strobeLight.intensity = on ? (state.interiorView ? 110 : 900) : 0;
      if (on && G.rig) {
        // move the shared light to the strobe nearest the camera
        const cam = G.rig.camera.position;
        const dl = cam.distanceToSquared(strobes[0].spr.getWorldPosition(_tmp));
        const dr = cam.distanceToSquared(strobes[1].spr.getWorldPosition(_tmp));
        strobeLight.position.copy(dl < dr ? strobes[0].bulb.position : strobes[1].bulb.position);
      }
      // beacons: 1 Hz red pulse
      state.beaconT = (state.beaconT + dt) % 1;
      const bk = state.beaconT < 0.14 ? 1 - state.beaconT / 0.14 : 0;
      for (const b of beacons) b.spr.scale.setScalar(0.4 + bk * 3.4);
      beaconLight.intensity = state.interiorView ? 0 : bk * 60;
      for (const n of [nav.left, nav.right, nav.tail]) n.spr.scale.setScalar(n.base * (0.95 + Math.random() * 0.05));
      airliner.strobeOn = on;
    },
    // Transform helpers (AF world <-> airliner local)
    // the inverse and the rotations are cached per step (update) instead of recomputed on every call
    toLocal(v, out) { syncFrame(); return out.copy(v).applyMatrix4(_inv); },
    toWorld(v, out) { return out.copy(v).applyMatrix4(group.matrixWorld); },
    dirToWorld(v, out) { syncFrame(); return out.copy(v).applyQuaternion(_qW); }, // keeps the length (forces, not just normals)
    dirToLocal(v, out) { syncFrame(); return out.copy(v).applyQuaternion(_qInv); }
  };
  airliner.update(0);
  return airliner;
}
const _tmp = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _qW = new THREE.Quaternion(), _qInv = new THREE.Quaternion();
