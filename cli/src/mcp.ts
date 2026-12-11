import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { getCliConfig, getIrnixHomeDir, getSavedSession } from './auth.js';
import { inspectBinaryFile } from './peAnalyzer.js';

export interface CliMcpServer {
  name: string;
  transport: 'stdio' | 'http' | 'sse';
  target: string;
  args: string[];
  trusted: boolean;
}

function getMcpFile(): string {
  return path.join(getIrnixHomeDir(), 'mcp.json');
}

export function listMcpServers(): CliMcpServer[] {
  const file = getMcpFile();
  if (!fs.existsSync(file)) return [];
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as CliMcpServer[];
  } catch {
    return [];
  }
}

export function saveMcpServers(servers: CliMcpServer[]): void {
  fs.writeFileSync(getMcpFile(), JSON.stringify(servers, null, 2), { mode: 0o600 });
}

export async function probeHttpMcpServer(urlString: string): Promise<{ ok: boolean; tools: string[]; message: string }> {
  const parsed = new URL(urlString);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('MCP URL must use http or https.');
  }
  const resp = await fetch(parsed.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(7000),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'irnix-cli', version: '1.0.0' } },
    }),
  });
  if (!resp.ok) {
    return { ok: false, tools: [], message: `HTTP ${resp.status}` };
  }
  const listResp = await fetch(parsed.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(7000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  });
  if (!listResp.ok) {
    return { ok: true, tools: [], message: 'Initialized (tools/list returned non-OK).' };
  }
  const data = (await listResp.json()) as { result?: { tools?: Array<{ name: string }> } };
  const tools = (data.result?.tools || []).map((t) => t.name);
  return { ok: true, tools, message: `Connected (${tools.length} tool(s)).` };
}

/**
 * Starts a genuine MCP stdio JSON-RPC 2.0 server (`irnix mcp serve --transport stdio`)
 * compatible with Claude Desktop & external MCP clients.
 */
export function runMcpStdioServer(): void {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });

  const writeResponse = (id: unknown, result: unknown) => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
  };

  const writeError = (id: unknown, code: number, message: string) => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
  };

  rl.on('line', (line) => {
    if (!line.trim()) return;
    let req: { id?: unknown; method?: string; params?: Record<string, unknown> };
    try {
      req = JSON.parse(line);
    } catch {
      return;
    }

    const id = req.id ?? null;
    switch (req.method) {
      case 'initialize':
        writeResponse(id, {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'irnix-shut-mcp', version: '1.0.0' },
        });
        break;
      case 'notifications/initialized':
        break;
      case 'tools/list':
        writeResponse(id, {
          tools: [
            {
              name: 'irnix_status',
              description: 'Get current IRNIX SHUT CLI config and active session metadata.',
              inputSchema: { type: 'object', properties: {} },
            },
            {
              name: 'irnix_inspect_binary',
              description: 'Perform read-only PE32/PE32+ static header and SHA-256 inspection on an authorized binary.',
              inputSchema: {
                type: 'object',
                properties: { path: { type: 'string', description: 'Local binary file path' } },
                required: ['path'],
              },
            },
          ],
        });
        break;
      case 'tools/call': {
        const name = String(req.params?.name || '');
        const args = (req.params?.arguments || {}) as Record<string, unknown>;
        if (name === 'irnix_status') {
          const cfg = getCliConfig();
          const sess = getSavedSession();
          writeResponse(id, {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    version: '1.0.0',
                    email: sess?.email || null,
                    model: cfg.model,
                    thinkingLevel: cfg.thinkingLevel,
                    cwd: process.cwd(),
                  },
                  null,
                  2
                ),
              },
            ],
          });
        } else if (name === 'irnix_inspect_binary') {
          try {
            const report = inspectBinaryFile(String(args.path || ''));
            writeResponse(id, {
              content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
            });
          } catch (err) {
            writeError(id, -32602, err instanceof Error ? err.message : 'Binary inspection failed.');
          }
        } else {
          writeError(id, -32601, `Unknown tool: ${name}`);
        }
        break;
      }
      default:
        writeError(id, -32601, `Method not found: ${req.method}`);
    }
  });
}
