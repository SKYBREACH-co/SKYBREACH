// The in-game HUD: a DOM overlay that shows only what each phase needs. Exterior: wrist altimeter, target box (range,
// closure, height above the roof), anchor heads, line tension gauge, hazard and line warnings, gust icon, tether and
// hatch distance, the override dial, catch banners and the out screen. Interior: compass strip and zone name, the alert
// eye and Alarm clock, objective, team panel, ammo and kit, hull integrity and civilian hits, the hip-fire dot and spread
// ring, detection chevrons, hit markers and kill popups. Tab (held) shows the scoreboard and objectives.
// Sizes follow the HUD layout table on the 1180 x 820 reference screen, scaled by --s.
import * as THREE from 'three';
import { G } from '../state.js';
import { CONFIG, ROLES, ZONES, DIFFICULTY } from '../config.js';
import { el, clamp, formatTime } from '../utils.js';
import { FP_STATES } from '../entities/player.js';

const GR = CONFIG.grapple, A = CONFIG.airliner;
// HUD colours go through the CSS variables, so colour-blind mode (body.cb) swaps red and green for orange and blue
const H = Object.assign({}, CONFIG.hud, { RED: 'var(--red)', GREEN: 'var(--green)', CYAN: 'var(--cyan)', AMBER: 'var(--amber)' });
const CV = { '#FF4D4D': H.RED, '#7CFF7A': H.GREEN, '#56D8FF': H.CYAN, '#FFB547': H.AMBER, '#FF3B3B': H.RED };
const cv = (c) => CV[String(c).toUpperCase()] || c;
const M_TO_FT = 3.28084;

const OUT_TEXT = {
  tooLow: 'You fell too far below the airliner.',
  noHeads: 'No anchor heads left to catch it with.',
  passed: 'The airliner got away from you.',
  ingested: 'Ingested by the number {e} engine.',
  flungClear: 'The intake spat you clear. Barely.',
  slip: 'The anchor slipped and you had no heads left.',
  lineIntake: 'Your line went through an engine.',
  lineChafe: 'Your line chafed through on the tail.',
  fell: 'You slid off the roof.',
  bledOut: 'You bled out before anyone reached you.',
  ripped: 'You stood up. The wind took you.',
  impact: 'Too badly hurt to hold on.',
  injured: 'Too badly hurt to hold on.'
};

/** Text setter that only touches the DOM when the value changes. */
function setText(node, text) { if (node._t !== text) { node._t = text; node.textContent = text; } }
function setHTML(node, html) { if (node._h !== html) { node._h = html; node.innerHTML = html; } }
function show(node, on) { if (node._on !== on) { node._on = on; node.classList.toggle('on', on); } }

export class HUD {
  constructor(root) {
    this.root = root;
    root.innerHTML = '';
    this.toasts = [];
    this.bannerT = 0;
    this.build();
    G.bus.on('phase:enter', () => this.onPhase());
    G.bus.on('player:ingested', (d) => { this.lastEngine = d.engine + 1; });
    const mine = (d) => G.local && d && d.by === G.local.id;
    G.bus.on('civilianHit', (d) => { if (mine(d)) this.popup('CIVILIAN HIT', H.RED); });
    G.bus.on('hijacker:down', (d) => { if (mine(d)) this.popup(d.headshot ? 'HEADSHOT' : 'NEUTRALISED', d.headshot ? H.AMBER : '#FFFFFF'); });
    G.bus.on('arrest', (d) => { if (mine(d)) this.popup('ARRESTED', H.CYAN); });
  }

