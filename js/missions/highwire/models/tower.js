// Halcyon Tower: 64 floors, 42 x 42 m with 4 m chamfered corners, roof at 268.8 m. Only floors 59 to 63 and the roof
// are real geometry; the rest of the tower is one tall box drawn with the window shader. This file builds the
// exterior (curtain wall panes, fins, spandrels, the teal crown and the HALCYON sign), the roof (parapet with the BMU
// gap, penthouse, raised helipad and its safety net, pad stairs, HVAC units, the BMU crane, the lattice mast, rappel
// anchors) and the structure shared by every real floor (slabs, the core with stairs A and B, lifts, services),
// and registers the roof, pad and floor levels, their grids, colliders and stair links with the TowerSpace.
import * as THREE from 'three';
import { HW, HW_MATERIALS } from '../config.js';
import { CELL } from '../../../physics/collision.js';
import { inFootprint, inPad, GLASS } from '../space.js';
import { BAG, mat, basic, canvas, canvasTex, lightPoints, textCanvas } from './kit.js';
import { merge, box, cyl, xform } from '../../../models/geom.js';
import { windowMaterial } from './city.js';
import { STORM_U } from '../systems/storm.js';

const T = HW.tower, L = HW.levels, CORE = HW.core, STREET = HW.frame.STREET_Y;
/** The floors with real geometry, top down: [id, floor number, floor y]. */
export const FLOORS = [['f63', 63, L.f63.floor], ['f62', 62, L.f62.floor], ['f61', 61, L.f61.floor], ['f60', 60, L.f60.floor], ['f59', 59, L.f59.floor]];
const SLAB = 0.3;
/** The express lift shaft (L2) through every slab below the plant room: the rope descent's view down to the car. */
export const L2_HOLE = [HW.shaft.x[0], HW.shaft.x[1], HW.shaft.z[0], HW.shaft.z[1]];
/** The stair flights' lanes in wells A and B (north of the landings): open through the slabs between the floors. */
export const STAIR_HOLES = [[CORE.stairA.x[0] + 0.1, CORE.stairA.x[1] - 0.1, CORE.stairA.z[0] + 0.1, -4.4], [CORE.stairB.x[0] + 0.1, CORE.stairB.x[1] - 0.1, CORE.stairB.z[0] + 0.1, -4.4]];
/** The openings in a level's floor plate: the flights going down from it, and the express shaft below the plant room. */
export function floorHoles(id) {
  const h = id === 'f59' ? [] : [...STAIR_HOLES];
  if (id !== 'roof' && id !== 'f63') h.push(L2_HOLE);
  return h;
}
/** The openings in the ceiling over a real floor: the flights coming down to it, and the express shaft. */
export function ceilHoles(id) { return id === 'f63' ? [...STAIR_HOLES] : [...STAIR_HOLES, L2_HOLE]; }
/** Axis-aligned rectangles [x0, x1, z0, z1] covering r less the holes (for slabs built from boxes). */
export function rectMinus(r, holes) {
  const xs = [r[0], r[1]], zs = [r[2], r[3]];
  for (const h of holes) { for (const x of [h[0], h[1]]) if (x > r[0] && x < r[1]) xs.push(x); for (const z of [h[2], h[3]]) if (z > r[2] && z < r[3]) zs.push(z); }
  xs.sort((a, b) => a - b); zs.sort((a, b) => a - b);
  const out = [];
  for (let j = 1; j < zs.length; j++) {
    let run = null;
    for (let i = 1; i < xs.length; i++) {
      const cx = (xs[i - 1] + xs[i]) / 2, cz = (zs[j - 1] + zs[j]) / 2;
      const inHole = holes.some((h) => cx > h[0] && cx < h[1] && cz > h[2] && cz < h[3]);
      if (!inHole && xs[i] - xs[i - 1] > 1e-6 && zs[j] - zs[j - 1] > 1e-6) { if (run) run[1] = xs[i]; else run = [xs[i - 1], xs[i], zs[j - 1], zs[j]]; }
      else if (run) { out.push(run); run = null; }
    }
    if (run) out.push(run);
  }
  return out;
}

/** The tower's outline, clockwise from the north-west, as [x, z] corners. */
export function outline(h = T.HALF, c = T.CHAMFER) {
  return [[-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c]];
}
function octShape(h, c) {
  const s = new THREE.Shape();
  // shape (x, y) with y = -z, so after rotateX(-90 deg) it lies in the TF xz plane
  outline(h, c).forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  s.closePath();
  return s;
}
/** A flat octagon slab (top at y, thickness t) with optional rectangular holes [x0, x1, z0, z1]. */
function slabGeo(y, t, holes = [], h = T.HALF, c = T.CHAMFER) {
  const s = octShape(h, c);
  for (const [x0, x1, z0, z1] of holes) {
    const p = new THREE.Path(); p.moveTo(x0, -z0); p.lineTo(x0, -z1); p.lineTo(x1, -z1); p.lineTo(x1, -z0); p.closePath(); s.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2); g.translate(0, y - t, 0);
  // planar uv in metres
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 4, pos.getZ(i) / 4);
  return g;
}

// ---------------------------------------------------------------- the curtain wall layout
/**
 * Every exterior pane on the real floors: { id, floor, level, face, centre, normal, tangent, w, h, type } where type is
 * 'lam' (laminated, breakable) or 'fixed' (stops rounds). Straight faces have 21 panes 1.5 m wide centred on 1.5 m
 * steps plus a 1.25 m pane at each end; chamfers have 4 panes.
 */
