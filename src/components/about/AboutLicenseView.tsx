import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  HardDrive,
  Copy,
  Award,
  RefreshCw,
  KeyRound,
  Eye,
  EyeOff,
  Check,
  Calendar,
  Clock,
  ArrowRightLeft,
  Info,
  X,
  RotateCcw,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  BRAND,
  getEditionCommercialName,
  isSoloEdition as checkIsSoloEdition,
  normalizeProductEdition,
} from '../../config/brand';
import { MediFlowLogo } from '../common/MediFlowLogo';
import { useTranslation } from '../../i18n/LanguageContext';
import { useLicense } from '../../context/LicenseContext';
import { useAuth } from '../../context/AuthContext';
import { LicenseService } from '../../services/licenseService';
import { AuthService } from '../../services/authService';
import { StorageRepository } from '../../services/storage';
import { LicenseData } from '../../types/electron';

export function maskLicenseKey(key?: string | null): string {
  const clean = String(key || '').trim();
  if (!clean) return '—';

  const parts = clean.split('-').filter(Boolean);
  if (parts.length >= 3) {
    const first = parts[0];
    const last = parts[parts.length - 1];
    const maskedMiddle = parts.slice(1, -1).map(() => '****');
    return [first, ...maskedMiddle, last].join('-');
  }

  if (clean.length > 8) {
    return `${clean.slice(0, 4)}-****-****-${clean.slice(-4)}`;
  }

  return '****-****';
}

