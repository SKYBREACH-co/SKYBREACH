// Operation Highwire's people, as character kinds added to buildCharacter (EXTRA_KINDS) while the mission is loaded:
// gala guests in evening wear, waiting staff, Elena Marsh, Silas Rook (with a three-panel Verlet cloth raincoat),
// the Kestrel mercenaries, the Heavy and the rooftop sentries, and the aircrew and Hawk. Every kind uses Mission 1's
// 15-joint rig, Animator, IK and ragdoll: the base kind builds the rig and body and dress() adds clothing and gear on
// its joints. Guests and staff wear the continuous civilian body (its clothing shader dresses the jacket, shirt and
// gown); mercenaries wear the hijacker soldier skin; the aircrew and Hawk wear the operator's.
import * as THREE from 'three';
import { EXTRA_KINDS } from '../../../models/characters.js';
import { makeLook, ACC } from '../../../models/body.js';
import { roundedBox, merge, tint, xform } from '../../../models/geom.js';
import { HW, HW_MATERIALS } from '../config.js';

const GOWNS = ['#0F5E4A', '#6B1E2E', '#B8913E', '#1C2240', '#A9ADB3', '#111114'];
const JACKETS = ['#121318', '#121318', '#141B2E'];
const FEM_HAIR = ['bun', 'bun', 'long', 'bob', 'ponytail', 'side', 'curls'];
const pick = (rng, a) => a[Math.floor(rng() * a.length)];

// ---------------------------------------------------------------- shared gear material and part helpers
let GEAR = null;
function gearMat() {
  if (!GEAR) GEAR = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 });
  return GEAR;
}
let GOWN_MATS = new Map();
function gownMat(colour) {
  let m = GOWN_MATS.get(colour);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.42, metalness: 0.08, side: THREE.DoubleSide }); GOWN_MATS.set(colour, m); }
  return m;
}
const RB = (w, h, d, r, pos, rot, colour) => tint(xform(roundedBox(w, h, d, r, 1), { pos, rot }), colour);
const SPH = (r, pos, scale, colour, ws = 14, hs = 10) => tint(xform(new THREE.SphereGeometry(r, ws, hs), { pos, scale }), colour);
const CYL = (rt, rb, h, pos, rot, colour, seg = 12, open = false) => tint(xform(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), { pos, rot }), colour);
/** Merge parts into one mesh on a joint. */
function wear(c, joint, parts, material = gearMat(), name = joint + 'Wear') {
  if (!parts.length) return null;
  const m = new THREE.Mesh(merge(parts), material);
  m.name = name; m.castShadow = true;
  c.joints[joint].add(m);
  (c.wear || (c.wear = [])).push(m);
  return m;
}
/** Every kind's extra meshes are freed with the character. */
function chainDispose(c) {
  const base = c.dispose;
  c.dispose = () => {
    if (c.coat) c.coat.dispose();
    for (const m of c.wear || []) { m.geometry.dispose(); m.removeFromParent(); }
    base();
  };
}

// ---------------------------------------------------------------- evening wear
export function bowTie(colour = '#0B0B0D') {
  return [
    RB(0.05, 0.034, 0.012, 0.008, [-0.028, 0.245, -0.098], [0, 0, 0.25], colour),
    RB(0.05, 0.034, 0.012, 0.008, [0.028, 0.245, -0.098], [0, 0, -0.25], colour),
    RB(0.016, 0.018, 0.016, 0.005, [0, 0.245, -0.1], null, colour)
  ];
}
/** A long gown's skirt: a lathe from the waist to the floor ('stand') or pooled round the knees ('pool'). */
export function skirtGeometry(mode) {
  const pts = mode === 'pool'
    ? [[0.15, 0.08], [0.19, -0.04], [0.25, -0.18], [0.36, -0.3], [0.5, -0.4], [0.58, -0.44], [0.6, -0.455]]
    : [[0.15, 0.08], [0.18, -0.02], [0.21, -0.16], [0.24, -0.34], [0.29, -0.56], [0.35, -0.78], [0.4, -0.9], [0.41, -0.915]];
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  return g;
}
function dressGown(c, o) {
  const pelvis = c.joints.pelvis;
  const mat = gownMat(o.gown);
  const stand = new THREE.Mesh(skirtGeometry('stand'), mat);
  const pool = new THREE.Mesh(skirtGeometry('pool'), mat);
  for (const m of [stand, pool]) { m.castShadow = true; pelvis.add(m); (c.wear || (c.wear = [])).push(m); }
  pool.visible = false;
  // kneeling sinks the pelvis 0.42 m: the pooled skirt rests on the floor round the knees
  c.setSkirt = (mode) => { stand.visible = mode !== 'pool'; pool.visible = mode === 'pool'; };
  if (o.shawl) wear(c, 'chest', [CYL(0.17, 0.21, 0.12, [0, 0.2, 0.0], null, o.shawl, 16, true)], gearMat(), 'shawl');
}
function lookFor(base, o) { return Object.assign(base, o); }

