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
  ChevronRight,
  ArrowLeft,
  Cloud,
  CloudUpload,
  Lock,
  Volume2,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { MedicineCatalogueService, CatalogueStats } from '../../services/medicineCatalogueService';
import { CabinetLogoService } from '../../services/cabinetLogoService';
import { ClinicSettings, MedicalAct, CallChimeStyle } from '../../types';
import { playPatientCallSound } from '../../utils/audio';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { FranceFlag, AlgeriaFlag } from '../common/FlagIcons';
import { useTheme } from '../../context/ThemeContext';
import { formatDZD } from '../../utils/formatters';
import { ShortcutsSettingsCard } from './ShortcutsSettingsCard';
import { MedicalLibraryCard } from './MedicalLibraryCard';
import { SecuritySettingsCard } from './SecuritySettingsCard';
import { PaperSizeSelector } from '../common/PaperSizeSelector';
import {
  getMedicalDocumentPaperSize,
  getPrescriptionPaperSize,
} from '../../utils/printLayout';
import {
  DEFAULT_MEDICAL_SPECIALTY,
  CUSTOM_SPECIALTY_VALUE,
  CUSTOM_SPECIALTY_LABELS,
  MEDICAL_SPECIALTY_GROUPS,
  findPredefinedSpecialty,
  resolveSpecialtyFieldState,
  getSpecialtyDisplayLabel,
} from '../../constants/medicalSpecialties';

