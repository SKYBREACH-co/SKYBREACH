// C-190 Atlas: fictional military transport. Local frame: nose at -Z, origin at the cargo floor centre.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG } from '../config.js';
import { loftSections, latheZ, airfoil, airfoilSection, merge, box, cyl, xform, roundedBox } from './geom.js';
import { makeGlow, makeDustBeam, makeLabel } from '../textures.js';
import { clamp, lerp, easeInOut, DEG, mulberry32 } from '../utils.js';

const T = CONFIG.transport;

function roundRectSection(cx, cy, hw, hh, r, z, n = 40) {
  // closed loop, starting at the bottom centre, going towards +X (right) first
  const pts = [];
  r = Math.min(r, hw * 0.98, hh * 0.98);
  const corners = [[hw - r, -hh + r, -Math.PI / 2], [hw - r, hh - r, 0], [-hw + r, hh - r, Math.PI / 2], [-hw + r, -hh + r, Math.PI]];
  const per = n / 4;
  for (let k = 0; k < 4; k++) {
    const [ox, oy, a0] = corners[k];
    for (let i = 0; i < per; i++) {
      const a = a0 + (i / (per - 1)) * (Math.PI / 2);
      pts.push(new THREE.Vector3(cx + ox + Math.cos(a) * r, cy + oy + Math.sin(a) * r, z));
    }
  }
  return pts;
}

