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
import { useTranslation } from '../../i18n/LanguageContext';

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
  const { t, language, dir } = useTranslation();
  const [letterType, setLetterType] = useState<'ORIGINAL' | 'COPY'>('ORIGINAL');
  const [salutation, setSalutation] = useState(language === 'ar' ? 'زميلي العزيز،' : 'Cher Confrère,');
  const [recipientName, setRecipientName] = useState('');
  const [recipientSpecialty, setRecipientSpecialty] = useState(
    language === 'ar' ? 'أمراض القلب والشرايين' : 'Cardiologue'
  );
  const [reason, setReason] = useState('');
  const [clinicalSummary, setClinicalSummary] = useState('');
  const [treatmentGiven, setTreatmentGiven] = useState('');
  const [requestedOpinion, setRequestedOpinion] = useState('');

  const specialtiesList = [
    { fr: 'Cardiologue', ar: 'أمراض القلب والشرايين' },
    { fr: 'Gastro-entérologue', ar: 'أمراض الجهاز الهضمي' },
    { fr: 'Pneumologue', ar: 'أمراض الرئة والجهاز التنفسي' },
    { fr: 'Endocrinologue-Diabétologue', ar: 'الغدد الصماء والسكري' },
    { fr: 'Néphrologue', ar: 'أمراض الكلى' },
    { fr: 'Neurologue', ar: 'أمراض الأعصاب' },
    { fr: 'Rhumatologue', ar: 'أمراض المفاصل والروماتيزم' },
    { fr: 'Ophtalmologue', ar: 'طب وجراحة العيون' },
    { fr: 'ORL (Oto-rhino-laryngologiste)', ar: 'الأنف والأذن والحنجرة' },
    { fr: 'Chirurgien général', ar: 'جراحة عامة' },
    { fr: 'Chirurgien orthopédiste', ar: 'جراحة العظام والمفاصل' },
    { fr: 'Gynécologue-Obstétricien', ar: 'أمراض النساء والتوليد' },
    { fr: 'Pédiatre', ar: 'طب الأطفال' },
    { fr: 'Dermatologue', ar: 'أمراض الجلد' },
    { fr: 'Urologue', ar: 'المسالك البولية' },
    { fr: 'Médecin radiologue', ar: 'الأشعة والتصوير الطبي' },
    { fr: 'Autre spécialiste', ar: 'أخصائي آخر' },
  ];

  const salutationsList = language === 'ar'
    ? [
        'زميلي العزيز،',
        'زميلتي العزيزة،',
        'السيد الأستاذ،',
        'السيدة الأستاذة،',
        'أخي وزميلي العزيز،',
      ]
    : [
        'Cher Confrère,',
        'Chère Confrère,',
        'Monsieur le Professeur,',
        'Madame le Professeur,',
        'Cher(e) Ami(e) et Confrère,',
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
      summaryParts.push(`${t('referral.allergies')} : ${patient.allergies.join(', ')}`);
    }

    if (patient.chronicDiseases && patient.chronicDiseases.length > 0) {
      summaryParts.push(`${t('referral.chronicDiseases')} : ${patient.chronicDiseases.join(', ')}`);
    }

    if (patient.currentTreatments) {
      setTreatmentGiven(patient.currentTreatments);
    }

    if (latest) {
      if (latest.reason) setReason(latest.reason);
      let consultDetails = `${t('referral.lastConsultationOn')} ${formatDate(latest.date.slice(0, 10), language)} :`;
      if (latest.vitals) {
        const v = latest.vitals;
        const vitList = [
          v.systolicBp && v.diastolicBp
            ? `${language === 'ar' ? 'ضغط الدم' : 'TA'} ${v.systolicBp}/${v.diastolicBp} ${language === 'ar' ? 'ملم زئبق' : 'mmHg'}`
            : null,
          v.weight ? `${language === 'ar' ? 'الوزن' : 'Poids'} ${v.weight} ${language === 'ar' ? 'كغ' : 'kg'}` : null,
          v.heartRate ? `${language === 'ar' ? 'النبض' : 'Pouls'} ${v.heartRate} ${language === 'ar' ? 'ن/د' : 'bpm'}` : null,
          v.bloodSugar ? `${language === 'ar' ? 'سكر الدم' : 'Glycémie'} ${v.bloodSugar} ${language === 'ar' ? 'غ/ل' : 'g/L'}` : null,
        ].filter(Boolean);
        if (vitList.length > 0) consultDetails += ` [${vitList.join(', ')}]`;
      }
      if (latest.clinicalExamination) consultDetails += `\n${language === 'ar' ? 'الفحص' : 'Examen'} : ${latest.clinicalExamination}`;
      if (latest.diagnosis) consultDetails += `\n${language === 'ar' ? 'التشخيص المقترح' : 'Diagnostic retenu'} : ${latest.diagnosis}`;
      summaryParts.push(consultDetails);
    }

    setClinicalSummary(summaryParts.join('\n\n'));
    setRequestedOpinion(
      language === 'ar'
        ? 'الرأي المتخصص والتوجيه التشخيصي والعلاجي المناسب.'
        : 'Avis spécialisé et conduite à tenir diagnostique et thérapeutique.'
    );
  };

  const handleApplyToDocument = () => {
    const pAge = calculateAge(patient.birthDate);
    const pFullName = `${patient.lastName.toUpperCase()} ${patient.firstName}`;

    let text = '';
    if (language === 'ar') {
      text = `${salutation}${recipientName ? ` د. ${recipientName}` : ''}${recipientSpecialty ? ` (${recipientSpecialty})` : ''}

${letterType === 'COPY' ? '[نسخة للإعلام الطبي وحفظ الملف]\n\n' : ''}أوجه إليكم اليوم المريض(ة) الكريم(ة) لإجراء فحص طبي متخصص:
• الاسم واللقب: ${pFullName}
• السن: ${pAge} سنة (تاريخ الميلاد: ${formatDate(patient.birthDate, 'ar')})
• رقم الهاتف: ${patient.phone || 'غير مسجل'}

سبب التوجيه الطبي:
${reason || 'استشارة متخصصة والتكفل العلاجي المناسب.'}

الملخص السريري، السوابق والفحوصات:
${clinicalSummary || 'فحص سريري منجز بالعيادة اليوم.'}

العلاج الحالي / المستمر:
${treatmentGiven || 'لا يوجد علاج خاص مسجل.'}

الهدف من الاستشارة الطبية:
${requestedOpinion || 'شكراً جزيلاً لتقييمكم المتخصص وتوجيهاتكم الطبية القيمة.'}

شاكرين لكم حسن تعاونكم الطبي والزميلي.

تقبلوا فائق الاحترام والتقدير الزميلي،
د. ${doctorName}`;
    } else {
      text = `${salutation}${recipientName ? ` Dr. ${recipientName}` : ''}${recipientSpecialty ? ` (${recipientSpecialty})` : ''}

${letterType === 'COPY' ? '[DOUBLE POUR INFORMATION MÉDICALE]\n\n' : ''}Je vous adresse en consultation ce jour le (la) patient(e) :
• Nom et Prénom : ${pFullName}
• Âge : ${pAge} ans (né(e) le ${formatDate(patient.birthDate, 'fr')})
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
    }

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
    <div dir={dir} className="space-y-4 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/30 dark:bg-indigo-950/20 p-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-indigo-100 dark:border-indigo-900/60 pb-3">
        <div>
          <span className="font-extrabold text-xs text-indigo-950 dark:text-indigo-100 block">
            {t('referral.title')}
          </span>
          <span className="text-[11px] text-slate-500">
            {t('referral.subtitle')}
          </span>
        </div>

        <button
          type="button"
          onClick={handlePrefillFromRecord}
          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer self-start sm:self-auto"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{t('referral.prefillBtn')}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            {language === 'ar' ? 'نوع الوثيقة' : 'Type de lettre'}
          </label>
          <select
            value={letterType}
            onChange={(e) => setLetterType(e.target.value as any)}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold"
          >
            <option value="ORIGINAL">{t('referral.typeOriginal')}</option>
            <option value="COPY">{t('referral.typeCopy')}</option>
          </select>
        </div>

        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            {t('referral.salutation')}
          </label>
          <select
            value={salutation}
            onChange={(e) => setSalutation(e.target.value)}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
          >
            {salutationsList.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            {t('referral.recipientSpecialty')} *
          </label>
          <select
            value={recipientSpecialty}
            onChange={(e) => setRecipientSpecialty(e.target.value)}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold"
          >
            {specialtiesList.map((s) => {
              const label = language === 'ar' ? s.ar : s.fr;
              return (
                <option key={s.fr} value={label}>
                  {label}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            {t('referral.recipientName')}
          </label>
          <input
            type="text"
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            placeholder={language === 'ar' ? 'مثال: د. كاسي، د. تواتي...' : 'ex: Kaci, Touati, Dr. ...'}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            {t('referral.reason')} *
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              language === 'ar'
                ? 'مثال: اشتباه في قصور الشرايين التاجية، فحص عقدة الغدة الدرقية...'
                : "ex: Suspicion d'insuffisance coronarienne, bilan de nodule thyroïdien..."
            }
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold"
          />
        </div>
      </div>

      <div>
        <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
          {t('referral.clinicalSummary')}
        </label>
        <textarea
          rows={3}
          value={clinicalSummary}
          onChange={(e) => setClinicalSummary(e.target.value)}
          placeholder={
            language === 'ar'
              ? 'ملخص الأعراض السريرية، نتائج الفحوصات المنجزة سابقاً...'
              : "Résumé des symptômes, résultats d'examens déjà réalisés..."
          }
          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            {t('referral.treatmentGiven')}
          </label>
          <input
            type="text"
            value={treatmentGiven}
            onChange={(e) => setTreatmentGiven(e.target.value)}
            placeholder={language === 'ar' ? 'الأدوية والعلاجات الحالية...' : 'Médicaments actuels...'}
            className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
            {t('referral.requestedOpinion')}
          </label>
          <input
            type="text"
            value={requestedOpinion}
            onChange={(e) => setRequestedOpinion(e.target.value)}
            placeholder={
              language === 'ar'
                ? 'مثال: تخطيط صدى الدوبلر، استشارة جراحية...'
                : 'ex: Échographie Doppler, avis chirurgical...'
            }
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
          <span>{t('referral.generateBtn')}</span>
        </button>
      </div>
    </div>
  );
};
