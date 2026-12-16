export interface PhoneCapabilityDefinition {
  id: string;
  number: number;
  title: string;
  shortLabel: string;
  category: 'Telemetry' | 'Sensors & Media' | 'Productivity' | 'System & Links';
  description: string;
  actionLabel: string;
  sensitive?: boolean;
}

export type CapabilitySupportStatus = 'supported' | 'permission_required' | 'unsupported';

export interface CapabilityRuntimeInfo {
  id: string;
  supported: boolean;
  status: CapabilitySupportStatus;
  permissionState: 'granted' | 'prompt' | 'denied' | 'unavailable';
  summary: string;
  detail?: string;
}

export const ONEKEY_18_CAPABILITIES: PhoneCapabilityDefinition[] = [
  {
    id: 'battery',
    number: 1,
    title: 'Battery Info',
    shortLabel: 'Battery',
    category: 'Telemetry',
    description: 'Reads real battery charge level and charging state via the Web Battery Status API when supported.',
    actionLabel: 'Inspect Battery',
  },
  {
    id: 'network',
    number: 2,
    title: 'Network Status',
    shortLabel: 'Network',
    category: 'Telemetry',
    description: 'Inspects effective connection type (4G/Wi-Fi), downlink estimate, and RTT via Network Information API.',
    actionLabel: 'Read Network',
  },
  {
    id: 'connectivity',
    number: 3,
    title: 'Internet Connectivity',
    shortLabel: 'Online Check',
    category: 'Telemetry',
    description: 'Verifies live online/offline status and measures real HTTPS latency to the IRNIX backend.',
    actionLabel: 'Ping Server',
  },
  {
    id: 'device_info',
    number: 4,
    title: 'Device Info',
    shortLabel: 'Device Info',
    category: 'Telemetry',
    description: 'Reports real browser platform, CPU thread count, viewport DPI, and touch capabilities.',
    actionLabel: 'Inspect Device',
  },
  {
    id: 'storage',
    number: 5,
    title: 'Storage Info',
    shortLabel: 'Storage',
    category: 'Telemetry',
    description: 'Queries origin storage quota, usage, and persistence via StorageManager API.',
    actionLabel: 'Check Quota',
  },
  {
    id: 'camera',
    number: 6,
    title: 'Camera Access',
    shortLabel: 'Camera',
    category: 'Sensors & Media',
    description: 'Requests user-granted camera stream via getUserMedia and verifies active video feed.',
    actionLabel: 'Test Camera',
    sensitive: true,
  },
  {
    id: 'microphone',
    number: 7,
    title: 'Microphone Access',
    shortLabel: 'Microphone',
    category: 'Sensors & Media',
    description: 'Requests microphone permission via getUserMedia for voice command and audio level check.',
    actionLabel: 'Test Mic',
    sensitive: true,
  },
  {
    id: 'location',
    number: 8,
    title: 'Location Access',
    shortLabel: 'Location',
    category: 'Sensors & Media',
    description: 'Reads GPS/network coordinates once via Geolocation API only after explicit user approval.',
    actionLabel: 'Get Location',
    sensitive: true,
  },
  {
    id: 'file_select',
    number: 9,
    title: 'File Selection',
    shortLabel: 'Pick File',
    category: 'Productivity',
    description: 'Opens native OS/Android file picker using File System Access or HTML file selection.',
    actionLabel: 'Select File',
  },
  {
    id: 'file_share',
    number: 10,
    title: 'File Sharing',
    shortLabel: 'Share',
    category: 'Productivity',
    description: 'Shares IRNIX status cards or files via native Android/iOS Web Share sheet.',
    actionLabel: 'Share Sheet',
  },
  {
    id: 'clipboard',
    number: 11,
    title: 'Clipboard Operations',
    shortLabel: 'Clipboard',
    category: 'Productivity',
    description: 'Copies and reads clipboard text via the Async Clipboard API with user permission.',
    actionLabel: 'Test Clipboard',
  },
  {
    id: 'notifications',
    number: 12,
    title: 'Notifications',
    shortLabel: 'Alerts',
    category: 'System & Links',
    description: 'Requests web notification permission and sends a local test alert.',
    actionLabel: 'Test Notification',
  },
  {
    id: 'speech_recognition',
    number: 13,
    title: 'Speech Recognition',
    shortLabel: 'Voice Input',
    category: 'Sensors & Media',
    description: 'Runs live speech-to-text transcription using browser SpeechRecognition where supported.',
    actionLabel: 'Test Voice STT',
    sensitive: true,
  },
  {
    id: 'text_to_speech',
    number: 14,
    title: 'Text-to-Speech',
    shortLabel: 'Speak Aloud',
    category: 'Sensors & Media',
    description: 'Speaks IRNIX confirmations aloud through the Web SpeechSynthesis engine.',
    actionLabel: 'Speak Sample',
  },
  {
    id: 'media_controls',
    number: 15,
    title: 'Media Controls',
    shortLabel: 'Media Session',
    category: 'Sensors & Media',
    description: 'Configures OS/lock-screen playback metadata and handlers via Media Session API.',
    actionLabel: 'Set Media Session',
  },
  {
    id: 'contacts',
    number: 16,
    title: 'Contacts Access',
    shortLabel: 'Contacts',
    category: 'Productivity',
    description: 'Opens Android Chrome Contact Picker API (explicitly reports unsupported on desktop/iOS).',
    actionLabel: 'Pick Contact',
    sensitive: true,
  },
  {
    id: 'calendar',
    number: 17,
    title: 'Calendar Access',
    shortLabel: 'Calendar',
    category: 'Productivity',
    description: 'Generates and exports a valid .ics calendar invite directly to the device calendar app.',
    actionLabel: 'Create .ICS Event',
  },
  {
    id: 'links_intents',
    number: 18,
    title: 'Supported Links & Android Intents',
    shortLabel: 'App Links',
    category: 'System & Links',
    description: 'Launches confirmation-gated https:// deep links and safe Android URI intents.',
    actionLabel: 'Open Link Tool',
    sensitive: true,
  },
];

