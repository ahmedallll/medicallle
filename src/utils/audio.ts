/**
 * MediFlow DZ — Realistic Clinic PA Chime & Vocal Patient Call Engine
 *
 * Replaces artificial oscillator pitch-ramps with physically-inspired multi-partial
 * acoustic chime synthesis (tubular bell / vibraphone partials + soft felt-mallet
 * attack + warm PA room filtering) paired with optional bilingual (FR/AR) Web Speech
 * announcements for ticket numbers and patient names.
 */

import { CallChimeStyle } from '../types';

export interface PatientCallSoundOptions {
  ticketNumber?: string | number;
  patientName?: string;
  language?: 'fr' | 'ar';
  style?: CallChimeStyle;
  announceVoice?: boolean;
  privacyMode?: boolean;
  soundEnabled?: boolean;
  callSignature?: string;
}

let sharedAudioContext: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let pendingSpeechTimer: number | null = null;
let speechGeneration = 0;
let lastTriggeredSignature = '';
let lastTriggeredAt = 0;

interface ChimeNote {
  freq: number;
  offsetSec: number;
  durationSec: number;
  level: number;
}

const CHIME_PATTERNS: Record<CallChimeStyle, ChimeNote[]> = {
  // Classic 4-note warm Hospital / Clinic PA cadence (G4 - B4 - D5 - G5)
  hospital_pa: [
    { freq: 392.0, offsetSec: 0.0, durationSec: 1.05, level: 0.72 },
    { freq: 493.88, offsetSec: 0.21, durationSec: 1.05, level: 0.78 },
    { freq: 587.33, offsetSec: 0.42, durationSec: 1.15, level: 0.85 },
    { freq: 783.99, offsetSec: 0.65, durationSec: 1.65, level: 1.0 },
  ],
  // Warm 4-note ascending marimba/vibraphone reception motif (F4 - A4 - C5 - F5)
  warm_bell: [
    { freq: 349.23, offsetSec: 0.0, durationSec: 1.1, level: 0.76 },
    { freq: 440.0, offsetSec: 0.24, durationSec: 1.1, level: 0.82 },
    { freq: 523.25, offsetSec: 0.48, durationSec: 1.25, level: 0.88 },
    { freq: 698.46, offsetSec: 0.74, durationSec: 1.7, level: 0.96 },
  ],
  // Crisp mechanical 2-tone brass reception "Ding-Dong" (E5 -> C5)
  reception_ding: [
    { freq: 659.25, offsetSec: 0.0, durationSec: 0.95, level: 0.92 },
    { freq: 523.25, offsetSec: 0.34, durationSec: 1.55, level: 1.0 },
  ],
};

function getAudioContext(): AudioContext | null {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;

    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new AudioContextClass();
      noiseBuffer = null;
    }

    if (sharedAudioContext.state === 'suspended') {
      sharedAudioContext.resume().catch(() => {});
    }

    return sharedAudioContext;
  } catch {
    return null;
  }
}

function getMalletNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.03);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const env = Math.exp(-i / (ctx.sampleRate * 0.0045));
    channel[i] = (Math.random() * 2 - 1) * env;
  }
  noiseBuffer = buffer;
  return buffer;
}

