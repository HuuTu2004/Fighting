import { clamp } from '../shared/game.js';

const SIDES = [
  { hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 },
  { hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 },
];

export function movementAxis(value, deadZone, range) {
  const amount = clamp((Math.abs(value) - deadZone) / range, 0, 1);
  return amount === 0 ? 0 : Math.sign(value) * amount;
}

function inFrame(point) {
  return point?.visibility >= 0.55 && point.x > 0.015 && point.x < 0.985
    && point.y > 0.015 && point.y < 0.985;
}

function footOnImage(points, side) {
  const ankle = points[side.ankle];
  if (!inFrame(points[side.knee]) || !inFrame(ankle)) return null;
  const foot = [points[side.heel], points[side.toe]].filter(inFrame);
  if (!foot.length) return ankle;
  return {
    x: foot.reduce((sum, point) => sum + point.x, ankle.x) / (foot.length + 1),
    y: Math.max(ankle.y, ...foot.map((point) => point.y)),
  };
}

export function sampleFeet(points) {
  const [left, right] = SIDES.map((side) => footOnImage(points, side));
  if (!left || !right) return null;

  const hipX = (points[23].x + points[24].x) / 2;
  const centerX = 0.7 * (left.x + right.x) / 2 + 0.3 * hipX;
  // Keep the lower foot as the ground reference while the other foot lifts.
  const groundY = Math.max(left.y, right.y);
  const shoulderY = (points[11].y + points[12].y) / 2;
  return { centerX, groundY, height: Math.max(0.2, groundY - shoulderY) };
}

export function footMovement(sample, previous, seconds = 1 / 30, scale = previous.height) {
  const elapsed = clamp(seconds, 1 / 60, 0.10);
  return {
    x: movementAxis((previous.centerX - sample.centerX) / (scale * elapsed), 0.12, 0.85),
    z: movementAxis((sample.groundY - previous.groundY) / (scale * elapsed), 0.14, 0.94),
  };
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function legPose(world) {
  if (!world || SIDES.some((side) =>
    [side.hip, side.knee, side.ankle].some((index) =>
      !['x', 'y', 'z'].every((axis) => Number.isFinite(world[index]?.[axis]))))) return null;

  const ground = Math.max(...SIDES.map((side) => world[side.ankle].y));
  return SIDES.flatMap((side) => {
    const { hip, knee, ankle } = side;
    const upper = world[hip];
    const joint = world[knee];
    const foot = world[ankle];
    const length = Math.max(0.25, distance(upper, joint) + distance(joint, foot));
    return [
      clamp((foot.x - upper.x) / (length * 0.48), -1, 1),
      clamp((upper.z - foot.z) / (length * 0.57), -1, 1),
      clamp((ground - foot.y) / (length * 0.45), 0, 1),
      clamp((1 - distance(upper, foot) / length) * 3, 0, 1),
    ];
  });
}
