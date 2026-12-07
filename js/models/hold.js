// The C-190's cargo hold, dressed after photographs of real transport holds: a curved hull lined with quilted
// insulation between the frames, pipes and cable runs along the upper walls, an anti-slip panelled floor with roller
// tracks and tie-down pockets, red-webbing troop seats along both walls, wall stowage by the ramp, ramp actuators
// and the padded underside of the upper door. The aircraft itself stays a fictional design.
// Transport-local frame: nose at -Z, origin at the cargo floor centre, ramp hinge at z = +10.
import * as THREE from 'three';
import { merge, box, cyl, xform, roundedBox, tint } from './geom.js';
import { makeQuilt, makeCargoFloor, makeWebbing, makeLabel, makePanelNormal } from '../textures.js';

const Z0 = -10.3, Z1 = 10.0;           // the lined hold, front bulkhead to ramp hinge
const WALL = 2.86, ARC_C = [1.75, 3.0], ARC_R = 1.1;   // the cross-section: walls, a rounded shoulder, a flat ceiling
const FRAME_DEPTH = 0.115;             // how far the frames stand in from the lining

/** The hold's cross-section from the left floor edge, up and over, to the right floor edge: points, inward normals, arc length. */
function profile() {
  const half = [[2.80, 0], [2.85, 0.35], [WALL, 1.0], [WALL, 2.0], [WALL, ARC_C[1]]];
  for (let i = 1; i <= 9; i++) { const a = (i / 9) * Math.PI / 2; half.push([ARC_C[0] + Math.cos(a) * ARC_R, ARC_C[1] + Math.sin(a) * ARC_R]); }
  half.push([0.9, 4.1]);
  const pts = [...half.map(([x, y]) => [-x, y]), [0, 4.1], ...half.slice().reverse()];
  const out = pts.map(([x, y]) => new THREE.Vector2(x, y));
  // inward normals from the neighbours (the curve runs anticlockwise seen from the front, so inward is the tangent turned right)
  const nrm = out.map((p, i) => {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    const t = new THREE.Vector2().subVectors(b, a).normalize();
    return new THREE.Vector2(t.y, -t.x);
  });
  const s = [0]; for (let i = 1; i < out.length; i++) s.push(s[i - 1] + out[i].distanceTo(out[i - 1]));
  return { pts: out, nrm, s };
}

