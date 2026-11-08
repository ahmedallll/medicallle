/**
 * MediFlow DZ — Electron Authentication & Credentials Engine
 * Main-process secure authentication using crypto.scrypt with random salts,
 * session management with opaque tokens, role-based security, and credentials isolation.
 */

const crypto = require('crypto');
const database = require('./database.cjs');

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
    const isSetupComplete = userCount > 0 && credCount > 0 && hasClinicName;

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

  const { clinic, admin } = payload || {};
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

      // 2. Create Admin user
      const adminId = `usr-admin-${Date.now()}`;
      const now = new Date().toISOString();
      const usernameClean = admin.username.trim().toLowerCase();
      const displayNameClean = admin.fullName?.trim() || admin.username.trim();

      const userAccount = {
        id: adminId,
        username: usernameClean,
        displayName: displayNameClean,
        role: 'ADMIN',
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

      // 4. Create Session
      const sessionToken = `sess_${crypto.randomBytes(32).toString('hex')}`;
      db.prepare(`
        INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
        VALUES (?, ?, ?, 'ADMIN', ?, ?, ?, 0)
      `).run(sessionToken, adminId, usernameClean, displayNameClean, now, now);

      return {
        sessionToken,
        user: userAccount,
      };
    });

    const res = setupTx();
    return {
      success: true,
      sessionToken: res.sessionToken,
      user: res.user,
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
    const now = new Date().toISOString();
    userData.lastLoginAt = now;

    // Update lastLoginAt in users table
    db.prepare('UPDATE users SET data = ? WHERE id = ?').run(JSON.stringify(userData), userRow.id);

    // Create session token
    const token = `sess_${crypto.randomBytes(32).toString('hex')}`;
    db.prepare(`
      INSERT INTO auth_sessions (token, user_id, username, role, display_name, created_at, last_activity_at, is_locked)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(token, userRow.id, userData.username, userData.role, userData.displayName, now, now);

    return {
      success: true,
      token,
      session: {
        token,
        userId: userRow.id,
        username: userData.username,
        displayName: userData.displayName,
        role: userData.role,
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

    const lastAct = new Date(sess.last_activity_at).getTime();
    if (Date.now() - lastAct > SESSION_INACTIVITY_TIMEOUT_MS) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
      return { valid: false, expired: true };
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE auth_sessions SET last_activity_at = ? WHERE token = ?').run(now, token);

    return {
      valid: true,
      session: {
        token: sess.token,
        userId: sess.user_id,
        username: sess.username,
        role: sess.role,
        displayName: sess.display_name,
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
  if (!val.valid || val.session.role !== 'ADMIN') {
    return { success: false, error: 'Accès non autorisé. Seul un administrateur peut créer des comptes.' };
  }

  const { username, displayName, role } = userPayload || {};
  if (!username?.trim() || !displayName?.trim() || !role) {
    return { success: false, error: 'Nom d\'utilisateur, nom complet et rôle sont requis.' };
  }
  if (!password || password.length < 10) {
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

    const newUser = {
      id: userId,
      username: usernameClean,
      displayName: displayName.trim(),
      role,
      isActive: true,
      createdAt: now,
    };

    const salt = generateSalt();
    const hash = hashPassword(password, salt);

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

module.exports = {
  checkSetupStatus,
  setupInitialCabinetAndAdmin,
  loginUser,
  validateSession,
  logoutSession,
  lockSession,
  unlockSession,
  createUserAccount,
  changeUserPassword,
  deleteUserAccount,
  toggleUserActiveStatus,
};
