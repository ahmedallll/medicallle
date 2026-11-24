import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  X,
  Volume2,
  VolumeX,
  BellRing,
  Maximize2,
  Minimize2,
  ShieldCheck,
  Eye,
  MapPin,
  Phone,
  Mail,
  Users,
  User,
  ArrowRight,
  ArrowLeft,
  Settings,
  Save,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { CabinetLogoService } from '../../services/cabinetLogoService';
import {
  MEDICAL_SPECIALTY_GROUPS,
  getSpecialtyDisplayLabel,
} from '../../constants/medicalSpecialties';
import { WaitingQueueEntry, Patient, ClinicSettings } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../utils/formatters';
import { playClinicChime, playPatientCallSound } from '../../utils/audio';
import logoImg from '../../assets/logo.webp';

interface WaitingTvModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function readEffectiveClinicSettings(): ClinicSettings {
  const base = StorageRepository.getDatabase().settings;
  if (
    base.clinicName?.trim() ||
    base.doctorName?.trim() ||
    base.phone?.trim() ||
    base.email?.trim() ||
    base.address?.trim()
  ) {
    return base;
  }
  try {
    const registryStr = localStorage.getItem('techdesk_web_clinic_registry');
    if (registryStr) {
      const registry = JSON.parse(registryStr);
      const entries = Object.values(registry) as Record<string, unknown>[];
      const latest = entries[entries.length - 1];
      if (latest && typeof latest === 'object') {
        return {
          ...base,
          clinicName: String(latest.clinicName || base.clinicName || ''),
          doctorName: String(latest.doctorName || base.doctorName || ''),
          specialty: String(latest.specialty || base.specialty || ''),
          orderNumber: String(latest.orderNumber || base.orderNumber || ''),
          phone: String(latest.phone || base.phone || ''),
          email: String(latest.email || base.email || ''),
          address: String(latest.address || base.address || ''),
          wilaya: String(latest.wilaya || base.wilaya || ''),
        };
      }
    }
  } catch {}
  return base;
}

function formatArrivalTime(value?: string): string {
  if (!value) return '--:--';
  const trimmed = value.trim();
  if (/^\d{2}:\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 5);
  }
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    const h = String(parsed.getHours()).padStart(2, '0');
    const m = String(parsed.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }
  return '--:--';
}

