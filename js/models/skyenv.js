// Image-based light for the exterior: the night sky above, the moonlit cloud deck below, a hazy horizon band and
// the moon itself, rendered into a cube map and prefiltered with PMREM. The prefiltered target is reused on every
// rebake so scene.environment keeps one texture (the cabin swaps it out and back while the player is inside).
import * as THREE from 'three';

const FRAG = `
  uniform vec3 uZen, uHor, uDeckLit, uDeckShade, uMoonDir, uMoonCol, uSunDir, uSunCol, uDawnHor;
  uniform float uMoonI, uDawn, uStorm;
  varying vec3 vDir;
  float h3(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
  void main(){
    vec3 d = normalize(vDir);
    float h = d.y;
    // sky: zenith to horizon, warmed towards the sun at dawn
    float sAz = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + 1e-5)), 0.0);
    vec3 hor = mix(uHor, uDawnHor, uDawn * (0.35 + 0.65 * pow(sAz, 2.0)));
    vec3 sky = mix(hor, uZen, pow(clamp(h, 0.0, 1.0), 0.5));
    float md = dot(d, uMoonDir);
    sky += uMoonCol * (uMoonI * smoothstep(0.99955, 0.99975, md) + pow(max(md, 0.0), 24.0) * 0.06) * (1.0 - uStorm * 0.85);
    sky += uSunCol * uDawn * (pow(max(dot(d, uSunDir), 0.0), 600.0) * 40.0 + pow(max(dot(d, uSunDir), 0.0), 12.0) * 0.6);
    sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.4, 0.3))) * 0.35, uStorm * smoothstep(0.0, 0.3, h));
    // below: the cloud deck, mottled, lit on its moon side and fading into horizon haze
    float m = vn(d * 7.0) * 0.6 + vn(d * 19.0) * 0.4;
    vec3 deck = mix(uDeckShade, uDeckLit, smoothstep(0.25, 0.75, m));
    deck = mix(deck, hor, exp(max(-h, 0.0) * -18.0) * 0.85);
    vec3 col = mix(deck, sky, smoothstep(-0.012, 0.012, h));
    gl_FragColor = vec4(col, 1.0);
  }`;

export class SkyEnv {
  constructor() {
    this.u = {
      uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uDawnHor: { value: new THREE.Color('#B8704A') },
      uDeckLit: { value: new THREE.Color() }, uDeckShade: { value: new THREE.Color() },
      uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonCol: { value: new THREE.Color('#C8D4FF') }, uMoonI: { value: 24 },
      uSunDir: { value: new THREE.Vector3(0, -1, 0) }, uSunCol: { value: new THREE.Color('#FFB070') }, uDawn: { value: 0 }, uStorm: { value: 0 }
    };
    this.scene = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, depthTest: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: FRAG
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(5, 48, 24), mat));
    this.cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cubeCam = new THREE.CubeCamera(0.1, 20, this.cubeRT);
    this.scene.add(this.cubeCam);
    this.pmrem = null;
    this.target = null;
    this.key = '';
  }
  get texture() { return this.target ? this.target.texture : null; }

  /** p: { zenith, horizon, deckLit, deckShade (THREE.Color, linear), moonDir, sunDir, dawn, storm } */
  bake(renderer, p) {
    const u = this.u;
    u.uZen.value.copy(p.zenith); u.uHor.value.copy(p.horizon);
    u.uDeckLit.value.copy(p.deckLit); u.uDeckShade.value.copy(p.deckShade);
    u.uMoonDir.value.copy(p.moonDir); u.uSunDir.value.copy(p.sunDir);
    u.uDawn.value = p.dawn; u.uStorm.value = p.storm ? 1 : 0;
    u.uMoonI.value = 24 * (1 - p.dawn * 0.8);
    this.cubeCam.update(renderer, this.scene);
    if (!this.pmrem) { this.pmrem = new THREE.PMREMGenerator(renderer); }
    this.target = this.pmrem.fromCubemap(this.cubeRT.texture, this.target);
    return this.target.texture;
  }
}
