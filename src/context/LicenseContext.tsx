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
  checkLicense: () => Promise<LicenseVerifyResult>;
  activateKey: (key: string) => Promise<{
    success: boolean;
    error?: string;
    isExistingClinic?: boolean;
    isNewClinic?: boolean;
    requiresEmployeeLogin?: boolean;
    clinic?: any;
  }>;
  clearExistingClinicActivation: () => void;
  clearLicense: () => Promise<void>;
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

  const checkLicense = useCallback(async (): Promise<LicenseVerifyResult> => {
    setIsVerifying(true);
    setVerifyError(null);

    try {
      const devId = await LicenseService.getDeviceId();
      setDeviceId(devId);

      const result = await LicenseService.verifyLicense();

      if (result.valid) {
        setIsValid(true);
        setLicenseData(result.licenseData || null);
        setIsOfflineGrace(Boolean(result.isOfflineGrace));
        setVerifyError(null);
      } else {
        setIsValid(false);
        setLicenseData(null);
        setIsOfflineGrace(false);
        setVerifyError(result.error || 'Licence invalide ou révoquée.');
      }

      setIsVerifying(false);
      return result;
    } catch (err: any) {
      setIsValid(false);
      setLicenseData(null);
      setIsOfflineGrace(false);
      const errMsg = err?.message || 'Erreur lors de la vérification de la licence.';
      setVerifyError(errMsg);
      setIsVerifying(false);
      return { valid: false, error: errMsg };
    }
  }, []);

  const activateKey = useCallback(async (key: string): Promise<{
    success: boolean;
    error?: string;
    isExistingClinic?: boolean;
    isNewClinic?: boolean;
    requiresEmployeeLogin?: boolean;
    clinic?: any;
  }> => {
    setIsActivating(true);
    setVerifyError(null);

    try {
      const result = await LicenseService.activateLicense(key);
      if (result.valid) {
        setIsValid(true);
        setLicenseData(result.licenseData || null);
        setIsOfflineGrace(false);
        setVerifyError(null);
        setIsActivating(false);

        if (result.requiresEmployeeLogin && result.clinic) {
          const info: ExistingClinicActivationInfo = {
            clinicName: result.clinic.clinicName,
            doctorName: result.clinic.doctorName,
            licenseKey: key.trim().toUpperCase(),
          };
          setExistingClinicActivation(info);
          return {
            success: true,
            isExistingClinic: true,
            requiresEmployeeLogin: true,
            clinic: result.clinic,
          };
        } else {
          setExistingClinicActivation(null);
        }

        return { success: true, isNewClinic: result.isNewClinic };
      } else {
        setIsValid(false);
        setLicenseData(null);
        setIsOfflineGrace(false);
        const err = result.error || 'Activation échouée. Veuillez vérifier votre clé.';
        setVerifyError(err);
        setIsActivating(false);
        return { success: false, error: err };
      }
    } catch (err: any) {
      setIsValid(false);
      const errMsg = err?.message || 'Erreur de connexion lors de l\'activation.';
      setVerifyError(errMsg);
      setIsActivating(false);
      return { success: false, error: errMsg };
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
    setExistingClinicActivation(null);
  };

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
        checkLicense,
        activateKey,
        clearExistingClinicActivation,
        clearLicense,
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
