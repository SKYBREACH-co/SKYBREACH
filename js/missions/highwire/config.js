// Every Mission 2 (Operation Highwire) constant. Tower Frame (TF): origin at the centre of the roof slab's top
// surface, +Y up, +X east, -Z north, metres. The street is at y = -268.8. Everything not listed here uses Mission 1's
// CONFIG unchanged.
const D2R = Math.PI / 180;

export const HW = {
  id: 'highwire',

  // ---------------------------------------------------------------- the world
  frame: {
    STREET_Y: -268.8,
    AIR_DENSITY: 1.20,
    GRAVITY: 9.81
  },

  tower: {
    HALF: 21,                     // footprint 42 x 42 m
    CHAMFER: 4,
    FLOORS: 64,
    FLOOR_H: 4.2,
    HEIGHT: 268.8,
    FIN_EVERY: 1.5, FIN_W: 0.08, FIN_D: 0.25,
    SPANDREL_H: 0.6,
    PANE_W: 1.5, PANE_H: 4.2,
    REAL_FLOORS: [59, 64],        // floors with real geometry
    CROWN_FLOORS: [62, 64],
    CROWN_COLOUR: '#19D3C5',
    CROWN_GLOW: 2.4,                // the crown LEDs' brightness over the bloom threshold, seen from a distance
    CROWN_NEAR: [0.45, 14],         // close to them (on the rope, on the roof) they dim to 45% at the band, full at 14 m
    SIGN_TEXT: 'HALCYON', SIGN_H: 4, SIGN_FLOOR: 63,
    LIT_WINDOWS: 0.35,
    PARAPET_H: 1.1,
    BMU_GAP: { x: -21, z: [-3, 3] },
    MAST: { pos: [18, 0, -18], h: 14, blinkHz: 1 },
    HVAC: { size: [4.0, 2.4, 2.5], at: [[-15, 0, -15], [15, 0, -15], [15, 0, 12], [-15, 0, 12]] },
    BMU_BASE: [-17, 0, 17],
    PENTHOUSE: { x: [-8, 8], z: [-8, 8], h: 5.5 },
    PAD: { y: 6, across: 22, net: 1.5, netY: 5.5 },
    PAD_STAIRS: { north: [[0, 0, -15], [0, 6, -11]], south: [[0, 0, 15], [0, 6, 11]] },
    DOORS: { stairA: [-8, 0, -3], stairB: [8, 0, -3], machine: [0, 0, 8] },
    ANCHORS_X: [-4.5, -1.5, 1.5, 4.5], ANCHOR_Y: 1.0, ANCHOR_Z: 20.7, BEND_Y: 1.1, BEND_Z: 21.0,
    ROPE_POINTS: [[-2.2, 6, 0], [2.2, 6, 0]],
    HOVER: [0, 15, 0]
  },

  // Floor surfaces and ceilings (TF y)
  levels: {
    pad: { floor: 6.0 },
    roof: { floor: 0 },
    f63: { floor: -4.2, ceil: -0.6, name: 'FLOOR 63 · PLANT' },
    f62: { floor: -8.4, ceil: -4.8, name: 'FLOOR 62 · EXECUTIVE' },
    f61: { floor: -12.6, ceil: -8.8, name: 'FLOOR 61 · MEZZANINE' },
    f60: { floor: -16.8, ceil: -8.8, name: 'FLOOR 60 · SKY LOUNGE' },
    f59: { floor: -21.0, ceil: -17.4, name: 'FLOOR 59 · VAULT' }
  },

  core: {
    stairA: { x: [-8, -4], z: [-8, 2], door: [-8, -3] },
    stairB: { x: [4, 8], z: [-8, 2], door: [8, -3] },
    lifts: { x: [-4, 4], z: [-8, -5.5], each: 2, express: [-2, 0], doorZ: -5.5 },
    lobby: { x: [-4, 4], z: [-5.5, -2] },
    services: { x: [-8, 8], z: [2, 8] }
  },

  grid: { CELL: 0.25, COLS: 168, ROWS: 168, X0: -21, Z0: -21, GLASS: 5 },

  city: {
    TOWERS: 300, RADIUS: 1500, MIN_H: 40, MAX_H: 220,
    NEIGHBOURS: [{ pos: [-184, -268.8, -184], h: 200, w: 34 }, { pos: [212, -268.8, 212], h: 240, w: 38 }],
    NEON: ['LUMEN', 'KAIJU NOODLE', 'PORT CALDER BAY', 'NOVA HOTEL'],
    POLICE_CARS: 8,
    NEWS_HELIS: 2, NEWS_R: 400, NEWS_Y: 130,
    HARBOUR_Z: 700
  },

  storm: {
    RAIN_STREAKS: 3000, RAIN_BOX: 24, RAIN_SPEED: 14,
    WIND_BASE: 11, WIND_GUST: 18, WIND_FROM_DEG: 270,       // from the west: blows towards +X
    GUST_EVERY: [6, 12], GUST_WARN: 1, GUST_PEAK: 1.5,
    LIGHTNING_EVERY: [4, 10], FLASH: 0.15, FLICKER_GAP: 0.1, FLICKER: 0.08, THUNDER_DELAY: [0.5, 2],
    WET_ROUGHNESS: 0.5, WET_COLOUR: 0.8,
    CD_A: 0.7,                  // standing operator drag area (m^2)
    PARAPET_ZONE: 3, PUSH_MAX: 0.6, CROUCH_CUT: 0.6,
    SEARCHLIGHT_EVERY: [40, 70], SEARCHLIGHT_FOR: 3, SEARCHLIGHT_DETECT: 1.6
  },

  // ---------------------------------------------------------------- helicopters
  heli: {
    WRAITH: { length: 15.0, width: 2.4, height: 2.9, cabin: [3.8, 2.2, 1.4], door: 1.75, doorTime: 0.8,
      rotorR: 8.2, blades: 4, rps: 4.3, tailR: 1.7, tailCant: 20, tailMult: 5, boom: 1.1, mass: 7000 },
    CORSAIR: { length: 13.0, rotorR: 6.8, blades: 5, rps: 5.5, tailR: 1.3, tailBlades: 3, hitR: 1.4 },
    BLUR_RPS: 2, BLADE_OPACITY: 0.3, DISC_OPACITY: 0.25,
    ORBIT: { r: 120, y: 40, v: 8.5, laps: 2, roll: 2, rollHz: 0.4, pitch: 1.5, pitchHz: 0.3, heave: 0.4, heaveHz: 0.25, gustKick: 3, gustKickT: 0.6 },
    HAWK_ORBIT: { r: 150, y: 55 },
    HAWK_HOVER: [0, -12, 100],          // 80 m south of the south face, level with the Sky Lounge
    HOVER_NOISE: { amp: 0.6, f1: 0.15, f2: 0.37, yaw: 3 },
    HOLD_ORBIT: { r: 150, y: 40 },
    CORSAIR_HOVER: [0, 9, 0], CORSAIR_CLIMB: 3, CORSAIR_ACCEL_N: 1.5,
    CRASH: { yawRamp: 0.8, yawRate: 360, impact: 2.5, rest: [10.5, 6, 0] },
    HULL: 100, HIT_COST: 1, HEAVY_HIT_COST: 5, HIT_CHANCE: 0.25, HIT_RANGE: 200, HULL_BONUS_ABOVE: 75
  },

  wash: {
    R: 8.2, SPREAD: 1.5, DEPTH: 15, FORCE: 120, WALK_SLOW: 0.3, SWAY: 2, ACCURACY: 0.7,
    INDUCED: 11.6, RAIN_DOWN: 10, RAIN_OUT: 12
  },

  // ---------------------------------------------------------------- ropes
  fastrope: {
    SEGMENTS: 24, SEG_LEN: 0.5, THICK: 0.04, BOOM: 1.1, DAMPING: 0.02,
    BRAKE_MAX: 14, HEAT_K: 0.004, HEAT_COOL: 15, HEAT_LIMIT: 100, HEAT_RED: 80,
    GRADE: { clean: 4, hard: 6, heavy: 9 }, HARD_DMG: 10, HEAVY_DMG: 30, HEAVY_STAGGER: 1.5,
    SPACING: 3, RECRUIT_BRAKE_TO: 3, RECRUIT_BRAKE_LAST: 3,
    MASS: 100,
    GRIP: 0.6,                      // the brake held with neither W nor Shift (x 14 m/s^2): a working grip
    BRAKE_RAMP: 8,                  // how fast the grip changes (per second)
    ITER: 10,                       // constraint passes per step
    WIND_K: 0.12, RIDER_DRAG: 0.02, // drag towards the wind's velocity (per second) on the rope and on a rider
    WASH_DOWN: 7, WASH_OUT: 4,      // rotor wash on the rope (m/s^2 at the axis, falling to 0 at 1.5R)
    FLOOR_FRICTION: 0.7, SETTLE_T: 1.5,
    GRAB_S: 0.4,                    // hands this far down the rope when you take it at the door
    HANG: 1.95,                     // hands to feet, hanging on the rope
    STAND_OFF: 0.22,                // the body's centre from the rope's line
    TURN: 1.6,                      // A / D round the rope (rad/s)
    DOOR_T: 1.4,                    // the right door sliding open on the run in (doorSlide)
    DEPLOY_DELAY: 0.8, READY_T: 1.2,// the ropes go out this long after the hover; grabbable this long after that
    DROP_DELAY: 1.5,                // after the last touchdown the crew chief lets the ropes go
    LAND_T: 0.6,                    // ropeLand
    POPUP_T: 1.6,
    CAM: { dist: 4, up: 1.6, pitch: -20, fov: 66 }
  },

  // ---------------------------------------------------------------- third person outdoors (the roof, the pad)
  roof: {
    WALK: 1.6, RUN: 4.0, CROUCH: 0.9, ACCEL: 10, RADIUS: 0.3, TURN: 10,
    CAM: { dist: 3.5, up: 1.55, pitch: -10, fov: 66, side: 0.45 },
    STAIR_ENTER: 0.6,               // within this of a stair's end (and inside its width) you step on to it
    // the fight in third person: aiming down the sights pulls the camera in over the right shoulder
    ADS_CAM: { dist: 1.5, up: 1.62, side: 0.62, fov: 50 },
    CROUCH_UP: 1.05,                // the camera's pivot height crouched
    AIM_TURN: 18,                   // the body turns to the crosshair this fast while aiming or firing (1/s)
    AIM_HOLD: 1.2,                  // and keeps facing it this long after the last shot (s)
    // wind at the parapet (storm.PARAPET_ZONE, PUSH_MAX, CROUCH_CUT): the push eases in over the zone's inner 0.5 m
    EDGE_FADE: 0.5, PUSH_RATE: 3,
    EDGE_SOUND: 6,                  // the whistle at the edge grows over the last 6 m
    // open edges: the BMU gap (fatal) and the helipad deck's rim (into the safety net)
    EDGE_V: 0.35,                   // walking or pushed outwards faster than this at an open edge takes you over
    GAP_EDGE: 0.45,                 // within this of the gap's open edge (the walker stops 0.3 m short of it)
    RIM: 0.6                        // within this of the deck's rim
  },

  // ---------------------------------------------------------------- falls (Gore additions: Falls)
  falls: {
    VIEW: 1.5,                      // a player who falls sees this long of the fall in first person,
    BLACK: 2.2,                     // then black and YOU FELL for this long before the restart (or spectating)
    OUT_V: 1.6,                     // stepping off the gap: outward speed added (m/s)
    TUMBLE: 0.6,                    // looking over the edge for this long, then tipping back as you fall away
    HIDE_Y: -30,                    // a falling body is taken away once it is this far below the roof (out of sight)
    HIDE_T: 4,
    PUSH: 1.8,                      // a body going over the gap is carried out at this speed (m/s)
    NET_DROP: 0.35, NET_CLIMB: 2.0, // into the helipad's net, then climbing back out (2 s)
    NET_IN: 0.95,                   // how far out past the rim you land in the net (m)
    NET_SAG: 0.2,                   // the net gives this much under you
    NET_DECK: 0.75                  // you climb back on this far inside the rim
  },

  rappel: {
    LOWER: 1.5, CLIMB: 0.3, SIDE_MAX: 1.5, SIDE_SPEED: 1.0, PUSH: 4, LENGTH: 11.5,
    TARGET_Y: -10.7,               // the Sky Lounge's upper (mezzanine) windows
    BREACH_OUT: 1.8, BREACH_DOWN: 0.4, BREACH_FIRE_T: 0.5, BREACH_LAND_T: 1.6, BREACH_EXTRA: 1.5,
    ROLL: 1.0, SLOWMO: 0.3, SLOWMO_EASE: 0.3,
    ALERT_DELAY: 0.8, FLASH_RADIUS: 6, FLASH_TIME: 1.5,
    SHAFT_LOWER: 2, SPIN_DAMP: 2, CHARGE_HOLD: 2.0, BREACHER_HOLD: 1.2,
    // the point mass on the rope (physics/rappel.js)
    STANDOFF: 0.3,                  // the harness (hips) out from the glass with the boots on it
    L_START: 2.2,                   // rope below the parapet bend at the first hang, over the edge
    L_MIN: 1.6,                     // climbing stops here, just under the parapet
    L_MAX: 13.0,                    // the descender's stop knot, 1.5 m past the target window
    ACCEL: 3, COAST: 2.5, BRAKE: 10, // the descender's rate changes (m/s^2): W or S held, nothing held, Left Shift
    WALK_ACCEL: 6,                  // boots walking sideways on the glass
    WALL_FRICTION: 3,               // boots on the glass damp the swing along it (1/s)
    THUD_V: 0.5,                    // boots meet the glass this fast or faster: a thud
    // clipping on at the anchors (from the roof) and going over the parapet face first
    CLIP_R: 1.2, CLIP_T: 0.8, OVER_T: 1.4, ROOF_GAP: 0.35,
    // the charge: within reach of the pane's centre with the boots on the glass
    CHEST: 0.35,                    // the chest below the harness, hanging head down
    REACH_Y: 0.45, REACH_X: 0.55,
    WINDOW_BAND: 0.4,               // the HUD's height reads AT THE WINDOW within this
    // the camera, 3 m out from the glass, and peeking (F) through it
    CAM: { dist: 3.0, up: -0.15, pitch: -14, fov: 64 },
    PEEK: { out: 0.32, fov: 58, pitch: -22, yaw: 70, pitchMin: -70, pitchMax: 25 },
    TAG_CONE: 4,                    // M while peeking tags the hostile nearest the centre of view (deg)
    TAP: 0.25,                      // F released sooner than this is a tap (peek), not a hold
    TAIL: 2.6,                      // spare rope below the descender
    // the breach arc and the landing
    PUSH_DOWN: 0.8,                 // the push-off's first sink (m/s)
    APEX_V: 0.8,                    // sinking at the swing's far point (m/s)
    IN_V: 4.5, IN_DOWN: 1.0,        // coming through the opening (m/s, in and down)
    HIP: 0.95,                      // the hips above the boots at touchdown
    LEAN: 35,                       // feet first: the body leans back this far at the far point (deg)
    ROLL_FWD: 0.8,                  // the landing roll carries you this far in
    ROLL_PITCH: [0.2, 0.8],         // the root's full turn during the roll (s)
    FP_BLEND: 0.35,                 // standing up into first person
    ROPE_SWING: 2.2                 // a released rope swings back under its bend (1/s)
  },

  shaft: {
    x: [-2, 0], z: [-8, -5.5], BEAM: [-1, -5.8, -6.75], SILL_Y: -21.0, SILL: 0.15, CAR_Y: -80,
    CABLES: { x: [-1.6, -1.0], z: -7.6, r: 0.02, n: 4 },
    COUNTERWEIGHT: { pos: [-0.3, -14, -7.7], size: [1.4, 3, 0.3] },
    PRY: 2.0, PRY_OPEN: 0.9, DROP: 12.6,
    LOWER: 2.0,                     // W lowers at 2 m/s (no climbing in the shaft)
    BRAKE: 10, COAST: 3,            // the descender's rate falls to 0 at 10 m/s^2 on the brake, 3 with nothing held
    SPIN_DAMP: 2,                   // spin round the rope is damped at 2 rad/s^2
    SPIN_START: 0.6, SPIN_HIT: 1.4, // the turn you take swinging in off the sill, and a knock on a cable or the counterweight
    ROPES_X: [-1.6, -1.2, -0.8, -0.4],   // each operator's rope on the beam (by squad slot), z at the beam
    BODY_R: 0.24,                   // the hanging body against the walls, cables and counterweight
    SILL_Z: -5.72,                  // standing on the floor 59 sill (it runs 0.15 m out from the wall), toes to the doors
    L_START: 1.4,                   // rope out from the beam when you swing in under it
    SWING_IN: 1.2,                  // seconds from the f62 sill to hanging under the beam
    STEP_ON: 0.9,                   // seconds from hanging at the bottom to boots on the f59 sill
    CAM: { pitch: -58, fov: 70 },   // first person, looking down the shaft
    DOOR_LEAF: 0.55,                // each centre-opening leaf: 1.1 m opening, 2.1 m tall
    DOOR_H: 2.1,
    BLOW_T: 0.5,                    // the door charge fires 0.5 s after BREACH
    SLOWMO: 0.3, SLOWMO_T: 3.0,     // Mission 1's Sync Breach: 0.3x for 3 s with everyone on the sill
    STEP_IN: 1.0,                   // from the sill into the lobby after the blast
    LAMP_EVERY: 4.2                 // a caged work lamp at every landing
  },

  // ---------------------------------------------------------------- glass
  glass: {
    LAM: { w: 1.5, h: 4.2, hitsToOpen: 6, cluster: 0.3, shards: [8, 14] },
    TEMP: { w: 1.2, h: 2.4, shards: [60, 120] },
    SHARD: { size: [0.03, 0.15], bounce: 0.3, friction: 0.6, cap: 600, killY: -40 },
    THROUGH_DAMAGE: 0.8, THROUGH_SPREAD: 0.5,
    COLOUR: '#9FB7C9', OPACITY_IN: 0.25, OPACITY_OUT: 0.85, ROUGHNESS: 0.05,
    RAGDOLL_BREAK: 3,
    WIND_SPRAY: 3,
    // the crack overlays: one atlas of 64 slots (a slot per damaged pane), a slot redrawn and uploaded on change
    ATLAS: { COLS: 8, ROWS: 8, SLOT: [256, 512], SLOT_LOW: [128, 256], UPLOADS: 3 },
    HOLE_R: [0.16, 0.28],            // the ragged hole six hits open
    HOLE_DEBRIS: [10, 18],           // small shards from it
    CRACK_LEN: [0.08, 0.35],         // a bullet's radial cracks
    // a frame charge: the pane sags, tears and falls; 70% of it blown into the room
    BLOW: { SAG_T: 0.14, SAG: 0.12, IN_V: [2, 5], OUT_FRAC: 0.3, SPIN: 4, BREAK: [6, 10] },
    TEMP_V: [1, 3],                  // a tempered pane's shards, along the round
    TEMP_SIZE: [0.03, 0.06], LAM_SIZE: [0.05, 0.15], SHARD_T: 0.012,
    STUCK: 0.15,                     // a body through tempered glass: shards left in the frame, some smeared
    SETTLE_V: 0.15, SHARD_LIFE: 8,
    DRIP: { N: 3, LEN: 0.6, T: 4, EVERY: 0.2 },
    FLOOR_PANEL: 1.5, TEMP_PANEL: 1.2,
    DRAPES: { W: 0.45, INSET: 0.35, PLEAT: 0.045, RANGE: 4.5, COLOUR: '#4a1822' },
    // an open exterior pane: rain sprays 3 m in, papers and napkins fly, the roar of the wind
    WIND: { RANGE: 25, SPRAY: 40, SPRAY_V: [3, 6], PAPERS: 14, PAPER_CAP: 48, PAPER_EVERY: [1.5, 3], PAPER_V: [2, 4], PAPER_FLIGHT: [2, 5], ROAR_R: 14 }
  },

  // ---------------------------------------------------------------- the MR-12
  sniper: {
    V0: 850, K: 0.00045, STEP: 1 / 240, MAX_T: 2.5,
    ZOOM: 6, FOV: 12, ZERO: 150,
    BREATH_MULT: 0.2, BREATH_MAX: 4, RECOVER_MULT: 1.5, RECOVER_T: 2,
    BREATH_DEG: 0.4, BREATH_HZ: 0.25, BREATH_Y: 0.2, BREATH_YHZ: 0.5, HELI_K: 0.6,
    HEART_EVERY: 0.8, HEART_FAST: 0.55, HEART_FAST_T: 4, HEART_BUMP: 0.08, HEART_DEG: 0.15,
    BOLT: 1.2, MAG: 5, RELOAD: 3.0, DAMAGE: 150, SPARE: 4,
    SPOT_RANGE: 250, SPOT_TIME: 3, SPOT_FOV: 100, LIGHTNING_SPOT: 4, LIGHTNING_T: 0.3,
    NEAR_SUSPICIOUS: 4, NEAR_ALARM: 2, DOT_RANGE: 450,
    ECHOES: [0.3, 0.7],
    // A stabilised sight: the reticle holds the world point under it while Wraith 1 orbits, turns and heaves, so the
    // player aims at the roof, not against the helicopter. LOCK_R: the range held when nothing is under the reticle.
    LOCK_R: 130,
    // the scope gathers light: the exposure while it is up, as a factor (a dark figure on a dark roof reads at 120 m)
    SCOPE_EXPOSURE: 1.9,
    // Assists by difficulty. sway: on the breathing and heartbeat part of the sway; heli: on HELI_K (the airframe's
    // part); inherit: how much of the helicopter's velocity a round carries; turn: the scoped turn-rate factor (the
    // keys ramp to 220 deg/s unscoped); cone: degrees round a sentry where the assists act; friction: the turn-rate
    // factor inside the cone; follow: how much of a walking sentry's motion the reticle follows inside the cone;
    // pull: the rate (1/s) the reticle drifts to his chest inside the cone; bend: degrees within which a round
    // fired goes to his head or chest (the sway's last fraction forgiven); hull: on each hit Wraith 1 takes;
    // spot: on the rate a sentry's spot meter fills.
    ASSIST: {
      recruit: { sway: 0.25, heli: 0.12, inherit: 0, turn: 0.12, cone: 2.2, friction: 0.4, follow: 1, pull: 1.6, bend: 0.6, hull: 0.35, spot: 0.4 },
      operator: { sway: 0.5, heli: 0.4, inherit: 0, turn: 0.14, cone: 1.6, friction: 0.55, follow: 0.8, pull: 0.6, bend: 0.3, hull: 0.6, spot: 0.6 },
      tierOne: { sway: 1, heli: 1, inherit: 1, turn: 0.18, cone: 1.0, friction: 0.8, follow: 0, pull: 0, bend: 0, hull: 1, spot: 1 }
    }
  },

  // ---------------------------------------------------------------- the rooftop sentries (OVERWATCH)
  sentry: {
    WALK: 1.1, ROUTE_PAUSE: 2.5,
    SWEEP_HZ: 0.12, SWEEP: 45, SWEEP_WALK: 25, SWEEP_BODY: 35, PATROL_PITCH: -8, SEARCH_PITCH: 22,
    SENSE_DT: 0.1, SPOT_DECAY: 0.12, SUSPICIOUS_FOR: 12, SUSPICIOUS_SPOT: 1.5, LOS_MAX: 260,
    BODY_RANGE: 22, BODY_FOV: 110, BODY_REACT: 1.5,
    FIRST_SHOT: [0.6, 1.6], BURST: [3, 6], BURST_GAP: [1.2, 2.6], FLASH_SCALE: 3.5,
    BEAM_R: 2.4, BEAM_LEN: 16, BEAM_OPACITY: 0.16,
    TAG_CONE: 3, HAWK_GOOD_GAP: 6, TRACER_SPEED: 900,
    SHOOT_RANGE: 90,                // a sentry on ALARM fires on an operator in the open within this
    HIT_RANGE: 45,                  // Mission 1's hit roll falls to nothing at 45 m
    HOVER_ALARM: 1.5                // a survivor raises the Alarm this long after Wraith 1 settles into the rope hover
  },

  // ---------------------------------------------------------------- weapons (added to CONFIG.weapons at load)
  weapons: {
    mr12: { name: 'MR-12', mag: 5, rpm: 50, auto: false, damage: 150, head: 3, reload: 3.0, reloadEmpty: 3.0,
      hip: 4.0, ads: 0.05, crouch: 0.7, walk: 1.5, run: 5, bloom: 0, bloomMax: 0, bloomDecay: 6,
      recoilPitch: 4, recoilYaw: 0.6, adsTime: 0.3, suppressed: false, spare: 4 },
    ar9: { name: 'AR-9', mag: 30, rpm: 700, damage: 18, head: 2, reload: 2.4 },
    k60: { name: 'K-60', mag: 100, rpm: 900, damage: 22, head: 2, reload: 5.0 },
    rookPistol: { name: 'Custom pistol', mag: 8, rpm: 240, damage: 45, head: 2, reload: 1.8 }
  },

  // ---------------------------------------------------------------- hostiles
  hostiles: {
    merc: { hp: 100, plate: 0.6, weapon: 'ar9' },
    // accuracy: a factor on Mission 1's hit roll for each K-60 round, so a sustained burst suppresses rather than shreds;
    // gap: seconds between bursts; close: he stops walking in at this range while he can see his target
    heavy: { hp: 250, torso: 0.4, visorHits: 2, weapon: 'k60', speed: 0.7, burst: [3, 5], moraleBelow: 0.3, flinch: 0.3, scale: 1.12,
      accuracy: 0.15, gap: [1.0, 2.0], close: 9, blindFor: 4 },
    sentry: { hp: 80, weapon: 'ar9' },
    tech: { hp: 60 },
    // the Corsair's door gunner: seated on the sill of the right door beside the pintle; a factor on Mission 1's hit
    // roll for each K-60 round (as the Heavy's), bursts and the gaps between them (s), how far he can swing the gun
    // either side of the door and up or down (degrees), how far he can see (m); sit: his root below the seat point (m);
    // fallOut: how hard (m/s) a dead man lurches out of the door
    gunner: { hp: 100, weapon: 'k60', accuracy: 0.2, burst: [0.6, 1.4], gap: [1.0, 2.0], arc: 75, pitch: [-65, 15], range: 70,
      sit: 0.40, fallOut: 2.5 },
    // Rook: his armour takes every round but one to the head x0.5; crawl speed after the crash (m/s); his flinch
    rook: { hp: 300, armour: 0.5, weapon: 'rookPistol', crawl: 0.35, height: 1.88, flinch: 0.35 },
    HELMET_RANGE: 10,
    // cover: seconds a player holds one spot (within camp metres) behind cover before a frag comes; aim: the miss radius
    // at no accuracy (shrinking with the difficulty's accuracy); flight: seconds in the air (clamped), the rest of the fuse rolling
    GRENADE: { cover: 4, range: 15, fuse: 1.5, radius: 6, damage: 120, scatter: 4, guestRun: 3, camp: 1.5, aim: 2.2, release: 0.45, flight: [0.55, 1.05],
      bounce: 0.35, roll: 0.6, r: 0.04 },
    // explosions (frags, tripwires, charges, the crash): within close x radius bodies are torn apart; impulse N·s at the
    // centre spread over a body's mass (kg), lift the upward share of the throw; glass within paneR metres of the blast
    // bursts; the bang carries hear metres and shakes the camera within shake metres
    BLAST: { close: 0.4, impulse: 500, mass: 80, lift: 0.35, paneR: 1.5, hear: 40, shake: 18 },
    // frame charges: anyone within near metres inside a pane when it blows takes damage and cuts (wound decals on Full);
    // a merc killed within near metres of a blown exterior pane goes out through it at this chance, at speed m/s
    CHARGE: { near: 2, damage: 60, cuts: 12, out: 0.5, speed: 4.5 },
    // G4 and G5 take a guest as soon as they fight one of the squad they can see (within sight metres), from reach metres
    HOSTAGE_FIRST: { reach: 3.2, sight: 15 },
    FLANK_AFTER: 3,                 // seconds out of sight before the second man on a target goes round by the other level
    SUPPRESS: { near: 2, add: 25, decay: 40, at: 50, sway: 1.5 },
    // the power cut: sight lit / dark metres, cone degrees, detection and accuracy factors, real lights; a hostile's
    // muzzle flash in the dark marks him for the squad for reveal seconds
    POWER: { lit: 25, dark: 10, cone: 30, detect: 0.6, nvgAccuracy: 0.6, lights: 6, reveal: 1.5 },
    ROPE_HIT: 0.5,
    SURRENDER_TECH: 8,
    PLANT_HEAR: 0.5
  },

  // Hostile slots: [x, y, z], behaviour, difficulties, optional route ([x, z] pairs)
  slots: {
    S1: { pos: [7, 6, 0], kind: 'sentry', loop: { c: [0, 0], r: 7 }, diff: ['recruit', 'operator', 'tierOne'] },
    // (+16, 0, -16) would stand inside the north-east HVAC unit (x 13 to 17, z -16.25 to -13.75): just east of it instead
    S2: { pos: [17.8, 0, -16], kind: 'sentry', face: Math.PI, diff: ['recruit', 'operator', 'tierOne'] },
    S3: { pos: [-17, 0, 0], kind: 'sentry', route: [[-17, -6], [-17, 6]], diff: ['recruit', 'operator', 'tierOne'] },
    S4: { pos: [14, 0, 15], kind: 'sentry', face: -Math.PI / 2, diff: ['operator', 'tierOne'] },
    S5: { pos: [0, 3, 13], kind: 'sentry', face: 0, diff: ['tierOne'] },
    P1: { pos: [0, -4.2, 8], kind: 'patrol', route: [[-16, 8], [16, 8], [16, 19.5], [-16, 19.5]], loop: true, diff: ['recruit', 'operator', 'tierOne'] },
    P2: { pos: [14, -4.2, -13], kind: 'guard', face: 0, diff: ['recruit', 'operator', 'tierOne'] },
    G1: { pos: [0, -16.2, 9.5], kind: 'guard', face: Math.PI, diff: ['recruit', 'operator', 'tierOne'] },
    G2: { pos: [12, -12.6, 19], kind: 'patrol', route: [[6, 19], [16, 19]], diff: ['recruit', 'operator', 'tierOne'] },
    G3: { pos: [-12, -12.6, 19], kind: 'patrol', route: [[-16, 19], [-6, 19]], diff: ['recruit', 'operator', 'tierOne'] },
    G4: { pos: [-7, -16.8, 14], kind: 'guard', face: Math.PI / 2, hostage: 1, diff: ['recruit', 'operator', 'tierOne'] },
    G5: { pos: [7, -16.8, 14], kind: 'guard', face: -Math.PI / 2, hostage: 2, diff: ['recruit', 'operator', 'tierOne'] },
    G6: { pos: [-14, -16.2, -15], kind: 'guard', face: Math.PI, diff: ['recruit', 'operator', 'tierOne'] },
    HV1: { pos: [15, -16.8, -2], kind: 'heavy', face: Math.PI, diff: ['operator', 'tierOne'] },
    G8: { pos: [18.5, -12.6, 5], kind: 'patrol', route: [[18.5, -8], [18.5, 18]], diff: ['operator', 'tierOne'] },
    G9: { pos: [-18.5, -12.6, 5], kind: 'patrol', route: [[-18.5, -8], [-18.5, 18]], diff: ['tierOne'] },
    // (0, -14) is the pass counter itself: he waits in the aisle west of it, watching the guests
    G10: { pos: [-3.5, -16.8, -14.5], kind: 'kitchen', face: Math.PI / 2, delay: 20, diff: ['tierOne'] },
    E1: { pos: [0, -8.4, 11], kind: 'guard', face: 0, diff: ['recruit', 'operator', 'tierOne'] },
    E2: { pos: [-11, -8.4, 4], kind: 'patrol', route: [[-18, -10], [-18, 8], [-11, 8], [-11, -10]], loop: true, diff: ['recruit', 'operator', 'tierOne'] },
    E3: { pos: [-7, -8.4, -18], kind: 'guard', face: 0, diff: ['recruit', 'operator', 'tierOne'] },
    E4: { pos: [12.5, -8.4, 14], kind: 'guard', face: Math.PI / 2, diff: ['recruit', 'operator', 'tierOne'] },
    E5: { pos: [8.5, -8.4, -3], kind: 'guard', face: -Math.PI / 2, diff: ['operator', 'tierOne'] },
    E6: { pos: [14, -8.4, 2], kind: 'patrol', route: [[11, -10], [18, -10], [18, 8], [11, 8]], loop: true, diff: ['tierOne'] },
    V1: { pos: [0.8, -21.0, -10.8], kind: 'tech', face: 0, diff: ['recruit', 'operator', 'tierOne'] },
    V2: { pos: [-4, -21.0, -11.5], kind: 'guard', face: Math.PI, diff: ['recruit', 'operator', 'tierOne'] },
    V3: { pos: [4, -21.0, -11.5], kind: 'guard', face: Math.PI, diff: ['recruit', 'operator', 'tierOne'] },
    V4: { pos: [-16, -21.0, 0], kind: 'patrol', route: [[-16, -16], [-16, 16], [-12, 16], [-12, -16]], loop: true, diff: ['recruit', 'operator', 'tierOne'] },
    V5: { pos: [16, -21.0, 0], kind: 'patrol', route: [[16, -16], [16, 16], [12, 16], [12, -16]], loop: true, diff: ['recruit', 'operator', 'tierOne'] },
    V6: { pos: [0, -21.0, 13], kind: 'guard', face: Math.PI, diff: ['recruit', 'operator', 'tierOne'] },
    V7: { pos: [3, -21.0, -3], kind: 'guard', face: Math.PI / 2 + 0.6, diff: ['operator', 'tierOne'] },
    HV2: { pos: [0, -21.0, -9.3], kind: 'heavy', face: Math.PI, diff: ['tierOne'] },
    F1: { pos: [15, 0, -12], kind: 'guard', face: Math.PI, diff: ['recruit', 'operator', 'tierOne'] },
    F2: { pos: [-10, 0, 8], kind: 'guard', face: -Math.PI / 2, diff: ['recruit', 'operator', 'tierOne'] },
    F3: { pos: [0, 6, -8], kind: 'guard', face: 0, diff: ['recruit', 'operator', 'tierOne'] },
    F4: { pos: [0, 6, 10], kind: 'guard', face: -Math.PI / 2, diff: ['recruit', 'operator', 'tierOne'] }
  },

  // ---------------------------------------------------------------- level features
  plant: {
    CHILLERS: [[-14, -6, 10, 18], [6, 14, 10, 18]], PUMPS_Z: -12, VENTS: [[-12, -4.2, -6], [12, -4.2, -6]],
    SWITCHGEAR: { x: [10, 18], z: -16 }, BREAKER: [14, -4.2, -15.5], CUT_HOLD: 3.0,
    // each chiller block holds two units 8 x 3 x 3 m (cover) with a 2 m aisle between them
    CHILLER: { len: 8, w: 3, h: 3 },
    PUMPS_X: [-17, -13, -9, 9, 17], PUMP: [1.2, 1.0, 0.8],
    CABINET: { d: 0.6, h: 2.2, n: 8 },
    BREAKER_R: 1.2,                 // reach to the breaker handle
    STEAM: { r: 0.35, h: 3.4, n: 40, speed: 0.9 },
    GATES: ['stairA_f63', 'stairB_f63']    // the flights below the plant room are chained shut
  },
  lounge: {
    KITCHEN: { x: [-8, 8], z: [-20.5, -8.5], ceil: -12.8, doors: [[-8, -9.3], [8, -9.3]] },   // service doors (side walls: see interiors.js)
    BARS: { x: [8.5, 20.5], z: [-20.5, -10], y: -16.2 },
    STAGE: { x: [-5, 5], z: [8, 11], y: -16.2 },
    HOSTAGES: { centre: [0, -16.8, 14], rows: 8, cols: 12, dx: 0.9, dz: 0.7 },
    TABLES: 18, TABLE_D: 1.8,
    SOUTH_BALCONY: { y: -12.6, z: [17, 20.5] },
    WINGS: { y: -12.6, x: [16.5, 20.5], z: [-10, 20.5] },
    BALUSTRADE: 1.1,
    MEZZ_STAIRS: { x: 15.5, top: 12, bottom: 4 },
    BRIDGE: { x: [-16.5, -8], z: [-4, -2.5] },
    CHANDELIERS: [[0, -10.5, 14], [-10, -10.5, 14], [10, -10.5, 14], [-10, -10.5, 0], [10, -10.5, 0]],
    BREACH_X: [-4.5, -1.5, 1.5, 4.5], BREACH_Y: -10.7, LAND_Y: -12.6, LAND_Z: 19,
    GUEST_WALK: 8, GUEST_SPEED: 1.1,
    // the gala's hostages (systems/guests.js): a guest takes 100 damage before dying; one in ten is waiting staff;
    // each kneels a little off the grid (jitter m, yaw rad); the 12 nearest the camera within rigRange m are full rigs,
    // and so are the hurtRigs nearest of the wounded (frozen in their last pose beyond rigRange; past that number they
    // drop back to the crowd, and their wounds are put back on when they are near enough for a rig again);
    // leans (rad) of the upper body for cowering, flattened (GET DOWN) and hurt; a grenade's scramble runs at
    // scramble m/s. Once the lounge is secure: rise s to stand, the rows of a column leave rowGap s apart, the first
    // column start s after the secure call; everyone goes through the east service door (door: KITCHEN.doors index)
    // to a standing place in the kitchen (two areas clear of the counters, spot m apart). The crew chief comes down
    // from the balcony at chief.speed m/s to his post by that door and waves them through every chief.signal s.
    GUESTS: {
      hp: 100, staff: 0.1, jitter: 0.08, yaw: 0.2, rigs: 12, rigRange: 14, hurtRigs: 24,
      lean: { cower: -0.45, flat: -1.15, hurt: -0.6 },
      scramble: 3.2, rise: 1.0, rowGap: 0.7, start: 3, door: 1,
      kitchen: [[-4.0, 4.0, -19.9, -15.9], [-4.0, 4.0, -12.9, -9.4]], spot: 0.8,
      chief: { from: [-1.5, -12.6, 18.6], speed: 2.4, post: [9.8, -16.8, -7.6], face: [11, 2], signal: 4 }
    }
  },
  exec: {
    MEETING: { z: [-20.5, -15.5], x: [-15, -7, 7, 15], w: 6 },
    RECEPTION: { x: [-3, 3], z: 10 },
    OFFICE: { x: [12, 20.5], z: [12, 20.5], door: [12, -8.4, 14], desk: [17, -8.4, 17], cctvX: 12.2 },
    CARD_HOLD: 1.0,
    WIRES: { T1: { a: [-7.6, -10.3, -5.2], b: [-4.4, -10.3, -5.2], flight: [61, 62] }, T2: { a: [-8.1, -8.1, -4.6], b: [-8.1, -8.1, -1.4] } },
    WIRE_HOLD: 2.0, WIRE_GLINT: 3, WIRE_BLAST: 5, WIRE_DAMAGE: 150,
    GLASS_PANEL: 1.5, GLASS_H: 2.7, ROOM_DOOR: 1.0,
    // open-plan desks: west and east zones inside the patrol loops (E2, E6), 1.6 x 0.8 m, in pairs facing
    DESK_ZONES: [[-16.5, -12.5, -8, 6], [12.5, 16.5, -8, 6]], DESK: [1.6, 0.75, 0.8],
    OFFICE_WALL: { glass: [12, 13.4], door: [13.4, 14.6], solid: [14.6, 20.5] },
    CARD_R: 1.4,
    SHAFT_R: 3                      // all players within 3 m of the shaft doors (with the card) to pry them
  },
  vault: {
    RACK_X: [-18, -14, -10, 10, 14, 18], RACK_Z: [[-16, -4], [4, 16]],
    // the vault room's outer wall (z -10) is open in the middle to the hall; the round door is in the strongroom's south
    // wall inside it (z -13), so the drill crew's spots (z -10.8 to -11.5) are in front of the door
    ROOM: { x: [-6, 6], z: [-20.5, -10] }, STRONG_Z: -13, ENTRY: [-2.5, 2.5], DOOR: { pos: [0, -19.4, -13], d: 3.2 }, CORE: [0, -20.0, -16],
    CAGE: { w: 2.4, h: 2.4, panel: 2.0 }, RACK: { d: 1.0, h: 2.1 },
    OFFICE_DOOR: [-0.6, 0.6],
    FOG: { n: 90, h: 0.45, drift: 0.12 },
    OFFICE: { x: [-6, 6], z: [10, 16] }, BREACH: [-1, -21.0, -5],
    DRILL: 360, DRILL_ALARM: 180, JAM_ADD: 60, JAM_HOLD: 4, JAM_RANGE: 20, STOP_HOLD: 3.0, KEEPER_LEFT: 120,
    SYNC_EVERY: 5
  },
  finale: {
    ARRIVAL: [8, 0, -3], ROOK_PATH: [[8, 0, -3], [6, 0, 10], [0, 0, 15], [0, 6, 11], [0, 6, 3]],
    HOVER_T: 45, FAIL_ALT: 60, ROTOR_HP: 300,
    ROTOR_DMG: { mr12: 150, mk7: 34, p9: 28 },
    MARSH_LAND: [4, 6, 2], ROOK_CRAWL: [8.5, 6, 1],
    ARREST_HOLD: 1.5, ARREST_DIST: 1.5,
    FIRE_R: 4, FIRE_DPS: 20,
    DEBRIS: { n: 3, len: 2, speed: 40 },
    CRASH_SLOWMO: 0.3, CRASH_SLOWMO_T: 3.0,
    // the reveal comes this long after the vault ends (the banner has its moment); at the stair B checkpoint Rook is
    // already this far (m) along his path, Marsh half a metre ahead of him and to his left
    REVEAL_AFTER: 2.5, ROOK_LEAD: 7, MARSH_AHEAD: 0.5, MARSH_SIDE: 0.35,
    // Rook drags her at 1.1 m/s (rookDrag), faster once his cover is down; his pistol at anyone within range, a shot
    // every so often (s)
    ROOK_SPEED: 1.1, ROOK_HURRY: 1.7, ROOK_RANGE: 30, ROOK_FIRE: [1.0, 2.2],
    // F1 to F4 in the open under the storm see this far (m); at the door Marsh is pushed up first, he follows after (s)
    SIGHT: 40, BOARD_GAP: 0.8,
    // boarding: the Corsair settles to this height (its skids just off the deck) and he climbs in at its door (Corsair
    // frame x, z); the gunner turns the helicopter towards the squad, within this many degrees of north
    BOARD_Y: 6.4, DOOR_STEP: [1.75, -0.55], HOVER_YAW: 50,
    // the Corsair's arrival: begun with the reveal, it reaches the hover this long after the reveal's 15 s; at a
    // restart from stair B it is already this far along its spline (0..1) and takes this long over the rest
    ARRIVE_AFTER: 3, ARRIVE_FROM: 0.8, ARRIVE_RESTART: 5,
    // s after the squad comes out of the stair B door before F1 to F4 open fire (they are watching Rook's back)
    FIRST_HOLD: 1.5,
    // the round-stopping hull (Corsair frame boxes: x, y, z ranges); the right door is open where the gunner sits
    HULL: [[[-1.0, 0.2], [0.25, 2.05], [-5.2, 1.2]], [[0.2, 1.0], [0.25, 2.05], [-5.2, -1.9]], [[0.2, 1.0], [0.25, 2.05], [-0.1, 1.2]],
      [[-0.45, 0.45], [0.7, 1.7], [1.2, 6.2]]],
    // the crash: Marsh tumbles out of the door this long into the spin and lands in this many seconds; Rook drags himself
    // out of the wreck this long after the impact and crawls towards the pad's centre; the fireball's blast; the fire
    MARSH_OUT: 0.6, MARSH_FLIGHT: 1.4, CRAWL_AFTER: 3.0, CRAWL_TO: [0, 6, 1], FIREBALL: { radius: 6, damage: 120 },
    // the data core's case (the drill finished first), thrown clear of the wreck on to the deck (TF, outside the fire):
    // hold F this long within this distance of it; once Rook is dealt with the squad has this long after the impact
    // to find it before the extraction
    CORE_HOLD: 3.0, CORE_R: 2.0, CORE_AT: [6.6, 6.1, -3.6], CORE_GRACE: 15,
    // from Rook dealt with to the extraction (s)
    END_AFTER: 2.5,
    // the crash's wide shot (TF): where the camera stands and what it looks at, while time runs at 0.3x
    CRASH_CAM: { pos: [-14, 9.5, 14], look: [6, 7, -1], fov: 50 }
  },

  checkpoints: {
    roof: { id: 'roof', name: 'ROOF', pos: [0, 6, 4], yaw: Math.PI },
    balcony: { id: 'balcony', name: 'SKY LOUNGE', pos: [0, -12.6, 19], yaw: 0 },
    vault: { id: 'vault', name: 'FLOOR 59', pos: [-1, -21.0, -4], yaw: Math.PI },
    stairB: { id: 'stairB', name: 'STAIR B', pos: [9.5, 0, -3], yaw: Math.PI * 0.95 }    // facing south down Rook's way, the pad on the right
  },

  // ---------------------------------------------------------------- Hawk and the Overwatch role
  // ---------------------------------------------------------------- Port Calder Air Station (the lobby)
  // Station frame: origin on Wraith 1's pad, rotated so both helicopters face -Z (towards the city), +X to their right.
  lobby: {
    APRON: { x: [-45, 70], z: [-55, 36] },
    PADS: { wraith1: [0, 0, 0], wraith2: [24, 0, 0] },
    HANGAR: { x: [-26, 26], z: [38, 70], h: 14, door: [-18, 18] },
    LOCKERS: [[-23, 50], [-23, 54], [-23, 58], [23, 50], [23, 54], [23, 58]],
    TABLE: [0, 0, 52],
    SPAWN: [0, 0, 47],
    BOARD_R: 1.6,                 // how close to an open cabin door to board
    DOOR_OFF: 1.65,               // the doors' distance from the fuselage centre line (helicopter frame)
    CAM_DIST: 3.5, CAM_UP: 1.55,
    WALK: 1.6, RUN: 4.2, ACCEL: 10, RADIUS: 0.35,
    ROTOR_IDLE: [1.2, 1.0], ROTOR_LOBBY: [2.4, 2.2]
  },

  // ---------------------------------------------------------------- cutscenes
  cine: {
    COLD_OPEN: 75, BRIEFING: 110, REVEAL: 15, EXTRACTION: 60,
    SKIP_HOLD: 1.0, BLEND_OUT: 0.8, SLOWMO: 0.25,
    CABIN_RED: 3.2,               // the Wraiths' red combat light (candela) once the doors are shut
    TITLE_TIME: 'PORT CALDER — 23:10',
    NEWS_BANNER: 'BREAKING — HOSTAGES AT HALCYON TOWER',
    GALA_GUESTS: 34, GALA_STAFF: 6, GALA_MERCS: 6
  },

  // ---------------------------------------------------------------- music
  music: {
    GALA_BPM: 92, GALA_PROG: ['C', 'Am', 'F', 'G'],
    THEME_BPM: 128, THEME_PROG: ['Em', 'C', 'G', 'D'],
    ENDING_PROG: ['E', 'B', 'C#m', 'A']
  },

  hawk: { DELAY: 2.0, COOLDOWN: 25, CIVILIAN_CLEAR: 1 },

  // ---------------------------------------------------------------- the power cut and the CCTV
  power: {
    EMERGENCY: 0.1,                 // floors 59 to 63 drop to 10% red emergency lighting
    RED_SKY: '#ff2a1a', RED_GROUND: '#2a0404',
    FLICKER: 0.35,                  // the lights stutter for 0.35 s, then die
    FADE: 1.2,                      // the emergency lamps come up over 1.2 s
    PA_DELAY: 2.5                   // Rook on the PA after the cut
  },
  cctv: {
    RES: [160, 120], FPS: 5,        // each virtual camera renders at 5 fps, low resolution
    RANGE: 18,                      // only while someone is this close to a screen bank on its floor
    LOW_FPS: 2,                     // Low quality
    // the four security cameras on floor 59 (domes under the ceiling): where they hang and what they watch
    CAMS: [
      { id: 'VAULT', level: 'f59', pos: [5.5, -17.7, -10.6], look: [0, -19.8, -12.8], fov: 74 },
      { id: 'HALL W', level: 'f59', pos: [-8.6, -17.7, -16.6], look: [-14, -20.4, -2], fov: 70 },
      { id: 'HALL E', level: 'f59', pos: [8.6, -17.7, 16.6], look: [14, -20.4, 2], fov: 70 },
      { id: 'LIFT LOBBY', level: 'f59', pos: [3.6, -17.7, -2.3], look: [-1, -20.2, -5.5], fov: 78 }
    ]
  },

  // ---------------------------------------------------------------- timing
  events: {
    ROOK_PA_GAP: 30,
    GUEST_GROUP: 8, GUEST_GROUP_GAP: 6
  },

  // ---------------------------------------------------------------- difficulty: hostile counts per area
  counts: {
    recruit: { sentries: 3, plant: 2, lounge: 6, exec: 4, vault: 6, finale: 4 },
    operator: { sentries: 4, plant: 2, lounge: 8, exec: 5, vault: 7, finale: 4 },
    tierOne: { sentries: 5, plant: 2, lounge: 10, exec: 6, vault: 8, finale: 4 }
  },

  // ---------------------------------------------------------------- scoring
  scoring: {
    sentry: 200, sentryHead: 50, cleanRope: 150, windowBreach: 500, hostage: 20, power: 300, wire: 200, card: 200,
    drillStopped: 1500, coreSecured: 500, coreRecovered: 250, rookArrest: 2000, rookKill: 500, marsh: 1000, hull: 300,
    neutralised: 200, zipTie: 500, civilian: -500, headshot: 50, knife: 100,
    TIME_FULL: 1200, TIME_SPAN: 1200, TIME_MAX: 3000,
    RATINGS: [['S', 14000], ['A', 11000], ['B', 8000], ['C', 5000], ['D', 0]]
  },

  // ---------------------------------------------------------------- roles
  roles: {
    breacher: { chargeHold: 1.2, spareCharges: 2 },
    tech: { jam: true },
    overwatch: { name: 'Overwatch', icon: '⌖', primary: 'mr12', sidearm: 'p9', flashbangs: 0, medkits: 1,
      desc: 'MR-12 marksman rifle from Wraith 2. Online only, one per squad. Joins the squad at the executive floor.' }
  },

  // ---------------------------------------------------------------- fail conditions (the MISSION FAILED panel)
  fail: {
    squad: { text: 'The whole squad is down.' },
    civilians: { text: 'Too many civilians were hit.' },
    marsh: { text: 'Elena Marsh was killed.' },
    wraith: { text: 'Wraith 1 took too much fire and had to abort.' },
    escape: { text: 'Rook\'s helicopter climbed away with the data.' }
  },

  // ---------------------------------------------------------------- phases and online
  PHASES: ['COLD_OPEN', 'LOBBY', 'BRIEFING', 'OVERWATCH', 'FASTROPE', 'ROOF', 'PLANT', 'RAPPEL', 'SKYLOUNGE', 'EXEC',
    'SHAFT', 'VAULT', 'ROOK_REVEAL', 'FINALE', 'CRASH', 'EXTRACTION', 'DEBRIEF'],
  NET_PHASE: { FASTROPE: 'INSERTION', ROOF: 'INSERTION', PLANT: 'INSERTION', RAPPEL: 'INSERTION' },
  SUB: { seated: 9, sniping: 10, fastrope: 11, rappel: 12, shaft: 13 },

  DEG: D2R
};

