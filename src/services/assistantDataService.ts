/**
 * MediFlow DZ — Medical Practice Assistant Data & Analytics Service
 * Read-only clinical, financial, scheduling, and operational analytics layer.
 * - Uses Africa/Algiers local timezone for all daily, weekly, and monthly calculations.
 * - Performs exact TypeScript calculations on actual database schemas.
 * - Strictly separates invoiced amounts from collected revenue.
 * - Never sends patient PII, clinic name, or doctor name to external AI workers.
 */

import { StorageRepository } from './storage';
import { formatDZD } from '../utils/formatters';
import { hasPermission, PermissionActorLike } from './permissions';
import type {
  DatabaseSchema,
  Appointment,
  BillingRecord,
  Consultation,
  Patient,
  WaitingQueueEntry,
} from '../types';

export const ALGERIA_TIMEZONE = 'Africa/Algiers';

const WEEKDAY_NAMES = [
  { index: 0, labelFr: 'Dimanche', labelAr: 'الأحد', labelEn: 'Sunday' },
  { index: 1, labelFr: 'Lundi', labelAr: 'الإثنين', labelEn: 'Monday' },
  { index: 2, labelFr: 'Mardi', labelAr: 'الثلاثاء', labelEn: 'Tuesday' },
  { index: 3, labelFr: 'Mercredi', labelAr: 'الأربعاء', labelEn: 'Wednesday' },
  { index: 4, labelFr: 'Jeudi', labelAr: 'الخميس', labelEn: 'Thursday' },
  { index: 5, labelFr: 'Vendredi', labelAr: 'الجمعة', labelEn: 'Friday' },
  { index: 6, labelFr: 'Samedi', labelAr: 'السبت', labelEn: 'Saturday' },
];

/**
 * Converts Eastern Arabic numerals (٠-٩) and Persian numerals (۰-۹) to standard ASCII digits (0-9).
 */
export function normalizeDigits(input: string): string {
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes query text for multilingual matching (French, Arabic, Algerian Darija, English).
 */
export function normalizeQueryText(input: string): string {
  const withAsciiDigits = normalizeDigits(input || '');
  return withAsciiDigits
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Strip Latin accents
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip Arabic diacritics & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/['’`.,!?;:()[\]{}"«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Formats a Date or timestamp into YYYY-MM-DD in the Africa/Algiers timezone.
 * If the input is already a plain YYYY-MM-DD local date string, returns it directly.
 */
export function toAlgiersDateString(input?: Date | string | number | null): string | null {
  if (input === undefined || input === null || input === '') return null;

  if (typeof input === 'string') {
    const trimmed = normalizeDigits(input.trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    // Handle DD/MM/YYYY if stored in legacy records
    const dmyMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (dmyMatch) {
      return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
    }
  }

  const dateObj = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dateObj.getTime())) return null;

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: ALGERIA_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dateObj);

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to UTC+1 (Algeria has no DST and is permanently UTC+1)
    const algiersMs = dateObj.getTime() + 60 * 60 * 1000;
    return new Date(algiersMs).toISOString().slice(0, 10);
  }

  return null;
}

/**
 * Returns the previous month in YYYY-MM format given a YYYY-MM string.
 */
