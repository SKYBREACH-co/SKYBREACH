// Weapons and gear. Every model: origin at the right-hand grip, barrel along -Z, +Y up (metres).
// group.userData.sockets holds named points the animation and gameplay code use:
//   handR / handL: wrist position + hand orientation for the IK (weapon space)
//   muzzle, sight (eye line), magwell (reload targets are relative to it), charging, eject
import * as THREE from 'three';
import { roundedBox, merge, tint, xform } from './geom.js';
import { makeGlow } from '../textures.js';
import { mulberry32, clamp } from '../utils.js';

const D = Math.PI / 180;
// Legacy base colours: a colour given to Kit.add multiplies these (the older models were tuned that way); Kit.paint
// takes a finished colour as is.
const BASE = { metal: '#2A2C2F', poly: '#1E1F21', shield: '#23262A' };

// Finish maps: a fine Cerakote / polymer stipple as a normal map and a roughness map (G) with soft handling smudges,
// both tileable, laid on every part by box-projected UVs so parts of any size show the same grain.
let FINISH = null;
function finishMaps(size = 256) {
  if (FINISH) return FINISH;
  const rng = mulberry32(73), H = new Float32Array(size * size), S = new Float32Array(size * size);
  const octave = (out, n, amp) => {
    const g = new Float32Array(n * n); for (let i = 0; i < n * n; i++) g[i] = rng();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x / size * n, fy = y / size * n, ix = Math.floor(fx), iy = Math.floor(fy);
      let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const a = g[iy % n * n + ix % n], b = g[iy % n * n + (ix + 1) % n], c = g[(iy + 1) % n * n + ix % n], d = g[(iy + 1) % n * n + (ix + 1) % n];
      out[y * size + x] += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty);
    }
  };
  octave(H, 64, 0.45); octave(H, 128, 0.35); octave(H, 256, 0.2);
  octave(S, 4, 0.6); octave(S, 16, 0.4);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cn = mk(), cr = mk(), gn = cn.getContext('2d'), gr = cr.getContext('2d');
  const In = gn.createImageData(size, size), Ir = gr.createImageData(size, size);
  const h = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (h(x + 1, y) - h(x - 1, y)) * 3.2, dy = (h(x, y + 1) - h(x, y - 1)) * 3.2;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    In.data[i] = (-dx / l * 0.5 + 0.5) * 255; In.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; In.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; In.data[i + 3] = 255;
    const r = 0.8 + 0.12 * H[y * size + x] + 0.16 * (S[y * size + x] - 0.5);
    Ir.data[i] = 255; Ir.data[i + 1] = Math.max(0, Math.min(255, r * 255)); Ir.data[i + 2] = 255; Ir.data[i + 3] = 255;
  }
  gn.putImageData(In, 0, 0); gr.putImageData(Ir, 0, 0);
  const t = (c) => { const x = new THREE.CanvasTexture(c); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = 4; x.needsUpdate = true; return x; };
  FINISH = { normal: t(cn), rough: t(cr) };
  return FINISH;
}

let MATS = null;
function mats() {
  if (MATS) return MATS;
  const F = finishMaps();
  MATS = {
    // hard-anodised and Cerakoted metal: part dielectric, so it keeps its colour under any light, with a satin sheen
    metal: new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.62, metalness: 0.5, vertexColors: true, normalMap: F.normal, normalScale: new THREE.Vector2(0.22, 0.22), roughnessMap: F.rough }),
    poly: new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.86, metalness: 0, vertexColors: true, normalMap: F.normal, normalScale: new THREE.Vector2(0.45, 0.45), roughnessMap: F.rough }),
    blade: new THREE.MeshStandardMaterial({ color: '#9AA0A6', roughness: 0.28, metalness: 0.95 }),
    reticle: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#8FC0E0', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, envMapIntensity: 1.6 }),
    laser: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 3, 1.2), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
    led: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 3, 0.6) }),
    screen: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.9, 1.2) }),
    lanceTip: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.4, 0.4) }),
    shield: new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.75, metalness: 0.1, vertexColors: true, normalMap: F.normal, normalScale: new THREE.Vector2(0.3, 0.3) }),
    lens: new THREE.MeshStandardMaterial({ color: '#0E1216', roughness: 0.08, metalness: 0.2, emissive: new THREE.Color('#2A3440'), emissiveIntensity: 0.4 }),
    flashGlow: makeGlow(64)
  };
  return MATS;
}

