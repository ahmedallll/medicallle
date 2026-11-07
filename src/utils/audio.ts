/**
 * MediFlow DZ — Web Audio Chime Utility
 * Generates an elegant medical clinic chime when calling patients to consultation.
 */

let sharedAudioContext: AudioContext | null = null;

export function playClinicChime(): void {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new AudioContextClass();
    }

    if (sharedAudioContext.state === 'suspended') {
      sharedAudioContext.resume();
    }

    const now = sharedAudioContext.currentTime;

    const gainNode = sharedAudioContext.createGain();
    gainNode.gain.setValueAtTime(0.3, now);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    gainNode.connect(sharedAudioContext.destination);

    // Tone 1: E5 (659.25 Hz)
    const osc1 = sharedAudioContext.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(659.25, now);
    osc1.connect(gainNode);
    osc1.start(now);
    osc1.stop(now + 0.3);

    // Tone 2: G5 (783.99 Hz)
    const osc2 = sharedAudioContext.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(783.99, now + 0.3);
    osc2.connect(gainNode);
    osc2.start(now + 0.3);
    osc2.stop(now + 1.2);
  } catch (err) {
    console.warn('Could not play clinic calling chime:', err);
  }
}

// Keep backward compatibility alias
export const playScanSuccessChime = playClinicChime;
