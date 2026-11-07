/**
 * TechDesk DZ — Wireless Phone Barcode Scanner Service
 * Secure local network session manager, pairing token generator,
 * and SSE event dispatcher for real-time phone-to-PC communication.
 */

import os from 'os';
import crypto from 'crypto';

export interface ScannerSession {
  id: string;
  token: string;
  createdAt: number;
  lastActive: number;
  connected: boolean;
  phoneInfo?: string;
  scansCount: number;
  lastScannedCode?: string;
}

export interface ScanResult {
  code: string;
  timestamp: number;
}

// In-memory active session store
const activeSessions = new Map<string, ScannerSession>();
// SSE subscribers map: sessionId -> Set of SSE response senders
const sseSubscribers = new Map<string, Set<(data: string) => void>>();

/** Comprehensive network interface inspection and diagnostics */
export interface NetworkCandidate {
  name: string;
  address: string;
  score: number;
  isPrivate: boolean;
  isHotspotLikely: boolean;
  type: 'wifi' | 'ethernet' | 'other';
}

/** Comprehensive network interface inspection and diagnostics */
export interface NetworkDiagnosticInfo {
  hasValidIp: boolean;
  selectedIp: string | null;
  status: 'ready' | 'no_network' | 'apipa_only' | 'virtual_only';
  candidates: NetworkCandidate[];
  warningMessage: string | null;
}

export function getNetworkDiagnostics(): NetworkDiagnosticInfo {
  const interfaces = os.networkInterfaces();
  const validCandidates: NetworkCandidate[] = [];
  let foundApipa = false;
  let foundVirtualOnly = false;
  let nonLoopbackCount = 0;

  const ignoredKeywords = [
    'virtual',
    'vnic',
    'vethernet',
    'wsl',
    'hyper-v',
    'hyperv',
    'tap',
    'vpn',
    'tun',
    'bluetooth',
    'pseudo',
    'teredo',
    'isatap',
    'vmware',
    'virtualbox',
    'virbr',
    'docker',
    'container',
    'npcap',
    'bridge',
    'loopback',
    'host-only',
  ];

  for (const devName in interfaces) {
    const iface = interfaces[devName];
    if (!iface) continue;

    const lowerName = devName.toLowerCase();
    const isVirtual = ignoredKeywords.some((kw) => lowerName.includes(kw));

    for (const alias of iface) {
      if (alias.family === 'IPv4' && !alias.internal) {
        nonLoopbackCount++;
        const addr = alias.address;

        // Strict rejection: NEVER allow 127.*, 0.0.0.0, or APIPA 169.254.*
        if (addr.startsWith('127.') || addr === '0.0.0.0') {
          continue;
        }

        if (addr.startsWith('169.254.')) {
          foundApipa = true;
          continue; // Strictly discard APIPA
        }

        if (isVirtual) {
          foundVirtualOnly = true;
          continue; // Strictly discard virtual/VPN interfaces
        }

        // Verify valid IPv4 private subnet (RFC 1918)
        const parts = addr.split('.').map((p) => parseInt(p, 10));
        if (parts.length !== 4 || parts.some(isNaN)) {
          continue;
        }

        const is192_168 = parts[0] === 192 && parts[1] === 168;
        const is10 = parts[0] === 10;
        const is172_private = parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
        const isPrivate = is192_168 || is10 || is172_private;

        let score = 0;
        let type: 'wifi' | 'ethernet' | 'other' = 'other';
        let isHotspotLikely = false;

        // Prioritize Wi-Fi / WLAN interfaces
        if (
          lowerName.includes('wi-fi') ||
          lowerName.includes('wireless') ||
          lowerName.includes('wlan') ||
          lowerName.includes('hotspot') ||
          lowerName.includes('wi_fi') ||
          lowerName.includes('802.11')
        ) {
          score += 100;
          type = 'wifi';
        } else if (
          lowerName.includes('ethernet') ||
          lowerName.includes('lan') ||
          lowerName.includes('eth') ||
          lowerName.includes('en')
        ) {
          score += 40;
          type = 'ethernet';
        }

        // Prioritize Android mobile hotspot common IP ranges
        if (addr.startsWith('192.168.43.')) {
          // Android default hotspot subnet
          score += 120;
          isHotspotLikely = true;
        } else if (addr.startsWith('192.168.137.')) {
          // Windows mobile hotspot subnet
          score += 100;
          isHotspotLikely = true;
        } else if (is192_168) {
          score += 50;
        } else if (is10 || is172_private) {
          score += 30;
        }

        if (isPrivate) {
          validCandidates.push({
            name: devName,
            address: addr,
            score,
            isPrivate,
            isHotspotLikely,
            type,
          });
        }
      }
    }
  }

  // Sort candidates by score descending
  validCandidates.sort((a, b) => b.score - a.score);

  if (validCandidates.length > 0) {
    const selected = validCandidates[0];
    return {
      hasValidIp: true,
      selectedIp: selected.address,
      status: 'ready',
      candidates: validCandidates,
      warningMessage: null,
    };
  }

  // If no valid candidates found, NEVER fall back to APIPA or loopback!
  if (foundApipa) {
    return {
      hasValidIp: false,
      selectedIp: null,
      status: 'apipa_only',
      candidates: [],
      warningMessage:
        "Aucune adresse réseau utilisable détectée. L'adresse 169.254.x.x (APIPA) indique que le PC n'est pas connecté à un réseau fonctionnel. Veuillez activer le Point d'accès (Hotspot) Wi-Fi sur votre smartphone et connecter ce PC à ce réseau.",
    };
  }

  if (foundVirtualOnly && nonLoopbackCount > 0) {
    return {
      hasValidIp: false,
      selectedIp: null,
      status: 'virtual_only',
      candidates: [],
      warningMessage:
        "Seuls des adaptateurs virtuels ou VPN ont été détectés. Veuillez activer le Wi-Fi de ce PC et vous connecter au Point d'accès mobile de votre smartphone.",
    };
  }

  return {
    hasValidIp: false,
    selectedIp: null,
    status: 'no_network',
    candidates: [],
    warningMessage:
      "Aucune connexion Wi-Fi ou réseau local active détectée. Activez le Point d'accès mobile (Hotspot) sur votre téléphone Android et connectez votre ordinateur à ce Wi-Fi pour scanner.",
  };
}

