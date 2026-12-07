import assert from 'node:assert/strict';
import test from 'node:test';
import { ATTACK_TICKS, MIN_GAP, RING_EDGE, TICK_RATE, gloveOffset, makeRound, neutralInput,
  stepRound, worldPoint } from '../shared/game.js';

const neutral = neutralInput();
const advance = { ...neutral, z: 1 };
const retreat = { ...neutral, z: -1 };
const guard = { ...neutral, guard: true };
const attack = { ...neutral, attack: 'left' };

function ticks(round, count, a = neutral, b = neutral) {
  for (let tick = 0; tick < count; tick += 1) stepRound(round, [a, b]);
}

function distance(round, gap = MIN_GAP) {
  const [a, b] = round.fighters;
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= gap - 1e-8);
  for (const fighter of [a, b]) {
    assert.ok(Math.abs(fighter.x) <= RING_EDGE + 1e-8);
    assert.ok(Math.abs(fighter.z) <= RING_EDGE + 1e-8);
  }
}

test('moving into a stationary fighter stops without dragging them across the ring', () => {
  const round = makeRound();
  const original = round.fighters[1].z;
  ticks(round, 120, advance);
  distance(round);
  assert.equal(round.fighters[1].z, original);
});

test('body contact remains separated when advancing into a rival pinned at a corner', () => {
  const round = makeRound();
  Object.assign(round.fighters[0], { x: 2.55, z: 2.55, angle: Math.PI / 4 });
  Object.assign(round.fighters[1], { x: RING_EDGE, z: RING_EDGE, angle: 5 * Math.PI / 4 });
  for (let tick = 0; tick < 90; tick += 1) {
    stepRound(round, [advance, retreat]);
    distance(round);
  }
  assert.equal(round.fighters[1].z, RING_EDGE);
});

test('one clean contact consumes the attack and produces a short stagger and recoil', () => {
  const round = makeRound();
  stepRound(round, [attack, neutral]);
  ticks(round, 9);
  const contact = round.impacts[1];
  assert.equal(contact.kind, 'hit');
  assert.equal(contact.zone, 'body');
  assert.equal(round.fighters[1].hp, 90);
  assert.ok(round.fighters[1].recoilZ > 0);
  assert.ok(round.fighters[1].stunUntil > round.tick);
  ticks(round, ATTACK_TICKS + 10);
  assert.equal(round.fighters[1].hp, 90);
  assert.equal(round.impacts[1], contact);
  assert.ok(round.fighters[1].z > 0.65);
});

test('guard takes contact before the body and applies reduced damage and push', () => {
  const round = makeRound();
  stepRound(round, [attack, guard]);
  ticks(round, 10, neutral, guard);
  assert.equal(round.impacts[1].kind, 'block');
  assert.equal(round.fighters[1].hp, 99);
  assert.equal(round.fighters[1].guardMeter, 72);
  assert.equal(round.fighters[1].stunUntil, 0);
  assert.ok(round.fighters[1].z > 0.65 && round.fighters[1].z < 0.71);
});

test('stepping back before contact makes an attack miss', () => {
  const round = makeRound();
  round.fighters[1].z = 0.96;
  stepRound(round, [attack, retreat]);
  ticks(round, ATTACK_TICKS, neutral, retreat);
  assert.equal(round.fighters[1].hp, 100);
  assert.equal(round.impacts[1], null);
});

test('stepping into range during the active part of a swing scores exactly once', () => {
  const round = makeRound();
  round.fighters[1].z = 1.1;
  stepRound(round, [attack, advance]);
  ticks(round, ATTACK_TICKS, neutral, advance);
  assert.equal(round.impacts[1].kind, 'hit');
  assert.equal(round.fighters[1].hp, 90);
});

test('swept contact catches a fast crossing with both endpoints outside the torso', () => {
  const round = makeRound();
  const [attacker, target] = round.fighters;
  round.tick = 6;
  target.x = -1.15;
  target.recoilX = 2.30 * TICK_RATE;
  attacker.angle = Math.atan2(target.x - attacker.x, target.z - attacker.z);
  target.angle = attacker.angle + Math.PI;
  attacker.hand = 'left';

  const clearance = (age) => {
    const glove = worldPoint(attacker, gloveOffset('left', age));
    const torso = worldPoint(target, { x: 0, y: 1.36, z: 0.06 });
    return Math.hypot(glove.x - torso.x, glove.y - torso.y, glove.z - torso.z);
  };
  assert.ok(clearance(6) > 0.43);
  stepRound(round, [neutral, neutral]);
  assert.ok(clearance(7) > 0.43);
  assert.equal(round.impacts[1].zone, 'body');
  assert.ok(round.impacts[1].age > 6 && round.impacts[1].age < 7);
});

test('clean contact interrupts a later swing during its startup', () => {
  const round = makeRound();
  stepRound(round, [attack, neutral]);
  ticks(round, 4);
  stepRound(round, [neutral, attack]);
  ticks(round, ATTACK_TICKS);
  assert.equal(round.impacts[1].kind, 'hit');
  assert.equal(round.impacts[0], null);
});

test('simultaneous knockout is a draw and no further step changes it', () => {
  const round = makeRound();
  round.fighters.forEach((fighter) => { fighter.hp = 10; });
  stepRound(round, [attack, attack]);
  ticks(round, 15);
  assert.equal(round.winner, 'draw');
  assert.equal(round.impacts[0].tick, round.impacts[1].tick);
  assert.deepEqual(round.fighters.map((fighter) => fighter.hp), [0, 0]);
});