const _wc = new THREE.Color(), _wb = new THREE.Color();
const UV_TILE = 0.06;
// Accumulates parts per material and builds one mesh per material. Every part gets box-projected UVs for the finish
// maps; painted parts also get worn edges (lighter where the rounded corners turn, from the vertex normals).
class Kit {
  constructor() { this.parts = { metal: [], poly: [], shield: [] }; }
  add(mat, geo, colour = '#FFFFFF') { return this.paint(mat, geo, _wb.set(BASE[mat]).multiply(_wc.set(colour)).getHexString(), 0); }
  paint(mat, geo, colour, wear = mat === 'metal' ? 0.5 : 0.28) {
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const p = geo.attributes.position, n = geo.attributes.normal, cnt = p.count;
    const col = new Float32Array(cnt * 3), uv = new Float32Array(cnt * 2);
    const c = new THREE.Color('#' + String(colour).replace('#', ''));
    for (let i = 0; i < cnt; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      const w = wear ? wear * clamp((1 - Math.max(ax, ay, az) - 0.1) / 0.3, 0, 1) : 0;
      col[i * 3] = c.r + (0.16 - c.r * 0.25) * w; col[i * 3 + 1] = c.g + (0.16 - c.g * 0.25) * w; col[i * 3 + 2] = c.b + (0.155 - c.b * 0.25) * w;
      let u, v;
      if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); } else if (ay >= az) { u = p.getX(i); v = p.getZ(i); } else { u = p.getX(i); v = p.getY(i); }
      uv[i * 2] = u / UV_TILE; uv[i * 2 + 1] = v / UV_TILE;
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.parts[mat].push(geo);
    return this;
  }
  build(group) {
    const M = mats();
    for (const k in this.parts) {
      if (!this.parts[k].length) continue;
      const mesh = new THREE.Mesh(merge(this.parts[k]), M[k]);
      mesh.castShadow = true;
      mesh.name = k;
      group.add(mesh);
    }
    return group;
  }
}
/** A bevelled side profile: pts are [z, y] in weapon space (a closed outline, smoothed through), extruded across X. */
function profile(pts, width, { bevel = 0.004, x = 0, smooth = true, holes = [] } = {}) {
  const sh = new THREE.Shape();
  const V = pts.map(([z, y]) => new THREE.Vector2(-z, y));
  sh.moveTo(V[0].x, V[0].y);
  if (smooth) sh.splineThru([...V.slice(1), V[0]]); else { for (const v of V.slice(1)) sh.lineTo(v.x, v.y); sh.closePath(); }
  for (const hp of holes) { const hh = new THREE.Path(); hh.moveTo(-hp[0][0], hp[0][1]); hh.splineThru([...hp.slice(1).map(([z, y]) => new THREE.Vector2(-z, y)), new THREE.Vector2(-hp[0][0], hp[0][1])]); sh.holes.push(hh); }
  const depth = Math.max(0.001, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2);
  g.translate(x, 0, 0);
  g.computeVertexNormals();
  return g;
}
/** A bevelled front profile: pts are [x, y] (an outline, optionally with holes), extruded along Z from z0 to z1. */
function front(pts, z0, z1, { bevel = 0.003, holes = [] } = {}) {
  const sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) sh.lineTo(x, y); sh.closePath();
  for (const hp of holes) { const hh = new THREE.Path(); hh.moveTo(hp[0][0], hp[0][1]); for (const [x, y] of hp.slice(1)) hh.lineTo(x, y); hh.closePath(); sh.holes.push(hh); }
  const depth = Math.max(0.001, Math.abs(z1 - z0) - bevel * 2);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelOffset: -bevel * 0.8, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, Math.min(z0, z1) + bevel);
  g.computeVertexNormals();
  return g;
}
/** A rounded-rectangle outline (x, y centre, half sizes, corner radius) for front(). */
function rrect(cx, cy, hw, hh, r, n = 3) {
  const out = [];
  const corner = (x, y, a0) => { for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; out.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); } };
  corner(cx + hw - r, cy + hh - r, 0); corner(cx - hw + r, cy + hh - r, Math.PI / 2); corner(cx - hw + r, cy - hh + r, Math.PI); corner(cx + hw - r, cy - hh + r, Math.PI * 1.5);
  return out;
}
const RB = (w, h, d, r, pos, rot) => xform(roundedBox(w, h, d, r, 1), { pos, rot });
const BX = (w, h, d, pos, rot) => xform(new THREE.BoxGeometry(w, h, d), { pos, rot });
const CZ = (r0, r1, len, zc, y = 0, seg = 12, x = 0) => xform(new THREE.CylinderGeometry(r0, r1, len, seg), { pos: [x, y, zc], rot: [Math.PI / 2, 0, 0] });

function socket(pos, euler) {
  return { pos: new THREE.Vector3(...pos), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...(euler || [0, 0, 0]).map((a) => a * D))) };
}

// Picatinny rail: a strip with cross slots
function rail(kit, z0, z1, y, x = 0, vertical = false) {
  const len = Math.abs(z1 - z0);
  kit.add('metal', vertical ? BX(0.008, 0.021, len, [x, y, (z0 + z1) / 2]) : BX(0.021, 0.008, len, [x, y, (z0 + z1) / 2]));
  const n = Math.floor(len / 0.01);
  for (let i = 0; i < n; i += 2) {
    const z = Math.min(z0, z1) + 0.005 + i * 0.01;
    kit.add('metal', vertical ? BX(0.012, 0.024, 0.005, [x, y, z]) : BX(0.024, 0.011, 0.005, [x, y + 0.002, z]));
  }
}

function irLaser(group, pos) {
  // PEQ box with an IR beam only visible through NVGs (the render code toggles objects with userData.ir)
  const M = mats();
  const beamGeo = new THREE.CylinderGeometry(0.0015, 0.012, 1, 5, 1, true);
  beamGeo.translate(0, -0.5, 0);
  beamGeo.rotateX(-Math.PI / 2);
  const beam = new THREE.Mesh(beamGeo, M.laser);
  beam.position.set(pos[0], pos[1], pos[2]);
  beam.scale.set(1, 1, 25);
  beam.userData.ir = true;
  beam.visible = false;
  beam.renderOrder = 6;
  beam.name = 'laser';
  group.add(beam);
  return beam;
}

