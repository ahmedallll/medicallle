import React, { useState, useEffect } from 'react';
import { AlertOctagon, ShieldAlert, Trash2, X, Lock } from 'lucide-react';
import type { ArchivableModule } from '../../types';
import { ArchiveService, MODULE_CONFIG } from '../../services/archiveService';

interface PermanentDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  module: ArchivableModule;
  recordId: string;
  itemName: string;
  itemReference?: string;
  userRole?: string;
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
}) => {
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

  const config = MODULE_CONFIG[module] || { labelFr: 'Élément' };
  const isAdmin = userRole === 'ADMIN';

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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-red-200 overflow-hidden transform transition-all animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-red-600 to-rose-700 px-6 py-4 flex items-center justify-between text-white">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-white/20 rounded-xl">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">Suppression Définitive</h3>
              <p className="text-xs text-red-100">Action critique & irréversible</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="p-1 rounded-lg hover:bg-white/20 transition-colors text-white/90 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {/* Target record summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1">
            <div className="text-xs text-slate-500 font-medium uppercase tracking-wider">
              {config.labelFr}
            </div>
            <div className="text-sm font-bold text-slate-800 break-words">
              {itemName}
            </div>
            {itemReference && (
              <div className="inline-block px-2 py-0.5 bg-slate-200 text-slate-700 text-xs font-mono rounded">
                {itemReference}
              </div>
            )}
          </div>

          {!isAdmin ? (
            /* Role blocked */
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start space-x-3 text-amber-900">
              <Lock className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed space-y-1">
                <p className="font-bold">Privilèges Administrateur Requis</p>
                <p>
                  Seul un administrateur du cabinet dispose des autorisations requises pour supprimer définitivement des archives médicales.
                </p>
              </div>
            </div>
          ) : !canDelete ? (
            /* Integrity / Safety blocked */
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start space-x-3 text-red-900">
              <AlertOctagon className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed space-y-1.5">
                <p className="font-bold text-sm text-red-700">Suppression définitive interdite</p>
                <p className="text-slate-700">{blockReason}</p>
                <div className="p-2.5 bg-white/80 rounded-lg border border-red-200 text-slate-600 mt-2">
                  <span className="font-semibold text-slate-800">Sécurité médico-légale : </span>
                  MediFlow DZ garantit la traçabilité des soins et l'intégrité de la comptabilité. Les dossiers liés à des consultations, ordonnances, factures ou antécédents médicaux restent archivés de façon permanente sans possibilité d'effacement accidentel.
                </div>
              </div>
            </div>
          ) : (
            /* Allowed for permanent deletion */
            <div className="space-y-4">
              <div className="p-4 bg-red-50 border border-red-300 rounded-xl flex items-start space-x-3 text-red-950">
                <AlertOctagon className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed space-y-1">
                  <p className="font-bold text-red-800">Avertissement de non-récupération</p>
                  <p>
                    Cette opération va supprimer <strong>définitivement</strong> cet enregistrement de la base SQLite locale.
                    Aucune restauration ne sera possible après validation.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Tapez <span className="text-red-600 font-mono font-bold">SUPPRIMER</span> pour confirmer :
                </label>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="SUPPRIMER"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none font-mono"
                  disabled={submitting}
                />
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end space-x-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition"
          >
            {canDelete && isAdmin ? 'Annuler' : 'Fermer'}
          </button>

          {canDelete && isAdmin && (
            <button
              type="button"
              onClick={handlePermanentDelete}
              disabled={confirmText.trim() !== 'SUPPRIMER' || submitting}
              className="px-5 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm transition flex items-center space-x-2 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <span>Suppression en cours...</span>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>Supprimer définitivement</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
