import React, { useState } from 'react';
import {
  Info,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  HardDrive,
  Copy,
  ExternalLink,
  Award,
  RefreshCw,
} from 'lucide-react';
import { BRAND } from '../../config/brand';
import { MediFlowLogo } from '../common/MediFlowLogo';
import { useTranslation } from '../../i18n/LanguageContext';
import { useLicense } from '../../context/LicenseContext';

export const AboutLicenseView: React.FC = () => {
  const { t } = useTranslation();
  const { isValid, licenseData, deviceId, verifyError, checkLicense, isVerifying } = useLicense();
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);

  const handleCopyId = () => {
    if (!deviceId) return;
    navigator.clipboard.writeText(deviceId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRefreshLicense = async () => {
    setChecking(true);
    await checkLicense();
    setChecking(false);
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Brand Hero Card */}
      <div className="bg-gradient-to-br from-blue-900 to-slate-900 text-white rounded-2xl p-8 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center gap-6 relative z-10">
          <MediFlowLogo size={72} />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-black tracking-tight">{BRAND.name}</h1>
              <span className="px-2.5 py-0.5 rounded-full bg-blue-500/30 border border-blue-400 text-blue-200 text-2xs font-mono font-bold">
                v{BRAND.version}
              </span>
            </div>
            <p className="text-base font-semibold text-blue-300 mt-1">
              {t('app.tagline', BRAND.tagline)}
            </p>
            <p className="text-xs text-slate-300 mt-2 max-w-xl leading-relaxed">
              {t('app.subtitle', BRAND.secondaryDescription)} {t('license.designedForDZ', 'Conçu spécialement pour répondre aux exigences des médecins généralistes et spécialistes en Algérie.')}
            </p>
          </div>
        </div>
      </div>

      {/* License Card */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              {t('license.statusHeader', 'Statut de la Licence')}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checking || isVerifying}
              onClick={handleRefreshLicense}
              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-2xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking || isVerifying ? 'animate-spin' : ''}`} />
              <span>{t('license.verifyBtn', 'Vérifier')}</span>
            </button>
            <span className={`px-2.5 py-1 rounded-full font-bold text-2xs flex items-center gap-1 ${
              isValid
                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
            }`}>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase">{t('license.typeLabel', 'Type de licence')}</span>
            <p className="font-bold text-slate-900 dark:text-white mt-0.5 uppercase font-mono">
              {licenseData?.licenseType ? `${t('license.typePrefix', 'Type:')} ${licenseData.licenseType}` : (isValid ? t('license.typeStandardActive', 'Standard Active') : t('license.typeNotActivated', 'Non activée'))}
            </p>
            {licenseData?.expiresAt && (
              <p className="text-3xs text-amber-600 dark:text-amber-400 font-medium mt-1">
                {t('license.expiresOn', 'Expire le :')} {new Date(licenseData.expiresAt).toLocaleDateString('fr-FR')}
              </p>
            )}
            <span className="text-3xs text-emerald-600 font-semibold block mt-1">{t('license.offlineGuaranteed', 'Fonctionnement hors-ligne garanti (grâce 24h)')}</span>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase">{t('license.hardwareIdLabel', 'Identifiant Machine (Hardware ID)')}</span>
            <div className="flex items-center justify-between mt-0.5">
              <span className="font-mono font-bold text-slate-800 dark:text-slate-200 truncate">{deviceId || t('common.loading', 'Chargement...')}</span>
              <button
                type="button"
                onClick={handleCopyId}
                className="text-blue-600 hover:text-blue-700 p-1 text-2xs font-semibold shrink-0 cursor-pointer"
              >
                {copied ? t('license.copied', 'Copié !') : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <span className="text-3xs text-slate-400">{t('license.hardwareIdHelp', "Nécessaire pour l'activation et le support technique")}</span>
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
            <h3 className="font-bold text-slate-900 dark:text-white">{t('license.dbTitle', 'Base de Données Locale')}</h3>
            <p className="text-2xs text-slate-500 mt-1">
              {t('license.dbDesc', 'Stockage SQLite hors-ligne. Vos dossiers patients ne quittent jamais votre ordinateur.')}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <Cpu className="w-5 h-5 text-purple-600 mb-2" />
            <h3 className="font-bold text-slate-900 dark:text-white">{t('license.privacyTitle', 'Confidentialité Médicale')}</h3>
            <p className="text-2xs text-slate-500 mt-1">
              {t('license.privacyDesc', 'Respect total du secret médical et conformité avec les directives déontologiques algériennes.')}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <Award className="w-5 h-5 text-amber-600 mb-2" />
            <h3 className="font-bold text-slate-900 dark:text-white">{t('license.docsTitle', 'Documents Conformes')}</h3>
            <p className="text-2xs text-slate-500 mt-1">
              {t('license.docsDesc', 'Ordonnances A5, certificats A4, nomenclature DZD et gestion rigoureuse des constantes vitales.')}
            </p>
          </div>
        </div>
      </div>

      <div className="text-center text-xs text-slate-400 py-2">
        {BRAND.name} — {BRAND.copyright} • {t('license.allRightsReserved', 'Tous droits réservés.')}
      </div>
    </div>
  );
};
