/**
 * MediFlow DZ — Electron Authentication & Credentials Engine
 * Main-process secure authentication using crypto.scrypt with random salts,
 * session management with opaque tokens, role-based security, and credentials isolation.
 */

const crypto = require('crypto');
const database = require('./database.cjs');
const permissions = require('./permissions.cjs');

const SESSION_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

function hashPassword(password, saltHex) {
  const salt = Buffer.from(saltHex, 'hex');
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return derivedKey.toString('hex');
}

function generateSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function safeCompareHashes(hashA, hashB) {
  try {
    const bufA = Buffer.from(hashA, 'hex');
    const bufB = Buffer.from(hashB, 'hex');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

const RECOVERY_CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateEmergencyRecoveryCode() {
  const bytes = crypto.randomBytes(16);
  let raw = '';
  for (let i = 0; i < 16; i++) {
    raw += RECOVERY_CODE_CHARS[bytes[i] % RECOVERY_CODE_CHARS.length];
  }
  return `MFDZ-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

function generateTemporaryPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const bytes = crypto.randomBytes(12);
  const pwd = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < 12; i++) {
    pwd.push(all[bytes[i] % all.length]);
  }
  for (let i = pwd.length - 1; i > 0; i--) {
    const j = bytes[i] % (i + 1);
    [pwd[i], pwd[j]] = [pwd[j], pwd[i]];
  }
  return pwd.join('');
}

function logSecurityAuditEvent(eventType, userId, targetUserId, details, ipOrSource = 'local') {
  const db = database.getDbInstance();
  if (!db) return;
  try {
    const id = `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO auth_audit_log (id, event_type, user_id, target_user_id, details, ip_or_source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, eventType, userId || null, targetUserId || null, details || null, ipOrSource, now);
  } catch (err) {
    console.error('[AuthAudit] Error inserting audit log:', err.message);
  }
}

function getActiveClinicEdition(db = null) {
  const activeDb = db || database.getDbInstance();
  if (!activeDb) return 'MULTI_USER';
  try {
    const clinicRow = activeDb.prepare('SELECT edition FROM clinics LIMIT 1').get();
    if (clinicRow && clinicRow.edition) {
      return permissions.normalizeProductEdition(clinicRow.edition);
    }
  } catch {}
  try {
    const settingsRow = activeDb.prepare("SELECT value FROM settings WHERE key = 'clinic_settings'").get();
    if (settingsRow && settingsRow.value) {
      const parsed = JSON.parse(settingsRow.value);
      if (parsed && parsed.edition) {
        return permissions.normalizeProductEdition(parsed.edition);
      }
    }
  } catch {}
  try {
    const licRow = activeDb.prepare("SELECT value FROM settings WHERE key = 'license_config'").get();
    if (licRow && licRow.value) {
      const parsed = JSON.parse(licRow.value);
      if (parsed && parsed.edition) {
        return permissions.normalizeProductEdition(parsed.edition);
      }
    }
  } catch {}
  return 'MULTI_USER';
}

const SETUP_REQUIRED_TABLES = [
  'settings',
  'clinics',
  'devices',
  'users',
  'user_credentials',
  'auth_sessions',
  'admin_recovery_codes',
  'auth_audit_log',
];

function sanitizeSetupErrorMessage(err, stage) {
  const code = err?.code ? String(err.code) : '';
  const rawMsg = err?.message ? String(err.message) : String(err || 'Erreur SQLite inconnue');
  const sanitized = rawMsg
    .replace(/(password|pass|hash|salt|secret|recovery[_-]?code|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .trim();
  if (stage) {
    return `[${stage}] ${code ? `(${code}) ` : ''}${sanitized}`;
  }
  return `${code ? `(${code}) ` : ''}${sanitized}`;
}

function checkSetupStatus(options = {}) {
  const db = database.getDbInstance();
  if (!db) {
    return {
      isInitialized: false,
      isSetupComplete: false,
      userCount: 0,
      adminCount: 0,
      clinicCount: 0,
      credCount: 0,
      missingRequirements: ['DATABASE_UNAVAILABLE'],
    };
  }

  try {
    const existingTables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name)
    );
    const missingTables = SETUP_REQUIRED_TABLES.filter((t) => !existingTables.has(t));
    if (missingTables.length > 0) {
      return {
        isInitialized: false,
        isSetupComplete: false,
        userCount: 0,
        adminCount: 0,
        clinicCount: 0,
        credCount: 0,
        missingRequirements: missingTables.map((t) => `MISSING_TABLE:${t}`),
        error: `Tables SQLite manquantes : ${missingTables.join(', ')}`,
      };
    }

    const userRow = db.prepare('SELECT COUNT(*) as count FROM users WHERE is_active = 1').get();
    const adminRow = db
      .prepare("SELECT COUNT(*) as count FROM users WHERE is_active = 1 AND UPPER(role) = 'ADMIN'")
      .get();
    const credRow = db.prepare('SELECT COUNT(*) as count FROM user_credentials').get();
    const adminCredRow = db
      .prepare(
        "SELECT COUNT(*) as count FROM user_credentials uc INNER JOIN users u ON u.id = uc.user_id WHERE u.is_active = 1 AND UPPER(u.role) = 'ADMIN'"
      )
      .get();
    const settingsRow = db.prepare("SELECT value FROM settings WHERE key = 'clinic_settings'").get();
    const licSettingsRow = db.prepare("SELECT value FROM settings WHERE key = 'license_config'").get();

    let hasValidSettings = false;
    if (settingsRow && settingsRow.value) {
      try {
        const parsed = JSON.parse(settingsRow.value);
        if (parsed.clinicName && parsed.clinicName.trim() && parsed.clinicName !== 'Cabinet Médical MediFlow') {
          hasValidSettings = true;
        } else if (parsed.doctorName && parsed.doctorName.trim() && parsed.doctorName !== 'Dr. A. Benali') {
          hasValidSettings = true;
        }
      } catch {}
    }

    const userCount = userRow ? userRow.count : 0;
    const adminCount = adminRow ? adminRow.count : 0;
    const credCount = credRow ? credRow.count : 0;
    const adminCredCount = adminCredRow ? adminCredRow.count : 0;
    const syncVerRow = db.prepare("SELECT value FROM settings WHERE key = 'central_sync_version'").get();
    const clinicCountRow = db.prepare('SELECT COUNT(*) as count FROM clinics').get();
    const clinicCount = clinicCountRow ? clinicCountRow.count : 0;

    let expectedLicenseKey = options?.expectedLicenseKey
      ? String(options.expectedLicenseKey).trim().toUpperCase()
      : '';
    if (!expectedLicenseKey && licSettingsRow && licSettingsRow.value) {
      try {
        const parsedLic = JSON.parse(licSettingsRow.value);
        if (parsedLic && !parsedLic.licenseCleared && parsedLic.licenseKey) {
          expectedLicenseKey = String(parsedLic.licenseKey).trim().toUpperCase();
        }
      } catch {}
    }

    let hasValidLicenseClinicMatch = true;
    if (expectedLicenseKey && expectedLicenseKey !== 'MEDI-CLINIC-KEY') {
      if (clinicCount === 0) {
        hasValidLicenseClinicMatch = false;
      } else {
        const matchingClinic = db
          .prepare('SELECT id FROM clinics WHERE UPPER(license_key) = ? LIMIT 1')
          .get(expectedLicenseKey);
        const defaultLocalClinic = db
          .prepare("SELECT id FROM clinics WHERE UPPER(license_key) = 'MEDI-CLINIC-KEY' LIMIT 1")
          .get();
        // Allow local unkeyed fallback clinic only when no other distinct license owns it
        hasValidLicenseClinicMatch = Boolean(matchingClinic || defaultLocalClinic);
      }
    }

    const pendingRemoteRow = db.prepare("SELECT value FROM settings WHERE key = 'pending_remote_setup'").get();
    const hasPendingRemoteSetup = Boolean(pendingRemoteRow && pendingRemoteRow.value);

    const hasRemoteHydratedClinic = Boolean(
      !hasPendingRemoteSetup &&
        syncVerRow &&
        syncVerRow.value !== undefined &&
        syncVerRow.value !== null &&
        clinicCount > 0
    );

    const missingRequirements = [];
    if (hasPendingRemoteSetup) missingRequirements.push('PENDING_LOCAL_SETUP_FINALIZATION');
    if (adminCount === 0) missingRequirements.push('MISSING_ADMIN_USER');
    if (adminCredCount === 0 && !hasRemoteHydratedClinic) missingRequirements.push('MISSING_ADMIN_CREDENTIALS');
    if (!hasValidSettings) missingRequirements.push('MISSING_CLINIC_SETTINGS');
    if (clinicCount === 0) missingRequirements.push('MISSING_CLINIC_RECORD');
    if (!hasValidLicenseClinicMatch) missingRequirements.push('LICENSE_CLINIC_MISMATCH');

    const isSetupComplete =
      !hasPendingRemoteSetup &&
      adminCount > 0 &&
      (adminCredCount > 0 || hasRemoteHydratedClinic) &&
      hasValidSettings &&
      clinicCount > 0 &&
      hasValidLicenseClinicMatch;

    const edition = getActiveClinicEdition(db);
    return {
      isInitialized: true,
      isSetupComplete,
      userCount,
      adminCount,
      credCount,
      adminCredCount,
      clinicCount,
      hasValidSettings,
      hasValidLicenseClinicMatch,
      missingRequirements,
      edition,
      editionName: permissions.getEditionCommercialName(edition),
    };
  } catch (err) {
    console.error('[Auth] Error checking setup status:', err?.code || '', err?.message || err);
    return {
      isInitialized: false,
      isSetupComplete: false,
      userCount: 0,
      adminCount: 0,
      clinicCount: 0,
      credCount: 0,
      missingRequirements: ['CHECK_SETUP_ERROR'],
      error: err.message,
    };
  }
}

function setupInitialCabinetAndAdmin(payload) {
  const db = database.getDbInstance();
  if (!db) {
    return {
      success: false,
      stage: 'LOCAL_DATABASE_PREFLIGHT',
      error: 'Base de données SQLite non disponible.',
    };
  }

  const clinic = payload?.clinic || payload?.clinicSettings || {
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
  const admin = payload?.admin || {
    username: payload?.username || payload?.adminUsername,
    password: payload?.password || payload?.adminPassword,
    fullName: payload?.fullName || payload?.displayName || payload?.adminFullName || payload?.username || payload?.adminUsername,
  };

  if (!clinic || !clinic.clinicName?.trim() || !clinic.doctorName?.trim()) {
    return {
      success: false,
      stage: 'INPUT_VALIDATION',
      error: 'Informations du cabinet médical incomplètes.',
    };
  }
  if (!admin || !admin.username?.trim() || !admin.password) {
    return {
      success: false,
      stage: 'INPUT_VALIDATION',
      error: 'Identifiants de l\'administrateur incomplets.',
    };
  }
  if (admin.password.length < 10) {
    return {
      success: false,
      stage: 'INPUT_VALIDATION',
      error: 'Le mot de passe administrateur doit contenir au moins 10 caractères.',
    };
  }

  // Preflight SQLite schema verification & safe column/table repair
  console.log('[Setup][LOCAL_DATABASE_PREFLIGHT] Verifying required SQLite tables and columns...');
  if (typeof database.verifyAndRepairSetupSchema === 'function') {
    const preflight = database.verifyAndRepairSetupSchema(db);
    if (!preflight || !preflight.success) {
      return {
        success: false,
        stage: 'LOCAL_DATABASE_PREFLIGHT',
        code: preflight?.code,
        error: preflight?.error || 'Échec de vérification du schéma SQLite local.',
      };
    }
  }

  let currentStage = 'SETTINGS_PERSISTENCE';

  try {
    const setupTx = db.transaction(() => {
      const now = new Date().toISOString();
      const prescriptionPaperSize =
        clinic.prescriptionPaperSize === 'A4' || clinic.prescriptionPaperSize === 'A5'
          ? clinic.prescriptionPaperSize
          : 'A5';
      const medicalDocumentPaperSize =
        clinic.medicalDocumentPaperSize === 'A4' || clinic.medicalDocumentPaperSize === 'A5'
          ? clinic.medicalDocumentPaperSize
          : 'A4';
      const activeEdition = permissions.normalizeProductEdition(
        payload?.edition ||
          payload?.clinic?.edition ||
          payload?.licenseData?.edition ||
          getActiveClinicEdition(db)
      );
      const activeEditionName = permissions.getEditionCommercialName(activeEdition);

      // 1. Save clinic settings
      currentStage = 'SETTINGS_PERSISTENCE';
      console.log('[Setup][SETTINGS_PERSISTENCE] Saving clinic_settings...');
      const settingsObj = {
        clinicName: clinic.clinicName.trim(),
        doctorName: clinic.doctorName.trim(),
        specialty: clinic.specialty?.trim() || 'Médecine Générale',
        orderNumber: clinic.orderNumber?.trim() || '',
        phone: clinic.phone?.trim() || '',
        email: clinic.email?.trim() || '',
        address: clinic.address?.trim() || '',
        wilaya: clinic.wilaya?.trim() || 'Alger (16)',
        receiptFooter: 'Cabinet Médical — Suivi et consultations sur rendez-vous.',
        currencySymbol: 'DA',
        language: 'fr',
        logo: clinic.logo?.trim() || undefined,
        soundAlertsEnabled: true,
        prescriptionPaperSize,
        medicalDocumentPaperSize,
        edition: activeEdition,
        editionName: activeEditionName,
        workingHours: {
          start: '08:30',
          end: '17:00',
          slotDurationMinutes: 20,
          workingDays: [0, 1, 2, 3, 4, 6],
        },
      };

      db.prepare(`
        INSERT INTO settings (key, value)
        VALUES ('clinic_settings', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(JSON.stringify(settingsObj));

      // Resolve authoritative clinicId & adminId idempotently (supports partial retries & remote hydration)
      const usernameClean = admin.username.trim().toLowerCase();
      const displayNameClean = admin.fullName?.trim() || admin.username.trim();
      let activeLicenseKey = String(
        payload?.licenseKey || payload?.clinic?.licenseKey || payload?.licenseData?.licenseKey || 'MEDI-CLINIC-KEY'
      )
        .trim()
        .toUpperCase() || 'MEDI-CLINIC-KEY';
      if (!payload?.licenseKey && !payload?.clinic?.licenseKey) {
        try {
          const licRow = db.prepare("SELECT value FROM settings WHERE key = 'license_config'").get();
          if (licRow) activeLicenseKey = String(JSON.parse(licRow.value).licenseKey || activeLicenseKey).trim().toUpperCase();
        } catch {}
      }

      const existingClinicByKey = db
        .prepare('SELECT id, owner_admin_id FROM clinics WHERE UPPER(license_key) = ? LIMIT 1')
        .get(activeLicenseKey);
      const existingUserByUsername = db
        .prepare('SELECT id, is_owner FROM users WHERE LOWER(username) = ? LIMIT 1')
        .get(usernameClean);
      const existingCredByUsername = db
        .prepare('SELECT user_id FROM user_credentials WHERE LOWER(username) = ? LIMIT 1')
        .get(usernameClean);

      const requestedClinicId = String(payload?.clinicId || payload?.clinic?.id || '').trim();
      const clinicId = requestedClinicId || existingClinicByKey?.id || `cln-${Date.now()}`;

      const requestedAdminId = String(
        payload?.adminId || payload?.admin?.id || payload?.user?.id || ''
      ).trim();
      const adminId =
        existingUserByUsername?.id ||
        requestedAdminId ||
        existingCredByUsername?.user_id ||
        (existingClinicByKey?.owner_admin_id && existingClinicByKey.owner_admin_id !== 'usr-admin-1'
          ? existingClinicByKey.owner_admin_id
          : '') ||
        `usr-admin-${Date.now()}`;

      // 1.b. Save Clinic in clinics table
      currentStage = 'LOCAL_CLINIC_INSERT';
      console.log(`[Setup][LOCAL_CLINIC_INSERT] Upserting local clinic record (clinicId=${clinicId})...`);
      db.prepare(`
        INSERT INTO clinics (id, license_key, edition, clinic_name, doctor_name, owner_admin_id, created_at, updated_at, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(license_key) DO UPDATE SET
          edition = excluded.edition,
          clinic_name = excluded.clinic_name,
          doctor_name = excluded.doctor_name,
          owner_admin_id = CASE
            WHEN clinics.owner_admin_id IS NULL OR clinics.owner_admin_id = '' OR clinics.owner_admin_id = 'usr-admin-1'
            THEN excluded.owner_admin_id
            ELSE clinics.owner_admin_id
          END,
          updated_at = excluded.updated_at,
          data = excluded.data
      `).run(clinicId, activeLicenseKey, activeEdition, clinic.clinicName.trim(), clinic.doctorName.trim(), adminId, now, now, JSON.stringify(settingsObj));

      const persistedClinicRow = db
        .prepare('SELECT id FROM clinics WHERE UPPER(license_key) = ? LIMIT 1')
        .get(activeLicenseKey);
      const effectiveClinicId = persistedClinicRow?.id || clinicId;

      // 1.c. Register initial device
      currentStage = 'DEVICE_INSERT';
      const initialDeviceId = String(payload?.deviceId || 'DEV-ADMIN-1').trim();
      const initialDeviceName = String(payload?.deviceName || 'Poste Administrateur Principal').trim();
      console.log(`[Setup][DEVICE_INSERT] Registering device ${initialDeviceId} for clinic ${effectiveClinicId}...`);
      db.prepare(`
        INSERT INTO devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
        ON CONFLICT(clinic_id, device_id) DO UPDATE SET
          user_id = excluded.user_id,
          device_name = excluded.device_name,
          last_activity_at = excluded.last_activity_at,
          status = 'active'
      `).run(`dev-${Date.now()}`, effectiveClinicId, initialDeviceId, adminId, initialDeviceName, now, now, now);

      // 2. Create Admin user (Clinic Owner)
      currentStage = 'ADMIN_USER_INSERT';
      console.log(`[Setup][ADMIN_USER_INSERT] Creating/updating admin user (id=${adminId}, username=${usernameClean})...`);
      const effectiveAdminPerms = permissions.resolveEffectivePermissions(
        { role: 'ADMIN', permissions: {} },
        undefined,
        { clinicEdition: activeEdition }
      );
      const userAccount = {
        id: adminId,
        username: usernameClean,
        displayName: displayNameClean,
        role: 'ADMIN',
        permissions: {},
        effectivePermissions: effectiveAdminPerms,
        isClinicOwner: true,
        isActive: true,
        mustChangePassword: false,
        createdAt: now,
      };

      db.prepare(`
        INSERT INTO users (id, username, display_name, role, is_active, permissions_json, is_owner, must_change_password, created_at, data)
        VALUES (?, ?, ?, 'ADMIN', 1, '{}', 1, 0, ?, ?)
        ON CONFLICT(username) DO UPDATE SET
          display_name = excluded.display_name,
          role = 'ADMIN',
          is_active = 1,
          permissions_json = '{}',
          is_owner = 1,
          must_change_password = 0,
          data = excluded.data
      `).run(adminId, usernameClean, displayNameClean, now, JSON.stringify(permissions.stripSensitiveUserFields(userAccount)));

      const persistedAdminRow = db
        .prepare('SELECT id FROM users WHERE LOWER(username) = ? LIMIT 1')
        .get(usernameClean);
      const effectiveAdminId = persistedAdminRow?.id || adminId;
      userAccount.id = effectiveAdminId;

      // 3. Store hashed credentials
      currentStage = 'CREDENTIAL_INSERT';
      console.log(`[Setup][CREDENTIAL_INSERT] Storing scrypt credentials for user ${effectiveAdminId}...`);
      const salt = generateSalt();
      const hash = hashPassword(admin.password, salt);

      // Prevent UNIQUE(username) collision if a stale credential row exists under another user_id
      db.prepare('DELETE FROM user_credentials WHERE LOWER(username) = ? AND user_id != ?').run(
        usernameClean,
        effectiveAdminId
      );

      db.prepare(`
        INSERT INTO user_credentials (user_id, username, password_hash, salt, created_at, updated_at, must_change_password)
        VALUES (?, ?, ?, ?, ?, ?, 0)
        ON CONFLICT(user_id) DO UPDATE SET
          username = excluded.username,
          password_hash = excluded.password_hash,
          salt = excluded.salt,
          must_change_password = 0,
          updated_at = excluded.updated_at
      `).run(effectiveAdminId, usernameClean, hash, salt, now, now);

      // 4. Generate Single-Use Emergency Recovery Code
      currentStage = 'RECOVERY_CODE_INSERT';
      console.log(`[Setup][RECOVERY_CODE_INSERT] Generating emergency recovery code for user ${effectiveAdminId}...`);
      const recoveryCode = generateEmergencyRecoveryCode();
      const recoverySalt = generateSalt();
      const recoveryHash = hashPassword(recoveryCode, recoverySalt);
      const recId = `arc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

      db.prepare(`
        INSERT INTO admin_recovery_codes (id, user_id, code_hash, salt, created_at, is_consumed)
        VALUES (?, ?, ?, ?, ?, 0)
      `).run(recId, effectiveAdminId, recoveryHash, recoverySalt, now);

      logSecurityAuditEvent(
        'RECOVERY_CODE_GENERATED',
        effectiveAdminId,
        effectiveAdminId,
        'Code d\'urgence administrateur initial généré lors de la configuration du cabinet'
      );

      // 5. Create Session
      currentStage = 'SESSION_INSERT';
      console.log(`[Setup][SESSION_INSERT] Creating local admin session for user ${effectiveAdminId}...`);
      const sessionToken = `sess_${crypto.randomBytes(32).toString('hex')}`;
      db.prepare(`
        INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
        VALUES (?, ?, ?, 'ADMIN', ?, ?, ?, 0)
      `).run(sessionToken, effectiveAdminId, usernameClean, displayNameClean, now, now);

      // 6. Clear pending_remote_setup marker and run Final Setup Verification inside transaction before commit
      db.prepare("DELETE FROM settings WHERE key = 'pending_remote_setup'").run();
      currentStage = 'FINAL_SETUP_VERIFICATION';
      const verifyCheck = checkSetupStatus({
        expectedLicenseKey: activeLicenseKey !== 'MEDI-CLINIC-KEY' ? activeLicenseKey : null,
      });
      if (!verifyCheck.isSetupComplete) {
        throw new Error(
          `Vérification finale incomplète : ${(verifyCheck.missingRequirements || []).join(', ') || 'SETUP_INCOMPLETE'}`
        );
      }
      console.log('[Setup][FINAL_SETUP_VERIFICATION] Local SQLite cabinet setup verified cleanly.');

      return {
        clinicId: effectiveClinicId,
        sessionToken,
        session: {
          token: sessionToken,
          userId: effectiveAdminId,
          username: usernameClean,
          displayName: displayNameClean,
          role: 'ADMIN',
          permissions: {},
          effectivePermissions: effectiveAdminPerms,
          isClinicOwner: true,
          edition: activeEdition,
          editionName: activeEditionName,
          isLocked: false,
          lastActivityAt: now,
        },
        user: userAccount,
        emergencyRecoveryCode: recoveryCode,
        edition: activeEdition,
        editionName: activeEditionName,
      };
    });

    const res = setupTx();
    return {
      success: true,
      clinicId: res.clinicId,
      sessionToken: res.sessionToken,
      session: res.session,
      user: res.user,
      emergencyRecoveryCode: res.emergencyRecoveryCode,
      edition: res.edition,
      editionName: res.editionName,
    };
  } catch (err) {
    console.error(`[Setup][${currentStage}] SQLite transaction failed:`, err?.code || '', err?.message || err);
    return {
      success: false,
      stage: currentStage,
      code: err?.code || undefined,
      error: sanitizeSetupErrorMessage(err, currentStage),
    };
  }
}

function isUserClinicOwner(db, userRow) {
  if (!userRow) return false;
  if (userRow.is_owner === 1 || userRow.is_owner === true) return true;
  try {
    const clinicRow = db.prepare('SELECT owner_admin_id FROM clinics LIMIT 1').get();
    if (clinicRow && clinicRow.owner_admin_id) {
      const ownerId = String(clinicRow.owner_admin_id).trim().toLowerCase();
      if (
        ownerId === String(userRow.id || '').trim().toLowerCase() ||
        ownerId === String(userRow.username || '').trim().toLowerCase()
      ) {
        return true;
      }
    }
  } catch {}
  return false;
}

function buildUserAndActorFromRow(db, userRow) {
  let parsedData = {};
  try {
    if (userRow.data) parsedData = JSON.parse(userRow.data);
  } catch {}

  const clinicEdition = getActiveClinicEdition(db);
  const rawPerms = permissions.parsePermissionsJson(
    userRow.permissions_json !== undefined && userRow.permissions_json !== null
      ? userRow.permissions_json
      : parsedData.permissions
  );
  const role = permissions.isValidRole(userRow.role) ? userRow.role : (permissions.isValidRole(parsedData.role) ? parsedData.role : 'SECRETARY');
  const effectivePermissions = permissions.resolveEffectivePermissions(
    { role, permissions: rawPerms },
    undefined,
    { clinicEdition }
  );
  const isClinicOwner = isUserClinicOwner(db, userRow);
  const isActive = userRow.is_active !== 0;

  const user = permissions.stripSensitiveUserFields({
    ...parsedData,
    id: userRow.id,
    username: userRow.username,
    displayName: userRow.display_name || parsedData.displayName || userRow.username,
    role,
    permissions: rawPerms,
    effectivePermissions,
    isClinicOwner,
    isActive,
    mustChangePassword: Boolean(userRow.must_change_password === 1 || parsedData.mustChangePassword === true),
    email: userRow.email || parsedData.email || undefined,
    createdAt: userRow.created_at || parsedData.createdAt || new Date().toISOString(),
  });

  const actor = {
    userId: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    permissions: rawPerms,
    effectivePermissions,
    isClinicOwner,
    isActive,
    mustChangePassword: user.mustChangePassword,
    clinicEdition,
    edition: clinicEdition,
  };

  return { user, actor };
}

function loginUser(username, password) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  if (!username?.trim() || !password) {
    return { success: false, error: 'Nom d\'utilisateur et mot de passe requis.' };
  }

  const usernameClean = username.trim().toLowerCase();

  try {
    const credRow = db.prepare('SELECT * FROM user_credentials WHERE username = ?').get(usernameClean);
    if (!credRow) {
      return { success: false, error: 'Nom d\'utilisateur ou mot de passe incorrect.' };
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(credRow.user_id);
    if (!userRow || userRow.is_active === 0) {
      return { success: false, error: 'Ce compte utilisateur est désactivé.' };
    }

    const inputHash = hashPassword(password, credRow.salt);
    if (!safeCompareHashes(inputHash, credRow.password_hash)) {
      return { success: false, error: 'Nom d\'utilisateur ou mot de passe incorrect.' };
    }

    const { user: userData, actor } = buildUserAndActorFromRow(db, userRow);
    const clinicEdition = getActiveClinicEdition(db);
    if (clinicEdition === 'SINGLE_USER' && !actor.isClinicOwner) {
      logSecurityAuditEvent('SINGLE_USER_LOGIN_BLOCKED', userRow.id, null, `Connexion refusée pour @${userData.username} en édition MediFlow DZ SOLO`);
      return {
        success: false,
        forbidden: true,
        code: 'EDITION_SINGLE_USER',
        error: 'Cette licence MediFlow DZ SOLO (mono-utilisateur) autorise uniquement le propriétaire principal du cabinet.',
      };
    }

    const now = new Date().toISOString();
    userData.lastLoginAt = now;

    // Check must_change_password flag
    const mustChange = Boolean(
      credRow.must_change_password === 1 ||
      userRow.must_change_password === 1 ||
      userData.mustChangePassword === true
    );
    userData.mustChangePassword = mustChange;

    // Update lastLoginAt in users table (stripped of credentials)
    db.prepare('UPDATE users SET data = ? WHERE id = ?').run(
      JSON.stringify(permissions.stripSensitiveUserFields(userData)),
      userRow.id
    );

    // Create session token (prefixed with sess_temp_ if forced change is required)
    const token = mustChange
      ? `sess_temp_${crypto.randomBytes(32).toString('hex')}`
      : `sess_${crypto.randomBytes(32).toString('hex')}`;

    db.prepare(`
      INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(token, userRow.id, userData.username, actor.role, userData.displayName, now, now);

    const sessionPayload = {
      token,
      userId: userRow.id,
      username: userData.username,
      displayName: userData.displayName,
      role: actor.role,
      permissions: actor.permissions,
      effectivePermissions: actor.effectivePermissions,
      isClinicOwner: actor.isClinicOwner,
      edition: clinicEdition,
      editionName: permissions.getEditionCommercialName(clinicEdition),
      isLocked: false,
      lastActivityAt: now,
    };

    if (mustChange) {
      return {
        success: true,
        mustChangePassword: true,
        temporaryToken: token,
        token,
        session: sessionPayload,
        user: userData,
        edition: clinicEdition,
        editionName: permissions.getEditionCommercialName(clinicEdition),
        message: 'Mot de passe temporaire : changement obligatoire.',
      };
    }

    return {
      success: true,
      token,
      session: sessionPayload,
      user: userData,
      edition: clinicEdition,
      editionName: permissions.getEditionCommercialName(clinicEdition),
    };
  } catch (err) {
    console.error('[Auth] Error during login:', err);
    return { success: false, error: 'Erreur lors de l\'authentification.' };
  }
}

function validateSession(token) {
  const db = database.getDbInstance();
  if (!db || !token) {
    return { valid: false };
  }

  try {
    const sess = db.prepare('SELECT * FROM auth_sessions WHERE token = ?').get(token);
    if (!sess) {
      return { valid: false };
    }

    const lastAct = new Date(sess.last_activity_at).getTime();
    if (Date.now() - lastAct > SESSION_INACTIVITY_TIMEOUT_MS) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
      return { valid: false, expired: true };
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(sess.user_id);
    if (!userRow || userRow.is_active === 0) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
      return { valid: false, error: 'Ce compte utilisateur est désactivé.' };
    }

    const { actor } = buildUserAndActorFromRow(db, userRow);
    const clinicEdition = getActiveClinicEdition(db);
    if (clinicEdition === 'SINGLE_USER' && !actor.isClinicOwner) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
      return {
        valid: false,
        code: 'EDITION_SINGLE_USER',
        error: 'Licence mono-utilisateur : seul le propriétaire principal peut accéder à cette session.',
      };
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE auth_sessions SET last_activity_at = ?, role = ?, display_name = ? WHERE token = ?')
      .run(now, actor.role, actor.displayName, token);

    return {
      valid: true,
      edition: clinicEdition,
      editionName: permissions.getEditionCommercialName(clinicEdition),
      session: {
        token: sess.token,
        userId: sess.user_id,
        username: actor.username,
        role: actor.role,
        displayName: actor.displayName,
        permissions: actor.permissions,
        effectivePermissions: actor.effectivePermissions,
        isClinicOwner: actor.isClinicOwner,
        edition: clinicEdition,
        editionName: permissions.getEditionCommercialName(clinicEdition),
        isLocked: Boolean(sess.is_locked),
        lastActivityAt: now,
      },
      actor,
    };
  } catch {
    return { valid: false };
  }
}

function resolveActorFromSession(token) {
  const val = validateSession(token);
  if (!val.valid || !val.session) {
    return {
      valid: false,
      expired: Boolean(val.expired),
      error: val.error || 'Session invalide ou expirée.',
    };
  }
  const actor = val.actor || {
    userId: val.session.userId,
    username: val.session.username,
    displayName: val.session.displayName,
    role: val.session.role,
    permissions: val.session.permissions || {},
    effectivePermissions: val.session.effectivePermissions || permissions.resolveEffectivePermissions(val.session.role),
    isClinicOwner: Boolean(val.session.isClinicOwner),
    isActive: true,
  };
  return {
    valid: true,
    session: val.session,
    actor,
  };
}

function logoutSession(token) {
  const db = database.getDbInstance();
  if (db && token) {
    try {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
    } catch {}
  }
  return { success: true };
}

function lockSession(token) {
  const db = database.getDbInstance();
  if (db && token) {
    try {
      db.prepare('UPDATE auth_sessions SET is_locked = 1 WHERE token = ?').run(token);
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }
  return { success: false, error: 'Session introuvable.' };
}

function unlockSession(token, password) {
  const db = database.getDbInstance();
  if (!db || !token || !password) {
    return { success: false, error: 'Mot de passe requis.' };
  }

  try {
    const sess = db.prepare('SELECT * FROM auth_sessions WHERE token = ?').get(token);
    if (!sess) {
      return { success: false, error: 'Session expirée.' };
    }

    const credRow = db.prepare('SELECT * FROM user_credentials WHERE user_id = ?').get(sess.user_id);
    if (!credRow) {
      return { success: false, error: 'Identifiants introuvables.' };
    }

    const inputHash = hashPassword(password, credRow.salt);
    if (!safeCompareHashes(inputHash, credRow.password_hash)) {
      return { success: false, error: 'Mot de passe incorrect.' };
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE auth_sessions SET is_locked = 0, last_activity_at = ? WHERE token = ?').run(now, token);

    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function createUserAccount(requestingToken, userPayload, password) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }
  if (getActiveClinicEdition(db) === 'SINGLE_USER') {
    logSecurityAuditEvent('EDITION_RESTRICTION', val.actor.userId, null, 'Création de compte bloquée en édition MediFlow DZ SOLO');
    return {
      success: false,
      forbidden: true,
      code: 'EDITION_SINGLE_USER',
      error: 'La création d’employés est réservée à l’édition MediFlow DZ CLINIC (multi-utilisateurs).',
    };
  }
  if (!permissions.hasPermission(val.actor, 'users.create')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, null, 'Tentative non autorisée de création de compte utilisateur');
    return { success: false, forbidden: true, error: 'Accès non autorisé. Permission "users.create" requise.' };
  }

  const rawUser = userPayload || {};
  const username = rawUser.username;
  const displayName = rawUser.displayName || rawUser.fullName || rawUser.username;
  const role = rawUser.role;
  const effectivePassword = password || rawUser.password;

  if (!username?.trim() || !displayName?.trim() || !role) {
    return { success: false, error: 'Nom d\'utilisateur, nom complet et rôle sont requis.' };
  }
  if (!permissions.isValidRole(role)) {
    return { success: false, error: 'Rôle utilisateur invalide. Rôles autorisés : ADMIN, DOCTOR, SECRETARY.' };
  }
  if (!effectivePassword || effectivePassword.length < 10) {
    return { success: false, error: 'Le mot de passe doit contenir au moins 10 caractères.' };
  }

  const usernameClean = username.trim().toLowerCase();
  const customPerms = permissions.hasPermission(val.actor, 'users.manage_permissions')
    ? permissions.parsePermissionsJson(rawUser.permissions)
    : {};
  const effectivePerms = permissions.resolveEffectivePermissions({ role, permissions: customPerms });

  try {
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(usernameClean);
    if (existing) {
      return { success: false, error: `Le nom d'utilisateur "${usernameClean}" existe déjà.` };
    }

    const userId = `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date().toISOString();

    const newUser = permissions.stripSensitiveUserFields({
      id: userId,
      username: usernameClean,
      displayName: displayName.trim(),
      role,
      permissions: customPerms,
      effectivePermissions: effectivePerms,
      isClinicOwner: false,
      isActive: true,
      createdAt: now,
    });

    const salt = generateSalt();
    const hash = hashPassword(effectivePassword, salt);

    const createTx = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, username, display_name, role, is_active, permissions_json, is_owner, created_at, data)
        VALUES (?, ?, ?, ?, 1, ?, 0, ?, ?)
      `).run(userId, usernameClean, displayName.trim(), role, JSON.stringify(customPerms), now, JSON.stringify(newUser));

      db.prepare(`
        INSERT INTO user_credentials (user_id, username, password_hash, salt, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(userId, usernameClean, hash, salt, now, now);

      logSecurityAuditEvent('USER_CREATED', val.actor.userId, userId, `Utilisateur @${usernameClean} (${role}) créé`);
    });

    createTx();
    return { success: true, user: newUser };
  } catch (err) {
    console.error('[Auth] Error creating user:', err);
    return { success: false, error: err.message };
  }
}

function changeUserPassword(requestingToken, { userId, oldPassword, newPassword }) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }

  const targetUserId = userId || val.actor.userId;
  const isSelf = val.actor.userId === targetUserId;
  if (!isSelf && getActiveClinicEdition(db) === 'SINGLE_USER') {
    logSecurityAuditEvent('EDITION_RESTRICTION', val.actor.userId, targetUserId, 'Modification du mot de passe d’un autre compte bloquée en édition SOLO');
    return {
      success: false,
      forbidden: true,
      code: 'EDITION_SINGLE_USER',
      error: 'La gestion de plusieurs comptes est réservée à l’édition MediFlow DZ CLINIC.',
    };
  }
  const canResetOthers = permissions.hasPermission(val.actor, 'users.reset_password');

  if (!canResetOthers && !isSelf) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, targetUserId, 'Tentative non autorisée de modification de mot de passe');
    return { success: false, forbidden: true, error: 'Accès non autorisé.' };
  }

  if (!newPassword || newPassword.length < 10) {
    return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
  }

  try {
    const credRow = db.prepare('SELECT * FROM user_credentials WHERE user_id = ?').get(targetUserId);
    if (!credRow) {
      return { success: false, error: 'Compte utilisateur introuvable.' };
    }

    if (isSelf && !canResetOthers) {
      if (!oldPassword) return { success: false, error: 'Ancien mot de passe requis.' };
      const oldHash = hashPassword(oldPassword, credRow.salt);
      if (!safeCompareHashes(oldHash, credRow.password_hash)) {
        return { success: false, error: 'Ancien mot de passe incorrect.' };
      }
    }

    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE user_credentials
      SET password_hash = ?, salt = ?, updated_at = ?
      WHERE user_id = ?
    `).run(newHash, newSalt, now, targetUserId);

    logSecurityAuditEvent('PASSWORD_CHANGED', val.actor.userId, targetUserId, 'Mot de passe mis à jour');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function deleteUserAccount(requestingToken, targetUserId) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }
  if (getActiveClinicEdition(db) === 'SINGLE_USER') {
    return {
      success: false,
      forbidden: true,
      code: 'EDITION_SINGLE_USER',
      error: 'La suppression de comptes employés est réservée à l’édition MediFlow DZ CLINIC.',
    };
  }
  if (!permissions.hasPermission(val.actor, 'users.delete')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, targetUserId, 'Tentative non autorisée de suppression utilisateur');
    return { success: false, forbidden: true, error: 'Accès non autorisé.' };
  }

  if (val.actor.userId === targetUserId) {
    return { success: false, error: 'Vous ne pouvez pas supprimer votre propre compte administrateur.' };
  }

  try {
    const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
    if (!targetUser) return { success: false, error: 'Utilisateur introuvable.' };

    if (isUserClinicOwner(db, targetUser)) {
      return { success: false, error: 'Impossible de supprimer le propriétaire principal du cabinet.' };
    }

    if (targetUser.role === 'ADMIN' && targetUser.is_active !== 0) {
      const activeAdmins = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'ADMIN' AND is_active = 1").get();
      if (activeAdmins && activeAdmins.count <= 1) {
        return { success: false, error: 'Impossible de supprimer le dernier administrateur actif du cabinet.' };
      }
    }

    const delTx = db.transaction(() => {
      db.prepare('DELETE FROM users WHERE id = ?').run(targetUserId);
      db.prepare('DELETE FROM user_credentials WHERE user_id = ?').run(targetUserId);
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(targetUserId);
      logSecurityAuditEvent('USER_DELETED', val.actor.userId, targetUserId, `Compte @${targetUser.username} supprimé`);
    });

    delTx();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function toggleUserActiveStatus(requestingToken, targetUserId, isActive) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }
  if (getActiveClinicEdition(db) === 'SINGLE_USER') {
    return {
      success: false,
      forbidden: true,
      code: 'EDITION_SINGLE_USER',
      error: 'La gestion du statut des employés est réservée à l’édition MediFlow DZ CLINIC.',
    };
  }
  if (!permissions.hasPermission(val.actor, 'users.toggle_active')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, targetUserId, 'Tentative non autorisée de changement de statut utilisateur');
    return { success: false, forbidden: true, error: 'Accès non autorisé.' };
  }

  if (!isActive && val.actor.userId === targetUserId) {
    return { success: false, error: 'Vous ne pouvez pas désactiver votre propre compte.' };
  }

  try {
    const targetUserRow = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
    if (!targetUserRow) return { success: false, error: 'Utilisateur introuvable.' };

    if (!isActive && isUserClinicOwner(db, targetUserRow)) {
      return { success: false, error: 'Impossible de désactiver le propriétaire principal du cabinet.' };
    }

    if (!isActive && targetUserRow.role === 'ADMIN' && targetUserRow.is_active !== 0) {
      const activeAdmins = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'ADMIN' AND is_active = 1").get();
      if (activeAdmins && activeAdmins.count <= 1) {
        return { success: false, error: 'Impossible de désactiver le dernier administrateur actif du cabinet.' };
      }
    }

    let userData = {};
    try {
      userData = JSON.parse(targetUserRow.data || '{}');
    } catch {}
    userData.isActive = Boolean(isActive);

    db.prepare('UPDATE users SET is_active = ?, data = ? WHERE id = ?')
      .run(isActive ? 1 : 0, JSON.stringify(permissions.stripSensitiveUserFields(userData)), targetUserId);

    if (!isActive) {
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(targetUserId);
    }

    logSecurityAuditEvent(
      isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      val.actor.userId,
      targetUserId,
      `Statut de @${targetUserRow.username} modifié: ${isActive ? 'Actif' : 'Désactivé'}`
    );
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function updateUserAccess(requestingToken, { userId, role, permissions: nextPermissions } = {}) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }
  if (getActiveClinicEdition(db) === 'SINGLE_USER') {
    return {
      success: false,
      forbidden: true,
      code: 'EDITION_SINGLE_USER',
      error: 'La gestion des rôles et permissions est réservée à l’édition MediFlow DZ CLINIC.',
    };
  }

  const targetUserId = String(userId || '').trim();
  if (!targetUserId) {
    return { success: false, error: 'Identifiant utilisateur requis.' };
  }

  const targetRow = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
  if (!targetRow) {
    return { success: false, error: 'Utilisateur introuvable.' };
  }

  const nextRole = role !== undefined ? role : targetRow.role;
  if (!permissions.isValidRole(nextRole)) {
    return { success: false, error: 'Rôle invalide. Rôles autorisés : ADMIN, DOCTOR, SECRETARY.' };
  }

  const isRoleChange = nextRole !== targetRow.role;
  const hasPermsPayload = nextPermissions !== undefined && nextPermissions !== null;

  if (isRoleChange && !permissions.hasPermission(val.actor, 'users.change_role')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, targetUserId, 'Tentative non autorisée de changement de rôle');
    return { success: false, forbidden: true, error: 'Accès non autorisé : permission "users.change_role" requise.' };
  }
  if (hasPermsPayload && !permissions.hasPermission(val.actor, 'users.manage_permissions')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, targetUserId, 'Tentative non autorisée de modification des permissions');
    return { success: false, forbidden: true, error: 'Accès non autorisé : permission "users.manage_permissions" requise.' };
  }
  if (!isRoleChange && !hasPermsPayload && !permissions.hasAnyPermission(val.actor, ['users.change_role', 'users.manage_permissions'])) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, targetUserId, 'Tentative non autorisée de mise à jour des accès');
    return { success: false, forbidden: true, error: 'Accès non autorisé.' };
  }

  const isOwner = isUserClinicOwner(db, targetRow);
  if (isOwner && nextRole !== 'ADMIN') {
    return { success: false, error: 'Impossible de modifier le rôle du propriétaire principal du cabinet.' };
  }

  if (val.actor.userId === targetUserId && nextRole !== 'ADMIN') {
    return { success: false, error: 'Vous ne pouvez pas retirer vos propres privilèges d’administrateur.' };
  }

  if (targetRow.role === 'ADMIN' && nextRole !== 'ADMIN' && targetRow.is_active !== 0) {
    const activeAdmins = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'ADMIN' AND is_active = 1").get();
    if (activeAdmins && activeAdmins.count <= 1) {
      return { success: false, error: 'Impossible de rétrograder le dernier administrateur actif du cabinet.' };
    }
  }

  try {
    const existingOverrides = permissions.parsePermissionsJson(targetRow.permissions_json);
    const updatedOverrides = hasPermsPayload
      ? permissions.parsePermissionsJson(nextPermissions)
      : (isRoleChange ? {} : existingOverrides);

    let parsedData = {};
    try {
      if (targetRow.data) parsedData = JSON.parse(targetRow.data);
    } catch {}

    const effectivePermissions = permissions.resolveEffectivePermissions({
      role: nextRole,
      permissions: updatedOverrides,
    });

    const updatedUser = permissions.stripSensitiveUserFields({
      ...parsedData,
      id: targetRow.id,
      username: targetRow.username,
      displayName: targetRow.display_name || parsedData.displayName || targetRow.username,
      role: nextRole,
      permissions: updatedOverrides,
      effectivePermissions,
      isClinicOwner: isOwner,
      isActive: targetRow.is_active !== 0,
      createdAt: targetRow.created_at,
    });

    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE users
        SET role = ?, permissions_json = ?, data = ?
        WHERE id = ?
      `).run(nextRole, JSON.stringify(updatedOverrides), JSON.stringify(updatedUser), targetUserId);

      if (val.actor.userId !== targetUserId) {
        db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(targetUserId);
      } else {
        db.prepare('UPDATE auth_sessions SET role = ? WHERE user_id = ?').run(nextRole, targetUserId);
      }

      logSecurityAuditEvent(
        'USER_ACCESS_UPDATED',
        val.actor.userId,
        targetUserId,
        `Accès mis à jour pour @${targetRow.username} : rôle=${nextRole}, surcharges=${Object.keys(updatedOverrides).length}`
      );
    });

    tx();
    return { success: true, user: updatedUser };
  } catch (err) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Administrator-assisted password reset for employees (Offline)
 */
function adminResetEmployeePassword(requestingToken, arg2, arg3) {
  let employeeUserId = null;
  let adminPassword = null;
  if (typeof arg2 === 'object' && arg2 !== null) {
    employeeUserId = arg2.employeeUserId;
    adminPassword = arg2.adminPassword;
  } else {
    employeeUserId = arg2;
    adminPassword = arg3;
  }

  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Accès non autorisé.' };
  }
  if (getActiveClinicEdition(db) === 'SINGLE_USER') {
    return {
      success: false,
      forbidden: true,
      code: 'EDITION_SINGLE_USER',
      error: 'La réinitialisation de mot de passe employé est réservée à l’édition MediFlow DZ CLINIC.',
    };
  }
  if (!permissions.hasPermission(val.actor, 'users.reset_password')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, employeeUserId, 'Tentative non autorisée de réinitialisation de mot de passe employé');
    return { success: false, forbidden: true, error: 'Accès non autorisé.' };
  }

  if (!employeeUserId || !adminPassword) {
    return { success: false, error: 'Identifiant de l\'employé et mot de passe administrateur requis.' };
  }

  try {
    // 1. Re-authenticate administrator with their own password
    const adminCred = db.prepare('SELECT * FROM user_credentials WHERE user_id = ?').get(val.session.userId);
    if (!adminCred) {
      return { success: false, error: 'Identifiants administrateur introuvables.' };
    }
    const adminInputHash = hashPassword(adminPassword, adminCred.salt);
    if (!safeCompareHashes(adminInputHash, adminCred.password_hash)) {
      logSecurityAuditEvent('ADMIN_RESET_FAILED_AUTH', val.session.userId, employeeUserId, 'Échec de réauthentification administrateur');
      return { success: false, error: 'Mot de passe administrateur incorrect.' };
    }

    // 2. Locate target employee
    const targetUserRow = db.prepare('SELECT * FROM users WHERE id = ?').get(employeeUserId);
    if (!targetUserRow) {
      return { success: false, error: 'Employé introuvable.' };
    }

    // 3. Generate secure temporary password
    const tempPassword = generateTemporaryPassword();
    const tempSalt = generateSalt();
    const tempHash = hashPassword(tempPassword, tempSalt);
    const now = new Date().toISOString();

    let userData = {};
    try {
      userData = JSON.parse(targetUserRow.data);
    } catch {}
    userData.mustChangePassword = true;

    // 4. Update credentials, user record, invalidate existing employee sessions, and audit log
    const resetTx = db.transaction(() => {
      db.prepare(`
        UPDATE user_credentials
        SET password_hash = ?, salt = ?, must_change_password = 1, updated_at = ?
        WHERE user_id = ?
      `).run(tempHash, tempSalt, now, employeeUserId);

      db.prepare(`
        UPDATE users
        SET must_change_password = 1, data = ?
        WHERE id = ?
      `).run(JSON.stringify(userData), employeeUserId);

      // Invalidate existing sessions of this employee
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(employeeUserId);

      // Record in security audit log
      logSecurityAuditEvent(
        'ADMIN_RESET_PASSWORD',
        val.session.userId,
        employeeUserId,
        `Mot de passe temporaire généré pour l'employé @${targetUserRow.username}`
      );
    });

    resetTx();

    return {
      success: true,
      temporaryPassword: tempPassword,
      employeeUsername: targetUserRow.username,
      message: 'Mot de passe temporaire généré avec succès.',
    };
  } catch (err) {
    console.error('[Auth] Error resetting employee password:', err);
    return { success: false, error: err.message || 'Erreur lors de la réinitialisation.' };
  }
}