/** The ten objectives in HUD order (the PLANT one is optional). */
export const OBJECTIVES = [
  { id: 'sentries', text: 'Neutralise the rooftop sentries from the helicopter' },
  { id: 'fastrope', text: 'Fast-rope onto the helipad' },
  { id: 'roof', text: 'Secure the roof' },
  { id: 'rappel', text: 'Rappel to floor 61 and breach the Sky Lounge windows' },
  { id: 'hostages', text: 'Rescue the gala hostages' },
  { id: 'power', text: 'Optional: cut the tower\'s power in the floor 63 plant room', optional: true },
  { id: 'card', text: 'Take Rook\'s access card from his office on floor 62' },
  { id: 'shaft', text: 'Descend the express lift shaft to floor 59' },
  { id: 'vault', text: 'Stop the vault breach and secure the data core' },
  { id: 'rook', text: 'Stop Rook\'s escape on the roof' }
];

/** Mission 2's medals. */
export const HW_MEDALS = {
  eagleEye: { name: 'Eagle Eye', desc: 'Every sentry killed with a headshot' },
  featherRope: { name: 'Feather Rope', desc: 'Every fast-rope graded Clean' },
  glassAct: { name: 'Glass Act', desc: 'Window breach with no civilian hit in the Sky Lounge' },
  lightsOut: { name: 'Lights Out', desc: 'Power cut before the window breach' },
  ghostFloor: { name: 'Ghost Floor', desc: 'Executive floor cleared without an Alarm' },
  vaultKeeper: { name: 'Vault Keeper', desc: 'Drill stopped with more than 2:00 left' },
  cuffed: { name: 'Cuffed', desc: 'Rook arrested' },
  tailGunner: { name: 'Tail Gunner', desc: 'The tail rotor destroyed by a squad member, not Hawk' }
};

