/**
 * MediFlow DZ — First-Run Setup Wizard
 * Professional, fully responsive 3-step initialization wizard for newly installed clinics.
 */

import React, { useState } from 'react';
import { MediFlowLogo } from '../common/MediFlowLogo';
import { useTranslation } from '../../i18n/LanguageContext';
import { AuthService } from '../../services/authService';
import { Building2, UserCheck, ShieldCheck, ArrowRight, ArrowLeft, CheckCircle2, AlertCircle, Lock, Mail, Phone, MapPin, Stethoscope, BadgeCheck } from 'lucide-react';

interface FirstRunSetupWizardProps {
  onSetupCompleted: () => void;
}

const ALGERIAN_WILAYAS = [
  '01 - Adrar', '02 - Chlef', '03 - Laghouat', '04 - Oum El Bouaghi', '05 - Batna',
  '06 - Béjaïa', '07 - Biskra', '08 - Béchar', '09 - Blida', '10 - Bouira',
  '11 - Tamanrasset', '12 - Tébessa', '13 - Tlemcen', '14 - Tiaret', '15 - Tizi Ouzou',
  '16 - Alger', '17 - Djelfa', '18 - Jijel', '19 - Sétif', '20 - Saïda',
  '21 - Skikda', '22 - Sidi Bel Abbès', '23 - Annaba', '24 - Guelma', '25 - Constantine',
  '26 - Médéa', '27 - Mostaganem', '28 - M\'Sila', '29 - Mascara', '30 - Ouargla',
  '31 - Oran', '32 - El Bayadh', '33 - Illizi', '34 - Bordj Bou Arreridj', '35 - Boumerdès',
  '36 - El Tarf', '37 - Tindouf', '38 - Tissemsilt', '39 - El Oued', '40 - Khenchela',
  '41 - Souk Ahras', '42 - Tipaza', '43 - Mila', '44 - Aïn Defla', '45 - Naâma',
  '46 - Aïn Témouchent', '47 - Ghardaïa', '48 - Relizane', '49 - El M\'Ghair', '50 - El Meniaa',
  '51 - Ouled Djellal', '52 - Bordj Baji Mokhtar', '53 - Béni Abbès', '54 - Timimoun', '55 - Touggourt',
  '56 - Djanet', '57 - In Salah', '58 - In Guezzam'
];