  build() {
    const r = this.root;
    const mk = (cls, parent = r, text) => { const e = el('div', 'hx ' + cls, text); parent.appendChild(e); return e; };

    // context prompts
    this.prompt = mk('h-prompt');
    this.p1 = el('div', 'h-p'); this.p2 = el('div', 'h-p');
    this.prompt.append(this.p1, this.p2);
    this.hint = mk('h-hint');

    // warning banner and gust icon
    this.warn = mk('h-warn');
    this.gust = mk('h-gust');
    this.gust.innerHTML = '<svg viewBox="0 0 64 64"><path d="M6 22h34a8 8 0 1 0-8-8" /><path d="M6 34h46a7 7 0 1 1-7 7" /><path d="M6 46h22" /></svg><div class="h-gust-l">GUST</div>';

    // toasts and the catch banner
    this.toastBox = mk('h-toasts'); show(this.toastBox, true);
    this.bannerEl = mk('h-banner');
    this.bannerTitle = el('div', 'h-banner-t'); this.bannerSub = el('div', 'h-banner-s');
    this.bannerEl.append(this.bannerTitle, this.bannerSub);

    // jump light status and the squad list (lobby, ramp)
    this.jump = mk('h-jump panel');
    this.team = mk('h-team');

    // health (exterior)
    this.health = mk('h-health');
    this.health.innerHTML = '<div class="label">HEALTH</div><div class="h-bar"><i></i></div>';
    this.healthFill = this.health.querySelector('i');

    // wrist altimeter: long hand = hundreds of feet (1 turn per 1,000 ft), short hand = thousands (1 turn per 10,000 ft)
    this.alt = mk('h-alt');
    let ticks = '';
    for (let i = 0; i < 50; i++) {
      const a = i / 50 * Math.PI * 2, big = i % 5 === 0;
      const r1 = big ? 58 : 63, r2 = 68;
      ticks += `<line x1="${75 + Math.sin(a) * r1}" y1="${75 - Math.cos(a) * r1}" x2="${75 + Math.sin(a) * r2}" y2="${75 - Math.cos(a) * r2}" class="${big ? 'tk big' : 'tk'}"/>`;
      if (big) ticks += `<text x="${75 + Math.sin(a) * 47}" y="${75 - Math.cos(a) * 47 + 4}" class="num">${i / 5}</text>`;
    }
    this.alt.innerHTML = `<svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="72" class="face"/>${ticks}
      <text x="75" y="102" class="unit">FT ×1000</text>
      <g class="hand-k"><line x1="75" y1="80" x2="75" y2="42"/></g>
      <g class="hand-h"><line x1="75" y1="84" x2="75" y2="14"/></g>
      <circle cx="75" cy="75" r="4" class="pin"/></svg><div class="h-alt-d"></div>`;
    this.handK = this.alt.querySelector('.hand-k'); this.handH = this.alt.querySelector('.hand-h'); this.altD = this.alt.querySelector('.h-alt-d');

    // target box: range, closure, height above the roof; then heads, then the tension gauge
    this.target = mk('h-target panel');
    this.target.innerHTML = `<div class="label">TARGET — AURORA 917</div>
      <div class="h-row"><span>RANGE</span><b class="t-range"></b></div>
      <div class="h-row"><span>CLOSURE</span><b class="t-closure"></b></div>
      <div class="h-row"><span class="t-hl">ABOVE ROOF</span><b class="t-height"></b></div>
      <div class="h-heads"><span>HEADS</span><i></i><i></i><i></i></div>`;
    this.tRange = this.target.querySelector('.t-range'); this.tClosure = this.target.querySelector('.t-closure');
    this.tHeight = this.target.querySelector('.t-height'); this.tHL = this.target.querySelector('.t-hl');
    this.heads = [...this.target.querySelectorAll('.h-heads i')];
    this.tension = mk('h-tension');
    this.tension.innerHTML = `<div class="h-tlab"><span class="label">LINE TENSION</span><span class="t-line"></span></div>
      <div class="h-gauge"><i class="fill"></i><s style="left:${2300 / 4600 * 100}%"></s><s style="left:${3500 / 4600 * 100}%"></s><s class="red" style="left:${4000 / 4600 * 100}%"></s></div>
      <div class="h-tstate"></div>`;
    this.tFill = this.tension.querySelector('.fill'); this.tLine = this.tension.querySelector('.t-line'); this.tState = this.tension.querySelector('.h-tstate');

    // traverse panel: wind, tether, hatch distance
    this.roof = mk('h-roofp panel');
    this.roof.innerHTML = `<div class="label">ROOF</div>
      <div class="h-row"><span>WIND</span><b class="r-wind"></b></div>
      <div class="h-row"><span>TETHER</span><b class="r-tether"></b></div>
      <div class="h-row"><span>HATCH</span><b class="r-hatch"></b></div>`;
    this.rWind = this.roof.querySelector('.r-wind'); this.rTether = this.roof.querySelector('.r-tether'); this.rHatch = this.roof.querySelector('.r-hatch');

    // aim reticle (freefall ADS)
    this.reticle = mk('h-reticle');
    this.reticle.innerHTML = '<svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="18"/><line x1="30" y1="4" x2="30" y2="14"/><line x1="30" y1="46" x2="30" y2="56"/><line x1="4" y1="30" x2="14" y2="30"/><line x1="46" y1="30" x2="56" y2="30"/></svg><div class="h-ret-l"></div>';
    this.retL = this.reticle.querySelector('.h-ret-l');

    // hatch override dial
    this.ovr = mk('h-ovr');
    this.ovr.innerHTML = `<svg viewBox="0 0 220 220"><circle cx="110" cy="110" r="92" class="ring"/>
      <path class="zone" d=""/><line class="needle" x1="110" y1="110" x2="110" y2="24"/><circle cx="110" cy="110" r="6" class="pin"/></svg>
      <div class="h-ovr-l label">HATCH OVERRIDE</div><div class="h-pips"></div>`;
    this.ovrZone = this.ovr.querySelector('.zone'); this.ovrNeedle = this.ovr.querySelector('.needle'); this.ovrPips = this.ovr.querySelector('.h-pips');
    this.ovrSvg = this.ovr.querySelector('svg');

    // interior: crosshair, hit marker, ammo and kit, health, downed
    this.cross = mk('h-cross');
    this.cross.innerHTML = '<b></b>';
    this.hitm = mk('h-hitm');
    this.hitm.innerHTML = '<svg viewBox="0 0 40 40"><line x1="6" y1="6" x2="15" y2="15"/><line x1="34" y1="6" x2="25" y2="15"/><line x1="6" y1="34" x2="15" y2="25"/><line x1="34" y1="34" x2="25" y2="25"/></svg>';
    this.ammo = mk('h-ammo');
    this.ammo.innerHTML = '<div class="h-am-w"></div><div class="h-am-n"><b></b><span></span></div><div class="h-am-m"></div><div class="h-am-k"></div>';
    this.cross.insertAdjacentHTML('beforeend', '<s class="ring"></s>');
    this.crossRing = this.cross.querySelector('.ring');
    this.amW = this.ammo.querySelector('.h-am-w'); this.amN = this.ammo.querySelector('.h-am-n b'); this.amS = this.ammo.querySelector('.h-am-n span');
    this.amM = this.ammo.querySelector('.h-am-m'); this.amK = this.ammo.querySelector('.h-am-k');
    this.ihealth = mk('h-ihealth');
    this.ihealth.innerHTML = '<div class="label">HEALTH</div><div class="h-ih"><div class="h-bar"><i></i></div><b></b></div>';
    this.ihFill = this.ihealth.querySelector('i'); this.ihNum = this.ihealth.querySelector('b');
    this.magChk = mk('h-magchk');
    this.cookBar = mk('h-cook'); this.cookBar.innerHTML = '<div class="label">FLASHBANG</div><div class="h-bar"><i></i></div>';
    this.cookFill = this.cookBar.querySelector('i');
    this.down = mk('h-down');
    this.downT = el('div', 'h-down-t stencil', 'DOWNED'); this.downS = el('div', 'h-down-s');
    this.down.append(this.downT, this.downS);

    // mission: the alert eye and the Alarm clock, radio squawks, hold progress, the dive's attitude indicator, the fail panel
    this.eye = mk('h-eye');
    this.eye.innerHTML = `<svg viewBox="0 0 64 36"><defs><clipPath id="h-eye-c"><path d="M2 18 Q32 -8 62 18 Q32 44 2 18 Z"/></clipPath></defs>
      <g clip-path="url(#h-eye-c)"><rect class="e-fill" x="0" y="36" width="64" height="36"/></g>
      <path class="e-line" d="M2 18 Q32 -8 62 18 Q32 44 2 18 Z"/><circle class="e-pupil" cx="32" cy="18" r="6"/></svg><div class="h-eye-l"></div>`;
    this.eyeFill = this.eye.querySelector('.e-fill'); this.eyeL = this.eye.querySelector('.h-eye-l');
    this.radio = mk('h-radio panel');
    this.hold = mk('h-hold');
    this.hold.innerHTML = '<div class="h-hold-l"></div><div class="h-bar"><i></i></div>';
    this.holdL = this.hold.querySelector('.h-hold-l'); this.holdFill = this.hold.querySelector('i');
    this.adi = mk('h-adi');
    let ladder = '';
    for (const d of [-30, -20, -10, -5, 5, 10, 20, 30]) {
      const y = -d * ADI_K, w = Math.abs(d) % 10 ? 12 : 24;
      ladder += `<line x1="${-w}" y1="${y}" x2="${w}" y2="${y}" class="lad"/>` + (Math.abs(d) % 10 ? '' : `<text x="${w + 4}" y="${y + 3}" class="lnum">${Math.abs(d)}</text>`);
    }
    let rollT = '';
    for (const d of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const a = d * Math.PI / 180, r1 = 86, r2 = d % 30 ? 80 : 76;
      rollT += `<line x1="${Math.sin(a) * r1}" y1="${-Math.cos(a) * r1}" x2="${Math.sin(a) * r2}" y2="${-Math.cos(a) * r2}" class="rt${Math.abs(d) <= 10 ? ' ok' : ''}"/>`;
    }
    this.adi.innerHTML = `<div class="h-adi-t"><span class="label">PULL OUT</span><b class="a-time"></b></div>
      <svg viewBox="-100 -100 200 200"><defs><clipPath id="h-adi-c"><circle r="90"/></clipPath></defs>
      <g clip-path="url(#h-adi-c)"><g class="a-hz"><rect x="-300" y="-600" width="600" height="600" class="sky"/><rect x="-300" y="0" width="600" height="600" class="gnd"/>
      <line x1="-300" y1="0" x2="300" y2="0" class="hzl"/>${ladder}</g>
      <rect x="-90" y="${-5 * ADI_K}" width="180" height="${10 * ADI_K}" class="band"/></g>
      <circle r="90" class="rim"/>${rollT}<path class="a-ptr" d="M0 -74 L-6 -64 L6 -64 Z"/>
      <path class="plane" d="M-46 0 H-16 L-8 8 L0 0 L8 8 L16 0 H46"/><circle r="2.5" class="dot"/></svg>
      <div class="h-adi-r"><div><span>ALT</span><b class="a-alt"></b></div><div><span>IAS</span><b class="a-spd"></b></div><div><span>V/S</span><b class="a-vs"></b></div></div>
      <div class="h-adi-h"><div class="h-bar"><i></i></div><div class="a-msg"></div></div>`;
    this.aHz = this.adi.querySelector('.a-hz'); this.aPtr = this.adi.querySelector('.a-ptr'); this.aTime = this.adi.querySelector('.a-time');
    this.aAlt = this.adi.querySelector('.a-alt'); this.aSpd = this.adi.querySelector('.a-spd'); this.aVs = this.adi.querySelector('.a-vs');
    this.aHold = this.adi.querySelector('.h-adi-h i'); this.aMsg = this.adi.querySelector('.a-msg'); this.aBand = this.adi.querySelector('.band');
    this.fail = mk('h-fail');
    this.failT = el('div', 'h-fail-t stencil'); this.failR = el('div', 'h-fail-r'); this.failS = el('div', 'h-fail-s');
    this.fail.append(this.failT, this.failR, this.failS);

    // out screen
    this.out = mk('h-out');
    this.outT = el('div', 'h-out-t stencil'); this.outR = el('div', 'h-out-r'); this.outS = el('div', 'h-out-s');
    this.out.append(this.outT, this.outR, this.outS);

    // interior: compass strip (120 degrees across 420 px) with the zone name under it, the Alarm clock under that
    this.compass = mk('h-compass');
    let tape = '';
    for (let d = -180; d <= 540; d += 5) {
      const x = (d + 180) * PXD, hd = ((d % 360) + 360) % 360, big = hd % 15 === 0;
      tape += `<line x1="${x}" y1="${big ? 17 : 21}" x2="${x}" y2="27" class="${big ? 'tk big' : 'tk'}"/>`;
      if (hd % 45 === 0) tape += `<text x="${x}" y="13" class="${hd % 90 ? 'ic' : 'card'}">${CARD[hd / 45]}</text>`;
      else if (big) tape += `<text x="${x}" y="12" class="num">${String(hd).padStart(3, '0')}</text>`;
    }
    this.compass.innerHTML = `<div class="h-cp-win"><svg class="h-cp-tape" viewBox="0 0 ${720 * PXD + 2} 28" style="width:calc(${720 * PXD + 2}px * var(--s))">${tape}</svg></div><i class="h-cp-caret"></i><b class="h-cp-hd"></b>`;
    this.cpTape = this.compass.querySelector('.h-cp-tape'); this.cpHd = this.compass.querySelector('.h-cp-hd');
    this.zoneEl = mk('h-zone');
    this.alarm = mk('h-alarm');
    // objective (top left), hull integrity and civilian hits (bottom right, over the ammo)
    this.obj = mk('h-obj');
    this.obj.innerHTML = '<div class="label">OBJECTIVE</div><div class="h-obj-t"></div><div class="h-obj-s"></div>';
    this.objT = this.obj.querySelector('.h-obj-t'); this.objS = this.obj.querySelector('.h-obj-s');
    this.hull = mk('h-hull');
    this.hull.innerHTML = '<div class="h-hull-l"><span class="label">HULL INTEGRITY</span><b></b></div><div class="h-bar"><i></i></div><div class="h-civ"></div>';
    this.hullN = this.hull.querySelector('b'); this.hullFill = this.hull.querySelector('i'); this.civ = this.hull.querySelector('.h-civ');
    // detection chevrons round the crosshair, pointing at whoever is spotting you
    this.chev = mk('h-chev');
    this.chevs = [];
    for (let i = 0; i < 6; i++) {
      const c = el('div', 'h-ch');
      c.innerHTML = '<svg viewBox="0 0 24 24"><path d="M2 20 L12 4 L22 20 L12 14 Z"/></svg>';
      this.chev.appendChild(c);
      this.chevs.push({ node: c, path: c.querySelector('path'), on: false });
    }
    show(this.chev, true);
    // kill popups under the crosshair
    this.pop = mk('h-pop');
    this.popT = 0;
    // scoreboard (Tab held)
    this.board = mk('h-board panel');
    // tagged hijackers (window peeks, marks, intel, the drone): a diamond over each one, seen through the cabin
    this.tagBox = mk('h-tags');
    show(this.tagBox, true);
    this.tagEls = [];
    for (let i = 0; i < 10; i++) {
      const t = el('div', 'h-tag');
      t.innerHTML = '<i></i><span></span>';
      this.tagBox.appendChild(t);
      this.tagEls.push({ node: t, label: t.querySelector('span'), on: false, txt: '' });
    }
  }

