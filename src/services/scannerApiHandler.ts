/**
 * TechDesk DZ — Scanner API HTTP Request Handler
 * Implements endpoints for:
 * 1. Direct USB-tethered native Android scanner (/api/usb-scanner/*)
 * 2. Legacy/preview scanner endpoints (/api/scanner/*)
 */

import http from 'http';
import {
  createSession,
  cancelSession,
  setPhoneConnected,
  submitBarcodeScan,
  subscribeSessionEvents,
  getSessionStatus,
  getNetworkDiagnostics,
} from './scannerService.ts';
import {
  getOrCreateInstallationIdentity,
  getUsbTetherDiagnostics,
  generatePairingCode,
  pairDevice,
  authenticateDeviceToken,
  submitScanEvent,
  revokeDevice,
  setActiveContext,
  getActiveContext,
  addSseSubscriber,
  validateRequestSource,
  isLoopbackIp,
  normalizeIp,
  resetUsbScannerStateForTesting,
  getPositivelyIdentifiedUsbInterface,
  isIpInSubnet,
} from './usbScannerService.ts';

/** Helper to parse JSON body from incoming HTTP request */
async function parseJsonBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1e6) {
        // 1MB limit for security
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

/** Helper to send JSON responses with CORS headers */
function sendJson(res: http.ServerResponse, statusCode: number, payload: any): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-cache',
  });
  res.end(JSON.stringify(payload));
}

