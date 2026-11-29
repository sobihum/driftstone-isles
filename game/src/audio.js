// All sound is synthesized in the browser: no audio files. A master gain keeps the mix gentle,
// and every effect is built from short oscillators and filtered noise bursts.

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let wind = null;

  function ensure() {
    if (ctx) return true;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    try {
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = 0.32;
      master.connect(ctx.destination);
      const frames = Math.floor(ctx.sampleRate * 0.5);
      noiseBuffer = ctx.createBuffer(1, frames, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Quiet wind under everything: looped noise through a low filter whose cut-off breathes on a very
   * slow oscillator, so the ambience never repeats as an obvious hiss.
   */
  function startWind() {
    if (wind || !ensure()) return;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.045, ctx.currentTime + 3.5);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 160;
    lfo.connect(lfoGain).connect(filter.frequency);
    source.connect(filter).connect(gain).connect(master);
    source.start();
    lfo.start();
    wind = { source, filter, gain, lfo };
  }

  function wake() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    startWind();
  }

  function tone(freq, duration, { type = 'sine', gain = 0.22, to = null, delay = 0, attack = 0.005 } = {}) {
    if (!ensure()) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (to !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), now + duration);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(env).connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function noise(duration, { gain = 0.2, cutoff = 900, q = 0.8, delay = 0, sweepTo = null } = {}) {
    if (!ensure()) return;
    const now = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(cutoff, now);
    filter.Q.value = q;
    if (sweepTo !== null) filter.frequency.exponentialRampToValueAtTime(Math.max(60, sweepTo), now + duration);
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(env).connect(master);
    source.start(now);
    source.stop(now + duration + 0.02);
  }

  return {
    wake,
    mine() {
      noise(0.11, { gain: 0.26, cutoff: 620, sweepTo: 220 });
      tone(96, 0.09, { type: 'triangle', gain: 0.12, to: 62 });
    },
    place() {
      noise(0.06, { gain: 0.12, cutoff: 1200 });
      tone(210, 0.08, { type: 'square', gain: 0.07, to: 150 });
    },
    /** The Upfall letting go: a short airy whoosh climbing as the block comes loose. */
    whoosh() {
      noise(0.5, { gain: 0.17, cutoff: 240, sweepTo: 2400, q: 1.5 });
      tone(140, 0.46, { type: 'sine', gain: 0.06, to: 430, attack: 0.04 });
    },
    jump() {
      tone(240, 0.13, { type: 'sine', gain: 0.09, to: 380 });
    },
    footstep() {
      noise(0.06, { gain: 0.05, cutoff: 340, q: 0.6 });
    },
    bedrock() {
      noise(0.14, { gain: 0.2, cutoff: 1800, q: 2 });
      tone(120, 0.16, { type: 'sawtooth', gain: 0.06, to: 88 });
    },
    crystal(n) {
      const base = 523.25 * Math.pow(2, Math.min(n - 1, 5) / 12);
      [0, 4, 7, 12].forEach((semis, i) => {
        tone(base * Math.pow(2, semis / 12), 0.5, { type: 'triangle', gain: 0.13, delay: i * 0.07 });
      });
      tone(1567, 1.0, { type: 'sine', gain: 0.05, delay: 0.24 });
    },
    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((freq, i) => {
        tone(freq, 1.4, { type: 'triangle', gain: 0.12, delay: i * 0.14 });
        tone(freq / 2, 1.6, { type: 'sine', gain: 0.08, delay: i * 0.14 });
      });
      tone(261.63, 2.2, { type: 'sine', gain: 0.1, delay: 0.6 });
    },
    lose() {
      tone(330, 1.6, { type: 'sawtooth', gain: 0.09, to: 55 });
      tone(220, 1.8, { type: 'sine', gain: 0.1, to: 42 });
      noise(1.1, { gain: 0.08, cutoff: 400, sweepTo: 90 });
    },
    drift() {
      tone(320, 0.5, { type: 'sine', gain: 0.035, to: 520 });
    },
  };
}
