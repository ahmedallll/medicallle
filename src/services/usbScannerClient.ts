/**
 * TechDesk DZ — Shared USB Scanner Client Helper
 * Resolves loopback API base URL in packaged Electron (http://127.0.0.1:<port>)
 * and relative path in browser dev mode.
 * Handles server-startup race conditions, SSE subscription, auto-reconnection,
 * and client methods for status, pairing code, device revocation, and context switching.
 */

let cachedBaseUrl: string | null = null;
let resolvingPromise: Promise<string> | null = null;

export const isElectronEnv = (): boolean => {
  return typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
};

/**
 * Resolve absolute API base URL for Electron or relative origin for browser.
 * Retries up to 15 times to gracefully handle the server startup race condition.
 */
export async function resolveUsbScannerBaseUrl(): Promise<string> {
  if (cachedBaseUrl !== null) {
    return cachedBaseUrl;
  }

  if (!isElectronEnv()) {
    cachedBaseUrl = '';
    return cachedBaseUrl;
  }

  if (resolvingPromise) {
    return resolvingPromise;
  }

  resolvingPromise = (async () => {
    let port = 3000;
    if (window.electronAPI?.getScannerStatus) {
      for (let attempt = 0; attempt < 15; attempt++) {
        try {
          const status = await window.electronAPI.getScannerStatus();
          if (status && status.success && status.isRunning && status.port) {
            port = Number(status.port);
            break;
          }
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }

    cachedBaseUrl = `http://127.0.0.1:${port}`;
    return cachedBaseUrl;
  })();

  try {
    return await resolvingPromise;
  } finally {
    resolvingPromise = null;
  }
}

export interface UsbScanEventPayload {
  scanId: string;
  barcode: string;
  format?: string;
  timestamp?: number;
  sourceDevice?: string;
  context?: string;
}

export interface UsbScannerEventHandlers {
  onScan?: (payload: UsbScanEventPayload) => void;
  onDevicePaired?: (device: any) => void;
  onDeviceRevoked?: (data: any) => void;
  onContextChanged?: (data: { context: string }) => void;
  onConnected?: (data: any) => void;
  onError?: (err: any) => void;
}

/**
 * Subscribe to the USB Scanner live SSE stream with automated reconnection and cleanup.
 * Works seamlessly in packaged Electron (file:// protocol) and browser preview.
 */
export function subscribeUsbScannerEvents(handlers: UsbScannerEventHandlers): () => void {
  let isCancelled = false;
  let activeEventSource: EventSource | null = null;
  let reconnectTimer: any = null;
  let reconnectDelay = 1000;

  const connect = async () => {
    if (isCancelled) return;

    try {
      const baseUrl = await resolveUsbScannerBaseUrl();
      if (isCancelled) return;

      const sseUrl = `${baseUrl}/api/usb-scanner/events`;
      const sse = new EventSource(sseUrl);
      activeEventSource = sse;

      sse.addEventListener('scan', (e: MessageEvent) => {
        try {
          const payload = JSON.parse(e.data);
          if (payload && payload.barcode && handlers.onScan) {
            handlers.onScan(payload);
          }
        } catch (err) {
          console.warn('[USB Scanner Client] Scan event parse error:', err);
        }
      });

      sse.addEventListener('device_paired', (e: MessageEvent) => {
        try {
          const payload = JSON.parse(e.data);
          if (handlers.onDevicePaired) handlers.onDevicePaired(payload);
        } catch {}
      });

      sse.addEventListener('device_revoked', (e: MessageEvent) => {
        try {
          const payload = JSON.parse(e.data);
          if (handlers.onDeviceRevoked) handlers.onDeviceRevoked(payload);
        } catch {}
      });

      sse.addEventListener('context_changed', (e: MessageEvent) => {
        try {
          const payload = JSON.parse(e.data);
          if (handlers.onContextChanged) handlers.onContextChanged(payload);
        } catch {}
      });

      sse.addEventListener('connected', (e: MessageEvent) => {
        reconnectDelay = 1000; // Reset backoff on success
        try {
          const payload = JSON.parse(e.data);
          if (handlers.onConnected) handlers.onConnected(payload);
        } catch {}
      });

      sse.onerror = (err) => {
        if (handlers.onError) handlers.onError(err);
        sse.close();
        activeEventSource = null;

        if (!isCancelled) {
          reconnectTimer = setTimeout(() => {
            reconnectDelay = Math.min(reconnectDelay * 1.5, 5000);
            connect();
          }, reconnectDelay);
        }
      };
    } catch (err) {
      if (!isCancelled) {
        reconnectTimer = setTimeout(() => {
          reconnectDelay = Math.min(reconnectDelay * 1.5, 5000);
          connect();
        }, reconnectDelay);
      }
    }
  };

  connect();

  return () => {
    isCancelled = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (activeEventSource) {
      activeEventSource.close();
      activeEventSource = null;
    }
  };
}

/**
 * Fetch status of the USB scanner service.
 * In Electron, prefers IPC; falls back to HTTP loopback.
 */
export async function getUsbScannerStatusClient(): Promise<any> {
  if (isElectronEnv() && window.electronAPI?.getUsbScannerStatus) {
    const res = await window.electronAPI.getUsbScannerStatus();
    if (res && (res.success || res.installationReference)) {
      return res;
    }
  }

  const base = await resolveUsbScannerBaseUrl();
  const res = await fetch(`${base}/api/usb-scanner/status`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching USB scanner status`);
  }
  return res.json();
}

/**
 * Generate 6-digit one-time pairing code via IPC or HTTP loopback.
 */
export async function generateUsbPairingCodeClient(): Promise<any> {
  if (isElectronEnv() && window.electronAPI?.generateUsbPairingCode) {
    return window.electronAPI.generateUsbPairingCode();
  }

  const base = await resolveUsbScannerBaseUrl();
  const res = await fetch(`${base}/api/usb-scanner/pairing-code`, { method: 'POST' });
  return res.json();
}

/**
 * Revoke paired device via IPC or HTTP loopback.
 */
export async function revokeUsbDeviceClient(deviceId?: string): Promise<any> {
  if (isElectronEnv() && window.electronAPI?.revokeUsbDevice) {
    return window.electronAPI.revokeUsbDevice(deviceId);
  }

  const base = await resolveUsbScannerBaseUrl();
  const res = await fetch(`${base}/api/usb-scanner/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId }),
  });
  return res.json();
}

/**
 * Switch active scanning context via IPC or HTTP loopback.
 */
export async function setUsbScannerContextClient(
  context: 'pos' | 'products' | 'auto'
): Promise<any> {
  if (isElectronEnv() && window.electronAPI?.setUsbScannerContext) {
    return window.electronAPI.setUsbScannerContext(context);
  }

  const base = await resolveUsbScannerBaseUrl();
  const res = await fetch(`${base}/api/usb-scanner/context`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ context }),
  });
  return res.json();
}
