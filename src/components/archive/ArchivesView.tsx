import React, { useState, useEffect, useMemo } from 'react';
import {
  Archive,
  RotateCcw,
  Trash2,
  Search,
  Filter,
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
} from 'lucide-react';
import type { ArchivableModule } from '../../types';
import { ArchiveService, MODULE_CONFIG, type ArchivedItemSummary } from '../../services/archiveService';
import { PermanentDeleteModal } from './PermanentDeleteModal';

interface ArchivesViewProps {
  currentUserRole?: string;
  currentUserId?: string;
}

export const ArchivesView: React.FC<ArchivesViewProps> = ({
  currentUserRole = 'ADMIN',
  currentUserId = 'admin',
}) => {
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

  // Load archived items
  const reloadData = () => {
    try {
      const items = ArchiveService.getAllArchivedRecords();
      setArchivedItems(items);
    } catch (err) {
      console.error('Failed to load archived items:', err);
    }
  };

  useEffect(() => {
    reloadData();
  }, []);

  // Compute module counts
  const moduleCounts = useMemo(() => {
    const counts: Record<string, number> = { all: archivedItems.length };
    Object.keys(MODULE_CONFIG).forEach((mod) => {
      counts[mod] = archivedItems.filter((i) => i.module === mod).length;
    });
    return counts;
  }, [archivedItems]);

  // Handle restore
  const handleRestore = async (item: ArchivedItemSummary) => {
    try {
      const res = await ArchiveService.restoreRecord(item.module, item.id, currentUserId);
      if (res.success) {
        setFeedback({
          type: 'success',
          message: `« ${item.title} » a été restauré avec succès dans ${item.moduleLabel}.`,
        });
        reloadData();
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Échec de la restauration.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Erreur inattendue lors de la restauration.',
      });
    }
    setTimeout(() => setFeedback(null), 5000);
  };

  // Handle permanent deletion confirmed
  const handleConfirmPermanentDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await ArchiveService.permanentlyDeleteRecord(
        deleteTarget.module,
        deleteTarget.id,
        currentUserRole
      );
      if (res.success) {
        setFeedback({
          type: 'success',
          message: `L'élément « ${deleteTarget.title} » a été définitivement supprimé.`,
        });
        reloadData();
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Échec de la suppression définitive.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Erreur inattendue.',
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

  return (
    <div className="space-y-6 pb-12 animate-fade-in">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-teal-600 rounded-2xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-12 -translate-y-8 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center space-x-4">
            <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shadow-inner">
              <Archive className="w-8 h-8 text-white" />
            </div>
            <div>
              <div className="flex items-center space-x-3">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  Archives du Cabinet
                </h1>
                <span className="px-3 py-1 bg-white/20 backdrop-blur-md text-white text-xs font-bold rounded-full">
                  {archivedItems.length} archivé{archivedItems.length > 1 ? 's' : ''}
                </span>
              </div>
              <p className="text-blue-100 text-sm mt-1 max-w-xl">
                Consultez, restaurez ou purgez en toute sécurité les éléments archivés. Les liaisons cliniques et antécédents médicaux sont rigoureusement préservés.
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
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center space-x-3">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
            )}
            <span className="text-sm font-medium">{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline hover:opacity-75"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Module Filter Tabs */}
      <div className="flex items-center space-x-2 overflow-x-auto pb-2 scrollbar-none border-b border-slate-200">
        <button
          onClick={() => setSelectedModule('all')}
          className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-all ${
            selectedModule === 'all'
              ? 'bg-slate-900 text-white shadow'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Archive className="w-4 h-4" />
          <span>Tous les modules</span>
          <span
            className={`px-2 py-0.5 text-xs rounded-full font-bold ${
              selectedModule === 'all'
                ? 'bg-white/20 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {moduleCounts.all || 0}
          </span>
        </button>

        {(Object.keys(MODULE_CONFIG) as ArchivableModule[]).map((mod) => {
          const config = MODULE_CONFIG[mod];
          const Icon = getModuleIcon(mod);
          const count = moduleCounts[mod] || 0;
          const isSelected = selectedModule === mod;

          return (
            <button
              key={mod}
              onClick={() => setSelectedModule(mod)}
              className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all ${
                isSelected
                  ? 'bg-teal-600 text-white shadow'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{config.labelFr}</span>
              <span
                className={`px-2 py-0.5 text-xs rounded-full font-bold ${
                  isSelected
                    ? 'bg-white/20 text-white'
                    : count > 0
                    ? 'bg-teal-50 text-teal-700 border border-teal-200'
                    : 'bg-slate-100 text-slate-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search and Filters Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher par référence, nom, motif, contenu..."
            className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none transition"
          />
        </div>

        <div className="flex items-center space-x-3 flex-wrap">
          {/* Date Filter */}
          <div className="flex items-center space-x-1.5 text-xs font-medium text-slate-600">
            <Calendar className="w-4 h-4 text-slate-400" />
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as any)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-teal-500 outline-none"
            >
              <option value="all">Toutes les dates</option>
              <option value="today">Aujourd'hui</option>
              <option value="week">7 derniers jours</option>
              <option value="month">30 derniers jours</option>
              <option value="older">Plus de 30 jours</option>
            </select>
          </div>

          {/* Sort By */}
          <div className="flex items-center space-x-1.5 text-xs font-medium text-slate-600">
            <ArrowUpDown className="w-4 h-4 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-teal-500 outline-none"
            >
              <option value="newest">Plus récent d'abord</option>
              <option value="oldest">Plus ancien d'abord</option>
              <option value="title">Nom / Titre (A-Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Archived List Content */}
      {filteredRecords.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
          <div className="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto text-slate-400 mb-4">
            <Archive className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-800">
            Aucun élément archivé
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto mt-1">
            {searchQuery
              ? `Aucun résultat correspondant à « ${searchQuery} » dans cette catégorie.`
              : selectedModule !== 'all'
              ? `Il n'y a aucun enregistrement archivé dans le module ${MODULE_CONFIG[selectedModule]?.labelFr || ''}.`
              : 'Toutes les archives sont actuellement vides. Lorsque vous archivez des éléments depuis les listes, ils apparaîtront ici.'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3.5 px-4">Élément & Module</th>
                  <th className="py-3.5 px-4">Détails / Contexte</th>
                  <th className="py-3.5 px-4">Archivage</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRecords.map((item) => {
                  const Icon = getModuleIcon(item.module);
                  return (
                    <tr
                      key={`${item.module}-${item.id}`}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      {/* Name & Module */}
                      <td className="py-4 px-4">
                        <div className="flex items-start space-x-3">
                          <div className="p-2.5 rounded-xl bg-slate-100 text-slate-700 flex-shrink-0 mt-0.5">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 flex items-center space-x-2">
                              <span>{item.title}</span>
                            </div>
                            <div className="flex items-center space-x-2 mt-1">
                              <span className="px-2 py-0.5 text-xs font-semibold rounded bg-slate-100 text-slate-700">
                                {item.moduleLabel}
                              </span>
                              {item.reference && (
                                <span className="text-xs font-mono text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                                  {item.reference}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Details & Reason */}
                      <td className="py-4 px-4 text-slate-600">
                        <div className="text-xs font-medium text-slate-700 line-clamp-2">
                          {item.subtitle}
                        </div>
                        {item.archiveReason && (
                          <div className="mt-1.5 inline-flex items-center space-x-1.5 text-xs bg-amber-50 text-amber-800 px-2 py-0.5 rounded-md border border-amber-200">
                            <span className="font-semibold">Motif :</span>
                            <span className="italic">{item.archiveReason}</span>
                          </div>
                        )}
                      </td>

                      {/* Archived At & By */}
                      <td className="py-4 px-4 text-xs text-slate-500 whitespace-nowrap">
                        <div className="font-semibold text-slate-700">
                          {new Date(item.archivedAt).toLocaleDateString('fr-FR', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="text-slate-400">
                          à{' '}
                          {new Date(item.archivedAt).toLocaleTimeString('fr-FR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          {item.archivedBy && ` • par ${item.archivedBy}`}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-4 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end space-x-2">
                          {/* Restore Button */}
                          <button
                            onClick={() => handleRestore(item)}
                            title="Restaurer dans la liste active"
                            className="px-3 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-700 hover:text-teal-800 border border-teal-200 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 shadow-sm"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restaurer</span>
                          </button>

                          {/* Permanent Delete Button */}
                          <button
                            onClick={() => setDeleteTarget(item)}
                            title={
                              item.canDelete
                                ? 'Supprimer définitivement'
                                : `Suppression bloquée : ${item.blockDeleteReason}`
                            }
                            className={`p-1.5 rounded-xl text-xs font-medium transition border flex items-center space-x-1 ${
                              item.canDelete
                                ? 'bg-red-50 hover:bg-red-100 text-red-600 border-red-200'
                                : 'bg-slate-100 text-slate-400 border-slate-200 hover:bg-slate-200'
                            }`}
                          >
                            {item.canDelete ? (
                              <Trash2 className="w-3.5 h-3.5" />
                            ) : (
                              <Lock className="w-3.5 h-3.5 text-slate-400" />
                            )}
                          </button>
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
      {deleteTarget && (
        <PermanentDeleteModal
          isOpen={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleConfirmPermanentDelete}
          module={deleteTarget.module}
          recordId={deleteTarget.id}
          itemName={deleteTarget.title}
          itemReference={deleteTarget.reference}
          userRole={currentUserRole}
        />
      )}
    </div>
  );
};
