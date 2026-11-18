import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  Cable,
  Smartphone,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Radio,
  Trash2,
  QrCode,
  Clock,
  Sparkles,
  WifiOff,
  Layers,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  subscribeUsbScannerEvents,
  getUsbScannerStatusClient,
  generateUsbPairingCodeClient,
  revokeUsbDeviceClient,
  setUsbScannerContextClient,
} from '../../services/usbScannerClient';

export interface UsbScannerStatusData {
  status: 'usb_connected' | 'network_ready' | 'no_usb_tether' | 'apipa_only';
  hasUsbTether: boolean;
  selectedIp: string | null;
  serverPort: number;
  interfaces: Array<{
    name: string;
    address: string;
    subnetMask?: string;
    description?: string;
    gateway?: string;
    isLikelyUsbTether: boolean;
    score: number;
  }>;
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

export const UsbScannerSettingsCard = React.memo(() => {
  const { t, dir } = useTranslation();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<UsbScannerStatusData | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [pairingQrUrl, setPairingQrUrl] = useState<string | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const [recentScans, setRecentScans] = useState<Array<{ code: string; time: string; device: string }>>([]);


  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const latestDataRef = useRef<UsbScannerStatusData | null>(null);
  const lastCountdownCodeRef = useRef<string | null>(null);

  // Fetch status from Electron IPC or fallback HTTP, returning the fetched status object
  const fetchStatus = async (): Promise<UsbScannerStatusData | null> => {
    try {
      const res = await getUsbScannerStatusClient();

      if (!res || (!res.success && !res.installationReference)) {
        return latestDataRef.current;
      }

      const incoming = res as UsbScannerStatusData;
      const previous = latestDataRef.current;

      // Preserve an active pairing code if a polling response omits it temporarily.
      const preservePairingCode = Boolean(
        previous?.activePairingCode?.code &&
        !incoming.activePairingCode?.code &&
        countdownIntervalRef.current
      );

      const merged: UsbScannerStatusData = {
        ...incoming,
        activePairingCode: incoming.activePairingCode?.code
          ? incoming.activePairingCode
          : preservePairingCode
            ? previous!.activePairingCode
            : incoming.activePairingCode || null,
      };

      latestDataRef.current = merged;

      // Do not trigger a render if the status payload is unchanged.
      setData((current) => {
        if (current && JSON.stringify(current) === JSON.stringify(merged)) {
          return current;
        }

        return merged;
      });

      const code = merged.activePairingCode?.code;

      // Only initialize the timer for a new pairing code.
      // Regular status polling must not restart its countdown.
      if (code && code !== lastCountdownCodeRef.current) {
        lastCountdownCodeRef.current = code;
        handleCountdownInit(
          merged.activePairingCode?.expiresInSeconds || 300
        );
      }

      return merged;
    } catch (err) {
      console.warn('Error fetching USB scanner status:', err);
      return latestDataRef.current;
    } finally {
      setLoading(false);
    }
  };

  const handleCountdownInit = (seconds: number | null) => {
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }

    if (seconds && seconds > 0) {
      setCountdown(seconds);
      countdownIntervalRef.current = setInterval(() => {
        setCountdown((prev) => {
          if (!prev || prev <= 1) {
            if (countdownIntervalRef.current) {
              clearInterval(countdownIntervalRef.current);
              countdownIntervalRef.current = null;
            }

            return null;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      setCountdown(null);
    }
  };

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 15000);

    // Listen to SSE events for real-time updates via shared transport helper
    const unsubscribe = subscribeUsbScannerEvents({
      onScan: (payload) => {
        const time = new Date(payload.timestamp || Date.now()).toLocaleTimeString();
        setRecentScans((prev) => [
          { code: payload.barcode, time, device: payload.sourceDevice || 'Android Mobile' },
          ...prev.slice(0, 9),
        ]);
      },
      onDevicePaired: () => {
        fetchStatus();
      },
      onDeviceRevoked: () => {
        fetchStatus();
      },
    });

    return () => {
      clearInterval(interval);
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
      unsubscribe();
    };
  }, []);

  const handleCopyReference = () => {
    if (!data?.installationReference) return;
    navigator.clipboard.writeText(data.installationReference);
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2000);
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleGeneratePairingCode = async () => {
    setGeneratingCode(true);
    try {
      const result = await generateUsbPairingCodeClient();

      const expiresInSeconds = result.expiresInSeconds || 300;

      lastCountdownCodeRef.current = result.code;
      handleCountdownInit(expiresInSeconds);

      // Retain the new code immediately, even if the next status response omits it.
      if (latestDataRef.current) {
        const updatedData = {
          ...latestDataRef.current,
          activePairingCode: {
            code: result.code,
            expiresInSeconds,
          },
        };

        latestDataRef.current = updatedData;
        setData(updatedData);
      }

      // Fetch status without allowing an incomplete response to erase the active code.
      const latestData = await fetchStatus();

      if (result && result.success && result.code) {
        // Check if USB tethering interface is positively identified
        const isUsbConfirmed = Boolean(
          latestData &&
          latestData.hasUsbTether &&
          latestData.selectedIp &&
          latestData.status === 'usb_connected'
        );

        if (isUsbConfirmed && latestData && latestData.installationReference && latestData.selectedIp) {
          const qrPayload = JSON.stringify({
            ref: latestData.installationReference,
            code: result.code,
            ip: latestData.selectedIp,
            port: latestData.serverPort || 3000,
          });
          const url = await QRCode.toDataURL(qrPayload, {
            width: 250,
            margin: 2,
            color: { dark: '#000000', light: '#ffffff' },
          });
          setPairingQrUrl(url);
        } else {
          // Never use a Wi-Fi or guessed IP for the pairing QR code
          setPairingQrUrl(null);
        }
      }
    } catch (err) {
      console.error('Error generating pairing code:', err);
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleRevokeDevice = async (deviceId?: string) => {
    if (!window.confirm(t('usbScanner.revokeConfirm', 'Êtes-vous sûr de vouloir révoquer cet appareil ?'))) {
      return;
    }
    try {
      await revokeUsbDeviceClient(deviceId);
      fetchStatus();
    } catch (err) {
      console.error('Error revoking device:', err);
    }
  };

  const handleChangeContext = async (newContext: 'pos' | 'products' | 'auto') => {
    try {
      await setUsbScannerContextClient(newContext);
      fetchStatus();
    } catch (err) {
      console.error('Error updating scanner context:', err);
    }
  };

  const formatCountdown = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const hasUsbConnected = data?.status === 'usb_connected';
  const hasIp = Boolean(data?.selectedIp);

  return (
    <div dir={dir} className="bg-white dark:bg-slate-900 p-4 rounded-lg border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 text-xs text-slate-900 dark:text-slate-100">
      {/* Compact Header */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="text-start">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">{t('usbScanner.title')}</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{t('usbScanner.description')}</p>
        </div>
        <button onClick={fetchStatus} className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Two-Column Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left: Computer */}
        <div className="bg-slate-50 dark:bg-slate-950/60 p-4 rounded-lg border border-slate-100 dark:border-slate-800 space-y-3">
          <h3 className="font-bold text-slate-900 dark:text-slate-100 text-start">{t('usbScanner.computer')}</h3>
          <div className="space-y-1">
            <label className="text-[10px] text-slate-500 dark:text-slate-400">{t('usbScanner.pcId')}</label>
            <div className="flex items-center gap-2">
              <input type="text" dir="ltr" value={data?.installationReference || '—'} readOnly className="font-mono text-xs w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-2 rounded border border-slate-200 dark:border-slate-700" />
              <button onClick={handleCopyReference} className="px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-bold">{copiedRef ? t('common.copied') : t('usbScanner.copy')}</button>
            </div>
          </div>
          <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400">
             <span>{t('usbScanner.usbStatus', 'État de connexion')}: <span className={hasUsbConnected ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>{hasUsbConnected ? t('usbScanner.connected') : t('usbScanner.notDetected')}</span></span>
             <span>{t('usbScanner.ipLabel', 'Adresse IP locale')}: <span dir="ltr">{data?.selectedIp || '—'}</span></span>
             <span>{t('usbScanner.portLabel', 'Port')}: <span dir="ltr">{data?.serverPort || 3000}</span></span>
          </div>
        </div>

        {/* Right: Phone */}
        <div className="bg-slate-50 dark:bg-slate-950/60 p-4 rounded-lg border border-slate-100 dark:border-slate-800 space-y-3">
           <h3 className="font-bold text-slate-900 dark:text-slate-100 text-start">{t('usbScanner.phoneAssociation')}</h3>
           {data?.activeDevice ? (
             <div className="space-y-2">
                <p className="text-emerald-700 dark:text-emerald-400 font-bold">{t('usbScanner.phoneAssociated')}</p>
                <button onClick={() => handleRevokeDevice(data.activeDevice?.deviceId)} className="text-rose-600 dark:text-rose-400 font-bold text-[10px]">{t('usbScanner.revokeBtn')}</button>
             </div>
           ) : (
             <div className="space-y-2">
               <p className="text-slate-600 dark:text-slate-400">{t('usbScanner.phoneNotAssociated')}</p>
               {countdown === null ? (
                 <button onClick={handleGeneratePairingCode} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 rounded text-[11px] cursor-pointer">{t('usbScanner.generateCodeBtn')}</button>
               ) : (
                 <div className="bg-white dark:bg-slate-900 p-2 border border-slate-200 dark:border-slate-700 rounded font-mono text-center">
                    <p dir="ltr" className="text-2xl font-black text-blue-900 dark:text-blue-400 tracking-widest">{data?.activePairingCode?.code}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">{t('usbScanner.codeExpiresIn')} <span dir="ltr">{formatCountdown(countdown || 0)}</span></p>
                 </div>
               )}
             </div>
           )}
        </div>
      </div>

      {/* Destination Selector */}
      <div className="space-y-1 text-start">
        <label className="font-bold text-slate-700 dark:text-slate-300">{t('usbScanner.contextTitle')}</label>
        <select value={data?.activeContext || 'auto'} onChange={(e) => handleChangeContext(e.target.value as any)} className="w-full p-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded text-xs">
          <option value="auto">{t('usbScanner.contextAuto')}</option>
          <option value="pos">{t('usbScanner.contextPos')}</option>
          <option value="products">{t('usbScanner.contextProducts')}</option>
        </select>
      </div>

    </div>
  );
});
