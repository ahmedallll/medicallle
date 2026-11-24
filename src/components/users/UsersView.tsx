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
  Search,
  Filter,
  X,
  RefreshCw,
  Laptop,
  Ban,
  Users as UsersIcon,
  Sliders,
  Crown,
  Lock as LockIcon,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { PermissionMap, UserAccount, UserRole } from '../../types';
import { ClinicDevice } from '../../types/electron';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatDateTime } from '../../utils/formatters';
import { AuthService } from '../../services/authService';
import { useAuth } from '../../context/AuthContext';
import { useLicense } from '../../context/LicenseContext';
import {
  PERMISSION_GROUPS,
  Permission,
  ROLE_DEFAULT_PERMISSIONS,
  resolveEffectivePermissions,
  hasCustomPermissionOverrides,
} from '../../services/permissions';

export const UsersView: React.FC = () => {
  const { t, language, dir } = useTranslation();
  const { session, hasPermission, isSoloEdition: authSolo } = useAuth();
  const { isSoloEdition: licenseSolo } = useLicense();
  const isSoloEdition = authSolo || licenseSolo;
  const canViewUsers = hasPermission('users.view');
  const canCreateUser = hasPermission('users.create');
  const canChangeRole = hasPermission('users.change_role');
  const canManagePermissions = hasPermission('users.manage_permissions');
  const canToggleActive = hasPermission('users.toggle_active');
  const canResetPassword = hasPermission('users.reset_password');
  const canDeleteUser = hasPermission('users.delete');
  const canViewDevices = hasPermission('devices.view');
  const canRevokeDevice = hasPermission('devices.revoke');

  const [activeTab, setActiveTab] = useState<'USERS' | 'DEVICES'>(() =>
    !canViewUsers && canViewDevices ? 'DEVICES' : 'USERS'
  );
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [devices, setDevices] = useState<ClinicDevice[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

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

  // Role & Custom Permissions Matrix Modal State
  const [permissionsModalUser, setPermissionsModalUser] = useState<UserAccount | null>(null);
  const [editAccessRole, setEditAccessRole] = useState<UserRole>('SECRETARY');
  const [editAccessOverrides, setEditAccessOverrides] = useState<PermissionMap>({});
  const [isSavingAccess, setIsSavingAccess] = useState(false);
  const [accessModalError, setAccessModalError] = useState<string | null>(null);

  // Administrator-assisted Employee Password Reset State
  const [resetEmployeeUser, setResetEmployeeUser] = useState<UserAccount | null>(null);
  const [adminPasswordForReset, setAdminPasswordForReset] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [generatedTempPassword, setGeneratedTempPassword] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);
  const [copiedTempPassword, setCopiedTempPassword] = useState(false);

  const refreshList = async () => {
    try {
      const list = await StorageRepository.refreshUsersFromStorage();
      setUsers(list);
    } catch {
      setUsers(StorageRepository.getUserAccounts());
    }
  };

  const loadDevices = async () => {
    if (!session?.token) return;
    setLoadingDevices(true);
    try {
      const res = await AuthService.getClinicDevices(session.token);
      if (res.success && res.devices) {
        setDevices(res.devices);
      }
    } catch {
      // fallback
    } finally {
      setLoadingDevices(false);
    }
  };

  useEffect(() => {
    if (canViewUsers) {
      refreshList();
    }
    if (session?.token && canViewDevices) {
      loadDevices();
    }
  }, [session?.token, canViewUsers, canViewDevices]);

  useEffect(() => {
    if (activeTab === 'DEVICES' && canViewDevices) {
      loadDevices();
    }
  }, [activeTab, canViewDevices]);

  const activeAdminsCount = users.filter((u) => u.role === 'ADMIN' && u.isActive).length;

  const handleOpenAccessModal = (user: UserAccount) => {
    if (!canChangeRole && !canManagePermissions) return;
    setPermissionsModalUser(user);
    setEditAccessRole(user.role);
    setEditAccessOverrides({ ...(user.permissions || {}) });
    setAccessModalError(null);
  };

  const handleTogglePermissionKey = (permKey: Permission) => {
    if (!canManagePermissions) return;
    const roleDefaults = ROLE_DEFAULT_PERMISSIONS[editAccessRole];
    const currentEffective = resolveEffectivePermissions(editAccessRole, editAccessOverrides);
    const nextVal = !currentEffective[permKey];
    const nextOverrides: PermissionMap = { ...editAccessOverrides };
    if (nextVal === roleDefaults[permKey]) {
      delete nextOverrides[permKey];
    } else {
      nextOverrides[permKey] = nextVal;
    }
    setEditAccessOverrides(nextOverrides);
  };

  const handleResetAccessOverrides = () => {
    setEditAccessOverrides({});
  };

  const handleSaveUserAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permissionsModalUser || !session?.token) return;
    setAccessModalError(null);
    setError(null);
    setSuccess(null);
    setIsSavingAccess(true);
    try {
      const res = await AuthService.updateUserAccess(session.token, {
        userId: permissionsModalUser.id,
        role: canChangeRole && editAccessRole !== permissionsModalUser.role ? editAccessRole : undefined,
        permissions: canManagePermissions ? editAccessOverrides : undefined,
      });
      if (!res.success) {
        setAccessModalError(
          res.error ||
            (language === 'ar' ? 'فشل تحديث الصلاحيات.' : 'Échec de la mise à jour des droits d\'accès.')
        );
        return;
      }
      if (res.user) {
        StorageRepository.updateUserAccount(res.user);
        setUsers((prev) => prev.map((u) => (u.id === res.user!.id ? res.user! : u)));
      } else {
        await refreshList();
      }
      setSuccess(
        language === 'ar'
          ? `تم تحديث صلاحيات "@${permissionsModalUser.username}" بنجاح.`
          : `Droits d'accès mis à jour pour "@${permissionsModalUser.username}".`
      );
      setPermissionsModalUser(null);
    } catch (err: any) {
      setAccessModalError(err?.message || 'Erreur lors de la mise à jour.');
    } finally {
      setIsSavingAccess(false);
    }
  };

  const handleRevokeDevice = async (device: ClinicDevice) => {
    if (!session?.token || !canRevokeDevice) return;
    const confirmMsg = language === 'ar'
      ? `هل تريد بالتأكيد إلغاء ترخيص الجهاز "${device.deviceName || device.deviceId}"؟ لن يتمكن هذا الجهاز من الوصول إلى بيانات العيادة.`
      : `Voulez-vous vraiment révoquer l'appareil "${device.deviceName || device.deviceId}" ? Il ne pourra plus accéder aux données du cabinet.`;
    if (!window.confirm(confirmMsg)) return;

    setError(null);
    setSuccess(null);
    try {
      const res = await AuthService.revokeClinicDevice(session.token, device.deviceId);
      if (!res.success) {
        setError(res.error || (language === 'ar' ? 'فشل إلغاء ترخيص الجهاز.' : 'Échec de la révocation de l\'appareil.'));
        return;
      }
      setSuccess(
        language === 'ar'
          ? `تم إلغاء ترخيص الجهاز "${device.deviceName || device.deviceId}".`
          : `L'appareil "${device.deviceName || device.deviceId}" a été révoqué avec succès.`
      );
      loadDevices();
    } catch (err: any) {
      setError(err?.message || (language === 'ar' ? 'حدث خطأ أثناء إلغاء ترخيص الجهاز.' : 'Erreur lors de la révocation de l\'appareil.'));
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateUser) return;
    setError(null);
    setSuccess(null);

    if (!username.trim() || !fullName.trim()) {
      setError(t('users.errUserFullNameReq', "Le nom d'utilisateur et le nom complet sont requis."));
      return;
    }

    if (!password || password.length < 10) {
      setError(t('users.errPass10Char', 'Le mot de passe doit comporter au moins 10 caractères.'));
      return;
    }

    if (password !== confirmPassword) {
      setError(t('users.errPassMismatch', 'Les mots de passe ne correspondent pas.'));
      return;
    }

    setIsSubmitting(true);

    try {
      const cleanUsername = username.trim().toLowerCase();
      const cleanFullName = fullName.trim();

      const res = await AuthService.createUserAccount(
        session?.token || '',
        {
          username: cleanUsername,
          displayName: cleanFullName,
          role,
        },
        password
      );

      if (!res.success) {
        setError(res.error || (language === 'ar' ? 'فشل إنشاء الحساب.' : 'Échec de création du compte.'));
        setIsSubmitting(false);
        return;
      }

      const createdUser: UserAccount = res.user || {
        id: `usr-${Date.now()}`,
        username: cleanUsername,
        displayName: cleanFullName,
        role,
        isActive: true,
        createdAt: new Date().toISOString(),
      };

      // Immediately synchronize renderer cache so the user appears at once
      StorageRepository.addUserAccount(createdUser);
      setUsers((prev) => {
        const withoutNew = prev.filter((u) => u.id !== createdUser.id && u.username.toLowerCase() !== cleanUsername);
        return [...withoutNew, createdUser];
      });

      setSuccess(
        language === 'ar'
          ? `تم إنشاء المستخدم "@${cleanUsername}" بنجاح.`
          : `Utilisateur "@${cleanUsername}" créé avec succès.`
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
    if (!canToggleActive) return;
    setError(null);
    setSuccess(null);

    const newActive = !user.isActive;

    if (!newActive && session?.userId && user.id === session.userId) {
      setError(language === 'ar' ? 'لا يمكنك تعطيل حسابك الشخصي.' : 'Vous ne pouvez pas désactiver votre propre compte.');
      return;
    }

    if (!newActive && user.isClinicOwner) {
      setError(language === 'ar' ? 'لا يمكن تعطيل حساب مالك العيادة.' : 'Le compte propriétaire du cabinet ne peut pas être désactivé.');
      return;
    }

    if (!newActive && user.role === 'ADMIN') {
      if (activeAdminsCount <= 1) {
        setError(language === 'ar' ? 'لا يمكن تعطيل المشرف النشط الوحيد في العيادة.' : 'Impossible de désactiver le dernier administrateur actif du cabinet.');
        return;
      }
    }

    const res = await AuthService.toggleUserActiveStatus(session?.token || '', user.id, newActive);
    if (!res.success) {
      setError(res.error || (language === 'ar' ? 'تعذر تعديل حالة المستخدم.' : 'Impossible de modifier le statut de l\'utilisateur.'));
      return;
    }

    const updatedUser = { ...user, isActive: newActive };
    StorageRepository.updateUserAccount(updatedUser);
    setUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));
    setSuccess(
      newActive
        ? (language === 'ar' ? `تم تفعيل الحساب "@${user.username}".` : `Compte "@${user.username}" réactivé.`)
        : (language === 'ar' ? `تم تعطيل الحساب "@${user.username}".` : `Compte "@${user.username}" désactivé.`)
    );
  };

  const handleDelete = async (user: UserAccount) => {
    if (!canDeleteUser) return;
    setError(null);
    setSuccess(null);

    if (session?.userId && user.id === session.userId) {
      setError(language === 'ar' ? 'لا يمكنك حذف حسابك الشخصي.' : 'Vous ne pouvez pas supprimer votre propre compte.');
      return;
    }

    if (user.isClinicOwner) {
      setError(language === 'ar' ? 'لا يمكن حذف حساب مالك العيادة.' : 'Le compte fondateur (propriétaire) du cabinet ne peut pas être supprimé.');
      return;
    }

    if (user.role === 'ADMIN') {
      if (activeAdminsCount <= 1) {
        setError(t('users.errSoleAdmin', 'Impossible de supprimer le dernier administrateur actif du cabinet.'));
        return;
      }
    }

    if (!window.confirm(language === 'ar' ? `هل تريد حذف الحساب "@${user.username}" نهائياً؟` : `Voulez-vous vraiment supprimer le compte "@${user.username}" ?`)) {
      return;
    }

    const res = await AuthService.deleteUserAccount(session?.token || '', user.id);
    if (!res.success) {
      setError(res.error || (language === 'ar' ? 'تعذر حذف هذا المستخدم.' : 'Impossible de supprimer cet utilisateur.'));
      return;
    }

    StorageRepository.removeUserAccount(user.id);
    setUsers((prev) => prev.filter((u) => u.id !== user.id));
    setSuccess(language === 'ar' ? `تم حذف الحساب "@${user.username}".` : `Compte "@${user.username}" supprimé avec succès.`);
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

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.trim().toLowerCase();
    const displayName = (u.displayName || u.fullName || '').toLowerCase();
    const username = (u.username || '').toLowerCase();
    const matchesQuery = !q || username.includes(q) || displayName.includes(q);

    const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;

    const matchesStatus =
      statusFilter === 'ALL' ||
      (statusFilter === 'ACTIVE' && u.isActive) ||
      (statusFilter === 'INACTIVE' && !u.isActive);

    return matchesQuery && matchesRole && matchesStatus;
  });

  if (isSoloEdition) {
    return (
      <div dir={dir} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3 max-w-xl mx-auto">
        <LockIcon className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('edition.soloUsersBlockedTitle', 'Gestion multi-utilisateurs réservée à MediFlow DZ CLINIC')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {t(
            'edition.soloUsersBlockedDesc',
            'Votre licence active est MediFlow DZ SOLO (édition mono-utilisateur). La gestion des appareils autorisés reste disponible dans Paramètres → Sécurité.'
          )}
        </p>
      </div>
    );
  }

  if (!canViewUsers && !canViewDevices) {
    return (
      <div dir={dir} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
        <LockIcon className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {language === 'ar' ? 'الوصول مقيد' : 'Accès restreint'}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {language === 'ar'
            ? 'ليس لديك صلاحية لإدارة المستخدمين أو الأجهزة.'
            : "Vous n'avez pas la permission requise pour consulter les comptes utilisateurs."}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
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

        {canCreateUser && (
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            {t('users.new', 'Nouvel utilisateur')}
          </button>
        )}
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
                  dir="ltr"
                  placeholder={t('users.usernamePlaceholder', 'ex: secretaire1, dr_karim')}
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
                  placeholder={t('users.fullNamePlaceholder', 'ex: Amina Larbi')}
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

      {/* Navigation Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-2">
        {canViewUsers && (
          <button
            type="button"
            onClick={() => setActiveTab('USERS')}
            className={`flex items-center gap-2 pb-3 px-3 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'USERS'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <UsersIcon className="w-4 h-4" />
            <span>{language === 'ar' ? 'حسابات المستخدمين' : 'Comptes Utilisateurs'}</span>
            <span className="ms-1 px-1.5 py-0.5 rounded-full text-2xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
              {users.length}
            </span>
          </button>
        )}

        {canViewDevices && (
          <button
            type="button"
            onClick={() => setActiveTab('DEVICES')}
            className={`flex items-center gap-2 pb-3 px-3 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'DEVICES'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Laptop className="w-4 h-4" />
            <span>{language === 'ar' ? 'الأجهزة المصرح بها' : 'Appareils Connectés'}</span>
            <span className="ms-1 px-1.5 py-0.5 rounded-full text-2xs bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-400 font-bold">
              {devices.filter((d) => d.status === 'active').length || devices.length}
            </span>
          </button>
        )}
      </div>

      {activeTab === 'USERS' && canViewUsers ? (
        <>
          {/* Search & Filter Toolbar */}
          <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              {/* Search Input */}
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={language === 'ar' ? 'البحث بالاسم أو اسم المستخدم...' : 'Rechercher par nom ou identifiant...'}
                  className="w-full ps-9 pe-8 py-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Role Filter */}
              <div className="flex items-center gap-2">
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as any)}
                  className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">{language === 'ar' ? 'جميع الرتب' : 'Tous les rôles'}</option>
                  <option value="ADMIN">{t('users.roleAdmin', 'Administrateur')}</option>
                  <option value="DOCTOR">{t('users.roleDoctor', 'Médecin')}</option>
                  <option value="SECRETARY">{t('users.roleSecretary', 'Secrétariat')}</option>
                </select>

                {/* Status Filter */}
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">{language === 'ar' ? 'جميع الحالات' : 'Tous les statuts'}</option>
                  <option value="ACTIVE">{t('users.statusActive', 'Actif')}</option>
                  <option value="INACTIVE">{t('users.statusInactive', 'Désactivé')}</option>
                </select>
              </div>
            </div>

            {/* Counter and Refresh Button */}
            <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {language === 'ar'
                  ? `${filteredUsers.length} من ${users.length} مستخدم`
                  : `${filteredUsers.length} sur ${users.length} utilisateur${users.length > 1 ? 's' : ''}`}
              </span>
              <button
                type="button"
                onClick={refreshList}
                title={language === 'ar' ? 'تحديث القائمة' : 'Actualiser la liste'}
                className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Users Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 text-start">{t('users.colUser', 'Utilisateur')}</th>
                  <th className="py-3 px-4 text-start">{t('users.colUsername', 'Identifiant')}</th>
                  <th className="py-3 px-4 text-start">{t('users.colRole', 'Rôle')}</th>
                  <th className="py-3 px-4 text-start">{t('users.colStatus', 'Statut')}</th>
                  <th className="py-3 px-4 text-start">{t('users.colLastLogin', 'Dernière connexion')}</th>
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400 dark:text-slate-500">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <ShieldCheck className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                        <p className="font-medium text-xs">
                          {users.length === 0
                            ? (language === 'ar' ? 'لا يوجد مستخدمون حالياً.' : 'Aucun utilisateur enregistré.')
                            : (language === 'ar' ? 'لا توجد نتائج تطابق معايير البحث.' : 'Aucun utilisateur ne correspond à vos filtres.')}
                        </p>
                        {users.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery('');
                              setRoleFilter('ALL');
                              setStatusFilter('ALL');
                            }}
                            className="text-2xs text-blue-600 hover:underline font-semibold"
                          >
                            {language === 'ar' ? 'إعادة ضبط الفلاتر' : 'Réinitialiser les filtres'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((user) => {
                    const isSelf = Boolean(session?.userId && user.id === session.userId);
                    const isOwner = Boolean(user.isClinicOwner);
                    const isSoleActiveAdmin =
                      user.role === 'ADMIN' && user.isActive && activeAdminsCount <= 1;
                    const cannotDeactivate = isSelf || isOwner || isSoleActiveAdmin;
                    const cannotDelete = isSelf || isOwner || isSoleActiveAdmin;
                    const hasCustom = hasCustomPermissionOverrides(user);

                    return (
                      <tr key={user.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{user.displayName || user.fullName}</span>
                            {isOwner && (
                              <span
                                title={language === 'ar' ? 'مالك العيادة' : 'Fondateur / Propriétaire du cabinet'}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-[10px] font-bold"
                              >
                                <Crown className="w-3 h-3" />
                                {language === 'ar' ? 'المالك' : 'Propriétaire'}
                              </span>
                            )}
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-semibold">
                                {language === 'ar' ? 'أنت' : 'Vous'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                          <span dir="ltr">@{user.username}</span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`px-2 py-0.5 rounded-md font-semibold text-2xs border ${
                              user.role === 'DOCTOR'
                                ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
                                : user.role === 'ADMIN'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                : 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800'
                            }`}>
                              {user.role === 'DOCTOR' ? t('users.roleDoctor', 'Médecin') : user.role === 'ADMIN' ? t('users.roleAdmin', 'Administrateur') : t('users.roleSecretary', 'Secrétariat')}
                            </span>
                            {hasCustom && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                                {language === 'ar' ? 'صلاحيات مخصصة' : 'Permissions personnalisées'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            disabled={!canToggleActive || (user.isActive && cannotDeactivate)}
                            onClick={() => handleToggleActive(user)}
                            title={
                              user.isActive && cannotDeactivate
                                ? (language === 'ar' ? 'حساب محمي لا يمكن تعطيله' : 'Compte protégé : désactivation bloquée')
                                : undefined
                            }
                            className={`px-2 py-0.5 rounded-md font-semibold text-2xs transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                              user.isActive
                                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-900'
                                : 'bg-slate-200 dark:bg-slate-700 text-slate-500 hover:bg-slate-300 dark:hover:bg-slate-600'
                            }`}
                          >
                            {user.isActive ? t('users.statusActive', 'Actif') : t('users.statusInactive', 'Désactivé')}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-slate-500">
                          <span dir="ltr">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : t('common.notAvailable', 'N/A')}</span>
                        </td>
                        <td className="py-3 px-4 text-end flex items-center justify-end gap-1">
                          {(canManagePermissions || canChangeRole) && (
                            <button
                              type="button"
                              data-testid={`manage-permissions-${user.username}`}
                              onClick={() => handleOpenAccessModal(user)}
                              title={language === 'ar' ? 'تعديل الدور والصلاحيات' : 'Rôle & Permissions'}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              <span className="hidden lg:inline">{language === 'ar' ? 'الصلاحيات' : 'Droits'}</span>
                            </button>
                          )}
                          {canResetPassword && (
                            <button
                              type="button"
                              onClick={() => handleOpenResetEmployee(user)}
                              title={t('users.tipResetPassword', 'Réinitialiser le mot de passe')}
                              className="p-1 text-slate-400 hover:text-blue-600 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                          )}
                          {(canResetPassword || isSelf) && (
                            <button
                              type="button"
                              onClick={() => setChangePasswordUser(user)}
                              title={t('users.tipChangePassword', 'Changer le mot de passe')}
                              className="p-1 text-slate-400 hover:text-amber-600 transition-colors cursor-pointer"
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>
                          )}
                          {canDeleteUser && (
                            <>
                              <button
                                type="button"
                                disabled={cannotDelete}
                                onClick={() => setUserToArchive(user)}
                                title={cannotDelete ? (language === 'ar' ? 'حساب محمي' : 'Compte protégé') : t('users.tipArchiveUser', "Archiver l'utilisateur")}
                                className="p-1 text-slate-400 hover:text-amber-600 transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Archive className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={cannotDelete}
                                onClick={() => handleDelete(user)}
                                title={cannotDelete ? (language === 'ar' ? 'حساب محمي' : 'Compte protégé') : t('users.tipDeleteUser', "Supprimer l'utilisateur")}
                                className="p-1 text-slate-400 hover:text-rose-600 transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        /* Connected Devices Tab */
        <div className="space-y-4">
          <div className="p-4 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-blue-950 dark:text-blue-100">
            <div className="flex items-start gap-3">
              <Laptop className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  {language === 'ar'
                    ? 'رخصة عيادة واحدة — أجهزة متعددة ومستخدمون متعددون'
                    : 'Licence Clinique Unique — Multi-Postes & Multi-Utilisateurs'}
                </p>
                <p className="text-slate-600 dark:text-slate-300 text-2xs mt-0.5">
                  {language === 'ar'
                    ? 'جميع الأجهزة المصرح بها تعمل على نفس رخصة العيادة وتشارك قاعدة البيانات الطبية بشكل موحد. يمكن للمشرف مراقبة الأجهزة أو إلغاء ترخيص أي جهاز في أي وقت.'
                    : 'Tous les ordinateurs autorisés utilisent la même licence clinique et accèdent à la base de données médicale partagée. L\'administrateur peut révoquer l\'accès d\'un poste à tout moment.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadDevices}
              disabled={loadingDevices}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-300 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-semibold text-2xs shrink-0 self-start sm:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingDevices ? 'animate-spin' : ''}`} />
              <span>{language === 'ar' ? 'تحديث الأجهزة' : 'Actualiser'}</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 text-start">{language === 'ar' ? 'اسم الجهاز' : 'Poste / Appareil'}</th>
                  <th className="py-3 px-4 text-start">{language === 'ar' ? 'الموظف المرتبط' : 'Employé assigné'}</th>
                  <th className="py-3 px-4 text-start">{language === 'ar' ? 'معرّف الجهاز (Hardware ID)' : 'Identifiant Matériel'}</th>
                  <th className="py-3 px-4 text-start">{language === 'ar' ? 'تاريخ الترخيص' : 'Date d\'autorisation'}</th>
                  <th className="py-3 px-4 text-start">{language === 'ar' ? 'آخر نشاط' : 'Dernière activité'}</th>
                  <th className="py-3 px-4 text-start">{language === 'ar' ? 'الحالة' : 'Statut'}</th>
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {devices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400 dark:text-slate-500">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <Laptop className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                        <p className="font-medium text-xs">
                          {language === 'ar' ? 'لا توجد أجهزة مسجلة حالياً.' : 'Aucun appareil enregistré actuellement.'}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  devices.map((device) => {
                    const isRevoked = device.status === 'revoked';
                    const employeeLabel = device.lastUserDisplayName || device.lastUsername || null;
                    return (
                      <tr key={device.id || device.deviceId} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <Laptop className={`w-4 h-4 ${isRevoked ? 'text-rose-500' : 'text-blue-600'}`} />
                          <span>{device.deviceName || (language === 'ar' ? 'محطة عمل' : 'Poste de travail')}</span>
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-200">
                          {employeeLabel ? (
                            <div className="flex flex-col">
                              <span className="font-semibold text-xs">{employeeLabel}</span>
                              {device.lastUsername && device.lastUserDisplayName && (
                                <span dir="ltr" className="text-2xs font-mono text-slate-400">
                                  @{device.lastUsername}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 text-2xs">
                          <span dir="ltr">{device.deviceId}</span>
                        </td>
                        <td className="py-3 px-4 text-slate-500">
                          <span dir="ltr">{device.registeredAt ? formatDateTime(device.registeredAt) : t('common.notAvailable', 'N/A')}</span>
                        </td>
                        <td className="py-3 px-4 text-slate-500">
                          <span dir="ltr">{device.lastActivityAt ? formatDateTime(device.lastActivityAt) : t('common.notAvailable', 'N/A')}</span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded-md font-semibold text-2xs border ${
                            isRevoked
                              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                          }`}>
                            {isRevoked
                              ? (language === 'ar' ? 'ملغى / محظور' : 'Révoqué')
                              : (language === 'ar' ? 'مصرح به' : 'Actif')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-end">
                          {!isRevoked ? (
                            canRevokeDevice ? (
                              <button
                                type="button"
                                onClick={() => handleRevokeDevice(device)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-2xs font-semibold transition-colors cursor-pointer"
                                title={language === 'ar' ? 'إلغاء ترخيص هذا الجهاز' : 'Révoquer ce poste'}
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>{language === 'ar' ? 'إلغاء الترخيص' : 'Révoquer'}</span>
                              </button>
                            ) : (
                              <span className="text-slate-400 text-2xs">
                                {language === 'ar' ? 'عرض فقط' : 'Lecture seule'}
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400 text-2xs italic">
                              {language === 'ar' ? 'تم إلغاء الترخيص' : 'Accès révoqué'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
                      className="w-full px-3 py-2.5 pe-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword(!showAdminPassword)}
                      className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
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
                      {t('users.tempPasswordAssignedFor', 'Ce mot de passe temporaire a été configuré pour')}{' '}
                      <strong dir="ltr">@{resetEmployeeUser.username}</strong>.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-2xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    {t('users.tempPasswordLabel', 'Mot de passe temporaire (Usage unique)')}
                  </label>
                  <div className="flex items-center gap-2">
                    <div dir="ltr" className="flex-1 px-4 py-3 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-mono text-base font-bold tracking-wider text-slate-900 dark:text-white select-all">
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

      {userToArchive && canDeleteUser && (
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

      {/* Role & Granular Permissions Matrix Modal */}
      {permissionsModalUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveUserAccess}
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                  <Sliders className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                    {language === 'ar' ? 'إدارة الدور والصلاحيات' : 'Rôle & Permissions granulaires'} — {permissionsModalUser.displayName || permissionsModalUser.fullName}
                  </h3>
                  <p className="text-2xs text-slate-500 font-mono" dir="ltr">
                    @{permissionsModalUser.username}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPermissionsModalUser(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {accessModalError && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{accessModalError}</span>
                </div>
              )}

              {/* Role Assignment */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    {language === 'ar' ? 'الدور الأساسي في العيادة' : 'Rôle principal dans le cabinet'}
                  </label>
                  <p className="text-2xs text-slate-500">
                    {language === 'ar'
                      ? 'يحدد الصلاحيات الافتراضية قبل التخصيص.'
                      : 'Détermine le socle de permissions par défaut avant toute personnalisation.'}
                  </p>
                </div>

                {(() => {
                  const isSelfTarget = Boolean(session?.userId && permissionsModalUser.id === session.userId);
                  const isOwnerTarget = Boolean(permissionsModalUser.isClinicOwner);
                  const isSoleAdminTarget =
                    permissionsModalUser.role === 'ADMIN' && permissionsModalUser.isActive && activeAdminsCount <= 1;
                  const roleChangeBlocked = !canChangeRole || isSelfTarget || isOwnerTarget || isSoleAdminTarget;

                  return (
                    <select
                      value={editAccessRole}
                      disabled={roleChangeBlocked}
                      onChange={(e) => setEditAccessRole(e.target.value as UserRole)}
                      className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60"
                    >
                      <option value="SECRETARY">{t('users.roleSecretary', 'Secrétariat')}</option>
                      <option value="DOCTOR">{t('users.roleDoctor', 'Médecin')}</option>
                      <option value="ADMIN">{t('users.roleAdmin', 'Administrateur')}</option>
                    </select>
                  );
                })()}
              </div>

              {canManagePermissions && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {language === 'ar' ? 'مصفوفة الصلاحيات الدقيقة' : 'Matrice détaillée des permissions'}
                    </span>
                    <button
                      type="button"
                      onClick={handleResetAccessOverrides}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-2xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{language === 'ar' ? 'استعادة افتراضي الدور' : 'Réinitialiser aux droits par défaut du rôle'}</span>
                    </button>
                  </div>

                  {(() => {
                    const effectivePreview = resolveEffectivePermissions(editAccessRole, editAccessOverrides);
                    const defaultsForRole = ROLE_DEFAULT_PERMISSIONS[editAccessRole];
                    const adminLockedKeys = new Set<Permission>([
                      'users.view',
                      'users.change_role',
                      'users.manage_permissions',
                      'settings.view',
                    ]);

                    return PERMISSION_GROUPS.map((group) => (
                      <div
                        key={group.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                      >
                        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200">
                          {language === 'ar' ? group.labelAr : group.labelFr}
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {group.permissions.map((perm) => {
                            const checked = Boolean(effectivePreview[perm.key]);
                            const isOverride = defaultsForRole[perm.key] !== checked;
                            const isAdminLocked = editAccessRole === 'ADMIN' && adminLockedKeys.has(perm.key);

                            return (
                              <label
                                key={perm.key}
                                className={`px-4 py-2.5 flex items-center justify-between gap-3 text-xs ${
                                  isAdminLocked ? 'opacity-70 cursor-not-allowed' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-slate-700 dark:text-slate-200 font-medium">
                                    {language === 'ar' ? perm.labelAr : perm.labelFr}
                                  </span>
                                  {perm.sensitive && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                                      {language === 'ar' ? 'حساس' : 'Sensible'}
                                    </span>
                                  )}
                                  {isOverride && (
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                                      {language === 'ar' ? 'مخصص' : 'Modifié'}
                                    </span>
                                  )}
                                </div>
                                <input
                                  type="checkbox"
                                  disabled={isAdminLocked}
                                  checked={checked}
                                  onChange={() => handleTogglePermissionKey(perm.key)}
                                  className="w-4 h-4 accent-indigo-600 rounded shrink-0"
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSavingAccess}
                onClick={() => setPermissionsModalUser(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                {t('common.cancel', 'Annuler')}
              </button>
              <button
                type="submit"
                disabled={isSavingAccess}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {isSavingAccess ? t('common.loading', 'Enregistrement...') : t('common.save', 'Enregistrer les droits')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
