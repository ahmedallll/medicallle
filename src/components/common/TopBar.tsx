import React, { useState } from 'react';
import {
  Search,
  UserPlus,
  Stethoscope,
  CalendarPlus,
  Tv,
  Layers,
  Users,
  FileSignature,
  Pill,
  CalendarDays,
  UserCheck,
  FileText,
  CreditCard,
  BarChart3,
  MessageSquare,
  Database,
  Settings,
  ShieldCheck,
  Info,
  Sun,
  Moon,
  Globe,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { useTranslation } from '../../i18n/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { calculateAge } from '../../utils/formatters';

interface TopBarProps {
  activeModule?: string;
  onNavigate: (module: string) => void;
  onOpenNewPatient: () => void;
  onOpenNewConsultation: () => void;
  onOpenNewAppointment: () => void;
  onOpenTvMode: () => void;
  onSelectPatient?: (patientId: string) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeModule = 'dashboard',
  onNavigate,
  onOpenNewPatient,
  onOpenNewConsultation,
  onOpenNewAppointment,
  onOpenTvMode,
  onSelectPatient,
}) => {
  const { t, language, setLanguage, dir } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const db = StorageRepository.getDatabase();
  const settings = db.settings;

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{
    id: string;
    reference: string;
    fullName: string;
    phone: string;
    birthDate: string;
  }>>([]);
  const [showDropdown, setShowDropdown] = useState(false);

  const moduleBreadcrumbs: Record<string, { category: string; page: string; icon: any }> = {
    dashboard: { category: t('nav.activity', 'Activité'), page: t('nav.dashboard', 'Tableau de bord'), icon: Layers },
    patients: { category: t('nav.activity', 'Activité'), page: t('nav.patients', 'Patients'), icon: Users },
    consultations: { category: t('nav.activity', 'Activité'), page: t('nav.consultations', 'Consultations'), icon: Stethoscope },
    prescriptions: { category: t('nav.activity', 'Activité'), page: t('nav.prescriptions', 'Ordonnances'), icon: FileSignature },
    medications: { category: t('nav.activity', 'Activité'), page: t('nav.medications', 'Médicaments'), icon: Pill },
    appointments: { category: t('nav.organization', 'Organisation'), page: t('nav.appointments', 'Planning / RDV'), icon: CalendarDays },
    waiting_room: { category: t('nav.organization', 'Organisation'), page: t('nav.waitingRoom', 'File d\'attente'), icon: UserCheck },
    documents: { category: t('nav.organization', 'Organisation'), page: t('nav.medicalDocuments', 'Documents médicaux'), icon: FileText },
    billing: { category: t('nav.management', 'Gestion'), page: t('nav.billing', 'Caisse & Facturation'), icon: CreditCard },
    statistics: { category: t('nav.management', 'Gestion'), page: t('nav.statistics', 'Statistiques'), icon: BarChart3 },
    messages: { category: t('nav.management', 'Gestion'), page: t('nav.internalMessages', 'Messages internes'), icon: MessageSquare },
    backup: { category: t('nav.administration', 'Administration'), page: t('nav.backup', 'Sauvegarde & Données'), icon: Database },
    settings: { category: t('nav.administration', 'Administration'), page: t('nav.settings', 'Paramètres'), icon: Settings },
    users: { category: t('nav.administration', 'Administration'), page: t('nav.users', 'Utilisateurs'), icon: ShieldCheck },
    about_license: { category: t('nav.administration', 'Administration'), page: t('nav.aboutLicense', 'Licence & À propos'), icon: Info },
  };

  const currentBreadcrumb = moduleBreadcrumbs[activeModule] || {
    category: t('app.name', 'MediFlow DZ'),
    page: t('nav.dashboard', 'Tableau de bord'),
    icon: Layers,
  };
  const BreadcrumbIcon = currentBreadcrumb.icon;

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setSearchQuery(q);
    if (q.trim().length < 2) {
      setShowDropdown(false);
      setSearchResults([]);
      return;
    }

    const term = q.toLowerCase();
    const patients = StorageRepository.getPatients();
    const matches = patients
      .filter(
        (p) =>
          p.firstName.toLowerCase().includes(term) ||
          p.lastName.toLowerCase().includes(term) ||
          `${p.firstName} ${p.lastName}`.toLowerCase().includes(term) ||
          p.phone.includes(term) ||
          p.reference.toLowerCase().includes(term)
      )
      .slice(0, 6)
      .map((p) => ({
        id: p.id,
        reference: p.reference,
        fullName: `${p.lastName.toUpperCase()} ${p.firstName}`,
        phone: p.phone,
        birthDate: p.birthDate,
      }));

    setSearchResults(matches);
    setShowDropdown(true);
  };

  const todayFormatted = new Date().toLocaleDateString(language === 'ar' ? 'ar-DZ' : 'fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div dir={dir} className="z-30 sticky top-0 shrink-0 select-none">
      <header className="h-16 px-4 sm:px-6 flex items-center justify-between gap-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 shadow-xs">
        {/* Left: Breadcrumbs */}
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-900 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 shadow-xs">
            <BreadcrumbIcon className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <span className="text-slate-500 dark:text-slate-400 font-semibold">{currentBreadcrumb.category}</span>
            <span className="text-slate-300 dark:text-slate-600 font-bold">›</span>
            <span className="text-slate-900 dark:text-slate-100 font-bold">{currentBreadcrumb.page}</span>
          </div>
        </div>

        {/* Center: Live Patient Search */}
        <div className="relative flex-1 max-w-md mx-2">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 absolute start-3 text-slate-400 dark:text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={handleSearch}
              onFocus={() => {
                if (searchQuery.trim().length >= 2) setShowDropdown(true);
              }}
              placeholder={t('topbar.searchPlaceholder')}
              className="w-full ps-9 pe-3 py-1.5 bg-slate-100/90 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-900 border border-slate-200/90 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
            />
          </div>

          {/* Results Dropdown */}
          {showDropdown && (
            <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden z-50 text-xs">
              {searchResults.length === 0 ? (
                <div className="p-4 text-center text-slate-400 dark:text-slate-500">
                  {t('topbar.noResults')}
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-950">
                    {t('topbar.patientsFound')} ({searchResults.length})
                  </div>
                  {searchResults.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        setShowDropdown(false);
                        setSearchQuery('');
                        onNavigate('patients');
                        onSelectPatient?.(p.id);
                      }}
                      className="w-full p-2.5 hover:bg-blue-50/70 dark:hover:bg-slate-800/80 text-start flex items-center justify-between transition-colors group cursor-pointer"
                    >
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white group-hover:text-blue-600 transition-colors">
                          {p.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                          <span className="font-mono text-blue-600 dark:text-blue-400 font-semibold">{p.reference}</span>
                          <span>•</span>
                          <span>{p.phone}</span>
                          <span>•</span>
                          <span>{calculateAge(p.birthDate)} ans</span>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 group-hover:translate-x-1 transition-transform">
                        Ouvrir dossier →
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Quick Actions, Theme, Language & Doctor Badge */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Waiting Room TV Mode button */}
          <button
            onClick={onOpenTvMode}
            title={t('topbar.tvMode')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 border border-slate-200/80 dark:border-slate-700 transition-colors cursor-pointer"
          >
            <Tv className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span className="hidden xl:inline">{t('topbar.tvMode')}</span>
          </button>

          {/* Quick Consultation CTA */}
          <button
            onClick={onOpenNewConsultation}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
          >
            <Stethoscope className="w-3.5 h-3.5" />
            <span>{t('topbar.newConsultation')}</span>
          </button>

          {/* Quick Patient CTA */}
          <button
            onClick={onOpenNewPatient}
            className="hidden sm:flex px-3 py-1.5 bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 text-white rounded-lg text-xs font-bold items-center gap-1.5 shadow-xs transition-all cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-cyan-300" />
            <span>{t('topbar.newPatient')}</span>
          </button>

          {/* Quick Appointment CTA */}
          <button
            onClick={onOpenNewAppointment}
            className="hidden md:flex p-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title={t('topbar.newAppointment')}
          >
            <CalendarPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </button>

          {/* Language Switcher */}
          <button
            onClick={() => setLanguage(language === 'fr' ? 'ar' : 'fr')}
            className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
            title="Changer de langue / تغيير اللغة"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{language === 'fr' ? 'العربية' : 'FR'}</span>
          </button>

          {/* Theme Switcher */}
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title="Thème Clair / Sombre"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
          </button>

          {/* Doctor / Clinic Badge */}
          <div className="hidden lg:flex items-center gap-2 ps-2 border-s border-slate-200 dark:border-slate-800">
            <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-bold flex items-center justify-center text-xs">
              {settings.doctorName ? settings.doctorName.replace('Dr.', '').trim().slice(0, 2).toUpperCase() : 'MD'}
            </div>
            <div className="text-start">
              <div className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                {settings.doctorName || 'Dr. Benali'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 capitalize">
                {todayFormatted}
              </div>
            </div>
          </div>
        </div>
      </header>
    </div>
  );
};
