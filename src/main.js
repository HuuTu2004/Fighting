import { MOVE_SPEED, RECOIL_DECAY, RING_EDGE, TICK_RATE, clamp,
  moveVector, movementFactor, separateFighters } from '../shared/game.js';
import { CHARGE_TELL_MS, HEAVY_HOLD_MS, keyboardStrength, strikeProfile, trackedStrength } from '../shared/strike.js';
import { createArena } from './arena.js';
import { createGameAudio } from './audio.js';
import { CameraControls } from './camera.js';
import { createDisplayCamera } from './display-camera.js';

const $ = (id) => document.getElementById(id);
const createButton = $('create');
const joinButton = $('join-button');
const roomCode = $('room-code');
const controls = $('controls');
const audio = createGameAudio();
const keys = new Set();
const attackKeys = { KeyQ: 'left', KeyE: 'right' };
const gameKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'Space']);

let arena;
try {
  arena = createArena($('arena'));
} catch (error) {
  console.error(error);
  showError('WebGL 2 is required to open the arena.');
}

let socket;
let code;
let slot;
let snapshot;
let earlier;
let receivedAt = 0;
let earlierAt = 0;
let sequence = 0;
let predictedAttack;
let lastAttackAt = -Infinity;
let lastStrength = 'standard';
let keyCharge;
let ping = 0;
let phase;
let jitter = 0;
let lastInputSent = -Infinity;
let damageTimer;
let feedbackTimer;
const seenImpacts = [0, 0];
let lastRemoteSwing = 0;
let lastCount = 0;
let matchRequested = false;
const camera = new CameraControls($('video'), cameraStatus, (hand, aim, trace, sampleMs) => {
  attack(hand, aim, trackedStrength(trace, sampleMs), trace, sampleMs);
}, () => transmit());
const phoneCamera = createDisplayCamera(send, () => {
  if (phoneCamera.connected) {
    camera.stop();
    cameraStatus('Phone paired. Use the camera on your phone.');
  } else if (!camera.attempt) {
    cameraStatus('Webcam is off.');
  }
  transmit(true);
}, (event) => {
  if (phase === 'playing') predictAttack(event);
});

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

function cameraStatus(message) {
  if ($('camera-status').textContent !== message) $('camera-status').textContent = message;
  $('preview').hidden = !camera.stream;
  $('calibrate').hidden = !camera.worker;
  $('camera-mode').hidden = !camera.attempt;
  $('camera-toggle').textContent = camera.attempt ? 'Disable webcam' : 'Enable webcam';
}

function send(message, connection = socket) {
  if (connection?.readyState !== WebSocket.OPEN) return false;
  connection.send(JSON.stringify(message));
  return true;
}

function setConnected(connected) {
  $('network-dot').classList.toggle('online', connected);
  $('network').textContent = connected ? 'Connected' : 'Connecting…';
  createButton.disabled = joinButton.disabled = !connected || !arena || matchRequested;
}

function resetMatch() {
  phase = undefined;
  snapshot = earlier = predictedAttack = undefined;
  jitter = 0;
  lastAttackAt = -Infinity;
  clearCharge();
  clearImpacts();
  keys.clear();
  $('countdown').hidden = true;
  $('score').hidden = true;
  $('room').hidden = true;
  $('live-leave').hidden = true;
  $('rematch').disabled = false;
  $('rematch').textContent = 'Rematch';
}

function clearImpacts() {
  seenImpacts.fill(0);
  lastRemoteSwing = lastCount = 0;
  clearTimeout(damageTimer);
  clearTimeout(feedbackTimer);
  $('damage').classList.remove('hit', 'block');
  $('contact').hidden = true;
  arena?.clearImpacts();
}

