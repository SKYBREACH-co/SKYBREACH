// Operation Highwire's weapons and gear, built with Mission 1's weapon kit (same materials, finish maps and socket
// convention: origin at the right-hand grip, barrel along -Z, +Y up, metres). Registered in EXTRA_WEAPONS while the
// mission is loaded: the MR-12 marksman rifle, the Kestrel AR-9 rifle, the K-60 machine gun, Rook's custom pistol,
// the frame charge and the door charge. All original designs.
import * as THREE from 'three';
import { EXTRA_WEAPONS, WeaponKit, wRB as RB, wBX as BX, wCZ as CZ, wSocket as socket, wBasis as basis, wProfile as profile, wRail as rail, weaponMaterials } from '../../../models/weapons.js';
import { xform } from '../../../models/geom.js';
import { CONFIG } from '../../../config.js';
import { POSE } from '../../../viewmodel.js';
import { HW } from '../config.js';
import { BAG } from './kit.js';

const D = Math.PI / 180;
const C = { blk: '#24262A', blk2: '#1A1B1E', od: '#4A4E3C', tan: '#8A7A5E', steel: '#55595F', glassC: '#0E1A22', orange: '#E2621B', gold: '#C9A44A' };

// ---------------------------------------------------------------- MR-12 marksman rifle
/** Bolt action, long fluted barrel, 6x scope with flip-up lens caps, folded bipod, 5-round magazine. */
export function buildMR12() {
  const g = new THREE.Group(); g.name = 'mr12';
  const k = new WeaponKit();
  // chassis stock: a skeletal profile from the butt to the fore-end
  k.paint('poly', profile([[0.44, 0.03], [0.44, -0.09], [0.3, -0.07], [0.18, -0.03], [0.08, -0.04], [0.04, -0.1], [-0.02, -0.1], [0.0, 0.0], [-0.42, 0.0], [-0.42, 0.045], [0.1, 0.045], [0.3, 0.05]], 0.05), C.od);
  k.paint('poly', RB(0.034, 0.11, 0.045, 0.012, [0, -0.045, 0.02], [-16 * D, 0, 0]), C.blk2);     // pistol grip
  k.paint('poly', RB(0.05, 0.13, 0.03, 0.01, [0, -0.02, 0.455]), C.blk2);                           // butt pad
  k.paint('metal', RB(0.05, 0.05, 0.34, 0.01, [0, 0.065, -0.06]), C.blk);                           // receiver
  k.paint('metal', CZ(0.019, 0.019, 0.62, -0.52, 0.066, 14), C.blk);                                // barrel
  for (let i = 0; i < 6; i++) k.paint('metal', BX(0.041, 0.004, 0.42, [0, 0.066, -0.5], [0, 0, i * 30 * D]), C.blk2);   // flutes
  k.paint('metal', CZ(0.024, 0.024, 0.08, -0.86, 0.066, 12), C.steel);                              // muzzle brake
  for (const z of [-0.84, -0.87]) k.paint('metal', BX(0.05, 0.012, 0.008, [0, 0.066, z]), C.blk2);
  rail(k, 0.06, -0.24, 0.096);
  // the 6x scope: rings, tube, bells, turrets
  const yS = 0.14;
  k.paint('metal', CZ(0.017, 0.017, 0.3, -0.07, yS, 16), C.blk);
  k.paint('metal', CZ(0.028, 0.019, 0.08, -0.25, yS, 18), C.blk);
  k.paint('metal', CZ(0.022, 0.017, 0.06, 0.11, yS, 18), C.blk);
  k.paint('metal', xform(new THREE.CylinderGeometry(0.012, 0.012, 0.026, 10), { pos: [0, yS + 0.03, -0.07] }), C.blk2);
  k.paint('metal', xform(new THREE.CylinderGeometry(0.011, 0.011, 0.024, 10), { pos: [0.03, yS, -0.07], rot: [0, 0, Math.PI / 2] }), C.blk2);
  for (const z of [-0.15, 0.02]) k.paint('metal', RB(0.03, 0.05, 0.02, 0.006, [0, 0.115, z]), C.blk2);
  // the bolt and its handle (moves for boltCycle)
  const bolt = new THREE.Group(); bolt.name = 'bolt';
  const bk = new WeaponKit();
  bk.paint('metal', CZ(0.012, 0.012, 0.12, 0.02, 0.07, 10), C.steel);
  bk.paint('metal', xform(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 8), { pos: [0.03, 0.07, 0.05], rot: [0, 0, Math.PI / 2] }), C.steel);
  bk.paint('metal', xform(new THREE.SphereGeometry(0.011, 10, 8), { pos: [0.056, 0.07, 0.05] }), C.blk);
  bk.build(bolt);
  g.add(bolt);
  // magazine
  const mag = new THREE.Group(); mag.name = 'magazine';
  const mk = new WeaponKit(); mk.paint('poly', RB(0.03, 0.08, 0.07, 0.006, [0, -0.04, 0]), C.blk2); mk.build(mag);
  mag.position.set(0, 0.03, -0.09); g.add(mag);
  // folded bipod under the fore-end
  const bip = new THREE.Group(); bip.name = 'bipod';
  const bpk = new WeaponKit();
  for (const s of [-1, 1]) bpk.paint('metal', BX(0.01, 0.01, 0.2, [s * 0.012, -0.005, 0.1]), C.blk);
  bpk.paint('metal', RB(0.04, 0.025, 0.03, 0.005, [0, 0, 0]), C.blk);
  bpk.build(bip);
  bip.position.set(0, -0.012, -0.36); g.add(bip);
  k.build(g);
  // flip-up lens caps (hinged at the top of each bell)
  const capMat = weaponMaterials().poly;
  const cap = (z, r, dir) => {
    const pivot = new THREE.Group(); pivot.position.set(0, yS + r, z);
    const lid = new THREE.Mesh(BAG.add(xform(new THREE.CylinderGeometry(r + 0.002, r + 0.002, 0.008, 16), { pos: [0, -r, 0], rot: [Math.PI / 2, 0, 0] })), capMat);
    lid.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(lid.geometry.attributes.position.count * 3).fill(0.1), 3));
    pivot.add(lid); pivot.userData.dir = dir; g.add(pivot);
    return pivot;
  };
  const caps = { front: cap(-0.292, 0.029, 1), rear: cap(0.142, 0.023, -1) };
  const lens = new THREE.Mesh(BAG.add(xform(new THREE.CircleGeometry(0.025, 16), { pos: [0, yS, -0.288] })), weaponMaterials().lens);
  lens.rotation.y = Math.PI; g.add(lens);
  g.userData = {
    noSweep: true, kind: 'mr12', magazine: mag, bolt, bipod: bip, caps,
    /** Lens caps: 0 shut .. 1 flipped open. */
    setCaps(kk) { for (const c of [caps.front, caps.rear]) c.rotation.x = -kk * 1.9 * c.userData.dir; },
    /** The bolt: 0 home .. 1 pulled fully back. */
    setBolt(kk) { bolt.position.z = kk * 0.1; bolt.rotation.z = Math.min(1, kk * 4) * 60 * D; },
    sockets: {
      handR: socket([0.026, 0.028, 0.03], [-16, 0, 0]),
      handL: socket([-0.01, -0.01, -0.3], [0, -15, 0]),
      muzzle: socket([0, 0.066, -0.9]), sight: socket([0, yS, -0.1]), eye: socket([0, yS, 0.2]),
      magwell: socket([0, 0.03, -0.09]), charging: socket([0.056, 0.07, 0.05]), eject: socket([0.03, 0.08, -0.04])
    }
  };
  g.userData.sockets.handL.quat.setFromRotationMatrix(basis([0, 1, 0], [-0.26, 0, 0.966]));
  g.userData.setCaps(0);
  return g;
}

