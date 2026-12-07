// Original game cues synthesized locally and scheduled on the Web Audio clock.
export function createGameAudio() {
  let context;
  let master;
  let noiseBuffer;
  let enabled = true;
  try { enabled = localStorage.getItem('fighting.sound') !== 'off'; } catch { /* Storage can be unavailable. */ }

  async function unlock() {
    if (!enabled || !globalThis.AudioContext) return;
    try {
      if (!context) {
        context = new AudioContext({ latencyHint: 'interactive' });
        master = context.createGain();
        master.gain.value = 0.48;
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.ratio.value = 5;
        master.connect(compressor).connect(context.destination);
        noiseBuffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.42), context.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      }
      if (context.state !== 'running') await context.resume();
    } catch {
      // Audio can be disabled by the browser. The match still runs.
    }
  }

  function setEnabled(value) {
    enabled = value;
    try { localStorage.setItem('fighting.sound', enabled ? 'on' : 'off'); } catch { /* Optional preference. */ }
    if (master) master.gain.setTargetAtTime(enabled ? 0.48 : 0, context.currentTime, 0.012);
  }

  function envelope(source, time, duration, volume, attack = 0.004, filter = null) {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    if (filter) source.connect(filter).connect(gain);
    else source.connect(gain);
    gain.connect(master);
    source.onended = () => {
      source.disconnect();
      filter?.disconnect();
      gain.disconnect();
    };
    source.start(time);
    source.stop(time + duration + 0.01);
  }

  function tone(time, from, to, duration, volume, type = 'sine') {
    const source = context.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(from, time);
    source.frequency.exponentialRampToValueAtTime(to, time + duration);
    envelope(source, time, duration, volume);
  }

  function noise(time, from, to, duration, volume, attack = 0.004) {
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.75;
    filter.frequency.setValueAtTime(from, time);
    filter.frequency.exponentialRampToValueAtTime(to, time + duration);
    envelope(source, time, duration, volume, attack, filter);
  }

  function bell(time, frequency, volume) {
    tone(time, frequency, frequency * 0.998, 0.38, volume);
    tone(time, frequency * 2.41, frequency * 2.39, 0.21, volume * 0.33);
  }

  function play(cue, { remote = false, strength = 'standard' } = {}) {
    if (!enabled || context?.state !== 'running') return;
    const time = context.currentTime + 0.005;
    const heavy = strength === 'heavy';
    const level = heavy ? 1.16 : strength === 'light' ? 0.8 : 1;
    switch (cue) {
      case 'swing':
        noise(time, 470, 1380, heavy ? 0.155 : 0.125, (remote ? 0.17 : 0.26) * level, 0.036);
        break;
      case 'body':
        tone(time, 145, 49, 0.17, 0.48 * level, 'triangle');
        noise(time, 660, 220, 0.11, 0.33 * level);
        if (heavy) tone(time, 76, 39, 0.22, 0.31);
        break;
      case 'head':
        tone(time, 205, 83, 0.13, 0.36 * level, 'triangle');
        noise(time, 2340, 550, 0.124, 0.47 * level);
        if (heavy) tone(time, 96, 52, 0.16, 0.26);
        break;
      case 'block':
        noise(time, 1250, 420, 0.095, 0.32 * level);
        tone(time, 270, 135, 0.08, 0.21 * level, 'triangle');
        break;
      case 'break':
        noise(time, 2950, 360, 0.26, 0.48);
        tone(time, 121, 42, 0.29, 0.47, 'triangle');
        tone(time + 0.025, 458, 168, 0.18, 0.22);
        break;
      case 'countdown':
        tone(time, 530, 527, 0.10, 0.21);
        break;
      case 'start':
        bell(time, 730, 0.32);
        break;
      case 'finish':
        bell(time, 660, 0.28);
        bell(time + 0.165, 660, 0.23);
        break;
    }
  }

  return { unlock, setEnabled, play, get enabled() { return enabled; } };
}
