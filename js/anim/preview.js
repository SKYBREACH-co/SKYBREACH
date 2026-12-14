// Animation preview stage (?debug=anim): every character kind on a lit floor, cycling every clip.
// Keys: N next clip, B previous, Space pause cycling, M mirror, R ragdoll everyone, T toggle NVG.
// URL: &clip=name starts at a clip, &hold=1 stops auto-advance, &rd=1 drops ragdolls after 1 s,
// &mission=highwire shows Operation Highwire's people and cycles its own clips.
import * as THREE from 'three';
import { G } from '../state.js';
import { addSystem } from '../main.js';
import { buildCharacter } from '../models/characters.js';
import { buildWeapon, buildShield } from '../models/weapons.js';
import { Animator } from './animator.js';
import { CLIP_NAMES, getClip } from './clips.js';
import { Ragdoll } from './ragdoll.js';

const PRONE = new Set(['freefallArch', 'freefallTrack', 'towedSpread', 'towedStreamline', 'crawlProne', 'gripBrace', 'windowPeek', 'roofClamp', 'snatch', 'reelIn', 'grappleAim', 'grappleFire', 'kiteSteer']);
const FLY = new Set(['freefallArch', 'freefallTrack', 'towedSpread', 'towedStreamline', 'snatch', 'reelIn', 'tumble', 'grappleAim', 'grappleFire', 'kiteSteer']);
const LOCO = [['loco:walk', 1.4, false], ['loco:jog', 2.4, false], ['loco:run', 3.5, false], ['loco:crouchWalk', 0.9, true], ['loco:crouchIdle', 0, true], ['loco:walk+lowReady', 1.4, false], ['loco:leanLeft', 0, false], ['loco:leanRight', 0, false]];

/** Operation Highwire's people, with their weapons (installed into the shared tables for the preview). */
const HW_DEFS = [
  { kind: 'merc', weapon: 'ar9', hold: 'rifle', x: -4.5, z: 0 },
  { kind: 'heavy', weapon: 'k60', hold: 'rifle', x: -2.7, z: 0 },
  { kind: 'sentry', weapon: 'ar9', hold: 'rifle', x: -0.9, z: 0 },
  { kind: 'rook', weapon: 'rookPistol', hold: 'pistol', x: 0.9, z: 0 },
  { kind: 'marsh', x: 2.7, z: 0 },
  { kind: 'operator', weapon: 'mk7', hold: 'rifle', x: 4.5, z: 0, stripe: '#FFB547' },
  { kind: 'guestMale', x: -3.6, z: -2.6 },
  { kind: 'guestFemale', x: -1.2, z: -2.6 },
  { kind: 'staff', x: 1.2, z: -2.6 },
  { kind: 'crewChief', x: 3.6, z: -2.6 }
];