  onPhase() { /* every element decides its own visibility from the phase each frame */ }

  // ---------------------------------------------------------------- public
  /** HEADSHOT, NEUTRALISED, ARRESTED or CIVILIAN HIT under the crosshair for 0.8 s. */
  popup(text, colour) {
    setText(this.pop, text);
    this.pop.style.color = cv(colour);
    this.pop.classList.remove('go'); void this.pop.offsetWidth; this.pop.classList.add('go');
    this.popT = 0.8;
  }
  toast(text, colour = H.AMBER, time = 2.2) {
    const t = el('div', 'h-toast', text);
    colour = cv(colour);
    t.style.color = colour; t.style.borderColor = colour;
    this.toastBox.prepend(t);
    const item = { node: t, left: time };
    this.toasts.push(item);
    while (this.toasts.length > 4) { const o = this.toasts.shift(); o.node.remove(); }
  }
  banner(title, sub, colour = H.AMBER) {
    setText(this.bannerTitle, title); setText(this.bannerSub, sub || '');
    this.bannerTitle.style.color = cv(colour);
    this.bannerEl.classList.remove('pop'); void this.bannerEl.offsetWidth; this.bannerEl.classList.add('pop');
    show(this.bannerEl, true);
    this.bannerT = 2.4;
  }

  /** MISSION FAILED (or another full-screen verdict) over the game until hideFail(). */
  showFail(title, reason, sub) {
    setText(this.failT, title); setText(this.failR, reason); setText(this.failS, sub || '');
    this.failOn = true;
    this.fail.classList.remove('pop'); void this.fail.offsetWidth; this.fail.classList.add('pop');
  }
  hideFail() { this.failOn = false; show(this.fail, false); }

