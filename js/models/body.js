// Civilian bodies: one continuous, skinned human mesh built in the bind pose (standing, facing -Z, arms hanging),
// with male, female and heavier shapes from the same topology. Every vertex carries where it sits on the body
// (along the arm, down the leg, up the torso, round from the front) so one clothing shader can dress it: sleeve and
// trouser lengths, necklines, open jackets and cardigans, stripes and checks, belts, socks and shoes.
// The head (eyes with lids and irises, brows, lips, ears), hair styles and accessories are built in head-joint space.
// The same pieces serve the promoted rigs (a SkinnedMesh driven by the joint rig) and the seated crowd (crowd.js).
import * as THREE from 'three';
import { JOINTS, JOINT_INDEX, BIND_WORLD } from './skeleton.js';
import { taperedCapsule, roundedBox } from './geom.js';
import { CabinLight } from './cabinlight.js';
import { smoothstep, clamp, lerp, mulberry32 } from '../utils.js';

/** Region codes carried in aPax.w; the clothing shader colours each region. */
export const PART = { TORSO: 0, ARM: 1, LEG: 2, HAND: 3, FACE: 4, SHOE: 5, NECK: 6, HAIR: 7, FIXED: 8, SOLE: 9, BROW: 10, LIP: 11,
  ACC: 12, SCREEN: 13, BLANKET: 14, IRIS: 15 };
/** Optional accessory ids (aPax2.z); the crowd shader drops any the instance has not got (bit id-1 of iStyle2.z). */
export const ACC = { GLASSES: 1, HEADPHONES: 2, BEARD: 3, PILLOW: 4, MASK: 5, BLANKET: 6, HOOD: 7 };
/** The skull centre relative to the head joint. */
export const HEAD_CENTRE = [0, 0.1, -0.004];

const gauss = (x, c, s) => Math.exp(-(((x - c) / s) ** 2));
const g2 = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
const spow = (v, e) => Math.sign(v) * Math.abs(v) ** e;
const J = JOINT_INDEX;

// ---------------------------------------------------------------- mesh builder
class Builder {
  constructor() { this.P = []; this.C = []; this.SI = []; this.SW = []; this.A = []; this.A2 = []; this.I = []; this.n = 0; }
  /** w: { jointName: weight } */
  v(x, y, z, w, a, a2, col) {
    this.P.push(x, y, z);
    this.C.push(col ? col[0] : 1, col ? col[1] : 1, col ? col[2] : 1);
    const ws = Object.entries(w).filter((e) => e[1] > 1e-4).sort((p, q) => q[1] - p[1]).slice(0, 4);
    let s = 0; for (const e of ws) s += e[1];
    for (let k = 0; k < 4; k++) { const e = ws[k]; this.SI.push(e ? J[e[0]] : 0); this.SW.push(e ? e[1] / s : 0); }
    this.A.push(a[0], a[1], a[2], a[3]);
    this.A2.push(a2 ? a2[0] : 0, a2 ? a2[1] : 0, a2 ? a2[2] : 0, a2 ? a2[3] : 0);
    return this.n++;
  }
  tri(a, b, c) { this.I.push(a, b, c); }
  /**
   * Rings of `radial` vertices (wrapping, no seam), joined in order; optional pole vertices close either end.
   * The sides face out when the rings run counter-clockwise seen from where the rows are heading; `flip` turns
   * them (and flipStart/flipEnd the end caps) for rings laid the other way.
   */
  tube(rows, radial, fn, { startPole = null, endPole = null, flip = false, flipStart = false, flipEnd = false } = {}) {
    const base = this.n;
    const t = (a, b, c, f) => (f ? this.tri(a, c, b) : this.tri(a, b, c));
    for (let i = 0; i < rows; i++) for (let k = 0; k < radial; k++) fn(i, k);
    for (let i = 0; i < rows - 1; i++) for (let k = 0; k < radial; k++) {
      const a = base + i * radial + k, b = base + i * radial + (k + 1) % radial, c = a + radial, d = b + radial;
      t(a, c, b, flip); t(b, c, d, flip);
    }
    if (startPole) {
      const p = startPole();
      for (let k = 0; k < radial; k++) t(p, base + (k + 1) % radial, base + k, flipStart);
    }
    if (endPole) {
      const p = endPole(), last = base + (rows - 1) * radial;
      for (let k = 0; k < radial; k++) t(p, last + k, last + (k + 1) % radial, flipEnd);
    }
  }
  /** Append a THREE geometry (its own colours, if any, multiply col). */
  geo(g, { w, a, a2, col = [1, 1, 1], colFn = null, wFn = null }) {
    const base = this.n, p = g.attributes.position, gc = g.attributes.color;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let c = col;
      if (gc) c = [gc.getX(i) * col[0], gc.getY(i) * col[1], gc.getZ(i) * col[2]];
      if (colFn) c = colFn(x, y, z, c);
      this.v(x, y, z, wFn ? wFn(x, y, z) : w, a, a2, c);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.I.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.I.push(base + i);
  }
  build(skinned = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    if (skinned) {
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.SW, 4));
    }
    g.setAttribute('aPax', new THREE.Float32BufferAttribute(this.A, 4));
    g.setAttribute('aPax2', new THREE.Float32BufferAttribute(this.A2, 4));
    g.setIndex(this.I);
    g.computeVertexNormals();
    return g;
  }
}

const place = (g, m) => { g.applyMatrix4(m); return g; };
const basis = (ax, ay, az, o) => new THREE.Matrix4().makeBasis(ax, ay, az).setPosition(o);

// ---------------------------------------------------------------- shape
/** shape: { fem 0..1, heavy 0..1 } */
const TY = [0.795, 0.82, 0.86, 0.90, 0.94, 0.98, 1.03, 1.08, 1.14, 1.20, 1.26, 1.32, 1.37, 1.41, 1.44, 1.47, 1.495, 1.52];
const TW = [0.03, 0.115, 0.158, 0.170, 0.171, 0.164, 0.153, 0.146, 0.149, 0.155, 0.161, 0.168, 0.18, 0.19, 0.193, 0.176, 0.136, 0.074];
const TDF = [0.03, 0.075, 0.092, 0.098, 0.098, 0.097, 0.095, 0.095, 0.100, 0.107, 0.111, 0.109, 0.100, 0.088, 0.076, 0.068, 0.062, 0.058];
const TDB = [0.03, 0.085, 0.112, 0.118, 0.110, 0.100, 0.090, 0.088, 0.090, 0.095, 0.100, 0.102, 0.098, 0.090, 0.080, 0.072, 0.064, 0.058];
const TZO = [0.0, 0.004, 0.008, 0.010, 0.008, 0.004, 0.0, -0.004, -0.008, -0.010, -0.010, -0.008, -0.004, 0.0, 0.005, 0.009, 0.011, 0.013];
const TE = [1.0, 0.95, 0.9, 0.88, 0.88, 0.9, 0.92, 0.92, 0.9, 0.86, 0.82, 0.8, 0.78, 0.76, 0.78, 0.84, 0.92, 1.0];
function interp(ys, vs, y) {
  if (y <= ys[0]) return vs[0];
  for (let i = 1; i < ys.length; i++) if (y <= ys[i]) {
    // Catmull-Rom through the neighbours for a smooth profile
    const t = (y - ys[i - 1]) / (ys[i] - ys[i - 1]);
    const p0 = vs[Math.max(0, i - 2)], p1 = vs[i - 1], p2 = vs[i], p3 = vs[Math.min(vs.length - 1, i + 1)];
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }
  return vs[vs.length - 1];
}
function section(y, S) {
  const f = S.fem, h = S.heavy;
  let w = interp(TY, TW, y), df = interp(TY, TDF, y), db = interp(TY, TDB, y);
  // female: narrower shoulders and waist, wider hips
  w *= 1 + 0.07 * f * gauss(y, 0.92, 0.07) - 0.14 * f * gauss(y, 1.07, 0.06) - 0.1 * f * smoothstep(1.2, 1.36, y) * (1 - smoothstep(1.47, 1.5, y));
  df *= 1 - 0.07 * f * gauss(y, 1.07, 0.07);
  db *= 1 - 0.05 * f * gauss(y, 1.07, 0.07);
  // heavier: fuller everywhere, most round the middle
  w *= 1 + h * (0.05 + 0.15 * gauss(y, 1.06, 0.13));
  df *= 1 + h * (0.06 + 0.2 * gauss(y, 1.08, 0.12));
  db *= 1 + h * (0.05 + 0.08 * gauss(y, 1.05, 0.15));
  return { w, df, db, zo: interp(TY, TZO, y), e: interp(TY, TE, y) };
}

