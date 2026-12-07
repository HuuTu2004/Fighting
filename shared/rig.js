const bound = (value) => Math.max(-1, Math.min(1, value));

export function normalizeArm(sample) {
  return Array.isArray(sample) && sample.length === 9 && sample.every(Number.isFinite)
    ? sample.map(bound)
    : null;
}

export function normalizeRig(sample) {
  if (!Array.isArray(sample) || sample.length !== 2) return null;
  const arms = sample.map(normalizeArm);
  return arms.some(Boolean) ? arms : null;
}

function limitSegment(origin, joint) {
  const dx = joint.x - origin.x;
  const dy = joint.y - origin.y;
  const dz = joint.z - origin.z;
  const distance = Math.hypot(dx, dy, dz);
  if (distance <= 0.69) return joint;
  const scale = 0.69 / distance;
  return { x: origin.x + dx * scale, y: origin.y + dy * scale, z: origin.z + dz * scale };
}

export function resolveArm(sample) {
  if (!sample) return null;
  const joint = (index) => ({
    x: sample[index] * 0.9,
    y: 1.45 + sample[index + 1] * 0.9,
    z: sample[index + 2] * 1.39,
  });
  const shoulder = joint(0);
  const elbow = limitSegment(shoulder, joint(3));
  return { shoulder, elbow, wrist: limitSegment(elbow, joint(6)) };
}
