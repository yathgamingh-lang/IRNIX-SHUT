import React from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';

interface ConfirmationModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  details?: string[];
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  open,
  title,
  description,
  confirmLabel,
  danger = false,
  busy = false,
  details,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="irnix-confirm-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#C6A052]/25 bg-[#101112] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                danger
                  ? 'border-[#C95B5B]/40 bg-[#C95B5B]/10 text-[#E8A3A3]'
                  : 'border-[#C6A052]/35 bg-[#C6A052]/10 text-[#E4C783]'
              }`}
            >
              {danger ? <ShieldAlert className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            </div>
            <div>
              <h2 id="irnix-confirm-title" className="font-display text-base font-bold text-[#F4F0E7]">
                {title}
              </h2>
              <p className="mt-0.5 text-xs text-[#A6A39B]">Explicit confirmation required by IRNIX OS safety policy</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-md p-1 text-[#A6A39B] transition-colors hover:bg-[#171819] hover:text-[#F4F0E7] disabled:opacity-50"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-[#F4F0E7]/85">{description}</p>

        {details && details.length > 0 && (
          <ul className="mt-4 space-y-1.5 rounded-lg border border-[#C6A052]/20 bg-[#080909] p-3 font-mono text-xs text-[#F4F0E7]/85">
            {details.map((line, i) => (
              <li key={i} className="truncate">
                {line}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-[#C6A052]/20 pt-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg border border-[#C6A052]/25 bg-[#080909] px-4 py-2 text-xs font-semibold text-[#F4F0E7]/85 transition-colors hover:border-[#C6A052]/50 hover:text-[#F4F0E7] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
              danger
                ? 'bg-[#C95B5B] text-[#F4F0E7] hover:bg-[#b84d4d]'
                : 'bg-[#C6A052] text-[#080909] hover:bg-[#E4C783]'
            }`}
          >
            {busy ? 'Executing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