// ---------------------------------------------------------------- body
const TORSO_Y0 = 0.795, TORSO_Y1 = 1.52;
const even = (v) => Math.max(6, Math.round(v / 2) * 2);
function addTorso(b, S, d = 1) {
  const R = even(32 * d), rows = Math.round(52 * d);
  const ys = [];
  for (let i = 0; i < rows; i++) ys.push(lerp(TORSO_Y0 + 0.004, TORSO_Y1, i / (rows - 1)));
  const f = S.fem, h = S.heavy;
  b.tube(rows, R, (i, k) => {
    const y = ys[i], sec = section(y, S);
    const a = -Math.PI / 2 + (k / R) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    let x = spow(c, sec.e) * sec.w;
    let z = spow(s, sec.e) * (s < 0 ? sec.df : sec.db) + sec.zo;
    const front = s < 0 ? -s : 0, back = s > 0 ? s : 0, ax = Math.abs(x);
    // bust, chest, belly, glutes, shoulder blades and the spine's groove
    z -= front * (0.04 * f * g2(ax, y, 0.078, 1.265, 0.055, 0.06) + 0.007 * (1 - f) * g2(ax, y, 0.08, 1.3, 0.06, 0.045));
    z -= front * 0.05 * h * g2(x, y, 0, 1.06, 0.13, 0.1);
    z += back * (0.018 + 0.014 * f) * g2(ax, y, 0.075, 0.885, 0.06, 0.05);
    z += back * 0.008 * g2(ax, y, 0.09, 1.33, 0.05, 0.06);
    z -= back * 0.006 * gauss(x, 0, 0.018) * smoothstep(0.95, 1.05, y) * (1 - smoothstep(1.4, 1.45, y));
    // clavicles: a faint ridge
    z -= front * 0.004 * g2(ax, y, 0.07, 1.445, 0.05, 0.012);
    const wP = 1 - smoothstep(0.95, 1.03, y), wC = smoothstep(1.12, 1.24, y), wN = 0.35 * smoothstep(1.48, 1.52, y) * (1 - Math.min(1, ax / 0.08));
    const fr = Math.acos(clamp(-s, -1, 1)) / Math.PI;
    // folds: the sides under the arms and the crotch a touch darker
    const ao = 1 - 0.18 * smoothstep(0.12, 0.17, ax) * g2(0, y, 0, 1.33, 1, 0.08) - 0.25 * (1 - smoothstep(0.8, 0.86, y));
    b.v(x, y, z, { pelvis: wP, spine: Math.max(0, 1 - wP - wC) * (1 - wN), chest: wC * (1 - wN), neck: wN },
      [-1, -1, (y - TORSO_Y0) / (TORSO_Y1 - TORSO_Y0), PART.TORSO], [fr, 0, 0, 0], [ao, ao, ao]);
  }, { startPole: () => b.v(0, TORSO_Y0 - 0.004, 0.004, { pelvis: 1 }, [-1, -1, 0, PART.TORSO], [0.5, 0, 0, 0], [0.7, 0.7, 0.7]), flipStart: true });
  // neck: from inside the collar up into the skull, tilted forward
  const NR = even(16 * d), nRows = Math.max(6, Math.round(10 * d)), y0 = 1.475, y1 = 1.64;
  const nw = 0.058 * (1 - 0.14 * f) * (1 + 0.14 * h);
  b.tube(nRows, NR, (i, k) => {
    const t = i / (nRows - 1), y = lerp(y0, y1, t);
    const a = -Math.PI / 2 + (k / NR) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const r = nw * (1 - 0.06 * t);
    const zo = lerp(0.02, -0.006, t);
    const x = c * r, z = s * r * 1.08 + zo - (s < 0 ? 0.004 * gauss(t, 0.45, 0.2) * (1 - f) : 0); // Adam's apple
    const wC = 1 - smoothstep(1.49, 1.53, y), wH = smoothstep(1.57, 1.62, y);
    const ao = 1 - 0.22 * (s < 0 ? smoothstep(0.55, 0.95, t) : 0); // under the jaw
    b.v(x, y, z, { chest: wC, neck: Math.max(0, 1 - wC - wH), head: wH }, [-1, -1, 1 + t, PART.NECK], [Math.acos(clamp(-s, -1, 1)) / Math.PI, 0, 0, 0], [ao, ao, ao]);
  });
}

// profile helper: piecewise-linear control points [t, value]
function prof(pts, t) {
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const k = (t - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); return lerp(pts[i - 1][1], pts[i][1], smoothstep(0, 1, k)); }
  return pts[pts.length - 1][1];
}
const ARM_R = [[0, 0.051], [0.12, 0.05], [0.3, 0.044], [0.46, 0.038], [0.53, 0.036], [0.62, 0.04], [0.8, 0.033], [1.0, 0.0265], [1.04, 0.026]];
const LEG_R = [[0, 0.088], [0.1, 0.088], [0.3, 0.078], [0.46, 0.061], [0.51, 0.056], [0.6, 0.058], [0.75, 0.048], [0.92, 0.036], [1.0, 0.036], [1.06, 0.036]];
function addArm(b, S, side, d = 1) {
  const L = side < 0 ? 'L' : 'R', j = BIND_WORLD['upperArm' + L], len = 0.57;
  // the shoulder joint sits wide for the soldiers' kit: tuck the arm in and down so its top hides in the shoulder
  const sp = [j[0] - side * (0.018 + 0.02 * S.fem), j[1] - 0.022, j[2] + 0.004];
  const k0 = (1 - 0.12 * S.fem) * (1 + 0.16 * S.heavy);
  const R = even(14 * d), capRows = d < 1 ? 3 : 5, rows = Math.round(30 * d);
  const ring = (y, r, xs, zs, zo, w, t, k, ao) => {
    const a = (k / R) * Math.PI * 2;
    return b.v(sp[0] + Math.cos(a) * r * xs, y, sp[2] + Math.sin(a) * r * zs + zo, w, [t, -1, -1, PART.ARM], [0, 0, 0, 0], [ao, ao, ao]);
  };
  const r0 = ARM_R[0][1] * k0;
  b.tube(capRows + rows, R, (i, k) => {
    if (i < capRows) { // the deltoid: a squashed dome over the shoulder pivot
      const th = (i + 1) / (capRows + 1) * Math.PI / 2;
      ring(sp[1] + Math.cos(th) * r0 * 0.55, Math.sin(th) * r0, 1.08, 1.0, 0, { ['upperArm' + L]: 0.75, ['shoulder' + L]: 0.25 }, 0, k, 1);
      return;
    }
    const t = (i - capRows) / (rows - 1) * 1.04;
    const r = prof(ARM_R, t) * k0;
    const fore = smoothstep(0.46, 0.58, t);
    const xs = lerp(1.0, 1.12, fore), zs = lerp(1.05, 0.92, fore);
    const zo = -0.004 * gauss(t, 0.27, 0.1) + 0.006 * gauss(t, 0.53, 0.035);
    const ao = 1 - 0.12 * gauss(t, 0.53, 0.04);
    ring(sp[1] - t * len, r, xs, zs, zo, { ['upperArm' + L]: 1 - fore, ['foreArm' + L]: fore }, t, k, ao);
  }, { startPole: () => b.v(sp[0], sp[1] + r0 * 0.55, sp[2], { ['upperArm' + L]: 0.75, ['shoulder' + L]: 0.25 }, [0, -1, -1, PART.ARM], [0, 0, 0, 0]), flip: true });
}
function addLeg(b, S, side, d = 1) {
  const L = side < 0 ? 'L' : 'R', hp = BIND_WORLD['thigh' + L], len = 0.88;
  const k0 = (1 + 0.03 * S.fem) * (1 + 0.18 * S.heavy);
  const R = even(16 * d), capRows = d < 1 ? 3 : 5, rows = Math.round(34 * d);
  const r0 = LEG_R[0][1] * k0;
  b.tube(capRows + rows, R, (i, k) => {
    const a = (k / R) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    if (i < capRows) {
      const th = (i + 1) / (capRows + 1) * Math.PI / 2;
      b.v(hp[0] + c * Math.sin(th) * r0, hp[1] + Math.cos(th) * r0 * 0.7, hp[2] + s * Math.sin(th) * r0, { pelvis: 0.6, ['thigh' + L]: 0.4 }, [-1, 0, -1, PART.LEG], [0, 0, 0, 0]);
      return;
    }
    const t = (i - capRows) / (rows - 1) * 1.06;
    const r = prof(LEG_R, t) * k0;
    const shin = smoothstep(0.47, 0.57, t);
    const zo = 0.012 * gauss(t, 0.63, 0.08) * (s > 0 ? 1 : 0.3) - 0.006 * gauss(t, 0.5, 0.03) * (s < 0 ? 1 : 0);
    // the inner thigh a little flatter so the legs sit together
    const inner = (c * side < 0) ? 1 - 0.12 * (1 - smoothstep(0.0, 0.4, t)) : 1;
    const wP = 0.55 * (1 - smoothstep(0.0, 0.14, t));
    const ao = 1 - 0.12 * (c * side < 0 ? 1 - smoothstep(0, 0.3, t) : 0) - 0.1 * gauss(t, 0.51, 0.03);
    b.v(hp[0] + c * r * inner, hp[1] - t * len, hp[2] + s * r * 1.04 + zo, { pelvis: wP, ['thigh' + L]: (1 - wP) * (1 - shin), ['shin' + L]: (1 - wP) * shin },
      [-1, t, -1, PART.LEG], [0, 0, 0, 0], [ao, ao, ao]);
  }, { startPole: () => b.v(hp[0], hp[1] + r0 * 0.7, hp[2], { pelvis: 0.6, ['thigh' + L]: 0.4 }, [-1, 0, -1, PART.LEG], [0, 0, 0, 0]), flip: true });
}

const HAND_LOD = [{ radial: 7, rings: 3, segs: 3, palm: 2 }, { radial: 6, rings: 2, segs: 3, palm: 2 }, { radial: 4, rings: 1, segs: 2, palm: 1 }];
/**
 * A relaxed hand in hand-joint space for `side` (-1 left, 1 right): palm turned in and back, fingers gently curled.
 * lod 0 for close-ups, 1 for the near crowd, 2 (two knuckles a finger, four-sided) for the far crowd.
 */
