// The in-game HUD: a DOM overlay that shows only what each phase needs. Exterior: wrist altimeter, target box (range,
// closure, height above the roof), anchor heads, line tension gauge, hazard and line warnings, gust icon, tether and
// hatch distance, the override dial, catch banners and the out screen. Interior elements join from the cabin milestone.
import { G } from '../state.js';
import { CONFIG, ROLES } from '../config.js';
import { el, clamp, formatTime } from '../utils.js';

const H = CONFIG.hud, GR = CONFIG.grapple, A = CONFIG.airliner;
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
    G.bus.on('civilian:hit', (d) => { if (G.local && d.by === G.local.id) this.banner('CIVILIAN HIT', '−500', H.RED); });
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
    this.cross.innerHTML = '<i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><b></b>';
    this.crossBars = [...this.cross.querySelectorAll('i')];
    this.hitm = mk('h-hitm');
    this.hitm.innerHTML = '<svg viewBox="0 0 40 40"><line x1="6" y1="6" x2="15" y2="15"/><line x1="34" y1="6" x2="25" y2="15"/><line x1="6" y1="34" x2="15" y2="25"/><line x1="34" y1="34" x2="25" y2="25"/></svg>';
    this.ammo = mk('h-ammo');
    this.ammo.innerHTML = '<div class="h-am-w"></div><div class="h-am-n"><b></b><span></span></div><div class="h-am-m"></div><div class="h-am-k"></div>';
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
  }

  onPhase() { /* every element decides its own visibility from the phase each frame */ }

  // ---------------------------------------------------------------- public
  toast(text, colour = H.AMBER, time = 2.2) {
    const t = el('div', 'h-toast', text);
    t.style.color = colour; t.style.borderColor = colour;
    this.toastBox.prepend(t);
    const item = { node: t, left: time };
    this.toasts.push(item);
    while (this.toasts.length > 4) { const o = this.toasts.shift(); o.node.remove(); }
  }
  banner(title, sub, colour = H.AMBER) {
    setText(this.bannerTitle, title); setText(this.bannerSub, sub || '');
    this.bannerTitle.style.color = colour;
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
    show(this.team, bay);
    if (bay) {
      let html = '';
      for (const q of G.players.values()) {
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
      this.tFill.style.background = T > GR.SLIP_T ? H.RED : T > GR.WINCH_STALL ? '#FF8A3D' : T > GR.BRAKE_T ? H.AMBER : H.CYAN;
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

    // interior combat, then the mission layer
    this.updateCombat(p, info, st, realDt);
    this.updateMission(p, info, st);

    // out
    const isOut = st === 'out' || st === 'kia';
    show(this.out, isOut);
    if (isOut) {
      const reason = info.outReason || p.outReason;
      setText(this.outT, reason === 'ingested' || st === 'kia' ? 'KIA' : 'RESERVE DEPLOYED');
      setText(this.outR, (OUT_TEXT[reason] || 'You are out.').replace('{e}', this.lastEngine || 1));
      setText(this.outS, G.mode === 'solo' ? 'Restarting from the ' + (G.mission.checkpoint || 'ramp').toUpperCase() + ' checkpoint…' : 'Spectating until the next checkpoint');
    }

    // lens: hurt flash and low health
    if (G.render) {
      const low = p.health < CONFIG.player.LOW_HEALTH ? (1 - p.health / CONFIG.player.LOW_HEALTH) * 0.6 : 0;
      G.render.lens.damage.value = Math.max(low, p.hurtFlash);
      G.render.lens.pulse.value = low > 0 ? 0.5 + 0.5 * Math.sin(G.realTime * 7) : 0;
    }
  }
}

HUD.prototype.updateCombat = function (p, info, st, realDt) {
  const cb = st === 'interior' ? info.combat : null;
  const dn = info.downed;
  const armed = !!cb && !dn;
  // crosshair: four bars that open with the spread, hidden while aiming down sights or running
  const cam = G.render.camera, h = G.render.height || window.innerHeight;
  const showCross = armed && cb.ads < 0.6 && !(p.cc && p.cc.running);
  show(this.cross, showCross);
  if (showCross) {
    const gap = Math.max(4, Math.tan(cb.spread * Math.PI / 180) / Math.tan(cam.fov * Math.PI / 360) * h / 2);
    const g = gap.toFixed(1) + 'px';
    if (this.cross._g !== g) {
      this.cross._g = g;
      this.crossBars[0].style.transform = 'translate(-50%, calc(-100% - ' + g + '))';
      this.crossBars[1].style.transform = 'translate(-50%, ' + g + ')';
      this.crossBars[2].style.transform = 'translate(calc(-100% - ' + g + '), -50%)';
      this.crossBars[3].style.transform = 'translate(' + g + ', -50%)';
    }
    this.cross.classList.toggle('dim', !!cb.reloading);
  }
  // hit marker: white on a hit, red on a kill, 0.3 s
  const hm = armed && cb.hit && G.realTime - cb.hit.t < 0.3;
  show(this.hitm, !!hm);
  if (hm) { this.hitm.classList.toggle('kill', !!cb.hit.kill); this.hitm.classList.toggle('head', !!cb.hit.head); }
  // ammo and kit (Tier One hides the count: use mag checks)
  show(this.ammo, armed);
  if (armed) {
    const showCount = p.diff ? p.diff.ammoHud : true;
    setText(this.amW, cb.weapon + (cb.nvg ? '  ·  NVG' : ''));
    setText(this.amN, showCount ? String(cb.mag) : '—');
    setText(this.amS, showCount ? '/ ' + cb.magSize : '');
    this.amN.classList.toggle('low', showCount && cb.mag <= cb.magSize * 0.2);
    let pips = '';
    for (let i = 0; i < cb.spares; i++) pips += '<i></i>';
    setHTML(this.amM, pips + (cb.reloading ? '<em>RELOADING</em>' : ''));
    setHTML(this.amK, '<span>FLASH <b>' + cb.flash + '</b></span><span>MED <b>' + cb.medkits + '</b></span>');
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
  show(this.down, inside && !!dn);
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
    setText(this.eyeL, alarm ? 'ALARM  ' + (m.alarmEndsAt != null ? formatTime(m.alarmEndsAt - G.time) : '') : d.detect.state === 'suspicious' ? 'SUSPICIOUS' : '');
    this.eye.classList.toggle('late', alarm && m.alarmEndsAt != null && m.alarmEndsAt - G.time < 60);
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