function showImpact(impact, target) {
  const blocked = impact.kind === 'block';
  const broken = impact.kind === 'break';
  audio.play(broken ? 'break' : blocked ? 'block' : impact.zone, { strength: impact.strength });
  arena.impact(impact, target);
  if (target === slot) {
    $('damage').classList.toggle('hit', !blocked);
    $('damage').classList.toggle('block', blocked);
    clearTimeout(damageTimer);
    damageTimer = setTimeout(() => $('damage').classList.remove('hit', 'block'), 95);
  }
  if (target !== slot || broken) {
    const zone = impact.zone === 'head' ? 'HEAD' : 'BODY';
    const hitLabel = impact.strength === 'heavy' ? `HEAVY ${zone} HIT`
      : impact.strength === 'light' ? `LIGHT ${zone} HIT` : `${zone} HIT`;
    $('contact').textContent = broken
      ? target === slot ? 'GUARD BROKEN' : 'GUARD BREAK'
      : blocked ? 'BLOCKED' : hitLabel;
    $('contact').classList.toggle('blocked', blocked);
    $('contact').classList.toggle('guard-break', broken);
    $('contact').classList.toggle('heavy', impact.strength === 'heavy');
    $('contact').hidden = false;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { $('contact').hidden = true; }, 390);
  }
}

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const current = new WebSocket(`${protocol}//${location.host}/match`);
  socket = current;
  current.onopen = () => {
    setConnected(true);
    send({ type: 'ping', time: performance.now() });
  };
  current.onclose = () => {
    const wasInRoom = Boolean(code);
    code = slot = undefined;
    matchRequested = false;
    resetMatch();
    phoneCamera.reset();
    setConnected(false);
    $('lobby').hidden = false;
    if (wasInRoom) showError('Connection lost. Rejoin your room or create a new one.');
    setTimeout(connect, 1100);
  };
  current.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (phoneCamera.consume(message)) return;
    switch (message.type) {
      case 'pong':
        ping = performance.now() - message.time;
        $('network').textContent = `${Math.round(ping)} ms`;
        break;
      case 'error':
        matchRequested = false;
        setConnected(true);
        showError(message.text);
        break;
      case 'joined':
        resetMatch();
        matchRequested = false;
        code = message.code;
        slot = message.slot;
        $('score').classList.toggle('second-slot', slot === 1);
        $('code').textContent = code;
        $('room-help').textContent = message.opponentLeft
          ? 'Your rival left. You can invite someone else.'
          : 'Share your room code to start the match.';
        $('lobby').hidden = true;
        showError('');
        setConnected(true);
        break;
      case 'left':
        code = slot = undefined;
        resetMatch();
        $('lobby').hidden = false;
        break;
      case 'state':
        if (slot !== undefined) useSnapshot(message);
        break;
    }
  };
}

