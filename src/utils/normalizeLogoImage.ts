import { useState, useEffect } from 'react';

const trimmedLogoCache = new Map<string, string>();

function isCornerTransparent(data: Uint8ClampedArray, width: number, height: number): boolean {
  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  return corners.every((idx) => data[idx + 3] < 20);
}

function isCornerNearWhite(data: Uint8ClampedArray, width: number, height: number): boolean {
  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  return corners.every(
    (idx) =>
      data[idx + 3] < 20 ||
      (data[idx] >= 242 && data[idx + 1] >= 242 && data[idx + 2] >= 242)
  );
}

/**
 * Automatically trims uniform transparent or white outer padding from raster logo images
 * so uploaded logos always appear at a consistent visual size inside fixed brand slots.
 */
export function normalizeLogoImage(logoUrl?: string): Promise<string | undefined> {
  if (!logoUrl || !logoUrl.trim()) {
    return Promise.resolve(undefined);
  }

  const trimmedInput = logoUrl.trim();

  // Keep SVG vectors crisp without rasterizing
  if (trimmedInput.startsWith('data:image/svg+xml') || /\.svg(\?|$)/i.test(trimmedInput)) {
    return Promise.resolve(trimmedInput);
  }

  const cached = trimmedLogoCache.get(trimmedInput);
  if (cached) {
    return Promise.resolve(cached);
  }

  return new Promise((resolve) => {
    const img = new Image();
    if (!trimmedInput.startsWith('data:') && !trimmedInput.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(trimmedInput);
          return;
        }

        // Downscale oversized images solely for fast bounding-box detection if needed
        const maxSampleDim = 1024;
        const scale = Math.min(1, maxSampleDim / Math.max(w, h));
        const sw = Math.max(1, Math.round(w * scale));
        const sh = Math.max(1, Math.round(h * scale));

        const sampleCanvas = document.createElement('canvas');
        sampleCanvas.width = sw;
        sampleCanvas.height = sh;
        const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
        if (!sCtx) {
          resolve(trimmedInput);
          return;
        }

        sCtx.drawImage(img, 0, 0, sw, sh);
        const { data } = sCtx.getImageData(0, 0, sw, sh);

        const transparentBg = isCornerTransparent(data, sw, sh);
        const whiteBg = !transparentBg && isCornerNearWhite(data, sw, sh);

        if (!transparentBg && !whiteBg) {
          trimmedLogoCache.set(trimmedInput, trimmedInput);
          resolve(trimmedInput);
          return;
        }

        let minX = sw;
        let minY = sh;
        let maxX = -1;
        let maxY = -1;

        for (let y = 0; y < sh; y++) {
          const rowOffset = y * sw * 4;
          for (let x = 0; x < sw; x++) {
            const i = rowOffset + x * 4;
            const a = data[i + 3];
            const isBlank = transparentBg
              ? a < 16
              : a < 16 || (data[i] >= 242 && data[i + 1] >= 242 && data[i + 2] >= 242);

            if (!isBlank) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (maxX < minX || maxY < minY) {
          trimmedLogoCache.set(trimmedInput, trimmedInput);
          resolve(trimmedInput);
          return;
        }

        // Map sample coordinates back to original image pixels with a tiny 2px anti-aliasing margin
        const pad = 2;
        const cropX = Math.max(0, Math.floor(minX / scale) - pad);
        const cropY = Math.max(0, Math.floor(minY / scale) - pad);
        const cropRight = Math.min(w, Math.ceil((maxX + 1) / scale) + pad);
        const cropBottom = Math.min(h, Math.ceil((maxY + 1) / scale) + pad);
        const cropW = Math.max(1, cropRight - cropX);
        const cropH = Math.max(1, cropBottom - cropY);

        // Skip re-encoding if there was virtually no outer padding
        if (cropW >= w * 0.97 && cropH >= h * 0.97) {
          trimmedLogoCache.set(trimmedInput, trimmedInput);
          resolve(trimmedInput);
          return;
        }

        const outCanvas = document.createElement('canvas');
        outCanvas.width = cropW;
        outCanvas.height = cropH;
        const oCtx = outCanvas.getContext('2d');
        if (!oCtx) {
          resolve(trimmedInput);
          return;
        }

        oCtx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
        const croppedDataUrl = outCanvas.toDataURL('image/png');
        trimmedLogoCache.set(trimmedInput, croppedDataUrl);
        resolve(croppedDataUrl);
      } catch {
        resolve(trimmedInput);
      }
    };

    img.onerror = () => resolve(trimmedInput);
    img.src = trimmedInput;
  });
}

/**
 * React hook returning a tightly-cropped version of a logo URL with blank outer margins removed.
 */
export function useNormalizedLogo(logoUrl?: string): string | undefined {
  const [normalized, setNormalized] = useState<string | undefined>(() => {
    if (!logoUrl || !logoUrl.trim()) return undefined;
    return trimmedLogoCache.get(logoUrl.trim()) || logoUrl.trim();
  });

  useEffect(() => {
    let active = true;
    if (!logoUrl || !logoUrl.trim()) {
      setNormalized(undefined);
      return;
    }

    const trimmed = logoUrl.trim();
    const cached = trimmedLogoCache.get(trimmed);
    if (cached) {
      setNormalized(cached);
      return;
    }

    setNormalized(trimmed);
    normalizeLogoImage(trimmed).then((result) => {
      if (active && result) {
        setNormalized(result);
      }
    });

    return () => {
      active = false;
    };
  }, [logoUrl]);

  return normalized;
}
