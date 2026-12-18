// Saffron Harbor — tiny WebAudio synth: no audio files, everything is
// oscillators and filtered noise generated at play time.
let ctx = null;
let muted = false;
export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }
function ensureCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(freq, dur, type, gain, slideTo, delay) {
  if (muted) return;
  const ac = ensureCtx(); if (!ac) return;
  const t0 = ac.currentTime + (delay || 0);
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(gain || 0.08, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}
export function sfx(name) {
  if (muted) return;
  switch (name) {
    case 'draw':  tone(620, 0.09, 'triangle', 0.05, 880); break;
    case 'play':  tone(330, 0.12, 'triangle', 0.09, 520); tone(990, 0.06, 'sine', 0.04, null, 0.05); break;
    case 'win':   [523, 659, 784].forEach((f, i) => tone(f, 0.16, 'triangle', 0.09, null, i * 0.07)); break;
    case 'lose':  tone(392, 0.22, 'sawtooth', 0.05, 196); break;
    case 'hit':   tone(140, 0.18, 'square', 0.07, 70); break;
    case 'shield':tone(880, 0.14, 'sine', 0.07, 1320); break;
    case 'heal':  tone(523, 0.2, 'sine', 0.06, 784); break;
    case 'click': tone(740, 0.05, 'square', 0.03); break;
    case 'fanfare': [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, null, i * 0.11)); break;
    case 'dirge': [330, 294, 262, 196].forEach((f, i) => tone(f, 0.34, 'triangle', 0.09, null, i * 0.16)); break;
  }
}
