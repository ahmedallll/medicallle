import React, { useState } from 'react';
import {
  ShieldCheck,
  UserCheck,
  UserPlus,
  Lock,
  Trash2,
  Edit2,
  CheckCircle2,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { UserAccount } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatDateTime } from '../../utils/formatters';

export const UsersView: React.FC = () => {
  const { t } = useTranslation();
  const [users, setUsers] = useState<UserAccount[]>(() =>
    StorageRepository.getUserAccounts()
  );

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'DOCTOR' | 'SECRETARY' | 'ADMIN'>('SECRETARY');

  const refreshList = () => {
    setUsers(StorageRepository.getUserAccounts());
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !fullName.trim()) return;

    StorageRepository.saveUserAccount({
      username: username.trim().toLowerCase(),
      fullName: fullName.trim(),
      role,
      isActive: true,
    });

    setUsername('');
    setFullName('');
    setRole('SECRETARY');
    setIsAddOpen(false);
    refreshList();
  };

  const handleToggleActive = (user: UserAccount) => {
    StorageRepository.saveUserAccount({
      ...user,
      isActive: !user.isActive,
    });
    refreshList();
  };

  const handleDelete = (id: string) => {
    if (users.length <= 1) {
      alert('Impossible de supprimer le seul utilisateur administrateur du système.');
      return;
    }
    if (window.confirm('Voulez-vous supprimer ce compte utilisateur ?')) {
      StorageRepository.deleteUserAccount(id);
      refreshList();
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
            {t('users.subtitle', 'Postes de travail Médecin et Secrétariat avec contrôle d\'accès local')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsAddOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors"
        >
          <UserPlus className="w-4 h-4" />
          {t('users.new', 'Nouvel utilisateur')}
        </button>
      </div>

      {/* Add User Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4">
            <h3 className="font-bold text-base text-slate-900 dark:text-white">
              Créer un nouveau compte utilisateur
            </h3>

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nom d'utilisateur (Identifiant) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="ex: secretaire1, dr.karim"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nom complet / Prénom *
                </label>
                <input
                  type="text"
                  required
                  placeholder="ex: Amina Larbi"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Rôle & Droits d'accès
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                >
                  <option value="SECRETARY">Secrétariat (Accueil, File d'attente, RDV, Facturation)</option>
                  <option value="DOCTOR">Médecin (Dossier médical, Ordonnances, Examens, Stats)</option>
                  <option value="ADMIN">Administrateur (Tous les droits)</option>
                </select>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold"
                >
                  Enregistrer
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
                  {user.fullName}
                </td>
                <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                  @{user.username}
                </td>
                <td className="py-3 px-4">
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-semibold text-2xs">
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
                  {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Session active'}
                </td>
                <td className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => handleDelete(user.id)}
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
    </div>
  );
};
