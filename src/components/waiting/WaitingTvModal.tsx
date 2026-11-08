import React, { useState, useEffect } from 'react';
import {
  Tv,
  X,
  Volume2,
  VolumeX,
  Clock,
  UserCheck,
  Maximize2,
  Minimize2,
  Sparkles,
  Radio,
  Activity,
  Shield,
  HeartPulse,
  User,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { WaitingQueueEntry, Patient } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatDate } from '../../utils/formatters';

interface WaitingTvModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const WaitingTvModal: React.FC<WaitingTvModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { language } = useTranslation();
  const db = StorageRepository.getDatabase();
  const settings = db.settings;
  const patients = db.patients;

  const [currentTime, setCurrentTime] = useState<string>(
    new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);
  const [privacyMode, setPrivacyMode] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Live timer for TV clock
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => {
      setCurrentTime(
        new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const queue = StorageRepository.getWaitingQueue();
  const calledEntry = queue.find((q: any) => q.status === 'CALLED' || q.status === 'IN_CONSULTATION');
  const waitingList = queue.filter((q: any) => q.status === 'WAITING').slice(0, 8);

  const getPatientDisplay = (patientId: string) => {
    const p = patients.find((pt: any) => pt.id === patientId);
    if (!p) return 'Patient';
    if (privacyMode) {
      return `${p.lastName.toUpperCase()} ${p.firstName.charAt(0)}.`;
    }
    return `${p.lastName.toUpperCase()} ${p.firstName}`;
  };

  const playChime = () => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();

      // Play elegant airport / clinic ding-dong chime
      const now = ctx.currentTime;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(659.25, now); // E5
      osc1.frequency.exponentialRampToValueAtTime(523.25, now + 0.3); // C5

      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(783.99, now + 0.3); // G5
      osc2.frequency.exponentialRampToValueAtTime(1046.5, now + 0.6); // C6

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);

      osc1.start(now);
      osc1.stop(now + 0.3);
      osc2.start(now + 0.3);
      osc2.stop(now + 1.2);
    } catch (e) {
      console.warn('Audio chime error:', e);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#070b19] text-white flex flex-col overflow-hidden font-sans select-none animate-in fade-in duration-300">
      {/* Ambient Background Glow Effects */}
      <div className="absolute top-[-10%] left-[-10%] w-[40vw] h-[40vw] bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40vw] h-[40vw] bg-emerald-600/10 rounded-full blur-[120px] pointer-events-none" />

      {/* Top Banner */}
      <header className="relative z-10 px-8 py-5 bg-slate-900/80 backdrop-blur-xl border-b border-slate-800/80 flex items-center justify-between shadow-2xl">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-emerald-500 p-0.5 shadow-lg shadow-blue-500/20">
            <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center text-blue-400">
              <HeartPulse className="w-6 h-6 animate-pulse" />
            </div>
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-white flex items-center gap-2">
              <span>{settings.clinicName || 'Cabinet Médical'}</span>
              <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-blue-500/20 border border-blue-500/40 text-blue-300">
                Live TV
              </span>
            </h1>
            <p className="text-xs font-semibold text-slate-400">
              {settings.doctorName || 'Dr. Médecin'} • <span className="text-emerald-400">{settings.specialty || 'Médecine Générale'}</span>
            </p>
          </div>
        </div>

        {/* Live Clock & Controls */}
        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-2xl font-black font-mono tracking-tight text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-blue-400 animate-spin-slow" />
              {currentTime}
            </div>
            <p className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              {formatDate(new Date().toISOString().slice(0, 10), language)}
            </p>
          </div>

          <div className="flex items-center gap-2.5 border-l border-slate-800/80 pl-6">
            <button
              type="button"
              onClick={playChime}
              title="Tester le carillon sonore"
              className="p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-all shadow-sm hover:scale-105 cursor-pointer border border-slate-700/50"
            >
              <Volume2 className="w-4 h-4 text-blue-400" />
            </button>
            <button
              type="button"
              onClick={() => setPrivacyMode(!privacyMode)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer border ${
                privacyMode
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-amber-500/20'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 border-slate-700/50'
              }`}
            >
              {privacyMode ? '🔒 Mode Privé (Actif)' : '👁️ Affichage Noms'}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Plein écran"
              className="p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-all shadow-sm hover:scale-105 cursor-pointer border border-slate-700/50"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4 text-emerald-400" /> : <Maximize2 className="w-4 h-4 text-emerald-400" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Fermer l'écran TV"
              className="p-2.5 rounded-xl bg-rose-950/80 hover:bg-rose-900 text-rose-300 transition-all shadow-sm hover:scale-105 cursor-pointer border border-rose-900/60"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main TV Screen Layout */}
      <div className="relative z-10 flex-1 p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch overflow-hidden">
        {/* Left Column: Currently Called Patient (HERO CALLOUT) */}
        <div className="lg:col-span-7 bg-gradient-to-br from-blue-950/40 via-slate-900/80 to-indigo-950/40 backdrop-blur-xl border border-blue-500/30 rounded-3xl p-8 flex flex-col justify-between shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-bl from-blue-500/15 to-emerald-500/5 rounded-full blur-3xl pointer-events-none" />

          <div>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-blue-500/10 border border-blue-400/40 text-blue-300 text-xs font-extrabold uppercase tracking-widest mb-6 shadow-inner">
              <Radio className="w-4 h-4 text-blue-400 animate-pulse" />
              <span>Patient Appelé en Consultation</span>
            </div>

            <div className="mt-2">
              <span className="text-slate-400 text-xs font-bold uppercase tracking-widest block mb-2">
                Numéro de Ticket Actuel
              </span>
              <div className="text-8xl sm:text-9xl font-black font-mono tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-500 drop-shadow-[0_0_40px_rgba(245,158,11,0.3)]">
                {calledEntry ? calledEntry.ticketNumber : '— —'}
              </div>
            </div>
          </div>

          <div className="my-6 py-6 border-y border-slate-800/80">
            <span className="text-slate-400 text-xs font-bold uppercase tracking-wider block mb-2">
              Nom & Prénom du Patient
            </span>
            <div className="text-3xl sm:text-5xl font-black text-white tracking-tight drop-shadow-md">
              {calledEntry ? getPatientDisplay(calledEntry.patientId) : 'En attente du prochain appel...'}
            </div>
            {calledEntry ? (
              <div className="mt-4 inline-flex items-center gap-2.5 px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm font-bold animate-pulse">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
                Veuillez vous présenter au cabinet du {settings.doctorName || 'Médecin'}
              </div>
            ) : (
              <p className="text-slate-500 text-xs mt-2 italic">
                Le prochain appel retentira automatiquement dès la fin de la consultation en cours.
              </p>
            )}
          </div>

          <div className="bg-slate-950/60 border border-slate-800/80 rounded-2xl p-4 flex items-center justify-between text-xs text-slate-300">
            <span className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              Cabinet Principal • Salle d'Examen
            </span>
            <span className="font-mono font-bold px-3 py-1 rounded-lg bg-blue-500/20 text-blue-400 border border-blue-500/30">
              ACCÈS DIRECT N° 1
            </span>
          </div>
        </div>

        {/* Right Column: Upcoming Queue List */}
        <div className="lg:col-span-5 bg-slate-900/60 backdrop-blur-xl border border-slate-800/80 rounded-3xl p-6 flex flex-col shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-4 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center font-bold">
                <UserCheck className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider">
                File d'Attente
              </h2>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-slate-800 text-blue-400 font-mono font-extrabold text-xs">
              {waitingList.length} en attente
            </span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {waitingList.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs italic space-y-2">
                <User className="w-8 h-8 text-slate-700 animate-bounce" />
                <p>Aucun autre patient en attente pour le moment.</p>
              </div>
            ) : (
              waitingList.map((entry: any, index: any) => (
                <div
                  key={entry.id}
                  className="p-3.5 bg-slate-950/50 hover:bg-slate-800/40 border border-slate-800 hover:border-slate-700 rounded-2xl flex items-center justify-between gap-3 transition-all group"
                >
                  <div className="flex items-center gap-3.5">
                    <span className="text-[11px] font-mono font-bold text-slate-500 w-5 text-center">
                      #{index + 1}
                    </span>
                    <span className="px-3 py-1.5 bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono font-black text-base rounded-xl group-hover:scale-105 transition-transform">
                      {entry.ticketNumber}
                    </span>
                    <div>
                      <p className="font-bold text-sm text-slate-100 group-hover:text-blue-300 transition-colors">
                        {getPatientDisplay(entry.patientId)}
                      </p>
                      <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                        Arrivé à {entry.arrivalTime.slice(0, 5)}
                      </p>
                    </div>
                  </div>

                  <span className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700/50">
                    En attente
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Bottom hint */}
          <div className="mt-4 pt-3 border-t border-slate-800/80 text-center text-[10px] text-slate-500 font-semibold tracking-wider uppercase">
            Mise à jour en temps réel • MediFlow DZ Medical Intelligence
          </div>
        </div>
      </div>

      {/* Bottom News/Instructions Ticker */}
      <footer className="relative z-10 bg-gradient-to-r from-blue-600 via-indigo-600 to-emerald-600 text-white px-8 py-3.5 flex items-center justify-between text-xs font-bold shadow-2xl">
        <div className="flex items-center gap-3">
          <span className="px-2.5 py-1 rounded-md bg-white/25 backdrop-blur-md text-white font-black text-[10px] uppercase tracking-widest shadow-xs">
            Information
          </span>
          <span className="tracking-wide">
            Bienvenue au cabinet médical. Veuillez patienter confortablement en salle d'attente jusqu'à l'appel sonore et visuel de votre numéro de ticket.
          </span>
        </div>
        <span className="font-mono bg-black/20 px-3 py-1 rounded-lg text-amber-300 text-[11px] tracking-wider uppercase">
          ⚡ Urgences & Priorités Médicales
        </span>
      </footer>
    </div>
  );
};