/**
 * Forced password update upon first login with temporary password
 */
function completeForcedPasswordChange({ temporaryToken, currentTemporaryPassword, newPassword }) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  if (!temporaryToken || !newPassword) {
    return { success: false, error: 'Jeton temporaire et nouveau mot de passe requis.' };
  }

  if (newPassword.length < 10) {
    return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
  }

  try {
    const sess = db.prepare('SELECT * FROM auth_sessions WHERE token = ?').get(temporaryToken);
    if (!sess) {
      return { success: false, error: 'Session invalide ou expirée.' };
    }

    const userId = sess.user_id;
    const credRow = db.prepare('SELECT * FROM user_credentials WHERE user_id = ?').get(userId);
    if (!credRow) {
      return { success: false, error: 'Identifiants introuvables.' };
    }

    if (currentTemporaryPassword) {
      const curHash = hashPassword(currentTemporaryPassword, credRow.salt);
      if (!safeCompareHashes(curHash, credRow.password_hash)) {
        return { success: false, error: 'Mot de passe temporaire incorrect.' };
      }
    }

    // Prohibit reusing temporary password as permanent password
    const testNewAgainstOldHash = hashPassword(newPassword, credRow.salt);
    if (safeCompareHashes(testNewAgainstOldHash, credRow.password_hash)) {
      return { success: false, error: 'Le nouveau mot de passe ne peut pas être identique au mot de passe temporaire.' };
    }

    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);
    const now = new Date().toISOString();

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    let userData = {};
    if (userRow) {
      try { userData = JSON.parse(userRow.data); } catch {}
    }
    userData.mustChangePassword = false;

    // Issue permanent session
    const permanentToken = `sess_${crypto.randomBytes(32).toString('hex')}`;

    const resolvedMeta = userRow ? buildUserAndActorFromRow(db, userRow) : null;
    const liveRole = resolvedMeta ? resolvedMeta.actor.role : sess.role;
    const livePerms = resolvedMeta ? resolvedMeta.actor.permissions : {};
    const liveEffPerms = resolvedMeta ? resolvedMeta.actor.effectivePermissions : permissions.resolveEffectivePermissions(liveRole);
    const liveOwner = resolvedMeta ? resolvedMeta.actor.isClinicOwner : false;

    const updateTx = db.transaction(() => {
      db.prepare(`
        UPDATE user_credentials
        SET password_hash = ?, salt = ?, must_change_password = 0, updated_at = ?
        WHERE user_id = ?
      `).run(newHash, newSalt, now, userId);

      db.prepare(`
        UPDATE users
        SET must_change_password = 0, data = ?
        WHERE id = ?
      `).run(JSON.stringify(permissions.stripSensitiveUserFields(userData)), userId);

      // Invalidate all sessions including temporaryToken
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);

      // Insert fresh permanent session
      db.prepare(`
        INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0)
      `).run(permanentToken, userId, sess.username, liveRole, sess.display_name, now, now);

      logSecurityAuditEvent(
        'PASSWORD_CHANGED',
        userId,
        userId,
        'Mot de passe temporaire remplacé par mot de passe permanent'
      );
    });

    updateTx();

    return {
      success: true,
      token: permanentToken,
      session: {
        token: permanentToken,
        userId,
        username: sess.username,
        role: liveRole,
        permissions: livePerms,
        effectivePermissions: liveEffPerms,
        isClinicOwner: liveOwner,
        displayName: sess.display_name,
        isLocked: false,
        lastActivityAt: now,
      },
      user: resolvedMeta ? resolvedMeta.user : undefined,
      message: 'Votre mot de passe a été modifié avec succès.',
    };
  } catch (err) {
    console.error('[Auth] Error establishing new password:', err);
    return { success: false, error: err.message || 'Erreur lors de la mise à jour du mot de passe.' };
  }
}