/** Main API router for /api/scanner/* and /api/usb-scanner/* endpoints */
export async function handleScannerApiRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  serverPort: number = 3000
): Promise<boolean> {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  // Handle CORS Preflight OPTIONS
  if (
    req.method === 'OPTIONS' &&
    (pathname.startsWith('/api/scanner') || pathname.startsWith('/api/usb-scanner'))
  ) {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return true;
  }

  const rawRemote =
    (req.socket && req.socket.remoteAddress) ||
    (req.connection && (req.connection as any).remoteAddress) ||
    (req as any).remoteAddress;
  const clientIp = normalizeIp(rawRemote || '127.0.0.1');
  const isLoopback = isLoopbackIp(clientIp);

  // =========================================================================
  // USB-TETHERED SCANNER ENDPOINTS (/api/usb-scanner/*)
  // =========================================================================

  // 1. GET /api/usb-scanner/identify
  // Minimal public identification for Android local subnet discovery
  if (req.method === 'GET' && pathname === '/api/usb-scanner/identify') {
    const auth = validateRequestSource(rawRemote);
    if (!auth.allowed) {
      sendJson(res, 403, {
        success: false,
        error: auth.reason || 'FORBIDDEN_NETWORK: Accès réservé au réseau USB-tethering.',
      });
      return true;
    }

    const identity = getOrCreateInstallationIdentity();
    sendJson(res, 200, {
      appName: 'TechDesk DZ',
      protocolVersion: '1.0.0',
      installationReference: identity.installationReference,
      ready: true,
      serverTime: Date.now(),
    });
    return true;
  }

  // 2. GET /api/usb-scanner/status
  // Full desktop status and USB diagnostics (Desktop-only loopback)
  if (req.method === 'GET' && pathname === '/api/usb-scanner/status') {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: 'FORBIDDEN: Cette opération est réservée au bureau local (loopback uniquement).',
      });
      return true;
    }

    const diag = getUsbTetherDiagnostics(serverPort);
    sendJson(res, 200, {
      success: true,
      ...diag,
    });
    return true;
  }

  // 3. POST /api/usb-scanner/pairing-code
  // Desktop triggers generation of 6-digit one-time pairing code (Desktop-only loopback)
  if (req.method === 'POST' && pathname === '/api/usb-scanner/pairing-code') {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: 'FORBIDDEN: Cette opération est réservée au bureau local (loopback uniquement).',
      });
      return true;
    }

    const result = generatePairingCode();
    sendJson(res, result.success ? 200 : 429, result);
    return true;
  }

  // 4. POST /api/usb-scanner/pair
  // Android native companion app pairs using installation reference & 6-digit code (USB-only)
  if (req.method === 'POST' && pathname === '/api/usb-scanner/pair') {
    const auth = validateRequestSource(rawRemote);
    if (!auth.allowed) {
      sendJson(res, 403, {
        success: false,
        error: auth.reason || 'FORBIDDEN_NETWORK: Accès réservé au réseau USB-tethering.',
      });
      return true;
    }

    const body = await parseJsonBody(req);
    const result = pairDevice({
      installationReference: body.installationReference,
      pairingCode: body.pairingCode,
      deviceName: body.deviceName,
      deviceModel: body.deviceModel,
    });
    sendJson(res, result.statusCode || (result.success ? 200 : 400), result);
    return true;
  }

  // 5. POST /api/usb-scanner/heartbeat
  // Android app checks connection and keeps session alive (USB-only)
  if (req.method === 'POST' && pathname === '/api/usb-scanner/heartbeat') {
    const auth = validateRequestSource(rawRemote);
    if (!auth.allowed) {
      sendJson(res, 403, {
        success: false,
        error: auth.reason || 'FORBIDDEN_NETWORK: Accès réservé au réseau USB-tethering.',
      });
      return true;
    }

    const authHeader = (req.headers.authorization as string) || '';
    const body = await parseJsonBody(req);
    const token = authHeader || body.deviceToken;
    const device = authenticateDeviceToken(token);

    if (!device) {
      sendJson(res, 401, {
        success: false,
        error: 'UNAUTHORIZED: Appareil non autorisé ou révoqué.',
      });
      return true;
    }

    sendJson(res, 200, {
      success: true,
      activeContext: getActiveContext(),
      serverTime: Date.now(),
    });
    return true;
  }

  // 6. POST /api/usb-scanner/submit
  // Android app sends scanned barcode directly (USB-only)
  if (req.method === 'POST' && pathname === '/api/usb-scanner/submit') {
    const auth = validateRequestSource(rawRemote);
    if (!auth.allowed) {
      sendJson(res, 403, {
        success: false,
        error: auth.reason || 'FORBIDDEN_NETWORK: Accès réservé au réseau USB-tethering.',
      });
      return true;
    }

    const authHeader = (req.headers.authorization as string) || '';
    const body = await parseJsonBody(req);
    const token = authHeader || body.deviceToken;

    const result = submitScanEvent({
      deviceToken: token,
      scanId: body.scanId,
      barcode: body.barcode,
      format: body.format,
      timestamp: body.timestamp,
    });

    sendJson(res, result.statusCode || (result.success ? 200 : 400), result);
    return true;
  }

  // 7. POST /api/usb-scanner/disconnect / revoke
  // Desktop revocation (Desktop-only loopback)
  if (
    req.method === 'POST' &&
    (pathname === '/api/usb-scanner/disconnect' || pathname === '/api/usb-scanner/revoke')
  ) {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: 'FORBIDDEN: Cette opération est réservée au bureau local (loopback uniquement).',
      });
      return true;
    }

    const body = await parseJsonBody(req);
    const ok = revokeDevice(body.deviceId);
    sendJson(res, 200, { success: ok });
    return true;
  }

  // 8. POST /api/usb-scanner/context
  // Change active destination context ('pos' | 'products' | 'auto') (Desktop-only loopback)
  if (req.method === 'POST' && pathname === '/api/usb-scanner/context') {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: 'FORBIDDEN: Cette opération est réservée au bureau local (loopback uniquement).',
      });
      return true;
    }

    const body = await parseJsonBody(req);
    if (body.context === 'pos' || body.context === 'products' || body.context === 'auto') {
      setActiveContext(body.context);
    }
    sendJson(res, 200, { success: true, activeContext: getActiveContext() });
    return true;
  }

  // 9. GET /api/usb-scanner/events (SSE event stream for desktop UI) (Desktop-only loopback)
  if (req.method === 'GET' && pathname === '/api/usb-scanner/events') {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: 'FORBIDDEN: Le flux d\'événements SSE est strictement réservé au bureau local.',
      });
      return true;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    res.write('event: connected\ndata: {"status":"listening"}\n\n');

    const unsubscribe = addSseSubscriber((payload) => {
      res.write(payload);
    });

    const pingInterval = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(pingInterval);
      unsubscribe();
    });

    return true;
  }

  // =========================================================================
  // PREVIEW / LEGACY ENDPOINTS (/api/scanner/*)
  // =========================================================================

  // GET /api/scanner/diagnostics
  if (req.method === 'GET' && pathname === '/api/scanner/diagnostics') {
    const diag = getNetworkDiagnostics();
    sendJson(res, 200, {
      success: true,
      ...diag,
      port: serverPort,
    });
    return true;
  }

  // POST /api/scanner/session/start
  if (req.method === 'POST' && pathname === '/api/scanner/session/start') {
    const body = await parseJsonBody(req);
    const clientBaseUrl =
      body.clientBaseUrl ||
      req.headers.origin ||
      (req.headers.host ? `http://${req.headers.host}` : undefined);
    const result = createSession(serverPort, clientBaseUrl);
    if (!result.success) {
      sendJson(res, 200, {
        success: false,
        error: result.error,
        message: result.message,
        diagnostics: result.diagnostics,
        port: serverPort,
      });
      return true;
    }

    sendJson(res, 200, {
      success: true,
      sessionId: result.session.id,
      token: result.session.token,
      mobileUrl: result.mobileUrl,
      ipAddress: result.ipAddress,
      diagnostics: result.diagnostics,
      port: serverPort,
    });
    return true;
  }

  // POST /api/scanner/session/cancel
  if (req.method === 'POST' && pathname === '/api/scanner/session/cancel') {
    const body = await parseJsonBody(req);
    const { sessionId } = body;
    if (sessionId) {
      cancelSession(sessionId);
    }
    sendJson(res, 200, { success: true });
    return true;
  }

  // GET /api/scanner/session/status
  if (req.method === 'GET' && pathname === '/api/scanner/session/status') {
    const sessionId = urlObj.searchParams.get('session');
    const token = urlObj.searchParams.get('token');
    if (!sessionId || !token) {
      sendJson(res, 400, { success: false, error: 'Session et token requis' });
      return true;
    }

    const session = getSessionStatus(sessionId, token);
    if (!session) {
      sendJson(res, 401, { success: false, error: 'Session invalide ou expirée' });
      return true;
    }

    sendJson(res, 200, {
      success: true,
      connected: session.connected,
      scansCount: session.scansCount,
      phoneInfo: session.phoneInfo,
    });
    return true;
  }

  // POST /api/scanner/connect (Handshake)
  if (req.method === 'POST' && pathname === '/api/scanner/connect') {
    const body = await parseJsonBody(req);
    const { session: sessionId, token } = body;
    if (!sessionId || !token) {
      sendJson(res, 400, { success: false, error: 'Session et token requis' });
      return true;
    }

    const userAgent = (req.headers['user-agent'] as string) || 'Mobile Browser';
    const ok = setPhoneConnected(sessionId, token, userAgent);
    if (!ok) {
      sendJson(res, 401, { success: false, error: 'Session invalide ou expirée' });
      return true;
    }

    sendJson(res, 200, { success: true, message: 'Smartphone connecté avec succès' });
    return true;
  }

  // POST /api/scanner/scan (Submit barcode)
  if (req.method === 'POST' && pathname === '/api/scanner/scan') {
    const body = await parseJsonBody(req);
    const { session: sessionId, token, code } = body;

    if (!sessionId || !token || !code) {
      sendJson(res, 400, { success: false, error: 'Paramètres manquants (session, token, code)' });
      return true;
    }

    const result = submitBarcodeScan(sessionId, token, code);
    if (!result.success) {
      sendJson(res, 401, { success: false, error: 'Session invalide ou expirée' });
      return true;
    }

    sendJson(res, 200, {
      success: true,
      code: result.barcode,
      timestamp: Date.now(),
    });
    return true;
  }

  // GET /api/scanner/events (SSE)
  if (req.method === 'GET' && pathname === '/api/scanner/events') {
    const sessionId = urlObj.searchParams.get('session');
    const token = urlObj.searchParams.get('token');

    if (!sessionId || !token) {
      sendJson(res, 400, { success: false, error: 'Session et token requis' });
      return true;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    res.write('event: connected\ndata: {"status":"connected"}\n\n');

    const unsubscribe = subscribeSessionEvents(sessionId, token, (eventData) => {
      res.write(eventData);
    });

    const pingInterval = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(pingInterval);
      unsubscribe();
    });

    return true;
  }

  return false;
}

// Re-export USB scanner service functions for electron/main.cjs and test suites
export {
  getUsbTetherDiagnostics,
  generatePairingCode,
  revokeDevice,
  setActiveContext,
  getActiveContext,
  getOrCreateInstallationIdentity,
  pairDevice,
  authenticateDeviceToken,
  submitScanEvent,
  validateRequestSource,
  isLoopbackIp,
  normalizeIp,
  resetUsbScannerStateForTesting,
  getPositivelyIdentifiedUsbInterface,
  isIpInSubnet,
};
