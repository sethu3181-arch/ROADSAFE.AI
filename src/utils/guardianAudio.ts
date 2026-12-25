import { GuardianAlertLevel } from '../types/guardian';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx) return audioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  audioCtx = new Ctor();
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freqHz, ctx.currentTime + startOffsetSec);

  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffsetSec);
  gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + startOffsetSec + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffsetSec + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffsetSec);
  osc.stop(ctx.currentTime + startOffsetSec + durationSec + 0.02);
}

/**
 * Play a restrained, non-distracting audible tone matching the Guardian warning tier.
 * Silently no-ops if Web Audio is blocked or unavailable.
 */
export function playGuardianAlertSound(level: GuardianAlertLevel): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    switch (level) {
      case 'INFORMATION':
        playTone(ctx, 520, 0, 0.09, 0.03);
        break;
      case 'CAUTION':
        playTone(ctx, 440, 0, 0.16, 0.06);
        break;
      case 'CONFLICT ALERT':
        playTone(ctx, 660, 0, 0.14, 0.09);
        playTone(ctx, 554, 0.18, 0.16, 0.09);
        break;
      case 'URGENT CONFLICT ALERT':
        playTone(ctx, 880, 0, 0.11, 0.12);
        playTone(ctx, 880, 0.14, 0.11, 0.12);
        playTone(ctx, 1046, 0.28, 0.18, 0.13);
        break;
    }
  } catch {
    // Non-fatal in headless or muted browsers
  }
}