export function handParts(side, size = 1, lod = 0) {
  if (lod >= 3) return mittenParts(side, size);
  const { radial, rings, segs: nSeg, palm: palmSeg } = HAND_LOD[lod];
  // built as the right hand, then mirrored for the left (winding flipped so the faces stay outward)
  const n = new THREE.Vector3(-0.8, 0, 0.6).normalize(), d = new THREE.Vector3(0, -1, 0);
  const w = new THREE.Vector3().crossVectors(n, d).normalize(); // little-finger side; the thumb is on -w
  const parts = [];
  const pm = basis(w, d.clone().negate(), n, new THREE.Vector3().addScaledVector(d, 0.052 * size));
  // palm: a slightly cupped rounded slab
  const palm = roundedBox(0.082 * size, 0.098 * size, 0.03 * size, 0.012 * size, palmSeg);
  const pp = palm.attributes.position;
  for (let i = 0; i < pp.count; i++) pp.setZ(i, pp.getZ(i) - 0.005 * size * (1 - (pp.getX(i) / (0.041 * size)) ** 2));
  parts.push(place(palm, pm));
  const fingers = [[-0.03, 0.074, 0.0098], [-0.01, 0.083, 0.0098], [0.01, 0.077, 0.0094], [0.029, 0.061, 0.0082]];
  const dir = new THREE.Vector3();
  for (let f = 0; f < 4; f++) {
    const [wo, L, r] = fingers[f];
    let p = new THREE.Vector3().addScaledVector(w, wo * size).addScaledVector(d, 0.094 * size);
    let ang = 0.12 + f * 0.04, rr = r * size;
    const segs = nSeg === 3 ? [0.45, 0.32, 0.23] : [0.55, 0.45], bend = nSeg === 3 ? [0.22, 0.42, 0.38] : [0.32, 0.62];
    for (let k = 0; k < nSeg; k++) {
      ang += bend[k];
      dir.copy(d).multiplyScalar(Math.cos(ang)).addScaledVector(n, Math.sin(ang)).normalize();
      const q = p.clone().addScaledVector(dir, segs[k] * L * size);
      parts.push(limbGeo(p, q, rr, rr * 0.9, radial, rings));
      p = q; rr *= 0.9;
    }
  }
  // thumb: from the heel of the palm on the inside, forward and across
  let tp = new THREE.Vector3().addScaledVector(w, -0.036 * size).addScaledVector(d, 0.03 * size).addScaledVector(n, 0.012 * size);
  const tdir = new THREE.Vector3().addScaledVector(d, 0.75).addScaledVector(w, -0.35).addScaledVector(n, 0.55).normalize();
  for (const [L, r0, r1, bend] of [[0.042, 0.013, 0.011, 0], [0.034, 0.011, 0.0095, 0.35]]) {
    const dd = tdir.clone().addScaledVector(n, bend).normalize();
    const q = tp.clone().addScaledVector(dd, L * size);
    parts.push(limbGeo(tp, q, r0 * size, r1 * size, radial, rings));
    tp = q;
  }
  if (side < 0) for (const g of parts) mirrorX(g);
  return parts;
}
/** The far crowd's hand: palm, the four fingers together in two curled blocks, and a thumb. */
function mittenParts(side, size) {
  const n = new THREE.Vector3(-0.8, 0, 0.6).normalize(), d = new THREE.Vector3(0, -1, 0), w = new THREE.Vector3().crossVectors(n, d).normalize();
  const parts = [], box = (sx, sy, sz, o, ang) => {
    const yv = d.clone().multiplyScalar(Math.cos(ang)).addScaledVector(n, Math.sin(ang)).negate();
    const zv = new THREE.Vector3().crossVectors(w, yv);
    const g = new THREE.BoxGeometry(sx * size, sy * size, sz * size);
    g.applyMatrix4(basis(w, yv, zv, o));
    parts.push(g);
  };
  box(0.08, 0.098, 0.03, d.clone().multiplyScalar(0.052 * size), 0);
  const p1 = d.clone().multiplyScalar(0.098 * size).addScaledVector(n, 0.006 * size);
  box(0.076, 0.044, 0.021, p1.clone().addScaledVector(d, 0.02 * size).addScaledVector(n, 0.008 * size), 0.45);
  box(0.07, 0.036, 0.019, p1.clone().addScaledVector(d, 0.045 * size).addScaledVector(n, 0.035 * size), 1.25);
  parts.push(limbGeo(new THREE.Vector3().addScaledVector(w, -0.036 * size).addScaledVector(d, 0.03 * size).addScaledVector(n, 0.012 * size),
    new THREE.Vector3().addScaledVector(w, -0.058 * size).addScaledVector(d, 0.085 * size).addScaledVector(n, 0.05 * size), 0.012 * size, 0.01 * size, 4, 1));
  if (side < 0) for (const g of parts) mirrorX(g);
  return parts;
}
/** Mirror a geometry across x = 0, keeping its faces outward. */
export function mirrorX(g) {
  g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  if (!g.index) { const n = g.attributes.position.count, idx = []; for (let i = 0; i < n; i++) idx.push(i); g.setIndex(idx); }
  const ix = g.index;
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); }
  return g;
}
const _DOWN = new THREE.Vector3(0, -1, 0);
function limbGeo(a, b, r0, r1, radial = 9, rings = 3) {
  const dv = new THREE.Vector3().subVectors(b, a), L = dv.length();
  const g = taperedCapsule(L, r0, r1, radial, rings);
  const q = new THREE.Quaternion().setFromUnitVectors(_DOWN, dv.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(a, q, new THREE.Vector3(1, 1, 1)));
  return g;
}
function addHand(b, S, side, d = 1) {
  const L = side < 0 ? 'L' : 'R', hj = BIND_WORLD['hand' + L];
  const size = (1 - 0.1 * S.fem) * (1 + 0.06 * S.heavy);
  const m = new THREE.Matrix4().makeTranslation(hj[0], hj[1], hj[2]);
  for (const g of handParts(side, size, d >= 0.9 ? 0 : d >= 0.6 ? 1 : 3)) {
    g.applyMatrix4(m);
    b.geo(g, { a: [1.1, -1, -1, PART.HAND], a2: [0, 0, 0, 0], wFn: (x, y) => { const k = smoothstep(hj[1] - 0.004, hj[1] + 0.01, y) * 0.5; return { ['hand' + L]: 1 - k, ['foreArm' + L]: k }; } });
  }
}
function addShoe(b, S, side, d = 1) {
  const L = side < 0 ? 'L' : 'R', fj = BIND_WORLD['foot' + L];
  const k = 0.94 * (1 - 0.08 * S.fem);
  const ZS = [0.078, 0.07, 0.045, 0.0, -0.06, -0.12, -0.165, -0.195, -0.212];
  const HW = [0.026, 0.036, 0.041, 0.043, 0.047, 0.049, 0.045, 0.035, 0.016];
  const TOP = [0.046, 0.068, 0.074, 0.07, 0.046, 0.028, 0.02, 0.01, -0.006];
  const BOT = -0.044, R = even(18 * d), rows = Math.round(26 * d);
  const at = (arr, z) => { for (let i = 1; i < ZS.length; i++) if (z >= ZS[i]) { const t = (z - ZS[i - 1]) / (ZS[i] - ZS[i - 1]); return lerp(arr[i - 1], arr[i], t); } return arr[arr.length - 1]; };
  b.tube(rows, R, (i, kk) => {
    const z = lerp(ZS[0], ZS[ZS.length - 1], i / (rows - 1)) * k;
    const hw = at(HW, z / k) * k, top = at(TOP, z / k), bot = BOT;
    const a = (kk / R) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const yy = bot + (spow(s, 0.55) * 0.5 + 0.5) * (top - bot);
    const x = spow(c, 0.7) * hw * (s < -0.2 ? 1.04 : 1);
    const y = Math.max(bot, yy);
    const sole = y < bot + 0.012;
    const wS = smoothstep(0.03, 0.075, y) * smoothstep(-0.02, 0.04, z) * 0.35;
    b.v(fj[0] + x, fj[1] + y, fj[2] + z, { ['foot' + L]: 1 - wS, ['shin' + L]: wS }, [-1, 1.2, -1, sole ? PART.SOLE : PART.SHOE], [0, 0, 0, 0]);
  }, {
    startPole: () => b.v(fj[0], fj[1] + 0.0, fj[2] + ZS[0] * k + 0.006, { ['foot' + L]: 1 }, [-1, 1.2, -1, PART.SHOE], [0, 0, 0, 0]),
    endPole: () => b.v(fj[0], fj[1] - 0.026, fj[2] + ZS[ZS.length - 1] * k - 0.006, { ['foot' + L]: 1 }, [-1, 1.2, -1, PART.SHOE], [0, 0, 0, 0]),
    flipStart: true, flipEnd: true
  });
}

/** The skinned body (no head) in the bind pose. shape: { fem, heavy }; detail 1 for rigs, less for the crowd. */
export function bodyGeometry(shape = { fem: 0, heavy: 0 }, detail = 1) {
  const b = new Builder();
  addTorso(b, shape, detail);
  for (const s of [-1, 1]) { addArm(b, shape, s, detail); addHand(b, shape, s, detail); addLeg(b, shape, s, detail); addShoe(b, shape, s, detail); }
  return b.build(true);
}

// ---------------------------------------------------------------- head
const HR = [0.0765, 0.108, 0.096];
function scalp(ux, uy, uz, fem, out) {
  let x = ux * HR[0] * (1 - 0.035 * fem), y = uy * HR[1] * (1 - 0.025 * fem), z = uz * (uz > 0 ? HR[2] * 1.04 : HR[2]) * (1 - 0.02 * fem);
  const low = smoothstep(-0.05, -0.95, uy);
  x *= 1 - (0.24 + 0.08 * fem) * low;
  if (uz < 0) z *= 1 - 0.12 * low * (1 - Math.abs(ux)); else z *= 1 - 0.35 * low;
  if (uz < 0) {
    const front = smoothstep(-0.3, -0.9, uz);
    z *= 1 - 0.1 * front;
    x *= 1 + 0.06 * g2(Math.abs(ux), uy, 0.6, -0.05, 0.3, 0.25) + 0.05 * (1 - fem) * g2(Math.abs(ux), uy, 0.75, -0.6, 0.25, 0.2);
    z -= 0.006 * g2(ux, uy, 0, 0.32, 0.55, 0.1) * front * (1 - 0.4 * fem);               // brow ridge
    z += 0.008 * (g2(ux, uy, -0.36, 0.14, 0.17, 0.13) + g2(ux, uy, 0.36, 0.14, 0.17, 0.13)) * front; // eye sockets
    z -= 0.005 * (1 - fem) * g2(ux, uy, 0, -0.86, 0.28, 0.14) * front;                    // chin
    z -= 0.003 * g2(Math.abs(ux), uy, 0.45, -0.12, 0.2, 0.15) * front;                    // cheekbones
  }
  return out.set(x, y, z);
}
const _s = new THREE.Vector3();
function skullGeometry(fem, lo = false) {
  const g = new THREE.SphereGeometry(1, lo === 2 ? 12 : lo ? 16 : 34, lo === 2 ? 9 : lo ? 12 : 26), p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const ux = p.getX(i), uy = p.getY(i), uz = p.getZ(i);
    scalp(ux, uy, uz, fem, _s);
    p.setXYZ(i, _s.x + HEAD_CENTRE[0], _s.y + HEAD_CENTRE[1], _s.z + HEAD_CENTRE[2]);
    const front = uz < 0 ? smoothstep(-0.3, -0.8, uz) : 0;
    const eye = (g2(ux, uy, -0.36, 0.12, 0.2, 0.12) + g2(ux, uy, 0.36, 0.12, 0.2, 0.12)) * front;
    const cheek = (g2(ux, uy, -0.5, -0.25, 0.2, 0.18) + g2(ux, uy, 0.5, -0.25, 0.2, 0.18)) * front;
    const under = smoothstep(-0.6, -1, uy) * 0.25;
    const k = 1 - 0.22 * eye - under;
    col[i * 3] = k * (1 + 0.04 * cheek); col[i * 3 + 1] = k * (1 - 0.06 * cheek); col[i * 3 + 2] = k * (1 - 0.05 * cheek);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
const C = HEAD_CENTRE;
const at = (x, y, z) => [C[0] + x, C[1] + y, C[2] + z];
function ellipsoid(r, pos, scale, ws = 10, hs = 8, opts = {}) {
  const g = new THREE.SphereGeometry(r, ws, hs, opts.phiStart || 0, opts.phiLength || Math.PI * 2, opts.thetaStart || 0, opts.thetaLength || Math.PI);
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(opts.rot || [0, 0, 0]))), new THREE.Vector3(...scale)));
  return g;
}

