import React, { useRef, useState } from 'react';
import {
  FileUp,
  FileText,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RotateCcw,
  Sparkles,
  Check,
} from 'lucide-react';
import type { ClinicSettings, OrdonnancePdfModel, PaperSize } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  PAPER_MM_DIMENSIONS,
  getDefaultModelMargins,
  sanitizeOrdonnanceModel,
  validateAndProcessOrdonnancePdf,
} from '../../services/ordonnanceModelService';

interface OrdonnanceModelCardProps {
  settings: ClinicSettings;
  canEdit: boolean;
  onUpdateModel: (model: OrdonnancePdfModel | undefined, alignPaperSize?: PaperSize) => Promise<void> | void;
}

export const OrdonnanceModelCard: React.FC<OrdonnanceModelCardProps> = ({
  settings,
  canEdit,
  onUpdateModel,
}) => {
  const { t, language } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const currentModel = sanitizeOrdonnanceModel(settings.ordonnanceModel);
  const currentPaperSize = settings.prescriptionPaperSize === 'A4' ? 'A4' : 'A5';

  const handleFileSelection = async (file?: File | null) => {
    if (!file || !canEdit) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setConfirmRemove(false);
    setIsProcessing(true);

    try {
      const result = await validateAndProcessOrdonnancePdf(file, language);
      if (!result.valid || !result.model) {
        setErrorMessage(
          result.error ||
            t(
              'ordonnanceModel.invalidPdfFallback',
              'Le fichier sélectionné n’est pas un échantillon PDF valide au format A4 ou A5.'
            )
        );
        return;
      }

      await onUpdateModel(result.model, result.model.paperSize);
      setSuccessMessage(
        `${t('ordonnanceModel.uploadSuccessPrefix', 'Modèle PDF importé et activé')} (${result.model.paperSize} — ${result.model.widthMm} × ${result.model.heightMm} mm)`
      );
      setTimeout(() => setSuccessMessage(null), 5000);
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          t(
            'ordonnanceModel.unexpectedError',
            "Une erreur est survenue lors du traitement du fichier PDF."
          )
      );
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleToggleEnabled = async (nextEnabled: boolean) => {
    if (!canEdit || !currentModel) return;
    setErrorMessage(null);
    const updated: OrdonnancePdfModel = {
      ...currentModel,
      enabled: nextEnabled,
    };
    await onUpdateModel(updated, nextEnabled ? currentModel.paperSize : undefined);
  };

  const handleUpdateField = async (patch: Partial<OrdonnancePdfModel>) => {
    if (!canEdit || !currentModel) return;
    const updated: OrdonnancePdfModel = {
      ...currentModel,
      ...patch,
    };
    await onUpdateModel(updated);
  };

  const handleResetMargins = async () => {
    if (!canEdit || !currentModel) return;
    const defaults = getDefaultModelMargins(currentModel.paperSize);
    await handleUpdateField(defaults);
  };

  const handleConfirmDelete = async () => {
    if (!canEdit) return;
    setConfirmRemove(false);
    setErrorMessage(null);
    setSuccessMessage(null);
    await onUpdateModel(undefined);
  };

  const pageMm = currentModel ? PAPER_MM_DIMENSIONS[currentModel.paperSize] : PAPER_MM_DIMENSIONS.A5;
  const defaults = currentModel ? getDefaultModelMargins(currentModel.paperSize) : getDefaultModelMargins('A5');
  const topMm = currentModel?.contentTopMm ?? defaults.contentTopMm;
  const bottomMm = currentModel?.contentBottomMm ?? defaults.contentBottomMm;
  const sideMm = currentModel?.contentSideMm ?? defaults.contentSideMm;

  const formatSizeMismatch =
    currentModel && currentModel.enabled && currentModel.paperSize !== currentPaperSize;

  return (
    <div
      data-testid="ordonnance-model-card"
      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              {t('ordonnanceModel.sectionTitle', "Modèle d'Ordonnance Existant (PDF)")}
            </h2>
            <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
              {t('ordonnanceModel.acceptedFormatsBadge', 'PDF A4 ou A5 uniquement')}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t(
              'ordonnanceModel.sectionDesc',
              "Si votre cabinet dispose déjà d'un modèle d'ordonnance pré-imprimé ou conçu graphiquement, importez son échantillon au format PDF (A4 ou A5 uniquement)."
            )}
          </p>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        disabled={!canEdit || isProcessing}
        data-testid="ordonnance-model-file-input"
        onChange={(e) => {
          void handleFileSelection(e.target.files?.[0]);
        }}
      />

      {errorMessage && (
        <div
          role="alert"
          data-testid="ordonnance-model-error"
          className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-start gap-2.5 text-rose-700 dark:text-rose-300 text-xs font-medium"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          data-testid="ordonnance-model-success"
          className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2 text-emerald-700 dark:text-emerald-300 text-xs font-semibold"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {!currentModel ? (
        <div
          onDragOver={(e) => {
            if (!canEdit || isProcessing) return;
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (!canEdit || isProcessing) return;
            const dropped = e.dataTransfer.files?.[0];
            void handleFileSelection(dropped);
          }}
          className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
            isDragging
              ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30'
          }`}
        >
          <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto mb-3">
            {isProcessing ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileUp className="w-5 h-5" />}
          </div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {isProcessing
              ? t('ordonnanceModel.analyzingPdf', 'Analyse des dimensions A4/A5 et préparation du modèle...')
              : t('ordonnanceModel.dropzoneTitle', "Importer un modèle d'ordonnance PDF (A4 ou A5)")}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            {t(
              'ordonnanceModel.dropzoneHint',
              'Formats strictement acceptés : A4 portrait (210 × 297 mm) ou A5 portrait (148 × 210 mm), fichier .pdf jusqu’à 15 Mo.'
            )}
          </p>

          {canEdit && (
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => fileInputRef.current?.click()}
              data-testid="ordonnance-model-upload-btn"
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors shadow-xs cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              {t('ordonnanceModel.choosePdfBtn', 'Choisir un fichier PDF (A4 / A5)')}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-5 items-start">
          {/* Preview with printable safe-zone overlay */}
          <div className="space-y-2">
            <div
              className="relative w-full max-w-[220px] mx-auto bg-white rounded-lg border border-slate-300 dark:border-slate-700 shadow-sm overflow-hidden"
              style={{
                aspectRatio: `${pageMm.widthMm} / ${pageMm.heightMm}`,
              }}
            >
              <img
                src={currentModel.renderedImageDataUrl}
                alt={currentModel.fileName}
                className="w-full h-full object-fill block"
              />
              {/* Safe content area guide */}
              <div
                aria-hidden="true"
                className="absolute border border-dashed border-blue-500/80 bg-blue-500/5 pointer-events-none flex items-center justify-center"
                style={{
                  top: `${((topMm / pageMm.heightMm) * 100).toFixed(2)}%`,
                  bottom: `${((bottomMm / pageMm.heightMm) * 100).toFixed(2)}%`,
                  left: `${((sideMm / pageMm.widthMm) * 100).toFixed(2)}%`,
                  right: `${((sideMm / pageMm.widthMm) * 100).toFixed(2)}%`,
                }}
              >
                <span className="px-1.5 py-0.5 rounded bg-blue-600/85 text-white text-[9px] font-semibold tracking-wide text-center">
                  {t('ordonnanceModel.printableZoneLabel', 'Zone ordonnance')}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
              {t('ordonnanceModel.previewGuideNote', 'Cadre bleu = zone d’impression du texte')}
            </p>
          </div>

          {/* Model Controls & Calibration */}
          <div className="space-y-4 min-w-0">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {currentModel.fileName}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-bold">
                      {currentModel.paperSize}
                    </span>
                    <span dir="ltr" className="font-mono">
                      {currentModel.widthMm} × {currentModel.heightMm} mm
                    </span>
                    {currentModel.pageCount > 1 && (
                      <span>
                        • {t('ordonnanceModel.pageOneUsed', 'Page 1 sur')} {currentModel.pageCount}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={currentModel.enabled}
                  disabled={!canEdit}
                  onChange={(e) => void handleToggleEnabled(e.target.checked)}
                  data-testid="ordonnance-model-enable-toggle"
                  className="sr-only peer"
                />
                <span className="w-9 h-5 rounded-full bg-slate-300 dark:bg-slate-700 peer-checked:bg-blue-600 relative transition-colors after:content-[''] after:absolute after:top-0.5 after:start-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4 rtl:peer-checked:after:-translate-x-4" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {currentModel.enabled
                    ? t('ordonnanceModel.statusActive', 'Modèle activé')
                    : t('ordonnanceModel.statusInactive', 'Modèle désactivé')}
                </span>
              </label>
            </div>

            {formatSizeMismatch && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs flex flex-wrap items-center justify-between gap-2">
                <span>
                  {t(
                    'ordonnanceModel.paperMismatchWarning',
                    `Votre modèle PDF est au format ${currentModel.paperSize}, mais vos ordonnances sont actuellement réglées sur ${currentPaperSize}.`
                  )}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void onUpdateModel(currentModel, currentModel.paperSize)}
                    className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3 h-3" />
                    {`${t('ordonnanceModel.alignFormatBtn', 'Aligner sur')} ${currentModel.paperSize}`}
                  </button>
                )}
              </div>
            )}

            {/* Header suppression & margin calibration */}
            <div className="space-y-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  {t('ordonnanceModel.calibrationTitle', "Positionnement du texte sur votre modèle")}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void handleResetMargins()}
                    className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {t('ordonnanceModel.resetMarginsBtn', 'Marges par défaut')}
                  </button>
                )}
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentModel.hideDefaultHeaderAndFooter !== false}
                  disabled={!canEdit}
                  onChange={(e) =>
                    void handleUpdateField({ hideDefaultHeaderAndFooter: e.target.checked })
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>
                  <strong className="font-semibold">
                    {t(
                      'ordonnanceModel.hideDefaultHeaderLabel',
                      "Masquer l'en-tête, le filigrane et le pied de page par défaut"
                    )}
                  </strong>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t(
                      'ordonnanceModel.hideDefaultHeaderHint',
                      'Recommandé si votre PDF contient déjà les coordonnées du médecin et le pied de page.'
                    )}
                  </span>
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('ordonnanceModel.marginTopMm', 'Marge haute (mm)')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={currentModel.paperSize === 'A4' ? 140 : 100}
                    disabled={!canEdit}
                    value={topMm}
                    onChange={(e) =>
                      void handleUpdateField({
                        contentTopMm: Math.max(0, Math.min(currentModel.paperSize === 'A4' ? 140 : 100, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('ordonnanceModel.marginBottomMm', 'Marge basse (mm)')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={currentModel.paperSize === 'A4' ? 100 : 75}
                    disabled={!canEdit}
                    value={bottomMm}
                    onChange={(e) =>
                      void handleUpdateField({
                        contentBottomMm: Math.max(0, Math.min(currentModel.paperSize === 'A4' ? 100 : 75, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('ordonnanceModel.marginSideMm', 'Marges latérales (mm)')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={currentModel.paperSize === 'A4' ? 50 : 35}
                    disabled={!canEdit}
                    value={sideMm}
                    onChange={(e) =>
                      void handleUpdateField({
                        contentSideMm: Math.max(0, Math.min(currentModel.paperSize === 'A4' ? 50 : 35, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {isProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
                  {t('ordonnanceModel.replacePdfBtn', 'Remplacer par un autre PDF (A4 / A5)')}
                </button>

                {confirmRemove ? (
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800">
                    <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                      {t('ordonnanceModel.confirmRemoveText', 'Supprimer ce modèle ?')}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleConfirmDelete()}
                      data-testid="ordonnance-model-confirm-delete"
                      className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      {t('common.confirm', 'Confirmer')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(false)}
                      className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {t('common.cancel', 'Annuler')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(true)}
                    data-testid="ordonnance-model-remove-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t('ordonnanceModel.removePdfBtn', 'Supprimer le modèle')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
