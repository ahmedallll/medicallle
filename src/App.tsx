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

// Modals
import { PatientModal } from './components/patients/PatientModal';
import { PatientProfileModal } from './components/patients/PatientProfileModal';
import { ConsultationModal } from './components/consultations/ConsultationModal';
import { PrescriptionModal } from './components/prescriptions/PrescriptionModal';
import { AppointmentModal } from './components/appointments/AppointmentModal';
import { DocumentModal } from './components/documents/DocumentModal';
import { BillingModal } from './components/billing/BillingModal';
import { WaitingTvModal } from './components/waiting/WaitingTvModal';

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <LicenseProvider>
            <ShortcutProvider>
              <AppBootGate />
            </ShortcutProvider>
          </LicenseProvider>
        </LanguageProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}

function AppBootGate() {
  const { isVerifying, isValid, deviceId } = useLicense();
  const { setLanguage } = useTranslation();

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

  const isBootstrapping = (!isStorageReady && !initError) || isVerifying;

  if (isBootstrapping || initError) {
    return (
      <StartupSplashScreen
        statusStep={initStep}
        error={initError}
        onRetry={startStorageInit}
        onContinueAnyway={() => setIsStorageReady(true)}
        isLicenseRequired={false}
      />
    );
  }

  return <MainContent />;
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

  // Global modals state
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

  // Shortcut registrations
  const { registerManyShortcuts, isHelpModalOpen, setIsHelpModalOpen } = useShortcutContext();

  useEffect(() => {
    const unregister = registerManyShortcuts([
      { id: 'f1', key: 'F1', label: 'Tableau de bord', category: 'navigation', action: () => setActiveModule('dashboard'), context: 'global' },
      { id: 'f2', key: 'F2', label: 'Nouveau patient', category: 'general', action: () => handleOpenNewPatient(), context: 'global' },
      { id: 'f3', key: 'F3', label: 'Nouvelle consultation', category: 'general', action: () => handleOpenNewConsultation(), context: 'global' },
      { id: 'f4', key: 'F4', label: 'Planning / Rendez-vous', category: 'navigation', action: () => setActiveModule('appointments'), context: 'global' },
      { id: 'f5', key: 'F5', label: 'File d\'attente', category: 'navigation', action: () => setActiveModule('waiting_room'), context: 'global' },
      { id: 'f6', key: 'F6', label: 'Ordonnances', category: 'navigation', action: () => setActiveModule('prescriptions'), context: 'global' },
      { id: 'f7', key: 'F7', label: 'Documents médicaux', category: 'navigation', action: () => setActiveModule('documents'), context: 'global' },
      { id: 'f8', key: 'F8', label: 'Caisse & Facturation', category: 'navigation', action: () => setActiveModule('billing'), context: 'global' },
      { id: 'f9', key: 'F9', label: 'Médicaments', category: 'navigation', action: () => setActiveModule('medications'), context: 'global' },
      { id: 'f10', key: 'F10', label: 'Statistiques', category: 'navigation', action: () => setActiveModule('statistics'), context: 'global' },
      { id: 'f11', key: 'F11', label: 'Écran TV Salle d\'attente', category: 'general', action: () => setIsTvModalOpen(true), context: 'global' },
      { id: 'f12', key: 'F12', label: 'Paramètres du cabinet', category: 'navigation', action: () => setActiveModule('settings'), context: 'global' },
      { id: 'help', key: '?', label: 'Aide Raccourcis', category: 'general', action: () => setIsHelpModalOpen(true), context: 'global', allowInInput: false },
    ]);
    return unregister;
  }, [registerManyShortcuts, setIsHelpModalOpen]);

  // Modal handlers
  const handleOpenNewPatient = useCallback(() => {
    setPatientToEdit(null);
    setIsPatientModalOpen(true);
  }, []);

  const handleEditPatient = useCallback((patient: Patient) => {
    setPatientToEdit(patient);
    setIsPatientModalOpen(true);
  }, []);

  const handleSavePatient = useCallback(
    async (data: Omit<Patient, 'id' | 'reference' | 'createdAt' | 'updatedAt'>) => {
      try {
        let res;
        if (patientToEdit) {
          res = await StorageRepository.updatePatient(patientToEdit.id, data);
        } else {
          res = await StorageRepository.addPatient(data);
        }

        if (!res.success) {
          alert(res.error || 'Erreur lors de l\'enregistrement du patient.');
          return;
        }

        setIsPatientModalOpen(false);
        setPatientToEdit(null);
      } catch (err: any) {
        alert(err?.message || 'Erreur inattendue lors de l\'enregistrement du patient.');
      }
    },
    [patientToEdit]
  );

  const handleOpenPatientProfile = useCallback((patientId: string) => {
    setProfilePatientId(patientId);
    setIsProfileModalOpen(true);
  }, []);

  const handleOpenNewConsultation = useCallback((patientId?: string) => {
    setConsultationPatientId(patientId);
    setConsultationToEdit(null);
    setIsConsultationModalOpen(true);
  }, []);

  const handleSaveConsultation = useCallback(
    async (data: Omit<Consultation, 'id' | 'reference' | 'createdAt' | 'updatedAt'>) => {
      try {
        let res;
        if (consultationToEdit) {
          res = await StorageRepository.updateConsultation(consultationToEdit.id, data);
        } else {
          res = await StorageRepository.addConsultation(data);
        }

        if (!res.success) {
          alert(res.error || 'Erreur lors de l\'enregistrement de la consultation.');
          return;
        }

        setIsConsultationModalOpen(false);
        setConsultationToEdit(null);
      } catch (err: any) {
        alert(err?.message || 'Erreur inattendue lors de l\'enregistrement de la consultation.');
      }
    },
    [consultationToEdit]
  );

  const handleOpenNewPrescription = useCallback((patientId?: string) => {
    setPrescriptionPatientId(patientId);
    setIsPrescriptionModalOpen(true);
  }, []);

  const handleOpenNewAppointment = useCallback(() => {
    setIsAppointmentModalOpen(true);
  }, []);

  const handleOpenNewDocument = useCallback((patientId?: string) => {
    setDocumentPatientId(patientId);
    setIsDocumentModalOpen(true);
  }, []);

  const handleOpenNewPayment = useCallback((patientId?: string) => {
    setBillingPatientId(patientId);
    setIsBillingModalOpen(true);
  }, []);

  return (
    <div
      dir={dir}
      className="h-screen w-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans antialiased relative selection:bg-blue-600 selection:text-white"
    >
      {/* Global Medical TopBar */}
      <TopBar
        activeModule={activeModule}
        onNavigate={setActiveModule}
        onOpenNewPatient={handleOpenNewPatient}
        onOpenNewConsultation={handleOpenNewConsultation}
        onOpenNewAppointment={handleOpenNewAppointment}
        onOpenTvMode={() => setIsTvModalOpen(true)}
        onSelectPatient={handleOpenPatientProfile}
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
                  onOpenNewPatient={handleOpenNewPatient}
                  onOpenNewConsultation={handleOpenNewConsultation}
                  onOpenNewAppointment={handleOpenNewAppointment}
                  onOpenNewPrescription={handleOpenNewPrescription}
                  onOpenNewDocument={handleOpenNewDocument}
                  onOpenNewPayment={handleOpenNewPayment}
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
        }}
        onSave={handleSavePatient}
        patientToEdit={patientToEdit}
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
      />

      <PrescriptionModal
        isOpen={isPrescriptionModalOpen}
        onClose={() => {
          setIsPrescriptionModalOpen(false);
          setPrescriptionPatientId(undefined);
        }}
        initialPatientId={prescriptionPatientId}
        onSaved={() => {}}
      />

      <AppointmentModal
        isOpen={isAppointmentModalOpen}
        onClose={() => setIsAppointmentModalOpen(false)}
        onSaved={() => {}}
      />

      <DocumentModal
        isOpen={isDocumentModalOpen}
        onClose={() => {
          setIsDocumentModalOpen(false);
          setDocumentPatientId(undefined);
        }}
        initialPatientId={documentPatientId}
        onSaved={() => {}}
      />

      <BillingModal
        isOpen={isBillingModalOpen}
        onClose={() => {
          setIsBillingModalOpen(false);
          setBillingPatientId(undefined);
        }}
        initialPatientId={billingPatientId}
        onSaved={() => {}}
      />

      <WaitingTvModal
        isOpen={isTvModalOpen}
        onClose={() => setIsTvModalOpen(false)}
      />

      <KeyboardShortcutsModal
        isOpen={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
      />
    </div>
  );
}