export async function startAnimPreview(params) {
  const hw = params.get('mission') === 'highwire';
  let hwNames = null;
  if (hw) {
    const [{ installPeople }, { installGear }, { HIGHWIRE_CLIPS }, { mergeClips }] = await Promise.all([
      import('../missions/highwire/models/people.js'), import('../missions/highwire/models/gear.js'), import('../missions/highwire/clips.js'), import('./clips.js')]);
    installPeople(); installGear();
    mergeClips(HIGHWIRE_CLIPS);
    hwNames = Object.keys(HIGHWIRE_CLIPS);
  }
  const scene = G.world.scene;
  if (G.world.airliner) G.world.airliner.group.visible = false;
  if (G.world.transport) G.world.transport.group.visible = false;
  const stage = new THREE.Group();
  stage.name = 'animStage';
  scene.add(stage);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(10, 48), new THREE.MeshStandardMaterial({ color: '#50555C', roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  stage.add(floor);
  const grid = new THREE.GridHelper(20, 20, 0x6A7078, 0x5A6068);
  grid.position.y = 0.002;
  stage.add(grid);
  const key = new THREE.DirectionalLight(0xFFF2E0, 2.4);
  key.position.set(-4, 8, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.5, far: 30 });
  key.shadow.bias = -0.0005;
  stage.add(key);
  stage.add(new THREE.HemisphereLight(0xB8C8E8, 0x303030, 0.9));
  const rim = new THREE.DirectionalLight(0x88AAFF, 0.8);
  rim.position.set(5, 4, -6);
  stage.add(rim);

  const defs = [
    { kind: 'operator', weapon: 'mk7', hold: 'rifle', x: -4.5, z: 0, stripe: '#FFB547' },
    { kind: 'operator', weapon: 'p9', hold: 'pistol', x: -2.7, z: 0, stripe: '#56D8FF' },
    { kind: 'operator', weapon: 'p9', hold: 'shield', shield: true, x: -0.9, z: 0, stripe: '#B6FF3A' },
    { kind: 'hijacker', weapon: 'smg', hold: 'rifle', x: 0.9, z: 0 },
    { kind: 'mercer', x: 2.7, z: 0 },
    { kind: 'civilian', x: 4.5, z: 0 },
    { kind: 'voss', weapon: 'pistol', hold: 'pistol', x: -3.6, z: -2.6 },
    { kind: 'pilot', x: -1.2, z: -2.6 },
    { kind: 'attendant', x: 1.2, z: -2.6 },
    { kind: 'hijacker', x: 3.6, z: -2.6 }
  ];
  const actors = (hw ? HW_DEFS : defs).map((d, i) => {
    const c = buildCharacter(d.kind, { seed: i * 17 + 3, stripe: d.stripe });
    c.root.position.set(d.x, 0, d.z);
    stage.add(c.root);
    const a = new Animator(c, { seed: i * 13 });
    c.animator = a;
    if (d.weapon) a.setWeapon(buildWeapon(d.weapon), d.hold, d.shield ? buildShield() : null);
    return { def: d, c, a, home: new THREE.Vector3(d.x, 0, d.z) };
  });
  if (G.debug) G.debug.animActors = actors;

  const list = [...LOCO.map((l) => l[0]), ...(hwNames || CLIP_NAMES.filter((n) => n !== 'leanLeft' && n !== 'leanRight'))];
  let idx = Math.max(0, list.indexOf(params.get('clip') || 'loco:walk'));
  let tClip = 0, tLast = 0, mirror = false, paused = params.get('hold') === '1', ragdolled = 0, nvg = false;
  const label = document.createElement('div');
  label.id = 'anim-label';
  label.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:60;font:12px/1.4 var(--mono);color:#fff;background:rgba(0,0,0,0.55);padding:8px 10px;border-radius:6px;white-space:pre;pointer-events:none';
  document.body.appendChild(label);

  function apply() {
    const name = list[idx];
    tClip = 0; tLast = -99;
    for (const ac of actors) {
      const { a, c } = ac;
      if (c.animator && !a.enabled) a.enabled = true;
      a.stopAll(0.15);
      a.setLean(0); a.setSteer(0); a.setLowReady(false); a.setLocomotion(0, false); a.setAim(0, 0);
      c.root.rotation.set(0, 0, 0);
      c.root.position.copy(ac.home);
      if (name.startsWith('loco:')) {
        const l = LOCO.find((x) => x[0] === name);
        a.setLocomotion(l[1], l[2]);
        if (name.endsWith('lowReady')) a.setLowReady(true);
        if (name.endsWith('leanLeft')) a.setLean(1);
        if (name.endsWith('leanRight')) a.setLean(-1);
        continue;
      }
      const clip = getClip(name);
      if (PRONE.has(name)) { c.root.rotation.x = -Math.PI / 2; c.root.position.y = FLY.has(name) ? 1.4 : 0.22; c.root.position.z += 0.6; }
      if (name === 'freefallHeadDown') { c.root.rotation.x = Math.PI; c.root.position.y = 2.2; }
      if (name === 'tumble') c.root.position.y = 1.6;
      if (clip.layer === 'base') a.setBase(name, { mirror });
      else if (name === 'kiteSteer') { a.setBase('towedSpread'); a.setSteer(mirror ? -1 : 1); }
      else if (name === 'grappleFire') a.setBase('freefallArch');
      else if (FLY.has(name) && clip.layer !== 'full') a.setBase('freefallArch');
      else if (PRONE.has(name) && clip.layer !== 'full') a.setBase('crawlProne');
    }
  }
  function trigger() {
    const name = list[idx];
    if (name.startsWith('loco:')) return;
    const clip = getClip(name);
    if (clip.layer === 'base' || name === 'kiteSteer') return;
    for (const { a } of actors) a.play(name, { mirror: mirror && !clip.armed, fade: 0.15 });
  }
  function ragdoll() {
    for (const ac of actors) {
      const dir = new THREE.Vector3(Math.sin(ac.def.x) * 0.3, 0.15, 1).normalize();
      Ragdoll.fromPose(ac.c, { dir, damage: 34, part: ac.def.x > 0 ? 'head' : 'chest', floorY: 0 });
    }
    ragdolled = 4;
  }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyN') { idx = (idx + 1) % list.length; apply(); }
    else if (e.code === 'KeyB') { idx = (idx - 1 + list.length) % list.length; apply(); }
    else if (e.code === 'Space') paused = !paused;
    else if (e.code === 'KeyM') { mirror = !mirror; apply(); }
    else if (e.code === 'KeyR') ragdoll();
    else if (e.code === 'KeyT') { nvg = !nvg; for (const { c } of actors) c.setNVG(nvg); }
  });
  if (params.get('rd') === '1') setTimeout(ragdoll, 1000);
  apply();

  addSystem({
    step(dt) {
      tClip += dt;
      const name = list[idx];
      const clip = name.startsWith('loco:') ? null : getClip(name);
      const dur = clip ? clip.duration : 2;
      // replay one-shot clips with a short gap
      if (clip && clip.layer !== 'base' && !clip.loop && tClip - tLast > dur + 0.6) { trigger(); tLast = tClip; }
      if (clip && clip.loop && clip.layer !== 'base' && tLast < 0) { trigger(); tLast = tClip; }
      if (!paused && tClip > Math.max(3, clip && !clip.loop ? dur * 2 + 1.2 : 3.5)) { idx = (idx + 1) % list.length; apply(); }
      if (ragdolled > 0) {
        ragdolled -= dt;
        if (ragdolled <= 0) { Ragdoll.clear(); for (const ac of actors) ac.a.enabled = true; apply(); }
      }
      Ragdoll.update(dt);
      for (const { a } of actors) a.update(dt);
      for (const { c } of actors) if (c.coat) { c.coat.floorY = 0; c.coat.step(dt); }   // Rook's raincoat
    },
    frame() {
      const name = list[idx];
      const clip = name.startsWith('loco:') ? null : getClip(name);
      let err = 0;
      for (const { a } of actors) if (a.weapon) { if (a.ikWL > 0.99) err = Math.max(err, a.ikErrL); if (a.ikWR > 0.99) err = Math.max(err, a.ikErrR); }
      for (const { c } of actors) if (c.coat) c.coat.frame();
      label.textContent = `clip ${idx + 1}/${list.length}: ${name}${clip ? `  [${clip.layer}${clip.loop ? ', loop' : ''}, ${clip.duration}s]` : ''}${mirror ? '  (mirrored)' : ''}${paused ? '  PAUSED' : ''}\n` +
        `hand-on-weapon error: ${(err * 1000).toFixed(1)} mm\nN next  B prev  Space pause  M mirror  R ragdoll  T NVG`;
    }
  });
  // show(name): jump straight to a clip (for scripted reviews)
  window.__anim = { actors, stage, THREE, show(name) { const i = list.indexOf(name); if (i >= 0) { idx = i; apply(); } return i; } };
  return { actors, stage };
}
