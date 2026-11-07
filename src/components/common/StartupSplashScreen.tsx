import React, { useState } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  RotateCcw,
  KeyRound,
  Copy,
  Check,
  Loader2,
  ShieldCheck,
  AlertCircle,
  Globe,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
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
  onActivate?: (key: string) => Promise<{ success: boolean; error?: string }>;
  showActivationWelcome?: boolean;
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
}) => {
  const { t, dir, language, setLanguage } = useTranslation();

  const [inputKey, setInputKey] = useState<string>('');
  const [localSubmitting, setLocalSubmitting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<boolean>(false);

  // Derive active submission state
  const isSubmitting = localSubmitting || isActivating;

  // Truthful error message prioritizing user action errors or verification failures
  const activeError = localError;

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

  const handleCopyDeviceId = () => {
    if (!deviceId) return;
    navigator.clipboard.writeText(deviceId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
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

    const cleanKey = inputKey.trim();
    if (!cleanKey) {
      return;
    }

    if (!onActivate) return;

    setLocalSubmitting(true);
    try {
      const res = await onActivate(cleanKey);
      if (!res.success) {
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

  return (
    <div
      className="w-screen h-screen overflow-hidden flex flex-col md:flex-row select-none bg-[#0a0d1e] text-white font-sans antialiased"
      dir={dir}
    >
      {/* ====================================================================
          LEFT SIDE — BRAND IDENTITY
          Deep purple & dark navy background matching TechDesk DZ sidebar
          Large crisp isometric cube brand mark with elegant accent line
          PRESERVED COMPLETELY
          ==================================================================== */}
      <section
        aria-label="TechDesk DZ Brand Identity"
        className="w-full md:w-[44%] lg:w-[42%] bg-gradient-to-br from-[#0c1024] via-[#141238] to-[#250f4a] p-8 md:p-12 lg:p-16 flex flex-col justify-between relative overflow-hidden border-b md:border-b-0 md:border-r border-indigo-900/40 shrink-0"
      >
        {/* Subtle geometric isometric motif inspired by the TechDesk 3D cube logo */}
        <div className="absolute inset-0 pointer-events-none opacity-20 flex items-center justify-center">
          <svg
            className="w-[120%] h-[120%] text-indigo-400"
            viewBox="0 0 400 400"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Architectural Isometric Grid lines */}
            <path
              d="M200 40 L340 120 L340 280 L200 360 L60 280 L60 120 Z"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeDasharray="4 4"
            />
            <path
              d="M200 40 L200 200 L340 280"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <path
              d="M200 200 L60 280"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <path
              d="M60 120 L200 200 L340 120"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <circle cx="200" cy="200" r="3" fill="currentColor" />
          </svg>
        </div>

        {/* Soft, restrained radial blue-violet accent highlight behind logo */}
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 bg-indigo-600/15 rounded-full blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        {/* Top brand category tag */}
        <div className="relative z-10">
          <span className="text-[11px] font-mono tracking-widest uppercase text-blue-300/80 font-semibold">
            MediFlow DZ · Pratique Médicale
          </span>
        </div>

        {/* Central Brand Mark Composition */}
        <div className="relative z-10 my-auto py-6 flex flex-col items-center justify-center text-center">
          <div className="w-32 h-32 md:w-36 md:h-36 relative flex items-center justify-center mb-4">
            <MediFlowLogo size={80} />
          </div>

          <h2 className="text-xl font-bold tracking-tight text-white mb-1">
            MediFlow DZ
          </h2>
          <p className="text-xs text-blue-200/80 max-w-xs">
            La gestion médicale, simplement.
          </p>

          {/* Short elegant accent line */}
          <div
            className="w-16 h-1 bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full mt-5 mb-2 shadow-[0_0_12px_rgba(37,99,235,0.5)]"
            aria-hidden="true"
          />

          <span className="text-2xs text-blue-200/60 font-medium tracking-wide">
            Logiciel Médical Hors-Ligne Algérie
          </span>
        </div>

        {/* Bottom system edition marker */}
        <div className="relative z-10 pt-4 border-t border-blue-900/40">
          <p className="text-[11px] text-blue-200/60 font-normal leading-relaxed">
            {t('splash.systemTag', 'Cabinet Médical · Poste de Travail Local')}
          </p>
        </div>
      </section>

      {/* ====================================================================
          RIGHT SIDE — DUAL-STATE PANEL
          State A: Startup Progress & Initialization
          State B, C, E: Integrated Compact License Activation
          ==================================================================== */}
      <main
        aria-label={isLicenseRequired ? "Activation de la licence" : "Startup Status and Progress"}
        className="flex-1 bg-[#0b0e20] p-8 md:p-12 lg:p-16 flex flex-col justify-between relative overflow-hidden"
      >
        {/* Subtle ambient lighting on top corner */}
        <div
          className="absolute -top-24 -right-24 w-80 h-80 bg-blue-600/10 rounded-full blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        {/* Top Zone: Environment & Session Indicator + Language Switcher */}
        <header className="relative z-10 flex items-center justify-between text-xs text-slate-400 font-mono">
          <span className="tracking-wide">
            {dir === 'rtl' ? 'محطة العمل المحلية · قاعدة بيانات مؤمنة' : 'Poste de travail local · Base de données sécurisée'}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setLanguage(language === 'fr' ? 'ar' : 'fr')}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700/60 transition-colors cursor-pointer text-[11px] font-sans"
              title={language === 'fr' ? 'Passer en Arabe' : 'Changer en Français'}
            >
              <Globe className="w-3.5 h-3.5 text-indigo-400" />
              <span>{language === 'fr' ? 'العربية' : 'Français'}</span>
            </button>
            <span className="text-indigo-400/80 font-semibold tracking-wider">v2.5</span>
          </div>
        </header>

        {/* Middle Zone: Startup, activation, or successful activation */}
        {showActivationWelcome ? (
          <div
            role="status"
            aria-live="polite"
            className="relative z-10 my-auto py-8 max-w-lg w-full mx-auto text-center"
          >
            <div className="mx-auto mb-7 flex h-24 w-24 items-center justify-center rounded-3xl border border-emerald-400/30 bg-emerald-400/10 shadow-[0_0_60px_rgba(16,185,129,0.12)]">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-white shadow-xl">
                <Check className="h-9 w-9" strokeWidth={3} />
              </div>
            </div>

            <p className="mb-3 text-xs font-mono font-semibold tracking-[0.28em] text-emerald-300">
              TECHDESK DZ
            </p>

            <h1 className="mb-3 text-3xl md:text-4xl font-bold tracking-tight text-white">
              {t('license.welcomeTitle', 'Bienvenue dans TechDesk DZ')}
            </h1>

            <p className="mx-auto max-w-sm text-sm leading-relaxed text-slate-300">
              {t(
                'license.welcomeDesc',
                'Votre licence est activée. Préparation de votre espace de travail...'
              )}
            </p>

            <div className="mx-auto mt-8 h-1 w-48 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full w-full origin-left rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 animate-welcome-progress" />
            </div>
          </div>
        ) : !isLicenseRequired ? (
          /* ================================================================
             STATE A: NORMAL STARTUP INITIALIZATION
             ================================================================ */
          <>
            <div className="relative z-10 my-auto py-8 max-w-xl">
              <div className="space-y-3">
                <h1 className="text-3xl md:text-4xl lg:text-5xl font-bold tracking-tight text-white">
                  {t('splash.brandTitle', 'TechDesk DZ')}
                </h1>
                <p className="text-base md:text-lg font-medium text-indigo-200/90 leading-snug">
                  {t('splash.subtitle', 'Logiciel de Gestion pour Magasins IT & SAV')}
                </p>
                <p className="text-sm text-slate-400 leading-relaxed pt-1">
                  {t('splash.description', 'Votre espace de gestion démarre...')}
                </p>
              </div>
            </div>

            {/* Bottom Zone: Refined Loading Indicator or Database Error State */}
            <footer className="relative z-10 pt-6">
              {!error ? (
                <div className="space-y-3 max-w-md">
                  {/* Thin progress track with smooth indeterminate indicator */}
                  <div
                    className="w-full h-1.5 bg-slate-800/90 rounded-full overflow-hidden relative border border-slate-700/60 shadow-inner"
                    role="progressbar"
                    aria-label="Progression du démarrage"
                  >
                    <div className="h-full bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500 rounded-full animate-startup-indeterminate shadow-[0_0_8px_rgba(59,130,246,0.5)]" />
                  </div>

                  {/* Real status step reflection */}
                  <div className="flex items-center gap-2.5 text-xs text-slate-300 font-mono tracking-wide">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
                    <span className="truncate">{getStatusMessage()}</span>
                  </div>
                </div>
              ) : (
                /* Error State: Clear, readable diagnostic with retry action */
                <div className="w-full max-w-md p-4 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs shadow-lg backdrop-blur-sm">
                  <div className="flex items-center gap-2 font-semibold text-rose-300 mb-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{t('splash.errorTitle', 'Erreur lors du démarrage')}</span>
                  </div>
                  <p className="text-rose-300/80 font-mono text-[11px] mb-3 leading-relaxed break-words">
                    {error}
                  </p>
                  <div className="flex items-center gap-2.5 pt-1">
                    {onRetry && (
                      <button
                        onClick={onRetry}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t('splash.retryBtn', 'Réessayer')}</span>
                      </button>
                    )}
                    {onContinueAnyway && (
                      <button
                        onClick={onContinueAnyway}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                      >
                        {t('splash.recoveryBtn', 'Ouvrir en mode récupération')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </footer>
          </>
        ) : (
          /* ================================================================
             STATES B, C, E: INTEGRATED COMPACT LICENSE ACTIVATION
             ================================================================ */
          <>
            <div className="relative z-10 my-auto py-4 max-w-md w-full">
              {/* Heading & Description */}
              <div className="space-y-2 mb-6">
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
                  {t('license.title', 'Activation de votre licence')}
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed font-normal">
                  {t('license.subtitle', 'Entrez votre clé de licence pour activer TechDesk DZ sur cet appareil.')}
                </p>
              </div>

              {/* Truthful Diagnostic Alert Banner when error is present */}
              {activeError && (
                <div className="mb-5 p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs shadow-md flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="leading-relaxed break-words flex-1">
                    {activeError}
                  </div>
                </div>
              )}

              {/* Compact Integrated Activation Form */}
              <form onSubmit={handleSubmitActivation} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="splash-license-key-input"
                    className="block text-xs font-medium text-slate-300"
                  >
                    {t('license.inputLabel', 'Clé de licence')}
                  </label>
                  <div className="relative flex items-center">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <input
                      id="splash-license-key-input"
                      type="text"
                      dir="ltr"
                      value={inputKey}
                      onChange={(e) => {
                        setInputKey(e.target.value.toUpperCase());
                        if (localError) setLocalError(null);
                      }}
                      placeholder={t('license.inputPlaceholder', 'TDZ-XXXX-XXXX-XXXX-XXXX-XXXX')}
                      disabled={isSubmitting}
                      className="w-full pl-10 pr-4 py-2.5 bg-[#0f142b] border border-slate-700/80 rounded-xl text-white placeholder-slate-500 text-sm font-mono tracking-wider focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                </div>

                {/* Prominent Cobalt-Blue / Violet Action Button */}
                <button
                  type="submit"
                  disabled={isSubmitting || !inputKey.trim()}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 active:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-sm rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-white shrink-0" />
                      <span>{t('license.verifying', 'Vérification de la licence...')}</span>
                    </>
                  ) : (
                    <span>{t('license.activateBtn', 'Activer TechDesk DZ')}</span>
                  )}
                </button>
              </form>
            </div>

            {/* Bottom Zone: Hardware Device ID & Security Note */}
            <footer className="relative z-10 pt-4 space-y-3 max-w-md">
              {/* Compact Monospace Device ID indicator with one-click copy */}
              {deviceId && (
                <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-slate-900/60 border border-slate-800 text-[11px] font-mono text-slate-400">
                  <span className="truncate">
                    {t('license.deviceIdLabel', 'Identifiant Appareil :')}{' '}
                    <span className="text-indigo-300 font-semibold">{deviceId}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyDeviceId}
                    className="ml-2 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                    title={t('license.copyDeviceId', 'Copier')}
                  >
                    {copiedId ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span className="text-[10px] text-emerald-300">{t('license.copied', 'Copié !')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span className="text-[10px]">{t('license.copyDeviceId', 'Copier')}</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Quiet security & hardware binding guarantee */}
              <div className="text-[11px] text-slate-400/80 flex items-center gap-1.5 justify-center text-center">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span>
                  {t(
                    'license.securityDeviceNote',
                    'Prend en charge les licences d\'essai et permanentes. Lié à cet appareil.'
                  )}
                </span>
              </div>
            </footer>
          </>
        )}
      </main>
    </div>
  );
};
