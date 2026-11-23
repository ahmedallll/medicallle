import React, { useState, useEffect } from 'react';
import {
  FileImage,
  Plus,
  Trash2,
  Eye,
  Download,
  Calendar,
  FileText,
  X,
  Upload,
  AlertCircle,
  Cloud,
  RefreshCw,
} from 'lucide-react';
import { Patient, MedicalAttachment, ImagingModality } from '../../types';
import { StorageRepository } from '../../services/storage';
import { formatDate } from '../../utils/formatters';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface PatientImagingSectionProps {
  patient: Patient;
  consultationId?: string;
  onRefresh?: () => void;
}

export const PatientImagingSection: React.FC<PatientImagingSectionProps> = ({
  patient,
  consultationId,
  onRefresh,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const canView = hasPermission('medical_attachments.view');
  const canUpload = hasPermission('medical_attachments.upload');
  const canDelete = hasPermission('medical_attachments.delete');

  const [attachments, setAttachments] = useState<MedicalAttachment[]>(() =>
    canView ? StorageRepository.getMedicalAttachments(patient.id, consultationId) : []
  );
  const [thumbnailUrls, setThumbnailUrls] = useState<Record<string, string>>({});

  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<MedicalAttachment | null>(null);
  const [previewResolvedUrl, setPreviewResolvedUrl] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Form states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileBase64, setFileBase64] = useState<string>('');
  const [modality, setModality] = useState<ImagingModality>('ECHOGRAPHIE');
  const [anatomicalRegion, setAnatomicalRegion] = useState('');
  const [examinationDate, setExaminationDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [reportText, setReportText] = useState('');
  const [linkedConsultationId, setLinkedConsultationId] = useState(consultationId || '');
  const [error, setError] = useState<string | null>(null);

  const consultations = StorageRepository.getDatabase().consultations.filter(
    (c) => c.patientId === patient.id
  );

  const refreshList = () => {
    setAttachments(canView ? StorageRepository.getMedicalAttachments(patient.id, consultationId) : []);
    onRefresh?.();
  };

  useEffect(() => {
    setAttachments(canView ? StorageRepository.getMedicalAttachments(patient.id, consultationId) : []);
  }, [patient.id, consultationId, canView]);

  // Lazily resolve signed URLs for cloud-stored image thumbnails
  useEffect(() => {
    if (!canView) return;
    let cancelled = false;
    const cloudImages = attachments.filter(
      (att) =>
        att.storagePath &&
        !att.dataUrl &&
        !att.fileType.includes('pdf') &&
        !thumbnailUrls[att.id]
    );
    if (cloudImages.length === 0) return;

    (async () => {
      const updates: Record<string, string> = {};
      for (const att of cloudImages) {
        try {
          const url = await StorageRepository.resolveMedicalAttachmentUrl(att);
          if (url && !cancelled) {
            updates[att.id] = url;
          }
        } catch {}
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setThumbnailUrls((prev) => ({ ...prev, ...updates }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [attachments, thumbnailUrls, canView]);

  const handleOpenPreview = async (att: MedicalAttachment) => {
    if (!canView) return;
    setPreviewAttachment(att);
    setPreviewError(null);
    if (att.dataUrl) {
      setPreviewResolvedUrl(att.dataUrl);
      setIsLoadingPreview(false);
      return;
    }
    if (thumbnailUrls[att.id] && !att.fileType.includes('pdf')) {
      setPreviewResolvedUrl(thumbnailUrls[att.id]);
      setIsLoadingPreview(false);
      return;
    }
    setPreviewResolvedUrl(null);
    setIsLoadingPreview(true);
    try {
      const resolved = await StorageRepository.resolveMedicalAttachmentUrl(att);
      if (resolved) {
        setPreviewResolvedUrl(resolved);
      } else {
        setPreviewError(t('imaging.cloudUrlError', 'Impossible de charger le document sécurisé.'));
      }
    } catch {
      setPreviewError(t('imaging.cloudUrlError', 'Impossible de charger le document sécurisé.'));
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleClosePreview = () => {
    setPreviewAttachment(null);
    setPreviewResolvedUrl(null);
    setPreviewError(null);
    setIsLoadingPreview(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 25 * 1024 * 1024) {
      setError(t('imaging.fileSizeError', 'Le fichier dépasse la taille maximale autorisée (25 Mo).'));
      return;
    }

    setSelectedFile(file);
    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      setFileBase64(loadEvent.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploading || !canUpload) return;
    setError(null);

    if (!selectedFile || !fileBase64) {
      setError(t('imaging.noFileError', 'Veuillez sélectionner un fichier image ou document PDF.'));
      return;
    }

    if (!anatomicalRegion.trim()) {
      setError(t('common.required', 'Veuillez préciser la région anatomique examinée.'));
      return;
    }

    setIsUploading(true);
    try {
      const res = await StorageRepository.addMedicalAttachment({
        patientId: patient.id,
        consultationId: linkedConsultationId || undefined,
        fileName: selectedFile.name,
        originalName: selectedFile.name,
        fileType: selectedFile.type || 'image/jpeg',
        fileSize: selectedFile.size,
        dataUrl: fileBase64,
        examinationDate: examinationDate || new Date().toISOString().slice(0, 10),
        modality,
        anatomicalRegion: anatomicalRegion.trim(),
        description: description.trim() || undefined,
        reportText: reportText.trim() || undefined,
      });

      if (!res.success) {
        setError(res.error || t('common.error', "Erreur lors de l'enregistrement de l'imagerie."));
        return;
      }

      setIsUploadModalOpen(false);
      setSelectedFile(null);
      setFileBase64('');
      setAnatomicalRegion('');
      setDescription('');
      setReportText('');
      refreshList();
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canDelete) return;
    await StorageRepository.deleteMedicalAttachment(id);
    refreshList();
  };

  const modalityLabels: Record<ImagingModality, string> = {
    ECHOGRAPHIE: t('imaging.modalities.ECHOGRAPHIE', 'Échographie'),
    RADIOGRAPHIE: t('imaging.modalities.RADIOGRAPHIE', 'Radiographie standard'),
    SCANNER_TDM: t('imaging.modalities.SCANNER', 'Scanner (TDM)'),
    IRM: t('imaging.modalities.IRM', 'IRM'),
    MAMMOGRAPHIE: t('imaging.modalities.MAMMOGRAPHIE', 'Mammographie'),
    ECG_TRACÉ: 'ECG',
    AUTRE: t('imaging.modalities.AUTRE', 'Autre document'),
  };

  if (!canView) {
    return (
      <div className="p-8 text-center text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl">
        Accès à l'imagerie médicale et aux pièces jointes restreint.
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FileImage className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{t('imaging.title', 'Imagerie Médicale & Pièces Jointes')}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('imaging.subtitle', "Radiographies, échographies, scanners, IRM et comptes-rendus d'examens")}
          </p>
        </div>

        {canUpload && (
          <button
            type="button"
            onClick={() => {
              setSelectedFile(null);
              setFileBase64('');
              setModality('ECHOGRAPHIE');
              setAnatomicalRegion('');
              setExaminationDate(new Date().toISOString().slice(0, 10));
              setDescription('');
              setReportText('');
              setError(null);
              setIsUploadModalOpen(true);
            }}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>{t('imaging.addBtn', 'Ajouter un document d’imagerie')}</span>
          </button>
        )}
      </div>

      {/* Grid of Medical Attachments */}
      {attachments.length === 0 ? (
        <div className="p-12 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 text-slate-400 text-xs space-y-2">
          <FileImage className="w-10 h-10 mx-auto opacity-40 text-slate-400" />
          <div className="font-bold text-slate-600 dark:text-slate-300">
            {t('imaging.emptyTitle', 'Aucun examen d’imagerie enregistré')}
          </div>
          <p className="max-w-md mx-auto text-[11px]">
            {t('imaging.emptyDesc', 'Importez des clichés échographiques, radiographies, scanners ou comptes-rendus PDF.')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {attachments.map((att) => {
            const isPdf = att.fileType.includes('pdf');
            const thumbSrc = att.dataUrl || thumbnailUrls[att.id] || null;

            return (
              <div
                key={att.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col hover:border-slate-300 dark:hover:border-slate-700 transition shadow-2xs group"
              >
                {/* Thumbnail / Preview Area */}
                <div
                  onClick={() => void handleOpenPreview(att)}
                  className="h-36 bg-slate-950 flex items-center justify-center relative cursor-pointer overflow-hidden group-hover:opacity-95 transition"
                >
                  {isPdf ? (
                    <div className="flex flex-col items-center gap-1.5 text-slate-300">
                      <FileText className="w-10 h-10 text-rose-400" />
                      <span className="text-xs font-mono font-bold">PDF</span>
                    </div>
                  ) : thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt={att.anatomicalRegion}
                      className="w-full h-full object-cover"
                    />
                  ) : att.storagePath ? (
                    <div className="flex flex-col items-center gap-1.5 text-indigo-300">
                      <Cloud className="w-8 h-8 text-indigo-400" />
                      <span className="text-[10px] font-bold">
                        {t('imaging.cloudStoredBadge', 'Stockage Cloud Sécurisé')}
                      </span>
                    </div>
                  ) : (
                    <FileImage className="w-12 h-12 text-slate-600" />
                  )}

                  <div className="absolute top-2 start-2 bg-slate-900/80 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-md">
                    {modalityLabels[att.modality] || att.modality}
                  </div>

                  {att.storagePath && (
                    <div
                      title={t('imaging.cloudStoredBadge', 'Stockage Cloud Sécurisé')}
                      className="absolute top-2 end-2 bg-indigo-600/90 text-white text-[9px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1"
                    >
                      <Cloud className="w-2.5 h-2.5" />
                      <span>Cloud</span>
                    </div>
                  )}

                  <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 flex items-center justify-center gap-2 transition">
                    <span className="p-2 rounded-full bg-white/20 text-white backdrop-blur-xs hover:bg-white/40">
                      <Eye className="w-4 h-4" />
                    </span>
                  </div>
                </div>

                {/* Details */}
                <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2 text-xs">
                  <div>
                    <div className="font-extrabold text-slate-900 dark:text-white flex items-center justify-between">
                      <span className="truncate">{att.anatomicalRegion}</span>
                      <span dir="ltr" className="text-[10px] text-slate-400 font-mono">
                        {Math.round(att.fileSize / 1024)} {language === 'ar' ? 'ك.ب' : 'Ko'}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span dir="ltr">{formatDate(att.examinationDate)}</span>
                    </div>

                    {att.description && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                        {att.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => void handleOpenPreview(att)}
                      className="text-blue-600 dark:text-blue-400 text-xs font-bold hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{t('common.view', 'Consulter')}</span>
                    </button>

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDelete(att.id)}
                        className="text-rose-500 hover:text-rose-700 text-xs font-semibold p-1 rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload Modal */}
      {isUploadModalOpen && (
        <div
          dir={dir}
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>{t('imaging.addBtn', "Ajouter un examen d'imagerie")}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUpload} className="p-5 space-y-4 text-xs">
              {error && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* File input */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('imaging.fileSelect', 'Sélectionner le fichier médical (Image ou PDF)')} *
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleFileChange}
                  className="w-full text-xs text-slate-500 file:me-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700 dark:file:bg-indigo-950 dark:file:text-indigo-300 hover:file:bg-indigo-100 cursor-pointer"
                />
                {selectedFile && (
                  <span dir="ltr" className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold block mt-1">
                    ✓ {selectedFile.name} ({Math.round(selectedFile.size / 1024)} {language === 'ar' ? 'ك.ب' : 'Ko'})
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('imaging.modality', 'Modalité d’imagerie')} *
                  </label>
                  <select
                    value={modality}
                    onChange={(e) => setModality(e.target.value as ImagingModality)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold cursor-pointer"
                  >
                    <option value="ECHOGRAPHIE">{t('imaging.modalities.ECHOGRAPHIE', 'Échographie')}</option>
                    <option value="RADIOGRAPHIE">{t('imaging.modalities.RADIOGRAPHIE', 'Radiographie')}</option>
                    <option value="SCANNER_TDM">{t('imaging.modalities.SCANNER', 'Scanner TDM')}</option>
                    <option value="IRM">{t('imaging.modalities.IRM', 'IRM')}</option>
                    <option value="MAMMOGRAPHIE">{t('imaging.modalities.MAMMOGRAPHIE', 'Mammographie')}</option>
                    <option value="ECG_TRACÉ">ECG</option>
                    <option value="AUTRE">{t('imaging.modalities.AUTRE', 'Autre document')}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('imaging.examDate', "Date de l'examen")} *
                  </label>
                  <input
                    type="date"
                    required
                    value={examinationDate}
                    onChange={(e) => setExaminationDate(e.target.value)}
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('imaging.region', 'Région anatomique examinée')} *
                </label>
                <input
                  type="text"
                  required
                  value={anatomicalRegion}
                  onChange={(e) => setAnatomicalRegion(e.target.value)}
                  placeholder={t('imaging.regionPlaceholder', 'ex: Thorax face, Abdomen, Genou...')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                />
              </div>

              {consultations.length > 0 && (
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('imaging.linkConsultation', 'Lier à une consultation (Optionnel)')}
                  </label>
                  <select
                    value={linkedConsultationId}
                    onChange={(e) => setLinkedConsultationId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white cursor-pointer"
                  >
                    <option value="">{t('imaging.noLinkedConsultation', '-- Aucune consultation associée --')}</option>
                    {consultations.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.reference} — {formatDate(c.date.slice(0, 10))} ({c.reason || c.diagnosis})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('imaging.description', 'Description ou titre du cliché')}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('imaging.descriptionPlaceholder', 'Description / Indication clinique...')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('imaging.report', 'Conclusion du compte rendu (Optionnel)')}
                </label>
                <textarea
                  rows={2}
                  value={reportText}
                  onChange={(e) => setReportText(e.target.value)}
                  placeholder={t('imaging.reportPlaceholder', 'Compte-rendu médical / Interprétation...')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => setIsUploadModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-semibold cursor-pointer disabled:opacity-50"
                >
                  {t('common.cancel', 'Annuler')}
                </button>
                <button
                  type="submit"
                  disabled={isUploading}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {isUploading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{t('imaging.saveBtn', "Enregistrer l'imagerie")}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-screen Lightbox & Preview Modal */}
      {previewAttachment && (
        <div
          dir={dir}
          className="fixed inset-0 z-70 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-md"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs">
                    {modalityLabels[previewAttachment.modality]}
                  </span>
                  <span>{previewAttachment.anatomicalRegion}</span>
                </h3>
                <span className="text-[11px] text-slate-400">
                  {formatDate(previewAttachment.examinationDate)} • {previewAttachment.originalName}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {(previewResolvedUrl || previewAttachment.dataUrl) && (
                  <a
                    href={previewResolvedUrl || previewAttachment.dataUrl}
                    download={previewAttachment.originalName}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    title={t('imaging.download', 'Télécharger')}
                  >
                    <Download className="w-4 h-4" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleClosePreview}
                  className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col items-center justify-center bg-slate-950 min-h-[260px]">
              {isLoadingPreview ? (
                <div className="flex flex-col items-center gap-2 text-slate-300 text-xs py-12">
                  <RefreshCw className="w-6 h-6 animate-spin text-indigo-400" />
                  <span>{t('imaging.loadingPreview', 'Chargement sécurisé du document...')}</span>
                </div>
              ) : previewError ? (
                <div className="text-rose-300 text-xs flex items-center gap-2 py-12">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{previewError}</span>
                </div>
              ) : previewAttachment.fileType.includes('pdf') && previewResolvedUrl ? (
                <iframe
                  src={previewResolvedUrl}
                  className="w-full h-[65vh] rounded-lg border border-slate-800"
                  title="PDF Preview"
                />
              ) : previewResolvedUrl ? (
                <img
                  src={previewResolvedUrl}
                  alt={previewAttachment.anatomicalRegion}
                  className="max-h-[68vh] object-contain rounded-lg shadow-xl"
                />
              ) : (
                <div className="text-white text-xs">{t('imaging.previewUnavailable', 'Aperçu non disponible.')}</div>
              )}
            </div>

            {(previewAttachment.description || previewAttachment.reportText) && (
              <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1">
                {previewAttachment.description && (
                  <div>
                    <span className="font-bold text-slate-700 dark:text-slate-300">{t('imaging.description', 'Description')} : </span>
                    <span className="text-slate-600 dark:text-slate-400">{previewAttachment.description}</span>
                  </div>
                )}
                {previewAttachment.reportText && (
                  <div>
                    <span className="font-bold text-slate-700 dark:text-slate-300">{t('imaging.report', 'Compte-rendu')} : </span>
                    <span className="text-slate-600 dark:text-slate-400">{previewAttachment.reportText}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
