// Moonlit stratocumulus deck: a raymarched slab between CLOUD_Y[0] and CLOUD_Y[1].
// Shape and detail come from a tileable 3D noise texture baked once at boot (Perlin-Worley base, Worley billows,
// low-frequency coverage). The slab is drawn by a camera-centred back-faced box pushed to the far plane, so every
// pixel whose view ray crosses the layer marches it front to back with one shadow tap towards the moon or sun.
import * as THREE from 'three';
import { mulberry32 } from '../utils.js';

const N = 64; // voxels per side

// ---------------- Tileable noise (period in lattice cells)
function perlinTile(rng, P) {
  const g = new Float32Array(P * P * P * 3);
  for (let i = 0; i < P * P * P; i++) {
    let x, y, z, l;
    do { x = rng() * 2 - 1; y = rng() * 2 - 1; z = rng() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 0.01);
    l = Math.sqrt(l); g[i * 3] = x / l; g[i * 3 + 1] = y / l; g[i * 3 + 2] = z / l;
  }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y, z) => { // x,y,z in lattice units, wraps at P
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = fade(xf), v = fade(yf), w = fade(zf);
    let s = 0;
    for (let c = 0; c < 8; c++) {
      const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
      const ix = (xi + dx) % P, iy = (yi + dy) % P, iz = (zi + dz) % P;
      const k = ((iz * P + iy) * P + ix) * 3;
      const d = g[k] * (xf - dx) + g[k + 1] * (yf - dy) + g[k + 2] * (zf - dz);
      s += d * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
    }
    return s; // about -0.9..0.9
  };
}

function worleyTile(rng, C) {
  // feature points on a grid padded by one cell on every side, stored as absolute positions, so lookups never wrap
  const P = C + 2, fx = new Float32Array(P * P * P), fy = new Float32Array(P * P * P), fz = new Float32Array(P * P * P);
  const f = new Float32Array(C * C * C * 3);
  for (let i = 0; i < f.length; i++) f[i] = rng();
  for (let z = 0; z < P; z++) for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
    const k = ((((z - 1 + C) % C) * C + ((y - 1 + C) % C)) * C + ((x - 1 + C) % C)) * 3, j = (z * P + y) * P + x;
    fx[j] = x - 1 + f[k]; fy[j] = y - 1 + f[k + 1]; fz[j] = z - 1 + f[k + 2];
  }
  return (x, y, z) => { // x,y,z in [0,1): returns 1 - F1 distance in cell units
    const px = x * C, py = y * C, pz = z * C;
    const cx = Math.floor(px) + 1, cy = Math.floor(py) + 1, cz = Math.floor(pz) + 1;
    let best = 9;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) {
      let j = ((cz + dz) * P + (cy + dy)) * P + cx - 1;
      for (let dx = 0; dx < 3; dx++, j++) {
        const ox = fx[j] - px, oy = fy[j] - py, oz = fz[j] - pz;
        const d = ox * ox + oy * oy + oz * oz;
        if (d < best) best = d;
      }
    }
    return 1 - Math.min(1, Math.sqrt(best));
  };
}

function normalise(a, lo = 0.01, hi = 0.99) {
  // percentile stretch so every channel spans 0..1
  const s = Float32Array.from(a).sort();
  const a0 = s[Math.floor(s.length * lo)], a1 = s[Math.floor(s.length * hi)];
  for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, (a[i] - a0) / (a1 - a0)));
}

