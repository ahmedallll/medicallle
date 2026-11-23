'use strict';

/**
 * Coordinates `auth:setup-cabinet` so remote/licensed clinic initialization ALWAYS
 * performs a fresh server-side license check and refreshes the short-lived `sat-`
 * authorization token immediately before calling `/clinic/setup`.
 */
async function executeSetupCabinet(payload, deps) {
  const {
    modeInfo,
    getAppSyncClient,
    database,
    auth,
    readStoredLicenseConfig,
    saveLicenseConfig,
    getOrCreateDeviceId,
    formatCentralServerError,
    onSessionToken,
  } = deps;

  if (modeInfo?.configError) {
    return { success: false, error: modeInfo.configError };
  }

  const stored = typeof readStoredLicenseConfig === 'function' ? readStoredLicenseConfig() : null;
  const resolvedKey = String(
    payload?.licenseKey ||
      payload?.clinic?.licenseKey ||
      (modeInfo?.isRemote ? stored?.licenseKey : '') ||
      ''
  )
    .trim()
    .toUpperCase();

  // Strict Dual-Mode Separation:
  // In LOCAL MODE (!modeInfo.isRemote), always perform pure local SQLite setup via auth.cjs
  // without contacting CentralBackend/ClinicSyncClient.
  if (!modeInfo?.isRemote) {
    const baseClinic = payload?.clinic || payload?.clinicSettings || {
      clinicName: payload?.clinicName,
      doctorName: payload?.doctorName,
      specialty: payload?.specialty,
      orderNumber: payload?.orderNumber,
      phone: payload?.phone,
      email: payload?.email,
      address: payload?.address,
      wilaya: payload?.wilaya,
      logo: payload?.logo,
      prescriptionPaperSize: payload?.prescriptionPaperSize,
      medicalDocumentPaperSize: payload?.medicalDocumentPaperSize,
    };
    const localRes = auth.setupInitialCabinetAndAdmin({
      ...payload,
      licenseKey: resolvedKey || payload?.licenseKey,
      clinic: {
        ...baseClinic,
        ...(resolvedKey ? { licenseKey: resolvedKey } : {}),
      },
      deviceId: payload?.deviceId || (typeof getOrCreateDeviceId === 'function' ? getOrCreateDeviceId() : undefined),
    });
    if (localRes?.success && resolvedKey && typeof saveLicenseConfig === 'function') {
      const existingStored = stored || {};
      saveLicenseConfig({
        ...existingStored,
        licenseKey: resolvedKey,
        status: existingStored.status || 'active',
        activatedAt: existingStored.activatedAt || new Date().toISOString(),
        expiresAt: existingStored.expiresAt !== undefined ? existingStored.expiresAt : null,
        lastVerifiedAt: existingStored.lastVerifiedAt || Date.now(),
        pendingSetupToken: null,
      });
    }
    return localRes;
  }

  if (!resolvedKey) {
    return {
      success: false,
      error: 'Clé de licence requise pour enregistrer la clinique.',
    };
  }

  const client = getAppSyncClient();
  const localDataRes = database.getDatabase();
  const existingData = localDataRes?.data || null;
  const persistentDeviceId = String(payload?.deviceId || getOrCreateDeviceId()).trim();

  // 1. Fresh verification immediately prior to initial clinic setup (same license key + persistent Device ID)
  let verifyRes;
  try {
    verifyRes = await client.verifyLicense(resolvedKey, stored?.lastVerifiedAt || null);
  } catch (err) {
    return {
      success: false,
      isUnavailable: true,
      error:
        typeof formatCentralServerError === 'function'
          ? formatCentralServerError(err)
          : err?.message || 'Service de vérification de licence temporairement indisponible.',
    };
  }

  if (!verifyRes || verifyRes.valid !== true) {
    return {
      success: false,
      isRevoked: Boolean(verifyRes?.isRevoked),
      isUnavailable: Boolean(verifyRes?.isUnavailable),
      isOfflineGraceExpired: Boolean(verifyRes?.isOfflineGraceExpired),
      isSetupTokenExpired: Boolean(verifyRes?.isSetupTokenExpired),
      error:
        verifyRes?.error ||
        "La vérification de la licence a échoué. Veuillez vérifier votre licence avant d'enregistrer la clinique.",
    };
  }

  if (verifyRes.isExistingClinic) {
    return {
      success: false,
      isExistingClinic: true,
      error:
        verifyRes?.error ||
        'Cette licence est déjà associée à une clinique enregistrée. Utilisez la connexion du personnel.',
    };
  }

  if (verifyRes.requiresClinicSetup !== true) {
    return {
      success: false,
      error:
        verifyRes?.error ||
        "La licence n'autorise pas la création initiale d'une clinique sur ce poste.",
    };
  }

  const freshToken =
    typeof verifyRes.setupAuthorizationToken === 'string'
      ? verifyRes.setupAuthorizationToken.trim()
      : '';
  if (!freshToken || !freshToken.startsWith('sat-')) {
    return {
      success: false,
      isUnavailable: Boolean(verifyRes?.isUnavailable),
      error:
        "Jeton d'autorisation d'installation invalide, manquant ou expiré. Veuillez d'abord activer la licence.",
    };
  }

  // Persist refreshed license & authorization token locally before calling /clinic/setup
  const existingStored = stored || {};
  if (typeof saveLicenseConfig === 'function') {
    saveLicenseConfig({
      ...existingStored,
      ...(verifyRes.licenseData || {}),
      licenseKey: resolvedKey,
      licenseType:
        verifyRes.licenseData?.licenseType !== undefined
          ? verifyRes.licenseData.licenseType
          : existingStored.licenseType ?? null,
      status: verifyRes.licenseData?.status || existingStored.status || 'active',
      activatedAt:
        verifyRes.licenseData?.activatedAt ||
        existingStored.activatedAt ||
        new Date().toISOString(),
      expiresAt:
        verifyRes.licenseData?.expiresAt !== undefined
          ? verifyRes.licenseData.expiresAt
          : existingStored.expiresAt || null,
      lastVerifiedAt: verifyRes.licenseData?.lastVerifiedAt || Date.now(),
      pendingSetupToken: freshToken,
    });
  }

  // 2. Submit initial clinic setup with freshly verified token (never fall back to stale tokens)
  try {
    const res = await client.setupInitialClinic({
      ...payload,
      licenseKey: resolvedKey,
      clinic: {
        ...(payload?.clinic || {}),
        licenseKey: resolvedKey,
      },
      deviceId: persistentDeviceId,
      setupAuthorizationToken: freshToken,
      existingData,
    });

    if (res && res.success) {
      const localSetupRes = auth.setupInitialCabinetAndAdmin({
        ...payload,
        licenseKey: resolvedKey,
        clinic: {
          ...(payload?.clinic || {}),
          licenseKey: resolvedKey,
        },
        deviceId: persistentDeviceId,
      });
      if (typeof onSessionToken === 'function') {
        onSessionToken(res.sessionToken, res);
      }
      const emergencyRecoveryCode =
        res.emergencyRecoveryCode || localSetupRes?.emergencyRecoveryCode;
      const mergedUser = res.user
        ? {
            ...res.user,
            permissions: res.user.permissions || localSetupRes?.user?.permissions || {},
            effectivePermissions:
              res.user.effectivePermissions || localSetupRes?.user?.effectivePermissions,
            isClinicOwner:
              typeof res.user.isClinicOwner === 'boolean'
                ? res.user.isClinicOwner
                : Boolean(localSetupRes?.user?.isClinicOwner ?? true),
          }
        : localSetupRes?.user;
      const finalKey = String(resolvedKey || res.clinic?.licenseKey || '')
        .trim()
        .toUpperCase();
      if (finalKey && typeof saveLicenseConfig === 'function') {
        const latestStored =
          (typeof readStoredLicenseConfig === 'function' ? readStoredLicenseConfig() : null) || {};
        saveLicenseConfig({
          licenseKey: finalKey,
          licenseType: res.licenseData?.licenseType ?? latestStored.licenseType ?? null,
          status: res.licenseData?.status || latestStored.status || 'active',
          activatedAt:
            res.licenseData?.activatedAt ||
            latestStored.activatedAt ||
            new Date().toISOString(),
          expiresAt:
            res.licenseData?.expiresAt !== undefined
              ? res.licenseData.expiresAt
              : latestStored.expiresAt || null,
          lastVerifiedAt: Date.now(),
          pendingSetupToken: null,
        });
      }
      return {
        ...res,
        user: mergedUser,
        emergencyRecoveryCode,
      };
    }

    return res || { success: false, error: 'Échec de création de la clinique.' };
  } catch (err) {
    return {
      success: false,
      error:
        typeof formatCentralServerError === 'function'
          ? formatCentralServerError(err)
          : err?.message || 'Erreur lors de la création de la clinique.',
    };
  }
}

module.exports = {
  executeSetupCabinet,
};