function useSnapshot(next) {
  const now = performance.now();
  earlier = snapshot;
  earlierAt = receivedAt;
  receivedAt = now;
  snapshot = next;
  const local = next.fighters[slot];
  const remote = next.fighters[1 - slot];
  $('rival-charge').hidden = !remote.charging || next.phase !== 'playing';
  if (keyCharge && (next.phase !== 'playing' || next.tick < local.stunUntil)) clearCharge(true);
  if (earlier?.phase === 'playing' && next.phase === 'playing' && next.tick > earlier.tick) {
    jitter += 0.12 * (Math.abs(now - earlierAt - (next.tick - earlier.tick) * 1000 / TICK_RATE) - jitter);
  }
  if (predictedAttack) {
    const acknowledged = predictedAttack.id.startsWith('p') ? local.phoneAck : local.ack;
    if (local.attackId === predictedAttack.id) lastStrength = local.strength;
    if (acknowledged >= predictedAttack.seq && (local.attackId !== predictedAttack.id || !local.hand)) {
      predictedAttack = undefined;
    }
  }
  if (phase !== next.phase) {
    phase = next.phase;
    $('room').hidden = !['waiting', 'finished'].includes(phase);
    $('invite').hidden = phase !== 'waiting';
    $('rematch').hidden = phase !== 'finished';
    $('rematch').disabled = false;
    $('rematch').textContent = 'Rematch';
    $('score').hidden = phase === 'waiting';
    $('countdown').hidden = phase !== 'countdown';
    $('live-leave').hidden = !['playing', 'countdown'].includes(phase);

    if (phase === 'waiting') $('room-title').textContent = 'Waiting for a rival';
    if (phase === 'countdown') {
      keys.clear();
      predictedAttack = undefined;
      lastAttackAt = -Infinity;
      clearImpacts();
      controls.open = false;
    }
    if (phase === 'playing') {
      audio.play('start');
      transmit();
    }
    if (phase === 'finished') {
      $('room-title').textContent = next.winner === 'draw' ? 'Draw!' : next.winner === slot ? 'You win!' : 'Your rival wins';
      $('room-help').textContent = 'Both players must choose Rematch to play again.';
    }
  }

  if (phase === 'countdown') {
    const count = Math.ceil(next.countdown / TICK_RATE);
    if (count !== lastCount) {
      $('countdown').textContent = lastCount = count;
      audio.play('countdown');
    }
  }
  if (phase === 'playing' && remote.hand && remote.attackTick > lastRemoteSwing) {
    lastRemoteSwing = remote.attackTick;
    if (next.tick - remote.attackTick <= 8) audio.play('swing', { remote: true, strength: remote.strength });
  }
  next.impacts.forEach((impact, target) => {
    if (!impact || impact.tick <= seenImpacts[target]) return;
    seenImpacts[target] = impact.tick;
    if (next.tick - impact.tick <= 14) showImpact(impact, target);
  });
  if (phase === 'finished' && earlier?.phase !== 'finished') audio.play('finish');
  $('your-bar').value = $('your-hp').textContent = local.hp;
  $('their-bar').value = $('their-hp').textContent = remote.hp;
  $('your-guard').value = local.guardMeter;
  $('their-guard').value = remote.guardMeter;
  const seconds = Math.ceil(Math.max(0, next.remaining) / TICK_RATE);
  $('timer').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function input() {
  const pose = phoneCamera.connected ? phoneCamera.read() : camera.read();
  const keyboard = keyboardInput();
  return { ...pose, x: keyboard.x || pose.x, z: keyboard.z || pose.z, guard: keyboard.guard || pose.guard,
    guardTracked: !keyboard.guard && pose.guard && Boolean(pose.rig) };
}

function keyboardInput() {
  const right = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
  const front = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
  return { x: right, z: front, guard: keys.has('Space') };
}

function transmit(force = false) {
  const now = performance.now();
  if (phase !== 'playing' || (!force && (socket?.bufferedAmount >= 1024 || now - lastInputSent < 14))) return;
  const sample = phoneCamera.connected ? keyboardInput() : input();
  if (send({ type: 'input', ...sample })) lastInputSent = now;
}

function predictAttack(event) {
  clearCharge();
  lastAttackAt = performance.now();
  lastStrength = event.strength;
  predictedAttack = { ...event, time: lastAttackAt };
  audio.play('swing', { strength: event.strength });
}

function attackReady() {
  const now = performance.now();
  return phase === 'playing' && now - lastAttackAt >= strikeProfile(lastStrength).recovery * 1000 / TICK_RATE
    && !input().guard && snapshot.tick >= snapshot.fighters[slot].stunUntil;
}

function attack(hand, aim, strength, trace = null, sampleMs) {
  if (!attackReady()) return false;
  if (trace) clearCharge(true);
  sequence += 1;
  transmit(true);
  if (!send({ type: 'attack', hand, aim, seq: sequence, trace, sampleMs })) return false;
  predictAttack({ id: `d${sequence}`, hand, aim, seq: sequence, tracked: Boolean(trace), strength });
  return true;
}

function clearCharge(notify = false) {
  if (!keyCharge) return;
  keyCharge = null;
  $('attack-power').hidden = true;
  if (notify) send({ type: 'charge_cancel' });
}

function drawCharge(now) {
  if (!keyCharge) return;
  const elapsed = Math.max(0, now - keyCharge.start);
  const heavy = elapsed >= HEAVY_HOLD_MS;
  $('attack-power').hidden = false;
  $('attack-power-bar').value = Math.min(elapsed, HEAVY_HOLD_MS);
  const text = heavy ? 'HEAVY READY' : 'WINDING UP';
  if ($('attack-power-label').textContent !== text) $('attack-power-label').textContent = text;
}

function interpolate(from, to, fraction) {
  const yaw = Math.atan2(Math.sin(to.angle - from.angle), Math.cos(to.angle - from.angle));
  const blend = (a, b) => a + (b - a) * fraction;
  const sample = (a, b) => a && b ? b.map((value, index) => blend(a[index], value)) : b;
  return {
    ...to,
    x: blend(from.x, to.x),
    z: blend(from.z, to.z),
    velocityX: blend(from.velocityX, to.velocityX),
    velocityZ: blend(from.velocityZ, to.velocityZ),
    angle: from.angle + yaw * fraction,
    pose: sample(from.pose, to.pose),
    legs: sample(from.legs, to.legs),
    rig: to.rig?.map((arm, index) => sample(from.rig?.[index], arm)),
  };
}

let lastFrame = performance.now();
function render(now) {
  requestAnimationFrame(render);
  drawCharge(now);
  const dt = clamp((now - lastFrame) / 1000, 0, 0.05);
  lastFrame = now;
  const pose = input();
  if (!snapshot || phase === 'waiting') {
    arena.draw(undefined, undefined, slot, pose, now / 1000, dt);
    return;
  }

  const timeSinceSnapshot = Math.max(0, now - receivedAt);
  const active = phase === 'playing';
  const ageOffset = active ? timeSinceSnapshot * TICK_RATE / 1000 : 0;
  const authoritative = snapshot.fighters[slot];
  const displayTick = snapshot.tick + ageOffset;
  const local = {
    ...authoritative,
    staggered: active && displayTick < authoritative.stunUntil,
    guardBroken: active && displayTick < authoritative.guardBrokenUntil,
    charging: Boolean(keyCharge && now - keyCharge.start >= CHARGE_TELL_MS) || authoritative.charging,
  };
  let remote = { ...snapshot.fighters[1 - slot] };
  local.age = snapshot.tick - local.attackTick + ageOffset;
  remote.age = snapshot.tick - remote.attackTick + ageOffset;
  if (earlier && active && earlier.phase === 'playing' && receivedAt > earlierAt) {
    const buffer = clamp(27 + 2.3 * jitter, 27, 68);
    const fraction = clamp((now - buffer - earlierAt) / (receivedAt - earlierAt), 0, 1);
    remote = interpolate(earlier.fighters[1 - slot], remote, fraction);
  }

  if (active) {
    const horizon = Math.min(0.115, (timeSinceSnapshot + Math.min(ping / 2, 45)) / 1000);
    if (predictedAttack && !local.staggered
      && now - predictedAttack.time < strikeProfile(predictedAttack.strength).recovery * 1000 / TICK_RATE) {
      const age = (now - predictedAttack.time) * TICK_RATE / 1000;
      if (local.attackId === predictedAttack.id) {
        if (local.contactAge === null) local.age = Math.max(local.age, age);
      } else {
        local.hand = predictedAttack.hand;
        local.aim = predictedAttack.aim;
        local.strength = predictedAttack.strength;
        local.age = age;
        local.contactAge = null;
        local.trackedAttack = predictedAttack.tracked;
      }
    }
    const heading = moveVector(local.angle, pose);
    const speed = MOVE_SPEED * movementFactor(local, displayTick, pose.guard && !local.hand && !local.guardBroken);
    const recoilDuration = (1 - RECOIL_DECAY ** (horizon * TICK_RATE)) / (1 - RECOIL_DECAY) / TICK_RATE;
    local.x = clamp(local.x + heading.x * speed * horizon + local.recoilX * recoilDuration, -RING_EDGE, RING_EDGE);
    local.z = clamp(local.z + heading.z * speed * horizon + local.recoilZ * recoilDuration, -RING_EDGE, RING_EDGE);
    separateFighters(local, remote, authoritative, remote);
  }
  arena.draw(local, remote, slot, pose, now / 1000, dt);
}

function requestRoom(message) {
  if (matchRequested || !send(message)) return;
  void audio.unlock();
  matchRequested = true;
  showError('');
  setConnected(true);
}

createButton.onclick = () => requestRoom({ type: 'create' });
$('join').onsubmit = (event) => {
  event.preventDefault();
  const requested = roomCode.value.toUpperCase();
  if (!/^[A-Z2-9]{5}$/.test(requested)) {
    showError('Enter a five-character room code.');
    return;
  }
  requestRoom({ type: 'join', code: requested });
};
roomCode.oninput = () => { roomCode.value = roomCode.value.toUpperCase().replace(/[^A-Z2-9]/g, ''); };
roomCode.value = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 5);

