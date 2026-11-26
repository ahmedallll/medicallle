/**
 * MediFlow DZ — Electron SQLite Database Engine
 * Powered by better-sqlite3 with ACID transactions, foreign keys,
 * WAL journal mode, automated migrations, and schema validation.
 */

const fs = require('fs');
const path = require('path');

let DatabaseConstructor = null;
try {
  DatabaseConstructor = require('better-sqlite3');
} catch (err) {
  DatabaseConstructor = null;
}

let dbInstance = null;
let currentDbPath = null;
let rawRecoveryPayload = null;

function getDbInstance() {
  return dbInstance;
}

/** Minimal shape guard for MediFlow DatabaseSchema */
function hasMinimumDatabaseShape(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const requiredArrays = [
    'patients',
    'consultations',
    'prescriptions',
    'medications',
    'appointments',
    'waitingQueue',
    'medicalDocuments',
    'medicalActs',
    'billingRecords',
    'internalMessages',
    'users',
  ];
  const hasArrays = requiredArrays.every((k) => Array.isArray(value[k]));
  const hasSettings =
    value.settings &&
    typeof value.settings === 'object' &&
    typeof value.settings.clinicName === 'string';
  return hasArrays && hasSettings;
}

/** Run migrations up to latest version */
function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedVersions = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)
  );

  // Migration V1: MediFlow Medical Practice Schema
  if (!appliedVersions.has(1)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS patients (
        id TEXT PRIMARY KEY,
        reference TEXT UNIQUE NOT NULL,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        birth_date TEXT NOT NULL,
        gender TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT,
        address TEXT,
        emergency_contact TEXT,
        blood_group TEXT,
        allergies TEXT,
        chronic_diseases TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS consultations (
        id TEXT PRIMARY KEY,
        reference TEXT UNIQUE NOT NULL,
        patient_id TEXT NOT NULL,
        patient_name TEXT NOT NULL,
        date TEXT NOT NULL,
        reason TEXT NOT NULL,
        diagnosis TEXT NOT NULL,
        status TEXT NOT NULL,
        fee REAL NOT NULL DEFAULT 0,
        billing_status TEXT NOT NULL DEFAULT 'UNPAID',
        created_at TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS prescriptions (
        id TEXT PRIMARY KEY,
        reference TEXT UNIQUE NOT NULL,
        patient_id TEXT NOT NULL,
        patient_name TEXT NOT NULL,
        consultation_id TEXT,
        date TEXT NOT NULL,
        type TEXT NOT NULL,
        created_at TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS medications (
        id TEXT PRIMARY KEY,
        brand_name TEXT NOT NULL,
        generic_name TEXT NOT NULL,
        form TEXT NOT NULL,
        strength TEXT NOT NULL,
        category TEXT NOT NULL,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS appointments (
        id TEXT PRIMARY KEY,
        reference TEXT UNIQUE NOT NULL,
        patient_id TEXT NOT NULL,
        patient_name TEXT NOT NULL,
        patient_phone TEXT NOT NULL,
        date TEXT NOT NULL,
        start_time TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS waiting_queue (
        id TEXT PRIMARY KEY,
        ticket_number INTEGER NOT NULL,
        patient_id TEXT NOT NULL,
        patient_name TEXT NOT NULL,
        appointment_id TEXT,
        arrival_time TEXT NOT NULL,
        status TEXT NOT NULL,
        priority TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS medical_documents (
        id TEXT PRIMARY KEY,
        reference TEXT UNIQUE NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        patient_id TEXT NOT NULL,
        patient_name TEXT NOT NULL,
        date TEXT NOT NULL,
        created_at TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS medical_acts (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        default_price REAL NOT NULL,
        category TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS billing_records (
        id TEXT PRIMARY KEY,
        reference TEXT UNIQUE NOT NULL,
        date TEXT NOT NULL,
        patient_id TEXT NOT NULL,
        patient_name TEXT NOT NULL,
        total_amount REAL NOT NULL,
        amount_paid REAL NOT NULL,
        balance_due REAL NOT NULL,
        payment_method TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS internal_messages (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL,
        from_user TEXT NOT NULL,
        to_user TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        content TEXT NOT NULL,
        priority TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        data TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS raw_recovery (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        saved_at TEXT NOT NULL,
        raw_json TEXT NOT NULL
      );

      INSERT INTO schema_migrations (version, applied_at)
      VALUES (1, datetime('now'));
    `);
  }

  // Migration V2: User Credentials & Auth Sessions
  if (!appliedVersions.has(2)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_credentials (
        user_id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        role TEXT NOT NULL,
        display_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL,
        is_locked INTEGER NOT NULL DEFAULT 0
      );

      INSERT INTO schema_migrations (version, applied_at)
      VALUES (2, datetime('now'));
    `);
  }

  // Migration V3: Clean up fictitious demo data from existing SQLite databases
  if (!appliedVersions.has(3)) {
    try {
      db.exec(`
        DELETE FROM waiting_queue WHERE id IN ('wait-1', 'wait-2') OR patient_id IN ('pat-1', 'pat-2', 'pat-3', 'pat-4');
        DELETE FROM internal_messages WHERE id = 'msg-1';
        DELETE FROM patients WHERE id IN ('pat-1', 'pat-2', 'pat-3', 'pat-4') OR reference IN ('PAT-2026-0001', 'PAT-2026-0002', 'PAT-2026-0003', 'PAT-2026-0004');
        DELETE FROM consultations WHERE id = 'cs-1' OR reference = 'CS-2026-0089';
        DELETE FROM prescriptions WHERE id = 'ord-1' OR reference = 'ORD-2026-0089';
        DELETE FROM billing_records WHERE id = 'fac-1' OR reference = 'FAC-2026-0089';
        DELETE FROM medical_documents WHERE id = 'doc-1' OR reference = 'DOC-2026-0034';
        DELETE FROM appointments WHERE id IN ('rdv-1', 'rdv-2', 'rdv-3', 'rdv-4') OR reference IN ('RDV-2026-001', 'RDV-2026-002', 'RDV-2026-003', 'RDV-2026-004');
      `);

      const settingsRow = db.prepare("SELECT value FROM settings WHERE key = 'clinic_settings'").get();
      if (settingsRow && settingsRow.value) {
        try {
          const s = JSON.parse(settingsRow.value);
          if (s.clinicName === 'Cabinet Médical MediFlow' || s.doctorName === 'Dr. A. Benali') {
            s.clinicName = '';
            s.doctorName = '';
            if (s.orderNumber === 'MD-16-8924') s.orderNumber = '';
            if (s.phone === '0550 12 34 56') s.phone = '';
            if (s.email === 'contact@mediflow-dz.com') s.email = '';
            if (s.address === '12 Rue Didouche Mourad, Alger') s.address = '';
            db.prepare("UPDATE settings SET value = ? WHERE key = 'clinic_settings'").run(JSON.stringify(s));
          }
        } catch {}
      }

      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (3, datetime('now'));
      `);
    } catch (err) {
      console.error('Migration V3 failed:', err);
    }
  }

  // Migration V4: Full sweep demo cleanup
  if (!appliedVersions.has(4)) {
    try {
      db.exec(`
        DELETE FROM waiting_queue WHERE id IN ('wait-1', 'wait-2') OR patient_id IN ('pat-1', 'pat-2', 'pat-3', 'pat-4');
        DELETE FROM internal_messages WHERE id = 'msg-1';
        DELETE FROM patients WHERE id IN ('pat-1', 'pat-2', 'pat-3', 'pat-4') OR reference IN ('PAT-2026-0001', 'PAT-2026-0002', 'PAT-2026-0003', 'PAT-2026-0004');
        DELETE FROM consultations WHERE id = 'cs-1' OR reference = 'CS-2026-0089';
        DELETE FROM prescriptions WHERE id = 'ord-1' OR reference = 'ORD-2026-0089';
        DELETE FROM billing_records WHERE id = 'fac-1' OR reference = 'FAC-2026-0089';
        DELETE FROM medical_documents WHERE id = 'doc-1' OR reference = 'DOC-2026-0034';
        DELETE FROM appointments WHERE id IN ('rdv-1', 'rdv-2', 'rdv-3', 'rdv-4') OR reference IN ('RDV-2026-001', 'RDV-2026-002', 'RDV-2026-003', 'RDV-2026-004');
      `);

      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (4, datetime('now'));
      `);
    } catch (err) {
      console.error('Migration V4 failed:', err);
    }
  }

  // Migration V5: Deep purge demo medications, acts, and demo accounts from production DB
  if (!appliedVersions.has(5)) {
    try {
      db.exec(`
        DELETE FROM medications WHERE id IN ('med-1','med-2','med-3','med-4','med-5','med-6','med-7','med-8','med-9','med-10','med-11','med-12','med-13','med-14','med-15');
        DELETE FROM medical_acts WHERE id IN ('act-1','act-2','act-3','act-4','act-5','act-6','act-7');
        DELETE FROM users WHERE id IN ('usr-1','usr-2','usr-3') AND username IN ('admin','medecin','secretaire');
        DELETE FROM user_credentials WHERE user_id IN ('usr-1','usr-2','usr-3');
        DELETE FROM auth_sessions WHERE user_id IN ('usr-1','usr-2','usr-3');
      `);

      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (5, datetime('now'));
      `);
    } catch (err) {
      console.error('Migration V5 failed:', err);
    }
  }

  // Migration V6: National Medicine Reference Catalogue (Algeria - June 2026)
  if (!appliedVersions.has(6)) {
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS medicine_catalogue (
          id TEXT PRIMARY KEY,
          registration_number TEXT,
          brand_name TEXT NOT NULL,
          dci TEXT NOT NULL,
          dosage TEXT,
          form TEXT,
          packaging TEXT,
          laboratory TEXT,
          country TEXT,
          reg_date_initial TEXT,
          reg_date_final TEXT,
          classification TEXT,
          medicine_type TEXT,
          origin TEXT,
          edition TEXT NOT NULL DEFAULT 'juin 2026',
          search_index TEXT NOT NULL,
          data TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_med_cat_brand ON medicine_catalogue(brand_name);
        CREATE INDEX IF NOT EXISTS idx_med_cat_dci ON medicine_catalogue(dci);
        CREATE INDEX IF NOT EXISTS idx_med_cat_search ON medicine_catalogue(search_index);
      `);

      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (6, datetime('now'));
      `);

      importNationalCatalogueFromDisk(db);
    } catch (err) {
      console.error('Migration V6 failed:', err);
    }
  }

  // Migration V7: Universal Archive System Columns & Indices
  if (!appliedVersions.has(7)) {
    try {
      const archivableTables = [
        'patients',
        'consultations',
        'prescriptions',
        'medications',
        'appointments',
        'waiting_queue',
        'medical_documents',
        'medical_acts',
        'billing_records',
        'internal_messages',
        'users',
      ];

      for (const table of archivableTables) {
        try {
          const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
          if (!cols.includes('archived')) {
            db.exec(`ALTER TABLE ${table} ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;`);
          }
          if (!cols.includes('archived_at')) {
            db.exec(`ALTER TABLE ${table} ADD COLUMN archived_at TEXT;`);
          }
          if (!cols.includes('archived_by')) {
            db.exec(`ALTER TABLE ${table} ADD COLUMN archived_by TEXT;`);
          }
          if (!cols.includes('archive_reason')) {
            db.exec(`ALTER TABLE ${table} ADD COLUMN archive_reason TEXT;`);
          }

          db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_archived ON ${table}(archived);`);
        } catch (tableErr) {
          console.warn(`[Migration V7] Table ${table} update warning:`, tableErr.message);
        }
      }

      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (7, datetime('now'));
      `);
      console.log('[Migration V7] Universal archive columns and indices applied successfully.');
    } catch (err) {
      console.error('Migration V7 failed:', err);
    }
  }

  // Migration V8: Structured Patient History, Vitals, Clinical Templates, Imaging Attachments, Lab Catalogue
  if (!appliedVersions.has(8)) {
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS patient_medical_history (
          id TEXT PRIMARY KEY,
          patient_id TEXT NOT NULL,
          category TEXT NOT NULL,
          type TEXT NOT NULL,
          content TEXT NOT NULL,
          reaction TEXT,
          event_date TEXT,
          created_at TEXT NOT NULL,
          created_by TEXT NOT NULL,
          updated_at TEXT,
          data TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_pmh_patient ON patient_medical_history(patient_id);
        CREATE INDEX IF NOT EXISTS idx_pmh_category ON patient_medical_history(category);

        CREATE TABLE IF NOT EXISTS patient_vitals (
          id TEXT PRIMARY KEY,
          patient_id TEXT NOT NULL,
          consultation_id TEXT,
          date TEXT NOT NULL,
          systolic_bp REAL,
          diastolic_bp REAL,
          weight REAL,
          height REAL,
          bmi REAL,
          temperature REAL,
          heart_rate REAL,
          blood_sugar REAL,
          spo2 REAL,
          source TEXT NOT NULL,
          created_at TEXT NOT NULL,
          data TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_pv_patient ON patient_vitals(patient_id);
        CREATE INDEX IF NOT EXISTS idx_pv_date ON patient_vitals(date);

        CREATE TABLE IF NOT EXISTS clinical_templates (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          category TEXT NOT NULL,
          content TEXT NOT NULL,
          is_default INTEGER NOT NULL DEFAULT 0,
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          data TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ct_category ON clinical_templates(category);

        CREATE TABLE IF NOT EXISTS medical_attachments (
          id TEXT PRIMARY KEY,
          patient_id TEXT NOT NULL,
          consultation_id TEXT,
          file_name TEXT NOT NULL,
          original_name TEXT NOT NULL,
          file_type TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          examination_date TEXT NOT NULL,
          modality TEXT NOT NULL,
          anatomical_region TEXT NOT NULL,
          description TEXT,
          created_at TEXT NOT NULL,
          data TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ma_patient ON medical_attachments(patient_id);

        CREATE TABLE IF NOT EXISTS lab_catalogues (
          id TEXT PRIMARY KEY,
          code TEXT,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          default_unit TEXT,
          normal_range TEXT,
          fasting_required INTEGER NOT NULL DEFAULT 0,
          data TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS lab_panels (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT,
          is_default INTEGER NOT NULL DEFAULT 0,
          data TEXT NOT NULL
        );
      `);

      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (8, datetime('now'));
      `);
      console.log('[Migration V8] Advanced medical feature tables created successfully.');
    } catch (err) {
      console.error('Migration V8 failed:', err);
    }
  }

  // Migration V9: Secure Password Recovery, Emergency Codes & Security Audit Log
  if (!appliedVersions.has(9)) {
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS admin_recovery_codes (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          code_hash TEXT NOT NULL,
          salt TEXT NOT NULL,
          created_at TEXT NOT NULL,
          is_consumed INTEGER NOT NULL DEFAULT 0,
          consumed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_arc_user ON admin_recovery_codes(user_id);
        CREATE INDEX IF NOT EXISTS idx_arc_status ON admin_recovery_codes(is_consumed);

        CREATE TABLE IF NOT EXISTS email_recovery_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          email TEXT NOT NULL,
          token_hash TEXT NOT NULL,
          salt TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          is_consumed INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ert_email ON email_recovery_tokens(email);
        CREATE INDEX IF NOT EXISTS idx_ert_user ON email_recovery_tokens(user_id);

        CREATE TABLE IF NOT EXISTS auth_audit_log (
          id TEXT PRIMARY KEY,
          event_type TEXT NOT NULL,
          user_id TEXT,
          target_user_id TEXT,
          details TEXT,
          ip_or_source TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_aal_created ON auth_audit_log(created_at);
        CREATE INDEX IF NOT EXISTS idx_aal_user ON auth_audit_log(user_id);
      `);

      // Add must_change_password and email columns to users/user_credentials if missing
      try {
        const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
        if (!userCols.includes('must_change_password')) {
          db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;');
        }
        if (!userCols.includes('email')) {
          db.exec('ALTER TABLE users ADD COLUMN email TEXT;');
        }
      } catch (colErr) {
        console.warn('[Migration V9] Users column update warning:', colErr.message);
      }

      try {
        const credCols = db.prepare('PRAGMA table_info(user_credentials)').all().map((c) => c.name);
        if (!credCols.includes('must_change_password')) {
          db.exec('ALTER TABLE user_credentials ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;');
        }
      } catch (colErr) {
        console.warn('[Migration V9] User credentials column update warning:', colErr.message);
      }

      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (9, datetime('now'));
      `);
      console.log('[Migration V9] Password recovery, emergency codes & audit log migration applied successfully.');
    } catch (err) {
      console.error('Migration V9 failed:', err);
    }
  }

  // Migration V10: Clinic-Based Licensing & Multi-Device Authorization
  if (!appliedVersions.has(10)) {
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS clinics (
          id TEXT PRIMARY KEY,
          license_key TEXT UNIQUE NOT NULL,
          clinic_name TEXT NOT NULL,
          doctor_name TEXT NOT NULL,
          owner_admin_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          data TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_clinics_key ON clinics(license_key);

        CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          clinic_id TEXT NOT NULL,
          device_id TEXT NOT NULL,
          user_id TEXT,
          device_name TEXT NOT NULL,
          registered_at TEXT NOT NULL,
          last_activity_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          UNIQUE(clinic_id, device_id)
        );
        CREATE INDEX IF NOT EXISTS idx_devices_clinic ON devices(clinic_id);
        CREATE INDEX IF NOT EXISTS idx_devices_device ON devices(device_id);
        CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);
      `);

      // Seed current clinic into clinics table if existing settings and admin exist
      const settingsRow = db.prepare("SELECT value FROM settings WHERE key = 'clinic_settings'").get();
      const adminUserRow = db.prepare("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1").get();
      if (settingsRow && settingsRow.value && adminUserRow) {
        try {
          const s = JSON.parse(settingsRow.value);
          if (s.clinicName && s.clinicName.trim()) {
            const clinicId = 'cln-initial-' + (adminUserRow.id.replace('usr-admin-', '') || '1');
            const now = new Date().toISOString();
            const existingLicRow = db.prepare("SELECT value FROM settings WHERE key = 'license_config'").get();
            let licKey = 'MEDI-CLINIC-KEY';
            if (existingLicRow) {
              try { licKey = JSON.parse(existingLicRow.value).licenseKey || licKey; } catch {}
            }
            db.prepare(`
              INSERT OR IGNORE INTO clinics (id, license_key, clinic_name, doctor_name, owner_admin_id, created_at, updated_at, data)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(clinicId, licKey, s.clinicName, s.doctorName || 'Praticien', adminUserRow.id, now, now, JSON.stringify(s));
          }
        } catch {}
      }

      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (10, datetime('now'));
      `);
      console.log('[Migration V10] Clinic-based licensing & multi-device authorization schema applied successfully.');
    } catch (err) {
      console.error('Migration V10 failed:', err);
    }
  }

  // Migration V11: Durable Pending Sync Queue for Remote Clinic Mode offline resilience
  if (!appliedVersions.has(11)) {
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS pending_sync_queue (
          id TEXT PRIMARY KEY,
          action TEXT NOT NULL,
          table_name TEXT,
          record_id TEXT,
          payload TEXT,
          base_version INTEGER,
          created_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_psq_created ON pending_sync_queue(created_at);
      `);
      db.exec(`
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (11, datetime('now'));
      `);
      console.log('[Migration V11] Pending sync queue schema applied successfully.');
    } catch (err) {
      console.error('Migration V11 failed:', err);
    }
  }

  // Migration V12: Actor/Clinic Attribution, Idempotency & Rejection Status for Pending Sync Queue
  if (!appliedVersions.has(12)) {
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS pending_sync_queue (
          id TEXT PRIMARY KEY,
          action TEXT NOT NULL,
          table_name TEXT,
          record_id TEXT,
          payload TEXT,
          base_version INTEGER,
          created_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT
        );
      `);
      const psqCols = db.prepare('PRAGMA table_info(pending_sync_queue)').all().map((c) => c.name);
      if (!psqCols.includes('clinic_id')) {
        db.exec('ALTER TABLE pending_sync_queue ADD COLUMN clinic_id TEXT;');
      }
      if (!psqCols.includes('actor_member_id')) {
        db.exec('ALTER TABLE pending_sync_queue ADD COLUMN actor_member_id TEXT;');
      }
      if (!psqCols.includes('actor_role')) {
        db.exec('ALTER TABLE pending_sync_queue ADD COLUMN actor_role TEXT;');
      }
      if (!psqCols.includes('status')) {
        db.exec("ALTER TABLE pending_sync_queue ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';");
      }
      if (!psqCols.includes('op_fingerprint')) {
        db.exec('ALTER TABLE pending_sync_queue ADD COLUMN op_fingerprint TEXT;');
      }
      if (!psqCols.includes('rejected_reason')) {
        db.exec('ALTER TABLE pending_sync_queue ADD COLUMN rejected_reason TEXT;');
      }
      if (!psqCols.includes('updated_at')) {
        db.exec('ALTER TABLE pending_sync_queue ADD COLUMN updated_at TEXT;');
      }
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_psq_created ON pending_sync_queue(created_at);
        CREATE INDEX IF NOT EXISTS idx_psq_status_actor ON pending_sync_queue(status, clinic_id, actor_member_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_psq_fingerprint ON pending_sync_queue(op_fingerprint);
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (12, datetime('now'));
      `);
      console.log('[Migration V12] Pending sync queue attribution & status columns applied successfully.');
    } catch (err) {
      console.error('Migration V12 failed:', err);
    }
  }

  // Migration V13: Secure Encrypted Offline Employee Credentials & Rate-Limit State
  if (!appliedVersions.has(13)) {
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS offline_member_credentials (
          clinic_id TEXT NOT NULL,
          member_id TEXT NOT NULL,
          username TEXT NOT NULL,
          display_name TEXT,
          role TEXT NOT NULL,
          permissions_json TEXT,
          custom_permissions_json TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          must_change_password INTEGER NOT NULL DEFAULT 0,
          password_verifier_hash TEXT NOT NULL,
          salt TEXT NOT NULL,
          device_id TEXT NOT NULL,
          last_online_auth_at TEXT NOT NULL,
          offline_expires_at TEXT NOT NULL,
          encrypted_envelope TEXT NOT NULL,
          failed_attempts INTEGER NOT NULL DEFAULT 0,
          last_failed_at TEXT,
          locked_until TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (clinic_id, member_id)
        );
        CREATE INDEX IF NOT EXISTS idx_omc_clinic_username ON offline_member_credentials(clinic_id, username);
        CREATE INDEX IF NOT EXISTS idx_omc_device ON offline_member_credentials(device_id);
        CREATE INDEX IF NOT EXISTS idx_omc_expires ON offline_member_credentials(offline_expires_at);
        INSERT INTO schema_migrations (version, applied_at)
        VALUES (13, datetime('now'));
      `);
      console.log('[Migration V13] Secure offline_member_credentials schema applied successfully.');
    } catch (err) {
      console.error('Migration V13 failed:', err);
    }
  }
}

function removeAccents(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function importNationalCatalogueFromDisk(db, force = false) {
  if (!db) return false;
  try {
    const countRow = db.prepare('SELECT COUNT(*) as count FROM medicine_catalogue').get();
    if (!force && countRow && countRow.count > 5000) {
      return true;
    }

    const possiblePaths = [
      path.join(__dirname, '../public/data/medicines/medications.json'),
      path.join(process.cwd(), 'public/data/medicines/medications.json'),
      path.join(process.cwd(), 'dist/data/medicines/medications.json'),
    ];

    let jsonPath = possiblePaths.find((p) => fs.existsSync(p));
    if (!jsonPath) {
      console.warn('[Medicine Catalogue] medications.json not found on disk.');
      return false;
    }

    const raw = fs.readFileSync(jsonPath, 'utf8');
    const items = JSON.parse(raw);
    if (!Array.isArray(items) || items.length === 0) return false;

    const importTx = db.transaction((meds) => {
      db.prepare('DELETE FROM medicine_catalogue').run();

      const insertStmt = db.prepare(`
        INSERT INTO medicine_catalogue (
          id, registration_number, brand_name, dci, dosage, form, packaging,
          laboratory, country, reg_date_initial, reg_date_final, classification,
          medicine_type, origin, edition, search_index, data
        ) VALUES (
          @id, @registration_number, @brand_name, @dci, @dosage, @form, @packaging,
          @laboratory, @country, @reg_date_initial, @reg_date_final, @classification,
          @medicine_type, @origin, @edition, @search_index, @data
        )
      `);

      for (const item of meds) {
        const brandName = item.brandName || item.brand || item.nomCommercial || '';
        const dci = item.dci || item.substanceActive || '';
        const dosage = item.dosage || item.strength || item.dosageStrength || '';
        const form = item.form || item.forme || '';
        const packaging = item.packaging || item.conditionnement || '';
        const laboratory = item.laboratory || item.laboratoire || '';
        const country = item.country || item.pays || '';

        const searchParts = [brandName, dci, dosage, form, packaging, laboratory, country].filter(Boolean).join(' ');
        const searchIndex = removeAccents(searchParts);

        insertStmt.run({
          id: item.id || `medcat-${Math.random().toString(36).slice(2)}`,
          registration_number: item.registrationNumber || item.code || null,
          brand_name: brandName,
          dci: dci,
          dosage: dosage,
          form: form,
          packaging: packaging,
          laboratory: laboratory,
          country: country,
          reg_date_initial: item.registrationDateInitial || null,
          reg_date_final: item.registrationDateFinal || null,
          classification: item.list || item.listLabel || null,
          medicine_type: typeof item.type === 'object' ? item.type?.label : (item.type || null),
          origin: typeof item.origin === 'object' ? item.origin?.label : (item.origin || null),
          edition: 'juin 2026',
          search_index: searchIndex,
          data: JSON.stringify(item),
        });
      }

      const statsObj = {
        edition: 'juin 2026',
        importedAt: new Date().toISOString(),
        medicationCount: meds.length,
      };

      db.prepare(`
        INSERT INTO settings (key, value)
        VALUES ('medicine_catalogue_info', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(JSON.stringify(statsObj));
    });

    importTx(items);
    console.log(`[Medicine Catalogue] Successfully imported ${items.length} medicines into SQLite.`);
    return true;
  } catch (err) {
    console.error('[Medicine Catalogue] Import error:', err);
    return false;
  }
}

function searchMedicineCatalogue(query, limit = 20) {
  if (!dbInstance) return { success: false, error: 'Database SQLite non disponible.', results: [] };
  if (!query || !query.trim()) return { success: true, results: [] };

  try {
    const normalizedQuery = removeAccents(query);
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    if (terms.length === 0) return { success: true, results: [] };

    const whereClauses = terms.map((_, idx) => `search_index LIKE @term${idx}`).join(' AND ');
    const params = { limit: Math.min(Number(limit) || 20, 50) };
    terms.forEach((term, idx) => {
      params[`term${idx}`] = `%${term}%`;
    });

    const rows = dbInstance.prepare(`
      SELECT data, id, registration_number, brand_name, dci, dosage, form, packaging, laboratory, edition
      FROM medicine_catalogue
      WHERE ${whereClauses}
      ORDER BY 
        CASE 
          WHEN lower(brand_name) = lower(@rawQuery) THEN 0
          WHEN lower(brand_name) LIKE lower(@rawStart) THEN 1
          WHEN lower(dci) LIKE lower(@rawStart) THEN 2
          ELSE 3
        END, brand_name ASC
      LIMIT @limit
    `).all({
      ...params,
      rawQuery: query.trim(),
      rawStart: `${query.trim()}%`,
    });

    const results = rows.map((r) => {
      try {
        const parsed = JSON.parse(r.data);
        return {
          id: parsed.id || r.id,
          registrationNumber: parsed.registrationNumber || r.registration_number,
          brandName: r.brand_name,
          dci: r.dci,
          dosage: r.dosage,
          form: r.form,
          packaging: r.packaging,
          laboratory: r.laboratory,
          country: parsed.country,
          list: parsed.list,
          edition: r.edition || 'juin 2026',
        };
      } catch {
        return {
          id: r.id,
          brandName: r.brand_name,
          dci: r.dci,
          dosage: r.dosage,
          form: r.form,
          packaging: r.packaging,
          laboratory: r.laboratory,
          edition: 'juin 2026',
        };
      }
    });

    return { success: true, results };
  } catch (err) {
    console.error('[Medicine Catalogue] Search error:', err);
    return { success: false, error: err.message, results: [] };
  }
}

function getMedicineCatalogueStats() {
  if (!dbInstance) return { success: false, error: 'Database SQLite non disponible.' };
  try {
    const totalRow = dbInstance.prepare('SELECT COUNT(*) as count FROM medicine_catalogue').get();
    const dciRow = dbInstance.prepare('SELECT COUNT(DISTINCT dci) as count FROM medicine_catalogue').get();
    const labRow = dbInstance.prepare('SELECT COUNT(DISTINCT laboratory) as count FROM medicine_catalogue').get();
    const formRow = dbInstance.prepare('SELECT COUNT(DISTINCT form) as count FROM medicine_catalogue').get();

    let catalogueInfo = { edition: 'juin 2026', importedAt: null };
    try {
      const infoRow = dbInstance.prepare("SELECT value FROM settings WHERE key = 'medicine_catalogue_info'").get();
      if (infoRow && infoRow.value) {
        catalogueInfo = JSON.parse(infoRow.value);
      }
    } catch {}

    return {
      success: true,
      stats: {
        totalMedicines: totalRow ? totalRow.count : 0,
        totalDci: dciRow ? dciRow.count : 0,
        totalLaboratories: labRow ? labRow.count : 0,
        totalForms: formRow ? formRow.count : 0,
        edition: catalogueInfo.edition || 'juin 2026',
        importedAt: catalogueInfo.importedAt || new Date().toISOString(),
      },
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function importCustomMedicineCatalogue(items, editionName = 'Personnalisé') {
  if (!dbInstance) return { success: false, error: 'Database SQLite non disponible.' };
  if (!Array.isArray(items) || items.length === 0) {
    return { success: false, error: 'Aucun médicament valide à importer.' };
  }

  try {
    const importTx = dbInstance.transaction((meds) => {
      dbInstance.prepare('DELETE FROM medicine_catalogue').run();

      const insertStmt = dbInstance.prepare(`
        INSERT INTO medicine_catalogue (
          id, registration_number, brand_name, dci, dosage, form, packaging,
          laboratory, country, reg_date_initial, reg_date_final, classification,
          medicine_type, origin, edition, search_index, data
        ) VALUES (
          @id, @registration_number, @brand_name, @dci, @dosage, @form, @packaging,
          @laboratory, @country, @reg_date_initial, @reg_date_final, @classification,
          @medicine_type, @origin, @edition, @search_index, @data
        )
      `);

      for (const item of meds) {
        const brandName = item.brandName || item.brand || item.nomCommercial || item['Nom commercial'] || '';
        const dci = item.dci || item.substanceActive || item.DCI || '';
        const dosage = item.dosage || item.strength || item.Dosage || '';
        const form = item.form || item.forme || item.Forme || '';
        const packaging = item.packaging || item.conditionnement || item.Conditionnement || '';
        const laboratory = item.laboratory || item.laboratoire || item.Laboratoire || '';
        const country = item.country || item.pays || '';

        const searchParts = [brandName, dci, dosage, form, packaging, laboratory, country].filter(Boolean).join(' ');
        const searchIndex = removeAccents(searchParts);

        insertStmt.run({
          id: item.id || `medcat-${Math.random().toString(36).slice(2)}`,
          registration_number: item.registrationNumber || item.code || item['N° Enregistrement'] || null,
          brand_name: brandName,
          dci: dci,
          dosage: dosage,
          form: form,
          packaging: packaging,
          laboratory: laboratory,
          country: country,
          reg_date_initial: item.registrationDateInitial || null,
          reg_date_final: item.registrationDateFinal || null,
          classification: item.list || item.listLabel || null,
          medicine_type: typeof item.type === 'object' ? item.type?.label : (item.type || null),
          origin: typeof item.origin === 'object' ? item.origin?.label : (item.origin || null),
          edition: editionName,
          search_index: searchIndex,
          data: JSON.stringify(item),
        });
      }

      const statsObj = {
        edition: editionName,
        importedAt: new Date().toISOString(),
        medicationCount: meds.length,
      };

      dbInstance.prepare(`
        INSERT INTO settings (key, value)
        VALUES ('medicine_catalogue_info', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(JSON.stringify(statsObj));
    });

    importTx(items);
    return { success: true, count: items.length };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/** Check whether database contains any patient or consultation records */
function isDatabaseEmpty(db) {
  const tables = ['patients', 'consultations', 'prescriptions', 'appointments', 'billing_records'];
  for (const table of tables) {
    try {
      const row = db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get();
      if (row && row.count > 0) return false;
    } catch {
      // Table may not exist yet
    }
  }
  return true;
}

/**
 * Compute segregated database paths for Dev and Production environments for MediFlow DZ.
 * Dedicated filenames ensuring no collision with legacy TechDesk databases.
 */
function getDatabasePaths(electronApp) {
  let userDataDir;
  let isDev = false;

  if (electronApp && typeof electronApp.getPath === 'function') {
    userDataDir = electronApp.getPath('userData');
    isDev = process.env.NODE_ENV === 'development' || !electronApp.isPackaged;
  } else {
    userDataDir = path.join(process.cwd(), 'user-data');
    isDev = process.env.NODE_ENV === 'development';
  }

  const devDir = path.join(userDataDir, 'dev');
  const prodDir = path.join(userDataDir, 'prod');
  const backupDir = path.join(userDataDir, 'backups');

  const devPath = path.join(devDir, 'mediflow-dz-dev.sqlite');
  const prodPath = path.join(prodDir, 'mediflow-dz-prod.sqlite');

  return {
    isDev,
    activePath: isDev ? devPath : prodPath,
    devPath,
    prodPath,
    userDataDir,
    devDir,
    prodDir,
    backupDir,
  };
}

const VALID_PRESCRIPTION_TYPES = new Set(['STANDARD', 'CHRONIQUE', 'URGENCE', 'RENOUVELLEMENT']);

function normalizePrescriptionRecord(rx, columnType) {
  if (!rx || typeof rx !== 'object') return rx;
  const candidate =
    typeof rx.type === 'string' && VALID_PRESCRIPTION_TYPES.has(rx.type)
      ? rx.type
      : typeof columnType === 'string' && VALID_PRESCRIPTION_TYPES.has(columnType)
      ? columnType
      : 'STANDARD';
  return rx.type === candidate ? rx : { ...rx, type: candidate };
}

/**
 * Reads full schema from an open SQLite connection safely
 */
function readFullSchemaFromDb(db) {
  if (!db) return null;
  const safeSelect = (table) => {
    try {
      return db.prepare(`SELECT data FROM ${table}`).all().map((r) => {
        try {
          return JSON.parse(r.data);
        } catch {
          return {};
        }
      });
    } catch {
      return [];
    }
  };

  const readNormalizedPrescriptions = () => {
    try {
      return db.prepare('SELECT type AS col_type, data FROM prescriptions').all().map((r) => {
        try {
          const parsed = JSON.parse(r.data);
          return normalizePrescriptionRecord(parsed, r.col_type);
        } catch {
          return { type: normalizePrescriptionRecord({}, r.col_type).type };
        }
      });
    } catch {
      return safeSelect('prescriptions').map((rx) => normalizePrescriptionRecord(rx));
    }
  };

  const patients = safeSelect('patients');
  const consultations = safeSelect('consultations');
  const prescriptions = readNormalizedPrescriptions();
  const medications = safeSelect('medications');
  const appointments = safeSelect('appointments');
  const waitingQueue = safeSelect('waiting_queue');
  const medicalDocuments = safeSelect('medical_documents');
  const medicalActs = safeSelect('medical_acts');
  const billingRecords = safeSelect('billing_records');
  const internalMessages = safeSelect('internal_messages');
  const users = safeSelect('users');
  const patientMedicalHistories = safeSelect('patient_medical_history');
  const patientVitalEntries = safeSelect('patient_vitals');
  const clinicalTemplates = safeSelect('clinical_templates');
  const medicalAttachments = safeSelect('medical_attachments');
  const labCatalogues = safeSelect('lab_catalogues');
  const labPanels = safeSelect('lab_panels');

  let settings = {
    clinicName: '',
    doctorName: '',
    specialty: '',
    orderNumber: '',
    phone: '',
    email: '',
    address: '',
    wilaya: '',
    receiptFooter: 'Cabinet Médical — Suivi et consultations sur rendez-vous.',
    currencySymbol: 'DA',
    language: 'fr',
    soundAlertsEnabled: true,
    prescriptionPaperSize: 'A5',
    medicalDocumentPaperSize: 'A4',
    workingHours: {
      start: '08:30',
      end: '17:00',
      slotDurationMinutes: 20,
      workingDays: [0, 1, 2, 3, 4, 6],
    },
  };

  try {
    const settingsRow = db.prepare("SELECT value FROM settings WHERE key = 'clinic_settings'").get();
    if (settingsRow && settingsRow.value) {
      const parsedSettings = JSON.parse(settingsRow.value);
      settings = {
        ...settings,
        ...parsedSettings,
        prescriptionPaperSize:
          parsedSettings.prescriptionPaperSize === 'A4' || parsedSettings.prescriptionPaperSize === 'A5'
            ? parsedSettings.prescriptionPaperSize
            : 'A5',
        medicalDocumentPaperSize:
          parsedSettings.medicalDocumentPaperSize === 'A4' || parsedSettings.medicalDocumentPaperSize === 'A5'
            ? parsedSettings.medicalDocumentPaperSize
            : 'A4',
      };
    }
  } catch {}

  return {
    patients,
    consultations,
    prescriptions,
    medications,
    appointments,
    waitingQueue,
    medicalDocuments,
    medicalActs,
    billingRecords,
    internalMessages,
    users,
    settings,
    patientMedicalHistories,
    patientVitalEntries,
    clinicalTemplates,
    medicalAttachments,
    labCatalogues,
    labPanels,
  };
}

/**
 * Initializes clean SQLite database with migrations and default clinic settings.
 */
function initCleanDatabaseFile(dbPath) {
  if (!DatabaseConstructor) return;
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseConstructor(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  runMigrations(db);

  const defaultSettings = {
    clinicName: '',
    doctorName: '',
    specialty: '',
    orderNumber: '',
    phone: '',
    email: '',
    address: '',
    wilaya: '',
    receiptFooter: 'Cabinet Médical — Suivi et consultations sur rendez-vous.',
    currencySymbol: 'DA',
    language: 'fr',
    soundAlertsEnabled: true,
    prescriptionPaperSize: 'A5',
    medicalDocumentPaperSize: 'A4',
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
  `).run(JSON.stringify(defaultSettings));

  db.close();
}

/**
 * First-run handler for packaged production environment.
 */
function handleFirstRunMigration(paths) {
  const { prodPath, prodDir } = paths;
  const markerPath = path.join(prodDir, '.mediflow_init_done');

  if (fs.existsSync(markerPath)) {
    return { success: true, migrated: false };
  }

  try {
    fs.mkdirSync(prodDir, { recursive: true });

    if (!fs.existsSync(prodPath)) {
      initCleanDatabaseFile(prodPath);
    }

    fs.writeFileSync(
      markerPath,
      JSON.stringify({
        completedAt: new Date().toISOString(),
        brand: 'MediFlow DZ',
      }),
      'utf8'
    );

    return { success: true, migrated: true };
  } catch (error) {
    console.error('First-run error:', error);
    return { success: false, error: error.message };
  }
}

/** Initialize SQLite connection and schema */
function initDatabase(dbPath) {
  if (!DatabaseConstructor) {
    return {
      success: false,
      error: 'Le module SQLite (better-sqlite3) n\'est pas encore disponible dans cet environnement.',
    };
  }

  try {
    currentDbPath = dbPath;
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    dbInstance = new DatabaseConstructor(dbPath, { timeout: 5000 });
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.pragma('foreign_keys = ON');
    dbInstance.pragma('busy_timeout = 5000');

    runMigrations(dbInstance);

    const checkResult = dbInstance.pragma('quick_check');
    if (!checkResult || checkResult[0].quick_check !== 'ok') {
      return {
        success: false,
        error: `Erreur d'intégrité SQLite: ${JSON.stringify(checkResult)}`,
      };
    }

    const empty = isDatabaseEmpty(dbInstance);
    return {
      success: true,
      isEmpty: empty,
    };
  } catch (error) {
    console.error('Failed to initialize SQLite database:', error);
    return {
      success: false,
      error: `Erreur d'initialisation SQLite: ${error.message || String(error)}`,
    };
  }
}

/** Load full DatabaseSchema representation from SQLite */
function getDatabase() {
  if (!dbInstance) {
    return { success: false, error: 'Base de données non initialisée.' };
  }

  try {
    const data = readFullSchemaFromDb(dbInstance);
    return { success: true, data };
  } catch (error) {
    console.error('Error fetching SQLite database:', error);
    return { success: false, error: `Erreur de lecture SQLite: ${error.message || String(error)}` };
  }
}

/** Atomically persist candidate database into SQLite inside a single transaction */
function saveDatabase(dbData) {
  if (!dbInstance) {
    return { success: false, error: 'Base de données SQLite non disponible.' };
  }

  if (!hasMinimumDatabaseShape(dbData)) {
    return { success: false, error: 'Le jeu de données ne possède pas une structure valide pour MediFlow DZ.' };
  }

  try {
    const saveTx = dbInstance.transaction((payload) => {
      // 1. Settings
      dbInstance.prepare(`
        INSERT INTO settings (key, value)
        VALUES ('clinic_settings', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(JSON.stringify(payload.settings));

      // 2. Patients
      dbInstance.prepare('DELETE FROM patients').run();
      const insertPatient = dbInstance.prepare(`
        INSERT INTO patients (
          id, reference, first_name, last_name, birth_date, gender, phone,
          email, address, emergency_contact, blood_group, allergies,
          chronic_diseases, created_at, updated_at, data
        ) VALUES (
          @id, @reference, @first_name, @last_name, @birth_date, @gender, @phone,
          @email, @address, @emergency_contact, @blood_group, @allergies,
          @chronic_diseases, @created_at, @updated_at, @data
        )
      `);
      for (const p of payload.patients) {
        const nowIso = new Date().toISOString();
        const rawGender = String(p.gender || 'M').toUpperCase();
        const normalizedGender = rawGender.startsWith('F') ? 'F' : 'M';
        insertPatient.run({
          id: p.id,
          reference: p.reference || p.id,
          first_name: p.firstName || '',
          last_name: p.lastName || '',
          birth_date: p.birthDate || p.dateOfBirth || '1990-01-01',
          gender: normalizedGender,
          phone: p.phone || '',
          email: p.email || null,
          address: p.address || null,
          emergency_contact: p.emergencyContact || null,
          blood_group: p.bloodGroup || null,
          allergies: JSON.stringify(p.allergies || []),
          chronic_diseases: JSON.stringify(p.chronicDiseases || []),
          created_at: p.createdAt || nowIso,
          updated_at: p.updatedAt || p.createdAt || nowIso,
          data: JSON.stringify(p),
        });
      }

      // 3. Consultations
      dbInstance.prepare('DELETE FROM consultations').run();
      const insertConsultation = dbInstance.prepare(`
        INSERT INTO consultations (
          id, reference, patient_id, patient_name, date, reason,
          diagnosis, status, fee, billing_status, created_at, data
        ) VALUES (
          @id, @reference, @patient_id, @patient_name, @date, @reason,
          @diagnosis, @status, @fee, @billing_status, @created_at, @data
        )
      `);
      for (const c of payload.consultations) {
        const nowIso = new Date().toISOString();
        insertConsultation.run({
          id: c.id,
          reference: c.reference || c.id,
          patient_id: c.patientId,
          patient_name: c.patientName || 'Patient',
          date: c.date || c.createdAt || nowIso,
          reason: c.reason || c.chiefComplaint || 'Consultation générale',
          diagnosis: c.diagnosis || '',
          status: c.status || 'COMPLETED',
          fee: c.fee || 0,
          billing_status: c.billingStatus || 'UNPAID',
          created_at: c.createdAt || nowIso,
          data: JSON.stringify(c),
        });
      }

      // 4. Prescriptions
      dbInstance.prepare('DELETE FROM prescriptions').run();
      const insertPrescription = dbInstance.prepare(`
        INSERT INTO prescriptions (
          id, reference, patient_id, patient_name, consultation_id,
          date, type, created_at, data
        ) VALUES (
          @id, @reference, @patient_id, @patient_name, @consultation_id,
          @date, @type, @created_at, @data
        )
      `);
      for (const rx of payload.prescriptions) {
        const normalizedRx = normalizePrescriptionRecord(rx);
        insertPrescription.run({
          id: normalizedRx.id,
          reference: normalizedRx.reference,
          patient_id: normalizedRx.patientId,
          patient_name: normalizedRx.patientName,
          consultation_id: normalizedRx.consultationId || null,
          date: normalizedRx.date,
          type: normalizedRx.type,
          created_at: normalizedRx.createdAt,
          data: JSON.stringify(normalizedRx),
        });
      }

      // 5. Medications
      dbInstance.prepare('DELETE FROM medications').run();
      const insertMedication = dbInstance.prepare(`
        INSERT INTO medications (
          id, brand_name, generic_name, form, strength, category,
          is_favorite, archived, data
        ) VALUES (
          @id, @brand_name, @generic_name, @form, @strength, @category,
          @is_favorite, @archived, @data
        )
      `);
      for (const m of payload.medications) {
        insertMedication.run({
          id: m.id,
          brand_name: m.brandName,
          generic_name: m.genericName,
          form: m.form,
          strength: m.strength,
          category: m.category,
          is_favorite: m.isFavorite ? 1 : 0,
          archived: m.archived ? 1 : 0,
          data: JSON.stringify(m),
        });
      }

      // 6. Appointments
      dbInstance.prepare('DELETE FROM appointments').run();
      const insertAppointment = dbInstance.prepare(`
        INSERT INTO appointments (
          id, reference, patient_id, patient_name, patient_phone,
          date, start_time, duration_minutes, status, created_at, data
        ) VALUES (
          @id, @reference, @patient_id, @patient_name, @patient_phone,
          @date, @start_time, @duration_minutes, @status, @created_at, @data
        )
      `);
      for (const a of payload.appointments) {
        insertAppointment.run({
          id: a.id,
          reference: a.reference,
          patient_id: a.patientId,
          patient_name: a.patientName,
          patient_phone: a.patientPhone,
          date: a.date,
          start_time: a.startTime,
          duration_minutes: a.durationMinutes,
          status: a.status,
          created_at: a.createdAt,
          data: JSON.stringify(a),
        });
      }

      // 7. Waiting Queue
      dbInstance.prepare('DELETE FROM waiting_queue').run();
      const insertQueue = dbInstance.prepare(`
        INSERT INTO waiting_queue (
          id, ticket_number, patient_id, patient_name, appointment_id,
          arrival_time, status, priority, data
        ) VALUES (
          @id, @ticket_number, @patient_id, @patient_name, @appointment_id,
          @arrival_time, @status, @priority, @data
        )
      `);
      for (const q of payload.waitingQueue) {
        insertQueue.run({
          id: q.id,
          ticket_number: q.ticketNumber,
          patient_id: q.patientId,
          patient_name: q.patientName,
          appointment_id: q.appointmentId || null,
          arrival_time: q.arrivalTime,
          status: q.status,
          priority: q.priority,
          data: JSON.stringify(q),
        });
      }

      // 8. Medical Documents
      dbInstance.prepare('DELETE FROM medical_documents').run();
      const insertDoc = dbInstance.prepare(`
        INSERT INTO medical_documents (
          id, reference, type, title, patient_id, patient_name,
          date, created_at, data
        ) VALUES (
          @id, @reference, @type, @title, @patient_id, @patient_name,
          @date, @created_at, @data
        )
      `);
      for (const doc of payload.medicalDocuments) {
        insertDoc.run({
          id: doc.id,
          reference: doc.reference,
          type: doc.type,
          title: doc.title,
          patient_id: doc.patientId,
          patient_name: doc.patientName,
          date: doc.date,
          created_at: doc.createdAt,
          data: JSON.stringify(doc),
        });
      }

      // 9. Medical Acts
      dbInstance.prepare('DELETE FROM medical_acts').run();
      const insertAct = dbInstance.prepare(`
        INSERT INTO medical_acts (id, code, name, default_price, category, data)
        VALUES (@id, @code, @name, @default_price, @category, @data)
      `);
      for (const act of payload.medicalActs) {
        insertAct.run({
          id: act.id,
          code: act.code,
          name: act.name,
          default_price: act.defaultPrice,
          category: act.category,
          data: JSON.stringify(act),
        });
      }

      // 10. Billing Records
      dbInstance.prepare('DELETE FROM billing_records').run();
      const insertBill = dbInstance.prepare(`
        INSERT INTO billing_records (
          id, reference, date, patient_id, patient_name, total_amount,
          amount_paid, balance_due, payment_method, status, created_at, data
        ) VALUES (
          @id, @reference, @date, @patient_id, @patient_name, @total_amount,
          @amount_paid, @balance_due, @payment_method, @status, @created_at, @data
        )
      `);
      for (const b of payload.billingRecords) {
        insertBill.run({
          id: b.id,
          reference: b.reference,
          date: b.date,
          patient_id: b.patientId,
          patient_name: b.patientName,
          total_amount: b.totalAmount,
          amount_paid: b.amountPaid,
          balance_due: b.balanceDue,
          payment_method: b.paymentMethod,
          status: b.status,
          created_at: b.createdAt,
          data: JSON.stringify(b),
        });
      }

      // 11. Internal Messages
      dbInstance.prepare('DELETE FROM internal_messages').run();
      const insertMsg = dbInstance.prepare(`
        INSERT INTO internal_messages (
          id, date, from_user, to_user, sender_role, content, priority, is_read, data
        ) VALUES (
          @id, @date, @from_user, @to_user, @sender_role, @content, @priority, @is_read, @data
        )
      `);
      for (const msg of payload.internalMessages) {
        insertMsg.run({
          id: msg.id,
          date: msg.date,
          from_user: msg.fromUser,
          to_user: msg.toUser,
          sender_role: msg.senderRole,
          content: msg.content,
          priority: msg.priority,
          is_read: msg.isRead ? 1 : 0,
          data: JSON.stringify(msg),
        });
      }

      // 12. Users
      if (Array.isArray(payload.users) && payload.users.length > 0) {
        const findByUsername = dbInstance.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)');
        const upsertUser = dbInstance.prepare(`
          INSERT INTO users (id, username, display_name, role, is_active, created_at, data)
          VALUES (@id, @username, @display_name, @role, @is_active, @created_at, @data)
          ON CONFLICT(id) DO UPDATE SET
            username = excluded.username,
            display_name = excluded.display_name,
            role = excluded.role,
            is_active = excluded.is_active,
            data = excluded.data
        `);
        for (const u of payload.users) {
          const existingByUsername = u.username ? findByUsername.get(u.username) : null;
          const effectiveId = existingByUsername ? existingByUsername.id : u.id;
          upsertUser.run({
            id: effectiveId,
            username: u.username,
            display_name: u.displayName || u.fullName || u.username,
            role: u.role,
            is_active: u.isActive !== false ? 1 : 0,
            created_at: u.createdAt || new Date().toISOString(),
            data: JSON.stringify({ ...u, id: effectiveId }),
          });
        }
      }

      // 13. Patient Medical Histories
      if (Array.isArray(payload.patientMedicalHistories)) {
        dbInstance.prepare('DELETE FROM patient_medical_history').run();
        const insertHistory = dbInstance.prepare(`
          INSERT INTO patient_medical_history (
            id, patient_id, category, type, content, reaction, event_date, created_at, created_by, updated_at, data
          ) VALUES (
            @id, @patient_id, @category, @type, @content, @reaction, @event_date, @created_at, @created_by, @updated_at, @data
          )
        `);
        for (const h of payload.patientMedicalHistories) {
          insertHistory.run({
            id: h.id,
            patient_id: h.patientId,
            category: h.category,
            type: h.type,
            content: h.content,
            reaction: h.reaction || null,
            event_date: h.eventDate || null,
            created_at: h.createdAt,
            created_by: h.createdBy || 'Praticien',
            updated_at: h.updatedAt || null,
            data: JSON.stringify(h),
          });
        }
      }

      // 14. Patient Vitals
      if (Array.isArray(payload.patientVitalEntries)) {
        dbInstance.prepare('DELETE FROM patient_vitals').run();
        const insertVital = dbInstance.prepare(`
          INSERT INTO patient_vitals (
            id, patient_id, consultation_id, date, systolic_bp, diastolic_bp, weight, height, bmi, temperature, heart_rate, blood_sugar, spo2, source, created_at, data
          ) VALUES (
            @id, @patient_id, @consultation_id, @date, @systolic_bp, @diastolic_bp, @weight, @height, @bmi, @temperature, @heart_rate, @blood_sugar, @spo2, @source, @created_at, @data
          )
        `);
        for (const v of payload.patientVitalEntries) {
          insertVital.run({
            id: v.id,
            patient_id: v.patientId,
            consultation_id: v.consultationId || null,
            date: v.date,
            systolic_bp: v.systolicBp || null,
            diastolic_bp: v.diastolicBp || null,
            weight: v.weight || null,
            height: v.height || null,
            bmi: v.bmi || null,
            temperature: v.temperature || null,
            heart_rate: v.heartRate || null,
            blood_sugar: v.bloodSugar || null,
            spo2: v.spO2 || null,
            source: v.source || 'STANDALONE',
            created_at: v.createdAt,
            data: JSON.stringify(v),
          });
        }
      }

      // 15. Clinical Templates
      if (Array.isArray(payload.clinicalTemplates)) {
        dbInstance.prepare('DELETE FROM clinical_templates').run();
        const insertTemplate = dbInstance.prepare(`
          INSERT INTO clinical_templates (id, title, category, content, is_default, archived, created_at, data)
          VALUES (@id, @title, @category, @content, @is_default, @archived, @created_at, @data)
        `);
        for (const tpl of payload.clinicalTemplates) {
          insertTemplate.run({
            id: tpl.id,
            title: tpl.title,
            category: tpl.category,
            content: tpl.content,
            is_default: tpl.isDefault ? 1 : 0,
            archived: tpl.archived ? 1 : 0,
            created_at: tpl.createdAt,
            data: JSON.stringify(tpl),
          });
        }
      }

      // 16. Medical Attachments
      if (Array.isArray(payload.medicalAttachments)) {
        dbInstance.prepare('DELETE FROM medical_attachments').run();
        const insertAttachment = dbInstance.prepare(`
          INSERT INTO medical_attachments (
            id, patient_id, consultation_id, file_name, original_name, file_type, file_size, examination_date, modality, anatomical_region, description, created_at, data
          ) VALUES (
            @id, @patient_id, @consultation_id, @file_name, @original_name, @file_type, @file_size, @examination_date, @modality, @anatomical_region, @description, @created_at, @data
          )
        `);
        for (const att of payload.medicalAttachments) {
          insertAttachment.run({
            id: att.id,
            patient_id: att.patientId,
            consultation_id: att.consultationId || null,
            file_name: att.fileName,
            original_name: att.originalName,
            file_type: att.fileType,
            file_size: att.fileSize,
            examination_date: att.examinationDate,
            modality: att.modality,
            anatomical_region: att.anatomicalRegion,
            description: att.description || null,
            created_at: att.createdAt,
            data: JSON.stringify(att),
          });
        }
      }

      // 17. Lab Catalogues & Panels
      if (Array.isArray(payload.labCatalogues)) {
        dbInstance.prepare('DELETE FROM lab_catalogues').run();
        const insertLabCat = dbInstance.prepare(`
          INSERT INTO lab_catalogues (id, code, name, category, default_unit, normal_range, fasting_required, data)
          VALUES (@id, @code, @name, @category, @default_unit, @normal_range, @fasting_required, @data)
        `);
        for (const item of payload.labCatalogues) {
          insertLabCat.run({
            id: item.id,
            code: item.code || null,
            name: item.name,
            category: item.category,
            default_unit: item.defaultUnit || null,
            normal_range: item.normalRange || null,
            fasting_required: item.fastingRequired ? 1 : 0,
            data: JSON.stringify(item),
          });
        }
      }

      if (Array.isArray(payload.labPanels)) {
        dbInstance.prepare('DELETE FROM lab_panels').run();
        const insertLabPan = dbInstance.prepare(`
          INSERT INTO lab_panels (id, name, description, is_default, data)
          VALUES (@id, @name, @description, @is_default, @data)
        `);
        for (const panel of payload.labPanels) {
          insertLabPan.run({
            id: panel.id,
            name: panel.name,
            description: panel.description || null,
            is_default: panel.isDefault ? 1 : 0,
            data: JSON.stringify(panel),
          });
        }
      }
    });

    saveTx(dbData);
    return { success: true };
  } catch (error) {
    console.error('Failed to persist database to SQLite:', error);
    return { success: false, error: `Erreur d'écriture SQLite: ${error.message || String(error)}` };
  }
}

/** Export validated backup */
function exportBackup() {
  const getRes = getDatabase();
  if (!getRes.success || !getRes.data) {
    return { success: false, error: getRes.error || 'Impossible d\'exporter la base de données.' };
  }
  return { success: true, data: JSON.stringify(getRes.data, null, 2) };
}

/** Restore backup */
function restoreBackup(jsonString) {
  try {
    const parsed = JSON.parse(jsonString);
    if (!hasMinimumDatabaseShape(parsed)) {
      return { success: false, error: 'Structure de sauvegarde médicale invalide.' };
    }
    const saveRes = saveDatabase(parsed);
    if (!saveRes.success) {
      return { success: false, error: saveRes.error };
    }
    return { success: true, data: parsed };
  } catch (err) {
    return { success: false, error: 'Erreur lors du traitement du fichier de sauvegarde.' };
  }
}

function getDatabaseHealth() {
  if (!dbInstance) {
    return { success: false, error: 'Base non connectée.' };
  }
  return {
    success: true,
    health: {
      status: 'ok',
      path: currentDbPath || 'mediflow-dz.sqlite',
      isWal: true,
    },
  };
}

const MODULE_TO_TABLE = {
  patients: 'patients',
  consultations: 'consultations',
  prescriptions: 'prescriptions',
  medications: 'medications',
  appointments: 'appointments',
  waiting_queue: 'waiting_queue',
  waitingQueue: 'waiting_queue',
  medical_documents: 'medical_documents',
  medicalDocuments: 'medical_documents',
  medical_acts: 'medical_acts',
  medicalActs: 'medical_acts',
  billing: 'billing_records',
  billing_records: 'billing_records',
  billingRecords: 'billing_records',
  messages: 'internal_messages',
  internal_messages: 'internal_messages',
  internalMessages: 'internal_messages',
  users: 'users',
  clinical_templates: 'clinical_templates',
  clinicalTemplates: 'clinical_templates',
  medical_attachments: 'medical_attachments',
  medicalAttachments: 'medical_attachments',
  patient_medical_history: 'patient_medical_history',
  patient_medical_histories: 'patient_medical_history',
  patientMedicalHistories: 'patient_medical_history',
  patient_vitals: 'patient_vitals',
  patient_vital_entries: 'patient_vitals',
  patientVitalEntries: 'patient_vitals',
  lab_catalogues: 'lab_catalogues',
  labCatalogues: 'lab_catalogues',
  lab_panels: 'lab_panels',
  labPanels: 'lab_panels',
};

const ARCHIVABLE_TABLES_WITH_COLUMNS = new Set([
  'patients',
  'consultations',
  'prescriptions',
  'medications',
  'appointments',
  'waiting_queue',
  'medical_documents',
  'medical_acts',
  'billing_records',
  'internal_messages',
  'users',
]);

/**
 * Checks whether an archived record can be safely permanently deleted without destroying
 * critical medical, legal, financial, or audit history.
 */
function canPermanentlyDeleteRecord(moduleName, recordId) {
  if (!dbInstance) return { canDelete: false, reason: 'Base de données SQLite non disponible.' };
  const table = MODULE_TO_TABLE[moduleName] || moduleName;

  try {
    if (table === 'patients') {
      const consCount = dbInstance.prepare('SELECT COUNT(*) as c FROM consultations WHERE patient_id = ?').get(recordId)?.c || 0;
      if (consCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Ce dossier patient contient ${consCount} consultation(s) médicale(s). L'historique clinique doit être légalement préservé.`,
        };
      }
      const rxCount = dbInstance.prepare('SELECT COUNT(*) as c FROM prescriptions WHERE patient_id = ?').get(recordId)?.c || 0;
      if (rxCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Ce patient possède ${rxCount} ordonnance(s) délivrée(s).`,
        };
      }
      const docCount = dbInstance.prepare('SELECT COUNT(*) as c FROM medical_documents WHERE patient_id = ?').get(recordId)?.c || 0;
      if (docCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Ce patient possède ${docCount} document(s) médical(aux) rattaché(s).`,
        };
      }
      const billCount = dbInstance.prepare('SELECT COUNT(*) as c FROM billing_records WHERE patient_id = ?').get(recordId)?.c || 0;
      if (billCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Ce patient possède ${billCount} facture(s) ou encaissement(s) en comptabilité.`,
        };
      }
      const apptCount = dbInstance.prepare('SELECT COUNT(*) as c FROM appointments WHERE patient_id = ?').get(recordId)?.c || 0;
      if (apptCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Ce patient a ${apptCount} rendez-vous planifié(s).`,
        };
      }
      const waitCount = dbInstance.prepare('SELECT COUNT(*) as c FROM waiting_queue WHERE patient_id = ?').get(recordId)?.c || 0;
      if (waitCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Ce patient est présent dans la file d'attente.`,
        };
      }
      return { canDelete: true };
    }

    if (table === 'consultations') {
      const row = dbInstance.prepare('SELECT status, data FROM consultations WHERE id = ?').get(recordId);
      if (row) {
        let isFinalized = row.status === 'FINALIZED';
        try {
          const parsed = JSON.parse(row.data);
          if (parsed.status === 'FINALIZED') isFinalized = true;
        } catch {}
        if (isFinalized) {
          return {
            canDelete: false,
            reason: "Suppression définitive impossible : Cette consultation médicale est finalisée et scellée pour des raisons légales et d'immutabilité du dossier médical.",
          };
        }
      }
      const rxCount = dbInstance.prepare('SELECT COUNT(*) as c FROM prescriptions WHERE consultation_id = ?').get(recordId)?.c || 0;
      if (rxCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : ${rxCount} ordonnance(s) médicale(s) sont rattachée(s) à cette consultation.`,
        };
      }
      const docCount = dbInstance.prepare('SELECT COUNT(*) as c FROM medical_documents WHERE consultation_id = ?').get(recordId)?.c || 0;
      if (docCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : ${docCount} document(s) médical(aux) sont rattaché(s) à cette consultation.`,
        };
      }
      const billCount = dbInstance.prepare('SELECT COUNT(*) as c FROM billing_records WHERE consultation_id = ?').get(recordId)?.c || 0;
      if (billCount > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Une facture a été émise pour cette consultation.`,
        };
      }
      return { canDelete: true };
    }

    if (table === 'billing_records') {
      const row = dbInstance.prepare('SELECT amount_paid FROM billing_records WHERE id = ?').get(recordId);
      if (row && Number(row.amount_paid) > 0) {
        return {
          canDelete: false,
          reason: "Suppression définitive impossible : Cette facture comporte des encaissements enregistrés en comptabilité.",
        };
      }
      return { canDelete: true };
    }

    if (table === 'medications') {
      const rxMatch = dbInstance.prepare(
        "SELECT COUNT(*) as c FROM prescriptions WHERE data LIKE '%\"medicationId\":\"' || ? || '\"%' OR data LIKE '%\"catalogueId\":\"' || ? || '\"%'"
      ).get(recordId, recordId)?.c || 0;
      if (rxMatch > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Ce médicament figure dans ${rxMatch} ordonnance(s) délivrée(s).`,
        };
      }
      return { canDelete: true };
    }

    if (table === 'medical_acts') {
      const billMatch = dbInstance.prepare(
        "SELECT COUNT(*) as c FROM billing_records WHERE data LIKE '%\"actId\":\"' || ? || '\"%'"
      ).get(recordId)?.c || 0;
      if (billMatch > 0) {
        return {
          canDelete: false,
          reason: `Suppression définitive impossible : Cet acte médical est référencé dans ${billMatch} facture(s) existante(s).`,
        };
      }
      return { canDelete: true };
    }

    if (table === 'users') {
      const userRow = dbInstance.prepare('SELECT role, username FROM users WHERE id = ?').get(recordId);
      if (userRow && userRow.role === 'ADMIN') {
        const adminCount = dbInstance.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'ADMIN'").get()?.c || 0;
        if (adminCount <= 1) {
          return {
            canDelete: false,
            reason: "Suppression définitive impossible : Impossible de supprimer le dernier compte administrateur du cabinet.",
          };
        }
      }
      return { canDelete: true };
    }

    return { canDelete: true };
  } catch (err) {
    return { canDelete: false, reason: `Erreur lors de la vérification des dépendances: ${err.message}` };
  }
}

/**
 * Archives a record in SQLite
 */
function archiveRecord(moduleName, recordId, userId = 'admin', reason = '') {
  if (!dbInstance) return { success: false, error: 'Base de données non disponible.' };
  const table = MODULE_TO_TABLE[moduleName] || moduleName;
  if (!ARCHIVABLE_TABLES_WITH_COLUMNS.has(table)) {
    return { success: false, error: `Module non archivable : ${moduleName}` };
  }

  try {
    const row = dbInstance.prepare(`SELECT data FROM ${table} WHERE id = ?`).get(recordId);
    if (!row) {
      return { success: false, error: `Enregistrement introuvable dans ${table} (ID: ${recordId}).` };
    }

    let parsed = {};
    try {
      parsed = JSON.parse(row.data);
    } catch {}

    const now = new Date().toISOString();
    parsed.archived = true;
    parsed.archivedAt = now;
    parsed.archivedBy = userId || 'admin';
    parsed.archiveReason = reason || '';
    parsed.updatedAt = now;

    const archiveTx = dbInstance.transaction(() => {
      dbInstance.prepare(`
        UPDATE ${table}
        SET archived = 1, archived_at = ?, archived_by = ?, archive_reason = ?, data = ?
        WHERE id = ?
      `).run(now, userId || 'admin', reason || '', JSON.stringify(parsed), recordId);
    });

    archiveTx();
    return { success: true, data: parsed };
  } catch (err) {
    console.error(`[Archive] Error archiving ${moduleName} id ${recordId}:`, err);
    return { success: false, error: `Erreur d'archivage: ${err.message}` };
  }
}

/**
 * Restores an archived record in SQLite
 */
function restoreRecord(moduleName, recordId, userId = 'admin') {
  if (!dbInstance) return { success: false, error: 'Base de données non disponible.' };
  const table = MODULE_TO_TABLE[moduleName] || moduleName;
  if (!ARCHIVABLE_TABLES_WITH_COLUMNS.has(table)) {
    return { success: false, error: `Module non restaurable : ${moduleName}` };
  }

  try {
    const row = dbInstance.prepare(`SELECT data FROM ${table} WHERE id = ?`).get(recordId);
    if (!row) {
      return { success: false, error: `Enregistrement introuvable dans ${table} (ID: ${recordId}).` };
    }

    let parsed = {};
    try {
      parsed = JSON.parse(row.data);
    } catch {}

    const now = new Date().toISOString();
    parsed.archived = false;
    parsed.updatedAt = now;
    delete parsed.archivedAt;
    delete parsed.archivedBy;
    delete parsed.archiveReason;

    const restoreTx = dbInstance.transaction(() => {
      dbInstance.prepare(`
        UPDATE ${table}
        SET archived = 0, archived_at = NULL, archived_by = NULL, archive_reason = NULL, data = ?
        WHERE id = ?
      `).run(JSON.stringify(parsed), recordId);
    });

    restoreTx();
    return { success: true, data: parsed };
  } catch (err) {
    console.error(`[Restore] Error restoring ${moduleName} id ${recordId}:`, err);
    return { success: false, error: `Erreur de restauration: ${err.message}` };
  }
}

/**
 * Permanently deletes an eligible record from SQLite after verifying RBAC permissions & dependency safety
 */
function permanentlyDeleteRecord(moduleName, recordId, actorOrRole = 'ADMIN') {
  if (!dbInstance) return { success: false, error: 'Base de données non disponible.' };
  const table = MODULE_TO_TABLE[moduleName] || moduleName;
  if (!table || !/^[a-z_]+$/i.test(table)) {
    return { success: false, error: `Table inconnue : ${moduleName}` };
  }

  const rbac = require('./rbac.cjs');
  const actor =
    actorOrRole && typeof actorOrRole === 'object'
      ? actorOrRole
      : { role: actorOrRole || 'ADMIN' };

  if (!rbac.canActorDeleteTable(actor, moduleName)) {
    return {
      success: false,
      error: 'Autorisation refusée : droits insuffisants pour supprimer définitivement cet enregistrement.',
    };
  }

  // Enforce dependency checks
  const check = canPermanentlyDeleteRecord(moduleName, recordId);
  if (!check.canDelete) {
    return { success: false, error: check.reason };
  }

  try {
    const delTx = dbInstance.transaction(() => {
      dbInstance.prepare(`DELETE FROM ${table} WHERE id = ?`).run(recordId);
    });

    delTx();
    return { success: true };
  } catch (err) {
    console.error(`[PermanentDelete] Error deleting ${moduleName} id ${recordId}:`, err);
    return { success: false, error: `Erreur de suppression définitive: ${err.message}` };
  }
}

/**
 * Gets archived records from SQLite
 */
function getArchivedRecords(moduleName = null) {
  if (!dbInstance) return { success: false, error: 'Base de données non disponible.', results: [] };

  try {
    const tables = moduleName
      ? [MODULE_TO_TABLE[moduleName] || moduleName]
      : Object.values(MODULE_TO_TABLE);

    const uniqueTables = Array.from(new Set(tables));
    const allArchived = [];

    for (const t of uniqueTables) {
      try {
        const rows = dbInstance.prepare(`SELECT data FROM ${t} WHERE archived = 1`).all();
        rows.forEach((r) => {
          try {
            const parsed = JSON.parse(r.data);
            allArchived.push({
              moduleTable: t,
              ...parsed,
            });
          } catch {}
        });
      } catch {}
    }

    return { success: true, results: allArchived };
  } catch (err) {
    return { success: false, error: err.message, results: [] };
  }
}

/**
 * Get clinic associated with a given license key
 */
function getClinicByLicenseKey(licenseKey) {
  if (!dbInstance) return null;
  const cleanKey = String(licenseKey || '').trim().toUpperCase();
  if (!cleanKey) return null;
  try {
    const row = dbInstance.prepare('SELECT * FROM clinics WHERE UPPER(license_key) = ?').get(cleanKey);
    if (!row) return null;
    let dataObj = {};
    try { dataObj = JSON.parse(row.data); } catch {}
    return {
      id: row.id,
      licenseKey: row.license_key,
      clinicName: row.clinic_name,
      doctorName: row.doctor_name,
      ownerAdminId: row.owner_admin_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      ...dataObj,
    };
  } catch (e) {
    console.error('[Database] getClinicByLicenseKey error:', e);
    return null;
  }
}

/**
 * Save or update clinic record
 */
function saveClinicRecord(clinic) {
  if (!dbInstance) return { success: false, error: 'Database not available' };
  try {
    const now = new Date().toISOString();
    const id = clinic.id ? String(clinic.id).trim() : `cln-${Date.now()}`;
    const licenseKey = String(clinic.licenseKey || '').trim().toUpperCase();
    const clinicName = String(clinic.clinicName || '').trim();
    const doctorName = String(clinic.doctorName || '').trim();
    const ownerAdminId = clinic.ownerAdminId || 'usr-admin-1';
    const dataJson = JSON.stringify(clinic);

    const existingById = dbInstance.prepare('SELECT id, owner_admin_id FROM clinics WHERE id = ?').get(id);
    if (existingById) {
      dbInstance.prepare(`
        UPDATE clinics
        SET license_key = ?,
            clinic_name = ?,
            doctor_name = ?,
            owner_admin_id = COALESCE(NULLIF(?, ''), owner_admin_id),
            updated_at = ?,
            data = ?
        WHERE id = ?
      `).run(licenseKey, clinicName, doctorName, ownerAdminId, now, dataJson, id);
      return { success: true, clinicId: id };
    }

    const existingByKey = licenseKey
      ? dbInstance.prepare('SELECT id FROM clinics WHERE UPPER(license_key) = ?').get(licenseKey)
      : null;
    if (existingByKey) {
      dbInstance.prepare(`
        UPDATE clinics
        SET clinic_name = ?,
            doctor_name = ?,
            updated_at = ?,
            data = ?
        WHERE id = ?
      `).run(clinicName, doctorName, now, dataJson, existingByKey.id);
      return { success: true, clinicId: existingByKey.id };
    }

    dbInstance.prepare(`
      INSERT INTO clinics (id, license_key, clinic_name, doctor_name, owner_admin_id, created_at, updated_at, data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, licenseKey, clinicName, doctorName, ownerAdminId, clinic.createdAt || now, now, dataJson);

    return { success: true, clinicId: id };
  } catch (e) {
    console.error('[Database] saveClinicRecord error:', e);
    return { success: false, error: e.message };
  }
}

/**
 * Get devices for a clinic
 */
function getClinicDevices(clinicId) {
  if (!dbInstance) return [];
  try {
    const rows = clinicId
      ? dbInstance.prepare(`
          SELECT d.*, u.username as last_username, u.display_name as last_display_name
          FROM devices d
          LEFT JOIN users u ON d.user_id = u.id
          WHERE d.clinic_id = ?
          ORDER BY d.last_activity_at DESC
        `).all(clinicId)
      : dbInstance.prepare(`
          SELECT d.*, u.username as last_username, u.display_name as last_display_name
          FROM devices d
          LEFT JOIN users u ON d.user_id = u.id
          ORDER BY d.last_activity_at DESC
        `).all();

    return rows.map((r) => ({
      id: r.id,
      clinicId: r.clinic_id,
      deviceId: r.device_id,
      userId: r.user_id,
      lastUsername: r.last_username || null,
      lastUserDisplayName: r.last_display_name || null,
      deviceName: r.device_name,
      registeredAt: r.registered_at,
      lastActivityAt: r.last_activity_at,
      status: r.status,
      createdAt: r.created_at,
    }));
  } catch (e) {
    console.error('[Database] getClinicDevices error:', e);
    return [];
  }
}

/**
 * Upsert device authorization for a clinic
 */
function upsertClinicDevice(device) {
  if (!dbInstance) return { success: false, error: 'Database not available' };
  try {
    const now = new Date().toISOString();
    const id = device.id || `dev-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const clinicId = device.clinicId;
    const deviceId = String(device.deviceId || '').trim();
    const deviceName = String(device.deviceName || 'Poste Médical').trim();
    const userId = device.userId || null;
    const status = device.status || 'active';

    dbInstance.prepare(`
      INSERT INTO devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(clinic_id, device_id) DO UPDATE SET
        user_id = COALESCE(excluded.user_id, devices.user_id),
        device_name = excluded.device_name,
        last_activity_at = excluded.last_activity_at,
        status = excluded.status
    `).run(id, clinicId, deviceId, userId, deviceName, device.registeredAt || now, now, status, device.createdAt || now);

    return { success: true, id };
  } catch (e) {
    console.error('[Database] upsertClinicDevice error:', e);
    return { success: false, error: e.message };
  }
}

/**
 * Revoke device
 */
function revokeClinicDevice(deviceId, clinicId = null) {
  if (!dbInstance) return { success: false, error: 'Database not available' };
  try {
    const now = new Date().toISOString();
    if (clinicId) {
      dbInstance.prepare(`
        UPDATE devices SET status = 'revoked', last_activity_at = ?
        WHERE device_id = ? AND clinic_id = ?
      `).run(now, deviceId, clinicId);
    } else {
      dbInstance.prepare(`
        UPDATE devices SET status = 'revoked', last_activity_at = ?
        WHERE device_id = ?
      `).run(now, deviceId);
    }
    return { success: true };
  } catch (e) {
    console.error('[Database] revokeClinicDevice error:', e);
    return { success: false, error: e.message };
  }
}

/**
 * Check if device is revoked
 */
function isDeviceRevoked(deviceId, clinicId = null) {
  if (!dbInstance) return false;
  try {
    const row = clinicId
      ? dbInstance.prepare("SELECT status FROM devices WHERE device_id = ? AND clinic_id = ?").get(deviceId, clinicId)
      : dbInstance.prepare("SELECT status FROM devices WHERE device_id = ?").get(deviceId);
    return Boolean(row && row.status === 'revoked');
  } catch (e) {
    return false;
  }
}

function deleteLocalRecord(moduleOrTable, recordId) {
  if (!dbInstance) return { success: false, error: 'Database not initialized' };
  const table = MODULE_TO_TABLE[moduleOrTable] || moduleOrTable;
  try {
    dbInstance.prepare(`DELETE FROM ${table} WHERE id = ?`).run(recordId);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function purgeRecordsFromLocalDb(deletedRecords = []) {
  if (!dbInstance || !Array.isArray(deletedRecords) || deletedRecords.length === 0) {
    return { success: true, count: 0 };
  }

  let count = 0;
  const tx = dbInstance.transaction(() => {
    for (const del of deletedRecords) {
      if (del && (del.recordId || del.id)) {
        const rId = del.recordId || del.id;
        const tName = del.tableName || del.module || '';
        const table = MODULE_TO_TABLE[tName] || tName;
        if (table) {
          try {
            const res = dbInstance.prepare(`DELETE FROM ${table} WHERE id = ?`).run(rId);
            count += res.changes;
          } catch {}
        }
      }
    }
  });

  try {
    tx();
    return { success: true, count };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

function getClinicLanguage() {
  try {
    if (!dbInstance) return 'fr';
    const settingsRow = dbInstance.prepare("SELECT value FROM settings WHERE key = 'clinic_settings'").get();
    if (settingsRow && settingsRow.value) {
      const parsed = JSON.parse(settingsRow.value);
      if (parsed && parsed.language === 'ar') return 'ar';
    }
  } catch {}
  return 'fr';
}

function ensurePendingSyncQueueTable() {
  if (!dbInstance) return;
  try {
    dbInstance.exec(`
      CREATE TABLE IF NOT EXISTS pending_sync_queue (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        table_name TEXT,
        record_id TEXT,
        payload TEXT,
        base_version INTEGER,
        created_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        clinic_id TEXT,
        actor_member_id TEXT,
        actor_role TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        op_fingerprint TEXT,
        rejected_reason TEXT,
        updated_at TEXT
      );
    `);
    const psqCols = dbInstance.prepare('PRAGMA table_info(pending_sync_queue)').all().map((c) => c.name);
    if (!psqCols.includes('clinic_id')) dbInstance.exec('ALTER TABLE pending_sync_queue ADD COLUMN clinic_id TEXT;');
    if (!psqCols.includes('actor_member_id')) dbInstance.exec('ALTER TABLE pending_sync_queue ADD COLUMN actor_member_id TEXT;');
    if (!psqCols.includes('actor_role')) dbInstance.exec('ALTER TABLE pending_sync_queue ADD COLUMN actor_role TEXT;');
    if (!psqCols.includes('status')) dbInstance.exec("ALTER TABLE pending_sync_queue ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';");
    if (!psqCols.includes('op_fingerprint')) dbInstance.exec('ALTER TABLE pending_sync_queue ADD COLUMN op_fingerprint TEXT;');
    if (!psqCols.includes('rejected_reason')) dbInstance.exec('ALTER TABLE pending_sync_queue ADD COLUMN rejected_reason TEXT;');
    if (!psqCols.includes('updated_at')) dbInstance.exec('ALTER TABLE pending_sync_queue ADD COLUMN updated_at TEXT;');
    dbInstance.exec(`
      CREATE INDEX IF NOT EXISTS idx_psq_created ON pending_sync_queue(created_at);
      CREATE INDEX IF NOT EXISTS idx_psq_status_actor ON pending_sync_queue(status, clinic_id, actor_member_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_psq_fingerprint ON pending_sync_queue(op_fingerprint);
    `);
  } catch {}
}

function normalizeQueueAttr(val) {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  return String(val).trim();
}

function buildPendingSyncFingerprint(item = {}) {
  if (item.opFingerprint) return String(item.opFingerprint);
  const action = item.action || 'sync_up';
  const clinicId = normalizeQueueAttr(item.clinicId) || '';
  const actorId = normalizeQueueAttr(item.actorMemberId) || '';
  if (action === 'sync_up') {
    return `sync_up:${clinicId}:${actorId}`;
  }
  if (action === 'delete_record') {
    return `delete:${clinicId}:${actorId}:${item.tableName || ''}:${item.recordId || ''}`;
  }
  return `${action}:${clinicId}:${actorId}:${item.tableName || ''}:${item.recordId || ''}`;
}

function enqueuePendingSync(item = {}) {
  if (!dbInstance) return { success: false, error: 'Database not initialized' };
  try {
    ensurePendingSyncQueueTable();
    const action = item.action || 'sync_up';
    const now = new Date().toISOString();
    const serializedPayload = item.payload !== undefined ? JSON.stringify(item.payload) : null;
    const clinicId = normalizeQueueAttr(item.clinicId);
    const actorMemberId = normalizeQueueAttr(item.actorMemberId);
    const actorRole = normalizeQueueAttr(item.actorRole);
    const status = item.status === 'rejected' ? 'rejected' : 'pending';
    const opFingerprint = buildPendingSyncFingerprint({
      ...item,
      action,
      clinicId,
      actorMemberId,
    });

    if (action === 'sync_up' && status === 'pending') {
      const existing = dbInstance
        .prepare(
          `SELECT id FROM pending_sync_queue
           WHERE action = 'sync_up'
             AND COALESCE(status, 'pending') = 'pending'
             AND COALESCE(clinic_id, '') = COALESCE(?, '')
             AND COALESCE(actor_member_id, '') = COALESCE(?, '')
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(clinicId, actorMemberId);
      if (existing) {
        dbInstance
          .prepare(
            `UPDATE pending_sync_queue
             SET payload = ?,
                 base_version = COALESCE(?, base_version),
                 actor_role = COALESCE(?, actor_role),
                 op_fingerprint = ?,
                 created_at = ?,
                 updated_at = ?,
                 last_error = ?
             WHERE id = ?`
          )
          .run(
            serializedPayload,
            item.baseVersion ?? null,
            actorRole,
            opFingerprint,
            now,
            now,
            item.lastError || null,
            existing.id
          );
        return { success: true, id: existing.id };
      }
    }

    if (action === 'delete_record' && status === 'pending' && item.recordId) {
      const existingDel = dbInstance
        .prepare(
          `SELECT id FROM pending_sync_queue
           WHERE action = 'delete_record'
             AND COALESCE(status, 'pending') = 'pending'
             AND COALESCE(table_name, '') = COALESCE(?, '')
             AND COALESCE(record_id, '') = COALESCE(?, '')
             AND COALESCE(clinic_id, '') = COALESCE(?, '')
             AND COALESCE(actor_member_id, '') = COALESCE(?, '')
           LIMIT 1`
        )
        .get(item.tableName || null, item.recordId || null, clinicId, actorMemberId);
      if (existingDel) {
        dbInstance
          .prepare(
            `UPDATE pending_sync_queue
             SET actor_role = COALESCE(?, actor_role),
                 op_fingerprint = ?,
                 updated_at = ?,
                 last_error = ?
             WHERE id = ?`
          )
          .run(actorRole, opFingerprint, now, item.lastError || null, existingDel.id);
        return { success: true, id: existingDel.id, deduplicated: true };
      }
    }

    const id = item.id || `psq-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    dbInstance
      .prepare(
        `INSERT INTO pending_sync_queue (
          id, action, table_name, record_id, payload, base_version, created_at, attempts, last_error,
          clinic_id, actor_member_id, actor_role, status, op_fingerprint, rejected_reason, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        action,
        item.tableName || null,
        item.recordId || null,
        serializedPayload,
        item.baseVersion ?? null,
        now,
        item.attempts || 0,
        item.lastError || null,
        clinicId,
        actorMemberId,
        actorRole,
        status,
        opFingerprint,
        item.rejectedReason || null,
        now
      );
    return { success: true, id };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function mapPendingSyncRow(r) {
  let parsedPayload = null;
  try {
    if (r.payload) parsedPayload = JSON.parse(r.payload);
  } catch {}
  return {
    id: r.id,
    action: r.action,
    tableName: r.table_name || null,
    recordId: r.record_id || null,
    payload: parsedPayload,
    baseVersion: r.base_version ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at || r.created_at,
    attempts: r.attempts || 0,
    lastError: r.last_error || null,
    clinicId: r.clinic_id || null,
    actorMemberId: r.actor_member_id || null,
    actorRole: r.actor_role || null,
    status: r.status || 'pending',
    opFingerprint: r.op_fingerprint || null,
    rejectedReason: r.rejected_reason || null,
  };
}

function getPendingSyncQueue(filter = {}) {
  if (!dbInstance) return [];
  try {
    ensurePendingSyncQueueTable();
    const clauses = [];
    const params = [];
    if (filter && filter.status && filter.status !== 'all') {
      clauses.push("COALESCE(status, 'pending') = ?");
      params.push(filter.status);
    } else if (!filter || filter.status === undefined) {
      // Preserve backward-compatible default: active pending items only
      clauses.push("COALESCE(status, 'pending') = 'pending'");
    }
    if (filter && filter.clinicId) {
      clauses.push('(clinic_id IS NULL OR clinic_id = ?)');
      params.push(filter.clinicId);
    }
    if (filter && filter.actorMemberId) {
      clauses.push('(actor_member_id IS NULL OR actor_member_id = ?)');
      params.push(filter.actorMemberId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = dbInstance
      .prepare(`SELECT * FROM pending_sync_queue ${whereSql} ORDER BY created_at ASC`)
      .all(...params);
    return rows.map(mapPendingSyncRow);
  } catch {
    return [];
  }
}

function getAllPendingSyncEntries() {
  return getPendingSyncQueue({ status: 'all' });
}

function hasForeignPendingSync(clinicId, actorMemberId) {
  if (!dbInstance) return false;
  try {
    ensurePendingSyncQueueTable();
    const pendingRows = dbInstance
      .prepare("SELECT clinic_id, actor_member_id FROM pending_sync_queue WHERE COALESCE(status, 'pending') = 'pending'")
      .all();
    const normClinic = normalizeQueueAttr(clinicId);
    const normActor = normalizeQueueAttr(actorMemberId);
    return pendingRows.some((r) => {
      if (r.clinic_id && normClinic && r.clinic_id !== normClinic) return true;
      if (r.actor_member_id && normActor && r.actor_member_id !== normActor) return true;
      return false;
    });
  } catch {
    return false;
  }
}

function getPendingSyncSummary(clinicId = null, actorMemberId = null) {
  const all = getAllPendingSyncEntries();
  const pending = all.filter((i) => i.status !== 'rejected');
  const rejected = all.filter((i) => i.status === 'rejected');
  const hasForeignPending = hasForeignPendingSync(clinicId, actorMemberId);
  return {
    pendingCount: pending.length,
    rejectedCount: rejected.length,
    hasForeignPending,
    pendingItems: pending,
    rejectedItems: rejected,
  };
}

function removePendingSyncItem(id) {
  if (!dbInstance || !id) return { success: false };
  try {
    ensurePendingSyncQueueTable();
    dbInstance.prepare('DELETE FROM pending_sync_queue WHERE id = ?').run(id);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function dismissRejectedSyncItem(id) {
  return removePendingSyncItem(id);
}

function markPendingSyncAttempt(id, lastError = null) {
  if (!dbInstance || !id) return { success: false };
  try {
    ensurePendingSyncQueueTable();
    const now = new Date().toISOString();
    dbInstance
      .prepare('UPDATE pending_sync_queue SET attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?')
      .run(lastError || null, now, id);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function markPendingSyncRejected(id, rejectedReason = 'Rejeté par le serveur.') {
  if (!dbInstance || !id) return { success: false };
  try {
    ensurePendingSyncQueueTable();
    const now = new Date().toISOString();
    dbInstance
      .prepare(
        `UPDATE pending_sync_queue
         SET status = 'rejected',
             rejected_reason = ?,
             last_error = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(String(rejectedReason || 'Rejeté par le serveur.'), String(rejectedReason || 'Rejeté par le serveur.'), now, id);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function clearPendingSyncQueue() {
  if (!dbInstance) return { success: false };
  try {
    ensurePendingSyncQueueTable();
    dbInstance.prepare('DELETE FROM pending_sync_queue').run();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function ensureOfflineMemberCredentialsTable() {
  if (!dbInstance) return;
  try {
    dbInstance.exec(`
      CREATE TABLE IF NOT EXISTS offline_member_credentials (
        clinic_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        username TEXT NOT NULL,
        display_name TEXT,
        role TEXT NOT NULL,
        permissions_json TEXT,
        custom_permissions_json TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        must_change_password INTEGER NOT NULL DEFAULT 0,
        password_verifier_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        device_id TEXT NOT NULL,
        last_online_auth_at TEXT NOT NULL,
        offline_expires_at TEXT NOT NULL,
        encrypted_envelope TEXT NOT NULL,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        last_failed_at TEXT,
        locked_until TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (clinic_id, member_id)
      );
      CREATE INDEX IF NOT EXISTS idx_omc_clinic_username ON offline_member_credentials(clinic_id, username);
      CREATE INDEX IF NOT EXISTS idx_omc_device ON offline_member_credentials(device_id);
      CREATE INDEX IF NOT EXISTS idx_omc_expires ON offline_member_credentials(offline_expires_at);
    `);
  } catch {}
}

function mapOfflineCredentialRow(row) {
  if (!row) return null;
  return {
    clinicId: row.clinic_id,
    memberId: row.member_id,
    username: row.username,
    displayName: row.display_name || null,
    role: row.role,
    permissionsJson: row.permissions_json || null,
    customPermissionsJson: row.custom_permissions_json || null,
    isActive: row.is_active === 1,
    mustChangePassword: row.must_change_password === 1,
    passwordVerifierHash: row.password_verifier_hash,
    salt: row.salt,
    deviceId: row.device_id,
    lastOnlineAuthAt: row.last_online_auth_at,
    offlineExpiresAt: row.offline_expires_at,
    encryptedEnvelope: row.encrypted_envelope,
    failedAttempts: Number(row.failed_attempts || 0),
    lastFailedAt: row.last_failed_at || null,
    lockedUntil: row.locked_until || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function upsertOfflineMemberCredential(record) {
  if (!dbInstance || !record) return { success: false, error: 'Database not initialized' };
  const clinicId = String(record.clinicId || '').trim();
  const memberId = String(record.memberId || '').trim();
  const username = String(record.username || '').trim().toLowerCase();
  if (!clinicId || !memberId || !username) {
    return { success: false, error: 'Missing required offline credential identifiers.' };
  }
  try {
    ensureOfflineMemberCredentialsTable();
    const nowIso = record.updatedAt || new Date().toISOString();
    const existing = dbInstance
      .prepare('SELECT created_at FROM offline_member_credentials WHERE clinic_id = ? AND member_id = ?')
      .get(clinicId, memberId);
    const createdAt = existing?.created_at || record.createdAt || nowIso;

    dbInstance
      .prepare(`
        INSERT INTO offline_member_credentials (
          clinic_id, member_id, username, display_name, role,
          permissions_json, custom_permissions_json, is_active, must_change_password,
          password_verifier_hash, salt, device_id, last_online_auth_at,
          offline_expires_at, encrypted_envelope, failed_attempts,
          last_failed_at, locked_until, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(clinic_id, member_id) DO UPDATE SET
          username = excluded.username,
          display_name = excluded.display_name,
          role = excluded.role,
          permissions_json = excluded.permissions_json,
          custom_permissions_json = excluded.custom_permissions_json,
          is_active = excluded.is_active,
          must_change_password = excluded.must_change_password,
          password_verifier_hash = excluded.password_verifier_hash,
          salt = excluded.salt,
          device_id = excluded.device_id,
          last_online_auth_at = excluded.last_online_auth_at,
          offline_expires_at = excluded.offline_expires_at,
          encrypted_envelope = excluded.encrypted_envelope,
          failed_attempts = excluded.failed_attempts,
          last_failed_at = excluded.last_failed_at,
          locked_until = excluded.locked_until,
          updated_at = excluded.updated_at
      `)
      .run(
        clinicId,
        memberId,
        username,
        record.displayName || null,
        record.role || 'SECRETARY',
        record.permissionsJson || null,
        record.customPermissionsJson || null,
        record.isActive === false ? 0 : 1,
        record.mustChangePassword ? 1 : 0,
        String(record.passwordVerifierHash || ''),
        String(record.salt || ''),
        String(record.deviceId || ''),
        String(record.lastOnlineAuthAt || nowIso),
        String(record.offlineExpiresAt || nowIso),
        String(record.encryptedEnvelope || ''),
        Number(record.failedAttempts || 0),
        record.lastFailedAt || null,
        record.lockedUntil || null,
        createdAt,
        nowIso
      );
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function getOfflineMemberCredentialByUsername(clinicId, username) {
  if (!dbInstance) return null;
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanClinic = clinicId ? String(clinicId).trim() : null;
  if (!cleanUser) return null;
  try {
    ensureOfflineMemberCredentialsTable();
    let row = null;
    if (cleanClinic) {
      row = dbInstance
        .prepare(
          'SELECT * FROM offline_member_credentials WHERE clinic_id = ? AND LOWER(username) = ? LIMIT 1'
        )
        .get(cleanClinic, cleanUser);
    } else {
      const rows = dbInstance
        .prepare('SELECT * FROM offline_member_credentials WHERE LOWER(username) = ?')
        .all(cleanUser);
      if (rows.length === 1) row = rows[0];
    }
    return mapOfflineCredentialRow(row);
  } catch {
    return null;
  }
}

function getOfflineMemberCredentialByMemberId(clinicId, memberId) {
  if (!dbInstance || !memberId) return null;
  const cleanMember = String(memberId).trim();
  const cleanClinic = clinicId ? String(clinicId).trim() : null;
  try {
    ensureOfflineMemberCredentialsTable();
    let row = null;
    if (cleanClinic) {
      row = dbInstance
        .prepare('SELECT * FROM offline_member_credentials WHERE clinic_id = ? AND member_id = ? LIMIT 1')
        .get(cleanClinic, cleanMember);
    } else {
      const rows = dbInstance
        .prepare('SELECT * FROM offline_member_credentials WHERE member_id = ?')
        .all(cleanMember);
      if (rows.length === 1) row = rows[0];
    }
    return mapOfflineCredentialRow(row);
  } catch {
    return null;
  }
}

function listOfflineMemberCredentials(clinicId = null) {
  if (!dbInstance) return [];
  try {
    ensureOfflineMemberCredentialsTable();
    const rows = clinicId
      ? dbInstance
          .prepare('SELECT * FROM offline_member_credentials WHERE clinic_id = ? ORDER BY updated_at DESC')
          .all(String(clinicId).trim())
      : dbInstance
          .prepare('SELECT * FROM offline_member_credentials ORDER BY updated_at DESC')
          .all();
    return rows.map(mapOfflineCredentialRow);
  } catch {
    return [];
  }
}

function updateOfflineMemberAuthMetadata(clinicId, memberId, patch = {}) {
  if (!dbInstance || !clinicId || !memberId) return { success: false };
  try {
    ensureOfflineMemberCredentialsTable();
    const existing = getOfflineMemberCredentialByMemberId(clinicId, memberId);
    if (!existing) return { success: false, error: 'Offline credential not found' };

    const nextDisplayName = patch.displayName !== undefined ? patch.displayName : existing.displayName;
    const nextRole = patch.role !== undefined ? patch.role : existing.role;
    const nextPermissionsJson =
      patch.permissionsJson !== undefined ? patch.permissionsJson : existing.permissionsJson;
    const nextCustomPermissionsJson =
      patch.customPermissionsJson !== undefined ? patch.customPermissionsJson : existing.customPermissionsJson;
    const nextIsActive = patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.isActive ? 1 : 0;
    const nextMustChange =
      patch.mustChangePassword !== undefined
        ? patch.mustChangePassword
          ? 1
          : 0
        : existing.mustChangePassword
        ? 1
        : 0;
    const nextEnvelope =
      patch.encryptedEnvelope !== undefined ? patch.encryptedEnvelope : existing.encryptedEnvelope;
    const nextOfflineExpiresAt =
      patch.offlineExpiresAt !== undefined ? patch.offlineExpiresAt : existing.offlineExpiresAt;
    const nowIso = patch.updatedAt || new Date().toISOString();

    dbInstance
      .prepare(`
        UPDATE offline_member_credentials
        SET display_name = ?,
            role = ?,
            permissions_json = ?,
            custom_permissions_json = ?,
            is_active = ?,
            must_change_password = ?,
            encrypted_envelope = ?,
            offline_expires_at = ?,
            updated_at = ?
        WHERE clinic_id = ? AND member_id = ?
      `)
      .run(
        nextDisplayName || null,
        nextRole,
        nextPermissionsJson || null,
        nextCustomPermissionsJson || null,
        nextIsActive,
        nextMustChange,
        nextEnvelope,
        nextOfflineExpiresAt,
        nowIso,
        String(clinicId).trim(),
        String(memberId).trim()
      );
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function recordOfflineAuthFailure(clinicId, memberId, options = {}) {
  if (!dbInstance || !clinicId || !memberId) return { failedAttempts: 0, lockedUntil: null };
  const maxAttempts = Number(options.maxAttempts || 5);
  const lockoutMs = Number(options.lockoutMs || 15 * 60 * 1000);
  const nowMs = Number(options.nowMs ?? Date.now());
  const nowIso = new Date(nowMs).toISOString();
  try {
    ensureOfflineMemberCredentialsTable();
    const row = dbInstance
      .prepare('SELECT failed_attempts, locked_until FROM offline_member_credentials WHERE clinic_id = ? AND member_id = ?')
      .get(String(clinicId).trim(), String(memberId).trim());
    if (!row) return { failedAttempts: 0, lockedUntil: null };

    // If a prior lockout already expired, reset attempt counter cleanly before recording this failure
    const prevLockedUntilMs = row.locked_until ? Date.parse(row.locked_until) : NaN;
    const baseAttempts =
      Number.isFinite(prevLockedUntilMs) && prevLockedUntilMs <= nowMs
        ? 0
        : Number(row.failed_attempts || 0);

    const nextAttempts = baseAttempts + 1;
    const lockedUntil = nextAttempts >= maxAttempts ? new Date(nowMs + lockoutMs).toISOString() : null;

    dbInstance
      .prepare(`
        UPDATE offline_member_credentials
        SET failed_attempts = ?,
            last_failed_at = ?,
            locked_until = ?,
            updated_at = ?
        WHERE clinic_id = ? AND member_id = ?
      `)
      .run(nextAttempts, nowIso, lockedUntil, nowIso, String(clinicId).trim(), String(memberId).trim());

    return { failedAttempts: nextAttempts, lockedUntil };
  } catch {
    return { failedAttempts: 0, lockedUntil: null };
  }
}

function resetOfflineAuthFailures(clinicId, memberId, nowMs = Date.now()) {
  if (!dbInstance || !clinicId || !memberId) return { success: false };
  try {
    ensureOfflineMemberCredentialsTable();
    const nowIso = new Date(Number(nowMs)).toISOString();
    dbInstance
      .prepare(`
        UPDATE offline_member_credentials
        SET failed_attempts = 0,
            last_failed_at = NULL,
            locked_until = NULL,
            updated_at = ?
        WHERE clinic_id = ? AND member_id = ?
      `)
      .run(nowIso, String(clinicId).trim(), String(memberId).trim());
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function deleteOfflineMemberCredential(clinicId, memberId) {
  if (!dbInstance || !memberId) return { success: false };
  try {
    ensureOfflineMemberCredentialsTable();
    if (clinicId) {
      dbInstance
        .prepare('DELETE FROM offline_member_credentials WHERE clinic_id = ? AND member_id = ?')
        .run(String(clinicId).trim(), String(memberId).trim());
    } else {
      dbInstance
        .prepare('DELETE FROM offline_member_credentials WHERE member_id = ?')
        .run(String(memberId).trim());
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function deleteOfflineMemberCredentialByUsername(clinicId, username) {
  if (!dbInstance || !username) return { success: false };
  const cleanUser = String(username).trim().toLowerCase();
  try {
    ensureOfflineMemberCredentialsTable();
    if (clinicId) {
      dbInstance
        .prepare('DELETE FROM offline_member_credentials WHERE clinic_id = ? AND LOWER(username) = ?')
        .run(String(clinicId).trim(), cleanUser);
    } else {
      dbInstance
        .prepare('DELETE FROM offline_member_credentials WHERE LOWER(username) = ?')
        .run(cleanUser);
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function clearOfflineMemberCredentials(clinicId = null) {
  if (!dbInstance) return { success: false };
  try {
    ensureOfflineMemberCredentialsTable();
    if (clinicId) {
      dbInstance.prepare('DELETE FROM offline_member_credentials WHERE clinic_id = ?').run(String(clinicId).trim());
    } else {
      dbInstance.prepare('DELETE FROM offline_member_credentials').run();
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function getHydratedLocalClinic(licenseKey = null, clinicId = null) {
  if (!dbInstance) return null;
  try {
    let clinicRow = null;
    if (clinicId) {
      clinicRow = dbInstance.prepare('SELECT * FROM clinics WHERE id = ? LIMIT 1').get(String(clinicId).trim());
    }
    if (!clinicRow && licenseKey) {
      clinicRow = dbInstance
        .prepare('SELECT * FROM clinics WHERE UPPER(license_key) = ? LIMIT 1')
        .get(String(licenseKey).trim().toUpperCase());
    }
    if (!clinicRow) {
      clinicRow = dbInstance.prepare('SELECT * FROM clinics LIMIT 1').get();
    }
    if (!clinicRow) return null;
    const userCountRow = dbInstance.prepare('SELECT COUNT(*) as c FROM users').get();
    if (!userCountRow || Number(userCountRow.c || 0) <= 0) return null;
    let parsedData = {};
    try {
      parsedData = JSON.parse(clinicRow.data || '{}');
    } catch {}
    return {
      ...parsedData,
      id: clinicRow.id,
      licenseKey: clinicRow.license_key,
      clinicName: clinicRow.clinic_name,
      doctorName: clinicRow.doctor_name,
      ownerAdminId: clinicRow.owner_admin_id,
    };
  } catch {
    return null;
  }
}

/**
 * Safely closes, deletes, and reinitializes ONLY the active SQLite clinic database.
 * Removes WAL/SHM/journal sidecar files, runs all migrations (including medicine_catalogue),
 * verifies integrity_check === 'ok', and ensures pending_sync_queue and clinic tables are empty.
 * Never touches backups, license-config.json, central-backend-config.json, or scanner identity.
 */
function resetActiveClinicDatabase() {
  if (!DatabaseConstructor) {
    return {
      success: false,
      error: "Le module SQLite (better-sqlite3) n'est pas disponible.",
    };
  }

  const targetDbPath = currentDbPath || (dbInstance && dbInstance.name) || null;
  if (!targetDbPath) {
    return {
      success: false,
      error: 'Chemin de base de données SQLite actif introuvable.',
    };
  }

  try {
    if (dbInstance) {
      try {
        dbInstance.pragma('wal_checkpoint(TRUNCATE)');
      } catch {}
      try {
        dbInstance.close();
      } catch (closeErr) {
        return {
          success: false,
          isSqliteCloseError: true,
          error: `Impossible de fermer proprement la base SQLite active avant réinitialisation: ${closeErr?.message || String(closeErr)}`,
        };
      }
      dbInstance = null;
    }

    rawRecoveryPayload = null;

    const sidecarPaths = [
      targetDbPath,
      `${targetDbPath}-wal`,
      `${targetDbPath}-shm`,
      `${targetDbPath}-journal`,
    ];

    for (const filePath of sidecarPaths) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    initCleanDatabaseFile(targetDbPath);

    const reinitRes = initDatabase(targetDbPath);
    if (!reinitRes || !reinitRes.success || !dbInstance) {
      return {
        success: false,
        error: reinitRes?.error || 'Échec de réinitialisation de la base SQLite.',
      };
    }

    ensurePendingSyncQueueTable();
    dbInstance.prepare('DELETE FROM pending_sync_queue').run();

    const integrity = dbInstance.pragma('integrity_check');
    if (!integrity || integrity[0]?.integrity_check !== 'ok') {
      return {
        success: false,
        error: `Échec de vérification d'intégrité SQLite: ${JSON.stringify(integrity)}`,
      };
    }

    return {
      success: true,
      dbPath: targetDbPath,
      isEmpty: isDatabaseEmpty(dbInstance),
    };
  } catch (err) {
    console.error('[Database] resetActiveClinicDatabase error:', err);
    return {
      success: false,
      error: `Impossible de réinitialiser la base SQLite locale: ${err?.message || String(err)}`,
    };
  }
}

/**
 * Recursively collects files in a directory for local clinic reset backup.
 */
function collectDirectoryFilesRecursive(rootDir, currentDir = rootDir) {
  const results = [];
  if (!rootDir || !fs.existsSync(currentDir)) return results;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectDirectoryFilesRecursive(rootDir, fullPath));
    } else if (entry.isFile()) {
      const relativePath = path.relative(rootDir, fullPath);
      const contentBase64 = fs.readFileSync(fullPath).toString('base64');
      results.push({
        relativePath,
        size: fs.statSync(fullPath).size,
        contentBase64,
      });
    }
  }
  return results;
}

/**
 * Creates a complete, verified local backup of the active SQLite clinic database,
 * pending sync metadata, bound clinic/device records, and local clinic asset folders
 * inside the local `backups` directory before performing a local clinic profile reset.
 * Never uploads anything to Supabase.
 */
function createLocalClinicResetBackup(options = {}) {
  try {
    if (options && options.simulateBackupFailure === true) {
      return {
        success: false,
        isBackupError: true,
        error: 'Échec simulé de la création de la sauvegarde locale avant réinitialisation.',
      };
    }

    const targetDbPath = currentDbPath || (dbInstance && dbInstance.name) || null;
    const baseUserDataDir =
      options.userDataDir ||
      (targetDbPath ? path.dirname(targetDbPath) : null);

    if (!baseUserDataDir) {
      return {
        success: false,
        isBackupError: true,
        error: 'Répertoire de données locales introuvable pour la sauvegarde de sécurité.',
      };
    }

    const backupDir = options.backupDir || path.join(baseUserDataDir, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });

    // Ensure backupDir is writable
    const stat = fs.statSync(backupDir);
    if (!stat.isDirectory()) {
      return {
        success: false,
        isBackupError: true,
        error: 'Le chemin de sauvegarde local est invalide.',
      };
    }

    if (dbInstance) {
      try {
        dbInstance.pragma('wal_checkpoint(TRUNCATE)');
      } catch (ckptErr) {
        return {
          success: false,
          isBackupError: true,
          error: `Impossible de consolider le journal WAL SQLite avant la sauvegarde: ${ckptErr?.message || String(ckptErr)}`,
        };
      }
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const nonce = Math.random().toString(36).slice(2, 8);
    const prefix = `local-clinic-reset-${stamp}-${nonce}`;
    const sqliteBackupPath = path.join(backupDir, `${prefix}.sqlite`);
    const jsonBackupPath = path.join(backupDir, `${prefix}.json`);
    const assetsBackupDir = path.join(backupDir, `${prefix}-assets`);

    if (targetDbPath && fs.existsSync(targetDbPath)) {
      fs.copyFileSync(targetDbPath, sqliteBackupPath);
      const sqliteStat = fs.statSync(sqliteBackupPath);
      if (!sqliteStat || sqliteStat.size <= 0) {
        return {
          success: false,
          isBackupError: true,
          error: 'Le fichier de sauvegarde SQLite généré est vide.',
        };
      }
    }

    const dbSnapshotRes = dbInstance ? getDatabase() : { success: true, data: buildDefaultDatabaseObject() };
    if (!dbSnapshotRes || !dbSnapshotRes.success || !dbSnapshotRes.data) {
      return {
        success: false,
        isBackupError: true,
        error: dbSnapshotRes?.error || 'Impossible de lire les données locales pour la sauvegarde.',
      };
    }

    let clinicsRows = [];
    let devicesRows = [];
    let centralSyncVersion = null;
    let pendingSyncQueue = [];

    if (dbInstance) {
      try {
        clinicsRows = dbInstance.prepare('SELECT * FROM clinics ORDER BY updated_at DESC').all();
      } catch {}
      try {
        devicesRows = dbInstance.prepare('SELECT * FROM devices ORDER BY last_activity_at DESC').all();
      } catch {}
      try {
        const verRow = dbInstance.prepare("SELECT value FROM settings WHERE key = 'central_sync_version'").get();
        if (verRow && verRow.value != null) {
          centralSyncVersion = verRow.value;
        }
      } catch {}
      try {
        pendingSyncQueue = getPendingSyncQueue();
      } catch {}
    }

    const assetDirectories = ['branding', 'product-images'];
    const backedUpAssets = {};
    for (const dirName of assetDirectories) {
      const sourceDir = path.join(baseUserDataDir, dirName);
      if (fs.existsSync(sourceDir)) {
        const files = collectDirectoryFilesRecursive(sourceDir);
        backedUpAssets[dirName] = files;
        for (const fileEntry of files) {
          const destFile = path.join(assetsBackupDir, dirName, fileEntry.relativePath);
          fs.mkdirSync(path.dirname(destFile), { recursive: true });
          fs.writeFileSync(destFile, Buffer.from(fileEntry.contentBase64, 'base64'));
        }
      } else {
        backedUpAssets[dirName] = [];
      }
    }

    const recoveryPayload = {
      ...dbSnapshotRes.data,
      _localResetBackupMeta: {
        backupType: 'LOCAL_CLINIC_RESET_BACKUP',
        createdAt: new Date().toISOString(),
        deviceId: options.deviceId || null,
        sourceDbPath: targetDbPath,
        sqliteBackupPath: fs.existsSync(sqliteBackupPath) ? sqliteBackupPath : null,
        assetsBackupDir: fs.existsSync(assetsBackupDir) ? assetsBackupDir : null,
        clinics: clinicsRows,
        devices: devicesRows,
        centralSyncVersion,
        pendingSyncQueue,
        assets: backedUpAssets,
      },
    };

    fs.writeFileSync(jsonBackupPath, JSON.stringify(recoveryPayload, null, 2), 'utf8');
    const jsonStat = fs.statSync(jsonBackupPath);
    if (!jsonStat || jsonStat.size <= 0) {
      return {
        success: false,
        isBackupError: true,
        error: 'Le fichier de sauvegarde JSON généré est vide.',
      };
    }

    return {
      success: true,
      backupDir,
      sqliteBackupPath: fs.existsSync(sqliteBackupPath) ? sqliteBackupPath : null,
      jsonBackupPath,
      assetsBackupDir: fs.existsSync(assetsBackupDir) ? assetsBackupDir : null,
      backedUpClinicsCount: clinicsRows.length,
      pendingSyncCount: Array.isArray(pendingSyncQueue) ? pendingSyncQueue.length : 0,
    };
  } catch (err) {
    console.error('[Database] createLocalClinicResetBackup error:', err);
    return {
      success: false,
      isBackupError: true,
      error: `Échec de la sauvegarde locale automatique avant réinitialisation: ${err?.message || String(err)}`,
    };
  }
}

/**
 * Restores a backup created by createLocalClinicResetBackup (either from the .json or .sqlite path),
 * including clinic bindings, pending sync queue, and local clinic assets.
 */
function restoreLocalClinicResetBackup(backupFilePath, options = {}) {
  try {
    if (!backupFilePath || !fs.existsSync(backupFilePath)) {
      return { success: false, error: 'Fichier de sauvegarde introuvable.' };
    }

    const targetDbPath = currentDbPath || (dbInstance && dbInstance.name) || null;
    const baseUserDataDir =
      options.userDataDir ||
      (targetDbPath ? path.dirname(targetDbPath) : null);

    if (backupFilePath.endsWith('.sqlite')) {
      if (!targetDbPath) {
        return { success: false, error: 'Chemin SQLite actif introuvable.' };
      }
      if (dbInstance) {
        try {
          dbInstance.pragma('wal_checkpoint(TRUNCATE)');
        } catch {}
        dbInstance.close();
        dbInstance = null;
      }
      for (const suffix of ['-wal', '-shm', '-journal']) {
        if (fs.existsSync(`${targetDbPath}${suffix}`)) {
          fs.unlinkSync(`${targetDbPath}${suffix}`);
        }
      }
      fs.copyFileSync(backupFilePath, targetDbPath);
      const reinit = initDatabase(targetDbPath);
      if (!reinit || !reinit.success) {
        return { success: false, error: reinit?.error || 'Impossible de rouvrir la base SQLite restaurée.' };
      }
      const companionJson = backupFilePath.replace(/\.sqlite$/i, '.json');
      if (fs.existsSync(companionJson) && baseUserDataDir) {
        try {
          const parsed = JSON.parse(fs.readFileSync(companionJson, 'utf8'));
          const assets = parsed?._localResetBackupMeta?.assets || {};
          for (const [dirName, files] of Object.entries(assets)) {
            if (Array.isArray(files)) {
              for (const fileEntry of files) {
                const destPath = path.join(baseUserDataDir, dirName, fileEntry.relativePath);
                fs.mkdirSync(path.dirname(destPath), { recursive: true });
                fs.writeFileSync(destPath, Buffer.from(fileEntry.contentBase64, 'base64'));
              }
            }
          }
        } catch {}
      }
      return { success: true, data: getDatabase().data };
    }

    const rawJson = fs.readFileSync(backupFilePath, 'utf8');
    const parsed = JSON.parse(rawJson);
    const restoreRes = restoreBackup(rawJson);
    if (!restoreRes.success) {
      return restoreRes;
    }

    const meta = parsed?._localResetBackupMeta;
    if (meta && dbInstance) {
      if (Array.isArray(meta.clinics)) {
        dbInstance.prepare('DELETE FROM clinics').run();
        const insClinic = dbInstance.prepare(`
          INSERT INTO clinics (id, license_key, clinic_name, doctor_name, owner_admin_id, created_at, updated_at, data)
          VALUES (@id, @license_key, @clinic_name, @doctor_name, @owner_admin_id, @created_at, @updated_at, @data)
        `);
        for (const c of meta.clinics) {
          insClinic.run(c);
        }
      }
      if (Array.isArray(meta.devices)) {
        dbInstance.prepare('DELETE FROM devices').run();
        const insDevice = dbInstance.prepare(`
          INSERT INTO devices (id, clinic_id, device_id, user_id, device_name, registered_at, last_activity_at, status, created_at)
          VALUES (@id, @clinic_id, @device_id, @user_id, @device_name, @registered_at, @last_activity_at, @status, @created_at)
        `);
        for (const d of meta.devices) {
          insDevice.run(d);
        }
      }
      if (meta.centralSyncVersion != null) {
        dbInstance
          .prepare(`
            INSERT INTO settings (key, value)
            VALUES ('central_sync_version', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
          `)
          .run(String(meta.centralSyncVersion));
      }
      if (Array.isArray(meta.pendingSyncQueue)) {
        ensurePendingSyncQueueTable();
        dbInstance.prepare('DELETE FROM pending_sync_queue').run();
        const insQueue = dbInstance.prepare(`
          INSERT INTO pending_sync_queue (id, action, table_name, record_id, payload, base_version, created_at, attempts, last_error)
          VALUES (@id, @action, @table_name, @record_id, @payload, @base_version, @created_at, @attempts, @last_error)
        `);
        for (const item of meta.pendingSyncQueue) {
          insQueue.run({
            id: item.id,
            action: item.action || 'sync_up',
            table_name: item.tableName ?? item.table_name ?? null,
            record_id: item.recordId ?? item.record_id ?? null,
            payload: typeof item.payload === 'string' ? item.payload : JSON.stringify(item.payload || {}),
            base_version: item.baseVersion ?? item.base_version ?? null,
            created_at: item.createdAt || item.created_at || new Date().toISOString(),
            attempts: Number(item.attempts ?? item.attemptCount ?? item.attempt_count ?? 0),
            last_error: item.lastError ?? item.last_error ?? null,
          });
        }
      }
      if (meta.assets && baseUserDataDir) {
        for (const [dirName, files] of Object.entries(meta.assets)) {
          if (Array.isArray(files)) {
            for (const fileEntry of files) {
              const destPath = path.join(baseUserDataDir, dirName, fileEntry.relativePath);
              fs.mkdirSync(path.dirname(destPath), { recursive: true });
              fs.writeFileSync(destPath, Buffer.from(fileEntry.contentBase64, 'base64'));
            }
          }
        }
      }
    }

    return { success: true, data: getDatabase().data };
  } catch (err) {
    return {
      success: false,
      error: `Erreur lors de la restauration de la sauvegarde locale: ${err?.message || String(err)}`,
    };
  }
}

module.exports = {
  initDatabase,
  getDatabase,
  saveDatabase,
  exportBackup,
  restoreBackup,
  getDatabaseHealth,
  getDatabasePaths,
  handleFirstRunMigration,
  getDbInstance,
  getClinicLanguage,
  searchMedicineCatalogue,
  getMedicineCatalogueStats,
  importCustomMedicineCatalogue,
  importNationalCatalogueFromDisk,
  canPermanentlyDeleteRecord,
  archiveRecord,
  restoreRecord,
  permanentlyDeleteRecord,
  getArchivedRecords,
  getClinicByLicenseKey,
  saveClinicRecord,
  getClinicDevices,
  upsertClinicDevice,
  revokeClinicDevice,
  isDeviceRevoked,
  deleteLocalRecord,
  purgeRecordsFromLocalDb,
  enqueuePendingSync,
  getPendingSyncQueue,
  getAllPendingSyncEntries,
  hasForeignPendingSync,
  getPendingSyncSummary,
  removePendingSyncItem,
  dismissRejectedSyncItem,
  markPendingSyncAttempt,
  markPendingSyncRejected,
  clearPendingSyncQueue,
  ensureOfflineMemberCredentialsTable,
  upsertOfflineMemberCredential,
  getOfflineMemberCredentialByUsername,
  getOfflineMemberCredentialByMemberId,
  listOfflineMemberCredentials,
  updateOfflineMemberAuthMetadata,
  recordOfflineAuthFailure,
  resetOfflineAuthFailures,
  deleteOfflineMemberCredential,
  deleteOfflineMemberCredentialByUsername,
  clearOfflineMemberCredentials,
  getHydratedLocalClinic,
  resetActiveClinicDatabase,
  createLocalClinicResetBackup,
  restoreLocalClinicResetBackup,
};
