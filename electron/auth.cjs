/**
 * MediFlow DZ — Electron Authentication & Credentials Engine
 * Main-process secure authentication using crypto.scrypt with random salts,
 * session management with opaque tokens, role-based security, and credentials isolation.
 */

const crypto = require('crypto');
const database = require('./database.cjs');
const rbac = require('./rbac.cjs');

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

function checkSetupStatus() {
  const db = database.getDbInstance();
  if (!db) {
    return { isInitialized: false, isSetupComplete: false, userCount: 0 };
  }

  try {
    const userRow = db.prepare('SELECT COUNT(*) as count FROM users WHERE is_active = 1').get();
    const credRow = db.prepare('SELECT COUNT(*) as count FROM user_credentials').get();
    const settingsRow = db.prepare("SELECT value FROM settings WHERE key = 'clinic_settings'").get();

    let hasClinicName = false;
    if (settingsRow && settingsRow.value) {
      try {
        const parsed = JSON.parse(settingsRow.value);
        if (parsed.clinicName && parsed.clinicName.trim() && parsed.clinicName !== 'Cabinet Médical MediFlow') {
          hasClinicName = true;
        } else if (parsed.doctorName && parsed.doctorName.trim() && parsed.doctorName !== 'Dr. A. Benali') {
          hasClinicName = true;
        }
      } catch {}
    }

    const userCount = userRow ? userRow.count : 0;
    const credCount = credRow ? credRow.count : 0;
    const syncVerRow = db.prepare("SELECT value FROM settings WHERE key = 'central_sync_version'").get();
    const clinicCountRow = db.prepare('SELECT COUNT(*) as count FROM clinics').get();
    const hasRemoteOrClinicContext = Boolean(
      (syncVerRow && syncVerRow.value !== undefined && syncVerRow.value !== null) ||
      (clinicCountRow && clinicCountRow.count > 0)
    );
    const isSetupComplete =
      userCount > 0 &&
      (credCount > 0 || hasRemoteOrClinicContext) &&
      (hasClinicName || Boolean(clinicCountRow && clinicCountRow.count > 0));

    return {
      isInitialized: true,
      isSetupComplete,
      userCount,
      credCount,
    };
  } catch (err) {
    console.error('[Auth] Error checking setup status:', err);
    return { isInitialized: false, isSetupComplete: false, userCount: 0, error: err.message };
  }
}