$('copy').onclick = async () => {
  const url = new URL(location.href);
  url.searchParams.set('room', code);
  try {
    await navigator.clipboard.writeText(url.href);
    $('copy').textContent = 'Copied';
  } catch {
    $('room-help').textContent = url.href;
  }
  setTimeout(() => { $('copy').textContent = 'Copy invite'; }, 1400);
};
$('live-leave').onclick = $('leave').onclick = () => send({ type: 'leave' });
$('rematch').onclick = () => {
  if (send({ type: 'rematch' })) {
    $('rematch').disabled = true;
    $('rematch').textContent = 'Waiting for a rival';
  }
};
$('camera-toggle').onclick = () => {
  if (camera.attempt) {
    camera.stop();
    cameraStatus('Webcam is off.');
  } else {
    if (phoneCamera.connected) phoneCamera.disconnect();
    camera.start();
  }
};
$('calibrate').onclick = () => camera.recalibrate();
$('camera-mode').onchange = (event) => camera.setMode(event.target.value);

function updateSoundButton() {
  $('sound').textContent = audio.enabled ? 'Sound on' : 'Sound off';
  $('sound').setAttribute('aria-pressed', String(audio.enabled));
}
$('sound').onclick = () => {
  audio.setEnabled(!audio.enabled);
  updateSoundButton();
  if (audio.enabled) void audio.unlock().then(() => audio.play('countdown'));
};
updateSoundButton();

