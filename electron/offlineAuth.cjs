/**
 * MediFlow DZ — Phase 2 Secure Offline Authentication & Encrypted Credential Envelope Engine
 *
 * Security invariants:
 * - Zero plaintext passwords stored on disk or in SQLite.
 * - Passwords verified with Node crypto.scryptSync + random salt + crypto.timingSafeEqual.
 * - Full credential metadata envelope encrypted via Electron safeStorage (DPAPI / Keychain / libsecret).
 * - Fails closed if safeStorage encryption/decryption is unavailable.
 * - Strict binding to (clinic_id, member_id, device_id) verified inside both SQLite and decrypted envelope.
 * - Never fabricates Supabase JWTs or sess_cen_* tokens; uses explicit local offlineSessionId only.
 * - Enforces offline lease window (24h), commercial license validity & offline grace, device revocation,
 *   account activation, forced password change online-only rule, and failed-attempt rate limiting.
 */

'use strict';

const crypto = require('crypto');
const rbac = require('./rbac.cjs');

const OFFLINE_AUTH_LEASE_MS = 24 * 60 * 60 * 1000; // 24 hours
const LICENSE_OFFLINE_GRACE_MS = 24 * 60 * 60 * 1000; // 24 hours
const OFFLINE_MAX_FAILED_ATTEMPTS = 5;
const OFFLINE_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

function parseExpiryTimestamp(rawVal) {
  if (!rawVal) return null;
  if (typeof rawVal === 'number') {
    return Number.isFinite(rawVal) ? rawVal : null;
  }
  const str = String(rawVal).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-').map(Number);
    return Date.UTC(y, m - 1, d, 23, 59, 59, 999);
  }
  const ms = Date.parse(str);
  return Number.isFinite(ms) ? ms : null;
}

function isSafeStorageAvailable(safeStorage) {
  if (!safeStorage) return false;
  try {
    if (typeof safeStorage.isEncryptionAvailable !== 'function') return false;
    if (!safeStorage.isEncryptionAvailable()) return false;
    return (
      typeof safeStorage.encryptString === 'function' &&
      typeof safeStorage.decryptString === 'function'
    );
  } catch {
    return false;
  }
}

function hashPasswordScrypt(password, saltHex = null) {
  const pwd = String(password || '');
  if (!pwd) {
    throw new Error('Password required for verifier derivation.');
  }
  const effectiveSaltHex = saltHex || crypto.randomBytes(16).toString('hex');
  const saltBuf = Buffer.from(effectiveSaltHex, 'hex');
  const hashBuf = crypto.scryptSync(pwd, saltBuf, SCRYPT_KEYLEN, SCRYPT_OPTIONS);
  return {
    salt: effectiveSaltHex,
    passwordVerifierHash: hashBuf.toString('hex'),
  };
}

function verifyPasswordScrypt(password, saltHex, expectedHashHex) {
  if (!password || !saltHex || !expectedHashHex) return false;
  try {
    const saltBuf = Buffer.from(String(saltHex), 'hex');
    const expectedBuf = Buffer.from(String(expectedHashHex), 'hex');
    if (saltBuf.length === 0 || expectedBuf.length === 0) return false;
    const derived = crypto.scryptSync(String(password), saltBuf, expectedBuf.length, SCRYPT_OPTIONS);
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

function sealEnvelope(envelopeObj, safeStorage) {
  if (!isSafeStorageAvailable(safeStorage)) {
    throw new Error('SAFE_STORAGE_UNAVAILABLE');
  }
  const serialized = JSON.stringify(envelopeObj);
  const encryptedBuf = safeStorage.encryptString(serialized);
  return Buffer.from(encryptedBuf).toString('base64');
}

function unsealEnvelope(encryptedBase64, safeStorage) {
  if (!isSafeStorageAvailable(safeStorage)) {
    return { ok: false, reason: 'safe_storage_unavailable' };
  }
  if (!encryptedBase64 || typeof encryptedBase64 !== 'string') {
    return { ok: false, reason: 'missing_envelope' };
  }
  try {
    const buf = Buffer.from(encryptedBase64, 'base64');
    if (buf.length === 0) {
      return { ok: false, reason: 'empty_envelope' };
    }
    const decryptedStr = safeStorage.decryptString(buf);
    const parsed = JSON.parse(decryptedStr);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, reason: 'invalid_envelope_payload' };
    }
    return { ok: true, envelope: parsed };
  } catch {
    return { ok: false, reason: 'envelope_decryption_failed' };
  }
}