// ---------------- MK7 carbine (original design: short suppressed carbine, holo sight, IR laser)
// Black hard-anodised receivers, coyote furniture (M-LOK handguard, stock, grip, magazine), a high-temperature
// grey suppressor; parts are bevelled profiles so the edges catch the light, with worn edges and a stippled finish.
const MK7C = { blk: '#2A2C30', blk2: '#1D1E21', cy: '#7C6C53', cy2: '#6C5D47', sup: '#45464A', steel: '#6B6E73', rub: '#151617', slot: '#0D0E10', brass: '#B8925A', green: '#4C5544' };
export function buildMK7(opts = {}) {
  const g = new THREE.Group(); g.name = 'mk7';
  const k = new Kit(), C = MK7C;
  // ---- lower receiver: magwell with a flared mouth, trigger guard, controls, takedown pins
  k.paint('metal', profile([[-0.142, 0.05], [0.066, 0.05], [0.068, 0.014], [0.034, 0.0], [-0.036, 0.0], [-0.04, -0.028], [-0.112, -0.028], [-0.12, -0.004], [-0.142, 0.026]], 0.036, { smooth: false, bevel: 0.003 }), C.blk);
  // the magwell's flared mouth
  for (const sx of [-1, 1]) k.paint('metal', RB(0.005, 0.009, 0.082, 0.002, [sx * 0.0195, -0.03, -0.076]), C.blk2);
  for (const z of [-0.1155, -0.0365]) k.paint('metal', RB(0.044, 0.009, 0.005, 0.002, [0, -0.03, z]), C.blk2);
  k.paint('metal', xform(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.002, -0.07), new THREE.Vector3(0, -0.022, -0.066), new THREE.Vector3(0, -0.031, -0.045), new THREE.Vector3(0, -0.031, -0.012), new THREE.Vector3(0, -0.02, 0.006)]), 16, 0.0034, 6), {}), C.blk2, 0);
  k.paint('metal', profile([[-0.022, 0.0], [-0.027, -0.012], [-0.025, -0.021], [-0.019, -0.017], [-0.019, 0.0]], 0.006, { bevel: 0.0015 }), C.steel, 0.2);   // trigger
  for (const sx of [-1, 1]) {
    k.paint('metal', RB(0.004, 0.007, 0.024, 0.002, [sx * 0.0195, 0.034, 0.024], [0.5, 0, 0]), C.blk2);                                   // selector
    k.paint('metal', xform(new THREE.CylinderGeometry(0.0035, 0.0035, 0.041, 8), { pos: [0, 0.04, 0.054], rot: [0, 0, Math.PI / 2] }), C.steel, 0); // takedown pins
    k.paint('metal', xform(new THREE.CylinderGeometry(0.0035, 0.0035, 0.041, 8), { pos: [0, 0.042, -0.128], rot: [0, 0, Math.PI / 2] }), C.steel, 0);
  }
  k.paint('metal', xform(new THREE.CylinderGeometry(0.0062, 0.0062, 0.006, 10), { pos: [0.0195, 0.022, -0.03], rot: [0, 0, Math.PI / 2] }), C.blk2, 0); // magazine release
  k.paint('metal', RB(0.004, 0.024, 0.012, 0.002, [-0.0195, 0.022, -0.036]), C.blk2);                                                       // bolt catch
  // ---- upper receiver: ejection port and dust cover, brass deflector, forward assist, charging handle
  k.paint('metal', profile([[-0.166, 0.05], [0.087, 0.05], [0.087, 0.103], [-0.166, 0.103]], 0.032, { smooth: false, bevel: 0.0025 }), C.blk);
  k.paint('metal', RB(0.002, 0.017, 0.056, 0.001, [0.0166, 0.074, -0.03]), C.slot, 0);
  k.paint('metal', RB(0.0025, 0.019, 0.06, 0.001, [0.0172, 0.07, -0.03]), C.blk2);
  k.paint('metal', xform(new THREE.CylinderGeometry(0.0018, 0.0018, 0.064, 6), { pos: [0.0175, 0.06, -0.03], rot: [Math.PI / 2, 0, 0] }), C.steel, 0);
  k.paint('metal', profile([[0.006, 0.098], [0.03, 0.098], [0.026, 0.072], [0.012, 0.08]], 0.012, { x: 0.021, bevel: 0.002 }), C.blk);       // brass deflector
  k.paint('metal', xform(new THREE.CylinderGeometry(0.0085, 0.0085, 0.032, 12), { pos: [0.021, 0.08, 0.038], rot: [Math.PI / 2 - 0.25, 0, 0] }), C.blk, 0);
  k.paint('metal', xform(new THREE.CylinderGeometry(0.0095, 0.0095, 0.008, 12), { pos: [0.021, 0.084, 0.055], rot: [Math.PI / 2 - 0.25, 0, 0] }), C.steel, 0);
  k.paint('metal', RB(0.012, 0.008, 0.05, 0.003, [0, 0.1, 0.085]), C.blk2);
  k.paint('metal', profile([[0.098, 0.096], [0.112, 0.096], [0.114, 0.106], [0.098, 0.106]], 0.054, { smooth: false, bevel: 0.0025 }), C.blk2);  // charging handle
  k.paint('metal', RB(0.012, 0.009, 0.018, 0.003, [-0.031, 0.101, 0.106]), C.blk2);
  rail(k, 0.062, -0.162, 0.108);
  // ---- pistol grip (coyote, stippled, finger bumps and a beavertail)
  k.paint('poly', profile([[0.0, 0.003], [0.005, -0.03], [0.001, -0.049], [0.011, -0.068], [0.009, -0.088], [0.022, -0.111], [0.046, -0.117], [0.067, -0.11],
    [0.059, -0.07], [0.051, -0.03], [0.047, -0.007], [0.061, 0.004], [0.053, 0.012], [0.03, 0.007]], 0.03, { bevel: 0.006 }), C.cy);
  k.paint('poly', profile([[0.024, -0.111], [0.068, -0.112], [0.07, -0.118], [0.024, -0.118]], 0.031, { smooth: false, bevel: 0.002 }), C.cy2);
  // ---- buffer tube, castle nut, the stock (cheek weld, sling cup, lightening cut-outs, rubber butt pad)
  k.paint('metal', CZ(0.0155, 0.0155, 0.2, 0.17, 0.072, 16), C.blk, 0);
  k.paint('metal', CZ(0.0195, 0.0195, 0.012, 0.094, 0.072, 12), C.blk2, 0);
  k.paint('poly', profile([[0.178, 0.094], [0.3, 0.1], [0.34, 0.108], [0.354, 0.104], [0.357, -0.018], [0.346, -0.03], [0.3, -0.02], [0.25, 0.018], [0.205, 0.04], [0.178, 0.058]], 0.046, { smooth: false, bevel: 0.006 }), C.cy);
  k.paint('poly', profile([[0.354, 0.106], [0.369, 0.108], [0.373, -0.024], [0.357, -0.03]], 0.05, { smooth: false, bevel: 0.004 }), C.rub, 0.1);
  for (const sx of [-1, 1]) k.paint('poly', RB(0.002, 0.026, 0.05, 0.002, [sx * 0.0232, 0.035, 0.3]), C.slot, 0);
  k.paint('metal', xform(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 12), { pos: [-0.0245, 0.062, 0.24], rot: [0, 0, Math.PI / 2] }), C.blk2, 0);
  k.paint('poly', RB(0.012, 0.012, 0.03, 0.004, [0, 0.05, 0.2]), C.blk2);
  // ---- M-LOK handguard: a rounded tube with slots along the sides and bottom, a hand stop, a top rail
  k.paint('poly', front(rrect(0, 0.075, 0.03, 0.031, 0.012), -0.47, -0.166, { bevel: 0.003, holes: [rrect(0, 0.075, 0.023, 0.024, 0.008).reverse()] }), C.cy);
  for (let i = 0; i < 6; i++) {
    const z = -0.2 - i * 0.045;
    for (const sx of [-1, 1]) k.paint('poly', RB(0.002, 0.009, 0.031, 0.0045, [sx * 0.0302, 0.075, z]), C.slot, 0);
    if (i !== 2) k.paint('poly', RB(0.009, 0.002, 0.031, 0.0045, [0, 0.0442, z]), C.slot, 0);
  }
  k.paint('poly', profile([[-0.336, 0.046], [-0.376, 0.046], [-0.372, 0.028], [-0.356, 0.024]], 0.022, { smooth: false, bevel: 0.003 }), C.cy2);
  rail(k, -0.172, -0.465, 0.108);
  // ---- barrel, muzzle mount, suppressor (knurled collar, chamfered cap, bore)
  k.paint('metal', CZ(0.009, 0.009, 0.04, -0.485, 0.075, 12), C.blk2, 0);
  k.paint('metal', CZ(0.0145, 0.0145, 0.02, -0.508, 0.075, 16), C.blk2, 0);
  k.paint('metal', CZ(0.0222, 0.0222, 0.024, -0.528, 0.075, 24), C.sup, 0);
  for (let i = 0; i < 3; i++) k.paint('metal', CZ(0.0228, 0.0228, 0.003, -0.52 - i * 0.008, 0.075, 24), C.blk2, 0);
  k.paint('metal', CZ(0.0212, 0.0212, 0.15, -0.615, 0.075, 24), C.sup, 0);
  k.paint('metal', CZ(0.0212, 0.0175, 0.012, -0.696, 0.075, 24), C.sup, 0);
  k.paint('metal', xform(new THREE.CircleGeometry(0.0055, 12), { pos: [0, 0.075, -0.7025], rot: [0, Math.PI, 0] }), C.slot, 0);
  // ---- flip-up iron sights folded flat, fore and aft of the optic
  k.paint('metal', profile([[0.03, 0.112], [0.058, 0.112], [0.054, 0.124], [0.034, 0.122]], 0.03, { smooth: false, bevel: 0.002 }), C.blk2);
  k.paint('metal', profile([[-0.432, 0.112], [-0.458, 0.112], [-0.455, 0.122], [-0.436, 0.121]], 0.026, { smooth: false, bevel: 0.002 }), C.blk2);
  // ---- curved magazine: coyote polymer, grip ridges, a dark base plate, the top round showing in the feed lips
  const mag = new THREE.Group(); mag.name = 'magazine';
  const mk = new Kit();
  mk.paint('poly', profile([[0.03, 0.0], [-0.033, 0.0], [-0.034, -0.05], [-0.042, -0.1], [-0.056, -0.15], [-0.07, -0.19], [-0.074, -0.198], [-0.004, -0.209],
    [0.002, -0.198], [0.013, -0.15], [0.026, -0.08], [0.03, -0.03]], 0.026, { bevel: 0.003 }), C.cy2);
  for (let i = 0; i < 4; i++) { const y = -0.13 - i * 0.012; mk.paint('poly', RB(0.0282, 0.003, 0.038, 0.0012, [0, y, -0.016 - i * 0.004 + (y + 0.13) * 0.25]), C.cy2, 0.15); }
  mk.paint('poly', profile([[-0.079, -0.19], [-0.074, -0.214], [0.004, -0.223], [0.006, -0.2]], 0.031, { smooth: false, bevel: 0.003 }), C.rub, 0.2);
  mk.paint('metal', RB(0.02, 0.005, 0.05, 0.0015, [0, 0.0015, -0.002]), C.steel, 0.2);
  mk.paint('metal', CZ(0.0029, 0.0029, 0.046, -0.004, 0.006, 10), C.brass, 0);
  mk.build(mag);
  mag.position.set(0, 0.0, -0.075);
  g.add(mag);
  // ---- holographic sight: a hood with front and rear windows, controls at the back, a thumbscrew mount
  k.paint('metal', RB(0.046, 0.012, 0.086, 0.003, [0, 0.1165, -0.036]), C.blk);
  k.paint('metal', front(rrect(0, 0.14, 0.03, 0.028, 0.008), -0.076, -0.004, { bevel: 0.0025, holes: [rrect(0, 0.1425, 0.0235, 0.0205, 0.004).reverse()] }), C.blk);
  for (const bx of [0.008, 0.018]) k.paint('metal', xform(new THREE.CylinderGeometry(0.0035, 0.0035, 0.004, 10), { pos: [bx, 0.119, -0.002], rot: [Math.PI / 2, 0, 0] }), C.blk2, 0);
  k.paint('metal', xform(new THREE.CylinderGeometry(0.009, 0.009, 0.014, 14), { pos: [0.036, 0.128, -0.03], rot: [0, 0, Math.PI / 2] }), C.blk2, 0); // battery cap
  k.paint('metal', xform(new THREE.CylinderGeometry(0.006, 0.006, 0.01, 12), { pos: [-0.028, 0.11, -0.04], rot: [0, 0, Math.PI / 2] }), C.steel, 0);   // thumbscrew
  const M = mats();
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.039), M.glass);
  glass.position.set(0, 0.1425, -0.06);
  g.add(glass);
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.0035, 0.0045, 24).toNonIndexed(), M.reticle);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0009, 8), M.reticle);
  reticle.add(dot);
  reticle.position.set(0, 0.142, -0.059);
  reticle.name = 'reticle';
  reticle.renderOrder = 7;
  g.add(reticle);
  // ---- IR laser module on the top right of the handguard, a weapon light on the left
  k.paint('poly', profile([[-0.36, 0.096], [-0.428, 0.096], [-0.432, 0.122], [-0.364, 0.124]], 0.03, { smooth: false, bevel: 0.004, x: 0.022 }), C.green);
  for (const [lx, ly] of [[0.016, 0.112], [0.03, 0.112]]) k.paint('poly', xform(new THREE.CylinderGeometry(0.0052, 0.0052, 0.004, 12), { pos: [lx, ly, -0.432], rot: [Math.PI / 2, 0, 0] }), C.slot, 0);
  const laser = irLaser(g, [0.03, 0.112, -0.435]);
  k.paint('metal', CZ(0.0118, 0.0118, 0.07, -0.395, 0.06, 16, -0.044), C.blk, 0);
  k.paint('metal', CZ(0.0145, 0.0125, 0.018, -0.437, 0.06, 16, -0.044), C.blk2, 0);
  k.paint('metal', RB(0.014, 0.016, 0.03, 0.003, [-0.034, 0.068, -0.39]), C.blk2);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.0118, 16), M.lens);
  lens.position.set(-0.044, 0.06, -0.4465); lens.rotation.y = Math.PI;
  g.add(lens);
  k.build(g);
  g.userData = {
    kind: 'mk7', magazine: mag, reticle, laser,
    sockets: {
      handR: socket([0.03, 0.03, 0.03], [-16, 0, 0]),
      handL: socket([-0.015, 0.025, -0.2725], [0, -17.5, 0]),
      muzzle: socket([0, 0.075, -0.71]),
      sight: socket([0, 0.142, -0.06]),
      eye: socket([0, 0.142, 0.1]),
      magwell: socket([0, 0.0, -0.075]),
      charging: socket([0.0, 0.098, 0.085]),
      eject: socket([0.02, 0.075, -0.03])
    }
  };
  // left hand palm-up under the handguard, fingers forward: hand +X (palm) -> weapon +Y, fingers (-Y) -> forward
  g.userData.sockets.handL.quat.setFromRotationMatrix(basis([0, 1, 0], [-0.3, 0, 0.954]));
  if (opts.viewModel) setViewModel(g);
  return g;
}

