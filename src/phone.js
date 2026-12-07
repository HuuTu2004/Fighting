import { CameraControls } from './camera.js';
import { neutralInput } from '../shared/game.js';

const code = new URLSearchParams(location.search).get('camera')?.toUpperCase();
document.body.replaceChildren(document.getElementById('phone-view').content.cloneNode(true));
document.title = 'Fighting · Phone camera';
const $ = (id) => document.getElementById(id);
const enable = $('receiver-enable');
const status = $('receiver-status');
let socket;
let paired = false;
let activeLast = false;
let screenLock;
let lockRequestedFor;

const camera = new CameraControls($('phone-video'), cameraStatus, (hand, aim, trace, sampleMs) => {
  if (!paired || !sendSample(true)) return;
  send({ type: 'camera_attack', hand, aim, trace, sampleMs });
}, () => sendSample());

function cameraStatus(message) {
  if ($('receiver-camera-status').textContent !== message) $('receiver-camera-status').textContent = message;
  $('receiver-calibrate').hidden = !camera.worker;
  enable.textContent = camera.attempt ? 'Disable camera' : 'Enable camera';
  const stream = camera.stream;
  if (stream && stream !== lockRequestedFor && navigator.wakeLock && !document.hidden) {
    lockRequestedFor = stream;
    void navigator.wakeLock.request('screen').then((lock) => {
      if (camera.stream !== stream || !paired || document.hidden) return lock.release();
      screenLock = lock;
      lock.addEventListener('release', () => {
        if (screenLock === lock) screenLock = null;
      }, { once: true });
    }).catch(() => {});
  } else if (!stream && screenLock) {
    void screenLock.release().catch(() => {});
  }
}

function send(message) {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(message));
  return true;
}

let lastSent = -Infinity;
function sendSample(force = false) {
  if (!paired) return false;
  const active = Boolean(camera.stream && !document.hidden);
  if (!active && !activeLast) return false;
  const now = performance.now();
  if (active && !force && (socket.bufferedAmount >= 1024 || now - lastSent < 14)) return false;
  const sent = send({ type: 'camera_input', active, ...(active ? camera.read() : neutralInput()) });
  if (sent) {
    activeLast = active;
    lastSent = now;
  }
  return sent && active;
}

function stopCamera() {
  camera.stop();
  cameraStatus('Camera is off.');
  sendSample();
}

function disconnected(message) {
  paired = false;
  enable.disabled = true;
  stopCamera();
  status.textContent = message;
}

if (!code || !/^[A-Z2-9]{8}$/.test(code)) {
  disconnected('Scan a pairing code from the game display.');
} else {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${protocol}//${location.host}/match`);
  socket.onopen = () => send({ type: 'camera_join', code });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === 'camera_connected') {
      paired = true;
      enable.disabled = false;
      status.textContent = 'Connected to display';
    } else if (message.type === 'camera_error') {
      disconnected(message.text);
      socket.close();
    } else if (message.type === 'camera_closed') {
      disconnected('Display disconnected. Scan a new pairing code.');
      socket.close();
    }
  };
  socket.onclose = () => {
    if (paired || status.textContent === 'Connecting to display…') {
      disconnected('Connection lost. Scan a new pairing code.');
    }
  };
}

enable.onclick = () => {
  if (camera.attempt) stopCamera();
  else if (paired) camera.start();
};
$('receiver-mode').onchange = (event) => camera.setMode(event.target.value);
$('receiver-calibrate').onclick = () => camera.recalibrate();
document.addEventListener('visibilitychange', () => {
  if (document.hidden && camera.attempt) stopCamera();
});
window.addEventListener('pagehide', () => {
  if (paired) send({ type: 'camera_leave' });
  socket?.close();
});
setInterval(sendSample, 80);