export function paneLayout() {
  const panes = [];
  const corners = outline();
  const faceNames = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  for (const [lid, num, fy] of FLOORS) {
    for (let f = 0; f < 8; f++) {
      const a = corners[f], b = corners[(f + 1) % 8];
      const ax = a[0], az = a[1], bx = b[0], bz = b[1];
      const len = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / len, tz = (bz - az) / len;
      const nx = tz, nz = -tx;                 // outward normal (the outline runs clockwise seen from above)
      const name = faceNames[f];
      const straight = f % 2 === 0;
      // boundaries along the face, measured from corner a
      const cuts = [];
      if (straight) { cuts.push(0); for (let k = -10; k <= 10; k++) cuts.push(len / 2 + k * 1.5 - 0.75); cuts.push(len / 2 + 10 * 1.5 + 0.75, len); }
      else for (let k = 0; k <= 4; k++) cuts.push(len * k / 4);
      for (let i = 0; i < cuts.length - 1; i++) {
        const s0 = cuts[i], s1 = cuts[i + 1], sm = (s0 + s1) / 2;
        const breakable = num >= 61 || (num === 60 && name === 'S');
        panes.push({
          id: lid + name + i, floor: num, level: lid, face: name, idx: i,
          centre: new THREE.Vector3(ax + tx * sm, fy + (T.FLOOR_H - T.SPANDREL_H) / 2, az + tz * sm),
          normal: new THREE.Vector3(nx, 0, nz), tangent: new THREE.Vector3(tx, 0, tz),
          w: s1 - s0, h: T.FLOOR_H - T.SPANDREL_H, y0: fy, type: breakable ? 'lam' : 'fixed'
        });
      }
    }
  }
  return panes;
}
/** Fin positions (the pane boundaries) around the outline: [x, z, tx, tz]. */
function finLayout(panes) {
  const fins = [];
  for (const p of panes) {
    if (p.floor !== 63) continue;
    const e = p.centre.clone().addScaledVector(p.tangent, -p.w / 2);
    fins.push([e.x, e.z, p.tangent.x, p.tangent.z, p.normal.x, p.normal.z]);
  }
  return fins;
}

// ---------------------------------------------------------------- the exterior
const GLASS_FRONT = 'uniform float uOut; uniform float uIn;\n';
/**
 * A damaged pane's crack overlay (glass.js draws it): cracks and blood over the glass, a ragged hole (pure blue in the
 * atlas) cut out.
 */
const OVERLAY_FRAG = 'vec4 ov = texture2D(uCracks, vCrackUv);\n' +
  'if (ov.a > 0.5 && ov.b - max(ov.r, ov.g) > 0.5) discard;\n' +
  'outgoingLight = mix(outgoingLight, ov.rgb * uCrackLight, ov.a);\n' +
  'diffuseColor.a = mix(diffuseColor.a, 0.93, ov.a);\n';
/**
 * The exterior glass: Physical, #9FB7C9, roughness 0.05, environment reflections, 0.85 opaque from outside and 0.25 from
 * inside. With atlas (the crack atlas texture) each instance reads its overlay from the slot in its aSlot attribute
 * (u0, v0, du, dv); m.userData.crackLight is the overlay's light level.
 */
export function glassMaterial({ outside = HW.glass.OPACITY_OUT, inside = HW.glass.OPACITY_IN, atlas = null } = {}) {
  const d = HW_MATERIALS.glass;
  const m = BAG.add(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(d.colour), roughness: d.roughness, metalness: 0, transparent: true, opacity: 1,
    side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.4, clearcoat: 0.2
  }));
  m.userData.crackLight = { value: 0.7 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uOut = { value: outside }; sh.uniforms.uIn = { value: inside };
    // glass scatters little light of its own: the colour mostly tints what it reflects
    let frag = GLASS_FRONT + sh.fragmentShader
      .replace('#include <lights_physical_fragment>', 'vec3 glassTint = diffuseColor.rgb;\ndiffuseColor.rgb *= 0.12;\n#include <lights_physical_fragment>')
      .replace('#include <opaque_fragment>', 'outgoingLight += (reflectedLight.indirectSpecular + reflectedLight.directSpecular) * (glassTint - 1.0) * 0.5;\ndiffuseColor.a = gl_FrontFacing ? uOut : uIn;\n' + (atlas ? OVERLAY_FRAG : '') + '#include <opaque_fragment>');
    if (atlas) {
      sh.uniforms.uCracks = { value: atlas }; sh.uniforms.uCrackLight = m.userData.crackLight;
      sh.vertexShader = 'attribute vec4 aSlot;\nvarying vec2 vCrackUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCrackUv = aSlot.xy + (position.xy + 0.5) * aSlot.zw;');
      frag = 'uniform sampler2D uCracks;\nuniform float uCrackLight;\nvarying vec2 vCrackUv;\n' + frag;
    }
    sh.fragmentShader = frag;
  };
  m.customProgramCacheKey = () => 'hwglass' + outside + '_' + inside + (atlas ? '_atlas' : '');
  return m;
}