  // ---------------------------------------------------------------- per frame
  update(realDt) {
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const t = this.toasts[i];
      t.left -= realDt;
      if (t.left < 0.25) t.node.style.opacity = String(Math.max(0, t.left / 0.25));
      if (t.left <= 0) { t.node.remove(); this.toasts.splice(i, 1); }
    }
    if (this.bannerT > 0) { this.bannerT -= realDt; if (this.bannerT <= 0) { show(this.bannerEl, false); this.bannerEl.classList.remove('pop'); } }
    if (this.popT > 0) { this.popT -= realDt; if (this.popT <= 0) this.pop.classList.remove('go'); }
    show(this.pop, this.popT > 0);

    const p = G.local;
    const ph = G.phase;
    const playing = !!p && ph !== 'MENU' && ph !== 'DEBRIEF' && !G.cinematic;
    this.root.classList.toggle('active', playing);
    if (!playing) return;
    const ui = p.ui, info = ui.info, st = p.state;

    // prompts
    const pr = (node, d) => {
      if (!d) { node.style.display = 'none'; return; }
      node.style.display = '';
      setHTML(node, G.input.glyphHTML(d[0]) + '<span>' + d[1] + '</span>');
    };
    pr(this.p1, ui.prompt); pr(this.p2, ui.prompt2);
    show(this.prompt, !!ui.prompt);
    setText(this.hint, info.hint || ''); show(this.hint, !!info.hint && !ui.prompt);
    info.hint = null;

    // warnings
    show(this.warn, !!ui.warn);
    if (ui.warn) {
      setText(this.warn, ui.warn);
      this.warn.className = 'hx on h-warn lvl' + ui.warnLevel;
    }
    const ext = st === 'freefall' || st === 'tow' || st === 'roof' || st === 'peek' || st === 'override';
    const gust = G.events && G.events.gust;
    show(this.gust, ext && !!gust && (gust.phase === 'warn' || gust.active > 0.05) && st !== 'freefall');

    // lobby and ramp: jump light and squad list
    const bay = st === 'lobby' || st === 'ramp';
    show(this.jump, bay);
    if (bay) {
      const j = G.world.transport.state.jump;
      setHTML(this.jump, '<span class="label">JUMP LIGHT</span> <b class="jl ' + j + '">' + (j === 'off' ? 'STANDBY' : j.toUpperCase()) + '</b>');
    }
    show(this.team, bay || st === 'interior' || st === 'pilot');
    if (bay) {
      let html = '';
      const on = G.online && G.online.lobbyInfo();
      if (on) html += `<div class="h-tm h-room"><span class="label">ROOM</span> <b>${escapeHTML(on.code || '')}</b><em>${on.n} / 4</em></div>`;
      for (const q of squadOrder()) {
        const ready = q.ready || q.state === 'ramp';
        html += `<div class="h-tm"><i style="background:${q.stripe}"></i><b>${escapeHTML(q.name)}</b><span>${(ROLES[q.role] || ROLES.breacher).icon} ${(ROLES[q.role] || ROLES.breacher).name}</span><em class="${ready ? 'rd' : ''}">${ready ? 'READY' : '—'}</em></div>`;
      }
      setHTML(this.team, html);
    }

    // health (exterior)
    show(this.health, ext);
    if (ext) {
      this.healthFill.style.width = clamp(p.health, 0, 100) + '%';
      this.healthFill.style.background = p.health < CONFIG.player.LOW_HEALTH ? H.RED : H.CYAN;
    }

    // flight: altimeter, target box, heads, tension
    const flight = st === 'freefall' || st === 'tow';
    show(this.alt, flight);
    show(this.target, flight);
    if (flight) {
      const ft = (A.ALTITUDE_FT / M_TO_FT + p.body.pos.y) * M_TO_FT;
      this.handH.style.transform = 'rotate(' + ((ft % 1000) / 1000 * 360) + 'deg)';
      this.handK.style.transform = 'rotate(' + ((ft % 10000) / 10000 * 360) + 'deg)';
      setText(this.altD, Math.round(ft).toLocaleString('en-GB') + ' ft');
      const range = st === 'tow' ? info.dist : info.dist;
      setText(this.tRange, (range !== undefined ? range.toFixed(0) : '—') + ' m');
      this.tRange.classList.toggle('good', st === 'freefall' && range < GR.RANGE);
      setText(this.tClosure, info.closure !== undefined ? (info.closure >= 0 ? '+' : '') + info.closure.toFixed(1) + ' m/s' : '—');
      const above = info.aboveRoof;
      setText(this.tHL, 'ABOVE ROOF');
      setText(this.tHeight, above !== undefined ? above.toFixed(0) + ' m' : '—');
      this.tHeight.classList.toggle('bad', above !== undefined && above < 10);
      for (let i = 0; i < 3; i++) this.heads[i].classList.toggle('on', i < p.heads);
    }
    show(this.tension, st === 'tow');
    if (st === 'tow') {
      const T = info.tension || 0;
      this.tFill.style.width = clamp(T / 4600 * 100, 0, 100) + '%';
      this.tFill.style.background = T > ((G.local && G.local.diff && G.local.diff.slipT) || GR.SLIP_T) ? H.RED : T > GR.WINCH_STALL ? '#FF8A3D' : T > GR.BRAKE_T ? H.AMBER : H.CYAN;
      setText(this.tLine, 'LINE ' + (info.lineL || 0).toFixed(1) + ' m');
      setText(this.tState, info.snatching ? 'BRAKE PAYING OUT ' + (info.payout || 0).toFixed(0) + ' m' : info.stalled ? 'WINCH STALLED' : info.reeling ? 'REELING IN' : 'HOLDING');
    }

