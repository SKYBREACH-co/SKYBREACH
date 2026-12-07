// Two fictional escort fighters for the sunrise finale: a slim twin-tail jet in light grey with a dark canopy,
// wingtip lights and an afterburner-free nozzle glow. Low poly, one draw call per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const xf = (g, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)));
  return g;
};
/** A flat, swept surface: root chord at x=0, tip at x=span (local XZ plane), with thickness. */
function surface(span, root, tip, sweep, thick) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(span, sweep); s.lineTo(span, sweep + tip); s.lineTo(0, root); s.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  g.translate(0, thick / 2, 0);
  return g;
}

export function buildFighter() {
  const group = new THREE.Group();
  group.name = 'escort';
  const grey = new THREE.MeshStandardMaterial({ color: '#8E959C', roughness: 0.55, metalness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: '#2A2E33', roughness: 0.6, metalness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: '#1A2530', roughness: 0.1, metalness: 0.8, transparent: true, opacity: 0.85 });
  const body = [];
  // fuselage along −Z (nose forward), 15 m long
  body.push(xf(new THREE.CylinderGeometry(0.75, 0.9, 9, 12), [0, 0, 0.5], [Math.PI / 2, 0, 0]));
  body.push(xf(new THREE.ConeGeometry(0.75, 4.2, 12), [0, 0, -6.1], [-Math.PI / 2, 0, 0]));
  body.push(xf(new THREE.CylinderGeometry(0.9, 0.7, 2.6, 12), [0, 0, 6.3], [Math.PI / 2, 0, 0]));
  // intakes either side
  for (const s of [-1, 1]) body.push(xf(new THREE.BoxGeometry(0.7, 0.9, 4.2), [s * 1.05, -0.2, 0.4]));
  // wings: swept, 11 m span
  for (const s of [-1, 1]) {
    const w = surface(4.6, 5.2, 1.4, 3.4, 0.16);
    if (s < 0) w.scale(-1, 1, 1);
    body.push(xf(w, [s * 0.8, -0.15, -1.2]));
    // tailplanes
    const t = surface(2.2, 2.2, 0.8, 1.4, 0.1);
    if (s < 0) t.scale(-1, 1, 1);
    body.push(xf(t, [s * 0.7, -0.05, 5.0]));
    // twin tails, canted out
    const f = surface(2.4, 2.6, 1.0, 1.9, 0.1);
    f.rotateZ(Math.PI / 2);
    body.push(xf(f, [s * 0.55, 0.6, 3.9], [0, 0, -s * 0.35]));
  }
  const g = mergeGeometries(body.map((b) => (b.index ? b.toNonIndexed() : b)).map((b) => { b.deleteAttribute('uv'); return b; }));
  g.computeVertexNormals();
  group.add(new THREE.Mesh(g, grey));
  const canopy = new THREE.Mesh(xf(new THREE.SphereGeometry(0.55, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.55, -3.6], [0, 0, 0], [1, 0.8, 2.6]), glass);
  group.add(canopy);
  const nozzles = new THREE.Mesh(xf(new THREE.CylinderGeometry(0.55, 0.62, 0.8, 12, 1, true), [0, 0, 7.8], [Math.PI / 2, 0, 0]), dark);
  group.add(nozzles);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 12), new THREE.MeshBasicMaterial({ color: '#FF9A4A', transparent: true, opacity: 0.55, depthWrite: false }));
  glow.position.set(0, 0, 8.15);
  group.add(glow);
  // wingtip nav lights: red left, green right, plus a white tail strobe
  const lamp = (c, x, y, z) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 4), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); group.add(m); return m; };
  lamp('#FF2A2A', -5.4, -0.15, 2.0); lamp('#2AFF6A', 5.4, -0.15, 2.0);
  const strobe = lamp('#FFFFFF', 0, 2.6, 6.2);
  group.userData = { strobe, glow };
  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return group;
}
