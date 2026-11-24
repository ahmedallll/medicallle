'use strict';

function buildCompleteSetupPayload(payload, baseClinic, resolvedKey, edition, persistentDeviceId, extra = {}) {
  return {
    ...payload,
    ...extra,
    edition,
    licenseKey: resolvedKey || payload?.licenseKey,
    clinic: {
      ...baseClinic,
      ...(extra.clinicId ? { id: extra.clinicId } : {}),
      edition,
      ...(resolvedKey ? { licenseKey: resolvedKey } : {}),
    },
    deviceId: persistentDeviceId || payload?.deviceId,
  };
}

function hydrateLocalClinicSnapshot(client, database, remotePayload, resolvedKey) {
  if (!remotePayload) return { success: true };

  if (remotePayload.databaseData && database && typeof database.saveDatabase === 'function') {
    const saveRes = database.saveDatabase(remotePayload.databaseData);
    if (!saveRes || !saveRes.success) {
      return {
        success: false,
        stage: 'LOCAL_DATABASE_HYDRATION',
        error: saveRes?.error || 'Échec de sauvegarde locale du snapshot initial de la clinique.',
      };
    }
  }

  if (remotePayload.clinic && client && typeof client.persistLocalClinicRecord === 'function') {
    client.persistLocalClinicRecord(remotePayload.clinic, resolvedKey);
  }

  if (client && typeof client.setCentralSyncVersion === 'function') {
    const version = Number.isInteger(remotePayload.version) ? remotePayload.version : 1;
    client.setCentralSyncVersion(version);
  }

  return { success: true };
}

function mergeRemoteUserWithLocal(remoteUser, localSetupRes) {
  if (!remoteUser) return localSetupRes?.user;
  return {
    ...remoteUser,
    permissions: remoteUser.permissions || localSetupRes?.user?.permissions || {},
    effectivePermissions:
      remoteUser.effectivePermissions || localSetupRes?.user?.effectivePermissions,
    isClinicOwner:
      typeof remoteUser.isClinicOwner === 'boolean'
        ? remoteUser.isClinicOwner
        : Boolean(localSetupRes?.user?.isClinicOwner ?? true),
  };
}

