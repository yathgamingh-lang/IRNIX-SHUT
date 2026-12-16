import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import type { Express } from 'express';
import type { PluginItem, PluginLogEntry } from '../core/types.ts';
import * as db from './db.ts';
import { fetchLiveWeather } from './liveIntel.ts';

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !lower ||
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127) return true;
    if (parts[0] === 10) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  if (ipVersion === 6) {
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrLoopbackHost(mapped);
      }
      const hexPair = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
      if (hexPair) {
        const hi = parseInt(hexPair[1], 16);
        const lo = parseInt(hexPair[2], 16);
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrLoopbackHost(ipv4);
      }
      return true;
    }
  }
  return false;
}

export function assertSafePublicHttpsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL syntax.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are permitted for external webhook or plugin connections.');
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error('Blocked unsafe private, loopback, or metadata network host.');
  }
  return parsed;
}

export type HostLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const defaultHostLookup: HostLookupFn = (hostname: string) =>
  dns.lookup(hostname, { all: true, verbatim: true });

export async function assertSafePublicHttpsUrlAsync(
  rawUrl: string,
  lookupFn: HostLookupFn = defaultHostLookup
): Promise<URL> {
  const parsed = assertSafePublicHttpsUrl(rawUrl);
  const cleanHost = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost) === 0) {
    try {
      const records = await lookupFn(cleanHost);
      for (const rec of records) {
        if (isPrivateOrLoopbackHost(rec.address)) {
          throw new Error(`Resolved address "${rec.address}" for "${cleanHost}" targets a blocked private/loopback network.`);
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('blocked private/loopback')) {
        throw err;
      }
      // Allow domain validation even if offline DNS fails during configuration; fetch still enforces runtime
    }
  }
  return parsed;
}

export function assertSafeOllamaUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid Ollama endpoint URL.');
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (parsed.protocol === 'https:') {
    if (!isLoopback && isPrivateOrLoopbackHost(host)) {
      throw new Error('Private network hosts are blocked for Ollama endpoints.');
    }
    return parsed;
  }
  if (parsed.protocol === 'http:' && isLoopback) {
    return parsed;
  }
  throw new Error('Ollama endpoint must use http://127.0.0.1 / localhost or https://.');
}

