import React, { useState } from 'react';
import {
  Users,
  Search,
  UserPlus,
  Phone,
  Calendar,
  AlertTriangle,
  Stethoscope,
  ChevronRight,
  Filter,
  FileSpreadsheet,
  Edit,
  Trash2,
  Archive,
} from 'lucide-react';
import { Patient } from '../../types';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { calculateAge, formatDate } from '../../utils/formatters';

interface PatientsViewProps {
  onOpenNewPatient: () => void;
  onEditPatient: (patient: Patient) => void;
  onSelectPatient: (patientId: string) => void;
  onStartConsultation: (patientId: string) => void;
}

export const PatientsView: React.FC<PatientsViewProps> = ({
  onOpenNewPatient,
  onEditPatient,
  onSelectPatient,
  onStartConsultation,
}) => {
  const { t, dir } = useTranslation();
  const { actor, currentUser, hasPermission } = useAuth();
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'M' | 'F'>('ALL');
  const [chronicFilter, setChronicFilter] = useState<boolean>(false);
  const [patientToArchive, setPatientToArchive] = useState<Patient | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const canCreate = hasPermission('patients.create');
  const canUpdateBasic = hasPermission('patients.update_basic');
  const canViewMedical = hasPermission('patients.view_medical');
  const canArchive = hasPermission('patients.archive');
  const canStartConsultation = hasPermission('consultations.create');

  const db = StorageRepository.getDatabase();
  const allPatients = db.patients.filter((p) => !p.archived);

  const filteredPatients = allPatients.filter((p) => {
    const term = search.toLowerCase().trim();
    const matchSearch =
      !term ||
      p.firstName.toLowerCase().includes(term) ||
      p.lastName.toLowerCase().includes(term) ||
      `${p.lastName} ${p.firstName}`.toLowerCase().includes(term) ||
      p.phone.includes(term) ||
      p.reference.toLowerCase().includes(term) ||
      (p.address && p.address.toLowerCase().includes(term));

    const matchGender = genderFilter === 'ALL' || p.gender === genderFilter;
    const matchChronic = !canViewMedical || !chronicFilter || (p.chronicDiseases && p.chronicDiseases.length > 0);

    return matchSearch && matchGender && matchChronic;
  });

  return (
    <div dir={dir} className="space-y-4 max-w-7xl mx-auto">
      {/* View Header */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>{t('patients.title')}</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {allPatients.length} {t('patients.recordsRegistered', 'dossier(s) patient(s) enregistrés')}
          </p>
        </div>

        {canCreate && (
          <button
            onClick={onOpenNewPatient}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-xs transition-transform active:scale-95 cursor-pointer self-start sm:self-auto"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t('patients.newPatient')}</span>
          </button>
        )}
      </div>

      {/* Search and Filters Bar */}
      <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col md:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('patients.searchPlaceholder')}
            className="w-full ps-9 pe-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto text-xs">
          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value as any)}
            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
          >
            <option value="ALL">{t('patients.filterGender', 'Tous les genres')}</option>
            <option value="M">{t('patients.genderMPlural', 'Hommes')}</option>
            <option value="F">{t('patients.genderFPlural', 'Femmes')}</option>
          </select>

          {canViewMedical && (
            <button
              onClick={() => setChronicFilter(!chronicFilter)}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                chronicFilter
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {t('patients.filterChronic', 'Maladies chroniques')}
            </button>
          )}
        </div>
      </div>

      {/* Patient List Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
        {filteredPatients.length === 0 ? (
          <div className="p-16 text-center text-slate-400 dark:text-slate-500">
            <Users className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
            <p className="text-sm font-semibold">{t('patients.emptyList')}</p>
            {canCreate && (
              <button
                onClick={onOpenNewPatient}
                className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" /> {t('patients.createFirst')}
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4 text-start">{t('patients.colRef', 'Réf.')}</th>
                  <th className="py-3 px-4 text-start">{t('patients.colPatient', 'Patient')}</th>
                  <th className="py-3 px-4 text-start">{t('patients.colAgeGender', 'Âge / Sexe')}</th>
                  <th className="py-3 px-4 text-start">{t('patients.colPhone', 'Téléphone')}</th>
                  {canViewMedical && (
                    <th className="py-3 px-4 text-start">{t('patients.colBloodGroup', 'Groupe')}</th>
                  )}
                  {canViewMedical && (
                    <th className="py-3 px-4 text-start">{t('patients.colAllergiesPathologies', 'Allergies & Pathologies')}</th>
                  )}
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPatients.map((p) => {
                  const hasAllergies = p.allergies && p.allergies.length > 0;
                  const hasChronic = p.chronicDiseases && p.chronicDiseases.length > 0;
                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors group"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap" dir="ltr">
                        {p.reference}
                      </td>

                      <td className="py-3 px-4">
                        <button
                          onClick={() => onSelectPatient(p.id)}
                          className="font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 text-start cursor-pointer block"
                        >
                          {p.lastName.toUpperCase()} {p.firstName}
                        </button>
                        {p.address && (
                          <div className="text-[10px] text-slate-400 truncate max-w-xs">{p.address}</div>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {calculateAge(p.birthDate)} {t('common.yearsOld', 'ans')} ({p.gender === 'M' ? t('patients.genderMShort', 'H') : t('patients.genderFShort', 'F')})
                      </td>

                      <td className="py-3 px-4 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300" dir="ltr">
                        {p.phone}
                      </td>

                      {canViewMedical && (
                        <td className="py-3 px-4 whitespace-nowrap">
                          {p.bloodGroup && p.bloodGroup !== 'UNKNOWN' ? (
                            <span dir="ltr" className="font-mono font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-[10px] inline-block">
                              {p.bloodGroup}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                      )}

                      {canViewMedical && (
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1 max-w-xs">
                            {hasAllergies && (
                              <span
                                title={`${t('patients.allergies', 'Allergies')}: ${p.allergies?.join(', ')}`}
                                className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200 text-[10px] font-bold flex items-center gap-1"
                              >
                                <AlertTriangle className="w-3 h-3" /> {t('patients.allergicBadge', 'Allergique')}
                              </span>
                            )}
                            {hasChronic && (
                              <span
                                title={`${t('patients.chronicDiseases', 'Pathologies')}: ${p.chronicDiseases?.join(', ')}`}
                                className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200 text-[10px] font-semibold"
                              >
                                {t('patients.chronicBadge', 'Chronique')} ({p.chronicDiseases?.length})
                              </span>
                            )}
                            {!hasAllergies && !hasChronic && (
                              <span className="text-slate-400 text-[11px]">-</span>
                            )}
                          </div>
                        </td>
                      )}

                      <td className="py-3 px-4 text-end whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {canStartConsultation && (
                            <button
                              onClick={() => onStartConsultation(p.id)}
                              title={t('topbar.newConsultation', 'Nouvelle consultation')}
                              className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-400 transition-colors cursor-pointer"
                            >
                              <Stethoscope className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canUpdateBasic && (
                            <button
                              onClick={() => onEditPatient(p)}
                              title={t('patients.editDossier', 'Modifier dossier')}
                              className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 transition-colors cursor-pointer"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canArchive && (
                            <button
                              onClick={() => setPatientToArchive(p)}
                              title={t('patients.archivePatient', 'Archiver le patient')}
                              className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-400 transition-colors cursor-pointer"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => onSelectPatient(p.id)}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 text-white hover:bg-slate-800 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <span>{t('patients.viewDossier', 'Dossier')}</span>
                            <ChevronRight className="w-3 h-3 rtl:rotate-180" />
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

      {patientToArchive && canArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(patientToArchive)}
          onClose={() => setPatientToArchive(null)}
          module="patients"
          itemName={`${patientToArchive.lastName.toUpperCase()} ${patientToArchive.firstName}`}
          itemReference={patientToArchive.reference}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord(
              'patients',
              patientToArchive.id,
              reason,
              currentUser?.username || currentUser?.fullName || 'admin'
            );
            if (res.success) {
              setRefreshKey((k) => k + 1);
            }
          }}
        />
      )}
    </div>
  );
};