/** The head in head-joint space: skull, eyes (sclera, iris, pupil, lids), brows, nose, lips and ears. */
export function headGeometry(fem = 0, lo = false) {
  const b = new Builder();
  const W = { head: 1 };
  const face = (g, part, col) => b.geo(g, { w: W, a: [-1, -1, -1, part], a2: [0, 0, 0, 0], col });
  const q = lo ? 0.55 : 1, sg = (v) => Math.max(4, Math.round(v * q));
  face(skullGeometry(fem, lo), PART.FACE);
  if (lo === 2) return distantFace(b, face, fem);
  if (lo) return farFace(b, face, fem);
  for (const s of [-1, 1]) {
    const ex = s * 0.0295, ey = 0.0125, ez = -0.0742;
    // eyeball and iris, then the lids that hood them
    const eyeY = C[1] + ey;
    b.geo(ellipsoid(0.0114, at(ex, ey, ez), [1, 0.84, 0.8], sg(12), sg(10)), { w: W, a: [-1, -1, -1, PART.FIXED], a2: [0, 0, 0, 0],
      colFn: (x, y) => { const k = 0.42 + 0.58 * smoothstep(eyeY + 0.008, eyeY - 0.004, y); return [0.5 * k, 0.465 * k, 0.44 * k]; } });
    face(ellipsoid(0.0062, at(ex, ey - 0.0006, ez - 0.0088), [1, 1, 0.32], sg(12), sg(8)), PART.IRIS);
    face(ellipsoid(0.0029, at(ex, ey - 0.0006, ez - 0.0099), [1, 1, 0.3], sg(8), sg(6)), PART.FIXED, [0.03, 0.03, 0.035]);
    const lid = ellipsoid(0.0132, at(ex, ey + 0.0006, ez + 0.0004), [1.06, 0.9, 0.86], sg(14), sg(10), { thetaLength: Math.PI * (0.445 - 0.04 * fem) });
    face(lid, PART.FACE, [0.86, 0.8, 0.78]);
    // the lash line: a thin dark rim along the upper lid
    face(ellipsoid(0.0134, at(ex, ey + 0.0006, ez + 0.0004), [1.065, 0.5, 0.87], sg(14), sg(4), { thetaStart: Math.PI * (0.425 - 0.04 * fem), thetaLength: Math.PI * 0.06 }), PART.FIXED, [0.08, 0.06, 0.06]);
    const low = ellipsoid(0.0126, at(ex, ey - 0.001, ez + 0.0012), [1.04, 0.9, 0.86], sg(12), sg(6), { thetaStart: Math.PI * 0.74, thetaLength: Math.PI * 0.26 });
    face(low, PART.FACE, [0.9, 0.84, 0.82]);
    // brow: an arch of three overlapping slivers
    for (let k = 0; k < 3; k++) {
      const t = (k - 1) * 0.0105, bx = ex + s * t, by = ey + 0.019 + 0.003 * Math.cos(t * 90) - (k === 2 ? 0.0015 : 0);
      face(ellipsoid(1, at(bx, by, ez - 0.0105 + Math.abs(t) * 0.16), [0.0078, 0.0028 * (1 - 0.35 * fem), 0.004], sg(8), sg(6), { rot: [0, 0, -s * (k - 1) * 0.22] }), PART.BROW);
    }
    // ears: a rim and a darker bowl
    face(ellipsoid(1, at(s * 0.0715, 0.0, 0.01), [0.007, 0.0255, 0.0165], sg(10), sg(8), { rot: [0.12, -s * 0.22, 0] }), PART.FACE, [0.95, 0.88, 0.86]);
    face(ellipsoid(1, at(s * 0.0738, -0.001, 0.009), [0.0035, 0.0155, 0.0095], sg(8), sg(6), { rot: [0.12, -s * 0.22, 0] }), PART.FACE, [0.66, 0.54, 0.52]);
    // nostril wing
    face(ellipsoid(0.0072, at(s * 0.0108, -0.0268, -0.0905), [1, 0.85, 0.95], sg(8), sg(6)), PART.FACE, [0.95, 0.88, 0.86]);
  }
  // nose: bridge and tip
  const nk = 1 - 0.15 * fem;
  face(xform(new THREE.CylinderGeometry(0.0055 * nk, 0.0125 * nk, 0.04 * nk, sg(8)), [0, -0.003, -0.0885], [0.4, 0, 0]), PART.FACE, [0.98, 0.95, 0.94]);
  face(ellipsoid(0.0106 * nk, at(0, -0.0245, -0.0975), [1.12, 0.86, 1], sg(10), sg(8)), PART.FACE, [1.0, 0.94, 0.93]);
  // lips: a bowed upper lip, a fuller lower lip and the dark line between
  const lf = 1 + 0.25 * fem;
  face(ellipsoid(1, at(0, -0.0474, -0.0845), [0.0215, 0.0048 * lf, 0.0068], sg(14), sg(8)), PART.LIP);
  face(ellipsoid(1, at(0, -0.0542, -0.0826), [0.0195, 0.006 * lf, 0.007], sg(14), sg(8)), PART.LIP, [1.04, 1.04, 1.04]);
  face(ellipsoid(1, at(0, -0.0508, -0.0858), [0.02, 0.001, 0.0035], sg(10), sg(4)), PART.FIXED, [0.2, 0.11, 0.1]);
  return b.build(false);
}
/** The far crowd's face: eyes, brows, nose, mouth and ears in a few hundred triangles. */
function farFace(b, face, fem) {
  for (const s of [-1, 1]) {
    const ex = s * 0.0295, ey = 0.0125, ez = -0.0742;
    face(ellipsoid(0.0114, at(ex, ey, ez), [1, 0.84, 0.8], 6, 4), PART.FIXED, [0.5, 0.46, 0.44]);
    face(ellipsoid(0.0064, at(ex, ey - 0.0006, ez - 0.009), [1, 1, 0.35], 6, 3), PART.IRIS);
    face(ellipsoid(0.0132, at(ex, ey + 0.0006, ez + 0.0004), [1.06, 0.9, 0.86], 8, 4, { thetaLength: Math.PI * (0.445 - 0.04 * fem) }), PART.FACE, [0.8, 0.74, 0.72]);
    face(ellipsoid(1, at(ex, ey + 0.021, ez - 0.0085), [0.017, 0.003 * (1 - 0.35 * fem), 0.0045], 6, 3), PART.BROW);
    face(ellipsoid(1, at(s * 0.0715, 0.0, 0.01), [0.007, 0.0255, 0.0165], 6, 4, { rot: [0.12, -s * 0.22, 0] }), PART.FACE, [0.9, 0.82, 0.8]);
  }
  const nk = 1 - 0.15 * fem;
  face(ellipsoid(1, at(0, -0.016, -0.093), [0.011 * nk, 0.022 * nk, 0.011 * nk], 6, 4, { rot: [0.35, 0, 0] }), PART.FACE, [1, 0.95, 0.94]);
  face(ellipsoid(1, at(0, -0.051, -0.0855), [0.02, 0.0085 * (1 + 0.25 * fem), 0.009], 8, 4), PART.LIP);
  return b.build(false);
}
/** The crowd's most distant face: dark eyes, a nose and a mouth, a few dozen triangles. */
function distantFace(b, face, fem) {
  for (const s of [-1, 1]) face(ellipsoid(1, at(s * 0.0295, 0.0135, -0.0795), [0.011, 0.0065, 0.004], 5, 3), PART.FIXED, [0.16, 0.13, 0.12]);
  const nk = 1 - 0.15 * fem;
  face(ellipsoid(1, at(0, -0.016, -0.093), [0.011 * nk, 0.022 * nk, 0.011 * nk], 5, 3, { rot: [0.35, 0, 0] }), PART.FACE, [1, 0.95, 0.94]);
  face(ellipsoid(1, at(0, -0.051, -0.0855), [0.02, 0.0085 * (1 + 0.25 * fem), 0.009], 6, 3), PART.LIP);
  return b.build(false);
}
function xform(g, pos, rot) { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at(...pos)), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1))); return g; }

// ---------------------------------------------------------------- hair and accessories
/** Hair styles grown from the scalp, in head-joint space. */
export const HAIR_LIST = ['short', 'buzz', 'side', 'long', 'bob', 'bun', 'ponytail', 'curls', 'afro', 'balding', 'cap'];
/**
 * Where hair grows on the unit scalp: the hairline's height (unit-sphere y) round the head by azimuth from the face
 * (0) past the temples, sideburns and ears to the nape (π). Returns 0..1 with a soft edge a couple of centimetres wide.
 */
function hairline(ux, uy, uz, o) {
  const az = Math.abs(Math.atan2(ux, -uz));
  const H = prof([[0, o.front], [0.45, o.front + o.temple], [0.85, o.front * 0.45 + 0.06], [1.12, o.burn], [1.3, o.burn], [1.45, o.ear], [1.8, o.ear],
    [2.05, o.behind], [Math.PI, o.nape]], az);
  return smoothstep(H - 0.06, H + 0.2, uy);
}
const HL_MALE = { front: 0.6, temple: 0.08, burn: -0.2, ear: 0.26, behind: -0.32, nape: -0.56 };
const HL_FEMALE = { front: 0.56, temple: 0.01, burn: -0.12, ear: 0.18, behind: -0.36, nape: -0.56 };

