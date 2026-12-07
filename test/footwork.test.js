import assert from 'node:assert/strict';
import test from 'node:test';
import { CameraControls } from '../src/camera.js';
import { footMovement, legPose, sampleFeet } from '../src/footwork.js';

function person() {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
  for (const side of [0, 1]) {
    const sign = side ? -1 : 1;
    points[11 + side] = { x: 0.5 + sign * 0.14, y: 0.25, z: 0, visibility: 1 };
    points[15 + side] = { x: 0.5 + sign * 0.17, y: 0.48, z: 0, visibility: 1 };
    points[23 + side] = { x: 0.5 + sign * 0.08, y: 0.51, z: 0, visibility: 1 };
    points[25 + side] = { x: 0.5 + sign * 0.08, y: 0.7, z: 0, visibility: 1 };
    points[27 + side] = { x: 0.5 + sign * 0.08, y: 0.89, z: 0, visibility: 1 };
    points[29 + side] = { x: 0.5 + sign * 0.08, y: 0.91, z: 0, visibility: 1 };
    points[31 + side] = { x: 0.5 + sign * 0.10, y: 0.91, z: 0, visibility: 1 };
  }
  return points;
}

test('calibrated feet give mirrored strafing and grounded forward/back motion', () => {
  const points = person();
  const base = sampleFeet(points);
  assert.deepEqual(footMovement(base, base), { x: 0, z: 0 });
  const shifted = points.map((point) => ({ ...point, x: point.x - 0.12 }));
  assert.ok(footMovement(sampleFeet(shifted), base).x > 0);
  const closer = points.map((point) => ({ ...point, y: point.y + 0.065 }));
  const farther = points.map((point) => ({ ...point, y: point.y - 0.065 }));
  assert.ok(footMovement(sampleFeet(closer), base).z > 0);
  assert.ok(footMovement(sampleFeet(farther), base).z < 0);
});

test('lifting one foot changes its animation without moving the ground reference', () => {
  const points = person();
  const base = sampleFeet(points);
  for (const index of [27, 29, 31]) points[index].y -= 0.16;
  assert.equal(footMovement(sampleFeet(points), base).z, 0);
  const pose = legPose(points);
  assert.ok(pose[2] > 0);
  assert.equal(pose[6], 0);
});

test('full-body tracking stops movement when a foot is lost and keeps the hands', () => {
  const camera = new CameraControls({}, () => {}, () => {});
  const points = person();
  for (let frame = 0; frame < 12; frame += 1) camera.process(points, points);
  const shifted = points.map((point) => ({ ...point, x: point.x - 0.13 }));
  camera.process(shifted, shifted);
  assert.ok(camera.read().x > 0);
  camera.process(shifted, shifted);
  assert.equal(camera.read().x, 0);
  camera.process(shifted, shifted, performance.now() - 200);
  assert.equal(camera.read().rig, undefined);
  shifted[27].visibility = 0;
  camera.process(shifted, shifted);
  const input = camera.read();
  assert.equal(input.x, 0);
  assert.equal(input.z, 0);
  assert.equal(input.legs, null);
  assert.equal(input.pose.length, 6);
});

test('upper-body mode can calibrate with both feet hidden', () => {
  const camera = new CameraControls({}, () => {}, () => {});
  camera.worker = {};
  camera.setMode('upper');
  const points = person();
  points[27].visibility = points[28].visibility = 0;
  for (let frame = 0; frame < 12; frame += 1) camera.process(points, points);
  points[23].x += 0.1;
  points[24].x += 0.1;
  camera.process(points, points);
  assert.ok(camera.read().x > 0);
  assert.equal(camera.read().legs, null);
});