/** Materials (additions to Mission 1's table). */
export const HW_MATERIALS = {
  wraith: { colour: '#2F3438', roughness: 0.75, metalness: 0.15 },
  corsair: { colour: '#0B0C0E', roughness: 0.25, metalness: 0.1, clearcoat: 0.8, pinstripe: '#C9A44A' },
  glass: { colour: '#9FB7C9', roughness: 0.05, metalness: 0 },
  mullion: { colour: '#9AA1A8', roughness: 0.35, metalness: 0.9 },
  spandrel: { colour: '#23272B', roughness: 0.6, metalness: 0.3 },
  crown: '#19D3C5', sign: '#FFFFFF',
  pad: { colour: '#2A2D31', roughness: 0.9, metalness: 0.2, yellow: '#F2C230', edge: '#3BFF7A' },
  membrane: { colour: '#3A3D40', roughness: 0.8, metalness: 0 },
  marble: { colour: '#E9E6E0', roughness: 0.2, metalness: 0 },
  gold: { colour: '#C9A44A', roughness: 0.3, metalness: 1.0 },
  crystal: { colour: '#FFFFFF', roughness: 0.02, bulb: '#FFD9A0' },
  cloth: { colour: '#F4F1EA', roughness: 0.9 },
  jacket: { colour: '#121318', roughness: 0.7 }, shirt: { colour: '#F2F2F2', roughness: 0.8 },
  pipe: { colour: '#4F6B4F', roughness: 0.6, metalness: 0.3 }, machine: { colour: '#7D8288', roughness: 0.5, metalness: 0.6 },
  rack: { colour: '#121417', roughness: 0.5, metalness: 0.4, red: '#FF2A2A', green: '#2AFF6A' },
  vaultDoor: { colour: '#8F969E', roughness: 0.35, metalness: 1.0 },
  core: { colour: '#7FE9FF', roughness: 0.05, emissive: '#3FD8FF', emissiveIntensity: 1.5 },
  merc: { colour: '#2B2D30', roughness: 0.85 }, armband: '#E2621B',
  coat: { colour: '#3A3C40', roughness: 0.75, wet: 0.4 },
  gowns: ['#0F5E4A', '#6B1E2E', '#B8913E', '#1C2240', '#A9ADB3', '#111114'],
  jackets: ['#121318', '#141A2E']
};
