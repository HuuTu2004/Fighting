import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer as httpServer } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import sirv from 'sirv';
import { WebSocket, WebSocketServer } from 'ws';
import { createPhoneCameraRelay } from './phone-camera.js';
import { COUNTDOWN_TICKS, TICK_RATE, clamp, makeRound, neutralInput, stepRound } from '../shared/game.js';
import { normalizeArm, normalizeRig } from '../shared/rig.js';
import { CHARGE_TELL_MS, keyboardStrength, trackedStrength } from '../shared/strike.js';

const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const keyPath = process.env.TLS_KEY;
const certPath = process.env.TLS_CERT;
if (Boolean(keyPath) !== Boolean(certPath)) throw new Error('Set both TLS_KEY and TLS_CERT.');

const server = keyPath
  ? httpsServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) })
  : httpServer();
const assets = dev
  ? (await (await import('vite')).createServer({
      server: { middlewareMode: true, hmr: false, allowedHosts: process.env.PUBLIC_HOST ? [process.env.PUBLIC_HOST] : [] },
    })).middlewares
  : sirv('dist', { etag: true });
server.on('request', (request, response) => {
  if (request.url?.split('?')[0] === '/health') {
    response.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    return;
  }
  assets(request, response, () => response.writeHead(404).end('Not found'));
});

const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048 });
const rooms = new Map();
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

