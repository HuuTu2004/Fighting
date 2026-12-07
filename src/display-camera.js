import { neutralInput } from '../shared/game.js';

export function createDisplayCamera(send, onChange, onAttack) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('phone-dialog');
  let connected = false;
  let input = null;
  let receivedAt = 0;
  let inviteTimer;
  let code;

  function setView(status, showInvite = false) {
    $('phone-pair-status').textContent = status;
    $('phone-invite').hidden = !showInvite;
    $('phone-refresh').hidden = connected;
    $('phone-disconnect').hidden = !connected;
    $('phone-camera').textContent = connected ? 'Phone connected' : 'Use phone camera';
  }

  function reset() {
    const changed = connected;
    connected = false;
    input = null;
    receivedAt = 0;
    code = null;
    clearTimeout(inviteTimer);
    setView('Phone disconnected. Create a new code to pair again.');
    if (changed) onChange();
  }

  function request() {
    setView(send({ type: 'camera_create' }) ? 'Creating a pairing code…' : 'The display is reconnecting. Try again in a moment.');
  }

  async function showInvite(message) {
    code = message.code;
    const url = new URL('/', location.origin);
    url.searchParams.set('camera', code);
    $('phone-link').value = url.href;
    $('phone-qr').hidden = true;
    $('phone-local-note').hidden = location.protocol === 'https:'
      && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    setView('Scan with your phone to pair. The link expires in two minutes.', true);
    clearTimeout(inviteTimer);
    inviteTimer = setTimeout(() => {
      code = null;
      setView('Pairing link expired. Choose New code.');
    }, message.expiresIn);
    try {
      const { default: qr } = await import('qrcode');
      if (code !== message.code || connected) return;
      await qr.toCanvas($('phone-qr'), url.href, { width: 202, margin: 2, color: { dark: '#20253D', light: '#FFFFFF' } });
      $('phone-qr').hidden = false;
    } catch {
      // The text link also works if the code cannot be drawn.
    }
  }

  function consume(message) {
    switch (message.type) {
      case 'camera_invite':
        void showInvite(message);
        return true;
      case 'camera_connected':
        connected = true;
        code = null;
        clearTimeout(inviteTimer);
        setView('Phone paired. Enable the camera on the phone.');
        onChange();
        return true;
      case 'camera_input':
        if (connected) {
          input = message.active ? message.input : null;
          receivedAt = performance.now();
        }
        return true;
      case 'camera_attack':
        if (connected) onAttack(message);
        return true;
      case 'camera_closed':
        reset();
        return true;
      default:
        return false;
    }
  }

  $('phone-camera').onclick = () => {
    dialog.showModal();
    if (connected) setView('Phone paired. The display uses its pose data.');
    else request();
  };
  $('phone-close').onclick = () => dialog.close();
  $('phone-refresh').onclick = () => {
    send({ type: 'camera_leave' });
    request();
  };
  $('phone-disconnect').onclick = () => send({ type: 'camera_leave' });
  $('phone-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('phone-link').value);
      $('phone-copy').textContent = 'Copied';
      setTimeout(() => { $('phone-copy').textContent = 'Copy link'; }, 1500);
    } catch {
      $('phone-link').select();
    }
  };

  return {
    consume,
    reset,
    disconnect() {
      send({ type: 'camera_leave' });
      reset();
    },
    get connected() { return connected; },
    read() {
      return connected && input && performance.now() - receivedAt < 250 ? input : neutralInput();
    },
  };
}
