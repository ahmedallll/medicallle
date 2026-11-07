const test = require('node:test');
const assert = require('node:assert/strict');
const courier = require('../electron/courier.cjs');

// Mock adapter for injection
const createFakeAdapter = (response) => (tenantId, apiKey) => ({
  testCredentials: async () =>
  response.testResult === undefined ? true : response.testResult,
  getOrder: async (trackingNumber) => response.orderResult || { raw: {} },
  getTerritories: async (options) => response.territoriesResult || [],
  getOffices: async () => response.officesResult || [],
  createOrder: async (orderData) => response.createOrderResult || { trackingNumber: 'TRK123', id: 'order1' },
});

// 1. Missing credentials rejected
test('1. Missing credentials rejected', async () => {
  const res = await courier.testZRExpressConnection('', '');
  assert.equal(res.success, false);
});

test('2. testZRExpressConnection reports result', async () => {
  const fakeAdapter = createFakeAdapter({ testResult: { success: true } });
  const res = await courier.testZRExpressConnection('t', 'k', fakeAdapter);
  assert.equal(res.success, true);
});

test('ZR Express rejects invalid credentials returned by adapter', async () => {
  const fakeAdapterFactory = () => ({
    testCredentials: async () => false,
  });

  const res = await courier.testZRExpressConnection(
    'tenant-test',
    'key-test',
    fakeAdapterFactory
  );

  assert.equal(res.success, false);
});

// 3. Territory lookup passes level and parent
test('3. Territory lookup passes options', async () => {
  let capturedOptions;
  const fakeAdapterFactory = (tId, aK) => ({
    getTerritories: async (opts) => { capturedOptions = opts; return []; }
  });
  await courier.fetchZRExpressTerritories('t', 'k', { level: 'commune', parentId: 'p1' }, fakeAdapterFactory);
  assert.deepEqual(capturedOptions, { level: 'commune', parentId: 'p1', pageSize: 100 });
});

// 4. Hub lookup preserves UUIDs
test('4. Hub lookup preserves UUIDs', async () => {
  const mockHub = { id: 'h1', name: 'hub1', cityId: 'c1', districtId: 'd1' };
  const fakeAdapterFactory = () => ({
    getOffices: async () => [mockHub]
  });
  const res = await courier.fetchZRExpressHubs('t', 'k', fakeAdapterFactory);
  assert.equal(res.hubs[0].id, 'h1');
  assert.equal(res.hubs[0].cityId, 'c1');
});

// 5. Tracking reads real provider status
test('5. Tracking reads provider status', async () => {
  const mockOrder = { raw: { status: 'IN_TRANSIT' }, history: [{ status: 'IN_TRANSIT', timestamp: '2026-01-01' }] };
  const fakeAdapterFactory = () => ({
    getOrder: async () => mockOrder
  });
  const res = await courier.fetchZRExpressTracking('t', 'k', '123', fakeAdapterFactory);
  assert.equal(res.history[0].status, 'IN_TRANSIT');
});

// 6. Shipment creation passes CreateOrderData
test('6. Shipment creation passes CreateOrderData', async () => {
  let capturedOrderData;
  const fakeAdapterFactory = () => ({
    createOrder: async (data) => { capturedOrderData = data; return { trackingNumber: 'T1' }; }
  });
  const payload = {
    orderId: 'O1', firstName: 'F', lastName: 'L', phone: '123', address: 'Addr',
    cityUuid: 'C1', districtUuid: 'D1', sourceHubUuid: 'H1', productDescription: 'P',
    weight: 1, price: 10, deliveryType: 'home'
  };
  await courier.createZRExpressShipment('t', 'k', payload, fakeAdapterFactory);
  assert.equal(capturedOrderData.orderId, 'O1');
  assert.equal(capturedOrderData.toWilayaId, 'C1');
});

// 7. Stop Desk submissions require hub UUID
test('7. Stop Desk requires hub UUID', async () => {
  const payload = {
    orderId: 'O1', firstName: 'F', lastName: 'L', phone: '123',
    cityUuid: 'C1', districtUuid: 'D1', sourceHubUuid: 'H1', productDescription: 'P',
    weight: 1, price: 10, deliveryType: 'stopdesk'
  };
  const res = await courier.createZRExpressShipment('t', 'k', payload);
  assert.equal(res.success, false); // No stopDeskId
});

// 8. API rejection returns failure
test('8. API rejection returns failure', async () => {
  const fakeAdapterFactory = () => ({
    createOrder: async () => { throw { status: 400, message: 'Bad Request' }; }
  });
  const payload = {
    orderId: 'O1', firstName: 'F', lastName: 'L', phone: '123', address: 'A',
    cityUuid: 'C1', districtUuid: 'D1', sourceHubUuid: 'H1', productDescription: 'P',
    weight: 1, price: 10, deliveryType: 'home'
  };
  const res = await courier.createZRExpressShipment('t', 'k', payload, fakeAdapterFactory);
  assert.equal(res.success, false);
});

// 9. Timeout or uncertain result returns outcomeUnknown: true
test('9. Uncertain result returns outcomeUnknown', async () => {
  const fakeAdapterFactory = () => ({
    createOrder: async () => { throw { status: 500 }; }
  });
  const payload = {
    orderId: 'O1', firstName: 'F', lastName: 'L', phone: '123', address: 'A',
    cityUuid: 'C1', districtUuid: 'D1', sourceHubUuid: 'H1', productDescription: 'P',
    weight: 1, price: 10, deliveryType: 'home'
  };
  const res = await courier.createZRExpressShipment('t', 'k', payload, fakeAdapterFactory);
  assert.equal(res.outcomeUnknown, true);
});

// 10. Created parcel without tracking number is not successful
test('10. Missing tracking number is not successful', async () => {
  const fakeAdapterFactory = () => ({
    createOrder: async () => ({}) // No trackingNumber
  });
  const payload = {
    orderId: 'O1', firstName: 'F', lastName: 'L', phone: '123', address: 'A',
    cityUuid: 'C1', districtUuid: 'D1', sourceHubUuid: 'H1', productDescription: 'P',
    weight: 1, price: 10, deliveryType: 'home'
  };
  const res = await courier.createZRExpressShipment('t', 'k', payload, fakeAdapterFactory);
  assert.equal(res.success, false);
});

// 11. Unknown statuses preserved
test('11. Unknown statuses preserved', async () => {
  const mockOrder = { raw: { status: 'EXOTIC_STATUS' }, history: [{ status: 'EXOTIC_STATUS', timestamp: '2026-01-01' }] };
  const fakeAdapterFactory = () => ({
    getOrder: async () => mockOrder
  });
  const res = await courier.fetchZRExpressTracking('t', 'k', '123', fakeAdapterFactory);
  assert.equal(res.history[0].status, 'EXOTIC_STATUS');
});
