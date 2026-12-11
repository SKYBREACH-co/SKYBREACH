// Sculpted people parts shared by the seated passenger crowd: a head with a jaw, cheekbones, brow ridge, eye
// sockets, nose, lips, brows and ears; hair grown from the same scalp (short, long, bun, cap, curls); a torso lofted
// through shoulder, chest, waist and hip sections; limbs as tapered capsules between joints.
// Every part carries vertex colours that multiply the per-instance colour: white for the base, darker for the eyes,
// brows, lips, creases and shoes, so one instanced draw paints a face or a pair of trousers and shoes.
import * as THREE from 'three';
import { taperedCapsule, roundedBox, merge, xform } from './geom.js';
import { smoothstep } from '../utils.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const DOWN = new THREE.Vector3(0, -1, 0);

/** Paint a whole geometry one multiplier (r, g, b), or per vertex with fn(x, y, z) -> [r, g, b]. */
export function shade(g, rgb) {
  const p = g.attributes.position, n = p.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = typeof rgb === 'function' ? rgb(p.getX(i), p.getY(i), p.getZ(i)) : rgb;
    c[i * 3] = v[0]; c[i * 3 + 1] = v[1]; c[i * 3 + 2] = v[2];
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

/** Multiply a geometry's vertex colours by a colour (adds white ones first if it has none). */
export function tintMul(g, colour) {
  if (!g.attributes.color) shade(g, [1, 1, 1]);
  const c = new THREE.Color(colour), a = g.attributes.color;
  for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * c.r, a.getY(i) * c.g, a.getZ(i) * c.b);
  return g;
}

/** A tapered capsule from joint a to joint b (radius r0 at a, r1 at b). */
export function limb(a, b, r0, r1, radial = 9) {
  _a.set(...a); _b.set(...b);
  _d.subVectors(_b, _a);
  const L = _d.length();
  const g = taperedCapsule(L, r0, r1, radial, 3);
  _q.setFromUnitVectors(DOWN, _d.normalize());
  g.applyMatrix4(_m.compose(_a, _q, new THREE.Vector3(1, 1, 1)));
  return g;
}

const gauss = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));

// Head radii (half width, half height, half depth) and the scalp shape both the head and the hair start from.
const HR = [0.074, 0.108, 0.094];
/** The head surface point for a unit direction (ux, uy, uz), facing -Z; out receives metres from the head centre. */
function scalp(ux, uy, uz, out) {
  let x = ux * HR[0], y = uy * HR[1], z = uz * (uz > 0 ? HR[2] * 1.04 : HR[2]);
  // jaw and chin: the lower head narrows and the chin comes forward
  const low = smoothstep(-0.05, -0.95, uy);
  x *= 1 - 0.3 * low;
  if (uz < 0) z *= 1 - 0.12 * low * (1 - Math.abs(ux));
  else z *= 1 - 0.35 * low;
  // a flatter face, fuller cheekbones, a brow ridge and eye sockets
  if (uz < 0) {
    const front = smoothstep(-0.3, -0.9, uz);
    z *= 1 - 0.1 * front;
    x *= 1 + 0.06 * gauss(Math.abs(ux), uy, 0.6, -0.05, 0.3, 0.25);
    z -= 0.006 * gauss(ux, uy, 0, 0.32, 0.55, 0.1) * front;
    z += 0.008 * (gauss(ux, uy, -0.36, 0.14, 0.17, 0.13) + gauss(ux, uy, 0.36, 0.14, 0.17, 0.13)) * front;
  }
  return out.set(x, y, z);
}
const _s = new THREE.Vector3();
function sculpt(ws, hs, fn) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const ux = p.getX(i), uy = p.getY(i), uz = p.getZ(i);
    fn(ux, uy, uz, scalp(ux, uy, uz, _s));
    p.setXYZ(i, _s.x, _s.y, _s.z);
  }
  g.computeVertexNormals();
  return g;
}

