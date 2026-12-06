// Night sky, moon, stars, cloud layers, flight-level wisps, sea, coastline city lights, rain, lightning and dawn.
// Everything below the airliner scrolls past at +85 m/s along Z (Airliner Frame) and wraps in tiles.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { G } from '../state.js';
import { CONFIG, QUALITY } from '../config.js';
import { mulberry32, Simplex, clamp, lerp, DEG } from '../utils.js';
import { makeCloudPuff, makeMoon, makeSeaNormal, makeGlow } from '../textures.js';

const E = CONFIG.env;
const AIR = CONFIG.physics.AIR_SPEED;

const NOISE_GLSL = `
  float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hash13(i), hash13(i+vec3(1,0,0)), f.x), mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x), mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }`;

export function buildEnvironment(qualityName, weather) {
  const q = QUALITY[qualityName] || QUALITY.medium;
  const group = new THREE.Group();
  group.name = 'environment';
  const rng = mulberry32(20261206);
  const storm = weather === 'storm';

  const moonDir = new THREE.Vector3(
    Math.sin(E.MOON_AZ_DEG * DEG) * Math.cos(E.MOON_ELEV_DEG * DEG),
    Math.sin(E.MOON_ELEV_DEG * DEG),
    -Math.cos(E.MOON_AZ_DEG * DEG) * Math.cos(E.MOON_ELEV_DEG * DEG)).normalize();
  const sunDir = new THREE.Vector3(0, -0.05, -1).normalize();

  // ---------------- Sky dome
  const domeMat = new THREE.ShaderMaterial({
    uniforms: {
      zenith: { value: new THREE.Color(E.ZENITH) }, horizon: { value: new THREE.Color(E.HORIZON) },
      below: { value: new THREE.Color('#0E1424') }, moonDir: { value: moonDir }, flash: { value: 0 },
      dawn: { value: 0 }, storm: { value: storm ? 1 : 0 }, sunDir: { value: sunDir }, opacity: { value: 1 }
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: NOISE_GLSL + `
      uniform vec3 zenith, horizon, below, moonDir, sunDir; uniform float flash, dawn, storm, opacity;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.45));
        col = mix(col, below, smoothstep(0.0, -0.08, h));
        // milky way: a tilted great circle with noisy dust
        vec3 bn = normalize(vec3(0.55, 0.35, 0.76));
        float band = exp(-pow(dot(d, bn) * 6.0, 2.0));
        float dust = fbm(d * 9.0) * fbm(d * 23.0 + 4.0);
        col += vec3(0.55, 0.6, 0.8) * band * dust * 0.045 * (1.0 - storm) * smoothstep(-0.05, 0.25, h);
        // moon halo
        float md = max(dot(d, moonDir), 0.0);
        col += vec3(0.5, 0.58, 0.78) * pow(md, 60.0) * 0.12 * (1.0 - storm * 0.8);
        // storm: heavy dark overcast with lightning illumination
        float cloudy = storm * smoothstep(-0.1, 0.4, h) * (0.6 + 0.4 * fbm(d * 4.0));
        col = mix(col, vec3(0.012, 0.014, 0.022), cloudy * 0.8);
        col += vec3(0.6, 0.65, 0.85) * flash * (0.4 + 0.6 * fbm(d * 5.0 + flash));
        // pre-dawn glow towards the sun
        float sd = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z))), 0.0);
        col += vec3(1.0, 0.45, 0.15) * dawn * pow(sd, 3.0) * exp(-max(h, 0.0) * 6.0) * 0.35;
        gl_FragColor = vec4(col, opacity);
      }`,
    side: THREE.BackSide, depthWrite: false, transparent: false, fog: false,
    // Custom blending keeps the dome in the opaque pass (drawn first, renderOrder -10) while still fading over the dawn sky.
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(15000, 48, 24), domeMat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  group.add(dome);

  // ---------------- Dawn sky (Three.js Sky addon), faded in by setTimeOfDay
  const sky = new Sky();
  sky.scale.setScalar(14000);
  sky.material.uniforms.turbidity.value = 4;
  sky.material.uniforms.rayleigh.value = 2.2;
  sky.material.uniforms.mieCoefficient.value = 0.006;
  sky.material.uniforms.mieDirectionalG.value = 0.85;
  sky.material.depthWrite = false;
  sky.renderOrder = -11;
  sky.visible = false;
  sky.frustumCulled = false;
  group.add(sky);

  // ---------------- Stars
  const starCount = E.STARS;
  const sPos = new Float32Array(starCount * 3), sSize = new Float32Array(starCount), sPhase = new Float32Array(starCount), sCol = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    let x, y, z;
    do { x = rng() * 2 - 1; y = rng() * 2 - 1; z = rng() * 2 - 1; } while (x * x + y * y + z * z > 1 || y < -0.05);
    const l = Math.hypot(x, y, z);
    sPos[i * 3] = x / l * 13000; sPos[i * 3 + 1] = y / l * 13000; sPos[i * 3 + 2] = z / l * 13000;
    sSize[i] = 0.8 + Math.pow(rng(), 6) * 2.4;
    sPhase[i] = rng() * 100;
    const t = rng();
    sCol[i * 3] = 0.8 + t * 0.2; sCol[i * 3 + 1] = 0.85 + (1 - Math.abs(t - 0.5)) * 0.1; sCol[i * 3 + 2] = 1.0 - t * 0.25;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
  starGeo.setAttribute('aCol', new THREE.BufferAttribute(sCol, 3));
  const starMat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, pr: { value: 1 }, fade: { value: storm ? 0.08 : 1 } },
    vertexShader: `attribute float aSize; attribute float aPhase; attribute vec3 aCol; uniform float time, pr, fade; varying float vA; varying vec3 vC;
      void main(){ vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww;
        float tw = 0.65 + 0.35 * sin(time * (1.5 + fract(aPhase) * 3.0) + aPhase);
        vA = tw * fade * smoothstep(-0.02, 0.15, normalize(position).y); vC = aCol; gl_PointSize = aSize * pr; }`,
    fragmentShader: `varying float vA; varying vec3 vC; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard; gl_FragColor = vec4(vC * 1.4, vA * (1.0 - d * 4.0)); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -9;
  stars.frustumCulled = false;
  group.add(stars);

  // ---------------- Moon
  const moonTex = makeMoon(256);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false, color: new THREE.Color(1.6, 1.6, 1.7) }));
  moon.scale.setScalar(1300);
  moon.renderOrder = -8;
  moon.frustumCulled = false;
  group.add(moon);

  // ---------------- Lights
  const moonLight = new THREE.DirectionalLight(0xB8C8FF, 0.9);
  moonLight.castShadow = q.shadows > 0;
  moonLight.shadow.mapSize.set(Math.max(512, q.shadows), Math.max(512, q.shadows));
  const sc = moonLight.shadow.camera;
  sc.left = -20; sc.right = 20; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 260;
  moonLight.shadow.bias = -0.0006;
  moonLight.shadow.normalBias = 0.03;
  group.add(moonLight);
  group.add(moonLight.target);
  const hemi = new THREE.HemisphereLight(0x2A3858, 0x05070A, 0.55);
  group.add(hemi);
  const flashLight = new THREE.DirectionalLight(0xC8D4FF, 0);
  flashLight.position.set(200, 900, -300);
  group.add(flashLight);

  // ---------------- Cloud layer (instanced soft billboards)
  const puff = makeCloudPuff(128, 3);
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: puff }, uOffset: { value: 0 }, uTile: { value: E.CLOUD_TILE }, uCam: { value: new THREE.Vector3() },
      uTop: { value: new THREE.Color(storm ? '#2E3650' : '#7E92B8') }, uBelly: { value: new THREE.Color(storm ? '#0B0E18' : '#1A2236') },
      uFlash: { value: 0 }, uDawnTop: { value: new THREE.Color('#FFC08A') }, uDawnBelly: { value: new THREE.Color('#7A5E72') }, uDawn: { value: 0 },
      uFlashPos: { value: new THREE.Vector3() }
    },
    vertexShader: `
      uniform float uOffset, uTile; uniform vec3 uCam; uniform vec3 uFlashPos;
      attribute float aSeed;
      varying vec2 vUv; varying float vFade; varying float vAbove; varying float vSeed; varying float vFlashD;
      void main(){
        vec3 c = vec3(instanceMatrix[3]);
        float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
        c.z = mod(c.z + uOffset - uCam.z + uTile * 0.5, uTile) - uTile * 0.5 + uCam.z;
        c.x = mod(c.x - uCam.x + uTile * 0.5, uTile) - uTile * 0.5 + uCam.x;
        float hd = length(c.xz - uCam.xz);
        vFade = 1.0 - smoothstep(uTile * 0.32, uTile * 0.48, hd);
        vAbove = clamp((uCam.y - c.y) / 500.0, 0.0, 1.0);
        vFlashD = length(c - uFlashPos);
        vec4 mv = viewMatrix * vec4(c, 1.0);
        mv.xy += position.xy * vec2(sx, sy);
        gl_Position = projectionMatrix * mv;
        vUv = uv; vSeed = aSeed;
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform vec3 uTop, uBelly, uDawnTop, uDawnBelly; uniform float uFlash, uDawn;
      varying vec2 vUv; varying float vFade; varying float vAbove; varying float vSeed; varying float vFlashD;
      void main(){
        vec2 uv = vUv;
        if (vSeed > 0.5) uv.x = 1.0 - uv.x;
        float a = texture2D(map, uv).a;
        if (a < 0.01) discard;
        float lit = clamp(vUv.y * 0.7 + vAbove * 0.55 - 0.15 + (vSeed - 0.5) * 0.2, 0.0, 1.0);
        vec3 top = mix(uTop, uDawnTop, uDawn), belly = mix(uBelly, uDawnBelly, uDawn);
        vec3 col = mix(belly, top, lit);
        col += vec3(0.75, 0.8, 1.0) * uFlash * (0.25 + 1.6 * exp(-vFlashD / 1800.0));
        gl_FragColor = vec4(col, min(1.0, a * 1.25) * vFade);
      }`,
    transparent: true, depthWrite: false
  });
  const maxClouds = QUALITY.ultra.clouds;
  const cloudGeo = new THREE.PlaneGeometry(1, 1);
  const seeds = new Float32Array(maxClouds);
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, maxClouds);
  const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  {
    let i = 0;
    const clumps = Math.ceil(maxClouds / 6);
    const sx = new Simplex(rng);
    while (i < maxClouds) {
      // clumps arranged with noise so there are gaps through to the sea
      let cx, cz, tries = 0;
      do { cx = (rng() - 0.5) * E.CLOUD_TILE; cz = (rng() - 0.5) * E.CLOUD_TILE; tries++; } while (sx.noise2(cx / 2600, cz / 2600) < -0.1 && tries < 20);
      const cy = lerp(E.CLOUD_Y[0], E.CLOUD_Y[1], rng());
      const n = 4 + Math.floor(rng() * 5);
      for (let k = 0; k < n && i < maxClouds; k++, i++) {
        const w = 220 + rng() * 380;
        pos.set(cx + (rng() - 0.5) * 700, cy + (rng() - 0.5) * 120, cz + (rng() - 0.5) * 700);
        scl.set(w, w * (0.42 + rng() * 0.2), 1);
        m4.compose(pos, quat, scl);
        clouds.setMatrixAt(i, m4);
        seeds[i] = rng();
      }
      void clumps;
    }
  }
  cloudGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  clouds.count = q.clouds;
  clouds.frustumCulled = false;
  clouds.renderOrder = -3;
  group.add(clouds);

  // ---------------- Flight-level wisps streaming past at 85 m/s
  const wispMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: puff }, uOffset: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(260, 120, 420) },
      uCol: { value: new THREE.Color(storm ? '#3A4258' : '#6E7FA4') }, uFlash: { value: 0 }, uAlpha: { value: storm ? 0.32 : 0.16 } },
    vertexShader: `
      uniform float uOffset; uniform vec3 uCam, uBox; attribute float aSeed; varying vec2 vUv; varying float vF;
      void main(){
        vec3 c = vec3(instanceMatrix[3]);
        float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
        c.z += uOffset * (0.9 + aSeed * 0.2);
        c = mod(c - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
        vec3 rel = c - uCam;
        vF = (1.0 - smoothstep(0.35, 0.5, max(abs(rel.x) / uBox.x, abs(rel.z) / uBox.z))) * smoothstep(8.0, 30.0, length(rel));
        vec4 mv = viewMatrix * vec4(c, 1.0);
        mv.xy += position.xy * vec2(sx, sy);
        gl_Position = projectionMatrix * mv; vUv = uv;
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uCol; uniform float uFlash, uAlpha; varying vec2 vUv; varying float vF;
      void main(){ float a = texture2D(map, vUv).a * uAlpha * vF; if (a < 0.003) discard; gl_FragColor = vec4(uCol + uFlash * 0.8, a); }`,
    transparent: true, depthWrite: false
  });
  const wispGeo = new THREE.PlaneGeometry(1, 1);
  const wispSeeds = new Float32Array(E.WISPS);
  const wisps = new THREE.InstancedMesh(wispGeo, wispMat, E.WISPS);
  for (let i = 0; i < E.WISPS; i++) {
    pos.set((rng() - 0.5) * 260, (rng() - 0.5) * 120, (rng() - 0.5) * 420);
    const w = 14 + rng() * 40;
    scl.set(w, w * 0.4, 1);
    m4.compose(pos, quat, scl);
    wisps.setMatrixAt(i, m4);
    wispSeeds[i] = rng();
  }
  wispGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(wispSeeds, 1));
  wisps.frustumCulled = false;
  wisps.renderOrder = 2;
  group.add(wisps);

  // ---------------- Sea and coastline (shared land mask), 3,000 m below
  const TILE = E.GROUND_TILE;
  const maskSize = 512;
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = maskCanvas.height = maskSize;
  const mg = maskCanvas.getContext('2d');
  const coastSx = new Simplex(mulberry32(99));
  const landAt = (u, v) => { // u,v in [0,1): tileable land field
    const a = u * Math.PI * 2, b = v * Math.PI * 2;
    const n = coastSx.noise3(Math.cos(a) * 1.2, Math.sin(a) * 1.2, Math.cos(b) * 0.9 + Math.sin(b) * 1.1) * 0.8 +
      coastSx.noise3(Math.cos(a) * 3.5 + 7, Math.sin(a) * 3.5, Math.sin(b) * 3.5 + 2) * 0.25;
    return n + (Math.sin(u * Math.PI * 2) * 0.35);
  };
  const mimg = mg.createImageData(maskSize, maskSize);
  for (let y = 0; y < maskSize; y++) for (let x = 0; x < maskSize; x++) {
    const l = landAt(x / maskSize, y / maskSize);
    const i = (y * maskSize + x) * 4;
    const land = clamp((l - 0.05) * 12, 0, 1);
    mimg.data[i] = mimg.data[i + 1] = mimg.data[i + 2] = Math.round(land * 255); mimg.data[i + 3] = 255;
  }
  mg.putImageData(mimg, 0, 0);
  const maskTex = new THREE.CanvasTexture(maskCanvas);
  maskTex.wrapS = maskTex.wrapT = THREE.RepeatWrapping;
  const seaNormal = makeSeaNormal(256);
  const seaMat = new THREE.ShaderMaterial({
    uniforms: {
      uOffset: { value: 0 }, uTile: { value: TILE }, uMask: { value: maskTex }, uNormal: { value: seaNormal },
      uMoon: { value: moonDir }, uCam: { value: new THREE.Vector3() }, uSea: { value: new THREE.Color('#0A1A2A') },
      uLand: { value: new THREE.Color('#06080A') }, uFar: { value: new THREE.Color(E.HORIZON) }, uWaves: { value: q.seaWaves ? 1 : 0 },
      uTime: { value: 0 }, uFlash: { value: 0 }, uDawn: { value: 0 }, uSun: { value: sunDir }, uStorm: { value: storm ? 1 : 0 }
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float uOffset, uTile, uWaves, uTime, uFlash, uDawn, uStorm; uniform sampler2D uMask, uNormal; uniform vec3 uMoon, uCam, uSea, uLand, uFar, uSun;
      varying vec3 vW;
      void main(){
        vec2 p = vec2(vW.x, vW.z - uOffset);
        float land = texture2D(uMask, p / uTile).r;
        vec3 n = vec3(0.0, 1.0, 0.0);
        if (uWaves > 0.5) {
          vec3 n1 = texture2D(uNormal, p / 900.0 + vec2(uTime * 0.004, 0.0)).xzy * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormal, p / 380.0 - vec2(0.0, uTime * 0.006)).xzy * 2.0 - 1.0;
          n = normalize(vec3(n1.x + n2.x, 6.0, n1.z + n2.z));
        }
        vec3 v = normalize(uCam - vW);
        float fres = pow(1.0 - max(dot(v, n), 0.0), 4.0);
        vec3 r = reflect(-v, n);
        float glint = pow(max(dot(r, uMoon), 0.0), 900.0) * 18.0 + pow(max(dot(r, uMoon), 0.0), 60.0) * 0.25;
        vec3 sea = uSea * (0.6 + 0.4 * fres) + vec3(0.75, 0.82, 1.0) * glint * (1.0 - uStorm * 0.85) * (1.0 - land);
        sea += vec3(1.0, 0.55, 0.25) * uDawn * pow(max(dot(r, uSun), 0.0), 40.0) * 2.0 * (1.0 - land);
        vec3 col = mix(sea, uLand, land);
        col += vec3(0.5, 0.55, 0.7) * uFlash * 0.15;
        float dist = length(vW.xz - uCam.xz);
        col = mix(col, uFar * 0.55, smoothstep(9000.0, 30000.0, dist));
        gl_FragColor = vec4(col, 1.0);
      }`,
    depthWrite: false
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(TILE * 3, TILE * 3, 1, 1).rotateX(-Math.PI / 2), seaMat);
  sea.position.y = E.SEA_Y;
  sea.renderOrder = -6;
  sea.frustumCulled = false;
  group.add(sea);

  // City lights along the coast (Points), plus ship lights at sea.
  const maxCity = QUALITY.ultra.cityLights;
  const cPos = new Float32Array(maxCity * 3), cCol = new Float32Array(maxCity * 3), cSize = new Float32Array(maxCity);
  const sodium = new THREE.Color('#FFB060'), led = new THREE.Color('#E8F0FF');
  {
    // city centres near the coastline
    const centres = [];
    for (let k = 0; k < 400 && centres.length < 60; k++) {
      const u = rng(), v = rng();
      const l = landAt(u, v);
      if (l > 0.08 && l < 0.35) centres.push([u, v, 0.004 + rng() * 0.012, rng()]);
    }
    let i = 0;
    while (i < maxCity) {
      const c = centres[Math.floor(rng() * centres.length)];
      // radial falloff plus street grid alignment
      const r = Math.pow(rng(), 1.8) * c[2];
      const a = rng() * Math.PI * 2;
      let u = c[0] + Math.cos(a) * r, v = c[1] + Math.sin(a) * r;
      if (rng() < 0.22) { // roads radiating out
        const ra = Math.floor(rng() * 6) * (Math.PI / 3) + c[3];
        const d = rng() * c[2] * 3;
        u = c[0] + Math.cos(ra) * d; v = c[1] + Math.sin(ra) * d;
      }
      u = ((u % 1) + 1) % 1; v = ((v % 1) + 1) % 1;
      if (landAt(u, v) < 0.06) continue;
      cPos[i * 3] = (u - 0.5) * TILE; cPos[i * 3 + 1] = E.SEA_Y + 8; cPos[i * 3 + 2] = (v - 0.5) * TILE;
      const col = rng() < 0.7 ? sodium : led;
      const b = 0.6 + rng() * 0.9;
      cCol[i * 3] = col.r * b; cCol[i * 3 + 1] = col.g * b; cCol[i * 3 + 2] = col.b * b;
      cSize[i] = 2 + rng() * 2;
      i++;
    }
  }
  const cityGeo = new THREE.BufferGeometry();
  cityGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
  cityGeo.setAttribute('aCol', new THREE.BufferAttribute(cCol, 3));
  cityGeo.setAttribute('aSize', new THREE.BufferAttribute(cSize, 1));
  const cityMat = new THREE.ShaderMaterial({
    uniforms: { uOffset: { value: 0 }, uTile: { value: TILE }, uCam: { value: new THREE.Vector3() }, pr: { value: 1 }, uDim: { value: 1 } },
    vertexShader: `uniform float uOffset, uTile, pr; uniform vec3 uCam; attribute vec3 aCol; attribute float aSize; varying vec3 vC; varying float vF;
      void main(){ vec3 p = position; p.z = mod(p.z + uOffset - uCam.z + uTile * 0.5, uTile) - uTile * 0.5 + uCam.z;
        p.x = mod(p.x - uCam.x + uTile * 0.5, uTile) - uTile * 0.5 + uCam.x;
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        vF = 1.0 - smoothstep(uTile * 0.38, uTile * 0.5, length(p.xz - uCam.xz)); vC = aCol; gl_PointSize = aSize * pr; }`,
    fragmentShader: `uniform float uDim; varying vec3 vC; varying float vF; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c,c); if (d > 0.25) discard; gl_FragColor = vec4(vC * 1.15 * uDim, vF * (1.0 - d * 3.0)); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const city = new THREE.Points(cityGeo, cityMat);
  city.frustumCulled = false;
  city.renderOrder = -5;
  city.geometry.setDrawRange(0, q.cityLights);
  group.add(city);

  // ships: a handful of red/green/white points over open water
  const shipPos = [], shipCol = [];
  for (let k = 0; k < 400 && shipPos.length < 36; k++) {
    const u = rng(), v = rng();
    if (landAt(u, v) > -0.2) continue;
    const x = (u - 0.5) * TILE, z = (v - 0.5) * TILE;
    for (const [dx, col] of [[-6, [1, 0.15, 0.1]], [6, [0.1, 1, 0.2]], [0, [1, 1, 0.95]]]) { shipPos.push(x + dx, E.SEA_Y + 6, z); shipCol.push(...col); }
  }
  const shipGeo = new THREE.BufferGeometry();
  shipGeo.setAttribute('position', new THREE.Float32BufferAttribute(shipPos, 3));
  shipGeo.setAttribute('aCol', new THREE.Float32BufferAttribute(shipCol, 3));
  shipGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(new Array(shipPos.length / 3).fill(2.5), 1));
  const ships = new THREE.Points(shipGeo, cityMat);
  ships.frustumCulled = false;
  ships.renderOrder = -5;
  group.add(ships);

  // ---------------- Rain (Night Storm): streaks in a camera-relative box, slanted along the relative wind
  const RAIN = E.RAIN;
  const rPos = new Float32Array(RAIN * 2 * 3), rEnd = new Float32Array(RAIN * 2);
  for (let i = 0; i < RAIN; i++) {
    const x = (rng() - 0.5) * 40, y = (rng() - 0.5) * 30, z = (rng() - 0.5) * 60;
    for (let k = 0; k < 2; k++) { rPos[(i * 2 + k) * 3] = x; rPos[(i * 2 + k) * 3 + 1] = y; rPos[(i * 2 + k) * 3 + 2] = z; rEnd[i * 2 + k] = k; }
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(rEnd, 1));
  const rainMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3(0, -9, AIR) }, uBox: { value: new THREE.Vector3(40, 30, 60) }, uFlash: { value: 0 },
      uShelterMin: { value: new THREE.Vector3() }, uShelterMax: { value: new THREE.Vector3() }, uShelterCut: { value: 0 } },
    vertexShader: `uniform float uTime, uShelterCut; uniform vec3 uCam, uVel, uBox, uShelterMin, uShelterMax; attribute float aEnd; varying float vA;
      void main(){ vec3 p = position + uVel * uTime; p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
        p -= uVel * 0.014 * aEnd; vA = (1.0 - aEnd * 0.8) * (1.0 - smoothstep(12.0, 28.0, length(p - uCam))) * smoothstep(1.0, 3.0, length(p - uCam));
        // no rain inside a shelter box (the cargo bay), except aft of the cut where it blows in through the open ramp
        vec3 q = step(uShelterMin, p) * step(p, uShelterMax);
        if (q.x * q.y * q.z > 0.5 && p.z < uShelterCut) vA = 0.0;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform float uFlash; varying float vA; void main(){ gl_FragColor = vec4(vec3(0.62, 0.68, 0.8) * (0.6 + uFlash * 2.0), vA * 0.35); }`,
    transparent: true, depthWrite: false
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.visible = storm;
  rain.renderOrder = 3;
  group.add(rain);

  // ---------------- State
  const state = {
    offset: 0, time: 0, flash: 0, flashSeq: [], storm, weather, interior: false, dawn: 0,
    lightningTimer: storm ? 5 + rng() * 10 : Infinity, flashPos: new THREE.Vector3(), rng,
    shadowTarget: new THREE.Vector3(), lightningEnabled: true
  };
  const glow = makeGlow(64);

  const env = {
    group, moonDir, sunDir, moonLight, hemi, sky, dome, clouds, wisps, sea, city, rain, stars, moon, glow,
    state,
    get flashLevel() { return state.flash; },
    setQuality(name) {
      const qq = QUALITY[name] || QUALITY.medium;
      clouds.count = qq.clouds;
      city.geometry.setDrawRange(0, qq.cityLights);
      seaMat.uniforms.uWaves.value = qq.seaWaves ? 1 : 0;
      moonLight.castShadow = qq.shadows > 0;
      if (qq.shadows > 0 && moonLight.shadow.mapSize.x !== qq.shadows) {
        moonLight.shadow.mapSize.set(qq.shadows, qq.shadows);
        if (moonLight.shadow.map) { moonLight.shadow.map.dispose(); moonLight.shadow.map = null; }
      }
    },
    setWeather(w) {
      const st = w === 'storm';
      state.storm = st; state.weather = w;
      domeMat.uniforms.storm.value = st ? 1 : 0;
      starMat.uniforms.fade.value = st ? 0.08 : 1;
      cloudMat.uniforms.uTop.value.set(st ? '#2E3650' : '#7E92B8');
      cloudMat.uniforms.uBelly.value.set(st ? '#0B0E18' : '#1A2236');
      wispMat.uniforms.uCol.value.set(st ? '#3A4258' : '#6E7FA4');
      wispMat.uniforms.uAlpha.value = st ? 0.32 : 0.16;
      seaMat.uniforms.uStorm.value = st ? 1 : 0;
      moonLight.intensity = st ? 0.35 : 0.9;
      moon.visible = !st;
      rain.visible = st && !state.interior;
      state.lightningTimer = st ? 3 + rng() * 6 : Infinity;
      env.setTimeOfDay(w === 'predawn' ? 0.15 : 0);
    },
    setInterior(on) {
      state.interior = on;
      wisps.visible = !on;
      rain.visible = state.storm && !on;
    },
    // t: 0 = night, 1 = sun 4 degrees above the horizon. The sun rises from -2 to +4 degrees over t 0.5..1.
    setTimeOfDay(t) {
      state.dawn = t;
      const dawnBlend = clamp((t - 0.25) / 0.45, 0, 1);
      const elev = lerp(-8, 4, clamp(t, 0, 1)) * DEG;
      sunDir.set(-0.35, Math.sin(elev), -Math.cos(elev)).normalize();
      sky.visible = dawnBlend > 0.001;
      sky.material.uniforms.sunPosition.value.copy(sunDir);
      domeMat.uniforms.opacity.value = 1 - dawnBlend;
      domeMat.uniforms.dawn.value = clamp(t * 3, 0, 1);
      starMat.uniforms.fade.value = (state.storm ? 0.08 : 1) * (1 - dawnBlend);
      cloudMat.uniforms.uDawn.value = clamp((t - 0.2) / 0.6, 0, 1);
      seaMat.uniforms.uDawn.value = dawnBlend;
      cityMat.uniforms.uDim.value = 1 - dawnBlend * 0.85;
      moon.material.opacity = 1 - dawnBlend * 0.7;
      const sunK = clamp((t - 0.45) / 0.55, 0, 1);
      moonLight.color.set(0xB8C8FF).lerp(new THREE.Color(0xFFC890), sunK);
      moonLight.intensity = lerp(state.storm ? 0.35 : 0.9, 2.6, sunK);
      hemi.color.set(0x2A3858).lerp(new THREE.Color(0x9AB0D8), sunK);
      hemi.groundColor.set(0x05070A).lerp(new THREE.Color(0x3A2A20), sunK);
      hemi.intensity = lerp(0.55, 1.2, sunK);
      if (G.render) G.render.setExposure(lerp(CONFIG.render.EXPOSURE_NIGHT, CONFIG.render.EXPOSURE_DAY, sunK));
      env.lightDir = sunK > 0.01 ? sunDir : moonDir;
    },
    lightDir: moonDir,
    flash(strength = 1) {
      // 0.15 s flash, then a 0.08 s flicker 0.1 s later
      state.flashPos.set((rng() - 0.5) * 3000, -700 + (rng() - 0.5) * 300, (rng() - 0.5) * 3000);
      state.flashSeq = [[0, 0.15, strength], [0.25, 0.08, strength * 0.7]];
      state.flashClock = 0;
      if (G.bus) G.bus.emit('lightning', { strength, delay: 1 + rng() * 2 });
    },
    setShadowTarget(p) { state.shadowTarget.copy(p); },
    /** A world-space box where rain does not fall, except at z >= cutZ (rain blowing in through an open ramp). */
    setRainShelter(min, max, cutZ) {
      rainMat.uniforms.uShelterMin.value.copy(min); rainMat.uniforms.uShelterMax.value.copy(max); rainMat.uniforms.uShelterCut.value = cutZ;
    },
    update(dt, camPos) {
      state.time += dt;
      state.offset = (state.offset + AIR * dt) % (TILE * 1000);
      // follow the camera
      dome.position.copy(camPos); stars.position.copy(camPos); sky.position.copy(camPos);
      moon.position.copy(camPos).addScaledVector(moonDir, 12000);
      starMat.uniforms.time.value = state.time;
      const pr = G.render ? G.render.pixelRatio : 1;
      starMat.uniforms.pr.value = pr;
      cityMat.uniforms.pr.value = pr;
      cloudMat.uniforms.uOffset.value = state.offset % E.CLOUD_TILE;
      cloudMat.uniforms.uCam.value.copy(camPos);
      cloudMat.uniforms.uFlashPos.value.copy(state.flashPos);
      wispMat.uniforms.uOffset.value = state.offset % 420;
      wispMat.uniforms.uCam.value.copy(camPos);
      seaMat.uniforms.uOffset.value = state.offset % TILE;
      seaMat.uniforms.uCam.value.copy(camPos);
      seaMat.uniforms.uTime.value = state.time;
      sea.position.x = Math.round(camPos.x / 1000) * 1000;
      sea.position.z = Math.round(camPos.z / 1000) * 1000;
      cityMat.uniforms.uOffset.value = state.offset % TILE;
      cityMat.uniforms.uCam.value.copy(camPos);
      rainMat.uniforms.uTime.value = state.time;
      rainMat.uniforms.uCam.value.copy(camPos);

      // lightning
      if (state.storm && state.lightningEnabled) {
        state.lightningTimer -= dt;
        if (state.lightningTimer <= 0) {
          env.flash(0.7 + rng() * 0.5);
          const r = CONFIG.mission.LIGHTNING_EVERY;
          state.lightningTimer = r[0] + rng() * (r[1] - r[0]);
        }
      }
      let f = 0;
      if (state.flashSeq.length) {
        state.flashClock += dt;
        for (const [t0, dur, s] of state.flashSeq) {
          const k = state.flashClock - t0;
          if (k >= 0 && k < dur) f = Math.max(f, s * (1 - k / dur * 0.5));
        }
        if (state.flashClock > 0.5) state.flashSeq = [];
      }
      state.flash = f;
      domeMat.uniforms.flash.value = f * 0.35;
      cloudMat.uniforms.uFlash.value = f;
      wispMat.uniforms.uFlash.value = f * 0.6;
      seaMat.uniforms.uFlash.value = f;
      rainMat.uniforms.uFlash.value = f;
      flashLight.intensity = f * 6;

      // shadow camera follows the local player in a 40 m box
      const ld = env.lightDir;
      moonLight.position.copy(state.shadowTarget).addScaledVector(ld, 120);
      moonLight.target.position.copy(state.shadowTarget);
      moonLight.target.updateMatrixWorld();
    }
  };
  env.setTimeOfDay(weather === 'predawn' ? 0.15 : 0);
  return env;
}
