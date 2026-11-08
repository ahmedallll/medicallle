import React from 'react';

interface FlagProps {
  className?: string;
}

/**
 * Algeria Flag SVG Component
 * Green (left), White (right) with red Crescent and Star
 */
export const AlgeriaFlag: React.FC<FlagProps> = ({ className = 'w-4 h-3' }) => (
  <svg
    viewBox="0 0 900 600"
    className={`inline-block rounded-[2px] border border-slate-300/50 dark:border-slate-600/50 object-cover shrink-0 shadow-2xs ${className}`}
    aria-hidden="true"
  >
    <rect width="450" height="600" fill="#006233" />
    <rect x="450" width="450" height="600" fill="#ffffff" />
    <path
      d="M450,150 a150,150 0 1,0 0,300 a120,120 0 1,1 0,-240"
      fill="#d21034"
    />
    <polygon
      points="495,240 507,277 546,277 514,300 526,337 495,314 464,337 476,300 444,277 483,277"
      fill="#d21034"
    />
  </svg>
);

/**
 * France Flag SVG Component
 * Blue, White, Red tricolor
 */
export const FranceFlag: React.FC<FlagProps> = ({ className = 'w-4 h-3' }) => (
  <svg
    viewBox="0 0 3 2"
    className={`inline-block rounded-[2px] border border-slate-300/50 dark:border-slate-600/50 object-cover shrink-0 shadow-2xs ${className}`}
    aria-hidden="true"
  >
    <rect width="1" height="2" fill="#002654" />
    <rect x="1" width="1" height="2" fill="#ffffff" />
    <rect x="2" width="1" height="2" fill="#ce1126" />
  </svg>
);

/**
 * Helper component that renders AlgeriaFlag for 'ar' and FranceFlag for 'fr'
 */
export const LanguageFlag: React.FC<{ lang: 'ar' | 'fr'; className?: string }> = ({
  lang,
  className = 'w-4 h-3',
}) => {
  if (lang === 'ar') {
    return <AlgeriaFlag className={className} />;
  }
  return <FranceFlag className={className} />;
};
