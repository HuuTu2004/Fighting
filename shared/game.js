import { resolveArm } from './rig.js';
import { STRIKES, strikeProfile } from './strike.js';

export const TICK_RATE = 60;
export const ROUND_TICKS = 60 * TICK_RATE;
export const COUNTDOWN_TICKS = 3 * TICK_RATE;
export const ATTACK_TICKS = STRIKES.standard.recovery;
export const RING_EDGE = 3.0;
export const MOVE_SPEED = 2.35;
export const MIN_GAP = 0.88;
export const RECOIL_DECAY = 0.76;

const GLOVE_RADIUS = 0.14;
const ACTIVE_START = 3;
const GUARD_RECOVERY_DELAY = 36;
const GUARD_RECOVERY_PER_TICK = 24 / TICK_RATE;
const IMPACT = {
  body: { push: 2.75, stun: 7 },
  head: { push: 3.05, stun: 9 },
  guard: { push: 0.76, stun: 0 },
  break: { push: 2.25, stun: 15 },
};
const BODY = [
  { x: 0, y: 1.36, z: 0.06, radius: 0.29 },
  { x: 0, y: 1.72, z: 0.025, radius: 0.21 },
];
const GUARD = ['left', 'right'].map((hand) => ({ ...guardOffset(hand), radius: 0.15 }));

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const neutralInput = () => ({ x: 0, z: 0, guard: false });

export function makeRound() {
  return {
    tick: 0,
    remaining: ROUND_TICKS,
    winner: null,
    impacts: [null, null],
    fighters: [-0.65, 0.65].map((z) => ({
      x: 0, z, angle: z < 0 ? 0 : Math.PI, hp: 100, guard: false,
      guardMeter: 100, guardRecoveryAt: 0, guardBrokenUntil: 0, guardTracked: false,
      hand: null, aim: 'body', strength: 'standard', charging: false, attackTick: 0, attackId: null,
      trackedAttack: false, contactAge: null, stunUntil: 0,
      recoilX: 0, recoilZ: 0, velocityX: 0, velocityZ: 0, pose: null, legs: null, rig: null, ack: 0, phoneAck: 0,
    })),
  };
}

export function forward(angle) {
  return { x: Math.sin(angle), z: Math.cos(angle) };
}

export function moveVector(angle, input) {
  const heading = forward(angle);
  const length = Math.max(1, Math.hypot(input.x, input.z));
  const stride = input.z < 0 ? input.z * 0.84 : input.z;
  return {
    x: (-heading.z * input.x + heading.x * stride) / length,
    z: (heading.x * input.x + heading.z * stride) / length,
  };
}

export function movementFactor(fighter, tick, guard = fighter.guard) {
  if (tick < fighter.stunUntil) return 0.22;
  return guard ? 0.57 : fighter.hand ? strikeProfile(fighter.strength).mobility : fighter.charging ? 0.74 : 1;
}

function handSide(hand) {
  return hand === 'left' ? 1 : -1;
}

function windup(age, aim, profile) {
  return clamp(age / profile.windup[aim], 0, 1);
}

function activeEnd(aim, profile) {
  return profile.windup[aim] + 2;
}

export function armReach(age, contactAge = null, aim = 'body', strength) {
  const profile = strikeProfile(strength);
  if (contactAge !== null && age >= contactAge) {
    return windup(contactAge, aim, profile)
      * clamp((profile.recovery - age) / (profile.recovery - contactAge - 2), 0, 1);
  }
  return Math.min(windup(age, aim, profile),
    clamp((profile.recovery - age) / (profile.recovery - activeEnd(aim, profile)), 0, 1));
}

export function guardOffset(hand) {
  return { x: handSide(hand) * 0.21, y: 1.61, z: 0.47 };
}

export function gloveOffset(hand, age, contactAge, aim = 'body', strength) {
  const reach = armReach(age, contactAge, aim, strength);
  const y = aim === 'head' ? 1.49 + reach * 0.31 : 1.43 - reach * 0.035;
  return { x: handSide(hand) * (0.29 - reach * 0.17), y, z: 0.34 + reach * 0.89 };
}

export function worldPoint(fighter, offset) {
  const heading = forward(fighter.angle);
  return {
    x: fighter.x + heading.z * offset.x + heading.x * offset.z,
    y: offset.y,
    z: fighter.z - heading.x * offset.x + heading.z * offset.z,
  };
}

function travelToWall(fighter, x, z) {
  const bound = (position, sign) => sign === 0 ? Infinity : (Math.sign(sign) * RING_EDGE - position) / sign;
  return Math.min(bound(fighter.x, x), bound(fighter.z, z));
}