// ---------------------------------------------------------------- Kestrel AR-9
/** The mercenaries' rifle: a short gas-piston carbine with a skeleton stock, a red-dot and a weapon light. */
export function buildAR9() {
  const g = new THREE.Group(); g.name = 'ar9';
  const k = new WeaponKit();
  k.paint('metal', profile([[0.1, 0.03], [0.1, 0.085], [-0.2, 0.085], [-0.2, 0.03], [-0.03, 0.03], [0.0, 0.01], [0.06, 0.01]], 0.046, { smooth: false }), C.blk);
  k.paint('poly', RB(0.05, 0.06, 0.2, 0.012, [0, 0.055, -0.3]), C.blk2);                 // handguard
  k.paint('metal', CZ(0.012, 0.012, 0.12, -0.46, 0.06, 10), C.blk);                      // barrel
  k.paint('metal', CZ(0.017, 0.017, 0.045, -0.53, 0.06, 10), C.steel);                   // flash hider
  k.paint('poly', RB(0.03, 0.1, 0.042, 0.01, [0, -0.045, 0.02], [-16 * D, 0, 0]), C.blk2);
  k.paint('poly', profile([[0.1, 0.075], [0.35, 0.07], [0.35, -0.03], [0.3, -0.03], [0.2, 0.03], [0.1, 0.04]], 0.03), C.blk2);   // skeleton stock
  rail(k, 0.06, -0.2, 0.09);
  k.paint('metal', RB(0.03, 0.035, 0.05, 0.008, [0, 0.112, -0.05]), C.blk2);             // red-dot
  k.paint('metal', CZ(0.016, 0.016, 0.01, -0.076, 0.118, 10), C.glassC);
  k.paint('metal', CZ(0.015, 0.015, 0.07, -0.33, 0.04, 10, 0.034), C.blk);               // weapon light body
  k.paint('metal', CZ(0.018, 0.016, 0.02, -0.37, 0.04, 10, 0.034), C.blk2);
  const mag = new THREE.Group(); mag.name = 'magazine';
  const mk = new WeaponKit(); mk.paint('poly', RB(0.026, 0.16, 0.05, 0.006, [0, -0.08, 0], [-12 * D, 0, 0]), C.blk2); mk.build(mag);
  mag.position.set(0, 0.03, -0.08); g.add(mag);
  k.build(g);
  g.userData = {
    noSweep: true, kind: 'ar9', magazine: mag,
    sockets: {
      handR: socket([0.028, 0.03, 0.03], [-16, 0, 0]),
      handL: socket([-0.012, -0.01, -0.28], [0, -17.5, 0]),
      muzzle: socket([0, 0.06, -0.56]), sight: socket([0, 0.118, -0.05]), eye: socket([0, 0.118, 0.14]),
      magwell: socket([0, 0.03, -0.08]), charging: socket([-0.02, 0.08, 0.06]), eject: socket([0.024, 0.07, -0.05]),
      light: socket([0.034, 0.04, -0.385])
    }
  };
  g.userData.sockets.handL.quat.setFromRotationMatrix(basis([0, 1, 0], [-0.3, 0, 0.954]));
  return g;
}