// hand basis from palm-normal (hand +X) and hand +Y axes, both in weapon space
function basis(x, y) {
  const X = new THREE.Vector3(...x).normalize();
  const Y = new THREE.Vector3(...y);
  Y.addScaledVector(X, -Y.dot(X)).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y);
  return new THREE.Matrix4().makeBasis(X, Y, Z);
}

// ---------------- P9 pistol (suppressed, polymer frame)
export function buildP9(opts = {}) {
  const g = new THREE.Group(); g.name = 'p9';
  const k = new Kit();
  k.add('metal', RB(0.03, 0.034, 0.19, 0.005, [0, 0.055, -0.06]));
  for (let i = 0; i < 6; i++) k.add('metal', BX(0.031, 0.026, 0.003, [0, 0.056, 0.012 - i * 0.006]), '#1A1B1D'); // serrations
  k.add('poly', RB(0.028, 0.026, 0.17, 0.006, [0, 0.026, -0.055]));
  k.add('poly', RB(0.028, 0.11, 0.046, 0.01, [0, -0.04, 0.012], [-18 * D, 0, 0]));
  k.add('poly', BX(0.006, 0.006, 0.05, [0, -0.008, -0.04]));
  k.add('poly', BX(0.004, 0.016, 0.004, [0, 0.005, -0.03], [0.3, 0, 0]));
  k.add('metal', BX(0.004, 0.01, 0.008, [0, 0.077, -0.14]), '#1A1B1D');
  k.add('metal', BX(0.012, 0.01, 0.01, [0, 0.077, 0.02]), '#1A1B1D');
  k.add('metal', CZ(0.016, 0.016, 0.13, -0.22, 0.05, 14), '#34373B');
  k.add('metal', CZ(0.007, 0.007, 0.02, -0.16, 0.05, 8));
  k.add('poly', RB(0.03, 0.03, 0.05, 0.006, [0, 0.0, -0.1]), '#202124'); // weapon light
  const mag = new THREE.Group(); mag.name = 'magazine';
  const mk = new Kit();
  mk.add('poly', RB(0.024, 0.11, 0.034, 0.004, [0, -0.055, 0]), '#24252A');
  mk.add('poly', RB(0.03, 0.012, 0.042, 0.004, [0, -0.11, 0]), '#151617');
  mk.build(mag);
  mag.position.set(0, 0.0, 0.0);
  mag.rotation.x = -18 * D;
  g.add(mag);
  k.build(g);
  const M = mats();
  const dotF = new THREE.Mesh(new THREE.CircleGeometry(0.0012, 8), M.led);
  dotF.position.set(0, 0.084, -0.14); g.add(dotF);
  g.userData = {
    kind: 'p9', magazine: mag,
    sockets: {
      handR: socket([0.022, -0.021, 0.05], [0, 0, 0]),
      handL: socket([-0.032, -0.05, 0.05], [0, 0, 0]),
      muzzle: socket([0, 0.05, -0.29]),
      sight: socket([0, 0.084, -0.08]),
      eye: socket([0, 0.084, 0.16]),
      magwell: socket([0, -0.04, 0.03]),
      charging: socket([0, 0.06, 0.03]),
      eject: socket([0.016, 0.065, -0.04])
    }
  };
  // right hand: the back of the hand over the grip's right side, wrist behind the beavertail, forearm running back and
  // a little down. Left hand wraps the right from below: palm up and in, forearm back and down.
  g.userData.sockets.handR.quat.setFromRotationMatrix(basis([1, 0, 0], [0, 0.2, 0.98]));
  g.userData.sockets.handL.quat.setFromRotationMatrix(basis([1, 0, 0], [0.1, 0.4, 0.91]));
  if (opts.viewModel) setViewModel(g);
  return g;
}

