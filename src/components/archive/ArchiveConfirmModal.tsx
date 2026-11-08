import React, { useState } from 'react';
import { Archive, AlertTriangle, X } from 'lucide-react';
import type { ArchivableModule } from '../../types';
import { MODULE_CONFIG } from '../../services/archiveService';
import { useTranslation } from '../../i18n/LanguageContext';

interface ArchiveConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => Promise<void> | void;
  module: ArchivableModule;
  itemName: string;
  itemReference?: string;
  isSubmitting?: boolean;
}

export const ArchiveConfirmModal: React.FC<ArchiveConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  module,
  itemName,
  itemReference,
  isSubmitting = false,
}) => {
  const { t, language, dir } = useTranslation();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const config = MODULE_CONFIG[module];
  const moduleLabel = config
    ? language === 'ar'
      ? config.labelAr
      : config.labelFr
    : t('common.details', 'Élément');

  const handleConfirm = async () => {
    try {
      setSubmitting(true);
      await onConfirm(reason.trim() || undefined);
      setReason('');
      onClose();
    } catch (err) {
      console.error('Error archiving record:', err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden transform transition-all animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-amber-500 to-amber-600 px-6 py-4 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/20 rounded-xl shrink-0">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">
                {t('archive.confirmArchive', 'Archiver cet élément')} ({moduleLabel})
              </h3>
              <p className="text-xs text-amber-100">
                {t('archive.moveToCabinetArchives', 'Déplacer vers les archives du cabinet')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting || isSubmitting}
            className="p-1 rounded-lg hover:bg-white/20 transition-colors text-white/90 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          <div className="flex items-start gap-3 p-3.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-xl text-amber-900 dark:text-amber-100">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed space-y-1">
              <p className="font-semibold">
                {t('archive.sureToArchive', 'Êtes-vous sûr de vouloir archiver cet enregistrement ?')}
              </p>
              <p className="text-amber-800 dark:text-amber-200">
                {t(
                  'archive.confirmArchiveNotice',
                  "L'élément sera retiré de la liste active principale, mais toutes ses données, son historique clinique et ses liaisons restent scrupuleusement conservés dans les Archives."
                )}
              </p>
            </div>
          </div>

          {/* Record info box */}
          <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium uppercase tracking-wider">
              {moduleLabel}
            </div>
            <div className="text-sm font-bold text-slate-800 dark:text-slate-100 break-words">
              {itemName}
            </div>
            {itemReference && (
              <div dir="ltr" className="inline-block px-2 py-0.5 bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-mono rounded">
                {itemReference}
              </div>
            )}
          </div>

          {/* Reason input */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('archive.reason', "Motif de l'archivage")}{' '}
              <span className="text-slate-400 font-normal">({t('common.optional', 'optionnel')})</span>
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('archive.reasonPlaceholder', "Précisez la raison de l'archivage (optionnel)...")}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition"
              disabled={submitting || isSubmitting}
            />
          </div>
        </div>

        {/* Actions */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting || isSubmitting}
            className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            {t('common.cancel', 'Annuler')}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting || isSubmitting}
            className="px-5 py-2 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {submitting || isSubmitting ? (
              <span>{t('archive.restoring', 'Archivage en cours...')}</span>
            ) : (
              <>
                <Archive className="w-4 h-4" />
                <span>{t('common.archive', 'Archiver')}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
