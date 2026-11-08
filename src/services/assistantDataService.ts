/**
 * MediFlow DZ — Medical Practice Assistant Data Service
 * Read-only clinical and administrative data access layer for statistics,
 * application guidance, and safe local fallback answers.
 * Respects strict patient privacy (no PII sent to external workers).
 */

import { StorageRepository } from './storage';
import { formatDZD } from '../utils/formatters';

export class AssistantDataService {
  public static async getClinicOverview() {
    const db = StorageRepository.getDatabase();
    const todayStr = new Date().toISOString().slice(0, 10);
    const thisMonthStr = todayStr.slice(0, 7);

    const todayAppts = db.appointments.filter((a) => a.date === todayStr);
    const waitingEntries = db.waitingQueue.filter((q) => q.status === 'WAITING' || q.status === 'CALLED');
    const todayConsultations = db.consultations.filter((c) => c.date.startsWith(todayStr));
    const monthConsultations = db.consultations.filter((c) => c.date.startsWith(thisMonthStr));
    const todayBilling = db.billingRecords.filter((b) => b.date.startsWith(todayStr));
    const todayRevenue = todayBilling.reduce((sum, b) => sum + (b.amountPaid || 0), 0);

    const totalDebt = db.billingRecords.reduce((sum, b) => {
      const balance = Math.max(0, b.totalAmount - (b.amountPaid || 0));
      return sum + balance;
    }, 0);

    return {
      clinicName: db.settings.clinicName || 'MediFlow DZ',
      doctorName: db.settings.doctorName || 'Médecin',
      specialty: db.settings.specialty || 'Médecine Générale',
      totalPatients: db.patients.filter((p) => !p.archived).length,
      todayAppointmentsCount: todayAppts.length,
      waitingCount: waitingEntries.length,
      todayConsultationsCount: todayConsultations.length,
      monthConsultationsCount: monthConsultations.length,
      todayRevenue,
      totalOutstandingDebt: totalDebt,
    };
  }

  public static async getTodayAppointmentsSummary() {
    const db = StorageRepository.getDatabase();
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayAppts = db.appointments.filter((a) => a.date === todayStr);
    const confirmed = todayAppts.filter((a) => a.status === 'CONFIRMED' || a.status === 'ARRIVED').length;
    return {
      total: todayAppts.length,
      confirmed,
    };
  }

  public static async getWaitingRoomSummary() {
    const db = StorageRepository.getDatabase();
    const waiting = db.waitingQueue.filter((q) => q.status === 'WAITING' || q.status === 'CALLED');
    return {
      waitingCount: waiting.length,
      nextTicket: waiting[0]?.ticketNumber || null,
    };
  }

  public static async getConsultationSummary() {
    const db = StorageRepository.getDatabase();
    const todayStr = new Date().toISOString().slice(0, 10);
    const thisMonthStr = todayStr.slice(0, 7);
    const today = db.consultations.filter((c) => c.date.startsWith(todayStr)).length;
    const month = db.consultations.filter((c) => c.date.startsWith(thisMonthStr)).length;
    return { today, month, total: db.consultations.length };
  }

  public static async getBillingSummary() {
    const db = StorageRepository.getDatabase();
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayBilling = db.billingRecords.filter((b) => b.date.startsWith(todayStr));
    const todayRevenue = todayBilling.reduce((sum, b) => sum + (b.amountPaid || 0), 0);
    const totalDebt = db.billingRecords.reduce((sum, b) => sum + Math.max(0, b.totalAmount - (b.amountPaid || 0)), 0);
    return { todayRevenue, totalDebt };
  }

  public static async buildSafeAssistantContext(): Promise<string> {
    const overview = await this.getClinicOverview();
    return `[Contexte Clinique Sécurisé — Anonyme]
Cabinet: ${overview.clinicName}
Praticien: Dr. ${overview.doctorName} (${overview.specialty})
Patients actifs: ${overview.totalPatients}
Rendez-vous aujourd'hui: ${overview.todayAppointmentsCount}
Patients en attente: ${overview.waitingCount}
Consultations aujourd'hui: ${overview.todayConsultationsCount}
Consultations ce mois: ${overview.monthConsultationsCount}
Recettes du jour: ${formatDZD(overview.todayRevenue)}
Créances totales: ${formatDZD(overview.totalOutstandingDebt)}`;
  }

