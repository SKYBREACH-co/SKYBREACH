// Every tunable constant in SKYBREACH lives here. Units: metres, seconds, kilograms, radians
// (degrees only where the name ends in Deg). +Y up, -Z forward (the airliner's nose).

const D2R = Math.PI / 180;

export const CONFIG = {
  VERSION: '1.0.0',
  DT: 1 / 60,
  MAX_STEPS: 4,          // a slow frame catches up at most this many steps (more would only make the next frame slower)
  DEG: D2R,

  physics: {
    RHO: 0.909,               // air density at 3,000 m
    AIR_SPEED: 85,            // airliner true airspeed, m/s (165 kt)
    GRAVITY: 9.81,
    MASS: 115,                // operator with gear
    CDA_ARCH: 0.70,
    CDA_TRACK: 0.40,
    CDA_HEADDOWN: 0.25,
    CDA_TUCK: 0.18,
    TRACK_MAX: 10,            // sideways tracking speed cap
    TRACK_LIFT: 0.55,         // sideways force as a fraction of drag while fully tracking
    BODY_RATE: 3.0,           // body pose blend rate (1/s)
    EXIT_VEL: [0, 0.5, 3],    // run-off velocity in AF
    NAN_GUARD: true
  },

  airliner: {
    LENGTH: 64,
    RADIUS: 2.95,
    INNER_RADIUS: 2.80,
    FLOOR_Y: -0.70,
    PITCH_DEG: 3.5,
    PITCH_WOBBLE_DEG: 0.5,
    PITCH_WOBBLE_FREQ: 0.3,
    ROLL_A_DEG: 1.5, ROLL_A_FREQ: 0.21,
    ROLL_B_DEG: 0.8, ROLL_B_FREQ: 0.53,
    ALTITUDE_FT: 10000,
    SPEED_KT: 165,
    STROBE_PERIOD: 1.2,
    BEACON_HZ: 1,
    FAN_RPM: 3200,
    ROOF_ANCHOR_Z: [-20, 22],
    ROOF_ANCHOR_ANGLE_DEG: 60,
    CLAW_POINTS: [[0, 2.95, -10], [0, 2.95, 2], [0, 2.95, 18], [0, 3.2, 22.5]],
    RADOME: [0, 3.2, -4],
    HATCH_Z: 14,
    HATCH_SIZE: 0.8,
    // Cockpit windows: [theta from the top (deg, towards -X), theta end, z start, z end], mirrored to the right side.
    // Placed so a seated pilot (eye 1.17 m above the -0.70 floor) looks out through the windscreen.
    COCKPIT_WINDOWS: [[8, 50, -31.85, -31.05], [52, 78, -30.95, -30.25], [55, 80, -30.1, -29.35]],
    WINDOW_PEEKS: [
      { z: 2, side: -1, reveal: [-3, 7] }, { z: 2, side: 1, reveal: [-3, 7] },
      { z: 8, side: -1, reveal: [4, 16] }, { z: 8, side: 1, reveal: [4, 16] }
    ],
    ENGINES: [[-10, -2.6, -3.7], [10, -2.6, -3.7]],
    INTAKE_Z: -7.2, EXHAUST_Z: -0.2,
    NAV: { left: [-31, 1.8, 12.5], right: [31, 1.8, 12.5], tail: [0, 2.3, 32] },
    BEACONS: [[0, 2.95, -2], [0, -2.95, -2]]
  },

  transport: {
    POS: [-25, 170, -230],    // station in the Airliner Frame (tuned for the intercept)
    BOB: 0.5,
    BOB_FREQ: 0.18,
    RAMP_TIME: 6,
    DOOR_TIME: 4,
    DOOR_LEAD: 1,
    RAMP_CLOSED_DEG: 70,
    DOOR_OPEN_DEG: 80,
    BAY: { x: 2.75, zMin: -10, zMax: 10, h: 4.0 },
    JUMP_LIGHTS: [[-2.4, 2.6, 9.6], [2.4, 2.6, 9.6]],
    READY_MARKER: [0, 0, 9.2],
    TABLE: [0, 0, -2],
    LOCKERS: [[-2.3, -8.6], [2.3, -8.6]],
    PUSH_TIME: 20,
    DRIFT_SPEED: 2.5,         // m/s the transport pulls ahead after the green light (late jumpers meet the airliner lower)
    EXIT_Z: 16.0              // the ramp's end in transport-local Z
  },

  cine: {
    SKIP_HOLD: 1.0,           // seconds holding SKIP to skip (solo)
    SHORT_LEAD: 3,            // pre-roll seconds of the 25 s short briefing (from the ramp opening)
    SKIP_LEAD: 0.6,           // pre-roll after a skip
    BLEND_OUT: 0.6,           // camera blend from the last shot into gameplay
    GRAIN: 0.035,             // lens grain during cutscenes
    BAY_LIGHT: 1.5            // red interior light level in the bay shots (the lobby is 1)
  },

  freefall: {
    OUT_BELOW: 300,           // metres below the airliner with no heads -> reserve chute
    CAM_DIST: 6,
    FOV_MIN: 75, FOV_MAX: 90,
    FOV_SPEED_MIN: 20, FOV_SPEED_MAX: 85,
    AIM_PREVIEW_T: 0.8,
    AIM_ASSIST_DEG: 14,       // the arc bends onto an anchor this close to the aim (degrees; each difficulty sets its own)
    FORMATION_DIST: 10,
    FORMATION_TIME: 3
  },

  grapple: {
    LAUNCH: 120,
    RANGE: 80,
    HOOK_LIFE: 3.0,           // seconds a hook flies before it reels back
    CLAW_R: 1.5,              // the antennas and the fin root catch a hook passing this close (metres)
    SNAP_R: 7,                // a hook striking the hull this close to a grip point slides to it and holds
    NEAR_ROOF: 3.5,           // a hook skimming this close over the crown is pulled down onto it
    SEEK_CONE_DEG: 30,        // the hook's seeker looks for an anchor this far either side of its flight
    LINE_MAX: 100,
    HEADS: 3,
    HOOK_DRAG: 0.0015,       // light drag on the hook (per metre), so the arc bends gently
    MISS_REEL: 1.5,
    K: 2000,
    C: 500,
    BRAKE_T: 2300,
    PAYOUT_MAX: 80,
    SNATCH_END_RATE: 1.0,
    WINCH: 2.0,               // m/s reel-in (each difficulty sets its own)
    WINCH_STALL: 3500,
    PAYOUT_SPEED: 3,
    SLIP_T: 4000,
    SLIP_TIME: 1.0,
    CDA_SPREAD: 0.70,
    CDA_STREAM: 0.25,
    LIFT_SPREAD: 1.2,
    LIFT_STREAM: 0.4,
    ASSIST_HEIGHT: 8,
    ASSIST_FIN_OFFSET: 2.5,   // sideways offset the assist holds when the anchor is ahead of the fin, so the line clears it
    ASSIST_ACCEL_UP: 22, ASSIST_ACCEL_DOWN: 8, ASSIST_ACCEL_X: 10, ASSIST_CARRY: 4,
    ARRIVE_DIST: 2.5,
    SNATCH_SLOWMO: 0.5,
    SNATCH_SLOWMO_TIME: 1.0,
    LINE_SEGMENTS: 24,
    CHAFE_TIME: 3,
    ROUGH_DAMAGE: 10,
    ROUGH_STUN: 1.5,
    LOCK_SPEED_MAX: 400
  },

  hazards: {
    INTAKE_LEN: 8, INTAKE_R: 4, INTAKE_FATAL_R: 2, INTAKE_PULL: 1400,
    BLAST_LEN: 40, BLAST_R: 3, BLAST_PUSH: 2600, BLAST_TUMBLE: 2,
    VORTEX_R: 4, VORTEX_LEN: 90, VORTEX_ROLL_DEG: 200,
    TAIL_DAMAGE: 15
  },

  roof: {
    PRONE_FORCE: 400,
    STAND_FORCE: 2300,
    CRAWL: 0.6,
    SHIFT_SPEED: 0.35,
    GUST_SPEED: 110,
    GUST_SPEED_STORM: 125,
    GUST_EVERY: [8, 15],
    GUST_EVERY_STORM: [5, 10],
    GUST_WARN: 1.0, GUST_RAMP: 0.4, GUST_HOLD: 1.2,
    GUST_SLIDE: [2, 4],
    MAX_ANGLE_DEG: 62,
    PEEK_SLIDE_DEG: 52,
    PEEK_TIME: 1.5,
    TAG_TIME: 30,
    HATCH_RADIUS: 2.5,
    CLIP_DIST: 1.6,
    OVERRIDE_STEPS: 6,
    OVERRIDE_STEPS_TECH: 3,
    ROPE_TIME: 1.4,
    CAM_BLEND: 0.6
  },

  cabin: {
    FLOOR_Y: -0.70,
    CEIL_Y: 1.65,
    CELL: 0.25,
    GRID_X0: -2.75, GRID_COLS: 22,
    GRID_Z0: -32, GRID_ROWS: 196,
    CREW_REST_FLOOR: 1.75,
    CREW_REST_CEIL: 2.75,
    WINDOW_Y: 0.35,
    WINDOW_PITCH: 0.53,
    WINDOW_W: 0.25, WINDOW_H: 0.35,
    SEAT_BACK_H: 1.1,
    PASSENGER_FILL: 0.77,
    STAIR_TIME: 1.1,
    COLLIDE_RADIUS: 0.22,     // body radius against the cabin grid (the 0.48 m aisles must stay walkable)
    CREW_REST_EYE: 0.78,      // hunched eye height under the 1.0 m crew-rest ceiling
    STAIR_DOOR_Z: 13.4,       // crew-rest stair door, facing forward; 0.7 m aft of the listed 12.7 to leave a cross aisle
    VIS_DIST: 18,             // zones within this distance of the camera are drawn (bulkheads act as portals)
    LIGHT_SPACING: 2.6,
    LIGHT_DECAY: 1.3,           // softer than physical (2) so lights near trim don't burn out       // the 6 zone PointLights sit on this lattice around the camera
    LED_LERP: 0.4,            // seconds for the LED strips to change colour
    MODES: {
      // led: the cove strips' own colour; light/intensity: the six fill PointLights; sky/ground/ambient: the hemisphere;
      // fields: the light fields' colours and strengths (see models/cabinlight.js)
      silent: { led: '#5B4BD6', light: '#B4BCE6', intensity: 0.7, ambient: 0.3, sky: '#2A2E48', ground: '#0D0C12', path: 0.7, spot: 1.2,
        fields: { cove: ['#6A55F0', 2.4], centre: ['#6A55F0', 1.8], main: ['#000000', 0], galley: ['#FFE6C8', 0.7], read: ['#FFD6A0', 5], path: ['#FF9A3C', 1.4], moon: ['#9DB6EC', 1.1], crew: ['#FFC08A', 2.4], emerg: ['#000000', 0] } },
      alarm: { led: '#FFFFFF', light: '#F2F5FF', intensity: 2.0, ambient: 0.4, sky: '#C8D0E0', ground: '#2A2D33', path: 0.5, spot: 2.4,
        fields: { cove: ['#EEF2FF', 1.4], centre: ['#EEF2FF', 1.1], main: ['#F6F8FF', 2.2], galley: ['#FFFFFF', 1.5], read: ['#FFD6A0', 0], path: ['#FF9A3C', 0.6], moon: ['#9DB6EC', 0.5], crew: ['#FFF0DA', 3.5], emerg: ['#000000', 0] } },
      dive: { led: '#FF2A2A', light: '#FF3A20', intensity: 2.0, ambient: 0.16, sky: '#5A1712', ground: '#140404', path: 3, spot: 1.8,
        fields: { cove: ['#FF2A20', 0.8], centre: ['#FF2A20', 0.5], main: ['#000000', 0], galley: ['#FF5040', 0.3], read: ['#FFD6A0', 0], path: ['#FF6A2A', 2.8], moon: ['#9DB6EC', 0.7], crew: ['#FF4A2A', 1.2], emerg: ['#FF1A10', 4] } },
      dark: { led: '#2A2440', light: '#5A5E80', intensity: 0.3, ambient: 0.1, sky: '#16182A', ground: '#050508', path: 0.5, spot: 0,
        fields: { cove: ['#3A3270', 0.6], centre: ['#3A3270', 0.4], main: ['#000000', 0], galley: ['#FFE6C8', 0.2], read: ['#FFD6A0', 4], path: ['#FF9A3C', 1.0], moon: ['#9DB6EC', 1.3], crew: ['#FFB27A', 1.0], emerg: ['#000000', 0] } }
    },
    CREW_REST_LIGHT: { colour: '#FFD2AE', intensity: 0.4 }
  },

  player: {
    RADIUS: 0.3,
    HEIGHT: 1.8,
    CROUCH_HEIGHT: 1.2,
    EYE: 1.65,
    CROUCH_EYE: 1.08,
    WALK: 1.4,
    RUN: 3.5,
    CROUCH_WALK: 0.9,
    ACCEL: 14,
    LEAN_DEG: 14,
    LEAN_OFFSET: 0.32,
    HEALTH: 100,
    DOWN_TIME: 45,
    DOWN_TIME_REPEAT: 20,
    REPEAT_WINDOW: 60,
    REVIVE_TIME: 4,
    REVIVE_TIME_MEDIC: 2,
    REVIVE_HP: 30,
    MEDKIT_HEAL: 50,
    MEDKIT_TIME: 3,
    LOW_HEALTH: 40,
    INTERACT_DIST: 1.4
  },

  camera: {
    TURN_START: 60,           // deg/s
    TURN_MAX: 220,
    TURN_RAMP: 0.35,
    PITCH_MAX_RATE: 120,
    TAP_TIME: 0.12,
    TAP_DEG: 1.5,
    STOP_TIME: 0.06,
    ADS_MULT: 0.4,
    FP_PITCH: [-80, 80],
    TP_PITCH: [-35, 60],
    AUTO_CENTRE_DELAY: 1.5,
    AUTO_CENTRE_RATE: 90,
    FP_FOV: 75,
    VM_FOV: 60,
    LOBBY_DIST: 3.5, LOBBY_UP: 1.6,
    RAMP_DIST: 4,
    TOW_DIST: 7,
    ROOF_DIST: 2.5, ROOF_UP: 1.0,
    MENU_ORBIT_RATE: 0.05, MENU_ORBIT_R: 60,
    AIM_ASSIST: {
      high: { friction: 0.5, magnet: 25, snap: true },
      low: { friction: 0.7, magnet: 12, snap: false },
      off: { friction: 1, magnet: 0, snap: false }
    },
    FRICTION_DEG: 6, MAGNET_DEG: 4, SNAP_DEG: 8, SNAP_TIME: 0.15
  },

  weapons: {
    mk7: { name: 'MK7', mag: 30, rpm: 750, auto: true, damage: 34, head: 3, reload: 2.2, reloadEmpty: 2.9,
      hip: 3.0, ads: 0.35, crouch: 0.7, walk: 1.0, run: 3.5, bloom: 0.4, bloomMax: 6, bloomDecay: 6,
      recoilPitch: 0.9, recoilYaw: 0.35, adsTime: 0.20, suppressed: true, spare: 2 },
    p9: { name: 'P9', mag: 15, rpm: 400, auto: false, damage: 28, head: 3, reload: 1.6, reloadEmpty: 2.0,
      hip: 2.2, ads: 0.6, crouch: 0.7, walk: 0.8, run: 3.0, bloom: 0.9, bloomMax: 6, bloomDecay: 6,
      recoilPitch: 1.6, recoilYaw: 0.5, adsTime: 0.15, suppressed: true, spare: 2 },
    smg: { name: 'SMG', mag: 30, rpm: 800, damage: 14, head: 2, reload: 2.5 },
    pistol: { name: 'Pistol', mag: 12, rpm: 300, damage: 16, head: 2, reload: 1.8 },
    RECOIL_K: 60, RECOIL_DAMP: 12,
    RANGE: 40,
    MAG_CHECK_HOLD: 0.6,
    PART_MULT: { head: 3, neck: 2, chest: 1, belly: 0.9, arm: 0.75, leg: 0.8 },
    ARMOUR: 0.5,
    FLASH_FUSE: 1.5, FLASH_BLIND: 4, FLASH_RANGE: 9, FLASH_MORALE: 50, FLASH_DEAFEN: 3,
    KNIFE_TIME: 0.45, KNIFE_BACK: 100, KNIFE_FRONT: 55, KNIFE_RANGE: 1.3,
    TAKEDOWN_DIST: 1.2, TAKEDOWN_TIME: 2.4, CHOKE_TIME: 2.0, CHOKE_HOLD: 0.5, ZIPTIE_TIME: 1.8,
    HULL_HIT: 2, WINDOW_HIT: 5,
    MAX_BULLET_HOLES: 200
  },

  ai: {
    TICK_NEAR: 0.1, TICK_FAR: 0.2, NEAR_DIST: 20,
    MAX_LOS_PER_TICK: 40,
    FOV_DEG: 100,
    RANGE_LIT: 25, RANGE_DIM: 12,
    DETECT_TIME: 1.2,
    DETECT_DECAY: 0.3,
    SUSPICIOUS_AT: 0.5,
    HEAR: { loud: 40, suppressed: 8, run: 5, walk: 2.5, crouch: 1.5, flash: 30, shout: 10 },
    HEAR_PATH_MULT: 1.3,
    HEALTH: 80,
    VOSS_HEALTH: 150, VOSS_ARMOUR: 0.4,
    PATROL_SPEED: 1.0, ROAMER_SPEED: 0.9, ALERT_SPEED: 2.4,
    PAUSE: 3,
    BURST_SMG: [3, 5], PAUSE_SMG: [0.6, 1.2],
    BURST_PISTOL: [1, 2], PAUSE_PISTOL: [0.5, 0.9],
    MISS_RADIUS: 0.6,
    PART_ROLL: { torso: 0.6, arms: 0.15, legs: 0.15, head: 0.10 },
    HEAD_ROLL_TIER_ONE: 0.15,
    MORALE: { flash: -50, seesTwo: -20, seesTwoCooldown: 5, allyKilled: -25, allyKilledDist: 10,
      dropIt: -30, dropItDist: 8, dropItCooldown: 3, regen: 2, surrender: 20 },
    FAKE_SURRENDER: 0.15, FAKE_WINDOW: 3,
    HOSTAGE_HEALTH: 0.5, HOSTAGE_PLAYER_DIST: 6, HOSTAGE_PAX_DIST: 1.5, HOSTAGE_HEAD_EXPOSED: 0.7,
    CHECKIN_EVERY: 60, CHECKIN_STAGGER: 7, CHECKIN_ANSWER: 20, SPOOF_CHANCE: 0.7,
    WOUNDED_TIME: 6,
    AMBUSH_DIST: 2,
    STAGGER_TIME: 0.3,
    COVER_SEARCH: 7
  },

  passengers: {
    COWER_DIST: 8,
    GETDOWN_DIST: 10,
    DUCK_TIME: 2.5,
    COWER_TIME: 5,
    RIG_SWAP: 12
  },

  gore: {
    DECALS_FULL: 300, DECALS_REDUCED: 100,
    PARTICLES: 1400,
    WOUNDS_PER_CHAR: 8,
    GIBS: 30, GIB_FREEZE: 10,
    RAGDOLLS: 6, RAGDOLL_FREEZE: 3,
    CORPSE_FREEZE_AFTER: 20,
    POOL_RADIUS: 0.9, POOL_TIME: 8,
    HEAD_GIB_RANGE: 6,
    LIMB_SEVER: 70,
    EXIT_RANGE: 15,
    LENS_RANGE: 2,
    SPECK_DRY: 60
  },

  mission: {
    ALARM_TIMER: 360,
    HULL: 100,
    LANCE_TIME: 8,
    SYNC_SLOWMO: 0.3, SYNC_TIME: 3.0,
    COCKPIT_SLOWMO: 0.25, COCKPIT_SYNC_TIME: 4.0,
    BREACH_STACK: 2.5,
    RECOVERY_TIME: 25,
    RECOVERY_PITCH: 5, RECOVERY_ROLL: 10, RECOVERY_HOLD: 2,
    TURBULENCE_EVERY: [40, 90], TURBULENCE_EVERY_STORM: [20, 45],
    TURBULENCE_LEN: [1.5, 3], TURBULENCE_INT: [0.3, 1.0], TURBULENCE_STAGGER: 0.6,
    LIGHTNING_EVERY: [5, 15],
    RUSH_COUNT: { recruit: 2, operator: 3, tierOne: 4 },
    RUSH_Z: [-11, -8],          // the rush comes up the aisles from fwd economy, out of sight of the cockpit door
    TAG_TIME: 30,               // marks, intel and drone tags
    CHECKPOINT_ALARM_MIN: 90,   // a checkpoint restart during the Alarm gets at least this long on the clock
    RESTART_CLEAR: 7,           // a patrol that would start this close to a restart point starts from the far end of its beat
    FAIL_PANEL: 4.5,            // seconds the MISSION FAILED panel shows before a solo restart
    SPOOF_HOLD: 2.0, RADIO_PICKUP_HOLD: 0.8, RADIO_DIST: 1.5,
    LANCE_DIST: 1.3, ATTENDANT_DIST: 1.5, SEAT_DIST: 1.3,
    VOSS_SHOVE_DELAY: 0.6,
    // the dive: the shove, the runaway trim and the spiral the pilot fights (degrees and degrees per second)
    DIVE: { SHOVE: -16, SHOVE_TIME: 1.6, TRIM: -4.5, TRIM_FADE: [5, 20], PULL: 13, ROLL_RATE: 22, BANK_KICK: 10, BANK_DRIFT: 2.5, SPIRAL: 0.12,
      PITCH_LIMIT: [-38, 25], ROLL_LIMIT: 60, PITCH_LAG: 2.5, ROLL_LAG: 3, SPEED_GAIN: 25, SPEED_MAX: 340, RECOVER_EASE: 4 },
    FINALE: { DAWN_FROM: 0, DAWN_TIME: 16, LENGTH: 21 }
  },

  // the Tech's thermal drone: one 40 s battery per mission (every solo operator carries one)
  drone: {
    BATTERY: 40,
    HEIGHT: 1.8,                // flies this far above the cabin floor, under the ceiling
    CLIMB: 1.4,                 // m/s
    SPEED: 1.7,                 // m/s along the aisle
    RANGE: 9,                   // thermal camera reach (through curtains and seat backs)
    SCAN: 0.5,                  // seconds between sweeps
    HOLD_GAP: 0.55,             // hovers this far short of a closed curtain
    LIMITS: [-25.6, 15.2],      // forward galley to the aft galley
    GADGET_HOLD: 0.45           // hold the gadget key this long for the med-kit instead
  },

  scoring: {
    zipTie: 500, neutralised: 200, cleanCatch: 300, roughCatch: 150, syncBreach: 250,
    zoneQuiet: 400, captain: 1000, timeBonus: 2000, civilian: -500, hullPoint: -20,
    headshot: 50, knife: 100,
    TIME_FULL: 720, TIME_ZERO_SPAN: 1080,
    MULT: { recruit: 0.75, operator: 1.0, tierOne: 1.5 },
    RATINGS: [['S', 10000], ['A', 8000], ['B', 6000], ['C', 4000], ['D', 0]]
  },

  net: {
    STATE_HZ: 15,
    NPC_HZ: 10,
    INTERP_DELAY: 0.12,
    EXTRAPOLATE: 0.25,
    SNAP_DIST: 3,
    EVENT_MAX_AGE: 10000,
    CODE_CHARS: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    CODE_LEN: 5,
    MAX_PLAYERS: 4,
    BREACH_DELAY: 400
  },

  audio: {
    MASTER: 0.9,
    CABIN_REVERB: 0.6,
    BAY_REVERB: 2.0,
    VOICES: {
      mercer: { pitch: 0.8, rate: 0.92, colour: '#FFB547', name: 'MERCER' },
      voss: { pitch: 0.9, rate: 0.85, colour: '#FF4D4D', name: 'VOSS' },
      overlord: { pitch: 1.0, rate: 1.05, colour: '#56D8FF', name: 'OVERLORD', radio: true },
      atc: { pitch: 1.05, rate: 1.0, colour: '#9FB3C8', name: 'LONDON CONTROL', radio: true },
      squad: { pitch: 1.0, rate: 1.0, colour: '#7CFF7A', name: 'SQUAD' },
      hijacker: { pitch: 0.95, rate: 1.05, colour: '#FF8A6B', name: 'HIJACKER' },
      passenger: { pitch: 1.15, rate: 1.1, colour: '#D9D9D9', name: 'PASSENGER' },
      pilot: { pitch: 1.0, rate: 1.0, colour: '#C8E1FF', name: 'CAPTAIN HALE' },
      attendant: { pitch: 1.2, rate: 1.0, colour: '#E7C6FF', name: 'CABIN CREW' },
      gpws: { pitch: 0.6, rate: 1.05, colour: '#FFD24A', name: 'GPWS' }
    },
    VOICE_QUEUE: 3,          // pending radio lines kept before the oldest low-priority one is dropped
    VOICE_DECODED: 12,       // voice-pack lines kept decoded (the compressed files are all kept)
    SCORE_RATE: 32000,       // the rendered score is decoded at this sample rate where the browser allows (memory)
    SCORE_GAIN: 0.75,        // the rendered score's level into the music bus (it is mastered to full scale)
    SCORE_IDLE_STOP: 4,      // seconds a silent stem set keeps playing before it stops (it restarts at bar one)
    VOICE_DUCK: 0.6,         // the music's level while someone speaks
    CHARS_PER_SEC: 14,       // speech-length estimate when no voice can be played
    WIND_REF: 90,            // airspeed (m/s) at which the wind reaches full level
    LOOP_IDLE_STOP: 3        // seconds at zero gain before a loop's oscillators are stopped
  },

  render: {
    NEAR: 0.05,
    FAR: 26000,
    BLOOM: { strength: 0.6, radius: 0.4, threshold: 0.85 },
    EXPOSURE_DAY: 1.0,
    EXPOSURE_NIGHT: 1.2,
    DYN_RES_CHECK: 1,
    DYN_RES_LOW_FPS: 52,
    DYN_RES_HIGH_FPS: 58,
    DYN_RES_HIGH_TIME: 4,
    DYN_RES_STEP: 0.08,
    DYN_RES_MIN: 0.6
  },

  env: {
    CLOUD_Y: [-1200, -600],
    CLOUD_TILE: 9000,
    SEA_Y: -3000,
    GROUND_TILE: 24000,
    MOON_ELEV_DEG: 35,
    MOON_AZ_DEG: -35,
    STARS: 2000,
    ZENITH: '#050A18',
    HORIZON: '#1B2440',
    WISPS: 60,
    RAIN: 1600
  },

  hud: {
    REF_W: 1180, REF_H: 820,
    BG: '#0B0F14', PANEL: 'rgba(10,14,20,0.72)',
    AMBER: '#FFB547', CYAN: '#56D8FF', RED: '#FF4D4D', GREEN: '#7CFF7A',
    STRIPES: ['#FFB547', '#56D8FF', '#A6FF4D', '#FF4DD8']
  },

  replay: {
    HZ: 20,
    MAX_SECONDS: 1500,
    MAX_MB: 48,             // the recording's memory budget
    DOLLY_TIME: 6           // seconds from A to B (then back)
  },

  seeds: {
    LAYOUT: 0x1A2B,
    PASSENGERS: 0x3C4D,
    EVENTS: 0x5E6F
  }
};