    // roof
    const onRoof = st === 'roof' || st === 'peek' || st === 'override';
    show(this.roof, onRoof);
    if (onRoof) {
      setText(this.rWind, (info.wind || 85).toFixed(0) + ' m/s');
      this.rWind.classList.toggle('bad', (info.gust || 0) > 0.2);
      setText(this.rTether, info.clipped ? 'CLIPPED' : 'FREE');
      this.rTether.classList.toggle('good', !!info.clipped);
      setText(this.rHatch, p.flags.hatchDone ? 'OPEN' : info.hatchDist !== undefined ? info.hatchDist.toFixed(1) + ' m' : '—');
    }

    // aim reticle
    const aiming = st === 'freefall' && p.aiming;
    show(this.reticle, aiming);
    if (aiming) {
      this.reticle.classList.toggle('good', !!info.aimGood);
      setText(this.retL, info.aimGood ? (info.aimAssist ? 'LOCK ASSIST' : 'ANCHOR') : 'NO GRIP');
    }

    // override dial
    const o = st === 'override' ? info.override : null;
    show(this.ovr, !!o);
    if (o) {
      const r = 92, c = 110;
      const a0 = o.zone - o.width / 2, a1 = o.zone + o.width / 2;
      const P = (a) => (c + Math.sin(a) * r).toFixed(1) + ' ' + (c - Math.cos(a) * r).toFixed(1);
      this.ovrZone.setAttribute('d', 'M ' + P(a0) + ' A ' + r + ' ' + r + ' 0 0 1 ' + P(a1));
      this.ovrNeedle.setAttribute('transform', 'rotate(' + (o.angle * 180 / Math.PI).toFixed(1) + ' 110 110)');
      this.ovrSvg.classList.toggle('flash', o.flash > 0);
      this.ovrSvg.classList.toggle('miss', o.miss > 0);
      let pips = '';
      for (let i = 0; i < o.need; i++) pips += '<i class="' + (i < o.step ? 'on' : '') + '"></i>';
      setHTML(this.ovrPips, pips);
    }

    // first-person combat (every mission's fighting states), then the mission layer: a mission with its own HUD
    // layer (objectives, timers, scope, ropes) draws it; Mission 1's is the original one
    this.updateCombat(p, info, FP_STATES.has(st) ? 'interior' : st, realDt);
    const mis = G.activeMission;
    if (mis && mis.hud && mis.hud.update) mis.hud.update(this, p, info, st, realDt);
    else {
      this.updateMission(p, info, st);
      this.updateInterior(p, info, st, realDt);
      this.updateBoard(p, st);
    }

    // out
    const isOut = st === 'out' || st === 'kia';
    show(this.out, isOut);
    if (isOut) {
      this.out.classList.toggle('spec', !!(G.online && G.online.spec));
      const reason = info.outReason || p.outReason;
      setText(this.outT, reason === 'ingested' || st === 'kia' ? 'KIA' : 'RESERVE DEPLOYED');
      setText(this.outR, (OUT_TEXT[reason] || 'You are out.').replace('{e}', this.lastEngine || 1));
      setText(this.outS, G.mode === 'solo' ? 'Restarting from the ' + (G.mission.checkpoint || 'ramp').toUpperCase() + ' checkpoint…' : (G.online && G.online.spec && G.online.spec.name ? 'Watching ' + G.online.spec.name + ' · Fire to switch · back in at the next checkpoint' : 'Spectating until the next checkpoint'));
    }

    // lens: hurt flash and low health
    if (G.render) {
      const low = p.health < CONFIG.player.LOW_HEALTH && !(isOut && G.online && G.online.spec) ? (1 - p.health / CONFIG.player.LOW_HEALTH) * 0.6 : 0;
      G.render.lens.damage.value = Math.max(low, p.hurtFlash);
      G.render.lens.pulse.value = low > 0 ? 0.5 + 0.5 * Math.sin(G.realTime * 7) : 0;
    }
  }
}