async function queryPerm(name: string): Promise<'granted' | 'prompt' | 'denied' | 'unavailable'> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unavailable';
    const res = await navigator.permissions.query({ name: name as PermissionName });
    return res.state;
  } catch {
    return 'unavailable';
  }
}

export async function probeCapabilityRuntime(id: string): Promise<CapabilityRuntimeInfo> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { id, supported: false, status: 'unsupported', permissionState: 'unavailable', summary: 'Non-browser environment' };
  }

  const nav = navigator as unknown as Record<string, unknown>;

  switch (id) {
    case 'battery': {
      const supported = typeof nav.getBattery === 'function';
      if (!supported) {
        return {
          id,
          supported: false,
          status: 'unsupported',
          permissionState: 'unavailable',
          summary: 'Battery Status API is blocked or unsupported in this browser (e.g. Safari/Firefox).',
        };
      }
      try {
        const batt = await (nav.getBattery as () => Promise<{ level: number; charging: boolean }>)();
        return {
          id,
          supported: true,
          status: 'supported',
          permissionState: 'granted',
          summary: `${Math.round(batt.level * 100)}% · ${batt.charging ? 'Charging' : 'On Battery'}`,
        };
      } catch {
        return { id, supported: false, status: 'unsupported', permissionState: 'unavailable', summary: 'Unable to read battery telemetry.' };
      }
    }

    case 'network': {
      const conn = nav.connection as { effectiveType?: string; downlink?: number; rtt?: number } | undefined;
      if (!conn) {
        return {
          id,
          supported: false,
          status: 'unsupported',
          permissionState: 'unavailable',
          summary: 'Network Information API unsupported here (Safari/Firefox omit connection metrics).',
        };
      }
      return {
        id,
        supported: true,
        status: 'supported',
        permissionState: 'granted',
        summary: `${(conn.effectiveType || 'unknown').toUpperCase()} · ${conn.downlink ?? '?'} Mbps · ${conn.rtt ?? '?'} ms RTT`,
      };
    }

    case 'connectivity': {
      const online = navigator.onLine;
      return {
        id,
        supported: true,
        status: 'supported',
        permissionState: 'granted',
        summary: online ? 'Online (navigator.onLine = true)' : 'Offline detected',
      };
    }

    case 'device_info': {
      const cores = navigator.hardwareConcurrency || '?';
      const mem = (nav.deviceMemory as number | undefined) ? `${nav.deviceMemory} GB RAM` : 'RAM hidden';
      return {
        id,
        supported: true,
        status: 'supported',
        permissionState: 'granted',
        summary: `${navigator.platform || 'Web'} · ${cores} cores · ${mem}`,
      };
    }

    case 'storage': {
      if (!navigator.storage?.estimate) {
        return { id, supported: false, status: 'unsupported', permissionState: 'unavailable', summary: 'StorageManager API unavailable.' };
      }
      try {
        const est = await navigator.storage.estimate();
        const usedMb = ((est.usage || 0) / (1024 * 1024)).toFixed(1);
        const quotaMb = ((est.quota || 0) / (1024 * 1024)).toFixed(0);
        return {
          id,
          supported: true,
          status: 'supported',
          permissionState: 'granted',
          summary: `${usedMb} MB used of ${quotaMb} MB origin quota`,
        };
      } catch {
        return { id, supported: false, status: 'unsupported', permissionState: 'unavailable', summary: 'Quota estimation unavailable.' };
      }
    }

    case 'camera': {
      const supported = Boolean(navigator.mediaDevices?.getUserMedia);
      const perm = await queryPerm('camera');
      return {
        id,
        supported,
        status: !supported ? 'unsupported' : perm === 'granted' ? 'supported' : 'permission_required',
        permissionState: perm,
        summary: !supported ? 'getUserMedia unavailable over non-HTTPS or legacy browser.' : `Camera permission: ${perm}`,
      };
    }

    case 'microphone': {
      const supported = Boolean(navigator.mediaDevices?.getUserMedia);
      const perm = await queryPerm('microphone');
      return {
        id,
        supported,
        status: !supported ? 'unsupported' : perm === 'granted' ? 'supported' : 'permission_required',
        permissionState: perm,
        summary: !supported ? 'Microphone API unavailable.' : `Microphone permission: ${perm}`,
      };
    }

    case 'location': {
      const supported = 'geolocation' in navigator;
      const perm = await queryPerm('geolocation');
      return {
        id,
        supported,
        status: !supported ? 'unsupported' : perm === 'granted' ? 'supported' : 'permission_required',
        permissionState: perm,
        summary: !supported ? 'Geolocation API unsupported.' : `Location permission: ${perm}`,
      };
    }

    case 'file_select':
      return {
        id,
        supported: true,
        status: 'supported',
        permissionState: 'granted',
        summary: 'showOpenFilePicker' in window ? 'File System Access Picker ready' : 'Standard File Picker ready',
      };

    case 'file_share': {
      const supported = typeof navigator.share === 'function';
      return {
        id,
        supported,
        status: supported ? 'supported' : 'unsupported',
        permissionState: supported ? 'granted' : 'unavailable',
        summary: supported ? 'Web Share sheet available' : 'Web Share API not supported on this desktop browser (works on mobile Chrome/Safari).',
      };
    }

    case 'clipboard': {
      const supported = Boolean(navigator.clipboard?.writeText);
      const perm = await queryPerm('clipboard-write');
      return {
        id,
        supported,
        status: supported ? 'supported' : 'unsupported',
        permissionState: perm,
        summary: supported ? 'Async Clipboard write/read ready' : 'Clipboard API requires HTTPS secure context.',
      };
    }

    case 'notifications': {
      const supported = typeof Notification !== 'undefined';
      const perm = supported ? (Notification.permission === 'default' ? 'prompt' : Notification.permission) : 'unavailable';
      return {
        id,
        supported,
        status: !supported ? 'unsupported' : perm === 'granted' ? 'supported' : 'permission_required',
        permissionState: perm,
        summary: supported ? `Notification permission: ${Notification.permission}` : 'Notifications API unsupported in this view.',
      };
    }

    case 'speech_recognition': {
      const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
      const supported = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
      return {
        id,
        supported,
        status: supported ? 'supported' : 'unsupported',
        permissionState: supported ? 'prompt' : 'unavailable',
        summary: supported ? 'SpeechRecognition engine available' : 'SpeechRecognition is unsupported in this browser (supported in Chrome/Edge/Safari).',
      };
    }

    case 'text_to_speech': {
      const supported = 'speechSynthesis' in window;
      return {
        id,
        supported,
        status: supported ? 'supported' : 'unsupported',
        permissionState: supported ? 'granted' : 'unavailable',
        summary: supported ? 'Web SpeechSynthesis ready' : 'Text-to-speech unsupported.',
      };
    }

    case 'media_controls': {
      const supported = 'mediaSession' in navigator;
      return {
        id,
        supported,
        status: supported ? 'supported' : 'unsupported',
        permissionState: supported ? 'granted' : 'unavailable',
        summary: supported ? 'MediaSession lock-screen controls supported' : 'MediaSession API unsupported.',
      };
    }

    case 'contacts': {
      const supported = 'contacts' in navigator && typeof (nav.contacts as { select?: unknown })?.select === 'function';
      return {
        id,
        supported,
        status: supported ? 'supported' : 'unsupported',
        permissionState: supported ? 'prompt' : 'unavailable',
        summary: supported
          ? 'Android Chrome Contact Picker ready'
          : 'Contact Picker API is supported only on Chrome for Android (HTTPS).',
      };
    }

    case 'calendar':
      return {
        id,
        supported: true,
        status: 'supported',
        permissionState: 'granted',
        summary: 'Standards-compliant .ICS calendar invite export ready',
      };

    case 'links_intents':
      return {
        id,
        supported: true,
        status: 'supported',
        permissionState: 'granted',
        summary: 'Safe confirmation-gated HTTPS links & Android URI intent launcher ready',
      };

    default:
      return { id, supported: false, status: 'unsupported', permissionState: 'unavailable', summary: 'Unknown capability' };
  }
}

