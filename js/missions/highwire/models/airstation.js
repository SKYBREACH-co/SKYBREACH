// Port Calder Air Station, the Mission 2 lobby: a rain-soaked concrete apron at night by the harbour, two raised pads
// for Wraith 1 and Wraith 2, floodlight masts, blue edge lights, a windsock and an operations hut with a beacon, and a
// lit hangar whose open doors face the helicopters, with the gear lockers, the mission table and a wall screen of
// Halcyon Tower. Built in the station frame (paths.js: origin on Wraith 1's pad, the helicopters facing -Z).
import * as THREE from 'three';
import { HW } from '../config.js';
import { AIR_STATION } from '../paths.js';
import { BAG, mat, basic, canvas, canvasTex, lightPoints, textCanvas } from './kit.js';
import { merge, roundedBox, xform } from '../../../models/geom.js';
import { STORM_U } from '../systems/storm.js';

const L = HW.lobby;
const box = (w, h, d, pos, rot) => xform(new THREE.BoxGeometry(w, h, d), { pos, rot });
const rbox = (w, h, d, r, pos, rot) => xform(roundedBox(w, h, d, r, 1), { pos, rot });
const cyl = (rt, rb, h, pos, rot, seg = 12) => xform(new THREE.CylinderGeometry(rt, rb, h, seg), { pos, rot });

