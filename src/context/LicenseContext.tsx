/**
 * TechDesk DZ — License Management React Context
 * Manages licensing lifecycle, startup verification, activation state,
 * and device identification.
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { LicenseData, LicenseVerifyResult } from '../types/electron';
import { LicenseService } from '../services/licenseService';

export interface ExistingClinicActivationInfo {
  clinicName: string;
  doctorName?: string;
  licenseKey: string;
}

interface LicenseContextType {
  isVerifying: boolean;
  isActivating: boolean;
  isValid: boolean;
  licenseData: LicenseData | null;
  deviceId: string;
  verifyError: string | null;
  isOfflineGrace: boolean;
  existingClinicActivation: ExistingClinicActivationInfo | null;
  isExistingClinicLicense: boolean;
  pendingSetupToken: string | null;
  checkLicense: () => Promise<LicenseVerifyResult>;
  activateKey: (key: string) => Promise<{
    success: boolean;
    error?: string;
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

  const checkLicense = useCallback(async (): Promise<LicenseVerifyResult> => {
    setIsVerifying(true);
    setVerifyError(null);

    try {
      const devId = await LicenseService.getDeviceId();
      setDeviceId(devId);

      const result = await LicenseService.verifyLicense();

      if (result.valid) {
        let resolvedLicenseData = result.licenseData || null;
        if (!resolvedLicenseData?.licenseKey) {
          const stored = await LicenseService.getStoredLicense();
          if (stored) {
            resolvedLicenseData = { ...stored, ...resolvedLicenseData, licenseKey: resolvedLicenseData?.licenseKey || stored.licenseKey };
          }
        }
        setIsValid(true);
        setLicenseData(resolvedLicenseData);
        setIsOfflineGrace(Boolean(result.isOfflineGrace));
        setPendingSetupToken(result.setupAuthorizationToken || null);
        setVerifyError(null);

        const isExisting = Boolean(
          result.isExistingClinic ||
          result.requiresEmployeeLogin ||
          resolvedLicenseData?.isExistingClinic
        );
        setIsExistingClinicLicense(isExisting);

        if (isExisting && result.requiresEmployeeLogin) {
          const resolvedClinic = result.clinic || resolvedLicenseData?.clinic;
          setExistingClinicActivation({
            clinicName: resolvedClinic?.clinicName || 'Cabinet Médical',
            doctorName: resolvedClinic?.doctorName,
            licenseKey: (resolvedLicenseData?.licenseKey || (resolvedClinic as any)?.licenseKey || '').trim().toUpperCase(),
          });
        } else {
          setExistingClinicActivation(null);
        }
      } else {
        const stored = await LicenseService.getStoredLicense().catch(() => null);
        const preserveExistingClinic = Boolean(
          result.isUnavailable && (result.isExistingClinic || stored?.isExistingClinic)
        );
        setIsValid(false);
        setIsOfflineGrace(false);
        setPendingSetupToken(null);
        if (preserveExistingClinic) {
          const fallbackData = result.licenseData || stored || null;
          const preservedClinic = result.clinic || fallbackData?.clinic;
          setLicenseData(fallbackData);
          setIsExistingClinicLicense(true);
          setExistingClinicActivation({
            clinicName: preservedClinic?.clinicName || 'Cabinet Médical',
            doctorName: preservedClinic?.doctorName,
            licenseKey: (fallbackData?.licenseKey || (preservedClinic as any)?.licenseKey || '').trim().toUpperCase(),
          });
        } else {
          setLicenseData(null);
          setExistingClinicActivation(null);
          setIsExistingClinicLicense(false);
        }
        setVerifyError(result.error || 'Licence invalide ou révoquée.');
      }

      setIsVerifying(false);
      return result;
    } catch (err: any) {
      const stored = await LicenseService.getStoredLicense().catch(() => null);
      setIsValid(false);
      setIsOfflineGrace(false);
      setPendingSetupToken(null);
      if (stored?.isExistingClinic && stored.licenseKey) {
        setLicenseData(stored);
        setIsExistingClinicLicense(true);
        setExistingClinicActivation({
          clinicName: stored.clinic?.clinicName || 'Cabinet Médical',
          doctorName: stored.clinic?.doctorName,
          licenseKey: stored.licenseKey.trim().toUpperCase(),
        });
      } else {
        setLicenseData(null);
        setExistingClinicActivation(null);
        setIsExistingClinicLicense(false);
      }
      const errMsg = err?.message || 'Erreur lors de la vérification de la licence.';
      setVerifyError(errMsg);
      setIsVerifying(false);
      return { valid: false, isUnavailable: true, error: errMsg };
    }
  }, []);

  const activateKey = useCallback(async (key: string): Promise<{
    success: boolean;
    error?: string;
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
        const isExisting = Boolean(result.isExistingClinic || result.requiresEmployeeLogin);
        setIsValid(true);
        setLicenseData(resolvedLicenseData);
        setIsOfflineGrace(false);
        setPendingSetupToken(result.setupAuthorizationToken || null);
        setIsExistingClinicLicense(isExisting);
        setVerifyError(null);
        setIsActivating(false);

        if (result.requiresEmployeeLogin || result.isExistingClinic) {
          const resolvedClinic = result.clinic || resolvedLicenseData?.clinic;
          const info: ExistingClinicActivationInfo = {
            clinicName: resolvedClinic?.clinicName || 'Cabinet Médical',
            doctorName: resolvedClinic?.doctorName,
            licenseKey: key.trim().toUpperCase(),
          };
          setExistingClinicActivation(info);
          return {
            success: true,
            isExistingClinic: true,
            requiresEmployeeLogin: true,
            clinic: resolvedClinic || info,
          };
        } else {
          setExistingClinicActivation(null);
        }

        return { success: true, isNewClinic: result.isNewClinic };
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

  return (
    <LicenseContext.Provider
      value={{
        isVerifying,
        isActivating,
        isValid,
        licenseData,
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
