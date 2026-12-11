import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 28, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="128" height="128" rx="26" fill="#050607" />
      <rect x="3.5" y="3.5" width="121" height="121" rx="22.5" stroke="#22FF88" strokeOpacity="0.28" strokeWidth="2.5" />
      <circle cx="64" cy="64" r="40" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="2" />
      <path
        d="M64 20A44 44 0 0 1 102.1 42"
        stroke="#E11D48"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M64 108A44 44 0 0 1 25.9 86"
        stroke="#22FF88"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <polygon
        points="64,32 91,48 91,80 64,96 37,80 37,48"
        fill="#0B0E12"
        stroke="#22FF88"
        strokeWidth="3"
      />
      <circle cx="64" cy="64" r="14" stroke="#E11D48" strokeOpacity="0.7" strokeWidth="2" />
      <circle cx="64" cy="64" r="5.5" fill="#22FF88" />
    </svg>
  );
};
