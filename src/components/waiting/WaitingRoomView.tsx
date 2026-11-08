import React, { useState } from 'react';
import {
  UserCheck,
  Plus,
  Tv,
  Volume2,
  Stethoscope,
  Clock,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  User,
  ArrowRight,
  Flame,
  Archive,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { WaitingQueueEntry } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  calculateAge,
  formatWaitingDuration,
  getWaitingStatusBadge,
} from '../../utils/formatters';
import { WaitingTvModal } from './WaitingTvModal';
import { ConsultationModal } from '../consultations/ConsultationModal';

interface WaitingRoomViewProps {
  onOpenConsultationForPatient?: (patientId: string) => void;
}

export const WaitingRoomView: React.FC<WaitingRoomViewProps> = ({
  onOpenConsultationForPatient,
}) => {
  const { t } = useTranslation();
  const db = StorageRepository.getDatabase();
  const patients = db.patients.filter((p) => !p.archived);

  const [queue, setQueue] = useState<WaitingQueueEntry[]>(() =>
    StorageRepository.getWaitingQueue()
  );
  const [isTvOpen, setIsTvOpen] = useState(false);
  const [isWalkInOpen, setIsWalkInOpen] = useState(false);
  const [entryToArchive, setEntryToArchive] = useState<WaitingQueueEntry | null>(null);
  const [selectedWalkInPatient, setSelectedWalkInPatient] = useState('');
  const [walkInPriority, setWalkInPriority] = useState<'NORMAL' | 'URGENT' | 'ELDERLY' | 'CHILD'>('NORMAL');
  const [walkInNotes, setWalkInNotes] = useState('');

  // Consultation modal trigger
  const [consultModalOpen, setConsultModalOpen] = useState(false);
  const [consultPatientId, setConsultPatientId] = useState('');

  const refreshQueue = () => {
    setQueue(StorageRepository.getWaitingQueue());
  };

  const playChimeSound = () => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(659.25, now);
      osc1.frequency.exponentialRampToValueAtTime(523.25, now + 0.3);

      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(783.99, now + 0.3);
      osc2.frequency.exponentialRampToValueAtTime(1046.5, now + 0.6);

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);

      osc1.start(now);
      osc1.stop(now + 0.3);
      osc2.start(now + 0.3);
      osc2.stop(now + 1.2);
    } catch (e) {
      console.warn(e);
    }
  };

  // Call Next Waiting Patient
  const handleCallNext = () => {
    const nextEntry = queue.find((q) => q.status === 'WAITING');
    if (!nextEntry) {
      alert(t('waiting.noPatientsWaiting'));
      return;
    }

    // Set any currently called or in consultation entry to COMPLETED if appropriate
    StorageRepository.updateWaitingStatus(nextEntry.id, 'CALLED');
    playChimeSound();
    refreshQueue();
  };

  // Call Specific Patient
  const handleCallEntry = (id: string) => {
    StorageRepository.updateWaitingStatus(id, 'CALLED');
    playChimeSound();
    refreshQueue();
  };

  // Admit patient to consultation
  const handleStartConsultation = (entry: WaitingQueueEntry) => {
    StorageRepository.updateWaitingStatus(entry.id, 'IN_CONSULTATION');
    refreshQueue();

    if (onOpenConsultationForPatient) {
      onOpenConsultationForPatient(entry.patientId);
    } else {
      setConsultPatientId(entry.patientId);
      setConsultModalOpen(true);
    }
  };

  // Mark entry finished
  const handleComplete = (id: string) => {
    StorageRepository.updateWaitingStatus(id, 'COMPLETED');
    refreshQueue();
  };

  // Remove entry
  const handleRemove = (id: string) => {
    if (window.confirm(t('waiting.confirmRemoveQueue'))) {
      StorageRepository.removeFromWaitingQueue(id);
      refreshQueue();
    }
  };

  // Add walk-in patient
  const handleAddWalkIn = () => {
    if (!selectedWalkInPatient) {
      alert(t('waiting.selectPatientAlert'));
      return;
    }

    const p = patients.find((pt) => pt.id === selectedWalkInPatient);
    StorageRepository.addToWaitingQueue({
      patientId: selectedWalkInPatient,
      patientName: p ? `${p.lastName.toUpperCase()} ${p.firstName}` : 'Patient',
      isWalkIn: true,
      priority: walkInPriority,
      notes: walkInNotes.trim() || 'Arrivée sans RDV',
    });

    setIsWalkInOpen(false);
    setSelectedWalkInPatient('');
    setWalkInNotes('');
    setWalkInPriority('NORMAL');
    refreshQueue();
  };

  const activeQueue = queue.filter((q) => q.status !== 'COMPLETED' && q.status !== 'CANCELLED');
  const calledEntry = queue.find((q) => q.status === 'CALLED');
  const inConsultEntry = queue.find((q) => q.status === 'IN_CONSULTATION');

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <UserCheck className="w-6 h-6 text-amber-500" />
            {t('waiting.title', 'File d\'attente & Flux Patients')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('waiting.subtitle', 'Suivi en temps réel de la salle d\'attente et gestion des appels tickets')}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleCallNext}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-sm shadow-amber-500/20 transition-colors"
          >
            <Volume2 className="w-4 h-4" />
            {t('waiting.callNext', 'Appeler le Suivant')}
          </button>

          <button
            type="button"
            onClick={() => setIsWalkInOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {t('waiting.addWalkIn', 'Arrivée spontanée (Ticket)')}
          </button>

          <button
            type="button"
            onClick={() => setIsTvOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <Tv className="w-4 h-4 text-blue-600" />
            {t('topbar.tvMode', 'Écran Salle d\'Attente TV')}
          </button>
        </div>
      </div>

      {/* Hero Active Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Currently in consultation */}
        <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-blue-200 dark:border-blue-800/60 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between mb-2">
            <span className="text-2xs font-bold uppercase tracking-wider text-blue-600 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
              {t('wait.inConsultationNow', 'En Consultation Actuelle')}
            </span>
            {inConsultEntry && (
              <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300">
                {inConsultEntry.ticketNumber}
              </span>
            )}
          </div>

          {inConsultEntry ? (
            (() => {
              const p = patients.find((pt) => pt.id === inConsultEntry.patientId);
              return (
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">
                      {p ? `${p.lastName.toUpperCase()} ${p.firstName}` : 'Patient'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Entré à {inConsultEntry.calledAt ? inConsultEntry.calledAt.slice(11, 16) : inConsultEntry.arrivalTime.slice(11, 16)} • {inConsultEntry.notes || 'Consultation'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleComplete(inConsultEntry.id)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t('wait.finishBtn', 'Terminer')}
                  </button>
                </div>
              );
            })()
          ) : (
            <div className="text-xs text-slate-400 py-3 italic">
              {t('wait.roomFreeNow', 'Cabinet libre pour le moment.')}
            </div>
          )}
        </div>

        {/* Currently called at door */}
        <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-amber-200 dark:border-amber-800/60 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-2xs font-bold uppercase tracking-wider text-amber-600 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
              {t('wait.lastCalledTicket', 'Dernier Ticket Appelé au Micro')}
            </span>
            {calledEntry && (
              <span className="font-mono font-black text-sm px-2.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
                {calledEntry.ticketNumber}
              </span>
            )}
          </div>

          {calledEntry ? (
            (() => {
              const p = patients.find((pt) => pt.id === calledEntry.patientId);
              return (
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-base text-slate-900 dark:text-white">
                      {p ? `${p.lastName.toUpperCase()} ${p.firstName}` : 'Patient'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Appelé à {calledEntry.calledAt ? calledEntry.calledAt.slice(11, 16) : '—'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCallEntry(calledEntry.id)}
                      title={t('wait.recallBtn', 'Rappeler')}
                      className="p-1.5 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartConsultation(calledEntry)}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 transition-colors"
                    >
                      <Stethoscope className="w-3.5 h-3.5" />
                      {t('dash.callIn', 'Faire entrer')}
                    </button>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="text-xs text-slate-400 py-3 italic">
              {t('wait.noCalledPatientNow', "Aucun patient actuellement en cours d'appel.")}
            </div>
          )}
        </div>
      </div>

      {/* Queue List Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            {t('wait.ticketQueueTitle', "Patients dans la salle d'attente")} ({activeQueue.length})
          </h2>
          <span className="text-2xs text-slate-500">
            {t('wait.chronologicalOrder', 'Ordre chronologique avec priorité clinique')}
          </span>
        </div>

        {activeQueue.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            {t('wait.emptyQueue', "La salle d'attente est actuellement vide.")}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">{t('wait.ticket', 'Ticket')}</th>
                  <th className="py-3 px-4">{t('patients.colPatient', 'Patient')}</th>
                  <th className="py-3 px-4">{t('wait.arrivalTime', "Heure d'arrivée")}</th>
                  <th className="py-3 px-4">{t('wait.waitingDuration', "Temps d'attente")}</th>
                  <th className="py-3 px-4">{t('wait.priority', 'Priorité')}</th>
                  <th className="py-3 px-4">{t('common.status', 'Statut')}</th>
                  <th className="py-3 px-4 text-right">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeQueue.map((entry) => {
                  const patient = patients.find((p) => p.id === entry.patientId);
                  const badge = getWaitingStatusBadge(entry.status);

                  return (
                    <tr
                      key={entry.id}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                        entry.status === 'CALLED'
                          ? 'bg-amber-50/40 dark:bg-amber-950/20'
                          : entry.status === 'IN_CONSULTATION'
                          ? 'bg-blue-50/40 dark:bg-blue-950/20'
                          : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono font-black text-sm text-slate-900 dark:text-white">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          {entry.ticketNumber}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        {patient ? (
                          <div>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {patient.lastName.toUpperCase()} {patient.firstName}
                            </span>
                            <span className="text-2xs text-slate-500 ml-2">
                              ({calculateAge(patient.birthDate)} {t('common.yearsOld', 'ans')})
                            </span>
                            {entry.notes && (
                              <p className="text-2xs text-slate-500 italic mt-0.5">
                                {entry.notes}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">{t('common.unknown', 'Patient inconnu')}</span>
                        )}
                      </td>

                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                        {entry.arrivalTime.slice(0, 5)}
                      </td>

                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-medium">
                        {formatWaitingDuration(entry.arrivalTime)}
                      </td>

                      <td className="py-3 px-4">
                        {entry.priority === 'URGENT' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold text-2xs">
                            <Flame className="w-3 h-3" /> {t('wait.priorityUrgent', 'Urgence')}
                          </span>
                        ) : entry.priority === 'CHILD' ? (
                          <span className="px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-semibold text-2xs">
                            {t('wait.priorityChild', 'Enfant')}
                          </span>
                        ) : entry.priority === 'ELDERLY' ? (
                          <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-semibold text-2xs">
                            {t('wait.priorityElderly', 'Personne âgée')}
                          </span>
                        ) : (
                          <span className="text-2xs text-slate-500">{t('wait.priorityNormal', 'Normal')}</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-md text-2xs font-semibold ${badge.bg} ${badge.color}`}>
                          {badge.label}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {entry.status === 'WAITING' && (
                            <button
                              type="button"
                              onClick={() => handleCallEntry(entry.id)}
                              title={t('wait.callBtn', 'Appeler au micro')}
                              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-2xs font-semibold flex items-center gap-1 transition-colors"
                            >
                              <Volume2 className="w-3 h-3" />
                              {t('wait.callBtnShort', 'Appeler')}
                            </button>
                          )}

                          {entry.status === 'CALLED' && (
                            <button
                              type="button"
                              onClick={() => handleStartConsultation(entry)}
                              title={t('dash.callIn', 'Faire entrer')}
                              className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-2xs font-semibold flex items-center gap-1 transition-colors"
                            >
                              <Stethoscope className="w-3 h-3" />
                              {t('dash.consult', 'Consulter')}
                            </button>
                          )}

                          {entry.status === 'IN_CONSULTATION' && (
                            <button
                              type="button"
                              onClick={() => handleComplete(entry.id)}
                              title={t('wait.finishBtn', 'Terminer')}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-2xs font-semibold flex items-center gap-1 transition-colors"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {t('wait.finishBtn', 'Terminer')}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setEntryToArchive(entry)}
                            title={t('wait.archiveTicket', 'Archiver ce ticket')}
                            className="p-1 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors ml-1"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRemove(entry.id)}
                            title={t('common.delete', 'Retirer')}
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors ml-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* Walk-in patient Modal */}
      {isWalkInOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-600" />
                {t('wait.walkInTitle', 'Arrivée spontanée / Walk-In')}
              </h3>
              <button
                type="button"
                onClick={() => setIsWalkInOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('wait.selectPatientLabel', 'Sélectionner le patient *')}
              </label>
              <select
                value={selectedWalkInPatient}
                onChange={(e) => setSelectedWalkInPatient(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              >
                <option value="">{t('wait.selectPatientPlaceholder', '-- Choisir un dossier existant --')}</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.lastName.toUpperCase()} {p.firstName} ({calculateAge(p.birthDate)} {t('common.yearsOld', 'ans')}) - {p.phone}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('wait.priorityDegree', 'Degré de priorité')}
              </label>
              <select
                value={walkInPriority}
                onChange={(e) => setWalkInPriority(e.target.value as any)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              >
                <option value="NORMAL">{t('wait.priorityNormalOption', 'Normal (Ticket standard)')}</option>
                <option value="URGENT">{t('wait.priorityUrgentOption', 'Urgence médicale (Prioritaire)')}</option>
                <option value="CHILD">{t('wait.priorityChildOption', 'Nourrisson / Enfant en bas âge')}</option>
                <option value="ELDERLY">{t('wait.priorityElderlyOption', 'Personne âgée / À mobilité réduite')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('wait.reasonNotesLabel', 'Motif rapide / Symptôme')}
              </label>
              <input
                type="text"
                placeholder={t('wait.reasonNotesPlaceholder', 'ex: Forte fièvre, douleur aiguë, lecture de radio')}
                value={walkInNotes}
                onChange={(e) => setWalkInNotes(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsWalkInOpen(false)}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold"
              >
                {t('wait.cancelBtn', 'Annuler')}
              </button>
              <button
                type="button"
                onClick={handleAddWalkIn}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold"
              >
                {t('wait.generateTicketBtn', 'Générer le ticket')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TV Mode Modal */}
      <WaitingTvModal isOpen={isTvOpen} onClose={() => setIsTvOpen(false)} />

      {/* Consultation Modal */}
      <ConsultationModal
        isOpen={consultModalOpen}
        onClose={() => {
          setConsultModalOpen(false);
          setConsultPatientId('');
          refreshQueue();
        }}
        preselectedPatientId={consultPatientId}
        onSave={async (data) => {
          await StorageRepository.addConsultation(data);
          refreshQueue();
        }}
      />

      {entryToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(entryToArchive)}
          onClose={() => setEntryToArchive(null)}
          module="waiting_queue"
          itemName={`Ticket #${entryToArchive.ticketNumber} (${entryToArchive.patientName})`}
          itemReference={`Ticket #${entryToArchive.ticketNumber}`}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord('waiting_queue', entryToArchive.id, reason);
            if (res.success) {
              refreshQueue();
            }
          }}
        />
      )}
    </div>
  );
};