export const QUALITY = {
  // maxPixels: the drawing-buffer budget (the pixel ratio is lowered to fit it on large windows); cloudPix: the most pixels
  // the cloud march may use; cabinLights: point lights in the cabin's lattice (each is shaded on every lit pixel);
  // towerLamps: Mission 2's shared lamps for the floor the camera is on (the nearest of the floor's lamps or chandeliers)
  // rigLod: characters pose at half rate beyond 14 m (1) or 24 m (2)
  low: { name: 'Low', pixelRatio: 1.0, maxPixels: 1.0e6, shadows: 0, bloom: false, cloudSteps: 7, cloudShadow: false, cloudDetail: false, cloudScale: 0.5, cloudPix: 1.6e5, cityLights: 5000, livery: 2048, fx: 0, rigLod: 1, seaWaves: false, cabinLights: 2, towerLamps: 3 },
  medium: { name: 'Medium', pixelRatio: 1.5, maxPixels: 1.9e6, shadows: 1024, bloom: true, cloudSteps: 11, cloudShadow: true, cloudDetail: true, cloudScale: 0.5, cloudPix: 2.8e5, cityLights: 10000, livery: 2048, fx: 0, rigLod: 1, seaWaves: true, cabinLights: 4, towerLamps: 4 },
  high: { name: 'High', pixelRatio: 2.0, maxPixels: 3.0e6, shadows: 2048, bloom: true, cloudSteps: 16, cloudShadow: true, cloudDetail: true, cloudScale: 0.6, cloudPix: 5.0e5, cityLights: 20000, livery: 4096, fx: 1, rigLod: 2, seaWaves: true, cabinLights: 6, towerLamps: 5 },
  ultra: { name: 'Ultra', pixelRatio: 2.0, maxPixels: 5.2e6, shadows: 4096, bloom: true, cloudSteps: 26, cloudShadow: true, cloudDetail: true, cloudScale: 1, cloudPix: 1.2e6, cityLights: 20000, livery: 4096, fx: 2, rigLod: 2, seaWaves: true, cabinLights: 6, towerLamps: 5 }
};

