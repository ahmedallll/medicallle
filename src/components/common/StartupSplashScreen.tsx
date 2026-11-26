import React, { useState } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  RotateCcw,
  Loader2,
  AlertCircle,
  Check,
  Building2,
  User,
  Lock,
  Eye,
  EyeOff,
  ArrowLeft,
  Trash2,
  X,
  HardDriveDownload,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageFlag } from './FlagIcons';
import { MediFlowLogo } from './MediFlowLogo';
import { AuthService } from '../../services/authService';

export interface StartupSplashScreenProps {
  // Initialization state
  statusStep?: 'initializing' | 'loading' | 'ready';
  error?: string | null;
  onRetry?: () => void;
  onContinueAnyway?: () => void;

  // Integrated Licensing state
  isLicenseRequired?: boolean;
  isActivating?: boolean;
  licenseError?: string | null;
  deviceId?: string;
  onActivate?: (key: string) => Promise<{
    success: boolean;
    error?: string;
    isExistingClinic?: boolean;
    requiresEmployeeLogin?: boolean;
    isRevoked?: boolean;
    isUnavailable?: boolean;
    isOfflineGraceExpired?: boolean;
    isDifferentClinicConflict?: boolean;
    isDeviceLimitReached?: boolean;
    maxDevices?: number | null;
    activeDevices?: number | null;
    clinic?: any;
  }>;
  showActivationWelcome?: boolean;

  // Multi-Device & Existing Clinic Authentication
  existingClinicActivation?: { clinicName: string; doctorName?: string; licenseKey: string } | null;
  onAuthorizeClinicDevice?: (credentials: { username: string; password: string }) => Promise<{
    success: boolean;
    isDifferentClinicConflict?: boolean;
    error?: string;
  }>;
  onCancelExistingClinicActivation?: () => void;
  onResetLocalClinic?: (confirmation: string) => Promise<{
    success: boolean;
    backupPath?: string;
    error?: string;
  }>;
}

