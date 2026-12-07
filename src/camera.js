import { clamp, neutralInput } from '../shared/game.js';
import { footMovement, legPose, movementAxis, sampleFeet } from './footwork.js';
import { captureRig, shoulderSpan } from './pose-rig.js';

const visible = (points, ids) => points && ids.every((index) => points[index]?.visibility >= 0.55);
const midpoint = (a, b, axis) => (a[axis] + b[axis]) * 0.5;
const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export class CameraControls {
  constructor(video, status, attack, onInput = () => {}) {
    this.video = video;
    this.status = status;
    this.attack = attack;
    this.onInput = onInput;
    this.input = neutralInput();
    this.samples = [];
    this.armed = [false, false];
    this.lastPose = 0;
    this.fullBody = true;
  }

  async start() {
    if (this.attempt || this.stream || !navigator.mediaDevices?.getUserMedia) {
      if (!navigator.mediaDevices?.getUserMedia) this.status('Webcam requires HTTPS or localhost.');
      return;
    }
    const attempt = {};
    this.attempt = attempt;
    this.status('Opening webcam…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
        audio: false,
      });
      if (this.attempt !== attempt) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      if (this.attempt !== attempt) return;
      this.status('Loading pose tracking…');
      const worker = new Worker('/pose-worker.js');
      this.worker = worker;
      worker.onerror = () => this.fail('Could not load pose tracking.');
      worker.onmessage = ({ data }) => {
        if (this.worker !== worker) return;
        if (data.type === 'ready') {
          this.recalibrate();
          this.schedule();
        } else if (data.type === 'pose') {
          this.busy = false;
          this.process(data.points, data.world, data.frameAt);
          this.onInput();
        } else {
          console.error(data.message);
          this.fail('Webcam tracking failed.');
        }
      };
      for (const track of stream.getTracks()) {
        track.onended = () => this.fail('Webcam disconnected.');
      }
      worker.postMessage({ type: 'start' });
    } catch (error) {
      if (this.attempt !== attempt) return;
      this.fail(error.name === 'NotAllowedError' ? 'Webcam permission was denied.' : 'Could not open the webcam.');
    }
  }

  fail(message) {
    this.stop();
    this.status(message);
  }

  stop() {
    this.attempt = null;
    const stream = this.stream;
    this.stream = null;
    if (this.callback !== undefined) {
      if (this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.callback);
      else cancelAnimationFrame(this.callback);
    }
    this.callback = undefined;
    this.worker?.terminate();
    this.worker = null;
    stream?.getTracks().forEach((track) => track.stop());
    this.video.srcObject = null;
    this.busy = false;
    this.lastMediaTime = undefined;
    this.lastPose = 0;
    this.footInput = null;
    this.lastFeet = null;
    this.input = neutralInput();
  }

  setMode(mode) {
    const fullBody = mode === 'full';
    if (this.fullBody === fullBody) return;
    this.fullBody = fullBody;
    this.recalibrate();
  }

  recalibrate() {
    if (!this.worker) return;
    this.samples = [];
    this.base = null;
    this.footInput = null;
    this.lastFeet = null;
    this.armed = [false, false];
    this.input = neutralInput();
    this.status(this.fullBody ? 'Show your whole body and stand still.' : 'Center yourself and relax your arms.');
  }

  schedule() {
    const worker = this.worker;
    const handleFrame = async (now, metadata) => {
      if (this.worker !== worker) return;
      this.schedule();
      const mediaTime = metadata?.mediaTime ?? this.video.currentTime;
      if (this.busy || this.video.readyState < 2 || mediaTime === this.lastMediaTime) return;
      this.busy = true;
      this.lastMediaTime = mediaTime;
      try {
        const frame = await createImageBitmap(this.video);
        if (this.worker !== worker) {
          frame.close();
          return;
        }
        worker.postMessage({ type: 'frame', frame, time: now }, [frame]);
      } catch {
        if (this.worker === worker) this.busy = false;
      }
    };
    this.callback = this.video.requestVideoFrameCallback
      ? this.video.requestVideoFrameCallback(handleFrame)
      : requestAnimationFrame(handleFrame);
  }

  read() {
    return performance.now() - this.lastPose < 220 ? this.input : neutralInput();
  }

  process(points, world, frameAt = performance.now()) {
    const late = performance.now() - frameAt > 150;
    if (late || !visible(points, [11, 12, 23, 24])) {
      this.input = neutralInput();
      this.footInput = null;
      this.lastFeet = null;
      this.armed = [false, false];
      if (!this.base) this.samples = [];
      this.status(late ? 'Tracking paused. Waiting for a fresh camera frame.' : 'Keep both shoulders and your upper body in frame.');
      return;
    }
    const shoulders = [points[11], points[12]];
    const width = Math.max(0.06, Math.abs(shoulders[0].x - shoulders[1].x));
    const shoulderX = midpoint(...shoulders, 'x');
    const shoulderY = midpoint(...shoulders, 'y');
    const hipX = midpoint(points[23], points[24], 'x');
    const lean = (hipX - shoulderX) / width;
    const feet = this.fullBody ? sampleFeet(points) : null;
    const previousFrame = this.lastPose;
    const now = frameAt;
    this.lastPose = now;

    if (!this.base) {
      if (this.fullBody && !feet) {
        this.samples = [];
        this.status('Keep both knees and feet in frame.');
        return;
      }
      const firstFeet = this.samples[0]?.feet;
      if (feet && firstFeet && Math.hypot(feet.centerX - firstFeet.centerX, feet.groundY - firstFeet.groundY) > 0.035) {
        this.samples = [];
      }
      this.samples.push({ width, lean, feet, span: shoulderSpan(world) });
      if (this.samples.length < 12) return;
      const average = (get) => this.samples.reduce((sum, sample) => sum + get(sample), 0) / this.samples.length;
      this.base = {
        width: average((sample) => sample.width), lean: average((sample) => sample.lean),
        span: average((sample) => sample.span),
        feet: feet ? {
          height: average((sample) => sample.feet.height),
        } : null,
      };
    }
    const hands = [15, 16].map((index, side) => {
      if (!visible(points, [index])) return null;
      const wrist = points[index];
      const end = world?.[index];
      const shoulder = world?.[11 + side];
      const elbow = world?.[13 + side];
      const extended = end && shoulder && elbow
        ? length(shoulder, end) > 0.8 * (length(shoulder, elbow) + length(elbow, end))
        : false;
      return {
        x: clamp((shoulderX - wrist.x) / width, -1, 1),
        y: clamp((shoulderY - wrist.y) / width, -1, 1),
        z: clamp((shoulders[side].z - wrist.z) / width, -1, 1),
        extended,
      };
    });

    let movement = { x: 0, z: 0 };
    if (!this.fullBody) {
      movement = {
        x: movementAxis(lean - this.base.lean, 0.09, 0.26),
        z: movementAxis(width / this.base.width - 1, 0.10, 0.20),
      };
    } else if (feet && this.lastFeet && now - this.lastFeetAt < 160) {
      const target = footMovement(feet, this.lastFeet, (now - this.lastFeetAt) / 1000, this.base.feet.height);
      const approach = (value, axis) => value === 0 ? 0 : 0.72 * value + 0.28 * (this.footInput?.[axis] ?? 0);
      movement = { x: approach(target.x, 'x'), z: approach(target.z, 'z') };
    }
    this.lastFeet = feet;
    this.lastFeetAt = now;
    this.footInput = feet ? movement : null;
    const previousRig = this.input.rig;
    const rig = captureRig(points, world, this.base.span || shoulderSpan(world));
    this.input = {
      ...movement,
      guard: hands.every((hand) => hand && hand.y > -0.26 && hand.z < 0.66 && Math.abs(hand.x) < 0.85),
      pose: hands.flatMap((hand, side) => hand ? [hand.x, hand.y, hand.z] : [side === 0 ? -0.5 : 0.5, -0.65, 0]),
      legs: feet ? legPose(world) : null,
      rig,
    };

    hands.forEach((hand, index) => {
      if (!hand) {
        this.armed[index] = false;
      } else if (hand.z < 0.48 || !hand.extended) {
        this.armed[index] = true;
      } else if (hand.z > 0.8 && this.armed[index] && !this.input.guard && rig?.[index]) {
        this.armed[index] = false;
        this.attack(index === 0 ? 'left' : 'right', hand.y > -0.07 ? 'head' : 'body',
          [previousRig?.[index] ?? rig[index], rig[index]], now - previousFrame);
      }
    });

    if (this.fullBody && !feet) this.status('Feet out of frame. Webcam movement paused.');
    else if (!hands.every(Boolean)) this.status('Keep both hands in frame.');
    else this.status(this.fullBody ? 'Full-body tracking' : 'Upper-body tracking');
  }
}