export const DIFFICULTY = {
  recruit: { name: 'Recruit', hijackers: 6, slots: ['H1', 'H2', 'H4', 'H5', 'H6', 'H8'], reaction: 0.9, accuracy: 0.25,
    damageTaken: 0.6, towAssist: true, crawlAssist: true, ammoHud: true, civiliansAllowed: 4, civiliansFail: 5,
    fakeSurrender: 0, aimAssistDeg: 32, hookSeek: 2.0, slipT: Infinity, slipTime: 1, autoReel: true, winch: 4.0 },
  operator: { name: 'Operator', hijackers: 8, slots: ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8'], reaction: 0.6, accuracy: 0.40,
    damageTaken: 1.0, towAssist: true, crawlAssist: true, ammoHud: true, civiliansAllowed: 2, civiliansFail: 3,
    fakeSurrender: 0, aimAssistDeg: 24, hookSeek: 1.4, slipT: 6500, slipTime: 2, autoReel: true, winch: 3.5 },
  tierOne: { name: 'Tier One', hijackers: 10, slots: ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'H10'], reaction: 0.35, accuracy: 0.60,
    damageTaken: 1.4, towAssist: false, crawlAssist: false, ammoHud: false, civiliansAllowed: 2, civiliansFail: 3,
    fakeSurrender: 0.15, aimAssistDeg: 12, hookSeek: 0.6, slipT: 4000, slipTime: 1.5, autoReel: false, winch: 2.0 }
};

