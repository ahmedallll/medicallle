import React, { useState, useRef } from 'react';
import {
  Settings,
  Save,
  Download,
  Upload,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Database,
  Globe,
  Stethoscope,
  Printer,
  Plus,
  Trash2,
  FileText,
  DollarSign,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ClinicSettings, MedicalAct } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDZD } from '../../utils/formatters';

export const SettingsView: React.FC = () => {
  const { t, language, setLanguage } = useTranslation();
  const { theme, toggleTheme } = useTheme();

  const [settings, setSettings] = useState<ClinicSettings>(() =>
    StorageRepository.getSettings()
  );
  const [medicalActs, setMedicalActs] = useState<MedicalAct[]>(() =>
    StorageRepository.getMedicalActs()
  );

  const [activeTab, setActiveTab] = useState<'clinic' | 'acts' | 'printing' | 'backup' | 'system'>('clinic');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // New act form state
  const [newActName, setNewActName] = useState('');
  const [newActCode, setNewActCode] = useState('');
  const [newActPrice, setNewActPrice] = useState<number>(2000);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSaveSettings = () => {
    try {
      StorageRepository.saveSettings(settings);
      setSaveSuccess(true);
      setErrorMessage(null);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (e: any) {
      setErrorMessage(e?.message || 'Erreur lors de la sauvegarde des paramètres');
    }
  };

  const handleAddAct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActName.trim()) return;

    StorageRepository.saveMedicalAct({
      name: newActName.trim(),
      code: newActCode.trim() || newActName.slice(0, 4).toUpperCase(),
      defaultPrice: newActPrice,
      durationMinutes: 20,
    });

    setNewActName('');
    setNewActCode('');
    setNewActPrice(2000);
    setMedicalActs(StorageRepository.getMedicalActs());
  };

  const handleDeleteAct = (id: string) => {
    if (window.confirm('Supprimer cet acte du barème ?')) {
      StorageRepository.deleteMedicalAct(id);
      setMedicalActs(StorageRepository.getMedicalActs());
    }
  };

  const handleExportBackup = async () => {
    try {
      const res = await StorageRepository.exportBackupJSON();
      if (!res.success || !res.data) {
        alert(res.error || 'Erreur lors de l\'exportation de la sauvegarde.');
        return;
      }

      if (!StorageRepository.isElectron) {
        const blob = new Blob([res.data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mediflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
      alert('Sauvegarde exportée avec succès !');
    } catch (err: any) {
      alert(err?.message || 'Erreur lors de l\'exportation.');
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!window.confirm('Attention : La restauration d\'une sauvegarde va remplacer l\'ensemble des données actuelles du cabinet. Voulez-vous continuer ?')) {
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const res = await StorageRepository.importBackupJSON(content);
        if (!res.success) {
          alert('Erreur lors de l\'importation : ' + (res.error || 'Fichier invalide'));
          return;
        }

        setSettings(StorageRepository.getSettings());
        setMedicalActs(StorageRepository.getMedicalActs());
        alert('Sauvegarde restaurée avec succès !');
        window.location.reload();
      } catch (err: any) {
        alert('Erreur lors de l\'importation de la sauvegarde : ' + err.message);
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleResetDemoData = () => {
    if (
      window.confirm(
        'Attention : Voulez-vous réinitialiser toutes les données aux valeurs de démonstration médicales ?'
      )
    ) {
      StorageRepository.resetToDemoData();
      window.location.reload();
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Settings className="w-6 h-6 text-blue-600" />
            {t('settings.title', 'Paramètres du Cabinet Médical')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('settings.subtitle', 'Configuration du médecin, barème des honoraires, impressions et sauvegarde')}
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveSettings}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors"
        >
          <Save className="w-4 h-4" />
          {t('common.save', 'Enregistrer les modifications')}
        </button>
      </div>

      {saveSuccess && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Paramètres du cabinet enregistrés avec succès.</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('clinic')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'clinic'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Stethoscope className="w-4 h-4" />
          Identité du Cabinet
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('acts')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'acts'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <DollarSign className="w-4 h-4" />
          Actes Médicaux & Tarifs ({medicalActs.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('printing')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'printing'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Printer className="w-4 h-4" />
          En-têtes & Impressions A4/A5
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('backup')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'backup'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Database className="w-4 h-4" />
          Sauvegarde & Données
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('system')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'system'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Globe className="w-4 h-4" />
          Langue & Système
        </button>
      </div>

      {/* Tab 1: Clinic & Doctor Details */}
      {activeTab === 'clinic' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Coordonnées du Médecin et du Cabinet
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nom du Cabinet Médical *
              </label>
              <input
                type="text"
                value={settings.clinicName}
                onChange={(e) => setSettings({ ...settings, clinicName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nom et Prénom du Médecin *
              </label>
              <input
                type="text"
                value={settings.doctorName}
                onChange={(e) => setSettings({ ...settings, doctorName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Spécialité Médicale
              </label>
              <input
                type="text"
                value={settings.specialty}
                onChange={(e) => setSettings({ ...settings, specialty: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                N° d'Ordre des Médecins / Agrément
              </label>
              <input
                type="text"
                value={settings.licenseNumber || ''}
                onChange={(e) => setSettings({ ...settings, licenseNumber: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Numéro de Téléphone Cabinet *
              </label>
              <input
                type="text"
                value={settings.phone}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Email de contact
              </label>
              <input
                type="email"
                value={settings.email || ''}
                onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Adresse complète du cabinet
              </label>
              <input
                type="text"
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Medical Acts & Tariffs */}
      {activeTab === 'acts' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-3">
              Ajouter un nouvel acte au barème
            </h2>
            <form onSubmit={handleAddAct} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <input
                  type="text"
                  required
                  placeholder="Intitulé de l'acte (ex: Électrocardiogramme ECG)"
                  value={newActName}
                  onChange={(e) => setNewActName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <input
                  type="number"
                  required
                  placeholder="Tarif en DZD"
                  value={newActPrice}
                  onChange={(e) => setNewActPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <button
                  type="submit"
                  className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Ajouter au barème
                </button>
              </div>
            </form>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Désignation de l'acte</th>
                  <th className="py-3 px-4 text-right">Tarif conventionnel (DA)</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {medicalActs.map((act) => (
                  <tr key={act.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-bold text-blue-600">{act.code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">{act.name}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-600">
                      {formatDZD(act.defaultPrice)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteAct(act.id)}
                        className="text-slate-400 hover:text-rose-600 p-1 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Printing Preferences */}
      {activeTab === 'printing' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Personnalisation des En-têtes d'Ordonnance et Certificats
          </h2>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Titre d'en-tête (Ligne 1)
              </label>
              <input
                type="text"
                value={settings.printHeaderTitle || settings.clinicName}
                onChange={(e) => setSettings({ ...settings, printHeaderTitle: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Sous-titre d'en-tête (Spécialités, diplômes, consultations sur RDV)
              </label>
              <input
                type="text"
                value={settings.printHeaderSubtitle || ''}
                onChange={(e) => setSettings({ ...settings, printHeaderSubtitle: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Mention de pied de page (ex: Ne pas renouveler sans avis médical)
              </label>
              <input
                type="text"
                value={settings.printFooterNote || ''}
                onChange={(e) => setSettings({ ...settings, printFooterNote: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Backup & Restore */}
      {activeTab === 'backup' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Sauvegarde et Restauration Complète
            </h2>
            <p className="text-xs text-slate-500">
              Exportez régulièrement la base de données médicale sur clé USB ou disque externe sécurisé.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-blue-500/20"
              >
                <Download className="w-4 h-4" />
                Télécharger la sauvegarde JSON
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors border border-slate-200 dark:border-slate-700"
              >
                <Upload className="w-4 h-4" />
                Restaurer depuis un fichier JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={handleImportBackup}
              />
            </div>
          </div>

          <div className="bg-rose-50 dark:bg-rose-950/20 rounded-xl border border-rose-200 dark:border-rose-900/60 p-6 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              Zone de Réinitialisation
            </h2>
            <p className="text-xs text-rose-600 dark:text-rose-400">
              Réinitialise la base de données avec le jeu d'essai médical standard algérien (patients fictifs, ordonnances et catalogue de test).
            </p>
            <button
              type="button"
              onClick={handleResetDemoData}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition-colors"
            >
              Recharger les données de démonstration
            </button>
          </div>
        </div>
      )}

      {/* Tab 5: Language & System */}
      {activeTab === 'system' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Préférences Régionales & Interface
          </h2>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Langue de l'application
              </label>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setLanguage('fr')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold border flex items-center gap-2 ${
                    language === 'fr'
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Français (FR)
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('ar')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold border flex items-center gap-2 ${
                    language === 'ar'
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  العربية (RTL)
                </button>
              </div>
            </div>

            <div className="pt-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Thème Visuel
              </label>
              <button
                type="button"
                onClick={toggleTheme}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Passer en mode {theme === 'dark' ? 'Clair' : 'Sombre'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
