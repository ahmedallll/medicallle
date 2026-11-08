import React, { useState, useRef, useEffect } from 'react';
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
  Pill,
  BookOpen,
  ExternalLink,
  FileSpreadsheet,
  Building2,
  Info,
  Archive,
  Image as ImageIcon,
  Keyboard,
  Library,
  ShieldAlert,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { MedicineCatalogueService, CatalogueStats } from '../../services/medicineCatalogueService';
import { CabinetLogoService } from '../../services/cabinetLogoService';
import { ClinicSettings, MedicalAct } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { FranceFlag, AlgeriaFlag } from '../common/FlagIcons';
import { useTheme } from '../../context/ThemeContext';
import { formatDZD } from '../../utils/formatters';
import { ShortcutsSettingsCard } from './ShortcutsSettingsCard';
import { MedicalLibraryCard } from './MedicalLibraryCard';
import { SecuritySettingsCard } from './SecuritySettingsCard';

export const SettingsView: React.FC = () => {
  const { t, language, setLanguage } = useTranslation();
  const { theme, toggleTheme } = useTheme();

  const [settings, setSettings] = useState<ClinicSettings>(() =>
    StorageRepository.getSettings()
  );
  const [medicalActs, setMedicalActs] = useState<MedicalAct[]>(() =>
    StorageRepository.getMedicalActs()
  );

  const [activeTab, setActiveTab] = useState<'clinic' | 'acts' | 'library' | 'catalogue' | 'printing' | 'shortcuts' | 'backup' | 'system' | 'security'>('clinic');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Catalogue stats & import state
  const [catalogueStats, setCatalogueStats] = useState<CatalogueStats | null>(null);
  const [isReimporting, setIsReimporting] = useState(false);
  const [importPreviewData, setImportPreviewData] = useState<{ items: any[]; edition: string } | null>(null);
  const catalogueFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    MedicineCatalogueService.getStats().then(setCatalogueStats);
  }, []);

  // New act form state
  const [newActName, setNewActName] = useState('');
  const [newActCode, setNewActCode] = useState('');
  const [newActPrice, setNewActPrice] = useState<number | ''>('');
  const [actToArchive, setActToArchive] = useState<MedicalAct | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoSuccessMessage, setLogoSuccessMessage] = useState<string | null>(null);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    setLogoSuccessMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;

    setLogoUploading(true);
    try {
      const validation = await CabinetLogoService.validateLogoFile(file);
      if (!validation.valid || !validation.dataUrl) {
        setErrorMessage(validation.error || "Fichier image non valide.");
        if (logoInputRef.current) logoInputRef.current.value = '';
        return;
      }

      const saveRes = await CabinetLogoService.saveCabinetLogo(validation.dataUrl, file.name);
      if (saveRes.success && saveRes.logoUrl) {
        setSettings((prev) => ({ ...prev, logo: saveRes.logoUrl }));
        setLogoSuccessMessage(t('logo.uploadSuccess', 'Logo enregistré avec succès.'));
        setTimeout(() => setLogoSuccessMessage(null), 3000);
      } else {
        setErrorMessage(saveRes.error || "Échec de l'enregistrement du logo.");
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Erreur inattendue lors de l'enregistrement du logo.");
    } finally {
      setLogoUploading(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleRemoveLogo = async () => {
    if (!window.confirm(t('logo.confirmRemove', 'Voulez-vous vraiment supprimer le logo du cabinet ? Le logo par défaut sera restauré.'))) {
      return;
    }

    setLogoUploading(true);
    try {
      const res = await CabinetLogoService.removeCabinetLogo();
      if (res.success) {
        setSettings((prev) => ({ ...prev, logo: undefined }));
        setLogoSuccessMessage(t('logo.removeSuccess', 'Logo supprimé avec succès.'));
        setTimeout(() => setLogoSuccessMessage(null), 3000);
      } else {
        setErrorMessage(res.error || 'Erreur lors de la suppression du logo.');
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Erreur inattendue.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSaveSettings = async () => {
    try {
      const res = await StorageRepository.saveSettings(settings);
      if (res.success) {
        setSaveSuccess(true);
        setErrorMessage(null);
        setTimeout(() => setSaveSuccess(false), 3000);
      } else {
        setErrorMessage(res.error || 'Erreur lors de la sauvegarde des paramètres');
      }
    } catch (e: any) {
      setErrorMessage(e?.message || 'Erreur lors de la sauvegarde des paramètres');
    }
  };

  const handleAddAct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActName.trim()) return;
    if (newActPrice === '' || Number(newActPrice) <= 0) {
      alert(t('settings.alertValidTariff'));
      return;
    }

    StorageRepository.saveMedicalAct({
      name: newActName.trim(),
      code: newActCode.trim() || newActName.slice(0, 4).toUpperCase(),
      defaultPrice: Number(newActPrice),
      durationMinutes: 20,
    });

    setNewActName('');
    setNewActCode('');
    setNewActPrice('');
    setMedicalActs(StorageRepository.getMedicalActs());
  };

  const handleDeleteAct = (id: string) => {
    if (window.confirm(t('settings.confirmDeleteAct'))) {
      StorageRepository.deleteMedicalAct(id);
      setMedicalActs(StorageRepository.getMedicalActs());
    }
  };

  const handleExportBackup = async () => {
    try {
      const res = await StorageRepository.exportBackupJSON();
      if (!res.success || !res.data) {
        alert(res.error || (language === 'ar' ? 'خطأ أثناء تصدير النسخة الاحتياطية.' : 'Erreur lors de l\'exportation de la sauvegarde.'));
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
      alert(t('settings.backupExportSuccess'));
    } catch (err: any) {
      alert(err?.message || (language === 'ar' ? 'خطأ أثناء التصدير.' : 'Erreur lors de l\'exportation.'));
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!window.confirm(t('settings.backupRestoreWarning'))) {
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const res = await StorageRepository.importBackupJSON(content);
        if (!res.success) {
          alert((language === 'ar' ? 'خطأ أثناء الاستيراد : ' : 'Erreur lors de l\'importation : ') + (res.error || (language === 'ar' ? 'ملف غير صالح' : 'Fichier invalide')));
          return;
        }

        setSettings(StorageRepository.getSettings());
        setMedicalActs(StorageRepository.getMedicalActs());
        alert(t('settings.backupRestoreSuccess'));
        window.location.reload();
      } catch (err: any) {
        alert((language === 'ar' ? 'خطأ أثناء استعادة النسخة الاحتياطية : ' : 'Erreur lors de l\'importation de la sauvegarde : ') + err.message);
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleResetDemoData = () => {
    if (
      window.confirm(t('settings.confirmResetDemo'))
    ) {
      StorageRepository.resetToDemoData();
      window.location.reload();
    }
  };

  const handleReimportDefaultCatalogue = async () => {
    setIsReimporting(true);
    try {
      const stats = await MedicineCatalogueService.reimportDefaultCatalogue();
      setCatalogueStats(stats);
      setSaveSuccess(true);
      setErrorMessage(null);
    } catch (err: any) {
      setErrorMessage(err?.message || (language === 'ar' ? 'خطأ أثناء إعادة استيراد دليل الأدوية.' : 'Erreur lors de la réimportation de la nomenclature.'));
    } finally {
      setIsReimporting(false);
    }
  };

  const handleCatalogueFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        let items: any[] = [];
        let edition = language === 'ar' ? `دليل مستورد (${file.name})` : `Nomenclature Importée (${file.name})`;

        if (file.name.endsWith('.json')) {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed)) {
            items = parsed;
          } else if (parsed && Array.isArray(parsed.medications || parsed.items)) {
            items = parsed.medications || parsed.items;
            if (parsed.edition || parsed.version) edition = parsed.edition || parsed.version;
          }
        } else if (file.name.endsWith('.csv') || file.name.endsWith('.txt')) {
          const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
          if (lines.length > 1) {
            const delimiter = lines[0].includes(';') ? ';' : ',';
            const headers = lines[0].split(delimiter).map((h) => h.trim().replace(/^["']|["']$/g, '').toLowerCase());

            for (let i = 1; i < lines.length; i++) {
              const cols = lines[i].split(delimiter).map((c) => c.trim().replace(/^["']|["']$/g, ''));
              if (cols.length < 2) continue;
              const item: any = {};
              headers.forEach((h, idx) => {
                if (h.includes('commercial') || h.includes('brand') || h.includes('nom')) item.commercialName = cols[idx];
                else if (h.includes('dci') || h.includes('substance') || h.includes('generic')) item.dci = cols[idx];
                else if (h.includes('dosage') || h.includes('strength')) item.dosage = cols[idx];
                else if (h.includes('form') || h.includes('galenique')) item.form = cols[idx];
                else if (h.includes('cond') || h.includes('pack')) item.packaging = cols[idx];
                else if (h.includes('lab') || h.includes('marque')) item.laboratory = cols[idx];
              });
              if (!item.commercialName && cols[0]) item.commercialName = cols[0];
              if (!item.dci && cols[1]) item.dci = cols[1];
              if (item.commercialName) items.push(item);
            }
          }
        }

        if (items.length === 0) {
          alert(t('settings.nomenclatureEmpty'));
          return;
        }

        setImportPreviewData({ items, edition });
      } catch (err: any) {
        alert(t('settings.nomenclatureFileError') + ' ' + (err?.message || (language === 'ar' ? 'تنسيق غير صالح' : 'Format invalide')));
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmCustomImport = async () => {
    if (!importPreviewData) return;
    setIsReimporting(true);
    try {
      const stats = await MedicineCatalogueService.importCustomCatalogue(
        importPreviewData.items,
        importPreviewData.edition
      );
      setCatalogueStats(stats);
      setImportPreviewData(null);
      setSaveSuccess(true);
      alert(`${t('settings.nomenclatureSuccessMsg')} (${stats.totalMedicines} ${language === 'ar' ? 'دواء مستورد' : 'medicaments importés'}) !`);
    } catch (err: any) {
      alert((language === 'ar' ? 'خطأ أثناء الاستيراد : ' : 'Erreur lors de l\'importation : ') + (err?.message || (language === 'ar' ? 'فشل' : 'Échec')));
    } finally {
      setIsReimporting(false);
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
          {t('settings.tabClinic', 'Identité du Cabinet')}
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
          {t('settings.tabActs', 'Actes Médicaux & Tarifs')} ({medicalActs.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('library')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'library'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Library className="w-4 h-4" />
          {t('settings.tabLibrary', 'Bibliothèque Médicale')}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('catalogue')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'catalogue'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          {t('settings.tabCatalogue', 'Catalogue des Médicaments')}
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
          {t('settings.tabPrinting', 'En-têtes & Impressions A4/A5')}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('shortcuts')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'shortcuts'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Keyboard className="w-4 h-4" />
          {t('settings.tabShortcuts', 'Raccourcis Clavier')}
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
          {t('settings.tabBackup', 'Sauvegarde & Données')}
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
          {t('settings.tabSystem', 'Langue & Système')}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('security')}
          className={`py-2.5 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'security'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          {t('settings.tabSecurity', 'Sécurité & Récupération')}
        </button>
      </div>

      {/* Tab 1: Clinic & Doctor Details */}
      {activeTab === 'clinic' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            {t('settings.clinicDoctorHeader', 'COORDONNÉES DU MÉDECIN ET DU CABINET')}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.clinicNameLabel', '* Nom du Cabinet Médical')}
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
                {t('settings.doctorNameLabel', '* Nom et Prénom du Médecin')}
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
                {t('settings.specialtyLabel', 'Spécialité Médicale')}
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
                {t('settings.orderNumberLabel', "N° d'Ordre des Médecins / Agrément")}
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
                {t('settings.phoneLabel', '* Numéro de Téléphone Cabinet')}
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
                {t('settings.emailLabel', 'Email de contact')}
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
                {t('settings.addressLabel', 'Adresse complète du cabinet')}
              </label>
              <input
                type="text"
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* Section: Identité visuelle du cabinet (Logo Management) */}
          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-1">
              <ImageIcon className="w-4 h-4 text-blue-600" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                {t('logo.visualIdentity', 'Identité visuelle du cabinet')}
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              {t('logo.visualIdentityDesc', "Gérez le logo officiel du cabinet affiché dans l'application et sur l'ensemble des documents imprimés.")}
            </p>

            {/* Hidden file input */}
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png, image/jpeg, image/jpg, image/webp, image/svg+xml"
              onChange={handleLogoUpload}
              className="hidden"
            />

            {logoSuccessMessage && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{logoSuccessMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* Logo Management Box */}
              <div className="p-5 bg-slate-50/80 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-5">
                  <div className="w-28 h-28 shrink-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs flex items-center justify-center p-2 overflow-hidden">
                    {settings.logo ? (
                      <img
                        src={settings.logo}
                        alt="Logo Cabinet"
                        className="max-h-full max-w-full object-contain"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-400 dark:text-slate-500">
                        <Building2 className="w-8 h-8 mb-1" />
                        <span className="text-[10px] font-medium text-center">{t('settings.noLogo', 'Aucun logo')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-2 text-center sm:text-start">
                    <div className="flex flex-wrap items-center gap-2 justify-center sm:justify-start">
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        disabled={logoUploading}
                        className="px-3.5 py-2 text-xs font-bold rounded-xl text-white btn-brand-primary shadow-xs flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{settings.logo ? t('logo.change', 'Changer le logo') : t('logo.choose', 'Choisir un logo')}</span>
                      </button>

                      {settings.logo && (
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          disabled={logoUploading}
                          className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-rose-200 dark:border-rose-900 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('logo.remove', 'Supprimer le logo')}</span>
                        </button>
                      )}
                    </div>

                    <p className="text-2xs text-slate-500 dark:text-slate-400">
                      {t('logo.supportedFormats', 'Formats acceptés : PNG, JPG, JPEG, WEBP, SVG (Max. 5 Mo).')}
                    </p>
                    <p className="text-3xs text-slate-400 dark:text-slate-500">
                      {t('logo.aspectRatioNote', 'Les logos carrés, horizontaux ou verticaux sont acceptés avec conservation parfaite des proportions.')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Live Print Preview of Cabinet Header */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  <span>{t('logo.previewPrint', 'Aperçu sur document imprimé')}</span>
                </div>

                <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 shadow-2xs font-sans text-xs space-y-3">
                  <div className="border-b-2 border-blue-600 pb-3 flex items-center justify-between gap-3">
                    <div className="shrink-0">
                      {settings.logo ? (
                        <img
                          src={settings.logo}
                          alt="Logo Preview"
                          className="max-h-12 max-w-[90px] object-contain rounded-xs"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center">
                          <Building2 className="w-5 h-5" />
                        </div>
                      )}
                    </div>
                    <div className="text-end flex-1">
                      <div className="font-bold uppercase tracking-wider text-slate-900 dark:text-white text-xs">
                        {settings.clinicName || 'Cabinet Médical Al-Shifa'}
                      </div>
                      <div className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                        Dr. {settings.doctorName.replace(/^Dr\.?\s*/i, '') || 'Praticien'}
                      </div>
                      <div className="text-2xs text-slate-500">
                        {settings.specialty || 'Médecine Générale'}
                      </div>
                      <div className="text-3xs text-slate-400 mt-0.5">
                        {[settings.address, settings.phone && `Tél: ${settings.phone}`].filter(Boolean).join(' • ')}
                      </div>
                    </div>
                  </div>

                  <div className="text-center py-1 text-2xs uppercase tracking-widest font-bold text-slate-700 dark:text-slate-300 border-b border-dashed border-slate-200 dark:border-slate-800">
                    {t('settings.rxHeaderTitle', 'Ordonnance Médicale')}
                  </div>
                  <div className="h-4 bg-slate-50 dark:bg-slate-800 rounded w-full opacity-60"></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Medical Acts & Tariffs */}
      {activeTab === 'acts' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-3">
              {t('settings.addNewActTitle', 'Ajouter un nouvel acte au barème')}
            </h2>
            <form onSubmit={handleAddAct} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <input
                  type="text"
                  required
                  placeholder={t('settings.actNamePlaceholder', "Intitulé de l'acte (ex: Électrocardiogramme ECG)")}
                  value={newActName}
                  onChange={(e) => setNewActName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <input
                  type="number"
                  required
                  placeholder={t('settings.actPricePlaceholder', 'Tarif en DZD')}
                  value={newActPrice}
                  onChange={(e) => setNewActPrice(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <button
                  type="submit"
                  className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  {t('settings.addActBtn', 'Ajouter au barème')}
                </button>
              </div>
            </form>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">{t('settings.colActCode', 'Code')}</th>
                  <th className="py-3 px-4">{t('settings.colActName', "Désignation de l'acte")}</th>
                  <th className="py-3 px-4 text-right">{t('settings.colActPrice', 'Tarif conventionnel (DA)')}</th>
                  <th className="py-3 px-4 text-right">{t('common.actions', 'Actions')}</th>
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
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title={t('settings.archiveActTip', 'Archiver cet acte')}
                          onClick={() => setActToArchive(act)}
                          className="text-slate-400 hover:text-amber-600 p-1 rounded transition-colors"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAct(act.id)}
                          className="text-slate-400 hover:text-rose-600 p-1 rounded transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {actToArchive && (
            <ArchiveConfirmModal
              isOpen={Boolean(actToArchive)}
              onClose={() => setActToArchive(null)}
              module="medical_acts"
              itemName={actToArchive.name}
              itemReference={actToArchive.code}
              onConfirm={async (reason) => {
                const res = await ArchiveService.archiveRecord('medical_acts', actToArchive.id, reason);
                if (res.success) {
                  setMedicalActs(StorageRepository.getMedicalActs());
                }
              }}
            />
          )}
        </div>
      )}

      {/* Tab: Medical Library */}
      {activeTab === 'library' && <MedicalLibraryCard />}

      {/* Tab: Medicine Catalogue */}
      {activeTab === 'catalogue' && (
        <div className="space-y-6">
          {/* Header & Status Card */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Pill className="w-5 h-5 text-emerald-600" />
                  Nomenclature Nationale des Produits Pharmaceutiques
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Édition active : <strong className="text-emerald-700 dark:text-emerald-400 font-semibold">{catalogueStats?.edition || 'Juin 2026'}</strong> · Base officielle du Ministère de l'Industrie Pharmaceutique
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isReimporting}
                  onClick={handleReimportDefaultCatalogue}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isReimporting ? 'animate-spin' : ''}`} />
                  Réimporter Nomenclature Juin 2026
                </button>

                <button
                  type="button"
                  disabled={isReimporting}
                  onClick={() => catalogueFileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-xs disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Importer une autre édition (CSV / JSON)
                </button>
                <input
                  ref={catalogueFileInputRef}
                  type="file"
                  accept=".csv,.json,.txt"
                  className="hidden"
                  onChange={handleCatalogueFileSelect}
                />
              </div>
            </div>

            {/* Warning Banner */}
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
              <Info className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
              <div>
                <p className="font-semibold mb-0.5">Note de référence médicale et conformité</p>
                <p className="opacity-90">
                  Cette base officielle alimente l'autocomplétion lors de la rédaction des ordonnances (Nom Commercial, DCI, Forme, Dosage et Laboratoire). La posologie, la durée du traitement et les consignes particulières restent sous le contrôle strict du médecin praticien.
                </p>
              </div>
            </div>

            {/* Statistics Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                  {(catalogueStats?.totalMedicines || 5381).toLocaleString('fr-FR')}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Médicaments enregistrés</p>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-2xl font-black text-blue-600 dark:text-blue-400">
                  {(catalogueStats?.totalDci || 1375).toLocaleString('fr-FR')}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Substances actives (DCI)</p>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-2xl font-black text-purple-600 dark:text-purple-400">
                  {(catalogueStats?.totalLaboratories || 518).toLocaleString('fr-FR')}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Laboratoires pharmas</p>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-2xl font-black text-teal-600 dark:text-teal-400">
                  {(catalogueStats?.totalForms || 671).toLocaleString('fr-FR')}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Formes galéniques</p>
              </div>
            </div>

            {/* Official Ministry Link Footer */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span>Mise à jour suivante annoncée : Édition Août 2026</span>
              <a
                href="https://www.miph.gov.dz/fr/nomenclature-nationale-des-produits-pharmaceutiques/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-blue-600 hover:text-blue-700 dark:text-blue-400 font-medium"
              >
                Portail officiel du Ministère (miph.gov.dz)
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Import Preview Modal */}
          {importPreviewData && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 max-w-lg w-full space-y-4 shadow-xl">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  Aperçu de la nouvelle nomenclature
                </h3>
                
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Vérification du fichier importé avant remplacement de la base active :
                </p>

                <div className="bg-slate-50 dark:bg-slate-800 rounded-xl p-4 text-xs space-y-2 border border-slate-200 dark:border-slate-700">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Nom / Édition :</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{importPreviewData.edition}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Nombre de médicaments valides :</span>
                    <span className="font-bold text-emerald-600">{importPreviewData.items.length.toLocaleString('fr-FR')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Exemple de premier enregistrement :</span>
                    <span className="font-mono text-slate-800 dark:text-slate-200">
                      {importPreviewData.items[0]?.commercialName || 'N/A'} ({importPreviewData.items[0]?.dci || 'N/A'})
                    </span>
                  </div>
                </div>

                <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                  Cette action remplacera la nomenclature actuelle par cette nouvelle version. Les ordonnances déjà imprimées conservent leur historique intact.
                </p>

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setImportPreviewData(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={isReimporting}
                    onClick={handleConfirmCustomImport}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2"
                  >
                    {isReimporting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                    Confirmer l'importation
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Printing Preferences */}
      {activeTab === 'printing' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            {t('settings.printCustomHeaderTitle', "Personnalisation des En-têtes d'Ordonnance et Certificats")}
          </h2>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.printHeaderTitleLabel', "Titre d'en-tête (Ligne 1)")}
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
                {t('settings.printHeaderSubtitleLabel', "Sous-titre d'en-tête (Spécialités, diplômes, consultations sur RDV)")}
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
                {t('settings.printFooterNoteLabel', 'Mention de pied de page (ex: Ne pas renouveler sans avis médical)')}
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

      {/* Tab: Shortcuts Customization */}
      {activeTab === 'shortcuts' && <ShortcutsSettingsCard />}

      {/* Tab 4: Backup & Restore */}
      {activeTab === 'backup' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              {t('settings.backupTitle', 'Sauvegarde et Restauration Complète')}
            </h2>
            <p className="text-xs text-slate-500">
              {t('settings.backupDesc', 'Exportez régulièrement la base de données médicale sur clé USB ou disque externe sécurisé.')}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-blue-500/20"
              >
                <Download className="w-4 h-4" />
                {t('settings.exportBackup', 'Télécharger la sauvegarde JSON')}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors border border-slate-200 dark:border-slate-700"
              >
                <Upload className="w-4 h-4" />
                {t('settings.restoreBackup', 'Restaurer depuis un fichier JSON')}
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

          {!StorageRepository.isElectron && (
            <div className="bg-rose-50 dark:bg-rose-950/20 rounded-xl border border-rose-200 dark:border-rose-900/60 p-6 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                {t('settings.resetDemoTitle', 'Zone de Réinitialisation Démo')}
              </h2>
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {t('settings.resetDemoDesc', "Réinitialise la base de données avec le jeu d'essai médical (mode démonstration web uniquement).")}
              </p>
              <button
                type="button"
                onClick={handleResetDemoData}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition-colors"
              >
                {t('settings.resetDemo', 'Recharger les données de démonstration')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Language & System */}
      {activeTab === 'system' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            {t('settings.regionalPreferencesTitle', 'Préférences Régionales & Interface')}
          </h2>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.appLanguageLabel', "Langue de l'application")}
              </label>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setLanguage('fr')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold border flex items-center gap-2 cursor-pointer ${
                    language === 'fr'
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <FranceFlag className="w-4 h-3" />
                  <span>Français (FR)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('ar')}
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold border flex items-center gap-2 cursor-pointer ${
                    language === 'ar'
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <AlgeriaFlag className="w-4 h-3" />
                  <span>العربية (RTL)</span>
                </button>
              </div>
            </div>

            <div className="pt-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.themeLabel', 'Thème Visuel')}
              </label>
              <button
                type="button"
                onClick={toggleTheme}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                {t('settings.switchThemeBtn', 'Passer en mode')} {theme === 'dark' ? t('settings.themeLightName', 'Clair') : t('settings.themeDarkName', 'Sombre')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Security & Offline Recovery */}
      {activeTab === 'security' && <SecuritySettingsCard />}
    </div>
  );
};

