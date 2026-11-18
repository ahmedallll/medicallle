/**
 * MediFlow DZ — React Authentication Context
 * Manages active user sessions, role-based authorization, inactivity lock timers,
 * and first-run setup state.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { UserRole, UserAccount } from '../types';
import { AuthService, UserSession } from '../services/authService';

interface ForcedPasswordChangeState {
  temporaryToken: string;
  user: UserAccount;
}

interface AuthContextType {
  session: UserSession | null;
  currentUser: UserAccount | null;
  role: UserRole | null;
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
  refreshSetupStatus: () => Promise<void>;
  completeForcedPasswordChange: (newPassword: string, currentTemporaryPassword?: string) => Promise<{ success: boolean; error?: string; message?: string }>;
  cancelForcedPasswordChange: () => void;
  clearLocalAuthState: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const INACTIVITY_LOCK_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutes

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<UserSession | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [forcedPasswordChangeState, setForcedPasswordChangeState] = useState<ForcedPasswordChangeState | null>(null);
  const [isSetupComplete, setIsSetupComplete] = useState<boolean>(true);
  const [isCheckingSetup, setIsCheckingSetup] = useState<boolean>(true);

  const refreshSetupStatus = useCallback(async () => {
    setIsCheckingSetup(true);
    try {
      const res = await AuthService.checkSetupStatus();
      setIsSetupComplete(res.isSetupComplete);
    } catch {
      setIsSetupComplete(false);
    } finally {
      setIsCheckingSetup(false);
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
        const userObj: UserAccount = res.user || {
          id: res.session?.userId || '',
          username: res.session?.username || fallbackUsername,
          displayName: res.session?.displayName || fallbackUsername,
          role: res.session?.role || 'SECRETARY',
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
          setSession(res.session);
          setCurrentUser(userObj);
          setForcedPasswordChangeState(null);
          return { success: true };
        }
      }
      return { success: false, error: res.error || 'Identifiants incorrects.' };
    },
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const handleRevoked = () => {
      setSession(null);
      setCurrentUser(null);
      setForcedPasswordChangeState(null);
    };
    window.addEventListener('mediflow_auth_revoked', handleRevoked);
    return () => window.removeEventListener('mediflow_auth_revoked', handleRevoked);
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
      setSession(res.session);
      setCurrentUser(forcedPasswordChangeState.user);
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

  const value: AuthContextType = {
    session,
    currentUser,
    role: session?.role || null,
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
