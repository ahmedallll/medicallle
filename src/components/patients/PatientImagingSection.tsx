import React, { useState } from 'react';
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
  ExternalLink,
  Layers,
  Sparkles,
} from 'lucide-react';
import { Patient, MedicalAttachment, ImagingModality } from '../../types';
import { StorageRepository } from '../../services/storage';
import { formatDate } from '../../utils/formatters';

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
  const [attachments, setAttachments] = useState<MedicalAttachment[]>(() =>
    StorageRepository.getMedicalAttachments(patient.id, consultationId)
  );

  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<MedicalAttachment | null>(null);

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
    setAttachments(StorageRepository.getMedicalAttachments(patient.id, consultationId));
    onRefresh?.();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 25 * 1024 * 1024) {
      setError('Le fichier dépasse la taille maximale autorisée (25 Mo).');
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
    setError(null);

    if (!selectedFile || !fileBase64) {
      setError('Veuillez sélectionner un fichier image ou document PDF.');
      return;
    }

    if (!anatomicalRegion.trim()) {
      setError('Veuillez préciser la région anatomique examinée.');
      return;
    }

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
      setError(res.error || 'Erreur lors de l\'enregistrement de l\'imagerie.');
      return;
    }

    setIsUploadModalOpen(false);
    setSelectedFile(null);
    setFileBase64('');
    setAnatomicalRegion('');
    setDescription('');
    setReportText('');
    refreshList();
  };

  const handleDelete = async (id: string) => {
    if (window.confirm('Voulez-vous supprimer ce document d\'imagerie ?')) {
      await StorageRepository.deleteMedicalAttachment(id);
      refreshList();
    }
  };

  const modalityLabels: Record<ImagingModality, string> = {
    ECHOGRAPHIE: 'Échographie',
    RADIOGRAPHIE: 'Radiographie',
    SCANNER_TDM: 'Scanner TDM',
    IRM: 'IRM',
    MAMMOGRAPHIE: 'Mammographie',
    ECG_TRACÉ: 'Tracé ECG',
    AUTRE: 'Autre document',
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FileImage className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <span>Imagerie médicale & Pièces jointes</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Radiographies, échographies, scanners, comptes rendus et tracés ECG numérisés
          </p>
        </div>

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
          className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Ajouter une imagerie</span>
        </button>
      </div>

      {/* Grid of Medical Attachments */}
      {attachments.length === 0 ? (
        <div className="p-12 text-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 text-slate-400 text-xs space-y-2">
          <FileImage className="w-10 h-10 mx-auto opacity-40 text-slate-400" />
          <div className="font-bold text-slate-600 dark:text-slate-300">
            Aucun cliché ni document d'imagerie rattaché à ce dossier
          </div>
          <p className="max-w-md mx-auto text-[11px]">
            Vous pouvez numériser ou importer des clichés radiologiques (JPEG, PNG, WEBP) ou des comptes rendus PDF.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {attachments.map((att) => {
            const isPdf = att.fileType.includes('pdf');

            return (
              <div
                key={att.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col hover:border-slate-300 dark:hover:border-slate-700 transition shadow-xs group"
              >
                {/* Thumbnail / Preview Area */}
                <div
                  onClick={() => setPreviewAttachment(att)}
                  className="h-36 bg-slate-950 flex items-center justify-center relative cursor-pointer overflow-hidden group-hover:opacity-95 transition"
                >
                  {isPdf ? (
                    <div className="flex flex-col items-center gap-1.5 text-slate-300">
                      <FileText className="w-10 h-10 text-rose-400" />
                      <span className="text-xs font-mono font-bold">Document PDF</span>
                    </div>
                  ) : att.dataUrl ? (
                    <img
                      src={att.dataUrl}
                      alt={att.anatomicalRegion}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FileImage className="w-12 h-12 text-slate-600" />
                  )}

                  <div className="absolute top-2 left-2 bg-slate-900/80 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-md">
                    {modalityLabels[att.modality] || att.modality}
                  </div>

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
                      <span className="text-[10px] text-slate-400 font-mono">
                        {Math.round(att.fileSize / 1024)} Ko
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3 h-3" />
                      <span>Examen du {formatDate(att.examinationDate)}</span>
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
                      onClick={() => setPreviewAttachment(att)}
                      className="text-blue-600 dark:text-blue-400 text-xs font-bold hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Consulter</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(att.id)}
                      className="text-rose-500 hover:text-rose-700 text-xs font-semibold p-1 rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload Modal */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-indigo-600" />
                <span>Ajouter un examen d'imagerie</span>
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
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold">
                  {error}
                </div>
              )}

              {/* File input */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Sélectionner le fichier médical (Image ou PDF) *
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleFileChange}
                  className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700 dark:file:bg-indigo-950 dark:file:text-indigo-300 hover:file:bg-indigo-100 cursor-pointer"
                />
                {selectedFile && (
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold block mt-1">
                    ✓ {selectedFile.name} ({Math.round(selectedFile.size / 1024)} Ko)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Modalité d'imagerie *
                  </label>
                  <select
                    value={modality}
                    onChange={(e) => setModality(e.target.value as ImagingModality)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                  >
                    <option value="ECHOGRAPHIE">Échographie</option>
                    <option value="RADIOGRAPHIE">Radiographie</option>
                    <option value="SCANNER_TDM">Scanner TDM</option>
                    <option value="IRM">IRM</option>
                    <option value="MAMMOGRAPHIE">Mammographie</option>
                    <option value="ECG_TRACÉ">Tracé ECG</option>
                    <option value="AUTRE">Autre document</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Date de l'examen *
                  </label>
                  <input
                    type="date"
                    required
                    value={examinationDate}
                    onChange={(e) => setExaminationDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Région anatomique examinée *
                </label>
                <input
                  type="text"
                  required
                  value={anatomicalRegion}
                  onChange={(e) => setAnatomicalRegion(e.target.value)}
                  placeholder="ex: Thorax face, Abdomen-Pelvis, Genou gauche, Rachis lombaire..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                />
              </div>

              {consultations.length > 0 && (
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Lier à une consultation (Optionnel)
                  </label>
                  <select
                    value={linkedConsultationId}
                    onChange={(e) => setLinkedConsultationId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="">-- Aucune consultation associée --</option>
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
                  Description / Indication clinique
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="ex: Bilan de lombalgie aiguë, contrôle post-traitement..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Conclusion du compte rendu radiologique (Optionnel)
                </label>
                <textarea
                  rows={2}
                  value={reportText}
                  onChange={(e) => setReportText(e.target.value)}
                  placeholder="Transcription de la conclusion du médecin radiologue..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  Enregistrer l'imagerie
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-screen Lightbox & Preview Modal */}
      {previewAttachment && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-md">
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
                  Examen du {formatDate(previewAttachment.examinationDate)} • {previewAttachment.originalName}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {previewAttachment.dataUrl && (
                  <a
                    href={previewAttachment.dataUrl}
                    download={previewAttachment.originalName}
                    className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    title="Télécharger le fichier"
                  >
                    <Download className="w-4 h-4" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col items-center bg-slate-950">
              {previewAttachment.fileType.includes('pdf') ? (
                <iframe
                  src={previewAttachment.dataUrl}
                  className="w-full h-[65vh] rounded-lg border border-slate-800"
                  title="PDF Preview"
                />
              ) : previewAttachment.dataUrl ? (
                <img
                  src={previewAttachment.dataUrl}
                  alt={previewAttachment.anatomicalRegion}
                  className="max-h-[68vh] object-contain rounded-lg shadow-xl"
                />
              ) : (
                <div className="text-white text-xs">Aperçu non disponible.</div>
              )}
            </div>

            {(previewAttachment.description || previewAttachment.reportText) && (
              <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1">
                {previewAttachment.description && (
                  <div>
                    <span className="font-bold text-slate-700 dark:text-slate-300">Indication : </span>
                    <span className="text-slate-600 dark:text-slate-400">{previewAttachment.description}</span>
                  </div>
                )}
                {previewAttachment.reportText && (
                  <div>
                    <span className="font-bold text-slate-700 dark:text-slate-300">Compte-rendu : </span>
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
