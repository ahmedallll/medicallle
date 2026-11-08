import React, { useState } from 'react';
import {
  FileText,
  Sparkles,
  User,
  Stethoscope,
  Send,
  RotateCcw,
  CheckCircle,
} from 'lucide-react';
import { Patient, Consultation } from '../../types';
import { StorageRepository } from '../../services/storage';
import { calculateAge, formatDate } from '../../utils/formatters';

interface ReferralLetterFormProps {
  patient: Patient;
  onGenerateContent: (content: string, referralData: any) => void;
  doctorName?: string;
}

export const ReferralLetterForm: React.FC<ReferralLetterFormProps> = ({
  patient,
  onGenerateContent,
  doctorName = 'Dr. Praticien',
}) => {
  const [letterType, setLetterType] = useState<'ORIGINAL' | 'COPY'>('ORIGINAL');
  const [salutation, setSalutation] = useState('Cher Confrère,');
  const [recipientName, setRecipientName] = useState('');
  const [recipientSpecialty, setRecipientSpecialty] = useState('Cardiologue');
  const [reason, setReason] = useState('');
  const [clinicalSummary, setClinicalSummary] = useState('');
  const [treatmentGiven, setTreatmentGiven] = useState('');
  const [requestedOpinion, setRequestedOpinion] = useState('');

  const specialties = [
    'Cardiologue',
    'Gastro-entérologue',
    'Pneumologue',
    'Endocrinologue-Diabétologue',
    'Néphrologue',
    'Neurologue',
    'Rhumatologue',
    'Ophtalmologue',
    'ORL (Oto-rhino-laryngologiste)',
    'Chirurgien général',
    'Chirurgien orthopédiste',
    'Gynécologue-Obstétricien',
    'Pédiatre',
    'Dermatologue',
    'Urologue',
    'Médecin radiologue',
    'Autre spécialiste',
  ];

  const handlePrefillFromRecord = () => {
    const db = StorageRepository.getDatabase();
    const consultations = db.consultations
      .filter((c) => c.patientId === patient.id)
      .sort((a, b) => b.date.localeCompare(a.date));

    const latest = consultations[0];

    // Build real medical summary from existing records without fabricating anything
    let summaryParts: string[] = [];

    if (patient.allergies && patient.allergies.length > 0) {
      summaryParts.push(`Allergies : ${patient.allergies.join(', ')}`);
    }

    if (patient.chronicDiseases && patient.chronicDiseases.length > 0) {
      summaryParts.push(`Pathologies chroniques : ${patient.chronicDiseases.join(', ')}`);
    }

    if (patient.currentTreatments) {
      setTreatmentGiven(patient.currentTreatments);
    }

    if (latest) {
      if (latest.reason) setReason(latest.reason);
      let consultDetails = `Dernière consultation le ${formatDate(latest.date.slice(0, 10))} :`;
      if (latest.vitals) {
        const v = latest.vitals;
        const vitList = [
          v.systolicBp && v.diastolicBp ? `TA ${v.systolicBp}/${v.diastolicBp} mmHg` : null,
          v.weight ? `Poids ${v.weight} kg` : null,
          v.heartRate ? `Pouls ${v.heartRate} bpm` : null,
          v.bloodSugar ? `Glycémie ${v.bloodSugar} g/L` : null,
        ].filter(Boolean);
        if (vitList.length > 0) consultDetails += ` [${vitList.join(', ')}]`;
      }
      if (latest.clinicalExamination) consultDetails += `\nExamen : ${latest.clinicalExamination}`;
      if (latest.diagnosis) consultDetails += `\nDiagnostic retenu : ${latest.diagnosis}`;
      summaryParts.push(consultDetails);
    }

    setClinicalSummary(summaryParts.join('\n\n'));
    setRequestedOpinion('Avis spécialisé et conduite à tenir diagnostique et thérapeutique.');
  };

  const handleApplyToDocument = () => {
    const pAge = calculateAge(patient.birthDate);
    const pFullName = `${patient.lastName.toUpperCase()} ${patient.firstName}`;

    const text = `${salutation}${recipientName ? ` Dr. ${recipientName}` : ''}${recipientSpecialty ? ` (${recipientSpecialty})` : ''}

${letterType === 'COPY' ? '[DOUBLE POUR INFORMATION MÉDICALE]\n\n' : ''}Je vous adresse en consultation ce jour le (la) patient(e) :
• Nom et Prénom : ${pFullName}
• Âge : ${pAge} ans (né(e) le ${formatDate(patient.birthDate)})
• Téléphone : ${patient.phone || 'Non renseigné'}

MOTIF DE L'ORIENTATION :
${reason || 'Avis spécialisé et prise en charge adaptée.'}

ÉLÉMENTS CLINIQUES & ANTÉCÉDENTS NOTABLES :
${clinicalSummary || 'Examen clinique réalisé au cabinet ce jour.'}

TRAITEMENT HABITUEL / EN COURS :
${treatmentGiven || 'Aucun traitement particulier renseigné.'}

OBJECTIF DE LA DEMANDE :
${requestedOpinion || 'Merci pour votre évaluation spécialisée et vos précieuses recommandations thérapeutiques.'}

En vous remerciant vivement pour votre collaboration confraternelle.

Bien cordialement,
Dr. ${doctorName}`;

    onGenerateContent(text, {
      letterType,
      recipientName,
      recipientSpecialty,
      salutation,
      reason,
      clinicalSummary,
      treatmentGiven,
      requestedOpinion,
    });
  };

  return (
    <div className="space-y-4 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/30 dark:bg-indigo-950/20 p-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-indigo-100 dark:border-indigo-900/60 pb-3">
        <div>
          <span className="font-extrabold text-xs text-indigo-950 dark:text-indigo-100 block">
            Assistant de rédaction structurée — Lettre d'orientation
          </span>
          <span className="text-[11px] text-slate-500">
            Remplissage guidé et pré-remplissage automatique basé sur le dossier médical du patient
          </span>
        </div>

        <button
          type="button"
          onClick={handlePrefillFromRecord}
          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer self-start sm:self-auto"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Pré-remplir depuis le dossier</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            Type de lettre
          </label>
          <select
            value={letterType}
            onChange={(e) => setLetterType(e.target.value as any)}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold"
          >
            <option value="ORIGINAL">Lettre originale</option>
            <option value="COPY">Double / Copie confrère</option>
          </select>
        </div>

        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            Formule d'appel
          </label>
          <select
            value={salutation}
            onChange={(e) => setSalutation(e.target.value)}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
          >
            <option value="Cher Confrère,">Cher Confrère,</option>
            <option value="Chère Confrère,">Chère Confrère,</option>
            <option value="Monsieur le Professeur,">Monsieur le Professeur,</option>
            <option value="Madame le Professeur,">Madame le Professeur,</option>
            <option value="Cher(e) Ami(e) et Confrère,">Cher(e) Ami(e) et Confrère,</option>
          </select>
        </div>

        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            Spécialité du destinataire *
          </label>
          <select
            value={recipientSpecialty}
            onChange={(e) => setRecipientSpecialty(e.target.value)}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold"
          >
            {specialties.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            Nom du confrère destinataire (Optionnel)
          </label>
          <input
            type="text"
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            placeholder="ex: Kaci, Touati, Dr. ..."
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            Motif précis de l'orientation *
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ex: Suspicion d'insuffisance coronarienne, bilan de nodule thyroïdien..."
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold"
          />
        </div>
      </div>

      <div>
        <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
          Synthèse clinique, antécédents et examen
        </label>
        <textarea
          rows={3}
          value={clinicalSummary}
          onChange={(e) => setClinicalSummary(e.target.value)}
          placeholder="Résumé des symptômes, résultats d'examens déjà réalisés..."
          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            Traitement en cours
          </label>
          <input
            type="text"
            value={treatmentGiven}
            onChange={(e) => setTreatmentGiven(e.target.value)}
            placeholder="Médicaments actuels..."
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            Avis ou geste spécialisé demandé
          </label>
          <input
            type="text"
            value={requestedOpinion}
            onChange={(e) => setRequestedOpinion(e.target.value)}
            placeholder="ex: Échographie Doppler, avis chirurgical..."
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
          />
        </div>
      </div>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={handleApplyToDocument}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Générer et insérer dans la lettre</span>
        </button>
      </div>
    </div>
  );
};