export const WEATHER = {
  clear: { name: 'Clear Moon', storm: false, dawn: false },
  storm: { name: 'Night Storm', storm: true, dawn: false },
  predawn: { name: 'Pre-Dawn', storm: false, dawn: true, from: 0.15, to: 0.52, minutes: 14 }   // the sky lightens towards sunrise
};

export const ROLES = {
  pointman: { name: 'Pointman', icon: '▮', primary: 'shield', sidearm: 'p9', flashbangs: 2, medkits: 1, lance: false,
    desc: 'Ballistic shield + P9. 70% less frontal damage, shield bash staggers.' },
  breacher: { name: 'Breacher', icon: '✦', primary: 'mk7', sidearm: 'p9', flashbangs: 4, medkits: 1, lance: true,
    desc: 'MK7, P9, 4 flashbangs, thermal lance. Cuts the cockpit door.' },
  tech: { name: 'Tech', icon: '◈', primary: 'mk7', sidearm: 'p9', flashbangs: 2, medkits: 1, lance: false, drone: true, tablet: true,
    desc: 'MK7, P9, thermal drone, override tablet. Faster hatch override, radio spoof always works.' },
  medic: { name: 'Medic', icon: '✚', primary: 'mk7', sidearm: 'p9', flashbangs: 2, medkits: 4, lance: false,
    desc: 'MK7, P9, 4 med-kits. Revives in 2 s; CALM settles a panicking zone.' }
};

