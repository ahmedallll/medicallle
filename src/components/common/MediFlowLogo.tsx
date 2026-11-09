import React from 'react';
import logoImg from '../../assets/logo.webp';

interface MediFlowLogoProps {
  isCollapsed?: boolean;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | number;
}

export const MediFlowLogo: React.FC<MediFlowLogoProps> = ({
  isCollapsed = false,
  className = '',
}) => {
  if (isCollapsed) {
    return (
      <div className={`flex items-center justify-center w-full select-none ${className}`}>
        <img
          src={logoImg}
          alt="MediFlow DZ"
          className="w-9 h-9 object-contain"
        />
      </div>
    );
  }

  return (
    <div className={`flex items-center justify-center w-full select-none ${className}`}>
      <img
        src={logoImg}
        alt="MediFlow DZ"
        className="h-12 w-auto max-w-[200px] object-contain mx-auto transform scale-110"
      />
    </div>
  );
};
