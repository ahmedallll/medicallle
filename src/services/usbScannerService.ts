/**
 * TechDesk DZ — USB-Tethered Android Scanner Service
 * Direct local communication over USB network tethering.
 * Manages persistent installation identity, cryptographic pairing codes,
 * secure device tokens, rate-limiting, and scan deduplication.
 */

import os from 'os';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface InstallationIdentity {
  installationId: string;
  installationReference: string;
  createdAt: string;
}

export interface PairingCodeRecord {
  code: string;
  createdAt: number;
  expiresAt: number;
  used: boolean;
}

export interface PairedDeviceRecord {
  deviceId: string;
  deviceToken: string;
  deviceName: string;
  deviceModel: string;
  pairedAt: number;
  lastActive: number;
  revoked: boolean;
}

export interface UsbNetworkInterfaceInfo {
  name: string;
  address: string;
  subnetMask?: string;
  isLikelyUsbTether: boolean;
  score: number;
  description?: string;
  gateway?: string;
}

export interface UsbScannerDiagnostics {
  status: 'usb_connected' | 'network_ready' | 'no_usb_tether' | 'apipa_only';
  hasUsbTether: boolean;
  selectedIp: string | null;
  serverPort: number;
  interfaces: UsbNetworkInterfaceInfo[];
  installationReference: string;
  isPaired: boolean;
  activeDevice: {
    deviceId: string;
    deviceName: string;
    deviceModel: string;
    pairedAt: number;
    lastActive: number;
  } | null;
  activePairingCode: {
    code: string;
    expiresInSeconds: number;
  } | null;
  activeContext: 'pos' | 'products' | 'auto';
  recentScansCount: number;
}

// In-memory runtime state (synced with persistent disk file)
let cachedIdentity: InstallationIdentity | null = null;
let currentPairingCode: PairingCodeRecord | null = null;
let pairedDevices = new Map<string, PairedDeviceRecord>();
let activeContext: 'pos' | 'products' | 'auto' = 'auto';

// Rate limiting for pairing attempts (max 5 failed attempts per 15 minutes)
let failedPairingAttempts = 0;
let lockoutUntil = 0;

// Scan deduplication cache (LRU set of last 500 scanIds within 60 seconds)
const recentScansCache = new Map<string, number>();

// SSE & Local Subscribers for scan events
type ScanListener = (event: {
  scanId: string;
  barcode: string;
  format?: string;
  timestamp: number;
  sourceDevice: string;
  context: string;
}) => void;

const scanListeners = new Set<ScanListener>();
const sseSubscribers = new Set<(payload: string) => void>();

/** Determine persistent user-data directory for identity storage */
function getUserDataDir(): string {
  try {
    if (process.env.USER_DATA_DIR && fs.existsSync(process.env.USER_DATA_DIR)) {
      return process.env.USER_DATA_DIR;
    }
    // Electron app path if running in main process
    const electron = (global as any).electronApp || (process as any).electronApp;
    if (electron && typeof electron.getPath === 'function') {
      const uDir = electron.getPath('userData');
      if (!fs.existsSync(uDir)) {
        try {
          fs.mkdirSync(uDir, { recursive: true });
        } catch {}
      }
      return uDir;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const electronMod = require('electron');
      const app = electronMod.app || electronMod.remote?.app;
      if (app && typeof app.getPath === 'function') {
        const uDir = app.getPath('userData');
        if (!fs.existsSync(uDir)) {
          try {
            fs.mkdirSync(uDir, { recursive: true });
          } catch {}
        }
        return uDir;
      }
    } catch {}
  } catch {}

  const fallbackDir = path.join(process.cwd(), 'user-data');
  if (!fs.existsSync(fallbackDir)) {
    try {
      fs.mkdirSync(fallbackDir, { recursive: true });
    } catch {}
  }
  return fallbackDir;
}

function getIdentityFilePath(): string {
  const dir = getUserDataDir();
  const targetPath = path.join(dir, 'usb-scanner-identity.json');
  // Safe migration: preserve existing identity if found in fallback directory
  if (!fs.existsSync(targetPath)) {
    const fallbackPath = path.join(process.cwd(), 'user-data', 'usb-scanner-identity.json');
    if (fs.existsSync(fallbackPath) && fallbackPath !== targetPath) {
      try {
        fs.copyFileSync(fallbackPath, targetPath);
      } catch (err) {
        console.warn('Could not copy fallback identity file:', err);
      }
    }
  }
  return targetPath;
}

