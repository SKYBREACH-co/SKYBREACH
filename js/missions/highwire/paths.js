// Helicopter flight paths (Tower Frame): Catmull-Rom control points for the briefing flight from Port Calder Air
// Station to Halcyon Tower, the orbits, the hover points, the Corsair's arrival out of the storm and its crash.
// Orbits are circles about the tower's axis: angle a measured anticlockwise seen from above from +X (east), so a
// point is (r cos a, y, -r sin a).
import * as THREE from 'three';
import { HW } from './config.js';

const S = HW.frame.STREET_Y;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/**
 * Port Calder Air Station: the apron by the harbour, south-west of the tower. Its station frame has the origin on
 * Wraith 1's pad and is turned by `yaw` so both helicopters face -Z, towards Halcyon Tower (+X to their right).
 */
const ORIGIN = V(-1050, S, 560);
const STATION_YAW = Math.atan2(ORIGIN.x, ORIGIN.z);   // the nose (-sin yaw, -cos yaw) points at the tower
const _c = Math.cos(STATION_YAW), _s = Math.sin(STATION_YAW);
/** A point in the station frame to the Tower Frame. */
export function stationPoint(x, y, z, out = new THREE.Vector3()) { return out.set(ORIGIN.x + x * _c + z * _s, ORIGIN.y + y, ORIGIN.z - x * _s + z * _c); }
/** A Tower Frame point to the station frame. */
export function toStation(p, out = new THREE.Vector3()) { const x = p.x - ORIGIN.x, z = p.z - ORIGIN.z; return out.set(x * _c - z * _s, p.y - ORIGIN.y, x * _s + z * _c); }
export const AIR_STATION = {
  origin: ORIGIN,
  yaw: STATION_YAW,
  pads: { wraith1: stationPoint(...HW.lobby.PADS.wraith1).setY(S + 0.2), wraith2: stationPoint(...HW.lobby.PADS.wraith2).setY(S + 0.2) }
};

/** Where the briefing flight joins the overwatch orbit (south-west of the tower). */
export const ORBIT_ENTRY_ANGLE = Math.PI * 1.25;
export function orbitPoint(a, r, y, out = new THREE.Vector3()) { return out.set(Math.cos(a) * r, y, -Math.sin(a) * r); }

/** The briefing flight: lift-off, a low run between the towers, then up to the overwatch orbit. */
export function briefingFlight(pad = AIR_STATION.pads.wraith1, lateral = 0) {
  const O = HW.heli.ORBIT;
  const entry = orbitPoint(ORBIT_ENTRY_ANGLE, O.r, O.y);
  const side = (p) => p.clone().add(V(lateral * 0.7, 0, lateral * 0.7));
  return new THREE.CatmullRomCurve3([
    pad.clone(),
    V(pad.x, pad.y + 18, pad.z),
    side(V(pad.x + 120, S + 70, pad.z - 70)),
    side(V(-760, S + 110, 360)),
    side(V(-560, S + 120, 250)),
    side(V(-420, S + 130, 140)),
    side(V(-300, S + 150, 40)),            // between the city towers, below their tops
    side(V(-250, -110, -60)),
    side(V(-205, -40, -40)),               // past the north-west neighbour's flank
    side(V(-160, 10, 20)),
    entry,
    orbitPoint(ORBIT_ENTRY_ANGLE + 0.12, O.r, O.y)
  ], false, 'catmullrom', 0.5);
}
/** Wraith 2 flies the same corridor, 40 m behind and to the side. */
export function briefingFlight2() { return briefingFlight(AIR_STATION.pads.wraith2, 18); }

/** From the end of the overwatch orbit to the hover over the helipad (flare at the end). */
export function approachToHover(from) {
  const h = V(...HW.tower.HOVER);
  const dir = from.clone().setY(0).normalize();
  return new THREE.CatmullRomCurve3([from.clone(), from.clone().multiplyScalar(0.6).setY(from.y - 6), dir.clone().multiplyScalar(30).setY(h.y + 8), h.clone()], false, 'catmullrom', 0.5);
}

/** The Corsair's arrival: down out of the storm from the north to its hover 3 m above the pad. */
export function corsairArrival() {
  const h = V(...HW.heli.CORSAIR_HOVER);
  return new THREE.CatmullRomCurve3([V(60, 160, -700), V(30, 95, -380), V(12, 45, -150), V(4, 18, -40), h.clone()], false, 'catmullrom', 0.5);
}

/** The crash: from wherever the tail rotor failed, a precomputed fall to the pad's east edge, impact at 2.5 s. */
export function corsairCrash(from) {
  const rest = V(...HW.heli.CRASH.rest);
  return new THREE.CatmullRomCurve3([
    from.clone(),
    from.clone().add(V(2.5, -1.5, 2.0)),
    from.clone().lerp(rest, 0.55).add(V(1.5, 2.5, -1)),
    rest.clone().add(V(0.5, 1.2, 0)),
    rest.clone()
  ], false, 'catmullrom', 0.5);
}

/** Wraith 1's landing beside the wreck for the extraction (west side of the pad, facing north). */
export const EXTRACTION_LAND = { from: V(-60, 40, 60), at: V(-4.5, HW.tower.PAD.y, -1), yaw: 0 };
export function extractionLanding() {
  const E = EXTRACTION_LAND;
  return new THREE.CatmullRomCurve3([E.from.clone(), V(-30, 25, 30), V(-10, 12, 6), E.at.clone().add(V(0, 3, 0)), E.at.clone()], false, 'catmullrom', 0.5);
}
