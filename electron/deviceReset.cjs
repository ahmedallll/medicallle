/**
 * MediFlow DZ — Current Device Reset Coordinator
 *
 * Resets ONLY the local desktop installation on the current computer so it behaves
 * like a fresh installation ready for license re-entry and employee re-assignment,
 * while strictly preserving:
 *   - The persistent deviceId in license-config.json
 *   - All shared clinic records, employees, devices, and license activation in Supabase
 *   - Local backups, scanner identity, central Supabase config, and updater configuration
 */

'use strict';

const fs = require('fs');
const path = require('path');

const CLINIC_LOCAL_ASSET_DIRS = ['branding', 'product-images'];

function clearClinicLocalAssetDirectories(userDataDir) {
  if (!userDataDir || typeof userDataDir !== 'string') return;
  for (const dirName of CLINIC_LOCAL_ASSET_DIRS) {
    const targetDir = path.join(userDataDir, dirName);
    try {
      if (fs.existsSync(targetDir)) {
        fs.rmSync(targetDir, { recursive: true, force: true });
      }
    } catch (err) {
      console.warn(`[DeviceReset] Warning while clearing ${dirName}:`, err?.message || err);
    }
  }
}

async function performCurrentDeviceReset(deps, payload = {}) {
  const {
    modeInfo,
    database,
    client,
    userDataDir,
    getOrCreateDeviceId,
    getLicenseFilePath,
    getActiveClientSessionToken,
    onClearActiveToken,
    isArabic = () => false,
  } = deps || {};

  const ar = Boolean(typeof isArabic === 'function' ? isArabic() : isArabic);

  try {
    // 1. Require exact explicit confirmation text === 'RESET'
    if (!payload || payload.confirmation !== 'RESET') {
      return {
        success: false,
        statusCode: 400,
        error: ar
          ? 'يرجى كتابة RESET بأحرف كبيرة لتأكيد إعادة تعيين هذا الجهاز.'
          : 'Veuillez saisir exactement « RESET » en majuscules pour confirmer la réinitialisation.',
      };
    }

    // 2. Require connected Supabase cloud mode (fail closed)
    if (!modeInfo || modeInfo.configError) {
      return {
        success: false,
        statusCode: 503,
        error:
          modeInfo?.configError ||
          (ar
            ? 'تعذر التحقق من إعدادات الاتصال بالخادم المركزي.'
            : 'Configuration du serveur central invalide ou indisponible.'),
      };
    }

    if (!modeInfo.isRemote || (modeInfo.provider !== 'supabase' && modeInfo.provider !== 'express')) {
      return {
        success: false,
        statusCode: 400,
        error: ar
          ? 'تتطلب إعادة التعيين الكاملة الاتصال بالخادم السحابي (Supabase) لحماية بيانات العيادة.'
          : 'La réinitialisation complète requiert le mode cloud Supabase connecté afin de préserver les données de la clinique.',
      };
    }

    // 3. Resolve authoritative token and persistent deviceId
    const activeToken =
      typeof getActiveClientSessionToken === 'function' ? getActiveClientSessionToken() : null;
    const effectiveToken = String(payload?.token || activeToken || '').trim();
    if (!effectiveToken) {
      return {
        success: false,
        statusCode: 401,
        error: ar
          ? 'يلزم وجود جلسة مسؤول نشطة لإعادة تعيين هذا الجهاز.'
          : 'Une session administrateur active est requise pour réinitialiser cet appareil.',
      };
    }

    const currentDeviceId = typeof getOrCreateDeviceId === 'function' ? getOrCreateDeviceId() : null;
    if (!currentDeviceId || currentDeviceId === 'DEV-LOCAL-01') {
      return {
        success: false,
        statusCode: 500,
        error: ar
          ? 'تعذر تحديد معرف الجهاز الثابت.'
          : "Impossible de déterminer l'identifiant matériel permanent de l'appareil.",
      };
    }

    if (!client) {
      return {
        success: false,
        statusCode: 503,
        error: ar
          ? 'عميل المزامنة المركزي غير متاح.'
          : 'Client de synchronisation Supabase indisponible.',
      };
    }

    client.deviceId = currentDeviceId;

    // 4. Authoritative server-side session & ADMIN role validation (fail closed)
    let validationRes;
    try {
      validationRes = await client.validateSession(effectiveToken);
    } catch (valErr) {
      return {
        success: false,
        isSyncError: true,
        error: ar
          ? `تعذر التحقق من الجلسة مع الخادم: ${valErr?.message || String(valErr)}`
          : `Impossible de valider la session auprès du serveur : ${valErr?.message || String(valErr)}`,
      };
    }

    if (!validationRes || validationRes.valid !== true || !validationRes.session) {
      return {
        success: false,
        statusCode: 401,
        isRevoked: Boolean(validationRes?.isRevoked),
        error:
          validationRes?.error ||
          (ar
            ? 'الجلسة غير صالحة أو منتهية الصلاحية. يرجى تسجيل الدخول مجدداً.'
            : 'Session invalide, expirée ou révoquée. Aucune donnée locale n’a été supprimée.'),
      };
    }

    if (validationRes.session.role !== 'ADMIN') {
      return {
        success: false,
        statusCode: 403,
        isForbidden: true,
        error: ar
          ? 'تم رفض الوصول: يقتصر إعادة تعيين الجهاز على المسؤول (ADMIN) فقط.'
          : 'Accès refusé : seul un administrateur (ADMIN) peut réinitialiser cet appareil.',
      };
    }

    if (
      validationRes.session.deviceId &&
      String(validationRes.session.deviceId).trim() !== currentDeviceId
    ) {
      return {
        success: false,
        statusCode: 403,
        isForbidden: true,
        error: ar
          ? 'هذه الجلسة غير مرتبطة بهذا الجهاز.'
          : "Cette session n'est pas liée à cet ordinateur.",
      };
    }

    // 5. Flush pending sync queue & push latest local DB BEFORE deleting anything locally
    let flushRes;
    try {
      flushRes = await client.flushPendingSync(effectiveToken);
    } catch (flushErr) {
      return {
        success: false,
        isSyncError: true,
        error: ar
          ? `فشلت مزامنة التغييرات المعلقة: ${flushErr?.message || String(flushErr)}`
          : `Impossible de synchroniser les modifications en attente avant réinitialisation : ${flushErr?.message || String(flushErr)}`,
      };
    }

    if (!flushRes || flushRes.success !== true) {
      return {
        success: false,
        isSyncError: true,
        isRevoked: Boolean(flushRes?.isRevoked),
        authExpired: Boolean(flushRes?.authExpired),
        error:
          flushRes?.error ||
          (ar
            ? 'فشل إرسال التغييرات المحلية إلى السحابة. تم إلغاء إعادة التعيين حفاظاً على بياناتك.'
            : 'Échec de la synchronisation cloud des données en attente. Réinitialisation annulée pour protéger vos dossiers.'),
      };
    }

    let syncUpRes;
    try {
      syncUpRes = await client.syncUpReliable(effectiveToken);
    } catch (syncErr) {
      return {
        success: false,
        isSyncError: true,
        error: ar
          ? `فشلت المزامنة النهائية مع السحابة: ${syncErr?.message || String(syncErr)}`
          : `Échec de la synchronisation finale vers Supabase : ${syncErr?.message || String(syncErr)}`,
      };
    }

    if (
      !syncUpRes ||
      !syncUpRes.success ||
      syncUpRes.synced !== true ||
      syncUpRes.pendingSync === true ||
      syncUpRes.rejected
    ) {
      return {
        success: false,
        isSyncError: true,
        isRevoked: Boolean(syncUpRes?.isRevoked),
        authExpired: Boolean(syncUpRes?.authExpired),
        error:
          syncUpRes?.error ||
          syncUpRes?.syncError ||
          (ar
            ? 'تعذر تأكيد مزامنة السحابة بالكامل. لم يتم حذف أي بيانات محلية.'
            : 'La synchronisation cloud complète n’a pas pu être confirmée. Aucune donnée locale n’a été supprimée.'),
      };
    }

    const remainingQueue =
      typeof database.getPendingSyncQueue === 'function' ? database.getPendingSyncQueue() : [];
    if (Array.isArray(remainingQueue) && remainingQueue.length > 0) {
      return {
        success: false,
        isSyncError: true,
        pendingCount: remainingQueue.length,
        error: ar
          ? `لا يزال هناك ${remainingQueue.length} عنصر(عناصر) في انتظار المزامنة. تم إيقاف إعادة التعيين بأمان.`
          : `Il reste ${remainingQueue.length} élément(s) en attente de synchronisation. Réinitialisation annulée par sécurité.`,
      };
    }

    // 6. Stop Realtime & log out current remote session cleanly (NEVER revokes device or deletes clinic)
    if (typeof client.stopRealtimeSync === 'function') {
      await client.stopRealtimeSync().catch(() => {});
    }
    if (typeof client.logout === 'function') {
      await client.logout(effectiveToken).catch(() => {});
    }

    if (typeof onClearActiveToken === 'function') {
      onClearActiveToken();
    }
    client.currentSession = null;
    client.centralVersion = null;
    client.pendingSetupAuthorizationToken = null;
    client.pendingMigrationAuthorizationToken = null;
    client.pendingMigrationLicenseKey = null;

    // 7. Safely wipe & reinitialize ONLY active local SQLite database
    const dbResetRes = database.resetActiveClinicDatabase();
    if (!dbResetRes || !dbResetRes.success) {
      return {
        success: false,
        error:
          dbResetRes?.error ||
          (ar
            ? 'فشل إعادة تعيين قاعدة البيانات المحلية SQLite.'
            : 'Échec de réinitialisation de la base SQLite locale.'),
      };
    }

    // 8. Clear clinic-specific local asset cache folders (branding/, product-images/)
    clearClinicLocalAssetDirectories(userDataDir);

    // 9. Clear local license registration while strictly preserving persistent deviceId
    const clearedAt = new Date().toISOString();
    const licenseFile = typeof getLicenseFilePath === 'function' ? getLicenseFilePath() : null;
    if (!licenseFile) {
      return {
        success: false,
        error: 'Chemin de configuration de licence introuvable.',
      };
    }

    const licenseDir = path.dirname(licenseFile);
    if (!fs.existsSync(licenseDir)) {
      fs.mkdirSync(licenseDir, { recursive: true });
    }

    const clearedState = {
      deviceId: currentDeviceId,
      licenseCleared: true,
      clearedAt,
    };
    fs.writeFileSync(licenseFile, JSON.stringify(clearedState, null, 2), 'utf8');

    return {
      success: true,
      deviceId: currentDeviceId,
      clearedAt,
      dbPath: dbResetRes.dbPath,
    };
  } catch (err) {
    console.error('[DeviceReset] Unexpected error during device reset:', err);
    return {
      success: false,
      error: err?.message || String(err),
    };
  }
}

