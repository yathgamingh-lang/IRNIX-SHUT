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
      <rect width="128" height="128" rx="24" fill="#080909" />
      <rect
        x="3.5"
        y="3.5"
        width="121"
        height="121"
        rx="20.5"
        stroke="#C6A052"
        strokeOpacity="0.34"
        strokeWidth="2.5"
      />
      <circle cx="64" cy="64" r="40" stroke="#F4F0E7" strokeOpacity="0.14" strokeWidth="1.75" />
      <path
        d="M64 20A44 44 0 0 1 102.1 42"
        stroke="#8F7545"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M64 108A44 44 0 0 1 25.9 86"
        stroke="#E4C783"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <polygon
        points="64,32 91,48 91,80 64,96 37,80 37,48"
        fill="#101112"
        stroke="#C6A052"
        strokeWidth="3"
      />
      <circle cx="64" cy="64" r="14" stroke="#E4C783" strokeOpacity="0.55" strokeWidth="1.75" />
      <circle cx="64" cy="64" r="5.5" fill="#E4C783" />
    </svg>
  );
};