export async function assertSafeOllamaUrlAsync(
  rawUrl: string,
  lookupFn: HostLookupFn = defaultHostLookup
): Promise<URL> {
  const parsed = assertSafeOllamaUrl(rawUrl);
  const cleanHost = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopback = cleanHost === '127.0.0.1' || cleanHost === 'localhost' || cleanHost === '::1';
  if (!isLoopback && net.isIP(cleanHost) === 0) {
    try {
      const records = await lookupFn(cleanHost);
      for (const rec of records) {
        if (isPrivateOrLoopbackHost(rec.address)) {
          throw new Error(`Resolved address "${rec.address}" for "${cleanHost}" targets a blocked private/loopback network.`);
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('blocked private/loopback')) {
        throw err;
      }
    }
  }
  return parsed;
}

export function filterPlugins(
  plugins: PluginItem[],
  opts: { q?: string; category?: string; platform?: string }
): PluginItem[] {
  const q = (opts.q || '').trim().toLowerCase();
  const category = (opts.category || '').trim().toLowerCase();
  const platform = (opts.platform || '').trim().toLowerCase();
  return plugins.filter((p) => {
    if (category && category !== 'all' && (p.category || 'system').toLowerCase() !== category) {
      return false;
    }
    if (platform && platform !== 'all' && !(p.platforms || []).includes(platform as 'capital' | 'rivalri' | 'terminal')) {
      return false;
    }
    if (q) {
      const hay = `${p.id} ${p.name} ${p.description} ${p.permissions.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function runPluginHealthTest(
  pluginId: string,
  actor = 'studio',
  targetDb: DatabaseSync = db.getDb()
): Promise<{ plugin: PluginItem; log: PluginLogEntry }> {
  const plugin = db.getPluginById(pluginId, targetDb);
  if (!plugin) {
    throw new Error(`Plugin "${pluginId}" not found.`);
  }

  let status: PluginItem['lastStatus'] = 'ok';
  let logStatus: PluginLogEntry['status'] = 'ok';
  let detail = '';

  try {
    switch (plugin.id) {
      case 'plg_win_ctrl': {
        detail = `Host ${os.hostname()} (${os.platform()}/${os.arch()}), ${os.cpus().length} CPU cores. Allowlist bridge ready.`;
        break;
      }
      case 'plg_office': {
        detail = 'Office drafting templates ready for emails, spreadsheets, and executive summaries.';
        break;
      }
      case 'plg_vision': {
        const hasGemini = Boolean(process.env.GEMINI_API_KEY);
        status = hasGemini ? 'ok' : 'auth_required';
        logStatus = hasGemini ? 'ok' : 'blocked';
        detail = hasGemini
          ? 'Gemini multimodal screen/OCR inspection ready.'
          : 'GEMINI_API_KEY not set on server; offline/local text fallback active.';
        break;
      }
      case 'plg_ollama': {
        const endpoint = String(plugin.config?.endpoint || 'http://127.0.0.1:11434');
        const safeUrl = await assertSafeOllamaUrlAsync(endpoint);
        const resp = await fetch(`${safeUrl.toString().replace(/\/+$/, '')}/api/tags`, {
          signal: AbortSignal.timeout(4000),
        });
        if (!resp.ok) {
          throw new Error(`Ollama returned HTTP ${resp.status}`);
        }
        const json = (await resp.json()) as { models?: Array<{ name: string }> };
        detail = `Connected to local Ollama (${json.models?.length || 0} model(s) installed).`;
        break;
      }
      case 'plg_github': {
        const repo = String(plugin.config?.repository || 'yathgamingh-lang/IRNIX-SHUT').trim();
        if (!/^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(repo)) {
          throw new Error('Repository must match owner/repo.');
        }
        const token = db.getDecryptedPluginSecret('plg_github', 'GITHUB_TOKEN', targetDb);
        const headers: Record<string, string> = {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'IRNIX-SHUT-Plugin/2.0',
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        const resp = await fetch(`https://api.github.com/repos/${repo}`, {
          headers,
          signal: AbortSignal.timeout(6000),
        });
        if (!resp.ok) {
          throw new Error(`GitHub API HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as { full_name?: string; default_branch?: string; stargazers_count?: number };
        detail = `Connected to ${data.full_name || repo} (branch: ${data.default_branch || 'main'}, auth: ${token ? 'token' : 'public'}).`;
        break;
      }
      case 'plg_web_search': {
        const city = String(plugin.config?.defaultCity || 'London');
        const weather = await fetchLiveWeather(city);
        detail = `Open-Meteo live check passed for ${weather.location}: ${weather.temperatureC}°C (${weather.condition}).`;
        break;
      }
      case 'plg_mcp_bridge': {
        const count = (targetDb.prepare('SELECT COUNT(*) as c FROM mcp_servers').get() as { c: number }).c;
        detail = `MCP bridge healthy (${count} registered server profile(s)).`;
        break;
      }
      case 'plg_google_workspace': {
        const token = db.getDecryptedPluginSecret('plg_google_workspace', 'GOOGLE_WORKSPACE_TOKEN', targetDb);
        if (!token) {
          status = 'auth_required';
          logStatus = 'blocked';
          detail = 'Google OAuth consent & token required before Drive/Calendar sync can connect.';
        } else {
          status = 'ok';
          detail = 'Encrypted Google Workspace token present and ready for scoped calls.';
        }
        break;
      }
      case 'plg_webhook_relay': {
        const rawWebhook = String(plugin.config?.webhookUrl || '').trim();
        if (!rawWebhook) {
          status = 'auth_required';
          logStatus = 'blocked';
          detail = 'Configure an HTTPS webhookUrl in plugin settings before testing.';
        } else {
          const parsed = await assertSafePublicHttpsUrlAsync(rawWebhook);
          const hasSecret = Boolean(db.getDecryptedPluginSecret('plg_webhook_relay', 'WEBHOOK_SIGNING_SECRET', targetDb));
          detail = `Validated public HTTPS webhook target ${parsed.host} (HMAC signing: ${hasSecret ? 'enabled' : 'unsigned'}).`;
        }
        break;
      }
      case 'plg_rivalri_mobile': {
        const paired = (targetDb
          .prepare("SELECT COUNT(*) as c FROM connector_devices WHERE status = 'paired'")
          .get() as { c: number }).c;
        const total = (targetDb.prepare('SELECT COUNT(*) as c FROM connector_devices').get() as { c: number }).c;
        detail = `RIVALRI fleet healthy (${paired} paired, ${total} registered device(s)).`;
        break;
      }
      default: {
        detail = `Plugin "${plugin.name}" manifest validated.`;
      }
    }
  } catch (err) {
    status = 'error';
    logStatus = 'error';
    detail = err instanceof Error ? err.message : 'Plugin check failed.';
  }

  db.updatePluginCheckResult(plugin.id, status, detail, targetDb);
  const log = db.addPluginLog(
    {
      pluginId: plugin.id,
      action: 'test',
      status: logStatus,
      detail,
      actor,
    },
    targetDb
  );
  const updated = db.getPluginById(plugin.id, targetDb) || plugin;
  return { plugin: updated, log };
}

export async function executePluginAction(
  pluginId: string,
  actionId: string,
  payload: Record<string, unknown> = {},
  opts: { actor?: string; emergencyStop?: boolean } = {},
  targetDb: DatabaseSync = db.getDb()
): Promise<{ ok: boolean; statusCode: number; output: unknown; log: PluginLogEntry }> {
  const actor = opts.actor || 'studio';
  const plugin = db.getPluginById(pluginId, targetDb);
  if (!plugin) {
    throw new Error(`Plugin "${pluginId}" not found.`);
  }
  if (opts.emergencyStop) {
    const log = db.addPluginLog(
      {
        pluginId,
        action: actionId || 'execute',
        status: 'blocked',
        detail: 'Blocked by active Emergency Stop lock.',
        actor,
      },
      targetDb
    );
    return {
      ok: false,
      statusCode: 423,
      output: { error: 'Emergency Stop is active. Disable Emergency Stop before executing plugin actions.' },
      log,
    };
  }
  if (!plugin.installed || !plugin.enabled) {
    const log = db.addPluginLog(
      {
        pluginId,
        action: actionId || 'execute',
        status: 'blocked',
        detail: 'Plugin must be installed and enabled before execution.',
        actor,
      },
      targetDb
    );
    return {
      ok: false,
      statusCode: 409,
      output: { error: `Plugin "${plugin.name}" must be installed and enabled first.` },
      log,
    };
  }

  const resolvedAction = actionId || plugin.actions?.[0]?.id || 'default';
  let output: unknown;

  switch (`${pluginId}:${resolvedAction}`) {
    case 'plg_win_ctrl:telemetry_snapshot': {
      output = {
        hostname: os.hostname(),
        platform: os.platform(),
        arch: os.arch(),
        cpuCores: os.cpus().length,
        totalRamGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
        freeRamGb: Number((os.freemem() / 1024 ** 3).toFixed(2)),
      };
      break;
    }
    case 'plg_office:template_summary': {
      output = { templates: ['Executive Brief', 'Sprint Status Sheet', 'Architecture RFC'], defaultFormat: plugin.config?.defaultFormat || 'markdown' };
      break;
    }
    case 'plg_vision:check_ocr_pipeline': {
      output = { multimodalProvider: process.env.GEMINI_API_KEY ? 'gemini' : 'local_fallback', explicitConsentRequired: true };
      break;
    }
    case 'plg_ollama:list_local_models': {
      const endpoint = String(plugin.config?.endpoint || 'http://127.0.0.1:11434');
      const safeUrl = await assertSafeOllamaUrlAsync(endpoint);
      const resp = await fetch(`${safeUrl.toString().replace(/\/+$/, '')}/api/tags`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) throw new Error(`Ollama returned HTTP ${resp.status}`);
      output = await resp.json();
      break;
    }
    case 'plg_github:inspect_repo': {
      const repo = String(payload.repository || plugin.config?.repository || 'yathgamingh-lang/IRNIX-SHUT').trim();
      if (!/^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(repo)) {
        throw new Error('Repository must match owner/repo.');
      }
      const token = db.getDecryptedPluginSecret('plg_github', 'GITHUB_TOKEN', targetDb);
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'IRNIX-SHUT-Plugin/2.0',
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      const [repoResp, relResp] = await Promise.all([
        fetch(`https://api.github.com/repos/${repo}`, { headers, signal: AbortSignal.timeout(6000) }),
        fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers, signal: AbortSignal.timeout(6000) }),
      ]);
      if (!repoResp.ok) throw new Error(`GitHub repo fetch failed (HTTP ${repoResp.status})`);
      const repoJson = (await repoResp.json()) as Record<string, unknown>;
      const relJson = relResp.ok ? ((await relResp.json()) as Record<string, unknown>) : null;
      output = {
        fullName: repoJson.full_name,
        defaultBranch: repoJson.default_branch,
        stars: repoJson.stargazers_count,
        latestReleaseTag: relJson?.tag_name || null,
      };
      break;
    }
    case 'plg_web_search:fetch_weather': {
      const city = String(payload.city || plugin.config?.defaultCity || 'London');
      output = await fetchLiveWeather(city);
      break;
    }
    case 'plg_mcp_bridge:list_mcp_summary': {
      const rows = targetDb.prepare('SELECT id, name, transport, enabled, trusted, last_status FROM mcp_servers').all();
      output = { servers: rows };
      break;
    }
    case 'plg_google_workspace:verify_oauth_scope': {
      const token = db.getDecryptedPluginSecret('plg_google_workspace', 'GOOGLE_WORKSPACE_TOKEN', targetDb);
      if (!token) {
        const log = db.addPluginLog(
          {
            pluginId,
            action: resolvedAction,
            status: 'blocked',
            detail: 'Google OAuth credential missing.',
            actor,
          },
          targetDb
        );
        return {
          ok: false,
          statusCode: 401,
          output: { error: 'Google OAuth consent token is required to execute Workspace actions.' },
          log,
        };
      }
      output = { authorized: true, scopes: plugin.config?.scopes || ['openid', 'email', 'profile'] };
      break;
    }
    case 'plg_webhook_relay:dispatch_test_event': {
      const targetUrl = String(payload.webhookUrl || plugin.config?.webhookUrl || '').trim();
      if (!targetUrl) {
        throw new Error('Configure webhookUrl before dispatching webhook event.');
      }
      const parsed = await assertSafePublicHttpsUrlAsync(targetUrl);
      const bodyStr = JSON.stringify({
        event: 'irnix.plugin.test',
        pluginId,
        actor,
        timestamp: new Date().toISOString(),
      });
      const secret = db.getDecryptedPluginSecret('plg_webhook_relay', 'WEBHOOK_SIGNING_SECRET', targetDb);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'IRNIX-SHUT-Webhook/2.0',
      };
      if (secret) {
        headers['X-IRNIX-Signature-256'] = crypto.createHmac('sha256', secret).update(bodyStr).digest('hex');
      }
      const resp = await fetch(parsed.toString(), {
        method: 'POST',
        headers,
        body: bodyStr,
        signal: AbortSignal.timeout(6000),
      });
      output = { status: resp.status, ok: resp.ok, host: parsed.host };
      break;
    }
    case 'plg_rivalri_mobile:device_fleet_summary': {
      const devices = targetDb
        .prepare('SELECT device_id, device_name, platform, status, online, last_seen_at FROM connector_devices')
        .all();
      output = { devices };
      break;
    }
    default:
      throw new Error(`Unsupported action "${resolvedAction}" for plugin "${pluginId}".`);
  }

  db.updatePluginCheckResult(pluginId, 'ok', `Executed "${resolvedAction}" successfully.`, targetDb);
  const log = db.addPluginLog(
    {
      pluginId,
      action: resolvedAction,
      status: 'ok',
      detail: `Executed "${resolvedAction}" cleanly.`,
      actor,
    },
    targetDb
  );
  return { ok: true, statusCode: 200, output, log };
}