function validateLicenseForOfflineAccess(licenseConfig, nowMs, isArabic = false) {
  if (!licenseConfig || licenseConfig.licenseCleared === true || !licenseConfig.licenseKey) {
    return {
      valid: false,
      code: 'license_missing',
      error: isArabic
        ? 'لا يوجد ترخيص نشط مسجل على هذا الجهاز.'
        : 'Aucune licence commerciale active enregistrée sur cet appareil.',
    };
  }

  const normalizedStatus = String(licenseConfig.status || 'active').trim().toLowerCase();
  if (['revoked', 'expired', 'suspended', 'disabled', 'inactive'].includes(normalizedStatus)) {
    return {
      valid: false,
      code: 'license_revoked_or_expired',
      isRevoked: normalizedStatus === 'revoked',
      error: isArabic
        ? 'تم إلغاء الترخيص أو انتهت صلاحيته. يرجى الاتصال بالإنترنت للتحقق.'
        : 'La licence commerciale est révoquée ou expirée. Connexion Internet requise.',
    };
  }

  if (licenseConfig.licenseType !== 'lifetime' && licenseConfig.expiresAt) {
    const expiryMs = parseExpiryTimestamp(licenseConfig.expiresAt);
    if (expiryMs !== null && nowMs > expiryMs) {
      return {
        valid: false,
        code: 'license_expired',
        error: isArabic
          ? 'انتهت صلاحية الترخيص التجريبي. يرجى التجديد أو الاتصال بالإنترنت.'
          : "Votre licence d'essai a expiré. Veuillez vous connecter à Internet.",
      };
    }
  }

  const lastVerifiedMs = Number(licenseConfig.lastVerifiedAt || 0);
  if (!lastVerifiedMs || nowMs - lastVerifiedMs > LICENSE_OFFLINE_GRACE_MS) {
    return {
      valid: false,
      code: 'license_offline_grace_expired',
      isOfflineGraceExpired: true,
      error: isArabic
        ? 'انتهت مهلة التحقق من الترخيص دون اتصال (24 ساعة). يلزم الاتصال بالإنترنت.'
        : 'La période de grâce hors ligne de la licence (24h) a expiré. Connexion Internet requise.',
    };
  }

  return { valid: true };
}

function computeOfflineExpiryMs(nowMs, licenseData = null) {
  let expiresMs = nowMs + OFFLINE_AUTH_LEASE_MS;
  if (licenseData && licenseData.licenseType !== 'lifetime' && licenseData.expiresAt) {
    const licExpMs = parseExpiryTimestamp(licenseData.expiresAt);
    if (licExpMs !== null && licExpMs < expiresMs) {
      expiresMs = Math.max(nowMs, licExpMs);
    }
  }
  return expiresMs;
}