/**
 * Emergency recovery for administrator account using single-use offline recovery code
 */
function emergencyRecoverAdminAccount({ recoveryCode, newPassword, confirmIntent }) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  if (!confirmIntent) {
    return { success: false, error: 'Confirmation requise avant d\'utiliser le code de secours.' };
  }

  if (!recoveryCode?.trim()) {
    return { success: false, error: 'Code de récupération requis.' };
  }

  if (!newPassword || newPassword.length < 10) {
    return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
  }

  // Rate limiting: check failed emergency attempts in last 15 min
  try {
    const recentFails = db.prepare(`
      SELECT COUNT(*) as count FROM auth_audit_log
      WHERE event_type = 'EMERGENCY_RECOVERY_ATTEMPT_FAILED'
        AND created_at >= datetime('now', '-15 minutes')
    `).get();

    if (recentFails && recentFails.count >= 5) {
      return { success: false, error: 'Trop de tentatives. Veuillez réessayer ultérieurement.' };
    }
  } catch {}

  const codeClean = recoveryCode.trim().toUpperCase();

  try {
    // Find unconsumed recovery codes
    const candidateCodes = db.prepare(`
      SELECT * FROM admin_recovery_codes
      WHERE is_consumed = 0
    `).all();

    let matchedRecord = null;
    for (const record of candidateCodes) {
      const computedHash = hashPassword(codeClean, record.salt);
      if (safeCompareHashes(computedHash, record.code_hash)) {
        matchedRecord = record;
        break;
      }
    }

    if (!matchedRecord) {
      logSecurityAuditEvent('EMERGENCY_RECOVERY_ATTEMPT_FAILED', null, null, 'Code de secours invalide ou déjà consommé');
      return { success: false, error: 'Code de récupération invalide.' };
    }

    // Verify user is an active admin
    const adminUser = db.prepare('SELECT * FROM users WHERE id = ? AND role = \'ADMIN\' AND is_active = 1').get(matchedRecord.user_id);
    if (!adminUser) {
      logSecurityAuditEvent('EMERGENCY_RECOVERY_ATTEMPT_FAILED', matchedRecord.user_id, null, 'Administrateur introuvable ou désactivé');
      return { success: false, error: 'Compte administrateur introuvable.' };
    }

    const now = new Date().toISOString();
    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);

    // Generate NEW single-use emergency recovery code
    const nextRecoveryCode = generateEmergencyRecoveryCode();
    const nextSalt = generateSalt();
    const nextHash = hashPassword(nextRecoveryCode, nextSalt);
    const nextId = `arc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const recoveryTx = db.transaction(() => {
      // 1. Consume the current code
      db.prepare(`
        UPDATE admin_recovery_codes
        SET is_consumed = 1, consumed_at = ?
        WHERE id = ?
      `).run(now, matchedRecord.id);

      // Invalidate any other unconsumed codes for this admin
      db.prepare(`
        UPDATE admin_recovery_codes
        SET is_consumed = 1, consumed_at = ?
        WHERE user_id = ? AND is_consumed = 0
      `).run(now, matchedRecord.user_id);

      // 2. Invalidate all existing admin sessions
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(matchedRecord.user_id);

      // 3. Update password hash
      db.prepare(`
        UPDATE user_credentials
        SET password_hash = ?, salt = ?, must_change_password = 0, updated_at = ?
        WHERE user_id = ?
      `).run(newHash, newSalt, now, matchedRecord.user_id);

      db.prepare(`
        UPDATE users
        SET must_change_password = 0
        WHERE id = ?
      `).run(matchedRecord.user_id);

      // 4. Store newly generated recovery code (salted hash)
      db.prepare(`
        INSERT INTO admin_recovery_codes (id, user_id, code_hash, salt, created_at, is_consumed)
        VALUES (?, ?, ?, ?, ?, 0)
      `).run(nextId, matchedRecord.user_id, nextHash, nextSalt, now);

      // 5. Security audit logging
      logSecurityAuditEvent('EMERGENCY_RECOVERY_SUCCESS', matchedRecord.user_id, matchedRecord.user_id, 'Récupération d\'urgence administrateur réussie');
      logSecurityAuditEvent('PASSWORD_CHANGED', matchedRecord.user_id, matchedRecord.user_id, 'Nouveau mot de passe administrateur établi');
      logSecurityAuditEvent('RECOVERY_CODE_REGENERATED', matchedRecord.user_id, matchedRecord.user_id, 'Nouveau code d\'urgence régénéré');
    });

    recoveryTx();

    return {
      success: true,
      newRecoveryCode: nextRecoveryCode,
      message: 'Votre mot de passe a été modifié avec succès.',
    };
  } catch (err) {
    console.error('[Auth] Error during emergency recovery:', err);
    return { success: false, error: err.message || 'Erreur lors de la récupération.' };
  }
}

/**
 * Generate first recovery code for clinic admin created before this feature
 */
function adminGenerateFirstRecoveryCode(requestingToken, adminPassword) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }
  if (!permissions.hasPermission(val.actor, 'security.manage')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, val.actor.userId, 'Tentative non autorisée de génération du code de secours');
    return { success: false, forbidden: true, error: 'Accès non autorisé. Permission "security.manage" requise.' };
  }

  if (!adminPassword) {
    return { success: false, error: 'Mot de passe administrateur requis.' };
  }

  try {
    const adminCred = db.prepare('SELECT * FROM user_credentials WHERE user_id = ?').get(val.session.userId);
    if (!adminCred) {
      return { success: false, error: 'Identifiants introuvables.' };
    }

    const inputHash = hashPassword(adminPassword, adminCred.salt);
    if (!safeCompareHashes(inputHash, adminCred.password_hash)) {
      logSecurityAuditEvent('RECOVERY_CODE_FAILED_AUTH', val.session.userId, val.session.userId, 'Mot de passe administrateur incorrect');
      return { success: false, error: 'Mot de passe administrateur incorrect.' };
    }

    const code = generateEmergencyRecoveryCode();
    const salt = generateSalt();
    const hash = hashPassword(code, salt);
    const now = new Date().toISOString();
    const id = `arc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const genTx = db.transaction(() => {
      // Invalidate existing unconsumed codes
      db.prepare(`
        UPDATE admin_recovery_codes
        SET is_consumed = 1, consumed_at = ?
        WHERE user_id = ? AND is_consumed = 0
      `).run(now, val.session.userId);

      // Insert new code
      db.prepare(`
        INSERT INTO admin_recovery_codes (id, user_id, code_hash, salt, created_at, is_consumed)
        VALUES (?, ?, ?, ?, ?, 0)
      `).run(id, val.session.userId, hash, salt, now);

      logSecurityAuditEvent('RECOVERY_CODE_REGENERATED', val.session.userId, val.session.userId, 'Code d\'urgence généré depuis les paramètres');
    });

    genTx();

    return {
      success: true,
      recoveryCode: code,
      message: 'Nouveau code d\'urgence généré avec succès.',
    };
  } catch (err) {
    console.error('[Auth] Error generating recovery code:', err);
    return { success: false, error: err.message || 'Erreur lors de la génération du code.' };
  }
}

