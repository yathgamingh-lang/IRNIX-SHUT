import React from 'react';
import { RefreshCw } from 'lucide-react';

export const ExecutiveCard: React.FC<{
  children: React.ReactNode;
  elevated?: boolean;
  className?: string;
}> = ({ children, elevated = false, className = '' }) => (
  <div
    className={`rounded-xl border border-[rgba(198,160,82,0.20)] ${
      elevated ? 'bg-[#171819]' : 'bg-[#101112]'
    } ${className}`}
  >
    {children}
  </div>
);

interface LuxuryButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'gold' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export const LuxuryButton: React.FC<LuxuryButtonProps> = ({
  variant = 'gold',
  size = 'md',
  className = '',
  children,
  ...rest
}) => {
  const sizeCls = size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-xs';
  const variantCls =
    variant === 'gold'
      ? 'bg-[#C6A052] text-[#080909] font-semibold hover:bg-[#E4C783]'
      : variant === 'danger'
        ? 'border border-[#C95B5B]/45 bg-[#C95B5B]/10 text-[#E8A3A3] font-medium hover:bg-[#C95B5B]/20'
        : 'border border-[rgba(198,160,82,0.24)] bg-[#101112] text-[#F4F0E7] font-medium hover:border-[#C6A052]/55 hover:text-[#E4C783]';

  return (
    <button
      {...rest}
      className={`irnix-transition inline-flex items-center justify-center gap-2 rounded-lg disabled:opacity-45 ${sizeCls} ${variantCls} ${className}`}
    >
      {children}
    </button>
  );
};

export const SectionHeader: React.FC<{
  eyebrow: string;
  title: string;
  subtitle?: string;
  editorial?: boolean;
  rightSlot?: React.ReactNode;
}> = ({ eyebrow, title, subtitle, editorial = false, rightSlot }) => (
  <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[rgba(198,160,82,0.20)] pb-5">
    <div>
      <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#C6A052]">
        {eyebrow}
      </p>
      <h2
        className={`mt-1.5 font-semibold text-[#F4F0E7] ${
          editorial ? 'font-editorial text-3xl sm:text-4xl' : 'font-display text-2xl'
        }`}
      >
        {title}
      </h2>
      {subtitle && <p className="mt-1.5 text-xs text-[#A6A39B]">{subtitle}</p>}
    </div>
    {rightSlot}
  </div>
);

export const StatusLabel: React.FC<{
  tone?: 'gold' | 'emerald' | 'crimson' | 'muted';
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'gold', children, className = '' }) => {
  const toneCls =
    tone === 'emerald'
      ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
      : tone === 'crimson'
        ? 'border-[#C95B5B]/35 bg-[#C95B5B]/10 text-[#E8A3A3]'
        : tone === 'muted'
          ? 'border-white/10 bg-[#171819] text-[#A6A39B]'
          : 'border-[#C6A052]/30 bg-[#C6A052]/10 text-[#E4C783]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] tracking-wider uppercase ${toneCls} ${className}`}
    >
      {children}
    </span>
  );
};

export const LoadingPanel: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex items-center gap-3 rounded-xl border border-[rgba(198,160,82,0.22)] bg-[#101112] px-6 py-4 text-xs text-[#A6A39B]">
    <RefreshCw className="h-4 w-4 animate-spin text-[#C6A052]" />
    <span>{label}</span>
  </div>
);

export const EmptyPanel: React.FC<{ message: string }> = ({ message }) => (
  <div className="rounded-xl border border-dashed border-[rgba(198,160,82,0.22)] bg-[#101112] px-5 py-8 text-center text-xs text-[#A6A39B]">
    {message}
  </div>
);