function saveOfflineCredentialOnOnlineLogin({
  clinicId,
  memberId,
  username,
  displayName,
  role,
  permissions,
  customPermissions,
  isActive = true,
  mustChangePassword = false,
  password,
  deviceId,
  licenseData = null,
  database,
  safeStorage,
  nowFn = Date.now,
}) {
  if (!database || typeof database.upsertOfflineMemberCredential !== 'function') {
    return { saved: false, reason: 'database_unavailable' };
  }

  const cleanClinicId = String(clinicId || '').trim();
  const cleanMemberId = String(memberId || '').trim();
  const cleanUsername = String(username || '').trim().toLowerCase();
  const cleanDeviceId = String(deviceId || '').trim();

  if (!cleanClinicId || !cleanMemberId || !cleanUsername || !cleanDeviceId) {
    return { saved: false, reason: 'missing_identifiers' };
  }

  // Never cache disabled accounts or temporary forced-password-change accounts
  if (isActive === false) {
    database.deleteOfflineMemberCredential?.(cleanClinicId, cleanMemberId);
    return { saved: false, reason: 'member_inactive' };
  }
  if (mustChangePassword) {
    database.deleteOfflineMemberCredential?.(cleanClinicId, cleanMemberId);
    return { saved: false, reason: 'must_change_password' };
  }
  if (!password || typeof password !== 'string') {
    return { saved: false, reason: 'missing_password' };
  }

  // Fail safely without blocking online login if OS safeStorage is unavailable
  if (!isSafeStorageAvailable(safeStorage)) {
    return { saved: false, reason: 'safe_storage_unavailable' };
  }

  try {
    const nowMs = Number(typeof nowFn === 'function' ? nowFn() : Date.now());
    const nowIso = new Date(nowMs).toISOString();
    const offlineExpiresAtIso = new Date(computeOfflineExpiryMs(nowMs, licenseData)).toISOString();

    const normalizedRole = rbac.normalizeUserRole(role || 'SECRETARY', 'SECRETARY');
    const normalizedCustom = rbac.normalizeCustomPermissions(normalizedRole, customPermissions ?? null);
    const resolvedPermissions = rbac.resolvePermissions(normalizedRole, permissions ?? normalizedCustom);

    const { salt, passwordVerifierHash } = hashPasswordScrypt(password);

    const envelope = {
      v: 1,
      clinicId: cleanClinicId,
      memberId: cleanMemberId,
      username: cleanUsername,
      displayName: displayName || cleanUsername,
      role: normalizedRole,
      permissions: resolvedPermissions,
      customPermissions: normalizedCustom,
      isActive: true,
      mustChangePassword: false,
      passwordVerifierHash,
      salt,
      deviceId: cleanDeviceId,
      lastOnlineAuthAt: nowIso,
      offlineExpiresAt: offlineExpiresAtIso,
    };

    const encryptedEnvelope = sealEnvelope(envelope, safeStorage);

    const res = database.upsertOfflineMemberCredential({
      clinicId: cleanClinicId,
      memberId: cleanMemberId,
      username: cleanUsername,
      displayName: envelope.displayName,
      role: normalizedRole,
      permissionsJson: JSON.stringify(resolvedPermissions),
      customPermissionsJson: normalizedCustom ? JSON.stringify(normalizedCustom) : null,
      isActive: true,
      mustChangePassword: false,
      passwordVerifierHash,
      salt,
      deviceId: cleanDeviceId,
      lastOnlineAuthAt: nowIso,
      offlineExpiresAt: offlineExpiresAtIso,
      encryptedEnvelope,
      failedAttempts: 0,
      lastFailedAt: null,
      lockedUntil: null,
      updatedAt: nowIso,
    });

    return {
      saved: Boolean(res && res.success),
      offlineExpiresAt: offlineExpiresAtIso,
      reason: res?.success ? undefined : res?.error || 'sqlite_write_failed',
    };
  } catch (err) {
    return {
      saved: false,
      reason: err?.message || 'offline_credential_save_failed',
    };
  }
}

function formatOfflineFailure({
  code,
  errorFr,
  errorAr,
  isArabic = false,
  extra = {},
}) {
  return {
    success: false,
    isOfflineAuthFailure: true,
    offlineErrorCode: code,
    error: isArabic ? errorAr : errorFr,
    ...extra,
  };
}

