export interface WebUsbDeviceSnapshot {
  vendorId: number;
  productId: number;
  manufacturerName: string;
  productName: string;
  serialNumber: string;
  usbVersion: string;
  deviceClass: number;
  opened: boolean;
  isLikelyBeatO: boolean;
  detectedAt: string;
}

export interface WebUsbAvailability {
  supported: boolean;
  reason: string;
  isAndroid: boolean;
  isIos: boolean;
}

interface UsbDeviceLike {
  vendorId: number;
  productId: number;
  manufacturerName?: string;
  productName?: string;
  serialNumber?: string;
  usbVersionMajor?: number;
  usbVersionMinor?: number;
  deviceClass?: number;
  opened?: boolean;
  open?: () => Promise<void>;
  close?: () => Promise<void>;
}

interface UsbManagerLike {
  getDevices: () => Promise<UsbDeviceLike[]>;
  requestDevice: (options: { filters: Array<{ vendorId?: number; productId?: number }> }) => Promise<UsbDeviceLike>;
  addEventListener?: (type: 'connect' | 'disconnect', listener: (ev: { device: UsbDeviceLike }) => void) => void;
  removeEventListener?: (type: 'connect' | 'disconnect', listener: (ev: { device: UsbDeviceLike }) => void) => void;
}

function getUsbManager(): UsbManagerLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as { usb?: UsbManagerLike };
  return nav.usb && typeof nav.usb.getDevices === 'function' ? nav.usb : null;
}

export function getWebUsbAvailability(): WebUsbAvailability {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  const isAndroid = /android/.test(ua);
  const isIos = /iphone|ipad|ipod/.test(ua);
  const secure = typeof window === 'undefined' ? true : Boolean(window.isSecureContext);
  const usb = getUsbManager();

  if (!secure) {
    return {
      supported: false,
      isAndroid,
      isIos,
      reason: 'WebUSB requires an HTTPS secure context.',
    };
  }
  if (isIos) {
    return {
      supported: false,
      isAndroid,
      isIos,
      reason: 'Apple iOS Safari/WebKit does not expose WebUSB. You can still use ONEKEY & IRNIX Portable features on iOS.',
    };
  }
  if (!usb) {
    return {
      supported: false,
      isAndroid,
      isIos,
      reason: isAndroid
        ? 'WebUSB is unavailable in this Android browser. Open ONEKEY in Google Chrome or Microsoft Edge on Android.'
        : 'WebUSB is unavailable in this browser. Use Google Chrome or Microsoft Edge over HTTPS.',
    };
  }
  return {
    supported: true,
    isAndroid,
    isIos,
    reason: 'WebUSB ready for user-authorized USB-C / OTG device inspection.',
  };
}

export function toWebUsbSnapshot(device: UsbDeviceLike): WebUsbDeviceSnapshot {
  const mfg = String(device.manufacturerName || '').trim();
  const prod = String(device.productName || '').trim();
  const combined = `${mfg} ${prod}`.toLowerCase();
  // Do not infer BeatO identity from generic USB bridge-chip vendor IDs.
  // These IDs are shared by thousands of unrelated devices; until the actual
  // Curve VID/PID and protocol are verified, only descriptive USB strings are hints.
  const isLikelyBeatO =
    combined.includes('beato') ||
    combined.includes('curve') ||
    combined.includes('glucometer');

  const major = device.usbVersionMajor ?? 2;
  const minor = device.usbVersionMinor ?? 0;

  return {
    vendorId: Number(device.vendorId),
    productId: Number(device.productId),
    manufacturerName: mfg || 'Unknown USB Manufacturer',
    productName: prod || `USB Device (${formatHexId(device.vendorId)}:${formatHexId(device.productId)})`,
    serialNumber: String(device.serialNumber || ''),
    usbVersion: `${major}.${minor}`,
    deviceClass: Number(device.deviceClass ?? 0),
    opened: Boolean(device.opened),
    isLikelyBeatO,
    detectedAt: new Date().toISOString(),
  };
}

export function formatHexId(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '----';
  return `0x${Math.max(0, val).toString(16).toUpperCase().padStart(4, '0')}`;
}

export async function listGrantedUsbDevices(): Promise<WebUsbDeviceSnapshot[]> {
  const usb = getUsbManager();
  if (!usb) return [];
  try {
    const devices = await usb.getDevices();
    return devices.map(toWebUsbSnapshot);
  } catch {
    return [];
  }
}

export async function requestBeatOOrUsbDevice(): Promise<WebUsbDeviceSnapshot> {
  const usb = getUsbManager();
  if (!usb) {
    throw new Error(getWebUsbAvailability().reason);
  }
  // Empty filter array lets user pick any attached USB device (BeatO Curve, USB-C meter, etc.)
  const device = await usb.requestDevice({ filters: [] });
  return toWebUsbSnapshot(device);
}

export function subscribeWebUsbEvents(
  onChange: (event: 'connect' | 'disconnect', device: WebUsbDeviceSnapshot) => void
): () => void {
  const usb = getUsbManager();
  if (!usb?.addEventListener || !usb?.removeEventListener) return () => {};
  const handleConnect = (ev: { device: UsbDeviceLike }) => {
    if (ev?.device) onChange('connect', toWebUsbSnapshot(ev.device));
  };
  const handleDisconnect = (ev: { device: UsbDeviceLike }) => {
    if (ev?.device) onChange('disconnect', toWebUsbSnapshot(ev.device));
  };
  usb.addEventListener('connect', handleConnect);
  usb.addEventListener('disconnect', handleDisconnect);
  return () => {
    usb.removeEventListener?.('connect', handleConnect);
    usb.removeEventListener?.('disconnect', handleDisconnect);
  };
}