/**
 * Coordinates `auth:setup-cabinet` so:
 * - Local Mode executes strictly locally via SQLite preflight + transactional setup + verification
 * - Remote Mode executes preflight -> fresh license check -> remote clinic setup (or safe checkpoint resume)
 *   -> local SQLite initialization -> final setup verification before reporting success.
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
    onLocalSession,
  } = deps;

  if (modeInfo?.configError) {
    return { success: false, stage: 'MODE_CONFIGURATION', error: modeInfo.configError };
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

  // Preflight SQLite Schema Verification in both modes before mutating remote or local state
  if (database && typeof database.verifyAndRepairSetupSchema === 'function') {
    console.log('[Setup][LOCAL_DATABASE_PREFLIGHT] Running preflight SQLite schema check...');
    const preflightRes = database.verifyAndRepairSetupSchema();
    if (!preflightRes || !preflightRes.success) {
      console.error(
        `[Setup][LOCAL_DATABASE_PREFLIGHT] Failed: ${preflightRes?.error || 'Unknown schema error'}`
      );
      return {
        success: false,
        stage: 'LOCAL_DATABASE_PREFLIGHT',
        code: preflightRes?.code,
        error: preflightRes?.error || 'Échec de vérification du schéma SQLite local.',
      };
    }
  }

  // Strict Dual-Mode Separation:
  // In LOCAL MODE (!modeInfo.isRemote), always perform pure local SQLite setup via auth.cjs
  // without contacting CentralBackend/ClinicSyncClient.
  if (!modeInfo?.isRemote) {
    const localEdition =
      stored?.edition ||
      payload?.edition ||
      payload?.clinic?.edition ||
      payload?.licenseData?.edition ||
      'MULTI_USER';
    const persistentDevId =
      payload?.deviceId || (typeof getOrCreateDeviceId === 'function' ? getOrCreateDeviceId() : undefined);

    const localRes = auth.setupInitialCabinetAndAdmin(
      buildCompleteSetupPayload(payload, baseClinic, resolvedKey, localEdition, persistentDevId)
    );

    if (!localRes || !localRes.success) {
      return {
        ...(localRes || {}),
        success: false,
        stage: localRes?.stage || 'LOCAL_CLINIC_INSERT',
        error: localRes?.error || "Échec de l'initialisation locale du cabinet.",
      };
    }

    // Verify full local setup readiness before confirming success
    if (typeof auth.checkSetupStatus === 'function') {
      const verifyStatus = auth.checkSetupStatus({
        expectedLicenseKey: resolvedKey && resolvedKey !== 'MEDI-CLINIC-KEY' ? resolvedKey : null,
      });
      if (!verifyStatus || !verifyStatus.isSetupComplete) {
        console.error(
          `[Setup][FINAL_SETUP_VERIFICATION] Local setup incomplete after transaction: ${(verifyStatus?.missingRequirements || []).join(', ')}`
        );
        return {
          success: false,
          stage: 'FINAL_SETUP_VERIFICATION',
          error:
            verifyStatus?.error ||
            'La vérification finale de la base SQLite locale a indiqué une configuration incomplète.',
        };
      }
    }

    if (typeof onLocalSession === 'function' && localRes.sessionToken) {
      onLocalSession(localRes.sessionToken, localRes);
    }

    if (resolvedKey && typeof saveLicenseConfig === 'function') {
      const existingStored = stored || {};
      saveLicenseConfig({
        ...existingStored,
        licenseKey: resolvedKey,
        edition: localRes.edition || localEdition,
        editionName: localRes.editionName || existingStored.editionName,
        maxDevices: existingStored.maxDevices ?? null,
        status: existingStored.status || 'active',
        activatedAt: existingStored.activatedAt || new Date().toISOString(),
        expiresAt: existingStored.expiresAt !== undefined ? existingStored.expiresAt : null,
        lastVerifiedAt: existingStored.lastVerifiedAt || Date.now(),
        pendingSetupToken: null,
        pendingRemoteSetup: null,
      });
    }

    return localRes;
  }

  if (!resolvedKey) {
    return {
      success: false,
      stage: 'LICENSE_VERIFICATION',
      error: 'Clé de licence requise pour enregistrer la clinique.',
    };
  }

  const client = getAppSyncClient();
  const localDataRes = database.getDatabase();
  const existingData = localDataRes?.data || null;
  const persistentDeviceId = String(
    payload?.deviceId || (typeof getOrCreateDeviceId === 'function' ? getOrCreateDeviceId() : '')
  ).trim();

  const completeLocalSetupForRemoteResult = (remoteRes, editionFallback) => {
    const authoritativeEdition =
      remoteRes.licenseData?.edition ||
      remoteRes.edition ||
      remoteRes.clinic?.edition ||
      editionFallback;

    const hydrationRes = hydrateLocalClinicSnapshot(client, database, remoteRes, resolvedKey);
    if (!hydrationRes.success) {
      return {
        success: false,
        partialRemoteSuccess: true,
        remoteClinicCreated: true,
        clinic: remoteRes.clinic,
        stage: hydrationRes.stage,
        error: hydrationRes.error,
      };
    }

    const localSetupRes = auth.setupInitialCabinetAndAdmin(
      buildCompleteSetupPayload(
        payload,
        baseClinic,
        resolvedKey,
        authoritativeEdition,
        persistentDeviceId,
        {
          clinicId: remoteRes.clinic?.id,
          adminId: remoteRes.user?.id,
          edition: authoritativeEdition,
          licenseData: remoteRes.licenseData,
        }
      )
    );

    if (!localSetupRes || !localSetupRes.success) {
      const failedStage = localSetupRes?.stage || 'LOCAL_CLINIC_INSERT';
      console.error(
        `[Setup][${failedStage}] Remote clinic created (id=${remoteRes.clinic?.id || 'unknown'}), but local SQLite initialization failed: ${localSetupRes?.error || 'Unknown error'}`
      );
      return {
        success: false,
        partialRemoteSuccess: true,
        remoteClinicCreated: true,
        clinic: remoteRes.clinic,
        stage: failedStage,
        code: localSetupRes?.code,
        error:
          localSetupRes?.error ||
          "La clinique a été enregistrée sur le serveur central, mais l'initialisation locale SQLite a échoué.",
      };
    }

    if (typeof auth.checkSetupStatus === 'function') {
      console.log('[Setup][FINAL_SETUP_VERIFICATION] Verifying complete local SQLite state...');
      const setupStatus = auth.checkSetupStatus({ expectedLicenseKey: resolvedKey });
      if (!setupStatus || !setupStatus.isSetupComplete) {
        const missing = (setupStatus?.missingRequirements || []).join(', ');
        console.error(
          `[Setup][FINAL_SETUP_VERIFICATION] Verification failed after remote+local setup: ${missing}`
        );
        return {
          success: false,
          partialRemoteSuccess: true,
          remoteClinicCreated: true,
          clinic: remoteRes.clinic,
          stage: 'FINAL_SETUP_VERIFICATION',
          error:
            setupStatus?.error ||
            `Initialisation locale incomplète après création distante (${missing || 'FINAL_SETUP_VERIFICATION'}).`,
        };
      }
    }

    const emergencyRecoveryCode =
      remoteRes.emergencyRecoveryCode || localSetupRes?.emergencyRecoveryCode;
    const mergedUser = mergeRemoteUserWithLocal(remoteRes.user, localSetupRes);

    if (typeof onSessionToken === 'function' && remoteRes.sessionToken) {
      onSessionToken(remoteRes.sessionToken, {
        ...remoteRes,
        user: mergedUser,
      });
    }

    const finalKey = String(resolvedKey || remoteRes.clinic?.licenseKey || '')
      .trim()
      .toUpperCase();
    if (finalKey && typeof saveLicenseConfig === 'function') {
      const latestStored =
        (typeof readStoredLicenseConfig === 'function' ? readStoredLicenseConfig() : null) || {};
      saveLicenseConfig({
        ...latestStored,
        licenseKey: finalKey,
        edition: authoritativeEdition,
        editionName:
          remoteRes.licenseData?.editionName ||
          remoteRes.editionName ||
          remoteRes.clinic?.editionName ||
          latestStored.editionName,
        maxDevices:
          remoteRes.licenseData?.maxDevices !== undefined
            ? remoteRes.licenseData.maxDevices
            : latestStored.maxDevices ?? null,
        licenseType: remoteRes.licenseData?.licenseType ?? latestStored.licenseType ?? null,
        status: remoteRes.licenseData?.status || latestStored.status || 'active',
        activatedAt:
          remoteRes.licenseData?.activatedAt ||
          latestStored.activatedAt ||
          new Date().toISOString(),
        expiresAt:
          remoteRes.licenseData?.expiresAt !== undefined
            ? remoteRes.licenseData.expiresAt
            : latestStored.expiresAt || null,
        lastVerifiedAt: Date.now(),
        pendingSetupToken: null,
        pendingRemoteSetup: null,
      });
    }

    return {
      ...remoteRes,
      success: true,
      clinic: remoteRes.clinic,
      user: mergedUser,
      emergencyRecoveryCode,
    };
  };

  // Safe Recovery Path: Resume local SQLite initialization if remote clinic was already created
  const pendingRemote = stored?.pendingRemoteSetup;
  const matchesPendingRemote = Boolean(
    pendingRemote &&
      pendingRemote.remoteClinicCreated === true &&
      String(pendingRemote.licenseKey || '').trim().toUpperCase() === resolvedKey &&
      String(pendingRemote.deviceId || '').trim() === persistentDeviceId
  );

  if (matchesPendingRemote) {
    const localCheck =
      typeof auth.checkSetupStatus === 'function'
        ? auth.checkSetupStatus({ expectedLicenseKey: resolvedKey })
        : { isSetupComplete: false };

    if (!localCheck?.isSetupComplete) {
      console.log(
        `[Setup][REMOTE_CLINIC_REGISTRATION] Resuming local initialization from saved remote clinic checkpoint (clinicId=${pendingRemote.clinic?.id || 'unknown'})...`
      );
      const resumeResult = completeLocalSetupForRemoteResult(
        pendingRemote,
        pendingRemote.edition || stored?.edition || 'MULTI_USER'
      );
      if (resumeResult.success) {
        return {
          ...resumeResult,
          resumedFromRemoteCheckpoint: true,
        };
      }
      return resumeResult;
    }
  }

  // 1. Fresh verification immediately prior to initial clinic setup (same license key + persistent Device ID)
  console.log('[Setup][LICENSE_VERIFICATION] Performing fresh server-side license verification...');
  let verifyRes;
  try {
    verifyRes = await client.verifyLicense(resolvedKey, stored?.lastVerifiedAt || null);
  } catch (err) {
    return {
      success: false,
      stage: 'LICENSE_VERIFICATION',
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
      stage: 'LICENSE_VERIFICATION',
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
    const localCheck =
      typeof auth.checkSetupStatus === 'function'
        ? auth.checkSetupStatus({ expectedLicenseKey: resolvedKey })
        : { isSetupComplete: false };

    // Explicit partial-setup recovery fallback when checkpoint was missing on an incomplete local DB
    if (
      payload?.resumePendingRemoteSetup === true &&
      !localCheck?.isSetupComplete &&
      typeof client.authorizeDevice === 'function' &&
      payload?.admin?.username &&
      payload?.admin?.password
    ) {
      console.log(
        '[Setup][REMOTE_CLINIC_REGISTRATION] Server clinic already exists while local SQLite is incomplete; verifying owner credentials via authorizeDevice to resume local setup...'
      );
      try {
        const authRecoveryRes = await client.authorizeDevice({
          licenseKey: resolvedKey,
          deviceId: persistentDeviceId,
          deviceName: payload?.deviceName || 'Poste Administrateur Principal',
          username: payload.admin.username,
          password: payload.admin.password,
        });
        if (authRecoveryRes && authRecoveryRes.success) {
          const recoveredRes = completeLocalSetupForRemoteResult(
            {
              ...authRecoveryRes,
              sessionToken: authRecoveryRes.token || authRecoveryRes.sessionToken,
              edition:
                authRecoveryRes.licenseData?.edition ||
                authRecoveryRes.clinic?.edition ||
                verifyRes.edition ||
                stored?.edition ||
                'MULTI_USER',
            },
            verifyRes.edition || stored?.edition || 'MULTI_USER'
          );
          if (recoveredRes.success) {
            return {
              ...recoveredRes,
              resumedFromRemoteCheckpoint: true,
            };
          }
          return recoveredRes;
        }
      } catch {}
    }

    return {
      success: false,
      stage: 'LICENSE_VERIFICATION',
      isExistingClinic: true,
      error:
        verifyRes?.error ||
        'Cette licence est déjà associée à une clinique enregistrée. Utilisez la connexion du personnel.',
    };
  }

  if (verifyRes.requiresClinicSetup !== true) {
    return {
      success: false,
      stage: 'LICENSE_VERIFICATION',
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
      stage: 'LICENSE_VERIFICATION',
      isUnavailable: Boolean(verifyRes?.isUnavailable),
      error:
        "Jeton d'autorisation d'installation invalide, manquant ou expiré. Veuillez d'abord activer la licence.",
    };
  }

  // Persist refreshed license & authorization token locally before calling /clinic/setup
  const existingStored = stored || {};
  const verifiedEdition =
    verifyRes.licenseData?.edition ||
    verifyRes.edition ||
    existingStored.edition ||
    'MULTI_USER';

  if (typeof saveLicenseConfig === 'function') {
    saveLicenseConfig({
      ...existingStored,
      ...(verifyRes.licenseData || {}),
      licenseKey: resolvedKey,
      edition: verifiedEdition,
      editionName: verifyRes.licenseData?.editionName || verifyRes.editionName || existingStored.editionName,
      maxDevices:
        verifyRes.licenseData?.maxDevices !== undefined
          ? verifyRes.licenseData.maxDevices
          : verifyRes.maxDevices !== undefined
          ? verifyRes.maxDevices
          : existingStored.maxDevices ?? null,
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
    console.log('[Setup][REMOTE_CLINIC_REGISTRATION] Registering clinic on central server...');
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
      const authoritativeEdition =
        res.licenseData?.edition ||
        res.edition ||
        res.clinic?.edition ||
        verifiedEdition;

      // Save recoverable checkpoint BEFORE local SQLite init so partial failure can safely resume
      if (typeof saveLicenseConfig === 'function') {
        const latestStored =
          (typeof readStoredLicenseConfig === 'function' ? readStoredLicenseConfig() : null) || {};
        saveLicenseConfig({
          ...latestStored,
          ...(res.licenseData || {}),
          licenseKey: resolvedKey,
          edition: authoritativeEdition,
          editionName:
            res.licenseData?.editionName ||
            res.editionName ||
            res.clinic?.editionName ||
            latestStored.editionName,
          maxDevices:
            res.licenseData?.maxDevices !== undefined
              ? res.licenseData.maxDevices
              : latestStored.maxDevices ?? null,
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
          pendingRemoteSetup: {
            remoteClinicCreated: true,
            licenseKey: resolvedKey,
            deviceId: persistentDeviceId,
            edition: authoritativeEdition,
            editionName: res.licenseData?.editionName || res.editionName || res.clinic?.editionName,
            clinic: res.clinic || null,
            user: res.user || null,
            licenseData: res.licenseData || null,
            sessionToken: res.sessionToken || null,
            session: res.session || null,
            databaseData: res.databaseData || null,
            version: Number.isInteger(res.version) ? res.version : 1,
            emergencyRecoveryCode: res.emergencyRecoveryCode || null,
            createdAt: new Date().toISOString(),
          },
        });
      }

      return completeLocalSetupForRemoteResult(res, verifiedEdition);
    }

    return {
      ...(res || {}),
      success: false,
      stage: res?.stage || 'REMOTE_CLINIC_REGISTRATION',
      error: res?.error || 'Échec de création de la clinique.',
    };
  } catch (err) {
    console.error('[Setup][REMOTE_CLINIC_REGISTRATION] Central setup request error:', err?.message || err);
    return {
      success: false,
      stage: 'REMOTE_CLINIC_REGISTRATION',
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