export const AboutLicenseView: React.FC = () => {
  const { t, language, dir } = useTranslation();
  const {
    isValid,
    licenseData,
    edition,
    editionName,
    maxDevices,
    deviceId,
    verifyError,
    checkLicense,
    clearLicense,
    clearLocalLicenseState,
    isVerifying,
  } = useLicense();
  const { session, hasPermission, clearLocalAuthState } = useAuth();
  const role = session?.role;
  const isAdmin = role === 'ADMIN';
  const canManageLicense = hasPermission('license.manage');

  const [storedLicense, setStoredLicense] = useState<LicenseData | null>(licenseData || null);
  const [isKeyRevealed, setIsKeyRevealed] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [checking, setChecking] = useState(false);
  const [isChangeModalOpen, setIsChangeModalOpen] = useState(false);
  const [isSwitchingLicense, setIsSwitchingLicense] = useState(false);

  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetConfirmInput, setResetConfirmInput] = useState('');
  const [isResettingDevice, setIsResettingDevice] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const loadStoredLicense = useCallback(async () => {
    try {
      const stored = await LicenseService.getStoredLicense();
      if (stored && stored.licenseKey) {
        setStoredLicense(stored);
      } else if (licenseData && licenseData.licenseKey) {
        setStoredLicense(licenseData);
      } else {
        setStoredLicense(null);
      }
    } catch {
      if (licenseData && licenseData.licenseKey) {
        setStoredLicense(licenseData);
      }
    }
  }, [licenseData]);

  useEffect(() => {
    loadStoredLicense();
  }, [loadStoredLicense, isValid]);

  const effectiveLicense: LicenseData | null =
    storedLicense && storedLicense.licenseKey
      ? { ...licenseData, ...storedLicense, licenseKey: storedLicense.licenseKey }
      : licenseData;

  const fullLicenseKey = effectiveLicense?.licenseKey || '';
  const effectiveDeviceId = deviceId || effectiveLicense?.deviceId || '';
  const effectiveEdition = normalizeProductEdition(effectiveLicense?.edition ?? edition);
  const effectiveEditionName =
    effectiveLicense?.editionName || editionName || getEditionCommercialName(effectiveEdition);
  const effectiveIsSolo = checkIsSoloEdition(effectiveEdition);
  const effectiveMaxDevices =
    typeof effectiveLicense?.maxDevices === 'number' ? effectiveLicense.maxDevices : maxDevices;

  const handleCopyLicenseKey = async () => {
    if (!fullLicenseKey) return;
    try {
      await navigator.clipboard.writeText(fullLicenseKey);
    } catch {
      // Fallback copy if clipboard API is restricted
    }
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };


  const handleRefreshLicense = async () => {
    setChecking(true);
    await checkLicense();
    await loadStoredLicense();
    setChecking(false);
  };

  const handleConfirmChangeLicense = async () => {
    setIsSwitchingLicense(true);
    try {
      await clearLicense();
      setStoredLicense(null);
      setIsKeyRevealed(false);
      setIsChangeModalOpen(false);
    } finally {
      setIsSwitchingLicense(false);
    }
  };

  const handleOpenResetModal = () => {
    if (!canManageLicense) return;
    setResetConfirmInput('');
    setResetError(null);
    setIsResetModalOpen(true);
  };

  const handleConfirmDeviceReset = async () => {
    if (!canManageLicense || resetConfirmInput !== 'RESET' || isResettingDevice) return;
    if (!session?.token) {
      setResetError(
        language === 'ar'
          ? 'الجلسة غير متوفرة. يرجى تسجيل الدخول مجدداً.'
          : 'Session active introuvable. Veuillez vous reconnecter.'
      );
      return;
    }

    setIsResettingDevice(true);
    setResetError(null);

    try {
      const res = await AuthService.resetCurrentDevice(session.token, resetConfirmInput);
      if (!res.success) {
        setResetError(
          res.error ||
            (language === 'ar'
              ? 'فشلت عملية إعادة تعيين الجهاز.'
              : "La réinitialisation de l'appareil a échoué.")
        );
        return;
      }

      setIsResetModalOpen(false);
      setStoredLicense(null);
      setIsKeyRevealed(false);
      StorageRepository.clearClinicLocalState();
      clearLocalAuthState();
      clearLocalLicenseState();

      if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
        window.location.reload();
      }
    } catch (err: any) {
      setResetError(err?.message || String(err));
    } finally {
      setIsResettingDevice(false);
    }
  };

  const formatDateValue = (isoString?: string | null) => {
    if (!isoString) return t('license.notAvailable', 'Non disponible');
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) return String(isoString);
    return parsed.toLocaleDateString(language === 'ar' ? 'ar-DZ' : 'fr-FR', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div dir={dir} className="space-y-6 max-w-4xl">
      {/* Brand Hero Card */}
      <div className="bg-gradient-to-br from-blue-900 to-slate-900 text-white rounded-2xl p-8 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 end-0 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center gap-6 relative z-10">
          <MediFlowLogo size={72} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-black tracking-tight">{BRAND.name}</h1>
              <span
                data-testid="license-edition-hero-badge"
                className={`px-2.5 py-0.5 rounded-full text-2xs font-bold border ${
                  effectiveIsSolo
                    ? 'bg-amber-500/20 border-amber-300 text-amber-100'
                    : 'bg-emerald-500/20 border-emerald-300 text-emerald-100'
                }`}
              >
                {effectiveEditionName}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-blue-500/30 border border-blue-400 text-blue-200 text-2xs font-mono font-bold">
                v{BRAND.version}
              </span>
            </div>
            <p className="text-base font-semibold text-blue-300 mt-1">
              {t('app.tagline', BRAND.tagline)}
            </p>
            <p className="text-xs text-slate-300 mt-2 max-w-xl leading-relaxed">
              {t('app.subtitle', BRAND.secondaryDescription)}{' '}
              {t(
                'license.designedForDZ',
                'Conçu spécialement pour répondre aux exigences des médecins généralistes et spécialistes en Algérie.'
              )}
            </p>
          </div>
        </div>
      </div>

      {/* License Status & Registered License Details Card */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              {t('license.statusHeader', 'Statut de la Licence')}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checking || isVerifying}
              onClick={handleRefreshLicense}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-2xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking || isVerifying ? 'animate-spin' : ''}`} />
              <span>{t('license.verifyBtn', 'Vérifier')}</span>
            </button>

            {canManageLicense && (
              <button
                type="button"
                data-testid="change-license-btn"
                onClick={() => setIsChangeModalOpen(true)}
                className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 rounded-lg text-2xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title={t('license.changeLicenseBtn', 'Changer de licence')}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>{t('license.changeLicenseBtn', 'Changer de licence')}</span>
              </button>
            )}

            <span
              className={`px-2.5 py-1 rounded-full font-bold text-2xs flex items-center gap-1 ${
                isValid
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
              }`}
            >
              {isValid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
              {isValid ? t('license.activated', 'Licence Activée') : t('license.unvalidated', 'Licence Non Validée')}
            </span>
          </div>
        </div>

        {verifyError && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs">
            {verifyError}
          </div>
        )}

        {/* Current Licence Key Section (Masked by default with Show/Hide & Copy) */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="text-slate-600 dark:text-slate-300 text-2xs font-bold uppercase tracking-wider">
                {t('license.currentKeyLabel', 'Clé de licence actuelle')}
              </span>
            </div>

            {fullLicenseKey && canManageLicense && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="toggle-license-key-visibility"
                  onClick={() => setIsKeyRevealed((prev) => !prev)}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-2xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {isKeyRevealed ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                      <span>{t('license.hideKey', 'Masquer')}</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5 text-blue-600" />
                      <span>{t('license.showKey', 'Afficher')}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="copy-license-key-btn"
                  onClick={handleCopyLicenseKey}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-2xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedKey ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{t('license.copied', 'Copié !')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t('license.copyKey', 'Copier')}</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          <div
            dir="ltr"
            data-testid="displayed-license-key"
            className="font-mono font-bold text-sm sm:text-base tracking-widest text-slate-900 dark:text-white bg-white dark:bg-slate-900 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 select-all break-all"
          >
            {fullLicenseKey
              ? canManageLicense && isKeyRevealed
                ? fullLicenseKey
                : maskLicenseKey(fullLicenseKey)
              : t('license.notAvailable', 'Non disponible')}
          </div>
        </div>

        {/* Metadata Grid: Commercial Edition, Licence Type, Licence Status, Max Devices, Dates, Device ID */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          {/* Commercial Edition */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase block">
              {t('edition.commercialEditionLabel', 'Édition commerciale')}
            </span>
            <p
              data-testid="license-commercial-edition"
              className="font-bold text-slate-900 dark:text-white mt-1"
            >
              {effectiveEditionName}
            </p>
            <span className="text-3xs text-slate-500 dark:text-slate-400 block mt-1">
              {effectiveIsSolo
                ? t('edition.soloSummaryShort', 'Mono-utilisateur (propriétaire unique)')
                : t('edition.clinicSummaryShort', 'Multi-utilisateurs (rôles & équipe)')}
            </span>
          </div>

          {/* Licence Type */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase block">
              {t('license.typeLabel', 'Type de licence')}
            </span>
            <p className="font-bold text-slate-900 dark:text-white mt-1 uppercase font-mono">
              {effectiveLicense?.licenseType
                ? effectiveLicense.licenseType
                : isValid
                ? t('license.typeStandardActive', 'Standard Active')
                : t('license.typeNotActivated', 'Non activée')}
            </p>
            <span className="text-3xs text-emerald-600 font-semibold block mt-1">
              {t('license.offlineGuaranteed', 'Fonctionnement hors-ligne garanti (grâce 24h)')}
            </span>
          </div>

          {/* Licence Status */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase block">
              {t('license.statusLabel', 'Statut de la licence')}
            </span>
            <p className="font-bold text-slate-900 dark:text-white mt-1 uppercase font-mono">
              {effectiveLicense?.status || (isValid ? 'active' : 'inactive')}
            </p>
            <span className="text-3xs text-slate-500 dark:text-slate-400 block mt-1 font-mono">
              {t('edition.maxDevicesLabel', 'Appareils max')}:{' '}
              {typeof effectiveMaxDevices === 'number' && effectiveMaxDevices > 0
                ? effectiveMaxDevices
                : t('license.notAvailable', 'Non disponible')}
            </span>
          </div>

          {/* Activation Date */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-blue-500" />
              {t('license.activatedAtLabel', "Date d'activation")}
            </span>
            <p className="font-bold text-slate-900 dark:text-white mt-1 font-mono">
              {formatDateValue(effectiveLicense?.activatedAt)}
            </p>
          </div>

          {/* Expiration Date */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-amber-500" />
              {t('license.expiresAtLabel', "Date d'expiration")}
            </span>
            <p className="font-bold text-slate-900 dark:text-white mt-1 font-mono">
              {effectiveLicense?.expiresAt
                ? formatDateValue(effectiveLicense.expiresAt)
                : effectiveLicense?.licenseType === 'lifetime'
                ? t('license.noExpirationLifetime', 'Aucune (Licence à vie)')
                : t('license.notAvailable', 'Non disponible')}
            </p>
          </div>


        </div>

        {/* Explanatory Notice on Local Licence Switching vs Server Release */}
        <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 text-2xs text-slate-600 dark:text-slate-300 space-y-1.5">
          <div className="flex items-start gap-2">
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-medium leading-relaxed">
                {t(
                  'license.serverReleaseNotice',
                  "Remarque importante : La suppression locale de la licence ne libère pas automatiquement son activation sur le serveur commercial de licences (aucune API de désactivation distante n'est exposée par le serveur commercial)."
                )}
              </p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                {t(
                  'license.isolatedProfileNotice',
                  "Pour tester une clinique entièrement distincte sans toucher à la base de données actuelle, lancez MediFlow DZ avec un répertoire de données isolé (variable d'environnement USER_DATA_DIR ou MEDIFLOW_TEST_DB_PATH)."
                )}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Technical Architecture & Medical Security */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
          {t('license.archTitle', 'Architecture & Sécurité des Données Cliniques')}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <HardDrive className="w-5 h-5 text-blue-600 mb-2" />
            <h3 className="font-bold text-slate-900 dark:text-white">
              {t('license.dbTitle', 'Base de Données Locale')}
            </h3>
            <p className="text-2xs text-slate-500 mt-1">
              {t(
                'license.dbDesc',
                'Stockage SQLite hors-ligne. Vos dossiers patients ne quittent jamais votre ordinateur.'
              )}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <Cpu className="w-5 h-5 text-purple-600 mb-2" />
            <h3 className="font-bold text-slate-900 dark:text-white">
              {t('license.privacyTitle', 'Confidentialité Médicale')}
            </h3>
            <p className="text-2xs text-slate-500 mt-1">
              {t(
                'license.privacyDesc',
                'Respect total du secret médical et conformité avec les directives déontologiques algériennes.'
              )}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <Award className="w-5 h-5 text-amber-600 mb-2" />
            <h3 className="font-bold text-slate-900 dark:text-white">
              {t('license.docsTitle', 'Documents Conformes')}
            </h3>
            <p className="text-2xs text-slate-500 mt-1">
              {t(
                'license.docsDesc',
                'Ordonnances A5, certificats A4, nomenclature DZD et gestion rigoureuse des constantes vitales.'
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="text-center text-xs text-slate-400 py-2">
        {BRAND.name} — {BRAND.copyright} • {t('license.allRightsReserved', 'Tous droits réservés.')}
      </div>

      {/* Change Licence Confirmation Dialog */}
      {canManageLicense && isChangeModalOpen && (
        <div
          dir={dir}
          role="dialog"
          aria-modal="true"
          data-testid="change-license-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <ArrowRightLeft className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {t('license.changeLicenseConfirmTitle', 'Changer de licence sur cet ordinateur')}
                  </h3>
                  <p className="text-2xs text-slate-500">
                    {t('license.changeLicenseBtn', 'Changer de licence')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsChangeModalOpen(false)}
                aria-label={t('common.close')}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <p className="font-medium">
                {t(
                  'license.changeLicenseConfirmBody',
                  "Cette opération supprime la clé de licence actuellement enregistrée sur cet ordinateur afin de permettre la saisie d'une autre licence. Elle n'annule ni ne révoque la licence d'origine sur le serveur commercial de licences, et elle ne supprime ni les informations de la clinique ni les dossiers des patients."
                )}
              </p>

              <p className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-2xs text-slate-600 dark:text-slate-300">
                {t('license.changeLicenseConfirmBodyEn')}
              </p>

              <p className="text-2xs text-amber-700 dark:text-amber-400 font-medium">
                {t(
                  'license.serverReleaseNotice',
                  "Remarque importante : La suppression locale de la licence ne libère pas automatiquement son activation sur le serveur commercial de licences."
                )}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                data-testid="cancel-change-license-btn"
                disabled={isSwitchingLicense}
                onClick={() => setIsChangeModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                {t('license.cancelBtn', 'Annuler')}
              </button>
              <button
                type="button"
                data-testid="confirm-change-license-btn"
                disabled={isSwitchingLicense}
                onClick={handleConfirmChangeLicense}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {t('license.confirmChangeBtn', 'Confirmer le changement')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN-only Dangerous Zone Card */}
      {isAdmin && (
        canManageLicense ? (
          <div
            data-testid="danger-zone-card"
            className="bg-rose-50/60 dark:bg-rose-950/20 rounded-xl border border-rose-200 dark:border-rose-900/70 p-6 shadow-xs space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-rose-200/80 dark:border-rose-900/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-black text-rose-900 dark:text-rose-200 uppercase tracking-wider">
                    {t('license.dangerZoneTitle', 'Zone dangereuse')}
                  </h2>
                  <p className="text-2xs text-rose-700/90 dark:text-rose-300/80">
                    {t(
                      'license.dangerZoneSubtitle',
                      'Réinitialiser cet ordinateur comme une nouvelle installation MediFlow DZ sans affecter la clinique dans le cloud.'
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/80 dark:bg-slate-900/70 p-4 rounded-xl border border-rose-200/70 dark:border-rose-900/50">
              <div className="space-y-1 max-w-xl">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  {t('license.dangerZoneActionTitle', 'Réinitialiser cet appareil')}
                </h3>
                <p className="text-2xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t(
                    'license.dangerZoneActionDesc',
                    'Supprime uniquement la copie locale (base SQLite, cache, logos, session et clé locale) et vous renvoie vers l’écran d’activation de licence. Aucune donnée partagée sur le serveur central ni la licence commerciale ne seront supprimées.'
                  )}
                </p>
              </div>

              <button
                type="button"
                data-testid="device-reset-open-btn"
                onClick={handleOpenResetModal}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs transition-colors shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t('license.dangerZoneBtn', 'Réinitialiser cet appareil')}</span>
              </button>
            </div>
          </div>
        ) : null
      )}

      {/* Dangerous Device Reset Confirmation Modal (ADMIN only) */}
      {isAdmin && canManageLicense && isResetModalOpen && (
        <div
          dir={dir}
          role="dialog"
          aria-modal="true"
          data-testid="device-reset-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {t('license.resetModalTitle', 'Réinitialiser cet appareil ?')}
                  </h3>
                  <p className="text-2xs text-rose-600 dark:text-rose-400 font-semibold">
                    {t('license.resetModalSubtitle', 'Action locale irréversible sur cet ordinateur uniquement')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isResettingDevice}
                onClick={() => setIsResetModalOpen(false)}
                aria-label={t('common.close', 'Fermer')}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {effectiveDeviceId && (
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-2xs">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t('license.resetDeviceIdLabel', 'Identifiant machine conservé (Device ID)')}
                </span>
                <span dir="ltr" className="font-mono font-bold text-slate-800 dark:text-slate-200 truncate">
                  {effectiveDeviceId}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-2xs">
              <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 space-y-2">
                <p className="font-bold text-rose-800 dark:text-rose-300">
                  {t('license.resetRemovedTitle', 'Supprimé sur cet ordinateur uniquement :')}
                </p>
                <ul className="list-disc ps-4 space-y-1 text-rose-900/85 dark:text-rose-200/85">
                  <li>{t('license.resetRemovedItem1', 'Session utilisateur active et état de configuration local')}</li>
                  <li>{t('license.resetRemovedItem2', 'Base de données SQLite locale et caches d’images/logos')}</li>
                  <li>{t('license.resetRemovedItem3', 'Enregistrement local de la clé de licence sur ce poste')}</li>
                </ul>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 space-y-2">
                <p className="font-bold text-emerald-800 dark:text-emerald-300">
                  {t('license.resetPreservedTitle', 'Strictement conservé :')}
                </p>
                <ul className="list-disc ps-4 space-y-1 text-emerald-900/85 dark:text-emerald-200/85">
                  <li>{t('license.resetPreservedItem1', 'Clinique, patients, dossiers médicaux et comptes employés sur le serveur central')}</li>
                  <li>{t('license.resetPreservedItem2', 'Licence commerciale et identifiant permanent du poste (Device ID)')}</li>
                </ul>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-2xs text-amber-900 dark:text-amber-200 leading-relaxed flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p>
                {t(
                  'license.resetSyncWarning',
                  'Les modifications locales en attente seront d’abord synchronisées vers le serveur central. En cas d’échec de synchronisation, la réinitialisation sera annulée sans perte de données. Pour simplement changer d’utilisateur, utilisez la déconnexion normale.'
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="device-reset-confirm-input"
                className="block text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                {t('license.resetTypeConfirmLabel', 'Tapez RESET en majuscules pour confirmer :')}
              </label>
              <input
                id="device-reset-confirm-input"
                type="text"
                dir="ltr"
                data-testid="device-reset-confirm-input"
                value={resetConfirmInput}
                disabled={isResettingDevice}
                onChange={(e) => setResetConfirmInput(e.target.value)}
                placeholder="RESET"
                autoComplete="off"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500"
              />
            </div>

            {resetError && (
              <div
                data-testid="device-reset-error"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium"
              >
                {resetError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                data-testid="device-reset-cancel-btn"
                disabled={isResettingDevice}
                onClick={() => setIsResetModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {t('license.cancelBtn', 'Annuler')}
              </button>
              <button
                type="button"
                data-testid="device-reset-confirm-btn"
                disabled={isResettingDevice || resetConfirmInput !== 'RESET'}
                onClick={handleConfirmDeviceReset}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {isResettingDevice ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('license.resetRunningBtn', 'Synchronisation et réinitialisation...')}</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>{t('license.resetConfirmBtn', 'Confirmer la réinitialisation locale')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

