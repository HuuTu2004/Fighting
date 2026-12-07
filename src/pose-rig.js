import { clamp } from '../shared/game.js';

export function shoulderSpan(world) {
  const a = world?.[11];
  const b = world?.[12];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : 0;
}

export function captureRig(image, world, span) {
  if (!world?.[11] || !world?.[12] || !span) return null;
  const left = world[11];
  const right = world[12];
  const center = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, z: (left.z + right.z) / 2 };
  const scale = 0.64 / clamp(span, 0.18, 0.66);
  const arms = [0, 1].map((side) => {
    const ids = [11 + side, 13 + side, 15 + side];
    if (ids.some((id) => !world[id] || !(image[id]?.visibility >= 0.45))) return null;
    return ids.flatMap((id) => {
      const point = world[id];
      return [
        clamp((point.x - center.x) * scale / 0.9, -1, 1),
        clamp((center.y - point.y) * scale / 0.9, -1, 1),
        clamp((center.z - point.z) * scale / 1.39, -1, 1),
      ];
    });
  });
  return arms.some(Boolean) ? arms : null;
}
