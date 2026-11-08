/**
 * MediFlow DZ — Client Authentication Service
 * Unified authentication interface bridging Electron IPC and Web Browser fallback.
 */

import { UserRole, UserAccount } from '../types';

export interface UserSession {
  token: string;
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  isLocked: boolean;
  lastActivityAt: string;
}

export interface SetupStatusResult {
  isInitialized: boolean;
  isSetupComplete: boolean;
  userCount: number;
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
  };
  admin: {
    username: string;
    fullName: string;
    password: string;
  };
}

export interface AuthOperationResult<T = void> {
  success: boolean;
  session?: UserSession;
  user?: UserAccount;
  error?: string;
  token?: string;
}

const WEB_AUTH_STORAGE_KEY = 'mediflow_web_auth_session_v1';
const WEB_USERS_CREDENTIALS_KEY = 'mediflow_web_users_credentials_v1';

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
          isInitialized: res?.isInitialized ?? true,
          isSetupComplete: res?.isSetupComplete ?? false,
          userCount: res?.userCount ?? 0,
        };
      } catch {
        return { isInitialized: false, isSetupComplete: false, userCount: 0 };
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
      const adminUser: UserAccount = {
        id: `usr-admin-${Date.now()}`,
        username: payload.admin.username.trim().toLowerCase(),
        displayName: payload.admin.fullName.trim(),
        role: 'ADMIN',
        isActive: true,
        createdAt: now,
      };

      const credentials = [
        {
          userId: adminUser.id,
          username: adminUser.username,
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
        isLocked: false,
        lastActivityAt: now,
      };

      sessionStorage.setItem(WEB_AUTH_STORAGE_KEY, JSON.stringify(session));

      return {
        success: true,
        session,
        user: adminUser,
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

      const session: UserSession = {
        token: `sess_web_${Date.now()}`,
        userId: match.userId,
        username: match.username,
        displayName: match.displayName || match.username,
        role: match.role || 'ADMIN',
        isLocked: false,
        lastActivityAt: new Date().toISOString(),
      };

      sessionStorage.setItem(WEB_AUTH_STORAGE_KEY, JSON.stringify(session));
      return { success: true, session };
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
  public static async createUserAccount(token: string, user: Partial<UserAccount>, password: string): Promise<{ success: boolean; user?: UserAccount; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.createUserAccount(token, user, password);
    }
    return { success: true };
  }

  /**
   * Change user password
   */
  public static async changeUserPassword(token: string, userId: string, oldPassword?: string, newPassword?: string): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.changeUserPassword(token, { userId, oldPassword, newPassword });
    }
    return { success: true };
  }

  /**
   * Delete user account
   */
  public static async deleteUserAccount(token: string, userId: string): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.deleteUserAccount(token, userId);
    }
    return { success: true };
  }

  /**
   * Toggle user active status
   */
  public static async toggleUserActiveStatus(token: string, userId: string, isActive: boolean): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron) {
      return (window as any).electronAPI.toggleUserActiveStatus(token, userId, isActive);
    }
    return { success: true };
  }
}