// ---------------- Hijacker SMG (compact, folding stock, unsuppressed)
export function buildSMG() {
  const g = new THREE.Group(); g.name = 'smg';
  const k = new Kit();
  k.add('metal', RB(0.036, 0.06, 0.26, 0.008, [0, 0.055, -0.06]), '#2E2B28');
  k.add('poly', RB(0.03, 0.1, 0.042, 0.01, [0, -0.045, 0.02], [-14 * D, 0, 0]), '#1B1A19');
  k.add('metal', CZ(0.011, 0.011, 0.1, -0.23, 0.06, 8), '#26282B');
  k.add('metal', BX(0.006, 0.006, 0.06, [0, -0.012, -0.03]));
  k.add('metal', BX(0.02, 0.012, 0.2, [-0.024, 0.05, 0.12]), '#2A2C2F'); // folded wire stock
  k.add('poly', RB(0.034, 0.04, 0.08, 0.01, [0, 0.015, -0.17]), '#1B1A19'); // foregrip area
  k.add('metal', BX(0.004, 0.018, 0.006, [0, 0.094, -0.17]));
  k.add('metal', BX(0.016, 0.014, 0.012, [0, 0.092, 0.04]));
  const mag = new THREE.Group(); mag.name = 'magazine';
  const mk = new Kit();
  mk.add('poly', RB(0.022, 0.16, 0.034, 0.004, [0, -0.08, 0], [-8 * D, 0, 0]), '#181818');
  mk.build(mag);
  mag.position.set(0, 0.02, -0.07);
  g.add(mag);
  k.build(g);
  g.userData = {
    kind: 'smg', magazine: mag,
    sockets: {
      handR: socket([0.028, 0.03, 0.03], [-14, 0, 0]),
      handL: socket([-0.012, -0.005, -0.15], [0, -17.5, 0]),
      muzzle: socket([0, 0.06, -0.29]), sight: socket([0, 0.095, -0.06]), eye: socket([0, 0.095, 0.12]),
      magwell: socket([0, 0.02, -0.07]), charging: socket([-0.02, 0.07, 0.0]), eject: socket([0.02, 0.07, -0.04])
    }
  };
  g.userData.sockets.handL.quat.setFromRotationMatrix(basis([0, 1, 0], [-0.3, 0, 0.954]));
  return g;
}