// ---------------------------------------------------------------- K-60 machine gun
/** Belt-fed from a 100-round box on the left, a carry handle, a heavy barrel with a bipod. */
export function buildK60() {
  const g = new THREE.Group(); g.name = 'k60';
  const k = new WeaponKit();
  k.paint('metal', RB(0.07, 0.1, 0.42, 0.012, [0, 0.06, -0.08]), C.blk);                 // receiver
  k.paint('metal', RB(0.072, 0.03, 0.2, 0.01, [0, 0.125, -0.05]), C.blk2);               // feed cover
  k.paint('metal', CZ(0.022, 0.022, 0.5, -0.54, 0.07, 12), C.blk);                       // heavy barrel
  for (let i = 0; i < 8; i++) k.paint('metal', CZ(0.026, 0.026, 0.012, -0.36 - i * 0.025, 0.07, 12), C.blk2);   // cooling rings
  k.paint('metal', CZ(0.028, 0.024, 0.06, -0.81, 0.07, 12), C.steel);
  k.paint('poly', RB(0.06, 0.07, 0.2, 0.015, [0, 0.03, -0.37]), C.blk2);                 // handguard
  k.paint('poly', RB(0.034, 0.11, 0.045, 0.012, [0, -0.045, 0.02], [-14 * D, 0, 0]), C.blk2);
  k.paint('poly', profile([[0.12, 0.1], [0.42, 0.09], [0.44, -0.06], [0.38, -0.07], [0.2, 0.02], [0.12, 0.03]], 0.05), C.blk2);
  k.paint('metal', BX(0.012, 0.012, 0.14, [0, 0.19, -0.12]), C.blk);                     // carry handle
  for (const z of [-0.18, -0.06]) k.paint('metal', BX(0.012, 0.05, 0.012, [0, 0.16, z]), C.blk);
  // the box magazine on the left and the belt into the feed tray
  const mag = new THREE.Group(); mag.name = 'magazine';
  const mk = new WeaponKit();
  mk.paint('poly', RB(0.1, 0.14, 0.13, 0.012, [-0.07, -0.07, 0]), C.od);
  for (let i = 0; i < 6; i++) mk.paint('metal', xform(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), { pos: [-0.03 + i * 0.006, 0.02 + i * 0.012, 0], rot: [0, 0, 60 * D] }), '#B08A4A');
  mk.build(mag);
  mag.position.set(-0.02, 0.06, -0.12); g.add(mag);
  // bipod legs folded along the barrel
  const bip = new THREE.Group(); bip.name = 'bipod';
  const bk = new WeaponKit();
  for (const s of [-1, 1]) bk.paint('metal', BX(0.012, 0.012, 0.3, [s * 0.016, 0, 0.15]), C.blk);
  bk.build(bip);
  bip.position.set(0, 0.04, -0.72); g.add(bip);
  k.build(g);
  g.userData = {
    noSweep: true, kind: 'k60', magazine: mag, bipod: bip,
    sockets: {
      handR: socket([0.03, 0.03, 0.03], [-14, 0, 0]),
      handL: socket([-0.012, 0.0, -0.36], [0, -15, 0]),
      muzzle: socket([0, 0.07, -0.85]), sight: socket([0, 0.15, -0.3]), eye: socket([0, 0.15, 0.12]),
      magwell: socket([-0.02, 0.06, -0.12]), charging: socket([0.04, 0.08, -0.05]), eject: socket([0.03, 0.02, -0.12])
    }
  };
  g.userData.sockets.handL.quat.setFromRotationMatrix(basis([0, 1, 0], [-0.26, 0, 0.966]));
  return g;
}