HUD.prototype.updateCombat = function (p, info, st, realDt) {
  const cb = st === 'interior' ? info.combat : null;
  const dn = info.downed;
  const armed = !!cb && !dn;
  // crosshair: a 4 px dot from the hip with a ring whose radius is the spread (degrees x pixels per degree);
  // aiming down sights hands over to the weapon's own sight reticle
  const cam = G.render.camera, h = G.render.height || window.innerHeight;
  const showCross = armed && cb.ads < 0.6 && !(p.cc && p.cc.running);
  show(this.cross, showCross);
  if (showCross) {
    const r = Math.max(6, cb.spread * h / cam.fov);
    const g = (r * 2).toFixed(1) + 'px';
    if (this.cross._g !== g) { this.cross._g = g; this.crossRing.style.width = g; this.crossRing.style.height = g; }
    this.cross.classList.toggle('dim', !!cb.reloading);
  }
  // hit marker: a 14 px X for 0.15 s, white on a hit, red on a kill
  const hm = armed && cb.hit && G.realTime - cb.hit.t < 0.15;
  show(this.hitm, !!hm);
  if (hm) { this.hitm.classList.toggle('kill', !!cb.hit.kill); this.hitm.classList.toggle('head', !!cb.hit.head); }
  // ammo and kit (Tier One hides the count: use mag checks)
  show(this.ammo, armed);
  if (armed) {
    const showCount = p.diff ? p.diff.ammoHud : true;
    setText(this.amW, cb.weapon + (cb.nvg ? '  ·  NVG' : ''));
    setText(this.amN, showCount ? String(cb.mag) : '—');
    setText(this.amS, showCount ? '/ ' + cb.reserve : cb.spares + ' MAGS');
    this.amN.classList.toggle('low', showCount && cb.mag <= cb.magSize * 0.2);
    setHTML(this.amM, cb.reloading ? '<em>RELOADING</em>' : '');
    let kit = '';
    for (let i = 0; i < cb.flash; i++) kit += FLASH_ICON;
    const dr = cb.drone;
    const drone = dr && dr.flying ? '<span class="dr">DRONE <b>' + Math.ceil(dr.left) + 's</b></span>' : dr && dr.ready ? '<span class="dr">DRONE <b>READY</b></span>' : '';
    setHTML(this.amK, kit + '<span>MED <b>' + cb.medkits + '</b></span>' + drone);
  }
  show(this.magChk, armed && !!cb.magInfo);
  if (armed && cb.magInfo) setText(this.magChk, 'MAGAZINE: ' + cb.magInfo.text + '  ·  ' + cb.magInfo.spares + ' SPARE');
  show(this.cookBar, armed && cb.cooking > 0);
  if (armed && cb.cooking > 0) { this.cookFill.style.width = clamp(cb.cooking * 100, 0, 100) + '%'; this.cookFill.style.background = cb.cooking > 0.75 ? H.RED : H.AMBER; }
  // health
  const inside = st === 'interior';
  show(this.ihealth, inside);
  if (inside) {
    this.ihFill.style.width = clamp(p.health, 0, 100) + '%';
    this.ihFill.style.background = p.health < CONFIG.player.LOW_HEALTH ? H.RED : H.CYAN;
    setText(this.ihNum, String(Math.ceil(p.health)));
  }
  // downed: bleeding out
  show(this.down, inside && !!dn && !this.failOn);
  if (inside && dn) {
    const s = Math.ceil(dn.left);
    setText(this.downS, 'BLEEDING OUT  0:' + String(s).padStart(2, '0') + (G.mode === 'solo' ? '' : '  ·  HOLD ON FOR A MEDIC'));
  }
  // heartbeat under 40 health
  if (inside && !dn && p.health < CONFIG.player.LOW_HEALTH && p.health > 0) {
    this.heartT = (this.heartT || 0) - realDt;
    if (this.heartT <= 0) { this.heartT = 0.6 + p.health / CONFIG.player.LOW_HEALTH * 0.6; G.audio.sfx('heartbeat', { gain: 0.5 }); }
  }
};

HUD.prototype.updateMission = function (p, info, st) {
  const d = G.director, m = G.mission;
  const inside = st === 'interior' || st === 'pilot';
  show(this.fail, !!this.failOn);
  // the eye: fills as someone is spotting you; yellow when they are looking, red with the Alarm clock
  const eyeOn = inside && !!d && !m.vossDown && (d.detect.state !== 'silent' || d.detect.k > 0.05);
  show(this.eye, eyeOn);
  if (eyeOn) {
    const alarm = d.detect.state === 'alarm';
    const k = alarm ? 1 : clamp(d.detect.k, 0, 1);
    this.eyeFill.setAttribute('y', (36 - 36 * k).toFixed(1));
    this.eye.className = 'hx on h-eye ' + d.detect.state;
    setText(this.eyeL, '');
  }
  // radio squawks waiting for an answer
  const sq = inside && d ? d.squawks : null;
  show(this.radio, !!(sq && sq.length));
  if (sq && sq.length) {
    let html = '';
    for (const s of sq) {
      const left = Math.max(0, s.until - G.time), mine = d.carried.get(s.h.id) === p.id;
      html += `<div class="h-sq${left < 6 ? ' late' : ''}"><span>RADIO · ${s.h.slot}${mine ? ' · CARRIED' : ''}</span><b>0:${String(Math.ceil(left)).padStart(2, '0')}</b></div>`;
    }
    setHTML(this.radio, '<div class="label">CHECK-IN — ANSWER IT</div>' + html);
  }
  // hold progress (lance, radio, attendant)
  const h = st === 'interior' ? info.hold : null;
  show(this.hold, !!h);
  if (h) {
    setText(this.holdL, h.label.toUpperCase());
    this.holdFill.style.width = (h.k * 100).toFixed(1) + '%';
    this.hold.classList.toggle('idle', !h.active);
  }
  // the dive: a big attitude indicator, the clock, altitude and speed
  const dv = d && d.dive;
  const adi = !!dv && (dv.active || dv.done) && (st === 'pilot' || (st === 'interior' && dv.active));
  show(this.adi, adi);
  if (adi) {
    // out of the seat it shrinks to the top of the screen so the way to the seat stays clear
    this.adi.classList.toggle('mini', st !== 'pilot');
    const att = dv.attitude(_att);
    this.aHz.setAttribute('transform', 'rotate(' + (-att.roll).toFixed(2) + ') translate(0 ' + (clamp(att.pitch, -40, 40) * ADI_K).toFixed(2) + ')');
    this.aPtr.setAttribute('transform', 'rotate(' + (-att.roll).toFixed(2) + ')');
    setText(this.aTime, dv.done ? 'LEVEL' : formatTime(Math.ceil(dv.left)));
    this.aTime.classList.toggle('bad', !dv.done && dv.left < 8);
    setText(this.aAlt, Math.round(dv.alt).toLocaleString('en-GB') + ' FT');
    setText(this.aSpd, Math.round(dv.speed) + ' KT');
    setText(this.aVs, (dv.vs >= 0 ? '+' : '−') + Math.abs(Math.round(dv.vs / 100) * 100).toLocaleString('en-GB'));
    const inBox = Math.abs(att.pitch) <= CONFIG.mission.RECOVERY_PITCH && Math.abs(att.roll) <= CONFIG.mission.RECOVERY_ROLL;
    this.aBand.classList.toggle('ok', inBox);
    this.aHold.style.width = (dv.done ? 100 : clamp(dv.held / CONFIG.mission.RECOVERY_HOLD, 0, 1) * 100).toFixed(1) + '%';
    const msg = dv.done ? 'CAPTAIN HALE HAS CONTROL' : st !== 'pilot' ? 'GET TO THE RIGHT-HAND SEAT' : inBox ? 'HOLD IT THERE' : att.pitch < -5 ? 'PULL UP — HOLD S' : att.pitch > 5 ? 'EASE OFF — TAP W' : 'WINGS LEVEL — A / D';
    setText(this.aMsg, msg);
  }
};
const ADI_K = 2.4;   // indicator units per degree of pitch
const _att = {};