export function buildTowerExterior(space) {
  const group = new THREE.Group(); group.name = 'towerExterior';
  // ---------------------------------------------------------------- the lower tower: one tall box, windows in a shader
  const lowerH = L.f59.floor - STREET;
  // the express shaft (L2) runs on down through it to the car parked far below: a hole in its top (the shaft's own lining
  // hides the hole's walls)
  const lowerShape = octShape(T.HALF, T.CHAMFER);
  { const [x0, x1, z0, z1] = L2_HOLE, p = new THREE.Path(); p.moveTo(x0, -z0); p.lineTo(x0, -z1); p.lineTo(x1, -z1); p.lineTo(x1, -z0); p.closePath(); lowerShape.holes.push(p); }
  const lowerGeo = new THREE.ExtrudeGeometry(lowerShape, { depth: lowerH, bevelEnabled: false, curveSegments: 1 });
  lowerGeo.rotateX(-Math.PI / 2); lowerGeo.translate(0, STREET, 0);
  const lowerMat = windowMaterial({ seed: 17, wall: '#1b2026' });
  lowerMat.uniforms.uOff = { value: 0.5 };
  lowerMat.fragmentShader = lowerMat.fragmentShader.replace('uniform float uTime,', 'uniform float uOff; uniform float uTime,').replace('dot(vW, t) / uCell.x;', 'dot(vW, t) / uCell.x + uOff;');
  const lower = new THREE.Mesh(BAG.add(lowerGeo), lowerMat);
  lower.position.y = -0.02;
  group.add(lower);
  space.solid([-T.HALF, STREET, -T.HALF], [T.HALF, L.f59.floor - SLAB, T.HALF], 'plastic');

  // ---------------------------------------------------------------- panes (one instanced draw; the glass system takes them over)
  const panes = paneLayout();
  const unit = BAG.add(new THREE.PlaneGeometry(1, 1));
  const glassMesh = new THREE.InstancedMesh(unit, glassMaterial(), panes.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), z1 = new THREE.Vector3(0, 0, 1);
  panes.forEach((p, i) => {
    q.setFromUnitVectors(z1, p.normal);
    glassMesh.setMatrixAt(i, m4.compose(p.centre, q, sc.set(p.w - 0.02, p.h, 1)));
    p.instance = i;
  });
  glassMesh.renderOrder = 2;
  glassMesh.frustumCulled = false;
  group.add(glassMesh);

  // ---------------------------------------------------------------- fins, spandrels, the parapet's outer skin
  const fins = finLayout(panes);
  const top = T.PARAPET_H, bottom = L.f59.floor;
  const finGeos = fins.map(([x, z, tx, tz, nx, nz]) => {
    const g = new THREE.BoxGeometry(T.FIN_W, top - bottom, T.FIN_D);
    const yaw = Math.atan2(nx, nz);
    return xform(g, { pos: [x + nx * T.FIN_D / 2, (top + bottom) / 2, z + nz * T.FIN_D / 2], rot: [0, yaw, 0] });
  });
  group.add(new THREE.Mesh(BAG.add(merge(finGeos)), mat('mullion', { wet: true })));
  const sp = [];
  const corners = outline();
  const band = (y0, y1, out = 0.06) => {
    for (let f = 0; f < 8; f++) {
      const a = corners[f], b = corners[(f + 1) % 8];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len, nx = tz, nz = -tx;
      sp.push(xform(new THREE.BoxGeometry(len + 0.12, y1 - y0, out), { pos: [(a[0] + b[0]) / 2 + nx * out / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2 + nz * out / 2], rot: [0, Math.atan2(nx, nz), 0] }));
    }
  };
  for (const [, , fy] of FLOORS) band(fy + T.FLOOR_H - T.SPANDREL_H, fy + T.FLOOR_H);
  band(L.f59.floor - 0.3, L.f59.floor + 0.02);
  band(0, T.PARAPET_H, 0.3);                    // the parapet's outer skin
  group.add(new THREE.Mesh(BAG.add(merge(sp)), mat('spandrel', { wet: true })));

  // ---------------------------------------------------------------- the crown: teal LED bands round floors 62 to 64
  const led = [];
  const ledRing = (y, hgt) => {
    for (let f = 0; f < 8; f++) {
      const a = corners[f], b = corners[(f + 1) % 8];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len, nx = tz, nz = -tx;
      led.push(xform(new THREE.BoxGeometry(len, hgt, 0.04), { pos: [(a[0] + b[0]) / 2 + nx * 0.29, y, (a[1] + b[1]) / 2 + nz * 0.29], rot: [0, Math.atan2(nx, nz), 0] }));
    }
  };
  ledRing(L.f62.floor + T.FLOOR_H - 0.12, 0.12);
  ledRing(L.f63.floor + T.FLOOR_H - 0.12, 0.12);
  ledRing(T.PARAPET_H - 0.08, 0.1);
  ledRing(L.f62.floor - 0.4, 0.12);
  for (let f = 1; f < 8; f += 2) {                // vertical strips on the chamfers
    const a = corners[f], b = corners[(f + 1) % 8], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, n = Math.hypot(mx, mz);
    led.push(box(0.12, T.PARAPET_H - (L.f62.floor - 0.4), 0.05, [mx + mx / n * 0.3, (T.PARAPET_H + L.f62.floor - 0.4) / 2, mz + mz / n * 0.3], [0, Math.atan2(mx, mz), 0]));
  }
  const crownCol = new THREE.Color(T.CROWN_COLOUR).multiplyScalar(T.CROWN_GLOW);
  const crownMat = basic(crownCol, { toneMapped: false });
  group.add(new THREE.Mesh(BAG.add(merge(led)), crownMat));
  const crownY = [L.f62.floor - 0.4, T.PARAPET_H];
  // the HALCYON sign on the north face at floor 63
  const signC = textCanvas(T.SIGN_TEXT, { w: 2048, h: 384, font: '700 300px "Futura", "Avenir Next", "Trebuchet MS", sans-serif', colour: '#ffffff', glow: 'rgba(200,255,250,0.9)' });
  const signTex = canvasTex(signC, { mip: true });
  const signW = T.SIGN_H * 2048 / 384 * 0.9;
  const sign = new THREE.Mesh(BAG.add(new THREE.PlaneGeometry(signW, T.SIGN_H)), BAG.add(new THREE.MeshBasicMaterial({ map: signTex, transparent: true, alphaTest: 0.05, color: new THREE.Color(2.2, 2.2, 2.2), toneMapped: false, depthWrite: false })));
  sign.position.set(0, L.f63.floor + T.FLOOR_H / 2, -T.HALF - 0.45);
  sign.rotation.y = Math.PI;
  group.add(sign);
  return {
    group, panes, glassMesh, lower,
    /**
     * Per frame: the crown's LEDs dimmed as the camera comes close, so a band a few metres away (at the top of the rope,
     * over the parapet) glows without its bloom washing out the whole view; at 14 m and beyond they are at full glow.
     */
    frame(camPos) {
      const out = Math.max(0, Math.max(Math.abs(camPos.x), Math.abs(camPos.z)) - T.HALF);
      const dy = camPos.y < crownY[0] ? crownY[0] - camPos.y : camPos.y > crownY[1] ? camPos.y - crownY[1] : 0;
      const [lo, far] = T.CROWN_NEAR, k = Math.min(1, lo + (1 - lo) * Math.hypot(out, dy) / far);
      crownMat.color.copy(crownCol).multiplyScalar(k);
    }
  };
}

// ---------------------------------------------------------------- the core, the same on every real floor
/**
 * Wall segments of the core at one level (axis-aligned [x0, z0, x1, z1]), with gaps for the stair doors and the
 * south entrance. Also the solid blocks: services and the lift shafts (L2 separate: it opens for the shaft descent).
 */
