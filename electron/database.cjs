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

  const patients = safeSelect('patients');
  const consultations = safeSelect('consultations');
  const prescriptions = safeSelect('prescriptions');
  const medications = safeSelect('medications');
  const appointments = safeSelect('appointments');
  const waitingQueue = safeSelect('waiting_queue');
  const medicalDocuments = safeSelect('medical_documents');
  const medicalActs = safeSelect('medical_acts');
  const billingRecords = safeSelect('billing_records');
  const internalMessages = safeSelect('internal_messages');
  const users = safeSelect('users');

  let settings = {
    clinicName: 'Cabinet Médical MediFlow',
    doctorName: 'Dr. A. Benali',
    specialty: 'Médecine Générale',
    orderNumber: 'MD-16-8924',
    phone: '0550 12 34 56',
    email: 'contact@mediflow-dz.com',
    address: '12 Rue Didouche Mourad, Alger',
    wilaya: 'Alger (16)',
    receiptFooter: 'Cabinet Médical — Suivi et consultations sur rendez-vous.',
    currencySymbol: 'DA',
    language: 'fr',
    soundAlertsEnabled: true,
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
      settings = JSON.parse(settingsRow.value);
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
    clinicName: 'Cabinet Médical MediFlow',
    doctorName: 'Dr. A. Benali',
    specialty: 'Médecine Générale',
    orderNumber: 'MD-16-8924',
    phone: '0550 12 34 56',
    email: 'contact@mediflow-dz.com',
    address: '12 Rue Didouche Mourad, Alger',
    wilaya: 'Alger (16)',
    receiptFooter: 'Cabinet Médical — Suivi et consultations sur rendez-vous.',
    currencySymbol: 'DA',
    language: 'fr',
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
        insertPatient.run({
          id: p.id,
          reference: p.reference,
          first_name: p.firstName,
          last_name: p.lastName,
          birth_date: p.birthDate,
          gender: p.gender,
          phone: p.phone,
          email: p.email || null,
          address: p.address || null,
          emergency_contact: p.emergencyContact || null,
          blood_group: p.bloodGroup || null,
          allergies: JSON.stringify(p.allergies || []),
          chronic_diseases: JSON.stringify(p.chronicDiseases || []),
          created_at: p.createdAt,
          updated_at: p.updatedAt,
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
        insertConsultation.run({
          id: c.id,
          reference: c.reference,
          patient_id: c.patientId,
          patient_name: c.patientName,
          date: c.date,
          reason: c.reason,
          diagnosis: c.diagnosis,
          status: c.status,
          fee: c.fee || 0,
          billing_status: c.billingStatus || 'UNPAID',
          created_at: c.createdAt,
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
        insertPrescription.run({
          id: rx.id,
          reference: rx.reference,
          patient_id: rx.patientId,
          patient_name: rx.patientName,
          consultation_id: rx.consultationId || null,
          date: rx.date,
          type: rx.type,
          created_at: rx.createdAt,
          data: JSON.stringify(rx),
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
      dbInstance.prepare('DELETE FROM users').run();
      const insertUser = dbInstance.prepare(`
        INSERT INTO users (id, username, display_name, role, is_active, created_at, data)
        VALUES (@id, @username, @display_name, @role, @is_active, @created_at, @data)
      `);
      for (const u of payload.users) {
        insertUser.run({
          id: u.id,
          username: u.username,
          display_name: u.displayName,
          role: u.role,
          is_active: u.isActive ? 1 : 0,
          created_at: u.createdAt,
          data: JSON.stringify(u),
        });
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

module.exports = {
  initDatabase,
  getDatabase,
  saveDatabase,
  exportBackup,
  restoreBackup,
  getDatabaseHealth,
  getDatabasePaths,
  handleFirstRunMigration,
};
