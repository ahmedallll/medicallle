/**
 * MediFlow DZ — Logiciel Professionnel de Gestion de Cabinet Médical
 * Conçu pour les médecins et secrétariats médicaux en Algérie.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AlertCircle, AlertTriangle, RefreshCw, X } from 'lucide-react';
import { StorageRepository } from './services/storage';
import { AuthService } from './services/authService';
import { Patient, Consultation } from './types';
import type { SyncStatusSnapshot } from './types/electron';
import { TopBar } from './components/common/TopBar';
import { Sidebar } from './components/common/Sidebar';
import { StartupSplashScreen } from './components/common/StartupSplashScreen';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { WorkspaceErrorBoundary } from './components/common/WorkspaceErrorBoundary';
import { LanguageProvider, useTranslation } from './i18n/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { ShortcutProvider, useShortcutContext } from './context/ShortcutContext';
import { LicenseProvider, useLicense } from './context/LicenseContext';
import { KeyboardShortcutsModal } from './components/common/KeyboardShortcutsModal';
import { CommandPaletteModal } from './components/common/CommandPaletteModal';

// Medical Views
import { DashboardView } from './components/dashboard/DashboardView';
import { PatientsView } from './components/patients/PatientsView';
import { ConsultationsView } from './components/consultations/ConsultationsView';
import { PrescriptionsView } from './components/prescriptions/PrescriptionsView';
import { MedicationsView } from './components/medications/MedicationsView';
import { AppointmentsView } from './components/appointments/AppointmentsView';
import { WaitingRoomView } from './components/waiting/WaitingRoomView';
import { MedicalDocumentsView } from './components/documents/MedicalDocumentsView';
import { BillingView } from './components/billing/BillingView';
import { StatisticsView } from './components/statistics/StatisticsView';
import { InternalMessagesView } from './components/messages/InternalMessagesView';
import { SettingsView } from './components/settings/SettingsView';
import { UsersView } from './components/users/UsersView';
import { AboutLicenseView } from './components/about/AboutLicenseView';
import { ArchivesView } from './components/archive/ArchivesView';

// Modals
import { PatientModal } from './components/patients/PatientModal';
import { PatientProfileModal } from './components/patients/PatientProfileModal';
import { ConsultationModal } from './components/consultations/ConsultationModal';
import { PrescriptionModal } from './components/prescriptions/PrescriptionModal';
import { AppointmentModal } from './components/appointments/AppointmentModal';
import { DocumentModal } from './components/documents/DocumentModal';
import { BillingModal } from './components/billing/BillingModal';
import { WaitingTvModal } from './components/waiting/WaitingTvModal';
import { AIAssistantModal } from './components/ai/AIAssistantModal';

import { AuthProvider, useAuth } from './context/AuthContext';
import { FirstRunSetupWizard } from './components/setup/FirstRunSetupWizard';
import { LoginView, LockScreenModal } from './components/auth/LoginView';
import { playPatientCallSound } from './utils/audio';

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <LicenseProvider>
            <ShortcutProvider>
              <AuthProvider>
                <AppBootGate />
              </AuthProvider>
            </ShortcutProvider>
          </LicenseProvider>
        </LanguageProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}

function AppBootGate() {
  const {
    isVerifying,
    isValid,
    licenseData,
    deviceId,
    activateKey,
    checkLicense,
    verifyError,
    isActivating,
    existingClinicActivation,
    isExistingClinicLicense,
    pendingSetupToken,
    clearExistingClinicActivation,
    clearLicense,
    clearLocalLicenseState,
  } = useLicense();
  const { t, setLanguage } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;
  const {
    isSetupComplete,
    isCheckingSetup,
    isAuthenticated,
    isLocked,
    refreshSetupStatus,
    applyAuthResult,
    clearLocalAuthState,
  } = useAuth();

  const [isStorageReady, setIsStorageReady] = useState(false);
  const [initStep, setInitStep] = useState<'initializing' | 'loading' | 'ready'>('initializing');
  const [initError, setInitError] = useState<string | null>(null);

  const startStorageInit = useCallback(() => {
    setInitError(null);
    setIsStorageReady(false);
    setInitStep('initializing');

    let mounted = true;
    StorageRepository.init((step) => {
      if (mounted) {
        setInitStep(step);
      }
    })
      .then(async (res) => {
        if (!mounted) return;
        if (!res.success || !res.data) {
          setInitError(res.error || tRef.current('app.dbInitError'));
          return;
        }

        const savedLanguage = res.data.settings?.language === 'ar' ? 'ar' : 'fr';
        await setLanguage(savedLanguage);

        if (mounted) {
          setIsStorageReady(true);
        }
      })
      .catch((error) => {
        if (mounted) {
          setInitError(error?.message || tRef.current('app.dataLoadError'));
        }
      });

    return () => {
      mounted = false;
    };
  }, [setLanguage]);

  useEffect(() => {
    const cleanup = startStorageInit();
    return cleanup;
  }, [startStorageInit]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const handleRevoked = () => {
      clearLocalAuthState();
      void refreshSetupStatus();
      void checkLicense();
    };
    window.addEventListener('mediflow_auth_revoked', handleRevoked);
    const unsubRemote = window.electronAPI?.onRemoteSyncUpdate?.((evt) => {
      if (evt?.type === 'device_revoked') {
        window.dispatchEvent(new CustomEvent('mediflow_auth_revoked'));
      }
    });
    return () => {
      window.removeEventListener('mediflow_auth_revoked', handleRevoked);
      if (typeof unsubRemote === 'function') unsubRemote();
    };
  }, [checkLicense, clearLocalAuthState, refreshSetupStatus]);

  const isBootstrapping = (!isStorageReady && !initError) || isVerifying || isCheckingSetup;

  if (isBootstrapping) {
    return (
      <StartupSplashScreen
        statusStep={initStep}
        error={null}
        onRetry={startStorageInit}
        isLicenseRequired={false}
      />
    );
  }

  if (initError) {
    return (
      <StartupSplashScreen
        statusStep={initStep}
        error={initError}
        onRetry={startStorageInit}
        isLicenseRequired={false}
      />
    );
  }

  const isPreviewMode = import.meta.env.VITE_LICENSE_SCREEN_PREVIEW === 'true' || import.meta.env.VITE_LICENSE_SCREEN_PREVIEW === '1';
  const effectiveIsValid = isPreviewMode ? false : isValid;
  const resolvedExistingClinic =
    existingClinicActivation ||
    (isExistingClinicLicense && !isSetupComplete
      ? {
          clinicName: licenseData?.clinic?.clinicName || 'Cabinet Médical',
          doctorName: licenseData?.clinic?.doctorName,
          licenseKey: licenseData?.licenseKey || '',
        }
      : null);

  // Show splash / activation when license is invalid OR when existing clinic employee login is required
  if (!effectiveIsValid || Boolean(resolvedExistingClinic) || (isExistingClinicLicense && !isSetupComplete)) {
    return (
      <StartupSplashScreen
        statusStep={'ready'}
        error={null}
        onRetry={() => {
          void checkLicense();
        }}
        isLicenseRequired={true}
        isActivating={isActivating}
        licenseError={verifyError}
        deviceId={deviceId}
        existingClinicActivation={resolvedExistingClinic}
        onCancelExistingClinicActivation={() => {
          void clearLicense();
        }}
        onResetLocalClinic={async (confirmation) => {
          const res = await AuthService.resetLocalClinicProfile(confirmation);
          if (res.success) {
            StorageRepository.clearClinicLocalState();
            clearLocalAuthState();
            clearLocalLicenseState();
            await refreshSetupStatus();
          }
          return res;
        }}
        onAuthorizeClinicDevice={async ({ username, password }) => {
          const res = await AuthService.authorizeClinicDevice({
            licenseKey: existingClinicActivation?.licenseKey || licenseData?.licenseKey || '',
            username,
            password,
            deviceId,
          });
          if (res.success) {
            if (res.databaseData) {
              StorageRepository.applySyncedDatabase(res.databaseData);
              if (res.databaseData.settings?.language) {
                const syncedLang = res.databaseData.settings.language === 'ar' ? 'ar' : 'fr';
                await setLanguage(syncedLang);
              }
            }
            await refreshSetupStatus();
            const authRes = applyAuthResult(res, username);
            if (!authRes.success) {
              return { success: false, error: authRes.error };
            }
            clearExistingClinicActivation();
            return { success: true };
          }
          return {
            success: false,
            isDifferentClinicConflict: Boolean((res as any).isDifferentClinicConflict),
            error: res.error,
          };
        }}
        onActivate={async (key) => {
          if (isPreviewMode) {
            await new Promise((r) => setTimeout(r, 800));
            return { success: true };
          }
          return activateKey(key);
        }}
      />
    );
  }

  if (!isSetupComplete && !isExistingClinicLicense) {
    return (
      <FirstRunSetupWizard
        onSetupCompleted={() => refreshSetupStatus()}
        licenseKey={licenseData?.licenseKey}
        deviceId={deviceId}
        setupAuthorizationToken={pendingSetupToken || undefined}
      />
    );
  }

  if (!isAuthenticated) {
    return <LoginView />;
  }

  return (
    <>
      <MainContent />
      {isLocked && <LockScreenModal />}
    </>
  );
}

function AccessDeniedView({ role }: { role: string }) {
  const { language } = useTranslation();
  return (
    <div className="flex flex-col items-center justify-center min-h-[360px] p-8 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs max-w-lg mx-auto my-12">
      <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-center justify-center text-rose-600 dark:text-rose-400 mb-4">
        <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
        </svg>
      </div>
      <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1.5">
        {language === 'ar' ? 'الدخول مقيد' : 'Accès Restreint'}
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mb-4 leading-relaxed">
        {language === 'ar'
          ? `رتبتك الحالية (${role}) لا تملك الصلاحيات المطلوبة للوصول إلى هذا القسم. يرجى التواصل مع مسؤول النظام.`
          : `Votre profil (${role}) ne dispose pas des droits d'accès nécessaires pour accéder à ce module.`}
      </p>
    </div>
  );
}

function MainContent() {
  const { role, session, isOfflineSession, logout, canAccessModule, hasPermission, syncSessionMember } = useAuth();
  const validModules = [
    'dashboard',
    'patients',
    'consultations',
    'prescriptions',
    'medications',
    'appointments',
    'waiting_room',
    'documents',
    'billing',
    'statistics',
    'messages',
    'archives',
    'settings',
    'users',
    'about_license',
  ];

  const [activeModule, setActiveModule] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('mediflow.activeModule');
      if (saved && validModules.includes(saved)) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'dashboard';
  });

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const { t, dir, language } = useTranslation();

  const notifyAccessDenied = useCallback(
    (msg?: string) => {
      setAccessNotice(
        msg ||
          (language === 'ar'
            ? 'لا تملك الصلاحية اللازمة لتنفيذ هذا الإجراء.'
            : "Vous ne disposez pas des droits nécessaires pour effectuer cette action.")
      );
    },
    [language]
  );

  useEffect(() => {
    if (!accessNotice) return;
    const timer = setTimeout(() => setAccessNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [accessNotice]);

  const handleSelectModule = useCallback(
    (targetModule: string) => {
      if (!canAccessModule(targetModule)) {
        notifyAccessDenied(
          language === 'ar'
            ? 'لا تملك الصلاحية للوصول إلى هذا القسم.'
            : "Vous n'avez pas l'autorisation d'accéder à ce module."
        );
        return;
      }
      setAccessNotice(null);
      setActiveModule(targetModule);
    },
    [canAccessModule, notifyAccessDenied, language]
  );

  useEffect(() => {
    if (!canAccessModule(activeModule)) {
      const fallback =
        ['dashboard', 'patients', 'about_license'].find((m) => canAccessModule(m)) || 'about_license';
      setActiveModule(fallback);
    }
  }, [canAccessModule, activeModule]);

  useEffect(() => {
    try {
      sessionStorage.setItem('mediflow.activeModule', activeModule);
    } catch {
      // ignore
    }
  }, [activeModule]);

  // Global modals state & coordination
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const [remoteSyncKey, setRemoteSyncKey] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot | null>(null);
  const isManualSyncingRef = useRef(false);
  const hasDispatchedRevocationRef = useRef(false);

  const handleManualSync = useCallback(async () => {
    if (!window.electronAPI?.reconnectAndSync || isManualSyncingRef.current) return;
    isManualSyncingRef.current = true;
    try {
      const res = await window.electronAPI.reconnectAndSync();
      if (res?.status) {
        setSyncStatus(res.status);
      } else if (window.electronAPI?.getClinicSyncStatus) {
        const latest = await window.electronAPI.getClinicSyncStatus();
        if (latest) setSyncStatus(latest);
      }
      if (res?.isRevoked) {
        window.dispatchEvent(new CustomEvent('mediflow_auth_revoked', { detail: { isRevoked: true, error: res.error } }));
        return;
      }
      if (res?.success) {
        const initRes = await StorageRepository.init();
        if (initRes?.success) {
          window.dispatchEvent(new CustomEvent('mediflow_settings_changed'));
          window.dispatchEvent(new CustomEvent('mediflow_data_imported'));
          setRemoteSyncKey((k) => k + 1);
          setDataRefreshKey((k) => k + 1);
        }
      }
    } catch {
      // ignore transient IPC error
    } finally {
      isManualSyncingRef.current = false;
    }
  }, []);

  const handleDismissRejectedItem = useCallback(async (id: number) => {
    try {
      const res = await window.electronAPI?.dismissRejectedSyncItem?.(id);
      if (res?.status) {
        setSyncStatus(res.status);
      } else if (window.electronAPI?.getClinicSyncStatus) {
        const latest = await window.electronAPI.getClinicSyncStatus();
        if (latest) setSyncStatus(latest);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    if (window.electronAPI?.getClinicSyncStatus) {
      void window.electronAPI.getClinicSyncStatus().then((snap) => {
        if (mounted && snap) {
          setSyncStatus(snap);
        }
      }).catch(() => {});
    }

    const unsubSync = window.electronAPI?.onSyncStatusChange?.((snap) => {
      if (!mounted || !snap) return;
      setSyncStatus(snap);
      if (snap.isRevoked && !hasDispatchedRevocationRef.current) {
        hasDispatchedRevocationRef.current = true;
        window.dispatchEvent(new CustomEvent('mediflow_auth_revoked', { detail: { isRevoked: true, error: snap.lastError } }));
      } else if (!snap.isRevoked) {
        hasDispatchedRevocationRef.current = false;
      }
    });

    const handleOnline = () => {
      void handleManualSync();
    };
    const handleOffline = () => {
      setSyncStatus((prev) =>
        prev && prev.isRemote
          ? { ...prev, online: false, status: 'offline' }
          : prev
      );
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const unsub = window.electronAPI?.onRemoteSyncUpdate?.((evt) => {
      if (evt?.type === 'device_revoked') {
        window.dispatchEvent(new CustomEvent('mediflow_auth_revoked', { detail: { isRevoked: true, error: evt?.error } }));
        return;
      }
      if (evt?.type === 'clinic_data') {
        void StorageRepository.init().then((res) => {
          if (res?.success) {
            window.dispatchEvent(new CustomEvent('mediflow_settings_changed'));
            window.dispatchEvent(new CustomEvent('mediflow_data_imported'));
            setRemoteSyncKey((k) => k + 1);
            setDataRefreshKey((k) => k + 1);
          }
        });
      }
    });
    return () => {
      mounted = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (typeof unsubSync === 'function') unsubSync();
      if (typeof unsub === 'function') unsub();
    };
  }, [handleManualSync]);

  useEffect(() => {
    if (!session?.userId) return;
    const match = StorageRepository.getUserAccounts().find((u) => u.id === session.userId);
    if (match) {
      syncSessionMember(match);
    }
  }, [remoteSyncKey, dataRefreshKey, session?.userId, syncSessionMember]);
  const [pendingQuickAction, setPendingQuickAction] = useState<
    'consultation' | 'appointment' | 'prescription' | 'document' | 'payment' | null
  >(null);
  const [patientModalNotice, setPatientModalNotice] = useState<string | undefined>(undefined);

  const [isPatientModalOpen, setIsPatientModalOpen] = useState(false);
  const [patientToEdit, setPatientToEdit] = useState<Patient | null>(null);

  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [profilePatientId, setProfilePatientId] = useState<string | null>(null);

  const [isConsultationModalOpen, setIsConsultationModalOpen] = useState(false);
  const [consultationPatientId, setConsultationPatientId] = useState<string | undefined>(undefined);
  const [consultationToEdit, setConsultationToEdit] = useState<Consultation | null>(null);

  const [isPrescriptionModalOpen, setIsPrescriptionModalOpen] = useState(false);
  const [prescriptionPatientId, setPrescriptionPatientId] = useState<string | undefined>(undefined);

  const [isAppointmentModalOpen, setIsAppointmentModalOpen] = useState(false);

  const [isDocumentModalOpen, setIsDocumentModalOpen] = useState(false);
  const [documentPatientId, setDocumentPatientId] = useState<string | undefined>(undefined);

  const [isBillingModalOpen, setIsBillingModalOpen] = useState(false);
  const [billingPatientId, setBillingPatientId] = useState<string | undefined>(undefined);

  const [isTvModalOpen, setIsTvModalOpen] = useState(false);
  const [isAiAssistantOpen, setIsAiAssistantOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  const closeAllModals = useCallback(() => {
    setIsPatientModalOpen(false);
    setPatientToEdit(null);
    setIsProfileModalOpen(false);
    setProfilePatientId(null);
    setIsConsultationModalOpen(false);
    setConsultationPatientId(undefined);
    setConsultationToEdit(null);
    setIsPrescriptionModalOpen(false);
    setPrescriptionPatientId(undefined);
    setIsAppointmentModalOpen(false);
    setIsDocumentModalOpen(false);
    setDocumentPatientId(undefined);
    setIsBillingModalOpen(false);
    setBillingPatientId(undefined);
    setIsTvModalOpen(false);
    setIsAiAssistantOpen(false);
    setIsCommandPaletteOpen(false);
    setPendingQuickAction(null);
    setPatientModalNotice(undefined);
  }, []);

  const { registerManyShortcuts, isHelpModalOpen, setIsHelpModalOpen } = useShortcutContext();

  // Modal handlers (RBAC-enforced)
  const handleOpenNewPatient = useCallback(() => {
    if (!hasPermission('patients.create')) {
      notifyAccessDenied();
      return;
    }
    closeAllModals();
    setPatientToEdit(null);
    setPatientModalNotice(undefined);
    setIsPatientModalOpen(true);
  }, [closeAllModals, hasPermission, notifyAccessDenied]);

  const handleEditPatient = useCallback(
    (patient: Patient) => {
      if (!hasPermission('patients.edit')) {
        notifyAccessDenied();
        return;
      }
      closeAllModals();
      setPatientToEdit(patient);
      setPatientModalNotice(undefined);
      setIsPatientModalOpen(true);
    },
    [closeAllModals, hasPermission, notifyAccessDenied]
  );

  const checkPatientsAndRun = useCallback(
    (action: 'consultation' | 'appointment' | 'prescription' | 'document' | 'payment', runAction: (patientId?: string) => void) => {
      closeAllModals();
      const patients = StorageRepository.getPatients();
      if (patients.length === 0) {
        setPendingQuickAction(action);
        setPatientModalNotice(t('app.createPatientWorkflowNotice'));
        setPatientToEdit(null);
        setIsPatientModalOpen(true);
      } else {
        runAction();
      }
    },
    [closeAllModals, t]
  );

  const handleSavePatient = useCallback(
    async (data: Omit<Patient, 'id' | 'reference' | 'createdAt' | 'updatedAt'>) => {
      let res;
      if (patientToEdit) {
        res = await StorageRepository.updatePatient(patientToEdit.id, data);
      } else {
        res = await StorageRepository.addPatient(data);
      }

      if (!res.success || !res.data) {
        throw new Error(res.error || t('app.patientSaveError'));
      }

      const newPatient = res.data;
      setIsPatientModalOpen(false);
      setPatientToEdit(null);
      setPatientModalNotice(undefined);
      setDataRefreshKey((k) => k + 1);

      if (pendingQuickAction) {
        const action = pendingQuickAction;
        setPendingQuickAction(null);
        if (action === 'consultation') {
          setConsultationPatientId(newPatient.id);
          setConsultationToEdit(null);
          setIsConsultationModalOpen(true);
        } else if (action === 'appointment') {
          setIsAppointmentModalOpen(true);
        } else if (action === 'prescription') {
          setPrescriptionPatientId(newPatient.id);
          setIsPrescriptionModalOpen(true);
        } else if (action === 'document') {
          setDocumentPatientId(newPatient.id);
          setIsDocumentModalOpen(true);
        } else if (action === 'payment') {
          setBillingPatientId(newPatient.id);
          setIsBillingModalOpen(true);
        }
      }
    },
    [patientToEdit, pendingQuickAction]
  );

  const handleOpenPatientProfile = useCallback((patientId: string) => {
    closeAllModals();
    setProfilePatientId(patientId);
    setIsProfileModalOpen(true);
  }, [closeAllModals]);

  const handleOpenNewConsultation = useCallback(
    (patientId?: string | any) => {
      if (!hasPermission('consultations.create')) {
        notifyAccessDenied();
        return;
      }
      setIsProfileModalOpen(false);
      setProfilePatientId(null);
      const validPatientId = typeof patientId === 'string' && patientId.trim().length > 0 ? patientId : undefined;
      if (validPatientId) {
        closeAllModals();
        setConsultationPatientId(validPatientId);
        setConsultationToEdit(null);
        setIsConsultationModalOpen(true);
      } else {
        checkPatientsAndRun('consultation', (pid) => {
          setConsultationPatientId(pid);
          setConsultationToEdit(null);
          setIsConsultationModalOpen(true);
        });
      }
    },
    [closeAllModals, checkPatientsAndRun, hasPermission, notifyAccessDenied]
  );

  const handleSaveConsultation = useCallback(
    async (data: Omit<Consultation, 'id' | 'reference' | 'createdAt' | 'updatedAt'>) => {
      let res;
      if (consultationToEdit) {
        res = await StorageRepository.updateConsultation(consultationToEdit.id, data);
      } else {
        res = await StorageRepository.addConsultation(data);
      }

      if (!res.success) {
        throw new Error(res.error || t('app.consultationSaveError'));
      }

      setIsConsultationModalOpen(false);
      setConsultationToEdit(null);
      setDataRefreshKey((k) => k + 1);
    },
    [consultationToEdit, t]
  );

  const handleOpenNewPrescription = useCallback(
    (patientId?: string) => {
      if (!hasPermission('prescriptions.create')) {
        notifyAccessDenied(t('app.doctorOnlyRxCreate'));
        return;
      }
      if (patientId) {
        closeAllModals();
        setPrescriptionPatientId(patientId);
        setIsPrescriptionModalOpen(true);
      } else {
        checkPatientsAndRun('prescription', (pid) => {
          setPrescriptionPatientId(pid);
          setIsPrescriptionModalOpen(true);
        });
      }
    },
    [closeAllModals, checkPatientsAndRun, hasPermission, notifyAccessDenied, t]
  );

  const handleOpenNewAppointment = useCallback(() => {
    if (!hasPermission('appointments.create')) {
      notifyAccessDenied();
      return;
    }
    closeAllModals();
    setIsAppointmentModalOpen(true);
  }, [closeAllModals, hasPermission, notifyAccessDenied]);

  const handleOpenNewDocument = useCallback(
    (patientId?: string) => {
      if (!hasPermission('medical_documents.create')) {
        notifyAccessDenied();
        return;
      }
      if (patientId) {
        closeAllModals();
        setDocumentPatientId(patientId);
        setIsDocumentModalOpen(true);
      } else {
        checkPatientsAndRun('document', (pid) => {
          setDocumentPatientId(pid);
          setIsDocumentModalOpen(true);
        });
      }
    },
    [closeAllModals, checkPatientsAndRun, hasPermission, notifyAccessDenied]
  );

  const handleOpenNewPayment = useCallback(
    (patientId?: string) => {
      if (!hasPermission('billing.create')) {
        notifyAccessDenied();
        return;
      }
      if (patientId) {
        closeAllModals();
        setBillingPatientId(patientId);
        setIsBillingModalOpen(true);
      } else {
        checkPatientsAndRun('payment', (pid) => {
          setBillingPatientId(pid);
          setIsBillingModalOpen(true);
        });
      }
    },
    [closeAllModals, checkPatientsAndRun, hasPermission, notifyAccessDenied]
  );

  const handleQuickAction = useCallback((action: 'patient' | 'consultation' | 'appointment' | 'prescription' | 'document' | 'payment', patientId?: string) => {
    switch (action) {
      case 'patient':
        handleOpenNewPatient();
        break;
      case 'consultation':
        if (patientId) {
          closeAllModals();
          setConsultationPatientId(patientId);
          setConsultationToEdit(null);
          setIsConsultationModalOpen(true);
        } else {
          checkPatientsAndRun('consultation', (pid) => handleOpenNewConsultation(pid));
        }
        break;
      case 'appointment':
        handleOpenNewAppointment();
        break;
      case 'prescription':
        if (patientId) {
          closeAllModals();
          setPrescriptionPatientId(patientId);
          setIsPrescriptionModalOpen(true);
        } else {
          checkPatientsAndRun('prescription', (pid) => handleOpenNewPrescription(pid));
        }
        break;
      case 'document':
        if (patientId) {
          closeAllModals();
          setDocumentPatientId(patientId);
          setIsDocumentModalOpen(true);
        } else {
          checkPatientsAndRun('document', (pid) => handleOpenNewDocument(pid));
        }
        break;
      case 'payment':
        if (patientId) {
          closeAllModals();
          setBillingPatientId(patientId);
          setIsBillingModalOpen(true);
        } else {
          checkPatientsAndRun('payment', (pid) => handleOpenNewPayment(pid));
        }
        break;
    }
  }, [handleOpenNewPatient, handleOpenNewConsultation, handleOpenNewAppointment, handleOpenNewPrescription, handleOpenNewDocument, handleOpenNewPayment, checkPatientsAndRun, closeAllModals]);

  // Centralized MediFlow DZ Keyboard Shortcuts Registration
  useEffect(() => {
    const unregister = registerManyShortcuts([
      // General Utility
      {
        id: 'general.command_palette',
        key: 'Ctrl+K',
        label: t('shortcuts.commandPalette'),
        category: 'general',
        action: () => setIsCommandPaletteOpen(true),
        context: 'global',
      },
      {
        id: 'general.help',
        key: 'F1',
        label: t('shortcuts.helpShortcuts'),
        category: 'general',
        action: () => setIsHelpModalOpen(true),
        context: 'global',
        allowInInput: false,
      },
      {
        id: 'help_question',
        key: '?',
        label: t('shortcuts.helpShortcuts'),
        category: 'general',
        action: () => setIsHelpModalOpen(true),
        context: 'global',
        allowInInput: false,
      },
      {
        id: 'general.search_patients',
        key: 'F2',
        label: t('shortcuts.searchPatient'),
        category: 'general',
        action: () => {
          if (!hasPermission('patients.view')) {
            notifyAccessDenied();
            return;
          }
          const searchInput = document.getElementById('global-patient-search-input') as HTMLInputElement | null;
          if (searchInput) {
            searchInput.focus();
            searchInput.select();
          }
        },
        context: 'global',
        allowInInput: false,
      },

      // Navigation Shortcuts (Ctrl + Alt + [Letter])
      {
        id: 'nav.dashboard',
        key: 'Ctrl+Alt+D',
        label: t('nav.dashboard'),
        category: 'navigation',
        action: () => handleSelectModule('dashboard'),
        context: 'global',
      },
      {
        id: 'nav.patients',
        key: 'Ctrl+Alt+P',
        label: t('nav.patients'),
        category: 'navigation',
        action: () => handleSelectModule('patients'),
        context: 'global',
      },
      {
        id: 'nav.consultations',
        key: 'Ctrl+Alt+C',
        label: t('nav.consultations'),
        category: 'navigation',
        action: () => handleSelectModule('consultations'),
        context: 'global',
      },
      {
        id: 'nav.appointments',
        key: 'Ctrl+Alt+R',
        label: t('nav.appointments'),
        category: 'navigation',
        action: () => handleSelectModule('appointments'),
        context: 'global',
      },
      {
        id: 'nav.waiting_room',
        key: 'Ctrl+Alt+W',
        label: t('nav.waitingRoom'),
        category: 'navigation',
        action: () => handleSelectModule('waiting_room'),
        context: 'global',
      },
      {
        id: 'nav.prescriptions',
        key: 'Ctrl+Alt+O',
        label: t('nav.prescriptions'),
        category: 'navigation',
        action: () => handleSelectModule('prescriptions'),
        context: 'global',
      },
      {
        id: 'nav.medications',
        key: 'Ctrl+Alt+E',
        label: t('nav.medications'),
        category: 'navigation',
        action: () => handleSelectModule('medications'),
        context: 'global',
      },
      {
        id: 'nav.documents',
        key: 'Ctrl+Alt+M',
        label: t('nav.documents'),
        category: 'navigation',
        action: () => handleSelectModule('documents'),
        context: 'global',
      },
      {
        id: 'nav.billing',
        key: 'Ctrl+Alt+F',
        label: t('nav.billing'),
        category: 'navigation',
        action: () => handleSelectModule('billing'),
        context: 'global',
      },
      {
        id: 'nav.statistics',
        key: 'Ctrl+Alt+S',
        label: t('nav.statistics'),
        category: 'navigation',
        action: () => handleSelectModule('statistics'),
        context: 'global',
      },
      {
        id: 'nav.messages',
        key: 'Ctrl+Alt+I',
        label: t('nav.messages'),
        category: 'navigation',
        action: () => handleSelectModule('messages'),
        context: 'global',
      },
      {
        id: 'nav.archives',
        key: 'Ctrl+Alt+A',
        label: t('nav.archives'),
        category: 'navigation',
        action: () => handleSelectModule('archives'),
        context: 'global',
      },
      {
        id: 'nav.settings',
        key: 'Ctrl+Alt+G',
        label: t('nav.settings'),
        category: 'navigation',
        action: () => handleSelectModule('settings'),
        context: 'global',
      },
      {
        id: 'nav.users',
        key: 'Ctrl+Alt+U',
        label: t('nav.users'),
        category: 'navigation',
        action: () => handleSelectModule('users'),
        context: 'global',
      },

      // Contextual Creation Shortcuts:
      // When Alt+N is pressed, execute creation based on current active module
      {
        id: 'action.contextual_create',
        key: 'Alt+N',
        label: t('shortcuts.contextualCreate'),
        category: 'actions',
        action: () => {
          if (activeModule === 'patients') {
            handleOpenNewPatient();
          } else if (activeModule === 'consultations') {
            handleOpenNewConsultation();
          } else if (activeModule === 'appointments') {
            handleOpenNewAppointment();
          } else if (activeModule === 'prescriptions') {
            handleOpenNewPrescription();
          } else if (activeModule === 'documents') {
            handleOpenNewDocument();
          } else if (activeModule === 'billing') {
            handleOpenNewPayment();
          } else {
            handleOpenNewPatient();
          }
        },
        context: 'global',
      },

      // Direct creation shortcuts
      {
        id: 'action.new_patient',
        key: 'Alt+P',
        label: t('shortcuts.newPatient'),
        category: 'actions',
        action: () => handleOpenNewPatient(),
        context: 'global',
      },
      {
        id: 'action.new_consultation',
        key: 'Alt+C',
        label: t('shortcuts.newConsultation'),
        category: 'actions',
        action: () => handleOpenNewConsultation(),
        context: 'global',
      },
      {
        id: 'action.new_appointment',
        key: 'Alt+R',
        label: t('shortcuts.newAppointment'),
        category: 'actions',
        action: () => handleOpenNewAppointment(),
        context: 'global',
      },
      {
        id: 'action.new_prescription',
        key: 'Alt+O',
        label: t('shortcuts.newPrescription'),
        category: 'actions',
        action: () => handleOpenNewPrescription(),
        context: 'global',
      },
      {
        id: 'action.call_next',
        key: 'Ctrl+Alt+Space',
        label: t('shortcuts.callNext'),
        category: 'actions',
        action: async () => {
          if (!hasPermission('waiting_room.manage')) {
            notifyAccessDenied();
            return;
          }
          const res = await StorageRepository.callNextPatient();
          if (res.success && res.data) {
            const clinicSettings = StorageRepository.getSettings();
            if (clinicSettings.soundAlertsEnabled !== false) {
              const allPatients = StorageRepository.getDatabase().patients;
              const p = allPatients.find((pt) => pt.id === res.data!.patientId);
              const displayName = p
                ? `${p.lastName} ${p.firstName}`.trim()
                : res.data.patientName?.trim() || undefined;
              playPatientCallSound({
                ticketNumber: res.data.ticketNumber,
                patientName: displayName,
                language: clinicSettings.language === 'ar' ? 'ar' : 'fr',
                style: clinicSettings.callChimeStyle || 'hospital_pa',
                announceVoice: clinicSettings.callVoiceAnnouncement ?? true,
                soundEnabled: true,
                callSignature: `${res.data.id}:${res.data.calledAt || ''}`,
              });
            }
            setDataRefreshKey((k) => k + 1);
          }
        },
        context: 'global',
      },
    ]);
    return unregister;
  }, [
    registerManyShortcuts,
    setIsHelpModalOpen,
    handleSelectModule,
    handleOpenNewPatient,
    handleOpenNewConsultation,
    handleOpenNewAppointment,
    handleOpenNewPrescription,
    handleOpenNewDocument,
    handleOpenNewPayment,
    hasPermission,
    notifyAccessDenied,
    activeModule,
    t,
  ]);

  return (
    <div
      dir={dir}
      className="h-screen w-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans antialiased relative selection:bg-blue-600 selection:text-white"
    >
      {!StorageRepository.isElectron && (
        <div className="bg-amber-500 text-slate-950 font-bold px-4 py-1.5 text-center text-xs flex items-center justify-center gap-2 shadow-xs shrink-0 z-40">
          <span className="bg-slate-950 text-white text-[10px] uppercase px-1.5 py-0.5 rounded font-mono">DEMO MODE</span>
          <span>{t('app.demoModeBanner', "Mode démonstration web interactif (Navigateur). Pour la gestion médicale réelle hors-ligne, utilisez l'application de bureau MediFlow DZ.")}</span>
        </div>
      )}
      {/* Global Medical TopBar */}
      <TopBar
        activeModule={activeModule}
        onNavigate={handleSelectModule}
        onOpenNewPatient={handleOpenNewPatient}
        onOpenNewConsultation={handleOpenNewConsultation}
        onOpenNewAppointment={handleOpenNewAppointment}
        onOpenTvMode={() => {
          if (!canAccessModule('waiting_room')) {
            notifyAccessDenied();
            return;
          }
          setIsTvModalOpen(true);
        }}
        onOpenAIAssistant={() => setIsAiAssistantOpen(true)}
        onSelectPatient={handleOpenPatientProfile}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onOpenShortcutsHelp={() => setIsHelpModalOpen(true)}
        syncStatus={syncStatus}
        onManualSync={handleManualSync}
        onReauthForSync={() => {
          void logout();
        }}
      />

      {/* Main Workspace */}
      <div dir={dir} className="flex-1 min-h-0 min-w-0 flex flex-row overflow-hidden relative z-10">
        <WorkspaceErrorBoundary>
          <Sidebar
            activeModule={activeModule}
            onSelectModule={handleSelectModule}
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          />
        </WorkspaceErrorBoundary>

        {/* Viewport Content Area */}
        <main
          dir={dir}
          className={
            activeModule === 'messages' && canAccessModule('messages')
              ? 'flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden px-4 py-3 lg:px-5 lg:py-3.5 bg-[#F4F7FC] dark:bg-slate-950 transition-colors'
              : 'flex-1 overflow-y-auto p-4 lg:p-6 bg-slate-50/60 dark:bg-slate-950 transition-colors'
          }
        >
          {accessNotice && (
            <div className="max-w-7xl mx-auto mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-semibold flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>{accessNotice}</span>
              </span>
              <button
                type="button"
                onClick={() => setAccessNotice(null)}
                className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-300 cursor-pointer"
                aria-label={t('common.close', 'Fermer')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {(isOfflineSession || syncStatus?.isOfflineSession) &&
            (syncStatus?.reauthRequired ||
              syncStatus?.reauthRequiredForSync ||
              syncStatus?.status === 'reauth_required') && (
              <div className="max-w-7xl mx-auto mb-4 p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-100 text-xs font-medium flex items-center justify-between gap-3">
                <span className="flex items-center gap-2.5">
                  <RefreshCw className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span>
                    {t(
                      'sync.reauthToSyncBanner',
                      'Connexion Internet rétablie — reconnectez-vous en ligne pour synchroniser vos modifications en attente.'
                    )}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold shrink-0 cursor-pointer transition-colors"
                >
                  {t('sync.reauthToSyncCta', 'Se reconnecter')}
                </button>
              </div>
            )}

          {syncStatus?.hasForeignPending && (
            <div className="max-w-7xl mx-auto mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-medium flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{t('sync.crossEmployeeWarning', "Des modifications hors ligne d'un autre compte sont en attente sur ce poste.")}</span>
            </div>
          )}

          {syncStatus && syncStatus.rejectedCount > 0 && (
            <div className="max-w-7xl mx-auto mb-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs space-y-2">
              <div className="font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>{t('sync.rejectedWarning', 'Certaines modifications hors ligne ont été refusées par le serveur :')}</span>
              </div>
              <div className="space-y-1.5 ps-6">
                {(syncStatus.rejectedItems || []).map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 bg-white/70 dark:bg-slate-900/60 px-2.5 py-1.5 rounded-lg border border-rose-200/70 dark:border-rose-800/70">
                    <span className="truncate">
                      <span className="font-semibold">{item.tableName || item.action}</span>
                      {item.reason ? ` — ${item.reason}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDismissRejectedItem(item.id)}
                      className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:underline shrink-0 cursor-pointer"
                    >
                      {t('sync.dismiss', 'Ignorer')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <WorkspaceErrorBoundary>
            <div
              className={
                activeModule === 'messages' && canAccessModule('messages')
                  ? 'flex-1 min-h-0 min-w-0 w-full flex flex-col overflow-hidden'
                  : 'min-h-full min-w-0 max-w-7xl mx-auto'
              }
            >
              {activeModule === 'dashboard' && (
                <DashboardView
                  key={`dashboard-${remoteSyncKey}-${dataRefreshKey}`}
                  onNavigate={handleSelectModule}
                  onQuickAction={handleQuickAction}
                  onSelectPatient={handleOpenPatientProfile}
                />
              )}

              {activeModule === 'patients' && (
                !canAccessModule('patients') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <PatientsView
                    key={`patients-${remoteSyncKey}-${dataRefreshKey}`}
                    onOpenNewPatient={handleOpenNewPatient}
                    onEditPatient={handleEditPatient}
                    onSelectPatient={handleOpenPatientProfile}
                    onStartConsultation={handleOpenNewConsultation}
                  />
                )
              )}

              {activeModule === 'consultations' && (
                !canAccessModule('consultations') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <ConsultationsView
                    key={`consultations-${remoteSyncKey}-${dataRefreshKey}`}
                    onOpenNewConsultation={handleOpenNewConsultation}
                    onSelectPatient={handleOpenPatientProfile}
                    onNewPrescriptionForConsultation={(c) => handleOpenNewPrescription(c.patientId)}
                  />
                )
              )}

              {activeModule === 'prescriptions' && (
                !canAccessModule('prescriptions') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <PrescriptionsView key={`prescriptions-${remoteSyncKey}-${dataRefreshKey}`} />
                )
              )}

              {activeModule === 'medications' && (
                !canAccessModule('medications') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <MedicationsView key={`medications-${remoteSyncKey}-${dataRefreshKey}`} />
                )
              )}

              {activeModule === 'appointments' && (
                !canAccessModule('appointments') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <AppointmentsView
                    key={`appointments-${remoteSyncKey}-${dataRefreshKey}`}
                    onOpenConsultationForPatient={handleOpenNewConsultation}
                  />
                )
              )}

              {activeModule === 'waiting_room' && (
                !canAccessModule('waiting_room') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <WaitingRoomView
                    key={`waiting-${remoteSyncKey}-${dataRefreshKey}`}
                    onOpenConsultationForPatient={handleOpenNewConsultation}
                  />
                )
              )}

              {activeModule === 'documents' && (
                !canAccessModule('documents') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <MedicalDocumentsView key={`documents-${remoteSyncKey}-${dataRefreshKey}`} />
                )
              )}

              {activeModule === 'billing' && (
                !canAccessModule('billing') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <BillingView key={`billing-${remoteSyncKey}-${dataRefreshKey}`} />
                )
              )}

              {activeModule === 'statistics' && (
                !canAccessModule('statistics') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <StatisticsView key={`stats-${remoteSyncKey}-${dataRefreshKey}`} />
                )
              )}

              {activeModule === 'messages' && (
                !canAccessModule('messages') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <InternalMessagesView key={`messages-${remoteSyncKey}-${dataRefreshKey}`} />
                )
              )}

              {activeModule === 'archives' && (
                !canAccessModule('archives') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <ArchivesView
                    key={`archives-${remoteSyncKey}-${dataRefreshKey}`}
                    currentUserRole={role || 'SECRETARY'}
                    currentUserId={session?.userId || 'user'}
                  />
                )
              )}

              {activeModule === 'settings' && (
                !canAccessModule('settings') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <SettingsView />
                )
              )}

              {activeModule === 'users' && (
                !canAccessModule('users') ? (
                  <AccessDeniedView role={role || 'USER'} />
                ) : (
                  <UsersView />
                )
              )}

              {activeModule === 'about_license' && <AboutLicenseView />}
            </div>
          </WorkspaceErrorBoundary>
        </main>
      </div>

      {/* Global Modals */}
      <PatientModal
        isOpen={isPatientModalOpen}
        onClose={() => {
          setIsPatientModalOpen(false);
          setPatientToEdit(null);
          setPatientModalNotice(undefined);
          setPendingQuickAction(null);
        }}
        onSave={handleSavePatient}
        patientToEdit={patientToEdit}
        patientModalNotice={patientModalNotice}
      />

      <PatientProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => {
          setIsProfileModalOpen(false);
          setProfilePatientId(null);
        }}
        patientId={profilePatientId}
        onEditPatient={handleEditPatient}
        onStartConsultation={handleOpenNewConsultation}
        onNewPrescription={handleOpenNewPrescription}
        onNewDocument={handleOpenNewDocument}
      />

      <ConsultationModal
        isOpen={isConsultationModalOpen}
        onClose={() => {
          setIsConsultationModalOpen(false);
          setConsultationPatientId(undefined);
          setConsultationToEdit(null);
        }}
        onSave={handleSaveConsultation}
        preselectedPatientId={consultationPatientId}
        consultationToEdit={consultationToEdit}
        onOpenNewPatient={() => {
          setIsConsultationModalOpen(false);
          setPatientToEdit(null);
          setPatientModalNotice(t('app.createPatientConsultationNotice'));
          setPendingQuickAction('consultation');
          setIsPatientModalOpen(true);
        }}
      />

      <PrescriptionModal
        isOpen={isPrescriptionModalOpen}
        onClose={() => {
          setIsPrescriptionModalOpen(false);
          setPrescriptionPatientId(undefined);
        }}
        initialPatientId={prescriptionPatientId}
        onSaved={() => setDataRefreshKey((k) => k + 1)}
      />

      <AppointmentModal
        isOpen={isAppointmentModalOpen}
        onClose={() => setIsAppointmentModalOpen(false)}
        onSaved={() => setDataRefreshKey((k) => k + 1)}
      />

      <DocumentModal
        isOpen={isDocumentModalOpen}
        onClose={() => {
          setIsDocumentModalOpen(false);
          setDocumentPatientId(undefined);
        }}
        initialPatientId={documentPatientId}
        onSaved={() => setDataRefreshKey((k) => k + 1)}
      />

      <BillingModal
        isOpen={isBillingModalOpen}
        onClose={() => {
          setIsBillingModalOpen(false);
          setBillingPatientId(undefined);
        }}
        initialPatientId={billingPatientId}
        onSaved={() => setDataRefreshKey((k) => k + 1)}
      />

      <WaitingTvModal
        isOpen={isTvModalOpen}
        onClose={() => setIsTvModalOpen(false)}
      />

      <AIAssistantModal
        isOpen={isAiAssistantOpen}
        onClose={() => setIsAiAssistantOpen(false)}
        onNavigateModule={(mod) => {
          handleSelectModule(mod);
          setIsAiAssistantOpen(false);
          setDataRefreshKey((k) => k + 1);
        }}
      />

      <KeyboardShortcutsModal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
        onOpenSettingsShortcuts={
          canAccessModule('settings')
            ? () => {
                handleSelectModule('settings');
              }
            : undefined
        }
      />

      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onNavigate={(mod) => {
          handleSelectModule(mod);
          setIsCommandPaletteOpen(false);
        }}
        onOpenNewPatient={handleOpenNewPatient}
        onOpenNewConsultation={handleOpenNewConsultation}
        onOpenNewAppointment={handleOpenNewAppointment}
        onOpenNewPrescription={handleOpenNewPrescription}
        onOpenNewDocument={handleOpenNewDocument}
        onOpenNewPayment={handleOpenNewPayment}
        onOpenTvMode={() => {
          if (!canAccessModule('waiting_room')) {
            notifyAccessDenied();
            return;
          }
          setIsTvModalOpen(true);
        }}
        onOpenAIAssistant={() => setIsAiAssistantOpen(true)}
        onOpenHelp={() => setIsHelpModalOpen(true)}
        onSelectPatient={handleOpenPatientProfile}
      />
    </div>
  );
}