export function hairGeometry(style, fem = 0, lo = false) {
  const b = new Builder();
  const W = { head: 1 };
  const q = lo === 2 ? 0.25 : lo ? 0.45 : 1;
  // grow a shell over the scalp: fn gives { on 0..1, t thickness (fraction of the head's size), drop, back }
  const grow = (fn, ws = 40, hs = 30, fabric = false) => {
    const g = new THREE.SphereGeometry(1, Math.round(ws * q), Math.round(hs * q)), p = g.attributes.position;
    const keep = new Uint8Array(p.count), base = b.n;
    for (let i = 0; i < p.count; i++) {
      const ux = p.getX(i), uy = p.getY(i), uz = p.getZ(i);
      const m = fn(ux, uy, uz);
      scalp(ux, uy, uz, fem, _s);
      // the edge thins to nothing just under the skin; where it grows it stands m.t proud of the scalp
      const k = smoothstep(0, 1, m.on);
      _s.multiplyScalar(0.985 + (0.015 + m.t) * k);
      if (m.drop) _s.y -= m.drop;
      if (m.back) _s.z += m.back;
      b.v(_s.x + C[0], _s.y + C[1], _s.z + C[2], W, [fabric ? 1 : m.on, -1, -1, PART.HAIR], [0, 0, 0, 0]);
      keep[i] = m.on > 0.02 ? 1 : 0;
    }
    // only the triangles where something grows
    const idx = g.index;
    for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i), bb = idx.getX(i + 1), c = idx.getX(i + 2); if (keep[a] || keep[bb] || keep[c]) b.tri(base + a, base + bb, base + c); }
  };
  // by style, not build, so a style keeps one topology for the crowd's female/male morph
  const HL = ['bun', 'ponytail', 'long', 'bob', 'curls'].includes(style) ? HL_FEMALE : HL_MALE;
  const lines = (ux, uy, uz, o = {}) => hairline(ux, uy, uz, { ...HL, ...o });
  const piece = (g) => b.geo(g, { w: W, a: [1, -1, -1, PART.HAIR], a2: [0, 0, 0, 0] });
  const blob = (r, pos, scale, ws = 12, hs = 10) => piece(ellipsoid(r, at(...pos), scale, Math.max(6, Math.round(ws * q)), Math.max(4, Math.round(hs * q))));
  const top = (uy, a = 0.2, b2 = 0.95) => smoothstep(a, b2, uy);
  switch (style) {
    case 'short': grow((ux, uy, uz) => ({ on: lines(ux, uy, uz), t: 0.028 + 0.075 * top(uy) + 0.02 * smoothstep(0.3, -0.6, uz) * top(uy, 0.4) })); break;
    case 'buzz': grow((ux, uy, uz) => ({ on: lines(ux, uy, uz), t: 0.016 })); break;
    case 'side': // a side parting with the top swept over
      grow((ux, uy, uz) => ({ on: lines(ux, uy, uz, { front: 0.56 }), t: 0.032 + 0.1 * top(uy) * (1 - 0.45 * smoothstep(-0.3, 0.5, ux)) }));
      break;
    case 'curls': grow((ux, uy, uz) => ({ on: lines(ux, uy, uz, { front: 0.55, temple: 0.02, ear: 0.16, nape: -0.5 }),
      t: 0.08 + 0.1 * top(uy, -0.2, 0.8) + 0.03 * Math.sin(ux * 23) * Math.sin(uy * 19) * Math.sin(uz * 21) })); break;
    case 'afro': grow((ux, uy, uz) => ({ on: lines(ux, uy, uz, { front: 0.58, temple: 0, burn: -0.1, ear: 0.04, behind: -0.3, nape: -0.46 }),
      t: 0.26 + 0.22 * top(uy, -0.3, 0.7) + 0.035 * Math.sin(ux * 29) * Math.sin(uy * 25) * Math.sin(uz * 27) }), 44, 34); break;
    case 'balding': grow((ux, uy, uz) => ({ on: lines(ux, uy, uz) * (1 - smoothstep(0.42, 0.62, uy + 0.25 * Math.max(0, -uz))), t: 0.026 })); break;
    case 'long': case 'bob': {
      const long = style === 'long';
      grow((ux, uy, uz) => {
        // the hair frames the face, then covers the sides and back and falls below the skull
        const az = Math.abs(Math.atan2(ux, -uz));
        const H = prof([[0, 0.55], [0.5, 0.58], [0.85, 0.22], [1.15, -2]], az);
        let on = smoothstep(H - 0.06, H + 0.2, uy);
        on *= 1 - smoothstep(-0.68, -0.86, uy) * (1 - smoothstep(0.1, 0.5, uz));   // never under the chin
        const backness = smoothstep(-0.4, 0.4, uz), lower = smoothstep(0.3, -0.9, uy);
        const drop = (long ? 0.15 : 0.03) * lower * (0.35 + 0.65 * backness) * on;
        return { on, t: 0.05 + (long ? 0.05 : 0.09) * lower + 0.03 * top(uy), drop };
      });
      if (long) { // the length down the back and over the shoulders
        const g = roundedBox(0.15, 0.19, 0.045, 0.02, lo ? 1 : 2);
        g.applyMatrix4(new THREE.Matrix4().makeTranslation(...at(0, -0.155, 0.066)));
        piece(g);
        for (const s of [-1, 1]) blob(1, [s * 0.07, -0.125, 0.025], [0.028, 0.085, 0.046]);
      }
      break;
    }
    case 'ponytail': case 'bun': {
      grow((ux, uy, uz) => ({ on: lines(ux, uy, uz), t: 0.032 + 0.02 * top(uy) }));
      if (style === 'bun') blob(0.04, [0, 0.07, 0.098], [1, 0.9, 0.85]);
      else {
        blob(0.018, [0, 0.035, 0.112], [1, 1, 1]);
        piece(limbGeo(new THREE.Vector3(...at(0, 0.03, 0.12)), new THREE.Vector3(...at(0, -0.13, 0.15)), 0.022, 0.01, lo ? 6 : 9, lo ? 1 : 3));
      }
      break;
    }
    case 'cap': {
      // the crown in fabric, the brim, and short hair showing under it at the back and sides
      grow((ux, uy, uz) => { const az = Math.abs(Math.atan2(ux, -uz)); const H = prof([[0, 0.44], [1.4, 0.16], [Math.PI, -0.1]], az); return { on: smoothstep(H - 0.03, H + 0.03, uy), t: 0.085 }; }, 40, 30, true);
      const brim = new THREE.CylinderGeometry(0.086, 0.086, 0.007, lo ? 10 : 18, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
      brim.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at(0, 0.052, -0.05)), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.16, Math.PI, 0)), new THREE.Vector3(1, 1, 1.15)));
      piece(brim);
      grow((ux, uy, uz) => ({ on: lines(ux, uy, uz) * (1 - smoothstep(0.05, 0.25, uy)) * smoothstep(-0.4, 0.1, uz), t: 0.03 }));
      break;
    }
    default: break;
  }
  if (!b.n) return null;
  return b.build(false);
}

/** Accessories in head-joint space; acc: an ACC id. Glasses and headphones paint themselves (FIXED vertex colours). */
export function accessoryGeometry(acc, fem = 0, lo = false) {
  const b = new Builder();
  const W = { head: 1 };
  const add = (g, part, col, id = acc) => b.geo(g, { w: W, a: [-1, -1, -1, part], a2: [0, 0, id, 0], col });
  switch (acc) {
    case ACC.GLASSES: {
      for (const s of [-1, 1]) {
        const ring = new THREE.TorusGeometry(0.0165, 0.0021, lo ? 3 : 5, lo ? 10 : 18);
        ring.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at(s * 0.03, 0.011, -0.093)), new THREE.Quaternion(), new THREE.Vector3(1.12, 0.82, 1)));
        add(ring, PART.ACC, [0.06, 0.06, 0.07]);
        const arm = lo ? new THREE.BoxGeometry(0.003, 0.003, 0.088) : roundedBox(0.003, 0.003, 0.088, 0.001, 1);
        arm.applyMatrix4(new THREE.Matrix4().makeTranslation(...at(s * 0.0715, 0.013, -0.05)));
        add(arm, PART.ACC, [0.06, 0.06, 0.07]);
      }
      const bridge = roundedBox(0.014, 0.003, 0.003, 0.001, 1);
      bridge.applyMatrix4(new THREE.Matrix4().makeTranslation(...at(0, 0.016, -0.096)));
      add(bridge, PART.ACC, [0.06, 0.06, 0.07]);
      break;
    }
    case ACC.HEADPHONES: {
      const band = new THREE.TorusGeometry(0.086, 0.007, lo ? 4 : 6, lo ? 10 : 20, Math.PI);
      band.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at(0, 0.004, 0.006)), new THREE.Quaternion(), new THREE.Vector3(1.03, 1.22, 1)));
      add(band, PART.ACC, [0.1, 0.1, 0.11]);
      for (const s of [-1, 1]) {
        const cup = new THREE.CylinderGeometry(0.034, 0.034, 0.024, lo ? 8 : 16);
        cup.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at(s * 0.082, -0.002, 0.008)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), new THREE.Vector3(1, 1, 1.12)));
        add(cup, PART.ACC, [0.12, 0.12, 0.13]);
      }
      break;
    }
    case ACC.BEARD: {
      const g = new THREE.SphereGeometry(1, lo ? 16 : 26, lo ? 12 : 20), p = g.attributes.position, keep = new Uint8Array(p.count);
      for (let i = 0; i < p.count; i++) {
        const ux = p.getX(i), uy = p.getY(i), uz = p.getZ(i);
        const on = (uz < 0.25 ? 1 : 0) * smoothstep(-0.05, -0.3, uy) * (1 - g2(ux, uy, 0, -0.52, 0.22, 0.09) * 0.9) * (1 - smoothstep(0.75, 0.95, Math.abs(ux)) * smoothstep(-0.4, 0, uy));
        scalp(ux, uy, uz, fem, _s);
        _s.multiplyScalar(1 + 0.065 * on);
        p.setXYZ(i, _s.x + C[0], _s.y + C[1], _s.z + C[2]);
        keep[i] = on > 0.08 ? 1 : 0;
      }
      const idx = g.index, out = [];
      for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i), bb = idx.getX(i + 1), c = idx.getX(i + 2); if (keep[a] && keep[bb] && keep[c]) out.push(a, bb, c); }
      g.setIndex(out); g.computeVertexNormals();
      add(g, PART.BROW);
      break;
    }
    case ACC.PILLOW: { // a travel pillow round the back of the neck
      const t = new THREE.TorusGeometry(0.085, 0.034, lo ? 6 : 10, lo ? 10 : 18, Math.PI * 1.45);
      t.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at(0, -0.16, 0.012)), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + 0.25, 0, Math.PI * 0.275 + Math.PI / 2)), new THREE.Vector3(1, 1, 0.9)));
      add(t, PART.BLANKET);
      break;
    }
    case ACC.MASK: { // an eye mask
      const g = new THREE.SphereGeometry(1, lo ? 12 : 20, lo ? 3 : 6, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.18), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { scalp(p.getX(i), p.getY(i) + 0.1, p.getZ(i), fem, _s); _s.multiplyScalar(1.07); p.setXYZ(i, _s.x + C[0], _s.y + C[1] + 0.004, _s.z + C[2] - 0.004); }
      g.computeVertexNormals();
      add(g, PART.ACC, [0.08, 0.08, 0.12]);
      break;
    }
    default: break;
  }
  if (!b.n) return null;
  return b.build(false);
}

