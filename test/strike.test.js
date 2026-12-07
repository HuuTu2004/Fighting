import assert from 'node:assert/strict';
import test from 'node:test';
import { HEAVY_HOLD_MS, keyboardStrength, trackedStrength } from '../shared/strike.js';

function arm(depth, side = 0) {
  return [0, 0, 0, side / 1.8, 0, depth / 2.78, side / 0.9, 0, depth / 1.39];
}

test('keyboard hold has a fixed threshold and caps at heavy', () => {
  assert.equal(keyboardStrength(10), 'light');
  assert.equal(keyboardStrength(HEAVY_HOLD_MS - 1), 'light');
  assert.equal(keyboardStrength(HEAVY_HOLD_MS), 'heavy');
  assert.equal(keyboardStrength(5000), 'heavy');
});

test('the same forward sweep rates light, standard or heavy by capture interval', () => {
  const trace = [arm(0.28), arm(0.62)];
  assert.equal(trackedStrength(trace, 40), 'heavy');
  assert.equal(trackedStrength(trace, 12), 'heavy');
  assert.equal(trackedStrength(trace, 80), 'standard');
  assert.equal(trackedStrength([arm(0.28), arm(0.35)], 45), 'light');
});

test('missing, stale, lateral and implausibly fast motion do not award extra damage', () => {
  assert.equal(trackedStrength(null, 30), 'light');
  assert.equal(trackedStrength([arm(0.28), arm(0.62)], 200), 'light');
  assert.equal(trackedStrength([arm(0.52), arm(0.52, 0.34)], 35), 'light');
  assert.equal(trackedStrength([arm(0.28), arm(1.18)], 22), 'light');
});