/** The head centre relative to the neck pivot (the base of the neck, where the head turns and nods). */
export const HEAD_C = [0, 0.15, -0.01];
/** The head and neck, relative to the neck pivot. */
export function headGeometry({ neck = true, C = HEAD_C } = {}) {
  const skull = sculpt(26, 20, () => {});
  // soft shading: the eye sockets and under the jaw a touch darker, the lips warmer
  shade(skull, (x, y, z) => {
    const ux = x / HR[0], uy = y / HR[1];
    const front = z < 0 ? smoothstep(-0.03, -0.08, z) : 0;
    const eye = (gauss(ux, uy, -0.36, 0.12, 0.2, 0.12) + gauss(ux, uy, 0.36, 0.12, 0.2, 0.12)) * front;
    const lip = gauss(ux, uy, 0, -0.5, 0.26, 0.07) * front;
    const under = smoothstep(-0.6, -1, uy) * 0.25;
    const k = 1 - 0.28 * eye - under;
    return [k - 0.08 * lip, k - 0.3 * lip, k - 0.28 * lip];
  });
  xform(skull, { pos: C });
  const parts = [skull];
  // nose: a tapered bridge and a rounded tip
  parts.push(shade(xform(new THREE.CylinderGeometry(0.005, 0.014, 0.044, 6), { pos: [C[0], C[1] - 0.004, C[2] - 0.088], rot: [0.42, 0, 0] }), [0.97, 0.94, 0.93]));
  parts.push(shade(xform(new THREE.SphereGeometry(0.0125, 8, 6), { pos: [C[0], C[1] - 0.026, C[2] - 0.098], scale: [1.15, 0.85, 1] }), [0.98, 0.93, 0.92]));
  // eyes, brows, lips, ears
  for (const s of [-1, 1]) {
    parts.push(shade(xform(new THREE.SphereGeometry(0.0105, 8, 6), { pos: [C[0] + s * 0.03, C[1] + 0.012, C[2] - 0.079], scale: [1.15, 0.7, 0.6] }), [0.1, 0.085, 0.08]));
    parts.push(shade(xform(roundedBox(0.03, 0.0065, 0.008, 0.003, 1), { pos: [C[0] + s * 0.031, C[1] + 0.03, C[2] - 0.085], rot: [0, 0, -s * 0.12] }), [0.32, 0.27, 0.25]));
    parts.push(shade(xform(new THREE.SphereGeometry(1, 8, 6), { pos: [C[0] + s * 0.074, C[1] + 0.002, C[2] + 0.008], scale: [0.009, 0.027, 0.019] }), [0.9, 0.84, 0.82]));
  }
  parts.push(shade(xform(new THREE.SphereGeometry(1, 10, 6), { pos: [C[0], C[1] - 0.052, C[2] - 0.083], scale: [0.021, 0.0065, 0.009] }), [0.82, 0.55, 0.52]));
  // neck, from inside the collar up under the skull
  if (neck) parts.push(shade(xform(new THREE.CylinderGeometry(0.044, 0.05, 0.15, 12, 1, true), { pos: [0, 0.05, 0.008], rot: [-0.12, 0, 0] }), [0.9, 0.86, 0.85]));
  return merge(parts);
}