// ---------------------------------------------------------------- outfits
const SKINS = ['#F3D5C3', '#EAC1A6', '#DDA884', '#C98F66', '#AE7450', '#8E5A3A', '#6E432B', '#4E2F1E'];
const HAIRC = ['#17110D', '#2A1E16', '#3B2717', '#5A3A22', '#7A5634', '#A07A48', '#C8A468', '#D9C08C', '#8E3E1E', '#9A948C', '#CFCAC2'];
const OUTFITS = [
  // name, weight, sleeve, legLen, neck, outer?, pattern options, collar (1 shirt, 2 turtleneck), belt, tops, bottoms, outers, shoes
  { n: 'tee', w: 4, sleeve: [0.3, 0.38], leg: 1, neck: [0, 0.04], outer: 0, pat: [0, 0, 0, 1, 3], collar: 0, belt: 0.3,
    tops: ['#E8E6E0', '#1C1C1E', '#2E4A6E', '#7A2E2E', '#4A5A3A', '#C8B48A', '#5E6A78', '#A84A3A', '#3A6A6A', '#D9C24A'], bottoms: ['#3B4F6E', '#2A3346', '#1F1F22', '#5A5248', '#6A7A8A'], shoes: ['#E8E8E4', '#1E1E20', '#5A5A60', '#2A3A5A'] },
  { n: 'shirt', w: 3, sleeve: [0.97, 0.97], leg: 1, neck: [0.05, 0.08], outer: 0, pat: [0, 0, 2, 4], collar: 1, belt: 0.8,
    tops: ['#F2F2EE', '#BFD3E8', '#E8D0D4', '#D8D6C8', '#9AB0C8', '#F0E8D8'], bottoms: ['#2A2E38', '#3A3A3E', '#7A6A52', '#1E2230', '#5A5A52'], shoes: ['#2A1A12', '#141414', '#4A2E1C'] },
  { n: 'jumper', w: 3, sleeve: [0.97, 0.97], leg: 1, neck: [0, 0.02], outer: 0, pat: [0, 0, 0, 3], collar: 0, belt: 0,
    tops: ['#2A3A5A', '#6A6A6E', '#6A2A32', '#3A4A3A', '#B8A68A', '#2A2A2E', '#8A5A3A', '#4A5A7A'], bottoms: ['#3B4F6E', '#2A3346', '#1F1F22', '#4A4A50'], shoes: ['#E8E8E4', '#1E1E20', '#3A2A1E'] },
  { n: 'hoodie', w: 2, sleeve: [0.97, 0.97], leg: 1, neck: [0, 0], outer: 0, pat: [0], collar: 3, belt: 0,
    tops: ['#5A5A5E', '#1E1E22', '#2A3450', '#6A2A2A', '#3A4A3A', '#B8B4AC'], bottoms: ['#1F1F22', '#3B4F6E', '#4A4A50', '#2A2A2E'], shoes: ['#E8E8E4', '#1E1E20', '#B8B8B4'] },
  { n: 'jacket', w: 3, sleeve: [0.97, 0.97], leg: 1, neck: [0.04, 0.09], outer: 1, pat: [0, 0, 1], collar: 1, belt: 0.6,
    tops: ['#F2F2EE', '#D8D6C8', '#1C1C1E', '#BFD3E8', '#E8E6E0'], bottoms: ['#2A2E38', '#3B4F6E', '#1E2230', '#3A3A3E'], outers: ['#1E2638', '#2E2E32', '#5A4A38', '#3A4A3A', '#6A5A48', '#2A2A2C', '#4A2E26'], shoes: ['#2A1A12', '#141414', '#E8E8E4'] },
  { n: 'cardigan', w: 2, sleeve: [0.97, 0.97], leg: 1, neck: [0.02, 0.1], outer: 1, pat: [0, 0, 1], collar: 0, belt: 0,
    tops: ['#E8E6E0', '#F0E8D8', '#2A2A2E', '#BFD3E8', '#D9C24A'], bottoms: ['#2A3346', '#3B4F6E', '#4A3A30', '#1F1F22'], outers: ['#8A7A68', '#5A5A62', '#6A2A32', '#2A3A5A', '#B8A68A', '#3A4A3A'], shoes: ['#2A1A12', '#141414', '#5A4A3E'] },
  { n: 'blouse', w: 2, fem: true, sleeve: [0.55, 0.97], leg: 0.48, neck: [0.06, 0.14], outer: 0, pat: [0, 0, 5], collar: 0, belt: 0.2,
    tops: ['#A83A4A', '#2A5A7A', '#E8D8C8', '#4A6A4A', '#D9A04A', '#6A3A6A', '#1E1E22'], bottoms: ['#1E1E22', '#2A3346', '#5A3A2A', '#3A4A6A', '#6A6A6E'], shoes: ['#141414', '#5A2A1E', '#C8B8A0'] },
  { n: 'roll neck', w: 1.5, sleeve: [0.97, 0.97], leg: 1, neck: [0, 0], outer: 0, pat: [0, 3], collar: 2, belt: 0.3,
    tops: ['#1C1C1E', '#E8E2D4', '#6A2A32', '#3A4458', '#7A6A58'], bottoms: ['#2A2E38', '#1F1F22', '#5A5248', '#3B4F6E'], shoes: ['#141414', '#2A1A12', '#E8E8E4'] },
  { n: 'dress', w: 1.5, fem: true, sleeve: [0.12, 0.45], leg: 0.46, neck: [0.07, 0.12], outer: 0, pat: [0, 5, 1], collar: 0, belt: 0, dress: true,
    tops: ['#1E2438', '#7A2E3A', '#2A5A5A', '#1E1E22', '#C8A060', '#4A3A6A'], bottoms: [], shoes: ['#141414', '#5A2A1E', '#C8B8A0'] },
  { n: 'holiday', w: 1.5, sleeve: [0.28, 0.32], leg: 0.38, neck: [0.02, 0.07], outer: 0, pat: [0, 1, 5, 2], collar: 0, belt: 0.3,
    tops: ['#E8E6E0', '#3A7AA8', '#E8B04A', '#7AA86A', '#E87A6A', '#2A3A5A'], bottoms: ['#C8B48A', '#3B4F6E', '#5A6A4A', '#2A3346'], shoes: ['#E8E8E4', '#3A2A1E', '#2A3A5A'] }
];
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

/** A random passenger look from a seed: shape, skin, hair, outfit, accessories. */
export function makeLook(rng, opts = {}) {
  const fem = opts.fem !== undefined ? opts.fem : (rng() < 0.5 ? 1 : 0);
  const heavy = rng() < 0.22 ? 0.4 + rng() * 0.6 : rng() * 0.15;
  const old = rng() < 0.22;
  const pool = OUTFITS.filter((o) => !o.fem || fem);
  let tot = 0; for (const o of pool) tot += o.w;
  let r = rng() * tot, o = pool[0];
  for (const x of pool) { r -= x.w; if (r <= 0) { o = x; break; } }
  const top = pick(rng, o.tops);
  const hairStyles = fem ? ['long', 'long', 'bob', 'bun', 'ponytail', 'curls', 'afro', 'short', 'side'] : ['short', 'short', 'side', 'buzz', 'curls', 'balding', 'afro', 'cap', 'buzz', 'side'];
  let hair = pick(rng, hairStyles);
  if (old && !fem && rng() < 0.5) hair = 'balding';
  const hairColour = old ? pick(rng, ['#9A948C', '#CFCAC2', '#7A746C', '#B8B2A8']) : pick(rng, HAIRC.slice(0, 9));
  const skin = opts.skin || pick(rng, SKINS);
  const acc = [];
  if (rng() < 0.22) acc.push(ACC.GLASSES);
  if (!fem && rng() < 0.2) acc.push(ACC.BEARD);
  if (rng() < 0.08 && hair !== 'afro' && hair !== 'cap') acc.push(ACC.HEADPHONES);
  const look = {
    shape: { fem, heavy }, skin, hair, hairColour,
    capColour: pick(rng, ['#2A3A6A', '#7A1E1E', '#1E1E22', '#C8C2B4', '#3A4A3A']),
    top, bottom: o.dress ? top : pick(rng, o.bottoms), outer: o.outer ? pick(rng, o.outers) : top, shoe: pick(rng, o.shoes),
    sleeve: lerp(o.sleeve[0], o.sleeve[1], rng()), leg: o.leg, neck: lerp(o.neck[0], o.neck[1], rng()), outerOn: o.outer,
    pattern: pick(rng, o.pat), collar: o.collar, belt: rng() < o.belt ? 1 : 0, eyes: Math.floor(rng() * 4),
    socks: o.leg < 0.9 && !o.fem ? (rng() < 0.6 ? 1 : 0) : 0, tights: o.fem && o.leg < 0.9 && rng() < 0.35 ? 1 : 0,
    acc, blanket: pick(rng, ['#2A3450', '#5A5E6A', '#3A4A6A', '#6A3A3A', '#4A5A5A']), seed: rng(), dress: !!o.dress, outfit: o.n
  };
  if (opts.top) look.top = opts.top;
  if (opts.bottom) look.bottom = opts.bottom;
  return look;
}

