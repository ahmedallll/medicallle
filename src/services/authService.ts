/**
 * MediFlow DZ — Client Authentication Service
 * Unified authentication interface bridging Electron IPC and Web Browser fallback.
 */

import { UserRole, UserAccount, PaperSize, PermissionMap, ProductEdition } from '../types';
import { StorageRepository } from './storage';
import { resolveEffectivePermissions, isValidRole, sanitizePermissionOverrides } from './permissions';
import { normalizeProductEdition, getEditionCommercialName } from '../config/brand';

export interface UserSession {
  token: string;
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  permissions?: PermissionMap;
  effectivePermissions?: Record<string, boolean>;
  clinicEdition?: ProductEdition;
  editionName?: string;
  isClinicOwner?: boolean;
  isLocked: boolean;
  lastActivityAt: string;
}

export interface SetupStatusResult {
  isInitialized: boolean;
  isSetupComplete: boolean;
  userCount: number;
  adminCount?: number;
  credCount?: number;
  clinicCount?: number;
  hasValidSettings?: boolean;
  hasValidLicenseClinicMatch?: boolean;
  missingRequirements?: string[];
  error?: string;
}

export interface CabinetSetupPayload {
  clinic: {
    clinicName: string;
    doctorName: string;
    specialty?: string;
    orderNumber?: string;
    phone?: string;
    email?: string;
    address?: string;
    wilaya?: string;
    logo?: string;
    licenseKey?: string;
    prescriptionPaperSize?: PaperSize;
    medicalDocumentPaperSize?: PaperSize;
  };
  admin: {
    username: string;
    fullName: string;
    password: string;
  };
  licenseKey?: string;
  deviceId?: string;
  deviceName?: string;
  setupAuthorizationToken?: string;
  resumePendingRemoteSetup?: boolean;
}

export interface AuthOperationResult<T = void> {
  success: boolean;
  session?: UserSession;
  user?: UserAccount;
  error?: string;
  stage?: string;
  code?: string;
  partialRemoteSuccess?: boolean;
  remoteClinicCreated?: boolean;
  resumedFromRemoteCheckpoint?: boolean;
  token?: string;
  temporaryToken?: string;
  mustChangePassword?: boolean;
  emergencyRecoveryCode?: string;
  recoveryCode?: string;
  newRecoveryCode?: string;
  temporaryPassword?: string;
  employeeUsername?: string;
  message?: string;
  logs?: any[];
  isConfigured?: boolean;
  hasActiveCode?: boolean;
  createdAt?: string | null;
  isRevoked?: boolean;
  clinic?: any;
  licenseData?: any;
  databaseData?: any;
}

const WEB_AUTH_STORAGE_KEY = 'mediflow_web_auth_session_v1';
const WEB_USERS_CREDENTIALS_KEY = 'mediflow_web_users_credentials_v1';
const WEB_ADMIN_RECOVERY_CODES_KEY = 'mediflow_web_admin_recovery_codes_v1';
const WEB_EMAIL_RECOVERY_TOKENS_KEY = 'mediflow_web_email_recovery_tokens_v1';
const WEB_AUTH_AUDIT_LOG_KEY = 'mediflow_web_auth_audit_log_v1';

function generateBrowserEmergencyCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const arr = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < 16; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  let s = '';
  for (let i = 0; i < 16; i++) {
    s += chars[arr[i] % chars.length];
  }
  return `MFDZ-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}

function generateBrowserTemporaryPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const arr = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < 12; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  const pwd = [
    upper[arr[0] % upper.length],
    lower[arr[1] % lower.length],
    digits[arr[2] % digits.length],
    symbols[arr[3] % symbols.length],
  ];
  for (let i = 4; i < 12; i++) {
    pwd.push(all[arr[i] % all.length]);
  }
  for (let i = pwd.length - 1; i > 0; i--) {
    const j = arr[i] % (i + 1);
    [pwd[i], pwd[j]] = [pwd[j], pwd[i]];
  }
  return pwd.join('');
}

function logBrowserAuditEvent(eventType: string, userId?: string, targetUserId?: string, details?: string) {
  try {
    const existing = JSON.parse(localStorage.getItem(WEB_AUTH_AUDIT_LOG_KEY) || '[]');
    existing.unshift({
      id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      event_type: eventType,
      user_id: userId || null,
      target_user_id: targetUserId || null,
      details: details || null,
      ip_or_source: 'web_browser',
      created_at: new Date().toISOString(),
    });
    localStorage.setItem(WEB_AUTH_AUDIT_LOG_KEY, JSON.stringify(existing.slice(0, 200)));
  } catch {}
}

function getActiveWebEdition(): ProductEdition {
  try {
    const rawLic = localStorage.getItem('techdesk_web_license_config');
    if (rawLic) {
      const parsedLic = JSON.parse(rawLic);
      if (parsedLic?.edition) {
        return normalizeProductEdition(parsedLic.edition);
      }
    }
  } catch {}
  try {
    const settings = StorageRepository.getSettings();
    if (settings?.edition) {
      return normalizeProductEdition(settings.edition);
    }
  } catch {}
  return 'MULTI_USER';
}

export class AuthService {
  public static get isElectron(): boolean {
    return Boolean(typeof window !== 'undefined' && (window as any).electronAPI?.isElectron);
  }

  /**
   * Check whether first-run setup is required
   */
  public static async checkSetupStatus(): Promise<SetupStatusResult> {
    if (this.isElectron) {
      try {
        const res = await (window as any).electronAPI.checkSetupStatus();
        return {
          isInitialized: res?.isInitialized ?? false,
          isSetupComplete: res?.isSetupComplete ?? false,
          userCount: res?.userCount ?? 0,
          adminCount: res?.adminCount,
          credCount: res?.credCount,
          clinicCount: res?.clinicCount,
          hasValidSettings: res?.hasValidSettings,
          hasValidLicenseClinicMatch: res?.hasValidLicenseClinicMatch,
          missingRequirements: res?.missingRequirements,
          error: res?.error,
        };
      } catch (err: any) {
        return {
          isInitialized: false,
          isSetupComplete: false,
          userCount: 0,
          missingRequirements: ['IPC_ERROR'],
          error: err?.message || 'Erreur lors de la vérification de configuration.',
        };
      }
    }

    // Web Browser Demo Mode: Check if web session / credentials exist in localStorage
    try {
      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const isComplete = Boolean(credsStr && JSON.parse(credsStr).length > 0);
      return { isInitialized: true, isSetupComplete: isComplete, userCount: isComplete ? 1 : 0 };
    } catch {
      return { isInitialized: true, isSetupComplete: false, userCount: 0 };
    }
  }

  /**
   * Complete First-Run Cabinet & Administrator Setup
   */
  public static async setupInitialCabinet(payload: CabinetSetupPayload): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.setupInitialCabinet(payload);
    }

    // Web Browser Mode
    try {
      const now = new Date().toISOString();
      const clinicPayload = payload.clinic || ({} as CabinetSetupPayload['clinic']);
      const existingSettings = StorageRepository.getSettings();
      const activeEdition = getActiveWebEdition();
      const activeEditionName = getEditionCommercialName(activeEdition);
      const updatedSettings = {
        ...existingSettings,
        clinicName: (clinicPayload.clinicName || existingSettings.clinicName || '').trim(),
        doctorName: (clinicPayload.doctorName || existingSettings.doctorName || '').trim(),
        specialty: (clinicPayload.specialty || existingSettings.specialty || 'Médecine Générale').trim(),
        orderNumber: (clinicPayload.orderNumber ?? existingSettings.orderNumber ?? '').trim(),
        licenseNumber: (clinicPayload.orderNumber ?? existingSettings.licenseNumber ?? '').trim(),
        phone: (clinicPayload.phone ?? existingSettings.phone ?? '').trim(),
        email: (clinicPayload.email ?? existingSettings.email ?? '').trim(),
        address: (clinicPayload.address ?? existingSettings.address ?? '').trim(),
        wilaya: (clinicPayload.wilaya ?? existingSettings.wilaya ?? '').trim(),
        edition: activeEdition,
        editionName: activeEditionName,
        prescriptionPaperSize:
          clinicPayload.prescriptionPaperSize === 'A4' || clinicPayload.prescriptionPaperSize === 'A5'
            ? clinicPayload.prescriptionPaperSize
            : existingSettings.prescriptionPaperSize === 'A4' || existingSettings.prescriptionPaperSize === 'A5'
            ? existingSettings.prescriptionPaperSize
            : ('A5' as PaperSize),
        medicalDocumentPaperSize:
          clinicPayload.medicalDocumentPaperSize === 'A4' || clinicPayload.medicalDocumentPaperSize === 'A5'
            ? clinicPayload.medicalDocumentPaperSize
            : existingSettings.medicalDocumentPaperSize === 'A4' || existingSettings.medicalDocumentPaperSize === 'A5'
            ? existingSettings.medicalDocumentPaperSize
            : ('A4' as PaperSize),
        ...(clinicPayload.logo ? { logo: clinicPayload.logo } : {}),
      };

      await StorageRepository.saveSettings(updatedSettings);

      const activeKey = (payload.licenseKey || clinicPayload.licenseKey || '').trim().toUpperCase();
      if (activeKey) {
        try {
          const registry = JSON.parse(localStorage.getItem('techdesk_web_clinic_registry') || '{}');
          registry[activeKey] = {
            id: `cln-${Date.now()}`,
            licenseKey: activeKey,
            edition: activeEdition,
            editionName: activeEditionName,
            clinicName: updatedSettings.clinicName,
            doctorName: updatedSettings.doctorName,
            specialty: updatedSettings.specialty,
            orderNumber: updatedSettings.orderNumber,
            phone: updatedSettings.phone,
            email: updatedSettings.email,
            address: updatedSettings.address,
            wilaya: updatedSettings.wilaya,
            logo: updatedSettings.logo,
            prescriptionPaperSize: updatedSettings.prescriptionPaperSize,
            medicalDocumentPaperSize: updatedSettings.medicalDocumentPaperSize,
            updatedAt: now,
          };
          localStorage.setItem('techdesk_web_clinic_registry', JSON.stringify(registry));
        } catch {}
      }

      const adminEffective = resolveEffectivePermissions('ADMIN', {}, { clinicEdition: activeEdition });
      const adminUser: UserAccount = {
        id: `usr-admin-${Date.now()}`,
        username: payload.admin.username.trim().toLowerCase(),
        displayName: payload.admin.fullName.trim(),
        role: 'ADMIN',
        permissions: {},
        effectivePermissions: adminEffective,
        isClinicOwner: true,
        isActive: true,
        createdAt: now,
      };

      const credentials = [
        {
          userId: adminUser.id,
          username: adminUser.username,
          displayName: adminUser.displayName,
          role: 'ADMIN',
          permissions: {},
          isClinicOwner: true,
          isActive: true,
          createdAt: now,
          password: payload.admin.password, // In browser demo mode
        },
      ];

      localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(credentials));

      const session: UserSession = {
        token: `sess_web_${Date.now()}`,
        userId: adminUser.id,
        username: adminUser.username,
        displayName: adminUser.displayName,
        role: 'ADMIN',
        permissions: {},
        effectivePermissions: adminEffective,
        clinicEdition: activeEdition,
        editionName: activeEditionName,
        isClinicOwner: true,
        isLocked: false,
        lastActivityAt: now,
      };

      // Generate browser emergency recovery code
      const emergencyRecoveryCode = generateBrowserEmergencyCode();
      const recoveryCodes = [
        {
          id: `arc-${Date.now()}`,
          code: emergencyRecoveryCode,
          isConsumed: false,
          createdAt: now,
        },
      ];
      localStorage.setItem(WEB_ADMIN_RECOVERY_CODES_KEY, JSON.stringify(recoveryCodes));
      logBrowserAuditEvent('RECOVERY_CODE_GENERATED', adminUser.id, adminUser.id, 'Code d\'urgence généré à l\'installation');

      return {
        success: true,
        session,
        user: adminUser,
        emergencyRecoveryCode,
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur d\'initialisation web.' };
    }
  }

  /**
   * Login with username and password
   */
  public static async login(username: string, password: string): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.login(username, password);
    }

    // Web Browser Fallback
    try {
      const usernameClean = username.trim().toLowerCase();
      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const credentials: any[] = credsStr ? JSON.parse(credsStr) : [];

      const match = credentials.find((c) => c.username === usernameClean && c.password === password);
      if (!match) {
        return { success: false, error: 'Nom d\'utilisateur ou mot de passe incorrect.' };
      }

      if (match.isActive === false) {
        return { success: false, error: 'Ce compte utilisateur est désactivé.' };
      }

      const activeEdition = getActiveWebEdition();
      if (activeEdition === 'SINGLE_USER' && !match.isClinicOwner) {
        return {
          success: false,
          error: 'Édition MediFlow DZ SOLO : seul le compte propriétaire principal peut se connecter.',
        };
      }

      const mustChange = Boolean(match.mustChangePassword);
      const token = mustChange ? `sess_temp_${Date.now()}` : `sess_web_${Date.now()}`;
      const matchRole: UserRole = isValidRole(match.role) ? match.role : 'SECRETARY';
      const matchPerms = sanitizePermissionOverrides(match.permissions);
      const effectivePerms = resolveEffectivePermissions(matchRole, matchPerms, {
        clinicEdition: activeEdition,
      });
      const session: UserSession = {
        token,
        userId: match.userId,
        username: match.username,
        displayName: match.displayName || match.username,
        role: matchRole,
        permissions: matchPerms,
        effectivePermissions: effectivePerms,
        clinicEdition: activeEdition,
        editionName: getEditionCommercialName(activeEdition),
        isClinicOwner: Boolean(match.isClinicOwner),
        isLocked: false,
        lastActivityAt: new Date().toISOString(),
      };

      if (!mustChange) {
        sessionStorage.setItem(WEB_AUTH_STORAGE_KEY, JSON.stringify(session));
      }

      if (mustChange) {
        return {
          success: true,
          mustChangePassword: true,
          temporaryToken: token,
          token,
          session,
          user: match,
          message: 'Mot de passe temporaire : changement obligatoire.',
        };
      }

      return { success: true, token, session, user: match };
    } catch {
      return { success: false, error: 'Erreur lors de la connexion web.' };
    }
  }

  /**
   * Validate active session token
   */
  public static async validateSession(token: string): Promise<{ valid: boolean; session?: UserSession }> {
    if (this.isElectron) {
      const res = await (window as any).electronAPI.validateSession(token);
      return { valid: Boolean(res?.valid), session: res?.session };
    }

    try {
      const saved = sessionStorage.getItem(WEB_AUTH_STORAGE_KEY);
      if (!saved) return { valid: false };
      const parsed = JSON.parse(saved) as UserSession;
      if (parsed.token === token) {
        return { valid: true, session: parsed };
      }
      return { valid: false };
    } catch {
      return { valid: false };
    }
  }

  /**
   * Logout session
   */
  public static async logout(token: string): Promise<void> {
    if (this.isElectron) {
      await (window as any).electronAPI.logout(token);
      return;
    }
    sessionStorage.removeItem(WEB_AUTH_STORAGE_KEY);
  }

  /**
   * Lock session
   */
  public static async lockSession(token: string): Promise<void> {
    if (this.isElectron) {
      await (window as any).electronAPI.lockSession(token);
      return;
    }
    try {
      const saved = sessionStorage.getItem(WEB_AUTH_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        parsed.isLocked = true;
        sessionStorage.setItem(WEB_AUTH_STORAGE_KEY, JSON.stringify(parsed));
      }
    } catch {}
  }

  /**
   * Unlock session
   */
  public static async unlockSession(token: string, password: string): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.unlockSession(token, password);
    }
    try {
      const saved = sessionStorage.getItem(WEB_AUTH_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        parsed.isLocked = false;
        sessionStorage.setItem(WEB_AUTH_STORAGE_KEY, JSON.stringify(parsed));
        return { success: true };
      }
      return { success: false, error: 'Session non trouvée.' };
    } catch {
      return { success: false, error: 'Erreur de déverrouillage.' };
    }
  }

  /**
   * Create user account (Admin only)
   */
  public static async createUserAccount(
    token: string,
    user: Partial<UserAccount> & { fullName?: string; password?: string },
    password?: string
  ): Promise<{ success: boolean; user?: UserAccount; error?: string }> {
    const effectivePassword = password || user.password;
    const effectiveDisplayName = user.displayName || user.fullName || user.username || '';

    if (this.isElectron) {
      return (window as any).electronAPI.createUserAccount(
        token,
        {
          ...user,
          displayName: effectiveDisplayName,
        },
        effectivePassword
      );
    }

    // Web Browser Mode
    try {
      if (getActiveWebEdition() === 'SINGLE_USER') {
        return {
          success: false,
          error: 'Fonctionnalité réservée à l’édition MediFlow DZ CLINIC (MULTI_USER).',
        };
      }
      if (!user.username?.trim() || !effectiveDisplayName.trim() || !user.role) {
        return { success: false, error: 'Nom d\'utilisateur, nom complet et rôle sont requis.' };
      }
      if (!effectivePassword || effectivePassword.length < 10) {
        return { success: false, error: 'Le mot de passe doit contenir au moins 10 caractères.' };
      }

      const cleanUsername = user.username.trim().toLowerCase();
      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const credentials: any[] = credsStr ? JSON.parse(credsStr) : [];

      if (credentials.some((c) => c.username === cleanUsername)) {
        return { success: false, error: `Le nom d'utilisateur "${cleanUsername}" existe déjà.` };
      }

      const userId = `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const now = new Date().toISOString();

      const cleanRole: UserRole = isValidRole(user.role) ? user.role : 'SECRETARY';
      const cleanPerms = sanitizePermissionOverrides(user.permissions);
      const newUser: UserAccount = {
        id: userId,
        username: cleanUsername,
        displayName: effectiveDisplayName.trim(),
        role: cleanRole,
        permissions: cleanPerms,
        effectivePermissions: resolveEffectivePermissions(cleanRole, cleanPerms),
        isClinicOwner: false,
        isActive: true,
        createdAt: now,
      };

      credentials.push({
        userId,
        username: cleanUsername,
        password: effectivePassword,
        displayName: effectiveDisplayName.trim(),
        role: cleanRole,
        permissions: cleanPerms,
        isClinicOwner: false,
        isActive: true,
        createdAt: now,
      });

      localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(credentials));
      logBrowserAuditEvent('USER_CREATED', undefined, userId, `Compte créé: ${cleanUsername} (${user.role})`);

      return { success: true, user: newUser };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de la création du compte.' };
    }
  }

  /**
   * Change user password
   */
  public static async changeUserPassword(token: string, userId: string, oldPassword?: string, newPassword?: string): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.changeUserPassword(token, { userId, oldPassword, newPassword });
    }

    try {
      if (!newPassword || newPassword.length < 10) {
        return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
      }
      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const credentials: any[] = credsStr ? JSON.parse(credsStr) : [];
      const target = credentials.find((c) => c.userId === userId);
      if (!target) return { success: false, error: 'Utilisateur introuvable.' };

      if (oldPassword && target.password !== oldPassword) {
        return { success: false, error: 'Ancien mot de passe incorrect.' };
      }

      target.password = newPassword;
      target.mustChangePassword = false;
      localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(credentials));
      logBrowserAuditEvent('PASSWORD_CHANGED', undefined, userId, 'Mot de passe modifié');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors du changement de mot de passe.' };
    }
  }

  /**
   * Delete user account
   */
  public static async deleteUserAccount(token: string, userId: string): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.deleteUserAccount(token, userId);
    }

    try {
      if (getActiveWebEdition() === 'SINGLE_USER') {
        return {
          success: false,
          error: 'Fonctionnalité réservée à l’édition MediFlow DZ CLINIC (MULTI_USER).',
        };
      }
      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      let credentials: any[] = credsStr ? JSON.parse(credsStr) : [];

      const target = credentials.find((c) => c.userId === userId);
      if (!target) return { success: false, error: 'Utilisateur introuvable.' };

      const savedSession = sessionStorage.getItem(WEB_AUTH_STORAGE_KEY);
      const currentSess: UserSession | null = savedSession ? JSON.parse(savedSession) : null;
      if (currentSess && currentSess.userId === userId) {
        return { success: false, error: 'Vous ne pouvez pas supprimer votre propre compte.' };
      }
      if (target.isClinicOwner) {
        return { success: false, error: 'Le compte fondateur (propriétaire) du cabinet ne peut pas être supprimé.' };
      }

      if (target.role === 'ADMIN') {
        const activeAdmins = credentials.filter((c) => c.role === 'ADMIN' && c.isActive !== false);
        if (activeAdmins.length <= 1) {
          return { success: false, error: 'Impossible de supprimer le dernier administrateur actif du cabinet.' };
        }
      }

      credentials = credentials.filter((c) => c.userId !== userId);
      localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(credentials));
      logBrowserAuditEvent('USER_DELETED', currentSess?.userId, userId, 'Compte utilisateur supprimé');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de la suppression.' };
    }
  }

  /**
   * Toggle user active status
   */
  public static async toggleUserActiveStatus(token: string, userId: string, isActive: boolean): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.toggleUserActiveStatus(token, userId, isActive);
    }

    try {
      if (getActiveWebEdition() === 'SINGLE_USER') {
        return {
          success: false,
          error: 'Fonctionnalité réservée à l’édition MediFlow DZ CLINIC (MULTI_USER).',
        };
      }
      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const credentials: any[] = credsStr ? JSON.parse(credsStr) : [];
      const target = credentials.find((c) => c.userId === userId);
      if (!target) return { success: false, error: 'Utilisateur introuvable.' };

      const savedSession = sessionStorage.getItem(WEB_AUTH_STORAGE_KEY);
      const currentSess: UserSession | null = savedSession ? JSON.parse(savedSession) : null;
      if (!isActive && currentSess && currentSess.userId === userId) {
        return { success: false, error: 'Vous ne pouvez pas désactiver votre propre compte.' };
      }
      if (!isActive && target.isClinicOwner) {
        return { success: false, error: 'Le compte propriétaire du cabinet ne peut pas être désactivé.' };
      }

      if (!isActive && target.role === 'ADMIN') {
        const activeAdmins = credentials.filter((c) => c.role === 'ADMIN' && c.isActive !== false);
        if (activeAdmins.length <= 1) {
          return { success: false, error: 'Impossible de désactiver le dernier administrateur actif du cabinet.' };
        }
      }

      target.isActive = isActive;
      localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(credentials));
      logBrowserAuditEvent('USER_STATUS_TOGGLED', currentSess?.userId, userId, `Statut modifié: ${isActive ? 'Actif' : 'Désactivé'}`);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de la modification du statut.' };
    }
  }

  /**
   * Update user role and/or per-user permission overrides (Admin only)
   */
  public static async updateUserAccess(
    token: string,
    payload: {
      userId: string;
      role?: UserRole;
      permissions?: PermissionMap | null;
    }
  ): Promise<{ success: boolean; user?: UserAccount; error?: string }> {
    if (this.isElectron && typeof (window as any).electronAPI?.updateUserAccess === 'function') {
      return (window as any).electronAPI.updateUserAccess(token, payload.userId, {
        role: payload.role,
        permissions: (payload.permissions || {}) as Record<string, boolean>,
      });
    }

    // Web Browser Fallback
    try {
      if (getActiveWebEdition() === 'SINGLE_USER') {
        return {
          success: false,
          error: 'Fonctionnalité réservée à l’édition MediFlow DZ CLINIC (MULTI_USER).',
        };
      }
      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const credentials: any[] = credsStr ? JSON.parse(credsStr) : [];
      const idx = credentials.findIndex((c) => c.userId === payload.userId);
      if (idx === -1) return { success: false, error: 'Utilisateur introuvable.' };

      const target = credentials[idx];
      const savedSession = sessionStorage.getItem(WEB_AUTH_STORAGE_KEY);
      const currentSess: UserSession | null = savedSession ? JSON.parse(savedSession) : null;

      const nextRole: UserRole =
        payload.role && isValidRole(payload.role)
          ? payload.role
          : isValidRole(target.role)
          ? target.role
          : 'SECRETARY';

      if (payload.role && payload.role !== target.role) {
        if (currentSess && currentSess.userId === payload.userId) {
          return { success: false, error: 'Vous ne pouvez pas modifier votre propre rôle.' };
        }
        if (target.isClinicOwner && nextRole !== 'ADMIN') {
          return { success: false, error: 'Le propriétaire du cabinet doit conserver le rôle Administrateur.' };
        }
        if (target.role === 'ADMIN' && nextRole !== 'ADMIN') {
          const activeAdmins = credentials.filter((c) => c.role === 'ADMIN' && c.isActive !== false);
          if (activeAdmins.length <= 1) {
            return { success: false, error: 'Impossible de rétrograder le dernier administrateur actif du cabinet.' };
          }
        }
      }

      const nextPerms =
        payload.permissions === null
          ? {}
          : payload.permissions !== undefined
          ? sanitizePermissionOverrides(payload.permissions)
          : sanitizePermissionOverrides(target.permissions);

      const effectivePerms = resolveEffectivePermissions(nextRole, nextPerms);
      target.role = nextRole;
      target.permissions = nextPerms;
      localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(credentials));

      const updatedUser: UserAccount = {
        id: target.userId,
        username: target.username,
        displayName: target.displayName || target.username,
        role: nextRole,
        permissions: nextPerms,
        effectivePermissions: effectivePerms,
        isClinicOwner: Boolean(target.isClinicOwner),
        isActive: target.isActive !== false,
        createdAt: target.createdAt || new Date().toISOString(),
      };

      StorageRepository.updateUserAccount(updatedUser);

      if (currentSess && currentSess.userId === payload.userId) {
        const updatedSess: UserSession = {
          ...currentSess,
          role: nextRole,
          permissions: nextPerms,
          effectivePermissions: effectivePerms,
        };
        sessionStorage.setItem(WEB_AUTH_STORAGE_KEY, JSON.stringify(updatedSess));
      }

      logBrowserAuditEvent(
        'USER_ACCESS_UPDATED',
        currentSess?.userId,
        payload.userId,
        `Accès mis à jour: rôle=${nextRole}, surcharges=${Object.keys(nextPerms).length}`
      );

      return { success: true, user: updatedUser };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de la mise à jour des droits d\'accès.' };
    }
  }

  /**
   * Reset employee password with temporary password (Admin only)
   */
  public static async adminResetEmployeePassword(
    token: string,
    employeeUserId: string,
    adminPassword: string
  ): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.adminResetEmployeePassword(token, employeeUserId, adminPassword);
    }

    try {
      if (getActiveWebEdition() === 'SINGLE_USER') {
        return {
          success: false,
          error: 'Fonctionnalité réservée à l’édition MediFlow DZ CLINIC (MULTI_USER).',
        };
      }
      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const creds: any[] = credsStr ? JSON.parse(credsStr) : [];
      const adminCred = creds.find((c) => c.role === 'ADMIN');
      if (adminCred && adminCred.password !== adminPassword) {
        logBrowserAuditEvent('ADMIN_RESET_FAILED_AUTH', undefined, employeeUserId, 'Mot de passe administrateur incorrect');
        return { success: false, error: 'Mot de passe administrateur incorrect.' };
      }

      const empIndex = creds.findIndex((c) => c.userId === employeeUserId);
      if (empIndex === -1) {
        return { success: false, error: 'Employé introuvable.' };
      }

      const tempPassword = generateBrowserTemporaryPassword();
      creds[empIndex].password = tempPassword;
      creds[empIndex].mustChangePassword = true;
      localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(creds));

      logBrowserAuditEvent('ADMIN_RESET_PASSWORD', adminCred?.userId, employeeUserId, 'Mot de passe temporaire généré');

      return {
        success: true,
        temporaryPassword: tempPassword,
        employeeUsername: creds[empIndex].username,
        message: 'Mot de passe temporaire généré avec succès.',
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Complete forced password change upon first login with temporary password
   */
  public static async completeForcedPasswordChange(payload: {
    temporaryToken: string;
    currentTemporaryPassword?: string;
    newPassword: string;
  }): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.completeForcedPasswordChange(payload);
    }

    try {
      if (payload.newPassword.length < 10) {
        return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
      }

      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const creds: any[] = credsStr ? JSON.parse(credsStr) : [];
      const userIdx = creds.findIndex((c) => c.mustChangePassword);
      if (userIdx === -1) {
        return { success: false, error: 'Session temporaire introuvable ou expirée.' };
      }

      if (creds[userIdx].password === payload.newPassword) {
        return { success: false, error: 'Le nouveau mot de passe ne peut pas être identique au mot de passe temporaire.' };
      }

      creds[userIdx].password = payload.newPassword;
      creds[userIdx].mustChangePassword = false;
      localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(creds));

      const activeEdition = getActiveWebEdition();
      const newToken = `sess_web_${Date.now()}`;
      const empRole: UserRole = isValidRole(creds[userIdx].role) ? creds[userIdx].role : 'SECRETARY';
      const empPerms = sanitizePermissionOverrides(creds[userIdx].permissions);
      const session: UserSession = {
        token: newToken,
        userId: creds[userIdx].userId,
        username: creds[userIdx].username,
        displayName: creds[userIdx].displayName || creds[userIdx].username,
        role: empRole,
        permissions: empPerms,
        effectivePermissions: resolveEffectivePermissions(empRole, empPerms, {
          clinicEdition: activeEdition,
        }),
        clinicEdition: activeEdition,
        editionName: getEditionCommercialName(activeEdition),
        isClinicOwner: Boolean(creds[userIdx].isClinicOwner),
        isLocked: false,
        lastActivityAt: new Date().toISOString(),
      };

      sessionStorage.setItem(WEB_AUTH_STORAGE_KEY, JSON.stringify(session));
      logBrowserAuditEvent('PASSWORD_CHANGED', creds[userIdx].userId, creds[userIdx].userId, 'Mot de passe mis à jour');

      return {
        success: true,
        token: newToken,
        session,
        message: 'Votre mot de passe a été modifié avec succès.',
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Emergency recovery for administrator using offline emergency recovery code
   */
  public static async emergencyRecoverAdmin(payload: {
    recoveryCode: string;
    newPassword: string;
    confirmIntent: boolean;
  }): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.emergencyRecoverAdmin(payload);
    }

    try {
      if (!payload.confirmIntent) {
        return { success: false, error: 'Confirmation requise avant d\'utiliser le code de secours.' };
      }
      if (!payload.recoveryCode?.trim()) {
        return { success: false, error: 'Code de récupération requis.' };
      }
      if (payload.newPassword.length < 10) {
        return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
      }

      const codeClean = payload.recoveryCode.trim().toUpperCase();
      const codes: any[] = JSON.parse(localStorage.getItem(WEB_ADMIN_RECOVERY_CODES_KEY) || '[]');
      const matchIdx = codes.findIndex((c) => !c.isConsumed && c.code === codeClean);

      if (matchIdx === -1) {
        logBrowserAuditEvent('EMERGENCY_RECOVERY_ATTEMPT_FAILED', undefined, undefined, 'Code invalide ou déjà consommé');
        return { success: false, error: 'Code de récupération invalide.' };
      }

      // Consume matched code
      codes[matchIdx].isConsumed = true;
      codes[matchIdx].consumedAt = new Date().toISOString();

      // Generate new code
      const nextCode = generateBrowserEmergencyCode();
      codes.push({
        id: `arc-${Date.now()}`,
        code: nextCode,
        isConsumed: false,
        createdAt: new Date().toISOString(),
      });
      localStorage.setItem(WEB_ADMIN_RECOVERY_CODES_KEY, JSON.stringify(codes));

      // Update admin password
      const creds: any[] = JSON.parse(localStorage.getItem(WEB_USERS_CREDENTIALS_KEY) || '[]');
      const adminIdx = creds.findIndex((c) => c.role === 'ADMIN' || c.username === 'admin');
      if (adminIdx !== -1) {
        creds[adminIdx].password = payload.newPassword;
        creds[adminIdx].mustChangePassword = false;
        localStorage.setItem(WEB_USERS_CREDENTIALS_KEY, JSON.stringify(creds));
      }

      sessionStorage.removeItem(WEB_AUTH_STORAGE_KEY);

      logBrowserAuditEvent('EMERGENCY_RECOVERY_SUCCESS', undefined, undefined, 'Récupération d\'urgence réussie');
      logBrowserAuditEvent('PASSWORD_CHANGED', undefined, undefined, 'Mot de passe administrateur changé');
      logBrowserAuditEvent('RECOVERY_CODE_REGENERATED', undefined, undefined, 'Nouveau code d\'urgence régénéré');

      return {
        success: true,
        newRecoveryCode: nextCode,
        message: 'Votre mot de passe a été modifié avec succès.',
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Generate emergency recovery code from Settings for admin
   */
  public static async generateFirstRecoveryCode(token: string, adminPassword: string): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.generateFirstRecoveryCode(token, adminPassword);
    }

    try {
      const creds: any[] = JSON.parse(localStorage.getItem(WEB_USERS_CREDENTIALS_KEY) || '[]');
      const adminCred = creds.find((c) => c.role === 'ADMIN');
      if (adminCred && adminCred.password !== adminPassword) {
        return { success: false, error: 'Mot de passe administrateur incorrect.' };
      }

      const code = generateBrowserEmergencyCode();
      const codes: any[] = JSON.parse(localStorage.getItem(WEB_ADMIN_RECOVERY_CODES_KEY) || '[]');
      codes.forEach((c) => { c.isConsumed = true; });
      codes.push({
        id: `arc-${Date.now()}`,
        code,
        isConsumed: false,
        createdAt: new Date().toISOString(),
      });
      localStorage.setItem(WEB_ADMIN_RECOVERY_CODES_KEY, JSON.stringify(codes));

      logBrowserAuditEvent('RECOVERY_CODE_REGENERATED', adminCred?.userId, adminCred?.userId, 'Code d\'urgence généré depuis les paramètres');

      return {
        success: true,
        recoveryCode: code,
        message: 'Nouveau code d\'urgence généré avec succès.',
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Check status of emergency recovery code
   */
  public static async getRecoveryCodeStatus(token: string): Promise<{ success: boolean; hasActiveCode?: boolean; createdAt?: string | null; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.getRecoveryCodeStatus(token);
    }

    try {
      const codes: any[] = JSON.parse(localStorage.getItem(WEB_ADMIN_RECOVERY_CODES_KEY) || '[]');
      const active = codes.find((c) => !c.isConsumed);
      return {
        success: true,
        hasActiveCode: Boolean(active),
        createdAt: active?.createdAt || null,
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Check if email service is configured
   */
  public static async isEmailConfigured(): Promise<{ configured: boolean }> {
    if (this.isElectron) {
      return (window as any).electronAPI.isEmailConfigured();
    }
    return { configured: false };
  }

  /**
   * Request email recovery code
   */
  public static async requestEmailRecovery(email: string): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.requestEmailRecovery(email);
    }
    return {
      success: false,
      isConfigured: false,
      error: 'Récupération par email indisponible.',
    };
  }

  /**
   * Verify email recovery code and reset password
   */
  public static async verifyEmailRecovery(payload: { email: string; code: string; newPassword: string }): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.verifyEmailRecovery(payload);
    }
    return {
      success: false,
      error: 'Récupération par email indisponible.',
    };
  }

  /**
   * Get Security Audit Logs
   */
  public static async getSecurityAuditLogs(token: string, limit: number = 50): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.getSecurityAuditLogs(token, limit);
    }
    try {
      const logs = JSON.parse(localStorage.getItem(WEB_AUTH_AUDIT_LOG_KEY) || '[]');
      return { success: true, logs: logs.slice(0, limit) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  // ==================== MULTI-DEVICE CLINIC LICENSING ====================

  /**
   * Authorize an employee or doctor device on an existing clinic using clinic licence key and user credentials
   */
  public static async authorizeClinicDevice(payload: {
    licenseKey: string;
    username: string;
    password: string;
    deviceId?: string;
    deviceName?: string;
  }): Promise<AuthOperationResult> {
    const devId = payload.deviceId || (await (window as any).electronAPI?.getDeviceId?.())?.deviceId || localStorage.getItem('techdesk_web_device_id') || `DEV-${Date.now()}`;

    if (this.isElectron) {
      return (window as any).electronAPI.authorizeClinicDevice({
        ...payload,
        deviceId: devId,
      });
    }

    // Web Fallback Implementation
    try {
      const cleanKey = String(payload.licenseKey || '').trim().toUpperCase();
      const cleanUser = String(payload.username || '').trim().toLowerCase();
      const cleanPass = payload.password;

      // Check if device was revoked in web storage
      const revoked = JSON.parse(localStorage.getItem('techdesk_web_revoked_devices') || '[]');
      if (revoked.includes(devId)) {
        return {
          success: false,
          isRevoked: true,
          error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
        };
      }

      const credsStr = localStorage.getItem(WEB_USERS_CREDENTIALS_KEY);
      const credentials: any[] = credsStr ? JSON.parse(credsStr) : [];
      const match = credentials.find((c) => c.username === cleanUser);

      if (!match || match.password !== cleanPass) {
        return { success: false, error: 'Identifiant ou mot de passe incorrect.' };
      }

      if (match.isActive === false) {
        return { success: false, error: 'Ce compte utilisateur est désactivé.' };
      }

      const activeEdition = getActiveWebEdition();
      if (activeEdition === 'SINGLE_USER' && !match.isClinicOwner) {
        return {
          success: false,
          error: 'Édition MediFlow DZ SOLO : seul le propriétaire du cabinet peut autoriser un poste.',
        };
      }

      const now = new Date().toISOString();
      const authRole: UserRole = isValidRole(match.role) ? match.role : 'SECRETARY';
      const authPerms = sanitizePermissionOverrides(match.permissions);
      const authEffectivePerms = resolveEffectivePermissions(authRole, authPerms, {
        clinicEdition: activeEdition,
      });
      const userObj: UserAccount = {
        id: match.userId || `usr-${Date.now()}`,
        username: match.username,
        displayName: match.displayName || match.username,
        role: authRole,
        permissions: authPerms,
        effectivePermissions: authEffectivePerms,
        isClinicOwner: Boolean(match.isClinicOwner),
        isActive: true,
        createdAt: match.createdAt || now,
      };

      const session: UserSession = {
        token: `sess_web_${Date.now()}`,
        userId: userObj.id,
        username: userObj.username,
        displayName: userObj.displayName,
        role: userObj.role,
        permissions: authPerms,
        effectivePermissions: authEffectivePerms,
        clinicEdition: activeEdition,
        editionName: getEditionCommercialName(activeEdition),
        isClinicOwner: Boolean(match.isClinicOwner),
        isLocked: false,
        lastActivityAt: now,
      };

      // Register device in web storage
      const devices = JSON.parse(localStorage.getItem('techdesk_web_devices') || '[]');
      const devIdx = devices.findIndex((d: any) => d.deviceId === devId);
      const devObj = {
        id: `dev-${Date.now()}`,
        clinicId: 'cln-web-1',
        deviceId: devId,
        userId: userObj.id,
        deviceName: payload.deviceName || 'Poste Médical Web',
        registeredAt: now,
        lastActivityAt: now,
        status: 'active',
        createdAt: now,
      };
      if (devIdx !== -1) {
        devices[devIdx] = { ...devices[devIdx], ...devObj };
      } else {
        devices.push(devObj);
      }
      localStorage.setItem('techdesk_web_devices', JSON.stringify(devices));

      // Preserve stored license metadata rather than forcing lifetime
      let prevStoredLic: any = null;
      try {
        prevStoredLic = JSON.parse(localStorage.getItem('techdesk_web_license_config') || 'null');
      } catch {}
      const licenseData = {
        deviceId: devId,
        licenseKey: cleanKey,
        licenseType: prevStoredLic?.licenseType || 'trial',
        edition: activeEdition,
        editionName: getEditionCommercialName(activeEdition),
        maxDevices: prevStoredLic?.maxDevices ?? null,
        status: prevStoredLic?.status || 'active',
        activatedAt: prevStoredLic?.activatedAt || now,
        expiresAt: prevStoredLic?.expiresAt ?? null,
        lastVerifiedAt: Date.now(),
      };
      localStorage.setItem('techdesk_web_license_config', JSON.stringify(licenseData));

      return {
        success: true,
        session,
        user: userObj,
        licenseData,
        clinic: {
          id: 'cln-web-1',
          clinicName: 'Cabinet Médical',
          doctorName: 'Médecin',
          edition: activeEdition,
          editionName: getEditionCommercialName(activeEdition),
        },
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de l\'authentification de l\'appareil.' };
    }
  }

  /**
   * Get list of authorized devices (Admin only)
   */
  public static async getClinicDevices(token: string): Promise<{ success: boolean; devices?: any[]; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.getClinicDevices(token);
    }

    try {
      const devices = JSON.parse(localStorage.getItem('techdesk_web_devices') || '[]');
      return { success: true, devices };
    } catch (err: any) {
      return { success: false, error: err.message, devices: [] };
    }
  }

  /**
   * Revoke a clinic device (Admin only)
   */
  public static async revokeClinicDevice(token: string, deviceId: string): Promise<AuthOperationResult> {
    if (this.isElectron) {
      return (window as any).electronAPI.revokeClinicDevice(token, deviceId);
    }

    try {
      const revoked = JSON.parse(localStorage.getItem('techdesk_web_revoked_devices') || '[]');
      if (!revoked.includes(deviceId)) {
        revoked.push(deviceId);
      }
      localStorage.setItem('techdesk_web_revoked_devices', JSON.stringify(revoked));

      const devices = JSON.parse(localStorage.getItem('techdesk_web_devices') || '[]');
      const updated = devices.map((d: any) => (d.deviceId === deviceId ? { ...d, status: 'revoked' } : d));
      localStorage.setItem('techdesk_web_devices', JSON.stringify(updated));

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Dangerous Admin-only Current Device Reset (local state only; preserves deviceId & remote clinic)
   */
  public static async resetCurrentDevice(
    token: string,
    confirmation: string
  ): Promise<{
    success: boolean;
    deviceId?: string;
    clearedAt?: string;
    isSyncError?: boolean;
    isForbidden?: boolean;
    isRevoked?: boolean;
    authExpired?: boolean;
    pendingCount?: number;
    error?: string;
  }> {
    if (!this.isElectron || typeof (window as any).electronAPI?.resetCurrentDevice !== 'function') {
      return {
        success: false,
        error: "La réinitialisation complète de l'appareil est uniquement disponible dans l'application de bureau MediFlow DZ.",
      };
    }

    try {
      return await (window as any).electronAPI.resetCurrentDevice({ token, confirmation });
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || "Erreur inattendue lors de la réinitialisation de l'appareil.",
      };
    }
  }

  /**
   * Pre-login local clinic profile reset (`device:reset-local-clinic`).
   * Backs up local SQLite database + assets, clears local clinic profile and license,
   * preserves persistent deviceId and central Express server configuration, and never modifies remote server data.
   */
  public static async resetLocalClinicProfile(
    confirmation: string
  ): Promise<{
    success: boolean;
    deviceId?: string;
    clearedAt?: string;
    backupPath?: string;
    sqliteBackupPath?: string;
    jsonBackupPath?: string;
    isBackupError?: boolean;
    isSqliteCloseError?: boolean;
    error?: string;
  }> {
    if (confirmation !== 'RESET') {
      return {
        success: false,
        error: 'Veuillez saisir exactement « RESET » en majuscules pour confirmer la réinitialisation.',
      };
    }

    if (this.isElectron && typeof (window as any).electronAPI?.resetLocalClinicProfile === 'function') {
      try {
        return await (window as any).electronAPI.resetLocalClinicProfile({ confirmation });
      } catch (err: any) {
        return {
          success: false,
          error: err?.message || "Erreur inattendue lors de la réinitialisation locale de l'appareil.",
        };
      }
    }

    // Web browser fallback for preview mode
    try {
      const backupStamp = new Date().toISOString();
      const existingData = localStorage.getItem('mediflow_db_v1') || localStorage.getItem('techdesk_db_v1') || '{}';
      localStorage.setItem(`mediflow_local_reset_backup_${backupStamp}`, existingData);
      StorageRepository.clearClinicLocalState();
      return {
        success: true,
        clearedAt: backupStamp,
        backupPath: `localStorage:mediflow_local_reset_backup_${backupStamp}`,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || "Erreur lors de la réinitialisation locale de l'appareil.",
      };
    }
  }
}