/** guestMale: dinner jacket (black or navy) over a white shirt, bow tie, black trousers, polished shoes. */
EXTRA_KINDS.guestMale = {
  base: 'civilian',
  opts(o, rng) {
    const look = makeLook(rng, { fem: 0, skin: o.skin });
    const jacket = o.jacket || pick(rng, JACKETS);
    lookFor(look, { top: '#F2F2F2', outer: jacket, outerOn: 1, bottom: jacket, shoe: '#0A0A0B', sleeve: 0.97, leg: 1, neck: 0.055, collar: 1, pattern: 0, belt: 0, socks: 0, tights: 0, dress: false });
    look.acc = look.acc.filter((a) => a !== ACC.HEADPHONES);
    if (look.hair === 'cap') look.hair = 'side';
    return { look };
  },
  dress(c) { wear(c, 'chest', bowTie()); chainDispose(c); }
};
/** guestFemale: a long gown (a lathe skirt over the legs; pooled when kneeling), an optional shawl. */
EXTRA_KINDS.guestFemale = {
  base: 'civilian',
  opts(o, rng) {
    const look = makeLook(rng, { fem: 1, skin: o.skin });
    const gown = o.gown || pick(rng, GOWNS);
    lookFor(look, { top: gown, bottom: gown, outer: gown, outerOn: 0, shoe: '#121214', sleeve: rng() < 0.5 ? 0.0 : 0.12, leg: 1, neck: 0.08 + rng() * 0.06, collar: 0, pattern: 0, belt: 0, socks: 0, tights: 0, dress: true });
    look.acc = look.acc.filter((a) => a !== ACC.HEADPHONES && a !== ACC.BEARD);
    look.hair = o.hair || pick(rng, FEM_HAIR);
    if (o.hairColour) look.hairColour = o.hairColour;
    return { look, gown, shawl: rng() < 0.3 ? pick(rng, ['#E8E2D4', '#1A1A1E', '#C8B48A']) : null };
  },
  dress(c, o) { dressGown(c, o); chainDispose(c); }
};
/** staff: a white waiter's jacket, black trousers and bow tie. */
EXTRA_KINDS.staff = {
  base: 'civilian',
  opts(o, rng) {
    const look = makeLook(rng, { fem: o.fem ?? (rng() < 0.4 ? 1 : 0), skin: o.skin });
    lookFor(look, { top: '#ECEAE4', outer: '#ECEAE4', outerOn: 0, bottom: '#111113', shoe: '#0A0A0B', sleeve: 0.97, leg: 1, neck: 0.03, collar: 1, pattern: 0, belt: 0, socks: 0, tights: 0, dress: false });
    look.acc = look.acc.filter((a) => a !== ACC.HEADPHONES);
    if (look.hair === 'cap' || look.hair === 'afro') look.hair = 'short';
    return { look };
  },
  dress(c) { wear(c, 'chest', bowTie()); chainDispose(c); }
};
/** Elena Marsh: about 55, a silver bob, a dark green gown; a foil blanket over her shoulders for the ending. */
EXTRA_KINDS.marsh = {
  base: 'civilian',
  opts(o, rng) {
    const look = makeLook(rng, { fem: 1, skin: '#E8BFA3' });
    lookFor(look, { top: '#1E4A3A', bottom: '#1E4A3A', outer: '#1E4A3A', outerOn: 0, shoe: '#111', sleeve: 0.45, leg: 1, neck: 0.09, collar: 0, pattern: 0, belt: 0, tights: 0, dress: true,
      hair: 'bob', hairColour: '#C9C8C4', acc: [] });
    look.shape.heavy = 0.08;
    return { look, gown: '#1E4A3A', shawl: null, scale: 0.97 };
  },
  dress(c, o) {
    dressGown(c, o);
    // the foil blanket: a crinkled gold-silver drape over the shoulders and down the back
    const foilMat = new THREE.MeshStandardMaterial({ color: '#D9C27A', roughness: 0.3, metalness: 0.85, side: THREE.DoubleSide, flatShading: true });
    // a cape from the neck over the shoulders and down to the hips (a lathe profile, open at the front), crinkled
    const prof = [[0.1, 0.28], [0.2, 0.25], [0.25, 0.18], [0.26, 0.02], [0.28, -0.2], [0.31, -0.42]].map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(prof, 22, -Math.PI * 0.82, Math.PI * 1.64);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = Math.sin(i * 12.9898) * 43758.5453, f = 1 + (k - Math.floor(k) - 0.5) * 0.12;
      p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f);
    }
    g.computeVertexNormals();
    g.translate(0, 0, 0.02);
    const foil = new THREE.Mesh(g, foilMat);
    foil.visible = false; foil.castShadow = true;
    c.joints.chest.add(foil);
    (c.wear || (c.wear = [])).push(foil);
    c.setBlanket = (on) => { foil.visible = on; };
    const base = c.dispose;
    c.dispose = () => { foilMat.dispose(); base(); };
    chainDispose(c);
  }
};