// ---------------------------------------------------------------- Rook's custom pistol
/** A long-slide competition pistol: stainless slide with a compensator, black frame, gold barrel and trigger. */
export function buildRookPistol() {
  const g = new THREE.Group(); g.name = 'rookPistol';
  const k = new WeaponKit();
  k.paint('metal', RB(0.029, 0.034, 0.24, 0.005, [0, 0.054, -0.08]), '#8C9096');            // the long stainless slide
  for (let i = 0; i < 7; i++) k.paint('metal', BX(0.031, 0.02, 0.003, [0, 0.058, 0.02 - i * 0.008]), '#5A5E64');   // serrations
  k.paint('metal', RB(0.03, 0.03, 0.05, 0.006, [0, 0.054, -0.225]), '#6A6E74');             // compensator
  k.paint('metal', CZ(0.005, 0.005, 0.02, -0.25, 0.058, 8), C.gold);
  k.paint('poly', RB(0.028, 0.026, 0.19, 0.006, [0, 0.026, -0.07]), '#141416');
  k.paint('poly', RB(0.029, 0.11, 0.046, 0.01, [0, -0.042, 0.014], [-18 * D, 0, 0]), '#141416');
  k.paint('metal', BX(0.006, 0.02, 0.006, [0, 0.0, -0.03]), C.gold);                          // trigger
  k.paint('metal', BX(0.004, 0.008, 0.01, [0, 0.076, -0.19]), '#E8E0C0');                     // front sight
  k.build(g);
  g.userData = {
    noSweep: true, kind: 'rookPistol', magazine: null,
    sockets: {
      handR: socket([0.026, 0.028, 0.03], [-18, 0, 0]), handL: socket([-0.004, 0.008, 0.05], [24, 0, 0]),
      muzzle: socket([0, 0.056, -0.255]), sight: socket([0, 0.074, -0.12]), eye: socket([0, 0.074, 0.16]),
      magwell: socket([0, -0.04, 0.03]), charging: socket([0, 0.06, 0.03]), eject: socket([0.016, 0.06, -0.04])
    }
  };
  g.userData.sockets.handL.quat.setFromRotationMatrix(basis([1, 0, 0], [0, 0.91, 0.41]));
  return g;
}

