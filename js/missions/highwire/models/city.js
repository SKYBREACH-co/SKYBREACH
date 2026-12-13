// Port Calder at night in the storm: 300 instanced towers drawn with a procedural window shader, two neighbouring
// towers the briefing flight passes between, red aviation lights, neon signs, streams of headlights and tail lights,
// the harbour with ship lights and a lit suspension bridge, the police cordon at Halcyon's base and two news
// helicopters circling with searchlights. Far geometry: one draw call per type. All names are invented.
import * as THREE from 'three';
import { HW } from '../config.js';
import { mulberry32 } from '../../../utils.js';
import { BAG, lightPoints, textCanvas, canvas, canvasTex, mat } from './kit.js';
import { merge, box, cyl, xform } from '../../../models/geom.js';
import { STORM_U } from '../systems/storm.js';
import { AIR_STATION } from '../paths.js';

const C = HW.city, STREET = HW.frame.STREET_Y;

// ---------------------------------------------------------------- the window shader
const WIN_VS = `
  varying vec3 vW; varying vec3 vN; varying float vSeed;
  #include <fog_pars_vertex>
  void main(){
    mat4 M = modelMatrix;
    #ifdef USE_INSTANCING
      M = modelMatrix * instanceMatrix;
    #endif
    vec4 wp = M * vec4(position, 1.0);
    vW = wp.xyz;
    vN = normalize(mat3(M) * normal);
    vSeed = fract(sin(dot(M[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const WIN_FS = `
  uniform float uTime, uFlash, uLit, uSeed; uniform vec2 uCell; uniform vec3 uWall, uGlass, uWarm, uCool, uSky;
  varying vec3 vW; varying vec3 vN; varying float vSeed;
  #include <fog_pars_fragment>
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  void main(){
    vec3 n = normalize(vN);
    vec3 col;
    if (abs(n.y) > 0.5) {
      col = uWall * 0.7;
    } else {
      vec3 t = normalize(vec3(-n.z, 0.0, n.x));
      float u = dot(vW, t) / uCell.x;
      float v = (vW.y + 268.8) / uCell.y;
      vec2 cell = floor(vec2(u, v));
      vec2 f = fract(vec2(u, v));
      float fw = max(fwidth(u), 0.0005), fv = max(fwidth(v), 0.0005);
      float fx = smoothstep(0.0, fw * 1.2 + 0.05, f.x) * smoothstep(1.0, 1.0 - fw * 1.2 - 0.05, f.x);
      float fy = smoothstep(0.0, fv * 1.2 + 0.15, f.y) * smoothstep(1.0, 1.0 - fv * 1.2 - 0.03, f.y);
      float win = fx * fy;
      float r = h21(cell + vSeed * 97.0 + uSeed + floor(n.x * 3.0 + n.z * 7.0 + 4.0) * 13.0);
      // whole floors tend to be lit or dark together, as in real offices
      float fl = h21(vec2(cell.y, vSeed * 31.0 + uSeed));
      float lit = step(1.0 - uLit, mix(r, fl, 0.55));
      float warm = step(0.45, fract(r * 7.3));
      vec3 lc = mix(uCool, uWarm, warm) * (0.16 + 0.22 * fract(r * 13.7));
      float flick = step(0.992, fract(r * 31.1));
      lit *= 1.0 - flick * step(0.6, fract(sin(uTime * (2.0 + r * 9.0) + r * 40.0) * 43.1));
      vec3 glass = uGlass + uSky * (0.12 + 0.2 * fract(r * 3.1));
      vec3 wcol = mix(glass, lc, lit);
      col = mix(uWall, wcol, win);
      float far = smoothstep(0.22, 0.7, max(fw, fv));
      vec3 avg = mix(uWall, mix(uGlass + uSky * 0.2, (uWarm + uCool) * 0.13, uLit), 0.7);
      avg *= 0.45 + 0.6 * fl;
      col = mix(col, avg * 0.7, far);
    }
    col += uFlash * vec3(0.12, 0.13, 0.17) * (0.5 + 0.5 * max(0.0, n.y));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/** The procedural window material (Halcyon below floor 59, every city tower): a 1.5 x 4.2 m grid, 35% lit. */
export function windowMaterial({ seed = 1, wall = '#14171b', lit = HW.tower.LIT_WINDOWS } = {}) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uLit: { value: lit }, uSeed: { value: seed }, uCell: { value: new THREE.Vector2(HW.tower.PANE_W, HW.tower.PANE_H) },
    uWall: { value: new THREE.Color(wall) }, uGlass: { value: new THREE.Color('#0b0f14') }, uSky: { value: new THREE.Color('#26303e') },
    uWarm: { value: new THREE.Color('#ffc887') }, uCool: { value: new THREE.Color('#c4e2ff') }
  }]);
  uniforms.uTime = STORM_U.uTime; uniforms.uFlash = STORM_U.uFlash;
  return BAG.add(new THREE.ShaderMaterial({ uniforms, vertexShader: WIN_VS, fragmentShader: WIN_FS, fog: true }));
}

