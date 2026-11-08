import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Trash2,
  Lock,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  UserCheck,
  Archive,
  RotateCcw,
  Copy,
  Check,
  Eye,
  EyeOff,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { UserAccount, UserRole } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatDateTime } from '../../utils/formatters';
import { AuthService } from '../../services/authService';
import { useAuth } from '../../context/AuthContext';

export const UsersView: React.FC = () => {
  const { t, language, dir } = useTranslation();
  const { session } = useAuth();
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Add User Form State
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('SECRETARY');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Change Password Modal State
  const [changePasswordUser, setChangePasswordUser] = useState<UserAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [userToArchive, setUserToArchive] = useState<UserAccount | null>(null);

  // Administrator-assisted Employee Password Reset State
  const [resetEmployeeUser, setResetEmployeeUser] = useState<UserAccount | null>(null);
  const [adminPasswordForReset, setAdminPasswordForReset] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [generatedTempPassword, setGeneratedTempPassword] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);
  const [copiedTempPassword, setCopiedTempPassword] = useState(false);

  const refreshList = () => {
    setUsers(StorageRepository.getUserAccounts());
  };

  useEffect(() => {
    refreshList();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!username.trim() || !fullName.trim()) {
      setError(t('users.errUserFullNameReq'));
      return;
    }

    if (!password || password.length < 10) {
      setError(t('users.errPass10Char'));
      return;
    }

    if (password !== confirmPassword) {
      setError(t('users.errPassMismatch'));
      return;
    }

    setIsSubmitting(true);

    try {
      if (session && AuthService.isElectron) {
        const res = await AuthService.createUserAccount(
          session.token,
          {
            username: username.trim().toLowerCase(),
            displayName: fullName.trim(),
            role,
          },
          password
        );

        if (!res.success) {
          setError(res.error || (language === 'ar' ? 'فشل إنشاء الحساب.' : 'Échec de création du compte.'));
          setIsSubmitting(false);
          return;
        }
      } else {
        StorageRepository.saveUserAccount({
          username: username.trim().toLowerCase(),
          displayName: fullName.trim(),
          role,
          isActive: true,
        });
      }

      setSuccess(
        language === 'ar'
          ? `تم إنشاء المستخدم "@${username.trim().toLowerCase()}" بنجاح.`
          : `Utilisateur "@${username.trim().toLowerCase()}" créé avec succès.`
      );
      setUsername('');
      setFullName('');
      setPassword('');
      setConfirmPassword('');
      setRole('SECRETARY');
      setIsAddOpen(false);
      refreshList();
    } catch (err: any) {
      setError(err?.message || (language === 'ar' ? 'حدث خطأ أثناء إنشاء الحساب.' : 'Erreur lors de la création du compte.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (user: UserAccount) => {
    setError(null);
    setSuccess(null);

    if (session && AuthService.isElectron) {
      const res = await AuthService.toggleUserActiveStatus(session.token, user.id, !user.isActive);
      if (!res.success) {
        setError(res.error || (language === 'ar' ? 'تعذر تعديل حالة المستخدم.' : 'Impossible de modifier le statut de l\'utilisateur.'));
        return;
      }
    } else {
      StorageRepository.saveUserAccount({
        ...user,
        isActive: !user.isActive,
      });
    }

    refreshList();
  };

  const handleDelete = async (user: UserAccount) => {
    setError(null);
    setSuccess(null);

    if (!window.confirm(language === 'ar' ? `هل تريد حذف الحساب "@${user.username}" نهائياً؟` : `Voulez-vous vraiment supprimer le compte "@${user.username}" ?`)) {
      return;
    }

    if (session && AuthService.isElectron) {
      const res = await AuthService.deleteUserAccount(session.token, user.id);
      if (!res.success) {
        setError(res.error || (language === 'ar' ? 'تعذر حذف هذا المستخدم.' : 'Impossible de supprimer cet utilisateur.'));
        return;
      }
    } else {
      if (users.length <= 1) {
        setError(t('users.errSoleAdmin'));
        return;
      }
      StorageRepository.deleteUserAccount(user.id);
    }

    setSuccess(language === 'ar' ? `تم حذف الحساب "@${user.username}".` : `Compte "@${user.username}" supprimé.`);
    refreshList();
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!changePasswordUser) return;

    if (!newPassword || newPassword.length < 10) {
      setError(t('users.errPass10Char'));
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setError(t('users.errPassMismatch'));
      return;
    }

    setIsSubmitting(true);

    try {
      if (session && AuthService.isElectron) {
        const res = await AuthService.changeUserPassword(session.token, changePasswordUser.id, undefined, newPassword);
        if (!res.success) {
          setError(res.error || (language === 'ar' ? 'فشل تغيير كلمة المرور.' : 'Échec du changement de mot de passe.'));
          setIsSubmitting(false);
          return;
        }
      }

      setSuccess(language === 'ar' ? `تم تحديث كلمة المرور لـ "@${changePasswordUser.username}".` : `Mot de passe mis à jour pour "@${changePasswordUser.username}".`);
      setChangePasswordUser(null);
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err: any) {
      setError(err?.message || (language === 'ar' ? 'حدث خطأ أثناء تغيير كلمة المرور.' : 'Erreur lors du changement de mot de passe.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenResetEmployee = (user: UserAccount) => {
    setResetEmployeeUser(user);
    setAdminPasswordForReset('');
    setShowAdminPassword(false);
    setGeneratedTempPassword(null);
    setResetModalError(null);
    setCopiedTempPassword(false);
  };

  const handleAdminResetEmployeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmployeeUser) return;
    if (!adminPasswordForReset) {
      setResetModalError(language === 'ar' ? 'يرجى إدخال كلمة مرور المشرف.' : 'Veuillez saisir votre mot de passe administrateur.');
      return;
    }

    setIsResetting(true);
    setResetModalError(null);

    try {
      const res = await AuthService.adminResetEmployeePassword(
        session?.token || '',
        resetEmployeeUser.id,
        adminPasswordForReset
      );

      if (!res.success) {
        setResetModalError(res.error || (language === 'ar' ? 'كلمة مرور المشرف غير صحيحة.' : 'Mot de passe administrateur incorrect.'));
        setIsResetting(false);
        return;
      }

      setGeneratedTempPassword(res.temporaryPassword || null);
      setSuccess(language === 'ar' ? `تمت إعادة التعيين لـ "@${resetEmployeeUser.username}".` : `Réinitialisation effectuée pour "@${resetEmployeeUser.username}".`);
      refreshList();
    } catch (err: any) {
      setResetModalError(err?.message || (language === 'ar' ? 'حدث خطأ أثناء إعادة التعيين.' : 'Erreur lors de la réinitialisation.'));
    } finally {
      setIsResetting(false);
    }
  };

  const handleCopyTemporaryPassword = async () => {
    if (!generatedTempPassword) return;
    try {
      await navigator.clipboard.writeText(generatedTempPassword);
      setCopiedTempPassword(true);
      setTimeout(() => setCopiedTempPassword(false), 3000);
    } catch {}
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-blue-600" />
            {t('users.title', 'Gestion des Utilisateurs & Droits d\'Accès')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('users.subtitle', 'Postes Médecin, Secrétariat et Administration avec authentification sécurisée')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsAddOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors"
        >
          <UserPlus className="w-4 h-4" />
          {t('users.new', 'Nouvel utilisateur')}
        </button>
      </div>

      {/* Global Alerts */}
      {error && (
        <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {/* Add User Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4">
            <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-blue-600" />
              <span>{t('users.createTitle', 'Créer un compte utilisateur')}</span>
            </h3>

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('users.usernameLabel', "Nom d'utilisateur (Identifiant) *")}
                </label>
                <input
                  type="text"
                  required
                  placeholder="ex: secretaire1, dr_karim"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('users.fullNameLabel', 'Nom complet / Affichage *')}
                </label>
                <input
                  type="text"
                  required
                  placeholder="ex: Amina Larbi"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('users.roleLabel', "Rôle & Droits d'accès")}
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                >
                  <option value="SECRETARY">{t('users.roleSecretaryDesc', "Secrétariat (Accueil, File d'attente, RDV, Facturation)")}</option>
                  <option value="DOCTOR">{t('users.roleDoctorDesc', 'Médecin (Dossier médical, Ordonnances, Examens, Stats)')}</option>
                  <option value="ADMIN">{t('users.roleAdminDesc', 'Administrateur (Tous les droits du système)')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('users.passwordLabel', 'Mot de passe (minimum 10 caractères) *')}
                </label>
                <input
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('users.confirmPasswordLabel', 'Confirmer le mot de passe *')}
                </label>
                <input
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {t('common.cancel', 'Annuler')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                >
                  {isSubmitting ? t('common.loading', 'Enregistrement...') : t('common.save', 'Enregistrer')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {changePasswordUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4">
            <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-amber-600" />
              <span>{t('users.editPasswordTitle', 'Modifier le mot de passe')} (@{changePasswordUser.username})</span>
            </h3>

            <form onSubmit={handleChangePasswordSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('users.newPasswordLabel', 'Nouveau mot de passe (minimum 10 caractères) *')}
                </label>
                <input
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('users.confirmPasswordLabel', 'Confirmer le nouveau mot de passe *')}
                </label>
                <input
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setChangePasswordUser(null)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {t('common.cancel', 'Annuler')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                >
                  {isSubmitting ? t('users.updating', 'Mise à jour...') : t('common.save', 'Mettre à jour')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Users Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
            <tr>
              <th className="py-3 px-4">{t('users.colUser', 'Utilisateur')}</th>
              <th className="py-3 px-4">{t('users.colUsername', 'Identifiant')}</th>
              <th className="py-3 px-4">{t('users.colRole', 'Rôle')}</th>
              <th className="py-3 px-4">{t('users.colStatus', 'Statut')}</th>
              <th className="py-3 px-4">{t('users.colLastLogin', 'Dernière connexion')}</th>
              <th className="py-3 px-4 text-right">{t('common.actions', 'Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {users.map((user) => (
              <tr key={user.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                  {user.displayName || user.fullName}
                </td>
                <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                  @{user.username}
                </td>
                <td className="py-3 px-4">
                  <span className={`px-2 py-0.5 rounded-md font-semibold text-2xs border ${
                    user.role === 'DOCTOR'
                      ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
                      : user.role === 'ADMIN'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800'
                  }`}>
                    {user.role === 'DOCTOR' ? t('users.roleDoctor', 'Médecin') : user.role === 'ADMIN' ? t('users.roleAdmin', 'Administrateur') : t('users.roleSecretary', 'Secrétariat')}
                  </span>
                </td>
                <td className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => handleToggleActive(user)}
                    className={`px-2 py-0.5 rounded-md font-semibold text-2xs ${
                      user.isActive
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-500'
                    }`}
                  >
                    {user.isActive ? t('users.statusActive', 'Actif') : t('users.statusInactive', 'Désactivé')}
                  </button>
                </td>
                <td className="py-3 px-4 text-slate-500">
                  {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'N/A'}
                </td>
                <td className="py-3 px-4 text-right flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => handleOpenResetEmployee(user)}
                    title={t('users.tipResetPassword', 'Réinitialiser le mot de passe')}
                    className="p-1 text-slate-400 hover:text-blue-600 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setChangePasswordUser(user)}
                    title={t('users.tipChangePassword', 'Changer le mot de passe')}
                    className="p-1 text-slate-400 hover:text-amber-600 transition-colors"
                  >
                    <KeyRound className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserToArchive(user)}
                    title={t('users.tipArchiveUser', "Archiver l'utilisateur")}
                    className="p-1 text-slate-400 hover:text-amber-600 transition-colors"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(user)}
                    title={t('users.tipDeleteUser', "Supprimer l'utilisateur")}
                    className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Administrator-assisted Employee Password Reset Modal */}
      {resetEmployeeUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 dark:text-blue-400">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  {t('users.adminResetTitle', 'Réinitialiser le mot de passe')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {resetEmployeeUser.displayName || resetEmployeeUser.fullName} (@{resetEmployeeUser.username})
                </p>
              </div>
            </div>

            {resetModalError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{resetModalError}</span>
              </div>
            )}

            {!generatedTempPassword ? (
              <form onSubmit={handleAdminResetEmployeeSubmit} className="space-y-4">
                <div className="p-3.5 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs text-blue-900 dark:text-blue-200 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    {t('users.adminResetBadge', 'Procédure sécurisée hors-ligne')}
                  </p>
                  <p className="text-blue-800/90 dark:text-blue-300/90">
                    {t('users.adminResetDesc', "Cette action va générer un mot de passe temporaire unique pour l'employé, révoquer l'ensemble de ses sessions actives, et imposer la création d'un nouveau mot de passe personnel dès sa prochaine connexion.")}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('users.adminConfirmLabel', 'Confirmation administrateur : saisissez votre mot de passe *')}
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      placeholder={t('users.adminPasswordPlaceholder', 'Votre mot de passe administrateur')}
                      value={adminPasswordForReset}
                      onChange={(e) => setAdminPasswordForReset(e.target.value)}
                      className="w-full px-3 py-2.5 pr-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword(!showAdminPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                    >
                      {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setResetEmployeeUser(null)}
                    disabled={isResetting}
                    className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {t('common.cancel', 'Annuler')}
                  </button>
                  <button
                    type="submit"
                    disabled={isResetting || !adminPasswordForReset}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                  >
                    {isResetting ? (
                      t('users.generating', 'Génération en cours...')
                    ) : (
                      <>
                        <KeyRound className="w-3.5 h-3.5" />
                        {t('users.generateTempBtn', 'Générer le mot de passe temporaire')}
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                  <div>
                    <p className="font-bold">{t('users.tempGeneratedTitle', 'Mot de passe temporaire généré')}</p>
                    <p className="mt-0.5 text-2xs opacity-90">
                      Ce mot de passe temporaire a été configuré pour <strong>@{resetEmployeeUser.username}</strong>.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-2xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    {t('users.tempPasswordLabel', 'Mot de passe temporaire (Usage unique)')}
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 px-4 py-3 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-mono text-base font-bold tracking-wider text-slate-900 dark:text-white select-all">
                      {generatedTempPassword}
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyTemporaryPassword}
                      className="px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors shadow-xs"
                    >
                      {copiedTempPassword ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-300" />
                          {language === 'ar' ? 'تم النسخ!' : 'Copié !'}
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          {language === 'ar' ? 'نسخ' : 'Copier'}
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <p className="font-bold text-2xs uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    {t('users.importantNotice', 'Important')}
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-2xs text-amber-800/90 dark:text-amber-200/90">
                    <li>{t('users.importantItem1', 'Ce mot de passe temporaire ne sera plus jamais réaffiché après la fermeture de cette fenêtre.')}</li>
                    <li>{t('users.importantItem2', "Transmettez-le directement et de façon sécurisée à l'employé.")}</li>
                    <li>{t('users.importantItem3', "Lors de sa connexion avec ce mot de passe, l'application lui imposera obligatoirement de définir son mot de passe permanent.")}</li>
                  </ul>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmployeeUser(null);
                      setGeneratedTempPassword(null);
                    }}
                    className="px-5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl text-xs font-semibold"
                  >
                    {t('common.close', 'Fermer')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {userToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(userToArchive)}
          onClose={() => setUserToArchive(null)}
          module="users"
          itemName={`${userToArchive.displayName || userToArchive.fullName} (@${userToArchive.username})`}
          itemReference={`@${userToArchive.username}`}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord('users', userToArchive.id, reason);
            if (res.success) {
              refreshList();
            }
          }}
        />
      )}
    </div>
  );
};