test('a clean high shot reaches the head later and costs more HP', () => {
  const body = makeRound();
  const high = makeRound();
  stepRound(body, [attack, neutral]);
  stepRound(high, [{ ...attack, aim: 'head' }, neutral]);
  ticks(body, 15);
  ticks(high, 15);
  assert.equal(high.impacts[1].zone, 'head');
  assert.equal(high.impacts[1].damage, 14);
  assert.ok(high.impacts[1].tick > body.impacts[1].tick);
  assert.equal(high.fighters[1].hp, 86);
});

function observedArm(x, y, depth) {
  const side = Math.sign(x);
  return [side * 0.35, 0, 0, side * 0.3, -0.15, depth * 0.47 / 1.39,
    x / 0.9, (y - 1.45) / 0.9, depth / 1.39];
}

test('webcam punches hit only along the observed glove sweep', () => {
  const hit = makeRound();
  const miss = makeRound();
  const before = observedArm(0.13, 1.42, 0.28);
  const reaching = observedArm(0.13, 1.42, 1.22);
  const short = observedArm(0.13, 1.42, 0.47);
  stepRound(hit, [{ ...attack, rig: [reaching, null], trace: [before, reaching] }, neutral]);
  stepRound(miss, [{ ...attack, rig: [short, null], trace: [before, short] }, neutral]);
  ticks(miss, ATTACK_TICKS, { ...neutral, rig: [short, null] });
  assert.equal(hit.impacts[1].zone, 'body');
  assert.equal(hit.impacts[1].tick, 1);
  assert.equal(miss.impacts[1], null);
});

test('a webcam guard blocks at the actual glove position', () => {
  const block = makeRound();
  const exposed = makeRound();
  const before = observedArm(0.13, 1.42, 0.28);
  const after = observedArm(0.13, 1.42, 1.22);
  const punch = { ...attack, rig: [after, null], trace: [before, after] };
  const guarded = { ...guard, guardTracked: true };
  stepRound(block, [punch, { ...guarded, rig: [null, observedArm(-0.13, 1.42, 0.44)] }]);
  stepRound(exposed, [punch, { ...guarded, rig: [null, observedArm(-0.67, 1.42, 0.44)] }]);
  assert.equal(block.impacts[1].kind, 'block');
  assert.equal(exposed.impacts[1].kind, 'hit');
});

test('four consecutive blocks break guard and expose the fighter until recovery', () => {
  const round = makeRound();
  const defender = round.fighters[1];
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    stepRound(round, [{ ...advance, attack: 'left' }, guard]);
    ticks(round, ATTACK_TICKS - 1, advance, guard);
    assert.equal(round.impacts[1].kind, attempt < 4 ? 'block' : 'break');
  }
  assert.equal(defender.hp, 92);
  assert.equal(defender.guardMeter, 0);
  assert.equal(defender.guard, false);
  stepRound(round, [{ ...advance, attack: 'right' }, guard]);
  ticks(round, 12, advance, guard);
  assert.equal(round.impacts[1].kind, 'hit');
  assert.equal(defender.hp, 82);
  ticks(round, 80, neutral, guard);
  assert.equal(defender.guardMeter, 45);
  assert.equal(defender.guard, true);
});

test('ordinary block chip cannot knock out and guard recovers while lowered', () => {
  const round = makeRound();
  const defender = round.fighters[1];
  defender.hp = 1;
  stepRound(round, [attack, guard]);
  ticks(round, 10, neutral, guard);
  assert.equal(defender.hp, 1);
  assert.equal(round.winner, null);
  assert.equal(round.impacts[1].damage, 0);
  ticks(round, 120, neutral, guard);
  assert.equal(defender.guardMeter, 72);
  ticks(round, 35);
  assert.ok(defender.guardMeter > 72 && defender.guardMeter < 100);
  ticks(round, 60);
  assert.equal(defender.guardMeter, 100);
});

test('strength scales clean damage and trades longer recovery for more damage', () => {
  const light = makeRound();
  const heavy = makeRound();
  stepRound(light, [{ ...attack, strength: 'light' }, neutral]);
  stepRound(heavy, [{ ...attack, strength: 'heavy' }, neutral]);
  ticks(light, 19);
  ticks(heavy, 19);
  assert.equal(light.impacts[1].damage, 7);
  assert.equal(heavy.impacts[1].damage, 16);
  assert.equal(light.fighters[0].hand, null);
  assert.equal(heavy.fighters[0].hand, 'left');
  stepRound(heavy, [{ ...attack, attack: 'right' }, neutral]);
  assert.equal(heavy.fighters[0].hand, 'left');
});

test('heavy blocks drain more guard, and heavy chip is nonlethal', () => {
  const light = makeRound();
  const heavy = makeRound();
  heavy.fighters[1].hp = 2;
  stepRound(light, [{ ...attack, strength: 'light' }, guard]);
  stepRound(heavy, [{ ...attack, strength: 'heavy' }, guard]);
  ticks(light, 12, neutral, guard);
  ticks(heavy, 12, neutral, guard);
  assert.equal(light.fighters[1].guardMeter, 82);
  assert.equal(heavy.fighters[1].guardMeter, 60);
  assert.equal(heavy.fighters[1].hp, 1);
  assert.equal(heavy.winner, null);
});

test('long repeated pressure, guarding and lateral movement stay within ring bounds', () => {
  let round = makeRound();
  for (let tick = 0; tick < 1000; tick += 1) {
    const finished = stepRound(round, [
      { ...advance, x: Math.sin(tick / 19), attack: tick % 35 === 0 ? 'right' : null },
      { ...advance, x: Math.cos(tick / 27), guard: tick % 70 < 40 },
    ]);
    distance(round);
    if (finished) round = makeRound();
  }
});
