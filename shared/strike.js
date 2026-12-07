import { resolveArm } from './rig.js';

export const HEAVY_HOLD_MS = 230;
export const CHARGE_TELL_MS = 120;

export const STRIKES = {
  light: { damage: { body: 7, head: 10 }, recovery: 18, windup: { body: 5, head: 7 }, guardCost: 18, breakDamage: 4, force: 0.72, mobility: 0.86 },
  standard: { damage: { body: 10, head: 14 }, recovery: 24, windup: { body: 7, head: 9 }, guardCost: 28, breakDamage: 5, force: 1, mobility: 0.72 },
  heavy: { damage: { body: 16, head: 21 }, recovery: 34, windup: { body: 8, head: 10 }, guardCost: 40, breakDamage: 7, force: 1.25, mobility: 0.51 },
};

export function strikeProfile(strength) {
  return Object.hasOwn(STRIKES, strength) ? STRIKES[strength] : STRIKES.standard;
}

export function keyboardStrength(heldMs) {
  return heldMs >= HEAVY_HOLD_MS ? 'heavy' : 'light';
}

export function trackedStrength(trace, sampleMs) {
  if (!Array.isArray(trace) || trace.length !== 2 || !Number.isFinite(sampleMs)
    || sampleMs < 10 || sampleMs > 115) return 'light';
  const from = resolveArm(trace[0])?.wrist;
  const to = resolveArm(trace[1])?.wrist;
  if (!from || !to) return 'light';
  const forward = to.z - from.z;
  const speed = forward * 1000 / sampleMs;
  if (forward > 0.74) return 'light';
  if (speed >= 5.3) return 'heavy';
  return speed >= 2.7 ? 'standard' : 'light';
}