export function separateFighters(a, b, previousA = a, previousB = b) {
  const x = b.x - a.x;
  const z = b.z - a.z;
  const distance = Math.hypot(x, z);
  const heading = distance > 0.00001 ? { x: x / distance, z: z / distance } : forward(a.angle);
  const gap = MIN_GAP - distance;
  if (gap <= 0) return;

  const approachA = Math.max(0, (a.x - previousA.x) * heading.x + (a.z - previousA.z) * heading.z);
  const approachB = Math.max(0, (previousB.x - b.x) * heading.x + (previousB.z - b.z) * heading.z);
  const weight = approachA + approachB > 0.00001 ? approachA / (approachA + approachB) : 0.5;
  const limitA = travelToWall(a, -heading.x, -heading.z);
  const limitB = travelToWall(b, heading.x, heading.z);
  const backA = clamp(gap * weight, Math.max(0, gap - limitB), limitA);
  const backB = Math.min(gap - backA, limitB);
  a.x -= heading.x * backA;
  a.z -= heading.z * backA;
  b.x += heading.x * backB;
  b.z += heading.z * backB;
}

function moveFighters(fighters, inputs, previous, tick) {
  for (const [index, fighter] of fighters.entries()) {
    const direction = moveVector(fighter.angle, inputs[index]);
    const speed = MOVE_SPEED * movementFactor(fighter, tick);
    fighter.x = clamp(fighter.x + (direction.x * speed + fighter.recoilX) / TICK_RATE, -RING_EDGE, RING_EDGE);
    fighter.z = clamp(fighter.z + (direction.z * speed + fighter.recoilZ) / TICK_RATE, -RING_EDGE, RING_EDGE);
    fighter.recoilX *= RECOIL_DECAY;
    fighter.recoilZ *= RECOIL_DECAY;
  }
  const [a, b] = fighters;
  separateFighters(a, b, ...previous);
  for (const [index, fighter] of fighters.entries()) {
    fighter.velocityX = (fighter.x - previous[index].x) * TICK_RATE;
    fighter.velocityZ = (fighter.z - previous[index].z) * TICK_RATE;
  }
  a.angle = Math.atan2(b.x - a.x, b.z - a.z);
  b.angle = a.angle + Math.PI;
}

function sweepSphere(from, to, centerFrom, centerTo, radius) {
  const px = from.x - centerFrom.x;
  const py = from.y - centerFrom.y;
  const pz = from.z - centerFrom.z;
  const dx = to.x - centerTo.x - px;
  const dy = to.y - centerTo.y - py;
  const dz = to.z - centerTo.z - pz;
  const overlap = px * px + py * py + pz * pz - radius * radius;
  if (overlap <= 0) return 0;
  const speed = dx * dx + dy * dy + dz * dz;
  const approach = px * dx + py * dy + pz * dz;
  const discriminant = approach * approach - speed * overlap;
  if (speed <= 0 || approach >= 0 || discriminant < 0) return Infinity;
  const time = (-approach - Math.sqrt(discriminant)) / speed;
  return time <= 1 ? time : Infinity;
}

function contact(attacker, beforeAttack, target, beforeTarget, age, trace) {
  let fromOffset;
  let toOffset;
  if (attacker.trackedAttack) {
    const side = attacker.hand === 'left' ? 0 : 1;
    fromOffset = resolveArm(trace?.[0] ?? beforeAttack.rig?.[side])?.wrist;
    toOffset = resolveArm(trace?.[1] ?? attacker.rig?.[side])?.wrist;
    if (!fromOffset || !toOffset || toOffset.z - fromOffset.z < 0.014) return null;
  } else {
    fromOffset = gloveOffset(attacker.hand, age - 1, null, attacker.aim, attacker.strength);
    toOffset = gloveOffset(attacker.hand, age, null, attacker.aim, attacker.strength);
  }
  const from = worldPoint(beforeAttack, fromOffset);
  const to = worldPoint(attacker, toOffset);
  const sweep = (offset) => sweepSphere(from, to, worldPoint(beforeTarget, offset),
    worldPoint(target, offset), offset.radius + GLOVE_RADIUS);

  const torso = sweep(BODY[0]);
  const head = sweep(BODY[1]);
  const body = Math.min(torso, head);
  let guard = Infinity;
  if (target.guard && target.guardTracked) {
    for (const side of [0, 1]) {
      const current = resolveArm(target.rig?.[side])?.wrist;
      if (!current) continue;
      const previous = resolveArm(beforeTarget.rig?.[side])?.wrist ?? current;
      guard = Math.min(guard, sweepSphere(from, to, worldPoint(beforeTarget, previous),
        worldPoint(target, current), GUARD[side].radius + GLOVE_RADIUS));
    }
  } else if (target.guard) {
    guard = Math.min(...GUARD.map(sweep));
  }
  const time = Math.min(body, guard);
  if (!Number.isFinite(time)) return null;
  return {
    zone: guard <= body ? 'guard' : head < torso ? 'head' : 'body',
    age: age - 1 + time,
    x: from.x + (to.x - from.x) * time,
    y: from.y + (to.y - from.y) * time,
    z: from.z + (to.z - from.z) * time,
  };
}

