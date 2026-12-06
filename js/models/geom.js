// Shared procedural geometry helpers: lofts, lathes along Z, airfoils, rounded boxes, tapered capsules, merging.
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

// Connect a list of sections (each an array of Vector3 with equal length) into a tube/strip.
// closedLoop: the section points form a closed ring. caps: add flat end caps (fan to centroid).
export function loftSections(sections, { closedLoop = true, capStart = false, capEnd = false, flipWinding = false } = {}) {
  const n = sections[0].length;
  const cols = closedLoop ? n + 1 : n;
  const rows = sections.length;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const p = sections[i][j % n];
      pos.push(p.x, p.y, p.z);
      uv.push(j / (cols - 1), i / (rows - 1));
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b = i * cols + j + 1, c = (i + 1) * cols + j, d = (i + 1) * cols + j + 1;
      if (flipWinding) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const addCap = (sec, reverse) => {
    const base = pos.length / 3;
    const c = new THREE.Vector3();
    for (const p of sec) c.add(p);
    c.multiplyScalar(1 / sec.length);
    pos.push(c.x, c.y, c.z); uv.push(0.5, 0.5);
    for (const p of sec) { pos.push(p.x, p.y, p.z); uv.push(0.5, 0.5); }
    for (let j = 0; j < n; j++) {
      const a = base + 1 + j, b = base + 1 + ((j + 1) % n);
      if (reverse !== flipWinding) idx.push(base, a, b); else idx.push(base, b, a);
    }
  };
  if (capStart) addCap(sections[0], true);
  if (capEnd) addCap(sections[rows - 1], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Lathe a profile [[r, z], ...] around the Z axis. Faces outward when the profile runs from -Z to +Z.
export function latheZ(profile, segments = 32, { inward = false, phi0 = 0, phiLen = Math.PI * 2 } = {}) {
  const pos = [], uv = [], idx = [];
  const rows = profile.length, cols = segments + 1;
  for (let i = 0; i < rows; i++) {
    const [r, z] = profile[i];
    for (let j = 0; j < cols; j++) {
      const a = phi0 + (j / segments) * phiLen;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, z);
      uv.push(j / segments, i / (rows - 1));
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * cols + j, b = i * cols + j + 1, c = (i + 1) * cols + j, d = (i + 1) * cols + j + 1;
      if (inward) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Cambered airfoil (NACA 4-digit style) as a closed loop of `count` points in the (z, y) plane, chord 1, LE at z=0.
// Returns array of [z, y] starting at the trailing edge, over the upper surface to the LE, back along the lower surface.
export function airfoil(count = 24, thickness = 0.12, camber = 0.02, camberPos = 0.4) {
  const half = count / 2;
  const pts = [];
  const surf = (x, upper) => {
    const t = thickness;
    const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    let yc = 0, dyc = 0;
    if (camber > 0) {
      if (x < camberPos) { yc = camber / (camberPos ** 2) * (2 * camberPos * x - x * x); dyc = 2 * camber / (camberPos ** 2) * (camberPos - x); }
      else { yc = camber / ((1 - camberPos) ** 2) * ((1 - 2 * camberPos) + 2 * camberPos * x - x * x); dyc = 2 * camber / ((1 - camberPos) ** 2) * (camberPos - x); }
    }
    const th = Math.atan(dyc);
    return upper ? [x - yt * Math.sin(th), yc + yt * Math.cos(th)] : [x + yt * Math.sin(th), yc - yt * Math.cos(th)];
  };
  for (let i = 0; i < half; i++) { // upper: TE -> LE (cosine spacing)
    const x = 0.5 * (1 + Math.cos(Math.PI * i / half));
    pts.push(surf(x, true));
  }
  for (let i = 0; i < half; i++) { // lower: LE -> TE
    const x = 0.5 * (1 - Math.cos(Math.PI * i / half));
    pts.push(surf(x, false));
  }
  return pts;
}

// Place an airfoil loop in 3D: LE position, chord, along +Z, thickness along `up`, twist (radians) about the span axis.
export function airfoilSection(af, le, chord, twist = 0, up = new THREE.Vector3(0, 1, 0), along = new THREE.Vector3(0, 0, 1)) {
  const out = [];
  const c = Math.cos(twist), s = Math.sin(twist);
  for (const [x, y] of af) {
    // twist about the quarter chord: positive twist raises the leading edge
    const xr = x - 0.25, yr = y;
    const xt = xr * c + yr * s + 0.25, yt = -xr * s + yr * c;
    out.push(new THREE.Vector3().copy(le).addScaledVector(along, xt * chord).addScaledVector(up, yt * chord));
  }
  return out;
}

export function roundedBox(w, h, d, r = 0.02, seg = 2) {
  r = Math.min(r, w / 2, h / 2, d / 2);
  const g = new THREE.BoxGeometry(w, h, d, seg + 2, seg + 2, seg + 2);
  const p = g.attributes.position;
  const v = new THREE.Vector3(), inner = new THREE.Vector3();
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    inner.set(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
    const dir = v.sub(inner);
    if (dir.lengthSq() > 1e-12) dir.normalize().multiplyScalar(r);
    p.setXYZ(i, inner.x + dir.x, inner.y + dir.y, inner.z + dir.z);
  }
  g.computeVertexNormals();
  return g;
}

// Capsule along -Y from the origin (a hanging limb segment): length L, radius r0 at the top, r1 at the bottom.
export function taperedCapsule(L, r0, r1, radial = 10, rings = 4) {
  const profile = [];
  const hemi = rings;
  for (let i = 0; i <= hemi; i++) { const a = (i / hemi) * Math.PI / 2; profile.push([Math.sin(a) * r0, Math.cos(a) * r0]); }
  for (let i = 0; i <= hemi; i++) { const a = Math.PI / 2 + (i / hemi) * Math.PI / 2; profile.push([Math.sin(a) * r1, -L + Math.cos(a) * r1]); }
  const pts = profile.map(([x, y]) => new THREE.Vector2(Math.max(x, 0.0001), y));
  const g = new THREE.LatheGeometry(pts.reverse(), radial);
  return g;
}

export function merge(geos) {
  const prepared = geos.map((g) => {
    let gg = g.index ? g : g;
    if (!gg.attributes.uv) {
      const n = gg.attributes.position.count;
      gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    }
    if (!gg.attributes.normal) gg.computeVertexNormals();
    return gg.index ? gg : gg;
  });
  // all must be indexed or all non-indexed
  const anyIndexed = prepared.some((g) => g.index);
  const fixed = prepared.map((g) => (anyIndexed && !g.index ? indexify(g) : g));
  const keep = ['position', 'normal', 'uv', 'color'];
  for (const g of fixed) for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
  const hasColor = fixed.some((g) => g.attributes.color);
  if (hasColor) for (const g of fixed) if (!g.attributes.color) {
    const n = g.attributes.position.count; const c = new Float32Array(n * 3).fill(1);
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  }
  return BufferGeometryUtils.mergeGeometries(fixed, false);
}

function indexify(g) {
  const n = g.attributes.position.count;
  const idx = new Array(n); for (let i = 0; i < n; i++) idx[i] = i;
  g.setIndex(idx);
  return g;
}

// Bake a vertex colour into a geometry (for single-material characters and props).
export function tint(g, colour) {
  const c = new THREE.Color(colour);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
  return g;
}

export function xform(g, { pos, rot, scale } = {}) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  if (rot) q.setFromEuler(rot instanceof THREE.Euler ? rot : new THREE.Euler(rot[0], rot[1], rot[2]));
  m.compose(pos ? new THREE.Vector3(...(Array.isArray(pos) ? pos : [pos.x, pos.y, pos.z])) : new THREE.Vector3(), q,
    scale ? new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale])) : new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

export function box(w, h, d, pos, rot) { return xform(new THREE.BoxGeometry(w, h, d), { pos, rot }); }
export function cyl(rt, rb, h, seg, pos, rot) { return xform(new THREE.CylinderGeometry(rt, rb, h, seg), { pos, rot }); }
export function sphere(r, pos, scale, ws = 12, hs = 8) { return xform(new THREE.SphereGeometry(r, ws, hs), { pos, scale }); }

export { BufferGeometryUtils };
