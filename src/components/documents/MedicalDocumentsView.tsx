import React, { useState, useEffect } from 'react';
import {
  FileText,
  Plus,
  Search,
  Calendar,
  Printer,
  Trash2,
  Eye,
  Filter,
  Archive,
  ShieldAlert,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { MedicalDocument, MedicalDocumentType } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDate, getDocumentTypeLabel } from '../../utils/formatters';
import { DocumentModal } from './DocumentModal';
import { getMedicalDocumentPaperSize } from '../../utils/printLayout';

export const MedicalDocumentsView: React.FC = () => {
  const { t, language, dir } = useTranslation();
  const { hasPermission, hasAnyPermission, currentUser } = useAuth();
  const db = StorageRepository.getDatabase();
  const patients = db.patients;
  const [docPaperSize, setDocPaperSize] = useState(() =>
    getMedicalDocumentPaperSize(StorageRepository.getSettings())
  );

  useEffect(() => {
    const syncPaperSize = () => {
      setDocPaperSize(getMedicalDocumentPaperSize(StorageRepository.getSettings()));
    };
    window.addEventListener('mediflow_settings_changed', syncPaperSize);
    window.addEventListener('mediflow_data_imported', syncPaperSize);
    return () => {
      window.removeEventListener('mediflow_settings_changed', syncPaperSize);
      window.removeEventListener('mediflow_data_imported', syncPaperSize);
    };
  }, []);

  const [documents, setDocuments] = useState<MedicalDocument[]>(() =>
    StorageRepository.getMedicalDocuments().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<MedicalDocument | null>(null);
  const [docToArchive, setDocToArchive] = useState<MedicalDocument | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const canView = hasPermission('medical_documents.view');
  const canCreate = hasPermission('medical_documents.create');
  const canOpenExisting = hasAnyPermission(['medical_documents.print', 'medical_documents.update']);
  const canArchive = hasPermission('medical_documents.archive');
  const canDeletePermanent = hasPermission('medical_documents.delete_permanent');

  const refreshList = () => {
    setDocuments(
      StorageRepository.getMedicalDocuments().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
  };

  const handleDelete = async (id: string) => {
    if (!canDeletePermanent) return;
    setDeleteError(null);
    const res = await StorageRepository.deleteMedicalDocument(id);
    if (!res.success) {
      setDeleteError(res.error || t('documents.deleteError', 'Erreur lors de la suppression du document.'));
      return;
    }
    setConfirmDeleteId(null);
    refreshList();
  };

  const filteredDocs = documents.filter((doc) => {
    const patient = patients.find((p) => p.id === doc.patientId);
    const patientName = patient ? `${patient.lastName} ${patient.firstName}`.toLowerCase() : '';
    const query = searchQuery.toLowerCase();

    const matchesSearch =
      !query ||
      doc.reference.toLowerCase().includes(query) ||
      doc.title.toLowerCase().includes(query) ||
      patientName.includes(query) ||
      doc.content.toLowerCase().includes(query);

    const matchesType = !typeFilter || doc.type === typeFilter;

    return matchesSearch && matchesType;
  });

  if (!canView) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('documents.accessDeniedDesc', 'Votre rôle ne dispose pas de la permission requise pour consulter les documents médicaux.')}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {deleteError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center justify-between">
          <span>{deleteError}</span>
          <button type="button" onClick={() => setDeleteError(null)} className="underline cursor-pointer">
            {t('common.close', 'Fermer')}
          </button>
        </div>
      )}
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="w-6 h-6 text-blue-600" />
            {t('documents.title', 'Documents Médicaux & Certificats')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {`${t('documents.subtitle', "Générateur de certificats d'aptitude, arrêts de travail, lettres d'orientation et bilans")} (${docPaperSize})`}
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setSelectedDoc(null);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {t('documents.new', 'Nouveau document')}
          </button>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder={t('documents.searchPlaceholder', 'Rechercher par patient, référence DOC, titre...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full ps-9 pe-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
        >
          <option value="">{t('documents.filterAllTypes', 'Tous les types de documents')}</option>
          <option value="CERTIFICATE_GOOD_HEALTH">{t('documents.typeGoodHealth', 'Certificat de bonne santé')}</option>
          <option value="CERTIFICATE_FITNESS">{t('documents.typeFitness', 'Aptitude au sport')}</option>
          <option value="WORK_STOPPAGE">{t('documents.typeWorkStoppage', 'Arrêt de travail')}</option>
          <option value="PRESENCE_CERTIFICATE">{t('documents.typePresence', 'Certificat de présence')}</option>
          <option value="REFERRAL_LETTER">{t('documents.typeReferral', 'Lettre d\'orientation')}</option>
          <option value="LAB_REQUEST">{t('documents.typeLab', 'Demande de bilan biologique')}</option>
          <option value="IMAGING_REQUEST">{t('documents.typeImaging', 'Demande d\'imagerie')}</option>
          <option value="CUSTOM">{t('documents.typeCustom', 'Texte libre')}</option>
        </select>
      </div>

      {/* Documents Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {filteredDocs.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            {t('documents.emptyList', 'Aucun document médical trouvé.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 text-start">{t('documents.colRef', 'Réf.')}</th>
                  <th className="py-3 px-4 text-start">{t('common.date', 'Date')}</th>
                  <th className="py-3 px-4 text-start">{t('documents.colPatient', 'Patient')}</th>
                  <th className="py-3 px-4 text-start">{t('documents.colType', 'Type de document')}</th>
                  <th className="py-3 px-4 text-start">{t('documents.colTitle', 'Intitulé')}</th>
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredDocs.map((doc) => {
                  const patient = patients.find((p) => p.id === doc.patientId);

                  return (
                    <tr
                      key={doc.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400">
                        <span dir="ltr" className="inline-block">{doc.reference}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        <span dir="ltr" className="inline-block">{formatDate(doc.date, language)}</span>
                      </td>
                      <td className="py-3 px-4">
                        {patient ? (
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {patient.lastName.toUpperCase()} {patient.firstName}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">{t('common.unknown', 'Inconnu')}</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-medium text-2xs">
                          {getDocumentTypeLabel(doc.type, language)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-800 dark:text-slate-200 font-medium">
                        {doc.title}
                        {doc.daysOfRest && (
                          <span className="ms-2 text-2xs font-bold text-amber-600">
                            ({doc.daysOfRest} {t('license.daysUnit', 'j')})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1">
                          {canOpenExisting && (
                            <button
                              type="button"
                              title={`${t('printFormat.previewAndPrintTip', 'Aperçu & Impression')} (${docPaperSize})`}
                              onClick={() => {
                                setSelectedDoc(doc);
                                setIsModalOpen(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          )}
                          {canArchive && (
                            <button
                              type="button"
                              title={t('common.archive', 'Archiver')}
                              onClick={() => setDocToArchive(doc)}
                              className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors cursor-pointer"
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}
                          {canDeletePermanent && (
                            confirmDeleteId === doc.id ? (
                              <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-1.5 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleDelete(doc.id)}
                                  className="text-[11px] font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                                >
                                  {t('common.confirm', 'Confirmer')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-[11px] text-slate-500 hover:text-slate-700 cursor-pointer"
                                >
                                  {t('common.cancel', 'Annuler')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                title={t('common.delete', 'Supprimer')}
                                onClick={() => setConfirmDeleteId(doc.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DocumentModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedDoc(null);
        }}
        documentToEdit={selectedDoc}
        onSaved={refreshList}
      />

      {docToArchive && canArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(docToArchive)}
          onClose={() => setDocToArchive(null)}
          module="medical_documents"
          itemName={docToArchive.title || docToArchive.type}
          itemReference={docToArchive.reference}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord(
              'medical_documents',
              docToArchive.id,
              reason,
              currentUser?.username || currentUser?.fullName || 'admin'
            );
            if (res.success) {
              refreshList();
            }
          }}
        />
      )}
    </div>
  );
};