function coreWalls(roof) {
  const S = CORE;
  const w = [];
  // outer walls with the two stair doors (west and east) and the south entrance (machine room door on the roof)
  w.push([-8, -8, 8, -8]);
  w.push([-8, -8, -8, -3.6], [-8, -2.4, -8, 8]);
  w.push([8, -8, 8, -3.6], [8, -2.4, 8, 8]);
  w.push([-8, 8, -1, 8], [1, 8, 8, 8]);
  // stair well inner walls and the lift lobby walls
  w.push([-4, -8, -4, 2], [4, -8, 4, 2], [-8, 2, -4, 2], [4, 2, 8, 2]);
  return { walls: w, services: [[-8, -1, 2, 8], [1, 8, 2, 8]], shafts: roof ? [] : [[-4, -2, S.lifts.z[0], S.lifts.z[1]], [0, 4, S.lifts.z[0], S.lifts.z[1]]], l2: [-2, 0, S.lifts.z[0], S.lifts.z[1]] };
}
/** Fill one level's grid and colliders with the core, and return its wall geometry. */
function addCore(level, h, roof) {
  const c = coreWalls(roof), y = level.y, geos = [], T2 = 0.2;
  // walls into the grid and the round colliders
  for (const [x0, z0, x1, z1] of c.walls) {
    const xa = Math.min(x0, x1) - T2 / 2, xb = Math.max(x0, x1) + T2 / 2, za = Math.min(z0, z1) - T2 / 2, zb = Math.max(z0, z1) + T2 / 2;
    level.solid(xa, xb, za, zb, h, 'plastic');
    geos.push(box(xb - xa, h, zb - za, [(xa + xb) / 2, y + h / 2, (za + zb) / 2]));
  }
  for (const [x0, x1, z0, z1] of c.services) { level.solid(x0, x1, z0, z1, h, 'plastic'); geos.push(box(x1 - x0, h, z1 - z0, [(x0 + x1) / 2, y + h / 2, (z0 + z1) / 2])); }
  for (const [x0, x1, z0, z1] of c.shafts) { level.solid(x0, x1, z0, z1, h, 'metal'); geos.push(box(x1 - x0, h, z1 - z0, [(x0 + x1) / 2, y + h / 2, (z0 + z1) / 2])); }
  // the stair lanes (the flights themselves are nav links)
  level.cells(-8, -4, -8, -4.4, CELL.WALL); level.cells(4, 8, -8, -4.4, CELL.WALL);
  // L2: a solid wall to rounds and feet until its doors are pried open
  const [x0, x1, z0, z1] = c.l2;
  if (!roof) { level.cells(x0, x1, z0, z1, CELL.WALL); level.l2Box = level.box(x0, x1, y, y + h, z0, z1, 'metal', { kind: 'l2' }); }
  else { level.solid(-4, 4, -8, -5.5, 1.8, 'metal'); geos.push(box(8, 1.8, 2.5, [0, y + 0.9, -6.75])); }
  return geos;
}

/** One flight of stairs as solid steps from (x, ya, za) to (x, yb, zb), w wide. */
function flight(x, w, ya, za, yb, zb, n) {
  const g = [];
  const rise = (yb - ya) / n, run = (zb - za) / n;
  for (let i = 0; i < n; i++) {
    const y = ya + rise * (i + 1), z = za + run * (i + 0.5);
    g.push(box(w, 0.04 + Math.abs(rise), Math.abs(run) + 0.01, [x, y - Math.abs(rise) / 2 - 0.02 + (rise > 0 ? 0 : Math.abs(rise)), z]));
  }
  // the stringer under it
  const len = Math.hypot(yb - ya, zb - za);
  g.push(xform(new THREE.BoxGeometry(w, 0.18, len), { pos: [x, (ya + yb) / 2 - 0.25, (za + zb) / 2], rot: [-Math.atan2(yb - ya, zb - za), 0, 0] }));
  return g;
}
/**
 * Stairs A and B between two levels (upper at y, lower at y - dy), as switchbacks in the north of each well: the
 * "down" lane (west in A, east in B) runs from the upper landing (z -4.4) north to the mid-landing (z -7.5), the other
 * lane back south to the lower landing. Registers the nav links and returns the step geometry.
 */
function addStairs(space, upper, lower, blockedBelow) {
  const yU = space.level(upper).y, yL = space.level(lower).y, mid = (yU + yL) / 2, geos = [];
  for (const [id, xd, xu] of [['A', -7, -5], ['B', 7, 5]]) {
    const n = Math.round((yU - mid) / 0.2);
    geos.push(...flight(xd, 1.8, yU, -4.4, mid, -7.0, n), ...flight(xu, 1.8, mid, -7.0, yL, -4.4, n));
    geos.push(box(4, 0.2, 1.0, [(xd + xu) / 2, mid - 0.1, -7.5]));       // the mid-landing
    const blocked = blockedBelow ? 'rigged' : null;
    space.link('stair' + id + '_' + upper, [[xd, yU, -4.3], [xd, mid, -7.0], [xd, mid, -7.5], [xu, mid, -7.5], [xu, mid, -7.0], [xu, yL, -4.3]], 1.8, upper, lower, { blocked, kind: 'stairs', stair: id });
  }
  return geos;
}

// ---------------------------------------------------------------- the floors' structure
/**
 * The real floors' slabs, the core on every level, and the stairs between them. Each floor's geometry goes into its
 * own group (the interiors add to it), so only the player's floor and its neighbours are drawn inside.
 */