export function FirstRunSetupWizard({ onSetupCompleted }: FirstRunSetupWizardProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Step 1: Cabinet Information
  const [clinicName, setClinicName] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [specialty, setSpecialty] = useState('Médecine Générale');
  const [wilaya, setWilaya] = useState('16 - Alger');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [orderNumber, setOrderNumber] = useState('');

  // Step 2: Administrator Account
  const [username, setUsername] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const validateStep1 = (): boolean => {
    setError(null);
    if (!clinicName.trim()) {
      setError('Veuillez saisir le nom du cabinet médical.');
      return false;
    }
    if (!doctorName.trim()) {
      setError('Veuillez saisir le nom complet du médecin.');
      return false;
    }
    if (!phone.trim()) {
      setError('Veuillez saisir le numéro de téléphone du cabinet.');
      return false;
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    setError(null);
    if (!username.trim()) {
      setError('Veuillez saisir le nom d\'utilisateur administrateur.');
      return false;
    }
    if (!adminFullName.trim()) {
      setError('Veuillez saisir le nom complet de l\'administrateur.');
      return false;
    }
    if (!password || password.length < 10) {
      setError('Le mot de passe doit contenir au moins 10 caractères.');
      return false;
    }
    if (password !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    if (step === 1 && validateStep1()) {
      setStep(2);
    } else if (step === 2 && validateStep2()) {
      setStep(3);
    }
  };

  const handlePreviousStep = () => {
    setError(null);
    if (step === 2) setStep(1);
    if (step === 3) setStep(2);
  };

  const handleFinalSubmit = async () => {
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await AuthService.setupInitialCabinet({
        clinic: {
          clinicName: clinicName.trim(),
          doctorName: doctorName.trim(),
          specialty: specialty.trim(),
          orderNumber: orderNumber.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          wilaya,
        },
        admin: {
          username: username.trim(),
          fullName: adminFullName.trim(),
          password,
        },
      });

      if (res.success) {
        onSetupCompleted();
      } else {
        setError(res.error || 'Échec de la configuration initiale.');
      }
    } catch (err: any) {
      setError(err?.message || 'Erreur inattendue lors de la création du cabinet.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh medical-canvas-bg flex flex-col justify-between p-4 sm:p-6 lg:p-8 overflow-y-auto">
      {/* Top Header & Branding */}
      <header className="w-full max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 pb-6 pt-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <MediFlowLogo className="h-10 w-auto text-blue-600" />
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
          <BadgeCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <span>Première Installation</span>
        </div>
      </header>

      {/* Main Form Container */}
      <main className="w-full max-w-4xl mx-auto my-6 flex-1 flex flex-col justify-center">
        {/* Progress Stepper Bar */}
        <div className="mb-8">
          <div className="flex items-center justify-between max-w-2xl mx-auto">
            {/* Step 1 Indicator */}
            <div className="flex flex-col items-center">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm transition-all ${
                  step >= 1
                    ? 'btn-brand-primary shadow-md shadow-blue-500/20 ring-4 ring-blue-100 dark:ring-blue-950'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
              >
                1
              </div>
              <span className="text-xs font-medium mt-2 text-slate-700 dark:text-slate-300">Informations Cabinet</span>
            </div>

            <div className={`flex-1 h-1 mx-2 sm:mx-4 rounded transition-colors ${step >= 2 ? 'bg-gradient-to-r from-[#1265F4] to-[#087FCB]' : 'bg-slate-200 dark:bg-slate-800'}`} />

            {/* Step 2 Indicator */}
            <div className="flex flex-col items-center">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm transition-all ${
                  step >= 2
                    ? 'btn-brand-primary shadow-md shadow-blue-500/20 ring-4 ring-blue-100 dark:ring-blue-950'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
              >
                2
              </div>
              <span className="text-xs font-medium mt-2 text-slate-700 dark:text-slate-300">Compte Administrateur</span>
            </div>

            <div className={`flex-1 h-1 mx-2 sm:mx-4 rounded transition-colors ${step >= 3 ? 'bg-gradient-to-r from-[#087FCB] to-[#10B981]' : 'bg-slate-200 dark:bg-slate-800'}`} />

            {/* Step 3 Indicator */}
            <div className="flex flex-col items-center">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm transition-all ${
                  step === 3
                    ? 'btn-brand-primary shadow-md shadow-blue-500/20 ring-4 ring-blue-100 dark:ring-blue-950'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
              >
                3
              </div>
              <span className="text-xs font-medium mt-2 text-slate-700 dark:text-slate-300">Confirmation</span>
            </div>
          </div>
        </div>

        {/* Error Alert Display */}
        {error && (
          <div className="mb-6 p-4 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 rounded-xl text-rose-700 dark:text-rose-300 text-sm flex items-start gap-3 animate-fade-in">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Step Cards */}
        <div className="med-card p-6 sm:p-8 rounded-2xl shadow-xl">
          {/* STEP 1: CABINET INFO */}
          {step === 1 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950 rounded-xl text-blue-600 dark:text-blue-400">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Étape 1 : Identité du Cabinet Médical</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Renseignez les coordonnées officielles affichées sur les ordonnances et certificats.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Nom du cabinet médical <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={clinicName}
                      onChange={(e) => setClinicName(e.target.value)}
                      placeholder="ex: Cabinet Médical Al-Shifa"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Nom complet du médecin praticien <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Stethoscope className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={doctorName}
                      onChange={(e) => setDoctorName(e.target.value)}
                      placeholder="ex: Dr. Ahmed Merami"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Spécialité médicale</label>
                  <input
                    type="text"
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    placeholder="ex: Médecine Générale, Pédiatrie..."
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Wilaya</label>
                  <select
                    value={wilaya}
                    onChange={(e) => setWilaya(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                  >
                    {ALGERIAN_WILAYAS.map((w) => (
                      <option key={w} value={w}>{w}</option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Adresse du cabinet</label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="ex: 12 Rue Didouche Mourad, Alger"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Téléphone <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="ex: 0550 12 34 56"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Email (optionnel)</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="contact@cabinet.dz"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    />
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    N° d'inscription à l'Ordre des Médecins (optionnel)
                  </label>
                  <input
                    type="text"
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    placeholder="ex: MD-16-8924"
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: ADMINISTRATOR ACCOUNT */}
          {step === 2 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950 rounded-xl text-blue-600 dark:text-blue-400">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Étape 2 : Création du Compte Administrateur</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Définissez vos identifiants pour sécuriser l'accès à l'application.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Nom d'utilisateur <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <UserCheck className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ex: admin_cabinet"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Nom complet de l'administrateur <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    placeholder="ex: Dr. Ahmed Merami"
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Mot de passe (minimum 10 caractères) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Confirmer le mot de passe <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      required
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: CONFIRMATION */}
          {step === 3 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950 rounded-xl text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Étape 3 : Confirmation des Paramètres</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Vérifiez vos informations avant d'initialiser le cabinet.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Clinic Summary */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/80 space-y-2 text-xs">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-3">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <span>Coordonnées du Cabinet</span>
                  </div>
                  <div><span className="text-slate-500">Nom du cabinet:</span> <strong className="text-slate-800 dark:text-slate-200">{clinicName}</strong></div>
                  <div><span className="text-slate-500">Médecin praticien:</span> <strong className="text-slate-800 dark:text-slate-200">{doctorName}</strong></div>
                  <div><span className="text-slate-500">Spécialité:</span> <span className="text-slate-800 dark:text-slate-200">{specialty}</span></div>
                  <div><span className="text-slate-500">Wilaya:</span> <span className="text-slate-800 dark:text-slate-200">{wilaya}</span></div>
                  <div><span className="text-slate-500">Adresse:</span> <span className="text-slate-800 dark:text-slate-200">{address || 'Non spécifiée'}</span></div>
                  <div><span className="text-slate-500">Téléphone:</span> <span className="text-slate-800 dark:text-slate-200">{phone}</span></div>
                  {email && <div><span className="text-slate-500">Email:</span> <span className="text-slate-800 dark:text-slate-200">{email}</span></div>}
                  {orderNumber && <div><span className="text-slate-500">N° Ordre:</span> <span className="text-slate-800 dark:text-slate-200">{orderNumber}</span></div>}
                </div>

                {/* Admin Account Summary */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/80 space-y-2 text-xs">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-3">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Compte Administrateur</span>
                  </div>
                  <div><span className="text-slate-500">Nom d'utilisateur:</span> <strong className="text-slate-800 dark:text-slate-200">{username}</strong></div>
                  <div><span className="text-slate-500">Nom complet:</span> <span className="text-slate-800 dark:text-slate-200">{adminFullName}</span></div>
                  <div><span className="text-slate-500">Rôle attribué:</span> <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px]">ADMIN</span></div>
                  <div><span className="text-slate-500">Mot de passe:</span> <span className="text-slate-800 dark:text-slate-200">•••••••••••• (sécurisé par scrypt)</span></div>
                </div>
              </div>
            </div>
          )}

          {/* Navigation Buttons */}
          <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={handlePreviousStep}
                disabled={isSubmitting}
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl flex items-center gap-2 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour</span>
              </button>
            ) : <div />}

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl flex items-center gap-2 transition-all shadow-md shadow-blue-500/20 cursor-pointer"
              >
                <span>Étape suivante</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinalSubmit}
                disabled={isSubmitting}
                className="px-8 py-2.5 text-xs font-bold text-white btn-brand-primary disabled:opacity-50 rounded-xl flex items-center gap-2 transition-all shadow-md shadow-emerald-500/20 cursor-pointer"
              >
                {isSubmitting ? (
                  <span>Initialisation en cours...</span>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirmer et initialiser le cabinet</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full max-w-4xl mx-auto pt-4 text-center text-xs text-slate-400 dark:text-slate-600">
        MediFlow DZ — Solution de gestion de cabinet médical en Algérie © 2026
      </footer>
    </div>
  );
}