/** Concrete: slab joints every 5 m, tyre marks, oil stains; the roughness map pools water in the low spots. */
function concreteMaps() {
  const S = 512, c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#5a5c5e'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 3000; i++) { const v = 70 + Math.random() * 40; g.fillStyle = `rgba(${v},${v},${v + 2},0.25)`; g.fillRect(Math.random() * S, Math.random() * S, 2 + Math.random() * 3, 2 + Math.random() * 3); }
  for (let i = 0; i < 14; i++) { const x = Math.random() * S, y = Math.random() * S, r = 10 + Math.random() * 40; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(20,20,22,0.35)'); gr.addColorStop(1, 'rgba(20,20,22,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  g.strokeStyle = 'rgba(25,25,27,0.9)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 1); g.lineTo(S, 1); g.moveTo(1, 0); g.lineTo(1, S); g.stroke();
  const r = canvas(256, 256), h = r.getContext('2d');
  h.fillStyle = '#9a9a9a'; h.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9; i++) { const x = Math.random() * 256, y = Math.random() * 256, rr = 14 + Math.random() * 40; const gr = h.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(18,18,18,1)'); gr.addColorStop(0.7, 'rgba(18,18,18,0.8)'); gr.addColorStop(1, 'rgba(18,18,18,0)'); h.fillStyle = gr; h.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
  return { map: canvasTex(c, { repeat: [1, 1] }), rough: canvasTex(r, { srgb: false, repeat: [1, 1] }) };
}
/** A helipad's markings: a yellow circle, a white H and the pad's name. */
function padTexture(name) {
  const S = 512, c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#3a3c3f'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#d8b22c'; g.lineWidth = 18; g.beginPath(); g.arc(S / 2, S / 2, S * 0.4, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#e8e8e4'; g.font = '900 230px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', S / 2, S / 2 + 8);
  g.font = '700 36px Arial, sans-serif'; g.fillStyle = '#d8b22c'; g.fillText(name, S / 2, S * 0.83);
  g.strokeStyle = '#e8e8e4'; g.lineWidth = 8; g.strokeRect(8, 8, S - 16, S - 16);
  return canvasTex(c);
}
/** The hangar's wall screen: Halcyon Tower in elevation with the roof, the Sky Lounge and the vault marked. */
function towerScreen() {
  const W = 1024, H = 512, c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#04121a'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(25,211,197,0.18)'; g.lineWidth = 1;
  for (let x = 0; x < W; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y < H; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.strokeStyle = '#19D3C5'; g.lineWidth = 3; g.strokeRect(420, 60, 180, 440);
  for (let y = 60; y < 500; y += 14) { g.globalAlpha = 0.25; g.beginPath(); g.moveTo(420, y); g.lineTo(600, y); g.stroke(); }
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(255,80,60,0.55)'; g.fillRect(422, 98, 176, 30);
  g.fillStyle = 'rgba(255,200,60,0.55)'; g.fillRect(422, 130, 176, 14);
  g.fillStyle = '#19D3C5'; g.fillRect(470, 40, 80, 18);
  g.font = '700 26px monospace'; g.fillStyle = '#bff6f0'; g.textAlign = 'left';
  g.fillText('HALCYON TOWER · 64 FLOORS · 268.8 M', 30, 40);
  g.fillText('ROOF / HELIPAD', 640, 56); g.fillText('F60-61 SKY LOUNGE · 96 HOSTAGES', 640, 118); g.fillText('F59 VAULT', 640, 142);
  g.fillStyle = '#ff6a50'; g.fillText('STAIRS RIGGED BELOW F60', 640, 180);
  g.fillStyle = '#bff6f0'; g.fillText('OPERATION HIGHWIRE', 30, 480);
  return canvasTex(c);
}
/** The mission table's top: a plan of the roof. */
function tableTop() {
  const S = 512, c = canvas(S, S / 2), g = c.getContext('2d');
  g.fillStyle = '#071a20'; g.fillRect(0, 0, S, S / 2);
  g.strokeStyle = '#19D3C5'; g.lineWidth = 3;
  g.beginPath(); const cx = S / 2, cy = S / 4, h = 100, ch = 20;
  g.moveTo(cx - h + ch, cy - h); g.lineTo(cx + h - ch, cy - h); g.lineTo(cx + h, cy - h + ch); g.lineTo(cx + h, cy + h - ch); g.lineTo(cx + h - ch, cy + h); g.lineTo(cx - h + ch, cy + h); g.lineTo(cx - h, cy + h - ch); g.lineTo(cx - h, cy - h + ch); g.closePath(); g.stroke();
  g.beginPath(); g.arc(cx, cy, 52, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#ffcf4a'; g.font = '700 22px monospace'; g.textAlign = 'center'; g.fillText('MISSION SETUP', cx, 26);
  for (const [x, y] of [[cx + 80, cy - 80], [cx - 85, cy], [cx + 70, cy + 75], [cx, cy - 52]]) { g.fillStyle = '#ff4a3a'; g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); }
  return canvasTex(c);
}

/**
 * Build the air station. Returns { group (the station frame, in TF), obstacles ([{ min: [x, z], max: [x, z] }]),
 * floorAt(x, z), lockers ([{ x, z }]), table ({ x, z }), shelter ({ object, half }), lights, update(dt) }.
 */
export function buildAirStation() {
  const group = new THREE.Group(); group.name = 'airStation';
  group.position.copy(AIR_STATION.origin); group.rotation.y = AIR_STATION.yaw;
  const obstacles = [];
  const block = (x0, x1, z0, z1) => obstacles.push({ min: [Math.min(x0, x1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(z0, z1)] });

  // ---------------------------------------------------------------- the apron and the pads
  const A = L.APRON, aw = A.x[1] - A.x[0], ad = A.z[1] - A.z[0];
  const cm = concreteMaps();
  cm.map.repeat.set(aw / 5, ad / 5); cm.rough.repeat.set(aw / 14, ad / 14);
  const apronM = mat({ colour: '#ffffff', roughness: 0.55, metalness: 0 }, { map: cm.map, roughnessMap: cm.rough, wet: true });
  const apron = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(aw, ad).rotateX(-Math.PI / 2)), apronM);
  apron.position.set((A.x[0] + A.x[1]) / 2, 0.02, (A.z[0] + A.z[1]) / 2);
  apron.receiveShadow = true;
  group.add(apron);
  const padSide = mat({ colour: '#4a4c4f', roughness: 0.8 }, { wet: true });
  for (const [id, p] of Object.entries(L.PADS)) {
    const pad = new THREE.Mesh(BAG.add(new THREE.BoxGeometry(16, 0.2, 16)), [padSide, padSide, mat({ colour: '#ffffff', roughness: 0.5 }, { map: padTexture(id === 'wraith1' ? 'WRAITH 1' : 'WRAITH 2'), wet: true }), padSide, padSide, padSide]);
    pad.position.set(p[0], 0.1, p[2]);
    pad.receiveShadow = true;
    group.add(pad);
  }
  // yellow taxi lines from the hangar to each pad, and a hold line
  const lines = [];
  for (const p of Object.values(L.PADS)) lines.push(box(0.3, 0.01, 30, [p[0], 0.035, 23]));
  lines.push(box(60, 0.01, 0.3, [12, 0.035, 34]));
  const lineMesh = new THREE.Mesh(BAG.add(merge(lines)), mat({ colour: '#c9a22a', roughness: 0.6 }, { wet: true }));
  group.add(lineMesh);

  // ---------------------------------------------------------------- the hangar
  const Hg = L.HANGAR, hx0 = Hg.x[0], hx1 = Hg.x[1], hz0 = Hg.z[0], hz1 = Hg.z[1], hh = Hg.h;
  const corr = canvas(64, 256), cg = corr.getContext('2d');
  for (let x = 0; x < 64; x++) { const v = 150 + Math.round(40 * Math.sin(x / 64 * Math.PI * 4)); cg.fillStyle = `rgb(${v},${v + 4},${v + 8})`; cg.fillRect(x, 0, 1, 256); }
  const corrT = canvasTex(corr, { repeat: [20, 1] });
  const wallM = mat({ colour: '#5d646b', roughness: 0.55, metalness: 0.6 }, { map: corrT, wet: true });
  const inWallM = mat({ colour: '#80878e', roughness: 0.7, metalness: 0.4 }, { map: corrT });
  const walls = [
    box(0.4, hh, hz1 - hz0, [hx0, hh / 2, (hz0 + hz1) / 2]), box(0.4, hh, hz1 - hz0, [hx1, hh / 2, (hz0 + hz1) / 2]),
    box(hx1 - hx0, hh, 0.4, [(hx0 + hx1) / 2, hh / 2, hz1]),
    box(Hg.door[0] - hx0, hh, 0.4, [(hx0 + Hg.door[0]) / 2, hh / 2, hz0]), box(hx1 - Hg.door[1], hh, 0.4, [(Hg.door[1] + hx1) / 2, hh / 2, hz0]),
    box(Hg.door[1] - Hg.door[0], hh - 10.5, 0.4, [0, (hh + 10.5) / 2, hz0])
  ];
  const wallMesh = new THREE.Mesh(BAG.add(merge(walls)), wallM);
  wallMesh.castShadow = true; wallMesh.receiveShadow = true;
  group.add(wallMesh);
  // the inner skin (lighter, dry) a little inside the outer walls
  const inner = [box(0.05, hh, hz1 - hz0, [hx0 + 0.25, hh / 2, (hz0 + hz1) / 2]), box(0.05, hh, hz1 - hz0, [hx1 - 0.25, hh / 2, (hz0 + hz1) / 2]), box(hx1 - hx0, hh, 0.05, [(hx0 + hx1) / 2, hh / 2, hz1 - 0.25])];
  group.add(new THREE.Mesh(BAG.add(merge(inner)), inWallM));
  // the roof: a shallow pitch with steel trusses under it
  const roof = new THREE.Mesh(BAG.add(merge([box(hx1 - hx0 + 1.5, 0.3, (hz1 - hz0) / 2 + 1, [hx0 + (hx1 - hx0) / 2, hh + 0.9, hz0 + (hz1 - hz0) * 0.25], [0.07, 0, 0]), box(hx1 - hx0 + 1.5, 0.3, (hz1 - hz0) / 2 + 1, [hx0 + (hx1 - hx0) / 2, hh + 0.9, hz0 + (hz1 - hz0) * 0.75], [-0.07, 0, 0])])), wallM);
  roof.castShadow = true;
  group.add(roof);
  const truss = [];
  for (let z = hz0 + 3; z < hz1; z += 5) { truss.push(box(hx1 - hx0, 0.3, 0.25, [0, hh - 0.4, z])); for (let x = hx0 + 2; x < hx1; x += 4) truss.push(box(0.12, 1.4, 0.12, [x, hh - 1.1, z], [0, 0, (x % 8 < 4 ? 1 : -1) * 0.6])); }
  group.add(new THREE.Mesh(BAG.add(merge(truss)), mat({ colour: '#3b4046', roughness: 0.6, metalness: 0.7 })));
  // the floor: sealed concrete, dry, a yellow safety line round the walls
  const hfloor = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(hx1 - hx0, hz1 - hz0).rotateX(-Math.PI / 2)), mat({ colour: '#6a6e72', roughness: 0.35, metalness: 0.05 }));
  hfloor.position.set(0, 0.03, (hz0 + hz1) / 2); hfloor.receiveShadow = true;
  group.add(hfloor);
  const safety = [box(hx1 - hx0 - 3, 0.005, 0.15, [0, 0.04, hz0 + 1.5]), box(hx1 - hx0 - 3, 0.005, 0.15, [0, 0.04, hz1 - 1.5]), box(0.15, 0.005, hz1 - hz0 - 3, [hx0 + 1.5, 0.04, (hz0 + hz1) / 2]), box(0.15, 0.005, hz1 - hz0 - 3, [hx1 - 1.5, 0.04, (hz0 + hz1) / 2])];
  group.add(new THREE.Mesh(BAG.add(merge(safety)), mat({ colour: '#d4a92a', roughness: 0.5 })));
  // strip lights and two real lights (warm work light, a cool fill)
  const strips = [];
  for (const x of [-14, 0, 14]) strips.push(box(0.4, 0.15, hz1 - hz0 - 6, [x, hh - 1.0, (hz0 + hz1) / 2]));
  group.add(new THREE.Mesh(BAG.add(merge(strips)), basic(new THREE.Color(3.2, 3.0, 2.6), { toneMapped: false })));
  const warm = new THREE.PointLight('#ffe2b8', 60, 42, 1.3); warm.position.set(-6, hh - 2, hz0 + 14); group.add(warm);
  const cool = new THREE.PointLight('#c8dcff', 35, 40, 1.3); cool.position.set(8, hh - 2, hz0 + 22); group.add(cool);
  block(hx0 - 0.3, hx0 + 0.4, hz0, hz1); block(hx1 - 0.4, hx1 + 0.3, hz0, hz1); block(hx0, hx1, hz1 - 0.4, hz1 + 0.3);
  block(hx0, Hg.door[0], hz0 - 0.3, hz0 + 0.3); block(Hg.door[1], hx1, hz0 - 0.3, hz0 + 0.3);

  // ---------------------------------------------------------------- inside: gear lockers, the mission table, the wall screen, kit
  const lockerParts = [], lockerTrim = [], lockers = [];
  for (const [x, z] of L.LOCKERS) {
    const face = x < 0 ? 1 : -1;
    lockerParts.push(rbox(0.65, 2.0, 0.9, 0.02, [x, 1.0, z]));
    for (const dz of [-0.22, 0.22]) lockerTrim.push(box(0.02, 1.8, 0.4, [x + face * 0.33, 1.02, z + dz]), box(0.03, 0.12, 0.03, [x + face * 0.35, 1.1, z + dz * 0.4]));
    lockerTrim.push(box(0.02, 0.1, 0.3, [x + face * 0.34, 1.75, z]));
    lockers.push({ x: x + face * 0.9, z });
    block(x - 0.35, x + 0.35, z - 0.48, z + 0.48);
  }
  group.add(new THREE.Mesh(BAG.add(merge(lockerParts)), mat({ colour: '#4c555d', roughness: 0.45, metalness: 0.7 })));
  group.add(new THREE.Mesh(BAG.add(merge(lockerTrim)), mat({ colour: '#20262b', roughness: 0.6, metalness: 0.5 })));
  const lockerTags = [];
  for (const [x, z] of L.LOCKERS) lockerTags.push(box(0.01, 0.06, 0.2, [x + (x < 0 ? 0.36 : -0.36), 1.75, z]));
  group.add(new THREE.Mesh(BAG.add(merge(lockerTags)), basic(new THREE.Color(2.2, 0.9, 0.2), { toneMapped: false })));
  const T = L.TABLE;
  const table = new THREE.Mesh(BAG.add(merge([rbox(2.6, 0.08, 1.4, 0.02, [T[0], 0.92, T[2]]), box(0.1, 0.9, 0.1, [T[0] - 1.1, 0.45, T[2] - 0.55]), box(0.1, 0.9, 0.1, [T[0] + 1.1, 0.45, T[2] - 0.55]), box(0.1, 0.9, 0.1, [T[0] - 1.1, 0.45, T[2] + 0.55]), box(0.1, 0.9, 0.1, [T[0] + 1.1, 0.45, T[2] + 0.55])])), mat({ colour: '#2c3136', roughness: 0.5, metalness: 0.6 }));
  group.add(table);
  const top = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(2.4, 1.2).rotateX(-Math.PI / 2)), basic('#ffffff', { map: tableTop(), toneMapped: false }));
  top.position.set(T[0], 0.965, T[2]); top.material.color.setScalar(1.4);
  group.add(top);
  block(T[0] - 1.35, T[0] + 1.35, T[2] - 0.75, T[2] + 0.75);
  const scr = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(9, 4.5)), basic('#ffffff', { map: towerScreen(), toneMapped: false }));
  scr.position.set(0, 5.2, hz1 - 0.35); scr.rotation.y = Math.PI; scr.material.color.setScalar(1.2);
  group.add(scr);
  group.add(new THREE.Mesh(BAG.add(box(9.4, 4.9, 0.15, [0, 5.2, hz1 - 0.25])), mat({ colour: '#15181b', roughness: 0.4, metalness: 0.5 })));
  // crates, a rifle rack and rope bags
  const crates = [];
  for (const [x, z, s] of [[-16, 62, 1.2], [-14.6, 62.3, 1.0], [-15.4, 62, 0.8], [15, 64, 1.3], [16.6, 64.2, 1.1], [12, 44, 1.0]]) {
    crates.push(rbox(s * 1.6, s, s, 0.03, [x, s / 2 + (s === 0.8 ? 1.2 : 0), z]));
    block(x - s * 0.8, x + s * 0.8, z - s / 2, z + s / 2);
  }
  group.add(new THREE.Mesh(BAG.add(merge(crates)), mat({ colour: '#4b5338', roughness: 0.8 })));
  const rack = [box(3, 0.08, 0.3, [-8, 1.6, hz1 - 0.8]), box(3, 0.08, 0.3, [-8, 0.6, hz1 - 0.8])];
  for (let i = 0; i < 8; i++) rack.push(box(0.05, 1.05, 0.06, [-9.3 + i * 0.37, 1.1, hz1 - 0.7], [0.12, 0, 0]));
  group.add(new THREE.Mesh(BAG.add(merge(rack)), mat({ colour: '#1d1f22', roughness: 0.6, metalness: 0.5 })));
  const bags = [];
  for (const [x, z] of [[8, 66], [9.2, 66.3], [10.4, 66]]) bags.push(xform(new THREE.CylinderGeometry(0.35, 0.4, 0.9, 12), { pos: [x, 0.45, z] }));
  group.add(new THREE.Mesh(BAG.add(merge(bags)), mat({ colour: '#2f3426', roughness: 0.9 })));
  block(7.5, 10.9, 65.5, 66.8); block(-9.6, -6.4, hz1 - 1.1, hz1);

  // ---------------------------------------------------------------- outside: the ops hut, masts, fence, carts, windsock
  const ops = [box(10, 5, 8, [-37, 2.5, 18]), box(10.6, 0.3, 8.6, [-37, 5.15, 18])];
  group.add(new THREE.Mesh(BAG.add(merge(ops)), mat({ colour: '#5a5e62', roughness: 0.7, metalness: 0.2 }, { wet: true })));
  const opsWin = [];
  for (let i = 0; i < 4; i++) opsWin.push(box(1.6, 1.1, 0.05, [-40.5 + i * 2.3, 3, 13.97]));
  group.add(new THREE.Mesh(BAG.add(merge(opsWin)), basic(new THREE.Color(1.4, 1.25, 0.9), { toneMapped: false })));
  block(-42, -32, 14, 22);
  // floodlight masts (two real SpotLights on the helicopters)
  const masts = [], heads = [], glows = [];
  for (const [x, z] of [[-42, -48], [66, -48], [-42, 30], [66, 30]]) {
    masts.push(cyl(0.18, 0.25, 18, [x, 9, z]), box(2.2, 0.6, 0.5, [x, 18.2, z]));
    heads.push(box(2.0, 0.08, 0.4, [x, 17.85, z + (z < 0 ? 0.1 : -0.1)]));
    for (const dx of [-0.7, 0, 0.7]) glows.push({ pos: [x + dx, 17.8, z + (z < 0 ? 0.3 : -0.3)], colour: '#fff1d6', size: 2.4, mode: 0 });
    block(x - 0.3, x + 0.3, z - 0.3, z + 0.3);
  }
  group.add(new THREE.Mesh(BAG.add(merge(masts)), mat({ colour: '#4a4f54', roughness: 0.6, metalness: 0.6 }, { wet: true })));
  group.add(new THREE.Mesh(BAG.add(merge(heads)), basic(new THREE.Color(4, 3.7, 3.2), { toneMapped: false })));
  const spots = [];
  for (const [x, z, tx] of [[-42, 30, 0], [66, -48, 24]]) {
    const s = new THREE.SpotLight('#fff0d8', 2600, 120, 0.42, 0.6, 1.6);
    s.position.set(x, 18, z); s.target.position.set(tx, 0, 0);
    group.add(s, s.target);
    spots.push(s);
  }
  // blue edge lights round the apron, the rotating beacon on the ops hut, red obstruction lights on the hangar
  const pts = [...glows];
  for (let x = A.x[0]; x <= A.x[1]; x += 7) { pts.push({ pos: [x, 0.25, A.z[0]], colour: '#3a6dff', size: 0.5, mode: 0 }); if (x < -26 || x > 26) pts.push({ pos: [x, 0.25, A.z[1]], colour: '#3a6dff', size: 0.5, mode: 0 }); }
  for (let z = A.z[0]; z <= A.z[1]; z += 7) { pts.push({ pos: [A.x[0], 0.25, z], colour: '#3a6dff', size: 0.5, mode: 0 }); pts.push({ pos: [A.x[1], 0.25, z], colour: '#3a6dff', size: 0.5, mode: 0 }); }
  pts.push({ pos: [-37, 5.9, 18], colour: '#46ff8a', colour2: '#ffffff', size: 1.6, mode: 2 });
  for (const x of [hx0, hx1]) pts.push({ pos: [x, hh + 1.2, hz0], colour: '#ff2010', size: 0.7, mode: 1 });
  group.add(lightPoints(pts, { hz: 0.5, time: STORM_U.uTime }));
  // the perimeter fence along the far sides: posts and a see-through chain-link panel
  const fenceC = canvas(64, 64), fg = fenceC.getContext('2d');
  fg.strokeStyle = 'rgba(160,166,170,0.9)'; fg.lineWidth = 3;
  fg.beginPath(); fg.moveTo(0, 0); fg.lineTo(64, 64); fg.moveTo(64, 0); fg.lineTo(0, 64); fg.stroke();
  const fenceT = canvasTex(fenceC, { repeat: [1, 1] });
  const fenceM = mat({ colour: '#9aa0a4', roughness: 0.5, metalness: 0.7 }, { map: fenceT, alphaTest: 0.4, transparent: false, side: THREE.DoubleSide });
  const fx0 = A.x[0] - 6, fx1 = A.x[1] + 6, fz0 = A.z[0] - 6;
  const fence = [];
  const panel = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const g = new THREE.PlaneGeometry(len, 2.4);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.12 / 8, uv.getY(i) * 2.4 / 0.12 / 8);
    return xform(g, { pos: [(x0 + x1) / 2, 1.2, (z0 + z1) / 2], rot: [0, -Math.atan2(z1 - z0, x1 - x0), 0] });
  };
  fence.push(panel(fx0, fz0, fx1, fz0), panel(fx1, fz0, fx1, A.z[1] + 10), panel(fx0, fz0, fx0, A.z[1] - 10));
  group.add(new THREE.Mesh(BAG.add(merge(fence)), fenceM));
  const posts = [];
  for (let x = fx0; x <= fx1; x += 4) posts.push(cyl(0.04, 0.04, 2.5, [x, 1.25, fz0], null, 6));
  for (let z = fz0; z <= A.z[1] + 10; z += 4) posts.push(cyl(0.04, 0.04, 2.5, [fx1, 1.25, z], null, 6));
  for (let z = fz0; z <= A.z[1] - 10; z += 4) posts.push(cyl(0.04, 0.04, 2.5, [fx0, 1.25, z], null, 6));
  group.add(new THREE.Mesh(BAG.add(merge(posts)), mat({ colour: '#6a7074', roughness: 0.5, metalness: 0.7 }, { wet: true })));
  // ground power carts and chocks by each pad, a fuel bowser, traffic cones
  const carts = [], hi = [];
  for (const p of Object.values(L.PADS)) {
    carts.push(rbox(1.2, 0.9, 1.8, 0.06, [p[0] + 4.2, 0.65, p[2] + 3]), cyl(0.22, 0.22, 0.15, [p[0] + 3.6, 0.22, p[2] + 2.3], [0, 0, Math.PI / 2], 10), cyl(0.22, 0.22, 0.15, [p[0] + 4.8, 0.22, p[2] + 2.3], [0, 0, Math.PI / 2], 10));
    hi.push(box(0.4, 0.15, 0.25, [p[0] - 1.2, 0.28, p[2] - 3.9]), box(0.4, 0.15, 0.25, [p[0] + 1.2, 0.28, p[2] - 3.9]));
    block(p[0] + 3.5, p[0] + 4.9, p[2] + 2, p[2] + 4);
  }
  group.add(new THREE.Mesh(BAG.add(merge(carts)), mat({ colour: '#c9a22a', roughness: 0.5, metalness: 0.3 }, { wet: true })));
  group.add(new THREE.Mesh(BAG.add(merge(hi)), mat({ colour: '#d8d2c4', roughness: 0.6 }, { wet: true })));
  const bowser = [rbox(2.4, 2.4, 7, 0.1, [52, 1.6, 22]), rbox(2.4, 1.8, 2.2, 0.1, [52, 1.4, 17.4])];
  group.add(new THREE.Mesh(BAG.add(merge(bowser)), mat({ colour: '#7a1e1e', roughness: 0.45, metalness: 0.3 }, { wet: true })));
  block(50.6, 53.4, 16, 25.6);
  const cones = [];
  for (const [x, z] of [[-9, -12], [-9, 12], [9, -12], [33, -12], [33, 12]]) cones.push(xform(new THREE.ConeGeometry(0.2, 0.6, 10), { pos: [x, 0.32, z] }));
  group.add(new THREE.Mesh(BAG.add(merge(cones)), mat({ colour: '#ff5a1e', roughness: 0.5 }, { wet: true })));
  // the windsock: a mast and a cone of orange and white bands that swings to the wind and droops when it falls
  const sockPole = new THREE.Mesh(BAG.add(cyl(0.06, 0.08, 7, [-40, 3.5, -46], null, 8)), mat({ colour: '#9a9ea2', roughness: 0.5, metalness: 0.6 }));
  group.add(sockPole);
  const sockPivot = new THREE.Group(); sockPivot.position.set(-40, 7, -46); group.add(sockPivot);
  const sockC = canvas(64, 8), sg = sockC.getContext('2d');
  for (let i = 0; i < 5; i++) { sg.fillStyle = i % 2 ? '#f2f2ee' : '#ff5a14'; sg.fillRect(i * 64 / 5, 0, 64 / 5 + 1, 8); }
  const sock = new THREE.Mesh(BAG.add(new THREE.CylinderGeometry(0.45, 0.22, 3, 14, 1, true).rotateZ(Math.PI / 2).translate(1.5, 0, 0)), mat({ colour: '#ffffff', roughness: 0.7 }, { map: canvasTex(sockC), side: THREE.DoubleSide }));
  sockPivot.add(sock);
  // a station sign on the hangar
  const sign = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(14, 1.6)), basic('#ffffff', { map: canvasTex(textCanvas('PORT CALDER AIR STATION', { w: 1024, h: 120, font: '800 74px Arial, sans-serif', colour: '#e8eef2' })), transparent: true, toneMapped: false }));
  sign.position.set(0, hh - 1.5, hz0 - 0.25); sign.rotation.y = Math.PI; sign.material.color.setScalar(0.9);
  group.add(sign);
  // rain shelter: the hangar (a box at its centre)
  const shelterObj = new THREE.Object3D(); shelterObj.position.set(0, hh / 2, (hz0 + hz1) / 2); group.add(shelterObj);
  const shelter = { object: shelterObj, half: new THREE.Vector3((hx1 - hx0) / 2, hh / 2 + 0.5, (hz1 - hz0) / 2) };

  group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  let sockYaw = 0;
  const _w = new THREE.Vector3();
  return {
    group, obstacles, lockers, shelter, lights: [warm, cool, ...spots],
    table: { x: T[0], z: T[2] },
    /** The floor's height in the station frame: the pads are raised 0.2 m. */
    floorAt(x, z) {
      for (const p of Object.values(L.PADS)) if (Math.abs(x - p[0]) < 8 && Math.abs(z - p[2]) < 8) return 0.2;
      return 0;
    },
    /** Inside the hangar (station frame)? */
    inHangar(x, z) { return x > hx0 && x < hx1 && z > hz0 && z < hz1; },
    update(dt, storm) {
      if (!group.visible) return;
      // the windsock: the wind in the station frame
      storm.windAt(group.position, _w);
      const c = Math.cos(-AIR_STATION.yaw), s = Math.sin(-AIR_STATION.yaw);
      const lx = _w.x * c + _w.z * s, lz = -_w.x * s + _w.z * c;
      const want = Math.atan2(-lz, lx);
      sockYaw += Math.atan2(Math.sin(want - sockYaw), Math.cos(want - sockYaw)) * Math.min(1, dt * 1.5);
      sockPivot.rotation.set(0, sockYaw, -Math.max(0, 0.9 - Math.hypot(lx, lz) / 18) - Math.sin(performance.now() * 0.006) * 0.03);
    }
  };
}
