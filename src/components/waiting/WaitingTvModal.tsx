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
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { WaitingQueueEntry } from '../../types';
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
  const calledEntry = queue.find((q) => q.status === 'CALLED' || q.status === 'IN_CONSULTATION');
  const waitingList = queue.filter((q) => q.status === 'WAITING').slice(0, 8);

  const getPatientDisplay = (patientId: string) => {
    const p = patients.find((pt) => pt.id === patientId);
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
    <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col overflow-hidden font-sans select-none animate-in fade-in duration-200">
      {/* Top Banner */}
      <div className="px-8 py-5 bg-slate-900 border-b border-slate-800 flex items-center justify-between shadow-lg">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-600 flex items-center justify-center font-black text-xl shadow-md shadow-blue-500/20">
            +
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-white">
              {settings.clinicName || 'Cabinet Médical'}
            </h1>
            <p className="text-sm font-semibold text-blue-400">
              {settings.doctorName} • {settings.specialty}
            </p>
          </div>
        </div>

        {/* Live Clock & Controls */}
        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-2xl font-black font-mono tracking-tight text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-blue-400" />
              {currentTime}
            </div>
            <p className="text-xs text-slate-400 uppercase font-semibold">
              {formatDate(new Date().toISOString().slice(0, 10), language)}
            </p>
          </div>

          <div className="flex items-center gap-2 border-l border-slate-800 pl-6">
            <button
              type="button"
              onClick={playChime}
              title="Tester le carillon sonore"
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            >
              <Volume2 className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setPrivacyMode(!privacyMode)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                privacyMode ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {privacyMode ? 'Confidentialité: Active' : 'Confidentialité: Noms'}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2.5 rounded-xl bg-rose-950/80 hover:bg-rose-900 text-rose-300 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main TV Screen Layout */}
      <div className="flex-1 p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch overflow-hidden">
        {/* Left Column: Currently Called Patient (HERO CALLOUT) */}
        <div className="lg:col-span-7 bg-gradient-to-br from-blue-950/60 to-slate-900 border-2 border-blue-500/50 rounded-3xl p-8 flex flex-col justify-between shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

          <div>
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-600/30 border border-blue-400 text-blue-300 text-sm font-bold uppercase tracking-wider mb-4 animate-pulse">
              <Sparkles className="w-4 h-4 text-blue-400" />
              Patient Appelé en Consultation
            </div>

            <div className="mt-4">
              <span className="text-slate-400 text-lg uppercase tracking-widest font-semibold block mb-2">
                Numéro de Ticket
              </span>
              <div className="text-8xl sm:text-9xl font-black font-mono tracking-tighter text-amber-400 drop-shadow-md">
                {calledEntry ? calledEntry.ticketNumber : '— —'}
              </div>
            </div>
          </div>

          <div className="my-8 py-6 border-y border-slate-800">
            <span className="text-slate-400 text-sm uppercase tracking-wider font-semibold block mb-1">
              Nom du patient
            </span>
            <div className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              {calledEntry ? getPatientDisplay(calledEntry.patientId) : 'En attente du prochain appel'}
            </div>
            {calledEntry && (
              <p className="text-emerald-400 text-base font-semibold mt-2 flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-emerald-500 animate-ping"></span>
                Veuillez vous présenter au cabinet du Dr. {settings.doctorName}
              </p>
            )}
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex items-center justify-between text-sm text-slate-400">
            <span>Salle de consultation principale</span>
            <span className="font-bold text-blue-400">Porte N° 1</span>
          </div>
        </div>

        {/* Right Column: Upcoming Queue List */}
        <div className="lg:col-span-5 bg-slate-900/80 border border-slate-800 rounded-3xl p-6 flex flex-col shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-4">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-blue-400" />
              <h2 className="text-lg font-bold text-white uppercase tracking-wider">
                File d'attente ({waitingList.length})
              </h2>
            </div>
            <span className="text-xs text-slate-400 font-semibold">Prochains tickets</span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {waitingList.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-500 text-sm italic">
                Aucun autre patient en attente pour le moment.
              </div>
            ) : (
              waitingList.map((entry, index) => (
                <div
                  key={entry.id}
                  className="p-4 bg-slate-800/60 border border-slate-700/60 rounded-2xl flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-4">
                    <span className="text-xs font-bold text-slate-500 w-4">
                      #{index + 1}
                    </span>
                    <span className="px-3 py-1 bg-amber-500/20 border border-amber-500/40 text-amber-300 font-mono font-black text-xl rounded-xl">
                      {entry.ticketNumber}
                    </span>
                    <div>
                      <p className="font-bold text-base text-slate-100">
                        {getPatientDisplay(entry.patientId)}
                      </p>
                      <p className="text-2xs text-slate-400">
                        Arrivé à {entry.arrivalTime.slice(0, 5)}
                      </p>
                    </div>
                  </div>

                  <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-700 text-slate-300">
                    En attente
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Bottom hint */}
          <div className="mt-4 pt-3 border-t border-slate-800 text-center text-2xs text-slate-500">
            Affichage automatique en temps réel • MediFlow DZ
          </div>
        </div>
      </div>

      {/* Bottom News/Instructions Ticker */}
      <div className="bg-blue-600 text-white px-8 py-3 flex items-center justify-between text-xs font-semibold">
        <div className="flex items-center gap-3">
          <span className="px-2 py-0.5 rounded bg-white text-blue-700 font-black text-2xs uppercase">
            Information
          </span>
          <span>
            Bienvenue au cabinet médical. Merci de patienter en salle d'attente jusqu'à l'appel de votre numéro de ticket.
          </span>
        </div>
        <span className="font-mono text-blue-200">
          Urgences prioritaires
        </span>
      </div>
    </div>
  );
};