// Actions -> physical key codes (event.code). Command, Control and Globe are never bound.
const BASE_KEYS = {
  moveF: ['KeyW'], moveB: ['KeyS'], moveL: ['KeyA'], moveR: ['KeyD'],
  run: ['ShiftLeft'], fire: ['Space'], crouch: ['KeyC'], leanL: ['KeyQ'], leanR: ['KeyE'],
  reload: ['KeyR'], action: ['KeyF'], flash: ['KeyG'], knife: ['KeyX'], comms: ['KeyZ'],
  primary: ['Digit1'], sidearm: ['Digit2'], gadget: ['Digit3'], score: ['Tab'],
  pause: ['KeyP', 'Escape'], debug: ['Backquote'], skip: ['Space', 'Enter'],
  menuUp: ['KeyW', 'ArrowUp'], menuDown: ['KeyS', 'ArrowDown'], menuLeft: ['KeyA', 'ArrowLeft'], menuRight: ['KeyD', 'ArrowRight'],
  menuSelect: ['Enter', 'Space'], menuBack: ['KeyP', 'Escape']
};

export const KEYMAP_PRESETS = {
  ijkl: Object.assign({}, BASE_KEYS, {
    lookL: ['KeyJ'], lookR: ['KeyL'], lookU: ['KeyI'], lookD: ['KeyK'],
    ads: ['KeyU'], getdown: ['KeyH'], dropit: ['KeyY'], nvg: ['KeyN'], mark: ['KeyM']
  }),
  arrows: Object.assign({}, BASE_KEYS, {
    lookL: ['ArrowLeft'], lookR: ['ArrowRight'], lookU: ['ArrowUp'], lookD: ['ArrowDown'],
    ads: ['ShiftRight'], getdown: ['Period'], dropit: ['Comma'], nvg: ['Semicolon'], mark: ['Slash'],
    menuUp: ['KeyW'], menuDown: ['KeyS'], menuLeft: ['KeyA'], menuRight: ['KeyD']
  })
};

