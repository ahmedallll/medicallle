/**
 * MediFlow DZ — React Authentication Context
 * Manages active user sessions, role-based authorization, inactivity lock timers,
 * and first-run setup state.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { UserRole, UserAccount, ProductEdition } from '../types';
import { AuthService, UserSession } from '../services/authService';
import { StorageRepository } from '../services/storage';
import { useLicense } from './LicenseContext';
import { normalizeProductEdition, getEditionCommercialName } from '../config/brand';
import {
  Permission,
  PermissionActorLike,
  resolveEffectivePermissions,
  hasPermission as checkHasPermission,
  hasAnyPermission as checkHasAnyPermission,
  canAccessModule as checkCanAccessModule,
} from '../services/permissions';

interface ForcedPasswordChangeState {
  temporaryToken: string;
  user: UserAccount;
}

interface AuthContextType {
  session: UserSession | null;
  currentUser: UserAccount | null;
  role: UserRole | null;
  actor: PermissionActorLike | null;
  effectivePermissions: Record<Permission, boolean>;
  clinicEdition: ProductEdition;
  editionName: string;
  isSoloEdition: boolean;
  isClinicOwner: boolean;
  hasPermission: (permission: Permission) => boolean;
  hasAnyPermission: (permissions: readonly Permission[]) => boolean;
  canAccessModule: (moduleId: string) => boolean;
  isAuthenticated: boolean;
  isLocked: boolean;
  isSetupComplete: boolean;
  isCheckingSetup: boolean;
  forcedPasswordChangeState: ForcedPasswordChangeState | null;
  login: (username: string, password: string) => Promise<{ success: boolean; mustChangePassword?: boolean; temporaryToken?: string; error?: string; message?: string }>;
  applyAuthResult: (res: {
    success: boolean;
    mustChangePassword?: boolean;
    temporaryToken?: string;
    token?: string;
    message?: string;
    session?: UserSession;
    user?: UserAccount;
    error?: string;
  }, fallbackUsername?: string) => { success: boolean; mustChangePassword?: boolean; temporaryToken?: string; error?: string; message?: string };
  logout: () => Promise<void>;
  lockSession: () => Promise<void>;
  unlockSession: (password: string) => Promise<{ success: boolean; error?: string }>;
  refreshSetupStatus: (options?: { silent?: boolean }) => Promise<boolean>;
  completeForcedPasswordChange: (newPassword: string, currentTemporaryPassword?: string) => Promise<{ success: boolean; error?: string; message?: string }>;
  cancelForcedPasswordChange: () => void;
  clearLocalAuthState: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const INACTIVITY_LOCK_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutes

export function AuthProvider({ children }: { children: ReactNode }) {
  const { edition: licenseEdition } = useLicense();
  const [session, setSession] = useState<UserSession | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [forcedPasswordChangeState, setForcedPasswordChangeState] = useState<ForcedPasswordChangeState | null>(null);
  const [isSetupComplete, setIsSetupComplete] = useState<boolean>(true);
  const [isCheckingSetup, setIsCheckingSetup] = useState<boolean>(true);

  const clinicEdition: ProductEdition = useMemo(() => {
    if (session?.clinicEdition) {
      return normalizeProductEdition(session.clinicEdition);
    }
    if (licenseEdition) {
      return normalizeProductEdition(licenseEdition);
    }
    try {
      return normalizeProductEdition(StorageRepository.getSettings()?.edition);
    } catch {
      return 'MULTI_USER';
    }
  }, [session?.clinicEdition, licenseEdition]);

  const refreshSetupStatus = useCallback(async (options?: { silent?: boolean }): Promise<boolean> => {
    const silent = Boolean(options?.silent);
    if (!silent) {
      setIsCheckingSetup(true);
    }
    try {
      const res = await AuthService.checkSetupStatus();
      const complete = Boolean(res?.isInitialized && res?.isSetupComplete);
      setIsSetupComplete(complete);
      return complete;
    } catch {
      setIsSetupComplete(false);
      return false;
    } finally {
      if (!silent) {
        setIsCheckingSetup(false);
      }
    }
  }, []);

  useEffect(() => {
    refreshSetupStatus();
  }, [refreshSetupStatus]);

  // Handle session activity and auto-lock
  useEffect(() => {
    if (!session || session.isLocked) return;

    let timer: NodeJS.Timeout;

    const resetInactivityTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (session && !session.isLocked) {
          AuthService.lockSession(session.token).then(() => {
            setSession((prev) => (prev ? { ...prev, isLocked: true } : null));
          });
        }
      }, INACTIVITY_LOCK_TIMEOUT_MS);
    };

    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart'];
    events.forEach((evt) => window.addEventListener(evt, resetInactivityTimer));
    resetInactivityTimer();

    return () => {
      clearTimeout(timer);
      events.forEach((evt) => window.removeEventListener(evt, resetInactivityTimer));
    };
  }, [session]);

  const applyAuthResult = useCallback(
    (
      res: {
        success: boolean;
        mustChangePassword?: boolean;
        temporaryToken?: string;
        token?: string;
        message?: string;
        session?: UserSession;
        user?: UserAccount;
        error?: string;
      },
      fallbackUsername = ''
    ) => {
      if (res.success) {
        const resolvedRole = res.user?.role || res.session?.role || 'SECRETARY';
        const resolvedPerms = res.user?.permissions ?? res.session?.permissions ?? undefined;
        const resolvedClinicEdition = normalizeProductEdition(
          res.session?.clinicEdition ?? (res.user as any)?.clinicEdition ?? clinicEdition
        );
        const resolvedEffective = resolveEffectivePermissions(
          {
            role: resolvedRole,
            permissions: resolvedPerms,
            clinicEdition: resolvedClinicEdition,
          },
          resolvedPerms,
          { clinicEdition: resolvedClinicEdition }
        );
        const rawEff = res.user?.effectivePermissions ?? res.session?.effectivePermissions;
        const finalEffective =
          rawEff && typeof rawEff === 'object'
            ? {
                ...rawEff,
                ...(resolvedClinicEdition === 'SINGLE_USER'
                  ? {
                      'users.view': false,
                      'users.create': false,
                      'users.change_role': false,
                      'users.manage_permissions': false,
                      'users.toggle_active': false,
                      'users.reset_password': false,
                      'users.delete': false,
                    }
                  : {}),
              }
            : resolvedEffective;
        const resolvedOwner = Boolean(res.user?.isClinicOwner ?? res.session?.isClinicOwner);

        const userObj: UserAccount = res.user
          ? {
              ...res.user,
              permissions: resolvedPerms,
              effectivePermissions: finalEffective,
              isClinicOwner: resolvedOwner,
            }
          : {
              id: res.session?.userId || '',
              username: res.session?.username || fallbackUsername,
              displayName: res.session?.displayName || fallbackUsername,
              role: resolvedRole,
              permissions: resolvedPerms,
              effectivePermissions: finalEffective,
              isClinicOwner: resolvedOwner,
              isActive: true,
              createdAt: new Date().toISOString(),
            };

        if (res.mustChangePassword) {
          const tempToken = res.temporaryToken || res.token || '';
          setSession(null);
          setCurrentUser(null);
          setForcedPasswordChangeState({ temporaryToken: tempToken, user: userObj });
          return {
            success: true,
            mustChangePassword: true,
            temporaryToken: tempToken,
            message: res.message || 'Mot de passe temporaire : changement obligatoire.',
          };
        }

        if (res.session) {
          const enrichedSession: UserSession = {
            ...res.session,
            clinicEdition: resolvedClinicEdition,
            editionName: getEditionCommercialName(resolvedClinicEdition),
            permissions: res.session.permissions ?? resolvedPerms,
            effectivePermissions: finalEffective,
            isClinicOwner: res.session.isClinicOwner ?? resolvedOwner,
          };
          setSession(enrichedSession);
          setCurrentUser(userObj);
          setForcedPasswordChangeState(null);
          return { success: true };
        }
      }
      return { success: false, error: res.error || 'Identifiants incorrects.' };
    },
    [clinicEdition]
  );

  // Sync role / permission changes live when clinic data or users refresh (or logout if deactivated)
  useEffect(() => {
    if (!session || typeof window === 'undefined') return;

    const syncFromLocalUsers = () => {
      try {
        const db = StorageRepository.getDatabase();
        const dbUsers = db?.users || [];
        const dbEdition = normalizeProductEdition(db?.settings?.edition ?? licenseEdition);
        const match = dbUsers.find(
          (u) =>
            (session.userId && u.id === session.userId) ||
            (session.username && u.username?.toLowerCase() === session.username.toLowerCase())
        );
        if (!match) return;
        if (match.isActive === false || match.archived) {
          setSession(null);
          setCurrentUser(null);
          return;
        }
        if (dbEdition === 'SINGLE_USER' && !match.isClinicOwner) {
          setSession(null);
          setCurrentUser(null);
          return;
        }
        const nextRole = match.role;
        const nextPerms = match.permissions;
        const nextEffective = resolveEffectivePermissions(nextRole, nextPerms, {
          clinicEdition: dbEdition,
        });
        const nextOwner = Boolean(match.isClinicOwner);

        const changed =
          session.role !== nextRole ||
          normalizeProductEdition(session.clinicEdition ?? licenseEdition) !== dbEdition ||
          Boolean(session.isClinicOwner) !== nextOwner ||
          JSON.stringify(session.permissions || {}) !== JSON.stringify(nextPerms || {}) ||
          JSON.stringify(session.effectivePermissions || {}) !== JSON.stringify(nextEffective || {});

        if (changed) {
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  role: nextRole,
                  permissions: nextPerms,
                  effectivePermissions: nextEffective,
                  clinicEdition: dbEdition,
                  editionName: getEditionCommercialName(dbEdition),
                  isClinicOwner: nextOwner,
                }
              : null
          );
          setCurrentUser((prev) =>
            prev
              ? {
                  ...prev,
                  role: nextRole,
                  permissions: nextPerms,
                  effectivePermissions: nextEffective,
                  isClinicOwner: nextOwner,
                }
              : null
          );
        }
      } catch {}
    };

    const handleSessionRefresh = async () => {
      syncFromLocalUsers();
      if (AuthService.isElectron && session?.token) {
        try {
          const check = await AuthService.validateSession(session.token);
          if (!check.valid) {
            setSession(null);
            setCurrentUser(null);
            return;
          }
          if (check.session) {
            const srv = check.session;
            const srvEdition = normalizeProductEdition(srv.clinicEdition ?? licenseEdition);
            setSession((prev) =>
              prev
                ? {
                    ...prev,
                    role: srv.role,
                    clinicEdition: srvEdition,
                    editionName: getEditionCommercialName(srvEdition),
                    permissions: srv.permissions ?? prev.permissions,
                    effectivePermissions: resolveEffectivePermissions(
                      srv.role,
                      srv.permissions ?? prev.permissions,
                      { clinicEdition: srvEdition }
                    ),
                    isClinicOwner: srv.isClinicOwner ?? prev.isClinicOwner,
                  }
                : null
            );
          }
        } catch {}
      }
    };

    window.addEventListener('mediflow_data_imported', syncFromLocalUsers);
    window.addEventListener('mediflow_settings_changed', syncFromLocalUsers);
    const interval = setInterval(handleSessionRefresh, 30000);

    return () => {
      window.removeEventListener('mediflow_data_imported', syncFromLocalUsers);
      window.removeEventListener('mediflow_settings_changed', syncFromLocalUsers);
      clearInterval(interval);
    };
  }, [session, licenseEdition]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const handleRevoked = () => {
      setSession(null);
      setCurrentUser(null);
      setForcedPasswordChangeState(null);
    };
    const handleLicenseInvalidated = () => {
      setSession((prev) => {
        if (prev?.token) {
          void AuthService.logout(prev.token).catch(() => {});
        }
        return null;
      });
      setCurrentUser(null);
      setForcedPasswordChangeState(null);
    };
    window.addEventListener('mediflow_auth_revoked', handleRevoked);
    window.addEventListener('mediflow_license_invalidated', handleLicenseInvalidated);
    return () => {
      window.removeEventListener('mediflow_auth_revoked', handleRevoked);
      window.removeEventListener('mediflow_license_invalidated', handleLicenseInvalidated);
    };
  }, []);

  const login = async (username: string, password: string) => {
    const res = await AuthService.login(username, password);
    return applyAuthResult(res, username);
  };

  const completeForcedPasswordChange = async (newPassword: string, currentTemporaryPassword?: string) => {
    if (!forcedPasswordChangeState) {
      return { success: false, error: 'Aucune réinitialisation en attente.' };
    }
    const res = await AuthService.completeForcedPasswordChange({
      temporaryToken: forcedPasswordChangeState.temporaryToken,
      currentTemporaryPassword,
      newPassword,
    });

    if (res.success && res.session) {
      const resolvedEdition = normalizeProductEdition(res.session.clinicEdition ?? clinicEdition);
      const resolvedEffective = resolveEffectivePermissions(
        res.session.role,
        res.session.permissions ?? forcedPasswordChangeState.user.permissions,
        { clinicEdition: resolvedEdition }
      );
      setSession({
        ...res.session,
        clinicEdition: resolvedEdition,
        editionName: getEditionCommercialName(resolvedEdition),
        effectivePermissions: resolvedEffective,
      });
      setCurrentUser({
        ...forcedPasswordChangeState.user,
        role: res.session.role,
        permissions: res.session.permissions ?? forcedPasswordChangeState.user.permissions,
        effectivePermissions: resolvedEffective,
      });
      setForcedPasswordChangeState(null);
      return { success: true, message: res.message || 'Votre mot de passe a été modifié avec succès.' };
    }
    return { success: false, error: res.error || 'Erreur lors de la mise à jour du mot de passe.' };
  };

  const cancelForcedPasswordChange = () => {
    setForcedPasswordChangeState(null);
  };

  const logout = async () => {
    if (session) {
      await AuthService.logout(session.token);
    }
    setSession(null);
    setCurrentUser(null);
    setForcedPasswordChangeState(null);
  };

  const clearLocalAuthState = useCallback(() => {
    setSession(null);
    setCurrentUser(null);
    setForcedPasswordChangeState(null);
    setIsSetupComplete(false);
  }, []);

  const lockSession = async () => {
    if (session) {
      await AuthService.lockSession(session.token);
      setSession((prev) => (prev ? { ...prev, isLocked: true } : null));
    }
  };

  const unlockSession = async (password: string) => {
    if (!session) return { success: false, error: 'Aucune session active.' };
    const res = await AuthService.unlockSession(session.token, password);
    if (res.success) {
      setSession((prev) => (prev ? { ...prev, isLocked: false } : null));
      return { success: true };
    }
    return { success: false, error: res.error || 'Mot de passe incorrect.' };
  };

  const actor: PermissionActorLike | null = useMemo(() => {
    if (!session) return null;
    const perms = session.permissions ?? currentUser?.permissions ?? undefined;
    const eff = resolveEffectivePermissions(session.role, perms, { clinicEdition });
    return {
      role: session.role,
      permissions: perms,
      effectivePermissions: eff,
      clinicEdition,
    };
  }, [session, currentUser, clinicEdition]);

  const effectivePermissions = useMemo(
    () =>
      actor
        ? resolveEffectivePermissions(actor, actor.permissions, { clinicEdition })
        : resolveEffectivePermissions(null),
    [actor, clinicEdition]
  );

  const hasPermissionFn = useCallback(
    (permission: Permission) => (actor ? checkHasPermission(actor, permission) : false),
    [actor]
  );

  const hasAnyPermissionFn = useCallback(
    (permissions: readonly Permission[]) => (actor ? checkHasAnyPermission(actor, permissions) : false),
    [actor]
  );

  const canAccessModuleFn = useCallback(
    (moduleId: string) => (actor ? checkCanAccessModule(actor, moduleId) : false),
    [actor]
  );

  const value: AuthContextType = {
    session,
    currentUser,
    role: session?.role || null,
    actor,
    effectivePermissions,
    clinicEdition,
    editionName: getEditionCommercialName(clinicEdition),
    isSoloEdition: clinicEdition === 'SINGLE_USER',
    isClinicOwner: Boolean(session?.isClinicOwner ?? currentUser?.isClinicOwner),
    hasPermission: hasPermissionFn,
    hasAnyPermission: hasAnyPermissionFn,
    canAccessModule: canAccessModuleFn,
    isAuthenticated: Boolean(session && !session.isLocked && !forcedPasswordChangeState),
    isLocked: Boolean(session?.isLocked),
    isSetupComplete,
    isCheckingSetup,
    forcedPasswordChangeState,
    login,
    applyAuthResult,
    logout,
    lockSession,
    unlockSession,
    refreshSetupStatus,
    completeForcedPasswordChange,
    cancelForcedPasswordChange,
    clearLocalAuthState,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth doit être utilisé à l\'intérieur d\'un AuthProvider');
  }
  return context;
}
