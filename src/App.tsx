/**
 * MediFlow DZ — Logiciel Professionnel de Gestion de Cabinet Médical
 * Conçu pour les médecins et secrétariats médicaux en Algérie.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { StorageRepository } from './services/storage';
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
  const { isVerifying, isValid, deviceId, activateKey, verifyError, isActivating } = useLicense();
  const { setLanguage } = useTranslation();
  const { isSetupComplete, isCheckingSetup, isAuthenticated, isLocked, refreshSetupStatus } = useAuth();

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
          setInitError(res.error || 'Impossible d\'initialiser la base de données médicale.');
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
          setInitError(error?.message || 'Erreur pendant le chargement des données.');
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

  if (!effectiveIsValid) {
    return (
      <StartupSplashScreen
        statusStep={'ready'}
        error={null}
        isLicenseRequired={true}
        isActivating={isActivating}
        licenseError={verifyError}
        deviceId={deviceId}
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

  if (!isSetupComplete) {
    return <FirstRunSetupWizard onSetupCompleted={() => refreshSetupStatus()} />;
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

function MainContent() {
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
    'backup',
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
  const { dir } = useTranslation();

  useEffect(() => {
    try {
      sessionStorage.setItem('mediflow.activeModule', activeModule);
    } catch {
      // ignore
    }
  }, [activeModule]);

  // Global modals state & coordination
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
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
  const { role } = useAuth();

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
        setPatientModalNotice(
          "Aucun patient enregistré. Veuillez d'abord créer un patient pour continuer ce workflow."
        );
        setPatientToEdit(null);
        setIsPatientModalOpen(true);
      } else {
        runAction();
      }
    },
    [closeAllModals]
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
        throw new Error(res.error || 'Erreur lors de l\'enregistrement du patient.');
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
        throw new Error(res.error || 'Erreur lors de l\'enregistrement de la consultation.');
      }

      setIsConsultationModalOpen(false);
      setConsultationToEdit(null);
      setDataRefreshKey((k) => k + 1);
    },
    [consultationToEdit]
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
    checkPatientsAndRun('appointment', () => {
      setIsAppointmentModalOpen(true);
    });
  }, [checkPatientsAndRun]);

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
        label: 'Palette de commandes',
        category: 'general',
        action: () => setIsCommandPaletteOpen(true),
        context: 'global',
      },
      {
        id: 'general.help',
        key: 'F1',
        label: 'Aide Raccourcis clavier',
        category: 'general',
        action: () => setIsHelpModalOpen(true),
        context: 'global',
        allowInInput: false,
      },
      {
        id: 'help_question',
        key: '?',
        label: 'Aide Raccourcis clavier',
        category: 'general',
        action: () => setIsHelpModalOpen(true),
        context: 'global',
        allowInInput: false,
      },
      {
        id: 'general.search_patients',
        key: 'F2',
        label: 'Recherche patient',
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
        label: 'Tableau de bord',
        category: 'navigation',
        action: () => setActiveModule('dashboard'),
        context: 'global',
      },
      {
        id: 'nav.patients',
        key: 'Ctrl+Alt+P',
        label: 'Patients',
        category: 'navigation',
        action: () => setActiveModule('patients'),
        context: 'global',
      },
      {
        id: 'nav.consultations',
        key: 'Ctrl+Alt+C',
        label: 'Consultations',
        category: 'navigation',
        action: () => setActiveModule('consultations'),
        context: 'global',
      },
      {
        id: 'nav.appointments',
        key: 'Ctrl+Alt+R',
        label: 'Planning / Rendez-vous',
        category: 'navigation',
        action: () => setActiveModule('appointments'),
        context: 'global',
      },
      {
        id: 'nav.waiting_room',
        key: 'Ctrl+Alt+W',
        label: "File d'attente",
        category: 'navigation',
        action: () => setActiveModule('waiting_room'),
        context: 'global',
      },
      {
        id: 'nav.prescriptions',
        key: 'Ctrl+Alt+O',
        label: 'Ordonnances',
        category: 'navigation',
        action: () => {
          if (role === 'SECRETARY') {
            alert('L\'accès direct aux ordonnances est réservé aux médecins praticiens.');
            return;
          }
          setActiveModule('prescriptions');
        },
        context: 'global',
      },
      {
        id: 'nav.medications',
        key: 'Ctrl+Alt+E',
        label: 'Médicaments',
        category: 'navigation',
        action: () => setActiveModule('medications'),
        context: 'global',
      },
      {
        id: 'nav.documents',
        key: 'Ctrl+Alt+M',
        label: 'Documents médicaux',
        category: 'navigation',
        action: () => setActiveModule('documents'),
        context: 'global',
      },
      {
        id: 'nav.billing',
        key: 'Ctrl+Alt+F',
        label: 'Caisse & Facturation',
        category: 'navigation',
        action: () => setActiveModule('billing'),
        context: 'global',
      },
      {
        id: 'nav.statistics',
        key: 'Ctrl+Alt+S',
        label: 'Statistiques',
        category: 'navigation',
        action: () => setActiveModule('statistics'),
        context: 'global',
      },
      {
        id: 'nav.messages',
        key: 'Ctrl+Alt+I',
        label: 'Messages internes',
        category: 'navigation',
        action: () => setActiveModule('messages'),
        context: 'global',
      },
      {
        id: 'nav.archives',
        key: 'Ctrl+Alt+A',
        label: 'Archives',
        category: 'navigation',
        action: () => setActiveModule('archives'),
        context: 'global',
      },
      {
        id: 'nav.settings',
        key: 'Ctrl+Alt+G',
        label: 'Paramètres du cabinet',
        category: 'navigation',
        action: () => setActiveModule('settings'),
        context: 'global',
      },
      {
        id: 'nav.users',
        key: 'Ctrl+Alt+U',
        label: 'Gestion des utilisateurs',
        category: 'navigation',
        action: () => {
          if (role !== 'ADMIN') {
            alert('La gestion des comptes utilisateurs nécessite les droits Administrateur.');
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
        label: 'Création rapide contextuelle',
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
              alert('La création d\'ordonnance est réservée aux médecins praticiens.');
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
        label: 'Nouveau patient',
        category: 'actions',
        action: () => handleOpenNewPatient(),
        context: 'global',
      },
      {
        id: 'action.new_consultation',
        key: 'Alt+C',
        label: 'Nouvelle consultation',
        category: 'actions',
        action: () => handleOpenNewConsultation(),
        context: 'global',
      },
      {
        id: 'action.new_appointment',
        key: 'Alt+R',
        label: 'Nouveau rendez-vous',
        category: 'actions',
        action: () => handleOpenNewAppointment(),
        context: 'global',
      },
      {
        id: 'action.new_prescription',
        key: 'Alt+O',
        label: 'Nouvelle ordonnance',
        category: 'actions',
        action: () => {
          if (role === 'SECRETARY') {
            alert('La rédaction d\'ordonnance nécessite le rôle Médecin.');
            return;
          }
          handleOpenNewPrescription();
        },
        context: 'global',
      },
      {
        id: 'action.call_next',
        key: 'Ctrl+Alt+Space',
        label: 'Appeler patient suivant',
        category: 'actions',
        action: async () => {
          const res = await StorageRepository.callNextPatient();
          if (res.success && res.data) {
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
  ]);

  return (
    <div
      dir={dir}
      className="h-screen w-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans antialiased relative selection:bg-blue-600 selection:text-white"
    >
      {!StorageRepository.isElectron && (
        <div className="bg-amber-500 text-slate-950 font-bold px-4 py-1.5 text-center text-xs flex items-center justify-center gap-2 shadow-xs shrink-0 z-40">
          <span className="bg-slate-950 text-white text-[10px] uppercase px-1.5 py-0.5 rounded font-mono">DEMO MODE</span>
          <span>Mode démonstration web interactif (Navigateur). Pour la gestion médicale réelle hors-ligne, utilisez l'application de bureau MediFlow DZ.</span>
        </div>
      )}
      {/* Global Medical TopBar */}
      <TopBar
        activeModule={activeModule}
        onNavigate={setActiveModule}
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
            onSelectModule={setActiveModule}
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
                  onNavigate={setActiveModule}
                  onQuickAction={handleQuickAction}
                  onSelectPatient={handleOpenPatientProfile}
                />
              )}

              {activeModule === 'patients' && (
                <PatientsView
                  onOpenNewPatient={handleOpenNewPatient}
                  onEditPatient={handleEditPatient}
                  onSelectPatient={handleOpenPatientProfile}
                  onStartConsultation={handleOpenNewConsultation}
                />
              )}

              {activeModule === 'consultations' && (
                <ConsultationsView
                  onOpenNewConsultation={handleOpenNewConsultation}
                  onSelectPatient={handleOpenPatientProfile}
                  onNewPrescriptionForConsultation={(c) => handleOpenNewPrescription(c.patientId)}
                />
              )}

              {activeModule === 'prescriptions' && <PrescriptionsView />}

              {activeModule === 'medications' && <MedicationsView />}

              {activeModule === 'appointments' && (
                <AppointmentsView
                  onOpenConsultationForPatient={handleOpenNewConsultation}
                />
              )}

              {activeModule === 'waiting_room' && (
                <WaitingRoomView
                  onOpenConsultationForPatient={handleOpenNewConsultation}
                />
              )}

              {activeModule === 'documents' && <MedicalDocumentsView />}

              {activeModule === 'billing' && <BillingView />}

              {activeModule === 'statistics' && <StatisticsView />}

              {activeModule === 'messages' && <InternalMessagesView />}

              {activeModule === 'archives' && <ArchivesView />}

              {(activeModule === 'settings' || activeModule === 'backup') && <SettingsView />}

              {activeModule === 'users' && <UsersView />}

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
          setPatientModalNotice("Veuillez créer ce patient pour continuer la consultation.");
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
