// Small helpers shared by Mission 2's model builders: canvas textures, materials from the materials table (with the
// storm's wet look on outdoor surfaces), and a bag that remembers every GPU resource the mission makes so dispose()
// can free all of it when the player switches missions.
import * as THREE from 'three';
import { HW_MATERIALS } from '../config.js';
import { HW } from '../config.js';

/** Every geometry, material, texture and render target Mission 2 creates, for one sweep at dispose. */
export class Bag {
  constructor() { this.items = new Set(); }
  add(x) { if (x) this.items.add(x); return x; }
  /**
   * Collect everything under an object (geometries, materials and their textures). A subtree marked
   * userData.noSweep (characters and Mission 1's shared weapon materials) is skipped: it frees itself.
   */
  sweep(root) {
    const walk = (o, fn) => { if (o.userData && o.userData.noSweep) return; fn(o); for (const c of o.children) walk(c, fn); };
    walk(root, (o) => {
      if (o.geometry) this.items.add(o.geometry);
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) {
        this.items.add(m);
        for (const k of Object.keys(m)) { const v = m[k]; if (v && v.isTexture) this.items.add(v); }
        if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u && u.value && u.value.isTexture) this.items.add(u.value);
      }
    });
    return root;
  }
  dispose() {
    for (const x of this.items) { try { if (x.dispose) x.dispose(); } catch (e) { /* already gone */ } }
    this.items.clear();
  }
}
export const BAG = new Bag();

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function canvasTex(c, { srgb = true, repeat = null, mip = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = aniso;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  t.needsUpdate = true;
  return BAG.add(t);
}

/**
 * A material from HW_MATERIALS. opts.wet: outdoor in the storm (roughness x0.5, colour x0.8); opts.physical:
 * MeshPhysicalMaterial; any other key is passed on to the material.
 */
export function mat(name, opts = {}) {
  const d = typeof name === 'string' ? HW_MATERIALS[name] : name;
  const { wet = false, physical = false, ...rest } = opts;
  const colour = new THREE.Color(d.colour || d);
  const params = { color: colour, roughness: d.roughness ?? 0.6, metalness: d.metalness ?? 0 };
  if (wet) { params.color.multiplyScalar(HW.storm.WET_COLOUR); params.roughness *= HW.storm.WET_ROUGHNESS; }
  if (d.clearcoat !== undefined) params.clearcoat = d.clearcoat;
  if (d.emissive) { params.emissive = new THREE.Color(d.emissive); params.emissiveIntensity = d.emissiveIntensity ?? 1; }
  Object.assign(params, rest);
  const M = physical || params.clearcoat !== undefined ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  return BAG.add(new M(params));
}
export function basic(colour, opts = {}) { return BAG.add(new THREE.MeshBasicMaterial(Object.assign({ color: new THREE.Color(colour) }, opts))); }

/** A glow sprite texture (white centre fading out), shared by light points. */
let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = canvas(64, 64), g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.2, 'rgba(255,255,255,0.7)'); grd.addColorStop(0.5, 'rgba(255,255,255,0.12)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  glowTex = canvasTex(c, { srgb: false });
  return glowTex;
}
export function resetKit() { glowTex = null; }

/**
 * Blinking light points: a Points cloud with per-point colour, size (metres) and blink phase. mode 0 = steady,
 * 1 = blink at hz (on half the cycle), 2 = alternate between colour and colour2 (police lights). near: the
 * distances (m) over which a point fades in from the camera (a nav light beside you would fill the view; status
 * LEDs on a rack you stand beside should not fade at all).
 */
export function lightPoints(list, { hz = 1, time, size = 1, fog = true, additive = true, near = [2, 8] } = {}) {
  const n = list.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), col2 = new Float32Array(n * 3), aux = new Float32Array(n * 3);
  list.forEach((p, i) => {
    pos.set(p.pos, i * 3);
    const c = new THREE.Color(p.colour || '#ff2a2a'), c2 = new THREE.Color(p.colour2 || p.colour || '#ff2a2a');
    col.set([c.r, c.g, c.b], i * 3); col2.set([c2.r, c2.g, c2.b], i * 3);
    aux.set([p.size ?? size, p.phase ?? 0, p.mode ?? 1], i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aCol2', new THREE.BufferAttribute(col2, 3));
  g.setAttribute('aAux', new THREE.BufferAttribute(aux, 3));
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHz: { value: hz }, uMap: { value: glowTexture() }, uScale: { value: 600 }, uNear: { value: new THREE.Vector2(near[0], near[1]) } }]);
  uniforms.uTime = time || { value: 0 };
  const m = BAG.add(new THREE.ShaderMaterial({
    uniforms, fog, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `
      attribute vec3 aCol; attribute vec3 aCol2; attribute vec3 aAux;
      uniform float uTime, uHz, uScale; uniform vec2 uNear; varying vec3 vCol; varying float vOn;
      #include <fog_pars_vertex>
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float ph = fract(uTime * uHz + aAux.y);
        float on = aAux.z < 0.5 ? 1.0 : (aAux.z < 1.5 ? step(ph, 0.5) * (0.25 + 0.75 * smoothstep(0.5, 0.35, ph)) : 1.0);
        vCol = aAux.z > 1.5 ? (ph < 0.5 ? aCol : aCol2) * (0.6 + 0.4 * step(0.5, fract(ph * 4.0))) : aCol;
        // a light right by the camera (a nav light beside the door you ride at) would fill the view: fade it out
        vOn = on * (uNear.y > 0.0 ? smoothstep(uNear.x, uNear.y, -mvPosition.z) : 1.0);
        gl_PointSize = clamp(aAux.x * uScale / max(1.0, -mvPosition.z), 1.5, 64.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D uMap; varying vec3 vCol; varying float vOn;
      #include <fog_pars_fragment>
      void main(){
        float a = texture2D(uMap, gl_PointCoord).r * vOn;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vCol * a * 1.3, a);
        #include <fog_fragment>
      }`
  }));
  const pts = new THREE.Points(BAG.add(g), m);
  pts.frustumCulled = false;
  return pts;
}

/** Text on a canvas (white or coloured), for signs and stencils. */
export function textCanvas(text, { w = 1024, h = 192, font = '900 140px "Arial Black", Impact, sans-serif', colour = '#fff', glow = null, bg = null } = {}) {
  const c = canvas(w, h), g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  const m = g.measureText(text).width;
  g.save(); g.translate(w / 2, h / 2); if (m > w * 0.94) g.scale(w * 0.94 / m, 1);
  if (glow) { g.shadowColor = glow; g.shadowBlur = h * 0.12; }
  g.fillStyle = colour; g.fillText(text, 0, 0);
  if (glow) { g.shadowBlur = h * 0.04; g.fillText(text, 0, 0); }
  g.restore();
  return c;
}
