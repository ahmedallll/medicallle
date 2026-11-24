import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  KeyRound,
  Download,
  Printer,
  Copy,
  Check,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Lock,
  Eye,
  EyeOff,
  History,
  FileText,
  Laptop,
  Ban,
} from 'lucide-react';
import { AuthService } from '../../services/authService';
import { useAuth } from '../../context/AuthContext';
import { useLicense } from '../../context/LicenseContext';
import { ClinicDevice } from '../../types/electron';
import { formatDateTime } from '../../utils/formatters';
import { useTranslation } from '../../i18n/LanguageContext';

export const SecuritySettingsCard: React.FC = () => {
  const { session, hasPermission, isSoloEdition, editionName } = useAuth();
  const { maxDevices } = useLicense();
  const { t, language, dir } = useTranslation();
  const canManageSecurity = hasPermission('security.manage');
  const canViewAudit = hasPermission('audit.view');
  const canViewDevices = hasPermission('devices.view');
  const canRevokeDevice = hasPermission('devices.revoke');
  const [codeStatus, setCodeStatus] = useState<{ hasActiveCode: boolean; createdAt: string | null } | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [devices, setDevices] = useState<ClinicDevice[]>([]);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);

  // Generation Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const fetchStatus = async () => {
    if (!session?.token || !canManageSecurity) return;
    setIsLoadingStatus(true);
    try {
      const res = await AuthService.getRecoveryCodeStatus(session.token);
      if (res.success) {
        setCodeStatus({
          hasActiveCode: Boolean(res.hasActiveCode),
          createdAt: res.createdAt || null,
        });
      }
    } catch {
      setCodeStatus({ hasActiveCode: false, createdAt: null });
    } finally {
      setIsLoadingStatus(false);
    }
  };

  const fetchLogs = async () => {
    if (!session?.token || !canViewAudit) return;
    setIsLoadingLogs(true);
    try {
      const res = await AuthService.getSecurityAuditLogs(session.token, 50);
      if (res.success && res.logs) {
        setAuditLogs(res.logs);
      }
    } catch {
      setAuditLogs([]);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const fetchDevices = async () => {
    if (!session?.token || !canViewDevices) return;
    setIsLoadingDevices(true);
    setDeviceError(null);
    try {
      const res = await AuthService.getClinicDevices(session.token);
      if (res.success && res.devices) {
        setDevices(res.devices);
      } else if (!res.success && res.error) {
        setDeviceError(res.error);
      }
    } catch {
      setDevices([]);
    } finally {
      setIsLoadingDevices(false);
    }
  };

  const handleRevokeDevice = async (device: ClinicDevice) => {
    if (!session?.token || !canRevokeDevice) return;
    const confirmMsg = language === 'ar'
      ? `هل تريد بالتأكيد إلغاء ترخيص الجهاز "${device.deviceName || device.deviceId}"؟ لن يتمكن هذا الجهاز من الوصول إلى بيانات العيادة.`
      : `Voulez-vous vraiment révoquer l'appareil "${device.deviceName || device.deviceId}" ? Il ne pourra plus accéder aux données du cabinet.`;
    if (!window.confirm(confirmMsg)) return;

    setDeviceNotice(null);
    setDeviceError(null);
    try {
      const res = await AuthService.revokeClinicDevice(session.token, device.deviceId);
      if (!res.success) {
        setDeviceError(res.error || (language === 'ar' ? 'فشل إلغاء ترخيص الجهاز.' : "Échec de la révocation de l'appareil."));
        return;
      }
      setDeviceNotice(
        language === 'ar'
          ? `تم إلغاء ترخيص الجهاز "${device.deviceName || device.deviceId}".`
          : `L'appareil "${device.deviceName || device.deviceId}" a été révoqué avec succès.`
      );
      await fetchDevices();
    } catch (err: any) {
      setDeviceError(err?.message || (language === 'ar' ? 'حدث خطأ أثناء إلغاء ترخيص الجهاز.' : "Erreur lors de la révocation de l'appareil."));
    }
  };

  useEffect(() => {
    if (canManageSecurity) fetchStatus();
    if (canViewAudit) fetchLogs();
    if (canViewDevices) fetchDevices();
  }, [session?.token, canManageSecurity, canViewAudit, canViewDevices]);

  const handleOpenModal = () => {
    if (!canManageSecurity) return;
    setIsModalOpen(true);
    setAdminPassword('');
    setShowPassword(false);
    setErrorMsg(null);
    setGeneratedCode(null);
    setCopiedCode(false);
  };

  const handleGenerateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.token || !adminPassword) return;

    setIsGenerating(true);
    setErrorMsg(null);

    try {
      const res = await AuthService.generateFirstRecoveryCode(session.token, adminPassword);
      if (!res.success) {
        setErrorMsg(res.error || (language === 'ar' ? 'كلمة مرور المشرف غير صحيحة.' : 'Mot de passe administrateur incorrect.'));
        setIsGenerating(false);
        return;
      }

      setGeneratedCode(res.recoveryCode || null);
      fetchStatus();
      fetchLogs();
    } catch (err: any) {
      setErrorMsg(err?.message || (language === 'ar' ? 'خطأ أثناء إنشاء رمز الاسترداد.' : 'Erreur lors de la génération du code de secours.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyCode = async () => {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 3000);
    } catch {}
  };

  const handleDownloadCode = () => {
    if (!generatedCode) return;
    const content = `=====================================================
MEDIFLOW DZ - CODE DE SECOURS ADMINISTRATEUR / رمز الاسترداد
=====================================================
Date d'émission : ${new Date().toLocaleString(language === 'ar' ? 'ar-DZ' : 'fr-FR')}
Cabinet : ${session?.displayName || 'Cabinet Médical'}
Compte Administrateur : @${session?.username || 'admin'}

CODE DE RÉCUPÉRATION D'URGENCE / رمز الاسترداد للطوارئ :
${generatedCode}

INSTRUCTIONS IMPORTANTES / تعليمات هامة :
- Ce code permet de réinitialiser le mot de passe administrateur
  en cas de perte ou d'oubli, sans aucune connexion Internet.
- Ce code est à USAGE UNIQUE. Une fois utilisé, il sera révoqué.
- Imprimez ce document ou conservez-le dans un endroit physique sécurisé
  (coffre-fort, dossier scellé du cabinet).
=====================================================`;

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mediflow-code-secours-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintCode = () => {
    if (!generatedCode || typeof document === 'undefined') return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html dir="${dir}">
        <head>
          <title>${t('security.title')} - MediFlow DZ</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 40px; color: #1e293b; }
            .card { border: 2px solid #0f172a; border-radius: 12px; padding: 32px; max-width: 600px; margin: 0 auto; }
            h1 { font-size: 20px; font-weight: 800; text-transform: uppercase; margin-bottom: 8px; color: #0f172a; }
            p { font-size: 13px; line-height: 1.5; color: #475569; }
            .code-box { font-family: monospace; font-size: 22px; font-weight: 800; letter-spacing: 2px; text-align: center; padding: 20px; background: #f1f5f9; border: 2px dashed #0284c7; border-radius: 8px; margin: 24px 0; color: #0369a1; direction: ltr; }
            .warning { font-size: 12px; background: #fffbeb; border-left: 4px solid #f59e0b; padding: 12px; margin-top: 20px; color: #92400e; }
            .meta { font-size: 11px; color: #64748b; margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 12px; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>MediFlow DZ — ${t('security.title')}</h1>
            <p>${t('security.emergencyNotice')}</p>
            <div class="code-box">${generatedCode}</div>
            <div class="warning">
              <strong>${language === 'ar' ? 'استخدام أحادي وآمن:' : 'Usage Unique & Sécurisé :'}</strong> ${language === 'ar' ? 'يتيح هذا الرمز استعادة الوصول للنظام دون إنترنت. يرجى الاحتفاظ بهذه الوثيقة في مكان آمن.' : 'Ce code permet de reprendre la main sur le système même en cas de panne réseau complète. Conservez cette fiche sous clé.'}
            </div>
            <div class="meta" dir="ltr">
              ${new Date().toLocaleString(language === 'ar' ? 'ar-DZ' : 'fr-FR')} | @${session?.username || 'admin'}
            </div>
          </div>
        </body>
      </html>
    `);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1000);
      }
    }, 100);
  };

  const getEventBadge = (type: string) => {
    switch (type) {
      case 'LOGIN_SUCCESS':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
            {language === 'ar' ? 'تسجيل دخول ناجح' : 'Connexion réussie'}
          </span>
        );
      case 'LOGIN_FAILED':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">
            {language === 'ar' ? 'فشل تسجيل الدخول' : 'Échec connexion'}
          </span>
        );
      case 'PASSWORD_CHANGED':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
            {language === 'ar' ? 'تغيير كلمة المرور' : 'Mot de passe changé'}
          </span>
        );
      case 'ADMIN_RESET_PASSWORD':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300">
            {language === 'ar' ? 'إعادة تعيين مؤقتة من المشرف' : 'Reset temporaire admin'}
          </span>
        );
      case 'ADMIN_RESET_FAILED_AUTH':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">
            {language === 'ar' ? 'فشل مصادقة المشرف' : 'Échec auth admin'}
          </span>
        );
      case 'EMERGENCY_RECOVERY_SUCCESS':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
            {language === 'ar' ? 'استرداد ناجح برمز الطوارئ' : 'Récupération secours réussie'}
          </span>
        );
      case 'EMERGENCY_RECOVERY_ATTEMPT_FAILED':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">
            {language === 'ar' ? 'فشل رمز الطوارئ' : 'Échec code secours'}
          </span>
        );
      case 'RECOVERY_CODE_GENERATED':
      case 'RECOVERY_CODE_REGENERATED':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300">
            {language === 'ar' ? 'توليد رمز استرداد جديد' : 'Code secours généré'}
          </span>
        );
      case 'EMAIL_RECOVERY_REQUEST':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300">
            {language === 'ar' ? 'طلب استرداد عبر البريد' : 'Demande email'}
          </span>
        );
      case 'EMAIL_RECOVERY_SUCCESS':
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
            {language === 'ar' ? 'نجاح استرداد البريد' : 'Reset email réussi'}
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded text-3xs font-bold bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300">
            {type}
          </span>
        );
    }
  };

  if (!canManageSecurity && !canViewAudit && !canViewDevices) {
    return (
      <div dir={dir} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
        <Lock className="w-7 h-7 text-rose-500 mx-auto" />
        <p className="text-xs text-slate-500">
          {language === 'ar' ? 'الوصول إلى إعدادات الأمان مقيد.' : 'Accès aux paramètres de sécurité restreint.'}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {/* Emergency Recovery Code Section */}
      {canManageSecurity && (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                {t('security.title')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t('security.emergencyNotice')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs transition-colors shrink-0 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>{codeStatus?.hasActiveCode ? (language === 'ar' ? 'إعادة توليد رمز الاسترداد' : 'Régénérer un code de secours') : t('security.generateBtn')}</span>
          </button>
        </div>

        {/* Status card */}
        <div className="p-4 rounded-xl border text-xs flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            {codeStatus?.hasActiveCode ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <div>
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                {codeStatus?.hasActiveCode
                  ? t('security.codeActive')
                  : t('security.noCode')}
              </p>
              <p className="text-2xs text-slate-500 dark:text-slate-400 mt-0.5">
                {codeStatus?.hasActiveCode && codeStatus.createdAt
                  ? `${language === 'ar' ? 'آخر إصدار: ' : 'Dernière émission : '}${formatDateTime(codeStatus.createdAt)}. ${language === 'ar' ? 'محفوظ بصيغة تجزئة مشفرة آمنة (scrypt).' : 'Stocké sous forme de condensat sécurisé (hachage salé scrypt).'}`
                  : (language === 'ar' ? 'لحماية العيادة من أي انقطاع أو فقدان للوصول، قم بتوليد رمز استرداد واحتفظ به في مكان آمن.' : 'Pour protéger le cabinet contre tout blocage, générez un code de secours et conservez-le en lieu sûr.')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchStatus}
            disabled={isLoadingStatus}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            title={language === 'ar' ? 'تحديث الحالة' : "Rafraîchir l'état"}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStatus ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
      )}

      {/* Authorized Devices Section (Available in both SOLO and CLINIC editions) */}
      {canViewDevices && (
      <div
        data-testid="security-devices-card"
        className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden"
      >
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <Laptop className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <span>{t('devices.sectionTitle', 'Appareils autorisés')}</span>
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px]">
                  {devices.filter((d) => d.status !== 'revoked').length}
                  {typeof maxDevices === 'number' && maxDevices > 0 ? ` / ${maxDevices}` : ''}
                </span>
              </h3>
              <p className="text-2xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isSoloEdition
                  ? t(
                      'devices.soloDescription',
                      `Édition ${editionName} : gérez les postes autorisés pour votre compte propriétaire.`
                    )
                  : t(
                      'devices.clinicDescription',
                      `Édition ${editionName} : surveillez et révoquez les postes autorisés du cabinet.`
                    )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchDevices}
            disabled={isLoadingDevices}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-2xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isLoadingDevices ? 'animate-spin' : ''}`} />
            <span>{t('common.refresh', 'Actualiser')}</span>
          </button>
        </div>

        {deviceError && (
          <div className="m-4 mb-0 p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl">
            {deviceError}
          </div>
        )}
        {deviceNotice && (
          <div className="m-4 mb-0 p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs rounded-xl">
            {deviceNotice}
          </div>
        )}

        {devices.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {language === 'ar' ? 'لا توجد أجهزة مسجلة حالياً.' : 'Aucun appareil enregistré actuellement.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-4 text-start">{language === 'ar' ? 'اسم الجهاز' : 'Poste / Appareil'}</th>
                  <th className="py-2.5 px-4 text-start">{language === 'ar' ? 'معرّف الجهاز' : 'Identifiant Matériel'}</th>
                  <th className="py-2.5 px-4 text-start">{language === 'ar' ? 'آخر نشاط' : 'Dernière activité'}</th>
                  <th className="py-2.5 px-4 text-start">{language === 'ar' ? 'الحالة' : 'Statut'}</th>
                  <th className="py-2.5 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {devices.map((device) => {
                  const isRevoked = device.status === 'revoked';
                  return (
                    <tr key={device.id || device.deviceId} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-2">
                          <Laptop className={`w-3.5 h-3.5 ${isRevoked ? 'text-rose-500' : 'text-blue-600'}`} />
                          <span>{device.deviceName || (language === 'ar' ? 'محطة عمل' : 'Poste de travail')}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-2xs text-slate-600 dark:text-slate-300">
                        <span dir="ltr">{device.deviceId}</span>
                      </td>
                      <td className="py-2.5 px-4 text-2xs text-slate-500">
                        <span dir="ltr">{device.lastActivityAt ? formatDateTime(device.lastActivityAt) : '—'}</span>
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold text-2xs border ${
                            isRevoked
                              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                          }`}
                        >
                          {isRevoked
                            ? (language === 'ar' ? 'ملغى / محظور' : 'Révoqué')
                            : (language === 'ar' ? 'مصرح به' : 'Actif')}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-end">
                        {!isRevoked ? (
                          canRevokeDevice ? (
                            <button
                              type="button"
                              onClick={() => handleRevokeDevice(device)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-2xs font-semibold transition-colors cursor-pointer"
                            >
                              <Ban className="w-3 h-3" />
                              <span>{language === 'ar' ? 'إلغاء الترخيص' : 'Révoquer'}</span>
                            </button>
                          ) : (
                            <span className="text-slate-400 text-2xs">{language === 'ar' ? 'عرض فقط' : 'Lecture seule'}</span>
                          )
                        ) : (
                          <span className="text-slate-400 text-2xs italic">{language === 'ar' ? 'تم إلغاء الترخيص' : 'Accès révoqué'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      {/* Security Audit Log Section */}
      {canViewAudit && (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              {t('security.auditTitle')} ({auditLogs.length})
            </h3>
          </div>

          <button
            type="button"
            onClick={fetchLogs}
            disabled={isLoadingLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-2xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isLoadingLogs ? 'animate-spin' : ''}`} />
            <span>{t('common.refresh', 'Actualiser')}</span>
          </button>
        </div>

        {auditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {t('security.noLogs')}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider sticky top-0">
                <tr>
                  <th className="py-2.5 px-4 text-start">{t('security.eventDate')}</th>
                  <th className="py-2.5 px-4 text-start">{t('security.eventType')}</th>
                  <th className="py-2.5 px-4 text-start">{t('security.eventUser')}</th>
                  <th className="py-2.5 px-4 text-start">{language === 'ar' ? 'التفاصيل / المصدر' : 'Détails / Origine'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 text-2xs text-slate-500 whitespace-nowrap font-mono" dir="ltr">
                      {log.created_at ? formatDateTime(log.created_at) : 'N/A'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {getEventBadge(log.event_type)}
                    </td>
                    <td className="py-2.5 px-4 text-2xs font-mono font-medium text-slate-800 dark:text-slate-200" dir="ltr">
                      {log.target_user_id || log.user_id || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-2xs text-slate-600 dark:text-slate-300">
                      {log.details || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      {/* Emergency Code Generation Modal */}
      {canManageSecurity && isModalOpen && (
        <div dir={dir} className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  {t('security.generateBtn')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {codeStatus?.hasActiveCode
                    ? (language === 'ar' ? 'استبدال رمز الاسترداد الحالي برمز جديد' : 'Remplacement du code de secours existant')
                    : (language === 'ar' ? 'إنشاء أول رمز استرداد للعيادة' : 'Création du premier code de secours du cabinet')}
                </p>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {!generatedCode ? (
              <form onSubmit={handleGenerateCode} className="space-y-4">
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-600" />
                    <span>{language === 'ar' ? 'هام: رمز للاستخدام الفردي لمرة واحدة' : 'Important : Code à usage unique'}</span>
                  </p>
                  <p className="text-amber-800/90 dark:text-amber-300/90">
                    {language === 'ar'
                      ? 'إذا كان هناك رمز استرداد سابق مسجل، فسيتم إبطاله فوراً. يجب طباعة الرمز الجديد أو حفظه في مكان آمن.'
                      : 'Si un ancien code de secours était enregistré, il sera immédiatement invalidé. Le nouveau code devra être imprimé ou conservé dans un endroit sécurisé.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('security.enterAdminPassword')} *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      placeholder={language === 'ar' ? 'كلمة مرور المشرف' : 'Mot de passe administrateur'}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      className="w-full px-3 py-2.5 pe-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500 focus:outline-none font-mono"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    disabled={isGenerating}
                    className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isGenerating || !adminPassword}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    {isGenerating ? (
                      language === 'ar' ? 'جاري التوليد...' : 'Génération...'
                    ) : (
                      <>
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{language === 'ar' ? 'توليد الرمز' : 'Générer le code'}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                  <div>
                    <p className="font-bold">{language === 'ar' ? 'تم إنشاء رمز الاسترداد بنجاح' : 'Nouveau code de secours généré'}</p>
                    <p className="mt-0.5 text-2xs opacity-90">
                      {language === 'ar' ? 'هذا الرمز هو الرمز الصالح الوحيد الآن لاستعادة حساب المشرف.' : 'Ce code est désormais le seul code valide pour la récupération du compte administrateur.'}
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-slate-900 text-white rounded-xl text-center space-y-2 border border-slate-800 shadow-inner">
                  <span className="text-3xs uppercase tracking-widest text-slate-400 font-bold">
                    {language === 'ar' ? 'رمز الاسترداد للطوارئ' : "Code de secours d'urgence"}
                  </span>
                  <p className="font-mono text-xl sm:text-2xl font-black tracking-widest text-amber-400 select-all" dir="ltr">
                    {generatedCode}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? t('security.copied') : t('security.copyCode')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCode}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t('security.downloadCode')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintCode}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{t('security.printCode')}</span>
                  </button>
                </div>

                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <p className="font-bold text-2xs uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    {language === 'ar' ? 'تنبيه أمني هام' : 'Avertissement de sécurité'}
                  </p>
                  <p className="text-2xs text-amber-800/90 dark:text-amber-200/90">
                    {language === 'ar' ? 'لن يتم عرض هذا الرمز مرة أخرى مطلقاً. يرجى التأكد من نسخه أو تحميله أو طباعته قبل الإغلاق.' : "Ce code ne sera plus jamais réaffiché. Assurez-vous de l'avoir noté, téléchargé ou imprimé avant de fermer."}
                  </p>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setIsModalOpen(false);
                      setGeneratedCode(null);
                    }}
                    className="px-5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    {language === 'ar' ? 'تم الحفظ وإغلاق النافذة' : "J'ai sauvegardé mon code (Fermer)"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