export function registerPluginRoutes(app: Express): void {
  app.get('/api/plugins', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const platform = typeof req.query.platform === 'string' ? req.query.platform : undefined;
    const plugins = filterPlugins(db.listPlugins(), { q, category, platform });
    res.json({ plugins, logs: db.listPluginLogs(undefined, 40) });
  });

  app.get('/api/plugins/logs', (req, res) => {
    const pluginId = typeof req.query.pluginId === 'string' ? req.query.pluginId : undefined;
    res.json({ logs: db.listPluginLogs(pluginId, 80) });
  });

  app.post('/api/plugins/:id/install', (req, res) => {
    const existing = db.getPluginById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Plugin not found.' });
      return;
    }
    const actor = String((req.body as { actor?: string })?.actor || 'studio');
    const updated = db.updatePluginState(existing.id, true, true);
    db.addPluginLog({
      pluginId: existing.id,
      action: 'install',
      status: 'ok',
      detail: `Installed & enabled ${existing.name} v${existing.version}.`,
      actor,
    });
    res.json({ plugin: updated, plugins: db.listPlugins(), logs: db.listPluginLogs(undefined, 40) });
  });

  app.post('/api/plugins/:id/uninstall', (req, res) => {
    const existing = db.getPluginById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Plugin not found.' });
      return;
    }
    const actor = String((req.body as { actor?: string })?.actor || 'studio');
    const updated = db.updatePluginState(existing.id, false, false);
    db.addPluginLog({
      pluginId: existing.id,
      action: 'uninstall',
      status: 'ok',
      detail: `Uninstalled ${existing.name}.`,
      actor,
    });
    res.json({ plugin: updated, plugins: db.listPlugins(), logs: db.listPluginLogs(undefined, 40) });
  });

  app.post('/api/plugins/:id/update', (req, res) => {
    const existing = db.getPluginById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Plugin not found.' });
      return;
    }
    const actor = String((req.body as { actor?: string })?.actor || 'studio');
    const updated = db.upgradePluginVersion(existing.id);
    db.addPluginLog({
      pluginId: existing.id,
      action: 'update',
      status: 'ok',
      detail: `Updated ${existing.name} to v${updated?.version}.`,
      actor,
    });
    res.json({ plugin: updated, plugins: db.listPlugins(), logs: db.listPluginLogs(undefined, 40) });
  });

  app.patch('/api/plugins/:id', async (req, res) => {
    try {
      const existing = db.getPluginById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Plugin not found.' });
        return;
      }
      const body = (req.body || {}) as {
        installed?: boolean;
        enabled?: boolean;
        config?: Record<string, unknown>;
        actor?: string;
      };

      const nextConfig = body.config && typeof body.config === 'object' ? { ...(existing.config || {}), ...body.config } : existing.config;
      if (existing.id === 'plg_webhook_relay' && nextConfig?.webhookUrl) {
        await assertSafePublicHttpsUrlAsync(String(nextConfig.webhookUrl));
      }
      if (existing.id === 'plg_ollama' && nextConfig?.endpoint) {
        await assertSafeOllamaUrlAsync(String(nextConfig.endpoint));
      }

      const nextInstalled = typeof body.installed === 'boolean' ? body.installed : existing.installed;
      const nextEnabled = typeof body.enabled === 'boolean' ? body.enabled : existing.enabled;
      const updated = db.updatePluginState(existing.id, nextInstalled, nextEnabled, nextConfig);
      db.addPluginLog({
        pluginId: existing.id,
        action: 'configure',
        status: 'ok',
        detail: `Updated state (installed=${nextInstalled}, enabled=${nextEnabled}).`,
        actor: String(body.actor || 'studio'),
      });
      res.json({ plugin: updated, plugins: db.listPlugins(), logs: db.listPluginLogs(undefined, 40) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update plugin.' });
    }
  });

  app.post('/api/plugins/:id/secrets', (req, res) => {
    try {
      const existing = db.getPluginById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Plugin not found.' });
        return;
      }
      const { secretKey, secretValue, actor } = (req.body || {}) as {
        secretKey?: string;
        secretValue?: string;
        actor?: string;
      };
      if (!secretKey || !existing.secretKeys?.includes(secretKey)) {
        res.status(400).json({ error: 'Unsupported secret key for this plugin.' });
        return;
      }
      db.savePluginSecret(existing.id, secretKey, typeof secretValue === 'string' ? secretValue : '');
      db.addPluginLog({
        pluginId: existing.id,
        action: 'secret_update',
        status: 'ok',
        detail: `${secretValue?.trim() ? 'Stored encrypted' : 'Cleared'} secret "${secretKey}".`,
        actor: String(actor || 'studio'),
      });
      res.json({ plugin: db.getPluginById(existing.id), plugins: db.listPlugins(), logs: db.listPluginLogs(undefined, 40) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to store encrypted secret.' });
    }
  });

  app.post('/api/plugins/:id/test', async (req, res) => {
    try {
      const actor = String((req.body as { actor?: string })?.actor || 'studio');
      const result = await runPluginHealthTest(req.params.id, actor);
      res.json({
        plugin: result.plugin,
        log: result.log,
        plugins: db.listPlugins(),
        logs: db.listPluginLogs(undefined, 40),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Plugin test failed.' });
    }
  });

  app.post('/api/plugins/:id/execute', async (req, res) => {
    try {
      const { actionId, payload, actor } = (req.body || {}) as {
        actionId?: string;
        payload?: Record<string, unknown>;
        actor?: string;
      };
      const settings = db.getSettings();
      const result = await executePluginAction(
        req.params.id,
        String(actionId || ''),
        payload || {},
        { actor: String(actor || 'studio'), emergencyStop: settings.emergencyStop }
      );
      if (result.ok) {
        db.addAuditLog({
          action: `plugin_${req.params.id}_${actionId || 'run'}`,
          agentId: 'system',
          risk: 'LOW',
          status: 'allowed',
          detail: result.log.detail,
        });
      }
      res.status(result.statusCode).json({
        ok: result.ok,
        output: result.output,
        log: result.log,
        plugins: db.listPlugins(),
        logs: db.listPluginLogs(undefined, 40),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Plugin execution failed.' });
    }
  });
}
