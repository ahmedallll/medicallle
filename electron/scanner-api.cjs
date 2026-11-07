"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// node_modules/electron/index.js
var require_electron = __commonJS({
  "node_modules/electron/index.js"(exports2, module2) {
    var fs2 = require("fs");
    var path2 = require("path");
    var pathFile = path2.join(__dirname, "path.txt");
    function getElectronPath() {
      let executablePath;
      if (fs2.existsSync(pathFile)) {
        executablePath = fs2.readFileSync(pathFile, "utf-8");
      }
      if (process.env.ELECTRON_OVERRIDE_DIST_PATH) {
        return path2.join(process.env.ELECTRON_OVERRIDE_DIST_PATH, executablePath || "electron");
      }
      if (executablePath) {
        return path2.join(__dirname, "dist", executablePath);
      } else {
        throw new Error("Electron failed to install correctly, please delete node_modules/electron and try installing again");
      }
    }
    module2.exports = getElectronPath();
  }
});

// src/services/scannerApiHandler.ts
var scannerApiHandler_exports = {};
__export(scannerApiHandler_exports, {
  authenticateDeviceToken: () => authenticateDeviceToken,
  generatePairingCode: () => generatePairingCode,
  getActiveContext: () => getActiveContext,
  getOrCreateInstallationIdentity: () => getOrCreateInstallationIdentity,
  getPositivelyIdentifiedUsbInterface: () => getPositivelyIdentifiedUsbInterface,
  getUsbTetherDiagnostics: () => getUsbTetherDiagnostics,
  handleScannerApiRequest: () => handleScannerApiRequest,
  isIpInSubnet: () => isIpInSubnet,
  isLoopbackIp: () => isLoopbackIp,
  normalizeIp: () => normalizeIp,
  pairDevice: () => pairDevice,
  resetUsbScannerStateForTesting: () => resetUsbScannerStateForTesting,
  revokeDevice: () => revokeDevice,
  setActiveContext: () => setActiveContext,
  submitScanEvent: () => submitScanEvent,
  validateRequestSource: () => validateRequestSource
});
module.exports = __toCommonJS(scannerApiHandler_exports);