server.on('upgrade', (request, socket, head) => {
  if (request.url !== '/match') {
    socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
    return;
  }
  try {
    if (new URL(request.headers.origin).host !== request.headers.host) throw new Error();
  } catch {
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  sockets.handleUpgrade(request, socket, head, (connection) => {
    sockets.emit('connection', connection);
  });
});

function send(client, message) {
  if (client.socket.readyState === WebSocket.OPEN) client.socket.send(JSON.stringify(message));
}

function broadcast(room, message) {
  for (const client of room.clients) send(client, message);
}

function error(client, text) {
  send(client, { type: 'error', text });
}

function state(room) {
  return { type: 'state', phase: room.phase, countdown: room.countdown, ...room.round };
}

function leave(client, notify = true) {
  const room = client.room;
  if (!room) return;
  room.clients.splice(room.clients.indexOf(client), 1);
  client.room = null;
  if (notify) send(client, { type: 'left' });
  if (!room.clients.length) {
    rooms.delete(room.code);
    return;
  }
  room.phase = 'waiting';
  room.countdown = 0;
  room.round = makeRound();
  const remaining = room.clients[0];
  remaining.input = neutralInput();
  remaining.attack = null;
  remaining.charge = null;
  remaining.ready = false;
  send(remaining, { type: 'joined', code: room.code, slot: 0, opponentLeft: true });
  broadcast(room, state(room));
}

function enter(client, code) {
  if (client.room) return error(client, 'You are already in a room.');
  if (code === null) {
    if (rooms.size >= 1000) return error(client, 'The server is full.');
    do {
      code = Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join('');
    } while (rooms.has(code));
    rooms.set(code, { code, clients: [], phase: 'waiting', countdown: 0, round: makeRound() });
  }
  const room = rooms.get(code);
  if (!room || room.clients.length === 2) return error(client, 'The room is full or the code is invalid.');
  const slot = room.clients.length;
  client.room = room;
  client.ready = false;
  client.input = neutralInput();
  client.attack = null;
  client.charge = null;
  room.clients.push(client);
  send(client, { type: 'joined', code, slot });
  if (room.clients.length === 2) begin(room);
  broadcast(room, state(room));
}

function begin(room) {
  room.round = makeRound();
  room.phase = 'countdown';
  room.countdown = COUNTDOWN_TICKS;
  for (const client of room.clients) {
    client.ready = false;
    client.attack = null;
    client.charge = null;
    client.input = neutralInput();
    client.inputAt = 0;
  }
}

function finiteAxis(value) {
  return Number.isFinite(value) ? clamp(value, -1, 1) : 0;
}

function sanitizeInput(message) {
  const rig = normalizeRig(message.rig);
  const input = { x: finiteAxis(message.x), z: finiteAxis(message.z), guard: message.guard === true, rig };
  input.guardTracked = input.guard && Boolean(rig) && message.guardTracked !== false;
  for (const [key, size] of [['pose', 6], ['legs', 8]]) {
    const sample = message[key];
    if (Array.isArray(sample) && sample.length === size && sample.every(Number.isFinite)) {
      input[key] = sample.map(finiteAxis);
    }
  }
  return input;
}

function acceptInput(client, message) {
  if (client.room?.phase !== 'playing') return;
  client.input = sanitizeInput(message);
  client.inputAt = performance.now();
}

function attackCommand(message, id, seq, strength = 'light') {
  const trace = Array.isArray(message.trace) && message.trace.length === 2 ? message.trace.map(normalizeArm) : null;
  if (message.trace != null && !trace?.every(Boolean)) return null;
  return { id, seq, hand: message.hand, aim: message.aim === 'head' ? 'head' : 'body', trace,
    strength: trace ? trackedStrength(trace, message.sampleMs) : strength };
}

const phoneRelay = createPhoneCameraRelay(send, sanitizeInput, (client, message) => {
  if (client.attack) return null;
  const seq = client.phoneSequence + 1;
  const attack = attackCommand(message, `p${seq}`, seq);
  if (!attack) return null;
  client.phoneSequence = seq;
  client.charge = null;
  client.attack = attack;
  const { id, hand, aim, strength } = attack;
  return { id, seq, hand, aim, strength, tracked: Boolean(attack.trace) };
});

sockets.on('connection', (socket) => {
  const client = { socket, room: null, input: neutralInput(), attack: null, charge: null,
    lastSequence: 0, phoneSequence: 0, inputAt: 0 };
  let windowStart = performance.now();
  let messageCount = 0;
  let alive = true;
  const heartbeat = setInterval(() => {
    if (!alive) return socket.terminate();
    alive = false;
    socket.ping();
  }, 15_000);
  socket.on('pong', () => { alive = true; });
  socket.on('error', () => {});
  socket.on('close', () => {
    clearInterval(heartbeat);
    phoneRelay.disconnect(client);
    leave(client, false);
  });
  socket.on('message', (bytes, binary) => {
    if (binary) return;
    const now = performance.now();
    if (now - windowStart >= 1000) {
      windowStart = now;
      messageCount = 0;
    }
    if (++messageCount > 180) return socket.close(1008);
    let message;
    try { message = JSON.parse(bytes); } catch { return; }
    if (!message || typeof message !== 'object') return;
    if (phoneRelay.handle(client, message)) return;
    switch (message.type) {
      case 'create': enter(client, null); break;
      case 'join':
        if (typeof message.code === 'string' && /^[A-Z2-9]{5}$/.test(message.code)) enter(client, message.code);
        else error(client, 'A room code must have five characters.');
        break;
      case 'leave': leave(client); break;
      case 'input': acceptInput(client, message); break;
      case 'charge': {
        const room = client.room;
        if (room?.phase !== 'playing' || client.charge || !['left', 'right'].includes(message.hand)) break;
        const fighter = room.round.fighters[room.clients.indexOf(client)];
        if (!fighter.guard && room.round.tick >= fighter.stunUntil) {
          client.charge = { hand: message.hand, time: now };
        }
        break;
      }
      case 'charge_cancel': client.charge = null; break;
      case 'attack':
        if (client.room?.phase === 'playing' && ['left', 'right'].includes(message.hand)
            && Number.isSafeInteger(message.seq) && message.seq > client.lastSequence) {
          client.lastSequence = message.seq;
          const strength = client.charge?.hand === message.hand ? keyboardStrength(now - client.charge.time) : 'light';
          client.charge = null;
          client.attack ??= attackCommand(message, `d${message.seq}`, message.seq, strength);
        }
        break;
      case 'rematch':
        if (client.room?.phase === 'finished') {
          client.ready = true;
          if (client.room.clients.every((member) => member.ready)) begin(client.room);
          broadcast(client.room, state(client.room));
        }
        break;
      case 'ping': send(client, { type: 'pong', time: message.time }); break;
    }
  });
});

const stepTime = 1000 / TICK_RATE;
let nextStep = performance.now() + stepTime;
function tick() {
  for (const room of rooms.values()) {
    if (room.phase === 'countdown') {
      if (--room.countdown <= 0) room.phase = 'playing';
      if (room.countdown % 12 === 0) broadcast(room, state(room));
    } else if (room.phase === 'playing') {
      const now = performance.now();
      const guardBefore = room.round.fighters.map((fighter) => fighter.guard);
      const finished = stepRound(room.round, room.clients.map((client, index) => {
        const display = now - client.inputAt < 240 ? client.input : neutralInput();
        const phone = phoneRelay.inputFor(client, now);
        const input = phone ? { ...phone, x: display.x || phone.x, z: display.z || phone.z,
          guard: display.guard || phone.guard, guardTracked: !display.guard && phone.guardTracked } : display;
        const attack = client.attack;
        client.attack = null;
        if (input.guard || room.round.fighters[index].stunUntil > room.round.tick) client.charge = null;
        const charging = client.charge !== null && now - client.charge.time >= CHARGE_TELL_MS;
        return { ...input, attack: attack?.hand, aim: attack?.aim, attackId: attack?.id, trace: attack?.trace,
          strength: attack?.strength, charging, ack: client.lastSequence, phoneAck: client.phoneSequence };
      }));
      if (finished) room.phase = 'finished';
      const urgent = room.round.fighters.some((fighter, index) => fighter.attackTick === room.round.tick
        || room.round.impacts[index]?.tick === room.round.tick || fighter.guard !== guardBefore[index]);
      if (finished || urgent || room.round.tick % 2 === 0) {
        const snapshot = state(room);
        for (const client of room.clients) {
          if (finished || client.socket.bufferedAmount < (urgent ? 8192 : 4096)) send(client, snapshot);
        }
      }
    }
  }
}

function loop() {
  let steps = 0;
  while (performance.now() >= nextStep && steps < 5) {
    tick();
    nextStep += stepTime;
    steps += 1;
  }
  if (steps === 5) nextStep = performance.now() + stepTime;
  setTimeout(loop, Math.max(1, nextStep - performance.now()));
}

server.listen(port, host, () => {
  console.log(`Fighting: ${keyPath ? 'https' : 'http'}://localhost:${port}`);
  loop();
});
