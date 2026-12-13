// The two helicopter types (both fictional designs) and the controller that flies them.
// Wraith: a matte grey utility helicopter, 15 m long, 4-blade main rotor (R 8.2 m, 4.3 rev/s), canted 4-blade tail
// rotor on the left of the pylon, sliding cabin doors on both sides, fast-rope booms over the doors, red cabin
// lighting, nav lights, an anti-collision strobe and an IR strobe seen only through night vision.
// Corsair: Rook's gloss-black executive helicopter, 13 m, 5-blade rotor (R 6.8 m), skids, an exposed 3-blade tail rotor
// on the right of the fin (the finale's target, hit sphere 1.4 m), the right door open on a pintle-mounted K-60, and real
// SpotLights for its landing lights and searchlight.
// Model frame: nose towards -Z, +Y up, +X to the right (starboard); the origin is on the ground under the rotor mast.
import * as THREE from 'three';
import { G } from '../../../state.js';
import { HW, HW_MATERIALS } from '../config.js';
import { BAG, mat, basic, canvas, canvasTex, lightPoints, textCanvas } from './kit.js';
import { merge, box, cyl, sphere, xform, loftSections, roundedBox } from '../../../models/geom.js';
import { STORM_U } from '../systems/storm.js';

const H = HW.heli;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** A rounded-rectangle fuselage section at z: width w, height h, centred on height cy, n points. */
function section(z, w, h, cy, n = 20, round = 0.45) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    // a superellipse: rounder for small sections, boxier for the cabin
    const e = 2 / (1 + round * 2);
    const x = Math.sign(c) * Math.pow(Math.abs(c), e) * w / 2, y = Math.sign(s) * Math.pow(Math.abs(s), e) * h / 2;
    pts.push(V3(x, cy + y, z));
  }
  return pts;
}
function loft(profile, opts = {}) {
  return loftSections(profile.map(([z, w, h, cy, r]) => section(z, w, h, cy, opts.n || 20, r ?? 0.45)), { closedLoop: true, capStart: true, capEnd: true, flipWinding: opts.flip });
}

/** Rotor blade: a thin twisted slab from the hub out to R, chord c (its root on the axis, along +X). */
function blade(R, chord, thick, twistDeg) {
  const g = new THREE.BoxGeometry(R - 0.4, thick, chord, 12, 1, 1);
  g.translate((R - 0.4) / 2 + 0.4, 0, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const tw = (1 - x / R) * twistDeg * Math.PI / 180;
    p.setXYZ(i, x, y * Math.cos(tw) - z * Math.sin(tw), y * Math.sin(tw) + z * Math.cos(tw));
  }
  g.computeVertexNormals();
  return g;
}
/** The blur disc drawn over fast rotors (radial gradient, 25% opacity) so they never strobe. */
let discTex = null;
function blurDiscTexture() {
  if (discTex) return discTex;
  const c = canvas(256, 256), g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 6, 128, 128, 128);
  grd.addColorStop(0, 'rgba(30,32,34,0.0)'); grd.addColorStop(0.08, 'rgba(30,32,34,0.9)'); grd.addColorStop(0.75, 'rgba(40,42,45,0.55)');
  grd.addColorStop(0.97, 'rgba(60,62,66,0.35)'); grd.addColorStop(1, 'rgba(60,62,66,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  discTex = canvasTex(c, { srgb: true });   // dark grey in sRGB: a faint smoked disc at night
  return discTex;
}
export function resetHeliTextures() { discTex = null; }