export function stepRound(round, inputs) {
  if (round.winner !== null) return true;
  round.tick += 1;
  round.remaining -= 1;
  const previous = round.fighters.map(({ x, z, angle, rig }) => ({ x, z, angle, rig }));
  for (const [index, fighter] of round.fighters.entries()) {
    const input = inputs[index];
    if (round.tick - fighter.attackTick >= strikeProfile(fighter.strength).recovery) fighter.hand = null;
    const staggered = round.tick < fighter.stunUntil;
    if (input.attack && !fighter.hand && !input.guard && !staggered) {
      fighter.hand = input.attack;
      fighter.aim = input.aim === 'head' ? 'head' : 'body';
      fighter.strength = Object.hasOwn(STRIKES, input.strength) ? input.strength : 'standard';
      fighter.attackTick = round.tick;
      fighter.attackId = input.attackId ?? null;
      fighter.trackedAttack = Boolean(input.trace);
      fighter.contactAge = null;
    }
    fighter.ack = input.ack ?? fighter.ack;
    fighter.phoneAck = input.phoneAck ?? fighter.phoneAck;
    const broken = round.tick < fighter.guardBrokenUntil;
    fighter.guard = input.guard && !fighter.hand && !staggered && !broken;
    fighter.charging = input.charging === true && !fighter.hand && !input.guard && !staggered;
    fighter.guardTracked = fighter.guard && input.guardTracked === true;
    if (!broken && fighter.guardBrokenUntil === round.tick) fighter.guardMeter = 45;
    if (!fighter.guard && !broken && round.tick >= fighter.guardRecoveryAt) {
      fighter.guardMeter = Math.min(100, fighter.guardMeter + GUARD_RECOVERY_PER_TICK);
    }
    fighter.pose = input.pose;
    fighter.legs = input.legs ?? null;
    fighter.rig = input.rig ?? null;
  }

  moveFighters(round.fighters, inputs, previous, round.tick);
  const contacts = round.fighters.map((target, targetIndex) => {
    const attackerIndex = 1 - targetIndex;
    const attacker = round.fighters[attackerIndex];
    const age = round.tick - attacker.attackTick;
    const firstActiveTick = attacker.trackedAttack ? 0 : ACTIVE_START;
    if (!attacker.hand || attacker.contactAge !== null || age < firstActiveTick
      || age > activeEnd(attacker.aim, strikeProfile(attacker.strength))) return null;
    return contact(attacker, previous[attackerIndex], target, previous[targetIndex], age,
      age === 0 ? inputs[attackerIndex].trace : null);
  });

  for (const [index, impact] of contacts.entries()) {
    if (!impact) continue;
    const target = round.fighters[index];
    const attacker = round.fighters[1 - index];
    const blocked = impact.zone === 'guard';
    const profile = strikeProfile(attacker.strength);
    if (blocked) {
      target.guardMeter = Math.max(0, target.guardMeter - profile.guardCost);
      target.guardRecoveryAt = round.tick + GUARD_RECOVERY_DELAY;
    }
    const broken = blocked && target.guardMeter === 0;
    if (broken) {
      target.guard = false;
      target.guardBrokenUntil = round.tick + 42;
      target.guardRecoveryAt = target.guardBrokenUntil + GUARD_RECOVERY_DELAY;
    }
    const { push, stun } = IMPACT[broken ? 'break' : impact.zone];
    const damage = broken ? profile.breakDamage : blocked ? (attacker.strength === 'heavy' ? 2 : 1)
      : profile.damage[impact.zone];
    const direction = forward(attacker.angle);
    attacker.contactAge = impact.age;
    if (stun) {
      target.stunUntil = round.tick + Math.round(stun * profile.force);
      target.charging = false;
      if (!contacts[1 - index] && target.contactAge === null) target.hand = null;
    }
    target.recoilX = direction.x * push * profile.force;
    target.recoilZ = direction.z * push * profile.force;
    const hpBefore = target.hp;
    const floor = blocked && !broken ? 1 : 0;
    target.hp -= Math.min(damage, Math.max(0, target.hp - floor));
    const kind = broken ? 'break' : blocked ? 'block' : 'hit';
    round.impacts[index] = { ...impact, kind, strength: attacker.strength, damage: hpBefore - target.hp, tick: round.tick };
  }

  const [a, b] = round.fighters;
  if (!a.hp || !b.hp || round.remaining <= 0) {
    round.winner = a.hp === b.hp ? 'draw' : a.hp > b.hp ? 0 : 1;
  }
  return round.winner !== null;
}
