import React, { useState, useEffect, useMemo } from 'react';
import {
  Archive,
  RotateCcw,
  Trash2,
  Search,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Users,
  Stethoscope,
  FileText,
  CalendarDays,
  Clock,
  FolderOpen,
  CreditCard,
  Pill,
  Activity,
  MessageSquare,
  Shield,
  ArrowUpDown,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import type { ArchivableModule } from '../../types';
import { ArchiveService, MODULE_CONFIG, type ArchivedItemSummary } from '../../services/archiveService';
import { PermanentDeleteModal } from './PermanentDeleteModal';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface ArchivesViewProps {
  currentUserRole?: string;
  currentUserId?: string;
}

export const ArchivesView: React.FC<ArchivesViewProps> = ({
  currentUserRole = 'ADMIN',
  currentUserId = 'admin',
}) => {
  const { t, language, dir } = useTranslation();
  const { actor, hasPermission, hasAnyPermission, canAccessModule, currentUser, role } = useAuth();

  const canView = hasPermission('archive.view');
  const canRestore = hasPermission('archive.restore');
  const canDeletePermanent = hasPermission('archive.delete_permanent');

  const [archivedItems, setArchivedItems] = useState<ArchivedItemSummary[]>([]);
  const [selectedModule, setSelectedModule] = useState<ArchivableModule | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month' | 'older'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title'>('newest');

  // Deletion modal state
  const [deleteTarget, setDeleteTarget] = useState<ArchivedItemSummary | null>(null);

  // Toast / feedback message
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Load archived items scoped by current actor permissions
  const reloadData = () => {
    if (!canView) {
      setArchivedItems([]);
      return;
    }
    try {
      const items = ArchiveService.getAllArchivedRecords(undefined, actor);
      setArchivedItems(items);
    } catch (err) {
      console.error('Failed to load archived items:', err);
    }
  };

  useEffect(() => {
    reloadData();
  }, [actor, canView]);

  // Compute module counts
  const moduleCounts = useMemo(() => {
    const counts: Record<string, number> = { all: archivedItems.length };
    Object.keys(MODULE_CONFIG).forEach((mod) => {
      counts[mod] = archivedItems.filter((i) => i.module === mod).length;
    });
    return counts;
  }, [archivedItems]);

  const getModuleLocalizedLabel = (mod: ArchivableModule) => {
    const cfg = MODULE_CONFIG[mod];
    if (!cfg) return mod;
    return language === 'ar' ? cfg.labelAr : cfg.labelFr;
  };

  const isModuleTabVisible = (mod: ArchivableModule): boolean => {
    const archiveToAppModule: Record<ArchivableModule, string> = {
      patients: 'patients',
      consultations: 'consultations',
      prescriptions: 'prescriptions',
      appointments: 'appointments',
      waiting_queue: 'waiting_room',
      medical_documents: 'documents',
      billing: 'billing',
      medications: 'medications',
      medical_acts: 'settings',
      messages: 'messages',
      users: 'users',
    };
    if (mod === 'medical_acts') {
      return hasAnyPermission(['medical_acts.view', 'medical_acts.manage']);
    }
    return canAccessModule(archiveToAppModule[mod]);
  };

  // Handle restore
  const handleRestore = async (item: ArchivedItemSummary) => {
    if (!canRestore) return;
    try {
      const actorIdentifier = currentUser?.username || currentUser?.displayName || currentUserId;
      const res = await ArchiveService.restoreRecord(item.module, item.id, actorIdentifier);
      const modLabel = getModuleLocalizedLabel(item.module);
      if (res.success) {
        setFeedback({
          type: 'success',
          message: `« ${item.title} » ${t('archive.restoreSuccess', 'a été restauré avec succès dans')} ${modLabel}.`,
        });
        reloadData();
      } else {
        setFeedback({
          type: 'error',
          message: res.error || t('archive.restoreError', 'Échec de la restauration.'),
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || t('archive.restoreError', 'Erreur inattendue lors de la restauration.'),
      });
    }
    setTimeout(() => setFeedback(null), 5000);
  };

  // Handle permanent deletion confirmed
  const handleConfirmPermanentDelete = async () => {
    if (!deleteTarget || !canDeletePermanent) return;
    try {
      const res = await ArchiveService.permanentlyDeleteRecord(
        deleteTarget.module,
        deleteTarget.id,
        actor ?? (role || currentUserRole)
      );
      if (res.success) {
        setFeedback({
          type: 'success',
          message: t('archive.deletePermanentSuccess', "L'élément a été définitivement supprimé."),
        });
        reloadData();
      } else {
        setFeedback({
          type: 'error',
          message: res.error || t('archive.deletePermanentError', 'Échec de la suppression définitive.'),
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || t('archive.deletePermanentError', 'Erreur inattendue.'),
      });
    }
    setTimeout(() => setFeedback(null), 5000);
  };

  // Filtered & sorted records
  const filteredRecords = useMemo(() => {
    return archivedItems
      .filter((item) => {
        // Module filter
        if (selectedModule !== 'all' && item.module !== selectedModule) {
          return false;
        }

        // Search filter
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchTitle = item.title.toLowerCase().includes(q);
          const matchSub = item.subtitle.toLowerCase().includes(q);
          const matchRef = item.reference.toLowerCase().includes(q);
          const matchReason = (item.archiveReason || '').toLowerCase().includes(q);
          if (!matchTitle && !matchSub && !matchRef && !matchReason) {
            return false;
          }
        }

        // Date filter
        if (dateFilter !== 'all') {
          const itemDate = new Date(item.archivedAt).getTime();
          const now = Date.now();
          const oneDay = 24 * 60 * 60 * 1000;

          if (dateFilter === 'today' && now - itemDate > oneDay) return false;
          if (dateFilter === 'week' && now - itemDate > 7 * oneDay) return false;
          if (dateFilter === 'month' && now - itemDate > 30 * oneDay) return false;
          if (dateFilter === 'older' && now - itemDate <= 30 * oneDay) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'newest') {
          return new Date(b.archivedAt).getTime() - new Date(a.archivedAt).getTime();
        }
        if (sortBy === 'oldest') {
          return new Date(a.archivedAt).getTime() - new Date(b.archivedAt).getTime();
        }
        if (sortBy === 'title') {
          return a.title.localeCompare(b.title);
        }
        return 0;
      });
  }, [archivedItems, selectedModule, searchQuery, dateFilter, sortBy]);

  // Module Icon Helper
  const getModuleIcon = (mod: ArchivableModule) => {
    switch (mod) {
      case 'patients':
        return Users;
      case 'consultations':
        return Stethoscope;
      case 'prescriptions':
        return FileText;
      case 'appointments':
        return CalendarDays;
      case 'waiting_queue':
        return Clock;
      case 'medical_documents':
        return FolderOpen;
      case 'billing':
        return CreditCard;
      case 'medications':
        return Pill;
      case 'medical_acts':
        return Activity;
      case 'messages':
        return MessageSquare;
      case 'users':
        return Shield;
      default:
        return Archive;
    }
  };

  if (!canView) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('archive.accessDeniedDesc', 'Votre rôle ne dispose pas de la permission requise pour consulter les archives.')}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6 pb-12 animate-fade-in">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-teal-600 rounded-2xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="absolute end-0 top-0 translate-x-12 -translate-y-8 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shadow-inner shrink-0">
              <Archive className="w-8 h-8 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  {t('archive.title', 'Archives du Cabinet')}
                </h1>
                <span className="px-3 py-1 bg-white/20 backdrop-blur-md text-white text-xs font-bold rounded-full">
                  {archivedItems.length} {archivedItems.length > 1 ? t('archive.itemCountPlural', 'archivés') : t('archive.itemCount', 'archivé')}
                </span>
              </div>
              <p className="text-blue-100 text-sm mt-1 max-w-xl">
                {t('archive.subtitle', 'Consultez, restaurez ou purgez en toute sécurité les éléments archivés. Les liaisons cliniques et antécédents médicaux sont rigoureusement préservés.')}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Feedback banner */}
      {feedback && (
        <div
          className={`p-4 rounded-xl flex items-center justify-between border shadow-sm transition-all ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
              : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
          }`}
        >
          <div className="flex items-center gap-3">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
            )}
            <span className="text-sm font-medium">{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline hover:opacity-75 cursor-pointer"
          >
            {t('common.close', 'Fermer')}
          </button>
        </div>
      )}

      {/* Module Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none border-b border-slate-200 dark:border-slate-800">
        <button
          onClick={() => setSelectedModule('all')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
            selectedModule === 'all'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <Archive className="w-4 h-4" />
          <span>{t('archive.allModules', 'Tous les modules')}</span>
          <span
            className={`px-2 py-0.5 text-xs rounded-full font-bold ${
              selectedModule === 'all'
                ? 'bg-white/20 text-white dark:bg-slate-900/20 dark:text-slate-900'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {moduleCounts.all || 0}
          </span>
        </button>

        {(Object.keys(MODULE_CONFIG) as ArchivableModule[])
          .filter(isModuleTabVisible)
          .map((mod) => {
          const modLabel = getModuleLocalizedLabel(mod);
          const Icon = getModuleIcon(mod);
          const count = moduleCounts[mod] || 0;
          const isSelected = selectedModule === mod;

          return (
            <button
              key={mod}
              onClick={() => setSelectedModule(mod)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                isSelected
                  ? 'bg-teal-600 text-white shadow'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{modLabel}</span>
              <span
                className={`px-2 py-0.5 text-xs rounded-full font-bold ${
                  isSelected
                    ? 'bg-white/20 text-white'
                    : count > 0
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search and Filters Toolbar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('archive.searchPlaceholder', 'Rechercher dans les archives (titre, sous-titre, référence, motif)...')}
            className="w-full ps-10 pe-4 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition"
          />
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Date Filter */}
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as any)}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-teal-500 outline-none cursor-pointer"
            >
              <option value="all">{t('archive.filterDate', 'Toutes les dates')}</option>
              <option value="today">{t('archive.filterDateToday', "Aujourd'hui")}</option>
              <option value="week">{t('archive.filterDateWeek', '7 derniers jours')}</option>
              <option value="month">{t('archive.filterDateMonth', '30 derniers jours')}</option>
              <option value="older">{t('archive.filterDateOlder', 'Plus de 30 jours')}</option>
            </select>
          </div>

          {/* Sort By */}
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
            <ArrowUpDown className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-teal-500 outline-none cursor-pointer"
            >
              <option value="newest">{t('archive.sortNewest', 'Plus récents')}</option>
              <option value="oldest">{t('archive.sortOldest', 'Plus anciens')}</option>
              <option value="title">{t('archive.sortTitle', 'Titre A-Z')}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Archived List Content */}
      {filteredRecords.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center shadow-xs">
          <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center mx-auto text-slate-400 mb-4">
            <Archive className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-800 dark:text-slate-200">
            {t('archive.emptyTitle', 'Aucun élément archivé')}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1">
            {searchQuery
              ? `${t('topbar.noResults', 'Aucun résultat trouvé')} « ${searchQuery} »`
              : selectedModule !== 'all'
              ? `${t('archive.emptyDesc', 'Les éléments que vous archivez depuis les différents modules apparaîtront ici.')} (${getModuleLocalizedLabel(selectedModule)})`
              : t('archive.emptyDesc', 'Les éléments que vous archivez depuis les différents modules apparaîtront ici.')}
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3.5 px-4 text-start">{t('common.details', 'Élément & Module')}</th>
                  <th className="py-3.5 px-4 text-start">{t('common.notes', 'Détails / Contexte')}</th>
                  <th className="py-3.5 px-4 text-start">{t('archive.archivedAt', 'Archivage')}</th>
                  <th className="py-3.5 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredRecords.map((item) => {
                  const Icon = getModuleIcon(item.module);
                  const modLabel = getModuleLocalizedLabel(item.module);
                  return (
                    <tr
                      key={`${item.module}-${item.id}`}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      {/* Name & Module */}
                      <td className="py-4 px-4">
                        <div className="flex items-start gap-3">
                          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0 mt-0.5">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                              <span>{item.title}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="px-2 py-0.5 text-xs font-semibold rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                {modLabel}
                              </span>
                              {item.reference && (
                                <span dir="ltr" className="text-xs font-mono text-slate-500 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                                  {item.reference}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Details & Reason */}
                      <td className="py-4 px-4 text-slate-600 dark:text-slate-400">
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-300 line-clamp-2">
                          {item.subtitle}
                        </div>
                        {item.archiveReason && (
                          <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800">
                            <span className="font-semibold">{t('archive.reason', 'Motif')} :</span>
                            <span className="italic">{item.archiveReason}</span>
                          </div>
                        )}
                      </td>

                      {/* Archived At & By */}
                      <td className="py-4 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <div className="font-semibold text-slate-700 dark:text-slate-300" dir="ltr">
                          {new Date(item.archivedAt).toLocaleDateString(language === 'ar' ? 'ar-DZ' : 'fr-FR', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="text-slate-400" dir="ltr">
                          {new Date(item.archivedAt).toLocaleTimeString(language === 'ar' ? 'ar-DZ' : 'fr-FR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          {item.archivedBy && ` • ${item.archivedBy}`}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-4 px-4 text-end whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          {/* Restore Button */}
                          {canRestore && (
                            <button
                              type="button"
                              onClick={() => handleRestore(item)}
                              title={t('archive.restore', 'Restaurer')}
                              className="px-3 py-1.5 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('archive.restore', 'Restaurer')}</span>
                            </button>
                          )}

                          {/* Permanent Delete Button */}
                          {canDeletePermanent && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              title={
                                item.canDelete
                                  ? t('archive.deletePermanent', 'Supprimer définitivement')
                                  : `${t('archive.cannotDelete', 'Suppression bloquée')} : ${item.blockDeleteReason}`
                              }
                              className={`p-1.5 rounded-xl text-xs font-medium transition border flex items-center gap-1 cursor-pointer ${
                                item.canDelete
                                  ? 'bg-red-50 dark:bg-red-950/60 hover:bg-red-100 text-red-600 border-red-200 dark:border-red-800'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
                              }`}
                            >
                              {item.canDelete ? (
                                <Trash2 className="w-3.5 h-3.5" />
                              ) : (
                                <Lock className="w-3.5 h-3.5 text-slate-400" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Permanent Delete Modal */}
      {canDeletePermanent && deleteTarget && (
        <PermanentDeleteModal
          isOpen={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleConfirmPermanentDelete}
          module={deleteTarget.module}
          recordId={deleteTarget.id}
          itemName={deleteTarget.title}
          itemReference={deleteTarget.reference}
          userRole={role || currentUserRole}
          actor={actor}
        />
      )}
    </div>
  );
};