export const StartupSplashScreen: React.FC<StartupSplashScreenProps> = ({
  statusStep = 'initializing',
  error,
  onRetry,
  isLicenseRequired = false,
  isActivating = false,
  licenseError,
  deviceId,
  onActivate,
  showActivationWelcome = false,
  existingClinicActivation,
  onAuthorizeClinicDevice,
  onCancelExistingClinicActivation,
  onResetLocalClinic,
}) => {
  const { t, dir, language, setLanguage } = useTranslation();

  const [inputKey, setInputKey] = useState<string>('');
  const [localSubmitting, setLocalSubmitting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isConflictDetected, setIsConflictDetected] = useState<boolean>(false);

  // Existing Clinic Second Activation State
  const [activeExistingClinic, setActiveExistingClinic] = useState<{
    clinicName: string;
    doctorName?: string;
    licenseKey: string;
  } | null>(existingClinicActivation || null);

  const [staffUsername, setStaffUsername] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [showStaffPassword, setShowStaffPassword] = useState(false);
  const [staffSubmitting, setStaffSubmitting] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);

  // Pre-login Local Device Reset Modal State
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [isResettingDevice, setIsResettingDevice] = useState(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);
  const [resetSuccessBanner, setResetSuccessBanner] = useState<string | null>(null);

  React.useEffect(() => {
    if (existingClinicActivation) {
      setActiveExistingClinic(existingClinicActivation);
    } else {
      setActiveExistingClinic(null);
    }
  }, [existingClinicActivation]);

  // Derive active submission state
  const isSubmitting = localSubmitting || isActivating;

  // Truthful error message prioritizing user action errors or verification failures (ignoring initial "no active license")
  const rawError = localError || licenseError;
  const activeError =
    rawError &&
    !rawError.toLowerCase().includes('aucune licence') &&
    !rawError.toLowerCase().includes('no active license')
      ? rawError
      : null;

  const isClinicConflictMessage = (msg?: string | null): boolean => {
    if (!msg) return false;
    const normalized = String(msg)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    return /deja associee a une autre clinique|autre clinique|other clinic|عيادة أخرى/.test(normalized);
  };

  const showLicenseConflictReset =
    isConflictDetected || isClinicConflictMessage(activeError) || isClinicConflictMessage(staffError);

  // Resolve localized status message based on actual current step
  const getStatusMessage = () => {
    switch (statusStep) {
      case 'initializing':
        return t('splash.statusInitializing', 'Initialisation du stockage sécurisé...');
      case 'loading':
        return t('splash.statusLoadingData', 'Chargement des paramètres et données...');
      case 'ready':
        return t('splash.statusReady', 'Démarrage du système...');
      default:
        return t('splash.statusInitializing', 'Initialisation du stockage sécurisé...');
    }
  };

  const getLocalizedActivationError = (
    message?: string,
    flags?: {
      isRevoked?: boolean;
      isOfflineGraceExpired?: boolean;
      isDifferentClinicConflict?: boolean;
      isUnavailable?: boolean;
      isDeviceLimitReached?: boolean;
    }
  ): string => {
    const rawMsg = String(message || '').trim();
    const normalized = rawMsg
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    if (
      flags?.isDeviceLimitReached ||
      /nombre maximum d'appareils|limite d'appareils|device limit|max devices|الحد الأقصى للأجهزة/.test(normalized)
    ) {
      return (
        rawMsg ||
        (language === 'ar'
          ? 'تم بلوغ الحد الأقصى للأجهزة المسموح بها لهذه الرخصة. يرجى إلغاء تفعيل جهاز قديم أو التواصل مع الدعم.'
          : "Le nombre maximal d'appareils autorisés pour cette licence a été atteint. Révoquez un ancien poste ou contactez le support.")
      );
    }

    if (
      flags?.isRevoked ||
      /revoque par l'administrateur|cet appareil a ete revoque|device revoked|تم إلغاء صلاحية هذا الجهاز/.test(normalized)
    ) {
      return (
        rawMsg ||
        (language === 'ar'
          ? 'تم إلغاء صلاحية هذا الجهاز من قِبل مدير العيادة.'
          : "Cet appareil a été révoqué par l'administrateur de la clinique.")
      );
    }

    if (
      flags?.isDifferentClinicConflict ||
      /deja associee a une autre clinique|autre clinique|other clinic|عيادة أخرى/.test(normalized)
    ) {
      return (
        rawMsg ||
        (language === 'ar'
          ? 'قاعدة البيانات المحلية على هذا الجهاز مرتبطة بالفعل بعيادة أخرى.'
          : 'La base de données locale de cet ordinateur est déjà associée à une autre clinique.')
      );
    }

    if (
      /central-backend-config|n'est pas configure|not configured|https est requis|https is required/.test(normalized)
    ) {
      return rawMsg;
    }

    if (
      flags?.isOfflineGraceExpired ||
      /grace|24h|24 heures|مهلة العمل دون اتصال|24 ساعة/.test(normalized)
    ) {
      return (
        rawMsg ||
        (language === 'ar'
          ? 'تم تجاوز مهلة التحقق دون اتصال (24 ساعة). يرجى الاتصال بالإنترنت للتحقق من الترخيص.'
          : 'Période de grâce hors-ligne (24h) dépassée. Veuillez vous connecter à Internet pour vérifier votre licence.')
      );
    }

    if (/serveur central|central backend|تعذر الاتصال بالخادم/.test(normalized)) {
      return (
        rawMsg ||
        (language === 'ar'
          ? 'تعذر الاتصال بالخادم المركزي للعيادة. تحقق من الشبكة ثم أعد المحاولة.'
          : 'Serveur central de la clinique indisponible. Vérifiez votre connexion puis réessayez.')
      );
    }

    if (
      /expired|expiration|expir(e|ed|y|ation)|date d'expiration|expiree|expire$|انتهت صلاحية|منتهي الصلاحية/.test(normalized)
    ) {
      return t(
        'license.expiredError',
        'Cette licence a expiré. Veuillez saisir une nouvelle clé valide.'
      );
    }

    if (
      flags?.isUnavailable ||
      /internet|network|connection|connexion|serveur|server|timeout|timed out|offline|hors ligne|reseau|inaccessible|impossible de verifier|اتصال|الانترنت|الشبكة/.test(normalized)
    ) {
      return t(
        'license.offlineError',
        'Impossible de vérifier la licence. Vérifiez votre connexion Internet.'
      );
    }

    if (rawMsg && !/invalid|invalide|introuvable|not found|غير صالح/.test(normalized)) {
      return rawMsg;
    }

    return t(
      'license.invalidError',
      'Clé de licence invalide. Vérifiez la clé puis réessayez.'
    );
  };

  const handleSubmitActivation = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetSuccessBanner(null);

    const cleanKey = inputKey.trim().toUpperCase();
    if (!cleanKey) {
      return;
    }

    if (!onActivate) return;

    setLocalSubmitting(true);
    try {
      const res = await onActivate(cleanKey);
      if (res.isExistingClinic && res.clinic) {
        setActiveExistingClinic({
          clinicName: res.clinic.clinicName,
          doctorName: res.clinic.doctorName,
          licenseKey: cleanKey,
        });
        setLocalError(null);
        setIsConflictDetected(false);
      } else if (!res.success) {
        const conflict = Boolean(res.isDifferentClinicConflict) || isClinicConflictMessage(res.error);
        setIsConflictDetected(conflict);
        setLocalError(
          getLocalizedActivationError(res.error, {
            isRevoked: res.isRevoked,
            isOfflineGraceExpired: res.isOfflineGraceExpired,
            isDifferentClinicConflict: conflict,
            isUnavailable: res.isUnavailable,
            isDeviceLimitReached: res.isDeviceLimitReached,
          })
        );
      }
    } catch (err: any) {
      setLocalError(
        getLocalizedActivationError(
          err?.message || "Impossible de contacter le serveur d'activation.",
          { isUnavailable: true }
        )
      );
    } finally {
      setLocalSubmitting(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffUsername.trim() || !staffPassword) {
      setStaffError(
        language === 'ar'
          ? 'يرجى إدخال اسم المستخدم وكلمة المرور.'
          : "Veuillez saisir votre nom d'utilisateur et votre mot de passe."
      );
      return;
    }

    setStaffSubmitting(true);
    setStaffError(null);

    try {
      if (onAuthorizeClinicDevice) {
        const res = await onAuthorizeClinicDevice({
          username: staffUsername.trim().toLowerCase(),
          password: staffPassword,
        });
        if (!res.success) {
          if (res.isDifferentClinicConflict || isClinicConflictMessage(res.error)) {
            setIsConflictDetected(true);
          }
          setStaffError(res.error || (language === 'ar' ? 'فشل تسجيل الدخول.' : 'Échec de connexion.'));
        }
      }
    } catch (err: any) {
      setStaffError(err?.message || (language === 'ar' ? 'خطأ في الاتصال.' : 'Erreur de connexion.'));
    } finally {
      setStaffSubmitting(false);
    }
  };

  const handleCancelExistingClinic = () => {
    setActiveExistingClinic(null);
    setStaffUsername('');
    setStaffPassword('');
    setStaffError(null);
    if (onCancelExistingClinicActivation) {
      onCancelExistingClinicActivation();
    }
  };

  const handleOpenResetModal = () => {
    setResetConfirmText('');
    setResetModalError(null);
    setIsResetModalOpen(true);
  };

  const handleCloseResetModal = () => {
    if (isResettingDevice) return;
    setIsResetModalOpen(false);
    setResetConfirmText('');
    setResetModalError(null);
  };

  const handleConfirmLocalDeviceReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetConfirmText !== 'RESET' || isResettingDevice) {
      return;
    }

    setIsResettingDevice(true);
    setResetModalError(null);

    try {
      const res = onResetLocalClinic
        ? await onResetLocalClinic('RESET')
        : await AuthService.resetLocalClinicProfile('RESET');

      if (!res || !res.success) {
        setResetModalError(
          res?.error ||
            (language === 'ar'
              ? 'فشلت إعادة تعيين البيانات المحلية لهذا الجهاز.'
              : 'Échec de la réinitialisation des données locales de cet appareil.')
        );
        return;
      }

      // Reset all local splash states and return cleanly to license activation
      setIsResetModalOpen(false);
      setResetConfirmText('');
      setActiveExistingClinic(null);
      setStaffUsername('');
      setStaffPassword('');
      setStaffError(null);
      setLocalError(null);
      setIsConflictDetected(false);
      setInputKey('');
      setResetSuccessBanner(
        language === 'ar'
          ? 'تم نسخ البيانات السابقة احتياطياً وإعادة تعيين هذا الجهاز بنجاح. يمكنك الآن إدخال مفتاح رخصة العيادة الجديدة.'
          : "Sauvegarde locale créée et profil d'appareil réinitialisé. Vous pouvez maintenant activer la licence de la clinique souhaitée."
      );
      if (onCancelExistingClinicActivation) {
        onCancelExistingClinicActivation();
      }
    } catch (err: any) {
      setResetModalError(
        err?.message ||
          (language === 'ar'
            ? 'حدث خطأ غير متوقع أثناء إعادة تعيين الجهاز.'
            : "Erreur inattendue lors de la réinitialisation de l'appareil.")
      );
    } finally {
      setIsResettingDevice(false);
    }
  };

  const renderDeviceResetDangerSection = () => (
    <div
      data-testid="startup-device-reset-section"
      className="mt-6 pt-5 border-t border-rose-200/80"
    >
      <div className="rounded-2xl bg-rose-50/70 border border-rose-200 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="space-y-1 text-start">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-800 uppercase tracking-wider">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            <span>{language === 'ar' ? 'منطقة خطرة' : 'Zone Dangereuse'}</span>
          </div>
          <p className="text-[11px] text-rose-700/90 leading-relaxed">
            {language === 'ar'
              ? 'هل هذا الكمبيوتر مرتبط بعيادة سابقة؟ يمكنك نسخ بياناته المحلية احتياطياً وإعادة تعيينه للانضمام إلى عيادة أخرى.'
              : 'Cet ordinateur contient le profil local d’une autre clinique ? Sauvegardez et réinitialisez les données locales pour rejoindre une autre clinique.'}
          </p>
        </div>

        <button
          type="button"
          data-testid="startup-device-reset-open-btn"
          onClick={handleOpenResetModal}
          disabled={isResettingDevice || staffSubmitting || isSubmitting}
          className="shrink-0 py-2.5 px-4 bg-white hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-300 hover:border-rose-600 font-bold text-xs rounded-xl transition-all shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" />
          <span>{language === 'ar' ? 'إعادة تعيين هذا الجهاز' : 'Réinitialiser cet appareil'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="w-screen h-screen overflow-y-auto flex flex-col items-center justify-center select-none bg-gradient-to-br from-slate-50 via-blue-50/50 to-indigo-50/40 text-slate-900 font-sans antialiased relative p-4"
      dir={dir}
    >
      {/* Top Language Switcher */}
      <div className="absolute top-6 end-8 z-20 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setLanguage(language === 'fr' ? 'ar' : 'fr')}
          className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors cursor-pointer shadow-sm flex items-center justify-center"
          title={language === 'fr' ? 'Passer en Arabe (العربية)' : 'Passer en Français (FR)'}
          aria-label={language === 'fr' ? 'Passer en Arabe' : 'Passer en Français'}
        >
          <LanguageFlag lang={language === 'fr' ? 'ar' : 'fr'} className="w-5 h-3.5" />
        </button>
      </div>

      {showActivationWelcome ? (
        <div
          role="status"
          aria-live="polite"
          className="relative z-10 max-w-lg w-full mx-auto text-center bg-white text-slate-900 rounded-3xl p-10 shadow-2xl border border-slate-200/80"
        >
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 shadow-inner">
            <Check className="h-10 w-10" strokeWidth={3} />
          </div>

          <h1 className="mb-2 text-2xl md:text-3xl font-extrabold tracking-tight text-slate-900">
            {t('license.activatedSuccess')}
          </h1>

          <p className="mx-auto max-w-sm text-xs leading-relaxed text-slate-500">
            {t('license.activatedDesc')}
          </p>

          <div className="mx-auto mt-6 h-1 w-40 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full w-full origin-start rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 animate-welcome-progress" />
          </div>
        </div>
      ) : activeExistingClinic ? (
        /* SECOND ACTIVATION — EXISTING CLINIC EMPLOYEE LOGIN */
        <div className="relative z-10 max-w-xl w-full mx-auto bg-white text-slate-900 rounded-3xl p-8 md:p-10 shadow-2xl border border-slate-200/80 animate-in fade-in duration-300">
          {/* Logo & Header */}
          <div className="text-center mb-6">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-4 shadow-inner">
              <MediFlowLogo size={44} />
            </div>

            {/* Clinic identification badge */}
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-50 border border-blue-200 rounded-full text-xs font-semibold text-blue-700 mb-3">
              <Building2 className="w-3.5 h-3.5" />
              <span>{activeExistingClinic.clinicName}</span>
              {activeExistingClinic.doctorName && (
                <span className="text-slate-400">• {activeExistingClinic.doctorName}</span>
              )}
            </div>

            {/* Exact Required Title */}
            <h1 className="text-xl md:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
              {language === 'ar'
                ? 'هذه الرخصة مرتبطة بعيادة مسجلة بالفعل.'
                : 'Cette licence est déjà associée à une clinique.'}
            </h1>

            {/* Exact Required Instruction */}
            <p className="text-xs md:text-sm text-slate-500 mt-2 leading-relaxed max-w-md mx-auto">
              {language === 'ar'
                ? 'إذا كنت موظفاً تمت إضافتك من طرف مسؤول العيادة، يرجى تسجيل الدخول باستخدام معلومات الحساب التي تم تزويدك بها.'
                : "Si vous êtes un membre du personnel autorisé, veuillez vous connecter avec les identifiants fournis par l'administrateur."}
            </p>
          </div>

          {activeError && !staffError && (
            <div className="mb-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start justify-between gap-2.5 font-medium shadow-xs">
              <div className="flex items-start gap-2.5 flex-1">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="leading-relaxed break-words flex-1">
                  {activeError}
                </div>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 shrink-0" />
                  <span>{language === 'ar' ? 'إعادة المحاولة' : 'Réessayer'}</span>
                </button>
              )}
            </div>
          )}

          {staffError && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5 font-medium shadow-xs">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <div className="leading-relaxed break-words flex-1">
                {staffError}
              </div>
            </div>
          )}

          <form onSubmit={handleStaffLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1.5">
                {language === 'ar' ? 'اسم المستخدم (Identifiant)' : "Identifiant d'utilisateur"}
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={staffUsername}
                  onChange={(e) => setStaffUsername(e.target.value)}
                  placeholder={language === 'ar' ? 'مثال: dr_karim أو secretaire' : 'Ex: dr_karim ou secretaire'}
                  className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#1265F4]/20 focus:border-[#1265F4] focus:outline-none text-slate-900"
                  autoFocus
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1.5">
                {language === 'ar' ? 'كلمة المرور (Mot de passe)' : 'Mot de passe'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                <input
                  type={showStaffPassword ? 'text' : 'password'}
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full ps-9 pe-10 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#1265F4]/20 focus:border-[#1265F4] focus:outline-none text-slate-900 font-mono"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowStaffPassword(!showStaffPassword)}
                  aria-label={showStaffPassword ? t('common.hidePassword') : t('common.showPassword')}
                  className="absolute end-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showStaffPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="pt-2 flex flex-col gap-2.5">
              <button
                type="submit"
                disabled={staffSubmitting || !staffUsername.trim() || !staffPassword}
                className="w-full py-3 px-6 bg-[#1265F4] hover:bg-blue-600 active:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                {staffSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-white shrink-0" />
                    <span>{language === 'ar' ? 'جارٍ التحقق والتوصيل...' : 'Connexion et liaison au cabinet...'}</span>
                  </>
                ) : (
                  <span>{language === 'ar' ? 'تسجيل الدخول إلى العيادة' : 'Se connecter à la clinique'}</span>
                )}
              </button>

              <button
                type="button"
                onClick={handleCancelExistingClinic}
                className="w-full py-2 px-4 text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                <span>{language === 'ar' ? 'استخدام مفتاح رخصة آخر' : 'Utiliser une autre clé de licence'}</span>
              </button>
            </div>
          </form>

          {/* Secondary Danger Zone Action below Existing Clinic Employee Login Form */}
          {renderDeviceResetDangerSection()}
        </div>
      ) : !isLicenseRequired ? (
        /* NORMAL STARTUP INITIALIZATION */
        <div className="relative z-10 max-w-md w-full mx-auto text-center bg-white text-slate-900 rounded-3xl p-10 shadow-2xl border border-slate-200/80 space-y-6">
          <div className="w-20 h-20 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-inner">
            <MediFlowLogo size={56} />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">MediFlow DZ</h1>
            <p className="text-xs text-slate-500 mt-1">{t('splash.tagline')}</p>
          </div>

          <div className="space-y-3 pt-2">
            {!error ? (
              <>
                <div
                  className="w-full h-2 bg-slate-100 rounded-full overflow-hidden relative"
                  role="progressbar"
                >
                  <div className="h-full bg-blue-600 rounded-full animate-startup-indeterminate" />
                </div>
                <div className="flex items-center justify-center gap-2 text-xs text-slate-500 font-mono">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
                  <span>{getStatusMessage()}</span>
                </div>
              </>
            ) : (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs text-start space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{t('splash.initErrorTitle')}</span>
                </div>
                <p className="font-mono text-[11px]">{error}</p>
                {onRetry && (
                  <button
                    onClick={onRetry}
                    className="mt-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> {t('common.retry')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* LIGHT BACKGROUND LICENSE ACTIVATION SCREEN WITH LOGO & DEVICE ID */
        <div className="relative z-10 max-w-xl w-full mx-auto bg-white text-slate-900 rounded-3xl p-8 md:p-10 shadow-2xl border border-slate-200/80 animate-in fade-in duration-300">
          {/* Logo & Header */}
          <div className="text-center mb-6">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-4 shadow-inner">
              <MediFlowLogo size={44} />
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight">
              {t('license.title')}
            </h1>
            <p className="text-xs md:text-sm text-slate-500 mt-1.5">
              {t('license.subtitle')}
            </p>
          </div>

          {resetSuccessBanner && (
            <div className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5 font-medium shadow-xs">
              <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed break-words flex-1">
                {resetSuccessBanner}
              </div>
            </div>
          )}

          {activeError && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5 font-medium shadow-xs">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <div className="leading-relaxed break-words flex-1">
                {activeError}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmitActivation} className="space-y-5">
            <div className="space-y-2">
              <label
                htmlFor="splash-license-key-input"
                className="block text-xs font-bold text-slate-500 uppercase tracking-wider"
              >
                {t('license.keyLabel')}
              </label>
              <div className="relative flex items-center">
                <input
                  id="splash-license-key-input"
                  type="text"
                  dir="ltr"
                  value={inputKey}
                  onChange={(e) => {
                    setInputKey(e.target.value.toUpperCase());
                    if (localError) setLocalError(null);
                  }}
                  placeholder="XXXX-XXXX-XXXX-XXXX"
                  disabled={isSubmitting}
                  className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 text-base font-mono tracking-widest focus:outline-none focus:border-[#1265F4] focus:ring-2 focus:ring-blue-500/20 transition-all disabled:opacity-50"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !inputKey.trim()}
              className="w-full py-3.5 px-6 bg-[#1265F4] hover:bg-blue-600 active:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white shrink-0" />
                  <span>{t('license.verifying')}</span>
                </>
              ) : (
                <span>{t('license.activateBtn')}</span>
              )}
            </button>
          </form>

          {/* Display Reset Action on License Activation screen when isDifferentClinicConflict occurs */}
          {showLicenseConflictReset && renderDeviceResetDangerSection()}
        </div>
      )}

      {/* PRE-LOGIN LOCAL CLINIC PROFILE RESET MODAL */}
      {isResetModalOpen && (
        <div
          data-testid="startup-device-reset-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
        >
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 md:p-8 shadow-2xl border border-rose-200 text-start space-y-5 relative">
            <button
              type="button"
              onClick={handleCloseResetModal}
              disabled={isResettingDevice}
              className="absolute top-5 end-5 p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              aria-label={language === 'ar' ? 'إغلاق' : 'Fermer'}
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1 pe-6">
                <h2 className="text-lg md:text-xl font-extrabold text-slate-900 leading-snug">
                  {language === 'ar'
                    ? 'إعادة تعيين البيانات المحلية لهذا الجهاز'
                    : 'Réinitialiser les données locales de cet appareil'}
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {language === 'ar'
                    ? 'ستقوم هذه العملية بحذف ملف العيادة المسجل حالياً على هذا الكمبيوتر وتسمح لك بالانضمام إلى عيادة أخرى باستخدام رخصة صالحة.'
                    : 'Cette opération va supprimer le profil de clinique actuellement enregistré sur cet ordinateur et vous permettre de rejoindre une autre clinique avec une licence valide.'}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs text-slate-700">
              <div className="font-bold text-slate-900 flex items-center gap-2">
                <HardDriveDownload className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  {language === 'ar'
                    ? 'تفاصيل العملية وضمانات الأمان:'
                    : 'Détails de l’opération et garanties de sécurité :'}
                </span>
              </div>
              <ul className="space-y-1.5 list-disc ps-5 text-[11px] leading-relaxed text-slate-600">
                <li>
                  {language === 'ar'
                    ? 'سيتم إنشاء نسخة احتياطية تلقائية لقاعدة البيانات المحلية الحالية في مجلد النسخ الاحتياطية (backups).'
                    : 'Une sauvegarde de la base de données locale actuelle sera créée automatiquement.'}
                </li>
                <li>
                  {language === 'ar'
                    ? 'سيتم مسح معلومات العيادة المحلية والبيانات المخزنة مؤقتاً على هذا الكمبيوتر.'
                    : 'Les informations de la clinique locale et les données en cache seront effacées.'}
                </li>
                <li>
                  {language === 'ar'
                    ? 'ستتم إزالة الرخصة المحفوظة حالياً من هذا الجهاز.'
                    : 'La licence enregistrée sera supprimée.'}
                </li>
                <li>
                  {language === 'ar'
                    ? 'سيعود التطبيق مباشرة إلى شاشة تفعيل الرخصة.'
                    : "L'application reviendra à l'écran d'activation de licence."}
                </li>
                <li>
                  {language === 'ar'
                    ? `سيتم الحفاظ على معرف الجهاز الثابت (Device ID${deviceId ? `: ${deviceId}` : ''}).`
                    : `L'identifiant de cet ordinateur (Device ID${deviceId ? ` : ${deviceId}` : ''}) sera conservé.`}
                </li>
                <li className="font-semibold text-emerald-700">
                  {language === 'ar'
                    ? 'لن يتم حذف العيادات أو التراخيص أو الموظفين أو ملفات المرضى الموجودة على Supabase.'
                    : 'Les cliniques, licences, employés et dossiers patients existants sur Supabase ne seront pas supprimés.'}
                </li>
              </ul>
            </div>

            {resetModalError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2 font-medium">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="flex-1">{resetModalError}</span>
              </div>
            )}

            <form onSubmit={handleConfirmLocalDeviceReset} className="space-y-4">
              <div>
                <label
                  htmlFor="startup-device-reset-confirm-input"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  {language === 'ar'
                    ? 'لتأكيد العملية، اكتب كلمة RESET بأحرف كبيرة:'
                    : 'Pour confirmer, saisissez exactement RESET ci-dessous :'}
                </label>
                <input
                  id="startup-device-reset-confirm-input"
                  data-testid="startup-device-reset-confirm-input"
                  type="text"
                  dir="ltr"
                  value={resetConfirmText}
                  onChange={(e) => {
                    setResetConfirmText(e.target.value);
                    if (resetModalError) setResetModalError(null);
                  }}
                  placeholder="RESET"
                  disabled={isResettingDevice}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-rose-600 focus:ring-2 focus:ring-rose-500/20 text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleCloseResetModal}
                  disabled={isResettingDevice}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  {language === 'ar' ? 'إلغاء' : 'Annuler'}
                </button>

                <button
                  type="submit"
                  data-testid="startup-device-reset-confirm-btn"
                  disabled={resetConfirmText !== 'RESET' || isResettingDevice}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs transition-all shadow-md flex items-center gap-2 cursor-pointer"
                >
                  {isResettingDevice ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>
                        {language === 'ar'
                          ? 'جارٍ النسخ الاحتياطي وإعادة التعيين...'
                          : 'Sauvegarde et réinitialisation...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {language === 'ar'
                          ? 'تأكيد إعادة تعيين هذا الجهاز'
                          : 'Réinitialiser cet appareil'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