function parseJsonSafe(str, fallback = null) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function verifyOfflineCredentialCore({
  lookupMode, // 'login' | 'unlock'
  username,
  memberId = null,
  password,
  clinicId = null,
  licenseKey = null,
  deviceId,
  licenseConfig,
  database,
  safeStorage,
  nowFn = Date.now,
  maxAttempts = OFFLINE_MAX_FAILED_ATTEMPTS,
  lockoutMs = OFFLINE_LOCKOUT_MS,
  isArabic = false,
}) {
  const nowMs = Number(typeof nowFn === 'function' ? nowFn() : Date.now());
  const ar = Boolean(typeof isArabic === 'function' ? isArabic() : isArabic);

  if (!database) {
    return formatOfflineFailure({
      code: 'database_unavailable',
      errorFr: 'Base de données locale indisponible pour la connexion hors ligne.',
      errorAr: 'قاعدة البيانات المحلية غير متاحة لتسجيل الدخول دون اتصال.',
      isArabic: ar,
    });
  }

  // Criterion 2: Local safeStorage must be available (fail closed)
  if (!isSafeStorageAvailable(safeStorage)) {
    return formatOfflineFailure({
      code: 'safe_storage_unavailable',
      errorFr:
        'Le stockage chiffré système (safeStorage) est indisponible sur ce poste. La connexion hors ligne sécurisée est impossible ; connexion Internet requise.',
      errorAr:
        'التخزين المشفر للنظام غير متاح على هذا الجهاز. يلزم الاتصال بالإنترنت لتسجيل الدخول.',
      isArabic: ar,
    });
  }

  // Criterion 1: Clinic must be hydrated locally
  const hydratedClinic = database.getHydratedLocalClinic?.(licenseKey, clinicId) || null;
  if (!hydratedClinic || !hydratedClinic.id) {
    return formatOfflineFailure({
      code: 'clinic_not_hydrated',
      errorFr:
        'Ce poste n’est pas encore initialisé pour cette clinique. Une première connexion en ligne est requise.',
      errorAr:
        'هذا الجهاز غير مهيأ بعد لهذه العيادة. يلزم تسجيل الدخول عبر الإنترنت أولاً.',
      isArabic: ar,
    });
  }

  const effectiveClinicId = String(clinicId || hydratedClinic.id).trim();
  const cleanDeviceId = String(deviceId || '').trim();
  if (!cleanDeviceId) {
    return formatOfflineFailure({
      code: 'device_id_missing',
      errorFr: 'Identifiant d’appareil introuvable. Connexion Internet requise.',
      errorAr: 'تعذر تحديد معرف الجهاز. يلزم الاتصال بالإنترنت.',
      isArabic: ar,
    });
  }

  // Criterion 11 (Commercial license offline validity & 24h grace)
  const licCheck = validateLicenseForOfflineAccess(licenseConfig, nowMs, ar);
  if (!licCheck.valid) {
    return formatOfflineFailure({
      code: licCheck.code || 'license_invalid',
      errorFr: licCheck.error,
      errorAr: licCheck.error,
      isArabic: ar,
      extra: {
        isRevoked: Boolean(licCheck.isRevoked),
        isOfflineGraceExpired: Boolean(licCheck.isOfflineGraceExpired),
      },
    });
  }

  // Check local device revocation record
  if (typeof database.isDeviceRevoked === 'function' && database.isDeviceRevoked(cleanDeviceId, effectiveClinicId)) {
    return formatOfflineFailure({
      code: 'device_revoked',
      errorFr: "Cet appareil a été révoqué par l'administrateur de la clinique.",
      errorAr: 'تم إلغاء صلاحية هذا الجهاز من قِبل مدير العيادة.',
      isArabic: ar,
      extra: { isRevoked: true },
    });
  }

  const cleanUsername = String(username || '').trim().toLowerCase();
  let cred = null;
  if (lookupMode === 'unlock' && memberId) {
    cred = database.getOfflineMemberCredentialByMemberId?.(effectiveClinicId, memberId) || null;
    if (!cred && cleanUsername) {
      cred = database.getOfflineMemberCredentialByUsername?.(effectiveClinicId, cleanUsername) || null;
    }
  } else {
    if (!cleanUsername) {
      return formatOfflineFailure({
        code: 'username_required',
        errorFr: "Veuillez saisir votre nom d'utilisateur.",
        errorAr: 'يرجى إدخال اسم المستخدم.',
        isArabic: ar,
      });
    }
    cred = database.getOfflineMemberCredentialByUsername?.(effectiveClinicId, cleanUsername) || null;
  }

  // Criterion 3: Reject employees who have never authenticated online on this computer
  if (!cred) {
    return formatOfflineFailure({
      code: 'never_authenticated_on_device',
      errorFr:
        "Connexion hors ligne indisponible pour cet employé : une authentification en ligne réussie préalable sur cet ordinateur est requise.",
      errorAr:
        'تسجيل الدخول دون اتصال غير متاح لهذا الحساب: يلزم تسجيل دخول ناجح مسبقاً عبر الإنترنت على هذا الحاسوب.',
      isArabic: ar,
    });
  }

  // Check strict clinic + device binding in SQLite row BEFORE envelope decrypt
  if (cred.clinicId !== effectiveClinicId || cred.deviceId !== cleanDeviceId) {
    return formatOfflineFailure({
      code: 'device_or_clinic_mismatch',
      errorFr:
        'Ces identifiants hors ligne ne sont pas valides pour cet appareil ou cette clinique. Connexion Internet requise.',
      errorAr:
        'بيانات الدخول دون اتصال غير صالحة لهذا الجهاز أو هذه العيادة. يلزم الاتصال بالإنترنت.',
      isArabic: ar,
    });
  }

  if (lookupMode === 'unlock' && memberId && cred.memberId !== String(memberId).trim()) {
    return formatOfflineFailure({
      code: 'member_mismatch',
      errorFr: 'Identité employé non concordante pour le déverrouillage.',
      errorAr: 'هوية الموظف غير متطابقة لفتح قفل الجلسة.',
      isArabic: ar,
    });
  }

  // Criterion 6: Decrypt safeStorage envelope and validate integrity
  const unsealed = unsealEnvelope(cred.encryptedEnvelope, safeStorage);
  if (!unsealed.ok || !unsealed.envelope) {
    return formatOfflineFailure({
      code: unsealed.reason || 'envelope_decryption_failed',
      errorFr:
        'Les données de vérification hors ligne sont illisibles ou altérées sur ce poste. Veuillez vous reconnecter avec Internet.',
      errorAr:
        'تعذر فك تشفير بيانات التحقق المحلية. يرجى إعادة تسجيل الدخول مع اتصال بالإنترنت.',
      isArabic: ar,
    });
  }

  const env = unsealed.envelope;
  if (
    env.clinicId !== effectiveClinicId ||
    env.memberId !== cred.memberId ||
    env.deviceId !== cleanDeviceId ||
    String(env.username || '').toLowerCase() !== String(cred.username || '').toLowerCase() ||
    !env.passwordVerifierHash ||
    !env.salt ||
    env.passwordVerifierHash !== cred.passwordVerifierHash ||
    env.salt !== cred.salt
  ) {
    return formatOfflineFailure({
      code: 'envelope_binding_tampered',
      errorFr:
        "Intégrité des identifiants hors ligne compromise ou transférée d'un autre appareil. Connexion Internet requise.",
      errorAr:
        'تم اكتشاف عدم تطابق في ربط بيانات الجهاز. يلزم تسجيل الدخول عبر الإنترنت.',
      isArabic: ar,
    });
  }

  // Criterion 7 & Sync Directory verification: check live local users table too
  const dbSnapshot = database.getDatabase?.();
  const localUsers = Array.isArray(dbSnapshot?.data?.users) ? dbSnapshot.data.users : [];
  const localUserMatch = localUsers.find((u) => u && u.id === cred.memberId) || null;

  if (localUsers.length > 0 && !localUserMatch) {
    // Employee was removed from clinic directory
    database.deleteOfflineMemberCredential?.(effectiveClinicId, cred.memberId);
    return formatOfflineFailure({
      code: 'member_deleted',
      errorFr: "Ce compte employé a été supprimé de la clinique. Connexion refusée.",
      errorAr: 'تم حذف حساب الموظف هذا من العيادة. تم رفض الدخول.',
      isArabic: ar,
    });
  }

  if (!cred.isActive || env.isActive === false || localUserMatch?.isActive === false) {
    return formatOfflineFailure({
      code: 'member_inactive',
      errorFr: 'Ce compte utilisateur est désactivé.',
      errorAr: 'هذا الحساب معطّل من قِبل الإدارة.',
      isArabic: ar,
    });
  }

  // Criterion 8: Forced password change cannot be completed offline
  if (cred.mustChangePassword || env.mustChangePassword === true || localUserMatch?.mustChangePassword) {
    return formatOfflineFailure({
      code: 'must_change_password_online_only',
      errorFr:
        'Un changement de mot de passe obligatoire est en attente pour ce compte. Connexion Internet requise.',
      errorAr:
        'يجب تغيير كلمة المرور أولاً، وهذه العملية تتطلب اتصالاً بالإنترنت.',
      isArabic: ar,
      extra: { mustChangePassword: true },
    });
  }

  // Criterion 11: Check 24h offline authorization lease expiry
  const credExpiresMs = parseExpiryTimestamp(cred.offlineExpiresAt);
  const envExpiresMs = parseExpiryTimestamp(env.offlineExpiresAt);
  const effectiveLeaseExpiresMs =
    credExpiresMs !== null && envExpiresMs !== null
      ? Math.min(credExpiresMs, envExpiresMs)
      : credExpiresMs ?? envExpiresMs;

  if (effectiveLeaseExpiresMs === null || nowMs > effectiveLeaseExpiresMs) {
    return formatOfflineFailure({
      code: 'offline_auth_expired',
      errorFr:
        "Autorisation hors ligne expirée (validité maximale de 24 h dépassée). Veuillez vous reconnecter avec Internet.",
      errorAr:
        'انتهت صلاحية الدخول دون اتصال (الحد الأقصى 24 ساعة). يرجى إعادة تسجيل الدخول بالإنترنت.',
      isArabic: ar,
      extra: {
        offlineExpired: true,
        offlineExpiresAt: cred.offlineExpiresAt,
      },
    });
  }

  // Criterion 9: Rate limiting check
  if (cred.lockedUntil) {
    const lockedUntilMs = parseExpiryTimestamp(cred.lockedUntil);
    if (lockedUntilMs !== null && nowMs < lockedUntilMs) {
      const waitMinutes = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 60000));
      return formatOfflineFailure({
        code: 'rate_limited',
        errorFr: `Trop de tentatives échouées hors ligne. Veuillez réessayer dans ${waitMinutes} minute(s) ou vous connecter avec Internet.`,
        errorAr: `محاولات دخول فاشلة متكررة دون اتصال. يرجى المحاولة بعد ${waitMinutes} دقيقة أو الاتصال بالإنترنت.`,
        isArabic: ar,
        extra: {
          rateLimited: true,
          lockedUntil: cred.lockedUntil,
          retryAfterMinutes: waitMinutes,
        },
      });
    }
  }

  // Criterion 10: Verify password using scrypt + timingSafeEqual against envelope verifier
  const passwordValid = verifyPasswordScrypt(password, env.salt, env.passwordVerifierHash);
  if (!passwordValid) {
    const failState = database.recordOfflineAuthFailure?.(effectiveClinicId, cred.memberId, {
      maxAttempts,
      lockoutMs,
      nowMs,
    }) || { failedAttempts: 1, lockedUntil: null };

    if (failState.lockedUntil) {
      const lockMinutes = Math.max(1, Math.ceil(lockoutMs / 60000));
      return formatOfflineFailure({
        code: 'rate_limited',
        errorFr: `Mot de passe incorrect. Accès hors ligne temporairement bloqué (${lockMinutes} min) après ${failState.failedAttempts} échecs.`,
        errorAr: `كلمة المرور غير صحيحة. تم حظر الدخول دون اتصال مؤقتاً لمدة ${lockMinutes} دقيقة.`,
        isArabic: ar,
        extra: {
          rateLimited: true,
          failedAttempts: failState.failedAttempts,
          lockedUntil: failState.lockedUntil,
        },
      });
    }

    const remaining = Math.max(0, maxAttempts - failState.failedAttempts);
    return formatOfflineFailure({
      code: 'invalid_password',
      errorFr: `Mot de passe incorrect (${remaining} tentative(s) restante(s) hors ligne).`,
      errorAr: `كلمة المرور غير صحيحة (${remaining} محاولة متبقية دون اتصال).`,
      isArabic: ar,
      extra: {
        failedAttempts: failState.failedAttempts,
        remainingAttempts: remaining,
      },
    });
  }

  // Password matched cleanly -> reset failure counters
  database.resetOfflineAuthFailures?.(effectiveClinicId, cred.memberId, nowMs);

  // Authoritative role & RBAC permissions: combine decrypted envelope with synced local directory
  const rawRole = localUserMatch?.role || env.role || cred.role || 'SECRETARY';
  const normalizedRole = rbac.normalizeUserRole(rawRole, 'SECRETARY');
  const rawCustomPerms =
    localUserMatch && localUserMatch.customPermissions !== undefined
      ? localUserMatch.customPermissions
      : env.customPermissions ?? parseJsonSafe(cred.customPermissionsJson, null);
  const normalizedCustom = rbac.normalizeCustomPermissions(normalizedRole, rawCustomPerms);
  const resolvedPermissions = rbac.resolvePermissions(
    normalizedRole,
    localUserMatch?.permissions ?? env.permissions ?? normalizedCustom
  );

  const displayName = localUserMatch?.displayName || env.displayName || cred.displayName || cred.username;
  const offlineSessionId = `offline-${crypto.randomUUID()}`;
  const nowIso = new Date(nowMs).toISOString();

  const userObj = {
    id: cred.memberId,
    username: cred.username,
    displayName,
    role: normalizedRole,
    customPermissions: normalizedCustom,
    permissions: resolvedPermissions,
    isActive: true,
    mustChangePassword: false,
    clinicId: effectiveClinicId,
    createdAt: localUserMatch?.createdAt || cred.createdAt,
  };

  // Explicit offline session object — NEVER emits a fake JWT or sess_cen_* token
  const sessionObj = {
    token: offlineSessionId,
    offlineSessionId,
    authMode: 'offline',
    isOfflineSession: true,
    offlineExpiresAt: new Date(effectiveLeaseExpiresMs).toISOString(),
    lastOnlineAuthAt: env.lastOnlineAuthAt || cred.lastOnlineAuthAt,
    userId: cred.memberId,
    username: cred.username,
    displayName,
    role: normalizedRole,
    customPermissions: normalizedCustom,
    permissions: resolvedPermissions,
    clinicId: effectiveClinicId,
    deviceId: cleanDeviceId,
    isLocked: false,
    lastActivityAt: nowIso,
  };

  const clinicSummary = {
    id: hydratedClinic.id,
    licenseKey: hydratedClinic.licenseKey || licenseConfig?.licenseKey || null,
    clinicName: hydratedClinic.clinicName || '',
    doctorName: hydratedClinic.doctorName || '',
    ownerAdminId: hydratedClinic.ownerAdminId || '',
  };

  return {
    success: true,
    authMode: 'offline',
    isOfflineSession: true,
    offlineSessionId,
    offlineExpiresAt: sessionObj.offlineExpiresAt,
    lastOnlineAuthAt: sessionObj.lastOnlineAuthAt,
    user: userObj,
    session: sessionObj,
    clinic: clinicSummary,
    databaseData: dbSnapshot?.success ? dbSnapshot.data : null,
  };
}

