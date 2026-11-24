import React from 'react';
import {
  LayoutDashboard,
  Users,
  Stethoscope,
  FileSignature,
  Pill,
  CalendarDays,
  UserCheck,
  FileText,
  CreditCard,
  BarChart3,
  MessageSquare,
  Settings,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Info,
  Archive,
  LogOut,
  User,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { CabinetLogoService } from '../../services/cabinetLogoService';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useLicense } from '../../context/LicenseContext';
import { MediFlowLogo } from './MediFlowLogo';
import { useNormalizedLogo } from '../../utils/normalizeLogoImage';

interface SidebarProps {
  activeModule: string;
  onSelectModule: (module: string) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeModule,
  onSelectModule,
  isCollapsed,
  onToggleCollapse,
}) => {
  const { t, dir, language } = useTranslation();
  const { session, role, currentUser, actor, hasPermission, canAccessModule, logout, isSoloEdition: authSolo } = useAuth();
  const { isSoloEdition: licenseSolo } = useLicense();
  const isSoloEdition = authSolo || licenseSolo;

  // Read live counters for waiting room and today's appointments
  const [clinicSettings, setClinicSettings] = React.useState(() => StorageRepository.getSettings());
  const [currentLogo, setCurrentLogo] = React.useState<string | undefined>(() => CabinetLogoService.getCurrentLogo());
  const displayLogo = useNormalizedLogo(currentLogo);
  const [showCabinetLogo, setShowCabinetLogo] = React.useState<boolean>(false);

  React.useEffect(() => {
    const handleSettingsChange = () => {
      setClinicSettings(StorageRepository.getSettings());
      setCurrentLogo(CabinetLogoService.getCurrentLogo());
    };
    window.addEventListener('mediflow_settings_changed', handleSettingsChange);
    window.addEventListener('mediflow_data_imported', handleSettingsChange);
    window.addEventListener('mediflow_cabinet_logo_changed', handleSettingsChange);
    return () => {
      window.removeEventListener('mediflow_settings_changed', handleSettingsChange);
      window.removeEventListener('mediflow_data_imported', handleSettingsChange);
      window.removeEventListener('mediflow_cabinet_logo_changed', handleSettingsChange);
    };
  }, []);

  // Alternate smoothly between MediFlow logo and uploaded cabinet logo when available
  React.useEffect(() => {
    if (!currentLogo) {
      setShowCabinetLogo(false);
      return;
    }

    const interval = window.setInterval(() => {
      setShowCabinetLogo((prev) => !prev);
    }, 4000);

    return () => window.clearInterval(interval);
  }, [currentLogo]);

  const db = StorageRepository.getDatabase();
  const todayStr = new Date().toISOString().slice(0, 10);
  const waitingCount = hasPermission('waiting_queue.view')
    ? db.waitingQueue.filter((q) => !q.archived && (q.status === 'WAITING' || q.status === 'CALLED')).length
    : 0;
  const todayApptsCount = hasPermission('appointments.view')
    ? db.appointments.filter(
        (a) => !a.archived && a.date === todayStr && a.status !== 'COMPLETED' && a.status !== 'CANCELLED'
      ).length
    : 0;
  const unreadMessagesCount = hasPermission('messages.view')
    ? db.internalMessages.filter((m) => !m.archived && !m.isRead).length
    : 0;
  const archivedCount = hasPermission('archive.view')
    ? ArchiveService.getAllArchivedRecords(undefined, actor).length
    : 0;

  const menuSections = [
    {
      title: t('nav.activity', 'Activité'),
      items: [
        { id: 'dashboard', label: t('nav.dashboard', 'Tableau de bord'), icon: LayoutDashboard },
        { id: 'patients', label: t('nav.patients', 'Patients'), icon: Users },
        { id: 'consultations', label: t('nav.consultations', 'Consultations'), icon: Stethoscope },
        { id: 'prescriptions', label: t('nav.prescriptions', 'Ordonnances'), icon: FileSignature },
        { id: 'medications', label: t('nav.medications', 'Médicaments'), icon: Pill },
      ],
    },
    {
      title: t('nav.organization', 'Organisation'),
      items: [
        {
          id: 'appointments',
          label: t('nav.appointments', 'Planning / Rendez-vous'),
          icon: CalendarDays,
          badge: todayApptsCount > 0 ? todayApptsCount : undefined,
          badgeClass: 'bg-blue-600 text-white',
        },
        {
          id: 'waiting_room',
          label: t('nav.waitingRoom', 'File d\'attente'),
          icon: UserCheck,
          badge: waitingCount > 0 ? waitingCount : undefined,
          badgeClass: 'bg-amber-500 text-white font-bold',
        },
        { id: 'documents', label: t('nav.medicalDocuments', 'Documents médicaux'), icon: FileText },
      ],
    },
    {
      title: t('nav.management', 'Gestion'),
      items: [
        { id: 'billing', label: t('nav.billing', 'Caisse / Facturation'), icon: CreditCard },
        { id: 'statistics', label: t('nav.statistics', 'Statistiques'), icon: BarChart3 },
        {
          id: 'messages',
          label: t('nav.internalMessages', 'Messages internes'),
          icon: MessageSquare,
          badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined,
          badgeClass: 'bg-rose-500 text-white',
        },
      ],
    },
    {
      title: t('nav.administration', 'Administration'),
      items: [
        {
          id: 'archives',
          label: t('nav.archives', 'Archives'),
          icon: Archive,
          badge: archivedCount > 0 ? archivedCount : undefined,
          badgeClass: 'bg-teal-600 text-white font-bold',
        },
        { id: 'settings', label: t('nav.settings', 'Paramètres du cabinet'), icon: Settings },
        { id: 'users', label: t('nav.users', 'Gestion des utilisateurs'), icon: ShieldCheck },
        { id: 'about_license', label: t('nav.aboutLicense', 'Licence & À propos'), icon: Info },
      ],
    },
  ];

  const userRole = role || session?.role || 'SECRETARY';

  const isItemAllowed = (itemId: string): boolean => {
    if (isSoloEdition && itemId === 'users') {
      return false;
    }
    return canAccessModule(itemId);
  };

  const visibleSections = menuSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => isItemAllowed(item.id)),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <aside
      dir={dir}
      className={`relative flex flex-col justify-between transition-all duration-200 z-20 shrink-0 select-none bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800 shadow-xs text-slate-700 dark:text-slate-200 ${
        isCollapsed ? 'w-16' : 'w-60'
      }`}
    >
      {/* Brand Header */}
      <div className="px-2.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
        <button
          type="button"
          onClick={() => canAccessModule('dashboard') && onSelectModule('dashboard')}
          aria-label={clinicSettings.clinicName || 'MediFlow DZ'}
          className={`focus:outline-none cursor-pointer relative flex items-center justify-center w-full overflow-hidden ${
            isCollapsed ? 'h-10' : 'h-14'
          }`}
        >
          {/* MediFlow DZ Software Logo */}
          <div
            aria-hidden={Boolean(displayLogo && showCabinetLogo)}
            className={`absolute inset-0 flex items-center justify-center transition-all duration-700 ease-in-out ${
              displayLogo && showCabinetLogo
                ? 'opacity-0 scale-95 pointer-events-none'
                : 'opacity-100 scale-100'
            }`}
          >
            <MediFlowLogo isCollapsed={isCollapsed} size="sm" />
          </div>

          {/* Uploaded Cabinet Logo (Alternates in same space, never shown simultaneously) */}
          {displayLogo && (
            <div
              aria-hidden={!showCabinetLogo}
              className={`absolute inset-0 flex items-center justify-center transition-all duration-700 ease-in-out ${
                showCabinetLogo
                  ? 'opacity-100 scale-100'
                  : 'opacity-0 scale-95 pointer-events-none'
              }`}
            >
              <img
                src={displayLogo}
                alt={clinicSettings.clinicName || 'Logo Cabinet'}
                className={
                  isCollapsed
                    ? 'block w-9 h-9 max-w-full max-h-full object-contain object-center mx-auto'
                    : 'block w-full h-full max-w-full max-h-full object-contain object-center'
                }
                onError={() => {
                  setCurrentLogo(undefined);
                  setShowCabinetLogo(false);
                }}
              />
            </div>
          )}
        </button>
      </div>

      {/* Navigation Menu */}
      <div className="p-2.5 space-y-4 overflow-y-auto flex-1 scrollbar-none">
        {visibleSections.map((section, sIdx) => (
          <div key={sIdx} className="space-y-1">
            {!isCollapsed && (
              <div className="px-2.5 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {section.title}
              </div>
            )}
            {section.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeModule === item.id;

              return (
                <button
                  key={item.id}
                  onClick={() => onSelectModule(item.id)}
                  aria-label={item.label}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-all relative cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-blue-50/90 via-teal-50/50 to-emerald-50/40 dark:from-blue-950/70 dark:via-teal-950/40 dark:to-emerald-950/30 text-slate-900 dark:text-white font-bold border border-blue-200/80 dark:border-teal-900/60 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {/* Active indicator bar using brand gradient */}
                  {isActive && (
                    <span className="absolute start-0 top-1.5 bottom-1.5 w-1 bg-gradient-to-b from-[#1265F4] via-[#087FCB] to-[#10B981] rounded-e shadow-xs" />
                  )}

                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#1265F4] dark:text-[#08B89B]' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />

                  {!isCollapsed && (
                    <span className="truncate flex-1 text-start">{item.label}</span>
                  )}

                  {!isCollapsed && item.badge !== undefined && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                        item.badgeClass || 'bg-blue-600 text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Current User & Logout Section */}
      <div className="p-2 border-t border-slate-200 dark:border-slate-800 shrink-0 bg-slate-50/50 dark:bg-slate-900/40">
        {!isCollapsed ? (
          <div className="flex items-center justify-between gap-2 px-1 py-1">
            <div className="flex items-center gap-2 min-w-0">
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                userRole === 'DOCTOR'
                  ? 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                  : userRole === 'ADMIN'
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  : 'bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300'
              }`}>
                {(session?.displayName || currentUser?.displayName || session?.username || 'U').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate leading-tight">
                  {session?.displayName || currentUser?.displayName || session?.username}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {userRole === 'DOCTOR'
                    ? t('users.roleDoctor', 'Médecin')
                    : userRole === 'ADMIN'
                    ? t('users.roleAdmin', 'Administrateur')
                    : t('users.roleSecretary', 'Secrétaire')}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => logout()}
              title={language === 'ar' ? 'تسجيل الخروج' : 'Déconnexion'}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => logout()}
              title={language === 'ar' ? 'تسجيل الخروج' : 'Déconnexion'}
              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Collapse Toggle Footer */}
      <div className="p-2 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <button
          onClick={onToggleCollapse}
          className="w-full p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-all flex items-center justify-center text-xs font-medium cursor-pointer"
          title={isCollapsed ? t('nav.expandSidebar', 'Déplier le menu') : t('nav.collapseSidebar', 'Réduire le volet')}
        >
          {isCollapsed ? (
            dir === 'rtl' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />
          ) : (
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
              {dir === 'rtl' ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              <span>{t('nav.collapseSidebar', 'Réduire le volet')}</span>
            </div>
          )}
        </button>
      </div>
    </aside>
  );
};
