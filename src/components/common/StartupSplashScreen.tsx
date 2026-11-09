import React, { useState } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  RotateCcw,
  KeyRound,
  Loader2,
  AlertCircle,
  Check,
  Building2,
  User,
  Lock,
  Eye,
  EyeOff,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageFlag } from './FlagIcons';
import { MediFlowLogo } from './MediFlowLogo';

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
    clinic?: any;
  }>;
  showActivationWelcome?: boolean;

  // Multi-Device & Existing Clinic Authentication
  existingClinicActivation?: { clinicName: string; doctorName?: string; licenseKey: string } | null;
  onAuthorizeClinicDevice?: (credentials: { username: string; password: string }) => Promise<{ success: boolean; error?: string }>;
  onCancelExistingClinicActivation?: () => void;
}

export const StartupSplashScreen: React.FC<StartupSplashScreenProps> = ({
  statusStep = 'initializing',
  error,
  onRetry,
  onContinueAnyway,
  isLicenseRequired = false,
  isActivating = false,
  licenseError,
  deviceId,
  onActivate,
  showActivationWelcome = false,
  existingClinicActivation,
  onAuthorizeClinicDevice,
  onCancelExistingClinicActivation,
}) => {
  const { t, dir, language, setLanguage } = useTranslation();

  const [inputKey, setInputKey] = useState<string>('');
  const [localSubmitting, setLocalSubmitting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState<boolean>(false);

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

  React.useEffect(() => {
    if (existingClinicActivation) {
      setActiveExistingClinic(existingClinicActivation);
    }
  }, [existingClinicActivation]);

  // Derive active submission state
  const isSubmitting = localSubmitting || isActivating;

  // Truthful error message prioritizing user action errors or verification failures (ignoring initial "no active license")
  const rawError = localError || licenseError;
  const activeError = rawError && !rawError.toLowerCase().includes('aucune licence') && !rawError.toLowerCase().includes('no active license') ? rawError : null;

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

  const getLocalizedActivationError = (message?: string): string => {
    const normalized = String(message || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    if (
      /expired|expiration|expir(e|ed|y|ation)|date d'expiration|expiree|expire$|انتهت صلاحية|منتهي الصلاحية/.test(normalized)
    ) {
      return t(
        'license.expiredError',
        "Cette licence a expiré. Veuillez saisir une nouvelle clé valide."
      );
    }

    if (
      /internet|network|connection|connexion|serveur|server|timeout|timed out|offline|hors ligne|reseau|اتصال|الانترنت|الشبكة/.test(normalized)
    ) {
      return t(
        'license.offlineError',
        "Impossible de vérifier la licence. Vérifiez votre connexion Internet."
      );
    }

    return t(
      'license.invalidError',
      "Clé de licence invalide. Vérifiez la clé puis réessayez."
    );
  };

  const handleSubmitActivation = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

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
      } else if (!res.success) {
        setLocalError(getLocalizedActivationError(res.error));
      }
    } catch (err: any) {
      setLocalError(
        getLocalizedActivationError(
          err?.message || "Impossible de contacter le serveur d'activation."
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

  return (
    <div
      className="w-screen h-screen overflow-hidden flex flex-col items-center justify-center select-none bg-gradient-to-br from-slate-50 via-blue-50/50 to-indigo-50/40 text-slate-900 font-sans antialiased relative p-4"
      dir={dir}
    >
      {/* Top Language Switcher */}
      <div className="absolute top-6 right-8 z-20 flex items-center gap-3">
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
            <div className="h-full w-full origin-left rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 animate-welcome-progress" />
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
                ? 'هذه الرخصة مرتبطة بعيادة مسجلة بالفعل'
                : 'Cette licence est déjà associée à une clinique.'}
            </h1>

            {/* Exact Required Instruction */}
            <p className="text-xs md:text-sm text-slate-500 mt-2 leading-relaxed max-w-md mx-auto">
              {language === 'ar'
                ? 'إذا كنت موظفاً تمت إضافتك من طرف مسؤول العيادة، يرجى تسجيل الدخول باستخدام معلومات الحساب التي تم تزويدك بها.'
                : "Si vous êtes un membre du personnel autorisé par l'administrateur de cette clinique, veuillez vous connecter avec les identifiants qui vous ont été fournis."}
            </p>
          </div>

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
                  aria-label={showStaffPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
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
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'استخدام مفتاح رخصة آخر' : 'Utiliser une autre clé de licence'}</span>
              </button>
            </div>
          </form>
        </div>
      ) : !isLicenseRequired ? (
        /* NORMAL STARTUP INITIALIZATION */
        <div className="relative z-10 max-w-md w-full mx-auto text-center bg-white text-slate-900 rounded-3xl p-10 shadow-2xl border border-slate-200/80 space-y-6">
          <div className="w-20 h-20 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-inner">
            <MediFlowLogo size={56} />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">MediFlow DZ</h1>
            <p className="text-xs text-slate-500 mt-1">Cabinet Médical • Gestion Professionnelle</p>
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
                  <span>Erreur d'initialisation</span>
                </div>
                <p className="font-mono text-[11px]">{error}</p>
                {onRetry && (
                  <button
                    onClick={onRetry}
                    className="mt-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Réessayer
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
        </div>
      )}
    </div>
  );
};
