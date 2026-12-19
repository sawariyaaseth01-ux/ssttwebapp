export const SOUND_OPTIONS = [
  ['none', 'No Sound (Muted)'],
  ['chime', 'Soft Chime'],
  ['bell', 'Desk Bell'],
  ['ping', 'Crisp Ping'],
  ['pulse', 'Double Pulse'],
];

export function playNotifySound(mode = 'chime') {
  if (!mode || mode === 'none' || typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const t = ctx.currentTime;
    const tone = (freq, start, dur, type = 'sine', peak = 0.12) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };

    if (mode === 'chime') {
      tone(587.33, t, 0.16, 'sine', 0.11);
      tone(880, t + 0.09, 0.24, 'sine', 0.11);
    } else if (mode === 'bell') {
      tone(1046.5, t, 0.35, 'triangle', 0.13);
      tone(1567.98, t, 0.22, 'sine', 0.05);
    } else if (mode === 'ping') {
      tone(1318.5, t, 0.14, 'sine', 0.12);
    } else if (mode === 'pulse') {
      tone(740, t, 0.1, 'triangle', 0.11);
      tone(740, t + 0.14, 0.12, 'triangle', 0.12);
    }
    setTimeout(() => ctx.close().catch(() => {}), 700);
  } catch {
    // Ignore autoplay or Web Audio restrictions
  }
}
