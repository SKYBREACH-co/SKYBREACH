// Weapons and gear. Every model: origin at the right-hand grip, barrel along -Z, +Y up (metres).
// group.userData.sockets holds named points the animation and gameplay code use:
//   handR / handL: wrist position + hand orientation for the IK (weapon space)
//   muzzle, sight (eye line), magwell (reload targets are relative to it), charging, eject
import * as THREE from 'three';
import { roundedBox, merge, tint, xform } from './geom.js';
import { makeGlow } from '../textures.js';

const D = Math.PI / 180;
let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    metal: new THREE.MeshStandardMaterial({ color: '#2A2C2F', roughness: 0.45, metalness: 0.85, vertexColors: true }),
    poly: new THREE.MeshStandardMaterial({ color: '#1E1F21', roughness: 0.7, metalness: 0, vertexColors: true }),
    blade: new THREE.MeshStandardMaterial({ color: '#9AA0A6', roughness: 0.28, metalness: 0.95 }),
    reticle: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#3A6A88', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false }),
    laser: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 3, 1.2), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
    led: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 3, 0.6) }),
    screen: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.9, 1.2) }),
    lanceTip: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.4, 0.4) }),
    shield: new THREE.MeshStandardMaterial({ color: '#23262A', roughness: 0.75, metalness: 0.1, vertexColors: true }),
    flashGlow: makeGlow(64)
  };
  return MATS;
}

// Accumulates parts per material and builds one mesh per material.
class Kit {
  constructor() { this.parts = { metal: [], poly: [], shield: [] }; }
  add(mat, geo, colour = '#FFFFFF') { tint(geo, colour); this.parts[mat].push(geo); return this; }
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
export function buildMK7(opts = {}) {
  const g = new THREE.Group(); g.name = 'mk7';
  const k = new Kit();
  // lower receiver, magwell, trigger guard
  k.add('metal', RB(0.034, 0.05, 0.2, 0.006, [0, 0.025, -0.04]));
  k.add('metal', RB(0.038, 0.045, 0.07, 0.006, [0, 0.0, -0.075]));
  k.add('metal', BX(0.006, 0.006, 0.07, [0, -0.025, -0.02]));
  k.add('metal', BX(0.006, 0.028, 0.006, [0, -0.012, -0.055]));
  k.add('metal', BX(0.004, 0.018, 0.004, [0, -0.008, -0.025], [0.3, 0, 0])); // trigger
  // pistol grip, raked 16 degrees
  k.add('poly', RB(0.032, 0.11, 0.045, 0.01, [0, -0.05, 0.022], [-16 * D, 0, 0]));
  // upper receiver, ejection port cover, forward assist, charging handle
  k.add('metal', RB(0.032, 0.055, 0.25, 0.006, [0, 0.077, -0.04]));
  k.add('metal', BX(0.004, 0.02, 0.06, [0.017, 0.072, -0.03]), '#3A3D41');
  k.add('metal', CZ(0.008, 0.008, 0.03, 0.03, 0.078, 8, 0.022));
  k.add('metal', BX(0.05, 0.008, 0.016, [0, 0.098, 0.075]));
  rail(k, 0.06, -0.16, 0.108);
  // buffer tube and adjustable stock
  k.add('metal', CZ(0.015, 0.015, 0.2, 0.17, 0.072, 12));
  k.add('poly', RB(0.04, 0.115, 0.15, 0.015, [0, 0.045, 0.27]));
  k.add('poly', RB(0.044, 0.13, 0.025, 0.008, [0, 0.04, 0.345]), '#151617'); // butt pad
  k.add('poly', RB(0.03, 0.03, 0.09, 0.008, [0, 0.11, 0.25]), '#2A2B2D'); // cheek riser
  // handguard (free-float, octagonal) with slots, barrel, suppressor
  k.add('metal', xform(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8), { pos: [0, 0.075, -0.315], rot: [Math.PI / 2, 0, Math.PI / 8] }));
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.add('metal', BX(0.004, 0.012, 0.03, [s * 0.029, 0.075, -0.2 - i * 0.045]), '#101112');
  rail(k, -0.17, -0.46, 0.108);
  k.add('metal', CZ(0.009, 0.009, 0.07, -0.495, 0.075, 8));
  k.add('metal', CZ(0.02, 0.02, 0.19, -0.6, 0.075, 16), '#34373B');
  k.add('metal', CZ(0.021, 0.021, 0.012, -0.51, 0.075, 16), '#26282B');
  k.add('metal', CZ(0.021, 0.018, 0.01, -0.698, 0.075, 16), '#26282B');
  // curved magazine
  const mag = new THREE.Group(); mag.name = 'magazine';
  const mk = new Kit();
  mk.add('poly', RB(0.026, 0.1, 0.064, 0.006, [0, -0.05, 0]), '#24252A');
  mk.add('poly', RB(0.026, 0.1, 0.068, 0.006, [0, -0.135, -0.012], [-12 * D, 0, 0]), '#24252A');
  mk.add('poly', RB(0.032, 0.016, 0.078, 0.005, [0, -0.19, -0.022], [-12 * D, 0, 0]), '#1A1B1E');
  mk.build(mag);
  mag.position.set(0, 0.0, -0.075);
  g.add(mag);
  // holographic sight
  k.add('metal', RB(0.05, 0.01, 0.075, 0.004, [0, 0.117, -0.03]));
  k.add('metal', RB(0.005, 0.042, 0.06, 0.002, [-0.025, 0.141, -0.037]));
  k.add('metal', RB(0.005, 0.042, 0.06, 0.002, [0.025, 0.141, -0.037]));
  k.add('metal', RB(0.055, 0.005, 0.06, 0.002, [0, 0.163, -0.037]));
  k.add('metal', RB(0.016, 0.022, 0.05, 0.004, [0.034, 0.128, -0.02]), '#3A3D41'); // battery box
  const M = mats();
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.039), M.glass);
  glass.position.set(0, 0.142, -0.06);
  g.add(glass);
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.0035, 0.0045, 16).toNonIndexed(), M.reticle);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0009, 8), M.reticle);
  reticle.add(dot);
  reticle.position.set(0, 0.142, -0.059);
  reticle.name = 'reticle';
  reticle.renderOrder = 7;
  g.add(reticle);
  // IR laser module on the handguard
  k.add('poly', RB(0.03, 0.026, 0.07, 0.005, [0.022, 0.108, -0.39]), '#2F3A2A');
  k.add('poly', CZ(0.006, 0.006, 0.01, -0.43, 0.112, 8, 0.03), '#0A0A0A');
  const laser = irLaser(g, [0.03, 0.112, -0.435]);
  // sling mount, flashlight
  k.add('metal', CZ(0.012, 0.012, 0.07, -0.4, 0.06, 10, -0.04), '#1A1B1D');
  k.add('metal', BX(0.012, 0.012, 0.02, [-0.03, 0.065, -0.38]));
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

export function buildWeapon(kind, opts) {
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
