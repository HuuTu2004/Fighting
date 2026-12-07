import assert from 'node:assert/strict';
import test from 'node:test';
import { createPhoneCameraRelay } from '../server/phone-camera.js';

function endpoint() {
  return { socket: { bufferedAmount: 0 }, messages: [] };
}

test('phone input reaches only its paired display and expires when unpaired', () => {
  const relay = createPhoneCameraRelay((client, message) => client.messages.push(message), ({ x }) => ({ x }));
  const display = endpoint();
  const phone = endpoint();
  const other = endpoint();
  relay.handle(display, { type: 'camera_create' });
  const { code } = display.messages[0];
  assert.match(code, /^[A-Z2-9]{8}$/);
  relay.handle(phone, { type: 'camera_join', code });
  assert.equal(phone.messages.at(-1).type, 'camera_connected');
  relay.handle(other, { type: 'camera_join', code });
  assert.equal(other.messages.at(-1).type, 'camera_error');
  relay.handle(other, { type: 'camera_input', active: true, x: -1 });
  assert.equal(display.messages.at(-1).type, 'camera_connected');

  relay.handle(phone, { type: 'camera_input', active: true, x: 1, video: 'test-data' });
  assert.deepEqual(display.messages.at(-1), { type: 'camera_input', active: true, input: { x: 1 } });
  assert.equal(relay.handle(phone, { type: 'create' }), true);
  relay.disconnect(phone);
  assert.equal(display.messages.at(-1).type, 'camera_closed');
  relay.handle(other, { type: 'camera_join', code });
  assert.equal(other.messages.at(-1).type, 'camera_error');
});

test('phone can trigger a game action only in the paired display’s active match', () => {
  const relay = createPhoneCameraRelay((client, message) => client.messages.push(message), () => ({}),
    (display, message) => {
      display.pendingAttack = { hand: message.hand, aim: message.aim };
      return display.pendingAttack;
    });
  const display = endpoint();
  const phone = endpoint();
  relay.handle(display, { type: 'camera_create' });
  relay.handle(phone, { type: 'camera_join', code: display.messages.at(-1).code });

  const punch = { type: 'camera_attack', hand: 'right', aim: 'head' };
  relay.handle(phone, punch);
  assert.equal(display.messages.at(-1).type, 'camera_connected');
  display.room = { phase: 'playing' };
  relay.handle(phone, { type: 'camera_input', active: true });
  relay.handle(phone, punch);
  assert.deepEqual(display.pendingAttack, { hand: 'right', aim: 'head' });
  assert.deepEqual(display.messages.at(-1), punch);
});