// ---------------------------------------------------------------- streets: dashed streams of lights
const STREET_VS = `
  varying float vS; varying float vSide; varying float vId; varying vec2 vXZ;
  #include <fog_pars_vertex>
  void main(){
    mat4 M = modelMatrix * instanceMatrix;
    vec4 wp = M * vec4(position, 1.0);
    vXZ = wp.xz;
    vec3 ax = normalize(M[0].xyz);
    vS = dot(wp.xz, ax.xz);
    vSide = uv.y;
    vId = fract(sin(dot(M[3].xz, vec2(3.1, 7.7))) * 437.5);
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const STREET_FS = `
  uniform float uTime; uniform vec3 uHole; varying float vS; varying float vSide; varying float vId; varying vec2 vXZ;
  #include <fog_pars_fragment>
  void main(){
    if (distance(vXZ, uHole.xy) < uHole.z) discard;      // no traffic across the air station's apron
    float lane = step(0.5, vSide);
    float dir = lane * 2.0 - 1.0;
    float s = vS + dir * uTime * (11.0 + vId * 6.0);
    float gap = 7.0 + vId * 9.0;
    float d = fract(s / gap + vId * 13.0);
    float car = smoothstep(0.0, 0.05, d) * smoothstep(0.32, 0.27, d) * step(0.25, fract(floor(s / gap) * 0.37 + vId));
    float edge = smoothstep(0.0, 0.2, abs(vSide - 0.5) * 2.0) * smoothstep(1.0, 0.8, abs(vSide - 0.5) * 2.0);
    vec3 head = vec3(1.0, 0.86, 0.62), tail = vec3(1.0, 0.12, 0.06);
    vec3 col = mix(tail, head, lane) * car * edge * 0.9 + vec3(0.05, 0.03, 0.012) * 0.25;
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }`;

// ---------------------------------------------------------------- the harbour
const SEA_FS = `
  uniform float uTime, uFlash; varying vec3 vW;
  #include <fog_pars_fragment>
  float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main(){
    vec2 q = vW.xz * 0.05 + vec2(uTime * 0.05, uTime * 0.02);
    float w = h(floor(q * 6.0)) * 0.5 + h(floor(q * 17.0 + 3.0)) * 0.5;
    float glint = smoothstep(0.93, 1.0, w) * smoothstep(1400.0, 600.0, abs(vW.x));
    vec3 col = vec3(0.012, 0.016, 0.022) + vec3(0.28, 0.17, 0.08) * glint * 0.5 + vec3(0.25, 0.28, 0.35) * uFlash * 0.6;
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }`;
const SEA_VS = `
  varying vec3 vW;
  #include <fog_pars_vertex>
  void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

/** Cheap news helicopter: body, tail, skids and a rotor disc, plus its additive searchlight cone. */
function newsHeli() {
  const g = new THREE.Group();
  const body = merge([
    xform(new THREE.SphereGeometry(1, 12, 8), { scale: [1.1, 1.0, 2.2] }),
    box(0.3, 0.35, 5.5, [0, 0.25, 4.6]), box(0.12, 1.4, 0.8, [0, 0.9, 7.3]),
    box(0.1, 0.1, 3.2, [-0.9, -1.2, 0]), box(0.1, 0.1, 3.2, [0.9, -1.2, 0])
  ]);
  g.add(new THREE.Mesh(BAG.add(body), mat({ colour: '#d8dde3', roughness: 0.4, metalness: 0.3 })));
  const disc = new THREE.Mesh(BAG.add(new THREE.CircleGeometry(5.2, 24).rotateX(-Math.PI / 2).translate(0, 1.3, 0)),
    BAG.add(new THREE.MeshBasicMaterial({ color: '#202428', transparent: true, opacity: 0.25, depthWrite: false })));
  g.add(disc);
  // the searchlight: an additive cone from the nose to the street
  const coneGeo = BAG.add(new THREE.ConeGeometry(18, 1, 24, 1, true).translate(0, -0.5, 0));
  const cone = new THREE.Mesh(coneGeo, BAG.add(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uCol: { value: new THREE.Color('#fff2d8') } },
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = -position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uCol; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(1.0 - abs(dot(vN, vV)), 1.5); float a = (1.0 - vY) * 0.10 * (0.3 + rim); gl_FragColor = vec4(uCol * a, a); }'
  })));
  cone.position.set(0, -0.9, -1.8);
  g.add(cone);
  g.userData.cone = cone;
  return g;
}

