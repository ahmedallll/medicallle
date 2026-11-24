/**
 * TechDesk DZ — License Management React Context
 * Manages licensing lifecycle, startup verification, activation state,
 * and device identification.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { LicenseData, LicenseVerifyResult } from '../types/electron';
import { ProductEdition } from '../types';
import { LicenseService } from '../services/licenseService';
import { getEditionCommercialName, normalizeProductEdition } from '../config/brand';
import { parseExpiryTimestamp } from '../utils/licenseUtils';

export interface ExistingClinicActivationInfo {
  clinicName: string;
  doctorName?: string;
  licenseKey: string;
  edition?: ProductEdition;
  editionName?: string;
  maxDevices?: number | null;
}

export function isLicenseExpiredOrRevoked(data: LicenseData | null | undefined): {
  invalid: boolean;
  isExpired?: boolean;
  isRevoked?: boolean;
  error?: string;
} {
  if (!data) return { invalid: false };
  const statusLower = String(data.status || '').trim().toLowerCase();
  if (statusLower === 'revoked') {
    return {
      invalid: true,
      isRevoked: true,
      error: 'Cette licence a été révoquée. Veuillez saisir une nouvelle clé valide.',
    };
  }
  if (statusLower === 'expired') {
    return {
      invalid: true,
      isExpired: true,
      error: "Votre période d'essai a expiré. Veuillez saisir une nouvelle clé de licence valide.",
    };
  }
  if (data.licenseType !== 'lifetime' && data.expiresAt) {
    const expiryMs = parseExpiryTimestamp(data.expiresAt);
    if (expiryMs !== null && Date.now() >= expiryMs) {
      return {
        invalid: true,
        isExpired: true,
        error: "Votre période d'essai a expiré. Veuillez saisir une nouvelle clé de licence valide.",
      };
    }
  }
  return { invalid: false };
}

function dispatchLicenseInvalidated(detail: { error?: string; isExpired?: boolean; isRevoked?: boolean }) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('mediflow_license_invalidated', { detail }));
  }
}

interface LicenseContextType {
  isVerifying: boolean;
  isActivating: boolean;
  isValid: boolean;
  licenseData: LicenseData | null;
  edition: ProductEdition;
  editionName: string;
  isSoloEdition: boolean;
  maxDevices: number | null;
  deviceId: string;
  verifyError: string | null;
  isOfflineGrace: boolean;
  existingClinicActivation: ExistingClinicActivationInfo | null;
  isExistingClinicLicense: boolean;
  pendingSetupToken: string | null;
  checkLicense: (options?: { silent?: boolean }) => Promise<LicenseVerifyResult>;
  activateKey: (key: string) => Promise<{
    success: boolean;
    error?: string;
    edition?: ProductEdition;
    editionName?: string;
    isExistingClinic?: boolean;
    isNewClinic?: boolean;
    requiresEmployeeLogin?: boolean;
    isRevoked?: boolean;
    isUnavailable?: boolean;
    isOfflineGraceExpired?: boolean;
    isDifferentClinicConflict?: boolean;
    isDeviceLimitReached?: boolean;
    maxDevices?: number | null;
    activeDevices?: number | null;
    clinic?: any;
  }>;
  clearExistingClinicActivation: () => void;
  clearLicense: () => Promise<void>;
  clearLocalLicenseState: () => void;
}

const LicenseContext = createContext<LicenseContextType | undefined>(undefined);

const MAX_SETTIMEOUT_MS = 2_147_483_647;
const PERIODIC_REVERIFY_MS = 60_000;

export const LicenseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isVerifying, setIsVerifying] = useState<boolean>(true);
  const [isActivating, setIsActivating] = useState<boolean>(false);
  const [isValid, setIsValid] = useState<boolean>(false);
  const [licenseData, setLicenseData] = useState<LicenseData | null>(null);
  const [deviceId, setDeviceId] = useState<string>('');
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [isOfflineGrace, setIsOfflineGrace] = useState<boolean>(false);
  const [existingClinicActivation, setExistingClinicActivation] = useState<ExistingClinicActivationInfo | null>(null);
  const [isExistingClinicLicense, setIsExistingClinicLicense] = useState<boolean>(false);
  const [pendingSetupToken, setPendingSetupToken] = useState<string | null>(null);

  const isValidRef = useRef<boolean>(false);
  const lastRemoteCheckAtRef = useRef<number>(0);
  const checkInFlightRef = useRef<Promise<LicenseVerifyResult> | null>(null);

  useEffect(() => {
    isValidRef.current = isValid;
  }, [isValid]);

  const mergeLicenseEdition = (
    base: LicenseData | null,
    result: LicenseVerifyResult
  ): LicenseData | null => {
    if (!base) return null;
    const resolvedEdition = normalizeProductEdition(
      base.edition ?? result.edition ?? (result.clinic as any)?.edition
    );
    const resolvedMax =
      typeof base.maxDevices === 'number'
        ? base.maxDevices
        : typeof result.maxDevices === 'number'
        ? result.maxDevices
        : typeof (result.clinic as any)?.maxDevices === 'number'
        ? (result.clinic as any).maxDevices
        : null;
    return {
      ...base,
      edition: resolvedEdition,
      editionName: base.editionName || result.editionName || getEditionCommercialName(resolvedEdition),
      maxDevices: resolvedMax,
    };
  };

  const applyInvalidLicenseState = useCallback(
    (errMsg: string, opts?: { isExpired?: boolean; isRevoked?: boolean; notifyAuth?: boolean }) => {
      const wasValid = isValidRef.current;
      setIsValid(false);
      setLicenseData(null);
      setIsOfflineGrace(false);
      setPendingSetupToken(null);
      setExistingClinicActivation(null);
      setIsExistingClinicLicense(false);
      setVerifyError(errMsg);
      if (wasValid || opts?.notifyAuth) {
        dispatchLicenseInvalidated({
          error: errMsg,
          isExpired: Boolean(opts?.isExpired),
          isRevoked: Boolean(opts?.isRevoked),
        });
      }
    },
    []
  );

  const checkLicense = useCallback(
    async (options?: { silent?: boolean }): Promise<LicenseVerifyResult> => {
      if (checkInFlightRef.current) {
        return checkInFlightRef.current;
      }

      const silent = Boolean(options?.silent);
      if (!silent) {
        setIsVerifying(true);
        setVerifyError(null);
      }

      const run = (async (): Promise<LicenseVerifyResult> => {
        try {
          lastRemoteCheckAtRef.current = Date.now();
          const devId = await LicenseService.getDeviceId();
          setDeviceId(devId);

          const result = await LicenseService.verifyLicense();

          if (result.valid) {
            let resolvedLicenseData = result.licenseData || null;
            if (!resolvedLicenseData?.licenseKey) {
              const stored = await LicenseService.getStoredLicense();
              if (stored) {
                resolvedLicenseData = {
                  ...stored,
                  ...resolvedLicenseData,
                  licenseKey: resolvedLicenseData?.licenseKey || stored.licenseKey,
                };
              }
            }
            resolvedLicenseData = mergeLicenseEdition(resolvedLicenseData, result);

            const expiryCheck = isLicenseExpiredOrRevoked(resolvedLicenseData);
            if (expiryCheck.invalid) {
              const errMsg =
                expiryCheck.error ||
                "Votre période d'essai a expiré. Veuillez saisir une nouvelle clé de licence valide.";
              applyInvalidLicenseState(errMsg, {
                isExpired: expiryCheck.isExpired,
                isRevoked: expiryCheck.isRevoked,
                notifyAuth: true,
              });
              if (!silent) setIsVerifying(false);
              return {
                valid: false,
                isRevoked: expiryCheck.isRevoked,
                error: errMsg,
              };
            }

            setIsValid(true);
            setLicenseData(resolvedLicenseData);
            setIsOfflineGrace(Boolean(result.isOfflineGrace));
            setPendingSetupToken(result.setupAuthorizationToken || null);
            setVerifyError(null);

            const isExisting = Boolean(result.isExistingClinic || result.requiresEmployeeLogin);
            setIsExistingClinicLicense(isExisting);

            if (result.isExistingClinic && result.requiresEmployeeLogin && result.clinic) {
              const clinicEdition = normalizeProductEdition(
                result.clinic.edition ?? result.edition ?? resolvedLicenseData?.edition
              );
              setExistingClinicActivation({
                clinicName: result.clinic.clinicName,
                doctorName: result.clinic.doctorName,
                licenseKey: (
                  resolvedLicenseData?.licenseKey ||
                  (result.clinic as any)?.licenseKey ||
                  ''
                )
                  .trim()
                  .toUpperCase(),
                edition: clinicEdition,
                editionName: result.clinic.editionName || getEditionCommercialName(clinicEdition),
                maxDevices: resolvedLicenseData?.maxDevices ?? result.maxDevices ?? null,
              });
            } else {
              setExistingClinicActivation(null);
            }
          } else {
            const errMsg = result.error || 'Licence invalide ou révoquée.';
            applyInvalidLicenseState(errMsg, {
              isRevoked: Boolean(result.isRevoked),
              isExpired: /expir|essai|trial/i.test(errMsg),
              notifyAuth: silent,
            });
          }

          if (!silent) setIsVerifying(false);
          return result;
        } catch (err: any) {
          const errMsg = err?.message || 'Erreur lors de la vérification de la licence.';
          applyInvalidLicenseState(errMsg, { notifyAuth: silent });
          if (!silent) setIsVerifying(false);
          return { valid: false, error: errMsg };
        } finally {
          checkInFlightRef.current = null;
        }
      })();

      checkInFlightRef.current = run;
      return run;
    },
    [applyInvalidLicenseState]
  );

  const activateKey = useCallback(async (key: string): Promise<{
    success: boolean;
    error?: string;
    edition?: ProductEdition;
    editionName?: string;
    isExistingClinic?: boolean;
    isNewClinic?: boolean;
    requiresEmployeeLogin?: boolean;
    isRevoked?: boolean;
    isUnavailable?: boolean;
    isOfflineGraceExpired?: boolean;
    isDifferentClinicConflict?: boolean;
    isDeviceLimitReached?: boolean;
    maxDevices?: number | null;
    activeDevices?: number | null;
    clinic?: any;
  }> => {
    setIsActivating(true);
    setVerifyError(null);

    try {
      const result = await LicenseService.activateLicense(key);
      if (result.valid) {
        let resolvedLicenseData = result.licenseData || null;
        if (!resolvedLicenseData?.licenseKey) {
          const stored = await LicenseService.getStoredLicense();
          if (stored) {
            resolvedLicenseData = { ...stored, ...resolvedLicenseData, licenseKey: resolvedLicenseData?.licenseKey || stored.licenseKey };
          }
        }
        resolvedLicenseData = mergeLicenseEdition(resolvedLicenseData, result);

        const expiryCheck = isLicenseExpiredOrRevoked(resolvedLicenseData);
        if (expiryCheck.invalid) {
          const errMsg =
            expiryCheck.error ||
            "Cette licence a expiré. Veuillez saisir une nouvelle clé valide.";
          setIsValid(false);
          setLicenseData(null);
          setIsOfflineGrace(false);
          setPendingSetupToken(null);
          setIsExistingClinicLicense(false);
          setVerifyError(errMsg);
          setIsActivating(false);
          return {
            success: false,
            error: errMsg,
            isRevoked: expiryCheck.isRevoked,
          };
        }

        const resolvedEdition = normalizeProductEdition(
          resolvedLicenseData?.edition ?? result.edition ?? result.clinic?.edition
        );
        const resolvedEditionName = getEditionCommercialName(resolvedEdition);
        const isExisting = Boolean(result.isExistingClinic || result.requiresEmployeeLogin);
        lastRemoteCheckAtRef.current = Date.now();
        setIsValid(true);
        setLicenseData(resolvedLicenseData);
        setIsOfflineGrace(false);
        setPendingSetupToken(result.setupAuthorizationToken || null);
        setIsExistingClinicLicense(isExisting);
        setVerifyError(null);
        setIsActivating(false);

        if ((result.requiresEmployeeLogin || result.isExistingClinic) && result.clinic) {
          const info: ExistingClinicActivationInfo = {
            clinicName: result.clinic.clinicName,
            doctorName: result.clinic.doctorName,
            licenseKey: key.trim().toUpperCase(),
            edition: resolvedEdition,
            editionName: resolvedEditionName,
            maxDevices: resolvedLicenseData?.maxDevices ?? result.maxDevices ?? null,
          };
          setExistingClinicActivation(info);
          return {
            success: true,
            edition: resolvedEdition,
            editionName: resolvedEditionName,
            maxDevices: info.maxDevices,
            isExistingClinic: true,
            requiresEmployeeLogin: true,
            clinic: result.clinic,
          };
        } else {
          setExistingClinicActivation(null);
        }

        return {
          success: true,
          edition: resolvedEdition,
          editionName: resolvedEditionName,
          maxDevices: resolvedLicenseData?.maxDevices ?? result.maxDevices ?? null,
          isNewClinic: result.isNewClinic,
        };
      } else {
        setIsValid(false);
        setLicenseData(null);
        setIsOfflineGrace(false);
        setPendingSetupToken(null);
        setIsExistingClinicLicense(false);
        const err = result.error || 'Activation échouée. Veuillez vérifier votre clé.';
        setVerifyError(err);
        setIsActivating(false);
        return {
          success: false,
          error: err,
          isRevoked: result.isRevoked,
          isUnavailable: result.isUnavailable,
          isOfflineGraceExpired: result.isOfflineGraceExpired,
          isDifferentClinicConflict: result.isDifferentClinicConflict,
          isDeviceLimitReached: result.isDeviceLimitReached,
          maxDevices: result.maxDevices,
          activeDevices: result.activeDevices,
        };
      }
    } catch (err: any) {
      setIsValid(false);
      setPendingSetupToken(null);
      setIsExistingClinicLicense(false);
      const errMsg = err?.message || 'Erreur de connexion lors de l\'activation.';
      setVerifyError(errMsg);
      setIsActivating(false);
      return { success: false, error: errMsg, isUnavailable: true };
    }
  }, []);

  const clearExistingClinicActivation = () => {
    setExistingClinicActivation(null);
  };

  const clearLicense = async () => {
    await LicenseService.clearLicense();
    setIsValid(false);
    setLicenseData(null);
    setIsOfflineGrace(false);
    setVerifyError(null);
    setPendingSetupToken(null);
    setExistingClinicActivation(null);
    setIsExistingClinicLicense(false);
  };

  const clearLocalLicenseState = useCallback(() => {
    setIsValid(false);
    setLicenseData(null);
    setIsOfflineGrace(false);
    setVerifyError(null);
    setPendingSetupToken(null);
    setExistingClinicActivation(null);
    setIsExistingClinicLicense(false);
  }, []);

  useEffect(() => {
    checkLicense();
  }, [checkLicense]);

  // Live runtime expiration enforcement: exact expiry timeout, periodic check, and focus/visibility checks.
  // Silent checks never flip isVerifying=true so valid users stay logged in across window switches.
  useEffect(() => {
    if (!isValid || !licenseData) return;

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const enforceIfExpiredNow = () => {
      if (cancelled) return false;
      const check = isLicenseExpiredOrRevoked(licenseData);
      if (check.invalid) {
        const msg =
          check.error ||
          "Votre période d'essai a expiré. Veuillez saisir une nouvelle clé de licence valide.";
        // Immediately kick user out of the app; also run silent verify in case license was renewed on server
        applyInvalidLicenseState(msg, {
          isExpired: check.isExpired,
          isRevoked: check.isRevoked,
          notifyAuth: true,
        });
        void checkLicense({ silent: true });
        return true;
      }
      return false;
    };

    const scheduleExpiryTimer = () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (licenseData.licenseType === 'lifetime' || !licenseData.expiresAt) return;
      const expiryMs = parseExpiryTimestamp(licenseData.expiresAt);
      if (expiryMs === null) return;

      const remaining = expiryMs - Date.now();
      if (remaining <= 0) {
        enforceIfExpiredNow();
        return;
      }

      const delay = Math.min(remaining, MAX_SETTIMEOUT_MS);
      timeoutId = setTimeout(() => {
        if (cancelled) return;
        if (!enforceIfExpiredNow()) {
          scheduleExpiryTimer();
        }
      }, delay);
    };

    if (!enforceIfExpiredNow()) {
      scheduleExpiryTimer();
    }

    const handleResumeCheck = () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      if (enforceIfExpiredNow()) return;
      if (Date.now() - lastRemoteCheckAtRef.current >= PERIODIC_REVERIFY_MS) {
        void checkLicense({ silent: true });
      }
    };

    const intervalId = setInterval(() => {
      if (cancelled) return;
      if (enforceIfExpiredNow()) return;
      void checkLicense({ silent: true });
    }, PERIODIC_REVERIFY_MS);

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleResumeCheck);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleResumeCheck);
    }

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      clearInterval(intervalId);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleResumeCheck);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleResumeCheck);
      }
    };
  }, [isValid, licenseData, applyInvalidLicenseState, checkLicense]);

  const edition = normalizeProductEdition(
    licenseData?.edition ?? existingClinicActivation?.edition
  );
  const editionName = licenseData?.editionName || getEditionCommercialName(edition);
  const maxDevices =
    typeof licenseData?.maxDevices === 'number'
      ? licenseData.maxDevices
      : typeof existingClinicActivation?.maxDevices === 'number'
      ? existingClinicActivation.maxDevices
      : null;

  return (
    <LicenseContext.Provider
      value={{
        isVerifying,
        isActivating,
        isValid,
        licenseData,
        edition,
        editionName,
        isSoloEdition: edition === 'SINGLE_USER',
        maxDevices,
        deviceId,
        verifyError,
        isOfflineGrace,
        existingClinicActivation,
        isExistingClinicLicense,
        pendingSetupToken,
        checkLicense,
        activateKey,
        clearExistingClinicActivation,
        clearLicense,
        clearLocalLicenseState,
      }}
    >
      {children}
    </LicenseContext.Provider>
  );
};

export const useLicense = (): LicenseContextType => {
  const context = useContext(LicenseContext);
  if (!context) {
    throw new Error('useLicense must be used within a LicenseProvider');
  }
  return context;
};
