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
  const { t } = useTranslation();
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
      setError('Le nom d\'utilisateur et le nom complet sont requis.');
      return;
    }

    if (!password || password.length < 10) {
      setError('Le mot de passe doit contenir au moins 10 caractères.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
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
          setError(res.error || 'Échec de création du compte.');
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

      setSuccess(`Utilisateur "@${username.trim().toLowerCase()}" créé avec succès.`);
      setUsername('');
      setFullName('');
      setPassword('');
      setConfirmPassword('');
      setRole('SECRETARY');
      setIsAddOpen(false);
      refreshList();
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de la création du compte.');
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
        setError(res.error || 'Impossible de modifier le statut de l\'utilisateur.');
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

    if (!window.confirm(`Voulez-vous vraiment supprimer le compte "@${user.username}" ?`)) {
      return;
    }

    if (session && AuthService.isElectron) {
      const res = await AuthService.deleteUserAccount(session.token, user.id);
      if (!res.success) {
        setError(res.error || 'Impossible de supprimer cet utilisateur.');
        return;
      }
    } else {
      if (users.length <= 1) {
        setError('Impossible de supprimer le seul utilisateur administrateur.');
        return;
      }
      StorageRepository.deleteUserAccount(user.id);
    }

    setSuccess(`Compte "@${user.username}" supprimé.`);
    refreshList();
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!changePasswordUser) return;

    if (!newPassword || newPassword.length < 10) {
      setError('Le mot de passe doit contenir au moins 10 caractères.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }

    setIsSubmitting(true);

    try {
      if (session && AuthService.isElectron) {
        const res = await AuthService.changeUserPassword(session.token, changePasswordUser.id, undefined, newPassword);
        if (!res.success) {
          setError(res.error || 'Échec du changement de mot de passe.');
          setIsSubmitting(false);
          return;
        }
      }

      setSuccess(`Mot de passe mis à jour pour "@${changePasswordUser.username}".`);
      setChangePasswordUser(null);
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err: any) {
      setError(err?.message || 'Erreur lors du changement de mot de passe.');
    } finally {
      setIsSubmitting(false);
    }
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
              <span>Créer un compte utilisateur</span>
            </h3>

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nom d'utilisateur (Identifiant) *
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
                  Nom complet / Affichage *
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
                  Rôle & Droits d'accès
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                >
                  <option value="SECRETARY">Secrétariat (Accueil, File d'attente, RDV, Facturation)</option>
                  <option value="DOCTOR">Médecin (Dossier médical, Ordonnances, Examens, Stats)</option>
                  <option value="ADMIN">Administrateur (Tous les droits du système)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Mot de passe (minimum 10 caractères) *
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
                  Confirmer le mot de passe *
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
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                >
                  {isSubmitting ? 'Enregistrement...' : 'Enregistrer'}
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
              <span>Modifier le mot de passe (@{changePasswordUser.username})</span>
            </h3>

            <form onSubmit={handleChangePasswordSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nouveau mot de passe (minimum 10 caractères) *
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
                  Confirmer le nouveau mot de passe *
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
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
                >
                  {isSubmitting ? 'Mise à jour...' : 'Mettre à jour'}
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
              <th className="py-3 px-4">Utilisateur</th>
              <th className="py-3 px-4">Identifiant</th>
              <th className="py-3 px-4">Rôle</th>
              <th className="py-3 px-4">Statut</th>
              <th className="py-3 px-4">Dernière connexion</th>
              <th className="py-3 px-4 text-right">Actions</th>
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
                    {user.role === 'DOCTOR' ? 'Médecin' : user.role === 'ADMIN' ? 'Administrateur' : 'Secrétariat'}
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
                    {user.isActive ? 'Actif' : 'Désactivé'}
                  </button>
                </td>
                <td className="py-3 px-4 text-slate-500">
                  {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'N/A'}
                </td>
                <td className="py-3 px-4 text-right flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => setChangePasswordUser(user)}
                    title="Changer le mot de passe"
                    className="p-1 text-slate-400 hover:text-amber-600 transition-colors"
                  >
                    <KeyRound className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserToArchive(user)}
                    title="Archiver l'utilisateur"
                    className="p-1 text-slate-400 hover:text-amber-600 transition-colors"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(user)}
                    title="Supprimer l'utilisateur"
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