// src/services/scannerService.ts
var import_os = __toESM(require("os"), 1);
var import_crypto = __toESM(require("crypto"), 1);
var activeSessions = /* @__PURE__ */ new Map();
var sseSubscribers = /* @__PURE__ */ new Map();
function getNetworkDiagnostics() {
  const interfaces = import_os.default.networkInterfaces();
  const validCandidates = [];
  let foundApipa = false;
  let foundVirtualOnly = false;
  let nonLoopbackCount = 0;
  const ignoredKeywords = [
    "virtual",
    "vnic",
    "vethernet",
    "wsl",
    "hyper-v",
    "hyperv",
    "tap",
    "vpn",
    "tun",
    "bluetooth",
    "pseudo",
    "teredo",
    "isatap",
    "vmware",
    "virtualbox",
    "virbr",
    "docker",
    "container",
    "npcap",
    "bridge",
    "loopback",
    "host-only"
  ];
  for (const devName in interfaces) {
    const iface = interfaces[devName];
    if (!iface) continue;
    const lowerName = devName.toLowerCase();
    const isVirtual = ignoredKeywords.some((kw) => lowerName.includes(kw));
    for (const alias of iface) {
      if (alias.family === "IPv4" && !alias.internal) {
        nonLoopbackCount++;
        const addr = alias.address;
        if (addr.startsWith("127.") || addr === "0.0.0.0") {
          continue;
        }
        if (addr.startsWith("169.254.")) {
          foundApipa = true;
          continue;
        }
        if (isVirtual) {
          foundVirtualOnly = true;
          continue;
        }
        const parts = addr.split(".").map((p) => parseInt(p, 10));
        if (parts.length !== 4 || parts.some(isNaN)) {
          continue;
        }
        const is192_168 = parts[0] === 192 && parts[1] === 168;
        const is10 = parts[0] === 10;
        const is172_private = parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
        const isPrivate = is192_168 || is10 || is172_private;
        let score = 0;
        let type = "other";
        let isHotspotLikely = false;
        if (lowerName.includes("wi-fi") || lowerName.includes("wireless") || lowerName.includes("wlan") || lowerName.includes("hotspot") || lowerName.includes("wi_fi") || lowerName.includes("802.11")) {
          score += 100;
          type = "wifi";
        } else if (lowerName.includes("ethernet") || lowerName.includes("lan") || lowerName.includes("eth") || lowerName.includes("en")) {
          score += 40;
          type = "ethernet";
        }
        if (addr.startsWith("192.168.43.")) {
          score += 120;
          isHotspotLikely = true;
        } else if (addr.startsWith("192.168.137.")) {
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
            type
          });
        }
      }
    }
  }
  validCandidates.sort((a, b) => b.score - a.score);
  if (validCandidates.length > 0) {
    const selected = validCandidates[0];
    return {
      hasValidIp: true,
      selectedIp: selected.address,
      status: "ready",
      candidates: validCandidates,
      warningMessage: null
    };
  }
  if (foundApipa) {
    return {
      hasValidIp: false,
      selectedIp: null,
      status: "apipa_only",
      candidates: [],
      warningMessage: "Aucune adresse r\xE9seau utilisable d\xE9tect\xE9e. L'adresse 169.254.x.x (APIPA) indique que le PC n'est pas connect\xE9 \xE0 un r\xE9seau fonctionnel. Veuillez activer le Point d'acc\xE8s (Hotspot) Wi-Fi sur votre smartphone et connecter ce PC \xE0 ce r\xE9seau."
    };
  }
  if (foundVirtualOnly && nonLoopbackCount > 0) {
    return {
      hasValidIp: false,
      selectedIp: null,
      status: "virtual_only",
      candidates: [],
      warningMessage: "Seuls des adaptateurs virtuels ou VPN ont \xE9t\xE9 d\xE9tect\xE9s. Veuillez activer le Wi-Fi de ce PC et vous connecter au Point d'acc\xE8s mobile de votre smartphone."
    };
  }
  return {
    hasValidIp: false,
    selectedIp: null,
    status: "no_network",
    candidates: [],
    warningMessage: "Aucune connexion Wi-Fi ou r\xE9seau local active d\xE9tect\xE9e. Activez le Point d'acc\xE8s mobile (Hotspot) sur votre t\xE9l\xE9phone Android et connectez votre ordinateur \xE0 ce Wi-Fi pour scanner."
  };
}
function cleanupExpiredSessions() {
  const now = Date.now();
  const maxAge = 15 * 60 * 1e3;
  for (const [id, session] of activeSessions.entries()) {
    if (now - session.lastActive > maxAge) {
      activeSessions.delete(id);
      sseSubscribers.delete(id);
    }
  }
}
function createSession(port = 3e3, baseUrlOverride) {
  cleanupExpiredSessions();
  const diagnostics = getNetworkDiagnostics();
  if (baseUrlOverride && typeof baseUrlOverride === "string") {
    const trimmedBase = baseUrlOverride.trim().replace(/\/+$/, "");
    try {
      const parsed = new URL(trimmedBase);
      const hostname = parsed.hostname.toLowerCase();
      const isInvalidHost = hostname === "localhost" || hostname.startsWith("127.") || hostname === "0.0.0.0" || hostname.startsWith("169.254.");
      if (!isInvalidHost && (parsed.protocol === "https:" || parsed.protocol === "http:")) {
        const id2 = "sess_" + import_crypto.default.randomBytes(8).toString("hex");
        const token2 = "tok_" + import_crypto.default.randomBytes(16).toString("hex");
        const session2 = {
          id: id2,
          token: token2,
          createdAt: Date.now(),
          lastActive: Date.now(),
          connected: false,
          scansCount: 0
        };
        activeSessions.set(id2, session2);
        sseSubscribers.set(id2, /* @__PURE__ */ new Set());
        const mobileUrl2 = `${trimmedBase}/#/scanner?session=${id2}&token=${token2}`;
        const ipAddress2 = hostname;
        return {
          success: true,
          session: session2,
          mobileUrl: mobileUrl2,
          ipAddress: ipAddress2,
          diagnostics: {
            ...diagnostics,
            hasValidIp: true,
            selectedIp: ipAddress2,
            status: "ready"
          }
        };
      }
    } catch (e) {
      console.warn("Invalid baseUrlOverride in createSession:", e);
    }
  }
  if (!diagnostics.hasValidIp || !diagnostics.selectedIp) {
    return {
      success: false,
      error: "NO_VALID_NETWORK_IP",
      message: diagnostics.warningMessage || "Aucune adresse IP r\xE9seau local valide disponible pour le scanner mobile.",
      diagnostics,
      session: null,
      mobileUrl: null,
      ipAddress: null
    };
  }
  const id = "sess_" + import_crypto.default.randomBytes(8).toString("hex");
  const token = "tok_" + import_crypto.default.randomBytes(16).toString("hex");
  const ipAddress = diagnostics.selectedIp;
  const session = {
    id,
    token,
    createdAt: Date.now(),
    lastActive: Date.now(),
    connected: false,
    scansCount: 0
  };
  activeSessions.set(id, session);
  sseSubscribers.set(id, /* @__PURE__ */ new Set());
  const mobileUrl = `http://${ipAddress}:${port}/#/scanner?session=${id}&token=${token}`;
  return {
    success: true,
    session,
    mobileUrl,
    ipAddress,
    diagnostics
  };
}
function validateSession(id, token) {
  cleanupExpiredSessions();
  const session = activeSessions.get(id);
  if (!session) return null;
  if (session.token !== token) return null;
  session.lastActive = Date.now();
  return session;
}
function cancelSession(id) {
  const session = activeSessions.get(id);
  if (session) {
    notifySubscribers(id, { type: "cancelled", message: "Session cancelled by desktop" });
  }
  activeSessions.delete(id);
  sseSubscribers.delete(id);
  return true;
}
function setPhoneConnected(id, token, userAgent) {
  const session = validateSession(id, token);
  if (!session) return false;
  session.connected = true;
  session.phoneInfo = userAgent || "Mobile Device";
  session.lastActive = Date.now();
  notifySubscribers(id, { type: "connected", phoneInfo: session.phoneInfo });
  return true;
}
function subscribeSessionEvents(id, token, sendFn) {
  const session = validateSession(id, token);
  if (!session) {
    sendFn(JSON.stringify({ type: "error", message: "Invalid session" }));
    return () => {
    };
  }
  let subscribers = sseSubscribers.get(id);
  if (!subscribers) {
    subscribers = /* @__PURE__ */ new Set();
    sseSubscribers.set(id, subscribers);
  }
  subscribers.add(sendFn);
  sendFn(JSON.stringify({ type: "init", connected: session.connected, phoneInfo: session.phoneInfo }));
  return () => {
    const set = sseSubscribers.get(id);
    if (set) {
      set.delete(sendFn);
    }
  };
}
function notifySubscribers(sessionId, payload) {
  const subscribers = sseSubscribers.get(sessionId);
  if (!subscribers) return;
  const dataStr = JSON.stringify(payload);
  for (const sendFn of subscribers) {
    try {
      sendFn(dataStr);
    } catch {
      subscribers.delete(sendFn);
    }
  }
}
function submitBarcodeScan(id, token, barcode) {
  const session = validateSession(id, token);
  if (!session) {
    return { success: false, error: "Session invalide ou expir\xE9e." };
  }
  const cleanCode = barcode.trim();
  if (!cleanCode) {
    return { success: false, error: "Code-barres vide." };
  }
  session.scansCount += 1;
  session.lastScannedCode = cleanCode;
  session.lastActive = Date.now();
  notifySubscribers(id, {
    type: "scan",
    barcode: cleanCode,
    timestamp: Date.now()
  });
  return { success: true, barcode: cleanCode };
}
function getSessionStatus(id, token) {
  return validateSession(id, token);
}