export async function runCapabilityAction(
  id: string,
  options?: { fileInputEl?: HTMLInputElement | null; linkTarget?: string; onPickedFile?: (name: string, size: number) => void }
): Promise<{ ok: boolean; output: string }> {
  switch (id) {
    case 'battery': {
      const info = await probeCapabilityRuntime('battery');
      return { ok: info.supported, output: info.summary };
    }
    case 'network': {
      const info = await probeCapabilityRuntime('network');
      return { ok: info.supported, output: info.summary };
    }
    case 'connectivity': {
      const t0 = performance.now();
      const resp = await fetch('/api/health', { cache: 'no-store' });
      const ms = Math.round(performance.now() - t0);
      return { ok: resp.ok, output: resp.ok ? `Backend reachable in ${ms} ms (HTTP ${resp.status})` : `HTTP ${resp.status}` };
    }
    case 'device_info': {
      const info = await probeCapabilityRuntime('device_info');
      return { ok: true, output: `${info.summary} · Screen ${window.screen.width}x${window.screen.height}` };
    }
    case 'storage': {
      const info = await probeCapabilityRuntime('storage');
      return { ok: info.supported, output: info.summary };
    }
    case 'camera': {
      if (!navigator.mediaDevices?.getUserMedia) return { ok: false, output: 'Camera API unavailable.' };
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      const track = stream.getVideoTracks()[0];
      const label = track?.label || 'Active camera';
      stream.getTracks().forEach((t) => t.stop());
      return { ok: true, output: `Camera verified: ${label}` };
    }
    case 'microphone': {
      if (!navigator.mediaDevices?.getUserMedia) return { ok: false, output: 'Microphone API unavailable.' };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const track = stream.getAudioTracks()[0];
      const label = track?.label || 'Active microphone';
      stream.getTracks().forEach((t) => t.stop());
      return { ok: true, output: `Microphone verified: ${label}` };
    }
    case 'location': {
      if (!('geolocation' in navigator)) return { ok: false, output: 'Geolocation unavailable.' };
      return await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              ok: true,
              output: `Lat ${pos.coords.latitude.toFixed(4)}, Lon ${pos.coords.longitude.toFixed(4)} (±${Math.round(pos.coords.accuracy)}m)`,
            }),
          (err) => resolve({ ok: false, output: err.message || 'Location permission denied.' }),
          { timeout: 8000 }
        );
      });
    }
    case 'file_select': {
      const win = window as unknown as { showOpenFilePicker?: () => Promise<Array<{ name: string; getFile: () => Promise<File> }>> };
      if (win.showOpenFilePicker) {
        const handles = await win.showOpenFilePicker();
        const file = await handles[0]?.getFile();
        if (file) {
          options?.onPickedFile?.(file.name, file.size);
          return { ok: true, output: `Selected "${file.name}" (${(file.size / 1024).toFixed(1)} KB)` };
        }
      }
      options?.fileInputEl?.click();
      return { ok: true, output: 'Opened browser file selector.' };
    }
    case 'file_share': {
      if (typeof navigator.share !== 'function') {
        return { ok: false, output: 'Web Share API is not supported on this browser.' };
      }
      await navigator.share({
        title: 'IRNIX SHUT ONEKEY',
        text: 'IRNIX ONEKEY Web & PWA session active.',
        url: window.location.origin + '/?onekey=1',
      });
      return { ok: true, output: 'Native share sheet completed.' };
    }
    case 'clipboard': {
      if (!navigator.clipboard?.writeText) return { ok: false, output: 'Clipboard API unavailable.' };
      const sample = `IRNIX-ONEKEY-VERIFY-${new Date().toISOString().slice(11, 19)}`;
      await navigator.clipboard.writeText(sample);
      return { ok: true, output: `Copied "${sample}" to clipboard.` };
    }
    case 'notifications': {
      if (typeof Notification === 'undefined') return { ok: false, output: 'Notifications API unsupported.' };
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return { ok: false, output: `Notification permission: ${perm}` };
      new Notification('IRNIX SHUT ONEKEY', {
        body: 'ONEKEY alerts & hardware lock monitoring active.',
        icon: '/pwa-192x192.png',
      });
      return { ok: true, output: 'Notification dispatched.' };
    }
    case 'speech_recognition': {
      const w = window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown };
      const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!Ctor) return { ok: false, output: 'SpeechRecognition unsupported in this browser.' };
      return await new Promise((resolve) => {
        const rec = new Ctor() as {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          start: () => void;
          onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: (ev: { error: string }) => void;
        };
        rec.lang = 'en-US';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.onresult = (ev) => {
          const text = ev.results[0]?.[0]?.transcript || '';
          resolve({ ok: true, output: text ? `Heard: "${text}"` : 'Speech recognized (empty).' });
        };
        rec.onerror = (ev) => resolve({ ok: false, output: `Speech error: ${ev.error}` });
        rec.start();
      });
    }
    case 'text_to_speech': {
      if (!('speechSynthesis' in window)) return { ok: false, output: 'SpeechSynthesis unavailable.' };
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance('IRNIX ONEKEY voice subsystem online.');
      window.speechSynthesis.speak(utter);
      return { ok: true, output: 'Playing voice confirmation via SpeechSynthesis.' };
    }
    case 'media_controls': {
      if (!('mediaSession' in navigator)) return { ok: false, output: 'MediaSession API unsupported.' };
      navigator.mediaSession.metadata = new MediaMetadata({
        title: 'IRNIX ONEKEY Active Session',
        artist: 'IRNIX SHUT',
        album: 'ONEKEY Command',
        artwork: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
      });
      return { ok: true, output: 'MediaSession metadata registered for lock-screen controls.' };
    }
    case 'contacts': {
      const nav = navigator as unknown as { contacts?: { select: (props: string[], opts: { multiple: boolean }) => Promise<Array<{ name?: string[] }>> } };
      if (!nav.contacts?.select) return { ok: false, output: 'Contact Picker API requires Android Chrome over HTTPS.' };
      const picked = await nav.contacts.select(['name', 'tel'], { multiple: false });
      return { ok: true, output: picked.length ? `Selected contact: ${picked[0].name?.[0] || 'Contact'}` : 'No contact selected.' };
    }
    case 'calendar': {
      const start = new Date(Date.now() + 3600_000).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
      const end = new Date(Date.now() + 5400_000).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
      const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//IRNIX SHUT//ONEKEY//EN',
        'BEGIN:VEVENT',
        `UID:irnix-${Date.now()}@irnix-shut`,
        `DTSTAMP:${start}`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        'SUMMARY:IRNIX ONEKEY Device Check',
        'DESCRIPTION:Scheduled via IRNIX SHUT ONEKEY Web App',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'irnix-onekey-event.ics';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return { ok: true, output: 'Exported irnix-onekey-event.ics calendar invite.' };
    }
    case 'links_intents': {
      const target = (options?.linkTarget || 'https://irnix-shut.onrender.com').trim();
      if (!/^(https:\/\/|mailto:|tel:|intent:\/\/)/i.test(target)) {
        return { ok: false, output: 'Only https://, mailto:, tel:, or intent:// links are permitted.' };
      }
      return { ok: true, output: `Validated safe target: ${target}` };
    }
    default:
      return { ok: false, output: 'Capability not recognized.' };
  }
}