function escapeHTML(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
/** The squad in seat order (Viper 1 to 4). */
function squadOrder() { return [...G.players.values()].sort((a, b) => (a.slot || 0) - (b.slot || 0)); }

// ---------------------------------------------------------------- interior layer
const PXD = 3.5;                                   // compass pixels per degree (120 degrees across the 420 px strip)
const CARD = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const COURSE = 292;                                // Aurora 917's heading, west-north-west for home
const FLASH_ICON = '<svg class="fb" viewBox="0 0 12 20"><rect x="2" y="5" width="8" height="14" rx="2"/><rect x="4" y="1" width="4" height="4"/><path d="M8 3 H11"/></svg>';
const ZONE_ORDER = ['crewRest', 'aftGalley', 'aftEconomy', 'midGalley', 'fwdEconomy', 'door2Galley', 'business', 'fwdGalley', 'cockpit'];
const ZONE_NAME = Object.fromEntries(ZONES.map((z) => [z.id, z.name]));

/** Hostiles still standing, by zone (Voss counted apart). */
function hostilesByZone(out) {
  out.clear();
  for (const h of G.hijackers) {
    if (!h.hostile || h.kind === 'voss' || !h.zone) continue;
    out.set(h.zone, (out.get(h.zone) || 0) + 1);
  }
  return out;
}
const _byZone = new Map();

/** The objective line for the local operator, from the mission state. [text, sub-line] */
export function objectiveFor(p) {
  const m = G.mission, d = G.director;
  if (!p) return ['', ''];
  if (m.result) return [m.result === 'complete' ? 'Mission complete' : 'Mission failed', ''];
  const st = p.state;
  if (st === 'lobby') return ['Stand on the yellow READY marker by the ramp', ''];
  if (st === 'ramp' || st === 'briefing') return [G.mission.greenAt != null ? 'Run off the ramp' : 'Wait for the green light', ''];
  if (st === 'freefall') return ['Catch Aurora 917 with the grapple', 'Close to 80 m and fire at the top of the fuselage'];
  if (st === 'tow') return ['Reel in to the roof', 'Keep the line tension out of the red'];
  if (st === 'roof' || st === 'peek' || st === 'override') return ['Crawl to the crew rest hatch and override it', 'Peek through windows on the way to tag hijackers'];
  if (st === 'rope') return ['Slide into the crew rest', ''];
  const dv = d && d.dive;
  if (dv && dv.active) return [st === 'pilot' ? 'Pull out of the dive and hold it level' : 'Get to the right-hand seat', 'Captain Hale is hurt: you have the aircraft'];
  if (m.vossDown) return ['Captain Hale has control', ''];
  if (m.doorCut) return ['Take Voss down before he hurts the captain', ''];
  const by = hostilesByZone(_byZone);
  const here = ZONE_ORDER.indexOf(p.zone || 'crewRest');
  let next = null;
  for (let i = Math.max(0, here); i < ZONE_ORDER.length && !next; i++) if (by.get(ZONE_ORDER[i])) next = ZONE_ORDER[i];
  if (!next) for (let i = here - 1; i >= 0 && !next; i--) if (by.get(ZONE_ORDER[i])) next = ZONE_ORDER[i];
  let left = 0; for (const n of by.values()) left += n;
  if (next) {
    const n = by.get(next);
    return ['Clear ' + titleCase(ZONE_NAME[next] || next), n + (n === 1 ? ' hostile' : ' hostiles') + ' here · ' + left + ' aboard'];
  }
  return ['Cut through the cockpit door', 'Voss and the captain are on the flight deck'];
}
function titleCase(s) { return s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()); }

HUD.prototype.updateInterior = function (p, info, st, realDt) {
  const inside = st === 'interior' || st === 'pilot';
  const m = G.mission;
  // compass and zone
  show(this.compass, inside);
  show(this.zoneEl, inside && !!info.zone);
  if (inside) {
    const yaw = G.rig.yaw * 180 / Math.PI;
    const hd = (((COURSE - yaw) % 360) + 360) % 360;
    this.cpTape.style.transform = 'translateX(calc(' + (210 - (hd + 180) * PXD).toFixed(1) + 'px * var(--s)))';
    setText(this.cpHd, String(Math.round(hd) % 360).padStart(3, '0'));
    setText(this.zoneEl, info.zone || '');
  }
  // the Alarm clock
  const alarmOn = inside && m.alert === 'alarm' && m.alarmEndsAt != null && !m.vossDown && !m.result;
  show(this.alarm, alarmOn);
  if (alarmOn) {
    const left = m.alarmEndsAt - G.time;
    setText(this.alarm, 'ALARM  ' + formatTime(Math.ceil(left)));
    this.alarm.classList.toggle('late', left < 60);
  }
  // objective
  show(this.obj, inside);
  if (inside) {
    const [t, sub] = objectiveFor(p);
    setText(this.objT, t); setText(this.objS, sub);
  }
  // team panel: callsign, role icon, health, downed timer
  if (inside) {
    let html = '';
    for (const q of squadOrder()) {
      const role = ROLES[q.role] || ROLES.breacher;
      const dn = q === p ? info.downed : q.downedLeft != null ? { left: q.downedLeft } : null;
      const hp = clamp(q.health, 0, 100);
      const col = dn ? H.RED : hp < CONFIG.player.LOW_HEALTH ? H.RED : H.CYAN;
      const out = G.mission.outPlayers.has(q.id);
      html += `<div class="h-tm in${dn ? ' dn' : ''}${out ? ' out' : ''}"><i style="background:${q.stripe}"></i><b>${escapeHTML(q.name)} <span>${role.icon} ${role.name}</span></b>` +
        `<em class="${dn ? 'down' : ''}">${out ? 'OUT' : dn ? formatTime(Math.ceil(dn.left)) : Math.ceil(hp)}</em>` +
        `<u><s style="width:${hp.toFixed(0)}%;background:${col}"></s></u></div>`;
    }
    setHTML(this.team, html);
  }
  // hull and civilian hits
  show(this.hull, inside);
  if (inside) {
    const hull = clamp(m.hull, 0, 100);
    setText(this.hullN, Math.round(hull) + '%');
    this.hullFill.style.width = hull.toFixed(1) + '%';
    this.hullFill.style.background = hull <= 30 ? H.RED : hull <= 60 ? H.AMBER : H.CYAN;
    const diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator;
    setText(this.civ, 'CIVILIAN HITS ' + m.civilianHits + ' / ' + diff.civiliansFail);
    this.civ.classList.toggle('bad', m.civilianHits > 0);
  }
  // detection chevrons: whoever is filling their meter on you, by bearing
  let n = 0;
  if (inside && st === 'interior' && p.cc && !m.vossDown) {
    const yaw = G.rig.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const list = _watchers; list.length = 0;
    for (const h of G.hijackers) {
      const b = h.brain;
      if (!b || !h.hostile || b.lastSeenId !== G.localId || G.time - b.lastSeenT > 0.4 || b.meter < 0.03) continue;
      list.push(h);
    }
    list.sort((a, b) => b.brain.meter - a.brain.meter);
    for (const h of list) {
      if (n >= this.chevs.length) break;
      const dx = h.pos.x - p.cc.pos.x, dz = h.pos.z - p.cc.pos.z;
      const ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
      const k = clamp(h.brain.meter, 0, 1);
      const c = this.chevs[n++];
      c.node.style.transform = 'rotate(' + (ang * 180 / Math.PI).toFixed(1) + 'deg) translateY(calc(-90px * var(--s)))';
      c.path.style.fill = G.settings.colourBlind ? 'rgb(255,' + Math.round(255 - 115 * k) + ',' + Math.round(255 - 229 * k) + ')'
        : 'rgb(255,' + Math.round(255 - 178 * k) + ',' + Math.round(255 - 178 * k) + ')';
      c.node.style.opacity = (0.45 + 0.55 * k).toFixed(2);
      if (!c.on) { c.on = true; c.node.style.display = 'block'; }
    }
  }
  for (let i = n; i < this.chevs.length; i++) { const c = this.chevs[i]; if (c.on) { c.on = false; c.node.style.display = 'none'; } }
  this.updateTags(p, st);
};
const _watchers = [];
const _tv = new THREE.Vector3(), _tl = new THREE.Vector3();