// ---------------------------------------------------------------- clothing shader
// The crowd keeps each passenger's look in a float texture, one row per passenger (see PAX_TEXELS):
//   0 (female, heavier, accessory mask, -)  1 pose (lean, twist, sway, breathe)  2 top.rgb, sleeve  3 bottom.rgb, leg length
//   4 skin.rgb, neckline  5 outer.rgb, outer mode  6 shoe.rgb, eye colour  7 hair.rgb  8 (print, collar, belt, legwear)
export const PAX_TEXELS = 9;
const VERT_HEAD = /* glsl */`
attribute vec4 aPax; attribute vec4 aPax2;
varying vec4 vPax; varying vec4 vPax2; varying vec3 vPaxL;
#ifdef PAX_INST
attribute float iId;
uniform highp sampler2D uPaxData;
flat varying float vPaxId;
vec4 paxFetch(int k) { return texelFetch(uPaxData, ivec2(k, int(iId + 0.5)), 0); }
#ifdef PAX_MORPH
attribute vec3 aDF; attribute vec3 aDH; attribute vec3 aNF; attribute vec3 aNH;
#endif
mat3 paxRot(vec3 e) {
  float cx = cos(e.x), sx = sin(e.x), cy = cos(e.y), sy = sin(e.y), cz = cos(e.z), sz = sin(e.z);
  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
  mat3 ry = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  mat3 rz = mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
  return ry * rx * rz;
}
#endif
`;
const VERT_NORMAL = /* glsl */`
#ifdef PAX_INST
vec4 paxShape = paxFetch(0), paxPose = paxFetch(1);
mat3 paxR = paxRot(paxPose.xyz);
#ifdef PAX_MORPH
objectNormal = normalize(objectNormal + aNF * paxShape.x + aNH * paxShape.y);
#endif
objectNormal = normalize(mix(objectNormal, paxR * objectNormal, aPax2.y));
#endif
`;
const VERT_POS = /* glsl */`
vPaxL = transformed;
vPax = aPax; vPax2 = aPax2;
#ifdef PAX_INST
vPaxId = iId;
#ifdef PAX_MORPH
transformed += aDF * paxShape.x + aDH * paxShape.y;
#endif
if (aPax2.z > 0.5) { float bit = exp2(aPax2.z - 1.0); if (mod(floor(paxShape.z / bit + 0.01), 2.0) < 0.5) transformed = vec3(0.0); }
{ vec3 up = paxR * (transformed * vec3(1.0, 1.0 + paxPose.w, 1.0 + paxPose.w * 0.6)); transformed = mix(transformed, up, aPax2.y); }
#endif
`;
const FRAG_HEAD = /* glsl */`
varying vec4 vPax; varying vec4 vPax2; varying vec3 vPaxL;
#ifdef PAX_INST
uniform highp sampler2D uPaxData;
flat varying float vPaxId;
vec4 paxFetch(int k) { return texelFetch(uPaxData, ivec2(k, int(vPaxId + 0.5)), 0); }
#else
uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uSkin; uniform vec3 uOuter; uniform vec3 uShoe; uniform vec3 uHair;
uniform vec4 uStyle; uniform vec4 uStyle2; uniform vec4 uStyle3;
#endif
float paxRough; vec3 paxEmit;
float paxH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float paxN(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(paxH(i), paxH(i + vec3(1, 0, 0)), f.x), mix(paxH(i + vec3(0, 1, 0)), paxH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(paxH(i + vec3(0, 0, 1)), paxH(i + vec3(1, 0, 1)), f.x), mix(paxH(i + vec3(0, 1, 1)), paxH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// prints and weaves on a top: 1 stripes, 2 checked shirt, 3 cable knit, 4 fine pinstripe, 5 floral print
vec3 paxPattern(vec3 c, float pat, vec3 p, float fade) {
  if (pat < 0.5) return c;
  if (pat < 1.5) return mix(c, vec3(0.9, 0.9, 0.88), step(0.5, fract(p.y * 26.0)) * fade);
  if (pat < 2.5) { float a = step(0.5, fract(p.x * 14.0 + 0.25)), b = step(0.5, fract(p.y * 14.0)); return c * mix(1.0, 0.62 + 0.18 * (a + b), fade) + vec3(0.06) * a * b * fade; }
  if (pat < 3.5) return c * mix(1.0, 0.86 + 0.2 * abs(sin(p.x * 95.0 + sin(p.y * 60.0) * 1.5)), fade);
  if (pat < 4.5) return mix(c, c * 0.72, step(0.85, fract(p.x * 40.0)) * fade);
  float n = paxN(p * 38.0); return mix(c, mix(vec3(0.92, 0.85, 0.6), c * 1.6, step(0.5, paxN(p * 9.0))), smoothstep(0.62, 0.7, n) * fade);
}
// style  = (sleeve length 0..1 down the arm, trouser/skirt length 0..1 down the leg, neckline depth, outer: 0 none, 1 open jacket, 2 dress)
// style2 = (female, heavier, accessory mask, eye colour 0..3)
// style3 = (print, collar: 0 none, 1 shirt, 2 roll neck, 3 hood, belt, legwear: 0 bare, 1 socks, 2 tights)
vec3 paxColour() {
  float part = floor(vPax.w + 0.5);
  paxRough = 0.86; paxEmit = vec3(0.0);
#ifdef PAX_INST
  vec4 t0 = paxFetch(0), t2 = paxFetch(2), t3 = paxFetch(3), t4 = paxFetch(4), t5 = paxFetch(5), t6 = paxFetch(6), t7 = paxFetch(7);
  vec3 skin = t4.rgb, top = t2.rgb, bot = t3.rgb, outer = t5.rgb, shoe = t6.rgb, hairC = t7.rgb;
  vec4 st = vec4(t2.w, t3.w, t4.w, t5.w), st2 = vec4(t0.xyz, t6.w), st3 = paxFetch(8);
#else
  vec3 skin = uSkin, top = uTop, bot = uBottom, outer = uOuter, shoe = uShoe, hairC = uHair;
  vec4 st = uStyle, st2 = uStyle2, st3 = uStyle3;
#endif
  float fade = 1.0 - smoothstep(6.0, 14.0, length(vViewPosition));
  // the weave's grain only near the camera, and only on cloth
  float weave = 1.0;
  if (fade > 0.0 && (part < 2.5 || part > 5.5 && part < 6.5 || part > 13.5 && part < 14.5)) weave = mix(1.0, 0.93 + 0.14 * paxN(vPaxL * 160.0), fade);
  bool dress = st.w > 1.5, jacket = st.w > 0.5 && st.w < 1.5;
  vec3 topC = top * weave;
  if (st3.x > 0.5 && fade > 0.0 && (part < 1.5 || part > 5.5 && part < 6.5 || dress && part < 2.5)) topC = paxPattern(top, st3.x, vPaxL, fade) * weave;
  vec3 c = vec3(1.0);
  if (part < 0.5) {                       // torso
    float t = vPax.z, fr = vPax2.x;
    float waist = 0.25;
    if (t < waist && !dress) {
      c = bot * weave; paxRough = 0.9;
      if (st3.z > 0.5 && t > waist - 0.03) c = vec3(0.075, 0.06, 0.05) * (1.0 + 0.6 * step(0.985, 1.0 - abs(fr - 0.0)) );
    } else {
      c = topC;
      float neckLine = 0.975 - st.z * smoothstep(0.26, 0.0, fr);
      if (t > neckLine && st3.y < 1.5) c = skin;
      if (st3.y > 0.5 && st3.y < 1.5 && t > neckLine - 0.035 && t <= neckLine) c *= 1.1;        // shirt collar
      if (st3.y > 0.5 && st3.y < 1.5 && fr < 0.012 && t > 0.3) c *= 0.82;                    // the button placket
      if (jacket && fr > 0.07 + 0.05 * smoothstep(0.95, 0.55, t) && t > 0.18) { c = outer * weave; paxRough = 0.8; if (fr < 0.095 + 0.05 * smoothstep(0.95, 0.55, t)) c *= 0.78; }
      if (!dress) c *= 1.0 - 0.14 * smoothstep(waist + 0.035, waist, t);
    }
  } else if (part < 1.5) {                // arm
    float a = vPax.x;
    if (jacket && a < 0.965) { c = outer * weave; paxRough = 0.8; if (a > 0.93) c *= 0.85; }
    else if (a < st.x) { c = topC; if (a > st.x - 0.035) c *= 0.86; }
    else c = skin;
  } else if (part < 2.5) {                // leg
    float l = vPax.y;
    if (l < st.y) { c = dress ? topC : bot * weave; paxRough = 0.9; if (l > st.y - 0.022 && st.y < 0.9) c *= 0.84; }
    else if (st3.w > 1.5) c = skin * 0.5 + vec3(0.025);       // tights
    else if (l > 0.9 && st3.w > 0.5) c = vec3(0.84) * weave;  // socks
    else c = skin;
  } else if (part < 3.5) c = skin;
  else if (part < 4.5) { c = skin; paxRough = 0.58; }
  else if (part < 5.5) { c = shoe; paxRough = 0.45; }
  else if (part < 6.5) {                  // neck: a roll neck covers it, a hood bunches round its base
    c = skin;
    if (st3.y > 1.5 && st3.y < 2.5 && vPax.z < 1.72) c = topC;
    if (st3.y > 2.5 && vPax.z < 1.22) c = topC;
  }
  else if (part < 7.5) {                  // hair: strands running down from the crown
    vec3 p = vPaxL - vec3(0.0, 0.2, 0.0);
    float az = atan(p.x, p.z);
    float s = paxN(vec3(az * 24.0, p.y * 5.0, 0.0)) * 0.6 + paxN(vec3(az * 70.0, p.y * 12.0, 3.0)) * 0.4;
    c = mix(skin * 0.9, hairC * (0.7 + 0.6 * s), smoothstep(0.06, 0.8, vPax.x));
    paxRough = 0.62;
  }
  else if (part < 8.5) { c = vec3(1.0); paxRough = 0.42; }
  else if (part < 9.5) { c = mix(shoe, vec3(0.86), 0.55); paxRough = 0.8; }
  else if (part < 10.5) { c = hairC * 0.75; paxRough = 0.7; }
  else if (part < 11.5) { c = mix(skin, skin * vec3(0.86, 0.58, 0.58), 0.7); paxRough = 0.45; }
  else if (part < 12.5) { c = vec3(1.0); paxRough = 0.35; }
  else if (part < 13.5) { c = vec3(0.04); paxEmit = vec3(0.42, 0.58, 0.9) * 0.75; paxRough = 0.15; }
  else if (part < 14.5) { c = outer * weave; paxRough = 0.95; }
  else {                                  // iris: brown, hazel, blue or green
    float k = floor(st2.w + 0.5);
    c = k < 0.5 ? vec3(0.16, 0.09, 0.05) : k < 1.5 ? vec3(0.3, 0.2, 0.09) : k < 2.5 ? vec3(0.22, 0.32, 0.42) : vec3(0.2, 0.3, 0.2);
    paxRough = 0.35;
  }
  return c;
}
`;