/** Reset in-memory state for unit and regression tests */
export function resetUsbScannerStateForTesting(): void {
  cachedIdentity = null;
  currentPairingCode = null;
  pairedDevices.clear();
  activeContext = 'auto';
  failedPairingAttempts = 0;
  lockoutUntil = 0;
  recentScansCache.clear();
}

/** Generate a clean, human-readable installation reference like TDZ-A7K29M */
function generateReadableReference(): string {
  // Use uppercase characters excluding confusing characters like 0, O, 1, I
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let ref = 'TDZ-';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    ref += chars[bytes[i] % chars.length];
  }
  return ref;
}

/**
 * Get or initialize persistent installation identity.
 * Strictly preserved across ordinary restarts.
 */
export function getOrCreateInstallationIdentity(): InstallationIdentity {
  if (cachedIdentity) return cachedIdentity;

  const filePath = getIdentityFilePath();
  if (fs.existsSync(filePath)) {
    try {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (data && data.installationId && data.installationReference) {
        cachedIdentity = {
          installationId: data.installationId,
          installationReference: data.installationReference,
          createdAt: data.createdAt || new Date().toISOString(),
        };
        // Load paired devices if present
        if (Array.isArray(data.pairedDevices)) {
          pairedDevices.clear();
          data.pairedDevices.forEach((dev: PairedDeviceRecord) => {
            if (dev && dev.deviceToken) {
              pairedDevices.set(dev.deviceToken, dev);
            }
          });
        }
        return cachedIdentity;
      }
    } catch (err) {
      console.warn('Could not read usb-scanner-identity.json, generating fresh identity:', err);
    }
  }

  // Generate new persistent identity
  const newId: InstallationIdentity = {
    installationId: crypto.randomUUID ? crypto.randomUUID() : 'inst_' + crypto.randomBytes(16).toString('hex'),
    installationReference: generateReadableReference(),
    createdAt: new Date().toISOString(),
  };

  cachedIdentity = newId;
  persistIdentityToDisk();
  return newId;
}

/** Persist current identity and paired devices to disk */
function persistIdentityToDisk(): void {
  try {
    const filePath = getIdentityFilePath();
    const currentId = getOrCreateInstallationIdentity();
    const payload = {
      installationId: currentId.installationId,
      installationReference: currentId.installationReference,
      createdAt: currentId.createdAt,
      pairedDevices: Array.from(pairedDevices.values()),
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Unable to persist usb-scanner-identity to disk:', err);
  }
}

import { execFileSync, execFile } from 'child_process';

interface WindowsAdapterMetadata {
  name: string;
  description: string;
  interfaceIndex: number;
  status: string;
  physicalMediaType: string;
  pnpDeviceId: string;
  ipv4Addresses: string[];
  prefixLengths: number[];
  gateways: string[];
}

let cachedWindowsAdapters: WindowsAdapterMetadata[] = [];
let lastWindowsAdaptersFetch = 0;
let isFetchingWindowsAdapters = false;

function parseWindowsAdaptersOutput(output: string): WindowsAdapterMetadata[] {
  try {
    if (!output || !output.trim()) return [];
    let parsed = JSON.parse(output.trim());
    if (!Array.isArray(parsed)) {
      parsed = [parsed];
    }
    return parsed.map((item: any) => ({
      name: item.name || '',
      description: item.description || '',
      interfaceIndex: item.interfaceIndex || 0,
      status: item.status || '',
      physicalMediaType: item.physicalMediaType || '',
      pnpDeviceId: item.pnpDeviceId || '',
      ipv4Addresses: Array.isArray(item.ipv4Addresses)
        ? item.ipv4Addresses.filter(Boolean)
        : (item.ipv4Addresses ? [item.ipv4Addresses] : []),
      prefixLengths: Array.isArray(item.prefixLengths)
        ? item.prefixLengths
        : (item.prefixLengths !== undefined ? [item.prefixLengths] : []),
      gateways: Array.isArray(item.gateways)
        ? item.gateways.filter((g: string) => g && g !== '0.0.0.0')
        : (item.gateways && item.gateways !== '0.0.0.0' ? [item.gateways] : []),
    }));
  } catch {
    return [];
  }
}

const PS_COMMAND = `$ErrorActionPreference='SilentlyContinue';Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | ForEach-Object { $idx = $_.InterfaceIndex; $ips = Get-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 | Where-Object {$_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*'}; $routes = Get-NetRoute -InterfaceIndex $idx -DestinationPrefix '0.0.0.0/0'; [PSCustomObject]@{ name = $_.Name; description = $_.InterfaceDescription; interfaceIndex = $idx; status = [string]$_.Status; physicalMediaType = [string]$_.PhysicalMediaType; pnpDeviceId = $_.PnPDeviceID; ipv4Addresses = @($ips.IPAddress); prefixLengths = @($ips.PrefixLength); gateways = @($routes.NextHop) } } | ConvertTo-Json -Compress`;

function triggerBackgroundWindowsAdapterRefresh(): void {
  if (process.platform !== 'win32' || isFetchingWindowsAdapters) return;
  isFetchingWindowsAdapters = true;

  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', PS_COMMAND],
    { timeout: 2500, encoding: 'utf-8', windowsHide: true },
    (error, stdout) => {
      isFetchingWindowsAdapters = false;
      if (!error && stdout) {
        const adapters = parseWindowsAdaptersOutput(stdout);
        if (adapters.length > 0) {
          cachedWindowsAdapters = adapters;
          lastWindowsAdaptersFetch = Date.now();
        }
      }
    }
  );
}