/** A rotor: blades on a hub, plus a blur disc; spin() turns it and swaps blades for the disc above 2 rev/s. */
class Rotor {
  constructor({ R, blades, chord, thick = 0.06, twist = 8, colour = '#26292c', discR = null }) {
    this.group = new THREE.Group();
    this.spinner = new THREE.Group();
    this.group.add(this.spinner);
    const geos = [];
    for (let i = 0; i < blades; i++) geos.push(xform(blade(R, chord, thick, twist), { rot: [0, (i / blades) * Math.PI * 2, 0] }));
    geos.push(cyl(0.22, 0.28, 0.3, 12, [0, 0, 0]));
    this.bladeMat = BAG.add(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6, metalness: 0.3, transparent: true, opacity: 1 }));
    this.blades = new THREE.Mesh(BAG.add(merge(geos)), this.bladeMat);
    this.spinner.add(this.blades);
    this.disc = new THREE.Mesh(BAG.add(new THREE.CircleGeometry(discR || R, 48).rotateX(-Math.PI / 2)),
      BAG.add(new THREE.MeshBasicMaterial({ map: blurDiscTexture(), transparent: true, opacity: H.DISC_OPACITY, depthWrite: false, side: THREE.DoubleSide })));
    this.disc.visible = false;
    this.disc.renderOrder = 3;
    this.group.add(this.disc);
    this.angle = 0;
    this.rps = 0;
  }
  spin(dt) {
    this.angle = (this.angle + this.rps * Math.PI * 2 * dt) % (Math.PI * 2);
    this.spinner.rotation.y = this.angle;
    const fast = this.rps > H.BLUR_RPS;
    this.disc.visible = fast;
    this.bladeMat.opacity = fast ? H.BLADE_OPACITY : 1;
    this.bladeMat.depthWrite = !fast;
    if (fast) this.disc.material.opacity = H.DISC_OPACITY * Math.min(1, (this.rps - H.BLUR_RPS) / 1.5 + 0.3);
  }
}

/** Seated pilot in a visored helmet (cheap merged figure: the crew is seen through the canopy). */
function seatedPilot(x, z, suit = '#3b4034') {
  const g = [
    tintBox(roundedBox(0.42, 0.55, 0.3, 0.08), [x, 1.25, z], suit),
    tintBox(new THREE.SphereGeometry(0.15, 12, 9), [x, 1.68, z - 0.02], '#2a2d30'),
    tintBox(new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.3), [x, 1.66, z - 0.06], '#0d0f12'),
    tintBox(roundedBox(0.16, 0.12, 0.5, 0.05), [x - 0.12, 0.95, z - 0.25], suit),
    tintBox(roundedBox(0.16, 0.12, 0.5, 0.05), [x + 0.12, 0.95, z - 0.25], suit),
    tintBox(roundedBox(0.12, 0.36, 0.12, 0.04), [x - 0.24, 1.2, z - 0.15], suit),
    tintBox(roundedBox(0.12, 0.36, 0.12, 0.04), [x + 0.24, 1.2, z - 0.15], suit)
  ];
  return merge(g);
}
function tintBox(g, pos, colour) {
  xform(g, { pos });
  const c = new THREE.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.Float32BufferAttribute(a, 3));
  return g;
}

// ---------------------------------------------------------------- Wraith
/**
 * Build a Wraith. Returns { group, body, rotor, tail, doors: { left, right } (0 shut .. 1 open), setDoor(side, k),
 * booms: { left, right } (Object3D at each boom tip), seats, cabinLight, update(dt), lights }.
 */
