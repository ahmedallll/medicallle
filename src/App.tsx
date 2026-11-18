/**
 * MediFlow DZ — Logiciel Professionnel de Gestion de Cabinet Médical
 * Conçu pour les médecins et secrétariats médicaux en Algérie.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { StorageRepository } from './services/storage';
import { AuthService } from './services/authService';
import { Patient, Consultation } from './types';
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
      checkLicense();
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
  }, [checkLicense]);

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

  // Show splash / activation when license is invalid OR when existing clinic employee login is required
  if (!effectiveIsValid || Boolean(existingClinicActivation) || (isExistingClinicLicense && !isSetupComplete)) {
    return (
      <StartupSplashScreen
        statusStep={'ready'}
        error={null}
        isLicenseRequired={true}
        isActivating={isActivating}
        licenseError={verifyError}
        deviceId={deviceId}
        existingClinicActivation={existingClinicActivation}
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
  const { role } = useAuth();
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
  const { t, dir, language } = useTranslation();

  const handleSelectModule = useCallback((targetModule: string) => {
    if (role === 'SECRETARY') {
      const allowedForSecretary = ['dashboard', 'patients', 'appointments', 'waiting_room', 'billing', 'messages', 'about_license'];
      if (!allowedForSecretary.includes(targetModule)) {
        alert(language === 'ar' ? 'هذا القسم مخصص للأطباء والمشرفين فقط.' : 'Ce module est réservé exclusivement aux médecins et aux administrateurs.');
        return;
      }
    }
    if (role === 'DOCTOR') {
      if (['users', 'settings'].includes(targetModule)) {
        alert(language === 'ar' ? 'هذا القسم مخصص لإدارة النظام فقط.' : 'Ce module est réservé exclusivement aux administrateurs.');
        return;
      }
    }
    setActiveModule(targetModule);
  }, [role, language]);

  useEffect(() => {
    if (role === 'SECRETARY') {
      const allowed = ['dashboard', 'patients', 'appointments', 'waiting_room', 'billing', 'messages', 'about_license'];
      if (!allowed.includes(activeModule)) {
        setActiveModule('dashboard');
      }
    } else if (role === 'DOCTOR') {
      if (['users', 'settings'].includes(activeModule)) {
        setActiveModule('dashboard');
      }
    }
  }, [role, activeModule]);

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

  useEffect(() => {
    const unsub = window.electronAPI?.onRemoteSyncUpdate?.((evt) => {
      if (evt?.type === 'device_revoked') {
        window.dispatchEvent(new CustomEvent('mediflow_auth_revoked'));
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
      if (typeof unsub === 'function') unsub();
    };
  }, []);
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

  // Modal handlers
  const handleOpenNewPatient = useCallback(() => {
    closeAllModals();
    setPatientToEdit(null);
    setPatientModalNotice(undefined);
    setIsPatientModalOpen(true);
  }, [closeAllModals]);

  const handleEditPatient = useCallback((patient: Patient) => {
    closeAllModals();
    setPatientToEdit(patient);
    setPatientModalNotice(undefined);
    setIsPatientModalOpen(true);
  }, [closeAllModals]);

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

  const handleOpenNewConsultation = useCallback((patientId?: string | any) => {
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
  }, [closeAllModals, checkPatientsAndRun]);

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

  const handleOpenNewPrescription = useCallback((patientId?: string) => {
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
  }, [closeAllModals, checkPatientsAndRun]);

  const handleOpenNewAppointment = useCallback(() => {
    closeAllModals();
    setIsAppointmentModalOpen(true);
  }, [closeAllModals]);

  const handleOpenNewDocument = useCallback((patientId?: string) => {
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
  }, [closeAllModals, checkPatientsAndRun]);

  const handleOpenNewPayment = useCallback((patientId?: string) => {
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
  }, [closeAllModals, checkPatientsAndRun]);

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
        action: () => setActiveModule('dashboard'),
        context: 'global',
      },
      {
        id: 'nav.patients',
        key: 'Ctrl+Alt+P',
        label: t('nav.patients'),
        category: 'navigation',
        action: () => setActiveModule('patients'),
        context: 'global',
      },
      {
        id: 'nav.consultations',
        key: 'Ctrl+Alt+C',
        label: t('nav.consultations'),
        category: 'navigation',
        action: () => setActiveModule('consultations'),
        context: 'global',
      },
      {
        id: 'nav.appointments',
        key: 'Ctrl+Alt+R',
        label: t('nav.appointments'),
        category: 'navigation',
        action: () => setActiveModule('appointments'),
        context: 'global',
      },
      {
        id: 'nav.waiting_room',
        key: 'Ctrl+Alt+W',
        label: t('nav.waitingRoom'),
        category: 'navigation',
        action: () => setActiveModule('waiting_room'),
        context: 'global',
      },
      {
        id: 'nav.prescriptions',
        key: 'Ctrl+Alt+O',
        label: t('nav.prescriptions'),
        category: 'navigation',
        action: () => {
          if (role === 'SECRETARY') {
            alert(t('app.doctorOnlyRx'));
            return;
          }
          setActiveModule('prescriptions');
        },
        context: 'global',
      },
      {
        id: 'nav.medications',
        key: 'Ctrl+Alt+E',
        label: t('nav.medications'),
        category: 'navigation',
        action: () => setActiveModule('medications'),
        context: 'global',
      },
      {
        id: 'nav.documents',
        key: 'Ctrl+Alt+M',
        label: t('nav.documents'),
        category: 'navigation',
        action: () => setActiveModule('documents'),
        context: 'global',
      },
      {
        id: 'nav.billing',
        key: 'Ctrl+Alt+F',
        label: t('nav.billing'),
        category: 'navigation',
        action: () => setActiveModule('billing'),
        context: 'global',
      },
      {
        id: 'nav.statistics',
        key: 'Ctrl+Alt+S',
        label: t('nav.statistics'),
        category: 'navigation',
        action: () => setActiveModule('statistics'),
        context: 'global',
      },
      {
        id: 'nav.messages',
        key: 'Ctrl+Alt+I',
        label: t('nav.messages'),
        category: 'navigation',
        action: () => setActiveModule('messages'),
        context: 'global',
      },
      {
        id: 'nav.archives',
        key: 'Ctrl+Alt+A',
        label: t('nav.archives'),
        category: 'navigation',
        action: () => setActiveModule('archives'),
        context: 'global',
      },
      {
        id: 'nav.settings',
        key: 'Ctrl+Alt+G',
        label: t('nav.settings'),
        category: 'navigation',
        action: () => setActiveModule('settings'),
        context: 'global',
      },
      {
        id: 'nav.users',
        key: 'Ctrl+Alt+U',
        label: t('nav.users'),
        category: 'navigation',
        action: () => {
          if (role !== 'ADMIN') {
            alert(t('app.adminOnlyUsers'));
            return;
          }
          setActiveModule('users');
        },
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
            if (role === 'SECRETARY') {
              alert(t('app.doctorOnlyRxCreate'));
              return;
            }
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
        action: () => {
          if (role === 'SECRETARY') {
            alert(t('app.doctorOnlyRxCreate'));
            return;
          }
          handleOpenNewPrescription();
        },
        context: 'global',
      },
      {
        id: 'action.call_next',
        key: 'Ctrl+Alt+Space',
        label: t('shortcuts.callNext'),
        category: 'actions',
        action: async () => {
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
    setActiveModule,
    handleOpenNewPatient,
    handleOpenNewConsultation,
    handleOpenNewAppointment,
    handleOpenNewPrescription,
    handleOpenNewDocument,
    handleOpenNewPayment,
    activeModule,
    role,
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
        onOpenTvMode={() => setIsTvModalOpen(true)}
        onOpenAIAssistant={() => setIsAiAssistantOpen(true)}
        onSelectPatient={handleOpenPatientProfile}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onOpenShortcutsHelp={() => setIsHelpModalOpen(true)}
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
          className="flex-1 overflow-y-auto p-4 lg:p-6 bg-slate-50/60 dark:bg-slate-950 transition-colors"
        >
          <WorkspaceErrorBoundary>
            <div className="min-h-full min-w-0 max-w-7xl mx-auto">
              {activeModule === 'dashboard' && (
                <DashboardView
                  key={`dashboard-${remoteSyncKey}-${dataRefreshKey}`}
                  onNavigate={handleSelectModule}
                  onQuickAction={handleQuickAction}
                  onSelectPatient={handleOpenPatientProfile}
                />
              )}

              {activeModule === 'patients' && (
                <PatientsView
                  key={`patients-${remoteSyncKey}-${dataRefreshKey}`}
                  onOpenNewPatient={handleOpenNewPatient}
                  onEditPatient={handleEditPatient}
                  onSelectPatient={handleOpenPatientProfile}
                  onStartConsultation={handleOpenNewConsultation}
                />
              )}

              {activeModule === 'consultations' && (
                role === 'SECRETARY' ? (
                  <AccessDeniedView role={role} />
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
                role === 'SECRETARY' ? <AccessDeniedView role={role} /> : <PrescriptionsView key={`prescriptions-${remoteSyncKey}-${dataRefreshKey}`} />
              )}

              {activeModule === 'medications' && (
                role === 'SECRETARY' ? <AccessDeniedView role={role} /> : <MedicationsView key={`medications-${remoteSyncKey}-${dataRefreshKey}`} />
              )}

              {activeModule === 'appointments' && (
                <AppointmentsView
                  key={`appointments-${remoteSyncKey}-${dataRefreshKey}`}
                  onOpenConsultationForPatient={handleOpenNewConsultation}
                />
              )}

              {activeModule === 'waiting_room' && (
                <WaitingRoomView
                  key={`waiting-${remoteSyncKey}-${dataRefreshKey}`}
                  onOpenConsultationForPatient={handleOpenNewConsultation}
                />
              )}

              {activeModule === 'documents' && (
                role === 'SECRETARY' ? <AccessDeniedView role={role} /> : <MedicalDocumentsView key={`documents-${remoteSyncKey}-${dataRefreshKey}`} />
              )}

              {activeModule === 'billing' && <BillingView key={`billing-${remoteSyncKey}-${dataRefreshKey}`} />}

              {activeModule === 'statistics' && (
                role === 'SECRETARY' ? <AccessDeniedView role={role} /> : <StatisticsView key={`stats-${remoteSyncKey}-${dataRefreshKey}`} />
              )}

              {activeModule === 'messages' && <InternalMessagesView key={`messages-${remoteSyncKey}-${dataRefreshKey}`} />}

              {activeModule === 'archives' && (
                role === 'SECRETARY' ? <AccessDeniedView role={role} /> : <ArchivesView key={`archives-${remoteSyncKey}-${dataRefreshKey}`} />
              )}

              {activeModule === 'settings' && (
                role !== 'ADMIN' ? <AccessDeniedView role={role || 'USER'} /> : <SettingsView />
              )}

              {activeModule === 'users' && (
                role !== 'ADMIN' ? <AccessDeniedView role={role || 'USER'} /> : <UsersView />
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
          setActiveModule(mod);
          setIsAiAssistantOpen(false);
          setDataRefreshKey((k) => k + 1);
        }}
      />

      <KeyboardShortcutsModal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
        onOpenSettingsShortcuts={() => {
          setActiveModule('settings');
        }}
      />

      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onNavigate={(mod) => {
          setActiveModule(mod);
          setIsCommandPaletteOpen(false);
        }}
        onOpenNewPatient={handleOpenNewPatient}
        onOpenNewConsultation={handleOpenNewConsultation}
        onOpenNewAppointment={handleOpenNewAppointment}
        onOpenNewPrescription={handleOpenNewPrescription}
        onOpenNewDocument={handleOpenNewDocument}
        onOpenNewPayment={handleOpenNewPayment}
        onOpenTvMode={() => setIsTvModalOpen(true)}
        onOpenAIAssistant={() => setIsAiAssistantOpen(true)}
        onOpenHelp={() => setIsHelpModalOpen(true)}
        onSelectPatient={handleOpenPatientProfile}
      />
    </div>
  );
}