  public static async getLocalFallbackAnswer(query: string, language: string = 'fr'): Promise<string> {
    const q = query.toLowerCase().trim();
    const overview = await this.getClinicOverview();
    const appts = await this.getTodayAppointmentsSummary();
    const waiting = await this.getWaitingRoomSummary();
    const billing = await this.getBillingSummary();
    const consults = await this.getConsultationSummary();

    const isAr = language === 'ar';

    if (q.includes('patient') || q.includes('combien de patients') || q.includes('عدد المرضى')) {
      return isAr
        ? `يوجد حالياً ${overview.totalPatients} مريضاً مسجلاً ونشطاً في قاعدة بيانات العيادة.`
        : `Il y a actuellement ${overview.totalPatients} patient(s) actif(s) enregistré(s) dans le registre du cabinet.`;
    }

    if (q.includes('rendez-vous') || q.includes('rdv') || q.includes('موعد') || q.includes('مواعيد')) {
      return isAr
        ? `لدينا اليوم ${appts.total} موعداً مبرمجاً (${appts.confirmed} مؤكداً).`
        : `Nous avons aujourd'hui ${appts.total} rendez-vous programmé(s) (${appts.confirmed} confirmé(s)).`;
    }

    if (q.includes('attendent') || q.includes('attente') || q.includes('انتظار')) {
      return isAr
        ? `يوجد حالياً ${waiting.waitingCount} مريضاً في قاعة الانتظار.`
        : `Il y a actuellement ${waiting.waitingCount} patient(s) en attente dans la salle d'attente du cabinet.`;
    }

    if (q.includes('chिफfr') || q.includes('recette') || q.includes('paiement') || q.includes('revenu') || q.includes('إيرادات') || q.includes('مدفوعات')) {
      return isAr
        ? `إجمالي الإيرادات المحصلة اليوم هو ${formatDZD(billing.todayRevenue)} (إجمالي الديون المعلقة: ${formatDZD(billing.totalDebt)}).`
        : `Le montant total des paiements encaissés aujourd'hui est de ${formatDZD(billing.todayRevenue)} (créances totales en cours : ${formatDZD(billing.totalDebt)}).`;
    }

    if (q.includes('consultation') || q.includes('استشارة')) {
      return isAr
        ? `تم تسجيل ${consults.today} استشارة اليوم، و ${consults.month} استشارة خلال هذا الشهر.`
        : `Il y a eu ${consults.today} consultation(s) enregistrée(s) aujourd'hui, et ${consults.month} ce mois-ci.`;
    }

    if (q.includes('ordonnance') || q.includes('prescription') || q.includes('وصفة')) {
      return isAr
        ? 'لإنشاء وصفة طبية جديدة، انتقل إلى قسم "الوصفات الطبية" (أو من داخل استشارة المريض)، انقر على "وصفة جديدة"، أضف الأدوية والجرعات، ثم اطبعها بقياس A5.'
        : 'Pour créer une nouvelle ordonnance, rendez-vous dans le module "Ordonnances" (ou depuis une consultation active), cliquez sur "Nouvelle ordonnance", ajoutez les médicaments avec leur posologie, puis imprimez au format A5.';
    }

    if (q.includes('certificat') || q.includes('document') || q.includes('شهادة')) {
      return isAr
        ? 'لإصدار شهادة طبية أو إجازة مرضية، افتح ملف المريض أو قسم "الوثائق الطبية"، اختر نوع الشهادة (شهادة وصفية، توقف عن العمل، إلخ)، واطبعها.'
        : 'Pour émettre un certificat médical ou un arrêt de travail, ouvrez le dossier du patient ou le module "Documents", sélectionnez le type de certificat requis, puis procédez à l\'impression.';
    }

    return isAr
      ? `مرحباً بك في ميدي فلو دي زي (MediFlow DZ). العيادة تضم ${overview.totalPatients} مريضاً مع ${appts.total} موعداً اليوم. كيف يمكنني مساعدتك في إدارة العيادة؟`
      : `Bienvenue sur MediFlow DZ. Votre cabinet gère actuellement ${overview.totalPatients} patient(s) et ${appts.total} rendez-vous aujourd'hui. Comment puis-je vous aider dans l'administration de votre cabinet ?`;
  }
}
