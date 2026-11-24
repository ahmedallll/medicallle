/**
 * MediFlow DZ — First-Run Setup Wizard
 * Professional, fully responsive 4-step initialization wizard for newly installed clinics.
 * Step 1: Informations Cabinet
 * Step 2: Logo du cabinet (Optional with upload, preview, replace, delete, aspect ratio preservation)
 * Step 3: Compte Administrateur
 * Step 4: Confirmation & Initialisation
 */

import React, { useState, useRef } from 'react';
import { MediFlowLogo } from '../common/MediFlowLogo';
import { useTranslation } from '../../i18n/LanguageContext';
import { AuthService } from '../../services/authService';
import { CabinetLogoService } from '../../services/cabinetLogoService';
import { StorageRepository } from '../../services/storage';
import { useLicense } from '../../context/LicenseContext';
import { PaperSizeSelector } from '../common/PaperSizeSelector';
import { PaperSize, ProductEdition } from '../../types';
import { getEditionCommercialName, isSoloEdition as checkIsSoloEdition, normalizeProductEdition } from '../../config/brand';
import {
  DEFAULT_MEDICAL_DOCUMENT_PAPER_SIZE,
  DEFAULT_PRESCRIPTION_PAPER_SIZE,
} from '../../utils/printLayout';
import {
  DEFAULT_MEDICAL_SPECIALTY,
  CUSTOM_SPECIALTY_VALUE,
  CUSTOM_SPECIALTY_LABELS,
  MEDICAL_SPECIALTY_GROUPS,
  getSpecialtyDisplayLabel,
} from '../../constants/medicalSpecialties';
import {
  Building2,
  UserCheck,
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Lock,
  Mail,
  Phone,
  MapPin,
  Stethoscope,
  BadgeCheck,
  Image as ImageIcon,
  Upload,
  Trash2,
  FileText,
  Copy,
  Printer,
  Download,
  Check,
} from 'lucide-react';

interface FirstRunSetupWizardProps {
  onSetupCompleted: () => Promise<boolean | void> | boolean | void;
  licenseKey?: string;
  deviceId?: string;
  setupAuthorizationToken?: string;
  edition?: ProductEdition;
  maxDevices?: number | null;
}

const ALGERIAN_WILAYAS = [
  '01 - Adrar', '02 - Chlef', '03 - Laghouat', '04 - Oum El Bouaghi', '05 - Batna',
  '06 - Béjaïa', '07 - Biskra', '08 - Béchar', '09 - Blida', '10 - Bouira',
  '11 - Tamanrasset', '12 - Tébessa', '13 - Tlemcen', '14 - Tiaret', '15 - Tizi Ouzou',
  '16 - Alger', '17 - Djelfa', '18 - Jijel', '19 - Sétif', '20 - Saïda',
  '21 - Skikda', '22 - Sidi Bel Abbès', '23 - Annaba', '24 - Guelma', '25 - Constantine',
  '26 - Médéa', '27 - Mostaganem', '28 - M\'Sila', '29 - Mascara', '30 - Ouargla',
  '31 - Oran', '32 - El Bayadh', '33 - Illizi', '34 - Bordj Bou Arreridj', '35 - Boumerdès',
  '36 - El Tarf', '37 - Tindouf', '38 - Tissemsilt', '39 - El Oued', '40 - Khenchela',
  '41 - Souk Ahras', '42 - Tipaza', '43 - Mila', '44 - Aïn Defla', '45 - Naâma',
  '46 - Aïn Témouchent', '47 - Ghardaïa', '48 - Relizane', '49 - El M\'Ghair', '50 - El Meniaa',
  '51 - Ouled Djellal', '52 - Bordj Baji Mokhtar', '53 - Béni Abbès', '54 - Timimoun', '55 - Touggourt',
  '56 - Djanet', '57 - In Salah', '58 - In Guezzam'
];