export function buildStructure(space, root) {
  const lv = HW.lounge;
  const slabMat = mat({ colour: '#6f7378', roughness: 0.9 }), coreMat = mat({ colour: '#b9b4aa', roughness: 0.85 });
  const ceilMat = mat({ colour: '#d8d6d0', roughness: 0.9 });
  const groups = {};
  const footprint = (x, z) => inFootprint(x, z);
  // the Sky Lounge: f61 is a U-shaped mezzanine round the hall, plus the core, the glass bridge and the room over the kitchen
  const f61Area = (x, z) => inFootprint(x, z) && (z >= lv.SOUTH_BALCONY.z[0] || (Math.abs(x) >= lv.WINGS.x[0] && z >= lv.WINGS.z[0]) ||
    (Math.abs(x) <= 8 && Math.abs(z) <= 8) || (x >= lv.BRIDGE.x[0] && x <= lv.BRIDGE.x[1] && z >= lv.BRIDGE.z[0] && z <= lv.BRIDGE.z[1]) ||
    (Math.abs(x) <= 8 && z >= lv.KITCHEN.z[0] && z <= lv.KITCHEN.z[1]));
  const defs = {
    f63: { area: footprint, floorSurface: 'metal' },
    f62: { area: footprint, floorSurface: 'plastic' },
    f61: { area: f61Area, floorSurface: 'plastic' },
    f60: { area: footprint, floorSurface: 'plastic', ceilArea: footprint },
    f59: { area: footprint, floorSurface: 'plastic' }
  };
  for (const [id, , fy] of FLOORS) {
    const g = new THREE.Group(); g.name = id; root.add(g); groups[id] = g;
    const d = defs[id];
    const lev = space.addLevel(id, { y: fy, ceil: L[id].ceil, name: L[id].name, area: d.area, ceilArea: d.ceilArea, floorSurface: d.floorSurface, group: g });
    // the floor plate: walkable inside the glass line, the glass itself a ring of GLASS cells
    lev.grid.data.fill(CELL.WALL);
    const gr = lev.grid;
    for (let r = 0; r < gr.rows; r++) for (let c = 0; c < gr.cols; c++) {
      const x = gr.centreX(c), z = gr.centreZ(r);
      if (!inFootprint(x, z)) continue;
      // outside this level's floor (the hall void under the mezzanine) cells see through but can't be walked
      gr.set(c, r, d.area(x, z) && inFootprint(x, z, 0.5) ? CELL.FREE : GLASS);
    }
  }
  // the hall void of the Sky Lounge is open to the floor below: f61's grid has no floor there
  // slabs: each floor's own plate (top at its floor y) and the ceiling plane
  for (const [id, , fy] of FLOORS) {
    const lev = space.level(id), g = groups[id], geos = [];
    if (id === 'f61') {
      // the mezzanine pieces, each a box slab
      const parts = [[-20.6, 20.6, lv.SOUTH_BALCONY.z[0], 20.6], [lv.WINGS.x[0], 20.6, lv.WINGS.z[0], lv.SOUTH_BALCONY.z[0]], [-20.6, -lv.WINGS.x[0], lv.WINGS.z[0], lv.SOUTH_BALCONY.z[0]],
        ...rectMinus([-8, 8, -8, 8], floorHoles('f61')),
        [lv.BRIDGE.x[0], lv.BRIDGE.x[1], lv.BRIDGE.z[0], lv.BRIDGE.z[1]], [-8, 8, lv.KITCHEN.z[0], lv.KITCHEN.z[1]]];
      for (const [x0, x1, z0, z1] of parts) geos.push(box(x1 - x0, SLAB, z1 - z0, [(x0 + x1) / 2, fy - SLAB / 2, (z0 + z1) / 2]));
    } else geos.push(slabGeo(fy, SLAB, floorHoles(id)));
    const slab = new THREE.Mesh(BAG.add(merge(geos)), slabMat);
    slab.receiveShadow = true;
    g.add(slab);
    // the suspended ceiling (the hall's is part of the Sky Lounge interior)
    if (id !== 'f60' && id !== 'f61') {
      const cg = slabGeo(L[id].ceil + 0.04, 0.04, ceilHoles(id));
      const ceil = new THREE.Mesh(BAG.add(cg), ceilMat);
      g.add(ceil);
      lev.ceilMesh = ceil;
    }
  }
  // the core on every floor: storey heights (to the slab above, less the slab)
  const storey = { f63: 3.9, f62: 3.9, f61: 3.9, f60: 3.9, f59: 3.9 };
  for (const [id] of FLOORS) {
    const lev = space.level(id);
    const geos = addCore(lev, storey[id], false);
    lev.group.add(new THREE.Mesh(BAG.add(merge(geos)), coreMat));
  }
  // stairs: roof down to f59 (the flights below floor 60 are rigged shut by the mercs)
  const pairs = [['roof', 'f63'], ['f63', 'f62'], ['f62', 'f61'], ['f61', 'f60'], ['f60', 'f59']];
  const stairGeos = {};
  for (const [u, l] of pairs) {
    const geos = addStairs(space, u, l, l === 'f59');
    (stairGeos[l] = stairGeos[l] || []).push(...geos);
  }
  const stairMat = mat({ colour: '#8c8c88', roughness: 0.8, metalness: 0.2 });
  for (const [l, geos] of Object.entries(stairGeos)) groups[l].add(new THREE.Mesh(BAG.add(merge(geos)), stairMat));
  return groups;
}

