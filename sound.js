'use strict';

// Pure Web Audio synthesizer for crisp mechanical split-flap clicks.
// Only plays in direct response to user gestures; never emits silent keep-alive audio.
const FlipSound = (() => {
  let ctx = null;
  let noiseBuf = null;
  let enabled = true;

  function ensureContext() {
    if (!enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!noiseBuf && ctx) {
      try {
        const len = Math.max(1, Math.floor(ctx.sampleRate * 0.08));
        noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          // Fast-decay white noise seed for crisp paper/plastic flap snap
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
        }
      } catch {
        noiseBuf = null;
      }
    }
    return ctx;
  }

  function triggerNoise(ac, start, duration, freq, q, gainPeak) {
    if (!noiseBuf) return;
    const noiseNode = ac.createBufferSource();
    noiseNode.buffer = noiseBuf;
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, start);
    filter.Q.setValueAtTime(q, start);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    noiseNode.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    noiseNode.start(start);
    noiseNode.stop(start + duration + 0.01);
  }

  function triggerThump(ac, start, startFreq, endFreq, duration, gainPeak) {
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreq, start);
    osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    if (!enabled && ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }
  }

  // Forward crisp split-flap "ka-pak" sound
  function playFlip(direction = 1) {
    const ac = ensureContext();
    if (!ac) return;
    try {
      const now = ac.currentTime;
      if (direction >= 0) {
        // Initial latch release tick
        triggerNoise(ac, now, 0.018, 2800, 2.2, 0.16);
        // Gravity landing "pak" against bottom stop
        triggerNoise(ac, now + 0.036, 0.032, 1650, 1.4, 0.34);
        triggerThump(ac, now + 0.036, 260, 88, 0.042, 0.19);
      } else {
        // Softer reverse flick
        triggerNoise(ac, now, 0.024, 1150, 1.6, 0.22);
        triggerThump(ac, now, 180, 78, 0.036, 0.12);
      }
    } catch { /* Silent fallback if audio playback fails */ }
  }

  function playSwap() {
    const ac = ensureContext();
    if (!ac) return;
    try {
      const now = ac.currentTime;
      triggerNoise(ac, now, 0.024, 1900, 1.6, 0.2);
      triggerNoise(ac, now + 0.055, 0.028, 1500, 1.4, 0.24);
      triggerThump(ac, now + 0.055, 220, 95, 0.04, 0.13);
    } catch {}
  }

  function playSetWin() {
    const ac = ensureContext();
    if (!ac) return;
    try {
      const now = ac.currentTime;
      triggerNoise(ac, now, 0.028, 2100, 1.8, 0.24);
      triggerThump(ac, now, 523.25, 523.25, 0.09, 0.11);
      triggerThump(ac, now + 0.095, 659.25, 659.25, 0.13, 0.12);
    } catch {}
  }

  function suspend() {
    if (ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }
  }

  function close() {
    if (ctx) {
      const old = ctx;
      ctx = null;
      noiseBuf = null;
      old.close().catch(() => {});
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', close);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspend();
    });
  }

  return { setEnabled, playFlip, playSwap, playSetWin, suspend, close };
})();