// ---------------- Hijacker pistol (plain, unsuppressed)
export function buildPistol() {
  const g = new THREE.Group(); g.name = 'pistol';
  const k = new Kit();
  k.add('metal', RB(0.028, 0.032, 0.18, 0.005, [0, 0.052, -0.055]), '#3A3A3C');
  k.add('poly', RB(0.027, 0.024, 0.15, 0.006, [0, 0.026, -0.05]), '#222');
  k.add('poly', RB(0.027, 0.105, 0.044, 0.01, [0, -0.04, 0.012], [-18 * D, 0, 0]), '#222');
  k.add('poly', BX(0.006, 0.006, 0.045, [0, -0.008, -0.04]));
  k.add('metal', CZ(0.006, 0.006, 0.01, -0.148, 0.052, 8));
  k.build(g);
  g.userData = {
    kind: 'pistol', magazine: null,
    sockets: {
      handR: socket([0.026, 0.028, 0.03], [-18, 0, 0]), handL: socket([-0.004, 0.008, 0.05], [24, 0, 0]),
      muzzle: socket([0, 0.052, -0.15]), sight: socket([0, 0.072, -0.08]), eye: socket([0, 0.072, 0.16]),
      magwell: socket([0, -0.04, 0.03]), charging: socket([0, 0.06, 0.03]), eject: socket([0.016, 0.06, -0.04])
    }
  };
  g.userData.sockets.handL.quat.setFromRotationMatrix(basis([1, 0, 0], [0, 0.91, 0.41]));
  return g;
}

// ---------------- Ballistic shield (Pointman): held on the left forearm, viewport near the top
export function buildShield() {
  const g = new THREE.Group(); g.name = 'shield';
  const k = new Kit();
  // slightly curved face: 5 vertical panels
  const W = 0.56, H = 0.92;
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.09;
    const x = Math.sin(a) * 1.4, z = (1 - Math.cos(a)) * 1.4;
    k.add('shield', RB(W / 5 + 0.004, H, 0.03, 0.01, [x, 0, z], [0, -a, 0]), '#262A2E');
  }
  // viewport frame and edge trim
  k.add('shield', RB(0.3, 0.12, 0.04, 0.01, [0, 0.3, -0.005]), '#16181A');
  k.add('shield', RB(W + 0.04, 0.03, 0.05, 0.01, [0, H / 2, 0.02]), '#3A3E42');
  k.add('shield', RB(W + 0.04, 0.03, 0.05, 0.01, [0, -H / 2, 0.02]), '#3A3E42');
  // back handle and arm strap
  k.add('shield', RB(0.03, 0.14, 0.03, 0.008, [-0.03, 0.0, 0.1]), '#111');
  k.add('shield', BX(0.03, 0.02, 0.1, [-0.03, 0.07, 0.06]), '#111');
  k.add('shield', BX(0.03, 0.02, 0.1, [-0.03, -0.07, 0.06]), '#111');
  k.add('shield', BX(0.14, 0.05, 0.012, [-0.03, -0.2, 0.06]), '#3A3A3A');
  // shield light
  k.add('shield', CZ(0.025, 0.025, 0.06, -0.03, 0.36, 12, 0.22), '#111');
  k.build(g);
  const M = mats();
  const vp = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.08), M.glass);
  vp.position.set(0, 0.3, -0.027); vp.rotation.y = Math.PI;
  g.add(vp);
  g.userData = { kind: 'shield', sockets: {
    handL: socket([-0.03, 0.06, 0.1], [90, 0, 90]),
    light: socket([0.22, 0.36, -0.06]), face: socket([0, 0, -0.03])
  }, width: W, height: H };
  return g;
}