export function buildWraith(name = 'WRAITH 1') {
  const W = H.WRAITH;
  const group = new THREE.Group(); group.name = name;
  const body = new THREE.Group(); group.add(body);
  const paint = mat('wraith', { wet: true });
  // ---------------------------------------------------------------- fuselage: nose loft, cabin boxes, tail loft
  const nose = loft([[-7.2, 0.25, 0.35, 1.15, 0.6], [-6.9, 1.05, 1.0, 1.2, 0.6], [-6.2, 1.8, 1.6, 1.3, 0.55], [-5.2, 2.2, 1.95, 1.4, 0.5],
    [-3.6, 2.4, 2.05, 1.43, 0.42], [-2.0, 2.4, 2.1, 1.45, 0.4]]);
  const tail = loft([[1.9, 2.4, 2.1, 1.45, 0.4], [3.0, 1.95, 1.75, 1.6, 0.45], [4.1, 0.95, 0.95, 1.95, 0.55], [6.9, 0.5, 0.55, 2.05, 0.6], [7.8, 0.32, 0.36, 2.1, 0.6]]);
  const cab = [];
  const y0 = 0.4, y1 = 2.5, xw = 1.2, door0 = -0.95, door1 = door0 + W.door, dy0 = 0.55, dy1 = dy0 + W.cabin[2];
  cab.push(box(2.4, 0.12, 3.9, [0, y0 + 0.06, -0.05]));                                // floor
  cab.push(xform(new THREE.CylinderGeometry(1.2, 1.2, 3.9, 16, 1, true, -Math.PI / 2, Math.PI), { pos: [0, y1 - 0.65, -0.05], rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.55] }));  // roof
  for (const sx of [-1, 1]) {
    cab.push(box(0.06, y1 - 0.65 - y0, door0 - -2.0, [sx * xw, (y1 - 0.65 + y0) / 2, (-2.0 + door0) / 2]));       // forward of the door
    cab.push(box(0.06, y1 - 0.65 - y0, 1.9 - door1, [sx * xw, (y1 - 0.65 + y0) / 2, (door1 + 1.9) / 2]));          // aft of the door
    cab.push(box(0.06, dy0 - y0, W.door, [sx * xw, (dy0 + y0) / 2, (door0 + door1) / 2]));                          // the sill
    cab.push(box(0.06, y1 - 0.65 - dy1, W.door, [sx * xw, (y1 - 0.65 + dy1) / 2, (door0 + door1) / 2]));            // the header
  }
  body.add(new THREE.Mesh(BAG.add(merge([nose, tail, ...cab])), paint));
  // canopy and the cabin windows: dark tinted glass
  const glassM = mat({ colour: '#0b0e12', roughness: 0.08, metalness: 0.2 }, { envMapIntensity: 1.5 });
  const canopy = xform(new THREE.SphereGeometry(1.15, 18, 10, -Math.PI * 0.95, Math.PI * 0.9 + Math.PI, Math.PI * 0.18, Math.PI * 0.34), { pos: [0, 1.62, -5.0], scale: [1.02, 0.75, 1.85] });
  const wins = [];
  for (const sx of [-1, 1]) wins.push(box(0.02, 0.55, 0.7, [sx * 1.215, 1.75, -1.55]), box(0.02, 0.55, 0.7, [sx * 1.215, 1.75, 1.35]));
  body.add(new THREE.Mesh(BAG.add(merge([canopy, ...wins])), glassM));
  // engines, exhausts, the rotor mast fairing
  const eng = [];
  for (const sx of [-1, 1]) {
    eng.push(xform(new THREE.CylinderGeometry(0.34, 0.38, 2.4, 14), { pos: [sx * 0.6, 2.65, 0.4], rot: [Math.PI / 2, 0, 0] }));
    eng.push(xform(new THREE.CylinderGeometry(0.26, 0.3, 0.5, 12, 1, true), { pos: [sx * 0.75, 2.62, 1.85], rot: [Math.PI / 2 - 0.25, 0, sx * 0.4] }));
  }
  eng.push(roundedBox(1.0, 0.55, 2.4, 0.2), cyl(0.18, 0.22, 0.7, 10, [0, 3.1, -0.3]));
  xform(eng[eng.length - 2], { pos: [0, 2.6, -0.4] });
  // stabilator, pylon, sensor turret, wheels, boom arms
  eng.push(box(4.3, 0.06, 0.75, [0, 2.0, 7.0]));
  eng.push(xform(roundedBox(0.22, 1.9, 1.1, 0.08), { pos: [0, 2.85, 7.35], rot: [-0.3, 0, 0] }));
  eng.push(sphere(0.26, [0, 0.45, -6.2]));
  for (const sx of [-1, 1]) {
    eng.push(xform(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 14), { pos: [sx * 1.45, 0.32, -3.2], rot: [0, 0, Math.PI / 2] }));
    eng.push(box(0.6, 0.12, 0.12, [sx * 1.2, 0.45, -3.2]), box(0.1, 0.5, 0.1, [sx * 1.4, 0.6, -3.2]));
    eng.push(box(W.boom, 0.08, 0.1, [sx * (1.2 + W.boom / 2), 2.15, (door0 + door1) / 2]));             // fast-rope boom
  }
  eng.push(xform(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 10), { pos: [0, 0.18, 6.6], rot: [0, 0, Math.PI / 2] }), box(0.08, 1.5, 0.08, [0, 0.95, 6.6]));
  body.add(new THREE.Mesh(BAG.add(merge(eng)), paint));
  // ---------------------------------------------------------------- the cabin inside: red light, bench seats, crew
  const inside = [];
  inside.push(box(2.3, 0.4, 0.5, [0, 0.8, -1.7]), box(2.3, 0.6, 0.12, [0, 1.15, -1.98]), box(2.3, 0.4, 0.5, [0, 0.8, 1.55]), box(2.3, 0.6, 0.12, [0, 1.15, 1.85]));
  inside.push(box(2.36, 1.5, 0.08, [0, 1.25, -2.02]));
  const insideM = mat({ colour: '#2a2524', roughness: 0.9 }, { emissive: new THREE.Color('#300606'), emissiveIntensity: 1 });
  body.add(new THREE.Mesh(BAG.add(merge(inside)), insideM));
  const redStrip = new THREE.Mesh(BAG.add(box(0.12, 0.03, 3.2, [0, y1 - 0.7, -0.05])), basic(new THREE.Color(2.5, 0.12, 0.08), { toneMapped: false }));
  body.add(redStrip);
  const cabinLight = new THREE.PointLight('#ff2a18', 0, 4.5, 1.6);
  cabinLight.position.set(0, 1.9, -0.05);
  body.add(cabinLight);
  const crewM = BAG.add(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  body.add(new THREE.Mesh(BAG.add(merge([seatedPilot(-0.55, -4.0), seatedPilot(0.55, -4.0)])), crewM));
  // the stencils: low-visibility markings on the tail boom
  const sten = canvasTex(textCanvas(name, { w: 512, h: 96, font: '900 70px "Arial Black", Impact, sans-serif', colour: '#5a6066' }));
  const stM = BAG.add(new THREE.MeshStandardMaterial({ map: sten, transparent: true, roughness: 0.75, depthWrite: false }));
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(2.4, 0.45)), stM);
    p.position.set(sx * 0.5, 1.95, 4.6); p.rotation.y = sx * Math.PI / 2; p.rotation.z = 0.05 * sx;
    body.add(p);
  }
  // ---------------------------------------------------------------- doors
  const doorGeo = BAG.add(merge([box(0.05, W.cabin[2] + 0.05, W.door, [0, 0, 0]), box(0.03, 0.5, 0.7, [0.02, 0.25, 0])]));
  const doors = {};
  for (const [side, sx] of [['left', -1], ['right', 1]]) {
    const d = new THREE.Mesh(doorGeo, paint);
    d.position.set(sx * (xw + 0.07), (dy0 + dy1) / 2, (door0 + door1) / 2);
    d.userData.z0 = (door0 + door1) / 2;
    body.add(d);
    doors[side] = { mesh: d, k: 0 };
  }
  // ---------------------------------------------------------------- rotors
  const rotor = new Rotor({ R: W.rotorR, blades: W.blades, chord: 0.53, twist: 10 });
  rotor.group.position.set(0, 3.45, -0.3);
  rotor.group.rotation.x = -0.05;              // the mast's slight forward tilt
  body.add(rotor.group);
  const tailR = new Rotor({ R: W.tailR, blades: 4, chord: 0.25, thick: 0.03, twist: 4 });
  // on the left of the pylon, axis along X, canted 20 degrees
  tailR.group.position.set(-0.32, 2.95, 7.45);
  tailR.group.rotation.set(0, 0, Math.PI / 2 + W.tailCant * Math.PI / 180);
  body.add(tailR.group);
  // ---------------------------------------------------------------- lights: nav, anti-collision strobe, IR strobe
  const nav = lightPoints([
    { pos: [-1.25, 1.8, -2.1], colour: '#ff2010', size: 0.35, mode: 0 },
    { pos: [1.25, 1.8, -2.1], colour: '#10ff40', size: 0.35, mode: 0 },
    { pos: [0, 2.2, 7.9], colour: '#ffffff', size: 0.3, mode: 0 },
    { pos: [0, 3.0, 1.6], colour: '#ff2010', size: 0.5, mode: 1, phase: 0 },
    { pos: [0, 0.3, 1.0], colour: '#ff2010', size: 0.4, mode: 1, phase: 0.5 }
  ], { hz: 1.1, time: STORM_U.uTime });
  body.add(nav);
  const ir = lightPoints([{ pos: [0, 3.05, 2.2], colour: '#e8f0ff', size: 0.6, mode: 1 }], { hz: 2.2, time: STORM_U.uTime });
  ir.visible = false;
  body.add(ir);
  // ---------------------------------------------------------------- boom tips and seats (model frame)
  const booms = {};
  for (const [side, sx] of [['left', -1], ['right', 1]]) {
    const o = new THREE.Object3D(); o.position.set(sx * (1.2 + W.boom), 2.12, (door0 + door1) / 2); body.add(o); booms[side] = o;
  }
  // where operators sit or kneel: in the left door (overwatch), on the benches (briefing)
  const seats = {
    doorL: [V3(-0.95, 0.5, -0.6), V3(-0.95, 0.5, 0.35), V3(-0.4, 0.5, -0.9), V3(-0.4, 0.5, 0.6)],
    bench: [V3(-0.8, 0.95, -1.55), V3(-0.27, 0.95, -1.55), V3(0.27, 0.95, -1.55), V3(0.8, 0.95, -1.55)],
    benchAft: [V3(-0.6, 0.95, 1.4), V3(0.6, 0.95, 1.4)],
    chief: V3(0.9, 0.5, 0.75), mercer: V3(0.3, 0.95, 1.4)
  };
  function setDoor(side, k) {
    const d = doors[side];
    d.k = Math.max(0, Math.min(1, k));
    d.mesh.position.z = d.mesh.userData.z0 + d.k * W.door;
  }
  return { kind: 'wraith', name, group, body, rotor, tail: tailR, doors, setDoor, booms, seats, cabinLight, nav, ir, rotorR: W.rotorR, hubY: 3.45 };
}

