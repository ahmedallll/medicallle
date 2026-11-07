/**
 * TechDesk DZ — Courier Integration Service (Yalidine & ZR Express)
 * Electron main process module for secure credential storage with safeStorage,
 * API connection testing, parcel tracking synchronization, and shipment creation.
 */

const { safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const {
  CourierManager,
  CreateOrderData,
  PROVIDERS,
  DELIVERY_TYPE,
} = require('courier-dz');

function getCredentialsFilePath(electronApp) {
  try {
    const userDataDir = electronApp && typeof electronApp.getPath === 'function'
      ? electronApp.getPath('userData')
      : path.join(process.cwd(), 'user-data');
    return path.join(userDataDir, 'courier-credentials.enc');
  } catch {
    return path.join(process.cwd(), 'user-data', 'courier-credentials.enc');
  }
}

function saveEncryptedCredentials(electronApp, provider, credentials) {
  try {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      return {
        success: false,
        error: 'Le stockage sécurisé (safeStorage) de l’OS n’est pas disponible. L’enregistrement des identifiants sensibles est refusé pour des raisons de sécurité.',
      };
    }

    const filePath = getCredentialsFilePath(electronApp);
    let allCreds = {};
    if (fs.existsSync(filePath)) {
      try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);

        if (
          !parsed ||
          typeof parsed !== 'object' ||
          Array.isArray(parsed)
        ) {
          return {
            success: false,
            error:
              'Le fichier sécurisé des identifiants possède un format invalide. ' +
              'Le fichier original a été conservé.',
          };
        }

        allCreds = parsed;
      } catch {
        return {
          success: false,
          error:
            'Impossible de lire le fichier sécurisé des identifiants. ' +
            'Aucune donnée existante n’a été remplacée.',
        };
      }
    }

    // Legacy plaintext migration check: if any existing entry is plaintext, migrate it
    for (const [provKey, provVal] of Object.entries(allCreds)) {
      if (provVal && !provVal.encrypted && typeof provVal === 'object') {
        try {
          const migStr = JSON.stringify(provVal);
          const migEnc = safeStorage.encryptString(migStr).toString('base64');
          allCreds[provKey] = { encrypted: true, data: migEnc };
        } catch (migErr) {
          return {
            success: false,
            error: `Échec de la migration sécurisée des identifiants existants pour ${provKey}: ${migErr.message}`,
          };
        }
      }
    }

    const jsonStr = JSON.stringify(credentials);
    const encrypted = safeStorage.encryptString(jsonStr).toString('base64');
    allCreds[provider] = { encrypted: true, data: encrypted };

    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(allCreds, null, 2), 'utf8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message || String(err) };
  }
}

function getDecryptedCredentials(electronApp, provider) {
  try {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      return null;
    }

    const filePath = getCredentialsFilePath(electronApp);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const allCreds = JSON.parse(raw);
    const entry = allCreds[provider];
    if (!entry) return null;

    if (
      entry.encrypted !== true ||
      typeof entry.data !== 'string' ||
      !entry.data
    ) {
      return null;
    }

    const buf = Buffer.from(entry.data, 'base64');
    const decrypted = safeStorage.decryptString(buf);
    return JSON.parse(decrypted);
  } catch {
    return null;
  }
}

function getCredentialStatus(electronApp, provider) {
  const allowedProviders = new Set(['yalidine', 'zr_express']);

  if (!allowedProviders.has(provider)) {
    return {
      success: false,
      configured: false,
      secureStorageAvailable: Boolean(
        safeStorage && safeStorage.isEncryptionAvailable()
      ),
      error: 'Transporteur inconnu.',
    };
  }

  if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
    return {
      success: false,
      configured: false,
      secureStorageAvailable: false,
      error: 'Le stockage sécurisé du système est indisponible.',
    };
  }

  try {
    const filePath = getCredentialsFilePath(electronApp);

    if (!fs.existsSync(filePath)) {
      return {
        success: true,
        configured: false,
        secureStorageAvailable: true,
      };
    }

    const allCreds = JSON.parse(
      fs.readFileSync(filePath, 'utf8')
    );

    const entry = allCreds && allCreds[provider];

    return {
      success: true,
      configured: Boolean(
        entry &&
        entry.encrypted === true &&
        typeof entry.data === 'string' &&
        entry.data.length > 0
      ),
      secureStorageAvailable: true,
    };
  } catch {
    return {
      success: false,
      configured: false,
      secureStorageAvailable: true,
      error:
        'Impossible de vérifier le fichier sécurisé des identifiants.',
    };
  }
}

