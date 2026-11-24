import React, { useState, useEffect } from 'react';
import {
  UserCheck,
  Plus,
  Volume2,
  Stethoscope,
  Clock,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  User,
  UserPlus,
  ArrowRight,
  Flame,
  Archive,
  Printer,
  Ticket,
  ShieldAlert,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { WaitingTicketPreviewModal } from './WaitingTicketPreviewModal';
import { WaitingQueueEntry, Patient } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import {
  calculateAge,
  formatWaitingDuration,
  getWaitingStatusBadge,
} from '../../utils/formatters';
import { playPatientCallSound } from '../../utils/audio';
import { ConsultationModal } from '../consultations/ConsultationModal';
import { PatientModal } from '../patients/PatientModal';

interface WaitingRoomViewProps {
  onOpenConsultationForPatient?: (patientId: string) => void;
}

export const WaitingRoomView: React.FC<WaitingRoomViewProps> = ({
  onOpenConsultationForPatient,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission, currentUser } = useAuth();
  const [patients, setPatients] = useState<Patient[]>(() =>
    StorageRepository.getDatabase().patients.filter((p) => !p.archived)
  );

  const canView = hasPermission('waiting_queue.view');
  const canCall = hasPermission('waiting_queue.call');
  const canCreate = hasPermission('waiting_queue.create');
  const canUpdate = hasPermission('waiting_queue.update');
  const canArchive = hasPermission('waiting_queue.archive');
  const canDeletePermanent = hasPermission('waiting_queue.delete_permanent');
  const canStartConsultation = hasPermission('consultations.create');
  const canCreatePatient = hasPermission('patients.create');

  const [queue, setQueue] = useState<WaitingQueueEntry[]>(() =>
    StorageRepository.getWaitingQueue()
  );
  const [isWalkInOpen, setIsWalkInOpen] = useState(false);
  const [isNewPatientModalOpen, setIsNewPatientModalOpen] = useState(false);
  const [entryToArchive, setEntryToArchive] = useState<WaitingQueueEntry | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [selectedWalkInPatient, setSelectedWalkInPatient] = useState('');
  const [walkInPriority, setWalkInPriority] = useState<'NORMAL' | 'URGENT' | 'ELDERLY' | 'CHILD'>('NORMAL');
  const [walkInNotes, setWalkInNotes] = useState('');
  const [queueError, setQueueError] = useState<string | null>(null);
  const [walkInError, setWalkInError] = useState<string | null>(null);

  const [consultModalOpen, setConsultModalOpen] = useState(false);
  const [consultPatientId, setConsultPatientId] = useState('');
  const [previewTicketEntry, setPreviewTicketEntry] = useState<WaitingQueueEntry | null>(null);

  const [ticketPrinters, setTicketPrinters] = useState<any[]>([]);
  const [checkingPrinters, setCheckingPrinters] = useState(false);

  useEffect(() => {
    if (isWalkInOpen) {
      checkPrinters();
    }
  }, [isWalkInOpen]);

  const checkPrinters = async () => {
    setCheckingPrinters(true);
    if (typeof window !== 'undefined' && (window as any).electronAPI?.getPrinters) {
      try {
        const res = await (window as any).electronAPI.getPrinters();
        if (res.success && Array.isArray(res.printers)) {
          const virtualNames = ['pdf', 'onenote', 'fax', 'xps', 'microsoft print to pdf', 'pdfcreator', 'adobe pdf'];
          const physical = res.printers.filter(
            (p: any) => !virtualNames.some((v) => String(p.name || '').toLowerCase().includes(v))
          );
          setTicketPrinters(physical);
        } else {
          setTicketPrinters([]);
        }
      } catch {
        setTicketPrinters([]);
      }
    } else {
      setTicketPrinters([]);
    }
    setCheckingPrinters(false);
  };

  const hasPrinter = ticketPrinters.length > 0;

  const refreshQueue = () => {
    setQueue(StorageRepository.getWaitingQueue());
    setPatients(StorageRepository.getDatabase().patients.filter((p) => !p.archived));
  };

  const triggerCallSound = (entry?: WaitingQueueEntry | null) => {
    const clinicSettings = StorageRepository.getSettings();
    if (clinicSettings.soundAlertsEnabled === false) return;

    const p = entry ? patients.find((pt) => pt.id === entry.patientId) : undefined;
    const displayName = p
      ? `${p.lastName} ${p.firstName}`.trim()
      : entry?.patientName?.trim() || undefined;

    playPatientCallSound({
      ticketNumber: entry?.ticketNumber,
      patientName: displayName,
      language,
      style: clinicSettings.callChimeStyle || 'hospital_pa',
      announceVoice: clinicSettings.callVoiceAnnouncement ?? true,
      soundEnabled: clinicSettings.soundAlertsEnabled ?? true,
      callSignature: entry ? `${entry.id}:${Date.now()}` : undefined,
    });
  };

  // Call Next Waiting Patient
  const handleCallNext = async () => {
    if (!canCall) return;
    setQueueError(null);
    const nextEntry = queue.find((q) => q.status === 'WAITING');
    if (!nextEntry) {
      setQueueError(t('waiting.noPatientsWaiting', 'Aucun patient en attente.'));
      return;
    }

    const res = await StorageRepository.updateWaitingStatus(nextEntry.id, 'CALLED');
    if (!res.success) {
      setQueueError(res.error || t('waiting.updateError', 'Erreur lors de la mise à jour du ticket.'));
      return;
    }
    triggerCallSound(nextEntry);
    refreshQueue();
  };

  // Call Specific Patient
  const handleCallEntry = async (id: string) => {
    if (!canCall) return;
    setQueueError(null);
    const targetEntry = queue.find((q) => q.id === id);
    const res = await StorageRepository.updateWaitingStatus(id, 'CALLED');
    if (!res.success) {
      setQueueError(res.error || t('waiting.updateError', 'Erreur lors de la mise à jour du ticket.'));
      return;
    }
    triggerCallSound(targetEntry);
    refreshQueue();
  };

  // Admit patient to consultation
  const handleStartConsultation = async (entry: WaitingQueueEntry) => {
    if (!canStartConsultation) return;
    if (canUpdate) {
      await StorageRepository.updateWaitingStatus(entry.id, 'IN_CONSULTATION');
      refreshQueue();
    }

    if (onOpenConsultationForPatient) {
      onOpenConsultationForPatient(entry.patientId);
    } else {
      setConsultPatientId(entry.patientId);
      setConsultModalOpen(true);
    }
  };

  // Mark entry finished
  const handleComplete = async (id: string) => {
    if (!canUpdate) return;
    setQueueError(null);
    const res = await StorageRepository.updateWaitingStatus(id, 'COMPLETED');
    if (!res.success) {
      setQueueError(res.error || t('waiting.updateError', 'Erreur lors de la clôture du ticket.'));
      return;
    }
    refreshQueue();
  };

  // Remove entry
  const handleRemove = async (id: string) => {
    if (!canDeletePermanent) return;
    setQueueError(null);
    const res = await StorageRepository.removeFromWaitingQueue(id);
    if (!res.success) {
      setQueueError(res.error || t('waiting.removeError', "Erreur lors du retrait de la file d'attente."));
      return;
    }
    setConfirmRemoveId(null);
    refreshQueue();
  };

  const handleCreateNewPatient = async (
    patientData: Omit<Patient, 'id' | 'reference' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!canCreatePatient) {
      throw new Error(t('common.accessDenied', 'Accès non autorisé'));
    }
    const res = await StorageRepository.addPatient(patientData);
    if (!res.success || !res.data) {
      throw new Error(
        res.error || t('appointments.patientSaveError', "Erreur lors de l'enregistrement du patient.")
      );
    }
    const updatedList = StorageRepository.getDatabase().patients.filter((p) => !p.archived);
    setPatients(updatedList);
    setSelectedWalkInPatient(res.data.id);
    setWalkInError(null);
    setIsNewPatientModalOpen(false);
  };

  // Add walk-in patient
  const handleAddWalkIn = async () => {
    if (!canCreate) {
      setWalkInError(t('common.accessDenied', 'Accès non autorisé'));
      return;
    }
    setWalkInError(null);
    if (!selectedWalkInPatient) {
      setWalkInError(t('waiting.selectPatientAlert', 'Veuillez sélectionner un patient.'));
      return;
    }

    const p = patients.find((pt) => pt.id === selectedWalkInPatient);
    const addRes = await StorageRepository.addToWaitingQueue({
      patientId: selectedWalkInPatient,
      patientName: p ? `${p.lastName.toUpperCase()} ${p.firstName}` : t('common.patient', 'Patient'),
      isWalkIn: true,
      priority: walkInPriority,
      notes: walkInNotes.trim() || t('waiting.walkInDefaultNote', 'Arrivée sans RDV'),
    });

    if (addRes.success && addRes.data && hasPrinter) {
      if (typeof window !== 'undefined' && (window as any).electronAPI?.printReceiptDirect) {
        try {
          const clinicSettings = StorageRepository.getSettings();
          const newEntry = addRes.data;
          const ticketHtml = `
            <!DOCTYPE html>
            <html>
            <head>
              <meta charset="utf-8">
              <style>
                body { font-family: 'Courier New', monospace; width: 72mm; margin: 0; padding: 4mm; font-size: 12px; color: #000; background: #fff; }
                .center { text-align: center; }
                .bold { font-weight: bold; }
                .ticket-num { font-size: 34px; font-weight: 900; margin: 8px 0; }
                .clinic { font-size: 13px; font-weight: bold; text-transform: uppercase; margin-bottom: 2px; }
                .details { font-size: 11px; margin-top: 8px; border-top: 1px dashed #000; padding-top: 6px; }
                .row { display: flex; justify-content: space-between; margin-bottom: 3px; }
              </style>
            </head>
            <body>
              <div class="center">
                <div class="clinic">${clinicSettings.clinicName || 'Cabinet Médical'}</div>
                <div style="font-size: 11px;">${clinicSettings.doctorName || ''}</div>
                <div>${clinicSettings.specialty || ''}</div>
                <div style="margin: 6px 0; border-top: 1px dashed #000;"></div>
                <div style="font-size: 10px; font-weight: bold; letter-spacing: 1px;">TICKET SALLE D'ATTENTE</div>
                <div class="ticket-num">N° ${newEntry.ticketNumber}</div>
                <div class="bold" style="font-size: 15px; margin-bottom: 4px;">${newEntry.patientName}</div>
                <div class="details">
                  <div class="row"><span>Priorité:</span> <span class="bold">${newEntry.priority}</span></div>
                  <div class="row"><span>Heure:</span> <span>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
                  ${newEntry.notes ? `<div style="margin-top: 4px; text-align: start;">Motif: ${newEntry.notes}</div>` : ''}
                </div>
                <div style="margin-top: 12px; font-size: 9px; border-top: 1px dashed #000; padding-top: 4px;">Veuillez patienter qu'on appelle votre numéro au micro. Merci.</div>
              </div>
            </body>
            </html>
          `;

          await (window as any).electronAPI.printReceiptDirect({
            html80mm: ticketHtml,
            htmlA4: ticketHtml,
            printerName: ticketPrinters[0]?.name,
          });
        } catch (err) {
          console.error('Failed to print physical ticket receipt:', err);
        }
      }
    }

    setIsWalkInOpen(false);
    setSelectedWalkInPatient('');
    setWalkInNotes('');
    setWalkInPriority('NORMAL');
    setWalkInError(null);
    refreshQueue();
  };

  const activeQueue = queue.filter((q) => q.status !== 'COMPLETED' && q.status !== 'CANCELLED');
  const calledEntry = queue.find((q) => q.status === 'CALLED');
  const inConsultEntry = queue.find((q) => q.status === 'IN_CONSULTATION');

  if (!canView) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('waiting.accessDeniedDesc', "Votre rôle ne dispose pas de la permission requise pour consulter la salle d'attente.")}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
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
          {canCall && (
            <button
              type="button"
              onClick={handleCallNext}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-sm shadow-amber-500/20 transition-colors cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              {t('waiting.callNext', 'Appeler le Suivant')}
            </button>
          )}

          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setWalkInError(null);
                setIsWalkInOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t('waiting.addWalkIn', 'Arrivée spontanée (Ticket)')}
            </button>
          )}
        </div>
      </div>

      {queueError && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{queueError}</span>
          </div>
          <button
            type="button"
            onClick={() => setQueueError(null)}
            className="text-amber-600 hover:text-amber-800 font-bold px-1.5 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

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
              <span dir="ltr" className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300">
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
                      {p ? `${p.lastName.toUpperCase()} ${p.firstName}` : t('common.patient', 'Patient')}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {t('wait.enteredAt', 'Entré à')} <span dir="ltr">{inConsultEntry.calledAt ? inConsultEntry.calledAt.slice(11, 16) : inConsultEntry.arrivalTime.slice(11, 16)}</span> • {inConsultEntry.notes || t('consultations.single', 'Consultation')}
                    </p>
                  </div>
                  {canUpdate && (
                    <button
                      type="button"
                      onClick={() => handleComplete(inConsultEntry.id)}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {t('wait.finishBtn', 'Terminer')}
                    </button>
                  )}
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
              <span dir="ltr" className="font-mono font-black text-sm px-2.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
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
                      {p ? `${p.lastName.toUpperCase()} ${p.firstName}` : t('common.patient', 'Patient')}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {t('wait.calledAt', 'Appelé à')} <span dir="ltr">{calledEntry.calledAt ? calledEntry.calledAt.slice(11, 16) : '—'}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {canCall && (
                      <button
                        type="button"
                        onClick={() => handleCallEntry(calledEntry.id)}
                        title={t('wait.recallBtn', 'Rappeler')}
                        className="p-1.5 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    )}
                    {canStartConsultation && (
                      <button
                        type="button"
                        onClick={() => handleStartConsultation(calledEntry)}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Stethoscope className="w-3.5 h-3.5" />
                        {t('dash.callIn', 'Faire entrer')}
                      </button>
                    )}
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
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 text-start">{t('wait.ticket', 'Ticket')}</th>
                  <th className="py-3 px-4 text-start">{t('patients.colPatient', 'Patient')}</th>
                  <th className="py-3 px-4 text-start">{t('wait.arrivalTime', "Heure d'arrivée")}</th>
                  <th className="py-3 px-4 text-start">{t('wait.waitingDuration', "Temps d'attente")}</th>
                  <th className="py-3 px-4 text-start">{t('wait.priority', 'Priorité')}</th>
                  <th className="py-3 px-4 text-start">{t('common.status', 'Statut')}</th>
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeQueue.map((entry) => {
                  const patient = patients.find((p) => p.id === entry.patientId);
                  const badge = getWaitingStatusBadge(entry.status, language);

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
                        <span dir="ltr" className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          {entry.ticketNumber}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        {patient ? (
                          <div>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {patient.lastName.toUpperCase()} {patient.firstName}
                            </span>
                            <span className="text-2xs text-slate-500 ms-2">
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
                        <span dir="ltr">{entry.arrivalTime.slice(0, 5)}</span>
                      </td>

                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-medium">
                        {formatWaitingDuration(entry.arrivalTime, language)}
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

                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1">
                          {canCall && entry.status === 'WAITING' && (
                            <button
                              type="button"
                              onClick={() => handleCallEntry(entry.id)}
                              title={t('wait.callBtn', 'Appeler au micro')}
                              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-2xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Volume2 className="w-3 h-3" />
                              {t('wait.callBtnShort', 'Appeler')}
                            </button>
                          )}

                          {canStartConsultation && entry.status === 'CALLED' && (
                            <button
                              type="button"
                              onClick={() => handleStartConsultation(entry)}
                              title={t('dash.callIn', 'Faire entrer')}
                              className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-2xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Stethoscope className="w-3 h-3" />
                              {t('dash.consult', 'Consulter')}
                            </button>
                          )}

                          {canUpdate && entry.status === 'IN_CONSULTATION' && (
                            <button
                              type="button"
                              onClick={() => handleComplete(entry.id)}
                              title={t('wait.finishBtn', 'Terminer')}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-2xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {t('wait.finishBtn', 'Terminer')}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setPreviewTicketEntry(entry)}
                            title={t('wait.viewTicket', 'Voir le ticket')}
                            className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors ms-1 cursor-pointer"
                          >
                            <Ticket className="w-3.5 h-3.5" />
                          </button>

                          {canArchive && (
                            <button
                              type="button"
                              onClick={() => setEntryToArchive(entry)}
                              title={t('wait.archiveTicket', 'Archiver ce ticket')}
                              className="p-1 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors ms-1 cursor-pointer"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canDeletePermanent && (
                            confirmRemoveId === entry.id ? (
                              <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-2 py-0.5 ms-1">
                                <button
                                  type="button"
                                  onClick={() => handleRemove(entry.id)}
                                  className="text-2xs font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
                                >
                                  {t('common.confirm', 'Confirmer')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveId(null)}
                                  className="text-2xs text-slate-500 hover:text-slate-700 ms-1 cursor-pointer"
                                >
                                  {t('common.cancel', 'Annuler')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveId(entry.id)}
                                title={t('common.delete', 'Retirer')}
                                className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors ms-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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

      {/* Walk-in patient Modal */}
      {isWalkInOpen && canCreate && (
        <div dir={dir} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-600" />
                {t('wait.walkInTitle', 'Arrivée spontanée / Walk-In')}
              </h3>
              <button
                type="button"
                onClick={() => setIsWalkInOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {walkInError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{walkInError}</span>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t('wait.selectPatientLabel', 'Sélectionner le patient *')}
                </label>
                {canCreatePatient && (
                  <button
                    type="button"
                    onClick={() => setIsNewPatientModalOpen(true)}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ {t('patients.newPatient', 'Nouveau patient')}</span>
                  </button>
                )}
              </div>
              <select
                value={selectedWalkInPatient}
                onChange={(e) => {
                  if (e.target.value === '__NEW_PATIENT__') {
                    if (canCreatePatient) setIsNewPatientModalOpen(true);
                    return;
                  }
                  setSelectedWalkInPatient(e.target.value);
                }}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              >
                <option value="">{t('wait.selectPatientPlaceholder', '-- Choisir un dossier existant --')}</option>
                {canCreatePatient && (
                  <option value="__NEW_PATIENT__" className="font-bold text-blue-600">
                    + {t('appointments.addNewPatientOption', 'Ajouter un nouveau patient...')}
                  </option>
                )}
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.lastName.toUpperCase()} {p.firstName} ({calculateAge(p.birthDate)} {t('common.yearsOld', 'ans')}){p.phone ? ` - ${p.phone}` : ''}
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
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {t('wait.cancelBtn', 'Annuler')}
              </button>
              <button
                type="button"
                onClick={handleAddWalkIn}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Printer className="w-4 h-4" />
                <span>{t('wait.generateTicketBtn', 'Générer le ticket')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Patient Modal triggered from Walk-In */}
      {canCreatePatient && (
        <PatientModal
          isOpen={isNewPatientModalOpen}
          onClose={() => setIsNewPatientModalOpen(false)}
          onSave={handleCreateNewPatient}
        />
      )}

      {/* Consultation Modal */}
      {canStartConsultation && (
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
      )}

      {canArchive && entryToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(entryToArchive)}
          onClose={() => setEntryToArchive(null)}
          module="waiting_queue"
          itemName={`${t('wait.ticket', 'Ticket')} #${entryToArchive.ticketNumber} (${entryToArchive.patientName})`}
          itemReference={`${t('wait.ticket', 'Ticket')} #${entryToArchive.ticketNumber}`}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord(
              'waiting_queue',
              entryToArchive.id,
              reason,
              currentUser?.username || currentUser?.displayName || 'admin'
            );
            if (res.success) {
              refreshQueue();
            }
          }}
        />
      )}

      {previewTicketEntry && (
        <WaitingTicketPreviewModal
          isOpen={Boolean(previewTicketEntry)}
          onClose={() => setPreviewTicketEntry(null)}
          entry={previewTicketEntry}
          settings={StorageRepository.getSettings()}
        />
      )}
    </div>
  );
};
