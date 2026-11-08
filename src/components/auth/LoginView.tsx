/**
 * MediFlow DZ — Login View & Session Lock View
 * Medical-themed authentication view and session lock modal.
 */

import React, { useState } from 'react';
import { MediFlowLogo } from '../common/MediFlowLogo';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { Lock, User, KeyRound, AlertCircle, LogIn, Stethoscope, Shield } from 'lucide-react';

export function LoginView() {
  const { login } = useAuth();
  const { t, language, setLanguage } = useTranslation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Veuillez saisir votre nom d\'utilisateur et votre mot de passe.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const res = await login(username, password);
      if (!res.success) {
        setError(res.error || 'Identifiants incorrects.');
      }
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de la connexion.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh medical-canvas-bg flex flex-col justify-between p-4 sm:p-6 lg:p-8">
      {/* Top Bar with Language Selector */}
      <header className="w-full max-w-md mx-auto flex items-center justify-between pt-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <Shield className="w-4 h-4 text-blue-600" />
          <span>Accès Sécurisé Cabinet</span>
        </div>

        <button
          type="button"
          onClick={() => setLanguage(language === 'fr' ? 'ar' : 'fr')}
          className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 transition-colors"
        >
          {language === 'fr' ? 'العربية' : 'Français'}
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
            <p className="text-xs text-slate-500 dark:text-slate-400">Logiciel de gestion de cabinet médical en Algérie</p>
          </div>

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
                Nom d'utilisateur
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex: docteur, secretaire, admin"
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#1265F4]/20 focus:border-[#1265F4] focus:outline-none dark:text-white"
                  autoFocus
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Mot de passe
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#1265F4]/20 focus:border-[#1265F4] focus:outline-none dark:text-white"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 text-xs font-bold text-white btn-brand-primary disabled:opacity-50 rounded-xl flex items-center justify-center gap-2 transition-all shadow-md shadow-blue-500/20 mt-2 cursor-pointer"
            >
              {isSubmitting ? (
                <span>Vérification...</span>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>Se connecter au cabinet</span>
                </>
              )}
            </button>
          </form>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full max-w-md mx-auto text-center text-xs text-slate-400 dark:text-slate-600 pb-2">
        MediFlow DZ © 2026 — Protection des données médicales
      </footer>
    </div>
  );
}

export function LockScreenModal() {
  const { session, unlockSession, logout } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!session || !session.isLocked) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Veuillez saisir votre mot de passe.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const res = await unlockSession(password);
      if (!res.success) {
        setError(res.error || 'Mot de passe incorrect.');
      }
    } catch (err: any) {
      setError(err?.message || 'Erreur lors du déverrouillage.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="med-card w-full max-w-md p-6 sm:p-8 rounded-2xl shadow-2xl space-y-6 text-center animate-fade-in">
        <div className="inline-flex items-center justify-center p-4 bg-amber-50 dark:bg-amber-950/80 rounded-2xl text-amber-600 dark:text-amber-400">
          <Lock className="w-8 h-8" />
        </div>

        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Session Verrouillée</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Utilisateur actif : <strong className="text-slate-800 dark:text-slate-200">{session.displayName}</strong> ({session.username})
          </p>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleUnlock} className="space-y-4 text-left">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Saisissez votre mot de passe pour reprendre
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                autoFocus
                required
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => logout()}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl transition-colors"
            >
              Changer de compte
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors shadow-md shadow-blue-500/20"
            >
              {isSubmitting ? 'Déverrouillage...' : 'Déverrouiller'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