/** Diamonds over tagged hijackers, with the distance, through walls; only while the cabin is in play. */
HUD.prototype.updateTags = function (p, st) {
  let n = 0;
  const cab = G.world.cabin, al = G.world.airliner;
  const live = cab && cab.active && G.mission.tags.size && (st === 'interior' || st === 'roof' || st === 'peek' || st === 'override' || st === 'rope');
  if (live) {
    const cam = G.render.camera, w = G.render.width || window.innerWidth, h = G.render.height || window.innerHeight;
    const me = st === 'interior' && p.cc ? p.cc.pos : null;
    for (const hj of G.hijackers) {
      if (n >= this.tagEls.length) break;
      const tag = G.mission.tags.get(hj.id);
      if (!tag || !hj.hostile) continue;
      _tl.set(hj.pos.x, hj.pos.y + 2.05, hj.pos.z);
      al.toWorld(_tl, _tv);
      _tv.project(cam);
      if (_tv.z > 1 || Math.abs(_tv.x) > 1.1 || Math.abs(_tv.y) > 1.1) continue;
      const e = this.tagEls[n++];
      e.node.style.transform = 'translate(' + ((_tv.x * 0.5 + 0.5) * w).toFixed(0) + 'px,' + ((0.5 - _tv.y * 0.5) * h).toFixed(0) + 'px)';
      const txt = me ? Math.round(Math.hypot(hj.pos.x - me.x, hj.pos.z - me.z)) + ' m' : '';
      if (e.txt !== txt) { e.txt = txt; e.label.textContent = txt; }
      if (!e.on) { e.on = true; e.node.style.display = 'block'; }
    }
  }
  for (let i = n; i < this.tagEls.length; i++) { const e = this.tagEls[i]; if (e.on) { e.on = false; e.node.style.display = 'none'; } }
};

/** Tab (held): the scoreboard with the objectives, the squad, the zones and the mission counters. */
HUD.prototype.updateBoard = function (p, st) {
  const on = !!G.input && G.input.held('score') && !G.menus?.isOpen();
  show(this.board, on);
  if (!on) { this.boardT = 0; return; }
  this.boardT = (this.boardT || 0) - 1;
  if (this.boardT > 0) return;
  this.boardT = 10;                       // refresh every 10 frames: the numbers move slowly
  const m = G.mission, diff = DIFFICULTY[G.difficulty] || DIFFICULTY.operator;
  const start = m.greenAt ?? m.startedAt ?? G.time;
  const [obj, sub] = objectiveFor(p);
  let html = `<div class="hb-head"><b class="stencil">OPERATION NIGHTJAR</b><span>${diff.name.toUpperCase()} · ${formatTime(G.time - start)} · ${m.score.toLocaleString('en-GB')} PTS</span></div>`;
  html += `<div class="hb-obj"><span class="label">OBJECTIVE</span><b>${escapeHTML(obj)}</b>${sub ? '<em>' + escapeHTML(sub) + '</em>' : ''}</div>`;
  html += '<div class="hb-cols"><div><div class="label">SQUAD</div>';
  for (const q of G.players.values()) {
    const role = ROLES[q.role] || ROLES.breacher;
    const state = G.mission.outPlayers.has(q.id) ? 'OUT' : q.state === 'interior' || q.state === 'pilot' ? Math.ceil(clamp(q.health, 0, 100)) + ' HP' : (q.state || '').toUpperCase();
    html += `<div class="hb-row"><i style="background:${q.stripe}"></i><b>${escapeHTML(q.name)}</b><span>${role.icon} ${role.name}</span><em>${state}</em></div>`;
  }
  html += '</div><div><div class="label">CABIN</div>';
  if (!m.hatchOpen) html += '<div class="hb-row"><span>Not yet aboard</span></div>';
  else {
    const by = hostilesByZone(_byZone);
    for (const id of ZONE_ORDER) {
      if (id === 'cockpit') continue;
      const left = by.get(id) || 0, done = m.zonesCleared.has(id) || (!left && ZONE_ORDER.indexOf(id) <= ZONE_ORDER.indexOf(p.zone || 'crewRest'));
      html += `<div class="hb-row zone${done ? ' done' : ''}"><span>${titleCase(ZONE_NAME[id] || id)}</span><em>${done ? 'CLEAR' : left ? left + ' HOSTILE' + (left > 1 ? 'S' : '') : '—'}</em></div>`;
    }
  }
  html += `</div></div><div class="hb-foot"><span>ALERT <b class="${m.alert}">${m.alert.toUpperCase()}</b></span><span>HULL <b>${Math.round(m.hull)}%</b></span>` +
    `<span>CIVILIAN HITS <b class="${m.civilianHits ? 'silent alarm' : ''}">${m.civilianHits} / ${diff.civiliansFail}</b></span><span>CHECKPOINT <b>${(m.checkpoint || '—').toUpperCase()}</b></span></div>`;
  setHTML(this.board, html);
};