/** A rectangular section swept along the profile: offsets a..b along the inward normal, z0..z1 along the hold. */
function sweepRect(P, a, b, z0, z1, from = 0, to = P.pts.length - 1) {
  const pos = [], idx = [];
  const ring = (p, n) => [[p.x + n.x * a, p.y + n.y * a, z0], [p.x + n.x * b, p.y + n.y * b, z0], [p.x + n.x * b, p.y + n.y * b, z1], [p.x + n.x * a, p.y + n.y * a, z1]];
  for (let i = from; i <= to; i++) for (const v of ring(P.pts[i], P.nrm[i])) pos.push(...v);
  for (let i = 0; i < to - from; i++) for (let k = 0; k < 4; k++) {
    const a0 = i * 4 + k, a1 = i * 4 + ((k + 1) % 4), b0 = a0 + 4, b1 = a1 + 4;
    idx.push(a0, b0, a1, a1, b0, b1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** A straight tube between two points. */
function tube(r, a, b, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  g.applyQuaternion(q);
  const m = A.clone().add(B).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}

/**
 * Build the hold into bay (a Group in transport space) and dress the ramp and door groups.
 * Returns { mats, update(rampAngle), seatRows } for transport.js.
 */
export function buildHold(bay, ramp, door, redStripMat) {
  const P = profile();
  const quilt = makeQuilt('#7C7B62');
  const quiltDoor = makeQuilt('#8E918A', 256, 31);
  const floorTex = makeCargoFloor();
  const web = makeWebbing(), webPan = makeWebbing(128, '#8E1F1C', 0.36);
  const mats = {
    lining: new THREE.MeshStandardMaterial({ map: quilt.map, normalMap: quilt.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.95, metalness: 0 }),
    doorLining: new THREE.MeshStandardMaterial({ map: quiltDoor.map, normalMap: quiltDoor.normalMap, roughness: 0.95, metalness: 0 }),
    frame: new THREE.MeshStandardMaterial({ color: '#4E534A', roughness: 0.7, metalness: 0.3 }),
    floor: new THREE.MeshStandardMaterial({ map: floorTex.map, normalMap: floorTex.normalMap, roughness: 0.8, metalness: 0.35 }),
    under: new THREE.MeshStandardMaterial({ color: '#2A2E33', roughness: 0.8, metalness: 0.4 }),
    metal: new THREE.MeshStandardMaterial({ color: '#9AA0A6', roughness: 0.35, metalness: 0.85 }),
    kit: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 }),
    webbing: new THREE.MeshStandardMaterial({ map: web, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, metalness: 0 }),
    webbingPan: new THREE.MeshStandardMaterial({ map: webPan, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, metalness: 0 }),
    bulkhead: new THREE.MeshStandardMaterial({ color: '#4F5550', roughness: 0.75, metalness: 0.3, normalMap: makePanelNormal(256, 3, 4, [2, 2]) })
  };

  // The red lamps alone leave the walls black: a faint red bounce on every hold surface (scaled with the lamps by
  // setLight) keeps the textures readable without the cost of more lights.
  const BOUNCE = [[mats.lining, 0.85, quilt.map], [mats.doorLining, 0.8, quiltDoor.map], [mats.floor, 0.5, floorTex.map], [mats.webbing, 0.5, web],
    [mats.webbingPan, 0.5, webPan], [mats.frame, 0.05], [mats.bulkhead, 0.05], [mats.kit, 0.04], [mats.metal, 0.03], [mats.under, 0.03]];
  for (const [m, , map] of BOUNCE) { m.emissive = new THREE.Color('#FF2A18'); if (map) m.emissiveMap = map; }

  // ---------------- the lining: the profile swept from the front bulkhead to the ramp hinge, UVs in metres
  {
    const pos = [], nor = [], uv = [], idx = [];
    const n = P.pts.length;
    for (const z of [Z0, Z1]) for (let i = 0; i < n; i++) {
      pos.push(P.pts[i].x, P.pts[i].y, z); nor.push(P.nrm[i].x, P.nrm[i].y, 0); uv.push(P.s[i], z);
    }
    for (let i = 0; i < n - 1; i++) { const a = i, b = i + 1, c = n + i, d = n + i + 1; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    // the winding must face inwards: check one triangle against its normal and flip if needed
    const t0 = new THREE.Vector3(...pos.slice(0, 3)), t1 = new THREE.Vector3(...pos.slice(3, 6)), t2 = new THREE.Vector3(...pos.slice(n * 3, n * 3 + 3));
    const fn = new THREE.Vector3().crossVectors(t1.clone().sub(t0), t2.clone().sub(t0));
    if (fn.dot(new THREE.Vector3(nor[0], nor[1], 0)) < 0) { for (let i = 0; i < idx.length; i += 3) { const k = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = k; } g.setIndex(idx); }
    const lining = new THREE.Mesh(g, mats.lining);
    lining.receiveShadow = true;
    bay.add(lining);
  }

  // ---------------- frames every metre: a web and an inner flange following the profile (one instanced mesh)
  {
    const g = merge([sweepRect(P, 0.004, FRAME_DEPTH - 0.014, -0.02, 0.02), sweepRect(P, FRAME_DEPTH - 0.014, FRAME_DEPTH, -0.045, 0.045)]);
    const count = 21;
    const im = new THREE.InstancedMesh(g, mats.frame, count);
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) { m.makeTranslation(0, 0, -10 + i); im.setMatrixAt(i, m); }
    im.receiveShadow = true;
    bay.add(im);
  }

  // ---------------- pipe and cable runs along the upper walls, a big air duct in each shoulder, clamps at the frames
  const metal = [], kit = [];
  const len = Z1 - Z0 - 0.2, zc = (Z0 + Z1) / 2;
  const run = (r, x, y, colour, seg = 8) => kit.push(tint(cyl(r, r, len, seg, [x, y, zc], [Math.PI / 2, 0, 0]), colour));
  for (const s of [-1, 1]) {
    run(0.018, s * 2.71, 2.62, s > 0 ? '#B8902A' : '#2F5D8A');   // hydraulics (right) and the oxygen line (left)
    run(0.022, s * 2.70, 2.72, '#A6ACB2');
    run(0.034, s * 2.68, 2.86, '#18191B', 10);                     // a bundled cable loom
    run(0.012, s * 2.72, 2.52, s > 0 ? '#7A8A3A' : '#B8902A', 6);
    // the duct in the shoulder, standing clear of the frames
    const a = Math.PI / 4, ax = ARC_C[0] + Math.cos(a) * ARC_R, ay = ARC_C[1] + Math.sin(a) * ARC_R, d = FRAME_DEPTH + 0.1;
    run(0.09, s * (ax - Math.cos(a) * d), ay - Math.sin(a) * d, '#8C9094', 14);
    // clamps on every second frame, the vertical feeds by the ramp
    for (let i = 0; i < 21; i++) kit.push(tint(box(0.05, 0.42, 0.025, [s * 2.725, 2.69, -10 + i]), '#3A3E42'));
    kit.push(tint(cyl(0.02, 0.02, 2.3, 8, [s * 2.72, 1.45, 9.55]), '#B8902A'));
    kit.push(tint(cyl(0.014, 0.014, 2.3, 6, [s * 2.71, 1.45, 9.7]), '#A6ACB2'));
  }
  // the ceiling spine: an air and light duct down the middle, lamp housings at the red lights
  kit.push(tint(roundedBox(0.5, 0.12, len, 0.03).translate(0, 4.1 - FRAME_DEPTH - 0.07, zc), '#7E8286'));
  for (const z of [-7, -2, 3, 7.5]) kit.push(tint(roundedBox(0.3, 0.06, 0.62, 0.02).translate(0, 3.88, z), '#2A2C2F'));
  const lamps = [];
  for (const z of [-7, -2, 3, 7.5]) lamps.push(box(0.16, 0.01, 0.42, [0, 3.852, z]));
  bay.add(new THREE.Mesh(merge(lamps), redStripMat));

  // ---------------- the floor: anti-slip panels (1 m texture tiles) on a structural base, roller tracks either side
  {
    const base = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.2, Z1 - Z0), mats.under);
    base.position.set(0, -0.101, zc);
    bay.add(base);
    const g = new THREE.PlaneGeometry(5.6, Z1 - Z0).rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5.6 + 0.2, uv.getY(i) * (Z1 - Z0));
    const top = new THREE.Mesh(g, mats.floor);
    top.position.set(0, 0, zc);
    top.receiveShadow = true;
    bay.add(top);
    for (const x of [-1.3, 1.3]) for (const d of [-0.13, 0.13]) metal.push(box(0.025, 0.05, Z1 - Z0 - 0.4, [x + d, 0.025, zc]));
  }
  const rollers = (group, zFrom, zTo) => {
    const rg = xform(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 8), { rot: [0, 0, Math.PI / 2] });
    const zs = []; for (let z = zFrom; z <= zTo; z += 0.25) zs.push(z);
    const im = new THREE.InstancedMesh(rg, mats.metal, zs.length * 2);
    const m = new THREE.Matrix4(); let k = 0;
    for (const x of [-1.3, 1.3]) for (const z of zs) { m.makeTranslation(x, 0.032, z); im.setMatrixAt(k++, m); }
    group.add(im);
  };
  rollers(bay, Z0 + 0.4, Z1 - 0.3);

  // ---------------- troop seats: red webbing pans and backs on aluminium tube frames, seats every 0.6 m (z -8 .. 6)
  const seatRows = { z0: -8.3, z1: 6.3 };
  {
    const L = seatRows.z1 - seatRows.z0, zm = (seatRows.z0 + seatRows.z1) / 2;
    const webGeos = [], panGeos = [];
    for (const s of [-1, 1]) {
      // pan: three strips across with a little sag in the middle; UVs in half-metres (one webbing tile)
      const xs = [2.27, 2.5, 2.74], ys = [0.47, 0.445, 0.47];
      const pos = [], uv = [], idx = [];
      for (const z of [seatRows.z0, seatRows.z1]) for (let i = 0; i < 3; i++) { pos.push(s * xs[i], ys[i], z); uv.push(xs[i] / 0.5, z / 0.5); }
      for (let i = 0; i < 2; i++) idx.push(i, i + 1, 3 + i, i + 1, 4 + i, 3 + i);
      const pan = new THREE.BufferGeometry();
      pan.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pan.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); pan.setIndex(idx); pan.computeVertexNormals();
      panGeos.push(pan.toNonIndexed());
      // back: hung from the top rail against the wall
      const back = new THREE.PlaneGeometry(L, 0.72);
      const buv = back.attributes.uv; for (let i = 0; i < buv.count; i++) buv.setXY(i, buv.getX(i) * L / 0.5, buv.getY(i) * 0.72 / 0.5);
      webGeos.push(xform(back, { pos: [s * 2.76, 0.86, zm], rot: [0, -s * Math.PI / 2, 0] }));
      // rails: front, rear and the top rail for the backs, with stand-offs to the frames
      metal.push(tube(0.021, [s * 2.27, 0.47, seatRows.z0 - 0.05], [s * 2.27, 0.47, seatRows.z1 + 0.05]));
      metal.push(tube(0.016, [s * 2.75, 0.47, seatRows.z0 - 0.05], [s * 2.75, 0.47, seatRows.z1 + 0.05]));
      metal.push(tube(0.018, [s * 2.77, 1.22, seatRows.z0 - 0.05], [s * 2.77, 1.22, seatRows.z1 + 0.05]));
      for (let z = seatRows.z0; z <= seatRows.z1 + 0.01; z += 0.6) {
        metal.push(tube(0.012, [s * 2.27, 0.47, z], [s * 2.75, 0.47, z], 6));   // the seat dividers
      }
      for (let z = seatRows.z0 + 0.3; z <= seatRows.z1; z += 1.2) {
        metal.push(tube(0.016, [s * 2.27, 0.47, z], [s * 2.2, 0.0, z]));          // legs, splayed a little
        metal.push(box(0.08, 0.012, 0.06, [s * 2.2, 0.006, z]));
        metal.push(tube(0.01, [s * 2.77, 1.22, z], [s * 2.84, 1.22, z], 6));      // stand-off to the wall
      }
    }
    bay.add(new THREE.Mesh(merge(webGeos), mats.webbing), new THREE.Mesh(merge(panGeos), mats.webbingPan));
  }

  // ---------------- wall stowage by the ramp: a grid bin and cable coils (left), oxygen bottles and an extinguisher (right)
  {
    // a white grid bin: back panel, frame and the lattice of cells
    const bx = -2.62, by = 1.5, bz = 7.45, bw = 1.0, bh = 0.72, bd = 0.32;
    kit.push(tint(box(0.02, bh, bw, [bx - bd / 2 + 0.01, by, bz]), '#A9ADA9'));
    for (let i = 0; i <= 4; i++) kit.push(tint(box(bd, 0.014, bw, [bx, by - bh / 2 + i * bh / 4, bz]), '#9EA29E'));
    for (let i = 0; i <= 6; i++) kit.push(tint(box(bd, bh, 0.014, [bx, by, bz - bw / 2 + i * bw / 6]), '#9EA29E'));
    // coiled cables hung on the wall
    for (let i = 0; i < 3; i++) kit.push(tint(xform(new THREE.TorusGeometry(0.17 - i * 0.012, 0.014, 6, 24), { pos: [-2.72 + i * 0.02, 1.55 - i * 0.03, 8.85 + i * 0.04], rot: [0, Math.PI / 2, 0.3 * i] }), '#121314'));
    kit.push(tint(box(0.06, 0.06, 0.06, [-2.8, 1.72, 8.85]), '#3A3E42'));
    // oxygen bottles in a rack
    for (let i = 0; i < 3; i++) {
      const z = 7.25 + i * 0.36;
      kit.push(tint(cyl(0.085, 0.085, 0.56, 14, [2.66, 1.25, z]), '#3E5A3A'));
      kit.push(tint(xform(new THREE.SphereGeometry(0.085, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), { pos: [2.66, 1.53, z] }), '#3E5A3A'));
      kit.push(tint(cyl(0.025, 0.025, 0.08, 8, [2.66, 1.63, z]), '#9AA0A6'));
      kit.push(tint(cyl(0.09, 0.09, 0.03, 14, [2.66, 1.1, z]), '#1C1D1F'));
      kit.push(tint(cyl(0.09, 0.09, 0.03, 14, [2.66, 1.4, z]), '#1C1D1F'));
    }
    kit.push(tint(box(0.04, 0.5, 1.1, [2.78, 1.25, 7.61]), '#3A3E42'));
    // fire extinguisher on its bracket
    kit.push(tint(cyl(0.065, 0.065, 0.42, 14, [2.7, 0.98, 6.62]), '#A4161A'));
    kit.push(tint(cyl(0.02, 0.025, 0.08, 8, [2.7, 1.23, 6.62]), '#202020'));
    kit.push(tint(box(0.03, 0.12, 0.16, [2.79, 0.98, 6.62]), '#3A3E42'));
  }

  // ---------------- the front bulkhead: panelled, with the crew door and the ladder to the flight deck
  {
    const shape = new THREE.Shape();
    shape.moveTo(P.pts[0].x, 0);
    for (const p of P.pts) shape.lineTo(p.x, p.y);
    shape.lineTo(P.pts[P.pts.length - 1].x, 0);
    const g = new THREE.ShapeGeometry(shape, 4);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, uv.getY(i) * 0.5);
    const wall = new THREE.Mesh(g, mats.bulkhead);
    wall.position.z = Z0 + 0.001;
    bay.add(wall);
    // crew door (right) and ladder up to a hatch (left)
    kit.push(tint(box(0.9, 1.95, 0.04, [1.85, 0.98, Z0 + 0.03]), '#3E4440'));
    kit.push(tint(box(1.0, 0.06, 0.05, [1.85, 1.98, Z0 + 0.04]), '#2A2E2C'));
    for (const x of [1.38, 2.32]) kit.push(tint(box(0.05, 2.0, 0.05, [x, 1.0, Z0 + 0.04]), '#2A2E2C'));
    kit.push(tint(box(0.04, 0.16, 0.05, [1.48, 1.0, Z0 + 0.07]), '#B8BCC0'));
    for (const x of [-1.95, -1.45]) metal.push(box(0.04, 3.4, 0.04, [x, 1.7, Z0 + 0.25]));
    for (let i = 0; i < 11; i++) metal.push(tube(0.014, [-1.95, 0.3 + i * 0.3, Z0 + 0.25], [-1.45, 0.3 + i * 0.3, Z0 + 0.25], 6));
    kit.push(tint(box(0.8, 0.05, 0.7, [-1.7, 3.55, Z0 + 0.35]), '#3E4440'));
  }

  // ---------------- stencils
  const stencil = (text, colour, w, pos, rotY) => {
    const lbl = makeLabel(text, colour, 'rgba(0,0,0,0)', 56, '900 {px}px Impact, "Arial Black", sans-serif');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / lbl.aspect), new THREE.MeshBasicMaterial({ map: lbl.texture, transparent: true, depthWrite: false, color: new THREE.Color(0.55, 0.55, 0.55) }));
    m.position.set(...pos); m.rotation.y = rotY; bay.add(m);
  };
  stencil('CREW DOOR', '#E8C02A', 0.6, [1.85, 2.15, Z0 + 0.06], 0);
  stencil('NO STEP', '#E8C02A', 0.42, [-2.83, 2.25, 8.0], Math.PI / 2);
  stencil('OXYGEN', '#FFFFFF', 0.36, [2.83, 1.7, 7.61], -Math.PI / 2);

  // ---------------- the ramp: the same floor, roller tracks and side rails, and its two actuators
  {
    const g = new THREE.PlaneGeometry(4.5, 6.0).rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4.5 + 0.25, uv.getY(i) * 6.0);
    const top = new THREE.Mesh(g, mats.floor);
    top.position.set(0, 0.001, 3.0);
    top.receiveShadow = true;
    ramp.add(top);
    const rm = [];
    for (const x of [-1.3, 1.3]) for (const d of [-0.13, 0.13]) rm.push(box(0.025, 0.05, 5.6, [x + d, 0.025, 2.9]));
    ramp.add(new THREE.Mesh(merge(rm), mats.metal));
    rollers(ramp, 0.3, 5.5);
    // ramp toes at the end
    const toes = [];
    for (const x of [-1.6, -0.55, 0.55, 1.6]) toes.push(box(0.9, 0.04, 0.35, [x, -0.02, 6.15]));
    ramp.add(new THREE.Mesh(merge(toes), mats.under));
  }
  // actuators: a sleeve on the wall and a rod on the ramp, re-aimed whenever the ramp moves
  const act = [];
  for (const s of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.9, 10).translate(0, 0.95, 0), mats.frame);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.9, 8).translate(0, 0.95, 0), mats.metal);
    const mount = new THREE.Mesh(box(0.12, 0.2, 0.2, [s * 2.62, 1.9, 8.4]), mats.frame);
    bay.add(sleeve, rod, mount);
    act.push({ sleeve, rod, a: new THREE.Vector3(s * 2.5, 1.9, 8.4), b: new THREE.Vector3(s * 2.1, 0.12, 1.4) });
  }

  // ---------------- the padded underside of the upper door, with its stiffeners
  {
    const g = new THREE.PlaneGeometry(4.8, 3.0).rotateX(Math.PI / 2);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4.8, uv.getY(i) * 3.0);
    const pad = new THREE.Mesh(g, mats.doorLining);
    pad.position.set(0, -0.065, 1.6);
    door.add(pad);
    const st = [];
    for (const z of [0.15, 1.1, 2.1, 3.05]) st.push(box(4.8, 0.06, 0.06, [0, -0.095, z]));
    for (const x of [-2.35, 2.35]) st.push(box(0.06, 0.06, 3.0, [x, -0.095, 1.6]));
    door.add(new THREE.Mesh(merge(st), mats.frame));
  }

  bay.add(new THREE.Mesh(merge(metal), mats.metal));
  const kitMesh = new THREE.Mesh(merge(kit), mats.kit);
  kitMesh.receiveShadow = true;
  bay.add(kitMesh);

  const _b = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  const hold = {
    mats, seatRows,
    /** The interior light level (1 = the lobby): scales the bounce with the lamps. */
    setLight(k) { for (const [m, e] of BOUNCE) m.emissiveIntensity = e * k; },
    setTint(c) { for (const [m] of BOUNCE) m.emissive.set(c); },
    /** Re-aim the actuators for the ramp's current angle (radians about X, at the hinge z = 10). */
    update(rampAngle) {
      const c = Math.cos(rampAngle), s = Math.sin(rampAngle);
      for (const q of act) {
        _b.set(q.b.x, q.b.y * c - q.b.z * s, q.b.y * s + q.b.z * c + 10);
        _d.subVectors(_b, q.a).normalize();
        q.sleeve.position.copy(q.a); q.sleeve.quaternion.setFromUnitVectors(_up, _d);
        q.rod.position.copy(_b); q.rod.quaternion.setFromUnitVectors(_up, _d.negate());
      }
    }
  };
  hold.setLight(1);
  return hold;
}
