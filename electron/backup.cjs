/**
 * MediFlow DZ — Encrypted Backup & Recovery Engine
 * AES-256-GCM authenticated encryption with scrypt key derivation and mandatory safety backup verification.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { dialog } = require('electron');
const database = require('./database.cjs');

const BACKUP_MAGIC = 'MEDIFLOW_ENC_V1';

function deriveKey(password, salt) {
  return crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
}

function encryptPayload(jsonString, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12); // 96-bit IV for AES-GCM
  const key = deriveKey(password, salt);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  let encrypted = cipher.update(jsonString, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();

  return {
    magic: BACKUP_MAGIC,
    version: 1,
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: encrypted,
    createdAt: new Date().toISOString(),
  };
}

function isArabicMode() {
  return typeof database.getClinicLanguage === 'function' && database.getClinicLanguage() === 'ar';
}

function decryptPayload(backupPackage, password) {
  const ar = isArabicMode();
  if (!backupPackage || backupPackage.magic !== BACKUP_MAGIC) {
    throw new Error(ar ? 'ملف النسخة الاحتياطية غير صالح أو التنسيق غير متوافق.' : 'Fichier de sauvegarde invalide ou format incompatible.');
  }

  const salt = Buffer.from(backupPackage.salt, 'hex');
  const iv = Buffer.from(backupPackage.iv, 'hex');
  const authTag = Buffer.from(backupPackage.authTag, 'hex');
  const key = deriveKey(password, salt);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(backupPackage.ciphertext, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return JSON.parse(decrypted);
}

async function exportEncryptedBackup(parentWindow, password) {
  const ar = isArabicMode();
  if (!password || password.trim().length < 6) {
    return {
      success: false,
      error: ar
        ? 'يلزم إدخال كلمة مرور حماية من 6 أحرف على الأقل لإنشاء النسخة الاحتياطية.'
        : 'Un mot de passe de protection d\'au moins 6 caractères est requis pour créer la sauvegarde.',
    };
  }

  const getRes = database.getDatabase();
  if (!getRes.success || !getRes.data) {
    return {
      success: false,
      error: getRes.error || (ar ? 'تعذر استخراج بيانات العيادة.' : 'Impossible d\'extraire les données du cabinet.'),
    };
  }

  try {
    const jsonStr = JSON.stringify(getRes.data, null, 2);
    const encryptedPkg = encryptPayload(jsonStr, password);

    const dateStr = new Date().toISOString().slice(0, 10);
    const defaultFilename = `mediflow-sauvegarde-${dateStr}.mediflow-backup`;

    const saveRes = await dialog.showSaveDialog(parentWindow, {
      title: ar ? 'حفظ النسخة الاحتياطية المشفرة للعيادة' : 'Enregistrer la sauvegarde sécurisée du cabinet',
      defaultPath: defaultFilename,
      filters: [
        {
          name: ar ? 'نسخة احتياطية مشفرة MediFlow (*.mediflow-backup)' : 'Sauvegarde Sécurisée MediFlow (*.mediflow-backup)',
          extensions: ['mediflow-backup'],
        },
        {
          name: ar ? 'جميع الملفات (*.*)' : 'Tous les fichiers (*.*)',
          extensions: ['*'],
        },
      ],
    });

    if (saveRes.canceled || !saveRes.filePath) {
      return { success: false, cancelled: true };
    }

    const filePath = saveRes.filePath;
    fs.writeFileSync(filePath, JSON.stringify(encryptedPkg, null, 2), 'utf8');

    if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) {
      return {
        success: false,
        error: ar
          ? 'فشل التحقق: تعذر كتابة ملف النسخة الاحتياطية على القرص.'
          : 'Échec de vérification : le fichier de sauvegarde n\'a pas pu être écrit sur le disque.',
      };
    }

    return { success: true, filePath };
  } catch (err) {
    console.error('[Backup] Export error:', err);
    return {
      success: false,
      error: ar
        ? `خطأ أثناء التصدير: ${err.message || String(err)}`
        : `Erreur lors de l'exportation : ${err.message || String(err)}`,
    };
  }
}

async function createSafetyBackupFile(appInstance, currentDbData) {
  const ar = isArabicMode();
  try {
    const paths = database.getDatabasePaths(appInstance);
    const backupDir = paths.backupDir;
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    const timestamp = Date.now();
    const safetyPath = path.join(backupDir, `safety-backup-${timestamp}.json`);
    fs.writeFileSync(safetyPath, JSON.stringify(currentDbData, null, 2), 'utf8');

    if (!fs.existsSync(safetyPath) || fs.statSync(safetyPath).size === 0) {
      return {
        success: false,
        error: ar ? 'تعذر إنشاء نسخة الأمان الاحتياطية المسبقة.' : 'Impossible de créer la sauvegarde de sécurité préalable.',
      };
    }

    return { success: true, safetyPath };
  } catch (err) {
    return {
      success: false,
      error: ar
        ? `فشل إنشاء نسخة الأمان الاحتياطية: ${err.message}`
        : `Échec de création de la sauvegarde de sécurité : ${err.message}`,
    };
  }
}

async function restoreEncryptedBackup(appInstance, jsonPackageString, password) {
  const ar = isArabicMode();
  if (!password) {
    return { success: false, error: ar ? 'كلمة مرور النسخة الاحتياطية مطلوبة.' : 'Mot de passe de sauvegarde requis.' };
  }

  let packageObj;
  try {
    packageObj = JSON.parse(jsonPackageString);
  } catch {
    return { success: false, error: ar ? 'تنسيق الملف غير صالح.' : 'Format de fichier invalide.' };
  }

  let decryptedDb;
  try {
    decryptedDb = decryptPayload(packageObj, password);
  } catch (err) {
    return {
      success: false,
      error: ar ? 'كلمة المرور غير صحيحة أو ملف النسخة الاحتياطية تالف.' : 'Mot de passe incorrect ou fichier de sauvegarde corrompu.',
    };
  }

  // Verify structure
  if (!decryptedDb || typeof decryptedDb !== 'object' || !Array.isArray(decryptedDb.patients)) {
    return {
      success: false,
      error: ar ? 'بنية البيانات الطبية غير صالحة في ملف النسخة الاحتياطية.' : 'Structure de données médicales invalide dans le fichier de sauvegarde.',
    };
  }

  // Step 1: Extract current data and make a mandatory safety backup file
  const currentRes = database.getDatabase();
  if (currentRes.success && currentRes.data) {
    const safetyRes = await createSafetyBackupFile(appInstance, currentRes.data);
    if (!safetyRes.success) {
      return {
        success: false,
        error: ar
          ? `تم إلغاء الاستعادة لأسباب أمنية. ${safetyRes.error}`
          : `Restauration annulée pour des raisons de sécurité. ${safetyRes.error}`,
      };
    }
  }

  // Step 2: Apply restoration
  const restoreRes = database.restoreBackup(JSON.stringify(decryptedDb));
  if (!restoreRes.success) {
    return {
      success: false,
      error: restoreRes.error || (ar ? 'خطأ أثناء كتابة الاستعادة في SQLite.' : 'Erreur lors de l\'écriture de la restauration dans SQLite.'),
    };
  }

  return { success: true, data: decryptedDb };
}

module.exports = {
  exportEncryptedBackup,
  restoreEncryptedBackup,
};
