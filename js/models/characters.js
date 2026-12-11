// Every human: a hierarchical joint rig (Object3D pivots with attached meshes, no SkinnedMesh).
// Bind pose: standing, facing -Z, arms hanging, all joint rotations 0. Hip height 0.92 m (scaled per character).
import * as THREE from 'three';
import { CONFIG, UNLOCKS } from '../config.js';
import { roundedBox, taperedCapsule, merge, tint, xform } from './geom.js';
import { makeCamo, makeGlow, makeLabel } from '../textures.js';
import { mulberry32 } from '../utils.js';
import { attachSoldier, hasLook } from './soldier.js';
import { CabinLight } from './cabinlight.js';
import { headGeometry, hairGeometry, torsoGeometry, armGeometry, handGeometry, legGeometry, tintMul } from './people.js';

export const JOINTS = ['pelvis', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'upperArmL', 'foreArmL', 'handL',
  'shoulderR', 'upperArmR', 'foreArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
export const JOINT_INDEX = Object.fromEntries(JOINTS.map((n, i) => [n, i]));
const PARENT = { pelvis: null, spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', shoulderL: 'chest', upperArmL: 'shoulderL',
  foreArmL: 'upperArmL', handL: 'foreArmL', shoulderR: 'chest', upperArmR: 'shoulderR', foreArmR: 'upperArmR', handR: 'foreArmR',
  thighL: 'pelvis', shinL: 'thighL', footL: 'shinL', thighR: 'pelvis', shinR: 'thighR', footR: 'shinR' };
export const BIND = { // local offsets from the parent joint (metres, 1.80 m operator)
  pelvis: [0, 0.92, 0], spine: [0, 0.10, 0], chest: [0, 0.20, 0], neck: [0, 0.26, 0], head: [0, 0.08, 0],
  shoulderL: [-0.08, 0.22, 0], upperArmL: [-0.13, 0, 0], foreArmL: [0, -0.30, 0], handL: [0, -0.27, 0],
  shoulderR: [0.08, 0.22, 0], upperArmR: [0.13, 0, 0], foreArmR: [0, -0.30, 0], handR: [0, -0.27, 0],
  thighL: [-0.10, 0, 0], shinL: [0, -0.45, 0], footL: [0, -0.43, 0],
  thighR: [0.10, 0, 0], shinR: [0, -0.45, 0], footR: [0, -0.43, 0]
};
export const LIMB_LEN = { upperArm: 0.30, foreArm: 0.27, thigh: 0.45, shin: 0.43 };

export const SKIN = ['#F1D3C1', '#E8BFA3', '#D9A57E', '#C68C63', '#A96F4B', '#8A5536', '#6A3F27', '#4B2C1C'];

// Hit parts per segment (hitboxes are these capsules scaled x1.1)
const HITBOX = {
  head: { a: [0, 0.03, -0.01], b: [0, 0.17, 0], r: 0.115, part: 'head' },
  neck: { a: [0, 0, 0], b: [0, 0.08, 0], r: 0.065, part: 'neck' },
  chest: { a: [0, 0.02, 0], b: [0, 0.24, 0], r: 0.17, part: 'chest' },
  spine: { a: [0, -0.02, 0], b: [0, 0.18, 0], r: 0.15, part: 'belly' },
  pelvis: { a: [-0.07, 0, 0], b: [0.07, 0, 0], r: 0.13, part: 'belly' },
  upperArmL: { a: [0, 0, 0], b: [0, -0.30, 0], r: 0.055, part: 'upperArmL' }, upperArmR: { a: [0, 0, 0], b: [0, -0.30, 0], r: 0.055, part: 'upperArmR' },
  foreArmL: { a: [0, 0, 0], b: [0, -0.27, 0], r: 0.047, part: 'foreArmL' }, foreArmR: { a: [0, 0, 0], b: [0, -0.27, 0], r: 0.047, part: 'foreArmR' },
  thighL: { a: [0, 0, 0], b: [0, -0.45, 0], r: 0.085, part: 'thighL' }, thighR: { a: [0, 0, 0], b: [0, -0.45, 0], r: 0.085, part: 'thighR' },
  shinL: { a: [0, 0, 0], b: [0, -0.43, 0], r: 0.06, part: 'shinL' }, shinR: { a: [0, 0, 0], b: [0, -0.43, 0], r: 0.06, part: 'shinR' }
};

// ---------------- Shared materials
let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05, envMapIntensity: 0.35 }),
    camo: {},
    nvgLens: new THREE.MeshStandardMaterial({ color: '#0A140A', roughness: 0.2, metalness: 0.3, emissive: new THREE.Color('#7CFF7A'), emissiveIntensity: 0 }),
    irStrobe: new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 2, 2.2) }),
    glow: makeGlow(32)
  };
  CabinLight.patch(MATS.plain);
  return MATS;
}
// Camo material: the camo texture with a white block in the top-right corner. Non-camo parts sample that block,
// so one draw call per segment carries both camo cloth and plain vertex-coloured gear.
function camoMat(id) {
  const M = mats();
  if (M.camo[id]) return M.camo[id];
  const def = UNLOCKS.camo.find((c) => c.id === id) || UNLOCKS.camo[0];
  const t = makeCamo(def.colours, 256, id.length * 7 + 3);
  const c = t.image;
  const g = c.getContext('2d');
  g.fillStyle = '#FFFFFF'; g.fillRect(c.width * 0.94, 0, c.width * 0.06, c.height * 0.06);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.repeat.set(1, 1);
  t.needsUpdate = true;
  M.camo[id] = CabinLight.patch(new THREE.MeshStandardMaterial({ map: t, vertexColors: true, roughness: 0.85, metalness: 0.02 }));
  return M.camo[id];
}