/**
 * Build the city. Returns { group, update(dt, t) } — update moves the news helicopters (everything else animates
 * in its shaders from the storm's time uniform).
 */
export function buildCity(quality) {
  const rng = mulberry32(5150);
  const group = new THREE.Group(); group.name = 'city';
  const low = quality === 'low';

  // ---------------------------------------------------------------- towers on a street grid
  const BLOCK = 80, STREET_W = 14;
  const towers = [];
  const tooClose = (x, z, r) => Math.hypot(x, z) < r;
  let guard = 0;
  while (towers.length < C.TOWERS && guard++ < 20000) {
    const bx = Math.round((rng() * 2 - 1) * C.RADIUS / BLOCK), bz = Math.round((rng() * 2 - 1) * C.RADIUS / BLOCK);
    const cx = bx * BLOCK + BLOCK / 2, cz = bz * BLOCK + BLOCK / 2;
    if (Math.hypot(cx, cz) > C.RADIUS || tooClose(cx, cz, 110) || cz > C.HARBOUR_Z - 40) continue;
    if (Math.hypot(cx - AIR_STATION.origin.x, cz - AIR_STATION.origin.z) < 170) continue;     // the air station apron
    if (C.NEIGHBOURS.some((n) => Math.hypot(cx - n.pos[0], cz - n.pos[2]) < 70)) continue;
    // one or two buildings per block
    const n = rng() < 0.35 ? 2 : 1;
    for (let k = 0; k < n && towers.length < C.TOWERS; k++) {
      const w = 18 + rng() * 26, d = 18 + rng() * 26;
      const ox = n === 2 ? (k ? 1 : -1) * (BLOCK - STREET_W) / 4 : 0;
      const centreBias = 1 - Math.min(1, Math.hypot(cx, cz) / C.RADIUS);
      const h = C.MIN_H + Math.pow(rng(), 1.8) * (C.MAX_H - C.MIN_H) * (0.45 + 0.55 * centreBias);
      if (towers.some((t) => Math.abs(t.x - (cx + ox)) < (t.w + w) / 2 && Math.abs(t.z - cz) < (t.d + d) / 2)) continue;
      towers.push({ x: cx + ox, z: cz, w: n === 2 ? Math.min(w, (BLOCK - STREET_W) / 2 - 2) : Math.min(w, BLOCK - STREET_W - 4), d: Math.min(d, BLOCK - STREET_W - 4), h, rot: rng() < 0.85 ? 0 : (rng() - 0.5) * 0.4 });
    }
  }
  const unit = BAG.add(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const cityMat = windowMaterial({ seed: 3 });
  const im = new THREE.InstancedMesh(unit, cityMat, towers.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  towers.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
    im.setMatrixAt(i, m4.compose(p.set(t.x, STREET, t.z), q, s.set(t.w, t.h, t.d)));
  });
  im.frustumCulled = false;
  group.add(im);
  // the two neighbours: taller, darker glass, the briefing flight threads between them
  const nb = new THREE.InstancedMesh(unit, windowMaterial({ seed: 9, wall: '#101317', lit: 0.28 }), C.NEIGHBOURS.length);
  C.NEIGHBOURS.forEach((n, i) => nb.setMatrixAt(i, m4.compose(p.set(n.pos[0], n.pos[1], n.pos[2]), q.identity(), s.set(n.w, n.h, n.w))));
  nb.frustumCulled = false;
  group.add(nb);

  // ---------------------------------------------------------------- red aviation lights on every top
  const avi = towers.filter((t) => t.h > 70).map((t, i) => ({ pos: [t.x, STREET + t.h + 1.5, t.z], colour: '#ff2018', size: 2.4, phase: (i * 0.37) % 1, mode: 1 }));
  for (const n of C.NEIGHBOURS) for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) avi.push({ pos: [n.pos[0] + dx * n.w / 2, n.pos[1] + n.h + 1, n.pos[2] + dz * n.w / 2], colour: '#ff2018', size: 2.6, phase: 0, mode: 1 });
  group.add(lightPoints(avi, { hz: 0.8, time: STORM_U.uTime }));

  // ---------------------------------------------------------------- streets: the ground and the light streams
  const ground = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2)), mat({ colour: '#0b0b0c', roughness: 0.4, metalness: 0 }));
  ground.position.set(0, STREET - 0.05, -1500 + C.HARBOUR_Z);
  ground.scale.set(1, 1, 1);
  group.add(ground);
  const streets = [];
  const span = Math.ceil(C.RADIUS / BLOCK);
  for (let i = -span; i <= span; i++) {
    const c = i * BLOCK;
    if (Math.abs(c) > C.RADIUS) continue;
    const L = 2 * Math.sqrt(C.RADIUS * C.RADIUS - c * c);
    const zEnd = Math.min(C.HARBOUR_Z - 10, L / 2);
    // north-south avenue at x = c (stops at the harbour)
    streets.push({ x: c, z: (-L / 2 + zEnd) / 2, len: zEnd + L / 2, rot: Math.PI / 2 });
    // east-west street at z = c
    if (c < C.HARBOUR_Z - 10) streets.push({ x: 0, z: c, len: L, rot: 0 });
  }
  const sgeo = BAG.add(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const smat = BAG.add(new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), vertexShader: STREET_VS, fragmentShader: STREET_FS,
    fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  smat.uniforms.uTime = STORM_U.uTime;
  smat.uniforms.uHole = { value: new THREE.Vector3(AIR_STATION.origin.x, AIR_STATION.origin.z, 150) };
  const sim = new THREE.InstancedMesh(sgeo, smat, streets.length);
  streets.forEach((st, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), st.rot); sim.setMatrixAt(i, m4.compose(p.set(st.x, STREET + 0.15, st.z), q, s.set(st.len, 1, 7))); });
  sim.frustumCulled = false;
  group.add(sim);
  // street lamps: warm points along the avenues
  if (!low) {
    const lamps = [];
    for (const st of streets) {
      const n = Math.floor(st.len / 45);
      for (let k = 0; k < n; k++) {
        const a = -st.len / 2 + (k + 0.5) * st.len / n;
        const x = st.rot ? st.x : st.x + a, z = st.rot ? st.z + a : st.z;
        if (Math.hypot(x, z) < 60) continue;
        if (Math.hypot(x - AIR_STATION.origin.x, z - AIR_STATION.origin.z) < 170) continue;   // the station's own floodlights
        lamps.push({ pos: [x + (st.rot ? 4.5 : 0), STREET + 8, z + (st.rot ? 0 : 4.5)], colour: '#ffb060', size: 1.6, mode: 0 });
      }
    }
    group.add(lightPoints(lamps, { time: STORM_U.uTime }));
  }

  // ---------------------------------------------------------------- the harbour and the bridge
  const seaU = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]);
  seaU.uTime = STORM_U.uTime; seaU.uFlash = STORM_U.uFlash;
  const sea = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(8000, 4000).rotateX(-Math.PI / 2)),
    BAG.add(new THREE.ShaderMaterial({ uniforms: seaU, vertexShader: SEA_VS, fragmentShader: SEA_FS, fog: true })));
  sea.position.set(0, STREET - 1.5, C.HARBOUR_Z + 2000);
  group.add(sea);
  const quay = new THREE.Mesh(BAG.add(box(8000, 3, 12, [0, STREET - 1.4, C.HARBOUR_Z])), mat({ colour: '#3a3936', roughness: 0.8 }));
  group.add(quay);
  // ships at anchor: hull lights and a masthead light each
  const ships = [];
  for (let i = 0; i < 14; i++) {
    const x = (rng() - 0.5) * 3000, z = C.HARBOUR_Z + 250 + rng() * 1500, L = 60 + rng() * 120;
    for (let k = 0; k < 5; k++) ships.push({ pos: [x - L / 2 + k * L / 4, STREET + 6, z], colour: '#ffd8a0', size: 1.8, mode: 0 });
    ships.push({ pos: [x, STREET + 26, z], colour: '#ffffff', size: 2.2, mode: 0 });
    ships.push({ pos: [x + L / 2, STREET + 8, z], colour: i % 2 ? '#30ff60' : '#ff3020', size: 1.6, mode: 0 });
  }
  // the suspension bridge across the harbour mouth
  const BR = { z: C.HARBOUR_Z + 520, x0: -1100, x1: 900, towers: [-450, 250], deck: 62, top: 160 };
  const bridgeGeo = [box(BR.x1 - BR.x0, 4, 26, [(BR.x0 + BR.x1) / 2, STREET + BR.deck, BR.z])];
  for (const tx of BR.towers) {
    bridgeGeo.push(box(8, BR.top, 6, [tx, STREET + BR.top / 2, BR.z - 14]), box(8, BR.top, 6, [tx, STREET + BR.top / 2, BR.z + 14]));
    bridgeGeo.push(box(8, 6, 34, [tx, STREET + BR.top - 10, BR.z]), box(8, 6, 34, [tx, STREET + BR.deck - 8, BR.z]));
  }
  group.add(new THREE.Mesh(BAG.add(merge(bridgeGeo)), mat({ colour: '#5a6068', roughness: 0.6, metalness: 0.4 })));
  // main cables as catenaries, with lights strung along them
  const cablePts = [], bl = [];
  const cableY = (x) => {
    const [a, b] = BR.towers, mid = (a + b) / 2, half = (b - a) / 2;
    if (x >= a && x <= b) { const u = (x - mid) / half; return BR.deck + 8 + (BR.top - BR.deck - 8) * u * u; }
    const end = x < a ? BR.x0 : BR.x1, t = x < a ? a : b;
    return BR.deck + 4 + (BR.top - BR.deck - 4) * (x - end) / (t - end);
  };
  for (const side of [-14, 14]) {
    let prev = null;
    for (let x = BR.x0; x <= BR.x1; x += 25) {
      const y = STREET + cableY(x);
      if (prev) cablePts.push(prev[0], prev[1], prev[2], x, y, BR.z + side);
      prev = [x, y, BR.z + side];
      bl.push({ pos: [x, y + 0.5, BR.z + side], colour: '#e8f2ff', size: 2.0, mode: 0 });
      bl.push({ pos: [x, STREET + BR.deck + 3, BR.z + side * 0.9], colour: '#ffcf80', size: 1.6, mode: 0 });
    }
  }
  for (const tx of BR.towers) bl.push({ pos: [tx, STREET + BR.top + 2, BR.z], colour: '#ff2018', size: 3, mode: 1 });
  const cg = BAG.add(new THREE.BufferGeometry()); cg.setAttribute('position', new THREE.Float32BufferAttribute(cablePts, 3));
  group.add(new THREE.LineSegments(cg, BAG.add(new THREE.LineBasicMaterial({ color: '#7d858f' }))));
  group.add(lightPoints(ships.concat(bl), { hz: 0.8, time: STORM_U.uTime }));

  // ---------------------------------------------------------------- neon signs (one atlas, one draw)
  const atlas = canvas(1024, 1024), ag = atlas.getContext('2d');
  const NEON_COL = ['#ff3fb4', '#3fe8ff', '#ffb43f', '#5dff7a'];
  C.NEON.forEach((name, i) => ag.drawImage(textCanvas(name, { w: 1024, h: 256, colour: '#fff', glow: NEON_COL[i], font: '700 150px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif' }), 0, i * 256));
  const ntex = canvasTex(atlas, { mip: true });
  const signGeos = [];
  const signAt = [
    { t: towers.find((t) => t.z < -200 && t.h > 90) || towers[0], face: 'S', w: 40 },
    { t: towers.find((t) => t.x > 150 && Math.abs(t.z) < 250 && t.h > 70) || towers[1], face: 'W', w: 56 },
    { t: towers.find((t) => t.z > 300 && t.z < C.HARBOUR_Z - 60 && t.h > 60) || towers[2], face: 'N', w: 70 },
    { t: towers.find((t) => t.x < -150 && t.z > 0 && t.h > 100) || towers[3], face: 'E', w: 46 }
  ];
  signAt.forEach((sa, i) => {
    const t = sa.t, w = Math.min(sa.w, (sa.face === 'N' || sa.face === 'S' ? t.w : t.d) * 0.95), h = w / 4;
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, (3 - i) / 4 + uv.getY(k) / 4);
    const y = STREET + t.h * 0.82;
    const rot = { N: Math.PI, S: 0, E: Math.PI / 2, W: -Math.PI / 2 }[sa.face];
    const off = { N: [0, -t.d / 2 - 0.6], S: [0, t.d / 2 + 0.6], E: [t.w / 2 + 0.6, 0], W: [-t.w / 2 - 0.6, 0] }[sa.face];
    signGeos.push(xform(g, { pos: [t.x + off[0], y, t.z + off[1]], rot: [0, rot, 0] }));
  });
  group.add(new THREE.Mesh(BAG.add(merge(signGeos)), BAG.add(new THREE.MeshBasicMaterial({ map: ntex, transparent: true, depthWrite: false, color: new THREE.Color(1.6, 1.6, 1.6), toneMapped: false }))));

  // ---------------------------------------------------------------- the police cordon at the base
  const cars = [], beacons = [], tape = [];
  for (let i = 0; i < C.POLICE_CARS; i++) {
    const side = i < 4 ? 1 : -1, k = i % 4;
    const x = -24 + k * 16 + (rng() - 0.5) * 3, z = side * (32 + rng() * 6), yaw = (rng() - 0.5) * 0.8 + (side > 0 ? 0 : Math.PI);
    cars.push(xform(merge([box(1.9, 0.8, 4.6, [0, 0.55, 0]), box(1.6, 0.55, 2.3, [0, 1.2, -0.2])]), { pos: [x, STREET, z], rot: [0, yaw, 0] }));
    beacons.push({ pos: [x - 0.4, STREET + 1.6, z], colour: '#ff2020', colour2: '#2040ff', size: 1.4, phase: rng(), mode: 2 });
    beacons.push({ pos: [x + 0.4, STREET + 1.6, z], colour: '#2040ff', colour2: '#ff2020', size: 1.4, phase: rng(), mode: 2 });
  }
  group.add(new THREE.Mesh(BAG.add(merge(cars)), mat({ colour: '#e6e8ea', roughness: 0.35, metalness: 0.4 })));
  group.add(lightPoints(beacons, { hz: 1.6, time: STORM_U.uTime, size: 1 }));
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, b = ((i + 1) / 24) * Math.PI * 2, R = 44;
    tape.push(Math.cos(a) * R, STREET + 1, Math.sin(a) * R, Math.cos(b) * R, STREET + 1, Math.sin(b) * R);
  }
  const tg = BAG.add(new THREE.BufferGeometry()); tg.setAttribute('position', new THREE.Float32BufferAttribute(tape, 3));
  group.add(new THREE.LineSegments(tg, BAG.add(new THREE.LineBasicMaterial({ color: '#f2c230' }))));

  // ---------------------------------------------------------------- news helicopters
  const news = [];
  for (let i = 0; i < C.NEWS_HELIS; i++) {
    const h = newsHeli();
    h.userData.phase = i * Math.PI;
    h.userData.blink = lightPoints([{ pos: [0, -1.2, 0], colour: '#ff2020', size: 1.2, mode: 1, phase: i * 0.5 }], { hz: 1, time: STORM_U.uTime });
    h.add(h.userData.blink);
    group.add(h);
    news.push(h);
  }
  const up = new THREE.Vector3(0, 1, 0), aim = new THREE.Vector3(), tmp = new THREE.Vector3();
  function update(dt, t) {
    for (const h of news) {
      const a = h.userData.phase + t * 0.06;
      h.position.set(Math.cos(a) * C.NEWS_R, C.NEWS_Y + Math.sin(t * 0.3 + h.userData.phase) * 3, Math.sin(a) * C.NEWS_R);
      h.rotation.set(0, -a - Math.PI, 0.12);
      // the searchlight sweeps the tower's base and lower floors
      const cone = h.userData.cone;
      aim.set(Math.sin(t * 0.21 + h.userData.phase) * 25, STREET + 60 + Math.sin(t * 0.13) * 50, Math.cos(t * 0.17) * 25);
      h.updateMatrixWorld();
      cone.getWorldPosition(tmp);
      const L = aim.distanceTo(tmp);
      cone.scale.set(1, L, 1);
      const dir = aim.sub(tmp).normalize();
      const qq = new THREE.Quaternion().setFromUnitVectors(up.set(0, -1, 0), dir);
      const parentQ = h.getWorldQuaternion(new THREE.Quaternion()).invert();
      cone.quaternion.copy(parentQ.multiply(qq));
      up.set(0, 1, 0);
    }
  }
  return { group, update, towers, news };
}