// ---------------------------------------------------------------- Silas Rook and his raincoat
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4();
/**
 * Rook's coat: three cloth panels (the back and two front halves), each a 4 x 6 grid of Verlet points. The top row
 * is pinned to the shoulder line in chest-joint space; the panels collide with the thigh and shin capsules and the
 * torso, feel gravity, the storm's wind and the rain, and rest on the floor. Each panel's BufferGeometry positions are
 * rebuilt every frame in the space of the character's parent.
 */
export class Coat {
  constructor(c, { colour = HW_MATERIALS.coat.colour, length = 1.12 } = {}) {
    this.c = c;
    this.cols = 4; this.rows = 6;
    this.mat = new THREE.MeshStandardMaterial({ color: colour, roughness: HW_MATERIALS.coat.roughness, metalness: 0.02, side: THREE.DoubleSide });
    this.wind = new THREE.Vector3();
    this.wet = 0;
    this.floorY = -1e9;
    this.parent = null;
    const sc = c.spec ? c.spec.scale : 1;
    this.scale = sc;
    const L = length / (this.rows - 1);
    // shoulder lines (chest-joint space): x from, x to, z
    const lines = [[-0.23, 0.23, 0.15], [-0.23, -0.035, -0.15], [0.035, 0.23, -0.15]];
    this.panels = lines.map(([x0, x1, z]) => {
      const n = this.cols * this.rows;
      const pin = [], pos = new Float32Array(n * 3), prev = new Float32Array(n * 3);
      for (let i = 0; i < this.cols; i++) pin.push(new THREE.Vector3(x0 + (x1 - x0) * i / (this.cols - 1), 0.26, z));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const idx = [];
      for (let r = 0; r < this.rows - 1; r++) for (let i = 0; i < this.cols - 1; i++) {
        const a = r * this.cols + i, b = a + 1, d = a + this.cols, e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.castShadow = true; mesh.frustumCulled = false;
      // constraints: structural (horizontal, vertical) and shear (both diagonals)
      const cons = [];
      const W = Math.abs(x1 - x0) / (this.cols - 1);
      for (let r = 0; r < this.rows; r++) for (let i = 0; i < this.cols; i++) {
        const a = r * this.cols + i;
        if (i < this.cols - 1) cons.push([a, a + 1, W]);
        if (r < this.rows - 1) cons.push([a, a + this.cols, L]);
        if (i < this.cols - 1 && r < this.rows - 1) { const dl = Math.hypot(W, L); cons.push([a, a + this.cols + 1, dl]); cons.push([a + 1, a + this.cols, dl]); }
      }
      return { pin, pos, prev, geo, mesh, cons, flare: z, init: false, L };
    });
    this.caps = [['thighL', 'shinL', 0.11], ['thighR', 'shinR', 0.11], ['shinL', 'footL', 0.085], ['shinR', 'footR', 0.085], ['pelvis', 'chest', 0.2]];
    this.acc = 0;
  }
  /** Put every point back under its pin (after a teleport). */
  reset() { for (const P of this.panels) P.init = false; }
  setVisible(on) { for (const P of this.panels) P.mesh.visible = on; }
  attach() {
    const parent = this.c.root.parent;
    if (!parent || parent === this.parent) return;
    for (const P of this.panels) parent.add(P.mesh);
    this.parent = parent;
  }
  step(dt) {
    this.attach();
    if (!this.parent) return;
    this.acc += Math.min(dt, 0.1);
    const h = 1 / 90;
    if (this.acc < h) return;
    const chest = this.c.joints.chest;
    this.c.root.updateMatrixWorld(true);
    // capsules in world space, scaled radii
    const caps = this.caps.map(([a, b, r]) => [this.c.joints[a].getWorldPosition(new THREE.Vector3()), this.c.joints[b].getWorldPosition(new THREE.Vector3()), r * this.scale]);
    let n = 0;
    while (this.acc >= h && n < 4) {
      this.acc -= h; n++;
      for (const P of this.panels) this.integrate(P, chest, caps, h);
    }
    if (this.acc > h) this.acc = 0;
  }
  integrate(P, chest, caps, h) {
    const C = this.cols, R = this.rows, pos = P.pos, prev = P.prev;
    // pins follow the shoulders
    for (let i = 0; i < C; i++) { _p.copy(P.pin[i]).applyMatrix4(chest.matrixWorld); pos.set([_p.x, _p.y, _p.z], i * 3); prev.set([_p.x, _p.y, _p.z], i * 3); }
    if (!P.init) {
      for (let r = 1; r < R; r++) for (let i = 0; i < C; i++) {
        const k = (r * C + i) * 3;
        // hanging straight down from the pin, flaring out a little with the hem
        pos[k] = pos[i * 3] + (P.pin[i].x) * 0.15 * r / R; pos[k + 1] = pos[i * 3 + 1] - r * P.L * this.scale; pos[k + 2] = pos[i * 3 + 2];
        prev[k] = pos[k]; prev[k + 1] = pos[k + 1]; prev[k + 2] = pos[k + 2];
      }
      P.init = true;
    }
    const g = -9.81, damp = 0.985, wk = 0.35 * (1 - 0.3 * this.wet), rain = this.wet * 1.5;
    for (let r = 1; r < R; r++) for (let i = 0; i < C; i++) {
      const k = (r * C + i) * 3;
      const vx = (pos[k] - prev[k]) * damp, vy = (pos[k + 1] - prev[k + 1]) * damp, vz = (pos[k + 2] - prev[k + 2]) * damp;
      prev[k] = pos[k]; prev[k + 1] = pos[k + 1]; prev[k + 2] = pos[k + 2];
      const flutter = 0.6 + 0.4 * Math.sin(performance.now() * 0.004 + r * 1.7 + i);
      pos[k] += vx + this.wind.x * wk * flutter * h * h * 6;
      pos[k + 1] += vy + (g - rain) * h * h;
      pos[k + 2] += vz + this.wind.z * wk * flutter * h * h * 6;
    }
    for (let it = 0; it < 4; it++) {
      for (const [a, b, rest0] of P.cons) {
        const rest = rest0 * this.scale;
        const ka = a * 3, kb = b * 3;
        const dx = pos[kb] - pos[ka], dy = pos[kb + 1] - pos[ka + 1], dz = pos[kb + 2] - pos[ka + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, diff = (d - rest) / d;
        const pa = a < C, pb = b < C;
        if (pa && pb) continue;
        const wa = pa ? 0 : pb ? 1 : 0.5, wb = pb ? 0 : pa ? 1 : 0.5;
        pos[ka] += dx * diff * wa; pos[ka + 1] += dy * diff * wa; pos[ka + 2] += dz * diff * wa;
        pos[kb] -= dx * diff * wb; pos[kb + 1] -= dy * diff * wb; pos[kb + 2] -= dz * diff * wb;
      }
      for (let r = 1; r < R; r++) for (let i = 0; i < C; i++) {
        const k = (r * C + i) * 3;
        _p.set(pos[k], pos[k + 1], pos[k + 2]);
        for (const [a, b, rad] of caps) pushOutCapsule(_p, a, b, rad + 0.025);
        if (_p.y < this.floorY + 0.015) _p.y = this.floorY + 0.015;
        pos[k] = _p.x; pos[k + 1] = _p.y; pos[k + 2] = _p.z;
      }
    }
  }
  /** Write the points into the meshes (parent space). */
  frame() {
    if (!this.parent) return;
    this.parent.updateMatrixWorld();
    _m.copy(this.parent.matrixWorld).invert();
    for (const P of this.panels) {
      if (!P.init) continue;
      const a = P.geo.attributes.position;
      for (let i = 0; i < this.cols * this.rows; i++) { _p.set(P.pos[i * 3], P.pos[i * 3 + 1], P.pos[i * 3 + 2]).applyMatrix4(_m); a.setXYZ(i, _p.x, _p.y, _p.z); }
      a.needsUpdate = true;
      P.geo.computeVertexNormals();
      P.geo.computeBoundingSphere();
    }
    this.mat.roughness = HW_MATERIALS.coat.roughness + (HW_MATERIALS.coat.wet - HW_MATERIALS.coat.roughness) * this.wet;
  }
  dispose() { for (const P of this.panels) { P.geo.dispose(); P.mesh.removeFromParent(); } this.mat.dispose(); this.parent = null; }
}
function pushOutCapsule(p, a, b, r) {
  _a.subVectors(b, a);
  const L2 = _a.lengthSq() || 1e-6;
  const t = Math.max(0, Math.min(1, _b.subVectors(p, a).dot(_a) / L2));
  _b.copy(a).addScaledVector(_a, t);
  const dx = p.x - _b.x, dy = p.y - _b.y, dz = p.z - _b.z, d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= r * r) return;
  const d = Math.sqrt(d2) || 1e-6, k = (r - d) / d;
  p.x += dx * k; p.y += dy * k; p.z += dz * k;
}

/** Silas Rook: a lean 1.88 m, shaved head and grey stubble, a long charcoal raincoat over black body armour, gloves. */
EXTRA_KINDS.rook = {
  base: 'civilian',
  opts(o, rng) {
    const look = makeLook(rng, { fem: 0, skin: '#E3B99C' });
    lookFor(look, { top: '#16171A', outer: HW_MATERIALS.coat.colour, outerOn: 1, bottom: '#18191C', shoe: '#0B0B0C', sleeve: 0.97, leg: 1, neck: 0.0, collar: 2,
      pattern: 0, belt: 1, socks: 0, tights: 0, dress: false, hair: 'buzz', hairColour: '#6A6864', acc: [ACC.BEARD] });
    look.shape.heavy = 0;
    return { look, scale: HW.hostiles.rook.height / 1.8 };
  },
  dress(c) {
    // body armour under the open coat, gloves
    wear(c, 'chest', [RB(0.33, 0.3, 0.06, 0.02, [0, 0.12, -0.12], null, '#141518'), RB(0.33, 0.3, 0.06, 0.02, [0, 0.12, 0.12], null, '#141518'),
      RB(0.1, 0.05, 0.25, 0.015, [-0.16, 0.23, 0], null, '#141518'), RB(0.1, 0.05, 0.25, 0.015, [0.16, 0.23, 0], null, '#141518')]);
    for (const s of ['L', 'R']) wear(c, 'hand' + s, [RB(0.048, 0.12, 0.1, 0.014, [0, -0.06, 0], null, '#101012'), RB(0.04, 0.075, 0.088, 0.012, [0, -0.135, 0], null, '#101012')]);
    c.coat = new Coat(c);
    chainDispose(c);
  }
};

// ---------------------------------------------------------------- Kestrel mercenaries
function mercKit(c, o) {
  const M = HW_MATERIALS, kit = M.merc.colour, black = '#141516';
  // helmet with a rail and a strap, the balaclava's eye slit under it
  const head = [SPH(0.14, [0, 0.128, 0.004], [1, 0.86, 1.08], kit), RB(0.03, 0.035, 0.18, 0.008, [-0.135, 0.11, 0], null, black), RB(0.03, 0.035, 0.18, 0.008, [0.135, 0.11, 0], null, black),
    RB(0.06, 0.04, 0.03, 0.01, [0, 0.2, -0.115], null, black)];
  if (o.visor) head.push(tint(xform(new THREE.SphereGeometry(0.15, 16, 10, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.35, Math.PI * 0.34), { pos: [0, 0.1, 0.0] }), '#0C0D0F'));
  wear(c, 'head', head);
  // plate carrier: front and back plates, magazine pouches, the radio
  const chest = [RB(0.34, 0.36, 0.07, 0.02, [0, 0.12, -0.15], null, kit), RB(0.34, 0.36, 0.07, 0.02, [0, 0.12, 0.15], null, kit)];
  for (let i = 0; i < 3; i++) chest.push(RB(0.075, 0.12, 0.045, 0.01, [-0.1 + i * 0.1, 0.02, -0.205], null, black));
  chest.push(RB(0.07, 0.1, 0.05, 0.01, [0.14, 0.22, 0.2], null, black));
  if (o.heavy) {
    chest.push(RB(0.42, 0.42, 0.1, 0.03, [0, 0.12, -0.18], null, '#1C1E20'), RB(0.42, 0.42, 0.1, 0.03, [0, 0.12, 0.18], null, '#1C1E20'));
    chest.push(RB(0.26, 0.08, 0.14, 0.03, [0, 0.33, -0.1], null, '#1C1E20'));     // neck guard
  }
  wear(c, 'chest', chest);
  // the orange armband with the kestrel patch on the left upper arm
  wear(c, 'upperArmL', [CYL(0.068, 0.065, 0.06, [0, -0.11, 0], null, M.armband, 14), RB(0.004, 0.035, 0.035, 0.006, [-0.068, -0.11, 0], null, '#1A1A1A')]);
  if (o.heavy) for (const s of ['L', 'R']) {
    wear(c, 'shoulder' + s, [SPH(0.11, [s === 'L' ? -0.12 : 0.12, 0.02, 0], [1, 0.7, 1.1], '#1C1E20')]);
    wear(c, 'thigh' + s, [RB(0.18, 0.26, 0.06, 0.02, [0, -0.17, -0.09], null, '#1C1E20')]);
  }
  if (o.poncho) {
    // a rain poncho: a cone of wet olive cloth from the shoulders to mid-thigh, a hood up over the helmet
    const pm = new THREE.MeshStandardMaterial({ color: '#2E3329', roughness: 0.32, metalness: 0.05, side: THREE.DoubleSide });
    const g = new THREE.CylinderGeometry(0.2, 0.56, 0.9, 20, 4, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < 0) p.setX(i, p.getX(i) * (1 + Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 5) * 0.04)); }
    g.computeVertexNormals(); g.translate(0, -0.18, 0);
    const poncho = new THREE.Mesh(g, pm); poncho.castShadow = true;
    c.joints.chest.add(poncho);
    const hood = new THREE.Mesh(xform(new THREE.SphereGeometry(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), { pos: [0, 0.13, 0.03], scale: [1, 1, 1.15] }), pm);
    c.joints.head.add(hood);
    (c.wear || (c.wear = [])).push(poncho, hood);
    const base = c.dispose; c.dispose = () => { pm.dispose(); base(); };
    // the flashlight on the left shoulder strap
    wear(c, 'chest', [CYL(0.018, 0.022, 0.12, [-0.12, 0.24, -0.2], [Math.PI / 2, 0, 0], '#1A1A1A', 10)], gearMat(), 'flashlight');
  }
}
/** merc: the hijacker rig in dark grey and black kit, helmet, plate carrier, balaclava, orange armband. */
EXTRA_KINDS.merc = {
  base: 'hijacker',
  opts() { return { top: HW_MATERIALS.merc.colour }; },
  dress(c, o) { mercKit(c, o); c.weaponLight = true; chainDispose(c); }
};
/** heavy: a merc at 1.12x with heavy armour plates and a full helmet with a visor. */
EXTRA_KINDS.heavy = {
  base: 'hijacker',
  opts() { return { top: '#1C1E20', scale: HW.hostiles.heavy.scale, heavy: true, visor: true }; },
  dress(c, o) { mercKit(c, o); c.weaponLight = true; chainDispose(c); }
};
/** sentry: a merc in a rain poncho with a flashlight. */
EXTRA_KINDS.sentry = {
  base: 'hijacker',
  opts() { return { top: HW_MATERIALS.merc.colour, poncho: true }; },
  dress(c, o) { mercKit(c, o); c.weaponLight = true; chainDispose(c); }
};