// Part helper: colour + uv mode. camo parts get planar UVs inside [0.02, 0.9]; others point at the white block.
function P(geo, colour, camo = false) {
  tint(geo, camo ? '#FFFFFF' : colour);
  const n = geo.attributes.position.count;
  const uv = new Float32Array(n * 2);
  const p = geo.attributes.position;
  for (let i = 0; i < n; i++) {
    if (camo) {
      uv[i * 2] = 0.46 + (p.getX(i) + p.getZ(i) * 0.6) * 0.85;
      uv[i * 2 + 1] = 0.46 + p.getY(i) * 0.85;
      uv[i * 2] = Math.min(0.9, Math.max(0.02, uv[i * 2]));
      uv[i * 2 + 1] = Math.min(0.9, Math.max(0.02, uv[i * 2 + 1]));
    } else { uv[i * 2] = 0.97; uv[i * 2 + 1] = 0.97; }
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return geo;
}
const RB = (w, h, d, r, pos, rot) => xform(roundedBox(w, h, d, r, 1), { pos, rot });
const CAP = (L, r0, r1, pos, rot, radial = 10) => xform(taperedCapsule(L, r0, r1, radial, 3), { pos, rot });
const CYL = (rt, rb, h, pos, rot, seg = 10) => xform(new THREE.CylinderGeometry(rt, rb, h, seg), { pos, rot });
const SPH = (r, pos, scale, ws = 12, hs = 9) => xform(new THREE.SphereGeometry(r, ws, hs), { pos, scale });

// ---------------- Appearance specs
function makeSpec(kind, opts, rng) {
  const s = { kind, skin: opts.skin || SKIN[Math.floor(rng() * SKIN.length)], scale: 1, camo: false, hair: 'short', hairColour: '#2A2018' };
  switch (kind) {
    case 'operator':
      s.camo = true; s.camoId = opts.camo || 'night'; s.stripe = opts.stripe || '#FFB547';
      s.helmet = true; s.nvg = true; s.carrier = true; s.grapple = true; s.mask = true; s.gloves = true; s.oxygen = !!opts.oxygen;
      break;
    case 'mercer':
      s.camo = true; s.camoId = 'night'; s.skin = '#D9A57E'; s.carrier = true; s.hair = 'short'; s.hairColour = '#8E8E8A';
      s.mercer = true; s.gloves = false; s.scale = 1.85 / 1.80;
      break;
    case 'hijacker': {
      const tops = ['#1E1E22', '#3B2E2A', '#2A3442', '#4A4A48', '#26302A', '#3A2626'];
      const bottoms = ['#2B2B2B', '#3A3328', '#2E3440', '#1F2A1F', '#3D3A35'];
      const masks = ['#111111', '#3A4030', '#555555', '#4A1E22', '#1D2438', '#2A2A2A'];
      s.top = opts.top || tops[Math.floor(rng() * tops.length)];
      s.bottom = bottoms[Math.floor(rng() * bottoms.length)];
      s.maskColour = masks[Math.floor(rng() * masks.length)];
      s.vest = rng() < 0.5; s.hood = rng() < 0.4; s.gloves = rng() < 0.6;
      s.scale = 0.92 + rng() * 0.16;
      break;
    }
    case 'voss':
      s.top = '#151518'; s.bottom = '#1D1D20'; s.coat = true; s.armband = '#B01818'; s.headset = true; s.hair = 'short'; s.hairColour = '#1A1410';
      s.skin = '#E8BFA3'; s.scale = 1.03; s.beard = true; s.gloves = true;
      break;
    case 'pilot':
      s.top = '#F2F2F0'; s.bottom = '#1B2233'; s.tie = '#111A2E'; s.epaulettes = true; s.hair = rng() < 0.5 ? 'short' : 'bald'; s.hairColour = '#5A4A3A';
      break;
    case 'attendant':
      s.top = '#1B2A4A'; s.bottom = '#1B2A4A'; s.scarf = rng() < 0.5 ? '#12A3A8' : '#B8323A'; s.hair = rng() < 0.6 ? 'bun' : 'short';
      s.hairColour = ['#2A1E16', '#5A3A22', '#1A1410', '#8A6A3A'][Math.floor(rng() * 4)];
      break;
    case 'civilian':
    default: {
      const tops = ['#7A2E2E', '#2E5A7A', '#D9D4C8', '#3A3A3A', '#6A7A3A', '#8A6A9A', '#C8A060', '#3A5A5A'];
      s.top = tops[Math.floor(rng() * tops.length)]; s.bottom = ['#2A3346', '#3A3A3A', '#5A4A3A', '#1F1F1F'][Math.floor(rng() * 4)];
      s.hair = ['short', 'long', 'bun', 'bald', 'cap'][Math.floor(rng() * 5)];
      s.hairColour = ['#2A1E16', '#5A3A22', '#1A1410', '#8A6A3A', '#B8B0A0', '#C8A060'][Math.floor(rng() * 6)];
      s.scale = 0.9 + rng() * 0.15;
      // a passenger promoted from the instanced crowd keeps their look
      if (opts.top) s.top = opts.top;
      if (opts.bottom) s.bottom = opts.bottom;
      if (opts.hair) s.hair = opts.hair;
      if (opts.hairColour) s.hairColour = opts.hairColour;
      if (s.hair === 'cap') s.capColour = opts.hairColour || '#2A3A6A';
    }
  }
  if (opts.scale) s.scale = opts.scale;
  return s;
}

function hairParts(style, colour, out) {
  switch (style) {
    case 'short': out.push(P(SPH(0.118, [0, 0.13, 0.01], [1, 0.72, 1.06], 12, 8), colour)); break;
    case 'long': out.push(P(SPH(0.12, [0, 0.12, 0.015], [1.05, 0.8, 1.1], 12, 8), colour)); out.push(P(RB(0.22, 0.24, 0.08, 0.03, [0, 0.0, 0.09]), colour)); break;
    case 'bun': out.push(P(SPH(0.118, [0, 0.13, 0.012], [1, 0.75, 1.06], 12, 8), colour)); out.push(P(SPH(0.05, [0, 0.16, 0.12]), colour)); break;
    case 'cap': out.push(P(SPH(0.122, [0, 0.14, 0.0], [1, 0.62, 1.06], 12, 6), '#2A3A6A')); out.push(P(RB(0.16, 0.012, 0.09, 0.005, [0, 0.13, -0.15]), '#2A3A6A')); break;
    default: break; // bald
  }
}

// ---------------- Build
export function buildCharacter(kind = 'operator', opts = {}) {
  const rng = mulberry32(opts.seed !== undefined ? opts.seed : Math.floor(Math.random() * 1e9));
  const spec = makeSpec(kind, opts, rng);
  const M = mats();
  const material = spec.camo ? camoMat(spec.camoId) : M.plain;
  const root = new THREE.Group();
  root.name = kind;
  const joints = {};
  for (const name of JOINTS) {
    const j = new THREE.Object3D();
    j.name = name;
    const b = BIND[name];
    j.position.set(b[0], b[1], b[2]);
    joints[name] = j;
    (PARENT[name] ? joints[PARENT[name]] : root).add(j);
  }
  const scaleRoot = new THREE.Group();
  root.add(scaleRoot);
  scaleRoot.add(joints.pelvis);
  scaleRoot.scale.setScalar(spec.scale);

  const cloth = spec.camo ? '#FFFFFF' : (spec.top || '#444');
  const legs = spec.camo ? '#FFFFFF' : (spec.bottom || '#333');
  const camo = !!spec.camo;
  const gearDark = '#1F1F1F', carrier = '#3E4A34', helmetC = '#2E3328';
  const seg = {};
  for (const n of JOINTS) seg[n] = [];

  // pelvis
  seg.pelvis.push(P(RB(0.36, 0.20, 0.24, 0.06, [0, -0.01, 0]), legs, camo));
  seg.pelvis.push(P(RB(0.38, 0.05, 0.26, 0.02, [0, 0.07, 0]), camo ? '#26261F' : '#151515'));
  if (spec.coat) seg.pelvis.push(P(CYL(0.21, 0.27, 0.62, [0, -0.3, 0.01], null, 14), '#1A1A1E'));
  if (camo) seg.pelvis.push(P(RB(0.07, 0.17, 0.11, 0.015, [0.21, -0.07, -0.01]), gearDark));
  // spine
  seg.spine.push(P(CAP(0.22, 0.13, 0.135, [0, 0.21, 0]), cloth, camo));
  if (spec.coat) seg.spine.push(P(CAP(0.24, 0.145, 0.15, [0, 0.22, 0]), '#1A1A1E'));
  // chest
  seg.chest.push(P(RB(0.40, 0.30, 0.24, 0.08, [0, 0.13, 0]), cloth, camo));
  if (spec.coat) { seg.chest.push(P(RB(0.43, 0.32, 0.27, 0.09, [0, 0.13, 0]), '#1A1A1E')); seg.chest.push(P(RB(0.2, 0.06, 0.02, 0.01, [0, 0.27, -0.14]), '#0E0E10')); }
  if (spec.carrier) {
    seg.chest.push(P(RB(0.34, 0.36, 0.08, 0.02, [0, 0.12, -0.14]), carrier));
    seg.chest.push(P(RB(0.34, 0.36, 0.08, 0.02, [0, 0.12, 0.14]), carrier));
    for (let i = 0; i < 3; i++) seg.chest.push(P(RB(0.07, 0.12, 0.04, 0.01, [-0.1 + i * 0.1, 0.02, -0.2]), '#36412D'));
    if (!spec.mercer) seg.chest.push(P(CYL(0.006, 0.006, 0.36, [0.12, 0.42, 0.16], null, 5), '#111'));
    seg.chest.push(P(RB(0.08, 0.09, 0.05, 0.01, [0.12, 0.2, 0.2]), '#2A2A2A'));
  }
  if (spec.grapple) {
    // GH-3 launcher on the chest (left), reel and winch on the back plate
    seg.chest.push(P(RB(0.09, 0.09, 0.16, 0.02, [-0.09, 0.2, -0.22]), '#2A2C2F'));
    seg.chest.push(P(CYL(0.022, 0.022, 0.12, [-0.09, 0.2, -0.32], [Math.PI / 2, 0, 0], 8), '#1E1F21'));
    seg.chest.push(P(CYL(0.025, 0.025, 0.01, [-0.04, 0.24, -0.27], [Math.PI / 2, 0, 0], 8), '#D8D8D0'));
    seg.chest.push(P(RB(0.34, 0.52, 0.16, 0.05, [0, 0.02, 0.25]), '#4B5235'));   // parachute container
    seg.chest.push(P(CYL(0.07, 0.07, 0.05, [0, 0.0, 0.355], [Math.PI / 2, 0, 0], 14), '#2A2C2F'));
    seg.chest.push(P(RB(0.06, 0.1, 0.06, 0.01, [0.1, 0.0, 0.34]), '#1E1F21'));
  }
  if (spec.vest) { seg.chest.push(P(RB(0.38, 0.28, 0.06, 0.02, [0, 0.1, -0.13]), '#2C2C2C')); seg.chest.push(P(RB(0.38, 0.28, 0.06, 0.02, [0, 0.1, 0.13]), '#2C2C2C')); }
  if (spec.hood) seg.chest.push(P(SPH(0.15, [0, 0.31, 0.07], [1, 0.5, 0.8], 10, 6), spec.top));
  if (spec.tie) { seg.chest.push(P(RB(0.05, 0.24, 0.01, 0.005, [0, 0.12, -0.125]), spec.tie)); }
  if (spec.epaulettes) for (const s of [-1, 1]) seg.chest.push(P(RB(0.1, 0.012, 0.05, 0.003, [s * 0.16, 0.285, 0]), '#D4A64A'));
  if (spec.scarf) seg.chest.push(P(RB(0.12, 0.06, 0.05, 0.02, [0, 0.27, -0.11]), spec.scarf));
  if (spec.mercer) {
    // helmet clipped to the rig for the briefing, unit patch on the right shoulder
    seg.chest.push(P(SPH(0.135, [0.2, -0.02, 0.06], [1, 0.75, 1.05], 12, 8), helmetC));
    seg.chest.push(P(RB(0.06, 0.06, 0.005, 0.005, [0.215, 0.2, -0.02], [0, Math.PI / 2, 0]), '#C8A040'));
  }
  // neck
  seg.neck.push(P(CAP(0.08, 0.06, 0.06, [0, 0.08, 0]), spec.mask || (kind === 'hijacker') ? (spec.maskColour || gearDark) : spec.skin));
  // head: the sculpted face and hair for the bare-headed people who wear no soldier skin (passengers, pilot,
  // attendants), the blocky helmeted and masked head under the operators' and hijackers' skins (gore pieces)
  const head = seg.head;
  const sculpted = !spec.helmet && !spec.mask && kind !== 'hijacker' && !spec.mercer && !spec.headset;
  const faceCol = kind === 'hijacker' ? spec.maskColour : spec.skin;
  const jawParts = [];
  let hasJaw = false;
  if (sculpted) {
    const C = [0, 0.112, -0.004];
    const SP = (g, colour) => { tintMul(g, colour); const n = g.attributes.position.count; g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2).fill(0.97), 2)); return g; };
    head.push(SP(headGeometry({ neck: false, C }), spec.skin));
    const hs = { short: 'short', long: 'long', bun: 'bun', cap: 'cap', curls: 'curls' }[spec.hair];
    if (hs) head.push(SP(hairGeometry(hs, C), spec.hair === 'cap' ? (spec.capColour || '#2A3A6A') : spec.hairColour));
  } else {
  head.push(P(SPH(1, [0, 0.11, 0], [0.11, 0.13, 0.12], 14, 10), faceCol));
  // lower face on a jaw pivot for lip-sync (masked operators keep it fixed in the head)
  const jawCol = kind === 'hijacker' ? spec.maskColour : (spec.mercer || spec.beard ? '#6A5040' : spec.skin);
  hasJaw = !spec.mask;
  if (hasJaw) {
    jawParts.push(P(RB(0.13, 0.06, 0.1, 0.03, [0, 0.02 - 0.07, -0.035 + 0.01]), jawCol));
    head.push(P(RB(0.05, 0.008, 0.01, 0.003, [0, 0.062, -0.104]), '#3A1A18')); // mouth line; the chin drops below it as he talks
  } else head.push(P(RB(0.13, 0.06, 0.1, 0.03, [0, 0.02, -0.035]), jawCol));
  head.push(P(SPH(0.02, [0, 0.1, -0.12], [1, 1.2, 1], 6, 4), kind === 'hijacker' ? spec.maskColour : spec.skin)); // nose
  if (kind === 'hijacker') head.push(P(RB(0.15, 0.035, 0.03, 0.01, [0, 0.135, -0.107]), spec.skin)); // eye slit
  head.push(P(RB(0.03, 0.012, 0.01, 0.004, [-0.04, 0.14, -0.118]), '#111')); head.push(P(RB(0.03, 0.012, 0.01, 0.004, [0.04, 0.14, -0.118]), '#111'));
  if (spec.mercer) head.push(P(RB(0.008, 0.03, 0.006, 0.002, [0.04, 0.165, -0.118]), '#E8C8B0')); // scar through the eyebrow
  if (!spec.helmet && kind !== 'hijacker') hairParts(spec.hair, spec.hairColour, head);
  }
  if (spec.helmet) {
    head.push(P(SPH(0.135, [0, 0.135, 0.005], [1, 0.9, 1.08], 14, 9), helmetC));
    head.push(P(RB(0.025, 0.03, 0.18, 0.008, [-0.13, 0.12, 0.0]), '#1E1F21'));
    head.push(P(RB(0.025, 0.03, 0.18, 0.008, [0.13, 0.12, 0.0]), '#1E1F21'));
    head.push(P(CYL(0.137, 0.137, 0.02, [0, 0.18, 0.005], null, 16), spec.stripe)); // helmet stripe
    for (const s of [-1, 1]) head.push(P(CYL(0.045, 0.045, 0.035, [s * 0.125, 0.09, 0.01], [0, 0, Math.PI / 2], 10), '#1B1D1F')); // ear cups
    head.push(P(RB(0.06, 0.04, 0.03, 0.01, [0, 0.215, -0.11]), '#1B1D1F')); // NVG mount
    if (spec.mask) head.push(P(RB(0.15, 0.07, 0.04, 0.02, [0, 0.03, -0.1]), '#202020'));
  }
  if (spec.headset || spec.mercer) {
    head.push(P(CYL(0.04, 0.04, 0.03, [-0.12, 0.1, 0.0], [0, 0, Math.PI / 2], 10), '#1B1D1F'));
    head.push(P(CYL(0.04, 0.04, 0.03, [0.12, 0.1, 0.0], [0, 0, Math.PI / 2], 10), '#1B1D1F'));
    head.push(P(xform(new THREE.TorusGeometry(0.125, 0.008, 4, 12, Math.PI), { pos: [0, 0.11, 0] }), '#1B1D1F'));
    head.push(P(RB(0.01, 0.01, 0.1, 0.003, [-0.1, 0.05, -0.07], [0, 0.6, 0]), '#1B1D1F')); // boom mic
  }
  // arms
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? -1 : 1;
    seg['shoulder' + s].push(P(SPH(0.075, [sx * 0.1, 0, 0], [1, 0.9, 1], 10, 6), cloth, camo));
    if (spec.coat) seg['shoulder' + s].push(P(SPH(0.085, [sx * 0.1, 0, 0], [1, 0.9, 1], 10, 6), '#1A1A1E'));
    const sleeve = spec.coat ? '#1A1A1E' : cloth;
    seg['upperArm' + s].push(P(CAP(0.30, 0.055, 0.045, [0, 0, 0]), sleeve, camo && !spec.coat));
    if (spec.stripe && kind === 'operator') seg['upperArm' + s].push(P(CYL(0.058, 0.056, 0.04, [0, -0.1, 0], null, 10), spec.stripe));
    if (spec.armband && s === 'L') seg['upperArm' + s].push(P(CYL(0.058, 0.056, 0.05, [0, -0.12, 0], null, 10), spec.armband));
    const rolled = spec.mercer;
    seg['foreArm' + s].push(P(CAP(0.27, 0.045, 0.035, [0, 0, 0]), rolled ? spec.skin : (spec.coat ? '#1A1A1E' : cloth), camo && !rolled && !spec.coat));
    if (rolled) seg['foreArm' + s].push(P(CYL(0.052, 0.05, 0.05, [0, -0.02, 0], null, 10), '#FFFFFF', true));
    if (spec.mercer && s === 'L') seg['foreArm' + s].push(P(RB(0.05, 0.02, 0.045, 0.006, [0, -0.24, -0.035]), '#1A1A1A'));
    const handCol = spec.gloves ? gearDark : spec.skin;
    seg['hand' + s].push(P(RB(0.04, 0.11, 0.09, 0.012, [0, -0.05, 0]), handCol));
    seg['hand' + s].push(P(RB(0.035, 0.07, 0.08, 0.01, [sx * 0.004, -0.13, 0]), handCol));
    seg['hand' + s].push(P(RB(0.025, 0.06, 0.025, 0.008, [-sx * 0.02, -0.06, -0.05], [0.4, 0, -sx * 0.3]), handCol)); // thumb
  }
  // legs
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? -1 : 1;
    seg['thigh' + s].push(P(CAP(0.45, 0.085, 0.06, [0, 0, 0]), legs, camo));
    if (camo) seg['thigh' + s].push(P(RB(0.05, 0.12, 0.08, 0.01, [sx * 0.08, -0.2, -0.02]), '#36412D'));
    seg['shin' + s].push(P(CAP(0.43, 0.06, 0.045, [0, 0, 0]), spec.coat ? '#1D1D20' : legs, camo));
    if (camo) seg['shin' + s].push(P(RB(0.1, 0.12, 0.06, 0.02, [0, -0.04, -0.04]), '#202020')); // knee pad
    const boot = kind === 'civilian' ? '#2A2A2A' : (kind === 'attendant' ? '#111111' : gearDark);
    seg['foot' + s].push(P(RB(0.11, 0.10, 0.29, 0.03, [0, 0.0, -0.07]), boot));
    seg['shin' + s].push(P(CAP(0.12, 0.055, 0.055, [0, -0.32, 0]), boot));
  }

  // meshes
  const segments = {};
  for (const n of JOINTS) {
    if (!seg[n].length) continue;
    const m = new THREE.Mesh(merge(seg[n]), material);
    m.name = n + 'Mesh';
    m.castShadow = true;
    m.receiveShadow = false;
    joints[n].add(m);
    segments[n] = m;
  }

  // jaw pivot near the ears
  let jaw = null, jawMesh = null;
  if (jawParts.length) {
    jaw = new THREE.Object3D();
    jaw.position.set(0, 0.07, -0.01);
    jawMesh = new THREE.Mesh(merge(jawParts), material);
    jawMesh.castShadow = true;
    jaw.add(jawMesh);
    joints.head.add(jaw);
  }

  // the skinned soldier (operators, Mercer, hijackers, Voss) wears its own body; the segment meshes are kept hidden
  // as the pieces gore throws, and a little gear stays on the joints (the grapple launcher, role stripes, armband)
  for (const n in segments) segments[n].userData.seg = true;
  let skin = null;
  if (hasLook(kind) && !opts.plain) {
    const cm = spec.camoId && UNLOCKS.camo.find((c) => c.id === spec.camoId);
    skin = attachSoldier(kind, joints, scaleRoot, JOINTS, { camo: kind === 'operator' && cm ? { id: cm.id, colours: cm.colours } : null });
    if (skin) {
      for (const n in segments) segments[n].visible = false;
      if (jawMesh) jawMesh.visible = false;
      addGear(spec, joints, M.plain);
    }
  }

  // NVG (flips up/down), lenses glow green when down; helmet IR strobe visible only through NVGs
  let nvg = null, irStrobe = null, oxygen = null;
  if (spec.nvg) {
    nvg = new THREE.Object3D();
    nvg.position.set(0, 0.215, -0.125);
    const housing = new THREE.Mesh(merge([P(RB(0.14, 0.035, 0.05, 0.012, [0, -0.03, -0.03]), '#1B1D1F')]), material);
    nvg.add(housing);
    const tubes = [];
    for (let i = 0; i < 4; i++) tubes.push(xform(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 10), { pos: [-0.054 + i * 0.036, -0.03, -0.075], rot: [Math.PI / 2, 0, 0] }));
    const lens = new THREE.Mesh(merge(tubes), M.nvgLens);
    nvg.add(lens);
    joints.head.add(nvg);
    irStrobe = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.015, 0.025), M.irStrobe);
    irStrobe.position.set(0, 0.25, 0.07);
    irStrobe.visible = false;
    irStrobe.userData.ir = true;
    joints.head.add(irStrobe);
  }
  if (spec.grapple) {
    oxygen = new THREE.Group();
    const om = new THREE.Mesh(merge([P(RB(0.08, 0.07, 0.06, 0.02, [0, 0.04, -0.12]), '#3A3A3A'), P(CYL(0.012, 0.012, 0.3, [0.08, -0.05, -0.05], [0.6, 0, 0.9], 6), '#2A2A2A')]), material);
    oxygen.add(om);
    oxygen.visible = !!spec.oxygen;
    joints.head.add(oxygen);
  }

  // the goggles and the strobe sit on the soldier's helmet, a little lower and further forward than on the built-in one
  if (skin && nvg) { nvg.position.set(0, 0.17, -0.128); irStrobe.position.set(0, 0.228, 0.05); }
  // stowed, the goggles fold up against the front of the helmet
  const nvgStow = skin ? 1.95 : 1.6;

  // hitboxes
  const hitboxes = [];
  for (const n in HITBOX) {
    const h = HITBOX[n];
    hitboxes.push({ joint: joints[n], seg: n, part: h.part, a: new THREE.Vector3(...h.a), b: new THREE.Vector3(...h.b), r: h.r * 1.1 * spec.scale,
      wa: new THREE.Vector3(), wb: new THREE.Vector3() });
  }

  // distant LOD marker: a small capsule with a blinking strobe (for far jumpers)
  const far = new THREE.Group();
  far.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.1, 2, 6), new THREE.MeshStandardMaterial({ color: '#2B2E2A', roughness: 0.8 })));
  const strobe = new THREE.Sprite(new THREE.SpriteMaterial({ map: M.glow, color: new THREE.Color(3, 3, 3.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  strobe.scale.setScalar(2.5);
  far.add(strobe);
  far.visible = false;
  root.add(far);

  const character = {
    kind, spec, root, scaleRoot, joints, segments, hitboxes, nvg, irStrobe, oxygen, material, far, farStrobe: strobe, lod: 0, skin,
    nvgDown: false, nvgT: 0, nvgStow,
    severed: new Set(), headless: false,
    setNVG(down) { character.nvgDown = down; },
    setOxygen(on) { if (oxygen) oxygen.visible = on; },
    /** Lip-sync: 0 closed .. 1 fully open. */
    setJaw(open) {
      const k = Math.max(0, Math.min(1, open));
      if (jaw) jaw.rotation.x = -k * 0.32;
      if (skin) skin.setJaw(k);
    },
    setLOD(level) {
      if (character.lod === level) return;
      character.lod = level;
      scaleRoot.visible = level < 2;
      far.visible = level >= 2;
    },
    updateNVG(dt) {
      if (!nvg) return;
      const target = character.nvgDown ? 1 : 0;
      character.nvgT += Math.sign(target - character.nvgT) * Math.min(Math.abs(target - character.nvgT), dt / 0.6);
      nvg.rotation.x = (1 - character.nvgT) * character.nvgStow;
      lensMat(character).emissiveIntensity = character.nvgT > 0.95 ? 2.2 : 0;
    },
    updateHitboxes() {
      for (const h of hitboxes) { h.wa.copy(h.a).applyMatrix4(h.joint.matrixWorld); h.wb.copy(h.b).applyMatrix4(h.joint.matrixWorld); }
    },
    jointWorld(name, out) { return joints[name].getWorldPosition(out); },
    setColourTint(c) { material.color.set(c); },
    dispose() {
      if (skin) skin.dispose();
      root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && o.geometry) o.geometry.dispose(); });
    }
  };
  if (nvg) {
    // per-character lens material so one squad member's goggles can glow independently
    const lm = M.nvgLens.clone();
    nvg.children[1].material = lm;
    character._lens = lm;
  }
  return character;
}
function lensMat(c) { return c._lens || mats().nvgLens; }