// Comms wheel: hold Z, press a key around K, release Z to send.
export const COMMS = [
  { code: 'KeyU', id: 'stack', text: 'Stack up!' },
  { code: 'KeyI', id: 'breach', text: 'Breaching now!' },
  { code: 'KeyO', id: 'go', text: 'Go, go, go!' },
  { code: 'KeyJ', id: 'hold', text: 'Hold position.' },
  { code: 'KeyL', id: 'contact', text: 'Contact!' },
  { code: 'KeyM', id: 'medic', text: 'Need a medic!' },
  { code: 'Comma', id: 'follow', text: 'Follow me.' },
  { code: 'Period', id: 'reloading', text: 'Reloading!' }
];

export const ACTION_LABELS = {
  moveF: 'Move forward', moveB: 'Move back', moveL: 'Move left', moveR: 'Move right', run: 'Run / Streamline / Grip',
  fire: 'Fire / Grapple', crouch: 'Crouch', leanL: 'Lean left / Left grip', leanR: 'Lean right / Right grip',
  reload: 'Reload / Reel in', action: 'Action / Pay out', flash: 'Flashbang', knife: 'Knife / Cut line', comms: 'Comms wheel',
  primary: 'Primary', sidearm: 'Sidearm', gadget: 'Gadget', score: 'Scoreboard', lookL: 'Look left', lookR: 'Look right',
  lookU: 'Look up', lookD: 'Look down', ads: 'Aim / Grapple arc', getdown: 'Shout GET DOWN', dropit: 'Shout DROP IT',
  nvg: 'Night vision', mark: 'Mark target', pause: 'Pause', debug: 'FPS / debug'
};

