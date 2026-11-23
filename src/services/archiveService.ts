/**
 * MediFlow DZ — Universal Archive & Restore Service
 * Provides atomic record archival, restoration, dependency checks,
 * and safe permanent deletion across all supported medical modules.
 */

import { StorageRepository } from './storage';
import { hasPermission, canAccessModule, PermissionActorLike, Permission } from './permissions';
import type {
  ArchivableModule,
  Patient,
  Consultation,
  Prescription,
  Medication,
  Appointment,
  WaitingQueueEntry,
  MedicalDocument,
  MedicalAct,
  BillingRecord,
  InternalMessage,
  UserAccount,
  DatabaseSchema,
} from '../types';

export interface ArchivedItemSummary {
  id: string;
  module: ArchivableModule;
  moduleLabel: string;
  reference: string;
  title: string;
  subtitle: string;
  archivedAt: string;
  archivedBy?: string;
  archiveReason?: string;
  canDelete: boolean;
  blockDeleteReason?: string;
  raw: any;
}

export const MODULE_CONFIG: Record<
  ArchivableModule,
  {
    labelFr: string;
    labelAr: string;
    keyInDb: keyof Omit<DatabaseSchema, 'settings' | 'isCorruptedFallback'>;
    color: string;
  }
> = {
  patients: {
    labelFr: 'Patients',
    labelAr: 'المرضى',
    keyInDb: 'patients',
    color: 'blue',
  },
  consultations: {
    labelFr: 'Consultations',
    labelAr: 'الاستشارات',
    keyInDb: 'consultations',
    color: 'teal',
  },
  prescriptions: {
    labelFr: 'Ordonnances',
    labelAr: 'الوصفات الطبية',
    keyInDb: 'prescriptions',
    color: 'emerald',
  },
  appointments: {
    labelFr: 'Rendez-vous',
    labelAr: 'المواعيد',
    keyInDb: 'appointments',
    color: 'sky',
  },
  waiting_queue: {
    labelFr: "File d'attente",
    labelAr: 'قائمة الانتظار',
    keyInDb: 'waitingQueue',
    color: 'amber',
  },
  medical_documents: {
    labelFr: 'Documents médicaux',
    labelAr: 'الوثائق الطبية',
    keyInDb: 'medicalDocuments',
    color: 'violet',
  },
  billing: {
    labelFr: 'Factures & Paiements',
    labelAr: 'الفواتير والمدفوعات',
    keyInDb: 'billingRecords',
    color: 'indigo',
  },
  medications: {
    labelFr: 'Médicaments',
    labelAr: 'الأدوية',
    keyInDb: 'medications',
    color: 'purple',
  },
  medical_acts: {
    labelFr: 'Actes médicaux',
    labelAr: 'الأعمال الطبية',
    keyInDb: 'medicalActs',
    color: 'rose',
  },
  messages: {
    labelFr: 'Messages internes',
    labelAr: 'الرسائل الداخلية',
    keyInDb: 'internalMessages',
    color: 'cyan',
  },
  users: {
    labelFr: 'Utilisateurs',
    labelAr: 'المستخدمون',
    keyInDb: 'users',
    color: 'slate',
  },
};

export class ArchiveService {
  private static isAr(): boolean {
    try {
      return StorageRepository.getSettings()?.language === 'ar';
    } catch {
      return false;
    }
  }

  /**
   * Check if an archived item is eligible for safe permanent deletion.
   * Enforces medical immutability, legal compliance, and relationship integrity.
   */
  public static canPermanentlyDelete(
    module: ArchivableModule,
    recordId: string
  ): { canDelete: boolean; reason?: string } {
    const isAr = this.isAr();
    const db = StorageRepository.getDatabase();

    if (module === 'patients') {
      const patient = db.patients.find((p) => p.id === recordId);
      if (!patient) return { canDelete: false, reason: isAr ? 'المريض غير موجود.' : 'Patient introuvable.' };

      // 1. Check linked consultations
      const consultations = db.consultations.filter((c) => c.patientId === recordId);
      if (consultations.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? `يتعذر الحذف النهائي: يمتلك هذا المريض ${consultations.length} استشارة(ات) طبية. يجب حفظ السجل السريري قانونياً.`
            : `Suppression définitive impossible : Ce patient possède ${consultations.length} consultation(s) médicale(s). L'historique clinique doit être légalement préservé.`,
        };
      }

      // 2. Check linked prescriptions
      const prescriptions = db.prescriptions.filter((p) => p.patientId === recordId);
      if (prescriptions.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? `يتعذر الحذف النهائي: يمتلك هذا المريض ${prescriptions.length} وصفة(ات) طبية صادرة.`
            : `Suppression définitive impossible : Ce patient possède ${prescriptions.length} ordonnance(s) délivrée(s).`,
        };
      }