/** Find non-internal, non-APIPA IPv4 address for local network / hotspot, or null */
export function getLocalIpAddress(): string | null {
  const diag = getNetworkDiagnostics();
  return diag.selectedIp;
}

/** Clean up sessions older than 15 minutes */
function cleanupExpiredSessions(): void {
  const now = Date.now();
  const maxAge = 15 * 60 * 1000;
  for (const [id, session] of activeSessions.entries()) {
    if (now - session.lastActive > maxAge) {
      activeSessions.delete(id);
      sseSubscribers.delete(id);
    }
  }
}

export type CreateSessionResult =
  | {
      success: true;
      session: ScannerSession;
      mobileUrl: string;
      ipAddress: string;
      diagnostics: NetworkDiagnosticInfo;
    }
  | {
      success: false;
      error: 'NO_VALID_NETWORK_IP';
      message: string;
      diagnostics: NetworkDiagnosticInfo;
      session: null;
      mobileUrl: null;
      ipAddress: null;
    };

/** Create a new authenticated desktop scanning session */
export function createSession(
  port: number = 3000,
  baseUrlOverride?: string | null
): CreateSessionResult {
  cleanupExpiredSessions();

  const diagnostics = getNetworkDiagnostics();

  // 1. If an externally reachable base URL is provided (e.g. hosted HTTPS preview)
  if (baseUrlOverride && typeof baseUrlOverride === 'string') {
    const trimmedBase = baseUrlOverride.trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(trimmedBase);
      const hostname = parsed.hostname.toLowerCase();
      const isInvalidHost =
        hostname === 'localhost' ||
        hostname.startsWith('127.') ||
        hostname === '0.0.0.0' ||
        hostname.startsWith('169.254.');

      if (!isInvalidHost && (parsed.protocol === 'https:' || parsed.protocol === 'http:')) {
        const id = 'sess_' + crypto.randomBytes(8).toString('hex');
        const token = 'tok_' + crypto.randomBytes(16).toString('hex');

        const session: ScannerSession = {
          id,
          token,
          createdAt: Date.now(),
          lastActive: Date.now(),
          connected: false,
          scansCount: 0,
        };

        activeSessions.set(id, session);
        sseSubscribers.set(id, new Set());

        const mobileUrl = `${trimmedBase}/#/scanner?session=${id}&token=${token}`;
        const ipAddress = hostname;

        return {
          success: true,
          session,
          mobileUrl,
          ipAddress,
          diagnostics: {
            ...diagnostics,
            hasValidIp: true,
            selectedIp: ipAddress,
            status: 'ready',
          },
        };
      }
    } catch (e) {
      console.warn('Invalid baseUrlOverride in createSession:', e);
    }
  }

  // 2. Standard LAN network discovery (Electron or local Wi-Fi / Hotspot)
  if (!diagnostics.hasValidIp || !diagnostics.selectedIp) {
    return {
      success: false,
      error: 'NO_VALID_NETWORK_IP',
      message:
        diagnostics.warningMessage ||
        'Aucune adresse IP réseau local valide disponible pour le scanner mobile.',
      diagnostics,
      session: null,
      mobileUrl: null,
      ipAddress: null,
    };
  }

  const id = 'sess_' + crypto.randomBytes(8).toString('hex');
  const token = 'tok_' + crypto.randomBytes(16).toString('hex');
  const ipAddress = diagnostics.selectedIp;

  const session: ScannerSession = {
    id,
    token,
    createdAt: Date.now(),
    lastActive: Date.now(),
    connected: false,
    scansCount: 0,
  };

  activeSessions.set(id, session);
  sseSubscribers.set(id, new Set());

  // URL pointing to mobile scanner SPA route
  const mobileUrl = `http://${ipAddress}:${port}/#/scanner?session=${id}&token=${token}`;

  return {
    success: true,
    session,
    mobileUrl,
    ipAddress,
    diagnostics,
  };
}