// src/services/usbScannerService.ts
var import_os2 = __toESM(require("os"), 1);
var import_fs = __toESM(require("fs"), 1);
var import_path = __toESM(require("path"), 1);
var import_crypto2 = __toESM(require("crypto"), 1);
var import_child_process = require("child_process");
var cachedIdentity = null;
var currentPairingCode = null;
var pairedDevices = /* @__PURE__ */ new Map();
var activeContext = "auto";
var failedPairingAttempts = 0;
var lockoutUntil = 0;
var recentScansCache = /* @__PURE__ */ new Map();
var scanListeners = /* @__PURE__ */ new Set();
var sseSubscribers2 = /* @__PURE__ */ new Set();
function getUserDataDir() {
  try {
    if (process.env.USER_DATA_DIR && import_fs.default.existsSync(process.env.USER_DATA_DIR)) {
      return process.env.USER_DATA_DIR;
    }
    const electron = global.electronApp || process.electronApp;
    if (electron && typeof electron.getPath === "function") {
      const uDir = electron.getPath("userData");
      if (!import_fs.default.existsSync(uDir)) {
        try {
          import_fs.default.mkdirSync(uDir, { recursive: true });
        } catch {
        }
      }
      return uDir;
    }
    try {
      const electronMod = require_electron();
      const app = electronMod.app || electronMod.remote?.app;
      if (app && typeof app.getPath === "function") {
        const uDir = app.getPath("userData");
        if (!import_fs.default.existsSync(uDir)) {
          try {
            import_fs.default.mkdirSync(uDir, { recursive: true });
          } catch {
          }
        }
        return uDir;
      }
    } catch {
    }
  } catch {
  }
  const fallbackDir = import_path.default.join(process.cwd(), "user-data");
  if (!import_fs.default.existsSync(fallbackDir)) {
    try {
      import_fs.default.mkdirSync(fallbackDir, { recursive: true });
    } catch {
    }
  }
  return fallbackDir;
}
function getIdentityFilePath() {
  const dir = getUserDataDir();
  const targetPath = import_path.default.join(dir, "usb-scanner-identity.json");
  if (!import_fs.default.existsSync(targetPath)) {
    const fallbackPath = import_path.default.join(process.cwd(), "user-data", "usb-scanner-identity.json");
    if (import_fs.default.existsSync(fallbackPath) && fallbackPath !== targetPath) {
      try {
        import_fs.default.copyFileSync(fallbackPath, targetPath);
      } catch (err) {
        console.warn("Could not copy fallback identity file:", err);
      }
    }
  }
  return targetPath;
}
function resetUsbScannerStateForTesting() {
  cachedIdentity = null;
  currentPairingCode = null;
  pairedDevices.clear();
  activeContext = "auto";
  failedPairingAttempts = 0;
  lockoutUntil = 0;
  recentScansCache.clear();
}
function generateReadableReference() {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let ref = "TDZ-";
  const bytes = import_crypto2.default.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    ref += chars[bytes[i] % chars.length];
  }
  return ref;
}
function getOrCreateInstallationIdentity() {
  if (cachedIdentity) return cachedIdentity;
  const filePath = getIdentityFilePath();
  if (import_fs.default.existsSync(filePath)) {
    try {
      const data = JSON.parse(import_fs.default.readFileSync(filePath, "utf-8"));
      if (data && data.installationId && data.installationReference) {
        cachedIdentity = {
          installationId: data.installationId,
          installationReference: data.installationReference,
          createdAt: data.createdAt || (/* @__PURE__ */ new Date()).toISOString()
        };
        if (Array.isArray(data.pairedDevices)) {
          pairedDevices.clear();
          data.pairedDevices.forEach((dev) => {
            if (dev && dev.deviceToken) {
              pairedDevices.set(dev.deviceToken, dev);
            }
          });
        }
        return cachedIdentity;
      }
    } catch (err) {
      console.warn("Could not read usb-scanner-identity.json, generating fresh identity:", err);
    }
  }
  const newId = {
    installationId: import_crypto2.default.randomUUID ? import_crypto2.default.randomUUID() : "inst_" + import_crypto2.default.randomBytes(16).toString("hex"),
    installationReference: generateReadableReference(),
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  cachedIdentity = newId;
  persistIdentityToDisk();
  return newId;
}
function persistIdentityToDisk() {
  try {
    const filePath = getIdentityFilePath();
    const currentId = getOrCreateInstallationIdentity();
    const payload = {
      installationId: currentId.installationId,
      installationReference: currentId.installationReference,
      createdAt: currentId.createdAt,
      pairedDevices: Array.from(pairedDevices.values()),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    import_fs.default.writeFileSync(filePath, JSON.stringify(payload, null, 2), "utf-8");
  } catch (err) {
    console.warn("Unable to persist usb-scanner-identity to disk:", err);
  }
}
var cachedWindowsAdapters = [];
var lastWindowsAdaptersFetch = 0;
var isFetchingWindowsAdapters = false;
function parseWindowsAdaptersOutput(output) {
  try {
    if (!output || !output.trim()) return [];
    let parsed = JSON.parse(output.trim());
    if (!Array.isArray(parsed)) {
      parsed = [parsed];
    }
    return parsed.map((item) => ({
      name: item.name || "",
      description: item.description || "",
      interfaceIndex: item.interfaceIndex || 0,
      status: item.status || "",
      physicalMediaType: item.physicalMediaType || "",
      pnpDeviceId: item.pnpDeviceId || "",
      ipv4Addresses: Array.isArray(item.ipv4Addresses) ? item.ipv4Addresses.filter(Boolean) : item.ipv4Addresses ? [item.ipv4Addresses] : [],
      prefixLengths: Array.isArray(item.prefixLengths) ? item.prefixLengths : item.prefixLengths !== void 0 ? [item.prefixLengths] : [],
      gateways: Array.isArray(item.gateways) ? item.gateways.filter((g) => g && g !== "0.0.0.0") : item.gateways && item.gateways !== "0.0.0.0" ? [item.gateways] : []
    }));
  } catch {
    return [];
  }
}
var PS_COMMAND = `$ErrorActionPreference='SilentlyContinue';Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | ForEach-Object { $idx = $_.InterfaceIndex; $ips = Get-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 | Where-Object {$_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*'}; $routes = Get-NetRoute -InterfaceIndex $idx -DestinationPrefix '0.0.0.0/0'; [PSCustomObject]@{ name = $_.Name; description = $_.InterfaceDescription; interfaceIndex = $idx; status = [string]$_.Status; physicalMediaType = [string]$_.PhysicalMediaType; pnpDeviceId = $_.PnPDeviceID; ipv4Addresses = @($ips.IPAddress); prefixLengths = @($ips.PrefixLength); gateways = @($routes.NextHop) } } | ConvertTo-Json -Compress`;
function triggerBackgroundWindowsAdapterRefresh() {
  if (process.platform !== "win32" || isFetchingWindowsAdapters) return;
  isFetchingWindowsAdapters = true;
  (0, import_child_process.execFile)(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", PS_COMMAND],
    { timeout: 2500, encoding: "utf-8", windowsHide: true },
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
function fetchWindowsAdaptersSync() {
  if (process.platform !== "win32") return [];
  const now = Date.now();
  if (now - lastWindowsAdaptersFetch < 3e3 && cachedWindowsAdapters.length > 0) {
    return cachedWindowsAdapters;
  }
  if (cachedWindowsAdapters.length > 0) {
    triggerBackgroundWindowsAdapterRefresh();
    return cachedWindowsAdapters;
  }
  try {
    const output = (0, import_child_process.execFileSync)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS_COMMAND], {
      timeout: 2e3,
      encoding: "utf-8",
      windowsHide: true
    });
    const adapters = parseWindowsAdaptersOutput(output);
    if (adapters.length > 0) {
      cachedWindowsAdapters = adapters;
      lastWindowsAdaptersFetch = now;
    }
  } catch (err) {
  }
  return cachedWindowsAdapters;
}
function prefixLengthToMask(prefix) {
  if (prefix === void 0 || prefix === null || isNaN(prefix) || prefix < 0 || prefix > 32) {
    return "255.255.255.0";
  }
  const maskInt = prefix === 0 ? 0 : 4294967295 << 32 - prefix >>> 0;
  return [
    maskInt >>> 24 & 255,
    maskInt >>> 16 & 255,
    maskInt >>> 8 & 255,
    maskInt & 255
  ].join(".");
}
function getAllEvaluatedNetworkInterfaces(customInterfaces) {
  const ifaces = customInterfaces || import_os2.default.networkInterfaces();
  const winAdapters = customInterfaces ? [] : fetchWindowsAdaptersSync();
  const candidates = [];
  const ignoredKeywords = [
    "virtual",
    "vnic",
    "vethernet",
    "wsl",
    "hyper-v",
    "hyperv",
    "tap",
    "vpn",
    "tun",
    "bluetooth",
    "vmware",
    "virtualbox",
    "virbr",
    "docker",
    "container",
    "npcap",
    "bridge",
    "loopback",
    "host-only"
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
    const lowerDesc = winAdapter?.description.toLowerCase() || "";
    for (const iface of ifaceList) {
      if (iface.family === "IPv4" && !iface.internal) {
        const addr = iface.address;
        if (addr.startsWith("127.") || addr === "0.0.0.0" || addr.startsWith("169.254.")) continue;
        const parts = addr.split(".").map((p) => parseInt(p, 10));
        if (parts.length !== 4 || parts.some(isNaN)) continue;
        const is192_168 = parts[0] === 192 && parts[1] === 168;
        const is10 = parts[0] === 10;
        const is172_private = parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
        const isPrivate = is192_168 || is10 || is172_private;
        if (!isPrivate) continue;
        let score = 0;
        let isLikelyUsbTether = true;
        if (lowerName.includes("wi-fi") || lowerName.includes("wireless") || lowerName.includes("wlan") || lowerName.includes("hotspot") || lowerName.includes("wi_fi") || lowerName.includes("802.11") || lowerDesc.includes("wi-fi") || lowerDesc.includes("wireless") || lowerDesc.includes("wlan")) {
          score += 100;
        } else if (lowerName.includes("ethernet") || lowerName.includes("lan") || lowerName.includes("eth") || lowerName.includes("en") || lowerDesc.includes("ethernet") || lowerDesc.includes("lan")) {
          score += 60;
        } else {
          score += 30;
        }
        if (is192_168) {
          score += 20;
        }
        const subnetMask = iface.netmask || (winAdapter?.prefixLengths[0] !== void 0 ? prefixLengthToMask(winAdapter.prefixLengths[0]) : "255.255.255.0");
        const gateway = winAdapter?.gateways?.[0] || void 0;
        const description = winAdapter?.description || name;
        candidates.push({
          name,
          address: addr,
          subnetMask,
          isLikelyUsbTether,
          score,
          description,
          gateway
        });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}
function getPositivelyIdentifiedUsbInterface(customInterfaces) {
  const candidates = getAllEvaluatedNetworkInterfaces(customInterfaces);
  return candidates[0] || null;
}
function normalizeIp(ip) {
  if (!ip) return "";
  let clean = ip.trim();
  if (clean.startsWith("::ffff:")) {
    clean = clean.substring(7);
  }
  if (clean === "::1") {
    return "127.0.0.1";
  }
  return clean;
}
function isLoopbackIp(ip) {
  const norm = normalizeIp(ip);
  return norm === "127.0.0.1" || norm === "localhost" || norm.startsWith("127.");
}
function ipv4ToInt(ip) {
  const parts = ip.split(".").map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return null;
  }
  return (parts[0] << 24 | parts[1] << 16 | parts[2] << 8 | parts[3]) >>> 0;
}
function isIpInSubnet(ip, ifaceIp, ifaceMask = "255.255.255.0") {
  const ipInt = ipv4ToInt(normalizeIp(ip));
  const ifaceInt = ipv4ToInt(normalizeIp(ifaceIp));
  if (ipInt === null || ifaceInt === null) return false;
  let maskInt = null;
  if (typeof ifaceMask === "number") {
    maskInt = ifaceMask === 0 ? 0 : 4294967295 << 32 - ifaceMask >>> 0;
  } else if (typeof ifaceMask === "string") {
    const trimmed = ifaceMask.trim().replace(/^\//, "");
    const num = parseInt(trimmed, 10);
    if (!isNaN(num) && num >= 0 && num <= 32 && !trimmed.includes(".")) {
      maskInt = num === 0 ? 0 : 4294967295 << 32 - num >>> 0;
    } else {
      maskInt = ipv4ToInt(trimmed);
    }
  }
  if (maskInt === null) {
    maskInt = ipv4ToInt("255.255.255.0");
  }
  return (ipInt & maskInt) === (ifaceInt & maskInt);
}
function validateRequestSource(remoteAddress, customInterfaces) {
  const clientIp = normalizeIp(remoteAddress);
  if (!clientIp) {
    return {
      allowed: false,
      isLoopback: false,
      clientIp: "",
      reason: "UNKNOWN_REMOTE_IP: Adresse source introuvable."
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
      reason: "NO_VALID_NETWORK_IP: Aucune interface r\xE9seau Wi-Fi/LAN active d\xE9tect\xE9e sur ce PC h\xF4te."
    };
  }
  let matched = false;
  for (const cand of allCandidates) {
    const mask = cand.subnetMask || "255.255.255.0";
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
      reason: `FORBIDDEN_NETWORK: L'adresse IP source ${clientIp} ne fait pas partie du sous-r\xE9seau local Wi-Fi/LAN de ce PC.`
    };
  }
  return { allowed: true, isLoopback: false, clientIp };
}
function getUsbTetherDiagnostics(serverPort = 3e3, customInterfaces) {
  const allCandidates = getAllEvaluatedNetworkInterfaces(customInterfaces);
  const topCandidate = allCandidates[0] || null;
  const hasValidIp = Boolean(topCandidate);
  let foundApipa = false;
  if (!topCandidate) {
    const rawIfaces = customInterfaces || import_os2.default.networkInterfaces();
    for (const name in rawIfaces) {
      const list = rawIfaces[name];
      if (list) {
        for (const item of list) {
          if (item.family === "IPv4" && !item.internal && item.address.startsWith("169.254.")) {
            foundApipa = true;
            break;
          }
        }
      }
    }
  }
  const identity = getOrCreateInstallationIdentity();
  let activePairingCodeInfo = null;
  if (currentPairingCode && !currentPairingCode.used && currentPairingCode.expiresAt > Date.now()) {
    activePairingCodeInfo = {
      code: currentPairingCode.code,
      expiresInSeconds: Math.max(0, Math.round((currentPairingCode.expiresAt - Date.now()) / 1e3))
    };
  }
  const nonRevokedDevices = Array.from(pairedDevices.values()).filter((d) => !d.revoked);
  const activeDevice = nonRevokedDevices.length > 0 ? {
    deviceId: nonRevokedDevices[0].deviceId,
    deviceName: nonRevokedDevices[0].deviceName,
    deviceModel: nonRevokedDevices[0].deviceModel,
    pairedAt: nonRevokedDevices[0].pairedAt,
    lastActive: nonRevokedDevices[0].lastActive
  } : null;
  let status = "no_usb_tether";
  if (topCandidate) {
    status = "usb_connected";
  } else if (foundApipa) {
    status = "apipa_only";
  } else {
    status = "no_usb_tether";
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
    recentScansCount: recentScansCache.size
  };
}
function generatePairingCode() {
  const now = Date.now();
  if (lockoutUntil > now) {
    const waitSec = Math.ceil((lockoutUntil - now) / 1e3);
    return {
      success: false,
      error: `Trop de tentatives infructueuses. Veuillez patienter ${waitSec} secondes avant de r\xE9essayer.`
    };
  }
  const code = import_crypto2.default.randomInt(1e5, 999999).toString();
  const validityMs = 5 * 60 * 1e3;
  currentPairingCode = {
    code,
    createdAt: now,
    expiresAt: now + validityMs,
    used: false
  };
  return {
    success: true,
    code,
    expiresInSeconds: 300
  };
}
function pairDevice(params) {
  const now = Date.now();
  if (lockoutUntil > now) {
    return {
      success: false,
      error: "RATE_LIMITED: Trop de tentatives de connexion. Service verrouill\xE9 temporairement.",
      statusCode: 429
    };
  }
  const identity = getOrCreateInstallationIdentity();
  if (!params.installationReference || params.installationReference.trim().toUpperCase() !== identity.installationReference) {
    failedPairingAttempts++;
    if (failedPairingAttempts >= 5) {
      lockoutUntil = now + 15 * 60 * 1e3;
    }
    return {
      success: false,
      error: "INSTALLATION_NOT_FOUND: La r\xE9f\xE9rence de l'installation ne correspond pas \xE0 ce PC.",
      statusCode: 404
    };
  }
  if (currentPairingCode && params.pairingCode && currentPairingCode.code === params.pairingCode.trim()) {
    currentPairingCode.used = true;
  }
  failedPairingAttempts = 0;
  lockoutUntil = 0;
  const deviceId = "dev_" + import_crypto2.default.randomBytes(8).toString("hex");
  const deviceToken = "tdz_sec_" + import_crypto2.default.randomBytes(32).toString("hex");
  const newDevice = {
    deviceId,
    deviceToken,
    deviceName: params.deviceName?.trim() || "Android Smartphone",
    deviceModel: params.deviceModel?.trim() || "USB Tethered Device",
    pairedAt: now,
    lastActive: now,
    revoked: false
  };
  pairedDevices.set(deviceToken, newDevice);
  persistIdentityToDisk();
  notifySubscribers2("device_paired", {
    deviceId: newDevice.deviceId,
    deviceName: newDevice.deviceName,
    deviceModel: newDevice.deviceModel
  });
  return {
    success: true,
    deviceToken,
    deviceId,
    installationReference: identity.installationReference,
    protocolVersion: "1.0.0"
  };
}
function authenticateDeviceToken(token) {
  if (!token) return null;
  const clean = token.replace(/^Bearer\s+/i, "").trim();
  const device = pairedDevices.get(clean);
  if (!device || device.revoked) return null;
  device.lastActive = Date.now();
  return device;
}
function revokeDevice(deviceId) {
  let found = false;
  for (const [token, dev] of pairedDevices.entries()) {
    if (!deviceId || dev.deviceId === deviceId) {
      dev.revoked = true;
      found = true;
    }
  }
  if (found) {
    persistIdentityToDisk();
    notifySubscribers2("device_revoked", { deviceId });
  }
  return found;
}
function setActiveContext(context) {
  activeContext = context;
  notifySubscribers2("context_changed", { context });
}
function getActiveContext() {
  return activeContext;
}
function submitScanEvent(params) {
  const device = authenticateDeviceToken(params.deviceToken);
  if (!device) {
    return {
      success: false,
      accepted: false,
      scanId: params.scanId,
      error: "UNAUTHORIZED: Appareil non autoris\xE9 ou r\xE9voqu\xE9.",
      statusCode: 401
    };
  }
  const cleanBarcode = params.barcode?.trim();
  if (!cleanBarcode) {
    return {
      success: false,
      accepted: false,
      scanId: params.scanId,
      error: "EMPTY_BARCODE: Le code-barres ne peut pas \xEAtre vide.",
      statusCode: 400
    };
  }
  const now = Date.now();
  for (const [sId, time] of recentScansCache.entries()) {
    if (now - time > 6e4) {
      recentScansCache.delete(sId);
    }
  }
  if (params.scanId && recentScansCache.has(params.scanId)) {
    return {
      success: true,
      accepted: true,
      duplicate: true,
      scanId: params.scanId
    };
  }
  const validScanId = params.scanId || "scan_" + import_crypto2.default.randomBytes(8).toString("hex");
  recentScansCache.set(validScanId, now);
  const scanPayload = {
    scanId: validScanId,
    barcode: cleanBarcode,
    format: params.format || "auto",
    timestamp: params.timestamp || now,
    sourceDevice: device.deviceName,
    context: activeContext
  };
  for (const listener of scanListeners) {
    try {
      listener(scanPayload);
    } catch (e) {
      console.warn("Error in scan listener:", e);
    }
  }
  notifySubscribers2("scan", scanPayload);
  try {
    const electronMod = require_electron();
    const BrowserWindow = electronMod.BrowserWindow || electronMod.remote?.BrowserWindow;
    if (BrowserWindow && typeof BrowserWindow.getAllWindows === "function") {
      const windows = BrowserWindow.getAllWindows();
      for (const win of windows) {
        if (win && !win.isDestroyed() && win.webContents) {
          win.webContents.send("play-scanner-beep");
        }
      }
    }
  } catch (e) {
  }
  return {
    success: true,
    accepted: true,
    duplicate: false,
    scanId: validScanId
  };
}
function addSseSubscriber(sender) {
  sseSubscribers2.add(sender);
  return () => {
    sseSubscribers2.delete(sender);
  };
}
function notifySubscribers2(eventType, data) {
  const payload = `event: ${eventType}
data: ${JSON.stringify(data)}

`;
  for (const sender of sseSubscribers2) {
    try {
      sender(payload);
    } catch {
      sseSubscribers2.delete(sender);
    }
  }
}

// src/services/scannerApiHandler.ts
async function parseJsonBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1e6) {
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}
function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Cache-Control": "no-cache"
  });
  res.end(JSON.stringify(payload));
}
async function handleScannerApiRequest(req, res, serverPort = 3e3) {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;
  if (req.method === "OPTIONS" && (pathname.startsWith("/api/scanner") || pathname.startsWith("/api/usb-scanner"))) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    });
    res.end();
    return true;
  }
  const rawRemote = req.socket && req.socket.remoteAddress || req.connection && req.connection.remoteAddress || req.remoteAddress;
  const clientIp = normalizeIp(rawRemote || "127.0.0.1");
  const isLoopback = isLoopbackIp(clientIp);
  if (req.method === "GET" && pathname === "/api/usb-scanner/identify") {
    const auth = validateRequestSource(rawRemote);
    if (!auth.allowed) {
      sendJson(res, 403, {
        success: false,
        error: auth.reason || "FORBIDDEN_NETWORK: Acc\xE8s r\xE9serv\xE9 au r\xE9seau USB-tethering."
      });
      return true;
    }
    const identity = getOrCreateInstallationIdentity();
    sendJson(res, 200, {
      appName: "TechDesk DZ",
      protocolVersion: "1.0.0",
      installationReference: identity.installationReference,
      ready: true,
      serverTime: Date.now()
    });
    return true;
  }
  if (req.method === "GET" && pathname === "/api/usb-scanner/status") {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: "FORBIDDEN: Cette op\xE9ration est r\xE9serv\xE9e au bureau local (loopback uniquement)."
      });
      return true;
    }
    const diag = getUsbTetherDiagnostics(serverPort);
    sendJson(res, 200, {
      success: true,
      ...diag
    });
    return true;
  }
  if (req.method === "POST" && pathname === "/api/usb-scanner/pairing-code") {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: "FORBIDDEN: Cette op\xE9ration est r\xE9serv\xE9e au bureau local (loopback uniquement)."
      });
      return true;
    }
    const result = generatePairingCode();
    sendJson(res, result.success ? 200 : 429, result);
    return true;
  }
  if (req.method === "POST" && pathname === "/api/usb-scanner/pair") {
    const auth = validateRequestSource(rawRemote);
    if (!auth.allowed) {
      sendJson(res, 403, {
        success: false,
        error: auth.reason || "FORBIDDEN_NETWORK: Acc\xE8s r\xE9serv\xE9 au r\xE9seau USB-tethering."
      });
      return true;
    }
    const body = await parseJsonBody(req);
    const result = pairDevice({
      installationReference: body.installationReference,
      pairingCode: body.pairingCode,
      deviceName: body.deviceName,
      deviceModel: body.deviceModel
    });
    sendJson(res, result.statusCode || (result.success ? 200 : 400), result);
    return true;
  }
  if (req.method === "POST" && pathname === "/api/usb-scanner/heartbeat") {
    const auth = validateRequestSource(rawRemote);
    if (!auth.allowed) {
      sendJson(res, 403, {
        success: false,
        error: auth.reason || "FORBIDDEN_NETWORK: Acc\xE8s r\xE9serv\xE9 au r\xE9seau USB-tethering."
      });
      return true;
    }
    const authHeader = req.headers.authorization || "";
    const body = await parseJsonBody(req);
    const token = authHeader || body.deviceToken;
    const device = authenticateDeviceToken(token);
    if (!device) {
      sendJson(res, 401, {
        success: false,
        error: "UNAUTHORIZED: Appareil non autoris\xE9 ou r\xE9voqu\xE9."
      });
      return true;
    }
    sendJson(res, 200, {
      success: true,
      activeContext: getActiveContext(),
      serverTime: Date.now()
    });
    return true;
  }
  if (req.method === "POST" && pathname === "/api/usb-scanner/submit") {
    const auth = validateRequestSource(rawRemote);
    if (!auth.allowed) {
      sendJson(res, 403, {
        success: false,
        error: auth.reason || "FORBIDDEN_NETWORK: Acc\xE8s r\xE9serv\xE9 au r\xE9seau USB-tethering."
      });
      return true;
    }
    const authHeader = req.headers.authorization || "";
    const body = await parseJsonBody(req);
    const token = authHeader || body.deviceToken;
    const result = submitScanEvent({
      deviceToken: token,
      scanId: body.scanId,
      barcode: body.barcode,
      format: body.format,
      timestamp: body.timestamp
    });
    sendJson(res, result.statusCode || (result.success ? 200 : 400), result);
    return true;
  }
  if (req.method === "POST" && (pathname === "/api/usb-scanner/disconnect" || pathname === "/api/usb-scanner/revoke")) {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: "FORBIDDEN: Cette op\xE9ration est r\xE9serv\xE9e au bureau local (loopback uniquement)."
      });
      return true;
    }
    const body = await parseJsonBody(req);
    const ok = revokeDevice(body.deviceId);
    sendJson(res, 200, { success: ok });
    return true;
  }
  if (req.method === "POST" && pathname === "/api/usb-scanner/context") {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: "FORBIDDEN: Cette op\xE9ration est r\xE9serv\xE9e au bureau local (loopback uniquement)."
      });
      return true;
    }
    const body = await parseJsonBody(req);
    if (body.context === "pos" || body.context === "products" || body.context === "auto") {
      setActiveContext(body.context);
    }
    sendJson(res, 200, { success: true, activeContext: getActiveContext() });
    return true;
  }
  if (req.method === "GET" && pathname === "/api/usb-scanner/events") {
    if (!isLoopback) {
      sendJson(res, 403, {
        success: false,
        error: "FORBIDDEN: Le flux d'\xE9v\xE9nements SSE est strictement r\xE9serv\xE9 au bureau local."
      });
      return true;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*"
    });
    res.write('event: connected\ndata: {"status":"listening"}\n\n');
    const unsubscribe = addSseSubscriber((payload) => {
      res.write(payload);
    });
    const pingInterval = setInterval(() => {
      res.write(": ping\n\n");
    }, 15e3);
    req.on("close", () => {
      clearInterval(pingInterval);
      unsubscribe();
    });
    return true;
  }
  if (req.method === "GET" && pathname === "/api/scanner/diagnostics") {
    const diag = getNetworkDiagnostics();
    sendJson(res, 200, {
      success: true,
      ...diag,
      port: serverPort
    });
    return true;
  }
  if (req.method === "POST" && pathname === "/api/scanner/session/start") {
    const body = await parseJsonBody(req);
    const clientBaseUrl = body.clientBaseUrl || req.headers.origin || (req.headers.host ? `http://${req.headers.host}` : void 0);
    const result = createSession(serverPort, clientBaseUrl);
    if (!result.success) {
      sendJson(res, 200, {
        success: false,
        error: result.error,
        message: result.message,
        diagnostics: result.diagnostics,
        port: serverPort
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
      port: serverPort
    });
    return true;
  }
  if (req.method === "POST" && pathname === "/api/scanner/session/cancel") {
    const body = await parseJsonBody(req);
    const { sessionId } = body;
    if (sessionId) {
      cancelSession(sessionId);
    }
    sendJson(res, 200, { success: true });
    return true;
  }
  if (req.method === "GET" && pathname === "/api/scanner/session/status") {
    const sessionId = urlObj.searchParams.get("session");
    const token = urlObj.searchParams.get("token");
    if (!sessionId || !token) {
      sendJson(res, 400, { success: false, error: "Session et token requis" });
      return true;
    }
    const session = getSessionStatus(sessionId, token);
    if (!session) {
      sendJson(res, 401, { success: false, error: "Session invalide ou expir\xE9e" });
      return true;
    }
    sendJson(res, 200, {
      success: true,
      connected: session.connected,
      scansCount: session.scansCount,
      phoneInfo: session.phoneInfo
    });
    return true;
  }
  if (req.method === "POST" && pathname === "/api/scanner/connect") {
    const body = await parseJsonBody(req);
    const { session: sessionId, token } = body;
    if (!sessionId || !token) {
      sendJson(res, 400, { success: false, error: "Session et token requis" });
      return true;
    }
    const userAgent = req.headers["user-agent"] || "Mobile Browser";
    const ok = setPhoneConnected(sessionId, token, userAgent);
    if (!ok) {
      sendJson(res, 401, { success: false, error: "Session invalide ou expir\xE9e" });
      return true;
    }
    sendJson(res, 200, { success: true, message: "Smartphone connect\xE9 avec succ\xE8s" });
    return true;
  }
  if (req.method === "POST" && pathname === "/api/scanner/scan") {
    const body = await parseJsonBody(req);
    const { session: sessionId, token, code } = body;
    if (!sessionId || !token || !code) {
      sendJson(res, 400, { success: false, error: "Param\xE8tres manquants (session, token, code)" });
      return true;
    }
    const result = submitBarcodeScan(sessionId, token, code);
    if (!result.success) {
      sendJson(res, 401, { success: false, error: "Session invalide ou expir\xE9e" });
      return true;
    }
    sendJson(res, 200, {
      success: true,
      code: result.barcode,
      timestamp: Date.now()
    });
    return true;
  }
  if (req.method === "GET" && pathname === "/api/scanner/events") {
    const sessionId = urlObj.searchParams.get("session");
    const token = urlObj.searchParams.get("token");
    if (!sessionId || !token) {
      sendJson(res, 400, { success: false, error: "Session et token requis" });
      return true;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*"
    });
    res.write('event: connected\ndata: {"status":"connected"}\n\n');
    const unsubscribe = subscribeSessionEvents(sessionId, token, (eventData) => {
      res.write(eventData);
    });
    const pingInterval = setInterval(() => {
      res.write(": ping\n\n");
    }, 15e3);
    req.on("close", () => {
      clearInterval(pingInterval);
      unsubscribe();
    });
    return true;
  }
  return false;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  authenticateDeviceToken,
  generatePairingCode,
  getActiveContext,
  getOrCreateInstallationIdentity,
  getPositivelyIdentifiedUsbInterface,
  getUsbTetherDiagnostics,
  handleScannerApiRequest,
  isIpInSubnet,
  isLoopbackIp,
  normalizeIp,
  pairDevice,
  resetUsbScannerStateForTesting,
  revokeDevice,
  setActiveContext,
  submitScanEvent,
  validateRequestSource
});