function adminGetRecoveryCodeStatus(requestingToken) {
  const db = database.getDbInstance();
  if (!db) return { success: false, error: 'Base de données SQLite non disponible.' };

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }
  if (!permissions.hasPermission(val.actor, 'security.manage')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, null, 'Tentative non autorisée d’accès au statut du code de secours');
    return { success: false, forbidden: true, error: 'Accès non autorisé.' };
  }

  try {
    const row = db.prepare(`
      SELECT created_at FROM admin_recovery_codes
      WHERE user_id = ? AND is_consumed = 0
      ORDER BY created_at DESC LIMIT 1
    `).get(val.session.userId);

    return {
      success: true,
      hasActiveCode: Boolean(row),
      createdAt: row ? row.created_at : null,
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/**
 * Check whether email recovery service is configured
 */
function isEmailRecoveryConfigured() {
  const isConfigured = Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS
  );
  return { configured: isConfigured };
}

/**
 * Request password recovery code via email
 */
function requestEmailPasswordRecovery(email) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données non disponible.' };
  }

  // 1. Check if email provider is configured
  const { configured } = isEmailRecoveryConfigured();
  if (!configured) {
    return {
      success: false,
      isConfigured: false,
      error: 'Récupération par email indisponible.',
    };
  }

  if (!email?.trim()) {
    return { success: false, error: 'Veuillez saisir votre adresse email.' };
  }

  const cleanEmail = email.trim().toLowerCase();

  try {
    // Rate limit: Check if a request was made in the last 60 seconds
    const recentToken = db.prepare(`
      SELECT created_at FROM email_recovery_tokens
      WHERE email = ? AND created_at >= datetime('now', '-1 minute')
    `).get(cleanEmail);

    if (recentToken) {
      return { success: false, error: 'Trop de tentatives. Veuillez réessayer ultérieurement.' };
    }

    // Rate limit: max 3 per hour
    const hourlyCount = db.prepare(`
      SELECT COUNT(*) as count FROM email_recovery_tokens
      WHERE email = ? AND created_at >= datetime('now', '-1 hour')
    `).get(cleanEmail);

    if (hourlyCount && hourlyCount.count >= 3) {
      return { success: false, error: 'Trop de tentatives. Veuillez réessayer ultérieurement.' };
    }

    // Find user by email (prevent enumeration: always return same message to user)
    const userRow = db.prepare('SELECT * FROM users WHERE email = ? AND is_active = 1').get(cleanEmail);
    if (!userRow) {
      return {
        success: true,
        message: 'Si cette adresse email est associée à un compte, un code de vérification vous a été envoyé.',
      };
    }

    // Invalidate previous unconsumed tokens for this user
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString(); // 10 minutes
    const nowIso = now.toISOString();

    db.prepare(`
      UPDATE email_recovery_tokens
      SET is_consumed = 1
      WHERE user_id = ? AND is_consumed = 0
    `).run(userRow.id);

    // Generate 6-digit numeric verification code
    const code = Math.floor(100000 + crypto.randomInt(900000)).toString();
    const salt = generateSalt();
    const hash = hashPassword(code, salt);
    const tokenId = `ert-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    db.prepare(`
      INSERT INTO email_recovery_tokens (id, user_id, email, token_hash, salt, expires_at, attempts, is_consumed, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
    `).run(tokenId, userRow.id, cleanEmail, hash, salt, expiresAt, nowIso);

    logSecurityAuditEvent('PASSWORD_RESET_REQUESTED', userRow.id, userRow.id, `Demande de réinitialisation par email (${cleanEmail})`);

    return {
      success: true,
      message: 'Si cette adresse email est associée à un compte, un code de vérification vous a été envoyé.',
    };
  } catch (err) {
    console.error('[Auth] Error requesting email recovery:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Verify email recovery code and reset user password
 */
function verifyEmailRecoveryCodeAndReset({ email, code, newPassword }) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données non disponible.' };
  }

  const { configured } = isEmailRecoveryConfigured();
  if (!configured) {
    return { success: false, error: 'Récupération par email indisponible.' };
  }

  if (!email?.trim() || !code?.trim() || !newPassword) {
    return { success: false, error: 'Tous les champs sont requis.' };
  }

  if (newPassword.length < 10) {
    return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.trim();

  try {
    const tokenRow = db.prepare(`
      SELECT * FROM email_recovery_tokens
      WHERE email = ? AND is_consumed = 0
      ORDER BY created_at DESC LIMIT 1
    `).get(cleanEmail);

    if (!tokenRow) {
      return { success: false, error: 'Code de récupération invalide.' };
    }

    // Check expiry (10 min)
    if (new Date(tokenRow.expires_at).getTime() < Date.now()) {
      db.prepare('UPDATE email_recovery_tokens SET is_consumed = 1 WHERE id = ?').run(tokenRow.id);
      return { success: false, error: 'Code de récupération expiré.' };
    }

    // Check max 5 attempts
    if (tokenRow.attempts >= 5) {
      db.prepare('UPDATE email_recovery_tokens SET is_consumed = 1 WHERE id = ?').run(tokenRow.id);
      return { success: false, error: 'Trop de tentatives. Veuillez réessayer ultérieurement.' };
    }

    // Verify code
    const computedHash = hashPassword(cleanCode, tokenRow.salt);
    if (!safeCompareHashes(computedHash, tokenRow.token_hash)) {
      db.prepare('UPDATE email_recovery_tokens SET attempts = attempts + 1 WHERE id = ?').run(tokenRow.id);
      return { success: false, error: 'Code de récupération invalide.' };
    }

    // Code is valid! Consume and update password in transaction
    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);
    const now = new Date().toISOString();

    const resetTx = db.transaction(() => {
      // Consume token
      db.prepare('UPDATE email_recovery_tokens SET is_consumed = 1 WHERE id = ?').run(tokenRow.id);

      // Invalidate existing sessions
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(tokenRow.user_id);

      // Update password
      db.prepare(`
        UPDATE user_credentials
        SET password_hash = ?, salt = ?, must_change_password = 0, updated_at = ?
        WHERE user_id = ?
      `).run(newHash, newSalt, now, tokenRow.user_id);

      db.prepare(`
        UPDATE users
        SET must_change_password = 0
        WHERE id = ?
      `).run(tokenRow.user_id);

      logSecurityAuditEvent('PASSWORD_CHANGED', tokenRow.user_id, tokenRow.user_id, 'Mot de passe réinitialisé par vérification email');
    });

    resetTx();

    return {
      success: true,
      message: 'Votre mot de passe a été modifié avec succès.',
    };
  } catch (err) {
    console.error('[Auth] Error in email recovery reset:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Fetch security audit logs (Admin only)
 */
function getSecurityAuditLogs(requestingToken, limit = 50) {
  const db = database.getDbInstance();
  if (!db) return { success: false, error: 'Base de données non disponible.' };

  const val = resolveActorFromSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Accès non autorisé.' };
  }
  if (!permissions.hasPermission(val.actor, 'audit.view')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, null, 'Tentative non autorisée de consultation du journal d’audit');
    return { success: false, forbidden: true, error: 'Accès non autorisé.' };
  }

  try {
    const logs = db.prepare(`
      SELECT * FROM auth_audit_log
      ORDER BY created_at DESC
      LIMIT ?
    `).all(Math.min(limit, 200));

    return { success: true, logs };
  } catch (err) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Get clinic info by license key
 */
function getClinicByLicenseKey(licenseKey) {
  return database.getClinicByLicenseKey(licenseKey);
}

/**
 * Authorize an employee or admin device against an existing clinic's accounts
 */
function authorizeClinicDevice({ licenseKey, deviceId, username, password, deviceName }) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const cleanKey = String(licenseKey || '').trim().toUpperCase();
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanDevId = String(deviceId || '').trim();
  const devName = String(deviceName || 'Poste Médical').trim();

  if (!cleanKey) {
    return { success: false, error: 'Clé de licence manquante.' };
  }
  if (!cleanUser || !password) {
    return { success: false, error: 'Identifiant et mot de passe requis.' };
  }
  if (!cleanDevId) {
    return { success: false, error: 'Identifiant de l\'appareil manquant.' };
  }

  // 1. Verify Clinic association
  const clinic = database.getClinicByLicenseKey(cleanKey);
  if (!clinic) {
    return { success: false, error: 'Aucune clinique associée à cette clé de licence.' };
  }

  // 2. Check if device is revoked
  if (database.isDeviceRevoked(cleanDevId, clinic.id)) {
    return {
      success: false,
      isRevoked: true,
      error: 'Cet appareil a été révoqué par l\'administrateur de la clinique.',
    };
  }

  // 3. Authenticate User against Clinic's accounts
  const userRow = db.prepare('SELECT * FROM users WHERE LOWER(username) = ?').get(cleanUser);
  if (!userRow) {
    return { success: false, error: 'Identifiant ou mot de passe incorrect.' };
  }

  if (userRow.is_active === 0) {
    return { success: false, error: 'Ce compte utilisateur est désactivé.' };
  }

  const credRow = db.prepare('SELECT * FROM user_credentials WHERE user_id = ?').get(userRow.id);
  if (!credRow) {
    return { success: false, error: 'Identifiant ou mot de passe incorrect.' };
  }

  const checkHash = hashPassword(password, credRow.salt);
  if (!safeCompareHashes(checkHash, credRow.password_hash)) {
    return { success: false, error: 'Identifiant ou mot de passe incorrect.' };
  }

  const { user: userObj, actor } = buildUserAndActorFromRow(db, userRow);
  const clinicEdition = permissions.normalizeProductEdition(clinic.edition || getActiveClinicEdition(db));
  if (clinicEdition === 'SINGLE_USER' && !actor.isClinicOwner) {
    logSecurityAuditEvent('SINGLE_USER_LOGIN_BLOCKED', userRow.id, null, `Connexion poste refusée pour @${userRow.username} en édition MediFlow DZ SOLO`);
    return {
      success: false,
      forbidden: true,
      code: 'EDITION_SINGLE_USER',
      error: 'Cette licence MediFlow DZ SOLO autorise uniquement le propriétaire principal à connecter des appareils.',
    };
  }

  // 4. Authorize / Register Device
  database.upsertClinicDevice({
    clinicId: clinic.id,
    deviceId: cleanDevId,
    userId: userRow.id,
    deviceName: devName,
    status: 'active',
  });

  // 5. Create Session
  const now = new Date().toISOString();
  const sessionToken = `sess_${crypto.randomBytes(32).toString('hex')}`;
  db.prepare(`
    INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0)
  `).run(sessionToken, userRow.id, userRow.username, actor.role, userObj.displayName, now, now);

  logSecurityAuditEvent(
    'DEVICE_AUTHORIZED',
    userRow.id,
    userRow.id,
    `Appareil autorisé "${devName}" (${cleanDevId}) pour la clinique ${clinic.clinicName}`
  );

  const editionName = permissions.getEditionCommercialName(clinicEdition);
  const sessionObj = {
    token: sessionToken,
    userId: userRow.id,
    username: userRow.username,
    displayName: userObj.displayName,
    role: actor.role,
    permissions: actor.permissions,
    effectivePermissions: actor.effectivePermissions,
    isClinicOwner: actor.isClinicOwner,
    edition: clinicEdition,
    editionName,
    isLocked: false,
    lastActivityAt: now,
  };

  return {
    success: true,
    token: sessionToken,
    session: sessionObj,
    user: userObj,
    edition: clinicEdition,
    editionName,
    clinic: {
      id: clinic.id,
      clinicName: clinic.clinicName,
      doctorName: clinic.doctorName,
      edition: clinicEdition,
      editionName,
    },
    databaseData: permissions.sanitizeDatabaseForActor(database.getDatabase().data, actor),
  };
}

/**
 * Get registered devices for clinic (devices.view)
 */
function getClinicDevices(token) {
  const val = resolveActorFromSession(token);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }
  if (!permissions.hasPermission(val.actor, 'devices.view')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, null, 'Tentative non autorisée d’accès à la liste des appareils');
    return { success: false, forbidden: true, error: 'Accès non autorisé. Permission "devices.view" requise.' };
  }
  const devices = database.getClinicDevices();
  return { success: true, devices };
}

/**
 * Revoke an authorized clinic device (devices.revoke)
 */
function revokeClinicDevice(token, deviceId) {
  const val = resolveActorFromSession(token);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }
  if (!permissions.hasPermission(val.actor, 'devices.revoke')) {
    logSecurityAuditEvent('UNAUTHORIZED_ACCESS_ATTEMPT', val.actor.userId, null, 'Tentative non autorisée de révocation d’appareil');
    return { success: false, forbidden: true, error: 'Accès non autorisé. Permission "devices.revoke" requise.' };
  }
  const cleanDevId = String(deviceId || '').trim();
  if (!cleanDevId) {
    return { success: false, error: 'Identifiant d\'appareil manquant.' };
  }

  database.revokeClinicDevice(cleanDevId);
  logSecurityAuditEvent(
    'DEVICE_REVOKED',
    val.session.userId,
    null,
    `Appareil révoqué: ${cleanDevId}`
  );
  return { success: true };
}

module.exports = {
  checkSetupStatus,
  setupInitialCabinetAndAdmin,
  loginUser,
  validateSession,
  resolveActorFromSession,
  logoutSession,
  lockSession,
  unlockSession,
  createUserAccount,
  changeUserPassword,
  deleteUserAccount,
  toggleUserActiveStatus,
  updateUserAccess,
  logSecurityAuditEvent,
  // Password Recovery & Audit
  adminResetEmployeePassword,
  completeForcedPasswordChange,
  emergencyRecoverAdminAccount,
  adminGenerateFirstRecoveryCode,
  adminGetRecoveryCodeStatus,
  isEmailRecoveryConfigured,
  requestEmailPasswordRecovery,
  verifyEmailRecoveryCodeAndReset,
  getSecurityAuditLogs,
  generateEmergencyRecoveryCode,
  generateTemporaryPassword,
  hashPassword,
  generateSalt,
  safeCompareHashes,
  // Multi-Device & Clinic Licensing
  getActiveClinicEdition,
  getClinicByLicenseKey,
  authorizeClinicDevice,
  getClinicDevices,
  revokeClinicDevice,
};

