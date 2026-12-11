import { spawn } from 'node:child_process';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { McpServerConfig, McpToolInfo } from '../core/types.ts';
import * as db from './db.ts';

function isPrivateOrMetadataIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrMetadataIp(lower.slice(7));
  }
  if (net.isIP(lower) === 4) {
    const parts = lower.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIP(lower) === 6) {
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    );
  }
  return true;
}

export function isBlockedPrivateOrMetadataUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'Only http: and https: URLs are permitted for remote MCP servers.';
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      (net.isIP(host) !== 0 && isPrivateOrMetadataIp(host))
    ) {
      return 'Private/loopback/metadata hosts are blocked on the cloud server. Use stdio on your Windows desktop/CLI for localhost MCP servers.';
    }
    return null;
  } catch {
    return 'Invalid MCP endpoint URL.';
  }
}

export async function validateRemoteMcpUrl(rawUrl: string): Promise<string | null> {
  const staticErr = isBlockedPrivateOrMetadataUrl(rawUrl);
  if (staticErr) return staticErr;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (net.isIP(host) === 0) {
      const resolved = await dns.lookup(host, { all: true }).catch(() => []);
      if (resolved.some((r) => isPrivateOrMetadataIp(r.address))) {
        return 'Remote MCP hostname resolved to a blocked private, loopback, or metadata IP.';
      }
    }
    return null;
  } catch {
    return 'Invalid MCP endpoint URL.';
  }
}

function hasUnsafeNodeArgs(bin: string, args: string[]): string | null {
  if (bin === 'node') {
    const forbiddenFlags = new Set(['-e', '--eval', '-p', '--print', '-r', '--require', '--import']);
    for (const arg of args) {
      const flag = arg.split('=')[0].trim();
      if (forbiddenFlags.has(flag)) {
        return `Flag "${flag}" is blocked in server stdio MCP probes for security.`;
      }
    }
  }
  return null;
}

export async function testMcpServerConnection(server: McpServerConfig): Promise<McpServerConfig> {
  if (!server.trusted) {
    throw new Error('Mark this MCP server as Trusted after reviewing its endpoint/command before probing.');
  }

  const now = new Date().toISOString();

  if (server.transport === 'http' || server.transport === 'sse') {
    const ssrfErr = await validateRemoteMcpUrl(server.commandOrUrl);
    if (ssrfErr) {
      return db.saveMcpServer({
        ...server,
        lastCheckedAt: now,
        lastStatus: 'error',
        lastMessage: ssrfErr,
      });
    }

    try {
      const initPayload = {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'irnix-shut-ai', version: '2.0.0' },
        },
      };
      const resp = await fetch(server.commandOrUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify(initPayload),
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
      });

      if (!resp.ok) {
        return db.saveMcpServer({
          ...server,
          lastCheckedAt: now,
          lastStatus: 'error',
          lastMessage: `MCP endpoint returned HTTP ${resp.status}.`,
        });
      }

      let discoveredTools: McpToolInfo[] = server.tools;
      try {
        const toolsResp = await fetch(server.commandOrUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
        if (toolsResp.ok) {
          const json = (await toolsResp.json()) as {
            result?: { tools?: Array<{ name: string; description?: string }> };
          };
          if (Array.isArray(json.result?.tools)) {
            discoveredTools = json.result.tools.map((t) => ({
              name: t.name,
              description: t.description || 'MCP tool',
            }));
          }
        }
      } catch {
        // Keep existing or empty tool list
      }

      return db.saveMcpServer({
        ...server,
        tools: discoveredTools,
        enabled: true,
        lastCheckedAt: now,
        lastStatus: 'connected',
        lastMessage: `MCP handshake succeeded (${discoveredTools.length} tool(s)).`,
      });
    } catch (err) {
      return db.saveMcpServer({
        ...server,
        lastCheckedAt: now,
        lastStatus: 'error',
        lastMessage: err instanceof Error ? err.message : 'MCP connection timed out.',
      });
    }
  }

  // Stdio transport (only allowlisted safe binaries `node` or `npx`)
  const bin = server.commandOrUrl.trim();
  if (bin !== 'node' && bin !== 'npx') {
    return db.saveMcpServer({
      ...server,
      lastCheckedAt: now,
      lastStatus: 'error',
      lastMessage: 'Server stdio probe restricts commands to node or npx. Run native tools via Windows CLI.',
    });
  }
  const argErr = hasUnsafeNodeArgs(bin, server.args);
  if (argErr) {
    return db.saveMcpServer({
      ...server,
      lastCheckedAt: now,
      lastStatus: 'error',
      lastMessage: argErr,
    });
  }

  const probeResult = await new Promise<{ ok: boolean; tools: McpToolInfo[]; message: string }>((resolve) => {
    const child = spawn(bin, server.args, { shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const MAX_STREAM_BYTES = 256 * 1024;

    const cleanupAndResolve = (result: { ok: boolean; tools: McpToolInfo[]; message: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!child.killed) {
        child.kill('SIGTERM');
        const forceKill = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // already exited
          }
        }, 400);
        forceKill.unref();
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      cleanupAndResolve({
        ok: false,
        tools: server.tools,
        message: stderr.trim() || 'Stdio MCP server timed out without initialize response.',
      });
    }, 4500);

    child.stdout.on('data', (chunk) => {
      if (stdout.length < MAX_STREAM_BYTES) {
        stdout += chunk.toString();
      }
      const lines = stdout.split('\n');
      for (const line of lines) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const msg = JSON.parse(line) as {
            id?: number;
            result?: { tools?: Array<{ name: string; description?: string }>; serverInfo?: { name?: string } };
          };
          if (msg.id === 1 && msg.result) {
            child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
          } else if (msg.id === 2 && msg.result) {
            const tools = (msg.result.tools || []).map((t) => ({
              name: t.name,
              description: t.description || 'MCP stdio tool',
            }));
            cleanupAndResolve({ ok: true, tools, message: `Stdio MCP active (${tools.length} tool(s)).` });
          }
        } catch {
          // Wait for complete JSON line
        }
      }
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < MAX_STREAM_BYTES) {
        stderr += d.toString();
      }
    });
    child.on('error', (err) => {
      cleanupAndResolve({ ok: false, tools: server.tools, message: err.message });
    });
    child.on('close', (code) => {
      cleanupAndResolve({
        ok: false,
        tools: server.tools,
        message: stderr.trim() || `Stdio MCP process exited early (code ${code ?? 'unknown'}).`,
      });
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'irnix-shut', version: '2.0.0' } },
      }) + '\n'
    );
  });

  return db.saveMcpServer({
    ...server,
    tools: probeResult.tools,
    enabled: probeResult.ok,
    lastCheckedAt: now,
    lastStatus: probeResult.ok ? 'connected' : 'error',
    lastMessage: probeResult.message,
  });
}

export function getExternalMcpClientConfigs() {
  return {
    claudeDesktopConfig: {
      mcpServers: {
        'irnix-shut-mcp': {
          command: 'irnix',
          args: ['mcp', 'serve'],
          env: {
            IRNIX_MCP_TRANSPORT: 'stdio',
          },
        },
      },
    },
    claudeDesktopPathWindows: '%APPDATA%\\Claude\\claude_desktop_config.json',
    chatgptMcpNotes:
      'ChatGPT Desktop / Connectors support remote HTTPS MCP servers (requires an HTTPS tunnel or hosted MCP endpoint with OAuth/bearer auth). IRNIX SHUT exports ready-to-use JSON manifests and runs a local stdio/HTTP MCP server via `irnix mcp serve`.',
  };
}