// ---------------------------------------------------------------- aircrew and Hawk
function flightHelmet(c, visorDown = true) {
  const parts = [SPH(0.145, [0, 0.13, 0.01], [1, 0.95, 1.08], '#3A3F3A'),
    RB(0.05, 0.03, 0.06, 0.01, [0, 0.235, -0.07], null, '#2A2C2E'),
    RB(0.012, 0.012, 0.11, 0.004, [-0.09, 0.04, -0.09], [0, 0.6, 0], '#1B1D1F')];
  if (visorDown) parts.push(tint(xform(new THREE.SphereGeometry(0.155, 16, 10, -Math.PI * 0.4, Math.PI * 0.8, Math.PI * 0.3, Math.PI * 0.26), { pos: [0, 0.12, 0.0] }), '#121A20'));
  wear(c, 'head', parts);
}
/** pilot: a helicopter pilot in a flight suit, helmet and dark visor. */
EXTRA_KINDS.pilot = {
  base: 'operator',
  opts() { return { stripe: '#3A3F3A', camo: 'night' }; },
  dress(c) { flightHelmet(c, true); if (c.nvg) c.nvg.visible = false; chainDispose(c); }
};
/** crewChief: helmet with the visor up, a gunner's belt and a tether strap clipped to the cabin. */
EXTRA_KINDS.crewChief = {
  base: 'operator',
  opts() { return { stripe: '#E2C230', camo: 'night' }; },
  dress(c) {
    flightHelmet(c, false);
    if (c.nvg) c.nvg.visible = false;
    wear(c, 'pelvis', [RB(0.4, 0.06, 0.28, 0.02, [0, 0.07, 0], null, '#2A2C2E'), RB(0.04, 0.3, 0.03, 0.01, [0.16, -0.1, 0.12], [0.3, 0, 0], '#C8A020')]);
    chainDispose(c);
  }
};
/** hawk: the squad's sniper: a boonie hat over a headset, a drag bag on the back. */
EXTRA_KINDS.hawk = {
  base: 'operator',
  opts() { return { stripe: '#19D3C5', camo: 'night' }; },
  dress(c) {
    wear(c, 'head', [CYL(0.12, 0.13, 0.08, [0, 0.2, 0], null, '#3E4433', 16), CYL(0.2, 0.2, 0.012, [0, 0.165, 0], null, '#3E4433', 18)]);
    wear(c, 'chest', [RB(0.14, 0.6, 0.1, 0.03, [0.06, 0.05, 0.24], [0, 0, 0.2], '#4A5038')]);
    if (c.nvg) c.nvg.visible = false;
    chainDispose(c);
  }
};

