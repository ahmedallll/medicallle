/**
 * Regression Test Suite for TechDesk DZ Manual Delivery SQLite Migration (V4)
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const Database = require('better-sqlite3');
const database = require('../electron/database.cjs');

console.log('=== TechDesk DZ Manual Delivery SQLite Migration V4 Regression Tests ===\n');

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

// Create isolated temporary directory
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techdesk-delivery-mig-test-'));
const testDbPath = path.join(tempDir, 'test-delivery-v3.sqlite');

try {
  // --------------------------------------------------------------------------
  // Case 1: Create test database with original V3 schema (sale_id/ref NOT NULL)
  //         and insert a sample sale-linked delivery.
  // --------------------------------------------------------------------------
  console.log('Case 1: Creating test database with original V3 schema (NOT NULL sale columns)...');
  const setupDb = new Database(testDbPath);
  setupDb.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      sku TEXT UNIQUE NOT NULL,
      barcode TEXT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      brand TEXT NOT NULL,
      model TEXT,
      cost_price REAL NOT NULL,
      sale_price REAL NOT NULL,
      quantity REAL NOT NULL,
      min_stock REAL NOT NULL,
      is_serialized INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      previous_qty REAL NOT NULL,
      new_qty REAL NOT NULL,
      reason TEXT NOT NULL,
      date TEXT NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      total_purchases REAL NOT NULL DEFAULT 0,
      outstanding_balance REAL NOT NULL DEFAULT 0,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      outstanding_balance REAL NOT NULL DEFAULT 0,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      grand_total REAL NOT NULL,
      amount_paid REAL NOT NULL,
      balance_due REAL NOT NULL,
      is_returned INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      total_amount REAL NOT NULL,
      amount_paid REAL NOT NULL,
      balance_due REAL NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS repair_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT UNIQUE NOT NULL,
      date_received TEXT NOT NULL,
      status TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      total_cost REAL NOT NULL,
      deposit_paid REAL NOT NULL,
      balance_due REAL NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      reference TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cash_sessions (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      opening_balance REAL NOT NULL,
      expected_cash REAL NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS raw_recovery (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      saved_at TEXT NOT NULL,
      raw_json TEXT NOT NULL
    );

    -- Original V3 deliveries table where sale_id and sale_reference are NOT NULL
    CREATE TABLE IF NOT EXISTS deliveries (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      sale_id TEXT NOT NULL,
      sale_reference TEXT NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL,
      delivery_company TEXT NOT NULL,
      tracking_number TEXT,
      created_at TEXT NOT NULL,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS delivery_history (
      id TEXT PRIMARY KEY,
      delivery_id TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      data TEXT NOT NULL
    );

    INSERT INTO schema_migrations (version, applied_at) VALUES (1, datetime('now'));
    INSERT INTO schema_migrations (version, applied_at) VALUES (2, datetime('now'));
    INSERT INTO schema_migrations (version, applied_at) VALUES (3, datetime('now'));

    INSERT INTO settings (key, value) VALUES ('shop_settings', '{"shopName":"TechDesk DZ"}');

    INSERT INTO deliveries (
      id, reference, sale_id, sale_reference, customer_id, customer_name,
      status, delivery_company, tracking_number, created_at, data
    ) VALUES (
      'deliv-existing-1', 'LIV-2026-0001', 'sale-101', 'VTE-2026-0001', 'cust-1', 'Karim Client',
      'EXPEDIEE', 'ZR Express', 'ZR12345678', '2026-10-18T14:30:00.000Z',
      '{"id":"deliv-existing-1","reference":"LIV-2026-0001","saleId":"sale-101","saleReference":"VTE-2026-0001","customerName":"Karim Client","status":"EXPEDIEE","createdAt":"2026-10-18T14:30:00.000Z"}'
    );
  `);

  const initialCols = setupDb.prepare('PRAGMA table_info(deliveries)').all();
  const initialSaleId = initialCols.find((c) => c.name === 'sale_id');
  const initialSaleRef = initialCols.find((c) => c.name === 'sale_reference');
  assert(initialSaleId && initialSaleId.notnull === 1, 'Initial V3 schema has sale_id NOT NULL (1)');
  assert(initialSaleRef && initialSaleRef.notnull === 1, 'Initial V3 schema has sale_reference NOT NULL (1)');

  setupDb.close();

  // --------------------------------------------------------------------------
  // Case 2: Apply migration V4 and verify both columns now allow NULL.
  // --------------------------------------------------------------------------
  console.log('\nCase 2: Applying migration via database.initDatabase...');
  const initResult = database.initDatabase(testDbPath);
  assert(initResult.success === true, 'database.initDatabase initialized and ran migrations successfully');

  const checkDb = new Database(testDbPath, { readonly: true });
  const postCols = checkDb.prepare('PRAGMA table_info(deliveries)').all();
  const postSaleId = postCols.find((c) => c.name === 'sale_id');
  const postSaleRef = postCols.find((c) => c.name === 'sale_reference');
  assert(postSaleId && postSaleId.notnull === 0, 'Post-migration deliveries.sale_id allows NULL (notnull = 0)');
  assert(postSaleRef && postSaleRef.notnull === 0, 'Post-migration deliveries.sale_reference allows NULL (notnull = 0)');

  const migRows = checkDb.prepare('SELECT version FROM schema_migrations WHERE version = 4').all();
  assert(migRows.length === 1, 'Migration V4 recorded in schema_migrations');

  // --------------------------------------------------------------------------
  // Case 3: Verify existing delivery remains intact with original sale references.
  // --------------------------------------------------------------------------
  console.log('\nCase 3: Verifying existing delivery row data integrity...');
  const existingRow = checkDb.prepare('SELECT * FROM deliveries WHERE id = ?').get('deliv-existing-1');
  assert(existingRow !== undefined, 'Existing delivery record is present in table');
  assert(existingRow.id === 'deliv-existing-1', 'Existing delivery id preserved');
  assert(existingRow.reference === 'LIV-2026-0001', 'Existing delivery reference preserved');
  assert(existingRow.sale_id === 'sale-101', 'Existing delivery sale_id preserved ("sale-101")');
  assert(existingRow.sale_reference === 'VTE-2026-0001', 'Existing delivery sale_reference preserved ("VTE-2026-0001")');
  assert(existingRow.customer_name === 'Karim Client', 'Existing delivery customer_name preserved');
  assert(existingRow.tracking_number === 'ZR12345678', 'Existing delivery tracking_number preserved');

  checkDb.close();

  // --------------------------------------------------------------------------
  // Case 4: Save manual delivery without sale references via saveDatabase.
  //         Confirm it succeeds and stores SQL NULL in both columns.
  // --------------------------------------------------------------------------
  console.log('\nCase 4: Saving manual delivery without saleId or saleReference...');
  const currentDbState = database.getDatabase();
  assert(currentDbState.success === true, 'database.getDatabase() loaded successfully');

  const manualDelivery = {
    id: 'deliv-manual-1',
    reference: 'LIV-2026-0002',
    // saleId and saleReference are intentionally absent/undefined
    customerName: 'Samir Acheteur',
    customerPhone: '0555123456',
    wilaya: 'Oran (31)',
    commune: 'Es-Senia',
    address: 'Hai Khemisti',
    deliveryCompany: 'Yalidine',
    trackingNumber: 'YAL987654',
    deliveryFee: 600,
    amountToCollect: 12000,
    status: 'A_PREPARER',
    createdAt: '2026-10-19T11:00:00.000Z',
    items: [
      {
        productId: 'prod-man-1',
        productName: 'Routeur 4G WiFi',
        sku: 'MANUAL',
        unitPrice: 12000,
        costPrice: 0,
        quantity: 1,
        discount: 0,
        lineTotal: 12000,
      },
    ],
    history: [],
    notes: 'Livraison manuelle sans vente liée',
  };

  const payloadWithManual = {
    ...currentDbState.data,
    deliveries: [
      ...currentDbState.data.deliveries,
      manualDelivery,
    ],
  };

  const saveResManual = database.saveDatabase(payloadWithManual);
  assert(saveResManual.success === true, 'database.saveDatabase() succeeded with manual delivery');

  const verifyDb1 = new Database(testDbPath, { readonly: true });
  const manualRow = verifyDb1.prepare('SELECT * FROM deliveries WHERE id = ?').get('deliv-manual-1');
  assert(manualRow !== undefined, 'Manual delivery inserted in SQLite table');
  assert(manualRow.sale_id === null, 'Manual delivery sale_id is SQL NULL');
  assert(manualRow.sale_reference === null, 'Manual delivery sale_reference is SQL NULL');
  assert(manualRow.customer_name === 'Samir Acheteur', 'Manual delivery customer_name stored correctly');
  assert(manualRow.status === 'A_PREPARER', 'Manual delivery status stored correctly');
  verifyDb1.close();

  // --------------------------------------------------------------------------
  // Case 5: Save a sale-linked delivery. Confirm its original sale ID and
  //         reference are preserved.
  // --------------------------------------------------------------------------
  console.log('\nCase 5: Saving sale-linked delivery and verifying sale references...');
  const saleLinkedDelivery = {
    id: 'deliv-sale-2',
    reference: 'LIV-2026-0003',
    saleId: 'sale-202',
    saleReference: 'VTE-2026-0099',
    customerId: 'cust-2',
    customerName: 'Fatima Zahra',
    customerPhone: '0661112233',
    wilaya: 'Alger (16)',
    commune: 'Bab Ezzouar',
    address: 'Cite 8 Mai 1945',
    deliveryCompany: 'Maystro Delivery',
    trackingNumber: 'MYS-445566',
    deliveryFee: 500,
    amountToCollect: 8500,
    status: 'PRETE_A_EXPEDIER',
    createdAt: '2026-10-19T11:15:00.000Z',
    items: [],
    history: [],
  };

  const payloadWithLinked = {
    ...payloadWithManual,
    deliveries: [
      ...payloadWithManual.deliveries,
      saleLinkedDelivery,
    ],
  };

  const saveResLinked = database.saveDatabase(payloadWithLinked);
  assert(saveResLinked.success === true, 'database.saveDatabase() succeeded with sale-linked delivery');

  const verifyDb2 = new Database(testDbPath, { readonly: true });
  const linkedRow = verifyDb2.prepare('SELECT * FROM deliveries WHERE id = ?').get('deliv-sale-2');
  assert(linkedRow !== undefined, 'Sale-linked delivery inserted in SQLite table');
  assert(linkedRow.sale_id === 'sale-202', 'Sale-linked delivery sale_id is "sale-202"');
  assert(linkedRow.sale_reference === 'VTE-2026-0099', 'Sale-linked delivery sale_reference is "VTE-2026-0099"');
  verifyDb2.close();

  // --------------------------------------------------------------------------
  // Case 6: Run the migration again and verify it is safe, idempotent, and does
  //         not duplicate records or lose data.
  // --------------------------------------------------------------------------
  console.log('\nCase 6: Verifying migration idempotency on second run...');
  const secondInit = database.initDatabase(testDbPath);
  assert(secondInit.success === true, 'Second initDatabase succeeded without errors');

  const checkDb2 = new Database(testDbPath, { readonly: true });
  const migCountV4 = checkDb2.prepare('SELECT COUNT(*) as count FROM schema_migrations WHERE version = 4').get().count;
  assert(migCountV4 === 1, 'schema_migrations has exactly 1 entry for version 4 (idempotent, no duplication)');

  const allDeliveries = checkDb2.prepare('SELECT id, reference, sale_id, sale_reference FROM deliveries ORDER BY id').all();
  assert(allDeliveries.length === 3, 'All 3 deliveries intact after second migration run');

  // --------------------------------------------------------------------------
  // Case 7: Run PRAGMA integrity_check on the migrated test database.
  // --------------------------------------------------------------------------
  console.log('\nCase 7: Running PRAGMA integrity_check...');
  const integrityRows = checkDb2.pragma('integrity_check');
  assert(
    Array.isArray(integrityRows) &&
    integrityRows.length === 1 &&
    integrityRows[0].integrity_check === 'ok',
    `PRAGMA integrity_check returned "ok" (${JSON.stringify(integrityRows)})`
  );

  checkDb2.close();

} catch (err) {
  console.error('[UNEXPECTED ERROR]', err);
  failCount++;
} finally {
  // Clean up temporary test directory
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch (cleanErr) {
    // ignore cleanup error
  }
}

console.log(`\n=== Migration V4 Test Summary: ${passCount} Passed, ${failCount} Failed ===`);

if (failCount > 0) {
  process.exit(1);
} else {
  console.log('✅ All 7 test cases passed successfully!');
  process.exit(0);
}