export function getPreviousMonthStr(monthStr: string): string {
  const [yStr, mStr] = monthStr.split('-');
  let year = Number(yStr);
  let month = Number(mStr);
  if (month <= 1) {
    month = 12;
    year -= 1;
  } else {
    month -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Shifts a YYYY-MM-DD date string by `deltaDays` days.
 */
export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns weekday index (0 = Sunday .. 6 = Saturday) for a YYYY-MM-DD date string.
 */
export function getWeekdayIndex(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (Number.isNaN(dt.getTime())) return null;
  return dt.getUTCDay();
}

export class AssistantDataService {
  /**
   * Returns active (non-archived) records from the database.
   */
  private static getActiveRecords(db?: DatabaseSchema) {
    const source = db || StorageRepository.getDatabase();
    return {
      patients: (source.patients || []).filter((p) => !p.archived),
      consultations: (source.consultations || []).filter((c) => !c.archived),
      prescriptions: (source.prescriptions || []).filter((rx) => !rx.archived),
      appointments: (source.appointments || []).filter((a) => !a.archived),
      waitingQueue: (source.waitingQueue || []).filter((w) => !w.archived),
      medicalDocuments: (source.medicalDocuments || []).filter((d) => !d.archived),
      medicalActs: (source.medicalActs || []).filter((a) => !a.archived),
      billingRecords: (source.billingRecords || []).filter((b) => !b.archived),
      medications: (source.medications || []).filter((m) => !m.archived),
      settings: source.settings,
    };
  }

  /**
   * High-level clinic overview using Africa/Algiers local date.
   */
  public static async getClinicOverview(referenceDate?: Date | string) {
    const active = this.getActiveRecords();
    const todayStr = toAlgiersDateString(referenceDate || new Date())!;
    const thisMonthStr = todayStr.slice(0, 7);

    const todayAppts = active.appointments.filter((a) => toAlgiersDateString(a.date) === todayStr);
    const waitingEntries = active.waitingQueue.filter(
      (q) => q.status === 'WAITING' || q.status === 'CALLED'
    );
    const todayConsultations = active.consultations.filter(
      (c) => toAlgiersDateString(c.date) === todayStr
    );
    const monthConsultations = active.consultations.filter((c) =>
      (toAlgiersDateString(c.date) || '').startsWith(thisMonthStr)
    );

    const todayBilling = active.billingRecords.filter(
      (b) => toAlgiersDateString(b.date) === todayStr
    );
    const todayRevenue = todayBilling.reduce(
      (sum, b) => sum + Math.max(0, Number(b.amountPaid) || 0),
      0
    );
    const todayInvoiced = todayBilling.reduce(
      (sum, b) => sum + Math.max(0, Number(b.totalAmount) || 0),
      0
    );

    const totalDebt = active.billingRecords.reduce((sum, b) => {
      const total = Math.max(0, Number(b.totalAmount) || 0);
      const paid = Math.max(0, Number(b.amountPaid) || 0);
      const balance =
        b.balanceDue !== undefined && b.balanceDue !== null
          ? Math.max(0, Number(b.balanceDue))
          : Math.max(0, total - paid);
      return sum + balance;
    }, 0);

    return {
      dateAlgiers: todayStr,
      monthAlgiers: thisMonthStr,
      timezone: ALGERIA_TIMEZONE,
      currency: 'DA',
      specialty: active.settings?.specialty || 'Médecine Générale',
      totalPatients: active.patients.length,
      todayAppointmentsCount: todayAppts.length,
      waitingCount: waitingEntries.length,
      todayConsultationsCount: todayConsultations.length,
      monthConsultationsCount: monthConsultations.length,
      todayRevenue,
      todayInvoiced,
      totalOutstandingDebt: totalDebt,
    };
  }

  /**
   * A. APPOINTMENT ANALYSIS
   * - Appointments by day of week & by date
   * - Appointments by hour
   * - Confirmed, cancelled, completed, no-show counts
   * - Cancellation & attendance rates
   */
  public static async getAppointmentAnalytics(referenceDate?: Date | string) {
    const { appointments } = this.getActiveRecords();
    const todayStr = toAlgiersDateString(referenceDate || new Date())!;
    const currentMonthStr = todayStr.slice(0, 7);
    const previousMonthStr = getPreviousMonthStr(currentMonthStr);

    const statusCounts: Record<string, number> = {
      SCHEDULED: 0,
      CONFIRMED: 0,
      ARRIVED: 0,
      WAITING: 0,
      IN_CONSULTATION: 0,
      COMPLETED: 0,
      CANCELLED: 0,
      NO_SHOW: 0,
    };

    const byWeekday = WEEKDAY_NAMES.map((w) => ({
      ...w,
      total: 0,
      activeCount: 0, // Excludes CANCELLED
      completed: 0,
      cancelled: 0,
      noShow: 0,
    }));

    const byHourMap = new Map<string, { hour: string; total: number; activeCount: number }>();
    const byDateMap = new Map<string, number>();

    let currentMonthTotal = 0;
    let currentMonthCompleted = 0;
    let currentMonthCancelled = 0;
    let previousMonthTotal = 0;
    let previousMonthCompleted = 0;

    let todayTotal = 0;
    let todayConfirmed = 0;
    let todayCompleted = 0;
    let todayCancelled = 0;
    let todayNoShow = 0;

    for (const appt of appointments) {
      const st = String(appt.status || 'SCHEDULED').toUpperCase();
      statusCounts[st] = (statusCounts[st] || 0) + 1;

      const dateStr = toAlgiersDateString(appt.date);
      if (dateStr) {
        byDateMap.set(dateStr, (byDateMap.get(dateStr) || 0) + 1);

        const wkIdx = getWeekdayIndex(dateStr);
        if (wkIdx !== null && byWeekday[wkIdx]) {
          byWeekday[wkIdx].total += 1;
          if (st !== 'CANCELLED') byWeekday[wkIdx].activeCount += 1;
          if (st === 'COMPLETED') byWeekday[wkIdx].completed += 1;
          if (st === 'CANCELLED') byWeekday[wkIdx].cancelled += 1;
          if (st === 'NO_SHOW') byWeekday[wkIdx].noShow += 1;
        }

        if (dateStr === todayStr) {
          todayTotal += 1;
          if (st === 'CONFIRMED' || st === 'ARRIVED' || st === 'COMPLETED' || st === 'IN_CONSULTATION') {
            todayConfirmed += 1;
          }
          if (st === 'COMPLETED') todayCompleted += 1;
          if (st === 'CANCELLED') todayCancelled += 1;
          if (st === 'NO_SHOW') todayNoShow += 1;
        }

        if (dateStr.startsWith(currentMonthStr)) {
          currentMonthTotal += 1;
          if (st === 'COMPLETED') currentMonthCompleted += 1;
          if (st === 'CANCELLED') currentMonthCancelled += 1;
        } else if (dateStr.startsWith(previousMonthStr)) {
          previousMonthTotal += 1;
          if (st === 'COMPLETED') previousMonthCompleted += 1;
        }
      }

      const rawTime = String(appt.startTime || appt.time || '').trim();
      const hourMatch = rawTime.match(/^(\d{1,2}):/);
      if (hourMatch) {
        const hourKey = `${hourMatch[1].padStart(2, '0')}:00`;
        const entry = byHourMap.get(hourKey) || { hour: hourKey, total: 0, activeCount: 0 };
        entry.total += 1;
        if (st !== 'CANCELLED') entry.activeCount += 1;
        byHourMap.set(hourKey, entry);
      }
    }

    const totalAppointments = appointments.length;
    const confirmedCount =
      (statusCounts.CONFIRMED || 0) +
      (statusCounts.ARRIVED || 0) +
      (statusCounts.IN_CONSULTATION || 0) +
      (statusCounts.COMPLETED || 0);
    const cancelledCount = statusCounts.CANCELLED || 0;
    const completedCount = statusCounts.COMPLETED || 0;
    const noShowCount = statusCounts.NO_SHOW || 0;
    const nonCancelledTotal = totalAppointments - cancelledCount;

    const cancellationRatePercent =
      totalAppointments > 0
        ? Number(((cancelledCount / totalAppointments) * 100).toFixed(1))
        : null;

    const noShowRatePercent =
      totalAppointments > 0 ? Number(((noShowCount / totalAppointments) * 100).toFixed(1)) : null;

    const attendanceRatePercent =
      nonCancelledTotal > 0
        ? Number(
            (
              (((statusCounts.COMPLETED || 0) +
                (statusCounts.ARRIVED || 0) +
                (statusCounts.IN_CONSULTATION || 0)) /
                nonCancelledTotal) *
              100
            ).toFixed(1)
          )
        : null;

    const maxWeekdayCount = Math.max(0, ...byWeekday.map((d) => d.activeCount));
    const busiestWeekdays =
      maxWeekdayCount > 0
        ? byWeekday
            .filter((d) => d.activeCount > 0)
            .sort((a, b) => b.activeCount - a.activeCount || b.total - a.total)
        : [];

    const byHour = Array.from(byHourMap.values()).sort((a, b) => a.hour.localeCompare(b.hour));
    const busiestHours = [...byHour]
      .filter((h) => h.activeCount > 0)
      .sort((a, b) => b.activeCount - a.activeCount);

    return {
      period: {
        today: todayStr,
        currentMonth: currentMonthStr,
        previousMonth: previousMonthStr,
        timezone: ALGERIA_TIMEZONE,
      },
      totalAppointments,
      today: {
        total: todayTotal,
        confirmed: todayConfirmed,
        completed: todayCompleted,
        cancelled: todayCancelled,
        noShow: todayNoShow,
      },
      statusCounts,
      confirmedCount,
      cancelledCount,
      completedCount,
      noShowCount,
      cancellationRatePercent,
      noShowRatePercent,
      attendanceRatePercent,
      byWeekday,
      busiestWeekdays,
      byHour,
      busiestHours,
      attendanceTrend: {
        currentMonthTotal,
        currentMonthCompleted,
        currentMonthCancelled,
        previousMonthTotal,
        previousMonthCompleted,
        hasPreviousMonthData: previousMonthTotal > 0,
      },
    };
  }

  /**
   * B. FINANCIAL ANALYSIS
   * - Daily, weekly, and monthly collected revenue vs invoiced amounts
   * - Period-over-period comparison (current month vs previous month)
   * - Outstanding balances, paid/partially paid/unpaid breakdown
   * - Most profitable medical acts
   * - Average payment collected per consultation
   */
  public static async getFinancialAnalytics(referenceDate?: Date | string) {
    const { billingRecords, consultations } = this.getActiveRecords();
    const todayStr = toAlgiersDateString(referenceDate || new Date())!;
    const currentMonthStr = todayStr.slice(0, 7);
    const previousMonthStr = getPreviousMonthStr(currentMonthStr);

    // 7-day rolling window in Africa/Algiers
    const weekStartStr = addDaysToDateStr(todayStr, -6);
    const prevWeekEndStr = addDaysToDateStr(todayStr, -7);
    const prevWeekStartStr = addDaysToDateStr(todayStr, -13);

    let todayCollected = 0;
    let todayInvoiced = 0;
    let todayInvoiceCount = 0;

    let weekCollected = 0;
    let weekInvoiced = 0;
    let prevWeekCollected = 0;

    let currentMonthCollected = 0;
    let currentMonthInvoiced = 0;
    let currentMonthInvoiceCount = 0;

    let previousMonthCollected = 0;
    let previousMonthInvoiced = 0;
    let previousMonthInvoiceCount = 0;

    let totalCollectedAllTime = 0;
    let totalInvoicedAllTime = 0;
    let totalOutstandingDebt = 0;

    const statusBreakdown = {
      PAID: 0,
      PARTIAL: 0,
      UNPAID: 0,
      PENDING: 0,
    };

    const actStatsMap = new Map<
      string,
      { name: string; count: number; totalInvoiced: number; collectedRevenue: number }
    >();

    for (const bill of billingRecords) {
      const total = Math.max(0, Number(bill.totalAmount) || 0);
      const paid = Math.max(0, Number(bill.amountPaid) || 0);
      const balance =
        bill.balanceDue !== undefined && bill.balanceDue !== null
          ? Math.max(0, Number(bill.balanceDue))
          : Math.max(0, total - paid);

      // Determine true payment status from actual numbers
      if (paid >= total && total > 0) {
        statusBreakdown.PAID += 1;
      } else if (paid > 0 && paid < total) {
        statusBreakdown.PARTIAL += 1;
      } else {
        const rawStatus = String(bill.status || 'UNPAID').toUpperCase();
        if (rawStatus === 'PENDING') statusBreakdown.PENDING += 1;
        else statusBreakdown.UNPAID += 1;
      }

      totalCollectedAllTime += paid;
      totalInvoicedAllTime += total;
      totalOutstandingDebt += balance;

      const billDateStr = toAlgiersDateString(bill.date || bill.createdAt);
      if (billDateStr) {
        if (billDateStr === todayStr) {
          todayCollected += paid;
          todayInvoiced += total;
          todayInvoiceCount += 1;
        }

        if (billDateStr >= weekStartStr && billDateStr <= todayStr) {
          weekCollected += paid;
          weekInvoiced += total;
        } else if (billDateStr >= prevWeekStartStr && billDateStr <= prevWeekEndStr) {
          prevWeekCollected += paid;
        }

        if (billDateStr.startsWith(currentMonthStr)) {
          currentMonthCollected += paid;
          currentMonthInvoiced += total;
          currentMonthInvoiceCount += 1;
        } else if (billDateStr.startsWith(previousMonthStr)) {
          previousMonthCollected += paid;
          previousMonthInvoiced += total;
          previousMonthInvoiceCount += 1;
        }
      }

      // Aggregate medical acts profitability
      if (Array.isArray(bill.acts) && bill.acts.length > 0) {
        const collectionRatio = total > 0 ? Math.min(1, paid / total) : 0;
        for (const act of bill.acts) {
          const actName = String(act.name || act.actName || '').trim();
          if (!actName) continue;
          const qty = Math.max(1, Number(act.quantity) || 1);
          const lineTotal = Math.max(0, (Number(act.price) || 0) * qty);
          const lineCollected = Math.round(lineTotal * collectionRatio);

          const existing = actStatsMap.get(actName.toLowerCase()) || {
            name: actName,
            count: 0,
            totalInvoiced: 0,
            collectedRevenue: 0,
          };
          existing.count += qty;
          existing.totalInvoiced += lineTotal;
          existing.collectedRevenue += lineCollected;
          actStatsMap.set(actName.toLowerCase(), existing);
        }
      }
    }

    const monthlyDifference = currentMonthCollected - previousMonthCollected;
    const hasPreviousMonthData = previousMonthInvoiceCount > 0;
    const monthlyPercentageChange =
      hasPreviousMonthData && previousMonthCollected > 0
        ? Number(((monthlyDifference / previousMonthCollected) * 100).toFixed(1))
        : null;

    const weeklyDifference = weekCollected - prevWeekCollected;
    const weeklyPercentageChange =
      prevWeekCollected > 0
        ? Number(((weeklyDifference / prevWeekCollected) * 100).toFixed(1))
        : null;

    const mostProfitableActs = Array.from(actStatsMap.values()).sort(
      (a, b) => b.collectedRevenue - a.collectedRevenue || b.totalInvoiced - a.totalInvoiced
    );

    // Average payment per consultation
    const paidInvoicesCount = statusBreakdown.PAID + statusBreakdown.PARTIAL;
    const consultationCount = consultations.length;
    const denominator = consultationCount > 0 ? consultationCount : paidInvoicesCount;
    const averagePaymentPerConsultation =
      denominator > 0 ? Math.round(totalCollectedAllTime / denominator) : null;

    return {
      currency: 'DA',
      timezone: ALGERIA_TIMEZONE,
      daily: {
        date: todayStr,
        collectedRevenue: todayCollected,
        invoicedTotal: todayInvoiced,
        invoiceCount: todayInvoiceCount,
      },
      weekly: {
        startDate: weekStartStr,
        endDate: todayStr,
        collectedRevenue: weekCollected,
        invoicedTotal: weekInvoiced,
        previousWeekCollected: prevWeekCollected,
        absoluteDifference: weeklyDifference,
        percentageChange: weeklyPercentageChange,
      },
      monthly: {
        currentMonth: currentMonthStr,
        previousMonth: previousMonthStr,
        currentMonthCollected,
        currentMonthInvoiced,
        currentMonthInvoiceCount,
        previousMonthCollected,
        previousMonthInvoiced,
        previousMonthInvoiceCount,
        hasPreviousMonthData,
        absoluteDifference: monthlyDifference,
        percentageChange: monthlyPercentageChange,
      },
      totals: {
        totalCollectedAllTime,
        totalInvoicedAllTime,
        totalOutstandingDebt,
        totalInvoices: billingRecords.length,
      },
      invoiceStatusBreakdown: statusBreakdown,
      mostProfitableActs: mostProfitableActs.slice(0, 5),
      averagePaymentPerConsultation,
    };
  }

  /**
   * C. PATIENT ANALYSIS (Strictly Anonymous — Zero PII)
   * - Active patient count
   * - New patients by period
   * - Returning patients
   * - Follow-up appointments & consultations with explicit followUpDate
   * - Age group & gender distribution (handling missing birthDate/gender explicitly)
   */
  public static async getPatientAnalytics(referenceDate?: Date | string) {
    const { patients, consultations, appointments } = this.getActiveRecords();
    const todayStr = toAlgiersDateString(referenceDate || new Date())!;
    const currentMonthStr = todayStr.slice(0, 7);
    const previousMonthStr = getPreviousMonthStr(currentMonthStr);
    const weekStartStr = addDaysToDateStr(todayStr, -6);
    const currentYear = Number(todayStr.slice(0, 4));

    let newToday = 0;
    let newThisWeek = 0;
    let newCurrentMonth = 0;
    let newPreviousMonth = 0;

    const genderDistribution = {
      M: 0,
      F: 0,
      unknown: 0,
    };

    const ageDistribution = {
      under18: 0,
      age18to35: 0,
      age36to50: 0,
      age51to65: 0,
      over65: 0,
      unknownAgeCount: 0,
    };

    for (const p of patients) {
      const createdDateStr = toAlgiersDateString(p.createdAt);
      if (createdDateStr) {
        if (createdDateStr === todayStr) newToday += 1;
        if (createdDateStr >= weekStartStr && createdDateStr <= todayStr) newThisWeek += 1;
        if (createdDateStr.startsWith(currentMonthStr)) newCurrentMonth += 1;
        else if (createdDateStr.startsWith(previousMonthStr)) newPreviousMonth += 1;
      }

      if (p.gender === 'M') genderDistribution.M += 1;
      else if (p.gender === 'F') genderDistribution.F += 1;
      else genderDistribution.unknown += 1;

      const bDate = toAlgiersDateString(p.birthDate);
      if (bDate && /^\d{4}-\d{2}-\d{2}$/.test(bDate)) {
        const birthYear = Number(bDate.slice(0, 4));
        const age = currentYear - birthYear;
        if (age >= 0 && age <= 125) {
          if (age < 18) ageDistribution.under18 += 1;
          else if (age <= 35) ageDistribution.age18to35 += 1;
          else if (age <= 50) ageDistribution.age36to50 += 1;
          else if (age <= 65) ageDistribution.age51to65 += 1;
          else ageDistribution.over65 += 1;
        } else {
          ageDistribution.unknownAgeCount += 1;
        }
      } else {
        ageDistribution.unknownAgeCount += 1;
      }
    }

    // Returning patients: patients with >= 2 consultations or >= 2 non-cancelled appointments
    const visitCountByPatient = new Map<string, number>();
    for (const c of consultations) {
      if (c.patientId) {
        visitCountByPatient.set(c.patientId, (visitCountByPatient.get(c.patientId) || 0) + 1);
      }
    }
    if (visitCountByPatient.size === 0) {
      for (const a of appointments) {
        if (a.patientId && a.status !== 'CANCELLED') {
          visitCountByPatient.set(a.patientId, (visitCountByPatient.get(a.patientId) || 0) + 1);
        }
      }
    }
    let returningPatientsCount = 0;
    for (const count of visitCountByPatient.values()) {
      if (count >= 2) returningPatientsCount += 1;
    }

    // Follow-up appointments
    const followUpAppointmentsCount = appointments.filter(
      (a) =>
        a.status !== 'CANCELLED' &&
        (a.type === 'FOLLOW_UP' || /suivi|contr[oô]le|مراقبة|متابعة/i.test(String(a.reason || '')))
    ).length;

    // Patients requiring follow-up based ONLY on explicit followUpDate on consultations
    const latestFollowUpByPatient = new Map<string, string>();
    let consultationsWithoutFollowUpDate = 0;

    for (const c of consultations) {
      const fDate = toAlgiersDateString(c.followUpDate);
      if (fDate && c.patientId) {
        const existing = latestFollowUpByPatient.get(c.patientId);
        if (!existing || fDate > existing) {
          latestFollowUpByPatient.set(c.patientId, fDate);
        }
      } else {
        consultationsWithoutFollowUpDate += 1;
      }
    }

    let upcomingFollowUps = 0;
    let overdueFollowUps = 0;
    for (const fDate of latestFollowUpByPatient.values()) {
      if (fDate >= todayStr) upcomingFollowUps += 1;
      else overdueFollowUps += 1;
    }

    return {
      activePatientCount: patients.length,
      newPatients: {
        today: newToday,
        thisWeek: newThisWeek,
        currentMonth: newCurrentMonth,
        previousMonth: newPreviousMonth,
        hasPreviousMonthData: newPreviousMonth > 0,
      },
      returningPatientsCount,
      followUpAppointmentsCount,
      patientsRequiringFollowUp: {
        supportedByData: latestFollowUpByPatient.size > 0,
        totalPatientsWithFollowUpDate: latestFollowUpByPatient.size,
        upcomingFollowUps,
        overdueFollowUps,
        consultationsWithoutFollowUpDate,
      },
      genderDistribution,
      ageDistribution,
    };
  }

  /**
   * D. CONSULTATION ANALYSIS
   * - Consultations by period & volume trends
   * - Follow-up statistics
   * - Status distribution (DRAFT vs FINALIZED)
   */
  public static async getConsultationAnalytics(referenceDate?: Date | string) {
    const { consultations } = this.getActiveRecords();
    const todayStr = toAlgiersDateString(referenceDate || new Date())!;
    const currentMonthStr = todayStr.slice(0, 7);
    const previousMonthStr = getPreviousMonthStr(currentMonthStr);
    const weekStartStr = addDaysToDateStr(todayStr, -6);

    let todayCount = 0;
    let weekCount = 0;
    let currentMonthCount = 0;
    let previousMonthCount = 0;
    let withFollowUpCount = 0;

    const statusDistribution = {
      DRAFT: 0,
      FINALIZED: 0,
    };

    const billingStatusDistribution = {
      PAID: 0,
      PARTIAL: 0,
      UNPAID: 0,
    };

    for (const c of consultations) {
      const cDateStr = toAlgiersDateString(c.date || c.createdAt);
      if (cDateStr) {
        if (cDateStr === todayStr) todayCount += 1;
        if (cDateStr >= weekStartStr && cDateStr <= todayStr) weekCount += 1;
        if (cDateStr.startsWith(currentMonthStr)) currentMonthCount += 1;
        else if (cDateStr.startsWith(previousMonthStr)) previousMonthCount += 1;
      }

      if (c.status === 'DRAFT') statusDistribution.DRAFT += 1;
      else statusDistribution.FINALIZED += 1;

      if (c.billingStatus === 'PAID') billingStatusDistribution.PAID += 1;
      else if (c.billingStatus === 'PARTIAL') billingStatusDistribution.PARTIAL += 1;
      else billingStatusDistribution.UNPAID += 1;

      if (c.followUpDate && String(c.followUpDate).trim()) {
        withFollowUpCount += 1;
      }
    }

    const monthlyDiff = currentMonthCount - previousMonthCount;
    const monthlyPct =
      previousMonthCount > 0 ? Number(((monthlyDiff / previousMonthCount) * 100).toFixed(1)) : null;

    return {
      period: {
        today: todayStr,
        currentMonth: currentMonthStr,
        previousMonth: previousMonthStr,
        timezone: ALGERIA_TIMEZONE,
      },
      counts: {
        today: todayCount,
        thisWeek: weekCount,
        currentMonth: currentMonthCount,
        previousMonth: previousMonthCount,
        total: consultations.length,
      },
      trend: {
        absoluteDifference: monthlyDiff,
        percentageChange: monthlyPct,
        hasPreviousMonthData: previousMonthCount > 0,
      },
      statusDistribution,
      billingStatusDistribution,
      withFollowUpCount,
    };
  }

  /**
   * E. OPERATIONAL ANALYSIS
   * - Waiting room workload
   * - Average waiting time ONLY when valid arrivalTime and calledAt/consultationStartedAt timestamps exist
   * - Daily activity summary, appointment workload by hour, and measurable bottlenecks
   */
  public static async getOperationalAnalytics(referenceDate?: Date | string) {
    const { waitingQueue, appointments, consultations, billingRecords } = this.getActiveRecords();
    const todayStr = toAlgiersDateString(referenceDate || new Date())!;

    const waitingActive = waitingQueue.filter(
      (q) => q.status === 'WAITING' || q.status === 'CALLED'
    );
    const inConsultationActive = waitingQueue.filter((q) => q.status === 'IN_CONSULTATION');

    const priorityBreakdown = {
      URGENT: 0,
      ELDERLY: 0,
      CHILD: 0,
      NORMAL: 0,
    };

    let walkInCount = 0;
    let scheduledQueueCount = 0;
    const waitDurationsMinutes: number[] = [];
    let missingWaitTimestampsCount = 0;

    for (const entry of waitingQueue) {
      if (entry.isWalkIn) walkInCount += 1;
      else scheduledQueueCount += 1;

      if (entry.status === 'WAITING' || entry.status === 'CALLED') {
        const prio = entry.priority || 'NORMAL';
        if (prio in priorityBreakdown) {
          priorityBreakdown[prio as keyof typeof priorityBreakdown] += 1;
        }
      }

      const startTs = entry.arrivalTime ? Date.parse(entry.arrivalTime) : NaN;
      const endRaw = entry.calledAt || entry.consultationStartedAt || null;
      const endTs = endRaw ? Date.parse(endRaw) : NaN;

      if (!Number.isNaN(startTs) && !Number.isNaN(endTs) && endTs >= startTs) {
        const diffMin = (endTs - startTs) / 60000;
        if (diffMin <= 720) {
          waitDurationsMinutes.push(diffMin);
        }
      } else {
        missingWaitTimestampsCount += 1;
      }
    }

    const averageWaitMinutes =
      waitDurationsMinutes.length > 0
        ? Math.round(
            waitDurationsMinutes.reduce((a, b) => a + b, 0) / waitDurationsMinutes.length
          )
        : null;

    const maxWaitMinutes =
      waitDurationsMinutes.length > 0 ? Math.round(Math.max(...waitDurationsMinutes)) : null;

    const apptAnalytics = await this.getAppointmentAnalytics(referenceDate);
    const bottlenecks: string[] = [];

    if (waitingActive.length >= 5) {
      bottlenecks.push(
        `Charge élevée en salle d'attente (${waitingActive.length} patients en attente actuellement).`
      );
    }
    if (averageWaitMinutes !== null && averageWaitMinutes >= 30) {
      bottlenecks.push(`Temps d'attente moyen élevé (${averageWaitMinutes} min).`);
    }
    if (apptAnalytics.busiestHours.length > 0 && apptAnalytics.busiestHours[0].activeCount >= 4) {
      bottlenecks.push(
        `Concentration horaire des rendez-vous autour de ${apptAnalytics.busiestHours[0].hour} (${apptAnalytics.busiestHours[0].activeCount} RDV).`
      );
    }
    if (
      apptAnalytics.cancellationRatePercent !== null &&
      apptAnalytics.cancellationRatePercent >= 20
    ) {
      bottlenecks.push(
        `Taux d'annulation élevé (${apptAnalytics.cancellationRatePercent}%).`
      );
    }

    const todayApptsCount = appointments.filter(
      (a) => toAlgiersDateString(a.date) === todayStr
    ).length;
    const todayConsultsCount = consultations.filter(
      (c) => toAlgiersDateString(c.date) === todayStr
    ).length;
    const todayBillsCount = billingRecords.filter(
      (b) => toAlgiersDateString(b.date) === todayStr
    ).length;

    return {
      date: todayStr,
      timezone: ALGERIA_TIMEZONE,
      waitingRoom: {
        waitingCount: waitingActive.length,
        inConsultationCount: inConsultationActive.length,
        totalQueueEntries: waitingQueue.length,
        walkInCount,
        scheduledQueueCount,
        priorityBreakdown,
        nextTicket: waitingActive[0]?.ticketNumber || null,
      },
      waitingTime: {
        averageWaitMinutes,
        maxWaitMinutes,
        sampleSize: waitDurationsMinutes.length,
        missingTimestampsCount: missingWaitTimestampsCount,
        isMeasurable: waitDurationsMinutes.length > 0,
      },
      dailyActivity: {
        todayAppointments: todayApptsCount,
        todayConsultations: todayConsultsCount,
        todayInvoices: todayBillsCount,
      },
      workloadByHour: apptAnalytics.byHour,
      busiestHours: apptAnalytics.busiestHours,
      bottlenecks,
    };
  }

  // Backward-compatible summary helpers
  public static async getTodayAppointmentsSummary(referenceDate?: Date | string) {
    const appt = await this.getAppointmentAnalytics(referenceDate);
    return {
      total: appt.today.total,
      confirmed: appt.today.confirmed,
      cancelled: appt.today.cancelled,
      completed: appt.today.completed,
      noShow: appt.today.noShow,
    };
  }

  public static async getWaitingRoomSummary(referenceDate?: Date | string) {
    const op = await this.getOperationalAnalytics(referenceDate);
    return {
      waitingCount: op.waitingRoom.waitingCount,
      nextTicket: op.waitingRoom.nextTicket,
      averageWaitMinutes: op.waitingTime.averageWaitMinutes,
    };
  }

  public static async getConsultationSummary(referenceDate?: Date | string) {
    const cons = await this.getConsultationAnalytics(referenceDate);
    return {
      today: cons.counts.today,
      month: cons.counts.currentMonth,
      previousMonth: cons.counts.previousMonth,
      total: cons.counts.total,
    };
  }

  public static async getBillingSummary(referenceDate?: Date | string) {
    const fin = await this.getFinancialAnalytics(referenceDate);
    return {
      todayRevenue: fin.daily.collectedRevenue,
      todayInvoiced: fin.daily.invoicedTotal,
      currentMonthRevenue: fin.monthly.currentMonthCollected,
      previousMonthRevenue: fin.monthly.previousMonthCollected,
      totalDebt: fin.totals.totalOutstandingDebt,
    };
  }

  /**
   * Builds a strictly anonymous, privacy-safe aggregate context for the external AI service.
   * - Never includes clinicName, doctorName, or any patient PII.
   * - Includes exact TypeScript-computed figures, periods, currency (DA), and missing-data notes.
   */
  public static async buildSafeAssistantContext(
    query?: string,
    referenceDate?: Date | string,
    actor?: PermissionActorLike | null
  ): Promise<string> {
    const canViewPatients = !actor || hasPermission(actor, 'patients.view');
    const canViewAppts = !actor || hasPermission(actor, 'appointments.view');
    const canViewFinance = !actor || hasPermission(actor, 'reports.view_financial');
    const canViewConsults = !actor || hasPermission(actor, 'consultations.view');
    const canViewQueue = !actor || hasPermission(actor, 'waiting_queue.view');

    const [overview, appt, fin, pat, cons, op] = await Promise.all([
      this.getClinicOverview(referenceDate),
      this.getAppointmentAnalytics(referenceDate),
      this.getFinancialAnalytics(referenceDate),
      this.getPatientAnalytics(referenceDate),
      this.getConsultationAnalytics(referenceDate),
      this.getOperationalAnalytics(referenceDate),
    ]);

    const sections: string[] = [
      `[Contexte Analytique Agrégé et Anonyme — Fuseau: ${ALGERIA_TIMEZONE} — Date locale: ${overview.dateAlgiers} — Devise: DA]`,
      `Spécialité: ${overview.specialty}`,
    ];

    if (canViewPatients) {
      sections.push(
        `\n1. PATIENTS (Anonyme) :\n` +
          `- Patients actifs: ${pat.activePatientCount} | Patients récurrents (>=2 visites): ${pat.returningPatientsCount}\n` +
          `- Nouveaux patients: aujourd'hui=${pat.newPatients.today}, cette semaine=${pat.newPatients.thisWeek}, ce mois (${overview.monthAlgiers})=${pat.newPatients.currentMonth}, mois précédent=${pat.newPatients.previousMonth}\n` +
          `- Répartition par sexe: Hommes=${pat.genderDistribution.M}, Femmes=${pat.genderDistribution.F}${pat.genderDistribution.unknown > 0 ? `, Non renseigné=${pat.genderDistribution.unknown}` : ''}\n` +
          `- Répartition par âge: <18 ans=${pat.ageDistribution.under18}, 18-35 ans=${pat.ageDistribution.age18to35}, 36-50 ans=${pat.ageDistribution.age36to50}, 51-65 ans=${pat.ageDistribution.age51to65}, >65 ans=${pat.ageDistribution.over65}${pat.ageDistribution.unknownAgeCount > 0 ? `, Âge non renseigné=${pat.ageDistribution.unknownAgeCount}` : ''}` +
          (canViewConsults
            ? `\n- Suivi médical programmé: ${pat.patientsRequiringFollowUp.totalPatientsWithFollowUpDate} patient(s) avec date de contrôle (${pat.patientsRequiringFollowUp.upcomingFollowUps} à venir, ${pat.patientsRequiringFollowUp.overdueFollowUps} en retard) ; ${pat.patientsRequiringFollowUp.consultationsWithoutFollowUpDate} consultation(s) sans date de contrôle renseignée.`
            : '')
      );
    }

    if (canViewAppts) {
      const weekdaySummary = appt.byWeekday
        .map((d) => `${d.labelFr}: ${d.activeCount} actifs (${d.total} total, ${d.cancelled} annulés)`)
        .join(' | ');

      const busiestDaysText =
        appt.busiestWeekdays.length > 0
          ? appt.busiestWeekdays
              .slice(0, 3)
              .map((d) => `${d.labelFr} (${d.activeCount} RDV)`)
              .join(', ')
          : 'Aucun rendez-vous enregistré';

      const hourSummary =
        appt.busiestHours.length > 0
          ? appt.busiestHours
              .slice(0, 4)
              .map((h) => `${h.hour} (${h.activeCount} RDV)`)
              .join(', ')
          : 'Aucun créneau horaire enregistré';

      sections.push(
        `\n2. RENDEZ-VOUS & PLANNING :\n` +
          `- Aujourd'hui (${overview.dateAlgiers}): ${appt.today.total} RDV (${appt.today.confirmed} confirmés/arrivés, ${appt.today.completed} terminés, ${appt.today.cancelled} annulés, ${appt.today.noShow} absents/no-show)\n` +
          `- Total général: ${appt.totalAppointments} RDV | Taux d'annulation: ${appt.cancellationRatePercent !== null ? `${appt.cancellationRatePercent}%` : 'N/A'} | Taux d'absence (no-show): ${appt.noShowRatePercent !== null ? `${appt.noShowRatePercent}%` : 'N/A'} | Taux de présence: ${appt.attendanceRatePercent !== null ? `${appt.attendanceRatePercent}%` : 'N/A'}\n` +
          `- Jours les plus chargés: ${busiestDaysText}\n` +
          `- Répartition par jour: ${weekdaySummary}\n` +
          `- Créneaux horaires les plus chargés: ${hourSummary}`
      );
    }

    if (canViewFinance) {
      const monthlyComparisonText = fin.monthly.hasPreviousMonthData
        ? `Mois en cours (${fin.monthly.currentMonth}): ${formatDZD(fin.monthly.currentMonthCollected)} encaissés (${formatDZD(fin.monthly.currentMonthInvoiced)} facturés) | Mois précédent (${fin.monthly.previousMonth}): ${formatDZD(fin.monthly.previousMonthCollected)} encaissés | Écart absolu: ${fin.monthly.absoluteDifference >= 0 ? '+' : ''}${formatDZD(fin.monthly.absoluteDifference)} | Évolution: ${
            fin.monthly.percentageChange !== null
              ? `${fin.monthly.percentageChange >= 0 ? '+' : ''}${fin.monthly.percentageChange}%`
              : 'N/A (recettes mois précédent à 0 DA)'
          }`
        : `Mois en cours (${fin.monthly.currentMonth}): ${formatDZD(fin.monthly.currentMonthCollected)} encaissés (${formatDZD(fin.monthly.currentMonthInvoiced)} facturés) | Mois précédent (${fin.monthly.previousMonth}): 0 DA (Donnée historique incomplète : aucune facture enregistrée sur ${fin.monthly.previousMonth})`;

      const topActsText =
        fin.mostProfitableActs.length > 0
          ? fin.mostProfitableActs
              .map(
                (a) =>
                  `${a.name}: ${formatDZD(a.collectedRevenue)} encaissés (${a.count} acte(s), ${formatDZD(a.totalInvoiced)} facturés)`
              )
              .join(' ; ')
          : 'Aucun acte médical facturé';

      sections.push(
        `\n3. FINANCES & RECETTES (Encaissé vs Facturé en DA) :\n` +
          `- Aujourd'hui (${overview.dateAlgiers}): ${formatDZD(fin.daily.collectedRevenue)} encaissés sur ${formatDZD(fin.daily.invoicedTotal)} facturés (${fin.daily.invoiceCount} facture(s))\n` +
          `- Cette semaine (${fin.weekly.startDate} au ${fin.weekly.endDate}): ${formatDZD(fin.weekly.collectedRevenue)} encaissés (semaine précédente: ${formatDZD(fin.weekly.previousWeekCollected)})\n` +
          `- Comparaison mensuelle: ${monthlyComparisonText}\n` +
          `- Créances / soldes impayés totaux: ${formatDZD(fin.totals.totalOutstandingDebt)} (Factures payées: ${fin.invoiceStatusBreakdown.PAID}, partielles: ${fin.invoiceStatusBreakdown.PARTIAL}, impayées: ${fin.invoiceStatusBreakdown.UNPAID + fin.invoiceStatusBreakdown.PENDING})\n` +
          `- Paiement moyen encaissé par consultation: ${fin.averagePaymentPerConsultation !== null ? formatDZD(fin.averagePaymentPerConsultation) : 'N/A'}\n` +
          `- Actes médicaux les plus rentables: ${topActsText}`
      );
    }

    if (canViewConsults || canViewQueue) {
      const waitTimeText =
        op.waitingTime.averageWaitMinutes !== null
          ? `${op.waitingTime.averageWaitMinutes} min (calculé sur ${op.waitingTime.sampleSize} passage(s) horodaté(s))`
          : 'Non mesurable (horodatages appel/début de consultation non renseignés)';
      const lines: string[] = [`\n4. OPÉRATIONS & ACCUEIL :`];
      if (canViewConsults) {
        lines.push(
          `- Consultations: aujourd'hui=${cons.counts.today}, cette semaine=${cons.counts.thisWeek}, ce mois=${cons.counts.currentMonth}, mois précédent=${cons.counts.previousMonth}, total=${cons.counts.total} (Finalisées: ${cons.statusDistribution.FINALIZED}, Brouillons: ${cons.statusDistribution.DRAFT})`
        );
      }
      if (canViewQueue) {
        lines.push(
          `- Salle d'attente actuelle: ${op.waitingRoom.waitingCount} en attente, ${op.waitingRoom.inConsultationCount} en consultation | Temps d'attente moyen: ${waitTimeText}`
        );
        lines.push(
          `- Goulots d'étranglement détectés: ${op.bottlenecks.length > 0 ? op.bottlenecks.join(' ; ') : 'Aucun goulot majeur détecté'}`
        );
      }
      sections.push(lines.join('\n'));
    }

    if (actor) {
      const restrictions: string[] = [];
      if (!canViewConsults) restrictions.push('consultations, dossiers médicaux, diagnostics et antécédents');
      if (!canViewFinance) restrictions.push('rapports et chiffres financiers globaux');
      if (!canViewPatients) restrictions.push('données patients');
      if (restrictions.length > 0) {
        sections.push(
          `\n[RESTRICTION RBAC STRICTE : L'utilisateur courant (rôle ${actor.role || 'SECRETARY'}) n'est PAS autorisé à accéder aux rubriques suivantes : ${restrictions.join(', ')}. Si sa question concerne ces domaines restreints, refusez poliment sans jamais inventer ni estimer de chiffres.]`
        );
      }
    }

    return sections.join('\n');
  }

  /**
   * Detects the user's preferred response language from the query text or UI setting.
   */
  public static detectQueryLanguage(query: string, fallbackUiLanguage: string = 'fr'): 'fr' | 'ar' | 'en' {
    const raw = String(query || '').trim();
    if (/[\u0600-\u06FF]/.test(raw)) {
      return 'ar';
    }
    const norm = normalizeQueryText(raw);
    const englishMarkers = /\b(how many|what is|which|compare|busiest|revenue|income|patients|appointments|waiting|cancelled|cancel|average|month|today)\b/i;
    const frenchOrDarijaMarkers = /\b(combien|quel|quels|quelles|compare|recette|chiffre|rendez|attente|aujourd|mois|chhal|ch7al|achhal|marda|mdakhel|nhar|chhar)\b/i;

    if (englishMarkers.test(norm) && !frenchOrDarijaMarkers.test(norm)) {
      return 'en';
    }
    return fallbackUiLanguage === 'ar' ? 'ar' : 'fr';
  }

  /**
   * Improved deterministic local fallback assistant supporting French, Arabic, Algerian Darija, and English.
   * Never returns an unrelated generic greeting for unsupported questions.
   */
  public static async getLocalFallbackAnswer(
    query: string,
    language: string = 'fr',
    referenceDate?: Date | string,
    actor?: PermissionActorLike | null
  ): Promise<string> {
    const norm = normalizeQueryText(query);
    const respLang = this.detectQueryLanguage(query, language);

    const canViewPatients = !actor || hasPermission(actor, 'patients.view');
    const canViewAppts = !actor || hasPermission(actor, 'appointments.view');
    const canViewFinance = !actor || hasPermission(actor, 'reports.view_financial');
    const canViewConsults = !actor || hasPermission(actor, 'consultations.view');
    const canViewQueue = !actor || hasPermission(actor, 'waiting_queue.view');
    const canViewRx = !actor || hasPermission(actor, 'prescriptions.view');
    const canViewDocs = !actor || hasPermission(actor, 'medical_documents.view');

    const accessDeniedMsg = (domainFr: string, domainAr: string, domainEn: string) => {
      if (respLang === 'ar') {
        return `عذراً، دورك الحالي لا يملك صلاحية الوصول إلى ${domainAr}.`;
      }
      if (respLang === 'en') {
        return `Access denied: your current role does not have permission to view ${domainEn}.`;
      }
      return `Accès restreint : votre rôle actuel ne dispose pas de la permission requise pour consulter ${domainFr}.`;
    };

    const [overview, appt, fin, pat, cons, op] = await Promise.all([
      this.getClinicOverview(referenceDate),
      this.getAppointmentAnalytics(referenceDate),
      this.getFinancialAnalytics(referenceDate),
      this.getPatientAnalytics(referenceDate),
      this.getConsultationAnalytics(referenceDate),
      this.getOperationalAnalytics(referenceDate),
    ]);

    // 1. Explicit polite greeting ONLY when the user purely sent a short greeting
    const isPureGreeting =
      /^(bonjour|salut|bonsoir|salam|slm|assalam|marhba|hello|hi|hey|السلام عليكم|مرحبا|صباح الخير|مساء الخير)$/i.test(
        norm
      );
    if (isPureGreeting) {
      const partsFr: string[] = [];
      const partsAr: string[] = [];
      const partsEn: string[] = [];
      if (canViewPatients) {
        partsFr.push(`${pat.activePatientCount} patient(s) actif(s)`);
        partsAr.push(`${pat.activePatientCount} مريضاً نشطاً`);
        partsEn.push(`${pat.activePatientCount} active patient(s)`);
      }
      if (canViewAppts) {
        partsFr.push(`${appt.today.total} rendez-vous aujourd'hui`);
        partsAr.push(`${appt.today.total} موعداً اليوم`);
        partsEn.push(`${appt.today.total} appointment(s) today`);
      }
      if (respLang === 'ar') {
        return `مرحباً بك في مساعد MediFlow DZ (الوضع المحلي).${partsAr.length ? ` العيادة تضم حالياً ${partsAr.join(' و ')} (${overview.dateAlgiers}).` : ''}`;
      }
      if (respLang === 'en') {
        return `Welcome to the MediFlow DZ Assistant (Local Mode).${partsEn.length ? ` Your clinic currently has ${partsEn.join(' and ')} (${overview.dateAlgiers}).` : ''}`;
      }
      return `Bonjour ! Assistant MediFlow DZ (Mode Local).${partsFr.length ? ` Votre cabinet compte actuellement ${partsFr.join(' et ')} (${overview.dateAlgiers}).` : ''} Vous pouvez m'interroger selon vos autorisations d'accès.`;
    }

    // 2. Busiest days / appointments by weekday or hour
    const asksBusiestDays =
      (norm.includes('jour') && (norm.includes('charge') || norm.includes('plus de') || norm.includes('occup') || norm.includes('frequent'))) ||
      (norm.includes('nhar') && (norm.includes('m3amer') || norm.includes('charge') || norm.includes('ktar'))) ||
      (norm.includes('day') && (norm.includes('busiest') || norm.includes('most') || norm.includes('appointments by'))) ||
      norm.includes('busiest day') ||
      norm.includes('appointments by day') ||
      norm.includes('الايام الاكثر') ||
      norm.includes('اكثر يوم') ||
      norm.includes('ايام الذروه') ||
      norm.includes('توزيع المواعيد حسب الايام');

    if (asksBusiestDays) {
      if (!canViewAppts) {
        return accessDeniedMsg('les statistiques de rendez-vous', 'إحصائيات المواعيد', 'appointment analytics');
      }
      if (appt.busiestWeekdays.length === 0) {
        if (respLang === 'ar') return 'لا توجد مواعيد نشطة مسجلة حالياً لتحديد الأيام الأكثر ازدحاماً.';
        if (respLang === 'en') return 'There are currently no active appointments recorded to determine the busiest days.';
        return "Aucun rendez-vous actif n'est actuellement enregistré dans la base pour déterminer les jours les plus chargés.";
      }
      const topDays = appt.busiestWeekdays
        .map((d) =>
          respLang === 'ar'
            ? `${d.labelAr} (${d.activeCount} موعد)`
            : respLang === 'en'
            ? `${d.labelEn} (${d.activeCount} appt(s))`
            : `${d.labelFr} (${d.activeCount} RDV actif(s))`
        )
        .join(', ');
      const topHour = appt.busiestHours[0] ? appt.busiestHours[0].hour : null;

      if (respLang === 'ar') {
        return `الأيام الأكثر ازدحاماً في العيادة (حسب المواعيد الفعلية غير الملغاة) هي: ${topDays}.${
          topHour ? ` الفترة الزمنية الأكثر ضغطاً هي حوالي الساعة ${topHour}.` : ''
        }`;
      }
      if (respLang === 'en') {
        return `The busiest days at your clinic (based on active non-cancelled appointments) are: ${topDays}.${
          topHour ? ` The busiest time slot is around ${topHour}.` : ''
        }`;
      }
      return `1. Conclusion : Le jour le plus chargé du cabinet est ${appt.busiestWeekdays[0].labelFr} (${appt.busiestWeekdays[0].activeCount} rendez-vous actifs).\n2. Chiffres par jour : ${topDays}.\n3. Interprétation : Calcul effectué sur ${appt.totalAppointments} rendez-vous enregistrés (hors annulations).${
        topHour ? ` Le créneau horaire le plus sollicité est ${topHour}.` : ''
      }`;
    }

    // 3. Monthly revenue comparison (current month vs previous month)
    const asksRevenueComparison =
      ((norm.includes('compar') || norm.includes('evolu') || norm.includes('differen') || norm.includes('precedent') || norm.includes('dernier') || norm.includes('مقارن') || norm.includes('الماضي') || norm.includes('السابق') || norm.includes('previous month') || norm.includes('last month')) &&
        (norm.includes('recette') || norm.includes('chiffre') || norm.includes('revenu') || norm.includes('paiement') || norm.includes('encaisse') || norm.includes('mdakhel') || norm.includes('مداخيل') || norm.includes('ايرادات') || norm.includes('revenue') || norm.includes('income')));

    if (asksRevenueComparison) {
      if (!canViewFinance) {
        return accessDeniedMsg('les rapports financiers globaux', 'التقارير المالية والإيرادات', 'financial reports');
      }
      const m = fin.monthly;
      const diffSign = m.absoluteDifference >= 0 ? '+' : '';
      const pctText =
        m.percentageChange !== null
          ? `${m.percentageChange >= 0 ? '+' : ''}${m.percentageChange}%`
          : respLang === 'ar'
          ? 'غير قابل للحساب (الشهر السابق 0 دج)'
          : respLang === 'en'
          ? 'N/A (previous month was 0 DA)'
          : 'N/A (recettes du mois précédent à 0 DA)';

      const missingHistoryNoteFr = !m.hasPreviousMonthData
        ? ` Note importante : aucune facture n'est enregistrée pour le mois précédent (${m.previousMonth}) ; les données historiques sont donc incomplètes.`
        : '';
      const missingHistoryNoteAr = !m.hasPreviousMonthData
        ? ` ملاحظة هامة: لا توجد أي فواتير مسجلة للشهر السابق (${m.previousMonth})، لذا فإن البيانات التاريخية غير مكتملة.`
        : '';
      const missingHistoryNoteEn = !m.hasPreviousMonthData
        ? ` Important note: no invoices are recorded for the previous month (${m.previousMonth}); historical data is incomplete.`
        : '';

      if (respLang === 'ar') {
        return `مقارنة الإيرادات المحصلة (${ALGERIA_TIMEZONE}) :\n- الشهر الحالي (${m.currentMonth}): ${formatDZD(m.currentMonthCollected)} محصلة (من أصل ${formatDZD(m.currentMonthInvoiced)} مفوترة).\n- الشهر السابق (${m.previousMonth}): ${formatDZD(m.previousMonthCollected)} محصلة.\n- الفارق: ${diffSign}${formatDZD(m.absoluteDifference)} (${pctText}).${missingHistoryNoteAr}`;
      }
      if (respLang === 'en') {
        return `Monthly Collected Revenue Comparison (${ALGERIA_TIMEZONE}):\n- Current month (${m.currentMonth}): ${formatDZD(m.currentMonthCollected)} collected (${formatDZD(m.currentMonthInvoiced)} invoiced).\n- Previous month (${m.previousMonth}): ${formatDZD(m.previousMonthCollected)} collected.\n- Difference: ${diffSign}${formatDZD(m.absoluteDifference)} (${pctText}).${missingHistoryNoteEn}`;
      }
      return `1. Conclusion : Les recettes encaissées ce mois-ci (${m.currentMonth}) s'élèvent à ${formatDZD(m.currentMonthCollected)} contre ${formatDZD(m.previousMonthCollected)} le mois précédent (${m.previousMonth}).\n2. Chiffres clés : Écart absolu de ${diffSign}${formatDZD(m.absoluteDifference)} (évolution : ${pctText}). Montant facturé ce mois-ci : ${formatDZD(m.currentMonthInvoiced)}.\n3. Interprétation : Seuls les montants effectivement encaissés sont comptabilisés dans les recettes.${missingHistoryNoteFr}`;
    }

    // 4. Financial / Revenue / Chiffre d'affaires / Debt / Profitable acts
    const asksFinancials =
      norm.includes('chiffre') ||
      norm.includes('recette') ||
      norm.includes('paiement') ||
      norm.includes('revenu') ||
      norm.includes('encaisse') ||
      norm.includes('caisse') ||
      norm.includes('factur') ||
      norm.includes('creance') ||
      norm.includes('dette') ||
      norm.includes('impaye') ||
      norm.includes('rentable') ||
      norm.includes('mdakhel') ||
      norm.includes('drahem') ||
      norm.includes('khlﺺ') ||
      norm.includes('khlas') ||
      norm.includes('ايرادات') ||
      norm.includes('مدفوعات') ||
      norm.includes('مداخيل') ||
      norm.includes('ديون') ||
      norm.includes('فواتير') ||
      norm.includes('revenue') ||
      norm.includes('income') ||
      norm.includes('payment') ||
      norm.includes('unpaid') ||
      norm.includes('debt');

    if (asksFinancials) {
      if (!canViewFinance) {
        return accessDeniedMsg('les statistiques financières', 'الإحصائيات المالية والإيرادات', 'financial analytics');
      }
      if (norm.includes('acte') || norm.includes('rentable') || norm.includes('profitable') || norm.includes('فحوصات') || norm.includes('اعمال')) {
        if (fin.mostProfitableActs.length === 0) {
          return respLang === 'ar'
            ? 'لا توجد أعمال طبية مفوترة حالياً لحساب الأكثر ربحية.'
            : respLang === 'en'
            ? 'No billed medical acts are currently recorded.'
            : "Aucun acte médical facturé n'est enregistré pour le moment.";
        }
        const actsList = fin.mostProfitableActs
          .map((a) => `${a.name} (${formatDZD(a.collectedRevenue)} encaissés, ${a.count}x)`)
          .join(', ');
        return respLang === 'ar'
          ? `الأعمال الطبية الأكثر إيراداً: ${actsList}.`
          : respLang === 'en'
          ? `Most profitable medical acts (collected revenue): ${actsList}.`
          : `Actes médicaux les plus rentables (recettes encaissées) : ${actsList}.`;
      }

      if (respLang === 'ar') {
        return `الملخص المالي (${overview.dateAlgiers} — ${ALGERIA_TIMEZONE}) :\n- إيرادات اليوم المحصلة: ${formatDZD(fin.daily.collectedRevenue)} (المفوترة: ${formatDZD(fin.daily.invoicedTotal)}).\n- إيرادات هذا الشهر (${fin.monthly.currentMonth}): ${formatDZD(fin.monthly.currentMonthCollected)} محصلة.\n- إجمالي الديون المتبقية (غير المدفوعة): ${formatDZD(fin.totals.totalOutstandingDebt)}.`;
      }
      if (respLang === 'en') {
        return `Financial Summary (${overview.dateAlgiers} — ${ALGERIA_TIMEZONE}):\n- Today's collected revenue: ${formatDZD(fin.daily.collectedRevenue)} (invoiced: ${formatDZD(fin.daily.invoicedTotal)}).\n- Current month (${fin.monthly.currentMonth}) collected: ${formatDZD(fin.monthly.currentMonthCollected)}.\n- Total outstanding balance (unpaid): ${formatDZD(fin.totals.totalOutstandingDebt)}.`;
      }
      return `Bilan financier (${overview.dateAlgiers} — fuseau ${ALGERIA_TIMEZONE}) :\n- Recettes encaissées aujourd'hui : ${formatDZD(fin.daily.collectedRevenue)} (sur ${formatDZD(fin.daily.invoicedTotal)} facturés).\n- Recettes encaissées ce mois (${fin.monthly.currentMonth}) : ${formatDZD(fin.monthly.currentMonthCollected)}.\n- Créances totales en attente (soldes impayés) : ${formatDZD(fin.totals.totalOutstandingDebt)}.${
        fin.averagePaymentPerConsultation !== null
          ? `\n- Paiement moyen encaissé par consultation : ${formatDZD(fin.averagePaymentPerConsultation)}.`
          : ''
      }`;
    }

    // 5. Cancellation / No-show / Appointments
    const asksAppointments =
      norm.includes('rendez') ||
      norm.includes('rdv') ||
      norm.includes('annul') ||
      norm.includes('no show') ||
      norm.includes('absent') ||
      norm.includes('موعد') ||
      norm.includes('مواعيد') ||
      norm.includes('الغاء') ||
      norm.includes('ملغ') ||
      norm.includes('appointment') ||
      norm.includes('cancel');

    if (asksAppointments) {
      if (!canViewAppts) {
        return accessDeniedMsg('les rendez-vous', 'المواعيد', 'appointments');
      }
      const cancelRateStr =
        appt.cancellationRatePercent !== null ? `${appt.cancellationRatePercent}%` : '0%';
      const noShowRateStr =
        appt.noShowRatePercent !== null ? `${appt.noShowRatePercent}%` : '0%';

      if (respLang === 'ar') {
        return `إحصائيات المواعيد (${overview.dateAlgiers}) :\n- مواعيد اليوم: ${appt.today.total} (${appt.today.confirmed} مؤكدة/حاضرة، ${appt.today.completed} مكتملة، ${appt.today.cancelled} ملغاة).\n- إجمالي المواعيد: ${appt.totalAppointments} | نسبة الإلغاء: ${cancelRateStr} (${appt.cancelledCount} ملغاة) | نسبة الغياب (No-show): ${noShowRateStr}.`;
      }
      if (respLang === 'en') {
        return `Appointment Statistics (${overview.dateAlgiers}):\n- Today's appointments: ${appt.today.total} (${appt.today.confirmed} confirmed/arrived, ${appt.today.completed} completed, ${appt.today.cancelled} cancelled).\n- Total appointments: ${appt.totalAppointments} | Cancellation rate: ${cancelRateStr} (${appt.cancelledCount} cancelled) | No-show rate: ${noShowRateStr}.`;
      }
      return `Statistiques des rendez-vous (${overview.dateAlgiers}) :\n- Aujourd'hui : ${appt.today.total} rendez-vous programmé(s) (${appt.today.confirmed} confirmé(s)/arrivé(s), ${appt.today.completed} terminé(s), ${appt.today.cancelled} annulé(s)).\n- Sur l'ensemble des ${appt.totalAppointments} rendez-vous : taux d'annulation de ${cancelRateStr} (${appt.cancelledCount} annulé(s)) et taux d'absence (no-show) de ${noShowRateStr} (${appt.noShowCount}).`;
    }

    // 6. Waiting Room & Waiting Time
    const asksWaiting =
      norm.includes('attendent') ||
      norm.includes('attente') ||
      norm.includes('salle d') ||
      norm.includes('ticket') ||
      norm.includes('انتظار') ||
      norm.includes('قاعه الانتظار') ||
      norm.includes('waiting') ||
      norm.includes('queue');

    if (asksWaiting) {
      if (!canViewQueue) {
        return accessDeniedMsg("la salle d'attente", 'قاعة الانتظار', 'the waiting room');
      }
      const waitTimeMsgFr =
        op.waitingTime.averageWaitMinutes !== null
          ? ` Temps d'attente moyen mesuré : ${op.waitingTime.averageWaitMinutes} min.`
          : '';
      const waitTimeMsgAr =
        op.waitingTime.averageWaitMinutes !== null
          ? ` متوسط وقت الانتظار المقاس: ${op.waitingTime.averageWaitMinutes} دقيقة.`
          : '';
      const waitTimeMsgEn =
        op.waitingTime.averageWaitMinutes !== null
          ? ` Measured average wait time: ${op.waitingTime.averageWaitMinutes} min.`
          : '';

      if (respLang === 'ar') {
        return `يوجد حالياً ${op.waitingRoom.waitingCount} مريضاً في قاعة الانتظار (${op.waitingRoom.inConsultationCount} قيد الفحص).${waitTimeMsgAr}`;
      }
      if (respLang === 'en') {
        return `There are currently ${op.waitingRoom.waitingCount} patient(s) waiting in the waiting room (${op.waitingRoom.inConsultationCount} in consultation).${waitTimeMsgEn}`;
      }
      return `Il y a actuellement ${op.waitingRoom.waitingCount} patient(s) en attente dans la salle d'attente (${op.waitingRoom.inConsultationCount} en cours de consultation).${waitTimeMsgFr}`;
    }

    // 7. Patients count / demographics / follow-up
    const asksPatients =
      norm.includes('patient') ||
      norm.includes('malade') ||
      norm.includes('marda') ||
      norm.includes('marid') ||
      norm.includes('مريض') ||
      norm.includes('مرضى') ||
      norm.includes('المرضى');

    if (asksPatients) {
      if (!canViewPatients) {
        return accessDeniedMsg('les statistiques patients', 'إحصائيات المرضى', 'patient statistics');
      }
      if (respLang === 'ar') {
        return `يوجد حالياً ${pat.activePatientCount} مريضاً نشطاً في العيادة (منهم ${pat.newPatients.currentMonth} مسجلين هذا الشهر و ${pat.returningPatientsCount} مرضى مترددين). التوزيع حسب الجنس: ${pat.genderDistribution.M} ذكور، ${pat.genderDistribution.F} إناث.`;
      }
      if (respLang === 'en') {
        return `There are currently ${pat.activePatientCount} active patient(s) registered (${pat.newPatients.currentMonth} new this month, ${pat.returningPatientsCount} returning). Gender breakdown: ${pat.genderDistribution.M} male, ${pat.genderDistribution.F} female.`;
      }
      return `Il y a actuellement ${pat.activePatientCount} patient(s) actif(s) enregistré(s) (${pat.newPatients.currentMonth} nouveau(x) ce mois-ci, ${pat.returningPatientsCount} patient(s) récurrent(s)). Répartition : ${pat.genderDistribution.M} homme(s), ${pat.genderDistribution.F} femme(s).`;
    }

    // 8. Consultations
    const asksConsultations =
      norm.includes('consultation') ||
      norm.includes('visite') ||
      norm.includes('استشاره') ||
      norm.includes('استشارات') ||
      norm.includes('فحص');

    if (asksConsultations) {
      if (!canViewConsults) {
        return accessDeniedMsg('les consultations médicales', 'الاستشارات الطبية', 'medical consultations');
      }
      if (respLang === 'ar') {
        return `تم تسجيل ${cons.counts.today} استشارة اليوم (${overview.dateAlgiers})، و ${cons.counts.currentMonth} استشارة خلال هذا الشهر (${cons.counts.previousMonth} في الشهر السابق). إجمالي الاستشارات: ${cons.counts.total}.`;
      }
      if (respLang === 'en') {
        return `There are ${cons.counts.today} consultation(s) recorded today (${overview.dateAlgiers}), and ${cons.counts.currentMonth} this month (${cons.counts.previousMonth} last month). Total consultations: ${cons.counts.total}.`;
      }
      return `Il y a eu ${cons.counts.today} consultation(s) enregistrée(s) aujourd'hui (${overview.dateAlgiers}) et ${cons.counts.currentMonth} ce mois-ci (${cons.counts.previousMonth} le mois précédent). Total : ${cons.counts.total} consultation(s) (${cons.statusDistribution.FINALIZED} clôturée(s), ${cons.statusDistribution.DRAFT} brouillon(s)).`;
    }

    // 9. Application guidance (Prescriptions & Medical Documents)
    if (norm.includes('ordonnance') || norm.includes('prescription') || norm.includes('وصفه')) {
      if (!canViewRx) {
        return accessDeniedMsg('le module Ordonnances', 'قسم الوصفات الطبية', 'the Prescriptions module');
      }
      if (respLang === 'ar') {
        return 'لإنشاء وصفة طبية جديدة، انتقل إلى قسم "الوصفات الطبية" (أو من داخل استشارة المريض)، انقر على "وصفة جديدة"، أضف الأدوية والجرعات، ثم اطبعها بقياس A5.';
      }
      if (respLang === 'en') {
        return 'To create a new prescription, open the "Prescriptions" module (or start from an active consultation), click "New Prescription", add the medications and posology, and print in A5 format.';
      }
      return 'Pour créer une nouvelle ordonnance, rendez-vous dans le module "Ordonnances" (ou depuis une consultation active), cliquez sur "Nouvelle ordonnance", ajoutez les médicaments avec leur posologie, puis imprimez au format A5.';
    }

    if (norm.includes('certificat') || norm.includes('document') || norm.includes('arret de travail') || norm.includes('شهاده') || norm.includes('وثيقه')) {
      if (!canViewDocs) {
        return accessDeniedMsg('les documents médicaux', 'الوثائق الطبية', 'medical documents');
      }
      if (respLang === 'ar') {
        return 'لإصدار شهادة طبية أو إجازة مرضية، افتح ملف المريض أو قسم "الوثائق الطبية"، اختر نوع الشهادة (شهادة وصفية، توقف عن العمل، إلخ)، واطبعها.';
      }
      if (respLang === 'en') {
        return 'To issue a medical certificate or sick leave, open the patient file or the "Medical Documents" module, select the required certificate template, and print it.';
      }
      return 'Pour émettre un certificat médical ou un arrêt de travail, ouvrez le dossier du patient ou le module "Documents", sélectionnez le type de certificat requis, puis procédez à l\'impression.';
    }

    // 10. Honest fallback when the question cannot be answered by local deterministic statistics/guidance
    if (respLang === 'ar') {
      return 'خدمة الذكاء الاصطناعي السحابية غير متاحة حالياً (الوضع المحلي نشط). يمكنك طرح الأسئلة المتعلقة بالبيانات المتاحة لصلاحياتك فقط.';
    }
    if (respLang === 'en') {
      return 'The remote AI assistant is currently unavailable (offline local mode active). In local mode, I can answer statistics and usage questions within your role permissions.';
    }
    return "Le service d'intelligence artificielle distant est actuellement indisponible (mode local actif). En mode local, je peux répondre à vos statistiques et questions d'utilisation dans le périmètre de vos autorisations.";
  }
}