function verifyOfflineLogin(params) {
  return verifyOfflineCredentialCore({ ...params, lookupMode: 'login' });
}

function verifyOfflineUnlock({ actor, ...rest }) {
  return verifyOfflineCredentialCore({
    ...rest,
    lookupMode: 'unlock',
    memberId: actor?.id || actor?.userId || null,
    username: actor?.username || rest.username || '',
  });
}

function reconcileOfflineCredentialsFromUsers({
  clinicId,
  deviceId,
  users,
  database,
  safeStorage,
  nowFn = Date.now,
}) {
  if (!database || !clinicId || !Array.isArray(users)) {
    return { reconciled: 0, removed: 0, deactivated: 0 };
  }
  const cleanClinicId = String(clinicId).trim();
  const cachedList = database.listOfflineMemberCredentials?.(cleanClinicId) || [];
  if (cachedList.length === 0) {
    return { reconciled: 0, removed: 0, deactivated: 0 };
  }

  const usersById = new Map();
  for (const u of users) {
    if (u && u.id) usersById.set(String(u.id).trim(), u);
  }

  const safeAvail = isSafeStorageAvailable(safeStorage);
  const nowIso = new Date(Number(typeof nowFn === 'function' ? nowFn() : Date.now())).toISOString();
  let reconciled = 0;
  let removed = 0;
  let deactivated = 0;

  for (const cred of cachedList) {
    const match = usersById.get(cred.memberId);
    if (!match) {
      database.deleteOfflineMemberCredential?.(cleanClinicId, cred.memberId);
      removed++;
      continue;
    }

    if (deviceId && cred.deviceId !== String(deviceId).trim()) {
      continue;
    }

    const nextIsActive = match.isActive !== false;
    const nextMustChange = Boolean(match.mustChangePassword);

    if (nextMustChange) {
      // Forced password reset invalidates old offline verifier until employee resets password online
      database.deleteOfflineMemberCredential?.(cleanClinicId, cred.memberId);
      removed++;
      continue;
    }

    if (!nextIsActive) {
      deactivated++;
    }

    const normalizedRole = rbac.normalizeUserRole(match.role || cred.role || 'SECRETARY', 'SECRETARY');
    const nextCustomRaw =
      match.customPermissions !== undefined
        ? match.customPermissions
        : parseJsonSafe(cred.customPermissionsJson, null);
    const normalizedCustom = rbac.normalizeCustomPermissions(normalizedRole, nextCustomRaw);
    const resolvedPermissions = rbac.resolvePermissions(
      normalizedRole,
      match.permissions ?? normalizedCustom
    );
    const nextDisplayName = match.displayName || cred.displayName || cred.username;

    let nextEnvelopeEncrypted = cred.encryptedEnvelope;
    if (safeAvail) {
      const unsealed = unsealEnvelope(cred.encryptedEnvelope, safeStorage);
      if (unsealed.ok && unsealed.envelope) {
        const updatedEnvelope = {
          ...unsealed.envelope,
          displayName: nextDisplayName,
          role: normalizedRole,
          permissions: resolvedPermissions,
          customPermissions: normalizedCustom,
          isActive: nextIsActive,
          mustChangePassword: false,
        };
        nextEnvelopeEncrypted = sealEnvelope(updatedEnvelope, safeStorage);
      }
    }

    database.updateOfflineMemberAuthMetadata?.(cleanClinicId, cred.memberId, {
      displayName: nextDisplayName,
      role: normalizedRole,
      permissionsJson: JSON.stringify(resolvedPermissions),
      customPermissionsJson: normalizedCustom ? JSON.stringify(normalizedCustom) : null,
      isActive: nextIsActive,
      mustChangePassword: false,
      encryptedEnvelope: nextEnvelopeEncrypted,
      updatedAt: nowIso,
    });
    reconciled++;
  }

  return { reconciled, removed, deactivated };
}

function invalidateOfflineCredential({ clinicId = null, memberId = null, username = null, database }) {
  if (!database) return { success: false };
  if (memberId) {
    return database.deleteOfflineMemberCredential?.(clinicId, memberId) || { success: false };
  }
  if (username) {
    return database.deleteOfflineMemberCredentialByUsername?.(clinicId, username) || { success: false };
  }
  return { success: false };
}

function invalidateAllOfflineCredentials({ clinicId = null, database }) {
  if (!database) return { success: false };
  return database.clearOfflineMemberCredentials?.(clinicId) || { success: false };
}

module.exports = {
  OFFLINE_AUTH_LEASE_MS,
  LICENSE_OFFLINE_GRACE_MS,
  OFFLINE_MAX_FAILED_ATTEMPTS,
  OFFLINE_LOCKOUT_MS,
  isSafeStorageAvailable,
  hashPasswordScrypt,
  verifyPasswordScrypt,
  parseExpiryTimestamp,
  validateLicenseForOfflineAccess,
  saveOfflineCredentialOnOnlineLogin,
  verifyOfflineLogin,
  verifyOfflineUnlock,
  reconcileOfflineCredentialsFromUsers,
  invalidateOfflineCredential,
  invalidateAllOfflineCredentials,
};
