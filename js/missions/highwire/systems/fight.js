// The fight inside Halcyon Tower: Mission 1's rules for its hostiles, which Mission 1's director and scoring apply in
// the airliner, applied here under Mission 2's scope, plus Mission 2's suppression meter.
//  - the squad's shots, flashbangs, shouts and footsteps reach the hostiles' senses (Mission 1's perception);
//  - a flashbang blinds those who see it, a shout works on those who hear it, a man going down shakes those nearby;
//  - points as Mission 1 gives them: hostile neutralised +200 (headshot +50, knife or takedown +100), zip-tied +500,
//    civilian hit -500 (each civilian once); too many civilians hit fails the mission (3, or 5 on Recruit);
//  - the tower's Alarm: an interior hostile who finds the squad (sees them, finds a body, hears a loud shot) radios,
//    unless his floor has already been breached (the Sky Lounge after the window charges, floor 59 after the lift
//    doors: those fights are already under way and nobody is calling it in). Either way his fight zone is marked
//    alarmed (Ghost Floor: the executive floor cleared without one);
//  - suppression: Heavy fire passing within 2 m of the player adds 25 to a meter that drains at 40 per second; above
//    50, the edges of the view blur, the colour drains a little and the sway of the aim grows x1.5.
import { G } from '../../../state.js';
import { DIFFICULTY } from '../../../config.js';
import { HW } from '../config.js';
import { hwOn } from '../hwbus.js';
import { hearFor } from '../../../ai/perception.js';
import { zoneOf } from '../ai/hostiles.js';
import { clamp, damp } from '../../../utils.js';

const S = HW.scoring, SU = HW.hostiles.SUPPRESS;
const thinks = (h) => h.brain && h.alive && !h.puppet;

export class FightSystem {
  constructor(mission) {
    this.mission = mission;
    this.civ = new Set();
    this.meter = 0; this.k = 0;
    hearFor(hwOn);
    hwOn('flashbang', (d) => { for (const h of G.hijackers) if (thinks(h) && h.brain.onFlash) h.brain.onFlash(d.pos); });
    hwOn('shout', (d) => { for (const h of G.hijackers) if (thinks(h) && h.brain.onShout) h.brain.onShout(d); });
    hwOn('hijacker:down', (d) => this.onDown(d));
    hwOn('arrest', (d) => this.onArrest(d));
    hwOn('civilianHit', (d) => this.onCivilian(d));
    // Elena Marsh counts as a civilian, and her death fails the mission at once (whoever killed her)
    hwOn('civilian:dead', (d) => { if (d.victim && d.victim.marsh) { G.mission.highwire.marsh = 'dead'; G.phases.fail('marsh'); } });
    hwOn('ai:alarm', (d) => this.onAiAlarm(d));
    // in the power cut every muzzle flash gives the shooter away: the HUD marks him for a moment
    hwOn('npc:shot', (d) => {
      if (G.world.cabin.mode !== 'dark') return;
      const h = G.hijackers.find((x) => x.id === d.id);
      if (h && h.role !== 'sentry') h.revealUntil = G.time + HW.hostiles.POWER.reveal;
    });
    hwOn('breach:blow', (d) => {
      const hw = G.mission.highwire;
      // Lights Out: the window breach made with the tower's power already cut
      if (d.panes && (hw.loungeBreachAt === null || hw.loungeBreachAt === undefined)) hw.darkBreach = !hw.power;
      if (d.panes) hw.loungeBreachAt = G.time;
      if (d.doors === 'f59') hw.vaultBreachAt = G.time;
    });
    // the orbit's MR-12 rounds are counted where they land (systems/overwatch.js)
    hwOn('hit', (h) => { if (G.phase !== 'OVERWATCH' && h.victim && h.victim.kind === 'hijacker' && G.local && h.by === G.local.id) G.mission.stats.hits++; });
    hwOn('flashbang:thrown', () => { G.mission.stats.flashbangs++; });
    hwOn('mission:reset', () => this.reset());
    hwOn('checkpoint:restart', () => this.reset());
  }
  reset() {
    this.civ.clear();
    this.meter = 0; this.k = 0;
    this.apply();
  }

