import React, { useState } from 'react';
import {
  Search,
  UserPlus,
  Stethoscope,
  CalendarPlus,
  Tv,
  Sun,
  Moon,
  Keyboard,
  LogOut,
  Lock,
  Bot,
  Wifi,
  WifiOff,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { useTranslation } from '../../i18n/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useLicense } from '../../context/LicenseContext';
import { useAuth } from '../../context/AuthContext';
import { LicenseCountdownBadge } from './LicenseCountdownBadge';
import { calculateAge } from '../../utils/formatters';
import { LanguageFlag } from './FlagIcons';
import type { SyncStatusSnapshot } from '../../types/electron';

interface TopBarProps {
  activeModule?: string;
  onNavigate: (module: string) => void;
  onOpenNewPatient: () => void;
  onOpenNewConsultation: () => void;
  onOpenNewAppointment: () => void;
  onOpenTvMode: () => void;
  onOpenAIAssistant: () => void;
  onSelectPatient?: (patientId: string) => void;
  onOpenCommandPalette?: () => void;
  onOpenShortcutsHelp?: () => void;
  syncStatus?: SyncStatusSnapshot | null;
  onManualSync?: () => void;
  onReauthForSync?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeModule = 'dashboard',
  onNavigate,
  onOpenNewPatient,
  onOpenNewConsultation,
  onOpenNewAppointment,
  onOpenTvMode,
  onOpenAIAssistant,
  onSelectPatient,
  onOpenCommandPalette,
  onOpenShortcutsHelp,
  syncStatus = null,
  onManualSync,
  onReauthForSync,
}) => {
  const { t, language, setLanguage, dir } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const { licenseData } = useLicense();
  const { session, role, currentUser, logout, lockSession, hasPermission } = useAuth();
  const canViewPatients = hasPermission('patients.view');
  const canCreatePatients = hasPermission('patients.create');
  const canCreateConsultations = hasPermission('consultations.create');
  const canCreateAppointments = hasPermission('appointments.create');
  const canViewWaitingRoom = hasPermission('waiting_room.view');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{
    id: string;
    reference: string;
    fullName: string;
    phone: string;
    birthDate: string;
  }>>([]);
  const [showDropdown, setShowDropdown] = useState(false);

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canViewPatients) return;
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
        {/* Left: License countdown timer badge & discreet sync status */}
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          {licenseData && <LicenseCountdownBadge licenseData={licenseData} />}
          {syncStatus && (syncStatus.isRemote || syncStatus.pendingCount > 0 || syncStatus.rejectedCount > 0) && (() => {
            const isSyncing = Boolean(syncStatus.isSyncing || syncStatus.status === 'syncing');
            const isReauth = Boolean(
              syncStatus.reauthRequired ||
                syncStatus.reauthRequiredForSync ||
                syncStatus.status === 'reauth_required' ||
                syncStatus.isRevoked
            );
            const isOfflineSess = Boolean(session?.isOfflineSession || syncStatus.isOfflineSession);
            const isOffline = !syncStatus.online || syncStatus.status === 'offline';
            const hasPending = syncStatus.pendingCount > 0;
            const hasWarning = syncStatus.rejectedCount > 0 || syncStatus.hasForeignPending;

            let label = t('sync.online', 'En ligne');
            let badgeClasses =
              'bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50';
            let icon = <Wifi className="w-3.5 h-3.5 shrink-0" />;

            if (isReauth) {
              label = t('sync.reauthRequired', 'Reconnexion requise');
              badgeClasses =
                'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/60';
              icon = <AlertTriangle className="w-3.5 h-3.5 shrink-0" />;
            } else if (isSyncing) {
              label = t('sync.syncing', 'Synchronisation en cours');
              badgeClasses =
                'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
              icon = <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />;
            } else if (isOffline || isOfflineSess) {
              const baseOfflineLabel = isOfflineSess
                ? t('sync.offlineSessionBadge', 'Hors ligne · Session locale')
                : t('sync.offline', 'Hors ligne');
              label = hasPending
                ? `${baseOfflineLabel} · ${t('sync.pendingCount', '{count} en attente').replace('{count}', String(syncStatus.pendingCount))}`
                : baseOfflineLabel;
              badgeClasses =
                'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/60';
              icon = <WifiOff className="w-3.5 h-3.5 shrink-0" />;
            } else if (hasPending) {
              label = t('sync.pendingCount', '{count} en attente').replace(
                '{count}',
                String(syncStatus.pendingCount)
              );
              badgeClasses =
                'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/60';
              icon = <RefreshCw className="w-3.5 h-3.5 shrink-0" />;
            } else if (hasWarning) {
              label = t('sync.syncNow', 'Synchroniser maintenant');
              badgeClasses =
                'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/60';
              icon = <AlertTriangle className="w-3.5 h-3.5 shrink-0" />;
            }

            return (
              <button
                type="button"
                onClick={() => {
                  if (isReauth && isOfflineSess && onReauthForSync) {
                    onReauthForSync();
                    return;
                  }
                  onManualSync?.();
                }}
                disabled={isSyncing}
                title={
                  isReauth && isOfflineSess
                    ? t('sync.reauthToSyncCta', 'Se reconnecter')
                    : t('sync.syncNow', 'Synchroniser maintenant')
                }
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-75 ${badgeClasses}`}
              >
                {icon}
                <span>{label}</span>
              </button>
            );
          })()}
        </div>

        {/* Center: Live Patient Search & Command Palette */}
        <div className="relative flex-1 max-w-lg mx-2 flex items-center gap-2">
          {canViewPatients && (
          <div className="relative flex-1 flex items-center">
            <Search className="w-4 h-4 absolute start-3 text-slate-400 dark:text-slate-500 pointer-events-none" />
            <input
              id="global-patient-search-input"
              type="text"
              value={searchQuery}
              onChange={handleSearch}
              onFocus={() => {
                if (searchQuery.trim().length >= 2) setShowDropdown(true);
              }}
              placeholder={t('topbar.searchPlaceholder')}
              className="w-full ps-9 pe-10 py-1.5 bg-slate-100/90 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-900 border border-slate-200/90 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-[#1265F4] focus:ring-2 focus:ring-[#1265F4]/20 transition-all"
            />
            <kbd
              title={language === 'ar' ? 'اختصار: F2 للبحث عن مريض' : 'Raccourci: F2 pour rechercher un patient'}
              className="absolute end-2.5 text-[10px] font-mono font-bold text-slate-400 dark:text-slate-500 bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-300/80 dark:border-slate-700 pointer-events-none select-none"
            >
              F2
            </kbd>
          </div>
          )}

          {/* Results Dropdown */}
          {showDropdown && (
            <div className="absolute top-full start-0 w-[480px] sm:w-[560px] mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden z-50 text-xs">
              {searchResults.length === 0 ? (
                <div className="p-4 text-center text-slate-400 dark:text-slate-500">
                  {t('topbar.noResults')}
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-950">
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
                      className="w-full p-3.5 hover:bg-blue-50/70 dark:hover:bg-slate-800/80 text-start flex items-center justify-between gap-4 transition-colors group cursor-pointer"
                    >
                      <div className="flex-1 space-y-1 min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white group-hover:text-[#1265F4] transition-colors text-sm">
                          {p.fullName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
                          <span className="font-mono text-[#1265F4] dark:text-[#08B89B] font-bold" dir="ltr">{p.reference}</span>
                          <span>•</span>
                          <span dir="ltr">{p.phone || (language === 'ar' ? 'لا يوجد هاتف' : 'Pas de téléphone')}</span>
                          <span>•</span>
                          <span dir="ltr">{calculateAge(p.birthDate)} {language === 'ar' ? 'سنة' : 'ans'}</span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#1265F4] dark:text-[#08B89B] group-hover:translate-x-1 rtl:group-hover:-translate-x-1 transition-transform shrink-0 whitespace-nowrap">
                        {language === 'ar' ? 'فتح الملف ←' : 'Ouvrir dossier →'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Quick Actions, AI Assistant, Theme, Language & Doctor Badge */}
        <div className="flex items-center gap-2 shrink-0">
          {/* AI Assistant Button */}
          <button
            type="button"
            onClick={onOpenAIAssistant}
            className="w-8 h-8 flex items-center justify-center bg-gradient-to-r from-blue-600 via-teal-600 to-emerald-600 hover:opacity-95 text-white rounded-lg shadow-sm transition-all cursor-pointer active:scale-95 shrink-0"
            title={language === 'ar' ? 'المساعد الذكي MediFlow' : 'Assistant IA MediFlow'}
          >
            <Bot className="w-4 h-4" />
          </button>

          {/* Waiting Room TV Mode button */}
          {canViewWaitingRoom && (
            <button
              onClick={onOpenTvMode}
              title={t('topbar.tvMode')}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 border border-slate-200/80 dark:border-slate-700 transition-colors cursor-pointer"
            >
              <Tv className="w-3.5 h-3.5 text-[#1265F4] dark:text-[#08B89B]" />
              <span className="hidden xl:inline">{t('topbar.tvMode')}</span>
            </button>
          )}

          {/* Quick Consultation CTA */}
          {canCreateConsultations && (
            <button
              type="button"
              data-quick-action="topbar-new-consultation"
              onClick={() => onOpenNewConsultation()}
              className="px-3 py-1.5 btn-brand-primary rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>{t('topbar.newConsultation')}</span>
            </button>
          )}

          {/* Quick Patient CTA */}
          {canCreatePatients && (
            <button
              onClick={onOpenNewPatient}
              className="hidden sm:flex px-3 py-1.5 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-lg text-xs font-bold items-center gap-1.5 shadow-xs transition-all cursor-pointer border border-slate-700/50"
            >
              <UserPlus className="w-3.5 h-3.5 text-[#08B89B]" />
              <span>{t('topbar.newPatient')}</span>
            </button>
          )}

          {/* Quick Appointment CTA */}
          {canCreateAppointments && (
            <button
              onClick={onOpenNewAppointment}
              className="hidden md:flex p-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              title={t('topbar.newAppointment')}
            >
              <CalendarPlus className="w-4 h-4 text-[#10B981]" />
            </button>
          )}

          {/* Language Switcher */}
          <button
            onClick={() => setLanguage(language === 'fr' ? 'ar' : 'fr')}
            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer flex items-center justify-center shrink-0"
            title={language === 'fr' ? 'Passer en Arabe (العربية)' : 'Passer en Français (FR)'}
            aria-label={language === 'fr' ? 'Passer en Arabe' : 'Passer en Français'}
          >
            <LanguageFlag lang={language === 'fr' ? 'ar' : 'fr'} className="w-5 h-3.5" />
          </button>

          {/* Theme Switcher */}
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title={language === 'ar' ? 'الوضع المضيء / الداكن' : 'Thème Clair / Sombre'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
          </button>

          {/* Shortcuts Help Button */}
          {onOpenShortcutsHelp && (
            <button
              type="button"
              onClick={onOpenShortcutsHelp}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              title={language === 'ar' ? 'دليل اختصارات لوحة المفاتيح (F1)' : 'Guide des Raccourcis Clavier (F1)'}
            >
              <Keyboard className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            </button>
          )}

          {/* Date Display */}
          <div className="hidden lg:flex items-center ps-2 border-s border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 capitalize">
              {todayFormatted}
            </div>
          </div>

          {/* User Profile & Session Controls (Lock / Logout) */}
          <div className="flex items-center gap-2 ps-2 border-s border-slate-200 dark:border-slate-800">
            <div className="hidden sm:flex flex-col text-end">
              <span className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                {session?.displayName || currentUser?.displayName || session?.username || t('common.userFallback')}
              </span>
              <span className={`text-[10px] font-semibold self-end px-1.5 py-0.2 rounded-full border ${
                role === 'DOCTOR'
                  ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
                  : role === 'ADMIN'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800'
              }`}>
                {role === 'DOCTOR'
                  ? t('users.roleDoctor', 'Médecin')
                  : role === 'ADMIN'
                  ? t('users.roleAdmin', 'Administrateur')
                  : t('users.roleSecretary', 'Secrétaire')}
              </span>
            </div>

            {/* Lock session */}
            <button
              type="button"
              onClick={() => lockSession()}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              title={language === 'ar' ? 'قفل الجلسة' : 'Verrouiller la session'}
            >
              <Lock className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            </button>

            {/* Logout button */}
            <button
              type="button"
              onClick={() => logout()}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950/50 hover:text-rose-600 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              title={language === 'ar' ? 'تسجيل الخروج' : 'Déconnexion'}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>
    </div>
  );
};
