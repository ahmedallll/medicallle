import React, { useState, useEffect } from 'react';
import { X, Save, User, HeartPulse, AlertTriangle, Activity, ChevronRight, ChevronDown } from 'lucide-react';
import { Patient, BloodGroup, Gender } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface PatientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (patientData: Omit<Patient, 'id' | 'reference' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  patientToEdit?: Patient | null;
  patientModalNotice?: string;
}

export const PatientModal: React.FC<PatientModalProps> = ({
  isOpen,
  onClose,
  onSave,
  patientToEdit,
  patientModalNotice,
}) => {
  const { t, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('patients.create');
  const canUpdateBasic = hasPermission('patients.update_basic');
  const canUpdateMedical = hasPermission('patients.update_medical');
  const canSubmit = patientToEdit ? (canUpdateBasic || canUpdateMedical) : canCreate;

  const [activeTab, setActiveTab] = useState<'INFO' | 'MEDICAL'>('INFO');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState<Gender>('M');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [showOptionalInfo, setShowOptionalInfo] = useState(false);

  // Medical info
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('UNKNOWN');
  const [allergiesText, setAllergiesText] = useState('');
  const [chronicDiseasesText, setChronicDiseasesText] = useState('');
  const [medicalHistory, setMedicalHistory] = useState('');
  const [surgicalHistory, setSurgicalHistory] = useState('');
  const [currentTreatments, setCurrentTreatments] = useState('');
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canUpdateMedical && activeTab === 'MEDICAL') {
      setActiveTab('INFO');
    }
  }, [canUpdateMedical, activeTab]);

  useEffect(() => {
    if (patientToEdit) {
      setFirstName(patientToEdit.firstName);
      setLastName(patientToEdit.lastName);
      setBirthDate(patientToEdit.birthDate);
      setGender(patientToEdit.gender);
      setPhone(patientToEdit.phone || '');
      setEmail(patientToEdit.email || '');
      setAddress(patientToEdit.address || '');
      setEmergencyContact(patientToEdit.emergencyContact || '');
      setEmergencyPhone(patientToEdit.emergencyPhone || '');
      setBloodGroup(patientToEdit.bloodGroup || 'UNKNOWN');
      setAllergiesText((patientToEdit.allergies || []).join(', '));
      setChronicDiseasesText((patientToEdit.chronicDiseases || []).join(', '));
      setMedicalHistory(patientToEdit.medicalHistory || '');
      setSurgicalHistory(patientToEdit.surgicalHistory || '');
      setCurrentTreatments(patientToEdit.currentTreatments || '');
      setNotes(patientToEdit.notes || '');

      const hasOptionalData = Boolean(
        (patientToEdit.phone && patientToEdit.phone.trim().length > 0) ||
        (patientToEdit.email && patientToEdit.email.trim().length > 0) ||
        (patientToEdit.address && patientToEdit.address.trim().length > 0) ||
        (patientToEdit.emergencyContact && patientToEdit.emergencyContact.trim().length > 0) ||
        (patientToEdit.emergencyPhone && patientToEdit.emergencyPhone.trim().length > 0)
      );
      setShowOptionalInfo(hasOptionalData);
    } else {
      setFirstName('');
      setLastName('');
      setBirthDate('');
      setGender('M');
      setPhone('');
      setEmail('');
      setAddress('');
      setEmergencyContact('');
      setEmergencyPhone('');
      setBloodGroup('UNKNOWN');
      setAllergiesText('');
      setChronicDiseasesText('');
      setMedicalHistory('');
      setSurgicalHistory('');
      setCurrentTreatments('');
      setNotes('');
      setShowOptionalInfo(false);
      setActiveTab('INFO');
    }
    setError(null);
  }, [patientToEdit, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) {
      setError(t('common.permissionDenied', 'Permission insuffisante pour enregistrer ce dossier.'));
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      setError(t('patients.fullName') + ' ' + t('common.required'));
      setActiveTab('INFO');
      return;
    }

    const allergies = canUpdateMedical
      ? allergiesText
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean)
      : (patientToEdit?.allergies || []);

    const chronicDiseases = canUpdateMedical
      ? chronicDiseasesText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean)
      : (patientToEdit?.chronicDiseases || []);

    setIsSubmitting(true);
    setError(null);

    try {
      await onSave({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        birthDate: birthDate || '1990-01-01',
        gender,
        phone: phone.trim(),
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        emergencyContact: emergencyContact.trim() || undefined,
        emergencyPhone: emergencyPhone.trim() || undefined,
        bloodGroup: canUpdateMedical ? (bloodGroup !== 'UNKNOWN' ? bloodGroup : undefined) : patientToEdit?.bloodGroup,
        allergies,
        chronicDiseases,
        medicalHistory: canUpdateMedical ? (medicalHistory.trim() || undefined) : patientToEdit?.medicalHistory,
        surgicalHistory: canUpdateMedical ? (surgicalHistory.trim() || undefined) : patientToEdit?.surgicalHistory,
        currentTreatments: canUpdateMedical ? (currentTreatments.trim() || undefined) : patientToEdit?.currentTreatments,
        notes: canUpdateMedical ? (notes.trim() || undefined) : patientToEdit?.notes,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || t('common.error', "Erreur lors de l'enregistrement."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden my-8">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {patientToEdit
                  ? `${t('patients.tabInfo')} (${t('common.edit', 'Modifier')})`
                  : t('patients.newPatient')}
              </h2>
              {patientToEdit && (
                <span dir="ltr" className="text-[11px] font-mono text-blue-600 dark:text-blue-400 font-semibold">
                  {patientToEdit.reference}
                </span>
              )}
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 px-6 bg-slate-50/50 dark:bg-slate-950/50">
          <button
            type="button"
            onClick={() => setActiveTab('INFO')}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
              activeTab === 'INFO'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>{t('patients.tabInfo')}</span>
          </button>
          {canUpdateMedical && (
            <button
              type="button"
              onClick={() => setActiveTab('MEDICAL')}
              className={`py-3 px-4 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
                activeTab === 'MEDICAL'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <HeartPulse className="w-3.5 h-3.5" />
              <span>{t('patients.tabMedical')}</span>
            </button>
          )}
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit}>
          <div className="p-6 space-y-4 max-h-[65vh] overflow-y-auto">
            {patientModalNotice && (
              <div className="p-3.5 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-800 rounded-xl text-xs flex items-center gap-2.5 font-medium shadow-xs">
                <User className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>{patientModalNotice}</span>
              </div>
            )}

            {error && (
              <div className="p-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {activeTab === 'INFO' || !canUpdateMedical ? (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t('patients.lastName')} *
                    </label>
                    <input
                      type="text"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder={t('patients.lastNamePlaceholder', 'ex: BENALI')}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t('patients.firstName')} *
                    </label>
                    <input
                      type="text"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder={t('patients.firstNamePlaceholder', 'ex: Mohamed')}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className={`grid grid-cols-1 ${canUpdateMedical ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t('patients.gender')}
                    </label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value as Gender)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      <option value="M">{t('patients.genderM')}</option>
                      <option value="F">{t('patients.genderF')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t('patients.birthDate')}
                    </label>
                    <input
                      type="date"
                      value={birthDate}
                      onChange={(e) => setBirthDate(e.target.value)}
                      dir="ltr"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                  {canUpdateMedical && (
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t('patients.bloodGroup')}
                      </label>
                      <select
                        value={bloodGroup}
                        onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
                        dir="ltr"
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono font-bold"
                      >
                        <option value="UNKNOWN">{t('common.unknown', 'Inconnu')}</option>
                        <option value="A+">A+</option>
                        <option value="A-">A-</option>
                        <option value="B+">B+</option>
                        <option value="B-">B-</option>
                        <option value="AB+">AB+</option>
                        <option value="AB-">AB-</option>
                        <option value="O+">O+</option>
                        <option value="O-">O-</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t-2 border-rose-200 dark:border-rose-900/40 my-3"></div>

                {/* Collapsible Arrow Toggle for Optional Info */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowOptionalInfo(!showOptionalInfo)}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ChevronRight className={`w-4 h-4 text-blue-600 dark:text-blue-400 transition-transform duration-200 ${showOptionalInfo ? 'rotate-90' : 'rtl:rotate-180'}`} />
                      <span>{t('patients.optionalContactsToggle', "Coordonnées & contacts d'urgence (Optionnel)")}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 font-normal">
                      {showOptionalInfo ? t('common.hide', 'Masquer') : t('common.show', 'Afficher')}
                    </span>
                  </button>

                  {/* Optional Fields Container */}
                  {showOptionalInfo && (
                    <div className="space-y-3 pt-3 animate-in fade-in duration-150">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            {t('patients.phone')} ({t('common.optional')})
                          </label>
                          <input
                            type="text"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="0550 12 34 56"
                            dir="ltr"
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            {t('patients.email')} ({t('common.optional')})
                          </label>
                          <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="patient@exemple.com"
                            dir="ltr"
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {t('patients.address')} ({t('common.optional')})
                        </label>
                        <input
                          type="text"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder={t('patients.addressPlaceholder', 'ex: Cité 500 Logements, Bab Ezzouar, Alger')}
                          className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            {t('patients.emergencyContact')} ({t('common.optional')})
                          </label>
                          <input
                            type="text"
                            value={emergencyContact}
                            onChange={(e) => setEmergencyContact(e.target.value)}
                            placeholder={t('patients.emergencyContactPlaceholder', 'ex: Fatima (Épouse / Mère)')}
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            {t('patients.emergencyPhone')} ({t('common.optional')})
                          </label>
                          <input
                            type="text"
                            value={emergencyPhone}
                            onChange={(e) => setEmergencyPhone(e.target.value)}
                            placeholder="0661 22 33 44"
                            dir="ltr"
                            className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : canUpdateMedical ? (
              <div className="space-y-4 text-xs">
                <div>
                  <label className="block font-semibold text-rose-600 dark:text-rose-400 mb-1 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{t('patients.allergies')}</span>
                  </label>
                  <input
                    type="text"
                    value={allergiesText}
                    onChange={(e) => setAllergiesText(e.target.value)}
                    placeholder={t('patients.allergiesHelp')}
                    className="w-full px-3 py-2 border border-rose-200 dark:border-rose-900/60 rounded-lg bg-rose-50/30 dark:bg-rose-950/20 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">{t('patients.allergiesHelp')}</p>
                </div>

                <div>
                  <label className="block font-semibold text-indigo-600 dark:text-indigo-400 mb-1 flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5" />
                    <span>{t('patients.chronicDiseases')}</span>
                  </label>
                  <input
                    type="text"
                    value={chronicDiseasesText}
                    onChange={(e) => setChronicDiseasesText(e.target.value)}
                    placeholder={t('patients.chronicDiseasesHelp')}
                    className="w-full px-3 py-2 border border-indigo-200 dark:border-indigo-900/60 rounded-lg bg-indigo-50/30 dark:bg-indigo-950/20 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">{t('patients.chronicDiseasesHelp')}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t('patients.medicalHistory')}
                    </label>
                    <textarea
                      rows={2}
                      value={medicalHistory}
                      onChange={(e) => setMedicalHistory(e.target.value)}
                      placeholder={t('patients.medicalHistoryPlaceholder', 'ex: HTA depuis 2018, diabète sous ADO...')}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t('patients.surgicalHistory')}
                    </label>
                    <textarea
                      rows={2}
                      value={surgicalHistory}
                      onChange={(e) => setSurgicalHistory(e.target.value)}
                      placeholder={t('patients.surgicalHistoryPlaceholder', 'ex: Appendicectomie (1995), césarienne...')}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('patients.currentTreatments')}
                  </label>
                  <textarea
                    rows={2}
                    value={currentTreatments}
                    onChange={(e) => setCurrentTreatments(e.target.value)}
                    placeholder={t('patients.currentTreatmentsPlaceholder', 'ex: Amlor 5mg (1 cp/j le matin), Metformine 850mg (1 cp x 2/j)...')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('patients.patientNotes')}
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t('patients.patientNotesPlaceholder', 'Remarques spécifiques au dossier...')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>
            ) : null}
          </div>

          {/* Modal Footer */}
          <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              {t('common.cancel')}
            </button>

            {canSubmit && (
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-xs transition-transform active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSubmitting ? t('common.loading') : t('common.save')}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