// ---------------------------------------------------------------- charges
const LED = { off: 0, blink: 1, armed: 2 };
function chargeLed(group, pos) {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.02, 0.02) });
  BAG.add(m);
  const led = new THREE.Mesh(BAG.add(new THREE.SphereGeometry(0.008, 8, 6)), m);
  led.position.set(...pos);
  group.add(led);
  return led;
}
function chargeApi(g, led) {
  let mode = LED.off, t = 0;
  return {
    /** 'off' | 'blink' | 'armed' (solid red). */
    setLED(m) { mode = LED[m] ?? 0; },
    update(dt) {
      t += dt;
      const on = mode === LED.armed || (mode === LED.blink && (t % 0.8) < 0.15);
      led.material.color.setRGB(on ? 3.5 : 0.25, on ? 0.15 : 0.02, on ? 0.12 : 0.02);
    }
  };
}
/** A 1.0 x 1.0 m adhesive frame of cord with a small detonator box at the bottom (origin at the frame's centre, facing +Z). */
export function buildFrameCharge() {
  const g = new THREE.Group(); g.name = 'frameCharge';
  const k = new WeaponKit();
  const S = 0.5, T = 0.03;
  for (const [x, y, w, h] of [[0, S, 1.0 + T, T], [0, -S, 1.0 + T, T], [-S, 0, T, 1.0], [S, 0, T, 1.0]]) k.paint('poly', RB(w, h, 0.02, 0.008, [x, y, 0.01]), '#6E6A4A');
  for (const [x, y] of [[-S, S], [S, S], [-S, -S], [S, -S]]) k.paint('poly', RB(0.06, 0.06, 0.012, 0.004, [x, y, 0.004]), '#C8B070');   // tape tabs
  k.paint('poly', RB(0.09, 0.06, 0.035, 0.008, [0.15, -S + 0.02, 0.03]), '#2A2C2E');                                                     // detonator
  k.paint('metal', BX(0.004, 0.004, 0.12, [0.05, -S + 0.02, 0.025], [0, Math.PI / 2, 0]), '#B02020');
  k.build(g);
  const led = chargeLed(g, [0.17, -S + 0.04, 0.05]);
  Object.assign(g.userData, { noSweep: true, kind: 'frameCharge' }, chargeApi(g, led));
  return g;
}
/** A 0.6 m strip charge for the lift doors (origin at its centre, along X, facing +Z). */
export function buildDoorCharge() {
  const g = new THREE.Group(); g.name = 'doorCharge';
  const k = new WeaponKit();
  k.paint('poly', RB(0.04, 0.6, 0.025, 0.008, [0, 0, 0.012]), '#6E6A4A');
  for (const y of [-0.28, 0, 0.28]) k.paint('poly', RB(0.07, 0.04, 0.01, 0.004, [0, y, 0.004]), '#C8B070');
  k.paint('poly', RB(0.06, 0.05, 0.03, 0.008, [0, -0.33, 0.03]), '#2A2C2E');
  k.build(g);
  const led = chargeLed(g, [0.015, -0.32, 0.048]);
  Object.assign(g.userData, { noSweep: true, kind: 'doorCharge' }, chargeApi(g, led));
  return g;
}

/** Mercer's rugged briefing tablet: a thick bumpered slate whose screen glows teal (the hologram rises from it). */
export function buildHoloTablet() {
  const g = new THREE.Group(); g.name = 'holoTablet';
  const k = new WeaponKit();
  k.paint('poly', RB(0.3, 0.022, 0.21, 0.02, [0, 0, 0]), '#2A2D30');
  for (const [x, z] of [[-0.15, -0.105], [0.15, -0.105], [-0.15, 0.105], [0.15, 0.105]]) k.paint('poly', RB(0.05, 0.03, 0.05, 0.012, [x, 0, z]), '#3A3E2E');
  k.build(g);
  const scr = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(0.25, 0.17).rotateX(-Math.PI / 2)), BAG.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.9, 0.85) })));
  scr.position.y = 0.0115;
  g.add(scr);
  g.userData = { noSweep: true, kind: 'holoTablet', screen: scr };
  return g;
}

// ---------------------------------------------------------------- registration
const MAKERS = { mr12: buildMR12, ar9: buildAR9, k60: buildK60, rookPistol: buildRookPistol, frameCharge: buildFrameCharge, doorCharge: buildDoorCharge, holoTablet: buildHoloTablet };
// the MR-12 in first person: held a little further out than the MK7, with a heavier kick (camera space)
const VM_POSES = { mr12: { hip: [0.13, -0.2, -0.34], hipRot: [0.02, 0.04, -0.03], adsZ: -0.05, zoom: 0.8, vmZoom: 0.9, kickZ: 0.06, kickX: 7, kickY: 1.2 } };
let savedWeapons = null;
/** Register the builders, the weapon stats (CONFIG.weapons) and the first-person poses while Highwire is loaded. */
export function installGear() {
  Object.assign(EXTRA_WEAPONS, MAKERS);
  if (savedWeapons) return;
  savedWeapons = {};
  const W = CONFIG.weapons;
  for (const [id, def] of Object.entries(HW.weapons)) { savedWeapons[id] = W[id]; W[id] = Object.assign({}, W.mk7, def, { id }); }
  for (const [id, p] of Object.entries(VM_POSES)) { savedWeapons['pose:' + id] = POSE[id]; POSE[id] = p; }
}
export function uninstallGear() {
  for (const k in MAKERS) delete EXTRA_WEAPONS[k];
  if (!savedWeapons) return;
  const W = CONFIG.weapons;
  for (const [k, v] of Object.entries(savedWeapons)) {
    const pose = k.startsWith('pose:'), id = pose ? k.slice(5) : k, table = pose ? POSE : W;
    if (v === undefined) delete table[id]; else table[id] = v;
  }
  savedWeapons = null;
}
/** Free a weapon model built here (its geometry is per instance; materials are Mission 1's shared ones). */
export function disposeGear(g) { g.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); }); g.removeFromParent(); }