// ---------------- Flashbang
export function buildFlashbang() {
  const g = new THREE.Group(); g.name = 'flashbang';
  const k = new Kit();
  k.add('metal', xform(new THREE.CylinderGeometry(0.03, 0.03, 0.11, 14), {}), '#3D4A3A');
  for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + r * 0.5;
    k.add('metal', xform(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 6), { pos: [Math.cos(a) * 0.03, -0.03 + r * 0.03, Math.sin(a) * 0.03], rot: [0, -a, Math.PI / 2] }), '#111');
  }
  k.add('metal', xform(new THREE.CylinderGeometry(0.018, 0.022, 0.03, 10), { pos: [0, 0.07, 0] }), '#5A5D60');
  k.add('metal', BX(0.012, 0.11, 0.006, [0.03, 0.03, 0], [0, 0, 0.08]), '#6A6D70'); // spoon
  k.add('metal', xform(new THREE.TorusGeometry(0.014, 0.0025, 4, 12), { pos: [-0.026, 0.08, 0], rot: [0, Math.PI / 2, 0] }), '#A0A4A8'); // pin ring
  k.add('metal', BX(0.03, 0.02, 0.0005, [0, 0.0, 0.0305]), '#D8D8D0'); // label
  k.build(g);
  g.userData = { kind: 'flashbang', sockets: { handR: socket([0.035, 0.0, 0.0], [0, 0, 0]) } };
  return g;
}

// ---------------- GH-3 grapple launcher (chest-mounted) and its hook head
export function buildGrappleLauncher(opts = {}) {
  const g = new THREE.Group(); g.name = 'grappleLauncher';
  const k = new Kit();
  k.add('metal', RB(0.085, 0.09, 0.16, 0.015, [0, 0, 0.02]), '#2A2C2F');
  k.add('metal', CZ(0.026, 0.026, 0.14, -0.12, 0.01, 14), '#1E1F21');
  k.add('metal', CZ(0.03, 0.03, 0.015, -0.19, 0.01, 14), '#3A3D41');
  k.add('poly', RB(0.03, 0.08, 0.04, 0.008, [0.0, -0.065, 0.03], [-12 * D, 0, 0]), '#1A1A1A');
  k.add('poly', BX(0.06, 0.01, 0.05, [0, 0.05, 0.04]), '#FF7A1A'); // line-colour band (tinted by the cosmetic line colour)
  for (let i = 0; i < 3; i++) k.add('metal', CZ(0.008, 0.008, 0.012, 0.1, 0.03 - i * 0.022, 8, -0.035), i < (opts.heads ?? 3) ? '#FF7A1A' : '#333');
  k.add('poly', RB(0.04, 0.025, 0.06, 0.006, [0.0, 0.058, -0.03]), '#202124'); // rangefinder
  k.build(g);
  const M = mats();
  const led = new THREE.Mesh(new THREE.CircleGeometry(0.004, 8), M.led);
  led.position.set(0.0, 0.071, -0.03); led.rotation.x = -Math.PI / 2;
  g.add(led);
  const hook = buildHook();
  hook.position.set(0, 0.01, -0.2);
  g.add(hook);
  g.userData = { kind: 'grapple', hook, led, sockets: { muzzle: socket([0, 0.01, -0.2]), handR: socket([0.03, -0.03, 0.04], [-12, 0, 0]) } };
  return g;
}
export function buildHook() {
  const g = new THREE.Group(); g.name = 'hook';
  const k = new Kit();
  // magnetic-claw head: a puck with 4 folding tines
  k.add('metal', CZ(0.028, 0.028, 0.03, -0.015, 0, 14), '#5A5E63');
  k.add('metal', CZ(0.02, 0.026, 0.02, -0.04, 0, 14), '#2A2C2F');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    k.add('metal', xform(new THREE.BoxGeometry(0.008, 0.008, 0.06), { pos: [Math.cos(a) * 0.026, Math.sin(a) * 0.026, -0.05], rot: [Math.sin(a) * 0.45, -Math.cos(a) * 0.45, 0] }), '#8A8E94');
  }
  k.add('poly', CZ(0.012, 0.012, 0.03, 0.015, 0, 8), '#FF7A1A');
  k.build(g);
  return g;
}

// ---------------- Knife (fixed blade)
export function buildKnife() {
  const g = new THREE.Group(); g.name = 'knife';
  const k = new Kit();
  k.add('poly', RB(0.024, 0.11, 0.03, 0.008, [0, -0.02, 0]), '#1A1B1D');
  k.add('metal', BX(0.03, 0.008, 0.045, [0, 0.038, 0]), '#2A2C2F');
  k.build(g);
  // blade: tapered tanto profile extruded, points up (+Y) out of the fist
  const shape = new THREE.Shape();
  shape.moveTo(0, 0); shape.lineTo(0.03, 0); shape.lineTo(0.028, 0.13); shape.lineTo(0.012, 0.17); shape.lineTo(0.0, 0.155); shape.lineTo(0, 0);
  const bg = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.002, bevelSegments: 1 });
  bg.translate(-0.015, 0.042, -0.002);
  bg.rotateY(Math.PI / 2);
  const blade = new THREE.Mesh(bg, mats().blade);
  blade.castShadow = true;
  blade.name = 'blade';
  g.add(blade);
  g.userData = { kind: 'knife', blade, sockets: { tip: socket([0, 0.21, 0]), base: socket([0, 0.045, 0]), handR: socket([0.02, 0.05, 0.0], [0, 0, 0]) } };
  return g;
}

