/**
 * MediFlow DZ — Login View, Password Recovery & Forced Change Engine
 * Medical-themed authentication view with show/hide password,
 * offline emergency administrator recovery, employee reset assistance,
 * and email verification recovery.
 */

import React, { useState, useEffect } from 'react';
import { MediFlowLogo } from '../common/MediFlowLogo';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageFlag } from '../common/FlagIcons';
import { AuthService } from '../../services/authService';
import {
  Lock,
  User,
  KeyRound,
  AlertCircle,
  LogIn,
  Shield,
  Eye,
  EyeOff,
  CheckCircle2,
  Copy,
  Download,
  Printer,
  ArrowLeft,
  Mail,
  AlertTriangle,
  HelpCircle,
  Check,
} from 'lucide-react';

export function LoginView() {
  const { login, forcedPasswordChangeState } = useAuth();
  const { t, language, setLanguage } = useTranslation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRecoveryOpen, setIsRecoveryOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError(t('auth.fillRequired', "Veuillez saisir votre nom d'utilisateur et votre mot de passe."));
      return;
    }

    setError(null);
    setSuccessNotice(null);
    setIsSubmitting(true);

    try {
      const res = await login(username, password);
      if (!res.success) {
        setError(res.error || t('auth.wrongPassword', 'Mot de passe incorrect.'));
      } else if (res.mustChangePassword) {
        // Will be intercepted by ForcedPasswordChangeModal
        setError(null);
      }
    } catch (err: any) {
      setError(err?.message || t('auth.loginError', 'Erreur lors de la connexion.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} className="min-h-dvh medical-canvas-bg flex flex-col justify-between p-4 sm:p-6 lg:p-8">
      {/* Top Bar with Language Selector */}
      <header className="w-full max-w-md mx-auto flex items-center justify-between pt-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <Shield className="w-4 h-4 text-blue-600" />
          <span>{t('auth.secureAccess')}</span>
        </div>

        <button
          type="button"
          onClick={() => setLanguage(language === 'fr' ? 'ar' : 'fr')}
          className="p-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 transition-colors flex items-center justify-center cursor-pointer"
          title={language === 'fr' ? 'Passer en Arabe (العربية)' : 'Passer en Français (FR)'}
          aria-label={language === 'fr' ? 'Passer en Arabe' : 'Passer en Français'}
        >
          <LanguageFlag lang={language === 'fr' ? 'ar' : 'fr'} className="w-5 h-3.5" />
        </button>
      </header>

      {/* Main Login Card */}
      <main className="w-full max-w-md mx-auto my-auto py-8">
        <div className="med-card p-6 sm:p-8 rounded-2xl shadow-xl space-y-6">
          {/* Logo & Header */}
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center p-3 bg-blue-50 dark:bg-blue-950/80 rounded-2xl text-blue-600 dark:text-blue-400 mb-2">
              <MediFlowLogo className="h-10 w-auto text-blue-600" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">MediFlow DZ</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('auth.subtitle')}</p>
          </div>

          {/* Success Notice if coming from password recovery */}
          {successNotice && (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/80 rounded-xl text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2.5 animate-fade-in">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successNotice}</span>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 rounded-xl text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5 animate-fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('auth.usernameLabel')}
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t('auth.usernamePlaceholder')}
                  className="w-full ps-9 pe-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#1265F4]/20 focus:border-[#1265F4] focus:outline-none dark:text-white"
                  autoFocus
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('auth.passwordLabel')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full ps-9 pe-10 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#1265F4]/20 focus:border-[#1265F4] focus:outline-none dark:text-white font-mono"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  className="absolute end-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Forgot Password link */}
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setIsRecoveryOpen(true);
                  }}
                  className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                >
                  {t('auth.forgotPassword')}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 text-xs font-bold text-white btn-brand-primary disabled:opacity-50 rounded-xl flex items-center justify-center gap-2 transition-all shadow-md shadow-blue-500/20 mt-2 cursor-pointer"
            >
              {isSubmitting ? (
                <span>{t('auth.verifying')}</span>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>{t('auth.loginBtn')}</span>
                </>
              )}
            </button>
          </form>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full max-w-md mx-auto text-center text-xs text-slate-400 dark:text-slate-600 pb-2">
        {t('auth.dataProtectionNotice')}
      </footer>

      {/* Forced Password Change Modal */}
      {forcedPasswordChangeState && (
        <ForcedPasswordChangeModal
          targetUsername={forcedPasswordChangeState.user.username}
          targetDisplayName={forcedPasswordChangeState.user.displayName}
        />
      )}

      {/* Password Recovery Modal */}
      {isRecoveryOpen && (
        <PasswordRecoveryModal
          onClose={() => setIsRecoveryOpen(false)}
          onSuccess={(msg) => {
            setIsRecoveryOpen(false);
            setSuccessNotice(msg);
          }}
        />
      )}
    </div>
  );
}