/** Hair grown from the scalp (relative to the neck pivot, like the head). Styles: short, long, bun, cap, curls. */
export function hairGeometry(style, C = HEAD_C) {
  const parts = [];
  const grow = (fn) => {
    const g = sculpt(24, 18, (ux, uy, uz, s) => {
      const m = fn(ux, uy, uz);                // 0: under the skin, 1: full thickness
      const k = 0.9 + m.t * m.on;
      s.multiplyScalar(k);
      if (m.drop) s.y -= m.drop;
    });
    return xform(g, { pos: C });
  };
  // the hairline: covers the crown, temples and the back of the head, leaves the face and ears clear
  const line = (ux, uy, uz, backTo = -0.55) => {
    const face = uz < 0 ? smoothstep(-0.25, -0.6, uz) * (1 - smoothstep(0.42, 0.62, uy)) : 0;
    const ear = gauss(Math.abs(ux), uy, 1, -0.05, 0.25, 0.3) * (1 - smoothstep(0.1, 0.5, uy));
    const nape = 1 - smoothstep(backTo + 0.15, backTo - 0.05, uy);
    return Math.max(0, Math.min(1, (1 - face) * (1 - ear) * nape));
  };
  if (style === 'short') parts.push(grow((ux, uy, uz) => ({ on: line(ux, uy, uz), t: 0.17 })));
  else if (style === 'curls') parts.push(grow((ux, uy, uz) => ({ on: line(ux, uy, uz, -0.45), t: 0.3 + 0.16 * smoothstep(-0.2, 0.8, uy) })));
  else if (style === 'long') {
    // over the ears and down to the shoulders behind
    parts.push(grow((ux, uy, uz) => {
      const face = uz < 0 ? smoothstep(-0.3, -0.62, uz) * (1 - smoothstep(0.45, 0.65, uy)) : 0;
      const on = Math.max(0, 1 - face);
      const back = smoothstep(-0.2, 0.5, uz) * smoothstep(0.1, -0.9, uy);
      return { on, t: 0.2 + 0.08 * back, drop: 0.11 * back };
    }));
    parts.push(xform(roundedBox(0.15, 0.12, 0.05, 0.02, 1), { pos: [C[0], C[1] - 0.135, C[2] + 0.075] }));
  } else if (style === 'bun') {
    parts.push(grow((ux, uy, uz) => ({ on: line(ux, uy, uz, -0.4), t: 0.12 })));
    parts.push(xform(new THREE.SphereGeometry(0.042, 10, 8), { pos: [C[0], C[1] + 0.035, C[2] + 0.1], scale: [1, 0.9, 0.85] }));
  } else if (style === 'cap') {
    // a baseball cap: crown, band and a curved brim
    parts.push(grow((ux, uy, uz) => { const lo = uz < -0.3 ? 0.42 : uz < 0.3 ? 0.2 : -0.05; return { on: smoothstep(lo - 0.08, lo + 0.06, uy), t: 0.2 }; }));
    const brim = new THREE.CylinderGeometry(0.085, 0.085, 0.008, 16, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
    parts.push(xform(brim, { pos: [C[0], C[1] + 0.052, C[2] - 0.05], rot: [-0.16, Math.PI, 0], scale: [1, 1, 1.15] }));
    parts.push(shade(xform(new THREE.SphereGeometry(0.009, 6, 4), { pos: [C[0], C[1] + 0.122, C[2] + 0.002] }), [0.7, 0.7, 0.7]));
  }
  for (const g of parts) if (!g.attributes.color) shade(g, [1, 1, 1]);
  return merge(parts);
}

// Torso sections (height above the hip, half width, half depth, forward offset), front is -Z.
const TORSO = [[0.0, 0.16, 0.11, 0.01], [0.08, 0.155, 0.104, 0.0], [0.18, 0.146, 0.098, -0.004], [0.3, 0.162, 0.108, -0.01],
  [0.4, 0.176, 0.112, -0.01], [0.46, 0.188, 0.1, 0.0], [0.505, 0.165, 0.084, 0.006], [0.54, 0.1, 0.06, 0.01], [0.56, 0.05, 0.045, 0.012]];
/** The seated torso (hip-relative, upright), with a shirt hem, a collar crease and darker sides. */
export function torsoGeometry() {
  const radial = 18, rows = TORSO.length;
  const pos = [], idx = [];
  for (let r = 0; r < rows; r++) {
    const [h, w, d, zo] = TORSO[r];
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      // a squarer section across the shoulders and chest
      const e = r >= 3 && r <= 5 ? 0.78 : 0.9;
      pos.push(Math.sign(c) * Math.abs(c) ** e * w, h, Math.sign(s) * Math.abs(s) ** e * d + zo);
    }
  }
  for (let r = 0; r < rows - 1; r++) for (let k = 0; k < radial; k++) {
    const a = r * (radial + 1) + k, b = a + radial + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  shade(g, (x, y, z) => {
    const side = 1 - 0.12 * smoothstep(0.1, 0.17, Math.abs(x)) * (1 - smoothstep(0.38, 0.46, y));
    const hem = 1 - 0.25 * (1 - smoothstep(0.0, 0.04, y));
    const collar = 1 - 0.3 * smoothstep(0.52, 0.55, y);
    const k = side * hem * collar;
    return [k, k, k];
  });
  return g;
}

/** Arms resting on the lap or the armrests (hip-relative, upright), with rounded shoulders; hands apart (skin). */
export function armGeometry() {
  const parts = [];
  for (const s of [-1, 1]) {
    const sh = [s * 0.178, 0.462, 0.004], el = [s * 0.2, 0.205, -0.035], wr = [s * 0.15, 0.13, -0.29];
    parts.push(xform(new THREE.SphereGeometry(0.058, 10, 8), { pos: sh, scale: [1, 0.9, 1] }));
    parts.push(limb(sh, el, 0.05, 0.041));
    parts.push(limb(el, wr, 0.041, 0.032));
    parts.push(shade(xform(new THREE.CylinderGeometry(0.036, 0.036, 0.025, 10, 1, true), { pos: [s * 0.153, 0.134, -0.278], rot: [Math.PI / 2 - 0.29, 0, s * 0.18] }), [0.8, 0.8, 0.8]));
  }
  for (const g of parts) if (!g.attributes.color) shade(g, [1, 1, 1]);
  return merge(parts);
}
export function handGeometry() {
  const parts = [];
  for (const s of [-1, 1]) {
    parts.push(xform(roundedBox(0.075, 0.026, 0.085, 0.012, 1), { pos: [s * 0.135, 0.112, -0.335], rot: [0.1, -s * 0.25, 0] }));
    parts.push(xform(roundedBox(0.022, 0.02, 0.05, 0.009, 1), { pos: [s * 0.105, 0.116, -0.31], rot: [0, -s * 0.7, 0] }));    // thumb
  }
  for (const g of parts) shade(g, [1, 1, 1]);
  return merge(parts);
}

/** Seat, thighs, shins and shoes (hip-relative; the floor is 0.47 m below the hip). Shoes are painted dark. */
export function legGeometry() {
  const parts = [shade(xform(roundedBox(0.31, 0.13, 0.27, 0.06, 1), { pos: [0, 0.015, -0.04] }), [0.9, 0.9, 0.9])];
  for (const s of [-1, 1]) {
    const hip = [s * 0.093, 0.01, -0.03], knee = [s * 0.112, 0.035, -0.43], ank = [s * 0.118, -0.4, -0.47];
    parts.push(shade(limb(hip, knee, 0.083, 0.058), [1, 1, 1]));
    parts.push(shade(xform(new THREE.SphereGeometry(0.058, 10, 8), { pos: knee }), [0.95, 0.95, 0.95]));
    parts.push(shade(limb(knee, ank, 0.054, 0.04), [1, 1, 1]));
    parts.push(shade(xform(roundedBox(0.095, 0.075, 0.25, 0.03, 1), { pos: [s * 0.118, -0.432, -0.53] }), [0.16, 0.15, 0.15]));
    parts.push(shade(xform(roundedBox(0.098, 0.018, 0.255, 0.008, 1), { pos: [s * 0.118, -0.462, -0.53] }), [0.55, 0.53, 0.5]));
  }
  return merge(parts);
}
