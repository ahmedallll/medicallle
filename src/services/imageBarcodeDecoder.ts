/**
 * TechDesk DZ — Mobile Camera Capture Barcode Decoder
 * Multi-pass robust decoder for retail barcodes (EAN-13, EAN-8, UPC-A, UPC-E, Code 128)
 * and QR codes from still photos captured via phone camera input or canvas.
 */

import {
  MultiFormatReader,
  RGBLuminanceSource,
  BinaryBitmap,
  HybridBinarizer,
  GlobalHistogramBinarizer,
  InvertedLuminanceSource,
  BarcodeFormat,
  DecodeHintType,
} from '@zxing/library';

export async function decodeBarcodeFromImageFile(file: File | Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }

        // Limit dimensions for high speed decoding while keeping high resolution for EAN-13
        const maxDim = 1600;
        let width = img.width;
        let height = img.height;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);

        const imgData = ctx.getImageData(0, 0, width, height);
        const luminances = new Uint8ClampedArray(width * height);

        for (let i = 0; i < imgData.data.length; i += 4) {
          // Grayscale luminance conversion
          luminances[i / 4] = Math.round(
            0.299 * imgData.data[i] +
              0.587 * imgData.data[i + 1] +
              0.114 * imgData.data[i + 2]
          );
        }

        const reader = new MultiFormatReader();
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.ITF,
          BarcodeFormat.QR_CODE,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        reader.setHints(hints);

        // Pass 1: HybridBinarizer
        try {
          const source = new RGBLuminanceSource(luminances, width, height);
          const bitmap = new BinaryBitmap(new HybridBinarizer(source));
          const result = reader.decode(bitmap);
          if (result && result.getText()) {
            resolve(result.getText().trim());
            return;
          }
        } catch {}

        // Pass 2: GlobalHistogramBinarizer (handles uniform lighting better for 1D barcodes)
        try {
          const source = new RGBLuminanceSource(luminances, width, height);
          const bitmap = new BinaryBitmap(new GlobalHistogramBinarizer(source));
          const result = reader.decode(bitmap);
          if (result && result.getText()) {
            resolve(result.getText().trim());
            return;
          }
        } catch {}

        // Pass 3: InvertedLuminanceSource (handles inverted/reverse contrast barcodes)
        try {
          const source = new RGBLuminanceSource(luminances, width, height);
          const invertedSource = new InvertedLuminanceSource(source);
          const bitmap = new BinaryBitmap(new HybridBinarizer(invertedSource));
          const result = reader.decode(bitmap);
          if (result && result.getText()) {
            resolve(result.getText().trim());
            return;
          }
        } catch {}

        resolve(null);
      } catch (err) {
        console.warn('Image barcode decode attempt failed:', err);
        resolve(null);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };

    img.src = url;
  });
}