/** RGBA 64^3: R Perlin-Worley shape, G Worley billows, B low-frequency coverage. */
export function makeCloudNoise(seed = 1206) {
  const rng = mulberry32(seed);
  const p4 = perlinTile(rng, 4), p8 = perlinTile(rng, 8), p16 = perlinTile(rng, 16), p2 = perlinTile(rng, 2), p5 = perlinTile(rng, 4);
  const w4 = worleyTile(rng, 4), w8 = worleyTile(rng, 8), w16 = worleyTile(rng, 16), w12 = worleyTile(rng, 6), w24 = worleyTile(rng, 12);
  const n3 = N * N * N;
  const R = new Float32Array(n3), Gc = new Float32Array(n3), B = new Float32Array(n3), B2 = new Float32Array(N * N);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const u = x / N, w = z / N;
    B2[z * N + x] = p2(u * 2, 0.5, w * 2) + p5(u * 4, 1.5, w * 4) * 0.35;
  }
  let i = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
    const u = x / N, v = y / N, w = z / N;
    const per = p4(u * 4, v * 4, w * 4) + p8(u * 8, v * 8, w * 8) * 0.5 + p16(u * 16, v * 16, w * 16) * 0.25;
    const wor = w4(u, v, w) * 0.625 + w8(u, v, w) * 0.25 + w16(u, v, w) * 0.125;
    // Perlin-Worley: billowy cells with Perlin connectivity
    const pw = (per * 0.5 + 0.5);
    R[i] = pw - (1 - wor) * 0.75;
    Gc[i] = w12(u, v, w) * 0.65 + w24(u, v, w) * 0.35;
    B[i] = B2[z * N + x];
  }
  normalise(R); normalise(Gc); normalise(B, 0.02, 0.98);
  const data = new Uint8Array(n3 * 4);
  for (let k = 0; k < n3; k++) {
    data[k * 4] = R[k] * 255; data[k * 4 + 1] = Gc[k] * 255; data[k * 4 + 2] = B[k] * 255; data[k * 4 + 3] = 255;
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// World-space periods of the three noise uses (metres).
export const CLOUD_SCALES = { SHAPE: 2900, DETAIL: 470, COV_A: 24000, COV_B: 8300 };

const VERT = `
  varying vec3 vDir;
  void main(){
    vDir = position;
    vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
    gl_Position = p.xyww;
  }`;

const FRAG = `
  precision highp sampler3D;
  uniform sampler3D uNoise; uniform sampler2D uCity;
  uniform vec4 uOffs; uniform vec2 uCityUV; uniform float uCityTile, uCityGain;
  uniform vec2 uSlab; uniform float uCover, uDens, uDetail, uMaxDist, uPix;
  uniform int uSteps; uniform int uShadow;
  uniform vec3 uLight, uLightCol, uTop, uBelly, uDawnTop, uDawnBelly, uHaze, uFlashPos;
  uniform float uDawn, uFlash, uStorm, uFrame;
  varying vec3 vDir;
  const float SHAPE = ${CLOUD_SCALES.SHAPE.toFixed(1)}, DETAIL = ${CLOUD_SCALES.DETAIL.toFixed(1)}, COVA = ${CLOUD_SCALES.COV_A.toFixed(1)}, COVB = ${CLOUD_SCALES.COV_B.toFixed(1)};
  const float VOX = ${(1 / N).toFixed(6)};

  float coverage(vec2 xz){
    float a = textureLod(uNoise, vec3(xz.x / COVA, 0.31, xz.y / COVA + uOffs.z), 0.0).b;
    float b = textureLod(uNoise, vec3(xz.x / COVB + 0.37, 0.71, xz.y / COVB + uOffs.w), 0.0).b;
    return clamp(uCover + (a * 0.72 + b * 0.38 - 0.55) * 1.35, 0.0, 1.0);
  }
  // base field: > 0 inside the cloud. Flat bases, domed tops that only the strongest cells reach.
  float shapeF(vec3 p, float cov, float lod, out float h){
    h = (p.y - uSlab.x) / (uSlab.y - uSlab.x);
    vec3 tc = vec3(p.x / SHAPE + h * 0.04, p.y / (SHAPE * 0.42), p.z / SHAPE + uOffs.x);
    float s = textureLod(uNoise, tc, lod).r;
    float floorK = smoothstep(0.0, 0.07, h);
    return s * floorK - (1.0 - cov) - h * h * 0.42 - (1.0 - floorK) * 0.3;
  }
  float hg(float g, float c){ float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5); }

  void main(){
    vec3 ro = cameraPosition, rd = normalize(vDir);
    float t0, t1;
    if (abs(rd.y) < 1e-5) {
      if (ro.y < uSlab.x || ro.y > uSlab.y) discard;
      t0 = 0.0; t1 = uMaxDist;
    } else {
      float ta = (uSlab.y - ro.y) / rd.y, tb = (uSlab.x - ro.y) / rd.y;
      t0 = max(min(ta, tb), 0.0); t1 = max(ta, tb);
    }
    if (t1 <= t0 || t0 > uMaxDist) discard;
    t1 = min(t1, uMaxDist);
    float span = min(t1 - t0, 3200.0 + t0 * 0.25);
    float dt = span / float(uSteps);
    float jit = fract(sin(dot(gl_FragCoord.xy + vec2(uFrame * 7.31, uFrame * 3.17), vec2(12.9898, 78.233))) * 43758.5453);

    vec3 pa = ro + rd * t0, pb = ro + rd * (t0 + span);
    float c0 = coverage(pa.xz), c1 = coverage(pb.xz);
    // city light bouncing up onto the cloud bellies, from the land 2 km below
    vec3 city = textureLod(uCity, vec2(pb.x / uCityTile, pb.z / uCityTile) + uCityUV, 5.0).rgb * uCityGain;

    float cosL = dot(rd, uLight);
    float phase = mix(hg(0.6, cosL), hg(-0.25, cosL), 0.35);
    phase = min(phase, 6.0);
    vec3 top = mix(uTop, uDawnTop, uDawn), belly = mix(uBelly, uDawnBelly, uDawn);
    float lightUp = max(uLight.y, 0.12);
    float slabH = uSlab.y - uSlab.x;

    // March: coarse steps through empty air; on the first density step back and continue at a third of the step,
    // which puts the samples where the eye actually sees the cloud (its top few tens of metres).
    float T = 1.0; vec3 L = vec3(0.0);
    float firstHit = -1.0;
    float dtc = span / float(uSteps), dtf = dtc * 0.34;
    float tEnd = t0 + span;
    float t = t0 + dtc * jit;
    bool fine = false; int empty = 0;
    for (int i = 0; i < 96; i++) {
      if (i >= uSteps * 2 + 6 || t > tEnd) break;
      vec3 p = ro + rd * t;
      float fi = (t - t0) / span;
      float cov = mix(c0, c1, fi);
      float lod = max(0.0, log2(t * uPix / (SHAPE * VOX * 0.42)));
      float h;
      float b = shapeF(p, cov, lod, h);
      if (!fine) {
        if (b > 0.0) { fine = true; empty = 0; t = max(t0, t - dtc * 0.66); continue; }
        t += dtc; continue;
      }
      float dt = dtf;
      t += dtf;
      if (b <= 0.0) { if (++empty > 3) fine = false; continue; }
      empty = 0;
      float d = b * 4.5;
      float dw = uDetail * (1.0 - smoothstep(3000.0, 11000.0, t));
      if (dw > 0.01) {
        float dl = max(0.0, log2(t * uPix / (DETAIL * VOX)));
        float e = textureLod(uNoise, vec3(p.x / DETAIL, p.y / (DETAIL * 0.8) - h * 0.3, p.z / DETAIL + uOffs.y), dl).g;
        d -= (1.0 - e) * 0.55 * dw;
      }
      d = clamp(d, 0.0, 1.0);
      if (d <= 0.002) continue;
      if (firstHit < 0.0) firstHit = t;
      float sig = d * uDens;
      // optical depth towards the light: one local tap plus the slab above it at the local coverage
      float od = (1.0 - h) * slabH / lightUp * cov * 0.0022;
      if (uShadow > 0) {
        float hh;
        float bs = shapeF(p + uLight * 120.0, cov, lod + 1.0, hh);
        od += max(bs, 0.0) * 4.5 * 120.0 * uDens;
      }
      float beer = exp(-od) * 0.72 + exp(-od * 0.22) * 0.28;
      float powder = 1.0 - exp(-sig * 140.0);
      vec3 amb = mix(belly, top, smoothstep(0.0, 1.0, h)) + city * (1.0 - h) * (1.0 - h);
      vec3 S = uLightCol * beer * phase * mix(0.55, 1.0, powder) + amb;
      S += vec3(0.75, 0.8, 1.0) * uFlash * (0.35 + 7.0 * exp(-length(p - uFlashPos) / 900.0));
      float Tr = exp(-sig * dt);
      L += T * S * (1.0 - Tr);
      T *= Tr;
      if (T < 0.015) break;
    }
    float alpha = 1.0 - T;
    if (alpha < 0.002) discard;
    // cores read as solid (no sea glints leaking through the last few percent), light scaled with the alpha
    float a2 = min(1.0, alpha / 0.94);
    L *= a2 / alpha; alpha = a2;
    float tf = firstHit > 0.0 ? firstHit : t0;
    float fog = 1.0 - exp(-tf / 15000.0);
    L = mix(L, uHaze * alpha, fog * 0.8);
    float fade = 1.0 - smoothstep(uMaxDist * 0.72, uMaxDist, tf);
    gl_FragColor = vec4(L * fade, alpha * fade);
  }`;

/**
 * Build the deck. quality: { cloudSteps, cloudShadow, cloudDetail }.
 * Returns { mesh (a group to add to the scene), material, uniforms, setQuality(q), setDirect(on), update(...), prerender(renderer, camera) }.
 */
export function buildCloudDeck({ slab, cityTex, cityTile, storm, quality }) {
  const noise = makeCloudNoise();
  const u = {
    uNoise: { value: noise }, uCity: { value: cityTex }, uCityTile: { value: cityTile }, uCityUV: { value: new THREE.Vector2() }, uCityGain: { value: 0.9 },
    uOffs: { value: new THREE.Vector4() }, uSlab: { value: new THREE.Vector2(slab[0], slab[1]) },
    uCover: { value: storm ? 0.84 : 0.55 }, uDens: { value: 0.03 }, uDetail: { value: 1 }, uMaxDist: { value: 42000 }, uPix: { value: 0.002 },
    uSteps: { value: 14 }, uShadow: { value: 1 },
    uLight: { value: new THREE.Vector3(0, 1, 0) }, uLightCol: { value: new THREE.Color() },
    uTop: { value: new THREE.Color() }, uBelly: { value: new THREE.Color() },
    uDawnTop: { value: new THREE.Color('#5E4A58') }, uDawnBelly: { value: new THREE.Color('#2A1E26') }, uDawn: { value: 0 },
    uHaze: { value: new THREE.Color() }, uFlash: { value: 0 }, uFrame: { value: 0 }, uFlashPos: { value: new THREE.Vector3() }, uStorm: { value: storm ? 1 : 0 }
  };
  const material = new THREE.ShaderMaterial({
    uniforms: u, vertexShader: VERT, fragmentShader: FRAG,
    side: THREE.BackSide, transparent: true, depthWrite: false, premultipliedAlpha: true, fog: false
  });
  const box = new THREE.BoxGeometry(2, 2, 2);
  // direct: marched in the main scene at full resolution (inside the cabin only the windows pass the depth test)
  const mesh = new THREE.Mesh(box, material);
  mesh.name = 'cloudDeck';
  mesh.frustumCulled = false;
  mesh.renderOrder = -3;
  // offscreen: marched at reduced resolution into a target, then laid behind the scene by a far-plane composite
  const offMesh = new THREE.Mesh(box, material);
  offMesh.frustumCulled = false;
  const offScene = new THREE.Scene();
  offScene.add(offMesh);
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false });
  const compMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: rt.texture }, uInvRes: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2(1, 1) } },
    vertexShader: VERT,
    // a small tent filter over the low-resolution march to soften its jitter grain
    fragmentShader: `uniform sampler2D uTex; uniform vec2 uInvRes, uTexel;
      void main(){
        vec2 uv = gl_FragCoord.xy * uInvRes, o = uTexel * 0.75;
        vec4 c = texture2D(uTex, uv) * 0.4;
        c += (texture2D(uTex, uv + vec2(o.x, o.y)) + texture2D(uTex, uv + vec2(-o.x, o.y)) + texture2D(uTex, uv + vec2(o.x, -o.y)) + texture2D(uTex, uv - o)) * 0.15;
        gl_FragColor = c;
      }`,
    side: THREE.BackSide, transparent: true, depthWrite: false, premultipliedAlpha: true, fog: false
  });
  const composite = new THREE.Mesh(box, compMat);
  composite.name = 'cloudDeckComposite';
  composite.frustumCulled = false;
  composite.renderOrder = -3;
  const group = new THREE.Group();
  group.add(mesh, composite);
  const _size = new THREE.Vector2(), _clear = new THREE.Color();
  let scale = 0.5, maxPix = Infinity, effScale = 0.5, direct = false, frame = 0;
  const deck = {
    mesh: group, material, uniforms: u, noise,
    setQuality(q) {
      u.uSteps.value = q.cloudSteps || 12;
      u.uShadow.value = q.cloudShadow ? 1 : 0;
      u.uDetail.value = q.cloudDetail ? 1 : 0.35;
      scale = q.cloudScale || 0.5;
      maxPix = q.cloudPix || Infinity;
    },
    /** Direct mode for interiors, where the depth test leaves only the windows to march. */
    setDirect(on) { direct = on; mesh.visible = on; composite.visible = !on; },
    /** offset: metres the ground has scrolled along +Z; camera: for the per-pixel footprint used to pick mip levels. */
    update(offset, cityOffset, camera, heightPx) {
      const f = (s) => -((offset / s) % 1);
      u.uOffs.value.set(f(CLOUD_SCALES.SHAPE), f(CLOUD_SCALES.DETAIL), f(CLOUD_SCALES.COV_A), f(CLOUD_SCALES.COV_B));
      u.uCityUV.value.set(0, -((cityOffset / cityTile) % 1));
      if (camera && heightPx) u.uPix.value = 2 * Math.tan(camera.fov * Math.PI / 360) / (heightPx * (direct ? 1 : effScale));
      u.uFrame.value = (frame = (frame + 1) % 997);
    },
    /** Called just before the frame is drawn: march the offscreen target with the main camera. */
    prerender(renderer, camera) {
      if (direct || !group.visible || !composite.visible) return;
      let o = group.parent;
      while (o) { if (!o.visible) return; o = o.parent; }
      renderer.getDrawingBufferSize(_size);
      // the march's cost is per pixel: its share of the frame, capped by the preset's pixel budget
      const full = _size.x * _size.y * scale * scale;
      effScale = full > maxPix ? scale * Math.sqrt(maxPix / full) : scale;
      const w = Math.max(1, Math.ceil(_size.x * effScale)), h = Math.max(1, Math.ceil(_size.y * effScale));
      if (rt.width !== w || rt.height !== h) { rt.setSize(w, h); compMat.uniforms.uTexel.value.set(1 / w, 1 / h); }
      compMat.uniforms.uInvRes.value.set(1 / _size.x, 1 / _size.y);
      camera.updateMatrixWorld();
      const prevRT = renderer.getRenderTarget(), prevA = renderer.getClearAlpha();
      renderer.getClearColor(_clear);
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      renderer.render(offScene, camera);
      renderer.setRenderTarget(prevRT);
      renderer.setClearColor(_clear, prevA);
    }
  };
  deck.setDirect(false);
  deck.setQuality(quality);
  return deck;
}