window.addEventListener('keydown', (event) => {
  if (phase !== 'playing' || !gameKeys.has(event.code) || $('phone-dialog').open) return;
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement
    || (event.code === 'Space' && event.target instanceof HTMLButtonElement)) return;
  event.preventDefault();
  const hand = attackKeys[event.code];
  if (hand) {
    if (!event.repeat && !keyCharge && attackReady() && send({ type: 'charge', hand })) {
      keyCharge = { code: event.code, hand, aim: event.shiftKey ? 'head' : 'body', start: performance.now() };
    }
    return;
  }
  keys.add(event.code);
  if (event.repeat) return;
  if (event.code === 'Space') clearCharge(true);
  transmit(true);
});
window.addEventListener('keyup', (event) => {
  if (keyCharge?.code === event.code) {
    const charge = keyCharge;
    clearCharge();
    if (!attack(charge.hand, charge.aim, keyboardStrength(performance.now() - charge.start))) {
      send({ type: 'charge_cancel' });
    }
  }
  if (keys.delete(event.code)) transmit(true);
});
window.addEventListener('blur', () => {
  clearCharge(true);
  keys.clear();
  transmit(true);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  clearCharge(true);
  keys.clear();
  if (phase === 'playing') send({ type: 'input', x: 0, z: 0, guard: false });
});

connect();
setInterval(() => send({ type: 'ping', time: performance.now() }), 1600);
setInterval(transmit, 80);
if (arena) requestAnimationFrame(render);
