// Mission 2's event-bus listeners: registered under the 'highwire' scope (so they only hear Operation Highwire) and
// remembered, so the mission removes every one of them when it is disposed.
import { G } from '../../state.js';

const offs = [];
/** Listen to a bus event while Mission 2 is the active mission. */
export function hwOn(name, fn) {
  const off = G.bus.withScope('highwire', () => G.bus.on(name, fn));
  offs.push(off);
  return off;
}
/** Remove every Mission 2 listener. */
export function hwOffAll() { for (const off of offs.splice(0)) off(); }
