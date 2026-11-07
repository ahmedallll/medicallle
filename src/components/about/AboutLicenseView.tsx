import React, { useState } from 'react';
import {
  Info,
  ShieldCheck,
  CheckCircle2,
  Cpu,
  HardDrive,
  Copy,
  ExternalLink,
  Award,
} from 'lucide-react';
import { BRAND } from '../../config/brand';
import { MediFlowLogo } from '../common/MediFlowLogo';
import { useTranslation } from '../../i18n/LanguageContext';

export const AboutLicenseView: React.FC = () => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const hardwareId = 'MEDIFLOW-DZ-HW-9842-7105';

  const handleCopyId = () => {
    navigator.clipboard.writeText(hardwareId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
              {BRAND.tagline}
            </p>
            <p className="text-xs text-slate-300 mt-2 max-w-xl leading-relaxed">
              {BRAND.secondaryDescription} Conçu spécialement pour répondre aux exigences des médecins généralistes et spécialistes en Algérie.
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
              Statut de la Licence
            </h2>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold text-2xs flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Licence Activée (Poste Principal)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase">Type de licence</span>
            <p className="font-bold text-slate-900 dark:text-white mt-0.5">Cabinet Médical Illimité (Perpétuelle)</p>
            <span className="text-3xs text-emerald-600 font-semibold">Fonctionnement 100% hors-ligne garanti</span>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 text-2xs font-semibold uppercase">Identifiant Machine (Hardware ID)</span>
            <div className="flex items-center justify-between mt-0.5">
              <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{hardwareId}</span>
              <button
                type="button"
                onClick={handleCopyId}
                className="text-blue-600 hover:text-blue-700 p-1 text-2xs font-semibold"
              >
                {copied ? 'Copié !' : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <span className="text-3xs text-slate-400">Nécessaire pour le support technique</span>
          </div>
        </div>
      </div>

      {/* Technical Architecture & Medical Security */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
          Architecture & Sécurité des Données Cliniques
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <HardDrive className="w-5 h-5 text-blue-600 mb-2" />
            <h3 className="font-bold text-slate-900 dark:text-white">Base de Données Locale</h3>
            <p className="text-2xs text-slate-500 mt-1">
              Stockage SQLite hors-ligne. Vos dossiers patients ne quittent jamais votre ordinateur.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <Cpu className="w-5 h-5 text-purple-600 mb-2" />
            <h3 className="font-bold text-slate-900 dark:text-white">Confidentialité Médicale</h3>
            <p className="text-2xs text-slate-500 mt-1">
              Respect total du secret médical et conformité avec les directives déontologiques algériennes.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <Award className="w-5 h-5 text-amber-600 mb-2" />
            <h3 className="font-bold text-slate-900 dark:text-white">Documents Conformes</h3>
            <p className="text-2xs text-slate-500 mt-1">
              Ordonnances A5, certificats A4, nomenclature DZD et gestion rigoureuse des constantes vitales.
            </p>
          </div>
        </div>
      </div>

      <div className="text-center text-xs text-slate-400 py-2">
        {BRAND.name} — {BRAND.copyright} • Tous droits réservés.
      </div>
    </div>
  );
};
