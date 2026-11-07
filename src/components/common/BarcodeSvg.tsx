import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeSvgProps {
  value: string;
  format?: string;
  width?: number;
  height?: number;
  fontSize?: number;
  displayValue?: boolean;
  className?: string;
  margin?: number;
}

/**
 * Validates EAN-13 format and check digit
 */
export function isValidEAN13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const sum = digits.slice(0, 12).reduce((acc, digit, idx) => {
    return acc + (idx % 2 === 0 ? digit : digit * 3);
  }, 0);
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === digits[12];
}

/**
 * Validates EAN-8 format and check digit
 */
export function isValidEAN8(code: string): boolean {
  if (!/^\d{8}$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const sum = digits.slice(0, 7).reduce((acc, digit, idx) => {
    return acc + (idx % 2 === 0 ? digit * 3 : digit);
  }, 0);
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === digits[7];
}

export const BarcodeSvg: React.FC<BarcodeSvgProps> = ({
  value,
  format = 'auto',
  width = 1.5,
  height = 38,
  fontSize = 11,
  displayValue = true,
  className = '',
  margin = 4,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (svgRef.current && value) {
      const cleanVal = value.trim();
      if (!cleanVal) return;

      try {
        let encFormat = format;

        if (format === 'auto' || format === 'EAN13' || !format) {
          if (isValidEAN13(cleanVal)) {
            encFormat = 'EAN13';
          } else if (isValidEAN8(cleanVal)) {
            encFormat = 'EAN8';
          } else if (/^\d{12}$/.test(cleanVal)) {
            encFormat = 'UPC';
          } else {
            encFormat = 'CODE128';
          }
        }

        JsBarcode(svgRef.current, cleanVal, {
          format: encFormat,
          width,
          height,
          fontSize,
          displayValue,
          margin,
          background: '#ffffff',
          lineColor: '#000000',
          flat: true,
        });
      } catch {
        // Fallback safely to CODE128 for non-standard formats or custom strings
        try {
          JsBarcode(svgRef.current, cleanVal, {
            format: 'CODE128',
            width,
            height,
            fontSize,
            displayValue,
            margin,
            background: '#ffffff',
            lineColor: '#000000',
            flat: true,
          });
        } catch (fallbackError) {
          console.warn('Unable to render barcode for value:', cleanVal, fallbackError);
        }
      }
    }
  }, [value, format, width, height, fontSize, displayValue]);

  if (!value) return null;

  return <svg ref={svgRef} className={`max-w-full ${className}`} />;
};