// ---------------- Thermal drone (Tech): quad with spinning rotors, thermal ball and status LED
export function buildDrone() {
  const g = new THREE.Group(); g.name = 'drone';
  const k = new Kit();
  k.add('poly', RB(0.13, 0.045, 0.17, 0.02, [0, 0, 0]), '#2A2D30');
  k.add('poly', RB(0.09, 0.02, 0.1, 0.01, [0, 0.03, 0.01]), '#3A3D40');
  const rotors = [];
  for (let i = 0; i < 4; i++) {
    const sx = i % 2 ? 1 : -1, sz = i < 2 ? -1 : 1;
    k.add('poly', xform(new THREE.BoxGeometry(0.012, 0.012, 0.13), { pos: [sx * 0.07, 0.005, sz * 0.07], rot: [0, sx * sz * Math.PI / 4, 0] }), '#1E1F21');
    k.add('metal', xform(new THREE.CylinderGeometry(0.014, 0.014, 0.025, 10), { pos: [sx * 0.115, 0.012, sz * 0.115] }), '#3A3D41');
    k.add('poly', xform(new THREE.TorusGeometry(0.068, 0.004, 4, 20), { pos: [sx * 0.115, 0.02, sz * 0.115], rot: [Math.PI / 2, 0, 0] }), '#1E1F21');
    const r = new THREE.Group();
    r.position.set(sx * 0.115, 0.028, sz * 0.115);
    const rk = new Kit();
    rk.add('poly', BX(0.12, 0.002, 0.014, [0, 0, 0]), '#111');
    rk.build(r);
    const blur = new THREE.Mesh(new THREE.CircleGeometry(0.062, 20), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.18, depthWrite: false }));
    blur.rotation.x = -Math.PI / 2;
    r.add(blur);
    rotors.push(r);
    g.add(r);
  }
  k.add('metal', xform(new THREE.SphereGeometry(0.025, 12, 8), { pos: [0, -0.03, -0.07] }), '#1A1B1D');
  k.add('metal', CZ(0.01, 0.01, 0.006, -0.094, -0.03, 10), '#0B0B0B');
  k.build(g);
  const M = mats();
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 4), M.led);
  led.position.set(0, 0.03, 0.08);
  g.add(led);
  g.userData = { kind: 'drone', rotors, led, sockets: { camera: socket([0, -0.03, -0.1]) },
    spin(dt, rate = 120) { for (let i = 0; i < 4; i++) rotors[i].rotation.y += (i % 2 ? 1 : -1) * rate * dt; } };
  return g;
}

// ---------------- Thermal lance (Breacher): cuts the cockpit door
export function buildLance() {
  const g = new THREE.Group(); g.name = 'lance';
  const k = new Kit();
  k.add('poly', RB(0.04, 0.12, 0.05, 0.012, [0, -0.04, 0.02], [-12 * D, 0, 0]), '#3A2E20');
  k.add('metal', CZ(0.022, 0.022, 0.2, -0.08, 0.03, 12), '#6A5A3A');
  k.add('metal', CZ(0.012, 0.012, 0.5, -0.43, 0.03, 10), '#8A8070');
  k.add('metal', CZ(0.016, 0.016, 0.02, -0.18, 0.03, 12), '#2A2C2F');
  k.add('poly', xform(new THREE.TorusGeometry(0.06, 0.008, 6, 10, Math.PI), { pos: [0.0, -0.04, 0.12], rot: [0, Math.PI / 2, 0] }), '#1A1A1A'); // hose loop
  k.build(g);
  const M = mats();
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), M.lanceTip);
  tip.position.set(0, 0.03, -0.69);
  tip.visible = false;
  g.add(tip);
  g.userData = { kind: 'lance', tip, sockets: { tip: socket([0, 0.03, -0.7]), handR: socket([0.03, 0.03, 0.03], [-12, 0, 0]), handL: socket([-0.02, 0.0, -0.1], [0, 0, 90]) } };
  return g;
}

// ---------------- Override tablet (Tech, and everyone in solo)
export function buildTablet() {
  const g = new THREE.Group(); g.name = 'tablet';
  const k = new Kit();
  k.add('poly', RB(0.22, 0.015, 0.15, 0.01, [0, 0, 0]), '#25282B');
  k.add('poly', RB(0.04, 0.03, 0.06, 0.008, [0.13, -0.005, 0]), '#1A1A1A');
  k.build(g);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.12), mats().screen.clone());
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.0081;
  g.add(screen);
  g.userData = { kind: 'tablet', screen };
  return g;
}

// ---------------- Med-kit
export function buildMedkit() {
  const g = new THREE.Group(); g.name = 'medkit';
  const k = new Kit();
  k.add('poly', RB(0.12, 0.08, 0.06, 0.015, [0, 0, 0]), '#5A2020');
  k.add('poly', BX(0.05, 0.012, 0.062, [0, 0, 0]), '#E8E8E8');
  k.add('poly', BX(0.012, 0.05, 0.062, [0, 0, 0]), '#E8E8E8');
  k.build(g);
  g.userData = { kind: 'medkit' };
  return g;
}

// View-model weapons render on the second pass: no shadows, a separate layer, frustum culling off.
function setViewModel(g) {
  g.traverse((o) => { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; o.layers.set(1); });
}

/** Weapon builders a mission adds (id → fn(opts)); buildWeapon looks here before falling back to the MK7. */
/** The model-building kit, for weapons and gear a mission adds (same materials, finish maps and socket convention). */
export { Kit as WeaponKit, RB as wRB, BX as wBX, CZ as wCZ, socket as wSocket, basis as wBasis, profile as wProfile, front as wFront, rrect as wRrect, rail as wRail };
export const EXTRA_WEAPONS = {};
export function buildWeapon(kind, opts) {
  if (EXTRA_WEAPONS[kind]) return EXTRA_WEAPONS[kind](opts);
  switch (kind) {
    case 'mk7': return buildMK7(opts);
    case 'p9': return buildP9(opts);
    case 'smg': return buildSMG(opts);
    case 'pistol': return buildPistol(opts);
    case 'shield': return buildShield(opts);
    case 'lance': return buildLance(opts);
    case 'knife': return buildKnife(opts);
    case 'flashbang': return buildFlashbang(opts);
    case 'grapple': return buildGrappleLauncher(opts);
    default: return buildMK7(opts);
  }
}
export function weaponMaterials() { return mats(); }