// ---------------------------------------------------------------- the extraction: paramedics and police
/** paramedic: a dark green jacket and trousers with reflective bands on the arms and legs, a kit bag. */
EXTRA_KINDS.paramedic = {
  base: 'civilian',
  opts(o, rng) {
    const look = makeLook(rng, { fem: o.fem ?? (rng() < 0.45 ? 1 : 0), skin: o.skin });
    lookFor(look, { top: '#1F4A2E', outer: '#1F4A2E', outerOn: 1, bottom: '#1A3324', shoe: '#0E0E0F', sleeve: 0.97, leg: 1, neck: 0.03, collar: 1, pattern: 0, belt: 0, socks: 0, tights: 0, dress: false });
    look.acc = look.acc.filter((a) => a !== ACC.HEADPHONES);
    if (look.hair === 'afro') look.hair = 'short';
    return { look };
  },
  dress(c) {
    for (const s of ['L', 'R']) {
      wear(c, 'upperArm' + s, [CYL(0.066, 0.064, 0.035, [0, -0.17, 0], null, '#D8E040', 12)]);
      wear(c, 'shin' + s, [CYL(0.07, 0.066, 0.04, [0, -0.12, 0], null, '#D8E040', 12)]);
    }
    wear(c, 'chest', [RB(0.3, 0.06, 0.012, 0.004, [0, 0.12, 0.165], null, '#D8E040'), RB(0.26, 0.24, 0.14, 0.03, [0.05, -0.02, 0.24], [0, 0, -0.1], '#B02020')]);
    chainDispose(c);
  }
};
/** police: a black uniform under a hi-vis yellow vest, a peaked cap. */
EXTRA_KINDS.police = {
  base: 'civilian',
  opts(o, rng) {
    const look = makeLook(rng, { fem: o.fem ?? (rng() < 0.35 ? 1 : 0), skin: o.skin });
    lookFor(look, { top: '#121418', outer: '#121418', outerOn: 1, bottom: '#121418', shoe: '#0A0A0B', sleeve: 0.97, leg: 1, neck: 0.03, collar: 1, pattern: 0, belt: 1, socks: 0, tights: 0, dress: false });
    look.acc = look.acc.filter((a) => a !== ACC.HEADPHONES);
    look.hair = 'short';
    return { look };
  },
  dress(c) {
    wear(c, 'chest', [CYL(0.2, 0.215, 0.36, [0, 0.08, 0], null, '#D6E02A', 16), RB(0.3, 0.05, 0.012, 0.004, [0, 0.0, 0.215], null, '#C8CCD0')]);
    wear(c, 'head', [CYL(0.125, 0.12, 0.07, [0, 0.22, 0], null, '#121418', 16), RB(0.2, 0.012, 0.1, 0.004, [0, 0.19, -0.12], null, '#0A0A0B'), CYL(0.127, 0.127, 0.025, [0, 0.215, 0], null, '#E0E0E0', 16)]);
    chainDispose(c);
  }
};

/** Kinds this module adds (EXTRA_KINDS keeps them while the mission is loaded). */
const KINDS = ['guestMale', 'guestFemale', 'staff', 'marsh', 'rook', 'merc', 'heavy', 'sentry', 'pilot', 'crewChief', 'hawk', 'paramedic', 'police'];
const SAVED = Object.fromEntries(KINDS.map((k) => [k, EXTRA_KINDS[k]]));
for (const k of KINDS) delete EXTRA_KINDS[k];
export function installPeople() { Object.assign(EXTRA_KINDS, SAVED); }
export function uninstallPeople() {
  for (const k of KINDS) delete EXTRA_KINDS[k];
  if (GEAR) { GEAR.dispose(); GEAR = null; }
  for (const m of GOWN_MATS.values()) m.dispose();
  GOWN_MATS = new Map();
}
/** Mark a character so the mission's resource sweep leaves it to its own dispose(). */
export function owned(c) { c.root.userData.noSweep = true; return c; }