function setupInitialCabinetAndAdmin(payload) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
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
    return { success: false, error: 'Informations du cabinet médical incomplètes.' };
  }
  if (!admin || !admin.username?.trim() || !admin.password) {
    return { success: false, error: 'Identifiants de l\'administrateur incomplets.' };
  }
  if (admin.password.length < 10) {
    return { success: false, error: 'Le mot de passe administrateur doit contenir au moins 10 caractères.' };
  }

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
      // 1. Save clinic settings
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

      // 1.b. Save Clinic in clinics table
      const clinicId = `cln-${Date.now()}`;
      let activeLicenseKey = payload?.licenseKey || payload?.clinic?.licenseKey || payload?.licenseData?.licenseKey || 'MEDI-CLINIC-KEY';
      if (!payload?.licenseKey && !payload?.clinic?.licenseKey) {
        try {
          const licRow = db.prepare("SELECT value FROM settings WHERE key = 'license_config'").get();
          if (licRow) activeLicenseKey = JSON.parse(licRow.value).licenseKey || activeLicenseKey;
        } catch {}
      }

      db.prepare(`
        INSERT INTO clinics (id, license_key, clinic_name, doctor_name, owner_admin_id, created_at, updated_at, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(license_key) DO UPDATE SET
          clinic_name = excluded.clinic_name,
          doctor_name = excluded.doctor_name,
          updated_at = excluded.updated_at,
          data = excluded.data
      `).run(clinicId, activeLicenseKey, clinic.clinicName.trim(), clinic.doctorName.trim(), admin.username.trim().toLowerCase(), now, now, JSON.stringify(settingsObj));

      // 1.c. Register initial device
      const initialDeviceId = payload?.deviceId || 'DEV-ADMIN-1';
      const initialDeviceName = payload?.deviceName || 'Poste Administrateur Principal';
      db.prepare(`
        INSERT INTO devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
        ON CONFLICT(clinic_id, device_id) DO UPDATE SET
          user_id = excluded.user_id,
          last_activity_at = excluded.last_activity_at,
          status = 'active'
      `).run(`dev-${Date.now()}`, clinicId, initialDeviceId, admin.username.trim().toLowerCase(), initialDeviceName, now, now, now);

      // 2. Create Admin user
      const adminId = `usr-admin-${Date.now()}`;
      const usernameClean = admin.username.trim().toLowerCase();
      const displayNameClean = admin.fullName?.trim() || admin.username.trim();

      const userAccount = {
        id: adminId,
        username: usernameClean,
        displayName: displayNameClean,
        role: 'ADMIN',
        customPermissions: null,
        permissions: rbac.resolvePermissions('ADMIN', null),
        isActive: true,
        createdAt: now,
      };

      db.prepare(`
        INSERT INTO users (id, username, display_name, role, is_active, created_at, data)
        VALUES (?, ?, ?, 'ADMIN', 1, ?, ?)
        ON CONFLICT(username) DO UPDATE SET
          display_name = excluded.display_name,
          role = 'ADMIN',
          is_active = 1,
          data = excluded.data
      `).run(adminId, usernameClean, displayNameClean, now, JSON.stringify(userAccount));

      // 3. Store hashed credentials
      const salt = generateSalt();
      const hash = hashPassword(admin.password, salt);

      db.prepare(`
        INSERT INTO user_credentials (user_id, username, password_hash, salt, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          password_hash = excluded.password_hash,
          salt = excluded.salt,
          updated_at = excluded.updated_at
      `).run(adminId, usernameClean, hash, salt, now, now);

      // 4. Generate Single-Use Emergency Recovery Code
      const recoveryCode = generateEmergencyRecoveryCode();
      const recoverySalt = generateSalt();
      const recoveryHash = hashPassword(recoveryCode, recoverySalt);
      const recId = `arc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

      db.prepare(`
        INSERT INTO admin_recovery_codes (id, user_id, code_hash, salt, created_at, is_consumed)
        VALUES (?, ?, ?, ?, ?, 0)
      `).run(recId, adminId, recoveryHash, recoverySalt, now);

      logSecurityAuditEvent(
        'RECOVERY_CODE_GENERATED',
        adminId,
        adminId,
        'Code d\'urgence administrateur initial généré lors de la configuration du cabinet'
      );

      // 5. Create Session
      const sessionToken = `sess_${crypto.randomBytes(32).toString('hex')}`;
      db.prepare(`
        INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
        VALUES (?, ?, ?, 'ADMIN', ?, ?, ?, 0)
      `).run(sessionToken, adminId, usernameClean, displayNameClean, now, now);

      return {
        sessionToken,
        user: userAccount,
        emergencyRecoveryCode: recoveryCode,
      };
    });

    const res = setupTx();
    return {
      success: true,
      sessionToken: res.sessionToken,
      user: res.user,
      emergencyRecoveryCode: res.emergencyRecoveryCode,
    };
  } catch (err) {
    console.error('[Auth] Error setting up cabinet and admin:', err);
    return { success: false, error: err?.message || String(err) };
  }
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

    const userData = JSON.parse(userRow.data);
    const authoritativeRole = rbac.normalizeUserRole(userRow.role || userData.role, 'SECRETARY');
    const customPermissions = rbac.normalizeCustomPermissions(
      authoritativeRole,
      userData.customPermissions ?? null
    );
    const permissions = rbac.resolvePermissions(authoritativeRole, customPermissions);
    const now = new Date().toISOString();
    userData.role = authoritativeRole;
    userData.customPermissions = customPermissions;
    userData.permissions = permissions;
    userData.lastLoginAt = now;

    // Update lastLoginAt in users table
    db.prepare('UPDATE users SET data = ? WHERE id = ?').run(JSON.stringify(userData), userRow.id);

    // Check must_change_password flag
    const mustChange = Boolean(
      credRow.must_change_password === 1 ||
      userRow.must_change_password === 1 ||
      userData.mustChangePassword === true
    );

    // Create session token (prefixed with sess_temp_ if forced change is required)
    const token = mustChange
      ? `sess_temp_${crypto.randomBytes(32).toString('hex')}`
      : `sess_${crypto.randomBytes(32).toString('hex')}`;

    db.prepare(`
      INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(token, userRow.id, userData.username, authoritativeRole, userData.displayName, now, now);

    if (mustChange) {
      return {
        success: true,
        mustChangePassword: true,
        temporaryToken: token,
        token,
        session: {
          token,
          userId: userRow.id,
          username: userData.username,
          displayName: userData.displayName,
          role: authoritativeRole,
          customPermissions,
          permissions,
          isLocked: false,
          lastActivityAt: now,
        },
        user: userData,
        message: 'Mot de passe temporaire : changement obligatoire.',
      };
    }

    return {
      success: true,
      token,
      session: {
        token,
        userId: userRow.id,
        username: userData.username,
        displayName: userData.displayName,
        role: authoritativeRole,
        customPermissions,
        permissions,
        isLocked: false,
        lastActivityAt: now,
      },
      user: userData,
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

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(sess.user_id);
    if (!userRow || userRow.is_active === 0) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
      return { valid: false };
    }

    let userData = {};
    try {
      userData = userRow.data ? JSON.parse(userRow.data) : {};
    } catch {}
    const authoritativeRole = rbac.normalizeUserRole(userRow.role || sess.role, 'SECRETARY');
    const customPermissions = rbac.normalizeCustomPermissions(
      authoritativeRole,
      userData.customPermissions ?? null
    );
    const permissions = rbac.resolvePermissions(authoritativeRole, customPermissions);

    const now = new Date().toISOString();
    db.prepare('UPDATE auth_sessions SET last_activity_at = ?, role = ? WHERE token = ?').run(
      now,
      authoritativeRole,
      token
    );

    return {
      valid: true,
      session: {
        token: sess.token,
        userId: sess.user_id,
        username: sess.username,
        role: authoritativeRole,
        customPermissions,
        permissions,
        displayName: userRow.display_name || sess.display_name,
        isLocked: Boolean(sess.is_locked),
        lastActivityAt: now,
      },
    };
  } catch {
    return { valid: false };
  }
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

  const val = validateSession(requestingToken);
  if (!val.valid || !rbac.hasPermission(val.session, 'users.create')) {
    return { success: false, error: 'Accès non autorisé. Seul un administrateur peut créer des comptes.' };
  }

  const rawUser = userPayload || {};
  const username = rawUser.username;
  const displayName = rawUser.displayName || rawUser.fullName || rawUser.username;
  const role = String(rawUser.role || '').trim().toUpperCase();
  const effectivePassword = password || rawUser.password;

  if (!username?.trim() || !displayName?.trim() || !role) {
    return { success: false, error: 'Nom d\'utilisateur, nom complet et rôle sont requis.' };
  }
  if (!rbac.USER_ROLES.includes(role)) {
    return { success: false, error: 'Rôle utilisateur invalide.' };
  }
  if (!effectivePassword || effectivePassword.length < 10) {
    return { success: false, error: 'Le mot de passe doit contenir au moins 10 caractères.' };
  }

  const usernameClean = username.trim().toLowerCase();

  try {
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(usernameClean);
    if (existing) {
      return { success: false, error: `Le nom d'utilisateur "${usernameClean}" existe déjà.` };
    }

    const userId = `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const now = new Date().toISOString();
    const canSetCustomPerms = rbac.hasPermission(val.session, 'users.manage_permissions');
    const customPermissions = canSetCustomPerms
      ? rbac.normalizeCustomPermissions(role, rawUser.customPermissions ?? null)
      : null;
    const permissions = rbac.resolvePermissions(role, customPermissions);

    const newUser = {
      id: userId,
      username: usernameClean,
      displayName: displayName.trim(),
      role,
      customPermissions,
      permissions,
      isActive: true,
      createdAt: now,
    };

    const salt = generateSalt();
    const hash = hashPassword(effectivePassword, salt);

    const createTx = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, username, display_name, role, is_active, created_at, data)
        VALUES (?, ?, ?, ?, 1, ?, ?)
      `).run(userId, usernameClean, displayName.trim(), role, now, JSON.stringify(newUser));

      db.prepare(`
        INSERT INTO user_credentials (user_id, username, password_hash, salt, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(userId, usernameClean, hash, salt, now, now);
    });

    createTx();
    return { success: true, user: newUser };
  } catch (err) {
    console.error('[Auth] Error creating user:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Update an employee's role and granular RBAC custom permissions (Local SQLite mode)
 */
function updateUserAccess(requestingToken, payload) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = validateSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }

  // Re-load requesting actor from SQLite users table (authoritative source of truth)
  const actorRow = db.prepare('SELECT * FROM users WHERE id = ?').get(val.session.userId);
  if (!actorRow || actorRow.is_active === 0) {
    return { success: false, error: 'Session invalide ou compte désactivé.' };
  }
  let actorData = {};
  try {
    actorData = actorRow.data ? JSON.parse(actorRow.data) : {};
  } catch {}
  const actorRole = rbac.normalizeUserRole(actorRow.role, 'SECRETARY');
  const actorCustom = rbac.normalizeCustomPermissions(actorRole, actorData.customPermissions ?? null);
  const actorPermissions = rbac.resolvePermissions(actorRole, actorCustom);

  if (!rbac.hasPermission({ role: actorRole, permissions: actorPermissions }, 'users.manage_permissions')) {
    return {
      success: false,
      forbidden: true,
      error: 'Accès non autorisé. Permission requise : gestion des droits utilisateurs.',
    };
  }

  const targetUserId = String(payload?.userId || '').trim();
  if (!targetUserId) {
    return { success: false, error: 'Identifiant utilisateur manquant.' };
  }

  try {
    const targetRow = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
    if (!targetRow) {
      return { success: false, error: 'Utilisateur introuvable.' };
    }

    const rawRoleInput = payload?.role;
    let targetRole;
    if (rawRoleInput !== undefined && rawRoleInput !== null && String(rawRoleInput).trim() !== '') {
      const upperRole = String(rawRoleInput).trim().toUpperCase();
      if (!rbac.USER_ROLES.includes(upperRole)) {
        return { success: false, error: 'Rôle utilisateur invalide.' };
      }
      targetRole = upperRole;
    } else {
      targetRole = rbac.normalizeUserRole(targetRow.role, 'SECRETARY');
    }

    const rawCustomInput =
      payload?.customPermissions !== undefined
        ? payload.customPermissions
        : payload?.permissions !== undefined
          ? payload.permissions
          : null;
    const normalizedCustom = rbac.normalizeCustomPermissions(targetRole, rawCustomInput);
    const resolvedPermissions = rbac.resolvePermissions(targetRole, normalizedCustom);

    // Protect clinic owner account (owner_admin_id stores username or user id)
    let clinicRow = null;
    try {
      clinicRow = db.prepare('SELECT owner_admin_id FROM clinics LIMIT 1').get();
    } catch {}
    const ownerRef = String(clinicRow?.owner_admin_id || '').trim();
    const isClinicOwner =
      Boolean(ownerRef) &&
      (targetRow.id === ownerRef ||
        String(targetRow.username || '').trim().toLowerCase() === ownerRef.toLowerCase());

    if (isClinicOwner) {
      if (targetRole !== 'ADMIN') {
        return {
          success: false,
          error: "Impossible de rétrograder l'administrateur propriétaire du cabinet.",
        };
      }
      if (!resolvedPermissions['users.manage_permissions']) {
        return {
          success: false,
          error: "Impossible de retirer la gestion des droits à l'administrateur propriétaire du cabinet.",
        };
      }
    }

    // Protect last active ADMIN from demotion or losing permission management
    if (targetRow.role === 'ADMIN' && targetRow.is_active === 1) {
      const activeAdminsRow = db
        .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'ADMIN' AND is_active = 1")
        .get();
      const activeAdminCount = activeAdminsRow ? activeAdminsRow.count : 0;

      if (targetRole !== 'ADMIN' && activeAdminCount <= 1) {
        return {
          success: false,
          error: 'Impossible de rétrograder le dernier administrateur actif du cabinet.',
        };
      }
      if (!resolvedPermissions['users.manage_permissions'] && activeAdminCount <= 1) {
        return {
          success: false,
          error: 'Impossible de retirer la gestion des droits au dernier administrateur actif du cabinet.',
        };
      }
    }

    let existingData = {};
    try {
      existingData = targetRow.data ? JSON.parse(targetRow.data) : {};
    } catch {}

    const now = new Date().toISOString();
    const updatedUser = {
      ...existingData,
      id: targetRow.id,
      username: targetRow.username,
      displayName: existingData.displayName || targetRow.display_name || targetRow.username,
      role: targetRole,
      customPermissions: normalizedCustom,
      permissions: resolvedPermissions,
      isActive: targetRow.is_active === 1,
      createdAt: existingData.createdAt || targetRow.created_at,
      updatedAt: now,
    };

    const updateTx = db.transaction(() => {
      db.prepare('UPDATE users SET role = ?, data = ? WHERE id = ?').run(
        targetRole,
        JSON.stringify(updatedUser),
        targetRow.id
      );

      db.prepare('UPDATE auth_sessions SET role = ? WHERE user_id = ?').run(
        targetRole,
        targetRow.id
      );

      const overrideCount = normalizedCustom ? Object.keys(normalizedCustom).length : 0;
      logSecurityAuditEvent(
        'USER_ACCESS_UPDATED',
        actorRow.id,
        targetRow.id,
        `Accès mis à jour pour @${targetRow.username} : rôle=${targetRole}, surcharges=${overrideCount}`
      );
    });

    updateTx();

    return { success: true, user: updatedUser };
  } catch (err) {
    console.error('[Auth] Error updating user access:', err);
    return { success: false, error: err?.message || String(err) };
  }
}

function changeUserPassword(requestingToken, { userId, oldPassword, newPassword }) {
  const db = database.getDbInstance();
  if (!db) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  const val = validateSession(requestingToken);
  if (!val.valid) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }

  const isAdmin = val.session.role === 'ADMIN';
  const isSelf = val.session.userId === userId;

  if (!isAdmin && !isSelf) {
    return { success: false, error: 'Accès non autorisé.' };
  }

  if (!newPassword || newPassword.length < 10) {
    return { success: false, error: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
  }

  try {
    const credRow = db.prepare('SELECT * FROM user_credentials WHERE user_id = ?').get(userId);
    if (!credRow) {
      return { success: false, error: 'Compte utilisateur introuvable.' };
    }

    if (isSelf && !isAdmin) {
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
    `).run(newHash, newSalt, now, userId);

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

  const val = validateSession(requestingToken);
  if (!val.valid || val.session.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé.' };
  }

  try {
    const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
    if (!targetUser) return { success: false, error: 'Utilisateur introuvable.' };

    if (targetUser.role === 'ADMIN') {
      const activeAdmins = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'ADMIN' AND is_active = 1").get();
      if (activeAdmins && activeAdmins.count <= 1) {
        return { success: false, error: 'Impossible de supprimer le dernier administrateur actif du cabinet.' };
      }
    }

    const delTx = db.transaction(() => {
      db.prepare('DELETE FROM users WHERE id = ?').run(targetUserId);
      db.prepare('DELETE FROM user_credentials WHERE user_id = ?').run(targetUserId);
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(targetUserId);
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

  const val = validateSession(requestingToken);
  if (!val.valid || val.session.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé.' };
  }

  try {
    const targetUserRow = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
    if (!targetUserRow) return { success: false, error: 'Utilisateur introuvable.' };

    if (!isActive && targetUserRow.role === 'ADMIN') {
      const activeAdmins = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'ADMIN' AND is_active = 1").get();
      if (activeAdmins && activeAdmins.count <= 1) {
        return { success: false, error: 'Impossible de désactiver le dernier administrateur actif du cabinet.' };
      }
    }

    const userData = JSON.parse(targetUserRow.data);
    userData.isActive = Boolean(isActive);

    db.prepare('UPDATE users SET is_active = ?, data = ? WHERE id = ?')
      .run(isActive ? 1 : 0, JSON.stringify(userData), targetUserId);

    if (!isActive) {
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(targetUserId);
    }

    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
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

  const val = validateSession(requestingToken);
  if (!val.valid || val.session.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé.' };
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
      `).run(JSON.stringify(userData), userId);

      // Invalidate all sessions including temporaryToken
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);

      // Insert fresh permanent session
      db.prepare(`
        INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0)
      `).run(permanentToken, userId, sess.username, sess.role, sess.display_name, now, now);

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
        role: sess.role,
        displayName: sess.display_name,
        isLocked: false,
        lastActivityAt: now,
      },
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

  const val = validateSession(requestingToken);
  if (!val.valid || val.session.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé. Seul un administrateur peut générer un code de secours.' };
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

  const val = validateSession(requestingToken);
  if (!val.valid || val.session.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé.' };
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

  const val = validateSession(requestingToken);
  if (!val.valid || val.session.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé.' };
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
  `).run(sessionToken, userRow.id, userRow.username, userRow.role, userRow.display_name, now, now);

  logSecurityAuditEvent(
    'DEVICE_AUTHORIZED',
    userRow.id,
    userRow.id,
    `Appareil autorisé "${devName}" (${cleanDevId}) pour la clinique ${clinic.clinicName}`
  );

  let userObj = {
    id: userRow.id,
    username: userRow.username,
    displayName: userRow.display_name,
    role: userRow.role,
    isActive: userRow.is_active === 1,
    createdAt: userRow.created_at,
  };
  try {
    if (userRow.data) userObj = { ...userObj, ...JSON.parse(userRow.data) };
  } catch {}

  const sessionObj = {
    token: sessionToken,
    userId: userRow.id,
    username: userRow.username,
    displayName: userRow.display_name,
    role: userRow.role,
    isLocked: false,
    lastActivityAt: now,
  };

  return {
    success: true,
    token: sessionToken,
    session: sessionObj,
    user: userObj,
    clinic: {
      id: clinic.id,
      clinicName: clinic.clinicName,
      doctorName: clinic.doctorName,
    },
    databaseData: database.getDatabase().data,
  };
}

/**
 * Get registered devices for clinic (Admin only)
 */
function getClinicDevices(token) {
  const val = validateSession(token);
  if (!val.valid || val.session?.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé. Seul un administrateur peut gérer les appareils.' };
  }
  const devices = database.getClinicDevices();
  return { success: true, devices };
}

/**
 * Revoke an authorized clinic device (Admin only)
 */
function revokeClinicDevice(token, deviceId) {
  const val = validateSession(token);
  if (!val.valid || val.session?.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé. Seul un administrateur peut révoquer des appareils.' };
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
  logoutSession,
  lockSession,
  unlockSession,
  createUserAccount,
  updateUserAccess,
  changeUserPassword,
  deleteUserAccount,
  toggleUserActiveStatus,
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
  getClinicByLicenseKey,
  authorizeClinicDevice,
  getClinicDevices,
  revokeClinicDevice,
};