export function FirstRunSetupWizard({
  onSetupCompleted,
  licenseKey: propLicenseKey,
  deviceId: propDeviceId,
  setupAuthorizationToken: propSetupToken,
  edition: propEdition,
  maxDevices: propMaxDevices,
}: FirstRunSetupWizardProps) {
  const { t, language, dir } = useTranslation();
  const { licenseData, edition: contextEdition, maxDevices: contextMaxDevices, deviceId: contextDeviceId, pendingSetupToken } = useLicense();
  const effectiveLicenseKey = propLicenseKey || licenseData?.licenseKey || '';
  const effectiveDeviceId = propDeviceId || contextDeviceId || '';
  const effectiveSetupToken = propSetupToken || pendingSetupToken || undefined;
  const effectiveEdition = normalizeProductEdition(propEdition ?? licenseData?.edition ?? contextEdition);
  const effectiveEditionName = getEditionCommercialName(effectiveEdition);
  const isSolo = checkIsSoloEdition(effectiveEdition);
  const effectiveMaxDevices = typeof propMaxDevices === 'number' ? propMaxDevices : contextMaxDevices;
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [error, setError] = useState<string | null>(null);
  const [partialRemoteSuccess, setPartialRemoteSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [emergencyRecoveryCode, setEmergencyRecoveryCode] = useState<string | null>(null);
  const [isAcknowledged, setIsAcknowledged] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  // Step 1: Cabinet Information
  const [clinicName, setClinicName] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [specialty, setSpecialty] = useState(DEFAULT_MEDICAL_SPECIALTY);
  const [isCustomSpecialty, setIsCustomSpecialty] = useState(false);
  const [customSpecialty, setCustomSpecialty] = useState('');
  const [wilaya, setWilaya] = useState('16 - Alger');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [prescriptionPaperSize, setPrescriptionPaperSize] = useState<PaperSize>(
    DEFAULT_PRESCRIPTION_PAPER_SIZE
  );
  const [medicalDocumentPaperSize, setMedicalDocumentPaperSize] = useState<PaperSize>(
    DEFAULT_MEDICAL_DOCUMENT_PAPER_SIZE
  );

  // Step 2: Cabinet Logo
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [logoFileName, setLogoFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 3: Administrator Account
  const [username, setUsername] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const validateStep1 = (): boolean => {
    setError(null);
    if (!clinicName.trim()) {
      setError(t('setup.missingClinic'));
      return false;
    }
    if (!doctorName.trim()) {
      setError(t('setup.missingDoctor'));
      return false;
    }
    if (!phone.trim()) {
      setError(t('setup.missingPhone'));
      return false;
    }
    return true;
  };

  const validateStep3 = (): boolean => {
    setError(null);
    if (!username.trim()) {
      setError(language === 'ar' ? 'يرجى إدخال اسم مستخدم المشرف.' : "Veuillez saisir le nom d'utilisateur administrateur.");
      return false;
    }
    if (!adminFullName.trim()) {
      setError(language === 'ar' ? 'يرجى إدخال الاسم الكامل للمشرف.' : "Veuillez saisir le nom complet de l'administrateur.");
      return false;
    }
    if (!password || password.length < 10) {
      setError(language === 'ar' ? 'يجب أن تحتوي كلمة المرور على 10 أحرف على الأقل.' : 'Le mot de passe doit contenir au moins 10 caractères.');
      return false;
    }
    if (password !== confirmPassword) {
      setError(language === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Les mots de passe ne correspondent pas.');
      return false;
    }
    return true;
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = await CabinetLogoService.validateLogoFile(file);
    if (!validation.valid || !validation.dataUrl) {
      setError(validation.error || (language === 'ar' ? 'ملف صورة غير صالح.' : 'Fichier image non valide.'));
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setLogoDataUrl(validation.dataUrl);
    setLogoFileName(file.name);
  };

  const handleRemoveLogo = () => {
    setLogoDataUrl(null);
    setLogoFileName(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleNextStep = () => {
    if (step === 1 && validateStep1()) {
      setStep(2);
    } else if (step === 2) {
      setError(null);
      setStep(3);
    } else if (step === 3 && validateStep3()) {
      setStep(4);
    }
  };

  const handlePreviousStep = () => {
    setError(null);
    if (step === 2) setStep(1);
    if (step === 3) setStep(2);
    if (step === 4) setStep(3);
  };

  const handleFinalSubmit = async () => {
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);

    try {
      let savedLogoPath: string | undefined = undefined;
      if (logoDataUrl) {
        const logoSaveRes = await CabinetLogoService.saveCabinetLogo(logoDataUrl, logoFileName || 'logo.png');
        if (logoSaveRes.success && logoSaveRes.logoUrl) {
          savedLogoPath = logoSaveRes.logoUrl;
        }
      }

      const res = await AuthService.setupInitialCabinet({
        clinic: {
          clinicName: clinicName.trim(),
          doctorName: doctorName.trim(),
          specialty: specialty.trim(),
          orderNumber: orderNumber.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          wilaya,
          logo: savedLogoPath,
          licenseKey: effectiveLicenseKey,
          prescriptionPaperSize,
          medicalDocumentPaperSize,
        },
        admin: {
          username: username.trim(),
          fullName: adminFullName.trim(),
          password,
        },
        licenseKey: effectiveLicenseKey,
        deviceId: effectiveDeviceId,
        deviceName: language === 'ar' ? 'الجهاز الرئيسي (المشرف)' : 'Poste Principal (Admin)',
        setupAuthorizationToken: effectiveSetupToken,
        resumePendingRemoteSetup: partialRemoteSuccess,
      });

      if (res.success) {
        setPartialRemoteSuccess(false);

        const initRes = await StorageRepository.init();
        if (initRes && initRes.success === false) {
          setError(
            initRes.error ||
              (language === 'ar'
                ? 'تعذر قراءة قاعدة البيانات المحلية SQLite بعد التهيئة.'
                : 'Impossible de charger la base SQLite locale après la configuration.')
          );
          return;
        }

        const existingSettings = StorageRepository.getSettings();
        const saveSettingsRes = await StorageRepository.saveSettings({
          ...existingSettings,
          clinicName: clinicName.trim(),
          doctorName: doctorName.trim(),
          specialty: specialty.trim(),
          orderNumber: orderNumber.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          wilaya,
          prescriptionPaperSize,
          medicalDocumentPaperSize,
          ...(savedLogoPath ? { logo: savedLogoPath } : {}),
        });

        if (!saveSettingsRes.success) {
          setError(
            saveSettingsRes.error ||
              (language === 'ar'
                ? 'تم إنشاء العيادة ولكن فشل حفظ الإعدادات محلياً.'
                : "La clinique a été créée mais la sauvegarde locale des paramètres a échoué.")
          );
          return;
        }

        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent('mediflow_settings_changed', { detail: StorageRepository.getSettings() }));
        }

        const setupVerification = await AuthService.checkSetupStatus();
        if (!setupVerification.isInitialized || !setupVerification.isSetupComplete) {
          setError(
            setupVerification.error ||
              (language === 'ar'
                ? 'لم تكتمل تهيئة قاعدة البيانات المحلية بعد. يرجى إعادة المحاولة.'
                : "La vérification finale de la base locale a échoué. Le cabinet n'est pas encore complètement initialisé.")
          );
          return;
        }

        if (res.emergencyRecoveryCode) {
          setEmergencyRecoveryCode(res.emergencyRecoveryCode);
          setStep(5);
        } else {
          const completed = await onSetupCompleted();
          if (completed === false) {
            setError(
              language === 'ar'
                ? 'تعذر تأكيد حالة التهيئة المحلية. يرجى المحاولة مرة أخرى.'
                : "Impossible de confirmer l'état d'initialisation locale. Veuillez réessayer."
            );
          }
        }
      } else {
        if (res.partialRemoteSuccess || res.remoteClinicCreated) {
          setPartialRemoteSuccess(true);
        }
        setError(
          res.error ||
            (language === 'ar'
              ? 'فشل الإعداد الأولي للعيادة.'
              : 'Échec de la configuration initiale du cabinet.')
        );
      }
    } catch (err: any) {
      setError(
        err?.message ||
          (language === 'ar'
            ? 'حدث خطأ غير متوقع أثناء إنشاء العيادة.'
            : 'Erreur inattendue lors de la création du cabinet.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompleteWizard = async () => {
    setError(null);
    const setupVerification = await AuthService.checkSetupStatus();
    if (!setupVerification.isInitialized || !setupVerification.isSetupComplete) {
      setError(
        setupVerification.error ||
          (language === 'ar'
            ? 'العيادة غير مهيأة بالكامل بعد في قاعدة البيانات المحلية.'
            : "La base locale n'est pas encore complètement initialisée.")
      );
      return;
    }
    const completed = await onSetupCompleted();
    if (completed === false) {
      setError(
        language === 'ar'
          ? 'تعذر إكمال التحقق من التهيئة المحلية.'
          : "Impossible de valider la finalisation de la configuration."
      );
    }
  };

  const handleCopyRecoveryCode = () => {
    if (!emergencyRecoveryCode) return;
    navigator.clipboard.writeText(emergencyRecoveryCode);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 3000);
  };

  const handleDownloadRecoveryCode = () => {
    if (!emergencyRecoveryCode) return;
    const isAr = language === 'ar';
    const content = isAr
      ? `=========================================\nMEDIFLOW DZ — رمز الطوارئ للمسؤول\n=========================================\nالعيادة: ${clinicName}\nالطبيب: ${doctorName}\nالمشرف: @${username} (${adminFullName})\nالتاريخ: ${new Date().toLocaleString('ar-DZ')}\n\nرمز الاسترداد لمرة واحدة:\n${emergencyRecoveryCode}\n\nهام: هذا الرمز صالح للاستخدام مرة واحدة فقط وسري للغاية.\nفي حال نسيان كلمة المرور، يسمح هذا الرمز بإعادة تعيين وصول المشرف دون الحاجة إلى اتصال بالإنترنت.\nاحتفظ بهذه الوثيقة في مكان آمن ومغلق.\n=========================================`
      : `=========================================\nMEDIFLOW DZ — CODE DE SECOURS ADMINISTRATEUR\n=========================================\nCabinet: ${clinicName}\nMédecin: ${doctorName}\nAdministrateur: @${username} (${adminFullName})\nDate: ${new Date().toLocaleString('fr-DZ')}\n\nCode de récupération unique:\n${emergencyRecoveryCode}\n\nIMPORTANT: Ce code est à usage unique et strictement confidentiel.\nEn cas d'oubli de mot de passe, ce code permettra de réinitialiser\nl'accès administrateur sans connexion internet.\nConservez ce document sous pli scellé ou dans un coffre-fort.\n=========================================`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mediflow-code-secours-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintRecoveryCode = () => {
    if (!emergencyRecoveryCode) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    const isAr = language === 'ar';
    printWindow.document.write(`
      <html dir="${dir}">
        <head>
          <title>${isAr ? 'بطاقة الطوارئ — MediFlow DZ' : 'Fiche de Secours — MediFlow DZ'}</title>
          <style>
            body { font-family: monospace; padding: 40px; text-align: center; }
            .box { border: 2px dashed #000; padding: 30px; margin: 30px auto; max-width: 500px; }
            .code { font-size: 24px; font-weight: bold; letter-spacing: 2px; margin: 20px 0; direction: ltr; }
          </style>
        </head>
        <body>
          <h2>${isAr ? 'MediFlow DZ — رمز الطوارئ للمسؤول' : 'MediFlow DZ — Code de Secours Administrateur'}</h2>
          <p>${isAr ? `العيادة: ${clinicName} — د. ${doctorName}` : `Cabinet: ${clinicName} — Dr. ${doctorName}`}</p>
          <div class="box">
            <p>${isAr ? 'رمز الاسترداد للطوارئ (لاستخدام واحد) :' : "Code de récupération d'urgence (Usage unique) :"}</p>
            <div class="code">${emergencyRecoveryCode}</div>
            <p>${isAr ? `الحساب : @${username}` : `Compte : @${username}`}</p>
            <p>${isAr ? `تم الإنشاء في ${new Date().toLocaleString('ar-DZ')}` : `Généré le ${new Date().toLocaleString('fr-DZ')}`}</p>
          </div>
          <p>${isAr ? 'وثيقة سرية للغاية. احتفظ بها في مكان آمن ومغلق.' : 'Document strictement confidentiel. Conservez-le sous pli fermé.'}</p>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  return (
    <div dir={dir} className="min-h-dvh medical-canvas-bg flex flex-col justify-between p-4 sm:p-6 lg:p-8 overflow-y-auto">
      {/* Top Header & Branding */}
      <header className="w-full max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 pb-6 pt-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <MediFlowLogo className="h-10 w-auto text-blue-600" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            data-testid="setup-edition-badge"
            className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full border ${
              isSolo
                ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
            }`}
          >
            <span>{effectiveEditionName}</span>
            {typeof effectiveMaxDevices === 'number' && effectiveMaxDevices > 0 && (
              <span className="font-mono text-[10px] opacity-80">({effectiveMaxDevices} PC)</span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
            <BadgeCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>{language === 'ar' ? 'التثبيت لأول مرة' : 'Première Installation'}</span>
          </div>
        </div>
      </header>

      {/* Main Form Container */}
      <main className="w-full max-w-4xl mx-auto my-6 flex-1 flex flex-col justify-center">
        {/* Progress Stepper Bar (4 Steps) */}
        <div className="mb-8">
          <div className="flex items-center justify-between max-w-2xl mx-auto">
            {/* Step 1 Indicator */}
            <div className="flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                  step >= 1
                    ? 'btn-brand-primary shadow-md shadow-blue-500/20 ring-4 ring-blue-100 dark:ring-blue-950'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
              >
                1
              </div>
              <span className="text-[11px] font-medium mt-1.5 text-slate-700 dark:text-slate-300 text-center">
                {language === 'ar' ? 'العيادة' : 'Cabinet'}
              </span>
            </div>

            <div className={`flex-1 h-1 mx-2 rounded transition-colors ${step >= 2 ? 'bg-gradient-to-r from-[#1265F4] to-[#087FCB]' : 'bg-slate-200 dark:bg-slate-800'}`} />

            {/* Step 2 Indicator (Logo) */}
            <div className="flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                  step >= 2
                    ? 'btn-brand-primary shadow-md shadow-blue-500/20 ring-4 ring-blue-100 dark:ring-blue-950'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
              >
                2
              </div>
              <span className="text-[11px] font-medium mt-1.5 text-slate-700 dark:text-slate-300 text-center">
                {language === 'ar' ? 'الشعار' : 'Logo'}
              </span>
            </div>

            <div className={`flex-1 h-1 mx-2 rounded transition-colors ${step >= 3 ? 'bg-gradient-to-r from-[#087FCB] to-[#08B89B]' : 'bg-slate-200 dark:bg-slate-800'}`} />

            {/* Step 3 Indicator (Admin) */}
            <div className="flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                  step >= 3
                    ? 'btn-brand-primary shadow-md shadow-blue-500/20 ring-4 ring-blue-100 dark:ring-blue-950'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
              >
                3
              </div>
              <span className="text-[11px] font-medium mt-1.5 text-slate-700 dark:text-slate-300 text-center">
                {language === 'ar' ? 'المشرف' : 'Admin'}
              </span>
            </div>

            <div className={`flex-1 h-1 mx-2 rounded transition-colors ${step >= 4 ? 'bg-gradient-to-r from-[#08B89B] to-[#10B981]' : 'bg-slate-200 dark:bg-slate-800'}`} />

            {/* Step 4 Indicator (Confirm) */}
            <div className="flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                  step === 4
                    ? 'btn-brand-primary shadow-md shadow-blue-500/20 ring-4 ring-blue-100 dark:ring-blue-950'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
              >
                4
              </div>
              <span className="text-[11px] font-medium mt-1.5 text-slate-700 dark:text-slate-300 text-center">
                {language === 'ar' ? 'التأكيد' : 'Confirmation'}
              </span>
            </div>
          </div>
        </div>

        {/* Partial Remote Success / Recovery Banner */}
        {partialRemoteSuccess && step === 4 && (
          <div
            data-testid="setup-partial-remote-banner"
            className="mb-4 p-4 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-xl text-amber-900 dark:text-amber-200 text-xs flex items-start gap-3 animate-fade-in"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1">
              <div className="font-bold">
                {language === 'ar'
                  ? 'تم تسجيل العيادة على الخادم، وتبقى إكمال التهيئة المحلية'
                  : 'Clinique enregistrée sur le serveur central — finalisation locale requise'}
              </div>
              <p>
                {language === 'ar'
                  ? 'تم إنشاء ملف عيادتك وحساب المشرف بنجاح على الخادم. تعذر إكمال تهيئة قاعدة البيانات المحلية SQLite. اضغط على إعادة المحاولة لاستكمال التهيئة المحلية دون إنشاء عيادة مكررة أو استهلاك تفعيل جديد للترخيص.'
                  : "Votre cabinet et votre compte administrateur ont bien été créés sur le serveur central, mais l'initialisation SQLite locale a échoué. Cliquez sur le bouton ci-dessous pour reprendre uniquement la finalisation locale sans recréer le cabinet ni consommer une autre activation."}
              </p>
            </div>
          </div>
        )}

        {/* Error Alert Display */}
        {error && (
          <div
            data-testid="setup-error-banner"
            className="mb-6 p-4 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 rounded-xl text-rose-700 dark:text-rose-300 text-sm flex items-start gap-3 animate-fade-in"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Step Cards */}
        <div className="med-card p-6 sm:p-8 rounded-2xl shadow-xl">
          {/* STEP 1: CABINET INFO */}
          {step === 1 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950 rounded-xl text-blue-600 dark:text-blue-400">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {language === 'ar' ? 'المرحلة 1 : هوية العيادة الطبية' : 'Étape 1 : Identité du Cabinet Médical'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {language === 'ar' ? 'أدخل البيانات الرسمية التي تظهر على الوصفات والشهادات الطبية.' : 'Renseignez les coordonnées officielles affichées sur les ordonnances et certificats.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.clinicName')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={clinicName}
                      onChange={(e) => setClinicName(e.target.value)}
                      placeholder={language === 'ar' ? 'مثال: عيادة الشفاء الطبية' : 'ex: Cabinet Médical Al-Shifa'}
                      className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.doctorName')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Stethoscope className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={doctorName}
                      onChange={(e) => setDoctorName(e.target.value)}
                      placeholder={language === 'ar' ? 'مثال: د. أحمد مرايمي' : 'ex: Dr. Ahmed Merami'}
                      className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.specialty', 'Spécialité médicale')}
                  </label>
                  <select
                    value={isCustomSpecialty ? CUSTOM_SPECIALTY_VALUE : specialty}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === CUSTOM_SPECIALTY_VALUE) {
                        setIsCustomSpecialty(true);
                        setSpecialty(customSpecialty);
                      } else {
                        setIsCustomSpecialty(false);
                        setSpecialty(val);
                      }
                    }}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                  >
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
                      value={customSpecialty}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomSpecialty(val);
                        setSpecialty(val);
                      }}
                      placeholder={
                        language === 'ar'
                          ? CUSTOM_SPECIALTY_LABELS.placeholderAr
                          : CUSTOM_SPECIALTY_LABELS.placeholderFr
                      }
                      className="w-full mt-2 px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{t('setup.wilaya', 'Wilaya')}</label>
                  <select
                    value={wilaya}
                    onChange={(e) => setWilaya(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                  >
                    {ALGERIAN_WILAYAS.map((w) => (
                      <option key={w} value={w}>{w}</option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{t('setup.address')}</label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={language === 'ar' ? 'مثال: 12 شارع ديدوش مراد، الجزائر' : 'ex: 12 Rue Didouche Mourad, Alger'}
                      className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.phone')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      dir="ltr"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0550 12 34 56"
                      className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.email')} ({t('common.optional')})
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                    <input
                      type="email"
                      dir="ltr"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="contact@cabinet.dz"
                      className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    />
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.orderNumber')} ({t('common.optional')})
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    placeholder="MD-16-8924"
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                  />
                </div>

                {/* Printing Preferences (A4 / A5 Paper Formats) */}
                <div className="md:col-span-2 pt-4 mt-2 border-t border-slate-100 dark:border-slate-800 space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {t('printFormat.setupSectionTitle', "Préférences d'impression (Formats papier)")}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t(
                        'printFormat.setupSectionDesc',
                        'Choisissez le format adapté à votre imprimante. Modifiable à tout moment dans les paramètres.'
                      )}
                    </p>
                  </div>

                  <div className="space-y-4">
                    <PaperSizeSelector
                      label={t('printFormat.prescriptionLabel', 'Format des ordonnances médicales')}
                      description={t(
                        'printFormat.prescriptionHint',
                        'Ordonnances médicales standard (A5 recommandé par défaut).'
                      )}
                      value={prescriptionPaperSize}
                      recommendedSize="A5"
                      onChange={setPrescriptionPaperSize}
                      compact
                      testIdPrefix="setup-prescription-paper"
                    />

                    <PaperSizeSelector
                      label={t(
                        'printFormat.medicalDocLabel',
                        'Format des certificats et autres documents médicaux'
                      )}
                      description={t(
                        'printFormat.medicalDocHint',
                        'Certificats, arrêts de travail, courriers confrères et demandes de bilans (A4 recommandé par défaut).'
                      )}
                      value={medicalDocumentPaperSize}
                      recommendedSize="A4"
                      onChange={setMedicalDocumentPaperSize}
                      compact
                      testIdPrefix="setup-document-paper"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: CABINET LOGO */}
          {step === 2 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950 rounded-xl text-blue-600 dark:text-blue-400">
                  <ImageIcon className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {language === 'ar' ? 'المرحلة 2 : ' : 'Étape 2 : '}{t('logo.title', 'Logo du cabinet')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('logo.setupDescription', 'Personnalisez vos ordonnances et documents médicaux avec le logo officiel de votre cabinet.')}
                  </p>
                </div>
              </div>

              {/* Hidden file input */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png, image/jpeg, image/jpg, image/webp, image/svg+xml"
                onChange={handleLogoFileChange}
                className="hidden"
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                {/* Upload & Action Area */}
                <div className="space-y-4">
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all flex flex-col items-center justify-center min-h-[190px] ${
                      logoDataUrl
                        ? 'border-blue-300 bg-blue-50/40 dark:bg-blue-950/20 dark:border-blue-900'
                        : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-400 bg-slate-50/50 dark:bg-slate-800/40'
                    }`}
                  >
                    {logoDataUrl ? (
                      <div className="space-y-3 w-full flex flex-col items-center">
                        <div className="p-3 bg-white dark:bg-slate-900 rounded-xl shadow-xs border border-slate-200 dark:border-slate-800 inline-flex items-center justify-center max-h-32 max-w-full">
                          <img
                            src={logoDataUrl}
                            alt={language === 'ar' ? 'معاينة الشعار' : 'Aperçu du logo'}
                            className="max-h-24 max-w-[220px] object-contain"
                          />
                        </div>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate max-w-xs">
                          {logoFileName || (language === 'ar' ? 'تم اختيار الشعار' : 'Logo sélectionné')}
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3">
                          <Upload className="w-6 h-6" />
                        </div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          {t('logo.choose', 'Choisir un logo')}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {language === 'ar' ? 'اسحب وأفلت أو انقر للاستعراض' : 'Glissez-déposez ou cliquez pour parcourir'}
                        </p>
                      </>
                    )}
                  </div>

                  {/* Buttons: Replace / Remove */}
                  {logoDataUrl && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex-1 py-2 px-3 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-blue-600" />
                        <span>{t('logo.change', 'Changer le logo')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="py-2 px-3 text-xs font-semibold rounded-xl border border-rose-200 dark:border-rose-900 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('logo.remove', 'Supprimer')}</span>
                      </button>
                    </div>
                  )}

                  {/* Format & Aspect Ratio Guidelines */}
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/80 text-2xs space-y-1 text-slate-600 dark:text-slate-400">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      {t('logo.supportedFormats', 'Formats acceptés : PNG, JPG, JPEG, WEBP, SVG (Max. 5 Mo).')}
                    </p>
                    <p>
                      {t('logo.aspectRatioNote', 'Les logos carrés, horizontaux ou verticaux sont acceptés avec conservation parfaite des proportions.')}
                    </p>
                    <p className="italic text-slate-500 pt-0.5">
                      {language === 'ar'
                        ? 'هذه المرحلة اختيارية. يمكنك تعديل الشعار في أي وقت من الإعدادات.'
                        : 'Cette étape est facultative. Vous pourrez modifier le logo à tout moment depuis les Paramètres.'}
                    </p>
                  </div>
                </div>

                {/* Print Preview Demonstration */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <span>{t('logo.previewPrint', 'Aperçu sur document imprimé')}</span>
                  </div>

                  <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 shadow-xs text-xs font-sans space-y-3">
                    <div className="border-b-2 border-blue-600 pb-3 flex items-center justify-center">
                      <div>
                        {logoDataUrl ? (
                          <img
                            src={logoDataUrl}
                            alt={language === 'ar' ? 'معاينة الشعار' : 'Logo preview'}
                            className="max-h-20 max-w-[240px] object-contain rounded-xs mx-auto"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mx-auto">
                            <Building2 className="w-8 h-8" />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-center py-2 text-2xs uppercase tracking-widest font-bold text-slate-700 dark:text-slate-300 border-b border-dashed border-slate-200 dark:border-slate-800">
                      {t('settings.rxHeaderTitle', 'Ordonnance Médicale')}
                    </div>

                    <div className="space-y-1 text-2xs text-slate-400 italic">
                      <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded w-3/4"></div>
                      <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded w-1/2"></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: ADMINISTRATOR ACCOUNT */}
          {step === 3 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950 rounded-xl text-blue-600 dark:text-blue-400">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {language === 'ar' ? 'المرحلة 3 : إنشاء حساب المشرف' : 'Étape 3 : Création du Compte Administrateur'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isSolo
                      ? (language === 'ar'
                        ? 'في إصدار MediFlow DZ SOLO، هذا الحساب هو الحساب الوحيد للطبيب / المالك.'
                        : "Dans l'édition MediFlow DZ SOLO, ce compte est l'unique compte propriétaire du cabinet.")
                      : (language === 'ar'
                        ? 'حدد بيانات الدخول لتأمين الوصول إلى التطبيق.'
                        : "Définissez vos identifiants pour sécuriser l'accès à l'application.")}
                  </p>
                </div>
              </div>

              {isSolo && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                  {language === 'ar'
                    ? 'إصدار SOLO: لا يشمل حسابات إضافية للموظفين. يمكن ترقيته لاحقاً إلى CLINIC دون فقدان أي بيانات.'
                    : 'Édition SOLO : compte unique sans comptes employés. Une mise à niveau vers CLINIC reste possible à tout moment sans perte de données.'}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.adminUsername')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <UserCheck className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      dir="ltr"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="admin_cabinet"
                      className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.adminFullName')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    placeholder={language === 'ar' ? 'مثال: د. أحمد مرايمي' : 'ex: Dr. Ahmed Merami'}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.adminPassword')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('setup.confirmPassword')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: CONFIRMATION */}
          {step === 4 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950 rounded-xl text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {language === 'ar' ? 'المرحلة 4 : تأكيد الإعدادات' : 'Étape 4 : Confirmation des Paramètres'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {language === 'ar' ? 'تحقق من معلوماتك قبل تهيئة العيادة.' : "Vérifiez vos informations avant d'initialiser le cabinet."}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Clinic Summary with Logo */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/80 space-y-2 text-xs">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-blue-600" />
                      <span>{language === 'ar' ? 'بيانات العيادة' : 'Coordonnées du Cabinet'}</span>
                    </div>
                    {logoDataUrl && (
                      <span className="text-2xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-200">
                        {language === 'ar' ? 'تم ضبط الشعار' : 'Logo configuré'}
                      </span>
                    )}
                  </div>

                  {logoDataUrl && (
                    <div className="mb-2 p-2 bg-white dark:bg-slate-900 rounded-lg inline-block border border-slate-200 dark:border-slate-700">
                      <img src={logoDataUrl} alt="Logo" className="h-10 w-auto object-contain" />
                    </div>
                  )}

                  <div><span className="text-slate-500">{t('setup.clinicName')}:</span> <strong className="text-slate-800 dark:text-slate-200">{clinicName}</strong></div>
                  <div><span className="text-slate-500">{t('setup.doctorName')}:</span> <strong className="text-slate-800 dark:text-slate-200">{doctorName}</strong></div>
                  <div><span className="text-slate-500">{t('setup.specialty')}:</span> <span className="text-slate-800 dark:text-slate-200">{getSpecialtyDisplayLabel(specialty, language) || (language === 'ar' ? 'غير محدد' : 'Non spécifiée')}</span></div>
                  <div><span className="text-slate-500">{t('setup.wilaya', 'Wilaya')}:</span> <span className="text-slate-800 dark:text-slate-200">{wilaya}</span></div>
                  <div><span className="text-slate-500">{t('setup.address')}:</span> <span className="text-slate-800 dark:text-slate-200">{address || (language === 'ar' ? 'غير محدد' : 'Non spécifiée')}</span></div>
                  <div><span className="text-slate-500">{t('setup.phone')}:</span> <span dir="ltr" className="text-slate-800 dark:text-slate-200">{phone}</span></div>
                  {email && <div><span className="text-slate-500">{t('setup.email')}:</span> <span dir="ltr" className="text-slate-800 dark:text-slate-200">{email}</span></div>}
                  {orderNumber && <div><span className="text-slate-500">{t('setup.orderNumber')}:</span> <span dir="ltr" className="text-slate-800 dark:text-slate-200">{orderNumber}</span></div>}
                </div>

                {/* Admin Account Summary */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/80 space-y-2 text-xs">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-3">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>{language === 'ar' ? 'حساب المشرف' : 'Compte Administrateur'}</span>
                  </div>
                  <div><span className="text-slate-500">{t('edition.commercialEditionLabel', 'Édition commerciale')}:</span> <strong className="text-slate-800 dark:text-slate-200">{effectiveEditionName}</strong></div>
                  <div><span className="text-slate-500">{t('setup.adminUsername')}:</span> <strong dir="ltr" className="text-slate-800 dark:text-slate-200">{username}</strong></div>
                  <div><span className="text-slate-500">{t('setup.adminFullName')}:</span> <span className="text-slate-800 dark:text-slate-200">{adminFullName}</span></div>
                  <div><span className="text-slate-500">{language === 'ar' ? 'الدور الممنوح:' : 'Rôle attribué:'}</span> <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px]">ADMIN</span></div>
                  <div><span className="text-slate-500">{t('auth.password')}:</span> <span className="text-slate-800 dark:text-slate-200">•••••••••••• ({language === 'ar' ? 'مشفر بتقنية scrypt' : 'sécurisé par scrypt'})</span></div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: EMERGENCY RECOVERY CODE ACKNOWLEDGEMENT */}
          {step === 5 && (
            <div className="space-y-6 animate-fade-in text-center max-w-xl mx-auto py-2">
              <div className="inline-flex items-center justify-center p-3.5 bg-amber-50 dark:bg-amber-950/80 rounded-2xl text-amber-600">
                <ShieldCheck className="w-10 h-10" />
              </div>

              <div className="space-y-1">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  {language === 'ar' ? 'رمز الطوارئ للمشرف (للاستخدام مرة واحدة)' : 'Code de secours administrateur (Usage unique)'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {language === 'ar'
                    ? 'تمت تهيئة عيادتك بنجاح. احتفظ بهذا الرمز الطارئ للاسترداد دون اتصال بالإنترنت.'
                    : "Votre cabinet a été initialisé avec succès. Conservez ce code d'urgence pour la récupération hors-ligne."}
                </p>
              </div>

              <div className="p-5 bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-300 dark:border-amber-800 rounded-2xl space-y-3">
                <div dir="ltr" className="text-2xl font-mono font-bold text-amber-900 dark:text-amber-100 tracking-wider select-all">
                  {emergencyRecoveryCode}
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  {language === 'ar' ? (
                    <>هذا الرمز هو وسيلتك <strong>الوحيدة</strong> لاسترداد صلاحية المشرف عند نسيان كلمة المرور دون اتصال بالإنترنت. لن يتم عرضه مجدداً أبداً.</>
                  ) : (
                    <>Ce code est votre <strong>SEUL</strong> moyen de récupérer l'accès administrateur en cas d'oubli de mot de passe sans connexion internet. Il ne sera plus jamais affiché.</>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleCopyRecoveryCode}
                  className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  {isCopied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{isCopied ? t('common.copied') : t('auth.copyCode')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadRecoveryCode}
                  className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{language === 'ar' ? 'تحميل (.txt)' : 'Télécharger (.txt)'}</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintRecoveryCode}
                  className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>{language === 'ar' ? 'طباعة البطاقة' : 'Imprimer la fiche'}</span>
                </button>
              </div>

              {/* Mandatory acknowledgement */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 text-start">
                <label className="flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isAcknowledged}
                    onChange={(e) => setIsAcknowledged(e.target.checked)}
                    className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <strong>{language === 'ar' ? 'إقرار إلزامي: ' : 'Attestation obligatoire : '}</strong>
                    {t('setup.acknowledgeCheck')}
                  </span>
                </label>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleCompleteWizard}
                  disabled={!isAcknowledged}
                  className="w-full py-3 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-40 transition-all cursor-pointer shadow-lg shadow-blue-500/20"
                >
                  {t('setup.finishBtn')}
                </button>
              </div>
            </div>
          )}

          {/* Navigation Buttons for steps 1-4 */}
          {step < 5 && (
            <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={handlePreviousStep}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                  <span>{language === 'ar' ? 'السابق' : 'Retour'}</span>
                </button>
              ) : <div />}

              {step === 2 && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      handleRemoveLogo();
                      setStep(3);
                    }}
                    className="px-4 py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {t('logo.ignoreForNow', 'Ignorer pour le moment')}
                  </button>
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl flex items-center gap-2 transition-all shadow-md shadow-blue-500/20 cursor-pointer"
                  >
                    <span>{t('logo.continue', 'Continuer')}</span>
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </button>
                </div>
              )}

              {step !== 2 && step < 4 && (
                <button
                  type="button"
                  onClick={handleNextStep}
                  className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl flex items-center gap-2 transition-all shadow-md shadow-blue-500/20 cursor-pointer"
                >
                  <span>{language === 'ar' ? 'المرحلة التالية' : 'Étape suivante'}</span>
                  <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                </button>
              )}

              {step === 4 && (
                <button
                  type="button"
                  onClick={handleFinalSubmit}
                  disabled={isSubmitting}
                  data-testid="setup-final-submit-btn"
                  className="px-8 py-2.5 text-xs font-bold text-white btn-brand-primary disabled:opacity-50 rounded-xl flex items-center gap-2 transition-all shadow-md shadow-emerald-500/20 cursor-pointer"
                >
                  {isSubmitting ? (
                    <span>{language === 'ar' ? 'جاري التهيئة...' : 'Initialisation en cours...'}</span>
                  ) : partialRemoteSuccess ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {language === 'ar'
                          ? 'إعادة محاولة التهيئة المحلية'
                          : 'Réessayer la finalisation locale'}
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{language === 'ar' ? 'تأكيد وتهيئة العيادة' : 'Confirmer et initialiser le cabinet'}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full max-w-4xl mx-auto pt-4 text-center text-xs text-slate-400 dark:text-slate-600">
        {language === 'ar'
          ? 'MediFlow DZ — حل متكامل لإدارة العيادات الطبية في الجزائر © 2026'
          : 'MediFlow DZ — Solution de gestion de cabinet médical en Algérie © 2026'}
      </footer>
    </div>
  );
}
