import React, { useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Share, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../core/usePWAInstall';

interface PWAInstallBannerProps {
  compact?: boolean;
}

export const PWAInstallBanner: React.FC<PWAInstallBannerProps> = ({ compact = false }) => {
  const { canPromptInstall, isInstalled, isIosSafari, isAndroid, isOnline, needRefresh, promptInstall, applyUpdate } =
    usePWAInstall();
  const [showManualHint, setShowManualHint] = useState(false);

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {!isOnline && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[#C6A052]/40 bg-[#171819] px-3.5 py-2.5 text-xs text-[#E4C783]"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-[#C6A052]" />
          <span>Offline mode active — cached ONEKEY tools and local browser checks remain available.</span>
        </div>
      )}

      {needRefresh && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C6A052]/40 bg-[#171819] px-3.5 py-2.5 text-xs text-[#F4F0E7]">
          <span>A newer version of IRNIX ONEKEY Web App is ready.</span>
          <button
            type="button"
            onClick={() => void applyUpdate()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#C6A052] px-3 py-1.5 font-semibold text-[#080909] hover:bg-[#E4C783]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Update App</span>
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C6A052]/25 bg-[#101112] px-4 py-3">
        <div className="flex items-center gap-3">
          <img src="/icon.svg" alt="IRNIX ONEKEY" className="h-9 w-9 rounded-lg border border-[#C6A052]/30" />
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F4F0E7]">
              <span>Install IRNIX ONEKEY Web App</span>
              {isInstalled && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#34D399]">
                  <CheckCircle2 className="h-3 w-3" /> INSTALLED
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#A6A39B]">
              {isInstalled
                ? 'Running as an installed standalone PWA with zero APK required.'
                : 'Runs natively from Chrome or Safari — no APK download or sideloading required.'}
            </p>
          </div>
        </div>

        {!isInstalled && (
          <div className="flex items-center gap-2">
            {canPromptInstall ? (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
              >
                <Download className="h-4 w-4" />
                <span>Install ONEKEY App</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowManualHint((v) => !v)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#C6A052]/40 bg-[#C6A052]/12 px-4 py-2 text-xs font-semibold text-[#E4C783] hover:bg-[#C6A052]/20"
              >
                {isIosSafari ? <Share className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                <span>{showManualHint ? 'Hide Install Steps' : 'How to Add to Home Screen'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {showManualHint && !isInstalled && (
        <div className="relative rounded-xl border border-[#C6A052]/25 bg-[#080909] p-4 text-xs leading-relaxed text-[#A6A39B]">
          <button
            type="button"
            aria-label="Close install instructions"
            onClick={() => setShowManualHint(false)}
            className="absolute right-3 top-3 rounded p-1 text-[#A6A39B] hover:text-[#F4F0E7]"
          >
            <X className="h-4 w-4" />
          </button>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#C6A052]">
            {isIosSafari ? 'iOS Safari Home Screen Install' : isAndroid ? 'Android Chrome Home Screen Install' : 'Desktop / Mobile Browser Install'}
          </p>
          {isIosSafari ? (
            <p className="mt-1.5 text-[#F4F0E7]">
              Tap the Safari <strong className="text-[#E4C783]">Share</strong> button at the bottom of the screen, then select{' '}
              <strong className="text-[#E4C783]">Add to Home Screen</strong>. Note: Apple iOS Safari does not support WebUSB.
            </p>
          ) : (
            <p className="mt-1.5 text-[#F4F0E7]">
              In Chrome or Edge on Android/Desktop, open the browser menu (<strong className="text-[#E4C783]">⋮</strong>) and tap{' '}
              <strong className="text-[#E4C783]">Install app</strong> or <strong className="text-[#E4C783]">Add to Home screen</strong>.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
