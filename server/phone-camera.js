import { randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIRING_MS = 120_000;

export function createPhoneCameraRelay(send, sanitizeInput, queueAttack = () => null) {
  const pairings = new Map();

  function disconnect(client) {
    const pairing = client.cameraPairing;
    if (!pairing) return;
    pairings.delete(pairing.code);
    pairing.display.cameraPairing = null;
    if (pairing.phone) pairing.phone.cameraPairing = null;
    send(pairing.display, { type: 'camera_closed' });
    if (pairing.phone) send(pairing.phone, { type: 'camera_closed' });
  }

  function create(display) {
    let pairing = display.cameraPairing;
    if (pairing?.phone) return send(display, { type: 'camera_connected' });
    if (!pairing || pairing.expiresAt <= performance.now()) {
      if (pairing) pairings.delete(pairing.code);
      let code;
      do {
        code = Array.from(randomBytes(8), (value) => ALPHABET[value & 31]).join('');
      } while (pairings.has(code));
      pairing = { code, display, phone: null, expiresAt: performance.now() + PAIRING_MS };
      pairings.set(code, pairing);
      display.cameraPairing = pairing;
    }
    send(display, { type: 'camera_invite', code: pairing.code, expiresIn: pairing.expiresAt - performance.now() });
  }

  function join(phone, code) {
    const pairing = typeof code === 'string' && /^[A-Z2-9]{8}$/.test(code) ? pairings.get(code) : null;
    const now = performance.now();
    if (phone.room || phone.cameraPairing || !pairing || pairing.phone || pairing.expiresAt <= now) {
      send(phone, { type: 'camera_error', text: 'This camera link has expired or is already in use. Scan a new code.' });
      return;
    }
    pairing.phone = phone;
    phone.cameraPairing = pairing;
    send(phone, { type: 'camera_connected' });
    send(pairing.display, { type: 'camera_connected' });
  }

  function handle(client, message) {
    const pairing = client.cameraPairing;
    const isPhone = pairing?.phone === client;

    switch (message.type) {
      case 'camera_create':
        if (!isPhone) create(client);
        break;
      case 'camera_join':
        join(client, message.code);
        break;
      case 'camera_leave':
        disconnect(client);
        break;
      case 'camera_input':
        if (isPhone) {
          pairing.input = message.active === true ? sanitizeInput(message) : null;
          pairing.inputAt = performance.now();
          if (!pairing.input || pairing.display.socket.bufferedAmount < 2048) {
            send(pairing.display, { type: 'camera_input', active: Boolean(pairing.input), input: pairing.input });
          }
        }
        break;
      case 'camera_attack':
        if (isPhone && pairing.display.room?.phase === 'playing' && pairing.input
          && performance.now() - pairing.inputAt < 220 && (message.hand === 'left' || message.hand === 'right')) {
          const attack = queueAttack(pairing.display, message);
          if (attack) send(pairing.display, { type: 'camera_attack', ...attack });
        }
        break;
      default:
        return Boolean(isPhone && message.type !== 'ping');
    }
    return true;
  }

  function inputFor(client, now) {
    const pairing = client.cameraPairing;
    if (pairing?.phone && pairing.input && now - pairing.inputAt < 220) return pairing.input;
    return null;
  }

  return { handle, disconnect, inputFor };
}