/**
 * Forced Password Change Modal when logging in with temporary password
 */
function ForcedPasswordChangeModal({
  targetUsername,
  targetDisplayName,
}: {
  targetUsername: string;
  targetDisplayName: string;
}) {
  const { completeForcedPasswordChange, cancelForcedPasswordChange } = useAuth();
  const [currentTempPassword, setCurrentTempPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!newPassword || newPassword.length < 10) {
      setError('Le mot de passe doit contenir au moins 10 caractères.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await completeForcedPasswordChange(newPassword, currentTempPassword || undefined);
      if (!res.success) {
        setError(res.error || 'Erreur lors de la mise à jour du mot de passe.');
      }
    } catch (err: any) {
      setError(err?.message || 'Erreur lors du changement de mot de passe.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="med-card w-full max-w-md p-6 sm:p-8 rounded-2xl shadow-2xl space-y-5 animate-fade-in">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center p-3 bg-amber-50 dark:bg-amber-950/80 rounded-2xl text-amber-600 dark:text-amber-400 mb-1">
            <KeyRound className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Mot de passe temporaire : changement obligatoire
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Utilisateur : <strong className="text-slate-800 dark:text-slate-200">{targetDisplayName}</strong> (@{targetUsername})
          </p>
        </div>

        <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl text-xs text-amber-800 dark:text-amber-300">
          Votre compte a fait l'objet d'une réinitialisation temporaire. Vous devez obligatoirement définir un mot de passe personnel pour accéder aux dossiers médicaux.
        </div>

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Mot de passe temporaire saisi lors de la connexion
            </label>
            <input
              type="password"
              value={currentTempPassword}
              onChange={(e) => setCurrentTempPassword(e.target.value)}
              placeholder="Saisissez le mot de passe temporaire fourni"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Nouveau mot de passe permanent (minimum 10 caractères) *
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••••••"
                required
                autoFocus
                className="w-full pl-3 pr-10 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2 text-slate-400 hover:text-slate-600"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Confirmer le nouveau mot de passe *
            </label>
            <input
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
              required
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
            />
          </div>

          <div className="pt-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={cancelForcedPasswordChange}
              className="px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            >
              Annuler et retourner
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-50 transition-all cursor-pointer shadow-md shadow-blue-500/20"
            >
              {isSubmitting ? 'Mise à jour...' : 'Établir mon mot de passe'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Password Recovery Interface with 3 Methods:
 * 1. Administrator offline emergency code
 * 2. Employee administrator-assisted recovery
 * 3. Email recovery (if configured)
 */
function PasswordRecoveryModal({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [tab, setTab] = useState<'admin_emergency' | 'employee_assistance' | 'email'>('admin_emergency');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Admin Emergency Form State
  const [emergencyCode, setEmergencyCode] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [confirmIntent, setConfirmIntent] = useState(false);

  // Success state for newly generated emergency code
  const [generatedNewCode, setGeneratedNewCode] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  // Email recovery state
  const [email, setEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [newEmailPassword, setNewEmailPassword] = useState('');
  const [confirmEmailPassword, setConfirmEmailPassword] = useState('');
  const [emailStep, setEmailStep] = useState<'request' | 'verify'>('request');
  const [emailNotice, setEmailNotice] = useState<string | null>(null);

  const handleAdminEmergencySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!emergencyCode.trim()) {
      setError('Veuillez saisir votre code de récupération.');
      return;
    }

    if (!confirmIntent) {
      setError("Veuillez confirmer l'utilisation de ce code de secours unique.");
      return;
    }

    if (!newAdminPassword || newAdminPassword.length < 10) {
      setError('Le nouveau mot de passe doit contenir au moins 10 caractères.');
      return;
    }

    if (newAdminPassword !== confirmAdminPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await AuthService.emergencyRecoverAdmin({
        recoveryCode: emergencyCode.trim(),
        newPassword: newAdminPassword,
        confirmIntent: true,
      });

      if (!res.success) {
        setError(res.error || 'Code de récupération invalide.');
      } else if (res.newRecoveryCode) {
        setGeneratedNewCode(res.newRecoveryCode);
      } else {
        onSuccess('Votre mot de passe a été modifié avec succès.');
      }
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de la récupération.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyNewCode = () => {
    if (!generatedNewCode) return;
    navigator.clipboard.writeText(generatedNewCode);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 3000);
  };

  const handleDownloadNewCode = () => {
    if (!generatedNewCode) return;
    const content = `=========================================\nMEDIFLOW DZ — CODE DE SECOURS ADMINISTRATEUR\n=========================================\nDate: ${new Date().toLocaleString('fr-DZ')}\nCode de récupération unique:\n\n${generatedNewCode}\n\nATTENTION: Ce code est strictement confidentiel et à usage unique.\nConservez-le sous pli confidentiel dans un lieu sécurisé.\n=========================================`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mediflow-code-secours-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintNewCode = () => {
    if (!generatedNewCode) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.document.write(`
      <html>
        <head>
          <title>Code de Secours — MediFlow DZ</title>
          <style>
            body { font-family: monospace; padding: 40px; text-align: center; }
            .box { border: 2px dashed #000; padding: 30px; margin: 30px auto; max-width: 500px; }
            .code { font-size: 24px; font-weight: bold; letter-spacing: 2px; margin: 20px 0; }
          </style>
        </head>
        <body>
          <h2>MediFlow DZ — Code de Secours Administrateur</h2>
          <p>Cabinet Médical Algérie</p>
          <div class="box">
            <p>Code de récupération d'urgence (Usage unique) :</p>
            <div class="code">${generatedNewCode}</div>
            <p>Généré le ${new Date().toLocaleString('fr-DZ')}</p>
          </div>
          <p>Conservez ce document dans un endroit sûr et confidentiel.</p>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  // Email Recovery Handlers
  const handleRequestEmailCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEmailNotice(null);

    if (!email.trim()) {
      setError('Veuillez saisir votre adresse email.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await AuthService.requestEmailRecovery(email.trim());
      if (!res.success) {
        setError(res.error || 'Récupération par email indisponible.');
      } else {
        setEmailNotice(res.message || 'Si cette adresse email est associée à un compte, un code vous a été envoyé.');
        setEmailStep('verify');
      }
    } catch (err: any) {
      setError(err?.message || 'Récupération par email indisponible.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyEmailCodeAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!emailCode.trim()) {
      setError('Veuillez saisir le code de vérification.');
      return;
    }

    if (!newEmailPassword || newEmailPassword.length < 10) {
      setError('Le nouveau mot de passe doit contenir au moins 10 caractères.');
      return;
    }

    if (newEmailPassword !== confirmEmailPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await AuthService.verifyEmailRecovery({
        email: email.trim(),
        code: emailCode.trim(),
        newPassword: newEmailPassword,
      });

      if (!res.success) {
        setError(res.error || 'Code de récupération invalide.');
      } else {
        onSuccess(res.message || 'Votre mot de passe a été modifié avec succès.');
      }
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de la réinitialisation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="med-card w-full max-w-lg p-6 sm:p-8 rounded-2xl shadow-2xl space-y-6 my-8 animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/80 rounded-xl text-blue-600 dark:text-blue-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Récupération du mot de passe
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Options de réinitialisation sécurisée
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* If New Code was generated, display it prominently */}
        {generatedNewCode ? (
          <div className="space-y-5 text-center py-2 animate-fade-in">
            <div className="inline-flex items-center justify-center p-3 bg-emerald-50 dark:bg-emerald-950/80 rounded-2xl text-emerald-600">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Votre mot de passe a été modifié avec succès.
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Voici votre NOUVEAU code de secours administrateur à usage unique :
              </p>
            </div>

            <div className="p-4 bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-300 dark:border-amber-800 rounded-xl space-y-2">
              <div className="text-lg font-mono font-bold text-amber-900 dark:text-amber-200 tracking-wider select-all">
                {generatedNewCode}
              </div>
              <p className="text-2xs text-amber-700 dark:text-amber-400">
                ATTENTION : L'ancien code a été définitivement invalidé. Ce nouveau code ne sera affiché qu'une seule fois.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyNewCode}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {isCopied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{isCopied ? 'Copié !' : 'Copier'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadNewCode}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger (.txt)</span>
              </button>

              <button
                type="button"
                onClick={handlePrintNewCode}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimer</span>
              </button>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onSuccess('Votre mot de passe a été modifié avec succès.')}
                className="w-full py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl cursor-pointer"
              >
                Se connecter avec le nouveau mot de passe
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTab('admin_emergency');
                }}
                className={`flex-1 py-2 px-2 rounded-lg transition-all text-center ${
                  tab === 'admin_emergency'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Code de Secours
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTab('employee_assistance');
                }}
                className={`flex-1 py-2 px-2 rounded-lg transition-all text-center ${
                  tab === 'employee_assistance'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Employés
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTab('email');
                }}
                className={`flex-1 py-2 px-2 rounded-lg transition-all text-center ${
                  tab === 'email'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Par Email
              </button>
            </div>

            {/* Error Message */}
            {error && (
              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            {/* TAB 1: Administrator Emergency Recovery Code (Offline) */}
            {tab === 'admin_emergency' && (
              <form onSubmit={handleAdminEmergencySubmit} className="space-y-4">
                <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs text-blue-800 dark:text-blue-300">
                  <strong>Récupération du compte administrateur :</strong> Saisissez le code de secours d'urgence fourni lors de l'installation du cabinet (format : <code>MFDZ-XXXX-XXXX-XXXX-XXXX</code>). Cette procédure fonctionne à 100% sans connexion internet.
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Code de récupération d'urgence *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="MFDZ-XXXX-XXXX-XXXX-XXXX"
                    value={emergencyCode}
                    onChange={(e) => setEmergencyCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2.5 font-mono text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white uppercase tracking-wider"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nouveau mot de passe administrateur (minimum 10 caractères) *
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      placeholder="••••••••••••"
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      className="w-full pl-3 pr-10 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword(!showAdminPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Confirmer le nouveau mot de passe *
                  </label>
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••••••"
                    value={confirmAdminPassword}
                    onChange={(e) => setConfirmAdminPassword(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                  />
                </div>

                {/* Deliberate Confirmation Checkbox */}
                <div className="p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700">
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmIntent}
                      onChange={(e) => setConfirmIntent(e.target.checked)}
                      className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                    />
                    <span>
                      Je confirme vouloir utiliser ce code de secours. L'ancien code sera immédiatement révoqué et un nouveau code unique me sera attribué.
                    </span>
                  </label>
                </div>

                <div className="pt-2 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 rounded-xl"
                  >
                    Retour
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || !confirmIntent}
                    className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-50 cursor-pointer shadow-md shadow-blue-500/20"
                  >
                    {isSubmitting ? 'Vérification...' : 'Réinitialiser et générer mon nouveau code'}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2: Employee Reset Assistance */}
            {tab === 'employee_assistance' && (
              <div className="space-y-4 py-2">
                <div className="p-4 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 rounded-xl space-y-2 text-xs text-purple-900 dark:text-purple-200">
                  <h4 className="font-bold flex items-center gap-2 text-sm text-purple-950 dark:text-purple-100">
                    <KeyRound className="w-4 h-4 text-purple-600" />
                    Réinitialisation assistée par l'administrateur
                  </h4>
                  <p>
                    Pour des raisons de stricte conformité médicale et de confidentialité des dossiers patients, les comptes employés (Médecins remplaçants, secrétaires) ne peuvent pas être réinitialisés par un mécanisme externe public.
                  </p>
                </div>

                <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                  <div className="font-bold text-slate-900 dark:text-white">Procédure simple et hors-ligne :</div>
                  <ol className="list-decimal pl-4 space-y-2">
                    <li>Rapprochez-vous de l'administrateur du cabinet (médecin titulaire).</li>
                    <li>L'administrateur se connecte et ouvre <strong>Paramètres → Gestion des utilisateurs</strong>.</li>
                    <li>Il clique sur <strong>Réinitialiser le mot de passe</strong> en face de votre compte.</li>
                    <li>Après s'être réauthentifié, il vous transmet un mot de passe temporaire sécurisé.</li>
                    <li>À votre prochaine connexion, l'application vous obligera à choisir votre nouveau mot de passe personnel.</li>
                  </ol>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl cursor-pointer"
                  >
                    Compris, retourner à la connexion
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: Email Recovery */}
            {tab === 'email' && (
              <div className="space-y-4">
                {/* Information banner on real email requirements */}
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300">
                  La récupération par email nécessite qu'un serveur SMTP légitime soit configuré sur le cabinet médical.
                </div>

                {emailNotice && (
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 text-emerald-700 dark:text-emerald-300 text-xs rounded-xl flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                    <span>{emailNotice}</span>
                  </div>
                )}

                {emailStep === 'request' ? (
                  <form onSubmit={handleRequestEmailCode} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Adresse email enregistrée *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="votre.email@cabinet.dz"
                          className="w-full pl-9 pr-3 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                          autoFocus
                        />
                      </div>
                    </div>

                    <div className="pt-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 rounded-xl"
                      >
                        Retour
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-50 cursor-pointer shadow-md shadow-blue-500/20"
                      >
                        {isSubmitting ? 'Envoi...' : 'Demander le code de vérification'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyEmailCodeAndReset} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Code de vérification reçu (6 chiffres) *
                      </label>
                      <input
                        type="text"
                        required
                        value={emailCode}
                        onChange={(e) => setEmailCode(e.target.value)}
                        placeholder="ex: 839201"
                        maxLength={8}
                        className="w-full px-3 py-2.5 font-mono text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white text-center tracking-widest font-bold"
                        autoFocus
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Nouveau mot de passe (minimum 10 caractères) *
                      </label>
                      <input
                        type="password"
                        required
                        placeholder="••••••••••••"
                        value={newEmailPassword}
                        onChange={(e) => setNewEmailPassword(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Confirmer le nouveau mot de passe *
                      </label>
                      <input
                        type="password"
                        required
                        placeholder="••••••••••••"
                        value={confirmEmailPassword}
                        onChange={(e) => setConfirmEmailPassword(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      />
                    </div>

                    <div className="pt-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setEmailStep('request')}
                        className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 rounded-xl"
                      >
                        Retour
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-50 cursor-pointer shadow-md shadow-blue-500/20"
                      >
                        {isSubmitting ? 'Vérification...' : 'Valider mon nouveau mot de passe'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function LockScreenModal() {
  const { session, unlockSession, logout } = useAuth();
  const { t, language, dir } = useTranslation();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!session || !session.isLocked) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError(language === 'ar' ? 'يرجى إدخال كلمة المرور.' : 'Veuillez saisir votre mot de passe.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const res = await unlockSession(password);
      if (!res.success) {
        setError(res.error || t('auth.wrongPassword', 'Mot de passe incorrect.'));
      }
    } catch (err: any) {
      setError(err?.message || (language === 'ar' ? 'حدث خطأ أثناء فتح القفل.' : 'Erreur lors du déverrouillage.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div dir={dir} className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="med-card w-full max-w-md p-6 sm:p-8 rounded-2xl shadow-2xl space-y-6 text-center animate-fade-in">
        <div className="inline-flex items-center justify-center p-4 bg-amber-50 dark:bg-amber-950/80 rounded-2xl text-amber-600 dark:text-amber-400">
          <Lock className="w-8 h-8" />
        </div>

        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t('auth.sessionLocked')}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t('auth.activeUser')} <strong className="text-slate-800 dark:text-slate-200">{session.displayName}</strong> ({session.username})
          </p>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleUnlock} className="space-y-4 text-start">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {t('auth.unlockPrompt')}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full ps-9 pe-10 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white font-mono"
                autoFocus
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute end-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => logout()}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              {t('auth.switchAccount')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors shadow-md shadow-blue-500/20 cursor-pointer"
            >
              {isSubmitting ? t('auth.unlocking') : t('auth.unlockBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