/**
 * Performs a safe pre-login local clinic profile reset (`device:reset-local-clinic`).
 *
 * Designed for when a computer has a previous local clinic profile in SQLite and needs
 * to join another existing clinic via the startup/login screen:
 *   1. Verifies invocation from the trusted application window.
 *   2. Validates explicit confirmation === 'RESET'.
 *   3. Creates a complete local backup (.sqlite + .json + local branding/product-images + pending sync metadata)
 *      in the local `backups` directory before touching any data. Aborts if backup fails.
 *   4. Stops existing Realtime subscriptions and local background sync state WITHOUT uploading,
 *      modifying, or deleting any remote Supabase clinic, license, employee, patient, or device records.
 *   5. Safely closes the active SQLite connection (aborts if SQLite cannot close safely) and resets
 *      only the active clinic SQLite database.
 *   6. Clears local clinic asset caches and stored commercial license while preserving the persistent
 *      deviceId and Supabase central backend configuration.
 */
async function performLocalClinicReset(deps, payload = {}) {
  const {
    database,
    client,
    userDataDir,
    backupDir,
    getOrCreateDeviceId,
    getLicenseFilePath,
    onClearActiveToken,
    isTrustedWindow = true,
    isArabic = () => false,
  } = deps || {};

  const ar = Boolean(typeof isArabic === 'function' ? isArabic() : isArabic);

  try {
    // 1. Verify trusted application window
    if (isTrustedWindow === false) {
      return {
        success: false,
        statusCode: 403,
        isUntrustedSender: true,
        error: ar
          ? 'تم رفض العملية: طلب إعادة التعيين لم يصدر من نافذة التطبيق الموثوقة.'
          : "Opération refusée : la demande de réinitialisation ne provient pas de la fenêtre principale de l'application.",
      };
    }

    // 2. Require exact confirmation text === 'RESET'
    if (!payload || payload.confirmation !== 'RESET') {
      return {
        success: false,
        statusCode: 400,
        error: ar
          ? 'يرجى كتابة RESET بأحرف كبيرة لتأكيد إعادة تعيين هذا الجهاز.'
          : 'Veuillez saisir exactement « RESET » en majuscules pour confirmer la réinitialisation.',
      };
    }

    if (!database || typeof database.resetActiveClinicDatabase !== 'function') {
      return {
        success: false,
        statusCode: 500,
        error: ar
          ? 'وحدة قاعدة البيانات المحلية غير متاحة.'
          : 'Module de base de données locale indisponible.',
      };
    }

    // 3. Resolve persistent hardware/installation deviceId
    const currentDeviceId = typeof getOrCreateDeviceId === 'function' ? getOrCreateDeviceId() : null;
    if (!currentDeviceId || currentDeviceId === 'DEV-LOCAL-01') {
      return {
        success: false,
        statusCode: 500,
        error: ar
          ? 'تعذر تحديد معرف الجهاز الثابت.'
          : "Impossible de déterminer l'identifiant matériel permanent de l'appareil.",
      };
    }

    // 4. Create automatic local backup BEFORE modifying or deleting anything
    if (typeof database.createLocalClinicResetBackup !== 'function') {
      return {
        success: false,
        isBackupError: true,
        error: ar
          ? 'وظيفة النسخ الاحتياطي المحلي التلقائي غير متاحة.'
          : 'La fonction de sauvegarde locale automatique est indisponible.',
      };
    }

    const backupRes = database.createLocalClinicResetBackup({
      userDataDir,
      backupDir,
      deviceId: currentDeviceId,
      simulateBackupFailure: Boolean(payload?.simulateBackupFailure),
    });

    if (!backupRes || !backupRes.success) {
      return {
        success: false,
        isBackupError: true,
        error:
          backupRes?.error ||
          (ar
            ? 'فشل إنشاء النسخة الاحتياطية المحلية. تم إلغاء إعادة التعيين لحماية بياناتك.'
            : 'Échec de la création de la sauvegarde locale. Réinitialisation annulée pour protéger vos données.'),
      };
    }

    // 5. Stop local Realtime subscriptions and clear local session state ONLY (no remote mutations/uploads)
    if (client) {
      client.deviceId = currentDeviceId;
      if (typeof client.stopRealtimeSync === 'function') {
        await client.stopRealtimeSync().catch(() => {});
      }
      client.currentSession = null;
      client.centralVersion = null;
      client.pendingSetupAuthorizationToken = null;
      client.pendingMigrationAuthorizationToken = null;
      client.pendingMigrationLicenseKey = null;
    }

    if (typeof onClearActiveToken === 'function') {
      onClearActiveToken();
    }

    // 6. Safely close & reset ONLY the active clinic SQLite database
    const dbResetRes = database.resetActiveClinicDatabase();
    if (!dbResetRes || !dbResetRes.success) {
      return {
        success: false,
        isSqliteCloseError: Boolean(dbResetRes?.isSqliteCloseError),
        error:
          dbResetRes?.error ||
          (ar
            ? 'فشل إعادة تعيين قاعدة البيانات المحلية SQLite. تم الحفاظ على البيانات الحالية.'
            : 'Échec de réinitialisation de la base SQLite locale. Les données existantes ont été préservées.'),
      };
    }

    // 7. Clear clinic-specific local asset cache folders (branding/, product-images/)
    //    (Already safely backed up in backupRes)
    clearClinicLocalAssetDirectories(userDataDir);

    // 8. Clear stored commercial license while strictly preserving persistent deviceId
    const clearedAt = new Date().toISOString();
    const licenseFile = typeof getLicenseFilePath === 'function' ? getLicenseFilePath() : null;
    if (!licenseFile) {
      return {
        success: false,
        error: 'Chemin de configuration de licence introuvable.',
      };
    }

    const licenseDir = path.dirname(licenseFile);
    if (!fs.existsSync(licenseDir)) {
      fs.mkdirSync(licenseDir, { recursive: true });
    }

    const clearedState = {
      deviceId: currentDeviceId,
      licenseCleared: true,
      clearedAt,
    };
    fs.writeFileSync(licenseFile, JSON.stringify(clearedState, null, 2), 'utf8');

    return {
      success: true,
      deviceId: currentDeviceId,
      clearedAt,
      dbPath: dbResetRes.dbPath,
      backupPath: backupRes.sqliteBackupPath || backupRes.jsonBackupPath,
      sqliteBackupPath: backupRes.sqliteBackupPath,
      jsonBackupPath: backupRes.jsonBackupPath,
      assetsBackupDir: backupRes.assetsBackupDir,
    };
  } catch (err) {
    console.error('[DeviceReset] Unexpected error during local clinic reset:', err);
    return {
      success: false,
      error: err?.message || String(err),
    };
  }
}

module.exports = {
  CLINIC_LOCAL_ASSET_DIRS,
  clearClinicLocalAssetDirectories,
  performCurrentDeviceReset,
  performLocalClinicReset,
};