function playAcousticBarNote(
  ctx: AudioContext,
  destination: AudioNode,
  freq: number,
  startTime: number,
  durationSec: number,
  level: number
): void {
  // 1. Soft felt-mallet strike transient
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getMalletNoiseBuffer(ctx);
  const strikeFilter = ctx.createBiquadFilter();
  strikeFilter.type = 'bandpass';
  strikeFilter.frequency.setValueAtTime(Math.min(3000, freq * 3.2), startTime);
  strikeFilter.Q.setValueAtTime(1.8, startTime);
  const strikeGain = ctx.createGain();
  strikeGain.gain.setValueAtTime(0.032 * level, startTime);
  strikeGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.028);

  noiseSrc.connect(strikeFilter);
  strikeFilter.connect(strikeGain);
  strikeGain.connect(destination);
  noiseSrc.start(startTime);
  noiseSrc.stop(startTime + 0.03);

  // 2. Modal bell/vibraphone partials (warm shimmer fundamental + octaves)
  const partials: Array<{
    ratio: number;
    amp: number;
    decayRatio: number;
    attackSec: number;
  }> = [
    { ratio: 0.9988, amp: 0.34, decayRatio: 1.0, attackSec: 0.009 },
    { ratio: 1.0012, amp: 0.34, decayRatio: 1.0, attackSec: 0.009 },
    { ratio: 2.0, amp: 0.18, decayRatio: 0.45, attackSec: 0.005 },
    { ratio: 3.0, amp: 0.06, decayRatio: 0.22, attackSec: 0.003 },
    { ratio: 4.0, amp: 0.02, decayRatio: 0.1, attackSec: 0.002 },
  ];

  for (const p of partials) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * p.ratio, startTime);

    const pGain = ctx.createGain();
    const peak = Math.max(0.001, p.amp * level * 0.42);
    const partialDur = Math.max(0.08, durationSec * p.decayRatio);

    pGain.gain.setValueAtTime(0.0001, startTime);
    pGain.gain.linearRampToValueAtTime(peak, startTime + p.attackSec);
    pGain.gain.exponentialRampToValueAtTime(0.0001, startTime + partialDur);

    osc.connect(pGain);
    pGain.connect(destination);

    osc.start(startTime);
    osc.stop(startTime + partialDur + 0.04);
  }
}

export function playClinicChime(style: CallChimeStyle = 'hospital_pa'): number {
  const notes = CHIME_PATTERNS[style] || CHIME_PATTERNS.hospital_pa;
  const lastNote = notes[notes.length - 1];
  const chimeAttentionMs = Math.round((lastNote ? lastNote.offsetSec : 0.65) * 1000) + 260;

  try {
    const ctx = getAudioContext();
    if (!ctx) return chimeAttentionMs;

    const now = ctx.currentTime + 0.015;

    // Warm PA speaker filter + soft compressor so chord tails never clip
    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.setValueAtTime(3600, now);
    warmthFilter.Q.setValueAtTime(0.55, now);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, now);
    compressor.knee.setValueAtTime(18, now);
    compressor.ratio.setValueAtTime(3, now);
    compressor.attack.setValueAtTime(0.004, now);
    compressor.release.setValueAtTime(0.22, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.85, now);

    warmthFilter.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    for (const note of notes) {
      playAcousticBarNote(
        ctx,
        warmthFilter,
        note.freq,
        now + note.offsetSec,
        note.durationSec,
        note.level
      );
    }
  } catch (err) {
    console.warn('Could not play clinic calling chime:', err);
  }

  return chimeAttentionMs;
}

