import React, { useState } from 'react';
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
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { MedicalDocument, MedicalDocumentType } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatDate, getDocumentTypeLabel } from '../../utils/formatters';
import { DocumentModal } from './DocumentModal';

export const MedicalDocumentsView: React.FC = () => {
  const { t, language } = useTranslation();
  const db = StorageRepository.getDatabase();
  const patients = db.patients;

  const [documents, setDocuments] = useState<MedicalDocument[]>(() =>
    StorageRepository.getMedicalDocuments().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<MedicalDocument | null>(null);
  const [docToArchive, setDocToArchive] = useState<MedicalDocument | null>(null);

  const refreshList = () => {
    setDocuments(
      StorageRepository.getMedicalDocuments().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
  };

  const handleDelete = (id: string) => {
    if (window.confirm('Voulez-vous vraiment supprimer ce document médical ?')) {
      StorageRepository.deleteMedicalDocument(id);
      refreshList();
    }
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

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="w-6 h-6 text-blue-600" />
            {t('documents.title', 'Documents Médicaux & Certificats')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('documents.subtitle', 'Générateur de certificats d\'aptitude, arrêts de travail, lettres d\'orientation et bilans')}
          </p>
        </div>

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
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher par patient, référence DOC, titre..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
        >
          <option value="">Tous les types de documents</option>
          <option value="CERTIFICATE_GOOD_HEALTH">Certificat de bonne santé</option>
          <option value="CERTIFICATE_FITNESS">Aptitude au sport</option>
          <option value="WORK_STOPPAGE">Arrêt de travail</option>
          <option value="PRESENCE_CERTIFICATE">Certificat de présence</option>
          <option value="REFERRAL_LETTER">Lettre d'orientation</option>
          <option value="LAB_REQUEST">Demande de bilan biologique</option>
          <option value="IMAGING_REQUEST">Demande d'imagerie</option>
          <option value="CUSTOM">Texte libre</option>
        </select>
      </div>

      {/* Documents Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {filteredDocs.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            Aucun document médical trouvé.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Réf.</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Type de document</th>
                  <th className="py-3 px-4">Intitulé</th>
                  <th className="py-3 px-4 text-right">Actions</th>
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
                        {doc.reference}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {formatDate(doc.date, language)}
                      </td>
                      <td className="py-3 px-4">
                        {patient ? (
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {patient.lastName.toUpperCase()} {patient.firstName}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">Inconnu</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-medium text-2xs">
                          {getDocumentTypeLabel(doc.type)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-800 dark:text-slate-200 font-medium">
                        {doc.title}
                        {doc.daysOfRest && (
                          <span className="ml-2 text-2xs font-bold text-amber-600">
                            ({doc.daysOfRest} jours)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Aperçu & Impression A4"
                            onClick={() => {
                              setSelectedDoc(doc);
                              setIsModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Archiver"
                            onClick={() => setDocToArchive(doc)}
                            className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Supprimer"
                            onClick={() => handleDelete(doc.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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

      {docToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(docToArchive)}
          onClose={() => setDocToArchive(null)}
          module="medical_documents"
          itemName={docToArchive.title || docToArchive.type}
          itemReference={docToArchive.reference}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord('medical_documents', docToArchive.id, reason);
            if (res.success) {
              refreshList();
            }
          }}
        />
      )}
    </div>
  );
};
