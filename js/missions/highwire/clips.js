// Operation Highwire's animation clips, in Mission 1's keyframe format (js/anim/clips.js): Euler degrees per joint,
// the same sign conventions, the flat-foot rule and the joint limits. mission.build merges them into CLIPS and
// dispose takes them out again (mergeClips / removeClips). The clips the spec gives exactly are copied as given.

export const HIGHWIRE_CLIPS = {
  // ---------------------------------------------------------------- the spec's own clips
  kneelHandsOnHead: { duration: 3.0, loop: true, rootY: [[0,-0.42]], noise: { amp: 1, hz: 8 }, flatFoot: true, keys: {
    spine:[[0,-5,0,0],[1.5,-6,0,0],[3,-5,0,0]], head:[[0,-10,0,0],[1.4,-12,6,0],[3,-10,0,0]],
    thighL:[[0,0,0,-5]], thighR:[[0,0,0,5]], shinL:[[0,-90,0,0]], shinR:[[0,-90,0,0]],
    // The spec's arm angles (upper arms Z +-100, forearms Z +-125) put the hands up in the air once the forearm limit
    // (Z 100) clamps them; these lift the elbows up, out and a little back and fold the forearms in so the fingers
    // meet on the crown, the same arms as Mission 1's surrenderKneel
    upperArmL:[[0,30,0,-140],[1.5,32,0,-138],[3,30,0,-140]], upperArmR:[[0,30,0,140],[1.5,32,0,138],[3,30,0,140]],
    foreArmL:[[0,40,0,-100]], foreArmR:[[0,40,0,100]], handL:[[0,0,0,-10]], handR:[[0,0,0,10]] } },
    // feet from the flat-foot rule (tops of the feet on the floor)

  fastRopeSlide: { duration: 1.0, loop: true, keys: {
    spine:[[0,-10,0,0]], head:[[0,-30,0,0]],
    thighL:[[0,20,0,-6]], thighR:[[0,20,0,6]], shinL:[[0,-35,0,0]], shinR:[[0,-35,0,0]], footL:[[0,15,0,0]], footR:[[0,15,0,0]],
    upperArmL:[[0,160,0,-10]], upperArmR:[[0,170,0,10]], foreArmL:[[0,20,0,0]], foreArmR:[[0,20,0,0]] } },

  fastRopeBrake: { duration: 1.0, loop: true, keys: {
    spine:[[0,-12,0,0]], head:[[0,-35,0,0]],
    thighL:[[0,35,0,-3]], thighR:[[0,35,0,3]], shinL:[[0,-60,0,0]], shinR:[[0,-60,0,0]],
    upperArmL:[[0,150,0,-8]], upperArmR:[[0,150,0,8]], foreArmL:[[0,40,0,0]], foreArmR:[[0,40,0,0]] } },

  ropeLand: { duration: 0.6, loop: false, rootY: [[0,0],[0.15,-0.35],[0.6,0]], keys: {
    thighL:[[0,20,0,0],[0.15,70,0,0],[0.6,0,0,0]], thighR:[[0,20,0,0],[0.15,70,0,0],[0.6,0,0,0]],
    shinL:[[0,-35,0,0],[0.15,-110,0,0],[0.6,0,0,0]], shinR:[[0,-35,0,0],[0.15,-110,0,0],[0.6,0,0,0]],
    spine:[[0,-10,0,0],[0.15,-25,0,0],[0.6,0,0,0]] } },

  // The rappel code orients the root head-down along the wall; this is the pose relative to the root.
  rappelAussie: { duration: 1.2, loop: true, speed: 1.5, keys: {
    spine:[[0,10,0,0]], head:[[0,30,0,0]],
    thighL:[[0,40,0,0],[0.6,-10,0,0],[1.2,40,0,0]], shinL:[[0,-60,0,0],[0.3,-80,0,0],[0.6,-20,0,0],[1.2,-60,0,0]],
    thighR:[[0,-10,0,0],[0.6,40,0,0],[1.2,-10,0,0]], shinR:[[0,-20,0,0],[0.6,-60,0,0],[0.9,-80,0,0],[1.2,-20,0,0]],
    upperArmR:[[0,-30,0,20]], foreArmR:[[0,60,0,0]],          // brake hand at the hip
    upperArmL:[[0,60,0,-10]], foreArmL:[[0,40,0,0]] } },      // guide hand forward

  pushOffSwing: { duration: 0.9, loop: false, events: [[0.5,'chargeFire']], keys: {
    thighL:[[0,60,0,0],[0.25,-10,0,0],[0.9,40,0,0]], thighR:[[0,60,0,0],[0.25,-10,0,0],[0.9,40,0,0]],
    shinL:[[0,-90,0,0],[0.25,0,0,0],[0.9,-70,0,0]], shinR:[[0,-90,0,0],[0.25,0,0,0],[0.9,-70,0,0]],
    upperArmL:[[0,40,0,-10],[0.25,20,0,-10],[0.9,60,0,-10]], upperArmR:[[0,40,0,10],[0.25,20,0,10],[0.9,60,0,10]] } },

  // Forward roll: the root also pitches -360 deg about X between 0.2 s and 0.8 s (done in code).
  landRoll: { duration: 1.0, loop: false, rootY: [[0,0],[0.25,-0.55],[0.5,-0.7],[0.75,-0.4],[1,0]], keys: {
    spine:[[0,-20,0,0],[0.25,-40,0,0],[0.75,-40,0,0],[1,0,0,0]], head:[[0,-20,0,0],[0.25,-40,0,0],[0.75,-40,0,0],[1,0,0,0]],
    thighL:[[0,30,0,0],[0.25,110,0,0],[0.75,110,0,0],[1,0,0,0]], thighR:[[0,30,0,0],[0.25,110,0,0],[0.75,110,0,0],[1,0,0,0]],
    shinL:[[0,-40,0,0],[0.25,-140,0,0],[0.75,-140,0,0],[1,0,0,0]], shinR:[[0,-40,0,0],[0.25,-140,0,0],[0.75,-140,0,0],[1,0,0,0]] } },

  // Belly down (the whole body turned -90 deg about X, the pelvis 0.14 m off the deck), head first; the right leg drags
  // straight (wounded).
  rookCrawl: { duration: 1.4, loop: true, speed: 0.35, rootRot: [[0,-90,0,0]], rootY: [[0,-0.78],[0.7,-0.775],[1.4,-0.78]], keys: {
    head:[[0,30,0,0]],
    upperArmL:[[0,150,0,-20],[0.7,95,0,-35],[1.4,150,0,-20]], foreArmL:[[0,10,0,0],[0.7,70,0,0],[1.4,10,0,0]],
    upperArmR:[[0,95,0,35],[0.7,150,0,20],[1.4,95,0,35]], foreArmR:[[0,70,0,0],[0.7,10,0,0],[1.4,70,0,0]],
    thighL:[[0,0,0,-30],[0.7,0,0,-8],[1.4,0,0,-30]], shinL:[[0,-70,0,0],[0.7,-15,0,0],[1.4,-70,0,0]],
    thighR:[[0,0,0,5]], shinR:[[0,-5,0,0]] } },

  // ---------------------------------------------------------------- helicopter
  // strapped into a troop seat: back upright against the seat, rifle across the lap, knees apart
  sitHeli: { duration: 5.0, loop: true, rootY: [[0,-0.44]], keys: {
    pelvis:[[0,6,0,0]], spine:[[0,-3,0,0],[2.5,-4,0,0],[5,-3,0,0]], chest:[[0,2,0,0],[2.5,3,0,0],[5,2,0,0]],
    head:[[0,-4,0,0],[1.6,-3,12,0],[3.4,-6,-8,0],[5,-4,0,0]],
    thighL:[[0,86,0,-10]], thighR:[[0,86,0,10]], shinL:[[0,-82,0,0]], shinR:[[0,-86,0,0]], footL:[[0,-4,0,0]], footR:[[0,-4,0,0]],
    upperArmL:[[0,32,0,-8]], upperArmR:[[0,28,0,8]], foreArmL:[[0,68,0,10]], foreArmR:[[0,72,0,-10]] } },
  // sniperDoorKneel: rootY -0.45, left knee up, right knee down, both hands on the MR-12 by IK (the door clip moves the root)
  sniperDoorKneel: { duration: 3.0, loop: true, armed: true, rootY: [[0,-0.45],[1.5,-0.452],[3,-0.45]], keys: {
    spine:[[0,-10,0,0]], chest:[[0,-2,0,0],[1.5,-3,0,0],[3,-2,0,0]], head:[[0,-4,0,0]],
    thighL:[[0,90,0,-6]], shinL:[[0,-90,0,0]], footL:[[0,0,0,0]],
    thighR:[[0,0,0,6]], shinR:[[0,-90,0,0]], footR:[[0,30,0,0]],
    upperArmL:[[0,60,0,-12]], foreArmL:[[0,40,0,0]], upperArmR:[[0,45,0,20]], foreArmR:[[0,80,0,0]] } },
  // right-hand IK in weapon space: grip, the bolt handle, pulled back (eject), forward, grip
  boltCycle: { duration: 1.2, loop: false, layer: 'upper', armed: true, events: [[0.5,'eject']],
    ikR: [[0,'grip'],[0.25,0.04,0.03,0.05],[0.5,0.04,0.03,0.15],[0.75,0.04,0.03,0.05],[1.0,'grip']],
    keys: { head:[[0,0,0,0],[0.5,2,6,0],[1.2,0,0,0]] } },
  // the crew chief at the door: arm out, a thumbs-up, then a pointing chop down to the pad
  crewChiefSignal: { duration: 2.4, loop: false, layer: 'upper', events: [[1.6,'signal']], keys: {
    chest:[[0,0,0,0],[0.6,0,-12,0],[2.4,0,0,0]], head:[[0,0,0,0],[0.6,-6,-14,0],[1.6,-18,-6,0],[2.4,0,0,0]],
    upperArmR:[[0,2,0,8],[0.5,90,0,30],[1.1,95,0,25],[1.6,40,0,20],[2.4,2,0,8]], foreArmR:[[0,12,0,0],[0.5,10,0,0],[1.1,60,0,0],[1.6,5,0,0],[2.4,12,0,0]],
    handR:[[0,0,0,0],[1.1,0,0,-80],[1.6,-20,0,0],[2.4,0,0,0]] } },
  // a hand on the door handle, then a long pull aft with the whole body (the door slides back 0.8 s from 0.3 s)
  doorSlide: { duration: 1.4, loop: false, layer: 'full', events: [[0.3,'doorOpen']], flatFoot: true, keys: {
    pelvis:[[0,0,0,0],[0.3,0,10,0],[1.1,0,25,0],[1.4,0,15,0]], spine:[[0,-4,0,0],[0.3,-8,0,6],[1.1,-6,0,-6],[1.4,-4,0,0]],
    chest:[[0,0,0,0],[0.3,0,-10,0],[1.1,0,10,0],[1.4,0,0,0]], head:[[0,0,0,0],[0.3,-4,-18,0],[1.1,-2,12,0],[1.4,0,0,0]],
    upperArmL:[[0,2,0,-8],[0.3,70,0,-30],[1.1,30,0,-55],[1.4,20,0,-20]], foreArmL:[[0,12,0,0],[0.3,30,0,0],[1.1,5,0,0],[1.4,20,0,0]],
    upperArmR:[[0,2,0,8],[0.3,30,0,10],[1.4,10,0,8]], foreArmR:[[0,12,0,0],[0.3,40,0,0],[1.4,20,0,0]],
    thighL:[[0,0,0,0],[0.3,15,0,-6],[1.1,-6,0,-8],[1.4,0,0,-4]], thighR:[[0,0,0,0],[0.3,-6,0,6],[1.1,12,0,8],[1.4,0,0,4]],
    shinL:[[0,0,0,0],[0.3,-20,0,0],[1.1,-8,0,0],[1.4,-2,0,0]], shinR:[[0,0,0,0],[0.3,-6,0,0],[1.1,-24,0,0],[1.4,-2,0,0]] } },
  // Mercer holds the tablet up at chest height in both hands, then tilts it to show the hologram round the cabin
  mercerTablet: { duration: 6.0, loop: true, layer: 'upper', keys: {
    spine:[[0,-6,0,0]], chest:[[0,-4,0,0],[2,-4,-10,0],[4,-4,10,0],[6,-4,0,0]], head:[[0,-18,0,0],[2,-12,-18,0],[4,-12,18,0],[6,-18,0,0]],
    upperArmL:[[0,40,0,-22]], foreArmL:[[0,95,-30,0],[3,98,-30,0],[6,95,-30,0]], handL:[[0,-10,0,20]],
    upperArmR:[[0,40,0,22]], foreArmR:[[0,95,30,0],[3,98,30,0],[6,95,30,0]], handR:[[0,-10,0,-20]] } },
  // Hawk lying prone in the open door behind the MR-12 (the prone code lays the root flat, facing out)
  hawkProne: { duration: 4.0, loop: true, armed: true, keys: {
    head:[[0,55,0,0],[2,54,2,0],[4,55,0,0]], spine:[[0,8,0,0]], chest:[[0,6,0,0],[2,7,0,0],[4,6,0,0]],
    upperArmL:[[0,150,0,-25]], foreArmL:[[0,40,0,0]], upperArmR:[[0,130,0,30]], foreArmR:[[0,70,0,0]],
    thighL:[[0,0,0,-12]], thighR:[[0,0,0,10]], shinL:[[0,-6,0,0]], shinR:[[0,-20,0,0]], footL:[[0,40,0,0]], footR:[[0,40,0,0]] } },

  // ---------------------------------------------------------------- rope
  rappelBrake: { duration: 1.0, loop: true, keys: {
    spine:[[0,14,0,0]], head:[[0,34,0,0]],
    thighL:[[0,60,0,-8]], thighR:[[0,55,0,8]], shinL:[[0,-90,0,0]], shinR:[[0,-85,0,0]], footL:[[0,-20,0,0]], footR:[[0,-20,0,0]],
    upperArmR:[[0,-40,0,30]], foreArmR:[[0,95,0,0]],           // the brake hand locked behind the hip
    upperArmL:[[0,50,0,-12]], foreArmL:[[0,55,0,0]] } },
  // hand over hand down the shaft rope, feet clamping it (the shaft code turns the root to face the wall)
  shaftDescend: { duration: 1.4, loop: true, speed: 0.9, keys: {
    spine:[[0,-6,0,0]], head:[[0,-35,0,0],[0.7,-38,4,0],[1.4,-35,0,0]],
    upperArmL:[[0,150,0,-10],[0.7,120,0,-10],[1.4,150,0,-10]], foreArmL:[[0,30,0,0],[0.7,60,0,0],[1.4,30,0,0]],
    upperArmR:[[0,120,0,10],[0.7,150,0,10],[1.4,120,0,10]], foreArmR:[[0,60,0,0],[0.7,30,0,0],[1.4,60,0,0]],
    thighL:[[0,30,0,-4]], thighR:[[0,26,0,4]], shinL:[[0,-50,0,0]], shinR:[[0,-46,0,0]], footL:[[0,25,0,0]], footR:[[0,25,0,0]] } },
  ropeClip: { duration: 0.8, loop: false, layer: 'upper', events: [[0.55,'clip']], keys: {
    head:[[0,0,0,0],[0.3,-28,6,0],[0.7,-28,6,0],[0.8,0,0,0]], chest:[[0,0,0,0],[0.3,-6,6,0],[0.8,0,0,0]],
    upperArmL:[[0,2,0,-8],[0.3,25,10,-5],[0.7,25,10,-5],[0.8,2,0,-8]], foreArmL:[[0,12,0,0],[0.3,70,0,0],[0.7,70,0,0],[0.8,12,0,0]],
    upperArmR:[[0,2,0,8],[0.25,40,0,15],[0.55,20,0,-8],[0.8,2,0,8]], foreArmR:[[0,12,0,0],[0.25,95,0,0],[0.55,80,0,0],[0.8,12,0,0]] } },

  // ---------------------------------------------------------------- actions (all upper body over the current base)
  // both hands to the pane 0.5 m ahead of the chest, press at 0.8 s, arm the detonator at 1.6 s
  placeCharge: { duration: 2.0, loop: false, layer: 'upper', events: [[0.8,'chargeStuck'],[1.6,'chargeArmed']], keys: {
    chest:[[0,0,0,0],[0.5,-4,0,0],[0.8,-8,0,0],[1.6,-4,0,0],[2,0,0,0]], head:[[0,0,0,0],[0.5,-6,0,0],[1.6,-10,6,0],[2,0,0,0]],
    upperArmL:[[0,2,0,-8],[0.5,80,0,-14],[0.8,86,0,-14],[1.2,70,0,-10],[2,2,0,-8]], foreArmL:[[0,12,0,0],[0.5,20,0,0],[0.8,8,0,0],[1.2,50,0,0],[2,12,0,0]],
    upperArmR:[[0,2,0,8],[0.5,80,0,14],[0.8,86,0,14],[1.3,55,0,-10],[1.6,58,0,-12],[2,2,0,8]], foreArmR:[[0,12,0,0],[0.5,20,0,0],[0.8,8,0,0],[1.3,95,0,0],[1.6,100,0,0],[2,12,0,0]],
    handR:[[0,0,0,0],[1.5,0,0,0],[1.6,-25,0,0],[1.8,0,0,0]] } },
  // both hands in the door gap at chest height, pulling apart from 0.3 s to 1.8 s
  pryDoors: { duration: 2.0, loop: false, layer: 'full', events: [[0.3,'pryStart'],[1.8,'pryOpen']], flatFoot: true, rootY: [[0,0],[0.3,-0.06],[1.8,-0.08],[2,0]], keys: {
    spine:[[0,-6,0,0],[0.3,-12,0,0],[1.8,-8,0,0],[2,-2,0,0]], chest:[[0,0,0,0],[0.3,-6,0,0],[1.8,4,0,0],[2,0,0,0]], head:[[0,-6,0,0],[1,-8,0,0],[2,0,0,0]],
    upperArmL:[[0,2,0,-8],[0.3,80,0,-4],[1.8,70,0,-40],[2,20,0,-10]], foreArmL:[[0,12,0,0],[0.3,40,0,0],[1.8,30,0,0],[2,15,0,0]],
    upperArmR:[[0,2,0,8],[0.3,80,0,4],[1.8,70,0,40],[2,20,0,10]], foreArmR:[[0,12,0,0],[0.3,40,0,0],[1.8,30,0,0],[2,15,0,0]],
    thighL:[[0,10,0,-6]], thighR:[[0,-4,0,6]], shinL:[[0,-18,0,0]], shinR:[[0,-10,0,0]] } },
  // crouched at the wire: steady the trip lever with the left hand, snip and tape with the right
  defuseWire: { duration: 2.0, loop: false, layer: 'upper', events: [[1.5,'snip']], keys: {
    spine:[[0,-20,0,0]], chest:[[0,-10,0,0]], head:[[0,-30,0,0],[1,-32,-8,0],[2,-30,0,0]],
    upperArmL:[[0,2,0,-8],[0.4,70,0,-6],[1.8,70,0,-6],[2,2,0,-8]], foreArmL:[[0,12,0,0],[0.4,30,0,0],[1.8,30,0,0],[2,12,0,0]],
    upperArmR:[[0,2,0,8],[0.5,65,0,4],[1.2,60,0,10],[1.5,66,0,6],[2,2,0,8]], foreArmR:[[0,12,0,0],[0.5,40,0,0],[1.2,55,0,0],[1.5,38,0,0],[2,12,0,0]],
    handR:[[0,0,0,0],[1.4,0,0,0],[1.5,-15,0,10],[1.7,0,0,0]] } },
  // pull the top drawer, lift the card, pocket it
  cardPickup: { duration: 1.0, loop: false, layer: 'upper', events: [[0.6,'card']], keys: {
    spine:[[0,-4,0,0],[0.4,-16,0,0],[1,-4,0,0]], head:[[0,-8,0,0],[0.4,-30,0,0],[1,-6,0,0]],
    upperArmR:[[0,2,0,8],[0.3,50,0,4],[0.6,45,0,4],[0.85,10,0,20],[1,2,0,8]], foreArmR:[[0,12,0,0],[0.3,40,0,0],[0.6,60,0,0],[0.85,70,0,0],[1,12,0,0]] } },
  // right hand to the breaker handle, pull down from 1.0 s to 2.6 s, powerCut at 2.6 s
  switchPull: { duration: 3.0, loop: false, layer: 'upper', events: [[2.6,'powerCut']], keys: {
    spine:[[0,-2,0,0],[1,-2,0,0],[2.6,-14,0,0],[3,-4,0,0]], chest:[[0,0,0,0],[1,4,-6,0],[2.6,-8,-6,0],[3,0,0,0]], head:[[0,0,0,0],[0.6,8,-6,0],[2.6,-6,-4,0],[3,0,0,0]],
    upperArmR:[[0,2,0,8],[0.6,140,0,14],[1,150,0,12],[2.6,70,0,10],[3,10,0,8]], foreArmR:[[0,12,0,0],[0.6,20,0,0],[1,15,0,0],[2.6,25,0,0],[3,12,0,0]],
    upperArmL:[[0,2,0,-8],[1,30,0,-20],[2.6,20,0,-30],[3,2,0,-8]], foreArmL:[[0,12,0,0],[1,40,0,0],[3,12,0,0]] } },
  // lift the core from its cradle with both hands and seal it into the case
  coreSecure: { duration: 3.0, loop: false, layer: 'upper', events: [[1.2,'coreLift'],[2.6,'coreSealed']], keys: {
    spine:[[0,-4,0,0],[0.8,-22,0,0],[1.6,-10,0,0],[2.6,-24,0,0],[3,-4,0,0]], head:[[0,-6,0,0],[0.8,-28,0,0],[1.6,-14,0,0],[2.6,-30,0,0],[3,-4,0,0]],
    upperArmL:[[0,2,0,-8],[0.8,60,0,-10],[1.6,50,0,-14],[2.6,55,0,-10],[3,2,0,-8]], foreArmL:[[0,12,0,0],[0.8,30,0,0],[1.6,80,0,0],[2.6,40,0,0],[3,12,0,0]],
    upperArmR:[[0,2,0,8],[0.8,60,0,10],[1.6,50,0,14],[2.6,55,0,10],[3,2,0,8]], foreArmR:[[0,12,0,0],[0.8,30,0,0],[1.6,80,0,0],[2.6,40,0,0],[3,12,0,0]] } },

  // ---------------------------------------------------------------- gala
  // cowering on the floor, arms wrapped over the head
  guestCower: { duration: 1.2, loop: true, rootY: [[0,-0.62],[0.6,-0.63],[1.2,-0.62]], flatFoot: true, keys: {
    pelvis:[[0,20,0,0]], spine:[[0,-35,0,0],[0.3,-36,0,1],[0.6,-35,0,0],[0.9,-36,0,-1],[1.2,-35,0,0]], chest:[[0,-25,0,0]], head:[[0,-40,0,0],[0.6,-38,4,0],[1.2,-40,0,0]],
    thighL:[[0,120,0,-6]], thighR:[[0,120,0,6]], shinL:[[0,-140,0,0]], shinR:[[0,-140,0,0]],
    upperArmL:[[0,140,0,-25],[0.6,142,0,-24],[1.2,140,0,-25]], upperArmR:[[0,140,0,25],[0.6,138,0,26],[1.2,140,0,25]],
    foreArmL:[[0,135,0,0]], foreArmR:[[0,135,0,0]] } },
  // a startled flinch: shoulders up, head down and turned, a half-step back
  guestFlinch: { duration: 0.7, loop: false, layer: 'full', flatFoot: true, rootZ: [[0,0],[0.25,0.18],[0.7,0.22]], rootY: [[0,0],[0.2,-0.08],[0.7,-0.04]], keys: {
    spine:[[0,0,0,0],[0.2,-16,0,0],[0.7,-10,0,0]], chest:[[0,0,0,0],[0.15,-12,8,0],[0.7,-6,4,0]], head:[[0,0,0,0],[0.15,-20,25,0],[0.7,-12,15,0]],
    upperArmL:[[0,2,0,-8],[0.15,80,0,-30],[0.7,60,0,-25]], foreArmL:[[0,12,0,0],[0.15,120,0,0],[0.7,110,0,0]],
    upperArmR:[[0,2,0,8],[0.15,80,0,30],[0.7,60,0,25]], foreArmR:[[0,12,0,0],[0.15,120,0,0],[0.7,110,0,0]],
    thighL:[[0,0,0,0],[0.2,15,0,0],[0.7,8,0,0]], thighR:[[0,0,0,0],[0.2,-10,0,0],[0.7,-6,0,0]],
    shinL:[[0,0,0,0],[0.2,-25,0,0],[0.7,-12,0,0]], shinR:[[0,0,0,0],[0.2,-10,0,0],[0.7,-6,0,0]] } },
  // waiting staff kneel with their hands clasped behind the neck, head bowed lower than the guests'
  staffKneel: { duration: 3.4, loop: true, rootY: [[0,-0.42]], flatFoot: true, keys: {
    spine:[[0,-12,0,0],[1.7,-13,0,0],[3.4,-12,0,0]], head:[[0,-28,0,0],[1.7,-26,-5,0],[3.4,-28,0,0]],
    thighL:[[0,0,0,-6]], thighR:[[0,0,0,6]], shinL:[[0,-92,0,0]], shinR:[[0,-92,0,0]],
    // hands up beside the head, palms out, elbows bent (the forearm limit, Z 100, kept the old Z 135 from folding)
    upperArmL:[[0,15,0,-96],[1.7,15,0,-99],[3.4,15,0,-96]], upperArmR:[[0,15,0,96],[1.7,15,0,99],[3.4,15,0,96]],
    foreArmL:[[0,10,0,-86]], foreArmR:[[0,10,0,86]], handL:[[0,-10,0,0]], handR:[[0,-10,0,0]] } },
  // Marsh's toast: a glass raised in the right hand, the left hand open to the room
  marshStage: { duration: 5.0, loop: true, flatFoot: true, keys: {
    spine:[[0,2,0,0]], chest:[[0,3,-6,0],[2.5,3,6,0],[5,3,-6,0]], head:[[0,-2,-12,0],[1.6,0,10,0],[3.4,-2,-4,0],[5,-2,-12,0]],
    // the flute held at the chest, raised to eye height in front of her for the toast, held, then lowered; the left
    // hand gestures loosely at the waist as she speaks
    upperArmR:[[0,18,0,14],[1.0,22,0,14],[1.8,74,0,16],[3.4,76,0,16],[4.2,24,0,14],[5,18,0,14]],
    foreArmR:[[0,105,0,0],[1.0,100,0,0],[1.8,88,0,0],[3.4,90,0,0],[4.2,100,0,0],[5,105,0,0]], handR:[[0,-10,0,0]],
    upperArmL:[[0,10,0,-10],[1.4,16,0,-14],[2.8,12,0,-11],[4.2,18,0,-15],[5,10,0,-10]],
    foreArmL:[[0,55,0,0],[1.4,72,0,0],[2.8,60,0,0],[4.2,75,0,0],[5,55,0,0]], handL:[[0,-15,0,-10],[1.4,-25,0,-15],[5,-15,0,-10]],
    thighL:[[0,2,0,-3]], thighR:[[0,-1,0,3]], shinL:[[0,-4,0,0]], shinR:[[0,-2,0,0]] } },
  // a guest standing with a champagne flute at chest height, chatting
  guestChat: { duration: 5.0, loop: true, flatFoot: true, keys: {
    spine:[[0,-1,0,0]], chest:[[0,0,-4,0],[2.5,1,5,0],[5,0,-4,0]], head:[[0,-4,-15,0],[1.5,-2,10,0],[3.5,-6,-5,0],[5,-4,-15,0]],
    upperArmR:[[0,25,0,14],[2.5,28,0,15],[5,25,0,14]], foreArmR:[[0,105,0,0],[1.2,112,0,0],[2.5,105,0,0],[5,105,0,0]], handR:[[0,-10,0,0]],
    upperArmL:[[0,4,0,-8],[2,10,0,-10],[3,4,0,-8]], foreArmL:[[0,14,0,0],[2,40,0,0],[3,14,0,0]],
    thighL:[[0,2,0,-3]], thighR:[[0,-1,0,3]], shinL:[[0,-4,0,0]], shinR:[[0,-2,0,0]] } },
  // raising the glass for the toast
  guestToast: { duration: 2.0, loop: false, layer: 'upper', events: [[0.9,'toast']], keys: {
    upperArmR:[[0,25,0,14],[0.8,74,0,16],[1.4,76,0,16],[2,25,0,14]], foreArmR:[[0,105,0,0],[0.8,90,0,0],[1.4,88,0,0],[2,105,0,0]],
    head:[[0,-4,0,0],[0.9,4,0,0],[2,-4,0,0]] } },
  // the waiter's tray carry: the left forearm level in front of the ribs, palm up under the tray (a prop on the
  // chest joint, see cutscenes.js), the right arm relaxed at the side
  staffTray: { duration: 4.0, loop: true, flatFoot: true, keys: {
    spine:[[0,1,0,0]], chest:[[0,2,0,0],[2,2,-3,0],[4,2,0,0]], head:[[0,-6,0,0],[2,-4,12,0],[4,-6,0,0]],
    upperArmL:[[0,12,0,-14],[2,13,0,-15],[4,12,0,-14]], foreArmL:[[0,92,0,0],[2,94,0,0],[4,92,0,0]], handL:[[0,0,-80,0]],
    upperArmR:[[0,4,0,8],[2,6,0,9],[4,4,0,8]], foreArmR:[[0,16,0,0]],
    thighL:[[0,2,0,-3]], thighR:[[0,-1,0,3]], shinL:[[0,-4,0,0]], shinR:[[0,-2,0,0]] } },
  // a couple dancing (both partners play it, one mirrored): a slow box step in 3/4
  waltzStep: { duration: 1.96, loop: true, speed: 0.4, events: [[0,'stepL'],[0.65,'stepR'],[1.31,'stepL']], flatFoot: true, keys: {
    pelvis:[[0,0,-6,0],[0.98,0,6,0],[1.96,0,-6,0]], chest:[[0,0,8,0],[0.98,0,-8,0],[1.96,0,8,0]], head:[[0,-2,-20,0]],
    thighL:[[0,18,0,-4],[0.65,-6,0,-8],[1.31,6,0,-2],[1.96,18,0,-4]], shinL:[[0,-4,0,0],[0.33,-20,0,0],[0.65,-4,0,0],[1.96,-4,0,0]],
    thighR:[[0,-6,0,4],[0.65,12,0,8],[1.31,-4,0,2],[1.96,-6,0,4]], shinR:[[0,-4,0,0],[0.98,-22,0,0],[1.31,-4,0,0],[1.96,-4,0,0]],
    upperArmL:[[0,60,0,-40]], foreArmL:[[0,70,0,0]], upperArmR:[[0,35,0,30]], foreArmR:[[0,40,0,0]] } },

  // ---------------------------------------------------------------- enemies
  lmgWalk: { duration: 1.2, loop: true, speed: 1.2, armed: true, events: [[0,'stepL'],[0.6,'stepR']], rootY: [[0,-0.03],[0.3,0],[0.6,-0.03],[0.9,0],[1.2,-0.03]], keys: {
    spine:[[0,-8,0,0]], chest:[[0,-4,-3,0],[0.6,-4,3,0],[1.2,-4,-3,0]], head:[[0,4,0,0]],
    thighL:[[0,24,0,-4],[0.3,4,0,-4],[0.6,-12,0,-4],[0.9,16,0,-4],[1.2,24,0,-4]], shinL:[[0,-8,0,0],[0.3,-14,0,0],[0.6,-30,0,0],[0.9,-60,0,0],[1.2,-8,0,0]],
    thighR:[[0,-12,0,4],[0.3,16,0,4],[0.6,24,0,4],[0.9,4,0,4],[1.2,-12,0,4]], shinR:[[0,-30,0,0],[0.3,-60,0,0],[0.6,-8,0,0],[0.9,-14,0,0],[1.2,-30,0,0]],
    upperArmL:[[0,40,0,-15]], foreArmL:[[0,60,0,0]], upperArmR:[[0,20,0,25]], foreArmR:[[0,90,0,0]] } },
  // hip-braced bursts: the gun bucks the chest and shoulders
  lmgFire: { duration: 0.24, loop: true, armed: true, keys: {
    spine:[[0,-10,0,0],[0.06,-6,0,0],[0.24,-10,0,0]], chest:[[0,-6,0,0],[0.05,-2,2,0],[0.12,-5,-1,0],[0.24,-6,0,0]],
    head:[[0,4,0,0],[0.05,6,0,0],[0.24,4,0,0]], thighL:[[0,18,0,-6]], thighR:[[0,-10,0,6]], shinL:[[0,-20,0,0]], shinR:[[0,-8,0,0]] } },
  // a slow left-right sweep with the weapon light, weapon up
  weaponLightSweep: { duration: 4.0, loop: true, layer: 'upper', armed: true, keys: {
    spine:[[0,-4,0,0]], chest:[[0,-2,-22,0],[2,-2,22,0],[4,-2,-22,0]], head:[[0,-2,-26,0],[2,-2,26,0],[4,-2,-26,0]] } },
  // a sentry hears rotors and looks up, a hand shielding the eyes from the rain
  sentryLookUp: { duration: 2.0, loop: true, layer: 'upper', keys: {
    spine:[[0,6,0,0]], chest:[[0,8,0,0],[1,10,6,0],[2,8,0,0]], neck:[[0,15,0,0]], head:[[0,28,0,0],[1,30,-12,0],[2,28,0,0]],
    upperArmL:[[0,140,0,-20]], foreArmL:[[0,110,0,0]], handL:[[0,20,0,0]] } },
  drillTechSurrender: { duration: 2.4, loop: true, rootY: [[0,0],[1.2,-0.02],[2.4,0]], flatFoot: true, keys: {
    spine:[[0,-6,0,0]], chest:[[0,-4,0,0],[0.3,-6,0,0],[0.6,-4,0,0]], head:[[0,-14,0,0],[0.8,-12,15,0],[1.6,-14,-12,0],[2.4,-14,0,0]],
    upperArmL:[[0,20,0,-150],[1.2,22,0,-155],[2.4,20,0,-150]], upperArmR:[[0,20,0,150],[1.2,22,0,155],[2.4,20,0,150]],
    foreArmL:[[0,20,0,-20]], foreArmR:[[0,20,0,20]], handL:[[0,-20,0,0]], handR:[[0,-20,0,0]],
    thighL:[[0,4,0,-4]], thighR:[[0,-2,0,4]], shinL:[[0,-8,0,0]], shinR:[[0,-4,0,0]] } },

  // the crew chief kneels in the low cabin (1.4 m under the roof): right knee down, left hand on the raised knee
  chiefKneel: { duration: 4.0, loop: true, rootY: [[0,-0.45]], keys: {
    spine:[[0,-8,0,0]], chest:[[0,-2,0,0],[2,-3,0,0],[4,-2,0,0]], head:[[0,-6,0,0],[2,-4,10,0],[4,-6,0,0]],
    thighL:[[0,90,0,-6]], shinL:[[0,-90,0,0]], footL:[[0,0,0,0]], thighR:[[0,0,0,6]], shinR:[[0,-90,0,0]], footR:[[0,30,0,0]],
    upperArmL:[[0,35,0,-10]], foreArmL:[[0,55,0,0]], handL:[[0,-10,0,0]], upperArmR:[[0,10,0,12]], foreArmR:[[0,30,0,0]] } },

  // ---------------------------------------------------------------- Rook and Marsh
  // Marsh at the end: kneeling upright on the deck, the foil blanket clutched closed at her chest, head bowed, breathing
  marshBlanket: { duration: 4.0, loop: true, rootY: [[0,-0.42],[2,-0.43],[4,-0.42]], flatFoot: true, keys: {
    spine:[[0,-6,0,0],[2,-7,0,0],[4,-6,0,0]], chest:[[0,-4,0,0],[2,-2,0,0],[4,-4,0,0]], head:[[0,-16,0,0],[2,-13,4,0],[4,-16,0,0]],
    thighL:[[0,0,0,-6]], thighR:[[0,0,0,6]], shinL:[[0,-92,0,0]], shinR:[[0,-92,0,0]],
    upperArmL:[[0,6,0,10]], upperArmR:[[0,6,0,-10]], foreArmL:[[0,128,-34,0]], foreArmR:[[0,128,34,0]], handL:[[0,-10,0,0]], handR:[[0,-10,0,0]] } },
  // Rook walks at 1.1 m/s, left hand gripping Marsh's right upper arm, the pistol forward in the right
  rookDrag: { duration: 1.1, loop: true, speed: 1.1, events: [[0,'stepL'],[0.55,'stepR']], rootY: [[0,-0.01],[0.27,0.015],[0.55,-0.01],[0.82,0.015],[1.1,-0.01]], keys: {
    pelvis:[[0,0,4,0],[0.55,0,-4,0],[1.1,0,4,0]], spine:[[0,-4,0,0]], chest:[[0,-2,18,0]], head:[[0,0,-16,0],[0.55,2,-10,0],[1.1,0,-16,0]],
    thighL:[[0,24,0,0],[0.28,4,0,0],[0.55,-14,0,0],[0.82,10,0,0],[1.1,24,0,0]], shinL:[[0,-4,0,0],[0.28,-10,0,0],[0.55,-25,0,0],[0.7,-58,0,0],[1.1,-4,0,0]],
    thighR:[[0,-14,0,0],[0.27,10,0,0],[0.55,24,0,0],[0.83,4,0,0],[1.1,-14,0,0]], shinR:[[0,-25,0,0],[0.15,-58,0,0],[0.55,-4,0,0],[0.83,-10,0,0],[1.1,-25,0,0]],
    upperArmL:[[0,45,-10,-30]], foreArmL:[[0,50,0,0]], handL:[[0,0,0,-30]],
    upperArmR:[[0,80,0,6]], foreArmR:[[0,10,0,0]], handR:[[0,-5,0,0]] } },
  // Marsh walks half a step ahead using the walk at 0.9x, spine X -15 and upper arms X +40 (raised, protesting)
  marshDragged: { duration: 1.11, loop: true, speed: 1.1, events: [[0,'stepL'],[0.555,'stepR']], rootY: [[0,-0.005],[0.33,0.02],[0.555,-0.005],[0.89,0.02],[1.11,-0.005]], keys: {
    pelvis:[[0,0,4,0],[0.555,0,-4,0],[1.11,0,4,0]], spine:[[0,-15,0,0]], chest:[[0,-4,-6,0],[0.555,-4,6,0],[1.11,-4,-6,0]], head:[[0,6,20,0],[0.6,8,26,0],[1.11,6,20,0]],
    thighL:[[0,22,0,0],[0.3,5,0,0],[0.555,-12,0,0],[0.8,8,0,0],[1.11,22,0,0]], shinL:[[0,-4,0,0],[0.3,-8,0,0],[0.555,-12,0,0],[0.72,-58,0,0],[1.11,-4,0,0]],
    thighR:[[0,-12,0,0],[0.25,8,0,0],[0.555,22,0,0],[0.85,5,0,0],[1.11,-12,0,0]], shinR:[[0,-12,0,0],[0.17,-58,0,0],[0.555,-4,0,0],[0.85,-8,0,0],[1.11,-12,0,0]],
    upperArmL:[[0,40,0,-12]], foreArmL:[[0,70,0,0]], upperArmR:[[0,40,0,20]], foreArmR:[[0,60,0,0]] } },
  // Rook climbs into the Corsair's door: a long step up, a hand to the grab handle, a pull
  rookBoard: { duration: 1.4, loop: false, layer: 'full', events: [[1.0,'aboard']], rootY: [[0,0],[0.5,0.25],[1.0,0.55],[1.4,0.6]], rootZ: [[0,0],[0.5,-0.3],[1.0,-0.7],[1.4,-0.8]], keys: {
    spine:[[0,-6,0,0],[0.5,-20,0,0],[1.0,-10,0,0],[1.4,-4,0,0]], head:[[0,-4,0,0],[0.5,-10,0,0],[1.4,-2,0,0]],
    thighL:[[0,0,0,0],[0.3,80,0,0],[0.6,50,0,0],[1.0,10,0,0],[1.4,0,0,0]], shinL:[[0,0,0,0],[0.3,-90,0,0],[0.6,-60,0,0],[1.0,-10,0,0],[1.4,0,0,0]],
    thighR:[[0,0,0,0],[0.6,-20,0,0],[1.0,40,0,0],[1.4,0,0,0]], shinR:[[0,0,0,0],[0.6,-30,0,0],[1.0,-80,0,0],[1.4,0,0,0]],
    upperArmL:[[0,10,0,-8],[0.4,150,0,-10],[1.0,100,0,-10],[1.4,20,0,-8]], foreArmL:[[0,10,0,0],[0.4,30,0,0],[1.0,80,0,0],[1.4,20,0,0]] } },
  // face down on the deck (as the crawl), wrists pulled behind the back for the cuffs
  rookArrested: { duration: 3.0, loop: true, rootRot: [[0,-90,0,0]], rootY: [[0,-0.79],[1.5,-0.785],[3,-0.79]], keys: {
    head:[[0,40,-30,0],[1.5,42,-28,0],[3,40,-30,0]], spine:[[0,4,0,0]],
    upperArmL:[[0,-60,0,-20]], foreArmL:[[0,110,0,30]], upperArmR:[[0,-60,0,20]], foreArmR:[[0,110,0,-30]],
    thighL:[[0,0,0,-8]], thighR:[[0,0,0,8]], shinL:[[0,-6,0,0]], shinR:[[0,-8,0,0]], footL:[[0,60,0,0]], footR:[[0,60,0,0]] } },

  // ---------------------------------------------------------------- the helipad's safety net
  // 0.35 s over the rim, arms thrown out, on to hands and knees in the mesh; then 2 s back on to the deck: reach up to
  // the rim, pull, a knee up on to the deck, push up and stand (the net state moves the root from the net to the deck)
  netClimb: { duration: 2.35, loop: false, rootY: [[0,0],[0.35,-0.5],[0.9,-0.48],[1.5,-0.4],[2.0,-0.16],[2.35,0]], keys: {
    spine:[[0,-10,0,0],[0.35,-65,0,0],[0.9,-35,0,0],[1.5,-38,0,0],[2.0,-14,0,0],[2.35,0,0,0]],
    head:[[0,-20,0,0],[0.35,25,0,0],[0.9,-5,0,0],[1.5,10,0,0],[2.0,-4,0,0],[2.35,0,0,0]],
    thighL:[[0,35,0,-10],[0.35,10,0,-6],[0.9,10,0,-6],[1.5,105,0,-4],[2.0,45,0,0],[2.35,0,0,0]],
    shinL:[[0,-50,0,0],[0.35,-95,0,0],[0.9,-95,0,0],[1.5,-115,0,0],[2.0,-60,0,0],[2.35,0,0,0]],
    thighR:[[0,45,0,10],[0.35,10,0,6],[0.9,10,0,6],[1.5,20,0,4],[2.0,35,0,0],[2.35,0,0,0]],
    shinR:[[0,-60,0,0],[0.35,-95,0,0],[0.9,-95,0,0],[1.5,-80,0,0],[2.0,-55,0,0],[2.35,0,0,0]],
    upperArmL:[[0,60,0,-60],[0.35,80,0,-12],[0.9,135,0,-10],[1.5,60,0,-12],[2.0,20,0,-8],[2.35,0,0,0]],
    foreArmL:[[0,10,0,0],[0.35,20,0,0],[0.9,25,0,0],[1.5,70,0,0],[2.0,30,0,0],[2.35,0,0,0]],
    upperArmR:[[0,60,0,60],[0.35,80,0,12],[0.9,140,0,10],[1.5,60,0,12],[2.0,20,0,8],[2.35,0,0,0]],
    foreArmR:[[0,10,0,0],[0.35,20,0,0],[0.9,25,0,0],[1.5,70,0,0],[2.0,30,0,0],[2.35,0,0,0]] } }
};

// The door haul from the knee: doorSlide's spine, chest, head and arms on the upper layer, over chiefKneel's legs
const UPPER_BODY = new Set(['spine', 'chest', 'neck', 'head', 'shoulderL', 'upperArmL', 'foreArmL', 'handL', 'shoulderR', 'upperArmR', 'foreArmR', 'handR']);
HIGHWIRE_CLIPS.doorSlideKneel = Object.assign({}, HIGHWIRE_CLIPS.doorSlide, {
  layer: 'upper', flatFoot: false,
  keys: Object.fromEntries(Object.entries(HIGHWIRE_CLIPS.doorSlide.keys).filter(([j]) => UPPER_BODY.has(j)))
});

// Seated on the bench with the rifle in both hands (the briefing's magazine check over it)
HIGHWIRE_CLIPS.sitHeliArmed = Object.assign({}, HIGHWIRE_CLIPS.sitHeli, { armed: true });