function formatTicketForSpeech(ticketNumber?: string | number): string {
  const clean = String(ticketNumber ?? '').trim();
  if (!clean) return '';
  return clean
    .replace(/[-_]+/g, ' ')
    .replace(/\b0+(\d)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildPatientCallPhrase(options: {
  ticketNumber?: string | number;
  patientName?: string;
  language?: 'fr' | 'ar';
  privacyMode?: boolean;
}): string {
  const lang = options.language === 'ar' ? 'ar' : 'fr';
  const spokenTicket = formatTicketForSpeech(options.ticketNumber);
  const rawName = String(options.patientName || '').trim();
  const cleanName = options.privacyMode ? '' : rawName;

  if (lang === 'ar') {
    if (spokenTicket && cleanName) {
      return `تذكرة رقم ${spokenTicket}. ${cleanName}، يرجى التوجه إلى قاعة الفحص.`;
    }
    if (spokenTicket) {
      return `تذكرة رقم ${spokenTicket}، يرجى التوجه إلى قاعة الفحص.`;
    }
    if (cleanName) {
      return `${cleanName}، يرجى التوجه إلى قاعة الفحص.`;
    }
    return 'يرجى من المريض التالي التوجه إلى قاعة الفحص.';
  }

  if (spokenTicket && cleanName) {
    return `Ticket numéro ${spokenTicket}. ${cleanName}, veuillez passer en consultation.`;
  }
  if (spokenTicket) {
    return `Ticket numéro ${spokenTicket}, veuillez passer en consultation.`;
  }
  if (cleanName) {
    return `${cleanName}, veuillez passer en consultation.`;
  }
  return 'Le patient suivant est prié de passer en consultation.';
}

function selectPreferredVoice(
  voices: SpeechSynthesisVoice[],
  lang: 'fr' | 'ar'
): SpeechSynthesisVoice | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const preferredLangs =
    lang === 'ar' ? ['ar-dz', 'ar-sa', 'ar-ma', 'ar-tn', 'ar'] : ['fr-fr', 'fr-dz', 'fr-ca', 'fr'];

  for (const tag of preferredLangs) {
    const exact = voices.find((v) => v.lang.toLowerCase() === tag);
    if (exact) return exact;
  }
  for (const tag of preferredLangs) {
    const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(tag));
    if (prefix) return prefix;
  }
  return null;
}

export function stopPatientCallSound(): void {
  speechGeneration += 1;
  if (pendingSpeechTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingSpeechTimer);
    pendingSpeechTimer = null;
  }
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {}
}

export function speakPatientCall(options: {
  ticketNumber?: string | number;
  patientName?: string;
  language?: 'fr' | 'ar';
  privacyMode?: boolean;
}): void {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return;
  }

  try {
    const lang = options.language === 'ar' ? 'ar' : 'fr';
    const phrase = buildPatientCallPhrase(options);
    const synth = window.speechSynthesis;
    const voices = synth.getVoices ? synth.getVoices() : [];
    const chosenVoice = selectPreferredVoice(voices, lang);

    // If Arabic is active but system has zero Arabic TTS voices installed, skip awkwardly reading Arabic in a French/English voice
    if (lang === 'ar' && voices.length > 0 && !chosenVoice) {
      return;
    }

    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(phrase);
    utterance.lang = chosenVoice?.lang || (lang === 'ar' ? 'ar-DZ' : 'fr-FR');
    if (chosenVoice) {
      utterance.voice = chosenVoice;
    }
    utterance.rate = 0.94;
    utterance.pitch = 1.0;
    utterance.volume = 0.95;

    synth.speak(utterance);
  } catch (err) {
    console.warn('Vocal announcement skipped:', err);
  }
}

export function playPatientCallSound(options: PatientCallSoundOptions = {}): void {
  if (options.soundEnabled === false) {
    return;
  }

  // Deduplicate simultaneous calls (e.g., dashboard shortcut + TV modal effect firing within 500ms)
  const sig = options.callSignature || `${options.ticketNumber || ''}:${options.patientName || ''}`;
  const nowMs = Date.now();
  if (sig && sig === lastTriggeredSignature && nowMs - lastTriggeredAt < 500) {
    return;
  }
  if (sig) {
    lastTriggeredSignature = sig;
    lastTriggeredAt = nowMs;
  }

  stopPatientCallSound();
  const currentGen = speechGeneration;
  const chimeDelayMs = playClinicChime(options.style || 'hospital_pa');

  if (options.announceVoice !== false && typeof window !== 'undefined') {
    pendingSpeechTimer = window.setTimeout(() => {
      pendingSpeechTimer = null;
      if (currentGen !== speechGeneration) return;
      speakPatientCall({
        ticketNumber: options.ticketNumber,
        patientName: options.patientName,
        language: options.language,
        privacyMode: options.privacyMode,
      });
    }, chimeDelayMs);
  }
}

// Keep backward compatibility alias
export const playScanSuccessChime = () => playClinicChime('hospital_pa');
