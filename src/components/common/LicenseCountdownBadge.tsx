/**
 * TechDesk DZ — Live License Expiration Countdown Badge
 * Displays a live countdown for active trial licenses based on the server-reported expiresAt timestamp.
 * Updates every second, formats remaining time compactly, and handles lifetime licenses and expiration gracefully.
 * Protected against repeated verification loops using a stable reference guard.
 */

import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck, Clock, AlertCircle } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { LicenseData } from '../../types/electron';
import { parseExpiryTimestamp } from '../../utils/licenseUtils';

interface LicenseCountdownBadgeProps {
  licenseData: LicenseData;
  onExpired?: () => void;
}

export const LicenseCountdownBadge: React.FC<LicenseCountdownBadgeProps> = ({ licenseData, onExpired }) => {
  const { t } = useTranslation();
  const [timeLeft, setTimeLeft] = useState<{
    expired: boolean;
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
    totalMs: number;
  }>({ expired: false, days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: 0 });

  const hasTriggeredVerifyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!licenseData) return;

    const statusLower = String(licenseData.status || '').trim().toLowerCase();
    if (statusLower === 'expired' || statusLower === 'revoked') {
      setTimeLeft({ expired: true, days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: 0 });
      const guardKey = `${statusLower}:${licenseData.expiresAt || licenseData.licenseKey || 'status'}`;
      if (onExpired && hasTriggeredVerifyRef.current !== guardKey) {
        hasTriggeredVerifyRef.current = guardKey;
        onExpired();
      }
      return;
    }

    if (licenseData.licenseType === 'lifetime' || !licenseData.expiresAt) {
      return;
    }

    const expiryTime = parseExpiryTimestamp(licenseData.expiresAt);
    if (expiryTime === null) {
      return;
    }

    const calculateTime = () => {
      const now = Date.now();
      const diff = expiryTime - now;

      if (diff <= 0) {
        setTimeLeft({ expired: true, days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: 0 });
        
        // Trigger verification exactly ONCE per unique expiry timestamp to prevent infinite loops
        if (onExpired && hasTriggeredVerifyRef.current !== licenseData.expiresAt) {
          hasTriggeredVerifyRef.current = licenseData.expiresAt;
          onExpired();
        }
        return;
      }

      const seconds = Math.floor((diff / 1000) % 60);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));

      setTimeLeft({ expired: false, days, hours, minutes, seconds, totalMs: diff });
    };

    calculateTime();
    const interval = setInterval(calculateTime, 1000);
    return () => clearInterval(interval);
  }, [licenseData, onExpired]);

  // If lifetime license, show standard lifetime badge
  if (licenseData.licenseType === 'lifetime') {
    return (
      <div
        className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-900 cursor-pointer shadow-2xs"
        title="Licence à vie"
      >
        <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
        <span>{t('license.statusLifetime', 'Licence à Vie')}</span>
      </div>
    );
  }

  // If trial license without expiresAt
  if (!licenseData.expiresAt) {
    return (
      <div
        className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-900 cursor-pointer shadow-2xs"
        title="Licence d'essai"
      >
        <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
        <span>{t('license.statusTrial', 'Licence 72H')}</span>
      </div>
    );
  }

  // Trial expired state
  if (timeLeft.expired) {
    return (
      <div
        className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800 cursor-pointer shadow-2xs animate-pulse"
        title="Essai expiré"
      >
        <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
        <span>{t('license.trialExpired', 'Essai expiré')}</span>
      </div>
    );
  }

  // Format remaining time compactly according to duration
  const { days, hours, minutes, seconds } = timeLeft;
  let formattedTime = '';

  const dayUnit = t('license.daysUnit', 'j');
  const hourUnit = t('license.hoursUnit', 'h');
  const minUnit = t('license.minsUnit', 'min');

  if (days > 0) {
    formattedTime = `${days} ${dayUnit} ${hours} ${hourUnit} ${minutes} ${minUnit}`;
  } else if (hours > 0) {
    formattedTime = `${hours} ${hourUnit} ${minutes} ${minUnit}`;
  } else {
    const pad = (n: number) => String(n).padStart(2, '0');
    formattedTime = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }

  return (
    <div
      className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-900 cursor-pointer shadow-2xs"
      title={`${t('license.statusTrialShort', 'Essai')} MediFlow DZ — ${formattedTime}`}
    >
      <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0 animate-spin-slow" />
      <span>{t('license.statusTrialShort', 'Essai')} · {formattedTime}</span>
    </div>
  );
};
