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
  const { language, t } = useTranslation();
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
    if (!p) return language === 'ar' ? 'مريض' : 'Patient';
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
    <div className="fixed inset-0 z-50 bg-slate-100 text-slate-900 flex flex-col overflow-hidden font-sans select-none animate-in fade-in duration-300">
      {/* Ambient Background Soft Glow Effects */}
      <div className="absolute top-[-10%] left-[-10%] w-[40vw] h-[40vw] bg-blue-400/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40vw] h-[40vw] bg-emerald-400/10 rounded-full blur-[120px] pointer-events-none" />

      {/* Top Banner */}
      <header className="relative z-10 px-8 py-4 bg-white/90 backdrop-blur-xl border-b border-slate-200/80 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-emerald-500 p-0.5 shadow-md shadow-blue-500/10">
            <div className="w-full h-full bg-white rounded-[14px] flex items-center justify-center text-blue-600">
              <HeartPulse className="w-6 h-6 animate-pulse" />
            </div>
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900 flex items-center gap-2">
              <span>{settings.clinicName || (language === 'ar' ? 'العيادة الطبية' : 'Cabinet Médical')}</span>
              <span className="text-[10px] uppercase font-mono px-2.5 py-0.5 rounded-full bg-blue-100 border border-blue-200 text-blue-700 font-bold">
                Live TV
              </span>
            </h1>
            <p className="text-xs font-bold text-slate-600">
              {settings.doctorName || (language === 'ar' ? 'د. الطبيب' : 'Dr. Médecin')} • <span className="text-emerald-600 font-semibold">{settings.specialty || (language === 'ar' ? 'طب عام' : 'Médecine Générale')}</span>
            </p>
          </div>
        </div>

        {/* Live Clock & Controls */}
        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-2xl font-black font-mono tracking-tight text-slate-900 flex items-center gap-2">
              <Clock className="w-5 h-5 text-blue-600 animate-spin-slow" />
              {currentTime}
            </div>
            <p className="text-[11px] text-slate-500 uppercase font-bold tracking-wider">
              {formatDate(new Date().toISOString().slice(0, 10), language)}
            </p>
          </div>

          <div className="flex items-center gap-2.5 border-l border-slate-200 pl-6">
            <button
              type="button"
              onClick={playChime}
              title="Tester le carillon sonore"
              className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-all shadow-xs hover:scale-105 cursor-pointer border border-slate-200"
            >
              <Volume2 className="w-4 h-4 text-blue-600" />
            </button>
            <button
              type="button"
              onClick={() => setPrivacyMode(!privacyMode)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer border ${
                privacyMode
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-amber-500/20'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200'
              }`}
            >
              {privacyMode ? t('wait.tvPrivacyActive', '🔒 Mode Privé (Actif)') : t('wait.tvShowNames', '👁️ Affichage Noms')}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Plein écran"
              className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-all shadow-xs hover:scale-105 cursor-pointer border border-slate-200"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4 text-emerald-600" /> : <Maximize2 className="w-4 h-4 text-emerald-600" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Fermer l'écran TV"
              className="p-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 transition-all shadow-xs hover:scale-105 cursor-pointer border border-rose-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main TV Screen Layout */}
      <div className="relative z-10 flex-1 p-4 sm:p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch overflow-hidden">
        {/* Left Column: Currently Called Patient (HERO CALLOUT) */}
        <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-8 flex flex-col justify-between shadow-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-bl from-blue-500/5 to-emerald-500/5 rounded-full blur-3xl pointer-events-none" />

          <div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-black uppercase tracking-widest mb-4 shadow-xs">
              <Radio className="w-4 h-4 text-blue-600 animate-pulse" />
              <span>{t('wait.tvCalledTitle', 'Patient Appelé en Consultation')}</span>
            </div>

            <div>
              <span className="text-slate-500 text-2xs font-bold uppercase tracking-widest block mb-1">
                {t('wait.tvCurrentTicketNum', 'Numéro de Ticket Actuel')}
              </span>
              <div className="text-7xl sm:text-8xl font-black font-mono tracking-tighter text-amber-600 drop-shadow-xs leading-none">
                {calledEntry ? calledEntry.ticketNumber : '— —'}
              </div>
            </div>
          </div>

          <div className="my-4 py-4 border-y border-slate-100 flex-1 flex flex-col justify-center min-h-[120px]">
            <span className="text-slate-500 text-2xs font-bold uppercase tracking-wider block mb-1">
              {t('wait.tvPatientName', 'Nom & Prénom du Patient')}
            </span>
            {calledEntry ? (
              <>
                <div className="text-3xl sm:text-4xl lg:text-5xl font-black text-slate-900 tracking-tight leading-tight">
                  {getPatientDisplay(calledEntry.patientId)}
                </div>
                <div className="mt-3 inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-bold shadow-xs animate-pulse">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
                  {t('wait.tvPleaseProceed', 'Veuillez vous présenter au cabinet du')} {settings.doctorName || (language === 'ar' ? 'الطبيب' : 'Médecin')}
                </div>
              </>
            ) : (
              <>
                <div className="text-xl sm:text-2xl font-extrabold text-slate-400 tracking-tight leading-snug">
                  {t('wait.tvWaitingCall', 'En attente du prochain appel...')}
                </div>
                <p className="text-slate-400 text-xs mt-1.5 italic font-medium">
                  {t('wait.tvNextAutoHint', 'Le prochain appel retentira automatiquement dès la fin de la consultation en cours.')}
                </p>
              </>
            )}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 flex items-center justify-between text-xs text-slate-700">
            <span className="flex items-center gap-2 font-bold">
              <Activity className="w-4 h-4 text-emerald-600" />
              {t('wait.tvMainRoom', 'Cabinet Principal • Salle d\'Examen')}
            </span>
            <span className="font-mono font-bold px-3 py-1 rounded-lg bg-blue-100 text-blue-700 border border-blue-200 text-2xs">
              {t('wait.tvDirectAccess', 'ACCÈS DIRECT N° 1')}
            </span>
          </div>
        </div>

        {/* Right Column: Upcoming Queue List */}
        <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-3xl p-6 flex flex-col shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                <UserCheck className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                {t('wait.tvQueueHeader', 'File d\'Attente')}
              </h2>
            </div>
            <span className="px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 font-mono font-extrabold text-xs">
              {waitingList.length} {t('wait.tvInWaitingCount', 'en attente')}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {waitingList.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs italic space-y-2">
                <User className="w-8 h-8 text-slate-300 animate-bounce" />
                <p className="font-medium">{t('wait.tvNoPatientsWaiting', 'Aucun autre patient en attente pour le moment.')}</p>
              </div>
            ) : (
              waitingList.map((entry: any, index: any) => (
                <div
                  key={entry.id}
                  className="p-3.5 bg-slate-50 hover:bg-blue-50/50 border border-slate-200/80 hover:border-blue-200 rounded-2xl flex items-center justify-between gap-3 transition-all group"
                >
                  <div className="flex items-center gap-3.5">
                    <span className="text-[11px] font-mono font-bold text-slate-400 w-5 text-center">
                      #{index + 1}
                    </span>
                    <span className="px-3 py-1.5 bg-amber-100 border border-amber-300 text-amber-900 font-mono font-black text-base rounded-xl group-hover:scale-105 transition-transform shadow-2xs">
                      {entry.ticketNumber}
                    </span>
                    <div>
                      <p className="font-bold text-sm text-slate-900 group-hover:text-blue-700 transition-colors">
                        {getPatientDisplay(entry.patientId)}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                        {t('wait.tvArrivedAt', 'Arrivé à')} {entry.arrivalTime.slice(0, 5)}
                      </p>
                    </div>
                  </div>

                  <span className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-white text-slate-700 border border-slate-200 shadow-2xs">
                    {t('wait.statusWaiting', 'En attente')}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Bottom hint */}
          <div className="mt-4 pt-3 border-t border-slate-100 text-center text-[10px] text-slate-400 font-bold tracking-wider uppercase">
            Mise à jour en temps réel • MediFlow DZ Medical Intelligence
          </div>
        </div>
      </div>

      {/* Bottom News/Instructions Ticker */}
      <footer className="relative z-10 bg-gradient-to-r from-blue-600 via-indigo-600 to-emerald-600 text-white px-8 py-3.5 flex items-center justify-between text-xs font-bold shadow-xl">
        <div className="flex items-center gap-3">
          <span className="px-2.5 py-1 rounded-md bg-white/20 backdrop-blur-md text-white font-black text-[10px] uppercase tracking-widest shadow-2xs">
            {language === 'ar' ? 'إعلان' : 'Information'}
          </span>
          <span className="tracking-wide">
            {t('wait.tvInfoBanner', 'Bienvenue au cabinet médical. Veuillez patienter confortablement en salle d\'attente jusqu\'à l\'appel sonore et visuel de votre numéro de ticket.')}
          </span>
        </div>
        <span className="font-mono bg-black/15 px-3 py-1 rounded-lg text-amber-200 text-[11px] tracking-wider uppercase">
          {t('wait.tvUrgentHeader', '⚡ Urgences & Priorités Médicales')}
        </span>
      </footer>
    </div>
  );
};