function fetchWindowsAdaptersSync(): WindowsAdapterMetadata[] {
  if (process.platform !== 'win32') return [];
  const now = Date.now();

  // If cache is fresh (< 3000ms), return it
  if (now - lastWindowsAdaptersFetch < 3000 && cachedWindowsAdapters.length > 0) {
    return cachedWindowsAdapters;
  }

  // If cache exists but is slightly stale, return cached immediately and trigger async update
  if (cachedWindowsAdapters.length > 0) {
    triggerBackgroundWindowsAdapterRefresh();
    return cachedWindowsAdapters;
  }

  // First call or empty cache: run bounded sync query
  try {
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_COMMAND], {
      timeout: 2000,
      encoding: 'utf-8',
      windowsHide: true,
    });
    const adapters = parseWindowsAdaptersOutput(output);
    if (adapters.length > 0) {
      cachedWindowsAdapters = adapters;
      lastWindowsAdaptersFetch = now;
    }
  } catch (err) {
    // Graceful fallback on missing PowerShell, timeout or non-Windows environment
  }

  return cachedWindowsAdapters;
}

export function prefixLengthToMask(prefix?: number): string {
  if (prefix === undefined || prefix === null || isNaN(prefix) || prefix < 0 || prefix > 32) {
    return '255.255.255.0';
  }
  const maskInt = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
  return [
    (maskInt >>> 24) & 255,
    (maskInt >>> 16) & 255,
    (maskInt >>> 8) & 255,
    maskInt & 255,
  ].join('.');
}

/**
 * Single Authoritative Network Adapter Evaluation Routine for Local Wi-Fi/LAN.
 * Reused across getPositivelyIdentifiedUsbInterface, getUsbTetherDiagnostics, and validateRequestSource.
 */