export function buildTransport() {
  const group = new THREE.Group(); group.name = 'transport';
  const rng = mulberry32(190);
  const mats = {
    paint: new THREE.MeshStandardMaterial({ color: '#3A3F44', roughness: 0.8, metalness: 0.1, side: THREE.DoubleSide }),
    paintOut: new THREE.MeshStandardMaterial({ color: '#3A3F44', roughness: 0.8, metalness: 0.1 }),
    formation: new THREE.MeshBasicMaterial({ color: new THREE.Color('#38FF8A').multiplyScalar(2.2) }),
    floor: new THREE.MeshStandardMaterial({ color: '#5B6066', roughness: 0.6, metalness: 0.7 }),
    webbing: new THREE.MeshStandardMaterial({ color: '#7A1E1E', roughness: 0.95, metalness: 0 }),
    frame: new THREE.MeshStandardMaterial({ color: '#4A5058', roughness: 0.7, metalness: 0.5 }),
    lining: new THREE.MeshStandardMaterial({ color: '#3B4148', roughness: 0.9, metalness: 0.1, side: THREE.BackSide }),
    metal: new THREE.MeshStandardMaterial({ color: '#8A9098', roughness: 0.35, metalness: 0.9 }),
    locker: new THREE.MeshStandardMaterial({ color: '#4B5320', roughness: 0.7, metalness: 0.3 }),
    crate: new THREE.MeshStandardMaterial({ color: '#5C5236', roughness: 0.85, metalness: 0 }),
    net: new THREE.LineBasicMaterial({ color: '#2A2A22' }),
    redStrip: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.05, 0.03) }),
    windowGlass: new THREE.MeshStandardMaterial({ color: '#0A1020', roughness: 0.1, emissive: new THREE.Color('#2A3C66'), emissiveIntensity: 0.5 }),
    yellow: new THREE.MeshStandardMaterial({ color: '#E8C02A', roughness: 0.6 }),
    tableTop: new THREE.MeshStandardMaterial({ color: '#10161C', roughness: 0.4, metalness: 0.6, emissive: new THREE.Color('#0C3A4A'), emissiveIntensity: 0.6 }),
    holo: new THREE.LineBasicMaterial({ color: new THREE.Color('#56D8FF').multiplyScalar(1.6), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }),
    lampOff: new THREE.MeshStandardMaterial({ color: '#202020', roughness: 0.3 }),
    red: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.15, 0.1) }),
    green: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 5, 0.6) })
  };

  // ---------------- Hull: closed loft from the nose to the ramp hinge, open shell over the cargo opening
  const hullGeos = [];
  {
    const secs = [];
    const zs = [];
    for (let i = 0; i <= 10; i++) zs.push(lerp(-24, -16, 1 - Math.pow(1 - i / 10, 1.8)));
    for (let z = -15; z <= 10; z += 2.5) zs.push(z);
    for (const z of zs) {
      let hw = 3.0, hh = 2.75, cy = 1.85, r = 1.2;
      if (z < -16) {
        const t = (-16 - z) / 8;
        const k = Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.4)));
        hw = Math.max(0.05, 3.0 * k); hh = Math.max(0.05, 2.75 * k); cy = 1.85 - 0.5 * t * t; r = Math.min(1.2 + t * 1.5, Math.min(hw, hh) * 0.98);
      }
      if (z > 6) { const s = (z - 6) / 14; cy += 2.5 * s * s; hw -= 1.6 * Math.pow(s, 1.5); hh -= 1.5 * Math.pow(s, 1.5); }
      secs.push(roundRectSection(0, cy, hw, hh, r, z));
    }
    hullGeos.push(loftSections(secs, { closedLoop: true, flipWinding: true }));
    // aft open shell (sides and top) from z 10 to 20
    const aft = [];
    for (let i = 0; i <= 8; i++) {
      const z = lerp(10, 20, i / 8);
      const s = (z - 6) / 14;
      const cy = 1.85 + 2.5 * s * s, hw = 3.0 - 1.6 * Math.pow(s, 1.5), hh = 2.75 - 1.5 * Math.pow(s, 1.5);
      const full = roundRectSection(0, cy, hw, hh, 1.2, z, 40);
      // keep points above the opening line
      const cut = lerp(0.2, cy + hh * 0.1, Math.pow(i / 8, 0.8));
      const kept = [];
      // walk from the right-hand side up and over to the left-hand side (indices 10..30 cover right side, top, left side)
      for (let k = 6; k <= 34; k++) { const p = full[k].clone(); p.y = Math.max(p.y, cut); kept.push(p); }
      aft.push(kept);
    }
    hullGeos.push(loftSections(aft, { closedLoop: false, flipWinding: true }));
  }
  const hull = new THREE.Mesh(merge(hullGeos), mats.paint);
  hull.castShadow = true; hull.receiveShadow = true;
  group.add(hull);

  // cockpit windows
  {
    const gs = [];
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) gs.push(xform(new THREE.PlaneGeometry(0.7, 0.45), { pos: [side * (0.55 + i * 0.62), 3.55 - i * 0.06, -20.35 + i * 0.5], rot: [-0.55, side * (0.25 + i * 0.35), 0] }));
    group.add(new THREE.Mesh(merge(gs), mats.windowGlass));
  }

  // ---------------- Wing (high, on top), engines, T-tail
  const wingGeos = [];
  const af = airfoil(20, 0.13, 0.03, 0.4);
  for (const side of [1, -1]) {
    const secs = [];
    for (let i = 0; i <= 6; i++) {
      const s = i / 6, span = lerp(0.5, 25, s);
      const zle = -5.5 + Math.tan(25 * DEG) * (span - 0.5) * 0.9;
      secs.push(airfoilSection(af, new THREE.Vector3(side * span, 5.6 - Math.tan(3 * DEG) * span, zle), lerp(7, 2.8, s), 0));
    }
    wingGeos.push(loftSections(secs, { closedLoop: true, capEnd: true, flipWinding: side > 0 }));
  }
  // wing-body fairing on top
  wingGeos.push(xform(new THREE.SphereGeometry(1, 20, 10), { pos: [0, 4.6, -2], scale: [2.2, 1.1, 6.5] }));
  // engines (4 turbofans slung below the wing)
  const engineFans = [];
  for (const ex of [-14, -8, 8, 14]) {
    const span = Math.abs(ex);
    const wy = 5.6 - Math.tan(3 * DEG) * span;
    const zle = -5.5 + Math.tan(25 * DEG) * (span - 0.5) * 0.9;
    const cy = wy - 1.5, cz = zle - 1.6;
    wingGeos.push(xform(latheZ([[0.82, -2.6], [0.9, -2.2], [0.92, -1.0], [0.85, 1.4], [0.62, 2.4], [0.5, 2.5]], 24), { pos: [ex, cy, cz] }));
    wingGeos.push(box(0.3, 1.2, 3.4, [ex, cy + 0.9, cz + 0.6]));
    engineFans.push(new THREE.Vector3(ex, cy, cz - 2.4));
  }
  // T-tail: fin from z +12 and the tailplane on top
  {
    const afs = airfoil(20, 0.11, 0, 0.4);
    const secs = [];
    for (let i = 0; i <= 5; i++) {
      const s = i / 5, y = lerp(4.6, 12.9, s);
      secs.push(airfoilSection(afs, new THREE.Vector3(0, y, 12 + Math.tan(35 * DEG) * (y - 4.6)), lerp(7, 4, s), 0, new THREE.Vector3(1, 0, 0)));
    }
    wingGeos.push(loftSections(secs, { closedLoop: true, capEnd: true }));
    const aft = airfoil(18, 0.1, 0, 0.4);
    for (const side of [1, -1]) {
      const ts = [];
      for (let i = 0; i <= 4; i++) {
        const s = i / 4, span = lerp(0, 9, s);
        ts.push(airfoilSection(aft, new THREE.Vector3(side * span, 12.9 + 0.2, 17.2 + Math.tan(25 * DEG) * span), lerp(3.6, 2.0, s), 0));
      }
      wingGeos.push(loftSections(ts, { closedLoop: true, capEnd: true, flipWinding: side > 0 }));
    }
  }
  const wings = new THREE.Mesh(merge(wingGeos), mats.paintOut);
  wings.castShadow = true;
  group.add(wings);
  // spinning engine fans (dark discs) for a hint of life
  const fanMat = new THREE.MeshStandardMaterial({ color: '#222428', roughness: 0.5, metalness: 0.8 });
  const fanGeo = new THREE.CircleGeometry(0.8, 18);
  const fans = engineFans.map((p) => { const m = new THREE.Mesh(fanGeo, fanMat); m.position.copy(p); m.rotation.y = Math.PI; group.add(m); return m; });

  // formation light strips and nav lights
  const glow = makeGlow(64);
  const formGeos = [];
  for (const side of [-1, 1]) {
    formGeos.push(box(0.04, 0.08, 1.6, [side * 3.02, 3.6, -12]));
    formGeos.push(box(0.04, 0.08, 1.6, [side * 3.02, 3.6, 2]));
    formGeos.push(box(0.04, 0.08, 1.2, [side * 2.2, 6.2, 16]));
    formGeos.push(box(1.4, 0.04, 0.08, [side * 24.2, 4.35, 6.4]));
  }
  formGeos.push(box(0.04, 1.6, 0.08, [0.3, 9.5, 17]));
  formGeos.push(box(0.04, 1.6, 0.08, [-0.3, 9.5, 17]));
  group.add(new THREE.Mesh(merge(formGeos), mats.formation));
  const navs = [];
  for (const [p, c] of [[[-25.1, 4.3, 7.8], new THREE.Color(3, 0.15, 0.1)], [[25.1, 4.3, 7.8], new THREE.Color(0.1, 3, 0.25)], [[0, 13.1, 21.5], new THREE.Color(2.4, 2.4, 2.4)]]) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.position.set(p[0], p[1], p[2]); s.scale.setScalar(1.4); group.add(s); navs.push(s);
  }

  // ---------------- Cargo bay interior
  const bay = new THREE.Group(); bay.name = 'cargoBay';
  group.add(bay);
  // floor with rollers
  const floor = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.2, 20.2), mats.floor);
  floor.position.set(0, -0.1, 0); floor.receiveShadow = true;
  bay.add(floor);
  // inner lining box (back faces visible from inside)
  // open towards the ramp: the +Z face (group 4) gets an invisible material (groups only apply with a material array)
  const noFace = new THREE.MeshBasicMaterial({ visible: false });
  const lining = new THREE.Mesh(new THREE.BoxGeometry(5.7, 4.1, 20.4), [mats.lining, mats.lining, mats.lining, mats.lining, noFace, mats.lining]);
  lining.position.set(0, 2.05, -0.15);
  lining.receiveShadow = true;
  bay.add(lining);
  // instanced fuselage frames every 0.5 m
  {
    const fg = merge([box(0.12, 3.9, 0.1, [-2.78, 1.95, 0]), box(0.12, 3.9, 0.1, [2.78, 1.95, 0]), box(5.5, 0.14, 0.1, [0, 3.98, 0]),
      xform(new THREE.BoxGeometry(0.9, 0.12, 0.1), { pos: [-2.4, 3.65, 0], rot: [0, 0, 0.75] }), xform(new THREE.BoxGeometry(0.9, 0.12, 0.1), { pos: [2.4, 3.65, 0], rot: [0, 0, -0.75] })]);
    const count = 41;
    const im = new THREE.InstancedMesh(fg, mats.frame, count);
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) { m.makeTranslation(0, 0, -10 + i * 0.5); im.setMatrixAt(i, m); }
    im.receiveShadow = true;
    bay.add(im);
  }
  // rollers (two rows) and tie-down rings
  {
    const rg = xform(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8), { rot: [0, 0, Math.PI / 2] });
    const n = 2 * 38;
    const im = new THREE.InstancedMesh(rg, mats.metal, n);
    const m = new THREE.Matrix4();
    let k = 0;
    for (const x of [-1.3, 1.3]) for (let i = 0; i < 38; i++) { m.makeTranslation(x, 0.03, -9.5 + i * 0.5); im.setMatrixAt(k++, m); }
    bay.add(im);
    const tg = new THREE.TorusGeometry(0.05, 0.012, 6, 12).rotateX(Math.PI / 2);
    const tn = 3 * 10;
    const ti = new THREE.InstancedMesh(tg, mats.metal, tn);
    k = 0;
    for (const x of [-2.1, 0, 2.1]) for (let i = 0; i < 10; i++) { m.makeTranslation(x, 0.012, -9 + i * 2); ti.setMatrixAt(k++, m); }
    bay.add(ti);
  }
  // red webbing troop seats along both walls (x = +-2.5, every 0.6 m from z -8 to +6)
  const seatSpots = [];
  {
    const pan = new THREE.BoxGeometry(0.5, 0.05, 0.42);
    const back = new THREE.BoxGeometry(0.5, 0.62, 0.03);
    const zs = [];
    for (let z = -8; z <= 6.001; z += 0.6) zs.push(z);
    const n = zs.length * 2;
    const ip = new THREE.InstancedMesh(pan, mats.webbing, n), ib = new THREE.InstancedMesh(back, mats.webbing, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    let k = 0;
    for (const side of [-1, 1]) for (const z of zs) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), side < 0 ? -Math.PI / 2 : Math.PI / 2);
      p.set(side * 2.5, 0.46, z); m.compose(p, q, s); ip.setMatrixAt(k, m);
      p.set(side * 2.72, 0.85, z); m.compose(p, q, s); ib.setMatrixAt(k, m);
      seatSpots.push({ pos: new THREE.Vector3(side * 2.42, 0, z), yaw: side < 0 ? -Math.PI / 2 : Math.PI / 2, side });
      k++;
    }
    bay.add(ip, ib);
    // seat frame tube
    for (const side of [-1, 1]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 14.6, 6), mats.metal); t.rotation.x = Math.PI / 2; t.position.set(side * 2.27, 0.47, -1); bay.add(t); }
  }
  // overhead static-line cables, with loose straps hanging off them that sway with the airframe
  for (const x of [-1.1, 1.1]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 19.5, 5), mats.metal); c.rotation.x = Math.PI / 2; c.position.set(x, 3.6, 0); bay.add(c); }
  const straps = [];
  {
    const sg = new THREE.BoxGeometry(0.035, 0.62, 0.006).translate(0, -0.31, 0);
    const hook = new THREE.BoxGeometry(0.03, 0.06, 0.02).translate(0, -0.64, 0);
    const geo = merge([sg, hook]);
    const pts = [[-1.1, -6.5], [-1.1, -3.2], [-1.1, 0.7], [-1.1, 4.1], [1.1, -5.1], [1.1, -1.4], [1.1, 2.6], [1.1, 6.2]];
    pts.forEach(([x, z], i) => {
      const m = new THREE.Mesh(geo, mats.webbing);
      m.position.set(x, 3.59, z);
      m.userData.phase = i * 1.7; m.userData.len = 0.8 + (i % 3) * 0.2;
      m.scale.y = m.userData.len;
      bay.add(m); straps.push(m);
    });
  }
  // pallets of crates with cargo nets near the front bulkhead
  {
    const gs = [];
    for (let i = 0; i < 3; i++) {
      const x = -1.4 + i * 1.4;
      gs.push(box(1.2, 0.12, 1.6, [x, 0.06, -9.0]));
      gs.push(roundedBox(1.1, 0.7 + rng() * 0.5, 1.4, 0.03).translate(x, 0.5, -9.0));
      if (i !== 1) gs.push(roundedBox(0.7, 0.5, 0.7, 0.02).translate(x + 0.1, 1.15, -9.1));
    }
    bay.add(new THREE.Mesh(merge(gs), mats.crate));
    const pts = [];
    for (let i = 0; i <= 12; i++) { const x = -2 + i * (4 / 12); pts.push(x, 0.1, -8.18, x, 1.5, -8.18); }
    for (let j = 0; j <= 6; j++) { const y = 0.1 + j * 0.23; pts.push(-2, y, -8.18, 2, y, -8.18); }
    const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    bay.add(new THREE.LineSegments(ng, mats.net));
  }
  // gear lockers (the loadout UI)
  const lockers = [];
  for (const [x, z] of T.LOCKERS) {
    const lg = new THREE.Group();
    lg.position.set(x, 0, z);
    const body = new THREE.Mesh(roundedBox(0.55, 2.0, 0.9, 0.02), mats.locker);
    body.position.y = 1.0; lg.add(body);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.85, 0.85), mats.locker);
    door.position.set(-Math.sign(x) * 0.285, 1.0, 0); lg.add(door);
    const lbl = makeLabel('GEAR', '#E8C02A', 'rgba(0,0,0,0)', 40);
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3 / lbl.aspect), new THREE.MeshBasicMaterial({ map: lbl.texture, transparent: true }));
    tag.position.set(-Math.sign(x) * 0.3, 1.7, 0); tag.rotation.y = -Math.sign(x) * Math.PI / 2; lg.add(tag);
    bay.add(lg);
    lockers.push({ group: lg, pos: new THREE.Vector3(x - Math.sign(x) * 0.7, 0, z) });
  }
  // READY marker at the ramp hinge
  const ready = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.7).rotateX(-Math.PI / 2), mats.yellow);
  ready.position.set(T.READY_MARKER[0], 0.012, T.READY_MARKER[2]);
  bay.add(ready);
  {
    const lbl = makeLabel('READY', '#111111', 'rgba(0,0,0,0)', 64, '900 {px}px Impact, "Arial Black", sans-serif');
    const t = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0 / lbl.aspect).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: lbl.texture, transparent: true, depthWrite: false }));
    t.position.set(T.READY_MARKER[0], 0.016, T.READY_MARKER[2]); t.rotation.y = Math.PI;
    bay.add(t);
  }
  // small round side windows
  {
    const gs = [];
    for (const side of [-1, 1]) for (const z of [-7, -3.5, 0, 3.5, 7]) gs.push(xform(new THREE.CircleGeometry(0.14, 16), { pos: [side * 2.83, 2.4, z], rot: [0, -side * Math.PI / 2, 0] }));
    bay.add(new THREE.Mesh(merge(gs), mats.windowGlass));
  }
  // red tactical lighting: emissive strips, 4 point lights, dust beams
  const redLights = [];
  {
    const gs = [];
    for (const x of [-1.9, 1.9]) gs.push(box(0.06, 0.03, 18, [x, 3.92, 0]));
    bay.add(new THREE.Mesh(merge(gs), mats.redStrip));
    for (const z of [-7, -2, 3, 7.5]) {
      const l = new THREE.PointLight(0xFF2A18, 7, 9, 2);
      l.position.set(0, 3.5, z);
      bay.add(l); redLights.push(l);
    }
    const beamTex = makeDustBeam();
    const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, color: new THREE.Color(0.9, 0.12, 0.06), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    for (const z of [-7, -2, 3]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 3.5, 20, 1, true), beamMat);
      cone.position.set(0, 1.95, z);
      bay.add(cone);
    }
  }
  // jump lights by the ramp
  const jump = { red: [], green: [], lights: [] };
  for (const [x, y, z] of T.JUMP_LIGHTS) {
    const housing = new THREE.Mesh(roundedBox(0.18, 0.42, 0.12, 0.02), mats.frame);
    housing.position.set(x, y, z);
    bay.add(housing);
    const r = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), mats.lampOff);
    r.position.set(x, y + 0.1, z - 0.06); bay.add(r); jump.red.push(r);
    const g = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), mats.lampOff);
    g.position.set(x, y - 0.1, z - 0.06); bay.add(g); jump.green.push(g);
    const pl = new THREE.PointLight(0xFF0000, 0, 7, 2);
    pl.position.set(x, y, z - 0.3); bay.add(pl); jump.lights.push(pl);
  }
  // holo briefing table with a hologram 1.2 m above
  const table = new THREE.Group();
  table.position.set(T.TABLE[0], T.TABLE[1], T.TABLE[2]);
  table.add(new THREE.Mesh(roundedBox(1.6, 0.08, 1.0, 0.02).translate(0, 0.9, 0), mats.tableTop));
  table.add(new THREE.Mesh(box(1.3, 0.86, 0.7, [0, 0.43, 0]), mats.frame));
  const holo = new THREE.Group();
  holo.position.set(0, 1.35, 0);
  {
    // simplified airliner in light lines, scale 1:40
    const lines = [];
    const k = 1 / 40;
    const ring = (z, r, cy) => { for (let i = 0; i < 16; i++) { const a0 = i / 16 * Math.PI * 2, a1 = (i + 1) / 16 * Math.PI * 2; lines.push(Math.sin(a0) * r * k, (cy + Math.cos(a0) * r) * k, z * k, Math.sin(a1) * r * k, (cy + Math.cos(a1) * r) * k, z * k); } };
    for (let z = -30; z <= 30; z += 5) {
      const t1 = z < -25 ? Math.sqrt(1 - Math.pow((-25 - z) / 7, 2.2)) : z > 18 ? 1 - 0.85 * Math.pow((z - 18) / 14, 1.4) : 1;
      ring(z, 2.95 * Math.max(t1, 0.1), z > 18 ? 1.8 * Math.pow((z - 18) / 14, 1.6) : 0);
    }
    for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) lines.push(Math.sin(a) * 2.95 * k, Math.cos(a) * 2.95 * k, -25 * k, Math.sin(a) * 2.95 * k, Math.cos(a) * 2.95 * k, 18 * k);
    for (const s of [1, -1]) {
      lines.push(s * 2.6 * k, -1.2 * k, -7 * k, s * 31 * k, 1.8 * k, 11.4 * k, s * 31 * k, 1.8 * k, 11.4 * k, s * 31 * k, 1.8 * k, 13.6 * k, s * 31 * k, 1.8 * k, 13.6 * k, s * 2.6 * k, -1.2 * k, 3.5 * k);
      lines.push(s * 1.6 * k, 0.9 * k, 24 * k, s * 11.2 * k, 1.75 * k, 30.3 * k, s * 11.2 * k, 1.75 * k, 30.3 * k, s * 11.2 * k, 1.75 * k, 32.3 * k);
    }
    lines.push(0, 2.6 * k, 22 * k, 0, 12 * k, 30 * k, 0, 12 * k, 30 * k, 0, 12 * k, 32.4 * k, 0, 12 * k, 32.4 * k, 0, 2.6 * k, 31 * k);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    holo.add(new THREE.LineSegments(g, mats.holo));
    const grid = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color('#56D8FF'), transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false }));
    grid.position.y = -0.4;
    holo.add(grid);
  }
  // hologram markers: hijackers, cockpit, hatch, grapple points (lit by briefing cues)
  const markerGeo = new THREE.SphereGeometry(0.018, 8, 6);
  const mkMarker = (x, y, z, colour) => { const m = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0 })); m.position.set(x / 40, y / 40, z / 40); holo.add(m); return m; };
  const markers = {
    hijackers: [[0, 0, 15], [1, 0, 6], [-1, 0, 4], [0, 0, -1.6], [1, 0, -7], [-0.9, 0, -13.7], [1.3, 0, -20], [0.8, 0, -26], [-2, 0, 13.5], [-1.3, 0, -18]].map(([x, y, z]) => mkMarker(x, y, z, new THREE.Color(4, 0.2, 0.15))),
    cockpit: [mkMarker(0, 0.5, -29.5, new THREE.Color(4, 2.4, 0.4))],
    hatch: [mkMarker(0, 3.0, 14, new THREE.Color(0.3, 4, 0.6))],
    grapple: [[0, 3, -10], [0, 3, 2], [0, 3, 18], [0, 3.2, 22.5]].map(([x, y, z]) => mkMarker(x, y, z, new THREE.Color(4, 1.6, 0.2)))
  };
  table.add(holo);
  bay.add(table);

  // ---------------- Ramp and upper tail door
  const ramp = new THREE.Group();
  ramp.position.set(0, 0, 10);
  {
    const plate = new THREE.Mesh(box(4.5, 0.18, 6.0, [0, -0.09, 3.0]), mats.floor);
    plate.receiveShadow = true; plate.castShadow = true;
    ramp.add(plate);
    const stripes = new THREE.Mesh(box(4.4, 0.01, 0.12, [0, 0.005, 5.85]), mats.yellow);
    ramp.add(stripes);
    for (const s of [-1, 1]) ramp.add(new THREE.Mesh(box(0.08, 0.3, 6.0, [s * 2.2, 0.1, 3.0]), mats.frame));
  }
  group.add(ramp);
  const door = new THREE.Group();
  door.position.set(0, 4.0, 10);
  {
    const panel = new THREE.Mesh(box(5.0, 0.12, 3.2, [0, 0, 1.6]), mats.paint);
    panel.castShadow = true;
    door.add(panel);
  }
  group.add(door);

  // ---------------- State and API
  const state = { ramp: 0, door: 0, jump: 'off', t: 0, lightning: 0, drift: 0, drifting: false };
  const transport = {
    group, bay, mats, seatSpots, lockers, table, holo, markers, ramp, door, redLights, navs, fans, straps, state, jumpLights: jump.lights,
    readyPos: new THREE.Vector3(T.READY_MARKER[0], 0, T.READY_MARKER[2]),
    // t: 0 closed .. 1 open (ramp level). The door starts 1 s before the ramp: callers pass separate values.
    setRamp(t) {
      state.ramp = clamp(t, 0, 1);
      ramp.rotation.x = -T.RAMP_CLOSED_DEG * DEG * (1 - easeInOut(state.ramp));
    },
    setDoor(t) {
      state.door = clamp(t, 0, 1);
      // closed: tilted 20 degrees down towards the ramp; open: swung 80 degrees up into the tail
      door.rotation.x = lerp(20, 20 - T.DOOR_OPEN_DEG, easeInOut(state.door)) * DEG;
    },
    setJumpLight(s) {
      state.jump = s;
      for (const r of jump.red) r.material = s === 'red' ? mats.red : mats.lampOff;
      for (const g of jump.green) g.material = s === 'green' ? mats.green : mats.lampOff;
      for (const l of jump.lights) { l.color.set(s === 'green' ? 0x22FF44 : 0xFF1010); l.intensity = s === 'off' ? 0 : 10; }
    },
    setMarkers(kind, on, count) {
      const list = markers[kind];
      if (!list) return;
      list.forEach((m, i) => { m.material.opacity = on && (count === undefined || i < count) ? 1 : 0; });
    },
    /** Start or reset the slow pull-ahead that begins at the green light. */
    setDrift(on) { state.drifting = on; if (!on) state.drift = 0; },
    driftVelocity(out) { return out.set(0, 0, state.drifting ? -T.DRIFT_SPEED : 0); },
    setInteriorLights(k) { for (const l of redLights) l.intensity = 7 * k; mats.redStrip.color.setRGB(1.6 * k, 0.05 * k, 0.03 * k); },
    worldPos(local, out) { return out.copy(local).applyMatrix4(group.matrixWorld); },
    toLocal(world, out) { return out.copy(world).applyMatrix4(_inv.copy(group.matrixWorld).invert()); },
    update(dt) {
      state.t += dt;
      // after the green light the transport slowly pulls ahead, so a late jump meets the airliner lower
      if (state.drifting) state.drift += T.DRIFT_SPEED * dt;
      group.position.set(T.POS[0], T.POS[1] + Math.sin(state.t * T.BOB_FREQ * Math.PI * 2) * T.BOB, T.POS[2] - state.drift);
      group.rotation.set(Math.sin(state.t * 0.31) * 0.004, 0, Math.sin(state.t * 0.23) * 0.01);
      group.updateMatrixWorld(true);
      // keep the rain out of the bay until the ramp opens, then let it blow in over the last few metres
      const env = G.world.env;
      if (env && env.setRainShelter) {
        const p = group.position, B = T.BAY;
        _smin.set(p.x - B.x - 0.1, p.y - 0.3, p.z + B.zMin - 0.5);
        _smax.set(p.x + B.x + 0.1, p.y + B.h + 0.2, p.z + T.EXIT_Z + 0.5);
        env.setRainShelter(_smin, _smax, state.ramp > 0.05 ? p.z + B.zMax - state.ramp * 5 : p.z + T.EXIT_Z + 1);
      }
      holo.rotation.y += dt * 0.35;
      for (const f of fans) f.rotation.z += dt * 30;
      for (const m of straps) {
        const ph = m.userData.phase, k = 1 + state.ramp * 2.5;
        m.rotation.x = (Math.sin(state.t * 1.3 + ph) * 0.06 + Math.sin(state.t * 3.1 + ph * 2) * 0.02) * k + state.ramp * 0.12;
        m.rotation.z = Math.sin(state.t * 0.9 + ph * 1.3) * 0.08 * k;
      }
      // storm lightning through the small windows
      const fl = G.world.env ? G.world.env.flashLevel : 0;
      mats.windowGlass.emissiveIntensity = 0.5 + fl * 8;
    }
  };
  transport.setRamp(0);
  transport.setDoor(0);
  transport.setJumpLight('off');
  transport.update(0);
  return transport;
}
const _inv = new THREE.Matrix4();
const _smin = new THREE.Vector3(), _smax = new THREE.Vector3();