export const REBINDABLE = ['moveF', 'moveB', 'moveL', 'moveR', 'run', 'fire', 'crouch', 'leanL', 'leanR', 'reload', 'action',
  'flash', 'knife', 'comms', 'primary', 'sidearm', 'gadget', 'score', 'lookL', 'lookR', 'lookU', 'lookD', 'ads',
  'getdown', 'dropit', 'nvg', 'mark', 'pause'];

export const DEFAULT_SETTINGS = {
  quality: 'auto',
  fov: 75,
  lookSens: 1.0,
  adsSens: 1.0,
  invertY: false,
  aimAssist: 'high',
  towAssist: true,
  guide: true,
  briefing: 'full',
  gore: 'full',
  keyPreset: 'ijkl',
  subtitles: true,
  speedStreaks: true,
  shake: 1.0,
  colourBlind: false,
  leftHanded: false,
  adsToggle: false,
  master: 0.9, music: 0.8, sfx: 0.9, voice: 1.0,
  phosphor: 'green',
  fps: false,
  name: 'Operator',
  role: 'breacher',
  difficulty: 'operator',
  weather: 'clear',
  daily: false
};

export const UNLOCKS = {
  stripe: [
    { id: 'amber', colour: '#FFB547', name: 'Amber', req: null },
    { id: 'cyan', colour: '#56D8FF', name: 'Cyan', req: null },
    { id: 'lime', colour: '#A6FF4D', name: 'Lime', req: null },
    { id: 'magenta', colour: '#FF4DD8', name: 'Magenta', req: null },
    { id: 'crimson', colour: '#FF3B3B', name: 'Crimson', req: 'medal:ghost' },
    { id: 'white', colour: '#F2F2F2', name: 'Arctic', req: 'rating:A' },
    { id: 'gold', colour: '#FFD24A', name: 'Gold', req: 'rating:S' }
  ],
  line: [
    { id: 'orange', colour: '#FF7A1A', name: 'Blaze', req: null },
    { id: 'yellow', colour: '#FFE14A', name: 'Signal', req: null },
    { id: 'green', colour: '#4AFF8A', name: 'Glow', req: 'medal:cleanCatch' },
    { id: 'blue', colour: '#4AA8FF', name: 'Arc', req: 'medal:bullseye' },
    { id: 'red', colour: '#FF3B5C', name: 'Ember', req: 'rating:B' },
    { id: 'golden', colour: '#FFC93A', name: 'Golden Grapple', req: 'goldenGrapple', gold: true }
  ],
  smoke: [
    { id: 'none', colour: null, name: 'None', req: null },
    { id: 'white', colour: '#F2F2F2', name: 'White', req: null },
    { id: 'red', colour: '#FF3B3B', name: 'Red', req: 'medal:cleanSweep' },
    { id: 'blue', colour: '#3B8BFF', name: 'Blue', req: 'medal:steadyHands' },
    { id: 'green', colour: '#3BFF8B', name: 'Green', req: 'medal:iceCold' },
    { id: 'orange', colour: '#FF9A3B', name: 'Orange', req: 'medal:zipTieKing' }
  ],
  camo: [
    { id: 'night', name: 'Night', colours: ['#2B2E2A', '#3E4A34', '#6B5B43'], req: null },
    { id: 'urban', name: 'Urban', colours: ['#2A2D31', '#4A4F57', '#7A7F87'], req: 'rating:C' },
    { id: 'arid', name: 'Arid', colours: ['#5E5340', '#8A7A58', '#B8A47A'], req: 'medal:formation' },
    { id: 'black', name: 'Blackout', colours: ['#111214', '#1B1C1F', '#26282C'], req: 'medal:ghost' }
  ]
};