export function getAllEvaluatedNetworkInterfaces(
  customInterfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>
): UsbNetworkInterfaceInfo[] {
  const ifaces = customInterfaces || os.networkInterfaces();
  const winAdapters = customInterfaces ? [] : fetchWindowsAdaptersSync();
  const candidates: UsbNetworkInterfaceInfo[] = [];

  const ignoredKeywords = [
    'virtual', 'vnic', 'vethernet', 'wsl', 'hyper-v', 'hyperv', 'tap', 'vpn',
    'tun', 'bluetooth', 'vmware', 'virtualbox', 'virbr', 'docker', 'container',
    'npcap', 'bridge', 'loopback', 'host-only'
  ];

  for (const name in ifaces) {
    const ifaceList = ifaces[name];
    if (!ifaceList) continue;

    const lowerName = name.toLowerCase();
    const isVirtual = ignoredKeywords.some((kw) => lowerName.includes(kw));
    if (isVirtual) continue;

    const winAdapter = winAdapters.find(
      (w) => w.name.toLowerCase() === lowerName || ifaceList.some((i) => w.ipv4Addresses.includes(i.address))
    );

    const lowerDesc = winAdapter?.description.toLowerCase() || '';

    for (const iface of ifaceList) {
      if (iface.family === 'IPv4' && !iface.internal) {
        const addr = iface.address;
        if (addr.startsWith('127.') || addr === '0.0.0.0' || addr.startsWith('169.254.')) continue;

        const parts = addr.split('.').map((p) => parseInt(p, 10));
        if (parts.length !== 4 || parts.some(isNaN)) continue;

        const is192_168 = parts[0] === 192 && parts[1] === 168;
        const is10 = parts[0] === 10;
        const is172_private = parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
        const isPrivate = is192_168 || is10 || is172_private;
        if (!isPrivate) continue;

        let score = 0;
        let isLikelyUsbTether = true;

        if (
          lowerName.includes('wi-fi') ||
          lowerName.includes('wireless') ||
          lowerName.includes('wlan') ||
          lowerName.includes('hotspot') ||
          lowerName.includes('wi_fi') ||
          lowerName.includes('802.11') ||
          lowerDesc.includes('wi-fi') ||
          lowerDesc.includes('wireless') ||
          lowerDesc.includes('wlan')
        ) {
          score += 100;
        } else if (
          lowerName.includes('ethernet') ||
          lowerName.includes('lan') ||
          lowerName.includes('eth') ||
          lowerName.includes('en') ||
          lowerDesc.includes('ethernet') ||
          lowerDesc.includes('lan')
        ) {
          score += 60;
        } else {
          score += 30;
        }

        if (is192_168) {
          score += 20;
        }

        const subnetMask =
          iface.netmask ||
          (winAdapter?.prefixLengths[0] !== undefined
            ? prefixLengthToMask(winAdapter.prefixLengths[0])
            : '255.255.255.0');
        const gateway = winAdapter?.gateways?.[0] || undefined;
        const description = winAdapter?.description || name;

        candidates.push({
          name,
          address: addr,
          subnetMask,
          isLikelyUsbTether,
          score,
          description,
          gateway,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/**
 * Helper to identify the best active LAN network interface.
 */
export function getPositivelyIdentifiedUsbInterface(
  customInterfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>
): UsbNetworkInterfaceInfo | null {
  const candidates = getAllEvaluatedNetworkInterfaces(customInterfaces);
  return candidates[0] || null;
}

/** Normalize IPv4-mapped IPv6 addresses (::ffff:192.168.1.10 -> 192.168.1.10) */
export function normalizeIp(ip: string | undefined | null): string {
  if (!ip) return '';
  let clean = ip.trim();
  if (clean.startsWith('::ffff:')) {
    clean = clean.substring(7);
  }
  if (clean === '::1') {
    return '127.0.0.1';
  }
  return clean;
}

/** Check if an address is loopback (127.0.0.1, localhost) */
export function isLoopbackIp(ip: string | undefined | null): boolean {
  const norm = normalizeIp(ip);
  return norm === '127.0.0.1' || norm === 'localhost' || norm.startsWith('127.');
}

/** Convert IPv4 string to 32-bit unsigned integer */
export function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

/** Check if an IP address belongs to the same subnet as an interface address */
export function isIpInSubnet(
  ip: string,
  ifaceIp: string,
  ifaceMask: string | number = '255.255.255.0'
): boolean {
  const ipInt = ipv4ToInt(normalizeIp(ip));
  const ifaceInt = ipv4ToInt(normalizeIp(ifaceIp));
  if (ipInt === null || ifaceInt === null) return false;

  let maskInt: number | null = null;

  if (typeof ifaceMask === 'number') {
    maskInt = ifaceMask === 0 ? 0 : ((0xffffffff << (32 - ifaceMask)) >>> 0);
  } else if (typeof ifaceMask === 'string') {
    const trimmed = ifaceMask.trim().replace(/^\//, '');
    const num = parseInt(trimmed, 10);
    if (!isNaN(num) && num >= 0 && num <= 32 && !trimmed.includes('.')) {
      maskInt = num === 0 ? 0 : ((0xffffffff << (32 - num)) >>> 0);
    } else {
      maskInt = ipv4ToInt(trimmed);
    }
  }

  if (maskInt === null) {
    maskInt = ipv4ToInt('255.255.255.0');
  }

  return (ipInt & maskInt!) === (ifaceInt & maskInt!);
}

/**
 * Validate that an incoming request source is either local loopback
 * or belongs to a valid active local LAN network interface subnet.
 */
export function validateRequestSource(
  remoteAddress: string | undefined,
  customInterfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>
): { allowed: boolean; isLoopback: boolean; clientIp: string; reason?: string } {
  const clientIp = normalizeIp(remoteAddress);
  if (!clientIp) {
    return {
      allowed: false,
      isLoopback: false,
      clientIp: '',
      reason: 'UNKNOWN_REMOTE_IP: Adresse source introuvable.',
    };
  }

  if (isLoopbackIp(clientIp)) {
    return { allowed: true, isLoopback: true, clientIp };
  }

  const allCandidates = getAllEvaluatedNetworkInterfaces(customInterfaces);
  if (allCandidates.length === 0) {
    return {
      allowed: false,
      isLoopback: false,
      clientIp,
      reason: 'NO_VALID_NETWORK_IP: Aucune interface réseau Wi-Fi/LAN active détectée sur ce PC hôte.',
    };
  }

  let matched = false;
  for (const cand of allCandidates) {
    const mask = cand.subnetMask || '255.255.255.0';
    if (isIpInSubnet(clientIp, cand.address, mask)) {
      matched = true;
      break;
    }
  }

  if (!matched) {
    return {
      allowed: false,
      isLoopback: false,
      clientIp,
      reason: `FORBIDDEN_NETWORK: L'adresse IP source ${clientIp} ne fait pas partie du sous-réseau local Wi-Fi/LAN de ce PC.`,
    };
  }

  return { allowed: true, isLoopback: false, clientIp };
}

/**
 * Inspect network interfaces and detect active Wi-Fi / LAN connection.
 */
export function getUsbTetherDiagnostics(
  serverPort: number = 3000,
  customInterfaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>
): UsbScannerDiagnostics {
  const allCandidates = getAllEvaluatedNetworkInterfaces(customInterfaces);
  const topCandidate = allCandidates[0] || null;
  const hasValidIp = Boolean(topCandidate);

  let foundApipa = false;
  if (!topCandidate) {
    const rawIfaces = customInterfaces || os.networkInterfaces();
    for (const name in rawIfaces) {
      const list = rawIfaces[name];
      if (list) {
        for (const item of list) {
          if (item.family === 'IPv4' && !item.internal && item.address.startsWith('169.254.')) {
            foundApipa = true;
            break;
          }
        }
      }
    }
  }

  const identity = getOrCreateInstallationIdentity();

  let activePairingCodeInfo: { code: string; expiresInSeconds: number } | null = null;
  if (currentPairingCode && !currentPairingCode.used && currentPairingCode.expiresAt > Date.now()) {
    activePairingCodeInfo = {
      code: currentPairingCode.code,
      expiresInSeconds: Math.max(0, Math.round((currentPairingCode.expiresAt - Date.now()) / 1000)),
    };
  }

  const nonRevokedDevices = Array.from(pairedDevices.values()).filter((d) => !d.revoked);
  const activeDevice = nonRevokedDevices.length > 0
    ? {
        deviceId: nonRevokedDevices[0].deviceId,
        deviceName: nonRevokedDevices[0].deviceName,
        deviceModel: nonRevokedDevices[0].deviceModel,
        pairedAt: nonRevokedDevices[0].pairedAt,
        lastActive: nonRevokedDevices[0].lastActive,
      }
    : null;

  let status: UsbScannerDiagnostics['status'] = 'no_usb_tether';
  if (topCandidate) {
    status = 'usb_connected';
  } else if (foundApipa) {
    status = 'apipa_only';
  } else {
    status = 'no_usb_tether';
  }

  return {
    status,
    hasUsbTether: hasValidIp,
    selectedIp: topCandidate ? topCandidate.address : null,
    serverPort,
    interfaces: allCandidates,
    installationReference: identity.installationReference,
    isPaired: Boolean(activeDevice),
    activeDevice,
    activePairingCode: activePairingCodeInfo,
    activeContext,
    recentScansCount: recentScansCache.size,
  };
}

/**
 * Generate a cryptographically secure 6-digit one-time pairing code.
 * Valid for 5 minutes. Rate-limited against guessing.
 */
export function generatePairingCode(): {
  success: boolean;
  code?: string;
  expiresInSeconds?: number;
  error?: string;
} {
  const now = Date.now();
  if (lockoutUntil > now) {
    const waitSec = Math.ceil((lockoutUntil - now) / 1000);
    return {
      success: false,
      error: `Trop de tentatives infructueuses. Veuillez patienter ${waitSec} secondes avant de réessayer.`,
    };
  }

  // Generate 6-digit cryptographically random code
  const code = crypto.randomInt(100000, 999999).toString();
  const validityMs = 5 * 60 * 1000; // 5 minutes

  currentPairingCode = {
    code,
    createdAt: now,
    expiresAt: now + validityMs,
    used: false,
  };

  return {
    success: true,
    code,
    expiresInSeconds: 300,
  };
}

/**
 * Validate installation reference and issue secure device token for Android companion app.
 * Direct local network pairing succeeds seamlessly if installationReference matches this PC.
 */
export function pairDevice(params: {
  installationReference: string;
  pairingCode?: string;
  deviceName?: string;
  deviceModel?: string;
}): {
  success: boolean;
  deviceToken?: string;
  deviceId?: string;
  installationReference?: string;
  protocolVersion?: string;
  error?: string;
  statusCode?: number;
} {
  const now = Date.now();

  // 1. Check rate-limit lockout
  if (lockoutUntil > now) {
    return {
      success: false,
      error: 'RATE_LIMITED: Trop de tentatives de connexion. Service verrouillé temporairement.',
      statusCode: 429,
    };
  }

  const identity = getOrCreateInstallationIdentity();

  // 2. Validate installation reference
  if (
    !params.installationReference ||
    params.installationReference.trim().toUpperCase() !== identity.installationReference
  ) {
    failedPairingAttempts++;
    if (failedPairingAttempts >= 5) {
      lockoutUntil = now + 15 * 60 * 1000; // 15-minute lockout
    }
    return {
      success: false,
      error: 'INSTALLATION_NOT_FOUND: La référence de l\'installation ne correspond pas à ce PC.',
      statusCode: 404,
    };
  }

  // 3. Mark active pairing code as used if provided
  if (
    currentPairingCode &&
    params.pairingCode &&
    currentPairingCode.code === params.pairingCode.trim()
  ) {
    currentPairingCode.used = true;
  }

  failedPairingAttempts = 0;
  lockoutUntil = 0;

  // 4. Issue persistent random device credentials
  const deviceId = 'dev_' + crypto.randomBytes(8).toString('hex');
  const deviceToken = 'tdz_sec_' + crypto.randomBytes(32).toString('hex');

  const newDevice: PairedDeviceRecord = {
    deviceId,
    deviceToken,
    deviceName: params.deviceName?.trim() || 'Android Smartphone',
    deviceModel: params.deviceModel?.trim() || 'USB Tethered Device',
    pairedAt: now,
    lastActive: now,
    revoked: false,
  };

  pairedDevices.set(deviceToken, newDevice);
  persistIdentityToDisk();

  notifySubscribers('device_paired', {
    deviceId: newDevice.deviceId,
    deviceName: newDevice.deviceName,
    deviceModel: newDevice.deviceModel,
  });

  return {
    success: true,
    deviceToken,
    deviceId,
    installationReference: identity.installationReference,
    protocolVersion: '1.0.0',
  };
}

/**
 * Verify device token from request Authorization header or body
 */
export function authenticateDeviceToken(token: string | null | undefined): PairedDeviceRecord | null {
  if (!token) return null;
  const clean = token.replace(/^Bearer\s+/i, '').trim();
  const device = pairedDevices.get(clean);
  if (!device || device.revoked) return null;

  device.lastActive = Date.now();
  return device;
}

/**
 * Revoke device token from desktop Settings
 */
export function revokeDevice(deviceId?: string): boolean {
  let found = false;
  for (const [token, dev] of pairedDevices.entries()) {
    if (!deviceId || dev.deviceId === deviceId) {
      dev.revoked = true;
      found = true;
    }
  }
  if (found) {
    persistIdentityToDisk();
    notifySubscribers('device_revoked', { deviceId });
  }
  return found;
}

/** Set active receiver context ('pos' | 'products' | 'auto') */
export function setActiveContext(context: 'pos' | 'products' | 'auto'): void {
  activeContext = context;
  notifySubscribers('context_changed', { context });
}

export function getActiveContext(): 'pos' | 'products' | 'auto' {
  return activeContext;
}

/**
 * Submit scanned barcode from authorized Android device.
 * Enforces deduplication using scanId (prevents duplicate adding on network reconnect).
 */
export function submitScanEvent(params: {
  deviceToken: string;
  scanId: string;
  barcode: string;
  format?: string;
  timestamp?: number;
}): {
  success: boolean;
  accepted: boolean;
  duplicate?: boolean;
  scanId: string;
  error?: string;
  statusCode?: number;
} {
  const device = authenticateDeviceToken(params.deviceToken);
  if (!device) {
    return {
      success: false,
      accepted: false,
      scanId: params.scanId,
      error: 'UNAUTHORIZED: Appareil non autorisé ou révoqué.',
      statusCode: 401,
    };
  }

  const cleanBarcode = params.barcode?.trim();
  if (!cleanBarcode) {
    return {
      success: false,
      accepted: false,
      scanId: params.scanId,
      error: 'EMPTY_BARCODE: Le code-barres ne peut pas être vide.',
      statusCode: 400,
    };
  }

  const now = Date.now();

  // Bounded deduplication: Clean entries older than 60s
  for (const [sId, time] of recentScansCache.entries()) {
    if (now - time > 60000) {
      recentScansCache.delete(sId);
    }
  }

  // Deduplicate by scanId
  if (params.scanId && recentScansCache.has(params.scanId)) {
    return {
      success: true,
      accepted: true,
      duplicate: true,
      scanId: params.scanId,
    };
  }

  const validScanId = params.scanId || 'scan_' + crypto.randomBytes(8).toString('hex');
  recentScansCache.set(validScanId, now);

  const scanPayload = {
    scanId: validScanId,
    barcode: cleanBarcode,
    format: params.format || 'auto',
    timestamp: params.timestamp || now,
    sourceDevice: device.deviceName,
    context: activeContext,
  };

  // Dispatch to internal listeners (desktop UI and POS)
  for (const listener of scanListeners) {
    try {
      listener(scanPayload);
    } catch (e) {
      console.warn('Error in scan listener:', e);
    }
  }

  // Dispatch via SSE
  notifySubscribers('scan', scanPayload);

  // Send IPC beep notification to Electron renderer windows
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electronMod = require('electron');
    const BrowserWindow = electronMod.BrowserWindow || electronMod.remote?.BrowserWindow;
    if (BrowserWindow && typeof BrowserWindow.getAllWindows === 'function') {
      const windows = BrowserWindow.getAllWindows();
      for (const win of windows) {
        if (win && !win.isDestroyed() && win.webContents) {
          win.webContents.send('play-scanner-beep');
        }
      }
    }
  } catch (e) {}

  return {
    success: true,
    accepted: true,
    duplicate: false,
    scanId: validScanId,
  };
}

/** Subscribe to scan events locally (in-process) */
export function subscribeScanEvents(listener: ScanListener): () => void {
  scanListeners.add(listener);
  return () => {
    scanListeners.delete(listener);
  };
}

/** Subscribe to SSE events */
export function addSseSubscriber(sender: (payload: string) => void): () => void {
  sseSubscribers.add(sender);
  return () => {
    sseSubscribers.delete(sender);
  };
}

function notifySubscribers(eventType: string, data: any): void {
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const sender of sseSubscribers) {
    try {
      sender(payload);
    } catch {
      sseSubscribers.delete(sender);
    }
  }
}