function removeCredentials(electronApp, provider) {
  try {
    const filePath = getCredentialsFilePath(electronApp);
    if (!fs.existsSync(filePath)) return { success: true };
    const raw = fs.readFileSync(filePath, 'utf8');
    const allCreds = JSON.parse(raw);
    delete allCreds[provider];
    fs.writeFileSync(filePath, JSON.stringify(allCreds, null, 2), 'utf8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// Yalidine API client
async function testYalidineConnection(apiId, apiToken) {
  if (!apiId || !apiToken) {
    return { success: false, error: 'API ID et API Token Yalidine requis.' };
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const response = await fetch('https://api.yalidine.app/v1/wilayas/', {
      method: 'GET',
      headers: {
        'X-API-ID': apiId.trim(),
        'X-API-TOKEN': apiToken.trim(),
        'Accept': 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (response.status === 401 || response.status === 403) {
      return { success: false, error: 'Authentification Yalidine rejetée. Vérifiez vos identifiants API ID et Token.' };
    }

    if (!response.ok) {
      return { success: false, error: `Erreur API Yalidine (Code ${response.status})` };
    }

    return { success: true, message: 'Connexion Yalidine établie avec succès.' };
  } catch (err) {
    if (err.name === 'AbortError') {
      return { success: false, error: 'Délai d’attente dépassé lors de la connexion Yalidine.' };
    }
    return { success: false, error: `Erreur réseau Yalidine: ${err.message}` };
  }
}

async function fetchYalidineCenters(apiId, apiToken, wilayaId) {
  if (!apiId || !apiToken) {
    return { success: false, error: 'Identifiants Yalidine requis.' };
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const url = wilayaId ? `https://api.yalidine.app/v1/centers/?wilaya_id=${encodeURIComponent(wilayaId)}` : 'https://api.yalidine.app/v1/centers/';
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'X-API-ID': apiId.trim(),
        'X-API-TOKEN': apiToken.trim(),
        'Accept': 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      return { success: false, error: `Erreur récupération centres Yalidine (Code ${response.status})` };
    }

    const text = await response.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      return { success: false, error: 'Réponse JSON invalide reçue de l’API Yalidine pour les centres.' };
    }

    const rawCenters = Array.isArray(json) ? json : (json && Array.isArray(json.data) ? json.data : []);
    const centers = rawCenters.map((c) => ({
      center_id: c.center_id || c.id,
      name: c.name || c.centre_name || '',
      commune_name: c.commune_name || c.commune || '',
      wilaya_id: c.wilaya_id || c.wilaya_name || '',
    }));

    return { success: true, centers };
  } catch (err) {
    return { success: false, error: `Erreur réseau centres Yalidine: ${err.message}` };
  }
}

async function fetchYalidineTracking(apiId, apiToken, trackingNumber) {
  if (!apiId || !apiToken || !trackingNumber) {
    return { success: false, error: 'Identifiants ou numéro de suivi manquants.' };
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(`https://api.yalidine.app/v1/histories/?tracking=${encodeURIComponent(trackingNumber.trim())}`, {
      method: 'GET',
      headers: {
        'X-API-ID': apiId.trim(),
        'X-API-TOKEN': apiToken.trim(),
        'Accept': 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (response.status === 401 || response.status === 403) {
      return { success: false, error: 'Authentification Yalidine rejetée lors du suivi.' };
    }

    if (!response.ok) {
      return { success: false, error: `Erreur suivi Yalidine (Code ${response.status})` };
    }

    const text = await response.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      return { success: false, error: 'Réponse JSON de suivi Yalidine invalide.' };
    }

    const rawList = Array.isArray(json) ? json : (json && Array.isArray(json.data) ? json.data : null);

    if (!rawList) {
      return { success: false, error: 'Format de réponse de suivi Yalidine non reconnu.' };
    }

    const history = rawList.map((item) => ({
      status: item.status || item.etat || 'UNKNOWN',
      status_name: item.status_name || item.status || item.libelle || '',
      status_date: item.date_status || item.status_date || item.date || item.created_at || '',
      center: item.center_name || item.center || item.centre || '',
      note: [
        item.reason,
        item.wilaya_name,
        item.commune_name,
      ].filter(Boolean).join(' — '),
      raw: item,
    }));

    return { success: true, history };
  } catch (err) {
    if (err.name === 'AbortError') {
      return { success: false, error: 'Délai d’attente dépassé lors de la requête de suivi Yalidine.' };
    }
    return { success: false, error: `Erreur réseau suivi Yalidine: ${err.message}` };
  }
}

async function createYalidineShipment(apiId, apiToken, shipmentPayload) {
  if (!apiId || !apiToken) {
    return { success: false, error: 'Identifiants Yalidine requis.' };
  }
  let timeoutId = null;
  try {
    const controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), 20000);

    const payloadArray = Array.isArray(shipmentPayload) ? shipmentPayload : [shipmentPayload];
    if (payloadArray.length !== 1) {
      if (timeoutId) clearTimeout(timeoutId);
      return { success: false, error: 'Un seul colis doit être soumis par requête d’expédition.' };
    }

    const targetOrderId = String(payloadArray[0].order_id || '');

    const response = await fetch('https://api.yalidine.app/v1/parcels/', {
      method: 'POST',
      headers: {
        'X-API-ID': apiId.trim(),
        'X-API-TOKEN': apiToken.trim(),
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify(payloadArray),
      signal: controller.signal,
    });
    if (timeoutId) clearTimeout(timeoutId);

    const text = await response.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      return {
        success: false,
        outcomeUnknown: true,
        error: 'Réponse Yalidine invalide après envoi. Vérifiez votre espace Yalidine avant toute nouvelle tentative.',
      };
    }

    if (!response.ok) {
      if (response.status >= 500) {
        return {
          success: false,
          outcomeUnknown: true,
          error: `Erreur serveur Yalidine (${response.status}). Vérifiez votre espace Yalidine avant toute nouvelle tentative.`,
        };
      }

      return {
        success: false,
        error: json.message || `Échec création expédition Yalidine (${response.status})`,
      };
    }

    const resultData = json && (json.data || json);
    let parcelEntry = null;

    if (Array.isArray(resultData)) {
      parcelEntry = resultData.find(
        (p) => String(p.order_id || '') === targetOrderId
      ) || null;
    } else if (resultData && typeof resultData === 'object') {
      if (resultData[targetOrderId]) {
        parcelEntry = resultData[targetOrderId];
      } else {
        parcelEntry = Object.values(resultData).find(
          (p) => p && String(p.order_id || '') === targetOrderId
        ) || null;
      }
    }

    if (!parcelEntry) {
      return {
        success: false,
        outcomeUnknown: true,
        error: 'Résultat incertain : vérifiez le colis dans Yalidine avant toute nouvelle tentative.',
      };
    }

    if (parcelEntry.success === false || parcelEntry.error) {
      return {
        success: false,
        error: parcelEntry.error || 'Le transporteur a rejeté le colis.',
      };
    }

    if (parcelEntry.success !== true) {
      return {
        success: false,
        outcomeUnknown: true,
        error: 'Confirmation explicite absente : vérifiez le colis dans Yalidine avant toute nouvelle tentative.',
      };
    }

    const trackingNumber = parcelEntry.tracking || parcelEntry.tracking_number || parcelEntry.code;
    const importId = parcelEntry.id || parcelEntry.import_id;

    if (!trackingNumber) {
      return {
        success: false,
        outcomeUnknown: true,
        error: 'Aucun numéro de suivi reçu. Vérifiez votre espace Yalidine avant toute nouvelle tentative.',
      };
    }

    return {
      success: true,
      trackingNumber: String(trackingNumber),
      importId: importId ? String(importId) : undefined,
      data: json,
    };
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      return { success: false, outcomeUnknown: true, error: 'Délai d’attente dépassé. Résultat incertain — vérifiez le colis dans votre espace Yalidine avant de réessayer.' };
    }
    return { success: false, outcomeUnknown: true, error: `Erreur réseau création Yalidine: ${err.message}. Résultat incertain.` };
  }
}

function createZRExpressAdapter(tenantId, apiKey) {
  if (!tenantId || !apiKey) {
    throw new Error('Tenant ID et clé API ZR Express requis.');
  }

  const manager = new CourierManager({
    providers: {
      [PROVIDERS.ZREXPRESS_NEW]: {
        tenant_id: String(tenantId).trim(),
        api_key: String(apiKey).trim(),
      },
    },
  });

  return manager.provider(PROVIDERS.ZREXPRESS_NEW);
}

function getZRResultList(result) {
  if (Array.isArray(result)) return result;

  for (const key of ['data', 'items', 'results', 'territories', 'offices']) {
    if (Array.isArray(result?.[key])) return result[key];
  }

  return [];
}

function normalizeZRName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*\(\d+\)/g, '')
    .trim()
    .toLowerCase();
}

// ZR Express (New API - https://api.zrexpress.app)
async function testZRExpressConnection(
  tenantId,
  apiKey,
  adapterFactory = createZRExpressAdapter
) {
  if (!tenantId || !apiKey) {
    return { success: false, error: 'Tenant ID et clé API requis.' };
  }

  try {
    const adapter = adapterFactory(tenantId, apiKey);
    const result = await adapter.testCredentials();
    const valid = result === true || result?.success === true;

    return valid
      ? { success: true, message: 'Connexion ZR Express vérifiée.' }
      : {
          success: false,
          error: result?.error || 'Authentification ZR Express non confirmée.',
        };
  } catch (err) {
    return {
      success: false,
      error: `Échec de connexion ZR Express : ${err.message || 'erreur inconnue'}`,
    };
  }
}

async function fetchZRExpressTracking(
  tenantId,
  apiKey,
  trackingNumber,
  adapterFactory = createZRExpressAdapter
) {
  if (!tenantId || !apiKey || !String(trackingNumber || '').trim()) {
    return { success: false, error: 'Identifiants ou numéro de suivi manquants.' };
  }

  try {
    const adapter = adapterFactory(tenantId, apiKey);
    const order = await adapter.getOrder(String(trackingNumber).trim());

    if (!order) {
      return { success: false, error: 'Colis introuvable chez ZR Express.' };
    }

    const raw = order.raw || order;
    const eventList =
      raw.history ||
      raw.events ||
      raw.status_history ||
      raw.tracking_history ||
      order.history;

    const events = Array.isArray(eventList) ? eventList : [];
    const currentStatus =
      order.rawStatus ||
      raw.raw_status ||
      raw.status ||
      order.status ||
      '';

    // The API adapter may return the current parcel without its full history.
    // Preserve only real status data and timestamps; never invent event dates.
    if (events.length === 0 && currentStatus) {
      events.push({
        status: currentStatus,
        status_name: currentStatus,
        status_date:
          order.updatedAt ||
          order.createdAt ||
          raw.updated_at ||
          raw.created_at ||
          '',
        raw,
      });
    }

    const history = events.map((item) => ({
      status:
        item.rawStatus ||
        item.status ||
        item.event_key ||
        item.state ||
        'UNKNOWN',
      status_name:
        item.status_name ||
        item.label ||
        item.status ||
        item.event_key ||
        item.state ||
        '',
      status_date:
        item.date_status ||
        item.status_date ||
        item.createdAt ||
        item.created_at ||
        item.timestamp ||
        '',
      center: item.hub_name || item.center_name || item.location || '',
      note: [item.reason, item.note, item.comment]
        .filter(Boolean)
        .join(' — '),
      raw: item,
    }));

    if (history.length === 0) {
      return {
        success: false,
        error: 'Aucun statut exploitable retourné par ZR Express.',
      };
    }

    return { success: true, history };
  } catch (err) {
    return {
      success: false,
      error: `Erreur de suivi ZR Express : ${err.message || 'erreur inconnue'}`,
    };
  }
}

async function fetchZRExpressTerritories(
  tenantId,
  apiKey,
  options = {},
  adapterFactory = createZRExpressAdapter
) {
  if (!tenantId || !apiKey) {
    return { success: false, error: 'Identifiants ZR Express requis.' };
  }

  const level = options.level === 'commune' ? 'commune' : 'wilaya';
  const parentId = String(options.parentId || '').trim();

  if (level === 'commune' && !parentId) {
    return {
      success: false,
      error: 'Sélectionnez une wilaya avant de charger ses communes.',
    };
  }

  try {
    const adapter = adapterFactory(tenantId, apiKey);
    const result = await adapter.getTerritories({
      level,
      ...(parentId ? { parentId } : {}),
      pageSize: 100,
    });

    const territories = getZRResultList(result)
      .map((item) => ({
        id: String(item.id || item.uuid || ''),
        name: String(item.name || item.label || ''),
        parentId: String(
          item.parentId ||
          item.parent_id ||
          item.cityId ||
          item.city_id ||
          ''
        ),
        type: level,
        raw: item.raw || item,
      }))
      .filter((item) => item.id && item.name);

    return { success: true, territories };
  } catch (err) {
    return {
      success: false,
      error: `Chargement des territoires ZR Express impossible : ${err.message || 'erreur inconnue'}`,
    };
  }
}

async function fetchZRExpressHubs(
  tenantId,
  apiKey,
  adapterFactory = createZRExpressAdapter
) {
  if (!tenantId || !apiKey) {
    return { success: false, error: 'Identifiants ZR Express requis.' };
  }

  try {
    const adapter = adapterFactory(tenantId, apiKey);
    const result = await adapter.getOffices({ pageSize: 100 });

    const hubs = getZRResultList(result)
      .map((item) => ({
        id: String(item.id || item.uuid || ''),
        name: String(item.name || item.label || ''),
        address: String(item.address || ''),
        cityId: String(
          item.cityId ||
          item.city_id ||
          item.city?.id ||
          item.raw?.city_id ||
          ''
        ),
        districtId: String(
          item.districtId ||
          item.district_id ||
          item.communeId ||
          item.raw?.district_id ||
          ''
        ),
        raw: item.raw || item,
      }))
      .filter((hub) => hub.id && hub.name);

    return { success: true, hubs };
  } catch (err) {
    return {
      success: false,
      error: `Chargement des agences ZR Express impossible : ${err.message || 'erreur inconnue'}`,
    };
  }
}

async function createZRExpressShipment(
  tenantId,
  apiKey,
  shipmentPayload,
  adapterFactory = createZRExpressAdapter
) {
  if (!tenantId || !apiKey) {
    return { success: false, error: 'Identifiants ZR Express requis.' };
  }

  const payload = shipmentPayload || {};

  const orderId = String(payload.orderId || payload.order_id || '').trim();
  const firstName = String(payload.firstName || payload.first_name || '').trim();
  const lastName = String(payload.lastName || payload.last_name || '').trim();
  const phone = String(payload.phone || '').trim();
  const address = String(payload.address || '').trim();
  const cityUuid = String(payload.cityUuid || payload.toWilayaId || '').trim();
  const districtUuid = String(payload.districtUuid || payload.toCommune || '').trim();
  const sourceHubUuid = String(payload.sourceHubUuid || payload.sourceHubId || '').trim();
  const stopDeskId = String(payload.stopDeskId || '').trim();
  const productDescription = String(
    payload.productDescription || payload.product_description || ''
  ).trim();
  const weight = Number(payload.weight);
  const price = Number(payload.price);
  const isStopDesk =
    payload.deliveryType === 'stopdesk' ||
    payload.deliveryType === DELIVERY_TYPE.STOP_DESK ||
    payload.isStopdesk === true;

  if (
    !orderId ||
    !firstName ||
    !lastName ||
    !phone ||
    !cityUuid ||
    !districtUuid ||
    !sourceHubUuid ||
    !productDescription ||
    !Number.isFinite(weight) ||
    weight <= 0 ||
    !Number.isFinite(price) ||
    price < 0
  ) {
    return {
      success: false,
      error: 'Données d’expédition incomplètes ou invalides. Aucun colis envoyé.',
    };
  }

  if (!isStopDesk && !address) {
    return {
      success: false,
      error: 'Adresse de livraison à domicile obligatoire.',
    };
  }

  if (isStopDesk && !stopDeskId) {
    return {
      success: false,
      error: 'Sélectionnez une agence Stop Desk valide.',
    };
  }

  const notes = [
    `zr_city:${cityUuid}`,
    `zr_district:${districtUuid}`,
    `zr_hub:${sourceHubUuid}`,
  ].join('|');

  if (payload.freeShipping === true) {
    return {
      success: false,
      error: 'La prise en charge des frais de livraison par le magasin n’est pas encore prise en charge par cette intégration ZR Express. Choisissez les frais à la charge du client.',
    };
  }

  const orderData = new CreateOrderData({
    orderId,
    firstName,
    lastName,
    phone,
    address,
    toWilayaId: cityUuid,
    toCommune: districtUuid,
    productDescription,
    price,
    deliveryType: isStopDesk
      ? DELIVERY_TYPE.STOP_DESK
      : DELIVERY_TYPE.HOME,
    freeShipping: payload.freeShipping === true,
    stopDeskId: isStopDesk ? stopDeskId : null,
    weight,
    notes,
  });

  // Set this immediately before the remote creation call.
  // Never retry automatically when the outcome is uncertain.
  let submissionStarted = false;

  try {
    const adapter = adapterFactory(tenantId, apiKey);

    submissionStarted = true;
    const order = await adapter.createOrder(orderData);

    const raw = order?.raw || {};
    const trackingNumber = String(
      order?.trackingNumber ||
      order?.tracking ||
      raw.trackingNumber ||
      raw.tracking_number ||
      raw.tracking ||
      ''
    ).trim();

    if (!trackingNumber) {
      return {
        success: false,
        outcomeUnknown: true,
        error: 'Colis potentiellement créé, mais suivi absent. Vérifiez votre espace ZR Express avant toute nouvelle tentative.',
      };
    }

    return {
      success: true,
      trackingNumber,
      importId: String(raw.id || order.id || ''),
      data: raw,
    };
  } catch (err) {
    const status = Number(err.status || err.statusCode || err.response?.status);
    const definiteRejection =
      [400, 401, 403, 404, 422].includes(status);

    if (submissionStarted && !definiteRejection) {
      return {
        success: false,
        outcomeUnknown: true,
        error: 'Résultat incertain. Vérifiez votre espace ZR Express avant toute nouvelle tentative.',
      };
    }

    return {
      success: false,
      error: err.message || 'Échec de création de l’expédition ZR Express.',
    };
  }
}

module.exports = {
  saveEncryptedCredentials,
  getDecryptedCredentials,
  getCredentialStatus,
  removeCredentials,
  testYalidineConnection,
  fetchYalidineCenters,
  fetchYalidineTracking,
  createYalidineShipment,
  testZRExpressConnection,
  fetchZRExpressTracking,
  fetchZRExpressTerritories,
  fetchZRExpressHubs,
  createZRExpressShipment,
};