/**
 * The clothing material: one program for the whole crowd (instanced: per-instance colours, style and pose) or a
 * single rigged passenger (uniforms). Lit by the cabin's light fields like everything else inside.
 */
export function makePaxMaterial({ instanced = false, morph = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0.35 });
  m.defines = {};
  if (instanced) m.defines.PAX_INST = '';
  if (morph) m.defines.PAX_MORPH = '';
  const U = instanced ? { uPaxData: { value: null } } : {
    uTop: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() }, uSkin: { value: new THREE.Color() }, uOuter: { value: new THREE.Color() },
    uShoe: { value: new THREE.Color() }, uHair: { value: new THREE.Color() },
    uStyle: { value: new THREE.Vector4() }, uStyle2: { value: new THREE.Vector4() }, uStyle3: { value: new THREE.Vector4() }
  };
  m.userData.pax = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + VERT_NORMAL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_POS);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= paxColour();')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = paxRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += paxEmit;');
  };
  m.customProgramCacheKey = () => 'pax' + (instanced ? 'I' : 'U') + (morph ? 'M' : '');
  return CabinLight.patch(m);
}

/** The four style vectors for a look (see the shader). */
export function lookStyle(look) {
  return [
    [look.sleeve, look.leg, look.neck, look.dress ? 2 : look.outerOn ? 1 : 0],
    [look.shape.fem, look.shape.heavy, accMask(look), look.eyes],
    [look.pattern, look.collar, look.belt, look.tights ? 2 : look.socks ? 1 : 0]
  ];
}
/** Fill a material's uniforms (rig) from a look. */
export function setLookUniforms(mat, look) {
  const U = mat.userData.pax;
  U.uTop.value.set(look.top); U.uBottom.value.set(look.bottom); U.uSkin.value.set(look.skin); U.uOuter.value.set(look.outerOn ? look.outer : look.blanket);
  U.uShoe.value.set(look.shoe); U.uHair.value.set(look.hair === 'cap' ? look.capColour : look.hairColour);
  const [a, b, c] = lookStyle(look);
  U.uStyle.value.set(...a); U.uStyle2.value.set(...b); U.uStyle3.value.set(...c);
}
export function accMask(look) {
  let m = 0;
  for (const a of look.acc) m += 2 ** (a - 1);
  if (look.blanketOn) m += 2 ** (ACC.BLANKET - 1);
  if (look.collar === 3) m += 2 ** (ACC.HOOD - 1);
  return m;
}

// ---------------------------------------------------------------- the rigged passenger
/**
 * Dress a joint rig: a SkinnedMesh driven straight from the rig's joints (one bone per joint, parented to it) plus the
 * head, hair and accessories on the head joint. Returns a skin handle for gore (cut/uncut) and disposal.
 */
export function attachCivilian(joints, scaleRoot, look, root, props = {}) {
  const mat = makePaxMaterial();
  setLookUniforms(mat, look);
  const geo = bodyGeometry(look.shape, 0.9);
  root.updateMatrixWorld(true);
  const bones = JOINTS.map((n) => { const bone = new THREE.Bone(); bone.name = n + 'Bone'; joints[n].add(bone); return bone; });
  root.updateMatrixWorld(true);
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'civilianBody';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  scaleRoot.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  const headParts = [];
  const add = (g) => { if (!g) return; const m = new THREE.Mesh(g, mat); m.castShadow = true; joints.head.add(m); headParts.push(m); };
  add(headGeometry(look.shape.fem));
  add(hairGeometry(look.hair, look.shape.fem));
  for (const a of look.acc) add(accessoryGeometry(a, look.shape.fem));
  const BONE = Object.fromEntries(JOINTS.map((n, i) => [n, bones[i]]));
  const propMeshes = [];
  const carry = (jointName, g) => { const m = new THREE.Mesh(g, mat); m.castShadow = true; joints[jointName].add(m); headParts.push(m); propMeshes.push(m); return m; };
  if (props.phone) carry('handR', phoneGeometry());
  if (props.blanket) carry('pelvis', blanketGeometry());
  if (look.collar === 3) carry('chest', hoodGeometry());
  const col = geo.attributes.color, pos = geo.attributes.position;
  return {
    mesh, material: mat, headParts, look,
    /** Drop whatever the hands and lap were holding (grabbed out of the seat). */
    dropProps() { for (const m of propMeshes) m.visible = false; },
    /** A blood stain soaking into the clothes around a point in a joint's space (a hit). */
    stain(jointName, lp, radius) {
      const o = BIND_WORLD[jointName];
      if (!o) return;
      const x0 = o[0] + lp.x, y0 = o[1] + lp.y, z0 = o[2] + lp.z, r2 = radius * radius;
      let any = false;
      for (let i = 0; i < pos.count; i++) {
        const dx = pos.getX(i) - x0, dy = pos.getY(i) - y0, dz = pos.getZ(i) - z0, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > r2) continue;
        const k = 0.9 * (1 - Math.sqrt(d2) / radius) ** 0.6;
        col.setXYZ(i, lerp(col.getX(i), 0.3, k), lerp(col.getY(i), 0.012, k), lerp(col.getZ(i), 0.012, k));
        any = true;
      }
      if (any) col.needsUpdate = true;
    },
    cut(joint) { const b = BONE[joint]; if (b) b.scale.setScalar(1e-4); if (joint === 'head') for (const m of headParts) if (m.parent === joints.head) m.visible = false; },
    uncut(joint) { const b = BONE[joint]; if (b) b.scale.setScalar(1); if (joint === 'head') for (const m of headParts) m.visible = true; },
    setJaw() {},
    dispose() {
      geo.dispose(); mat.dispose();
      for (const m of headParts) m.geometry.dispose();
      for (const b of bones) b.parent && b.parent.remove(b);
      mesh.parent && mesh.parent.remove(mesh);
    }
  };
}

/** Props: a phone (screen lit) lying in the right palm, in hand-joint space. */
export function phoneGeometry() {
  const b = new Builder();
  const n = new THREE.Vector3(-0.8, 0, 0.6), d = new THREE.Vector3(0, -1, 0), w = new THREE.Vector3().crossVectors(n, d).normalize();
  const m = basis(w, d.clone().negate(), n, new THREE.Vector3().addScaledVector(d, 0.075).addScaledVector(n, 0.024));
  const body = roundedBox(0.07, 0.146, 0.009, 0.006, 2);
  const screen = roundedBox(0.062, 0.134, 0.002, 0.004, 1);
  body.applyMatrix4(m);
  screen.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, 0.0047)).applyMatrix4(m);
  b.geo(body, { w: { handR: 1 }, a: [-1, -1, -1, PART.ACC], a2: [0, 0, 0, 0], col: [0.06, 0.06, 0.07] });
  b.geo(screen, { w: { handR: 1 }, a: [-1, -1, -1, PART.SCREEN], a2: [0, 0, 0, 0] });
  return b.build(false);
}

/** A blanket over the lap, in pelvis-joint space for the seated pose: over the thighs, rolled over the knees, hanging to mid-shin. */
export function blanketGeometry(q = 1) {
  const b = new Builder();
  const cols = Math.max(6, Math.round(22 * q)), rows = Math.max(8, Math.round(26 * q)), base = b.n;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    for (let j = 0; j <= cols; j++) {
      const x = (j / cols - 0.5) * 0.56, ax = Math.abs(x), side = Math.max(0, ax - 0.155);
      const dip = 0.024 * Math.exp(-((x / 0.055) ** 2));
      let y, z;
      if (t < 0.5) {                       // resting on the thighs, sagging between them and down their sides
        const k = t / 0.5;
        z = 0.03 - k * 0.5;
        y = 0.096 - dip * smoothstep(0.05, 0.4, k) - k * 0.04 - side * 1.7;
      } else if (t < 0.64) {               // rolling over the knees
        const a = (t - 0.5) / 0.14 * Math.PI / 2;
        z = -0.47 - Math.sin(a) * 0.065 + side * 0.9 * Math.sin(a);
        y = 0.056 - (1 - Math.cos(a)) * 0.065 - side * 1.7 * Math.cos(a) - side * 0.4 * Math.sin(a);
      } else {                             // hanging in front of the shins, the corners falling lower
        const k = (t - 0.64) / 0.36;
        z = -0.535 + side * 0.9 + 0.012 * k;
        y = -0.01 - k * 0.27 - side * 0.4 - 0.05 * (ax / 0.28) ** 2 * k;
      }
      // soft folds, deeper towards the hem
      const f = 0.01 * Math.sin(x * 34 + t * 6 + 1.3) * smoothstep(0.3, 1, t) + 0.004 * Math.sin(x * 71 - t * 9);
      if (t < 0.5) y += f; else z -= f;
      const ao = 1 - 0.25 * smoothstep(0.1, 0.25, side);
      b.v(x, y, z, { pelvis: 1 }, [-1, -1, -1, PART.BLANKET], [0, 0, ACC.BLANKET, 0], [ao, ao, ao]);
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = base + i * (cols + 1) + j, c = a + cols + 1;
    b.tri(a, a + 1, c); b.tri(a + 1, c + 1, c);
  }
  return b.build(false);
}

/** A hoodie's hood bunched behind the neck, in chest-joint space (dressed in the top's colour). */
export function hoodGeometry(lo = false) {
  const b = new Builder();
  const g = new THREE.TorusGeometry(0.082, 0.034, lo ? 5 : 9, lo ? 10 : 20, Math.PI * 1.25);
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0, 0.272, 0.02),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - 0.35, 0, Math.PI * 0.125 + Math.PI)), new THREE.Vector3(1.05, 1.15, 0.8)));
  // fold the hood's peak down the back
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z > 0.06) p.setY(i, p.getY(i) - (z - 0.06) * 0.6); }
  b.geo(g, { w: { chest: 1 }, a: [-1, -1, 0.8, PART.TORSO], a2: [0.5, 0, ACC.HOOD, 0], col: [0.86, 0.86, 0.86] });
  return b.build(false);
}

export { mulberry32 };