/** Gear worn over the skinned soldier, on the rig's joints: what tells the squad and the bosses apart. */
function addGear(spec, joints, material) {
  const gear = {};
  const add = (j, part) => (gear[j] = gear[j] || []).push(part);
  if (spec.grapple) {
    add('chest', P(RB(0.09, 0.09, 0.16, 0.02, [-0.09, 0.2, -0.24]), '#2A2C2F'));
    add('chest', P(CYL(0.022, 0.022, 0.12, [-0.09, 0.2, -0.34], [Math.PI / 2, 0, 0], 8), '#1E1F21'));
    add('chest', P(CYL(0.025, 0.025, 0.01, [-0.04, 0.24, -0.29], [Math.PI / 2, 0, 0], 8), '#D8D8D0'));
    // the parachute container on the back (a HALO rig), the grapple reel on its outer face
    add('chest', P(RB(0.36, 0.56, 0.17, 0.05, [0, 0.0, 0.29]), '#4B5235'));
    add('chest', P(RB(0.32, 0.16, 0.02, 0.02, [0, 0.19, 0.38]), '#3C422A'));
    add('chest', P(RB(0.05, 0.1, 0.03, 0.01, [0.15, -0.2, 0.36]), '#B8902A'));   // the ripcord handle's housing
    add('chest', P(CYL(0.07, 0.07, 0.05, [0, -0.04, 0.4], [Math.PI / 2, 0, 0], 14), '#2A2C2F'));
    for (const s of [-1, 1]) add('chest', P(RB(0.045, 0.34, 0.025, 0.01, [s * 0.11, 0.12, -0.2]), '#3C422A'));   // harness straps
  }
  // role stripes round both upper arms (operators), the red armband (Voss), a headset for Voss
  if (spec.stripe && spec.grapple) for (const s of ['L', 'R']) add('upperArm' + s, P(CYL(0.066, 0.063, 0.035, [0, -0.1, 0], null, 12), spec.stripe));
  if (spec.armband) add('upperArmL', P(CYL(0.066, 0.063, 0.05, [0, -0.12, 0], null, 12), spec.armband));
  if (spec.headset) {
    for (const s of [-1, 1]) add('head', P(CYL(0.042, 0.042, 0.03, [s * 0.09, 0.1, 0.02], [0, 0, Math.PI / 2], 10), '#1B1D1F'));
    add('head', P(xform(new THREE.TorusGeometry(0.1, 0.008, 4, 12, Math.PI), { pos: [0, 0.1, 0.02] }), '#1B1D1F'));
    add('head', P(RB(0.01, 0.01, 0.09, 0.003, [-0.08, 0.05, -0.05], [0, 0.6, 0]), '#1B1D1F'));
  }
  for (const j in gear) {
    const m = new THREE.Mesh(merge(gear[j]), material);
    m.castShadow = true;
    m.name = j + 'Gear';
    joints[j].add(m);
  }
}

