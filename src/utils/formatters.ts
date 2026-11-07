/**
 * MediFlow DZ — Medical Formatting & Clinical Helper Utilities
 */

/**
 * Format currency in Algerian Dinars (DA) with clean thousand separators
 */
export function formatDZD(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || isNaN(amount)) {
    return '0 DA';
  }
  const formatted = new Intl.NumberFormat('fr-DZ', {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(amount);

  return `${formatted} DA`;
}

/**
 * Format ISO or YYYY-MM-DD date string to DD/MM/YYYY
 */
export function formatDate(dateString: string | null | undefined, language?: string): string {
  if (!dateString) return '-';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return dateString;
  }
}

/**
 * Format ISO date string to DD/MM/YYYY HH:mm
 */
export function formatDateTime(dateString: string | null | undefined): string {
  if (!dateString) return '-';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month}/${year} ${hours}:${minutes}`;
  } catch {
    return dateString;
  }
}

/**
 * Calculate patient age in years from birthDate (YYYY-MM-DD)
 */
export function calculateAge(birthDateString: string | null | undefined): number | string {
  if (!birthDateString) return '-';
  try {
    const birth = new Date(birthDateString);
    if (isNaN(birth.getTime())) return '-';
    const today = new Date();
    let age = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
      age--;
    }
    return age >= 0 ? age : '-';
  } catch {
    return '-';
  }
}

/**
 * Calculate Body Mass Index (BMI = kg / m^2)
 * Only computed when valid weight and height measurements exist.
 */
export function calculateBMI(weightKg?: number, heightCm?: number): number | undefined {
  if (!weightKg || !heightCm || weightKg <= 0 || heightCm <= 0) {
    return undefined;
  }
  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  return Number.isFinite(bmi) ? Math.round(bmi * 10) / 10 : undefined;
}

export function getBMICategory(bmi: number): { label: string; color: string } {
  if (bmi < 18.5) return { label: 'Insuffisance pondérale', color: 'text-amber-600 bg-amber-50 border-amber-200' };
  if (bmi < 25) return { label: 'Corpulence normale', color: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
  if (bmi < 30) return { label: 'Surpoids', color: 'text-amber-700 bg-amber-50 border-amber-200' };
  return { label: 'Obésité', color: 'text-rose-700 bg-rose-50 border-rose-200' };
}

/**
 * Appointment Status Helpers
 */
export function getAppointmentStatusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case 'SCHEDULED':
      return { label: 'Planifié', className: 'bg-blue-50 text-blue-700 border border-blue-200' };
    case 'CONFIRMED':
      return { label: 'Confirmé', className: 'bg-indigo-50 text-indigo-700 border border-indigo-200' };
    case 'ARRIVED':
      return { label: 'Arrivé (Attente)', className: 'bg-amber-50 text-amber-700 border border-amber-200' };
    case 'IN_CONSULTATION':
      return { label: 'En consultation', className: 'bg-cyan-50 text-cyan-800 border border-cyan-200' };
    case 'COMPLETED':
      return { label: 'Terminé', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' };
    case 'CANCELLED':
      return { label: 'Annulé', className: 'bg-slate-100 text-slate-600 border border-slate-200' };
    case 'NO_SHOW':
      return { label: 'Absent', className: 'bg-rose-50 text-rose-700 border border-rose-200' };
    default:
      return { label: status, className: 'bg-slate-100 text-slate-700 border border-slate-200' };
  }
}

/**
 * Waiting Queue Status Helpers
 */
export function getWaitingStatusBadge(status: string): { label: string; className: string; bg: string; color: string } {
  switch (status) {
    case 'WAITING':
      return { label: 'En attente', className: 'bg-amber-50 text-amber-700 border border-amber-200', bg: 'bg-amber-100 dark:bg-amber-950', color: 'text-amber-700 dark:text-amber-300' };
    case 'CALLED':
      return { label: 'Appelé', className: 'bg-blue-50 text-blue-700 border border-blue-200 animate-pulse', bg: 'bg-blue-100 dark:bg-blue-950', color: 'text-blue-700 dark:text-blue-300' };
    case 'IN_CONSULTATION':
      return { label: 'En consultation', className: 'bg-cyan-50 text-cyan-800 border border-cyan-200', bg: 'bg-cyan-100 dark:bg-cyan-950', color: 'text-cyan-700 dark:text-cyan-300' };
    case 'COMPLETED':
      return { label: 'Terminé', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200', bg: 'bg-emerald-100 dark:bg-emerald-950', color: 'text-emerald-700 dark:text-emerald-300' };
    case 'CANCELLED':
      return { label: 'Annulé', className: 'bg-slate-100 text-slate-500 border border-slate-200', bg: 'bg-slate-200 dark:bg-slate-800', color: 'text-slate-600 dark:text-slate-400' };
    default:
      return { label: status, className: 'bg-slate-100 text-slate-600 border border-slate-200', bg: 'bg-slate-100 dark:bg-slate-800', color: 'text-slate-700 dark:text-slate-300' };
  }
}

/**
 * Document Type Labels
 */
export function getDocumentTypeLabel(type: string): string {
  switch (type) {
    case 'CERTIFICAT_MEDICAL':
      return 'Certificat médical descriptif';
    case 'CERTIFICAT_APTITUDE':
      return 'Certificat d\'aptitude physique';
    case 'ARRET_TRAVAIL':
      return 'Arrêt de travail (Repos médical)';
    case 'CERTIFICAT_PRESENCE':
      return 'Certificat de présence';
    case 'LETTRE_ORIENTATION':
      return 'Lettre d\'orientation confrère';
    case 'DEMANDE_ANALYSES':
      return 'Demande d\'analyses biologiques';
    case 'DEMANDE_IMAGERIE':
      return 'Demande d\'imagerie médicale';
    case 'COMPTE_RENDU':
      return 'Compte rendu médical';
    default:
      return 'Document personnalisé';
  }
}

/**
 * Calculate elapsed waiting duration in human format
 */
export function formatWaitingDuration(arrivalTimeIso: string): string {
  try {
    const diffMs = Date.now() - new Date(arrivalTimeIso).getTime();
    if (diffMs < 0) return '0 min';
    const minutes = Math.floor(diffMs / (1000 * 60));
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const remMin = minutes % 60;
    return `${hours}h ${remMin}m`;
  } catch {
    return '-';
  }
}