      // 3. Check linked medical documents
      const docs = db.medicalDocuments.filter((d) => d.patientId === recordId);
      if (docs.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? `يتعذر الحذف النهائي: يمتلك هذا المريض ${docs.length} وثيقة(وثائق) طبية مرتبطة.`
            : `Suppression définitive impossible : Ce patient possède ${docs.length} document(s) médical(aux) rattaché(s).`,
        };
      }

      // 4. Check linked billing records
      const bills = db.billingRecords.filter((b) => b.patientId === recordId);
      if (bills.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? `يتعذر الحذف النهائي: يمتلك هذا المريض ${bills.length} فاتورة(فواتير) أو مدفوعات مسجلة في المحاسبة.`
            : `Suppression définitive impossible : Ce patient possède ${bills.length} facture(s) ou encaissement(s) en comptabilité.`,
        };
      }

      // 5. Check appointments
      const appts = db.appointments.filter((a) => a.patientId === recordId);
      if (appts.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? `يتعذر الحذف النهائي: لدى هذا المريض ${appts.length} موعد(مواعيد) في الجدول.`
            : `Suppression définitive impossible : Ce patient a ${appts.length} rendez-vous dans le planning.`,
        };
      }

      // 6. Check waiting queue
      const wait = db.waitingQueue.filter((w) => w.patientId === recordId);
      if (wait.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? `يتعذر الحذف النهائي: هذا المريض مسجل في قائمة الانتظار.`
            : `Suppression définitive impossible : Ce patient est présent dans la file d'attente.`,
        };
      }

      return { canDelete: true };
    }

    if (module === 'consultations') {
      const cons = db.consultations.find((c) => c.id === recordId);
      if (!cons) return { canDelete: false, reason: isAr ? 'الاستشارة غير موجودة.' : 'Consultation introuvable.' };

      if (cons.status === 'FINALIZED') {
        return {
          canDelete: false,
          reason: isAr
            ? 'يتعذر الحذف النهائي: هذه الاستشارة الطبية معتمدة ومختومة لأسباب قانونية ولضمان ثبات الملف الطبي.'
            : "Suppression définitive impossible : Cette consultation médicale est finalisée et scellée pour des raisons légales et d'immutabilité du dossier médical.",
        };
      }

      const rx = db.prescriptions.filter((p) => p.consultationId === recordId);
      if (rx.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? `يتعذر الحذف النهائي: توجد ${rx.length} وصفة(ات) مرتبطة بهذه الاستشارة.`
            : `Suppression définitive impossible : ${rx.length} ordonnance(s) sont rattachée(s) à cette consultation.`,
        };
      }

      const docs = db.medicalDocuments.filter((d) => d.consultationId === recordId);
      if (docs.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? `يتعذر الحذف النهائي: توجد ${docs.length} وثيقة(وثائق) مرتبطة بهذه الاستشارة.`
            : `Suppression définitive impossible : ${docs.length} document(s) sont rattaché(s) à cette consultation.`,
        };
      }

      const bills = db.billingRecords.filter((b) => b.consultationId === recordId);
      if (bills.length > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? 'يتعذر الحذف النهائي: تم إصدار فاتورة مرتبطة بهذه الاستشارة.'
            : `Suppression définitive impossible : Une facture a été émise pour cette consultation.`,
        };
      }

      return { canDelete: true };
    }

    if (module === 'billing') {
      const bill = db.billingRecords.find((b) => b.id === recordId);
      if (!bill) return { canDelete: false, reason: isAr ? 'الفاتورة غير موجودة.' : 'Facture introuvable.' };

      if (Number(bill.amountPaid) > 0) {
        return {
          canDelete: false,
          reason: isAr
            ? 'يتعذر الحذف النهائي: تتضمن هذه الفاتورة مدفوعات مسجلة في المحاسبة.'
            : 'Suppression définitive impossible : Cette facture comporte des encaissements enregistrés en comptabilité.',
        };
      }
      return { canDelete: true };
    }

    if (module === 'medications') {
      const isPrescribed = db.prescriptions.some((rx) =>
        rx.items?.some(
          (item) => item.medicationId === recordId || item.catalogueId === recordId
        )
      );
      if (isPrescribed) {
        return {
          canDelete: false,
          reason: isAr
            ? 'يتعذر الحذف النهائي: هذا الدواء مدرج في سجل وصفات طبية صادرة مسبقاً.'
            : "Suppression définitive impossible : Ce médicament figure dans l'historique d'ordonnances déjà délivrées.",
        };
      }
      return { canDelete: true };
    }

    if (module === 'medical_acts') {
      const isBilled = db.billingRecords.some((b) =>
        b.acts?.some((a) => a.actId === recordId)
      );
      if (isBilled) {
        return {
          canDelete: false,
          reason: isAr
            ? 'يتعذر الحذف النهائي: هذا العمل الطبي مرتبط بفواتير مسجلة.'
            : 'Suppression définitive impossible : Cet acte médical est référencé dans des factures existantes.',
        };
      }
      return { canDelete: true };
    }

    if (module === 'users') {
      const user = db.users.find((u) => u.id === recordId);
      if (!user) return { canDelete: false, reason: isAr ? 'المستخدم غير موجود.' : 'Utilisateur introuvable.' };

      if (user.role === 'ADMIN') {
        const adminCount = db.users.filter((u) => u.role === 'ADMIN' && !u.archived).length;
        if (adminCount <= 1) {
          return {
            canDelete: false,
            reason: isAr
              ? 'يتعذر الحذف النهائي: لا يمكن حذف آخر حساب مشرف للعيادة.'
              : 'Suppression définitive impossible : Impossible de supprimer le dernier compte administrateur du cabinet.',
          };
        }
      }
      return { canDelete: true };
    }

    return { canDelete: true };
  }

  /**
   * Archive a record in its module
   */
  public static async archiveRecord(
    module: ArchivableModule,
    recordId: string,
    reason?: string,
    userId: string = 'admin'
  ): Promise<{ success: boolean; error?: string }> {
    const isAr = this.isAr();
    return StorageRepository.withWriteLock(async () => {
      // 1. If running under Electron, invoke native IPC handler
      if (typeof window !== 'undefined' && (window as any).electronAPI?.archiveRecord) {
        try {
          const res = await (window as any).electronAPI.archiveRecord(
            module,
            recordId,
            userId,
            reason
          );
          if (res.success) {
            // Also refresh local cached state without triggering a duplicate IPC write
            const db = StorageRepository.getDatabase();
            const listKey = MODULE_CONFIG[module].keyInDb;
            const target = (db[listKey] as any[]).find((item) => item.id === recordId);
            if (target) {
              target.archived = true;
              target.archivedAt = new Date().toISOString();
              target.archivedBy = userId;
              target.archiveReason = reason;
              StorageRepository.applySyncedDatabase(db);
            }
            return { success: true };
          }
          if ((res.isRevoked || res.authExpired) && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent('mediflow_auth_revoked', { detail: { isRevoked: res.isRevoked, error: res.error } }));
          }
          return { success: false, error: res.error };
        } catch (ipcErr: any) {
          console.warn('[Archive IPC error, falling back to local handler]:', ipcErr);
        }
      }

      // 2. Browser / headless SQLite sync
      const db = StorageRepository.getDatabase();
      const listKey = MODULE_CONFIG[module].keyInDb;
      const target = (db[listKey] as any[]).find((item) => item.id === recordId);

      if (!target) {
        return {
          success: false,
          error: isAr ? `العنصر غير موجود (المعرّف: ${recordId}).` : `Élément introuvable (ID: ${recordId}).`,
        };
      }

      target.archived = true;
      target.archivedAt = new Date().toISOString();
      target.archivedBy = userId;
      target.archiveReason = reason || '';

      const saveRes = await StorageRepository.saveDatabase(db);
      if (!saveRes.success) {
        return { success: false, error: saveRes.error };
      }

      return { success: true };
    });
  }

  /**
   * Restore an archived record back to its active list
   */
  public static async restoreRecord(
    module: ArchivableModule,
    recordId: string,
    userId: string = 'admin'
  ): Promise<{ success: boolean; error?: string }> {
    const isAr = this.isAr();
    return StorageRepository.withWriteLock(async () => {
      // 1. If running under Electron, invoke native IPC handler
      if (typeof window !== 'undefined' && (window as any).electronAPI?.restoreRecord) {
        try {
          const res = await (window as any).electronAPI.restoreRecord(module, recordId, userId);
          if (res.success) {
            const db = StorageRepository.getDatabase();
            const listKey = MODULE_CONFIG[module].keyInDb;
            const target = (db[listKey] as any[]).find((item) => item.id === recordId);
            if (target) {
              target.archived = false;
              delete target.archivedAt;
              delete target.archivedBy;
              delete target.archiveReason;
              StorageRepository.applySyncedDatabase(db);
            }
            return { success: true };
          }
          if ((res.isRevoked || res.authExpired) && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent('mediflow_auth_revoked', { detail: { isRevoked: res.isRevoked, error: res.error } }));
          }
          return { success: false, error: res.error };
        } catch (ipcErr: any) {
          console.warn('[Restore IPC error, falling back to local handler]:', ipcErr);
        }
      }

      // 2. Browser / headless SQLite sync
      const db = StorageRepository.getDatabase();
      const listKey = MODULE_CONFIG[module].keyInDb;
      const target = (db[listKey] as any[]).find((item) => item.id === recordId);

      if (!target) {
        return {
          success: false,
          error: isAr ? `العنصر المؤرشف غير موجود (المعرّف: ${recordId}).` : `Élément archivé introuvable (ID: ${recordId}).`,
        };
      }

      target.archived = false;
      delete target.archivedAt;
      delete target.archivedBy;
      delete target.archiveReason;

      const saveRes = await StorageRepository.saveDatabase(db);
      if (!saveRes.success) {
        return { success: false, error: saveRes.error };
      }

      return { success: true };
    });
  }

  /**
   * Permanently delete an eligible record from the database.
   * Strictly enforces permissions and dependency constraints.
   */
  public static async permanentlyDeleteRecord(
    module: ArchivableModule,
    recordId: string,
    userRoleOrActor: string | PermissionActorLike = 'ADMIN'
  ): Promise<{ success: boolean; error?: string }> {
    const isAr = this.isAr();
    const actorObj: PermissionActorLike =
      typeof userRoleOrActor === 'string'
        ? { role: userRoleOrActor }
        : userRoleOrActor || { role: 'SECRETARY' };
    const roleLabel = typeof userRoleOrActor === 'string' ? userRoleOrActor : String(actorObj.role || 'SECRETARY');

    const moduleDeletePermMap: Partial<Record<ArchivableModule, Permission>> = {
      patients: 'patients.delete_permanent',
      consultations: 'consultations.delete_permanent',
      prescriptions: 'prescriptions.delete_permanent',
      appointments: 'appointments.delete_permanent',
      waiting_queue: 'waiting_queue.delete_permanent',
      medical_documents: 'medical_documents.delete_permanent',
      billing: 'billing.delete_permanent',
      medications: 'medications.delete_permanent',
      medical_acts: 'medical_acts.manage',
      messages: 'messages.archive',
      users: 'users.delete',
    };
    const modPerm = moduleDeletePermMap[module];
    const allowedPermanent =
      hasPermission(actorObj, 'archive.delete_permanent') ||
      (modPerm ? hasPermission(actorObj, modPerm) : false);

    if (!allowedPermanent) {
      return {
        success: false,
        error: isAr
          ? 'تم رفض الصلاحية: لا تملك صلاحية الحذف النهائي للسجلات المؤرشفة.'
          : 'Autorisation refusée : Permission insuffisante pour supprimer définitivement un enregistrement archivé.',
      };
    }

    const check = this.canPermanentlyDelete(module, recordId);
    if (!check.canDelete) {
      return { success: false, error: check.reason };
    }

    return StorageRepository.withWriteLock(async () => {
      // 1. Electron IPC call
      if (typeof window !== 'undefined' && (window as any).electronAPI?.permanentDeleteRecord) {
        try {
          const res = await (window as any).electronAPI.permanentDeleteRecord(
            module,
            recordId,
            roleLabel
          );
          if (res.success) {
            const db = StorageRepository.getDatabase();
            const listKey = MODULE_CONFIG[module].keyInDb;
            (db[listKey] as any[]) = (db[listKey] as any[]).filter(
              (item) => item.id !== recordId
            );
            StorageRepository.applySyncedDatabase(db);
            return { success: true };
          }
          if (res.isRevoked && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent('mediflow_auth_revoked', { detail: { isRevoked: res.isRevoked, error: res.error } }));
          }
          return { success: false, error: res.error };
        } catch (ipcErr: any) {
          console.warn('[PermanentDelete IPC error, falling back to local handler]:', ipcErr);
        }
      }

      // 2. Browser / headless SQLite sync
      const db = StorageRepository.getDatabase();
      const listKey = MODULE_CONFIG[module].keyInDb;
      const idx = (db[listKey] as any[]).findIndex((item) => item.id === recordId);

      if (idx === -1) {
        return {
          success: false,
          error: isAr ? `العنصر غير موجود (المعرّف: ${recordId}).` : `Élément introuvable (ID: ${recordId}).`,
        };
      }

      (db[listKey] as any[]).splice(idx, 1);

      const saveRes = await StorageRepository.saveDatabase(db);
      if (!saveRes.success) {
        return { success: false, error: saveRes.error };
      }

      return { success: true };
    });
  }

  /**
   * Retrieves all archived items across all modules in normalized summary format.
   */
  public static getAllArchivedRecords(
    moduleFilter?: ArchivableModule,
    actor?: PermissionActorLike | null
  ): ArchivedItemSummary[] {
    const isAr = this.isAr();
    const db = StorageRepository.getDatabase();
    const archiveToAppModule: Record<ArchivableModule, string> = {
      patients: 'patients',
      consultations: 'consultations',
      prescriptions: 'prescriptions',
      appointments: 'appointments',
      waiting_queue: 'waiting_room',
      medical_documents: 'documents',
      billing: 'billing',
      medications: 'medications',
      medical_acts: 'settings',
      messages: 'messages',
      users: 'users',
    };
    const isModuleAllowed = (mod: ArchivableModule): boolean => {
      if (!actor) return true;
      if (mod === 'medical_acts') {
        return hasPermission(actor, 'medical_acts.view') || hasPermission(actor, 'medical_acts.manage');
      }
      return canAccessModule(actor, archiveToAppModule[mod]);
    };
    const modulesToScan: ArchivableModule[] = (
      moduleFilter ? [moduleFilter] : (Object.keys(MODULE_CONFIG) as ArchivableModule[])
    ).filter(isModuleAllowed);

    const summaries: ArchivedItemSummary[] = [];

    for (const mod of modulesToScan) {
      const config = MODULE_CONFIG[mod];
      const list = (db[config.keyInDb] as any[]) || [];

      for (const item of list) {
        if (!item.archived) continue;

        let reference = item.reference || item.code || item.id || '-';
        let title = '';
        let subtitle = '';

        if (mod === 'patients') {
          const p = item as Patient;
          title = `${p.lastName.toUpperCase()} ${p.firstName}`;
          subtitle = isAr
            ? (p.phone ? `الهاتف: ${p.phone} • الميلاد: ${p.birthDate}` : `الميلاد: ${p.birthDate}`)
            : (p.phone ? `Tél: ${p.phone} • Né(e) le ${p.birthDate}` : `Né(e) le ${p.birthDate}`);
        } else if (mod === 'consultations') {
          const c = item as Consultation;
          title = c.patientName || (isAr ? 'مريض غير معروف' : 'Patient Inconnu');
          subtitle = isAr
            ? `السبب: ${c.reason || 'استشارة'} • التشخيص: ${c.diagnosis || '-'}`
            : `Motif: ${c.reason || 'Consultation'} • Diagnostic: ${c.diagnosis || '-'}`;
        } else if (mod === 'prescriptions') {
          const rx = item as Prescription;
          title = rx.patientName || (isAr ? 'مريض غير معروف' : 'Patient Inconnu');
          subtitle = isAr
            ? `${rx.items?.length || 0} دواء • د. ${rx.doctorName || 'طبيب'}`
            : `${rx.items?.length || 0} médicament(s) • Dr. ${rx.doctorName || 'Médecin'}`;
        } else if (mod === 'appointments') {
          const a = item as Appointment;
          title = a.patientName || (isAr ? 'مريض غير معروف' : 'Patient Inconnu');
          subtitle = isAr
            ? `التاريخ: ${a.date} الساعة ${a.startTime} • السبب: ${a.reason}`
            : `Date: ${a.date} à ${a.startTime} • Motif: ${a.reason}`;
        } else if (mod === 'waiting_queue') {
          const w = item as WaitingQueueEntry;
          title = isAr ? `تذكرة #${w.ticketNumber} — ${w.patientName}` : `Ticket #${w.ticketNumber} — ${w.patientName}`;
          subtitle = isAr
            ? `الوصول: ${w.arrivalTime ? new Date(w.arrivalTime).toLocaleTimeString('ar-DZ') : '-'} • الحالة: ${w.status}`
            : `Arrivée: ${w.arrivalTime ? new Date(w.arrivalTime).toLocaleTimeString() : '-'} • Statut: ${w.status}`;
        } else if (mod === 'medical_documents') {
          const d = item as MedicalDocument;
          title = d.title || d.type || (isAr ? 'وثيقة' : 'Document');
          subtitle = isAr
            ? `المريض: ${d.patientName} • التاريخ: ${d.date}`
            : `Patient: ${d.patientName} • Date: ${d.date}`;
        } else if (mod === 'billing') {
          const b = item as BillingRecord;
          title = isAr ? `فاتورة ${b.reference} — ${b.patientName}` : `Facture ${b.reference} — ${b.patientName}`;
          subtitle = isAr
            ? `الإجمالي: ${b.totalAmount} دج • المدفوع: ${b.amountPaid} دج • المتبقي: ${b.balanceDue} دج`
            : `Total: ${b.totalAmount} DA • Payé: ${b.amountPaid} DA • Reste: ${b.balanceDue} DA`;
        } else if (mod === 'medications') {
          const m = item as Medication;
          title = m.brandName || m.commercialName || (isAr ? 'دواء' : 'Médicament');
          subtitle = isAr
            ? `الاسم العلمي: ${m.genericName || m.dci || '-'} • الشكل: ${m.form} • العيار: ${m.strength || m.dosage || '-'}`
            : `DCI: ${m.genericName || m.dci || '-'} • Forme: ${m.form} • Dosage: ${m.strength || m.dosage || '-'}`;
        } else if (mod === 'medical_acts') {
          const act = item as MedicalAct;
          title = act.name || (isAr ? 'عمل طبي' : 'Acte médical');
          subtitle = isAr
            ? `الرمز: ${act.code} • التعريفة: ${act.defaultPrice} دج • الفئة: ${act.category}`
            : `Code: ${act.code} • Tarif: ${act.defaultPrice} DA • Catégorie: ${act.category}`;
        } else if (mod === 'messages') {
          const msg = item as InternalMessage;
          title = isAr
            ? `من: ${msg.fromUser || msg.senderRole} ← إلى: ${msg.toUser || 'الجميع'}`
            : `De: ${msg.fromUser || msg.senderRole} → À: ${msg.toUser || 'Tous'}`;
          subtitle = msg.content?.slice(0, 80) || '-';
        } else if (mod === 'users') {
          const u = item as UserAccount;
          title = `${u.displayName} (@${u.username})`;
          subtitle = isAr
            ? `الدور: ${u.role} • الحالة: ${u.isActive ? 'نشط' : 'غير نشط'}`
            : `Rôle: ${u.role} • Statut: ${u.isActive ? 'Actif' : 'Inactif'}`;
        }

        const deleteCheck = this.canPermanentlyDelete(mod, item.id);

        summaries.push({
          id: item.id,
          module: mod,
          moduleLabel: isAr ? config.labelAr : config.labelFr,
          reference,
          title,
          subtitle,
          archivedAt: item.archivedAt || new Date().toISOString(),
          archivedBy: item.archivedBy || 'admin',
          archiveReason: item.archiveReason || '',
          canDelete: deleteCheck.canDelete,
          blockDeleteReason: deleteCheck.reason,
          raw: item,
        });
      }
    }

    // Default sort: newest archived first
    return summaries.sort(
      (a, b) => new Date(b.archivedAt).getTime() - new Date(a.archivedAt).getTime()
    );
  }

  /**
   * Return total count of all archived records across all modules
   */
  public static getArchivedCount(): number {
    return this.getAllArchivedRecords().length;
  }
}