export const MEDALS = {
  cleanCatch: { name: 'Clean Catch', desc: 'Every squad member makes a clean catch' },
  bullseye: { name: 'Bullseye', desc: 'First hook hits from 50 m or more' },
  formation: { name: 'Formation', desc: 'Squad holds within 10 m in freefall for 3 s' },
  ghost: { name: 'Ghost', desc: 'No Alarm' },
  cleanSweep: { name: 'Clean Sweep', desc: 'No civilian hits' },
  zipTieKing: { name: 'Zip-Tie King', desc: 'Every hijacker arrested' },
  steadyHands: { name: 'Steady Hands', desc: '100% hull integrity' },
  iceCold: { name: 'Ice Cold', desc: 'Dive recovered in under 10 s' }
};

export const ZONES = [
  { id: 'cockpit', name: 'COCKPIT', z: [-32, -27.5] },
  { id: 'fwdGalley', name: 'FORWARD GALLEY', z: [-27.5, -24.5] },
  { id: 'business', name: 'BUSINESS', z: [-24.5, -14.9] },
  { id: 'door2Galley', name: 'DOOR 2 GALLEY', z: [-14.9, -12.5] },
  { id: 'fwdEconomy', name: 'FORWARD ECONOMY', z: [-12.5, -2.8] },
  { id: 'midGalley', name: 'MID GALLEY', z: [-2.8, -0.4] },
  { id: 'aftEconomy', name: 'AFT ECONOMY', z: [-0.4, 12.6] },
  { id: 'aftGalley', name: 'AFT GALLEY', z: [12.6, 16.5] },
  { id: 'crewRest', name: 'CREW REST', z: [12, 17] }
];

export const BREACH_POINTS = [
  { id: 'B0', from: 'roof', to: 'crewRest', spots: [[0, 15]], roof: true },
  { id: 'B1', from: 'crewRest', to: 'aftGalley', spots: [[0.9, 13.4]], crewRest: true },
  { id: 'B2', from: 'aftGalley', to: 'aftEconomy', spots: [[-0.99, 13.0], [0.99, 13.0]], curtainZ: 12.6 },
  { id: 'B3', from: 'aftEconomy', to: 'midGalley', spots: [[-0.99, -0.1], [0.99, -0.1]], curtainZ: -0.4 },
  { id: 'B4', from: 'midGalley', to: 'fwdEconomy', spots: [[-0.99, -3.0], [0.99, -3.0]], curtainZ: -2.8 },
  { id: 'B5', from: 'fwdEconomy', to: 'door2Galley', spots: [[-0.99, -12.3], [0.99, -12.3]], curtainZ: -12.5 },
  { id: 'B6', from: 'door2Galley', to: 'business', spots: [[-1.33, -15.1], [1.33, -15.1]], curtainZ: -14.9 },
  { id: 'B7', from: 'business', to: 'fwdGalley', spots: [[-1.33, -24.3], [1.33, -24.3]], curtainZ: -24.5 },
  { id: 'B8', from: 'fwdGalley', to: 'cockpit', spots: [[0, -26.6]], door: true }
];

export const SPAWN_SLOTS = {
  H1: { zone: 'aftGalley', kind: 'guard', alts: [[0, 15.2], [-0.4, 14.3]], face: Math.PI },
  H2: { zone: 'aftEconomy', kind: 'patrol', route: [[0.99, 11.5], [0.99, 0.5]], phase: 0 },
  H3: { zone: 'aftEconomy', kind: 'patrol', route: [[-0.99, 0.5], [-0.99, 11.5]], phase: 0.5 },
  H4: { zone: 'midGalley', kind: 'guard', alts: [[0, -1.6], [1.0, -2.0]], face: 'exits' },
  H5: { zone: 'fwdEconomy', kind: 'patrol', route: [[0.99, -3.6], [0.99, -11.6], [-0.99, -11.6], [-0.99, -3.6]], loop: true },
  H6: { zone: 'door2Galley', kind: 'guard', alts: [[-0.9, -13.7]], face: 'exits' },
  H7: { zone: 'business', kind: 'patrol', route: [[1.33, -15.2], [1.33, -23.8]] },
  H8: { zone: 'fwdGalley', kind: 'guard', alts: [[0.8, -26.0], [-0.8, -26.2]], face: Math.PI },
  H9: { zone: 'aftGalley', kind: 'ambush', alts: [[-2.0, 13.5]] },
  H10: { zone: 'business', kind: 'roamer', route: [[-1.33, -16], [-1.33, -23.5], [1.33, -23.5], [1.33, -15.3], [0.99, -11], [0.99, -1], [0.99, 11.5], [-0.99, 11.5], [-0.99, -1], [-0.99, -11], [-1.33, -16]], loop: true }
};

export const CHECKPOINTS = {
  ramp: { id: 'ramp', name: 'RAMP' },
  roof: { id: 'roof', name: 'ROOF', pos: [0, 2.95, 16] },
  crewRest: { id: 'crewRest', name: 'CREW REST', pos: [0, 1.75, 15.5] },
  business: { id: 'business', name: 'BUSINESS', pos: [1.33, -0.70, -15.3] }
};

export const PHASES = ['MENU', 'LOBBY', 'BRIEFING', 'RAMP', 'FREEFALL', 'GRAPPLE', 'TOW', 'TRAVERSE', 'BREACH',
  'INTERIOR', 'COCKPIT', 'RECOVERY', 'DEBRIEF'];
