import React, { useState, useEffect } from 'react';
import { AlertOctagon, ShieldAlert, Trash2, X, Lock } from 'lucide-react';
import type { ArchivableModule } from '../../types';
import { ArchiveService, MODULE_CONFIG } from '../../services/archiveService';
import { useTranslation } from '../../i18n/LanguageContext';

import { useAuth } from '../../context/AuthContext';

interface PermanentDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  module: ArchivableModule;
  recordId: string;
  itemName: string;
  itemReference?: string;
  userRole?: string;
  canPermanentDelete?: boolean;
}

export const PermanentDeleteModal: React.FC<PermanentDeleteModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  module,
  recordId,
  itemName,
  itemReference,
  userRole = 'ADMIN',
  canPermanentDelete,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const [canDelete, setCanDelete] = useState<boolean>(false);
  const [blockReason, setBlockReason] = useState<string | undefined>();
  const [confirmText, setConfirmText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && recordId) {
      const check = ArchiveService.canPermanentlyDelete(module, recordId);
      setCanDelete(check.canDelete);
      setBlockReason(check.reason);
      setConfirmText('');
    }
  }, [isOpen, module, recordId]);

  if (!isOpen) return null;

  const config = MODULE_CONFIG[module];
  const moduleLabel = config
    ? language === 'ar'
      ? config.labelAr
      : config.labelFr
    : t('common.details', 'Élément');

  const isAdmin = canPermanentDelete ?? (hasPermission('archives.permanent_delete') || userRole === 'ADMIN');
  const confirmationTargetWord = language === 'ar' ? 'حذف' : 'SUPPRIMER';
  const isWordConfirmed =
    confirmText.trim().toUpperCase() === 'SUPPRIMER' ||
    confirmText.trim() === 'حذف';

  const handlePermanentDelete = async () => {
    if (!canDelete || !isAdmin) return;
    try {
      setSubmitting(true);
      await onConfirm();
      onClose();
    } catch (err) {
      console.error('Error during permanent deletion:', err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-red-200 dark:border-red-900 overflow-hidden transform transition-all animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-red-600 to-rose-700 px-6 py-4 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/20 rounded-xl shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">
                {t('archive.deletePermanentTitle', 'Suppression Définitive')}
              </h3>
              <p className="text-xs text-red-100">
                {t('archive.deletePermanentWarning', 'Action critique & irréversible')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="p-1 rounded-lg hover:bg-white/20 transition-colors text-white/90 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {/* Target record summary */}
          <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium uppercase tracking-wider">
              {moduleLabel}
            </div>
            <div className="text-sm font-bold text-slate-800 dark:text-slate-100 break-words">
              {itemName}
            </div>
            {itemReference && (
              <div dir="ltr" className="inline-block px-2 py-0.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-mono rounded">
                {itemReference}
              </div>
            )}
          </div>

          {!isAdmin ? (
            /* Role blocked */
            <div className="p-4 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-xl flex items-start gap-3 text-amber-900 dark:text-amber-100">
              <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed space-y-1">
                <p className="font-bold">
                  {t('archive.adminOnlyDelete', 'La suppression définitive nécessite les droits Administrateur.')}
                </p>
              </div>
            </div>
          ) : !canDelete ? (
            /* Integrity / Safety blocked */
            <div className="p-4 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl flex items-start gap-3 text-red-900 dark:text-red-100">
              <AlertOctagon className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed space-y-1.5">
                <p className="font-bold text-sm text-red-700 dark:text-red-400">
                  {t('archive.cannotDelete', 'Suppression bloquée par intégrité clinique')}
                </p>
                <p className="text-slate-700 dark:text-slate-300">{blockReason}</p>
              </div>
            </div>
          ) : (
            /* Allowed for permanent deletion */
            <div className="space-y-4">
              <div className="p-4 bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800 rounded-xl flex items-start gap-3 text-red-950 dark:text-red-100">
                <AlertOctagon className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed space-y-1">
                  <p className="font-bold text-red-800 dark:text-red-300">
                    {t('archive.deletePermanentWarning', 'Action critique & irréversible. Les données seront définitivement effacées du système.')}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t('archive.typeToConfirm', 'Pour confirmer, veuillez saisir ci-dessous le mot :')}{' '}
                  <span className="text-red-600 font-bold font-mono">"{confirmationTargetWord}"</span>
                </label>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder={confirmationTargetWord}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none"
                  disabled={submitting}
                />
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            {canDelete && isAdmin ? t('common.cancel', 'Annuler') : t('common.close', 'Fermer')}
          </button>

          {canDelete && isAdmin && (
            <button
              type="button"
              onClick={handlePermanentDelete}
              disabled={!isWordConfirmed || submitting}
              className="px-5 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-xs transition flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? (
                <span>{t('common.loading', 'Chargement en cours...')}</span>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>{t('archive.deletePermanent', 'Supprimer définitivement')}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
