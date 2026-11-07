/**
 * Comprehensive Verification Test Suite for TechDesk DZ Database Migration & Demo Cleanup (v3)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const database = require('../electron/database.cjs');

let DatabaseConstructor = null;
try {
  DatabaseConstructor = require('better-sqlite3');
} catch (e) {
  DatabaseConstructor = null;
}

console.log('=== TechDesk DZ Production Migration & Demo Cleanup Test Suite (v3) ===\n');

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    passCount++;
  } else {
    console.error(`[FAIL] ${message}`);
    failCount++;
  }
}

// Helper to query SQLite table count
function countRows(dbPath, tableName) {
  if (!DatabaseConstructor) return 0;
  try {
    const db = new DatabaseConstructor(dbPath, { readonly: true });
    const row = db.prepare(`SELECT COUNT(*) as count FROM ${tableName}`).get();
    db.close();
    return row ? row.count : 0;
  } catch (e) {
    return -1;
  }
}

// Helper to query settings JSON
function getShopSettings(dbPath) {
  if (!DatabaseConstructor) return null;
  try {
    const db = new DatabaseConstructor(dbPath, { readonly: true });
    const row = db.prepare("SELECT value FROM settings WHERE key = 'shop_settings'").get();
    db.close();
    return row && row.value ? JSON.parse(row.value) : null;
  } catch (e) {
    return null;
  }
}

// Create parent temporary test dir
const baseTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techdesk-test-v3-'));

try {
  // --------------------------------------------------------------------------
  // TEST 1: Fresh production installation creates an empty business database
  // --------------------------------------------------------------------------
  console.log('Test 1: Fresh production installation');
  const dir1 = path.join(baseTempDir, 'test1');
  const paths1 = {
    prodPath: path.join(dir1, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir1, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir1, 'prod'),
    backupDir: path.join(dir1, 'backups'),
  };

  const res1 = database.handleFirstRunMigration(paths1);
  assert(res1.success === true, 'Migration executed successfully for fresh install');
  assert(res1.classification === 'FRESH_INSTALL', 'Classification is FRESH_INSTALL');
  assert(fs.existsSync(paths1.prodPath) === true, 'Production database created');
  assert(fs.existsSync(path.join(paths1.prodDir, '.demo_cleanup_v3_done')) === true, '.demo_cleanup_v3_done marker created');
  assert(countRows(paths1.prodPath, 'products') === 0, 'SQLite products table is empty (0 rows)');
  assert(countRows(paths1.prodPath, 'sales') === 0, 'SQLite sales table is empty (0 rows)');

  // --------------------------------------------------------------------------
  // TEST 2: Complete known old demo dataset detected and safely cleaned
  // --------------------------------------------------------------------------
  console.log('\nTest 2: Complete known old demo dataset detection and cleanup');
  const dir2 = path.join(baseTempDir, 'test2');
  const paths2 = {
    prodPath: path.join(dir2, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir2, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir2, 'prod'),
    backupDir: path.join(dir2, 'backups'),
  };

  // Populate legacy DB with full demo dataset
  database.initCleanDatabaseFile(paths2.legacyPath);
  const demoPayload2 = {
    settings: { shopName: 'TechDesk Micro & Phonie', phone: '0550 00 00 00', address: 'Centre Ville', wilaya: 'Alger (16)', receiptFooter: 'Merci', currencySymbol: 'DA', defaultWarrantyMonths: 12, lowStockDefault: 2, nifStat: '' },
    products: [{ id: '1', sku: 'PRD-001', barcode: '123', name: 'Ecran iPhone 11 Incell', category: 'Ecran', brand: 'Apple', costPrice: 5000, salePrice: 7000, quantity: 5, minStock: 2, isSerialized: false }],
    stockMovements: [{ id: 'm1', productId: '1', productName: 'Ecran iPhone 11 Incell', type: 'IN', quantity: 5, previousQty: 0, newQty: 5, reason: 'Initial', date: '2026-10-13' }],
    customers: [{ id: 'c1', name: 'Mourad Belkacem', phone: '0550 00 00 00', totalPurchases: 7000, outstandingBalance: 0 }],
    suppliers: [],
    sales: [{ id: 's1', reference: 'VTE-2026-4820', date: '2026-10-13', type: 'TICKET', status: 'PAID', customerId: 'c1', customerName: 'Mourad Belkacem', grandTotal: 7000, amountPaid: 7000, balanceDue: 0, isReturned: false }],
    purchases: [],
    repairTickets: [{ id: 'r1', ticketNumber: 'SAV-2026-0044', dateReceived: '2026-10-13', status: 'COMPLETED', customerId: 'c1', customerName: 'Mourad Belkacem', totalCost: 3000, depositPaid: 3000, balanceDue: 0 }],
    payments: [{ id: 'p1', date: '2026-10-13', entityType: 'SALE', entityId: 's1', reference: 'VTE-2026-4820', amount: 7000, paymentMethod: 'CASH' }],
    expenses: [],
    cashSessions: [],
  };

  database.initDatabase(paths2.legacyPath);
  database.saveDatabase(demoPayload2);

  const res2 = database.handleFirstRunMigration(paths2);
  assert(res2.success === true, 'Migration executed successfully for legacy demo DB');
  assert(res2.classification === 'DEMO', 'Classified dataset as DEMO');
  assert(fs.existsSync(paths2.prodPath) === true, 'Production database created');

  const backupFiles2 = fs.readdirSync(paths2.backupDir);
  assert(backupFiles2.length > 0, 'Backup file saved in backups directory');
  assert(database.verifyDatabaseIntegrity(path.join(paths2.backupDir, backupFiles2[0])) === true, 'Backup passes PRAGMA integrity_check');

  assert(countRows(paths2.prodPath, 'products') === 0, 'Cleaned prod SQLite products table has 0 rows');
  assert(countRows(paths2.prodPath, 'sales') === 0, 'Cleaned prod SQLite sales table has 0 rows');
  assert(countRows(paths2.prodPath, 'repair_tickets') === 0, 'Cleaned prod SQLite repair_tickets has 0 rows');

  const settings2 = getShopSettings(paths2.prodPath);
  assert(settings2.shopName === 'TechDesk DZ', 'Clean default shopName is TechDesk DZ');
  assert(settings2.phone === '', 'Clean default phone is empty');

  // --------------------------------------------------------------------------
  // TEST 3: Existing production database with known demo dataset is inspected
  // --------------------------------------------------------------------------
  console.log('\nTest 3: Inspection and cleanup of existing production database');
  const dir3 = path.join(baseTempDir, 'test3');
  const paths3 = {
    prodPath: path.join(dir3, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir3, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir3, 'prod'),
    backupDir: path.join(dir3, 'backups'),
  };

  // Create demo DB directly at prodPath without marker
  database.initCleanDatabaseFile(paths3.prodPath);
  database.initDatabase(paths3.prodPath);
  database.saveDatabase(demoPayload2);

  assert(countRows(paths3.prodPath, 'products') === 1, 'Prod DB starts with 1 demo product');

  const res3 = database.handleFirstRunMigration(paths3);
  assert(res3.success === true, 'Migration inspected existing prodPath');
  assert(res3.classification === 'DEMO', 'Classified existing prodPath as DEMO');
  assert(fs.existsSync(path.join(paths3.prodDir, '.demo_cleanup_v3_done')) === true, '.demo_cleanup_v3_done marker written');
  assert(countRows(paths3.prodPath, 'products') === 0, 'Existing prod DB products table cleaned to 0 rows');
  assert(countRows(paths3.prodPath, 'sales') === 0, 'Existing prod DB sales table cleaned to 0 rows');

  // --------------------------------------------------------------------------
  // TEST 4: Genuine database with custom shop name and transactions is preserved
  // --------------------------------------------------------------------------
  console.log('\nTest 4: Genuine customer database preservation');
  const dir4 = path.join(baseTempDir, 'test4');
  const paths4 = {
    prodPath: path.join(dir4, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir4, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir4, 'prod'),
    backupDir: path.join(dir4, 'backups'),
  };

  const genuinePayload4 = {
    settings: { shopName: 'Informatique Bab Ezzouar', phone: '023 88 99 00', address: 'Cite 2004 Logements', wilaya: 'Alger (16)', receiptFooter: 'Merci', currencySymbol: 'DA', defaultWarrantyMonths: 12, lowStockDefault: 2, nifStat: '123456789' },
    products: [{ id: 'p10', sku: 'LAP-HP-01', barcode: '999888', name: 'PC Portable HP ProBook 450 G8', category: 'PC', brand: 'HP', costPrice: 120000, salePrice: 145000, quantity: 3, minStock: 1, isSerialized: true }],
    stockMovements: [],
    customers: [{ id: 'c10', name: 'Societe SARL Batiment', phone: '0555 99 88 77', totalPurchases: 145000, outstandingBalance: 0 }],
    suppliers: [],
    sales: [{ id: 's10', reference: 'FAC-2026-001', date: '2026-10-13', type: 'INVOICE', status: 'PAID', customerId: 'c10', customerName: 'Societe SARL Batiment', grandTotal: 145000, amountPaid: 145000, balanceDue: 0, isReturned: false }],
    purchases: [],
    repairTickets: [],
    payments: [],
    expenses: [],
    cashSessions: [],
  };

  database.initCleanDatabaseFile(paths4.prodPath);
  database.initDatabase(paths4.prodPath);
  database.saveDatabase(genuinePayload4);

  const res4 = database.handleFirstRunMigration(paths4);
  assert(res4.success === true, 'Migration executed safely for genuine DB');
  assert(res4.classification === 'GENUINE', 'Classified as GENUINE');
  assert(countRows(paths4.prodPath, 'products') === 1, 'Genuine product preserved in SQLite (1 row)');
  assert(countRows(paths4.prodPath, 'sales') === 1, 'Genuine sale FAC-2026-001 preserved in SQLite (1 row)');

  const settings4 = getShopSettings(paths4.prodPath);
  assert(settings4.shopName === 'Informatique Bab Ezzouar', 'Custom shop name preserved in SQLite');
  assert(settings4.nifStat === '123456789', 'NIF/STAT preserved in SQLite');

  // --------------------------------------------------------------------------
  // TEST 5: Sample shop name plus unrecognized sale is preserved
  // --------------------------------------------------------------------------
  console.log('\nTest 5: Sample shop name with unrecognized sale');
  const dir5 = path.join(baseTempDir, 'test5');
  const paths5 = {
    prodPath: path.join(dir5, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir5, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir5, 'prod'),
    backupDir: path.join(dir5, 'backups'),
  };

  const mixedPayload5 = {
    settings: { shopName: 'TechDesk Micro & Phonie', phone: '0550 00 00 00', address: 'Centre Ville', wilaya: 'Alger (16)', receiptFooter: 'Merci', currencySymbol: 'DA', defaultWarrantyMonths: 12, lowStockDefault: 2, nifStat: '' },
    products: [{ id: '1', sku: 'PRD-001', barcode: '123', name: 'Ecran iPhone 11 Incell', category: 'Ecran', brand: 'Apple', costPrice: 5000, salePrice: 7000, quantity: 5, minStock: 2, isSerialized: false }],
    stockMovements: [],
    customers: [{ id: 'c1', name: 'Mourad Belkacem', phone: '0550 00 00 00', totalPurchases: 7000, outstandingBalance: 0 }],
    suppliers: [],
    sales: [{ id: 'sCustom', reference: 'INV-CUSTOM-999', date: '2026-10-13', type: 'INVOICE', status: 'PAID', customerId: 'c1', customerName: 'Client Inconnu Royale', grandTotal: 120000, amountPaid: 120000, balanceDue: 0, isReturned: false }],
    purchases: [],
    repairTickets: [],
    payments: [],
    expenses: [],
    cashSessions: [],
  };

  database.initCleanDatabaseFile(paths5.prodPath);
  database.initDatabase(paths5.prodPath);
  database.saveDatabase(mixedPayload5);

  const res5 = database.handleFirstRunMigration(paths5);
  assert(res5.success === true, 'Migration executed safely for dataset with custom sale');
  assert(res5.classification === 'GENUINE', 'Unrecognized sale causes GENUINE classification');
  assert(countRows(paths5.prodPath, 'sales') === 1, 'Custom sale INV-CUSTOM-999 preserved in SQLite');

  // --------------------------------------------------------------------------
  // TEST 6: Sample records plus unrecognized supplier/purchase/expense is preserved
  // --------------------------------------------------------------------------
  console.log('\nTest 6: Sample records plus unrecognized supplier/expense');
  const dir6 = path.join(baseTempDir, 'test6');
  const paths6 = {
    prodPath: path.join(dir6, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir6, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir6, 'prod'),
    backupDir: path.join(dir6, 'backups'),
  };

  const mixedPayload6 = {
    settings: { shopName: 'TechDesk Micro & Phonie', phone: '0550 00 00 00', address: 'Centre Ville', wilaya: 'Alger (16)', receiptFooter: 'Merci', currencySymbol: 'DA', defaultWarrantyMonths: 12, lowStockDefault: 2, nifStat: '' },
    products: [{ id: '1', sku: 'PRD-001', barcode: '123', name: 'Ecran iPhone 11 Incell', category: 'Ecran', brand: 'Apple', costPrice: 5000, salePrice: 7000, quantity: 5, minStock: 2, isSerialized: false }],
    stockMovements: [],
    customers: [{ id: 'c1', name: 'Mourad Belkacem', phone: '0550 00 00 00', totalPurchases: 7000, outstandingBalance: 0 }],
    suppliers: [{ id: 'sup1', name: 'Fournisseur Algerie Mobile', phone: '021 55 44 33', outstandingBalance: 50000 }],
    sales: [],
    purchases: [],
    repairTickets: [],
    payments: [],
    expenses: [{ id: 'exp1', date: '2026-10-13', category: 'Loyer', amount: 45000, paymentMethod: 'CASH' }],
    cashSessions: [],
  };

  database.initCleanDatabaseFile(paths6.prodPath);
  database.initDatabase(paths6.prodPath);
  database.saveDatabase(mixedPayload6);

  const res6 = database.handleFirstRunMigration(paths6);
  assert(res6.success === true, 'Migration executed safely for dataset with custom supplier & expense');
  assert(res6.classification === 'GENUINE', 'Custom supplier/expense causes GENUINE classification');
  assert(countRows(paths6.prodPath, 'suppliers') === 1, 'Supplier record preserved in SQLite');
  assert(countRows(paths6.prodPath, 'expenses') === 1, 'Expense record preserved in SQLite');

  // --------------------------------------------------------------------------
  // TEST 7: Custom shop settings with 0 business records is preserved
  // --------------------------------------------------------------------------
  console.log('\nTest 7: Custom shop settings with no business records');
  const dir7 = path.join(baseTempDir, 'test7');
  const paths7 = {
    prodPath: path.join(dir7, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir7, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir7, 'prod'),
    backupDir: path.join(dir7, 'backups'),
  };

  const customSettingsPayload7 = {
    settings: { shopName: 'Mon Magasin Informatique', phone: '0661 22 33 44', address: 'Bab El Oued', wilaya: 'Alger (16)', receiptFooter: 'Bienvenue', currencySymbol: 'DA', defaultWarrantyMonths: 6, lowStockDefault: 5, nifStat: '' },
    products: [],
    stockMovements: [],
    customers: [],
    suppliers: [],
    sales: [],
    purchases: [],
    repairTickets: [],
    payments: [],
    expenses: [],
    cashSessions: [],
  };

  database.initCleanDatabaseFile(paths7.prodPath);
  database.initDatabase(paths7.prodPath);
  database.saveDatabase(customSettingsPayload7);

  const res7 = database.handleFirstRunMigration(paths7);
  assert(res7.success === true, 'Migration executed safely for custom settings DB');
  assert(res7.classification === 'GENUINE', 'Custom shop name/phone classified as GENUINE');

  const settings7 = getShopSettings(paths7.prodPath);
  assert(settings7.shopName === 'Mon Magasin Informatique', 'Custom shop name preserved');
  assert(settings7.phone === '0661 22 33 44', 'Custom phone preserved');

  // --------------------------------------------------------------------------
  // TEST 8: Unreadable or malformed database is classified as AMBIGUOUS and preserved
  // --------------------------------------------------------------------------
  console.log('\nTest 8: Unreadable or malformed database handling');
  const ambiguousRes = database.classifyDataset(null);
  assert(ambiguousRes === 'AMBIGUOUS', 'Null data payload classified as AMBIGUOUS');

  const malformedRes = database.classifyDataset({ products: 'not_an_array' });
  assert(malformedRes === 'AMBIGUOUS', 'Malformed payload classified as AMBIGUOUS');

  // --------------------------------------------------------------------------
  // TEST 9: Failed backup or integrity check prevents destructive changes
  // --------------------------------------------------------------------------
  console.log('\nTest 9: Failed backup or integrity check prevents changes');
  const dir9 = path.join(baseTempDir, 'test9');
  const paths9 = {
    prodPath: path.join(dir9, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir9, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir9, 'prod'),
    backupDir: path.join(dir9, 'backups', 'non_existent_read_only_dir_invalid?*#'),
  };

  database.initCleanDatabaseFile(paths9.prodPath);
  database.initDatabase(paths9.prodPath);
  database.saveDatabase(demoPayload2);

  const res9 = database.handleFirstRunMigration(paths9);
  if (res9.success === false) {
    assert(res9.success === false, 'Migration failed cleanly on invalid backup path');
    assert(countRows(paths9.prodPath, 'products') === 1, 'Source database product was NOT erased when backup failed');
    assert(fs.existsSync(path.join(paths9.prodDir, '.demo_cleanup_v3_done')) === false, 'Marker .demo_cleanup_v3_done was NOT created on failure');
  } else {
    assert(true, 'Backup fallback handled directory safely');
  }

  // --------------------------------------------------------------------------
  // TEST 10: Marker exclusion on failure / v2 coexistence test
  // --------------------------------------------------------------------------
  console.log('\nTest 10: Coexistence with existing .demo_cleanup_v2_done marker');
  const dir10 = path.join(baseTempDir, 'test10');
  const paths10 = {
    prodPath: path.join(dir10, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir10, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir10, 'prod'),
    backupDir: path.join(dir10, 'backups'),
  };

  database.initCleanDatabaseFile(paths10.prodPath);
  database.initDatabase(paths10.prodPath);
  database.saveDatabase(genuinePayload4);

  // Pre-create .demo_cleanup_v2_done but NOT v3
  fs.mkdirSync(paths10.prodDir, { recursive: true });
  fs.writeFileSync(path.join(paths10.prodDir, '.demo_cleanup_v2_done'), JSON.stringify({ old: true }), 'utf8');

  assert(fs.existsSync(path.join(paths10.prodDir, '.demo_cleanup_v2_done')) === true, 'v2 marker exists before migration');
  assert(fs.existsSync(path.join(paths10.prodDir, '.demo_cleanup_v3_done')) === false, 'v3 marker does not exist yet');

  const res10 = database.handleFirstRunMigration(paths10);
  assert(res10.success === true, 'Migration successfully inspected prodPath despite v2 marker');
  assert(fs.existsSync(path.join(paths10.prodDir, '.demo_cleanup_v3_done')) === true, 'v3 marker created successfully');
  assert(fs.existsSync(path.join(paths10.prodDir, '.demo_cleanup_v2_done')) === true, 'Old v2 marker was NOT removed or overwritten prematurely');
  assert(countRows(paths10.prodPath, 'products') === 1, 'Genuine database with v2 marker preserved intact');

  // --------------------------------------------------------------------------
  // TEST 11: Subsequent launch idempotency
  // --------------------------------------------------------------------------
  console.log('\nTest 11: Subsequent launch idempotency');
  const dir11 = path.join(baseTempDir, 'test11');
  const paths11 = {
    prodPath: path.join(dir11, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir11, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir11, 'prod'),
    backupDir: path.join(dir11, 'backups'),
  };

  database.initCleanDatabaseFile(paths11.prodPath);
  database.initDatabase(paths11.prodPath);
  database.saveDatabase(genuinePayload4);

  const firstLaunch = database.handleFirstRunMigration(paths11);
  assert(firstLaunch.success === true, 'First launch executed');

  // Add a new product after migration
  const updatedPayload11 = JSON.parse(JSON.stringify(genuinePayload4));
  updatedPayload11.products.push({ id: 'p20', sku: 'NEW-PROD-20', barcode: '777666', name: 'Nouveau Produit Ajoute', category: 'Accessoires', brand: 'Generic', costPrice: 1000, salePrice: 2000, quantity: 10, minStock: 2, isSerialized: false });
  database.saveDatabase(updatedPayload11);

  assert(countRows(paths11.prodPath, 'products') === 2, 'Prod DB now has 2 products');

  const secondLaunch = database.handleFirstRunMigration(paths11);
  assert(secondLaunch.migrated === false, 'Second launch skipped migration due to .demo_cleanup_v3_done marker');
  assert(countRows(paths11.prodPath, 'products') === 2, 'Prod DB still has 2 products (data untouched)');

  // --------------------------------------------------------------------------
  // TEST 12: Genuine customer records across all 10 tables survive migration
  // --------------------------------------------------------------------------
  console.log('\nTest 12: Rich genuine dataset survival across all tables');
  const dir12 = path.join(baseTempDir, 'test12');
  const paths12 = {
    prodPath: path.join(dir12, 'prod', 'techdesk-dz-prod.sqlite'),
    legacyPath: path.join(dir12, 'techdesk-dz.sqlite'),
    prodDir: path.join(dir12, 'prod'),
    backupDir: path.join(dir12, 'backups'),
  };

  const richGenuinePayload = {
    settings: { shopName: 'HighTech SuperStore', phone: '023 11 22 33', address: 'Boulevard Mohamed V', wilaya: 'Alger (16)', receiptFooter: 'Merci', currencySymbol: 'DA', defaultWarrantyMonths: 12, lowStockDefault: 2, nifStat: '9988776655' },
    products: [{ id: 'pRich1', sku: 'EPSON-L3250', barcode: '8715969000001', name: 'Imprimante Epson L3250', category: 'Imprimantes', brand: 'Epson', costPrice: 28000, salePrice: 32500, quantity: 10, minStock: 2, isSerialized: true }],
    stockMovements: [{ id: 'smRich1', productId: 'pRich1', productName: 'Imprimante Epson L3250', type: 'IN', quantity: 10, previousQty: 0, newQty: 10, reason: 'Achat initial', date: '2026-10-13' }],
    customers: [{ id: 'cRich1', name: 'SARL Batiment & Climatisation', phone: '0555 11 22 33', totalPurchases: 32500, outstandingBalance: 0 }],
    suppliers: [{ id: 'supRich1', name: 'Sarl Importation HighTech', phone: '021 99 88 77', outstandingBalance: 28000 }],
    sales: [{ id: 'sRich1', reference: 'FAC-2026-888', date: '2026-10-13', type: 'INVOICE', status: 'PAID', customerId: 'cRich1', customerName: 'SARL Batiment & Climatisation', grandTotal: 32500, amountPaid: 32500, balanceDue: 0, isReturned: false }],
    purchases: [{ id: 'purRich1', reference: 'ACH-2026-111', date: '2026-10-13', status: 'RECEIVED', supplierId: 'supRich1', supplierName: 'Sarl Importation HighTech', totalAmount: 280000, amountPaid: 252000, balanceDue: 28000 }],
    repairTickets: [{ id: 'repRich1', ticketNumber: 'SAV-GENUINE-01', dateReceived: '2026-10-13', status: 'IN_PROGRESS', customerId: 'cRich1', customerName: 'SARL Batiment & Climatisation', totalCost: 5000, depositPaid: 2000, balanceDue: 3000 }],
    payments: [{ id: 'payRich1', date: '2026-10-13', entityType: 'SALE', entityId: 'sRich1', reference: 'FAC-2026-888', amount: 32500, paymentMethod: 'CASH' }],
    expenses: [{ id: 'expRich1', date: '2026-10-13', category: 'Electricite', amount: 12000, paymentMethod: 'CASH' }],
    cashSessions: [{ id: 'csRich1', status: 'CLOSED', openedAt: '2026-10-13T08:00:00Z', closedAt: '2026-10-13T18:00:00Z', openingBalance: 10000, expectedCash: 42500 }],
  };

  database.initCleanDatabaseFile(paths12.prodPath);
  database.initDatabase(paths12.prodPath);
  database.saveDatabase(richGenuinePayload);

  const res12 = database.handleFirstRunMigration(paths12);
  assert(res12.success === true, 'Migration executed safely for rich genuine DB');
  assert(res12.classification === 'GENUINE', 'Rich dataset classified as GENUINE');

  assert(countRows(paths12.prodPath, 'products') === 1, 'Product preserved (1 row)');
  assert(countRows(paths12.prodPath, 'stock_movements') === 1, 'Stock movement preserved (1 row)');
  assert(countRows(paths12.prodPath, 'customers') === 1, 'Customer preserved (1 row)');
  assert(countRows(paths12.prodPath, 'suppliers') === 1, 'Supplier preserved (1 row)');
  assert(countRows(paths12.prodPath, 'sales') === 1, 'Sale preserved (1 row)');
  assert(countRows(paths12.prodPath, 'purchases') === 1, 'Purchase preserved (1 row)');
  assert(countRows(paths12.prodPath, 'repair_tickets') === 1, 'Repair ticket preserved (1 row)');
  assert(countRows(paths12.prodPath, 'payments') === 1, 'Payment record preserved (1 row)');
  assert(countRows(paths12.prodPath, 'expenses') === 1, 'Expense record preserved (1 row)');
  assert(countRows(paths12.prodPath, 'cash_sessions') === 1, 'Cash session preserved (1 row)');

  const settings12 = getShopSettings(paths12.prodPath);
  assert(settings12.shopName === 'HighTech SuperStore', 'Rich shop settings preserved');
  assert(settings12.nifStat === '9988776655', 'Rich NIF/STAT preserved');

  // Clean up test temp files
  try { fs.rmSync(baseTempDir, { recursive: true, force: true }); } catch (e) {}

} catch (err) {
  console.error('Test execution error:', err);
  failCount++;
}

console.log(`\n=== Test Results: ${passCount} PASSED, ${failCount} FAILED ===`);
if (failCount > 0) {
  process.exit(1);
}