// ---------------------------------------------------------------- Corsair
export function buildCorsair() {
  const C = H.CORSAIR;
  const group = new THREE.Group(); group.name = 'CORSAIR';
  const body = new THREE.Group(); group.add(body);
  const paint = mat('corsair');
  // a sleek, rounded loft with a long tapering boom
  const shell = loft([[-6.3, 0.2, 0.3, 1.1, 0.7], [-5.9, 0.9, 0.9, 1.2, 0.7], [-5.0, 1.6, 1.5, 1.35, 0.6], [-3.6, 1.95, 1.85, 1.45, 0.5], [-1.2, 2.05, 1.95, 1.5, 0.45],
    [0.9, 1.95, 1.85, 1.55, 0.45], [2.0, 1.2, 1.1, 1.75, 0.55], [5.6, 0.42, 0.45, 1.95, 0.65], [6.5, 0.3, 0.32, 2.0, 0.65]], { n: 24 });
  body.add(new THREE.Mesh(BAG.add(shell), paint));
  // gold pinstripe along both sides
  const stripe = [];
  for (const sx of [-1, 1]) stripe.push(box(0.02, 0.04, 9.2, [sx * 1.0, 1.15, -0.8]), xform(new THREE.BoxGeometry(0.02, 0.035, 4.0), { pos: [sx * 0.42, 1.75, 4.0], rot: [0.05, sx * 0.1, 0] }));
  body.add(new THREE.Mesh(BAG.add(merge(stripe)), mat('gold')));
  // tinted windows (the right door is open)
  const tint = mat({ colour: '#05070a', roughness: 0.05, metalness: 0.3 }, { envMapIntensity: 1.8 });
  const wins = [xform(new THREE.SphereGeometry(1.0, 18, 10, -Math.PI * 0.95, Math.PI * 1.9, Math.PI * 0.2, Math.PI * 0.32), { pos: [0, 1.6, -4.3], scale: [0.98, 0.72, 1.7] })];
  wins.push(box(0.02, 0.5, 2.2, [-1.02, 1.65, -1.2]));
  body.add(new THREE.Mesh(BAG.add(merge(wins)), tint));
  // the open right door: a dark cabin opening, the door slid back, the pintle mount
  const cabin = [box(0.04, 1.2, 1.7, [1.0, 1.35, -1.0])];
  body.add(new THREE.Mesh(BAG.add(merge(cabin)), mat({ colour: '#0a0a0b', roughness: 0.9 })));
  const door = new THREE.Mesh(BAG.add(box(0.05, 1.25, 1.65, [1.06, 1.38, 0.75])), paint);
  body.add(door);
  // skids, engine fairing, fin, stabiliser
  const parts = [];
  for (const sx of [-1, 1]) {
    parts.push(xform(new THREE.CylinderGeometry(0.06, 0.06, 4.6, 8), { pos: [sx * 1.15, 0.08, -1.2], rot: [Math.PI / 2, 0, 0] }));
    parts.push(xform(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 8), { pos: [sx * 1.05, 0.45, -2.6], rot: [0, 0, sx * 0.25] }), xform(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 8), { pos: [sx * 1.05, 0.45, 0.2], rot: [0, 0, sx * 0.25] }));
  }
  parts.push(xform(roundedBox(1.2, 0.6, 3.0, 0.25), { pos: [0, 2.45, -0.4] }));
  parts.push(xform(roundedBox(0.16, 1.6, 0.9, 0.07), { pos: [0, 2.6, 6.2], rot: [-0.35, 0, 0] }));
  parts.push(box(2.6, 0.05, 0.55, [0, 1.95, 5.2]));
  body.add(new THREE.Mesh(BAG.add(merge(parts)), paint));
  // the pintle post at the door's forward edge, and the sill the door gunner sits on (the gunner himself, his K-60 in
  // his hands, is a hostile character placed by the finale); the aft half of the door is where Rook climbs in
  const gunMount = new THREE.Object3D(); gunMount.position.set(1.12, 1.15, -1.8); body.add(gunMount);
  const pintle = new THREE.Mesh(BAG.add(merge([cyl(0.03, 0.03, 0.7, 8, [0, -0.35, 0]), box(0.12, 0.12, 0.12, [0, 0, 0])])), mat('machine'));
  gunMount.add(pintle);
  const gunnerSeat = new THREE.Object3D(); gunnerSeat.position.set(0.95, 0.62, -1.35); body.add(gunnerSeat);
  // rotors
  const rotor = new Rotor({ R: C.rotorR, blades: C.blades, chord: 0.38, twist: 9, colour: '#121314' });
  rotor.group.position.set(0, 2.95, -0.4);
  body.add(rotor.group);
  const tailR = new Rotor({ R: C.tailR, blades: C.tailBlades, chord: 0.2, thick: 0.03, twist: 3, colour: '#1a1b1d' });
  tailR.group.position.set(0.18, 2.75, 6.35);
  tailR.group.rotation.set(0, 0, -Math.PI / 2);
  body.add(tailR.group);
  const tailHit = new THREE.Object3D(); tailHit.position.copy(tailR.group.position); body.add(tailHit);
  // lights: nav points, landing lights and a searchlight as real SpotLights on the roof
  const nav = lightPoints([
    { pos: [-1.0, 1.6, -2.6], colour: '#ff2010', size: 0.3, mode: 0 }, { pos: [1.0, 1.6, -2.6], colour: '#10ff40', size: 0.3, mode: 0 },
    { pos: [0, 2.8, 1.2], colour: '#ff2010', size: 0.45, mode: 1 }, { pos: [-0.5, 0.55, -4.8], colour: '#ffffff', size: 0.9, mode: 0 }, { pos: [0.5, 0.55, -4.8], colour: '#ffffff', size: 0.9, mode: 0 }
  ], { hz: 1.3, time: STORM_U.uTime });
  body.add(nav);
  const landing = new THREE.SpotLight('#fff4e0', 0, 60, 0.55, 0.5, 1.2);
  landing.position.set(0, 0.5, -4.8);
  const landingT = new THREE.Object3D(); landingT.position.set(0, -10, -7); body.add(landingT); landing.target = landingT;
  body.add(landing);
  const search = new THREE.SpotLight('#ffffff', 0, 120, 0.22, 0.35, 1.0);
  search.position.set(0, 0.45, -5.6);
  const searchT = new THREE.Object3D(); searchT.position.set(0, -14, -14); body.add(searchT); search.target = searchT;
  body.add(search);
  // the fake beam the searchlight casts through the rain
  const beam = new THREE.Mesh(BAG.add(new THREE.ConeGeometry(3.2, 1, 20, 1, true).translate(0, -0.5, 0)), BAG.add(new THREE.MeshBasicMaterial({ color: '#d8e4ff', transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
  beam.position.copy(search.position); beam.visible = false;
  body.add(beam);
  return { kind: 'corsair', name: 'CORSAIR', group, body, rotor, tail: tailR, tailHit, door, gunMount, gunnerSeat, landing, search, searchT, beam, nav, rotorR: C.rotorR, hubY: 2.95, hitR: C.hitR };
}

// ---------------------------------------------------------------- the flight controller
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Flies one helicopter model: along a spline ('path'), round a circle ('orbit'), holding a point ('hover'), climbing away
 * ('climb') or under direct control from a script ('free'). Procedural sway is layered on top: bank in turns, roll,
 * pitch and heave sines, hover noise, and a short kick on every wind gust.
 */
export class Heli {
  constructor(model, opts = {}) {
    this.m = model;
    this.id = opts.id || model.name;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.mode = 'free';
    this.t = Math.random() * 100;
    this.rps = opts.rps ?? 0;
    this.rpsTarget = this.rps;
    this.fullRps = model.kind === 'corsair' ? H.CORSAIR.rps : H.WRAITH.rps;
    this.tailMult = model.kind === 'corsair' ? 4.6 : H.WRAITH.tailMult;
    this.kick = 0; this.kickT = 0;
    this.sway = opts.sway ?? 1;
    this.path = null; this.orbitP = null; this.hoverP = null;
    this.quat = new THREE.Quaternion();
    this.prev = new THREE.Vector3();
    this.spinYaw = 0; this.spinRate = 0;   // the crash spin
    this.tilt = 0;                         // a standing roll (the wreck on its side)
    this.visible = true;
    this.onEnd = null;
  }
  place(p, yaw = 0) { this.pos.copy(p); this.prev.copy(p); this.yaw = yaw; this.vel.set(0, 0, 0); return this; }
  /** Fly a CatmullRomCurve3 (TF) at speed m/s (or over `duration` seconds); face along the path. */
  fly(curve, { speed = 20, duration = null, onEnd = null, ease = true } = {}) {
    const len = curve.getLength();
    this.path = { curve, len, s: 0, speed: duration ? len / duration : speed, ease };
    this.mode = 'path'; this.onEnd = onEnd;
    return this;
  }
  /** Circle a centre: radius r at height y, speed v, anticlockwise seen from above when dir is +1, from angle a0. */
  orbit({ r, y, v, dir = 1, a0 = null, centre = new THREE.Vector3(), follow = null }) {
    const a = a0 ?? Math.atan2(-(this.pos.z - centre.z), this.pos.x - centre.x);
    this.orbitP = { r, y, v, dir, a, centre: centre.clone(), follow, laps: 0, a0: a };
    this.mode = 'orbit';
    return this;
  }
  hover(point, yaw = this.yaw) { this.hoverP = { p: point.clone(), yaw, from: this.pos.clone(), k: 0 }; this.mode = 'hover'; return this; }
  climb({ rate = H.CORSAIR_CLIMB, accel = H.CORSAIR_ACCEL_N, dir = new THREE.Vector3(0, 0, -1) } = {}) { this.climbP = { rate, accel, dir: dir.clone().normalize(), v: 0 }; this.mode = 'climb'; return this; }
  spinUp(target = this.fullRps) { this.rpsTarget = target; }
  gust() { this.kickT = H.ORBIT.gustKickT; this.kick = (Math.random() < 0.5 ? -1 : 1) * H.ORBIT.gustKick; }

  step(dt) {
    this.t += dt;
    this.prev.copy(this.pos);
    // rotor speed eases to its target (spin-up takes about 8 s)
    this.rps += Math.max(-dt * 0.6, Math.min(dt * 0.6, this.rpsTarget - this.rps));
    let bank = 0;
    switch (this.mode) {
      case 'path': {
        const P = this.path;
        P.s = Math.min(P.len, P.s + P.speed * dt);
        let u = P.s / P.len;
        // a gentle start: accelerate over the first 8% of the path, then constant speed
        if (P.ease) { const e = 0.08; u = (u < e ? u * u / (2 * e) : u - e / 2) / (1 - e / 2); }
        P.curve.getPointAt(Math.min(1, u), this.pos);
        P.curve.getTangentAt(Math.min(1, u), _v);
        const want = Math.atan2(-_v.x, -_v.z);
        const dy = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
        this.yaw += dy * Math.min(1, dt * 2.5);
        bank = Math.max(-0.4, Math.min(0.4, -dy * 1.5));
        this.pitch = -Math.min(0.12, P.speed / 400);
        if (P.s >= P.len) { this.mode = 'free'; const f = this.onEnd; this.onEnd = null; if (f) f(this); }
        break;
      }
      case 'orbit': {
        const O = this.orbitP;
        const w = O.v / O.r * O.dir;
        O.a += w * dt;
        if (Math.abs(O.a - O.a0) >= Math.PI * 2 * (O.laps + 1)) { O.laps++; G.bus.emit('heli:lap', { id: this.id, laps: O.laps }); }
        const fa = O.follow ? O.follow() : null;
        if (fa !== null) O.a = fa;
        const a = O.a;
        const target = _v.set(O.centre.x + Math.cos(a) * O.r, O.y, O.centre.z - Math.sin(a) * O.r);
        this.pos.lerp(target, Math.min(1, dt * 1.5));
        // heading along the circle: velocity (-sin a, 0, -cos a) times dir
        const hx = -Math.sin(a) * O.dir, hz = -Math.cos(a) * O.dir;
        const want = Math.atan2(-hx, -hz);
        this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 2);
        // bank into the turn: atan(v^2 / (r g)), towards the centre
        bank = Math.atan(O.v * O.v / (O.r * HW.frame.GRAVITY)) * O.dir;
        this.pitch = -0.05;
        break;
      }
      case 'hover': {
        const Hp = this.hoverP;
        Hp.k = Math.min(1, Hp.k + dt * 0.35);
        const k = Hp.k * Hp.k * (3 - 2 * Hp.k);
        const N = H.HOVER_NOISE, t = this.t;
        const n = (ph) => (Math.sin(t * N.f1 * Math.PI * 2 + ph) + Math.sin(t * N.f2 * Math.PI * 2 + ph * 1.7)) * 0.5 * N.amp;
        _v.copy(Hp.from).lerp(Hp.p, k).add(_v2.set(n(0.3), n(1.9), n(4.1)));
        this.pos.lerp(_v, Math.min(1, dt * 3));
        const wantYaw = Hp.yaw + (Math.sin(t * 0.21) * 0.6 + Math.sin(t * 0.53) * 0.4) * N.yaw * HW.DEG;
        this.yaw += Math.atan2(Math.sin(wantYaw - this.yaw), Math.cos(wantYaw - this.yaw)) * Math.min(1, dt * 1.5);
        this.pitch = (1 - k) * 0.12 - 0.02;   // flare as it arrives
        break;
      }
      case 'climb': {
        const C = this.climbP;
        C.v += C.accel * dt;
        this.pos.y += C.rate * dt;
        this.pos.addScaledVector(C.dir, C.v * dt);
        this.pitch = -0.08 - Math.min(0.12, C.v * 0.01);
        break;
      }
      default: break;
    }
    this.bank = bank;
    if (this.spinRate) { this.spinYaw += this.spinRate * dt; }
    this.vel.subVectors(this.pos, this.prev).divideScalar(Math.max(dt, 1e-4));
    // sway: roll, pitch, heave sines and the gust kick
    const O = H.ORBIT, s = this.sway, t = this.t;
    if (this.kickT > 0) this.kickT -= dt;
    const kick = this.kickT > 0 ? this.kick * Math.sin((1 - this.kickT / O.gustKickT) * Math.PI) * HW.DEG : 0;
    this.roll = (this.tilt || 0) + bank + (Math.sin(t * O.rollHz * Math.PI * 2) * O.roll * HW.DEG + kick) * s;
    this.pitchSway = Math.sin(t * O.pitchHz * Math.PI * 2 + 1.3) * O.pitch * HW.DEG * s;
    this.heave = Math.sin(t * O.heaveHz * Math.PI * 2 + 0.4) * O.heave * s;
    this.apply();
  }
  /** Write the pose to the model (and remember its orientation for the riders). */
  apply() {
    const g = this.m.group;
    g.position.set(this.pos.x, this.pos.y + (this.heave || 0), this.pos.z);
    _e.set(this.pitch + (this.pitchSway || 0), this.yaw + this.spinYaw, -this.roll, 'YXZ');
    g.quaternion.setFromEuler(_e);
    this.quat.copy(g.quaternion);
    g.visible = this.visible;
  }
  /** Per frame: rotors and lights. */
  frame(dt, nvg = false) {
    this.m.rotor.rps = this.rps;
    this.m.tail.rps = this.rps * this.tailMult;
    if (!this.tailGone) this.m.tail.spin(dt); else this.m.tail.group.visible = false;
    this.m.rotor.spin(dt);
    if (this.m.ir) this.m.ir.visible = nvg;
  }
  /** Model-frame point to TF. */
  toWorld(local, out = new THREE.Vector3()) { this.m.group.updateMatrixWorld(); return out.copy(local).applyMatrix4(this.m.body.matrixWorld); }
  /** The main rotor hub in TF. */
  hub(out = new THREE.Vector3()) { return this.m.rotor.group.getWorldPosition(out); }
  /** Velocity at a point riding the helicopter (TF), for rounds fired from its door. */
  pointVelocity(out = new THREE.Vector3()) { return out.copy(this.vel); }
  /** Height above the roof (TF y). */
  get altitude() { return this.pos.y; }
  dispose() { this.m.group.removeFromParent(); }
}