function formatTvClock(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export const WaitingTvModal: React.FC<WaitingTvModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { language, t } = useTranslation();
  const { hasPermission } = useAuth();
  const canEditCabinetSettings = hasPermission('settings.update');
  const isRtl = language === 'ar';

  const [now, setNow] = useState<Date>(() => new Date());
  const [queue, setQueue] = useState<WaitingQueueEntry[]>(() =>
    StorageRepository.getWaitingQueue()
  );
  const [patients, setPatients] = useState<Patient[]>(() =>
    StorageRepository.getDatabase().patients
  );
  const [settings, setSettings] = useState<ClinicSettings>(() =>
    readEffectiveClinicSettings()
  );
  const [cabinetLogo, setCabinetLogo] = useState<string | undefined>(() =>
    CabinetLogoService.getCurrentLogo()
  );
  const [logoLoadFailed, setLogoLoadFailed] = useState<boolean>(false);

  const [audioEnabled, setAudioEnabled] = useState<boolean>(() =>
    StorageRepository.getDatabase().settings.soundAlertsEnabled ?? true
  );
  const [privacyMode, setPrivacyMode] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [announceEpoch, setAnnounceEpoch] = useState<number>(0);

  const [isEditingCabinetInfo, setIsEditingCabinetInfo] = useState<boolean>(false);
  const [draftSettings, setDraftSettings] = useState<ClinicSettings>(() =>
    readEffectiveClinicSettings()
  );
  const hasPromptedEmptyCabinetRef = useRef<boolean>(false);

  const prevCallSignatureRef = useRef<string | null>(null);

  const syncBroadcastData = useCallback(() => {
    const db = StorageRepository.getDatabase();
    setQueue(StorageRepository.getWaitingQueue());
    setPatients(db.patients);
    setSettings(readEffectiveClinicSettings());
    const nextLogo = CabinetLogoService.getCurrentLogo();
    setCabinetLogo((prev) => {
      if (prev !== nextLogo) {
        setLogoLoadFailed(false);
      }
      return nextLogo;
    });
  }, []);

  const playChime = useCallback(() => {
    playClinicChime(settings.callChimeStyle || 'hospital_pa');
  }, [settings.callChimeStyle]);

  useEffect(() => {
    if (!isOpen) {
      prevCallSignatureRef.current = null;
      return;
    }

    syncBroadcastData();
    setNow(new Date());
    setAudioEnabled(
      StorageRepository.getDatabase().settings.soundAlertsEnabled ?? true
    );

    const timer = window.setInterval(() => {
      setNow(new Date());
      syncBroadcastData();
    }, 1000);

    const handleStorageOrCustom = () => syncBroadcastData();
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    window.addEventListener('mediflow_settings_changed', handleStorageOrCustom);
    window.addEventListener('mediflow_cabinet_logo_changed', handleStorageOrCustom);
    window.addEventListener('mediflow_data_imported', handleStorageOrCustom);
    window.addEventListener('storage', handleStorageOrCustom);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('mediflow_settings_changed', handleStorageOrCustom);
      window.removeEventListener('mediflow_cabinet_logo_changed', handleStorageOrCustom);
      window.removeEventListener('mediflow_data_imported', handleStorageOrCustom);
      window.removeEventListener('storage', handleStorageOrCustom);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [isOpen, syncBroadcastData]);

  // Preserve existing CALLED / IN_CONSULTATION and WAITING selection logic
  const calledEntry = useMemo(
    () =>
      queue.find((q) => q.status === 'CALLED') ||
      queue.find((q) => q.status === 'IN_CONSULTATION'),
    [queue]
  );

  const waitingAll = useMemo(
    () => queue.filter((q) => q.status === 'WAITING'),
    [queue]
  );
  const waitingList = useMemo(() => waitingAll.slice(0, 8), [waitingAll]);

  // Trigger chime & smooth entrance when called patient changes
  useEffect(() => {
    if (!isOpen) return;
    const signature = calledEntry
      ? `${calledEntry.id}:${calledEntry.calledAt || ''}:${calledEntry.status}`
      : '';

    if (prevCallSignatureRef.current === null) {
      prevCallSignatureRef.current = signature;
      return;
    }

    if (signature !== prevCallSignatureRef.current) {
      prevCallSignatureRef.current = signature;
      if (calledEntry) {
        setAnnounceEpoch((prev) => prev + 1);
        if (audioEnabled) {
          const p = patients.find((pt) => pt.id === calledEntry.patientId);
          const displayName = p
            ? `${p.lastName} ${p.firstName}`.trim()
            : calledEntry.patientName?.trim() || undefined;
          playPatientCallSound({
            ticketNumber: calledEntry.ticketNumber,
            patientName: displayName,
            language,
            style: settings.callChimeStyle || 'hospital_pa',
            announceVoice: settings.callVoiceAnnouncement ?? true,
            privacyMode,
            soundEnabled: true,
            callSignature: `${calledEntry.id}:${calledEntry.calledAt || ''}`,
          });
        }
      }
    }
  }, [
    isOpen,
    calledEntry,
    audioEnabled,
    patients,
    language,
    settings.callChimeStyle,
    settings.callVoiceAnnouncement,
    privacyMode,
  ]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const getPatientDisplay = useCallback(
    (patientId: string, fallbackName?: string): string => {
      const p = patients.find((pt) => pt.id === patientId);
      if (p) {
        if (privacyMode) {
          return `${p.lastName.toUpperCase()} ${p.firstName.charAt(0).toUpperCase()}.`;
        }
        return `${p.lastName.toUpperCase()} ${p.firstName}`;
      }
      if (fallbackName && fallbackName.trim()) {
        const parts = fallbackName.trim().split(/\s+/);
        if (privacyMode && parts.length > 1) {
          return `${parts[0].toUpperCase()} ${parts[1].charAt(0).toUpperCase()}.`;
        }
        return fallbackName.trim();
      }
      return language === 'ar' ? 'مريض' : 'Patient';
    },
    [patients, privacyMode, language]
  );

  const clinicDisplayName =
    settings.clinicName?.trim() ||
    (isRtl ? 'العيادة الطبية' : 'CABINET MÉDICAL');

  const rawDoctorName = settings.doctorName?.trim() || '';
  const doctorDisplayName = rawDoctorName
    ? /^(dr\.?\s|د\.)/i.test(rawDoctorName)
      ? rawDoctorName
      : isRtl
        ? `د. ${rawDoctorName}`
        : `Dr. ${rawDoctorName}`
    : '';

  const specialtyLabel = settings.specialty?.trim()
    ? getSpecialtyDisplayLabel(settings.specialty, language)
    : '';

  const locationLabel = [settings.address?.trim(), settings.wilaya?.trim()]
    .filter(Boolean)
    .join(', ');

  const phoneLabel = settings.phone?.trim() || '';
  const emailLabel = settings.email?.trim() || '';

  const contactItems = useMemo(() => {
    const items: Array<{
      key: string;
      icon: 'pin' | 'phone' | 'mail';
      text: string;
      ltr: boolean;
    }> = [];
    if (locationLabel) {
      items.push({ key: 'loc', icon: 'pin', text: locationLabel, ltr: false });
    }
    if (phoneLabel) {
      items.push({ key: 'phone', icon: 'phone', text: phoneLabel, ltr: true });
    }
    if (emailLabel) {
      items.push({ key: 'email', icon: 'mail', text: emailLabel, ltr: true });
    }
    return items;
  }, [locationLabel, phoneLabel, emailLabel]);

  const openCabinetEditor = useCallback(() => {
    if (!canEditCabinetSettings) return;
    setDraftSettings(readEffectiveClinicSettings());
    setIsEditingCabinetInfo(true);
  }, [canEditCabinetSettings]);

  useEffect(() => {
    if (!isOpen || !canEditCabinetSettings) return;
    const current = readEffectiveClinicSettings();
    const isCompletelyUnconfigured =
      !current.clinicName?.trim() &&
      !current.doctorName?.trim() &&
      !current.phone?.trim() &&
      !current.email?.trim() &&
      !current.address?.trim();
    if (isCompletelyUnconfigured && !hasPromptedEmptyCabinetRef.current) {
      hasPromptedEmptyCabinetRef.current = true;
      setDraftSettings(current);
      setIsEditingCabinetInfo(true);
    }
  }, [isOpen, canEditCabinetSettings]);

  const handleSaveCabinetInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditCabinetSettings) return;
    const current = StorageRepository.getSettings();
    const updated: ClinicSettings = {
      ...current,
      clinicName: (draftSettings.clinicName || '').trim(),
      doctorName: (draftSettings.doctorName || '').trim(),
      specialty: (draftSettings.specialty || '').trim(),
      address: (draftSettings.address || '').trim(),
      wilaya: (draftSettings.wilaya || '').trim(),
      phone: (draftSettings.phone || '').trim(),
      email: (draftSettings.email || '').trim(),
      orderNumber: (draftSettings.orderNumber || current.orderNumber || '').trim(),
    };
    await StorageRepository.saveSettings(updated);
    setSettings(updated);
    setIsEditingCabinetInfo(false);
  };

  const formattedClock = formatTvClock(now);
  const formattedBroadcastDate = useMemo(() => {
    try {
      const parts = new Intl.DateTimeFormat(isRtl ? 'ar-DZ' : 'fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).formatToParts(now);

      return parts
        .map((p) =>
          p.type === 'weekday' || p.type === 'month'
            ? p.value.charAt(0).toUpperCase() + p.value.slice(1)
            : p.value
        )
        .join('');
    } catch {
      return formatDate(now.toISOString().slice(0, 10), language);
    }
  }, [now, isRtl, language]);

  const tickerMessages = useMemo(() => {
    const msgs = [
      t(
        'wait.tvTickerMsg1',
        'Bienvenue au Cabinet Médical. Nous vous souhaitons une excellente journée.'
      ),
      t(
        'wait.tvTickerMsg2',
        "Veuillez patienter jusqu'à l'affichage de votre numéro de ticket."
      ),
      t(
        'wait.tvInfoBanner',
        "Bienvenue au cabinet médical. Veuillez patienter confortablement en salle d'attente jusqu'à l'appel sonore et visuel de votre numéro de ticket."
      ),
      t(
        'wait.tvTickerMsg3',
        "Merci de respecter l'ordre d'appel des patients."
      ),
      t(
        'wait.tvTickerMsg4',
        'Pour le confort de tous, merci de mettre votre téléphone portable en mode silencieux.'
      ),
    ];
    return msgs.filter(Boolean);
  }, [t]);

  const activeLogoSrc = !logoLoadFailed && cabinetLogo ? cabinetLogo : logoImg;

  if (!isOpen) return null;

  const renderTickerHalf = (isDuplicate: boolean) => (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      aria-hidden={isDuplicate ? true : undefined}
      className={`flex items-center shrink-0 min-w-full ${
        isDuplicate ? 'tv-ticker-duplicate' : ''
      }`}
    >
      {tickerMessages.map((msg, idx) => (
        <React.Fragment key={`${isDuplicate ? 'dup' : 'main'}-${idx}`}>
          <span
            className="h-5 w-[1.5px] bg-[#B9D5F5]/55 shrink-0"
            aria-hidden="true"
          />
          <span className="inline-flex items-center gap-3.5 px-6 text-sm sm:text-base xl:text-[17px] font-semibold text-white whitespace-nowrap tracking-wide">
            {idx % 2 === 1 && (
              <span
                className="inline-flex items-center justify-center w-5 h-5 rounded-[3px] border-2 border-white text-white shrink-0"
                aria-hidden="true"
              >
                <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 fill-current">
                  <path d="M6.25 2h3.5v4.25H14v3.5H9.75V14h-3.5V9.75H2v-3.5h4.25V2z" />
                </svg>
              </span>
            )}
            <span>{msg}</span>
          </span>
        </React.Fragment>
      ))}
    </div>
  );

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 bg-[#031A36] text-white flex flex-col overflow-hidden font-sans select-none"
    >
      {/* Broadcast Deep Blue Atmospheric Backdrop */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 82% 72% at 50% 44%, rgba(8, 126, 255, 0.18) 0%, rgba(5, 38, 83, 0.58) 46%, #031A36 100%)',
        }}
      />

      {/* ===================================================================
          1. TOP BRANDING HEADER (~21% OF SCREEN HEIGHT)
      =================================================================== */}
      <header
        className="relative z-20 h-[20.5vh] min-h-[112px] max-h-[200px] w-full flex items-stretch overflow-hidden shrink-0 border-b-[2px] border-[#00C8FF]/80 shadow-[0_4px_26px_rgba(0,200,255,0.32)]"
        style={{
          background:
            'linear-gradient(95deg, #052653 0%, #063B80 46%, #04234E 76%, #02142E 100%)',
        }}
      >
        {/* Diagonal Cyan Divider Separating Center Info and Right Clock Section */}
        <div
          className={`hidden sm:block absolute top-0 bottom-0 w-[2px] bg-gradient-to-b from-[#00C8FF]/80 via-[#00C8FF]/55 to-[#00C8FF] shadow-[0_0_12px_#00C8FF] pointer-events-none ${
            isRtl
              ? 'left-[22.5%] -skew-x-[22deg]'
              : 'right-[22.5%] skew-x-[22deg]'
          }`}
          aria-hidden="true"
        />

        {/* LEFT SECTION (~16% width): REAL CABINET LOGO IN SLANTED WHITE PANEL */}
        <div className="relative z-10 w-[16.2%] min-w-[136px] max-w-[275px] h-full shrink-0 filter drop-shadow-[4px_0_14px_rgba(0,0,0,0.45)]">
          <div
            className="w-full h-full flex items-center justify-center bg-gradient-to-br from-white via-[#F7FBFF] to-[#E6F1FC]"
            style={{
              clipPath: isRtl
                ? 'polygon(14% 0, 100% 0, 100% 100%, 0 100%)'
                : 'polygon(0 0, 86% 0, 100% 100%, 0 100%)',
            }}
          >
            <div
              className={`w-full h-full flex items-center justify-center p-2.5 sm:p-4 ${
                isRtl ? 'pl-6 sm:pl-8' : 'pr-6 sm:pr-8'
              }`}
            >
              <img
                src={activeLogoSrc}
                alt={clinicDisplayName}
                onError={() => setLogoLoadFailed(true)}
                className="max-h-full max-w-full w-auto h-auto object-contain"
              />
            </div>
          </div>
        </div>

        {/* CENTER SECTION: CABINET INFORMATION HIERARCHY */}
        <div className="relative z-10 flex-1 min-w-0 flex flex-col justify-center px-5 sm:px-7 xl:px-9 py-2">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-[clamp(1.25rem,min(2.5vw,4vh),2.35rem)] font-black uppercase tracking-wide text-white truncate leading-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]">
              {clinicDisplayName}
            </h1>
          </div>

          {(doctorDisplayName || specialtyLabel) && (
            <p className="text-[clamp(0.85rem,min(1.45vw,2.4vh),1.3rem)] font-semibold text-white truncate mt-1.5 sm:mt-2">
              {doctorDisplayName && <span>{doctorDisplayName}</span>}
              {doctorDisplayName && specialtyLabel && (
                <span className="mx-2.5 text-[#00C8FF]">•</span>
              )}
              {specialtyLabel && (
                <span className="font-semibold text-white">{specialtyLabel}</span>
              )}
            </p>
          )}

          {contactItems.length > 0 ? (
            <div className="mt-2 sm:mt-2.5 pt-2 border-t border-[#00C8FF]/35 flex items-center flex-wrap gap-y-1 gap-x-4 sm:gap-x-6 text-[clamp(0.75rem,min(1.15vw,2vh),1rem)] text-white max-w-4xl">
              {contactItems.map((item, idx) => (
                <React.Fragment key={item.key}>
                  {idx > 0 && (
                    <span
                      className="h-4 w-px bg-[#B9D5F5]/50 shrink-0 hidden sm:inline-block"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    dir={item.ltr ? 'ltr' : undefined}
                    className="inline-flex items-center gap-2 min-w-0"
                  >
                    {item.icon === 'pin' && (
                      <MapPin className="w-4 h-4 text-white shrink-0" />
                    )}
                    {item.icon === 'phone' && (
                      <Phone className="w-4 h-4 text-white shrink-0" />
                    )}
                    {item.icon === 'mail' && (
                      <Mail className="w-4 h-4 text-white shrink-0" />
                    )}
                    <span className="truncate font-medium">{item.text}</span>
                  </span>
                </React.Fragment>
              ))}
            </div>
          ) : (
            !doctorDisplayName && canEditCabinetSettings && (
              <div className="mt-2 pt-2 border-t border-[#00C8FF]/30">
                <button
                  type="button"
                  onClick={openCabinetEditor}
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#087EFF]/25 hover:bg-[#087EFF]/45 border border-[#00C8FF]/50 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5 text-[#00C8FF]" />
                  <span>
                    {isRtl
                      ? 'إعداد معلومات العيادة (الاسم، الهاتف، البريد، العنوان)'
                      : 'Configurer les coordonnées du cabinet (Nom, Tél, Email, Adresse)'}
                  </span>
                </button>
              </div>
            )
          )}
        </div>

        {/* RIGHT SECTION: LIVE BROADGE, DATE & LARGE CLOCK */}
        <div className="relative z-10 w-[22.5%] min-w-[210px] max-w-[360px] flex flex-col justify-center items-end px-4 sm:px-6 xl:px-8 py-1.5 shrink-0">
          {/* Top Row: Discreet Controls + Red EN DIRECT Badge */}
          <div className="flex items-center justify-end gap-2 w-full">
            {/* Discreet TV Operator Controls */}
            <div className="flex items-center gap-0.5 bg-[#031A36]/75 border border-[#087EFF]/35 rounded-full px-1.5 py-0.5 opacity-45 hover:opacity-100 focus-within:opacity-100 transition-opacity">
              {canEditCabinetSettings && (
                <button
                  type="button"
                  onClick={openCabinetEditor}
                  title={
                    isRtl
                      ? 'تعديل معلومات العيادة'
                      : 'Coordonnées du cabinet'
                  }
                  aria-label={
                    isRtl
                      ? 'تعديل معلومات العيادة'
                      : 'Coordonnées du cabinet'
                  }
                  className="p-1 rounded-full text-[#B9D5F5] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setAudioEnabled((prev) => !prev)}
                title={
                  audioEnabled
                    ? t('wait.tvSoundOn', 'Son activé')
                    : t('wait.tvSoundOff', 'Son coupé')
                }
                aria-label={
                  audioEnabled
                    ? t('wait.tvSoundOn', 'Son activé')
                    : t('wait.tvSoundOff', 'Son coupé')
                }
                className={`p-1 rounded-full transition-colors cursor-pointer ${
                  audioEnabled
                    ? 'text-[#00C8FF] hover:bg-[#087EFF]/30'
                    : 'text-[#B9D5F5]/60 hover:bg-white/10 hover:text-white'
                }`}
              >
                {audioEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={playChime}
                title={t('wait.tvTestChime', 'Tester le carillon')}
                aria-label={t('wait.tvTestChime', 'Tester le carillon')}
                className="p-1 rounded-full text-[#FFBA22] hover:bg-[#FFBA22]/20 transition-colors cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyMode((prev) => !prev)}
                title={
                  privacyMode
                    ? t('wait.tvPrivacyOn', 'Mode Privé : Initiales')
                    : t('wait.tvPrivacyOff', 'Noms complets')
                }
                aria-label={
                  privacyMode
                    ? t('wait.tvPrivacyOn', 'Mode Privé : Initiales')
                    : t('wait.tvPrivacyOff', 'Noms complets')
                }
                className={`p-1 rounded-full transition-colors cursor-pointer ${
                  privacyMode
                    ? 'bg-[#FFBA22]/25 text-[#FFBA22]'
                    : 'text-[#B9D5F5] hover:bg-white/10 hover:text-white'
                }`}
              >
                {privacyMode ? (
                  <ShieldCheck className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                title={
                  isFullscreen
                    ? t('wait.tvFullscreenExit', 'Quitter plein écran')
                    : t('wait.tvFullscreenEnter', 'Plein écran')
                }
                aria-label={
                  isFullscreen
                    ? t('wait.tvFullscreenExit', 'Quitter plein écran')
                    : t('wait.tvFullscreenEnter', 'Plein écran')
                }
                className="p-1 rounded-full text-[#B9D5F5] hover:bg-[#087EFF]/30 hover:text-white transition-colors cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                title={t('wait.tvCloseScreen', "Fermer l'écran TV")}
                aria-label={t('wait.tvCloseScreen', "Fermer l'écran TV")}
                className="p-1 rounded-full text-[#B9D5F5] hover:bg-[#E52323]/40 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Red EN DIRECT Badge */}
            <div className="inline-flex items-center gap-2 px-3 sm:px-3.5 py-1 rounded-full bg-gradient-to-b from-[#EF2B2B] to-[#C61616] border border-red-400/35 shadow-[0_2px_14px_rgba(229,35,35,0.5)] shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-white tv-live-dot shrink-0" />
              <span className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-white leading-none">
                {t('wait.tvLiveBadge', 'EN DIRECT')}
              </span>
            </div>
          </div>

          {/* Current Date */}
          <p className="text-[clamp(0.7rem,min(1.1vw,1.9vh),0.95rem)] font-medium text-white mt-1.5 whitespace-nowrap">
            {formattedBroadcastDate}
          </p>

          {/* Large Digital Clock in HH:MM:SS + Thin Cyan Underline */}
          <div className="mt-0.5 inline-flex flex-col items-stretch">
            <div
              dir="ltr"
              className="text-[clamp(1.5rem,min(3.2vw,5vh),2.85rem)] font-black tabular-nums tracking-tight text-white leading-none"
            >
              {formattedClock}
            </div>
            <div className="h-[2px] w-full mt-1 bg-gradient-to-r from-[#00C8FF]/50 via-[#00C8FF] to-[#00C8FF]/50 shadow-[0_0_10px_#00C8FF]" />
          </div>
        </div>
      </header>

      {/* ===================================================================
          2. MAIN AREA (~67% OF SCREEN HEIGHT): TWO-COLUMN 61% / 39%
      =================================================================== */}
      <main className="relative z-10 flex-1 min-h-0 px-4 sm:px-6 lg:px-7 py-2.5 sm:py-4 grid grid-cols-1 lg:grid-cols-[61fr_39fr] gap-4 sm:gap-5 items-stretch overflow-hidden">
        {/* LEFT COLUMN (61%): PATIENT APPELÉ */}
        <section
          className="relative rounded-xl border border-[#087EFF]/65 shadow-[0_0_28px_rgba(8,126,255,0.2)] flex flex-col overflow-hidden min-h-0"
          style={{
            background:
              'radial-gradient(ellipse 72% 66% at 50% 48%, rgba(8, 126, 255, 0.18) 0%, rgba(5, 38, 83, 0.9) 56%, rgba(3, 26, 54, 0.97) 100%)',
          }}
        >
          {/* Subtle atmospheric architectural lighting inside left panel */}
          <div
            className="absolute inset-0 pointer-events-none opacity-25"
            style={{
              background:
                'linear-gradient(125deg, rgba(0, 200, 255, 0.08) 0%, transparent 42%, rgba(8, 126, 255, 0.12) 100%)',
            }}
            aria-hidden="true"
          />

          {/* Top Slanted Blue Banner: PATIENT APPELÉ */}
          <div className="relative z-20 pt-2.5 sm:pt-3.5 flex items-center gap-4 shrink-0">
            <div
              className={`bg-gradient-to-r from-[#063B80] via-[#0A53C8] to-[#087EFF] py-2 sm:py-2.5 shadow-[0_4px_18px_rgba(8,126,255,0.35)] flex items-center gap-3 ${
                isRtl
                  ? 'pr-5 sm:pr-7 pl-9 sm:pl-12'
                  : 'pl-5 sm:pl-7 pr-9 sm:pr-12'
              }`}
              style={{
                clipPath: isRtl
                  ? 'polygon(6% 0, 100% 0, 100% 100%, 0 100%)'
                  : 'polygon(0 0, 100% 0, 94% 100%, 0 100%)',
              }}
            >
              {/* Broadcast Megaphone Icon with Sound Waves */}
              <svg
                viewBox="0 0 36 30"
                className={`w-6 h-5 sm:w-8 sm:h-6 text-white fill-current shrink-0 ${
                  isRtl ? '-scale-x-100' : ''
                }`}
                aria-hidden="true"
              >
                <path d="M21 3.5L9.5 9.5H4C2.6 9.5 1.5 10.6 1.5 12v5c0 1.4 1.1 2.5 2.5 2.5h2.2l2.3 7.2c.3.9 1.3 1.4 2.2 1.1l1.7-.6c.9-.3 1.4-1.3 1.1-2.2L11.5 19.5h-.2l9.7 6V3.5z" />
                <path
                  d="M25.5 9.5c1.8 1.5 2.8 3.2 2.8 5s-1 3.5-2.8 5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <path
                  d="M29 5.5c3 2.5 4.6 5.5 4.6 9s-1.6 6.5-4.6 9"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>

              <span className="text-[clamp(1.05rem,min(2vw,3.2vh),1.75rem)] font-black uppercase tracking-wider text-white whitespace-nowrap">
                {t('wait.tvCalledBanner', 'PATIENT APPELÉ')}
              </span>
            </div>

            <div
              className={`flex-1 h-px me-6 ${
                isRtl
                  ? 'bg-gradient-to-l from-[#00C8FF]/60 to-transparent'
                  : 'bg-gradient-to-r from-[#00C8FF]/60 to-transparent'
              }`}
            />
          </div>

          {/* Centerpiece: Giant Golden Ticket + Patient Name + Instruction Bar */}
          <div
            key={announceEpoch}
            className="relative z-10 flex-1 min-h-0 w-full px-5 sm:px-8 py-2 sm:py-3 flex flex-col items-center justify-evenly overflow-hidden tv-ticket-announce"
          >
            {calledEntry ? (
              <>
                {/* Giant Golden Ticket Box with subtle horizontal light flares */}
                <div className="relative w-full max-w-[680px] flex items-center justify-center shrink">
                  {/* Left & Right subtle horizontal golden flare lines matching reference */}
                  <div
                    className="absolute inset-x-2 top-1/2 -translate-y-1/2 h-12 flex items-center justify-between pointer-events-none"
                    aria-hidden="true"
                  >
                    <div className="w-20 h-full flex flex-col justify-center gap-2 opacity-80">
                      <div className="h-[1.5px] w-14 ml-auto bg-gradient-to-l from-[#FFD34D] to-transparent" />
                      <div className="h-[2px] w-20 bg-gradient-to-l from-[#FFE885] via-[#FFBA22] to-transparent shadow-[0_0_10px_#FFBA22]" />
                      <div className="h-[1.5px] w-12 ml-auto bg-gradient-to-l from-[#FFD34D] to-transparent" />
                    </div>
                    <div className="w-20 h-full flex flex-col justify-center gap-2 opacity-80">
                      <div className="h-[1.5px] w-14 mr-auto bg-gradient-to-r from-[#FFD34D] to-transparent" />
                      <div className="h-[2px] w-20 bg-gradient-to-r from-[#FFE885] via-[#FFBA22] to-transparent shadow-[0_0_10px_#FFBA22]" />
                      <div className="h-[1.5px] w-12 mr-auto bg-gradient-to-r from-[#FFD34D] to-transparent" />
                    </div>
                  </div>

                  {/* Golden Ticket Panel */}
                  <div
                    className="relative w-[76%] sm:w-[72%] rounded-2xl border-2 border-[#FFE38A] py-[clamp(0.5rem,2.2vh,1.4rem)] px-6 flex items-center justify-center shadow-[0_0_38px_rgba(255,186,34,0.36)]"
                    style={{
                      background:
                        'linear-gradient(180deg, #FFD34D 0%, #FFBA22 58%, #EE9B08 100%)',
                    }}
                  >
                    <span
                      dir="ltr"
                      className="text-[clamp(3rem,min(8.4vw,13.5vh),8.5rem)] font-black tabular-nums tracking-tight text-[#031A36] leading-none text-center"
                    >
                      {calledEntry.ticketNumber}
                    </span>
                  </div>
                </div>

                {/* Patient Name with User Icon */}
                <div className="flex items-center justify-center gap-3 max-w-full px-3 shrink-0">
                  <User
                    className="w-6 h-6 sm:w-8 sm:h-8 text-white fill-white shrink-0"
                    aria-hidden="true"
                  />
                  <h2 className="text-[clamp(1.35rem,min(2.8vw,4.5vh),2.65rem)] font-bold text-white tracking-tight truncate">
                    {getPatientDisplay(
                      calledEntry.patientId,
                      calledEntry.patientName
                    )}
                  </h2>
                </div>

                {/* Outlined Instruction Bar with White Circle Arrow + Golden Bottom Rim */}
                <div className="relative w-[88%] max-w-[660px] rounded-full bg-[#041D3D]/90 border border-[#B9D5F5]/45 px-4 sm:px-6 py-[clamp(0.45rem,1.25vh,0.75rem)] flex items-center justify-center gap-3 shadow-[0_6px_22px_rgba(255,186,34,0.18)] shrink-0">
                  <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white text-[#031A36] flex items-center justify-center shrink-0 shadow-sm">
                    {isRtl ? (
                      <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.75]" />
                    ) : (
                      <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.75]" />
                    )}
                  </span>
                  <span className="text-[clamp(0.95rem,min(1.55vw,2.6vh),1.5rem)] font-bold text-white tracking-wide text-center truncate">
                    {t('wait.tvGoToDoctor', 'Veuillez vous rendre chez le médecin')}
                  </span>
                  {/* Golden bottom rim highlight */}
                  <div
                    className="absolute bottom-[-1.5px] inset-x-10 h-[2.5px] bg-gradient-to-r from-transparent via-[#FFBA22] to-transparent shadow-[0_0_12px_#FFBA22] pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
              </>
            ) : (
              /* Waiting / Idle State preserving full panel dimensions without overlapping banner or clipping bottom */
              <>
                <div className="relative w-[78%] max-w-[600px] rounded-2xl border border-[#087EFF]/55 bg-[#041D3D]/80 py-[clamp(1rem,3.6vh,2.5rem)] px-6 flex flex-col items-center justify-center text-center shadow-inner shrink">
                  <span className="text-[clamp(1.25rem,min(2.5vw,4.2vh),2.25rem)] font-black uppercase tracking-wider text-[#FFBA22] leading-tight">
                    {t('wait.tvIdleHeadline', 'EN ATTENTE DU PROCHAIN APPEL')}
                  </span>
                  <p className="mt-2 text-[clamp(0.78rem,min(1.2vw,2vh),1rem)] text-[#B9D5F5] max-w-md font-medium leading-snug">
                    {t(
                      'wait.tvIdleSubtext',
                      'Votre numéro apparaîtra ici dès que le médecin sera prêt à vous recevoir.'
                    )}
                  </p>
                </div>

                <div className="relative w-[88%] max-w-[660px] rounded-full bg-[#041D3D]/75 border border-[#00C8FF]/35 px-4 sm:px-5 py-[clamp(0.45rem,1.25vh,0.75rem)] flex items-center justify-center gap-3 shrink-0">
                  <span className="text-[clamp(0.85rem,min(1.3vw,2.2vh),1.125rem)] font-semibold text-[#B9D5F5] text-center truncate">
                    {t(
                      'wait.pleaseWait',
                      'Veuillez patienter, le médecin va vous recevoir.'
                    )}
                  </span>
                </div>
              </>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN (39%): PROCHAINS PATIENTS QUEUE TABLE */}
        <aside className="rounded-xl bg-[#041B3B]/95 border border-[#087EFF]/65 shadow-[0_0_24px_rgba(8,126,255,0.18)] flex flex-col overflow-hidden">
          {/* Panel Header */}
          <div className="px-4 sm:px-5 py-3 sm:py-3.5 border-b border-[#087EFF]/40 bg-[#05234C]/90 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Users className="w-6 h-6 text-white shrink-0" />
              <h2 className="text-base sm:text-lg xl:text-xl font-black uppercase tracking-wide text-white truncate">
                {t('wait.tvUpcomingTitle', 'PROCHAINS PATIENTS')}
              </h2>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span
                className="h-6 w-px bg-[#087EFF]/40 hidden sm:inline-block"
                aria-hidden="true"
              />
              <div className="inline-flex items-baseline gap-1.5 px-3.5 py-1 rounded-full bg-gradient-to-r from-[#087EFF] to-[#0099FF] text-white shadow-[0_0_12px_rgba(8,126,255,0.45)]">
                <span className="text-base sm:text-lg font-black tabular-nums leading-none">
                  {waitingAll.length}
                </span>
                <span className="text-xs sm:text-sm font-semibold">
                  {t('wait.tvPatientsUnit', 'Patients')}
                </span>
              </div>
            </div>
          </div>

          {/* Structured Queue Table */}
          <div className="flex-1 min-h-0 flex flex-col px-3 sm:px-4 pt-2 pb-2.5 overflow-hidden">
            {/* Table Column Headers */}
            <div className="grid grid-cols-[26px_64px_1fr_58px_84px] sm:grid-cols-[28px_72px_1fr_64px_92px] items-center gap-2 px-2 py-2 border-b border-[#087EFF]/35 text-[11px] sm:text-xs font-semibold text-[#B9D5F5] shrink-0">
              <span className="text-center">{t('wait.tvColRank', '#')}</span>
              <span>{t('wait.tvColNumber', 'Numéro')}</span>
              <span>{t('wait.tvColPatient', 'Nom du patient')}</span>
              <span className="text-center">
                {t('wait.tvColArrival', 'Arrivée')}
              </span>
              <span className="text-end">{t('wait.tvColStatus', 'Statut')}</span>
            </div>

            {/* Rows (up to 8 visible rows) */}
            {waitingList.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-8 text-[#B9D5F5]">
                <Users className="w-9 h-9 text-[#087EFF]/60 mb-2.5" />
                <p className="text-sm sm:text-base font-medium">
                  {t(
                    'wait.tvNoPatientsWaiting',
                    'Aucun autre patient en attente pour le moment.'
                  )}
                </p>
              </div>
            ) : (
              <div className="flex-1 min-h-0 grid grid-rows-8">
                {waitingList.map((entry, idx) => (
                  <div
                    key={entry.id}
                    className={`grid grid-cols-[26px_64px_1fr_58px_84px] sm:grid-cols-[28px_72px_1fr_64px_92px] items-center gap-2 px-2 border-b border-[#087EFF]/25 last:border-b-0 ${
                      idx % 2 === 1 ? 'bg-[#062958]/40' : 'bg-transparent'
                    }`}
                  >
                    <span className="text-center text-xs sm:text-sm font-medium tabular-nums text-[#B9D5F5]">
                      {idx + 1}
                    </span>

                    <div className="text-start">
                      <span
                        dir="ltr"
                        className="inline-block text-sm sm:text-[15px] font-black tabular-nums text-white"
                      >
                        {entry.ticketNumber}
                      </span>
                    </div>

                    <span className="text-xs sm:text-sm font-semibold text-white truncate">
                      {getPatientDisplay(entry.patientId, entry.patientName)}
                    </span>

                    <span
                      dir="ltr"
                      className="text-center text-xs sm:text-sm font-medium tabular-nums text-white"
                    >
                      {formatArrivalTime(entry.arrivalTime)}
                    </span>

                    <div className="flex justify-end">
                      <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full bg-[#0A53C8] border border-[#00C8FF]/40 text-white text-[10px] sm:text-[11px] font-semibold whitespace-nowrap">
                        {t('wait.statusWaiting', 'En attente')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </main>

      {/* ===================================================================
          3. BOTTOM TICKER (~9% OF SCREEN HEIGHT)
      =================================================================== */}
      <footer
        className="relative z-20 h-[9vh] min-h-[54px] max-h-[84px] w-full border-t-[2px] border-[#00C8FF]/75 flex items-center overflow-hidden shrink-0 shadow-[0_-4px_24px_rgba(0,0,0,0.45)]"
        style={{
          background:
            'linear-gradient(90deg, #04285B 0%, #063B80 55%, #042452 100%)',
        }}
      >
        {/* Fixed Start Yellow/Gold Geometric Badge: INFO CABINET */}
        <div
          className={`relative z-10 h-full shrink-0 flex items-center gap-2.5 text-[#031A36] font-black text-xs sm:text-base xl:text-lg uppercase tracking-wide shadow-lg ${
            isRtl
              ? 'pr-4 sm:pr-6 pl-7 sm:pl-10'
              : 'pl-4 sm:pl-6 pr-7 sm:pr-10'
          }`}
          style={{
            background:
              'linear-gradient(95deg, #FFAE19 0%, #FFBA22 65%, #FFD043 100%)',
            clipPath: isRtl
              ? 'polygon(9% 0, 100% 0, 100% 100%, 0 100%)'
              : 'polygon(0 0, 100% 0, 91% 100%, 0 100%)',
          }}
        >
          <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#031A36] text-[#FFBA22] flex items-center justify-center shrink-0 font-serif font-black text-sm sm:text-base leading-none">
            i
          </span>
          <span className="whitespace-nowrap">
            {t('wait.tvTickerBadge', 'INFO CABINET')}
          </span>
        </div>

        {/* Continuous Seamless Scrolling Broadcast Content */}
        <div
          dir="ltr"
          className="tv-ticker-viewport flex-1 min-w-0 h-full overflow-hidden flex items-center"
        >
          <div className={isRtl ? 'tv-ticker-track-rtl' : 'tv-ticker-track-ltr'}>
            {renderTickerHalf(false)}
            {renderTickerHalf(true)}
          </div>
        </div>

        {/* Trailing Broadcast Diagonal Accent Stripes */}
        <div
          className={`hidden sm:flex items-stretch h-full gap-1.5 px-3 shrink-0 pointer-events-none ${
            isRtl ? 'skew-x-[20deg] -ml-2' : '-skew-x-[20deg] -mr-2'
          }`}
          aria-hidden="true"
        >
          <span className="w-2.5 h-full bg-[#00C8FF]/85" />
          <span className="w-2.5 h-full bg-[#087EFF]/85" />
          <span className="w-2.5 h-full bg-[#0A53C8]/85" />
        </div>
      </footer>

      {isEditingCabinetInfo && canEditCabinetSettings && (
        <div className="fixed inset-0 z-50 bg-[#021024]/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className="w-full max-w-xl rounded-2xl border border-[#00C8FF]/45 bg-[#041E3E] text-white shadow-[0_24px_64px_rgba(0,0,0,0.75)] overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#087EFF]/35 bg-[#062C5E]">
              <div className="flex items-center gap-2.5">
                <Settings className="w-5 h-5 text-[#00C8FF]" />
                <h2 className="text-base font-bold tracking-wide">
                  {isRtl
                    ? 'معلومات العيادة الطبية'
                    : 'Coordonnées du Cabinet Médical'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingCabinetInfo(false)}
                className="p-1.5 rounded-lg text-[#B9D5F5] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCabinetInfo} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#B9D5F5] mb-1">
                    {t('settings.clinicNameLabel', '* Nom du Cabinet Médical')}
                  </label>
                  <input
                    type="text"
                    required
                    value={draftSettings.clinicName || ''}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        clinicName: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[#03152C] border border-[#087EFF]/45 text-sm text-white focus:outline-none focus:border-[#00C8FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#B9D5F5] mb-1">
                    {t('settings.doctorNameLabel', '* Nom et Prénom du Médecin')}
                  </label>
                  <input
                    type="text"
                    required
                    value={draftSettings.doctorName || ''}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        doctorName: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[#03152C] border border-[#087EFF]/45 text-sm text-white focus:outline-none focus:border-[#00C8FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#B9D5F5] mb-1">
                    {t('settings.specialtyLabel', 'Spécialité Médicale')}
                  </label>
                  <select
                    value={draftSettings.specialty || ''}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        specialty: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[#03152C] border border-[#087EFF]/45 text-sm text-white focus:outline-none focus:border-[#00C8FF]"
                  >
                    <option value="">
                      {isRtl ? '— اختر التخصص —' : '— Choisir la spécialité —'}
                    </option>
                    {MEDICAL_SPECIALTY_GROUPS.map((group) => (
                      <optgroup
                        key={group.id}
                        label={isRtl ? group.labelAr : group.labelFr}
                      >
                        {group.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {isRtl ? opt.labelAr : opt.labelFr}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#B9D5F5] mb-1">
                    {t('settings.phoneLabel', '* Numéro de Téléphone Cabinet')}
                  </label>
                  <input
                    type="text"
                    value={draftSettings.phone || ''}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        phone: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[#03152C] border border-[#087EFF]/45 text-sm text-white focus:outline-none focus:border-[#00C8FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#B9D5F5] mb-1">
                    {t('settings.emailLabel', 'Email de contact')}
                  </label>
                  <input
                    type="email"
                    value={draftSettings.email || ''}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        email: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[#03152C] border border-[#087EFF]/45 text-sm text-white focus:outline-none focus:border-[#00C8FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#B9D5F5] mb-1">
                    {t('setup.wilaya', 'Wilaya')}
                  </label>
                  <input
                    type="text"
                    value={draftSettings.wilaya || ''}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        wilaya: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[#03152C] border border-[#087EFF]/45 text-sm text-white focus:outline-none focus:border-[#00C8FF]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#B9D5F5] mb-1">
                    {t('settings.addressLabel', 'Adresse complète du cabinet')}
                  </label>
                  <input
                    type="text"
                    value={draftSettings.address || ''}
                    onChange={(e) =>
                      setDraftSettings({
                        ...draftSettings,
                        address: e.target.value,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl bg-[#03152C] border border-[#087EFF]/45 text-sm text-white focus:outline-none focus:border-[#00C8FF]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#087EFF]/30">
                <button
                  type="button"
                  onClick={() => setIsEditingCabinetInfo(false)}
                  className="px-4 py-2 rounded-xl border border-[#087EFF]/45 text-xs font-semibold text-[#B9D5F5] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                >
                  {t('common.cancel', 'Annuler')}
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087EFF] hover:bg-[#00C8FF] hover:text-[#03152C] text-white text-xs font-bold shadow-lg transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{t('common.save', 'Enregistrer')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
