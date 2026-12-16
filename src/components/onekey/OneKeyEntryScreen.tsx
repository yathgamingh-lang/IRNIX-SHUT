import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  KeyRound,
  LockKeyhole,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Usb,
} from 'lucide-react';
import {
  formatHexId,
  getWebUsbAvailability,
  listGrantedUsbDevices,
  requestBeatOOrUsbDevice,
  subscribeWebUsbEvents,
  type WebUsbDeviceSnapshot,
} from '../../core/webUsbBeatO';
import { PWAInstallBanner } from '../PWAInstallBanner';

export type OneKeyEntryMode = 'entry' | 'god_mob' | 'portable';

interface OneKeyEntryScreenProps {
  onSelectMode: (mode: 'god_mob' | 'portable', detectedUsb?: WebUsbDeviceSnapshot | null) => void;
  onReturnWebsite?: () => void;
  isActivated?: boolean;
  userEmail?: string | null;
}

export const OneKeyEntryScreen: React.FC<OneKeyEntryScreenProps> = ({
  onSelectMode,
  onReturnWebsite,
  isActivated = false,
  userEmail = null,
}) => {
  const usbAvailability = getWebUsbAvailability();
  const [usbDevices, setUsbDevices] = useState<WebUsbDeviceSnapshot[]>([]);
  const [scanningUsb, setScanningUsb] = useState(false);
  const [usbNotice, setUsbNotice] = useState('');

  useEffect(() => {
    let active = true;
    void listGrantedUsbDevices().then((list) => {
      if (active) setUsbDevices(list);
    });
    const unsub = subscribeWebUsbEvents((event, snapshot) => {
      if (!active) return;
      if (event === 'connect') {
        setUsbDevices((prev) => {
          const rest = prev.filter(
            (d) => !(d.vendorId === snapshot.vendorId && d.productId === snapshot.productId)
          );
          return [snapshot, ...rest];
        });
        setUsbNotice(`USB connected: ${snapshot.productName} (${formatHexId(snapshot.vendorId)}:${formatHexId(snapshot.productId)})`);
      } else {
        setUsbDevices((prev) =>
          prev.filter((d) => !(d.vendorId === snapshot.vendorId && d.productId === snapshot.productId))
        );
        setUsbNotice(`USB disconnected: ${snapshot.productName}`);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const handleScanUsb = async () => {
    setScanningUsb(true);
    setUsbNotice('');
    try {
      const snap = await requestBeatOOrUsbDevice();
      setUsbDevices((prev) => {
        const rest = prev.filter((d) => !(d.vendorId === snap.vendorId && d.productId === snap.productId));
        return [snap, ...rest];
      });
      setUsbNotice(
        `Authorized ${snap.productName} (${formatHexId(snap.vendorId)}:${formatHexId(snap.productId)})`
      );
    } catch (err) {
      setUsbNotice(err instanceof Error ? err.message : 'USB device selection cancelled or unavailable.');
    } finally {
      setScanningUsb(false);
    }
  };

  const primaryUsb = usbDevices[0] || null;

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      {/* Top Identity Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/20 pb-6">
        <div className="flex items-center gap-3.5">
          <img
            src="/icon.svg"
            alt="IRNIX SHUT ONEKEY"
            className="h-12 w-12 rounded-xl border border-[#C6A052]/40 bg-[#101112]"
          />
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#C6A052]">
              IRNIX SHUT · Mobile Web &amp; PWA Platform
            </p>
            <h1 className="font-editorial text-2xl font-semibold text-[#F4F0E7] sm:text-4xl">
              IRNIX ONEKEY Gateway
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {userEmail && (
            <span className="rounded-lg border border-[#C6A052]/25 bg-[#101112] px-3 py-1.5 font-mono text-[11px] text-[#E4C783]">
              {userEmail} {isActivated ? '· ACTIVATED' : ''}
            </span>
          )}
          {onReturnWebsite && (
            <button
              type="button"
              onClick={onReturnWebsite}
              className="min-h-[44px] rounded-lg border border-[#C6A052]/25 bg-[#101112] px-4 py-2 text-xs font-medium text-[#F4F0E7] hover:border-[#C6A052] hover:text-[#E4C783]"
            >
              IRNIX Website
            </button>
          )}
        </div>
      </div>

      {/* PWA Install Prompt & Offline Banner */}
      <div className="mt-6">
        <PWAInstallBanner />
      </div>

      {/* Two Large Mode Selection Cards */}
      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Option 1: GOD MOB AREA */}
        <button
          type="button"
          onClick={() => onSelectMode('god_mob', primaryUsb)}
          className="group flex min-h-[240px] flex-col justify-between rounded-2xl border border-[#C6A052]/40 bg-gradient-to-br from-[#171819] via-[#101112] to-[#080909] p-6 text-left transition-all hover:border-[#E4C783] hover:shadow-[0_0_32px_rgba(198,160,82,0.14)]"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-md border border-[#C6A052]/35 bg-[#C6A052]/12 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#E4C783]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Option 01 · Official Flow
              </span>
              <LockKeyhole className="h-5 w-5 text-[#C6A052]" />
            </div>

            <h2 className="font-editorial mt-5 text-3xl font-semibold text-[#F4F0E7] group-hover:text-[#E4C783]">
              GOD MOB AREA
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#A6A39B]">
              Full IRNIX SHUT ONEKEY command workspace. Sign in securely, activate with your verified promo code, inspect WebUSB BeatO Curve hardware, manage security &amp; sessions, use Gemini AI, and control all 18 Phone Features + RIVALRI Live Bridge.
            </p>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-[#C6A052]/15 pt-4">
            <span className="font-mono text-xs text-[#E4C783]">
              {isActivated ? 'Activated · Enter Command Dashboard' : 'Auth -> Promo Activation -> Dashboard'}
            </span>
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#C6A052] text-[#080909] transition-transform group-hover:translate-x-0.5 group-hover:bg-[#E4C783]">
              <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </button>

        {/* Option 2: IRNIX PORTABLE */}
        <button
          type="button"
          onClick={() => onSelectMode('portable', primaryUsb)}
          className="group flex min-h-[240px] flex-col justify-between rounded-2xl border border-[#C6A052]/35 bg-gradient-to-br from-[#101112] via-[#121315] to-[#080909] p-6 text-left transition-all hover:border-[#E4C783] hover:shadow-[0_0_32px_rgba(198,160,82,0.14)]"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-md border border-[#C6A052]/35 bg-[#C6A052]/12 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#E4C783]">
                <Radio className="h-3.5 w-3.5" />
                Option 02 · Mobile PWA Mode
              </span>
              <Sparkles className="h-5 w-5 text-[#E4C783]" />
            </div>

            <h2 className="font-editorial mt-5 text-3xl font-semibold text-[#F4F0E7] group-hover:text-[#E4C783]">
              IRNIX PORTABLE
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#A6A39B]">
              Portable mobile-first interface featuring the in-app Dynamic Island control capsule, hands-free Speech Recognition &amp; Text-to-Speech, IRNIX Gemini AI with confirmation gates, and 10 customizable Quick Actions.
            </p>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-[#C6A052]/15 pt-4">
            <span className="font-mono text-xs text-[#E4C783]">
              Floating Island AI · Voice &amp; Quick Shortcuts
            </span>
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#C6A052]/40 bg-[#C6A052]/15 text-[#E4C783] transition-transform group-hover:translate-x-0.5 group-hover:bg-[#C6A052] group-hover:text-[#080909]">
              <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </button>
      </div>

      {/* BeatO Curve WebUSB Detection & Honest Compatibility Guidance */}
      <div className="mt-8 rounded-2xl border border-[#C6A052]/25 bg-[#101112] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#C6A052]/35 bg-[#C6A052]/12">
              <Usb className="h-5 w-5 text-[#C6A052]" />
            </div>
            <div>
              <h3 className="font-display text-lg font-semibold text-[#F4F0E7]">
                BeatO Curve &amp; USB-C WebUSB Hardware Detection
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#A6A39B]">
                Detects physical USB devices attached via OTG using Chrome WebUSB APIs—no APK or Termux required. Hardware VID/PID descriptors are read directly from the browser.
              </p>
            </div>
          </div>

          {usbAvailability.supported && (
            <button
              type="button"
              disabled={scanningUsb}
              onClick={() => void handleScanUsb()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
            >
              {scanningUsb ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Usb className="h-4 w-4" />}
              <span>{scanningUsb ? 'Waiting for USB Picker…' : 'Scan & Connect BeatO Curve / USB-C'}</span>
            </button>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-[#C6A052]/20 bg-[#080909] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono uppercase tracking-wider text-[#C6A052]">Browser WebUSB Status</span>
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                  usbAvailability.supported ? 'text-[#34D399]' : 'text-[#E4C783]'
                }`}
              >
                {usbAvailability.supported ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" /> WEBUSB READY
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" /> LIMITED BROWSER
                  </>
                )}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#A6A39B]">{usbAvailability.reason}</p>

            {usbNotice && (
              <div className="mt-3 rounded-lg border border-[#C6A052]/30 bg-[#171819] px-3 py-2 text-xs text-[#E4C783]">
                {usbNotice}
              </div>
            )}

            {usbDevices.length > 0 ? (
              <div className="mt-3 space-y-2">
                {usbDevices.map((dev) => (
                  <div
                    key={`${dev.vendorId}-${dev.productId}-${dev.serialNumber}`}
                    className="flex items-center justify-between rounded-lg border border-[#34D399]/35 bg-[#34D399]/10 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[#F4F0E7]">{dev.productName}</div>
                      <div className="font-mono text-[11px] text-[#A6A39B]">
                        {dev.manufacturerName} · VID {formatHexId(dev.vendorId)} / PID {formatHexId(dev.productId)}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] font-semibold text-[#34D399]">
                      {dev.isLikelyBeatO ? 'BEATO / USB READY' : 'USB AUTHORIZED'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#C6A052]/15 bg-[#101112] px-3 py-2.5 text-xs text-[#A6A39B]">
                <Cpu className="h-4 w-4 shrink-0 text-[#C6A052]" />
                <span>No USB-C / BeatO Curve device authorized in this browser session yet.</span>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#C6A052]/20 bg-[#080909] p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#C6A052]">
              If Chrome Does Not Auto-Launch on USB Plug-In
            </p>
            <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#A6A39B]">
              <li>1. Enable <strong className="text-[#F4F0E7]">OTG Connection</strong> inside your Android phone Settings if your handset disables OTG automatically.</li>
              <li>2. Install IRNIX ONEKEY to your Home Screen via <strong className="text-[#F4F0E7]">Add to Home Screen</strong>, open it in Google Chrome, and tap <strong className="text-[#F4F0E7]">Scan &amp; Connect BeatO Curve / USB-C</strong>.</li>
              <li>3. Standard browsers cannot auto-launch a web page on cold USB plug-in without an explicit user tap due to Android &amp; WebUSB security policy.</li>
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
};