export function callsignTag(text, colour) {
  const lbl = makeLabel(text, colour, 'rgba(0,0,0,0.45)', 40);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: lbl.texture, transparent: true, depthWrite: false, depthTest: false }));
  s.scale.set(0.5 * lbl.aspect * 0.3, 0.15, 1);
  s.position.set(0, 2.15, 0);
  s.renderOrder = 20;
  return s;
}

// ---------------- Seated passengers: one InstancedMesh per body part
// Parts are modelled in the seated pose relative to the hip pivot (facing -Z); the upper body ducks by rotating about
// the hip, and the head (with its hair) turns and nods about the neck pivot on top of that.
export const NECK_PIVOT = [0, 0.545, 0.01];
export const HAIR_STYLES = ['hairShort', 'hairLong', 'hairBun', 'hairCap', 'hairCurls'];
export function buildPassengerInstances(seats, rng) {
  const n = seats.length;
  const std = (o) => CabinLight.patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, ...o }));
  const mat = { cloth: std({ roughness: 0.9, envMapIntensity: 0.25 }), skin: std({ roughness: 0.58, envMapIntensity: 0.45 }), hair: std({ roughness: 0.52, envMapIntensity: 0.5 }) };
  const geos = {
    torso: torsoGeometry(), head: headGeometry(), hands: handGeometry(), arms: armGeometry(), legs: legGeometry(),
    hairShort: hairGeometry('short'), hairLong: hairGeometry('long'), hairBun: hairGeometry('bun'), hairCap: hairGeometry('cap'), hairCurls: hairGeometry('curls')
  };
  const matOf = { torso: mat.cloth, arms: mat.cloth, legs: mat.cloth, head: mat.skin, hands: mat.skin };
  const meshes = {};
  for (const k in geos) {
    meshes[k] = new THREE.InstancedMesh(geos[k], matOf[k] || mat.hair, n);
    meshes[k].count = 0;
    meshes[k].frustumCulled = false;
    meshes[k].castShadow = false;
  }
  const people = [];
  const tops = ['#7A2E2E', '#2E5A7A', '#D9D4C8', '#3A3A3A', '#6A7A3A', '#8A6A9A', '#C8A060', '#3A5A5A', '#5A2E4A', '#2A4A3A', '#B8B4AC', '#46557A'];
  const bottoms = ['#2A3346', '#3A3A3A', '#5A4A3A', '#1F1F1F', '#4A4A5A', '#3B4F6E'];
  const hairCols = ['#2A1E16', '#5A3A22', '#1A1410', '#8A6A3A', '#B8B0A0', '#C8A060', '#3A2418'];
  const capCols = ['#2A3A6A', '#7A1E1E', '#1E1E22', '#C8C2B4'];
  const styles = ['hairShort', 'hairShort', 'hairLong', 'hairBun', null, 'hairCap', 'hairCurls'];
  const col = new THREE.Color();
  const counts = Object.fromEntries(HAIR_STYLES.map((k) => [k, 0]));
  for (let i = 0; i < n; i++) {
    const s = seats[i];
    const style = styles[Math.floor(rng() * styles.length)];
    const p = {
      seat: s, index: i, style, hairIndex: style ? counts[style]++ : -1,
      skin: SKIN[Math.floor(rng() * SKIN.length)], top: tops[Math.floor(rng() * tops.length)], bottom: bottoms[Math.floor(rng() * bottoms.length)],
      hair: style === 'hairCap' ? capCols[Math.floor(rng() * capCols.length)] : hairCols[Math.floor(rng() * hairCols.length)],
      scale: 0.9 + rng() * 0.15, phase: rng() * 100, look: 0, duck: 0, cower: 0, hit: false, dirty: true,
      headYaw: 0, headPitch: 0, glance: 0, glanceT: rng() * 6
    };
    people.push(p);
    meshes.torso.setColorAt(i, col.set(p.top));
    meshes.arms.setColorAt(i, col.set(p.top));
    meshes.head.setColorAt(i, col.set(p.skin));
    meshes.hands.setColorAt(i, col.set(p.skin));
    meshes.legs.setColorAt(i, col.set(p.bottom));
    if (style) meshes[style].setColorAt(p.hairIndex, col.set(p.hair));
  }
  for (const k in meshes) { if (meshes[k].instanceColor) meshes[k].instanceColor.needsUpdate = true; }
  for (const k of ['torso', 'head', 'hands', 'arms', 'legs']) meshes[k].count = n;
  for (const k in counts) meshes[k].count = counts[k];
  return { meshes, people, material: { dispose() { for (const k in mat) mat[k].dispose(); } } };
}

export { HITBOX };
