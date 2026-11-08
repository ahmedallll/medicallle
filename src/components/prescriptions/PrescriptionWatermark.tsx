/**
 * MediFlow DZ — Prescription Central Logo Watermark Component
 * Renders a large, semi-transparent watermark of the cabinet logo in the exact centre
 * of medical prescriptions (ordonnances).
 *
 * Requirements:
 * - Positioned at horizontal and vertical centre.
 * - Behind all prescription text and medical information (z-index 0 vs content z-index 1+).
 * - Exact opacity of 35% (0.35).
 * - Aspect ratio preserved without stretching, cropping, or distortion (object-contain).
 * - Occupies ~45-60% of printable page width (default 52%).
 * - pointer-events: none to prevent interfering with text selection and clicking.
 * - Print-safe CSS (print-color-adjust: exact, loading="eager").
 * - Graceful fallback: renders nothing if logo is absent or fails to load.
 */

import React from 'react';

interface PrescriptionWatermarkProps {
  /** Logo source (Base64 data URL, local asset, or file URL) */
  logoUrl?: string;
  /** Optional opacity override: defaults to exactly 0.35 */
  opacity?: number;
  /** Optional class name */
  className?: string;
}

export const PrescriptionWatermark: React.FC<PrescriptionWatermarkProps> = ({
  logoUrl,
  opacity = 0.35,
  className = '',
}) => {
  if (!logoUrl || !logoUrl.trim()) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      data-testid="prescription-watermark"
      className={`absolute inset-0 flex items-center justify-center pointer-events-none select-none z-0 overflow-hidden ${className}`}
      style={{
        pointerEvents: 'none',
        userSelect: 'none',
      }}
    >
      <img
        src={logoUrl}
        alt=""
        loading="eager"
        decoding="sync"
        className="w-[52%] max-h-[50%] object-contain pointer-events-none select-none"
        style={{
          opacity,
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
        onError={(e) => {
          // Gracefully hide if image fails to load without leaving broken frame
          (e.target as HTMLElement).style.display = 'none';
        }}
      />
    </div>
  );
};
