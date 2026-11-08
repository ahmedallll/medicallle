/**
 * MediFlow DZ — React Authentication Context
 * Manages active user sessions, role-based authorization, inactivity lock timers,
 * and first-run setup state.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { UserRole, UserAccount } from '../types';
import { AuthService, UserSession } from '../services/authService';

interface AuthContextType {
  session: UserSession | null;
  currentUser: UserAccount | null;
  role: UserRole | null;
  isAuthenticated: boolean;
  isLocked: boolean;
  isSetupComplete: boolean;
  isCheckingSetup: boolean;
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  lockSession: () => Promise<void>;
  unlockSession: (password: string) => Promise<{ success: boolean; error?: string }>;
  refreshSetupStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const INACTIVITY_LOCK_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutes

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<UserSession | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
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

  const login = async (username: string, password: string) => {
    const res = await AuthService.login(username, password);
    if (res.success && res.session) {
      setSession(res.session);
      const userObj: UserAccount = res.user || {
        id: res.session.userId,
        username: res.session.username,
        displayName: res.session.displayName,
        role: res.session.role,
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      setCurrentUser(userObj);
      return { success: true };
    }
    return { success: false, error: res.error || 'Identifiants incorrects.' };
  };

  const logout = async () => {
    if (session) {
      await AuthService.logout(session.token);
    }
    setSession(null);
    setCurrentUser(null);
  };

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
    isAuthenticated: Boolean(session && !session.isLocked),
    isLocked: Boolean(session?.isLocked),
    isSetupComplete,
    isCheckingSetup,
    login,
    logout,
    lockSession,
    unlockSession,
    refreshSetupStatus,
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
