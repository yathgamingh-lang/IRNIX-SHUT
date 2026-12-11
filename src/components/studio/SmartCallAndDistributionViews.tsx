import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  PhoneOff,
  PhoneOutgoing,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  CallAutomationEvent,
  CallAutomationRule,
  ConnectorDevice,
  DistributionConfig,
} from '../../core/types';
import { DEFAULT_DISTRIBUTION_CONFIG } from '../../core/defaultSettings';

/* ============================================================================
 * SMART CALL CONTROL VIEW (Android CallScreeningService / ROLE_CALL_SCREENING)
 * ========================================================================== */

interface SmartCallControlViewProps {
  firebaseUser: { uid: string; email: string | null } | null;
  getFirebaseIdToken: () => Promise<string | null>;
}

export const SmartCallControlView: React.FC<SmartCallControlViewProps> = ({
  firebaseUser,
  getFirebaseIdToken,
}) => {
  const [devices, setDevices] = useState<ConnectorDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [rules, setRules] = useState<CallAutomationRule[]>([]);
  const [events, setEvents] = useState<CallAutomationEvent[]>([]);
  const [activeListTab, setActiveListTab] = useState<'blocked' | 'trusted' | 'history'>('blocked');

  // Natural language builder + manual builder
  const [nlPrompt, setNlPrompt] = useState('');
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    phoneNumber: string;
    label: string;
    action: CallAutomationRule['action'];
  } | null>(null);

  const [phoneInput, setPhoneInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [actionInput, setActionInput] = useState<CallAutomationRule['action']>('reject');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ownerUid = firebaseUser?.uid || 'local-studio-owner';

  const authHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      'x-irnix-studio-uid': ownerUid,
      ...(firebaseUser?.email ? { 'x-irnix-studio-email': firebaseUser.email } : {}),
    };
    const tok = await getFirebaseIdToken();
    if (tok) headers.Authorization = `Bearer ${tok}`;
    return headers;
  }, [firebaseUser?.email, getFirebaseIdToken, ownerUid]);

  const refreshAll = useCallback(async () => {
    const headers = await authHeaders();
    const [devResp, ruleResp] = await Promise.all([
      fetch('/api/connector/devices/paired', { headers }),
      fetch('/api/connector/call-rules', { headers }),
    ]);
    if (devResp.ok) {
      const devData = (await devResp.json()) as { devices?: ConnectorDevice[] };
      const androids = (devData.devices || []).filter((d) => d.platform === 'android');
      setDevices(androids);
      const targetId = selectedDeviceId || androids[0]?.deviceId || '';
      if (!selectedDeviceId && targetId) setSelectedDeviceId(targetId);
      if (targetId) {
        const evtResp = await fetch(
          `/api/connector/call-events?deviceId=${encodeURIComponent(targetId)}`,
          { headers }
        );
        if (evtResp.ok) {
          const evtData = (await evtResp.json()) as { events?: CallAutomationEvent[] };
          setEvents(evtData.events || []);
        }
      }
    }
    if (ruleResp.ok) {
      const rData = (await ruleResp.json()) as { rules?: CallAutomationRule[] };
      setRules(rData.rules || []);
    }
  }, [authHeaders, selectedDeviceId]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const parseNlRule = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const match = nlPrompt.match(/([+\d][\d\s().-]{5,20}\d)/);
    if (!match) {
      setNotice({
        kind: 'error',
        text: 'Could not detect a phone number (e.g. "If +1 555 0199 calls me, automatically reject the call").',
      });
      return;
    }
    const cleanPhone = (match[1].startsWith('+') ? '+' : '') + match[1].replace(/\D/g, '');
    const lower = nlPrompt.toLowerCase();
    const action: CallAutomationRule['action'] = /\ballow|trust|accept\b/.test(lower)
      ? 'allow'
      : /\bscreen|silence\b/.test(lower)
        ? 'screen'
        : 'reject';
    setPendingConfirmation({
      phoneNumber: cleanPhone,
      label: action === 'allow' ? 'Trusted Number' : 'Auto-Blocked Caller',
      action,
    });
  };

  const confirmAndSaveRule = async (payload: {
    phoneNumber: string;
    label: string;
    action: CallAutomationRule['action'];
  }) => {
    const targetDevice = selectedDeviceId || devices[0]?.deviceId;
    if (!targetDevice) {
      setNotice({
        kind: 'error',
        text: 'Pair an Android RIVALRI phone in Device Connector before assigning call screening rules.',
      });
      return;
    }
    const headers = await authHeaders();
    const resp = await fetch('/api/connector/call-rules', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: targetDevice,
        phoneNumber: payload.phoneNumber,
        label: payload.label,
        action: payload.action,
        enabled: true,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as { error?: string; synced?: boolean };
    if (!resp.ok) {
      setNotice({ kind: 'error', text: data.error || 'Failed to save rule.' });
      return;
    }
    setPendingConfirmation(null);
    setNlPrompt('');
    setPhoneInput('');
    setLabelInput('');
    setNotice({
      kind: 'success',
      text: `Rule saved for ${payload.phoneNumber}${data.synced ? ' and synced live to IRNIX RIVALRI.' : ' (will sync on next phone connection).'}`,
    });
    await refreshAll();
  };

  const handleToggleRule = async (rule: CallAutomationRule) => {
    const headers = await authHeaders();
    await fetch(`/api/connector/call-rules/${encodeURIComponent(rule.id)}`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !rule.enabled }),
    });
    await refreshAll();
  };

  const handleDeleteRule = async (ruleId: string) => {
    const headers = await authHeaders();
    await fetch(`/api/connector/call-rules/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
      headers,
    });
    await refreshAll();
  };

  const activePhone = devices.find((d) => d.deviceId === selectedDeviceId) || devices[0] || null;
  const blockedRules = rules.filter((r) => r.action !== 'allow');
  const trustedRules = rules.filter((r) => r.action === 'allow');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <p className="font-mono text-[11px] tracking-[0.16em] text-[#22ff88] uppercase">
            IRNIX RIVALRI · CALLSCREENINGSERVICE AUTOMATION
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">Smart Call Control</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Configure natural-language call rejection or allowlists synced to Android&apos;s official CallScreeningService API (Android 10+ / Q+).
          </p>
        </div>

        <button
          type="button"
          onClick={refreshAll}
          className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0b0e12] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-[#22ff88]/40"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Sync Status</span>
        </button>
      </div>

      {/* Android Role & OEM Transparency Notice */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="irnix-surface rounded-xl p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">Android Call Screening Role Status</span>
            {activePhone ? (
              <span
                className={`inline-flex items-center gap-1 font-mono font-semibold ${
                  activePhone.permissions.callScreeningRole ? 'text-[#22ff88]' : 'text-rose-400'
                }`}
              >
                {activePhone.permissions.callScreeningRole ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" /> ROLE GRANTED
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-3.5 w-3.5" /> ROLE NOT GRANTED
                  </>
                )}
              </span>
            ) : (
              <span className="font-mono text-zinc-500">NO PHONE PAIRED</span>
            )}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            IRNIX RIVALRI uses <code className="font-mono text-zinc-200">RoleManager.ROLE_CALL_SCREENING</code> on Android 10+ (API 29+). Call rejection happens locally on the phone with zero unauthorized call-log uploads.
          </p>
        </div>

        <div className="rounded-xl border border-amber-500/25 bg-[#0b0e12] p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
            <AlertTriangle className="h-4 w-4" />
            <span>OS &amp; OEM Limitations Note</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            Requires Android 10+. Some OEM skins (MIUI, ColorOS, OneUI) may pause background CallScreening unless IRNIX RIVALRI is excluded from battery optimization. Android 9 and earlier do not support standard <code className="font-mono">CallScreeningService</code> rejection.
          </p>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            notice.kind === 'success'
              ? 'border-[#22ff88]/35 bg-[#22ff88]/10 text-[#22ff88]'
              : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Natural Language Rule Parser + Confirmation Step */}
      <div className="irnix-surface rounded-xl p-5">
        <h2 className="font-display text-base font-semibold text-white">
          Natural-Language Rule Builder
        </h2>
        <form onSubmit={parseNlRule} className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            aria-label="Natural language call rule"
            value={nlPrompt}
            onChange={(e) => setNlPrompt(e.target.value)}
            placeholder='e.g. "If +1 555 0199 calls me, automatically reject the call"'
            className="min-w-[260px] flex-1 rounded-lg border border-white/15 bg-[#050607] px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#22ff88] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#22ff88] px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-[#4ade80]"
          >
            Extract &amp; Review Rule
          </button>
        </form>

        {pendingConfirmation && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#22ff88]/35 bg-[#050607] p-4 text-xs">
            <div>
              <div className="font-semibold text-white">Confirm Call Automation Rule</div>
              <div className="mt-1 text-zinc-300">
                Action:{' '}
                <span className="font-mono uppercase text-rose-400">
                  {pendingConfirmation.action}
                </span>{' '}
                calls from <span className="font-mono text-[#22ff88]">{pendingConfirmation.phoneNumber}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => confirmAndSaveRule(pendingConfirmation)}
                className="rounded-lg bg-[#22ff88] px-3.5 py-1.5 font-bold text-zinc-950 hover:bg-[#4ade80]"
              >
                Confirm &amp; Sync to Phone
              </button>
              <button
                type="button"
                onClick={() => setPendingConfirmation(null)}
                className="rounded-lg border border-white/15 px-3 py-1.5 text-zinc-300 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Direct Number Entry */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/10 pt-4 sm:grid-cols-4">
          <input
            type="text"
            aria-label="Phone number"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="Phone (e.g. +15550199)"
            className="rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white"
          />
          <input
            type="text"
            aria-label="Rule label"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder="Label (e.g. Spam Desk)"
            className="rounded-lg border border-white/15 bg-[#050607] px-3 py-2 text-xs text-white"
          />
          <select
            aria-label="Call rule action"
            value={actionInput}
            onChange={(e) => setActionInput(e.target.value as CallAutomationRule['action'])}
            className="rounded-lg border border-white/15 bg-[#050607] px-3 py-2 text-xs text-white"
          >
            <option value="reject">Auto-Reject Call</option>
            <option value="screen">Screen / Silence</option>
            <option value="allow">Trusted Allowlist</option>
          </select>
          <button
            type="button"
            onClick={() =>
              confirmAndSaveRule({
                phoneNumber: phoneInput,
                label: labelInput || 'Manual Rule',
                action: actionInput,
              })
            }
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#22ff88]/35 bg-[#22ff88]/10 px-3 py-2 text-xs font-semibold text-[#22ff88] hover:bg-[#22ff88]/20"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Rule</span>
          </button>
        </div>
      </div>

      {/* Lists & History */}
      <div className="irnix-surface overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3">
          {(
            [
              { id: 'blocked', label: `Blocked / Screened (${blockedRules.length})`, icon: PhoneOff },
              { id: 'trusted', label: `Trusted Contacts (${trustedRules.length})`, icon: PhoneOutgoing },
              { id: 'history', label: `Automation History (${events.length})`, icon: ShieldCheck },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveListTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeListTab === t.id
                    ? 'bg-[#22ff88] text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {activeListTab !== 'history' ? (
          <div className="divide-y divide-white/10">
            {(activeListTab === 'blocked' ? blockedRules : trustedRules).length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                No rules in this category yet.
              </div>
            ) : (
              (activeListTab === 'blocked' ? blockedRules : trustedRules).map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs">
                  <div>
                    <div className="font-mono text-sm font-semibold text-white">{r.phoneNumber}</div>
                    <div className="text-zinc-400">
                      {r.label} · Action:{' '}
                      <span className={r.action === 'allow' ? 'text-[#22ff88]' : 'text-rose-400'}>
                        {r.action.toUpperCase()}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleRule(r)}
                      className={`rounded border px-2.5 py-1 font-mono text-[11px] ${
                        r.enabled
                          ? 'border-[#22ff88]/35 bg-[#22ff88]/10 text-[#22ff88]'
                          : 'border-white/15 text-zinc-500'
                      }`}
                    >
                      {r.enabled ? 'ENABLED' : 'PAUSED'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete rule for ${r.phoneNumber}`}
                      onClick={() => handleDeleteRule(r.id)}
                      className="rounded p-1.5 text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {events.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                No call screening events logged yet.
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-white">{ev.callerNumber}</span>
                    <span className="ml-2 text-zinc-400">— {ev.detail}</span>
                  </div>
                  <span
                    className={`font-mono text-[11px] uppercase ${
                      ev.outcome === 'rejected'
                        ? 'text-rose-400'
                        : ev.outcome === 'allowed'
                          ? 'text-[#22ff88]'
                          : 'text-amber-300'
                    }`}
                  >
                    {ev.outcome} · {new Date(ev.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * ADMIN DISTRIBUTION SETTINGS (CAPITAL EXE + RIVALRI APK)
 * ========================================================================== */

interface DistributionSettingsViewProps {
  getFirebaseIdToken: () => Promise<string | null>;
}

export const DistributionSettingsView: React.FC<DistributionSettingsViewProps> = ({
  getFirebaseIdToken,
}) => {
  const [cfg, setCfg] = useState<DistributionConfig>(DEFAULT_DISTRIBUTION_CONFIG);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch('/api/distribution/config')
      .then((r) => r.json())
      .then((data: { config?: DistributionConfig }) => {
        if (data.config) setCfg(data.config);
      })
      .catch(() => undefined);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const tok = await getFirebaseIdToken();
      if (tok) headers.Authorization = `Bearer ${tok}`;
      const resp = await fetch('/api/distribution/config', {
        method: 'PUT',
        headers,
        body: JSON.stringify(cfg),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: DistributionConfig;
        error?: string;
      };
      if (!resp.ok || !data.config) {
        setStatus({ ok: false, text: data.error || 'Failed to save distribution URLs.' });
        return;
      }
      setCfg(data.config);
      setStatus({ ok: true, text: 'Official installer download settings updated.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-5">
        <p className="font-mono text-[11px] tracking-[0.16em] text-[#22ff88] uppercase">
          ADMIN INSTALLER CONFIGURATION · NO FAKE LINKS
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold text-white">
          APK &amp; EXE Distribution Settings
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Configure verified HTTPS download URLs, versions, sizes, and SHA-256 digests for <strong className="text-white">IRNIX CAPITAL (.exe)</strong> and <strong className="text-white">IRNIX RIVALRI (.apk)</strong>. Blank fields display <code className="font-mono text-amber-300">[ADMIN CONFIGURATION REQUIRED]</code> publicly.
        </p>
      </div>

      {status && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-xs ${
            status.ok
              ? 'border-[#22ff88]/35 bg-[#22ff88]/10 text-[#22ff88]'
              : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
          }`}
        >
          {status.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          <span>{status.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* IRNIX CAPITAL (Windows EXE) */}
        <div className="irnix-surface space-y-4 rounded-xl p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                IRNIX CAPITAL — Windows (.exe)
              </h2>
              <p className="text-xs text-zinc-400">Primary desktop AI assistant installer</p>
            </div>
            <span
              className={`font-mono text-[11px] font-semibold ${
                cfg.capitalExeUrl ? 'text-[#22ff88]' : 'text-amber-300'
              }`}
            >
              {cfg.capitalExeUrl ? 'CONFIGURED' : '[ADMIN CONFIGURATION REQUIRED]'}
            </span>
          </div>

          <div>
            <label htmlFor="dist-cap-url" className="block text-xs font-medium text-zinc-400">
              IRNIX CAPITAL Windows EXE URL (HTTPS)
            </label>
            <input
              id="dist-cap-url"
              type="url"
              value={cfg.capitalExeUrl}
              onChange={(e) => setCfg({ ...cfg, capitalExeUrl: e.target.value })}
              placeholder="https://github.com/OWNER/IRNIX-SHUT/releases/download/.../IRNIX-CAPITAL-Setup-x64.exe"
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="dist-cap-ver" className="block text-xs font-medium text-zinc-400">
                Version
              </label>
              <input
                id="dist-cap-ver"
                type="text"
                value={cfg.capitalVersion}
                onChange={(e) => setCfg({ ...cfg, capitalVersion: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label htmlFor="dist-cap-size" className="block text-xs font-medium text-zinc-400">
                File Size Label
              </label>
              <input
                id="dist-cap-size"
                type="text"
                value={cfg.capitalSizeLabel}
                onChange={(e) => setCfg({ ...cfg, capitalSizeLabel: e.target.value })}
                placeholder="e.g. 92.4 MB"
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="dist-cap-sha" className="block text-xs font-medium text-zinc-400">
              SHA-256 Digest (64 hex chars, optional)
            </label>
            <input
              id="dist-cap-sha"
              type="text"
              value={cfg.capitalSha256}
              onChange={(e) => setCfg({ ...cfg, capitalSha256: e.target.value })}
              placeholder="64-character SHA-256 checksum"
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-600"
            />
          </div>

          <div>
            <label htmlFor="dist-cap-notes" className="block text-xs font-medium text-zinc-400">
              Release Notes
            </label>
            <textarea
              id="dist-cap-notes"
              rows={2}
              value={cfg.capitalReleaseNotes}
              onChange={(e) => setCfg({ ...cfg, capitalReleaseNotes: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] p-3 text-xs text-white"
            />
          </div>
        </div>

        {/* IRNIX RIVALRI (Android APK) */}
        <div className="irnix-surface space-y-4 rounded-xl p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                IRNIX RIVALRI — Android (.apk)
              </h2>
              <p className="text-xs text-zinc-400">Mobile companion &amp; device connector</p>
            </div>
            <span
              className={`font-mono text-[11px] font-semibold ${
                cfg.rivalriApkUrl ? 'text-[#22ff88]' : 'text-amber-300'
              }`}
            >
              {cfg.rivalriApkUrl ? 'CONFIGURED' : '[ADMIN CONFIGURATION REQUIRED]'}
            </span>
          </div>

          <div>
            <label htmlFor="dist-riv-url" className="block text-xs font-medium text-zinc-400">
              IRNIX RIVALRI Android APK URL (HTTPS)
            </label>
            <input
              id="dist-riv-url"
              type="url"
              value={cfg.rivalriApkUrl}
              onChange={(e) => setCfg({ ...cfg, rivalriApkUrl: e.target.value })}
              placeholder="https://github.com/OWNER/IRNIX-SHUT/releases/download/.../IRNIX-RIVALRI-v1.0.0.apk"
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="dist-riv-ver" className="block text-xs font-medium text-zinc-400">
                Version
              </label>
              <input
                id="dist-riv-ver"
                type="text"
                value={cfg.rivalriVersion}
                onChange={(e) => setCfg({ ...cfg, rivalriVersion: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label htmlFor="dist-riv-size" className="block text-xs font-medium text-zinc-400">
                File Size Label
              </label>
              <input
                id="dist-riv-size"
                type="text"
                value={cfg.rivalriSizeLabel}
                onChange={(e) => setCfg({ ...cfg, rivalriSizeLabel: e.target.value })}
                placeholder="e.g. 18.6 MB"
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="dist-riv-sha" className="block text-xs font-medium text-zinc-400">
              SHA-256 Digest (64 hex chars, optional)
            </label>
            <input
              id="dist-riv-sha"
              type="text"
              value={cfg.rivalriSha256}
              onChange={(e) => setCfg({ ...cfg, rivalriSha256: e.target.value })}
              placeholder="64-character SHA-256 checksum"
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-600"
            />
          </div>

          <div>
            <label htmlFor="dist-riv-notes" className="block text-xs font-medium text-zinc-400">
              Release Notes
            </label>
            <textarea
              id="dist-riv-notes"
              rows={2}
              value={cfg.rivalriReleaseNotes}
              onChange={(e) => setCfg({ ...cfg, rivalriReleaseNotes: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#050607] p-3 text-xs text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 lg:col-span-2">
          <div className="text-xs text-zinc-500">
            {cfg.updatedAt
              ? `Last saved ${new Date(cfg.updatedAt).toLocaleString()} by ${cfg.updatedBy || 'admin'}`
              : 'Not customized yet — defaults active.'}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#22ff88] px-5 py-2.5 text-xs font-bold text-zinc-950 hover:bg-[#4ade80] disabled:opacity-60"
          >
            {saving ? <Download className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{saving ? 'Saving Configuration...' : 'Save Distribution URLs'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