/** Verify if session exists and token is valid */
export function validateSession(id: string, token: string): ScannerSession | null {
  cleanupExpiredSessions();
  const session = activeSessions.get(id);
  if (!session) return null;
  if (session.token !== token) return null;

  session.lastActive = Date.now();
  return session;
}

/** Cancel and destroy session */
export function cancelSession(id: string): boolean {
  const session = activeSessions.get(id);
  if (session) {
    notifySubscribers(id, { type: 'cancelled', message: 'Session cancelled by desktop' });
  }
  activeSessions.delete(id);
  sseSubscribers.delete(id);
  return true;
}

/** Mark phone as connected */
export function setPhoneConnected(id: string, token: string, userAgent?: string): boolean {
  const session = validateSession(id, token);
  if (!session) return false;

  session.connected = true;
  session.phoneInfo = userAgent || 'Mobile Device';
  session.lastActive = Date.now();

  notifySubscribers(id, { type: 'connected', phoneInfo: session.phoneInfo });
  return true;
}

/** Register SSE subscriber for desktop session events */
export function subscribeSessionEvents(
  id: string,
  token: string,
  sendFn: (data: string) => void
): () => void {
  const session = validateSession(id, token);
  if (!session) {
    sendFn(JSON.stringify({ type: 'error', message: 'Invalid session' }));
    return () => {};
  }

  let subscribers = sseSubscribers.get(id);
  if (!subscribers) {
    subscribers = new Set();
    sseSubscribers.set(id, subscribers);
  }

  subscribers.add(sendFn);

  // Send initial state message
  sendFn(JSON.stringify({ type: 'init', connected: session.connected, phoneInfo: session.phoneInfo }));

  // Return unsubscribe callback
  return () => {
    const set = sseSubscribers.get(id);
    if (set) {
      set.delete(sendFn);
    }
  };
}

/** Notify all desktop SSE subscribers for a session */
function notifySubscribers(sessionId: string, payload: Record<string, any>): void {
  const subscribers = sseSubscribers.get(sessionId);
  if (!subscribers) return;

  const dataStr = JSON.stringify(payload);
  for (const sendFn of subscribers) {
    try {
      sendFn(dataStr);
    } catch {
      // Listener closed
      subscribers.delete(sendFn);
    }
  }
}

/** Submit a scanned barcode from mobile to PC */
export function submitBarcodeScan(
  id: string,
  token: string,
  barcode: string
): { success: boolean; error?: string; barcode?: string } {
  const session = validateSession(id, token);
  if (!session) {
    return { success: false, error: 'Session invalide ou expirée.' };
  }

  const cleanCode = barcode.trim();
  if (!cleanCode) {
    return { success: false, error: 'Code-barres vide.' };
  }

  session.scansCount += 1;
  session.lastScannedCode = cleanCode;
  session.lastActive = Date.now();

  notifySubscribers(id, {
    type: 'scan',
    barcode: cleanCode,
    timestamp: Date.now(),
  });

  return { success: true, barcode: cleanCode };
}

/** Retrieve current session details */
export function getSessionStatus(id: string, token: string): ScannerSession | null {
  return validateSession(id, token);
}