// ---------------------------------------------------------------- the roof
function membraneTexture() {
  // roughness: 1 = membrane, darker = puddles (the storm's standing water)
  const c = canvas(512, 512), g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 512);
  let s = 77; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) {
    const x = r() * 512, y = r() * 512, rx = 10 + r() * 40, ry = 6 + r() * 24;
    const grd = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    grd.addColorStop(0, 'rgba(40,40,40,1)'); grd.addColorStop(0.7, 'rgba(60,60,60,0.9)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.save(); g.translate(x, y); g.scale(1, ry / rx); g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill(); g.restore();
  }
  // membrane seams
  g.strokeStyle = 'rgba(200,200,200,1)'; g.lineWidth = 2;
  for (let x = 0; x < 512; x += 37) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 512); g.stroke(); }
  return canvasTex(c, { srgb: false });
}
function padTexture() {
  const S = 1024, c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#2a2d31'; g.fillRect(0, 0, S, S);
  // grit
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? 0 : 255},${Math.random() < 0.5 ? 0 : 255},${Math.random() < 0.5 ? 0 : 255},0.03)`; g.fillRect(Math.random() * S, Math.random() * S, 2, 2); }
  const m = S / 22, cx = S / 2;
  // white perimeter line, the yellow touchdown circle, the H
  g.strokeStyle = '#e8e8e8'; g.lineWidth = 0.3 * m;
  g.beginPath();
  for (let i = 0; i <= 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4, R = 10.4 * m / Math.cos(Math.PI / 8); const x = cx + Math.cos(a) * R, y = cx + Math.sin(a) * R; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  g.strokeStyle = '#f2c230'; g.lineWidth = 0.5 * m; g.beginPath(); g.arc(cx, cx, 6.2 * m, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#e8e8e8';
  g.fillRect(cx - 2.2 * m, cx - 3 * m, 0.9 * m, 6 * m); g.fillRect(cx + 1.3 * m, cx - 3 * m, 0.9 * m, 6 * m); g.fillRect(cx - 2.2 * m, cx - 0.45 * m, 4.4 * m, 0.9 * m);
  // the weight limit box
  g.font = `900 ${1.2 * m}px "Arial Black", sans-serif`; g.textAlign = 'center'; g.fillStyle = '#e8e8e8'; g.fillText('9.0', cx, cx + 9 * m);
  return canvasTex(c, { mip: true, aniso: 8 });
}
function netTexture() {
  const c = canvas(128, 128), g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128); g.strokeStyle = 'rgba(230,230,220,1)'; g.lineWidth = 3;
  for (let i = 0; i <= 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
  return canvasTex(c, { repeat: [40, 2] });
}
function hvacTopTexture() {
  const c = canvas(256, 160), g = c.getContext('2d');
  g.fillStyle = '#6d7277'; g.fillRect(0, 0, 256, 160);
  for (const x of [64, 192]) {
    g.fillStyle = '#1a1c1e'; g.beginPath(); g.arc(x, 80, 56, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#8c9096'; g.lineWidth = 3;
    for (let r = 12; r < 56; r += 9) { g.beginPath(); g.arc(x, 80, r, 0, Math.PI * 2); g.stroke(); }
    for (let a = 0; a < 6; a++) { g.beginPath(); g.moveTo(x, 80); g.lineTo(x + Math.cos(a) * 56, 80 + Math.sin(a) * 56); g.stroke(); }
  }
  return canvasTex(c);
}

/** The roof and the helipad: geometry, the 'roof' and 'pad' levels with their grids, the pad stair links. */
export function buildRoof(space, root) {
  const group = new THREE.Group(); group.name = 'roof';
  root.add(group);
  const P = T.PENTHOUSE;
  // ---------------------------------------------------------------- levels
  const roof = space.addLevel('roof', { y: 0, ceil: P.h - 0.3, name: 'ROOF', area: (x, z) => inFootprint(x, z), ceilArea: (x, z) => Math.abs(x) < 8 && Math.abs(z) < 8, floorSurface: 'plastic', outdoor: true, group });
  const pad = space.addLevel('pad', { y: T.PAD.y, ceil: null, name: 'HELIPAD', area: (x, z) => inPad(x, z), floorSurface: 'metal', outdoor: true, group });
  const gr = roof.grid;
  for (let r = 0; r < gr.rows; r++) for (let c = 0; c < gr.cols; c++) {
    const x = gr.centreX(c), z = gr.centreZ(r);
    if (!inFootprint(x, z)) continue;
    const edge = !inFootprint(x, z, 0.3);
    // the parapet is low cover; in the BMU gap the edge is open to the drop
    const gap = x < -20 && z > T.BMU_GAP.z[0] && z < T.BMU_GAP.z[1];
    gr.set(c, r, edge && !gap ? CELL.LOW : CELL.FREE);
  }
  const pg = pad.grid;
  for (let r = 0; r < pg.rows; r++) for (let c = 0; c < pg.cols; c++) {
    const x = pg.centreX(c), z = pg.centreZ(r);
    if (inPad(x, z, 0.25)) pg.set(c, r, CELL.FREE);
  }
  // ---------------------------------------------------------------- membrane, parapet, penthouse
  const wetMembrane = mat('membrane', { wet: true });
  wetMembrane.roughnessMap = membraneTexture();
  const mg = slabGeo(0, 0.3, floorHoles('roof'));
  const mpos = mg.attributes.position, muv = mg.attributes.uv;
  for (let i = 0; i < mpos.count; i++) muv.setXY(i, (mpos.getX(i) + T.HALF) / (2 * T.HALF), (mpos.getZ(i) + T.HALF) / (2 * T.HALF));
  const membrane = new THREE.Mesh(BAG.add(mg), wetMembrane);
  membrane.receiveShadow = true;
  group.add(membrane);
  const parapet = [];
  const corners = outline();
  for (let f = 0; f < 8; f++) {
    const a = corners[f], b = corners[(f + 1) % 8];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len, nx = tz, nz = -tx;
    const segs = f === 6 ? [[0, len / 2 + T.BMU_GAP.z[0]], [len / 2 + T.BMU_GAP.z[1], len]] : [[0, len]];
    for (const [s0, s1] of segs) {
      const sm = (s0 + s1) / 2, cx = a[0] + tx * sm - nx * 0.15, cz = a[1] + tz * sm - nz * 0.15;
      parapet.push(xform(new THREE.BoxGeometry(s1 - s0, T.PARAPET_H, 0.3), { pos: [cx, T.PARAPET_H / 2, cz], rot: [0, Math.atan2(nx, nz), 0] }));
      // a collider per straight run (the chamfers as a few boxes along the diagonal)
      const steps = f % 2 ? 6 : 1;
      for (let k = 0; k < steps; k++) {
        const u0 = s0 + (s1 - s0) * k / steps, u1 = s0 + (s1 - s0) * (k + 1) / steps;
        const p0x = a[0] + tx * u0 - nx * 0.3, p0z = a[1] + tz * u0 - nz * 0.3, p1x = a[0] + tx * u1, p1z = a[1] + tz * u1;
        roof.box(Math.min(p0x, p1x), Math.max(p0x, p1x), 0, T.PARAPET_H, Math.min(p0z, p1z), Math.max(p0z, p1z), 'plastic', { kind: 'parapet' });
      }
    }
  }
  // the coping on top
  group.add(new THREE.Mesh(BAG.add(merge(parapet)), mat({ colour: '#5c6066', roughness: 0.7, metalness: 0.2 }, { wet: true })));
  // the penthouse: the core's top storey, walls to y 5.5, its roof slab carrying the helipad
  const coreGeos = addCore(roof, P.h - 0.3, true);
  coreGeos.push(box(16.4, 0.3, 16.4, [0, P.h - 0.15, 0]));
  const pent = new THREE.Mesh(BAG.add(merge(coreGeos)), mat({ colour: '#7b7f84', roughness: 0.75 }, { wet: true }));
  pent.castShadow = pent.receiveShadow = true;
  group.add(pent);
  roof.box(-8.2, 8.2, P.h - 0.3, P.h, -8.2, 8.2, 'plastic');
  // doors: stair A (west), stair B (east), the machine room (south); each a steel slab in a frame
  const doorGeos = [], frameGeos = [];
  for (const [x, z, yaw] of [[-8, -3, Math.PI / 2], [8, -3, -Math.PI / 2], [0, 8, 0]]) {
    frameGeos.push(xform(merge([box(0.1, 2.2, 0.26, [-0.65, 1.1, 0]), box(0.1, 2.2, 0.26, [0.65, 1.1, 0]), box(1.4, 0.1, 0.26, [0, 2.25, 0])]), { pos: [x, 0, z], rot: [0, yaw, 0] }));
    doorGeos.push(xform(merge([box(1.2, 2.15, 0.05, [0, 1.08, 0]), box(0.14, 0.03, 0.06, [0.42, 1.05, 0.04])]), { pos: [x, 0, z], rot: [0, yaw, 0] }));
  }
  group.add(new THREE.Mesh(BAG.add(merge(frameGeos)), mat('mullion')));
  const doors = new THREE.Mesh(BAG.add(merge(doorGeos)), mat({ colour: '#4a5058', roughness: 0.5, metalness: 0.6 }));
  doors.userData.kind = 'roofDoors';
  group.add(doors);
  // the lift machines over the shafts
  const machines = [];
  for (const x of [-3, -1, 1, 3]) machines.push(cyl(0.45, 0.45, 0.8, 16, [x, 0.95, -6.75], [0, 0, Math.PI / 2]), box(1.4, 0.55, 1.6, [x, 0.28, -6.75]));
  group.add(new THREE.Mesh(BAG.add(merge(machines)), mat('machine')));

  // ---------------------------------------------------------------- the helipad on top of the penthouse
  const padGeo = new THREE.CylinderGeometry(T.PAD.across / 2 / Math.cos(Math.PI / 8), T.PAD.across / 2 / Math.cos(Math.PI / 8), 0.3, 8, 1);
  padGeo.rotateY(Math.PI / 8); padGeo.translate(0, T.PAD.y - 0.15, 0);
  const ppos = padGeo.attributes.position, puv = padGeo.attributes.uv;
  for (let i = 0; i < ppos.count; i++) puv.setXY(i, (ppos.getX(i) + 11) / 22, 1 - (ppos.getZ(i) + 11) / 22);
  const padMat = mat('pad', { wet: true });
  padMat.map = padTexture();
  padMat.color.set('#ffffff').multiplyScalar(HW.storm.WET_COLOUR);
  const padMesh = new THREE.Mesh(BAG.add(padGeo), padMat);
  padMesh.receiveShadow = true;
  group.add(padMesh);
  // supports from the roof to the deck at the octagon's corners
  const cols = [];
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + i * Math.PI / 4, R = 10.2;
    const x = Math.cos(a) * R, z = Math.sin(a) * R;
    cols.push(box(0.4, T.PAD.y - 0.3, 0.4, [x, (T.PAD.y - 0.3) / 2, z]));
    roof.solid(x - 0.2, x + 0.2, z - 0.2, z + 0.2, T.PAD.y - 0.3, 'metal');
    cols.push(xform(new THREE.BoxGeometry(0.15, 0.15, Math.hypot(x, z) - 8), { pos: [x * 0.89, T.PAD.y - 0.6, z * 0.89], rot: [0, Math.atan2(x, z), 0] }));
  }
  group.add(new THREE.Mesh(BAG.add(merge(cols)), mat({ colour: '#4d5257', roughness: 0.6, metalness: 0.7 }, { wet: true })));
  pad.box(-11, 11, T.PAD.y - 0.3, T.PAD.y, -11, 11, 'metal', { kind: 'padDeck' });
  // green edge lights and white floodlights round the deck
  const edge = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, R = 10.9 * (1 / Math.cos(((a + Math.PI / 8) % (Math.PI / 4)) - Math.PI / 8)) * Math.cos(Math.PI / 8) / Math.cos(Math.PI / 8);
    const rr = Math.min(R, 11.4);
    edge.push({ pos: [Math.cos(a) * rr, T.PAD.y + 0.08, Math.sin(a) * rr], colour: HW_MATERIALS.pad.edge, size: 0.5, mode: 0 });
  }
  group.add(lightPoints(edge, { time: STORM_U.uTime }));
  // the safety net: a sloped ring 1.5 m wide just below the deck edge, on a tube frame
  const netGeo = new THREE.CylinderGeometry(T.PAD.across / 2 / Math.cos(Math.PI / 8) + T.PAD.net, T.PAD.across / 2 / Math.cos(Math.PI / 8) + 0.05, 0.35, 8, 1, true);
  netGeo.rotateY(Math.PI / 8); netGeo.translate(0, T.PAD.netY + 0.18, 0);
  const net = new THREE.Mesh(BAG.add(netGeo), BAG.add(new THREE.MeshStandardMaterial({ map: netTexture(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9, color: '#b8b6ad' })));
  group.add(net);
  const frame = [];
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + i * Math.PI / 4, b = a + Math.PI / 4, R = T.PAD.across / 2 / Math.cos(Math.PI / 8) + T.PAD.net;
    const ax = Math.cos(a) * R, az = Math.sin(a) * R, bx = Math.cos(b) * R, bz = Math.sin(b) * R, len = Math.hypot(bx - ax, bz - az);
    frame.push(xform(new THREE.CylinderGeometry(0.04, 0.04, len, 6), { pos: [(ax + bx) / 2, T.PAD.netY + 0.35, (az + bz) / 2], rot: [0, -Math.atan2(bz - az, bx - ax), Math.PI / 2] }));
    frame.push(xform(new THREE.CylinderGeometry(0.03, 0.03, T.PAD.net + 0.2, 6), { pos: [ax * 0.94, T.PAD.netY + 0.2, az * 0.94], rot: [0, -a, Math.PI / 2 - 0.2] }));
  }
  group.add(new THREE.Mesh(BAG.add(merge(frame)), mat('mullion', { wet: true })));
  // pad stairs: steep steel stairs north and south from the roof to the deck
  const stairGeos = [];
  for (const [id, [a, b]] of Object.entries(T.PAD_STAIRS)) {
    const dir = Math.sign(b[2] - a[2]), n = 20;
    for (let i = 0; i < n; i++) {
      const y = (i + 1) * (b[1] - a[1]) / n, z = a[2] + dir * (i + 0.5) * Math.abs(b[2] - a[2]) / n;
      stairGeos.push(box(1.2, 0.05, 0.24, [0, y - 0.025, z]));
    }
    const len = Math.hypot(b[1] - a[1], b[2] - a[2]), pitch = Math.atan2(b[1] - a[1], Math.abs(b[2] - a[2]));
    for (const sx of [-0.62, 0.62]) {
      stairGeos.push(xform(new THREE.BoxGeometry(0.05, 0.25, len), { pos: [sx, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: [dir * pitch * -1, 0, 0] }));
      stairGeos.push(xform(new THREE.CylinderGeometry(0.025, 0.025, len, 6), { pos: [sx, (a[1] + b[1]) / 2 + 0.95, (a[2] + b[2]) / 2], rot: [Math.PI / 2 - dir * pitch, 0, 0] }));
    }
    // the footprint under the flight is not walkable on the roof (except its foot)
    roof.cells(-0.7, 0.7, Math.min(a[2], b[2]) + (dir > 0 ? 0.8 : 0), Math.max(a[2], b[2]) - (dir > 0 ? 0 : 0.8), CELL.WALL);
    space.link('pad_' + id, [a, b], 1.2, 'roof', 'pad', { kind: 'padStairs' });
  }
  group.add(new THREE.Mesh(BAG.add(merge(stairGeos)), mat({ colour: '#4d5257', roughness: 0.6, metalness: 0.7 }, { wet: true })));

  // ---------------------------------------------------------------- HVAC units (cover)
  const hv = [], [hx, hy, hz] = T.HVAC.size;
  for (const [x, , z] of T.HVAC.at) {
    hv.push(box(hx, hy, hz, [x, hy / 2, z]));
    roof.solid(x - hx / 2, x + hx / 2, z - hz / 2, z + hz / 2, hy, 'metal');
  }
  const hvMat = mat('machine', { wet: true });
  const hvTop = mat('machine', { wet: true }); hvTop.map = hvacTopTexture();
  const hvGeo = merge(hv);
  group.add(new THREE.Mesh(BAG.add(hvGeo), hvMat));
  const tops = T.HVAC.at.map(([x, , z]) => xform(new THREE.PlaneGeometry(hx * 0.92, hz * 0.88), { pos: [x, hy + 0.01, z], rot: [-Math.PI / 2, 0, 0] }));
  group.add(new THREE.Mesh(BAG.add(merge(tops)), hvTop));
  // louvres on the long sides
  const louv = [];
  for (const [x, , z] of T.HVAC.at) for (let k = 0; k < 7; k++) for (const s of [-1, 1]) louv.push(box(hx * 0.85, 0.04, 0.06, [x, 0.4 + k * 0.25, z + s * (hz / 2 + 0.02)], [s * 0.5, 0, 0]));
  group.add(new THREE.Mesh(BAG.add(merge(louv)), mat({ colour: '#3e4246', roughness: 0.6, metalness: 0.6 })));

  // ---------------------------------------------------------------- the BMU crane, its rails and its cradle down the west face
  const bmu = [];
  for (const o of [0, 0.6]) {
    bmu.push(box(0.12, 0.15, 40, [-19.6 + o, 0.08, 0]), box(40, 0.15, 0.12, [0, 0.08, 19.0 + o]));
  }
  const [bx, , bz] = T.BMU_BASE;
  bmu.push(box(3, 1.8, 3, [bx, 0.9, bz]), box(1, 3.2, 1, [bx, 3.4, bz]), box(13, 0.6, 0.7, [bx + 6, 4.6, bz]), box(0.6, 1.2, 0.6, [bx + 12, 3.8, bz]));
  roof.solid(bx - 1.5, bx + 1.5, bz - 1.5, bz + 1.5, 1.8, 'metal');
  roof.box(bx - 0.5, bx + 0.5, 1.8, 5.0, bz - 0.5, bz + 0.5, 'metal');
  // davits at the gap and the cradle hanging far down the facade, out of reach
  for (const z of [-2.6, 2.6]) bmu.push(box(0.2, 1.6, 0.2, [-20.5, 0.8, z]), box(1.8, 0.15, 0.15, [-21.2, 1.55, z]));
  bmu.push(box(0.9, 1.1, 6, [-22.4, -38, 0]), box(0.05, 1.0, 5.8, [-22.0, -37.4, 0]));
  group.add(new THREE.Mesh(BAG.add(merge(bmu)), mat({ colour: '#c9cdd1', roughness: 0.5, metalness: 0.6 }, { wet: true })));
  const cables = BAG.add(new THREE.BufferGeometry());
  cables.setAttribute('position', new THREE.Float32BufferAttribute([-22.1, 1.5, -2.6, -22.1, -37.5, -2.6, -22.1, 1.5, 2.6, -22.1, -37.5, 2.6], 3));
  group.add(new THREE.LineSegments(cables, BAG.add(new THREE.LineBasicMaterial({ color: '#7a7f84' }))));

  // ---------------------------------------------------------------- the lattice mast with red aviation lights
  const M = T.MAST, mast = [], legs = [];
  for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3; legs.push([M.pos[0] + Math.cos(a) * 0.6, M.pos[2] + Math.sin(a) * 0.6]); }
  for (const [x, z] of legs) mast.push(cyl(0.05, 0.05, M.h, 6, [x, M.h / 2, z]));
  for (let y = 0; y < M.h; y += 1) for (let k = 0; k < 3; k++) {
    const [ax, az] = legs[k], [bx2, bz2] = legs[(k + 1) % 3];
    const len = Math.hypot(bx2 - ax, bz2 - az), diag = Math.hypot(len, 1);
    const g = new THREE.CylinderGeometry(0.02, 0.02, diag, 4);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bx2 - ax, 1, bz2 - az).normalize());
    g.applyQuaternion(q); g.translate((ax + bx2) / 2, y + 0.5, (az + bz2) / 2);
    mast.push(g);
    mast.push(xform(new THREE.CylinderGeometry(0.02, 0.02, len, 4), { pos: [(ax + bx2) / 2, y, (az + bz2) / 2], rot: [0, -Math.atan2(bz2 - az, bx2 - ax), Math.PI / 2] }));
  }
  mast.push(box(1.8, 0.3, 1.8, [M.pos[0], 0.15, M.pos[2]]));
  group.add(new THREE.Mesh(BAG.add(merge(mast)), mat({ colour: '#b84a3a', roughness: 0.6, metalness: 0.5 }, { wet: true })));
  roof.solid(M.pos[0] - 0.9, M.pos[0] + 0.9, M.pos[2] - 0.9, M.pos[2] + 0.9, M.h, 'metal');
  group.add(lightPoints([
    { pos: [M.pos[0], M.h + 0.3, M.pos[2]], colour: '#ff1a10', size: 1.4, mode: 1 },
    { pos: [M.pos[0] + 0.7, M.h / 2, M.pos[2]], colour: '#ff1a10', size: 1.0, mode: 1 },
    { pos: [M.pos[0] - 0.4, M.h / 2, M.pos[2] + 0.6], colour: '#ff1a10', size: 1.0, mode: 1 }
  ], { hz: M.blinkHz, time: STORM_U.uTime }));

  // ---------------------------------------------------------------- rappel anchors on the south parapet
  const eyes = [];
  for (const x of T.ANCHORS_X) {
    eyes.push(box(0.22, 0.22, 0.03, [x, T.ANCHOR_Y, T.ANCHOR_Z + 0.015]));
    eyes.push(xform(new THREE.TorusGeometry(0.06, 0.016, 6, 14), { pos: [x, T.ANCHOR_Y, T.ANCHOR_Z - 0.05] }));
  }
  group.add(new THREE.Mesh(BAG.add(merge(eyes)), mat({ colour: '#c0c4c8', roughness: 0.3, metalness: 1 })));

  // ---------------------------------------------------------------- roof clutter: vents and a cable tray
  const clutter = [];
  for (const [x, z] of [[-12, -4], [12, 5], [-5, 15], [6, -14], [-14, 6]]) { clutter.push(cyl(0.3, 0.3, 0.9, 12, [x, 0.45, z]), cyl(0.42, 0.42, 0.08, 12, [x, 0.92, z])); roof.solid(x - 0.35, x + 0.35, z - 0.35, z + 0.35, 0.95, 'metal', CELL.LOW); }
  clutter.push(box(0.4, 0.15, 12, [19.5, 0.3, -3]), box(12, 0.15, 0.4, [-3, 0.3, -19.5]));
  group.add(new THREE.Mesh(BAG.add(merge(clutter)), mat('machine', { wet: true })));
  return { group, roof, pad, doors };
}