  // ---------------------------------------------------------------- Mission 1's rules
  onDown(d) {
    for (const h of G.hijackers) if (thinks(h) && h.id !== d.id && h.brain.onAllyDown) h.brain.onAllyDown(d);
    const h = G.hijackers.find((x) => x.id === d.id);
    // the sentries are counted by the Overwatch system (the same points, their own stats)
    if (!h || h.role === 'sentry' || h.counted) return;
    h.counted = true;
    const st = G.mission.stats, P = G.phases;
    st.neutralised++;
    P.addScore(S.neutralised, 'HOSTILE NEUTRALISED');
    if (d.headshot) { st.headshots++; P.addScore(S.headshot, 'HEADSHOT'); }
    if (d.knife || d.takedown) { st.knifeKills++; P.addScore(S.knife, d.takedown ? 'TAKEDOWN' : 'KNIFE KILL'); }
  }
  onArrest() {
    G.mission.stats.zipTies++;
    G.phases.addScore(S.zipTie, 'HOSTILE ZIP-TIED');
  }
  /** Each guest (or Marsh) counts once, however many rounds they took. */
  onCivilian(d) {
    const m = G.mission;
    const key = d.victim ? (d.victim.id || d.victim) : Math.random();
    if (this.civ.has(key) || m.result) return;
    this.civ.add(key);
    m.civilianHits++; m.stats.civilianHits++;
    // the gala's guests are only ever in the Sky Lounge (Glass Act: none of them hit)
    if (typeof key === 'string' && key.startsWith('guest')) m.stats.guestHits = (m.stats.guestHits || 0) + 1;
    G.phases.addScore(S.civilian, 'CIVILIAN HIT');
    G.audio.say('mercer_civilian', { priority: true });
    G.bus.emit('mission:civilian', { count: m.civilianHits });
    const diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator;
    if (m.civilianHits >= diff.civiliansFail) G.phases.fail('civilians');
    else if (m.civilianHits === diff.civiliansFail - 1 && G.hud) G.hud.toast('ONE MORE CIVILIAN HIT FAILS THE MISSION', '#FF4A3A', 3);
  }
  /** A hostile inside found the squad: his zone is alarmed; the tower's Alarm unless his floor is already breached. */
  onAiAlarm(d) {
    const h = G.hijackers.find((x) => x.id === d.id);
    const m = G.mission, hw = m.highwire;
    const z = h ? zoneOf(h.pos) : (d.pos ? zoneOf(d.pos) : null);
    if (z) m.zonesAlarmed.add(z);
    // the finale on the roof is a fight in the open already: nobody is calling anything in
    if (G.phase === 'ROOK_REVEAL' || G.phase === 'FINALE' || G.phase === 'CRASH' || G.phase === 'EXTRACTION') return;
    if (z === 'lounge' && hw.loungeBreachAt !== undefined && hw.loungeBreachAt !== null) return;
    if (z === 'f59' && hw.vaultBreachAt !== undefined && hw.vaultBreachAt !== null) return;
    G.phases.raiseAlarm(d.reason || 'seen', h || null);
  }

  // ---------------------------------------------------------------- suppression
  suppress(add) { this.meter = Math.min(100, this.meter + add); }
  get suppressed() { return this.meter > SU.at; }
  step(dt) {
    this.meter = Math.max(0, this.meter - SU.decay * dt);
    const p = G.local;
    const live = !!(p && (p.state === 'hwInside' || p.state === 'hwRoof') && G.combat && G.combat.enabled && !G.combat.downed);
    this.k = damp(this.k, live && this.suppressed ? 1 : 0, 6, dt);
    this.apply();
  }
  /** The meter's look and feel: blurred edges, a little colour gone, the sway grown x1.5 (and the aim drifting with it). */
  apply() {
    const k = this.k;
    if (G.render && G.render.lens.suppress) G.render.lens.suppress.value = k * 0.9;
    const cb = G.combat;
    if (!cb) return;
    if (cb.vm) cb.vm.swayMult = 1 + (SU.sway - 1) * k;
    const t = G.time || 0;
    cb.aimSway.p = k * 0.0045 * Math.sin(t * 1.55 - 0.6);
    cb.aimSway.y = k * 0.0035 * Math.sin(t * 0.775);
  }
  /** The meter 0..100 for the HUD. */
  get level() { return clamp(this.meter, 0, 100); }
  dispose() { this.meter = 0; this.k = 0; this.apply(); }
}