export const SettingsView: React.FC = () => {
  const { t, language, setLanguage, dir } = useTranslation();
  const { role, currentUser: authUser, hasPermission, hasAnyPermission } = useAuth();
  const canEditSettings = hasPermission('settings.edit');
  const canManageMedications = hasPermission('medications.manage');
  const canBackupSettings = hasPermission('settings.backup');
  const canRestoreSettings = hasPermission('settings.restore');
  const canViewAuditLogs = hasPermission('audit_logs.view');
  const canManageLicense = hasPermission('license.manage');
  const { theme, toggleTheme } = useTheme();

  const [settings, setSettings] = useState<ClinicSettings>(() =>
    StorageRepository.getSettings()
  );
  const [isCustomSpecialty, setIsCustomSpecialty] = useState<boolean>(() =>
    resolveSpecialtyFieldState(StorageRepository.getSettings().specialty).isCustom
  );
  const [customSpecialty, setCustomSpecialty] = useState<string>(() =>
    resolveSpecialtyFieldState(StorageRepository.getSettings().specialty).customText
  );
  const [medicalActs, setMedicalActs] = useState<MedicalAct[]>(() =>
    StorageRepository.getMedicalActs()
  );

  const updateClinicSettings = (patch: Partial<ClinicSettings>) => {
    if (!canEditSettings) return;
    setSettings((prev) => {
      const next: ClinicSettings = {
        ...prev,
        language,
        ...patch,
      };
      void StorageRepository.saveSettings(next);
      return next;
    });
  };

  useEffect(() => {
    const syncFromStorage = () => {
      const latest = StorageRepository.getSettings();
      setSettings(latest);
      const specState = resolveSpecialtyFieldState(latest.specialty);
      setIsCustomSpecialty(specState.isCustom);
      setCustomSpecialty(specState.customText);
    };
    window.addEventListener('mediflow_settings_changed', syncFromStorage);
    window.addEventListener('mediflow_data_imported', syncFromStorage);
    return () => {
      window.removeEventListener('mediflow_settings_changed', syncFromStorage);
      window.removeEventListener('mediflow_data_imported', syncFromStorage);
    };
  }, []);

  const [activeTab, setActiveTab] = useState<'clinic' | 'acts' | 'library' | 'catalogue' | 'printing' | 'shortcuts' | 'backup' | 'system' | 'security' | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveFeedbackMessage, setSaveFeedbackMessage] = useState<string | null>(null);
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

  // Central Server / Cloud Sync & Local-to-Central Migration state
  const [cloudSyncStatus, setCloudSyncStatus] = useState<{
    mode: 'local' | 'remote';
    provider?: 'local' | 'express' | 'supabase';
    isRemote: boolean;
    backendUrl?: string | null;
    backendHostname?: string | null;
    configSource?: string | null;
    isExplicitOverride?: boolean;
    pendingCount: number;
  } | null>(null);
  const [migBackendUrl, setMigBackendUrl] = useState('');
  const [migrationTarget, setMigrationTarget] = useState<'express' | 'supabase'>('supabase');
  const [supaUrl, setSupaUrl] = useState('');
  const [supaKey, setSupaKey] = useState('');
  const [migPreviewLoading, setMigPreviewLoading] = useState(false);
  const [migPreviewError, setMigPreviewError] = useState<string | null>(null);
  const [migPreviewResult, setMigPreviewResult] = useState<{
    canMigrate?: boolean;
    conflict?: boolean;
    existingClinic?: { id: string; clinicName: string; doctorName: string; createdAt: string } | null;
    licenseKey?: string;
    licenseValid?: boolean;
    licenseWarning?: string | null;
    localSummary?: {
      clinicName: string;
      patientsCount: number;
      consultationsCount: number;
      prescriptionsCount: number;
      appointmentsCount: number;
      attachmentsCount: number;
      usersCount: number;
    };
    migrationAuthorizationToken?: string;
  } | null>(null);
  const [migAdminUsername, setMigAdminUsername] = useState(authUser?.username || '');
  const [migAdminPassword, setMigAdminPassword] = useState('');
  const [migExecuting, setMigExecuting] = useState(false);
  const [migExecuteError, setMigExecuteError] = useState<string | null>(null);
  const [migExecuteResult, setMigExecuteResult] = useState<{
    backupPath?: string;
    configPath?: string;
    migratedMembersCount?: number;
    uploadedAttachmentsCount?: number;
  } | null>(null);

  useEffect(() => {
    if (!StorageRepository.isElectron || !window.electronAPI?.getClinicSyncStatus) return;
    window.electronAPI.getClinicSyncStatus().then((res) => {
      if (res?.success) {
        setCloudSyncStatus({
          mode: res.mode,
          provider: res.provider,
          isRemote: res.isRemote,
          backendUrl: res.backendUrl || null,
          backendHostname: res.backendHostname || null,
          configSource: res.configSource || null,
          isExplicitOverride: Boolean(res.isExplicitOverride),
          pendingCount: res.pendingCount,
        });
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (authUser?.username && !migAdminUsername) {
      setMigAdminUsername(authUser.username);
    }
  }, [authUser?.username, migAdminUsername]);

  const showSuccessFeedback = (msg?: string) => {
    setErrorMessage(null);
    setSaveFeedbackMessage(msg || null);
    setSaveSuccess(true);
    setTimeout(() => {
      setSaveSuccess(false);
      setSaveFeedbackMessage(null);
    }, 3500);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEditSettings) return;
    setErrorMessage(null);
    setLogoSuccessMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;

    setLogoUploading(true);
    try {
      const validation = await CabinetLogoService.validateLogoFile(file);
      if (!validation.valid || !validation.dataUrl) {
        setErrorMessage(validation.error || t('settings.logoInvalidFile'));
        if (logoInputRef.current) logoInputRef.current.value = '';
        return;
      }

      await StorageRepository.saveSettings(settings);
      const saveRes = await CabinetLogoService.saveCabinetLogo(validation.dataUrl, file.name);
      if (saveRes.success && saveRes.logoUrl) {
        const merged = { ...settings, logo: saveRes.logoUrl };
        setSettings(merged);
        await StorageRepository.saveSettings(merged);
        setLogoSuccessMessage(t('logo.uploadSuccess', 'Logo enregistré avec succès.'));
        setTimeout(() => setLogoSuccessMessage(null), 3000);
      } else {
        setErrorMessage(saveRes.error || t('settings.logoSaveFailed'));
      }
    } catch (err: any) {
      setErrorMessage(err?.message || t('settings.unexpectedError'));
    } finally {
      setLogoUploading(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleRemoveLogo = async () => {
    if (!canEditSettings) return;
    if (!window.confirm(t('logo.confirmRemove', 'Voulez-vous vraiment supprimer le logo du cabinet ? Le logo par défaut sera restauré.'))) {
      return;
    }

    setLogoUploading(true);
    try {
      await StorageRepository.saveSettings(settings);
      const res = await CabinetLogoService.removeCabinetLogo();
      if (res.success) {
        const merged = { ...settings, logo: undefined };
        setSettings(merged);
        await StorageRepository.saveSettings(merged);
        setLogoSuccessMessage(t('logo.removeSuccess', 'Logo supprimé avec succès.'));
        setTimeout(() => setLogoSuccessMessage(null), 3000);
      } else {
        setErrorMessage(res.error || t('settings.logoDeleteFailed'));
      }
    } catch (err: any) {
      setErrorMessage(err?.message || t('settings.unexpectedError'));
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!canEditSettings) return;
    try {
      const normalizedSettings: ClinicSettings = {
        ...settings,
        language,
        specialty: (settings.specialty || '').trim(),
      };
      const res = await StorageRepository.saveSettings(normalizedSettings);
      if (res.success) {
        setSettings(normalizedSettings);
        showSuccessFeedback();
      } else {
        setErrorMessage(res.error || t('settings.saveError'));
      }
    } catch (e: any) {
      setErrorMessage(e?.message || t('settings.saveError'));
    }
  };

  const handleAddAct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageMedications) return;
    if (!newActName.trim()) return;
    if (newActPrice === '' || Number(newActPrice) <= 0) {
      setErrorMessage(t('settings.alertValidTariff'));
      return;
    }

    StorageRepository.saveMedicalAct({
      name: newActName.trim(),
      code: newActCode.trim() || newActName.slice(0, 4).toUpperCase(),
      defaultPrice: Number(newActPrice),
      durationMinutes: 20,
    });

    setErrorMessage(null);
    setNewActName('');
    setNewActCode('');
    setNewActPrice('');
    setMedicalActs(StorageRepository.getMedicalActs());
  };

  const handleDeleteAct = (id: string) => {
    if (!canManageMedications) return;
    if (window.confirm(t('settings.confirmDeleteAct'))) {
      StorageRepository.deleteMedicalAct(id);
      setMedicalActs(StorageRepository.getMedicalActs());
    }
  };

  const handleExportBackup = async () => {
    if (!canBackupSettings) return;
    try {
      const res = await StorageRepository.exportBackupJSON();
      if (!res.success || !res.data) {
        setErrorMessage(res.error || (language === 'ar' ? 'خطأ أثناء تصدير النسخة الاحتياطية.' : 'Erreur lors de l\'exportation de la sauvegarde.'));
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
      showSuccessFeedback(t('settings.backupExportSuccess'));
    } catch (err: any) {
      setErrorMessage(err?.message || (language === 'ar' ? 'خطأ أثناء التصدير.' : 'Erreur lors de l\'exportation.'));
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canRestoreSettings) {
      e.target.value = '';
      return;
    }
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
          setErrorMessage((language === 'ar' ? 'خطأ أثناء الاستيراد : ' : 'Erreur lors de l\'importation : ') + (res.error || (language === 'ar' ? 'ملف غير صالح' : 'Fichier invalide')));
          return;
        }

        const restoredSettings = StorageRepository.getSettings();
        const restoredSpecState = resolveSpecialtyFieldState(restoredSettings.specialty);
        setSettings(restoredSettings);
        setIsCustomSpecialty(restoredSpecState.isCustom);
        setCustomSpecialty(restoredSpecState.customText);
        setMedicalActs(StorageRepository.getMedicalActs());
        showSuccessFeedback(t('settings.backupRestoreSuccess'));
        window.location.reload();
      } catch (err: any) {
        setErrorMessage((language === 'ar' ? 'خطأ أثناء استعادة النسخة الاحتياطية : ' : 'Erreur lors de l\'importation de la sauvegarde : ') + err.message);
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleResetDemoData = () => {
    if (!canRestoreSettings) return;
    if (
      window.confirm(t('settings.confirmResetDemo'))
    ) {
      StorageRepository.resetToDemoData();
      window.location.reload();
    }
  };

  const handleReimportDefaultCatalogue = async () => {
    if (!canManageMedications) return;
    setIsReimporting(true);
    try {
      const stats = await MedicineCatalogueService.reimportDefaultCatalogue();
      setCatalogueStats(stats);
      showSuccessFeedback();
    } catch (err: any) {
      setErrorMessage(err?.message || (language === 'ar' ? 'خطأ أثناء إعادة استيراد دليل الأدوية.' : 'Erreur lors de la réimportation de la nomenclature.'));
    } finally {
      setIsReimporting(false);
    }
  };

  const handleCatalogueFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManageMedications) {
      e.target.value = '';
      return;
    }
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
          setErrorMessage(t('settings.nomenclatureEmpty'));
          return;
        }

        setErrorMessage(null);
        setImportPreviewData({ items, edition });
      } catch (err: any) {
        setErrorMessage(t('settings.nomenclatureFileError') + ' ' + (err?.message || (language === 'ar' ? 'تنسيق غير صالح' : 'Format invalide')));
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmCustomImport = async () => {
    if (!canManageMedications || !importPreviewData) return;
    setIsReimporting(true);
    try {
      const stats = await MedicineCatalogueService.importCustomCatalogue(
        importPreviewData.items,
        importPreviewData.edition
      );
      setCatalogueStats(stats);
      setImportPreviewData(null);
      showSuccessFeedback(`${t('settings.nomenclatureSuccessMsg')} (${stats.totalMedicines} ${language === 'ar' ? 'دواء مستورد' : 'medicaments importés'})`);
    } catch (err: any) {
      setErrorMessage((language === 'ar' ? 'خطأ أثناء الاستيراد : ' : 'Erreur lors de l\'importation : ') + (err?.message || (language === 'ar' ? 'فشل' : 'Échec')));
    } finally {
      setIsReimporting(false);
    }
  };

  const handlePreviewCentralMigration = async () => {
    setMigPreviewError(null);
    setMigExecuteError(null);
    setMigExecuteResult(null);
    setMigPreviewResult(null);

    const url = migBackendUrl.trim();
    if (!url) {
      setMigPreviewError(t('settings.centralUrlRequired', 'Veuillez saisir l’URL du serveur central Express (ex: https://central.votre-clinique.dz/api/central).'));
      return;
    }
    if (!window.electronAPI?.previewCentralMigration) {
      setMigPreviewError(t('settings.electronOnlyAction', 'Cette action est uniquement disponible dans l’application de bureau.'));
      return;
    }

    setMigPreviewLoading(true);
    try {
      const res = await window.electronAPI.previewCentralMigration({
        backendUrl: url,
      });
      if (!res?.success) {
        setMigPreviewError(res?.error || t('settings.centralPreviewFailed', 'Impossible d’analyser la migration vers le serveur central.'));
        return;
      }
      setMigPreviewResult(res);
    } catch (err: any) {
      setMigPreviewError(err?.message || t('settings.centralPreviewFailed', 'Impossible d’analyser la migration vers le serveur central.'));
    } finally {
      setMigPreviewLoading(false);
    }
  };

  const handleExecuteCentralMigration = async (e: React.FormEvent) => {
    e.preventDefault();
    setMigExecuteError(null);

    if (!migAdminUsername.trim() || !migAdminPassword) {
      setMigExecuteError(t('settings.centralAdminCredsRequired', 'Veuillez confirmer l’identifiant et le mot de passe administrateur.'));
      return;
    }
    if (!window.electronAPI?.migrateToCentral) {
      setMigExecuteError(t('settings.electronOnlyAction', 'Cette action est uniquement disponible dans l’application de bureau.'));
      return;
    }

    setMigExecuting(true);
    try {
      const res = await window.electronAPI.migrateToCentral({
        backendUrl: migBackendUrl.trim(),
        adminUsername: migAdminUsername.trim(),
        adminPassword: migAdminPassword,
        migrationAuthorizationToken: migPreviewResult?.migrationAuthorizationToken,
      });
      if (!res?.success) {
        setMigExecuteError(res?.error || t('settings.centralMigrationFailed', 'Échec de la migration vers le serveur central.'));
        return;
      }
      setMigExecuteResult(res);
      setMigAdminPassword('');
      setCloudSyncStatus({
        mode: 'remote',
        provider: 'express',
        isRemote: true,
        backendUrl: migBackendUrl.trim(),
        pendingCount: 0,
      });
    } catch (err: any) {
      setMigExecuteError(err?.message || t('settings.centralMigrationFailed', 'Échec de la migration vers le serveur central.'));
    } finally {
      setMigExecuting(false);
    }
  };

  const handlePreviewSupabaseMigration = async () => {
    setMigPreviewError(null);
    setMigExecuteError(null);
    setMigExecuteResult(null);
    setMigPreviewResult(null);

    const url = supaUrl.trim();
    const key = supaKey.trim();
    if (!url || !key) {
      setMigPreviewError('Veuillez saisir l’URL Supabase et la clé publique publishable.');
      return;
    }
    if (!window.electronAPI?.previewSupabaseMigration) {
      setMigPreviewError('Cette action est uniquement disponible dans l’application de bureau.');
      return;
    }

    setMigPreviewLoading(true);
    try {
      const res = await window.electronAPI.previewSupabaseMigration({
        supabaseUrl: url,
        supabasePublishableKey: key,
      });
      if (!res?.success) {
        setMigPreviewError(res?.error || 'Impossible d’analyser la migration vers Supabase.');
        return;
      }
      setMigPreviewResult(res);
    } catch (err: any) {
      setMigPreviewError(err?.message || 'Impossible d’analyser la migration vers Supabase.');
    } finally {
      setMigPreviewLoading(false);
    }
  };

  const handleExecuteSupabaseMigration = async (e: React.FormEvent) => {
    e.preventDefault();
    setMigExecuteError(null);

    if (!migAdminUsername.trim() || !migAdminPassword) {
      setMigExecuteError('Veuillez confirmer l’identifiant et le mot de passe administrateur.');
      return;
    }
    if (!window.electronAPI?.migrateToSupabase) {
      setMigExecuteError('Cette action est uniquement disponible dans l’application de bureau.');
      return;
    }

    setMigExecuting(true);
    try {
      const res = await window.electronAPI.migrateToSupabase({
        supabaseUrl: supaUrl.trim(),
        supabasePublishableKey: supaKey.trim(),
        adminUsername: migAdminUsername.trim(),
        adminPassword: migAdminPassword,
        migrationAuthorizationToken: migPreviewResult?.migrationAuthorizationToken,
      });
      if (!res?.success) {
        setMigExecuteError(res?.error || 'Échec de la migration vers Supabase.');
        return;
      }
      setMigExecuteResult(res);
      setMigAdminPassword('');
      setCloudSyncStatus({
        mode: 'remote',
        provider: 'supabase',
        isRemote: true,
        backendUrl: supaUrl.trim(),
        pendingCount: 0,
      });
    } catch (err: any) {
      setMigExecuteError(err?.message || 'Échec de la migration vers Supabase.');
    } finally {
      setMigExecuting(false);
    }
  };

  return (
    <div dir={dir} className="space-y-6">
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

        {canEditSettings && (
          <button
            type="button"
            onClick={handleSaveSettings}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {t('settings.saveChangesBtn', 'Enregistrer les modifications')}
          </button>
        )}
      </div>

      {saveSuccess && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{saveFeedbackMessage || t('settings.saveSuccess', 'Paramètres du cabinet enregistrés avec succès.')}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Step 1: Vertical List ONLY (when activeTab === null) */}
      {(() => {
        const settingsSections = [
          {
            id: 'clinic' as const,
            icon: Stethoscope,
            label: t('settings.tabClinic', 'Identité du Cabinet'),
          },
          {
            id: 'acts' as const,
            icon: DollarSign,
            label: t('settings.tabActs', 'Actes Médicaux & Tarifs'),
            badge: medicalActs.length,
          },
          ...(hasAnyPermission(['clinical_templates.view', 'clinical_templates.manage'])
            ? [
                {
                  id: 'library' as const,
                  icon: Library,
                  label: t('settings.tabLibrary', 'Bibliothèque Médicale'),
                },
              ]
            : []),
          ...(hasAnyPermission(['medications.view', 'medications.manage'])
            ? [
                {
                  id: 'catalogue' as const,
                  icon: BookOpen,
                  label: t('settings.tabCatalogue', 'Catalogue des Médicaments'),
                },
              ]
            : []),
          {
            id: 'printing' as const,
            icon: Printer,
            label: t('settings.tabPrinting', 'En-têtes & Impressions A4/A5'),
          },
          {
            id: 'shortcuts' as const,
            icon: Keyboard,
            label: t('settings.tabShortcuts', 'Raccourcis Clavier'),
          },
          ...(canBackupSettings || canRestoreSettings || (StorageRepository.isElectron && canManageLicense)
            ? [
                {
                  id: 'backup' as const,
                  icon: Database,
                  label: t('settings.tabBackup', 'Sauvegarde & Données'),
                },
              ]
            : []),
          {
            id: 'system' as const,
            icon: Globe,
            label: t('settings.tabSystem', 'Langue & Système'),
          },
          ...(canEditSettings || canViewAuditLogs
            ? [
                {
                  id: 'security' as const,
                  icon: ShieldAlert,
                  label: t('settings.tabSecurity', 'Sécurité & Récupération'),
                },
              ]
            : []),
        ];

        const activeSection = settingsSections.find((s) => s.id === activeTab);
        const ActiveSectionIcon = activeSection?.icon;

        if (activeTab === null) {
          return (
            <nav
              aria-label={t('settings.title', 'Paramètres du Cabinet Médical')}
              className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden"
            >
              {settingsSections.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className="w-full px-5 py-4 text-sm font-semibold transition-colors flex items-center justify-between gap-4 text-start cursor-pointer text-slate-700 dark:text-slate-200 hover:bg-blue-50/60 dark:hover:bg-slate-800/70 group"
                  >
                    <span className="flex items-center gap-3.5 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 group-hover:bg-blue-100 dark:group-hover:bg-blue-950/70 flex items-center justify-center shrink-0 transition-colors">
                        <Icon className="w-4.5 h-4.5 text-slate-500 dark:text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" />
                      </span>
                      <span className="leading-snug truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-2.5 shrink-0">
                      {typeof item.badge === 'number' && (
                        <span
                          dir="ltr"
                          className="px-2 py-0.5 rounded-md text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                        >
                          {item.badge}
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 rtl:rotate-180 transition-colors" />
                    </span>
                  </button>
                );
              })}
            </nav>
          );
        }

        return (
          <div className="w-full space-y-4">
            {/* Back Bar + Active Section Title */}
            <div className="flex items-center gap-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3 shadow-xs">
              <button
                type="button"
                onClick={() => setActiveTab(null)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                <span>{t('common.back', 'Retour')}</span>
              </button>

              {activeSection && ActiveSectionIcon && (
                <div className="flex items-center gap-2 min-w-0">
                  <ActiveSectionIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {activeSection.label}
                  </span>
                </div>
              )}
            </div>

            {/* Step 2: Details View ONLY */}
            <div className="w-full space-y-6">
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
                disabled={!canEditSettings}
                value={settings.clinicName}
                onChange={(e) => updateClinicSettings({ clinicName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.doctorNameLabel', '* Nom et Prénom du Médecin')}
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={settings.doctorName}
                onChange={(e) => updateClinicSettings({ doctorName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.specialtyLabel', 'Spécialité Médicale')}
              </label>
              <select
                disabled={!canEditSettings}
                value={
                  isCustomSpecialty
                    ? CUSTOM_SPECIALTY_VALUE
                    : findPredefinedSpecialty(settings.specialty)?.value ?? ''
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === CUSTOM_SPECIALTY_VALUE) {
                    setIsCustomSpecialty(true);
                    updateClinicSettings({ specialty: customSpecialty });
                  } else {
                    setIsCustomSpecialty(false);
                    updateClinicSettings({ specialty: val });
                  }
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-none text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {!isCustomSpecialty && !findPredefinedSpecialty(settings.specialty) && (
                  <option value="">
                    {language === 'ar' ? '— غير محدد —' : '— Non spécifiée —'}
                  </option>
                )}
                {MEDICAL_SPECIALTY_GROUPS.map((group) => (
                  <optgroup
                    key={group.id}
                    label={language === 'ar' ? group.labelAr : group.labelFr}
                  >
                    {group.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {language === 'ar' ? opt.labelAr : opt.labelFr}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value={CUSTOM_SPECIALTY_VALUE}>
                  {language === 'ar' ? CUSTOM_SPECIALTY_LABELS.ar : CUSTOM_SPECIALTY_LABELS.fr}
                </option>
              </select>
              {isCustomSpecialty && (
                <input
                  type="text"
                  disabled={!canEditSettings}
                  value={customSpecialty}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomSpecialty(val);
                    updateClinicSettings({ specialty: val });
                  }}
                  placeholder={
                    language === 'ar'
                      ? CUSTOM_SPECIALTY_LABELS.placeholderAr
                      : CUSTOM_SPECIALTY_LABELS.placeholderFr
                  }
                  className="w-full mt-2 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-none text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.orderNumberLabel', "N° d'Ordre des Médecins / Agrément")}
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={settings.orderNumber || settings.licenseNumber || ''}
                onChange={(e) =>
                  updateClinicSettings({
                    orderNumber: e.target.value,
                    licenseNumber: e.target.value,
                  })
                }
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.phoneLabel', '* Numéro de Téléphone Cabinet')}
              </label>
              <input
                type="text"
                dir="ltr"
                disabled={!canEditSettings}
                value={settings.phone}
                onChange={(e) => updateClinicSettings({ phone: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.emailLabel', 'Email de contact')}
              </label>
              <input
                type="email"
                dir="ltr"
                disabled={!canEditSettings}
                value={settings.email || ''}
                onChange={(e) => updateClinicSettings({ email: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('settings.addressLabel', 'Adresse complète du cabinet')}
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={settings.address}
                onChange={(e) => updateClinicSettings({ address: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('setup.wilaya', 'Wilaya')}
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={settings.wilaya || ''}
                onChange={(e) => updateClinicSettings({ wilaya: e.target.value })}
                placeholder={language === 'ar' ? 'مثال: 16 - الجزائر' : 'ex: 16 - Alger'}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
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
                    {canEditSettings && (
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
                    )}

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
                  <div className="border-b-2 border-blue-600 pb-3 flex items-center justify-center">
                    <div>
                      {settings.logo ? (
                        <img
                          src={settings.logo}
                          alt="Logo Preview"
                          className="max-h-20 max-w-[240px] object-contain rounded-xs mx-auto"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mx-auto">
                          <Building2 className="w-8 h-8" />
                        </div>
                      )}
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
          {canManageMedications && (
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
          )}

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">{t('settings.colActCode', 'Code')}</th>
                  <th className="py-3 px-4">{t('settings.colActName', "Désignation de l'acte")}</th>
                  <th className="py-3 px-4 text-end">{t('settings.colActPrice', 'Tarif conventionnel (DA)')}</th>
                  {canManageMedications && (
                    <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {medicalActs.map((act) => (
                  <tr key={act.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-bold text-blue-600" dir="ltr">{act.code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">{act.name}</td>
                    <td className="py-3 px-4 text-end font-mono font-bold text-emerald-600" dir="ltr">
                      {formatDZD(act.defaultPrice)}
                    </td>
                    {canManageMedications && (
                      <td className="py-3 px-4 text-end">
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
                    )}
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
                  {t('settings.nomenclatureTitle')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {t('settings.editionActivePrefix')} <strong className="text-emerald-700 dark:text-emerald-400 font-semibold">{catalogueStats?.edition || (language === 'ar' ? 'يونيو 2026' : 'Juin 2026')}</strong> · {t('settings.nomenclatureSubtitle')}
                </p>
              </div>

              {canManageMedications && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isReimporting}
                    onClick={handleReimportDefaultCatalogue}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isReimporting ? 'animate-spin' : ''}`} />
                    {t('settings.reimportDefaultBtn')}
                  </button>

                  <button
                    type="button"
                    disabled={isReimporting}
                    onClick={() => catalogueFileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {t('settings.importCustomBtn')}
                  </button>
                  <input
                    ref={catalogueFileInputRef}
                    type="file"
                    accept=".csv,.json,.txt"
                    className="hidden"
                    onChange={handleCatalogueFileSelect}
                  />
                </div>
              )}
            </div>

            {/* Warning Banner */}
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
              <Info className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
              <div>
                <p className="font-semibold mb-0.5">{t('settings.nomenclatureNoticeTitle')}</p>
                <p className="opacity-90">
                  {t('settings.nomenclatureNoticeBody')}
                </p>
              </div>
            </div>

            {/* Statistics Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400" dir="ltr">
                  {(catalogueStats?.totalMedicines || 5381).toLocaleString(language === 'ar' ? 'ar-DZ' : 'fr-FR')}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('settings.statTotalMeds')}</p>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-2xl font-black text-blue-600 dark:text-blue-400" dir="ltr">
                  {(catalogueStats?.totalDci || 1375).toLocaleString(language === 'ar' ? 'ar-DZ' : 'fr-FR')}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('settings.statTotalDci')}</p>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-2xl font-black text-purple-600 dark:text-purple-400" dir="ltr">
                  {(catalogueStats?.totalLaboratories || 518).toLocaleString(language === 'ar' ? 'ar-DZ' : 'fr-FR')}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('settings.statTotalLabs')}</p>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl">
                <p className="text-2xl font-black text-teal-600 dark:text-teal-400" dir="ltr">
                  {(catalogueStats?.totalForms || 671).toLocaleString(language === 'ar' ? 'ar-DZ' : 'fr-FR')}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('settings.statTotalForms')}</p>
              </div>
            </div>

            {/* Official Ministry Link Footer */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span>{t('settings.nextUpdateAnnounced')}</span>
              <a
                href="https://www.miph.gov.dz/fr/nomenclature-nationale-des-produits-pharmaceutiques/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-blue-600 hover:text-blue-700 dark:text-blue-400 font-medium"
              >
                {t('settings.ministryPortal')}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Import Preview Modal */}
          {importPreviewData && (
            <div dir={dir} className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 max-w-lg w-full space-y-4 shadow-xl">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  {t('settings.importPreviewTitle')}
                </h3>
                
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {t('settings.importPreviewDesc')}
                </p>

                <div className="bg-slate-50 dark:bg-slate-800 rounded-xl p-4 text-xs space-y-2 border border-slate-200 dark:border-slate-700">
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('settings.editionLabel')}</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{importPreviewData.edition}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('settings.validMedsCount')}</span>
                    <span className="font-bold text-emerald-600" dir="ltr">{importPreviewData.items.length.toLocaleString(language === 'ar' ? 'ar-DZ' : 'fr-FR')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('settings.firstRecordExample')}</span>
                    <span className="font-mono text-slate-800 dark:text-slate-200" dir="ltr">
                      {importPreviewData.items[0]?.commercialName || 'N/A'} ({importPreviewData.items[0]?.dci || 'N/A'})
                    </span>
                  </div>
                </div>

                <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                  {t('settings.importWarning')}
                </p>

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setImportPreviewData(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={isReimporting}
                    onClick={handleConfirmCustomImport}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    {isReimporting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                    {t('settings.confirmImportBtn')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Printing Preferences */}
      {activeTab === 'printing' && (
        <div className="space-y-4">
          {/* Paper Formats Card */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-5">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {t('printFormat.settingsSectionTitle', 'Formats papier')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t(
                  'printFormat.settingsSectionDesc',
                  'Définissez indépendamment le format papier (A4 ou A5) pour vos ordonnances et vos documents médicaux. Cliquez sur « Enregistrer les modifications » pour appliquer.'
                )}
              </p>
            </div>

            <div className="space-y-5">
              <PaperSizeSelector
                label={t('printFormat.prescriptionLabel', 'Ordonnances médicales')}
                description={t(
                  'printFormat.prescriptionHint',
                  'Ordonnances médicales standard (A5 recommandé par défaut).'
                )}
                value={getPrescriptionPaperSize(settings)}
                recommendedSize="A5"
                disabled={!canEditSettings}
                onChange={(size) =>
                  canEditSettings && setSettings((prev) => ({ ...prev, prescriptionPaperSize: size }))
                }
                testIdPrefix="settings-prescription-paper"
              />

              <PaperSizeSelector
                label={t(
                  'printFormat.medicalDocLabel',
                  'Certificats et autres documents médicaux'
                )}
                description={t(
                  'printFormat.medicalDocHint',
                  'Certificats, arrêts de travail, courriers confrères et demandes de bilans (A4 recommandé par défaut).'
                )}
                value={getMedicalDocumentPaperSize(settings)}
                recommendedSize="A4"
                disabled={!canEditSettings}
                onChange={(size) =>
                  canEditSettings && setSettings((prev) => ({ ...prev, medicalDocumentPaperSize: size }))
                }
                testIdPrefix="settings-document-paper"
              />
            </div>
          </div>

          {/* Headers & Footers Card */}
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
                  disabled={!canEditSettings}
                  value={settings.printHeaderTitle || settings.clinicName}
                  onChange={(e) => canEditSettings && setSettings({ ...settings, printHeaderTitle: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('settings.printHeaderSubtitleLabel', "Sous-titre d'en-tête (Spécialités, diplômes, consultations sur RDV)")}
                </label>
                <input
                  type="text"
                  disabled={!canEditSettings}
                  value={settings.printHeaderSubtitle || ''}
                  onChange={(e) => canEditSettings && setSettings({ ...settings, printHeaderSubtitle: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('settings.printFooterNoteLabel', 'Mention de pied de page (ex: Ne pas renouveler sans avis médical)')}
                </label>
                <input
                  type="text"
                  disabled={!canEditSettings}
                  value={settings.printFooterNote || ''}
                  onChange={(e) => canEditSettings && setSettings({ ...settings, printFooterNote: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Shortcuts Customization */}
      {activeTab === 'shortcuts' && <ShortcutsSettingsCard />}

      {/* Tab 4: Backup & Restore */}
      {activeTab === 'backup' && (
        <div className="space-y-4">
          {(canBackupSettings || canRestoreSettings) && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {t('settings.backupTitle', 'Sauvegarde et Restauration Complète')}
              </h2>
              <p className="text-xs text-slate-500">
                {t('settings.backupDesc', 'Exportez régulièrement la base de données médicale sur clé USB ou disque externe sécurisé.')}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                {canBackupSettings && (
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-blue-500/20"
                  >
                    <Download className="w-4 h-4" />
                    {t('settings.exportBackup', 'Télécharger la sauvegarde JSON')}
                  </button>
                )}

                {canRestoreSettings && (
                  <>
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
                  </>
                )}
              </div>
            </div>
          )}

          {StorageRepository.isElectron && role === 'ADMIN' && canManageLicense && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-indigo-200 dark:border-indigo-900/60 p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
                    <CloudUpload className="w-4 h-4" />
                    {t('settings.centralMigrationTitle', 'Synchronisation Cloud Supabase & Migration Multi-Postes')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {t(
                      'settings.centralMigrationDesc',
                      'Migrez votre base SQLite locale existante vers Supabase ou votre serveur central en préservant tous les dossiers, comptes et pièces jointes (une sauvegarde locale automatique est créée avant toute opération).'
                    )}
                  </p>
                </div>

                {cloudSyncStatus && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                      cloudSyncStatus.provider === 'supabase' || cloudSyncStatus.provider === 'express'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>
                      {cloudSyncStatus.provider === 'supabase'
                        ? t('settings.supabaseModeConnected', 'Mode Cloud Supabase actif')
                        : cloudSyncStatus.provider === 'express'
                        ? t('settings.centralModeConnected', 'Mode Serveur Central actif')
                        : t('settings.centralModeLocal', 'Mode Local (Hors-ligne)')}
                    </span>
                  </span>
                )}
              </div>

              {cloudSyncStatus?.provider === 'supabase' && (
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold">
                      {t('settings.supabaseAlreadyConnected', 'Ce cabinet est connecté au cloud multi-postes Supabase.')}
                    </div>
                    <div dir="ltr" className="text-[11px] font-mono opacity-80 mt-0.5">
                      {cloudSyncStatus.backendHostname || cloudSyncStatus.backendUrl || 'Supabase Cloud'}
                      {cloudSyncStatus.configSource ? ` • ${cloudSyncStatus.configSource}` : ''}
                    </div>
                  </div>
                  {cloudSyncStatus.pendingCount > 0 && (
                    <span className="px-2 py-1 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 font-bold text-[11px]">
                      {cloudSyncStatus.pendingCount} {t('settings.centralPendingSyncCount', 'en attente')}
                    </span>
                  )}
                </div>
              )}

              {cloudSyncStatus?.provider === 'express' && cloudSyncStatus.backendUrl && !migExecuteResult && (
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold">
                      {t('settings.centralAlreadyConnected', 'Ce cabinet est déjà connecté au serveur central Express.')}
                    </div>
                    <div dir="ltr" className="text-[11px] font-mono opacity-80 mt-0.5">
                      {cloudSyncStatus.backendHostname || cloudSyncStatus.backendUrl}
                    </div>
                  </div>
                </div>
              )}

              {(!cloudSyncStatus || cloudSyncStatus.provider === 'local' || migExecuteResult) && (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setMigrationTarget('supabase')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        migrationTarget === 'supabase'
                          ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Supabase Cloud (Recommandé)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMigrationTarget('express')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        migrationTarget === 'express'
                          ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Serveur Central Express
                    </button>
                  </div>

                  {migrationTarget === 'supabase' ? (
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 flex items-start gap-2 text-xs text-blue-800 dark:text-blue-300">
                        <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Indiquez l’URL de votre projet Supabase (ex. https://xyzproject.supabase.co) et votre clé publique publishable / anon key.
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="text-xs">
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            URL du projet Supabase
                          </label>
                          <input
                            type="url"
                            dir="ltr"
                            value={supaUrl}
                            onChange={(e) => setSupaUrl(e.target.value)}
                            placeholder="https://xyzproject.supabase.co"
                            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono text-xs"
                          />
                        </div>
                        <div className="text-xs">
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Clé publique Supabase (Publishable Key)
                          </label>
                          <input
                            type="password"
                            dir="ltr"
                            value={supaKey}
                            onChange={(e) => setSupaKey(e.target.value)}
                            placeholder="eyJhbGciOi..."
                            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={migPreviewLoading || migExecuting}
                          onClick={handlePreviewSupabaseMigration}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {migPreviewLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
                          Prévisualiser la migration Supabase
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 flex items-start gap-2 text-xs text-indigo-800 dark:text-indigo-300">
                        <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Indiquez l’URL HTTPS de votre serveur central Express se terminant par /api/central (ex. https://central.votre-clinique.dz/api/central).
                        </span>
                      </div>
                      <div className="text-xs">
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          URL du serveur central Express
                        </label>
                        <input
                          type="url"
                          dir="ltr"
                          value={migBackendUrl}
                          onChange={(e) => setMigBackendUrl(e.target.value)}
                          placeholder="https://central.votre-clinique.dz/api/central"
                          className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={migPreviewLoading || migExecuting}
                          onClick={handlePreviewCentralMigration}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {migPreviewLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
                          Prévisualiser la migration Express
                        </button>
                      </div>
                    </div>
                  )}

                  {migPreviewError && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                      {migPreviewError}
                    </div>
                  )}

                  {migPreviewResult && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-3 text-xs">
                      {migPreviewResult.localSummary && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <div className="font-extrabold text-sm text-indigo-600" dir="ltr">
                              {migPreviewResult.localSummary.patientsCount}
                            </div>
                            <div className="text-[11px] text-slate-500">Patients</div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <div className="font-extrabold text-sm text-indigo-600" dir="ltr">
                              {migPreviewResult.localSummary.consultationsCount}
                            </div>
                            <div className="text-[11px] text-slate-500">Consultations</div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <div className="font-extrabold text-sm text-indigo-600" dir="ltr">
                              {migPreviewResult.localSummary.prescriptionsCount}
                            </div>
                            <div className="text-[11px] text-slate-500">Ordonnances</div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <div className="font-extrabold text-sm text-indigo-600" dir="ltr">
                              {migPreviewResult.localSummary.appointmentsCount}
                            </div>
                            <div className="text-[11px] text-slate-500">Rendez-vous</div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <div className="font-extrabold text-sm text-indigo-600" dir="ltr">
                              {migPreviewResult.localSummary.attachmentsCount}
                            </div>
                            <div className="text-[11px] text-slate-500">Imagerie</div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <div className="font-extrabold text-sm text-indigo-600" dir="ltr">
                              {migPreviewResult.localSummary.usersCount}
                            </div>
                            <div className="text-[11px] text-slate-500">Utilisateurs</div>
                          </div>
                        </div>
                      )}

                      {migPreviewResult.conflict && (
                        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold">
                          Conflit détecté : un cabinet existe déjà sur ce serveur distant pour cette clé de licence.
                        </div>
                      )}

                      {migPreviewResult.canMigrate && !migExecuteResult && (
                        <form
                          onSubmit={migrationTarget === 'supabase' ? handleExecuteSupabaseMigration : handleExecuteCentralMigration}
                          className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700"
                        >
                          <div className="font-bold text-slate-800 dark:text-slate-200">
                            Confirmation de l’administrateur pour lancer la migration
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                Identifiant administrateur
                              </label>
                              <input
                                type="text"
                                dir="ltr"
                                value={migAdminUsername}
                                onChange={(e) => setMigAdminUsername(e.target.value)}
                                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                Mot de passe administrateur
                              </label>
                              <input
                                type="password"
                                dir="ltr"
                                value={migAdminPassword}
                                onChange={(e) => setMigAdminPassword(e.target.value)}
                                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                              />
                            </div>
                          </div>

                          {migExecuteError && (
                            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold">
                              {migExecuteError}
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={migExecuting}
                            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            {migExecuting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
                            Lancer la migration définitive
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {migExecuteResult && (
                    <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 space-y-2">
                      <div className="font-extrabold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Migration vers le cloud terminée avec succès !</span>
                      </div>
                      <div className="text-[11px] space-y-1">
                        <div>
                          Comptes migrés : <strong>{migExecuteResult.migratedMembersCount ?? 0}</strong> · Pièces jointes transférées : <strong>{migExecuteResult.uploadedAttachmentsCount ?? 0}</strong>
                        </div>
                        {migExecuteResult.backupPath && (
                          <div dir="ltr" className="font-mono opacity-80 break-all">
                            Backup: {migExecuteResult.backupPath}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="mt-1 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Redémarrer la session en Mode Cloud
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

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

            {/* Call Sound & Vocal Announcement Settings */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-amber-500" />
                  {t('settings.callAudioTitle', 'Alertes Sonores & Appel Patient')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t(
                    'settings.callAudioDesc',
                    'Personnalisez le carillon de la salle d’attente et l’annonce vocale lors du clic sur « Appeler ».'
                  )}
                </p>
              </div>

              <label className={`flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 ${canEditSettings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t('settings.soundAlerts', "Activer l'alerte sonore lors de l'appel patient")}
                </span>
                <input
                  type="checkbox"
                  disabled={!canEditSettings}
                  checked={settings.soundAlertsEnabled ?? true}
                  onChange={(e) => updateClinicSettings({ soundAlertsEnabled: e.target.checked })}
                  className="w-4 h-4 accent-blue-600 rounded cursor-pointer disabled:cursor-not-allowed"
                />
              </label>

              <label className={`flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 ${canEditSettings ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t(
                    'settings.callVoiceAnnouncement',
                    'Annonce vocale au micro (numéro de ticket et patient)'
                  )}
                </span>
                <input
                  type="checkbox"
                  disabled={!canEditSettings}
                  checked={settings.callVoiceAnnouncement ?? true}
                  onChange={(e) => updateClinicSettings({ callVoiceAnnouncement: e.target.checked })}
                  className="w-4 h-4 accent-blue-600 rounded cursor-pointer disabled:cursor-not-allowed"
                />
              </label>

              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('settings.callChimeStyleLabel', 'Style du carillon d’appel')}
                  </label>
                  <select
                    disabled={!canEditSettings}
                    value={settings.callChimeStyle || 'hospital_pa'}
                    onChange={(e) =>
                      updateClinicSettings({ callChimeStyle: e.target.value as CallChimeStyle })
                    }
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <option value="hospital_pa">
                      {t('settings.chimeHospitalPa', 'Carillon Clinique PA (4 notes — Réaliste)')}
                    </option>
                    <option value="warm_bell">
                      {t('settings.chimeWarmBell', 'Mélodie Douce d’Accueil (Vibraphone)')}
                    </option>
                    <option value="reception_ding">
                      {t('settings.chimeReceptionDing', 'Ding-Dong Classique (2 notes)')}
                    </option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    playPatientCallSound({
                      ticketNumber: 'A-04',
                      patientName: language === 'ar' ? 'بن علي كريم' : 'Benali Karim',
                      language,
                      style: settings.callChimeStyle || 'hospital_pa',
                      announceVoice: settings.callVoiceAnnouncement ?? true,
                      soundEnabled: true,
                      callSignature: `test-${Date.now()}`,
                    })
                  }
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                  {t('settings.testCallSoundBtn', 'Tester le son d’appel')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Security & Offline Recovery */}
      {activeTab === 'security' && <SecuritySettingsCard />}
            </div>
          </div>
        );
      })()}
    </div>
  );
};

