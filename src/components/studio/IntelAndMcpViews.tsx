import React, { useEffect, useState } from 'react';
import {
  CloudSun,
  Copy,
  FileSearch,
  Globe,
  Image as ImageIcon,
  Plug,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { McpServerConfig, WeatherReport } from '../../core/types';
import { MarkdownRenderer } from '../MarkdownRenderer';

export const LiveIntelMediaView: React.FC = () => {
  const [city, setCity] = useState('Tokyo');
  const [weather, setWeather] = useState<WeatherReport | null>(null);
  const [weatherErr, setWeatherErr] = useState('');
  const [weatherLoading, setWeatherLoading] = useState(false);

  const [researchQuery, setResearchQuery] = useState('');
  const [researchResult, setResearchResult] = useState<{
    answer: string;
    sources: Array<{ title: string; url: string }>;
    fetchedAt: string;
  } | null>(null);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchErr, setResearchErr] = useState('');

  const [mediaMode, setMediaMode] = useState<'vision' | 'ocr' | 'audio' | 'document'>('vision');
  const [mediaPrompt, setMediaPrompt] = useState('Extract key information and explain what you observe.');
  const [mediaFile, setMediaFile] = useState<{
    name: string;
    mimeType: string;
    dataBase64?: string;
    textContent?: string;
  } | null>(null);
  const [mediaOutput, setMediaOutput] = useState('');
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaErr, setMediaErr] = useState('');

  const fetchWeather = async (targetCity: string) => {
    setWeatherLoading(true);
    setWeatherErr('');
    try {
      const resp = await fetch(`/api/intel/weather?city=${encodeURIComponent(targetCity)}`);
      const data = (await resp.json()) as { report?: WeatherReport; error?: string };
      if (!resp.ok || !data.report) throw new Error(data.error || 'Weather lookup failed.');
      setWeather(data.report);
    } catch (err) {
      setWeatherErr(err instanceof Error ? err.message : 'Weather unavailable.');
    } finally {
      setWeatherLoading(false);
    }
  };

  useEffect(() => {
    fetchWeather('Tokyo');
  }, []);

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchQuery.trim()) return;
    setResearchLoading(true);
    setResearchErr('');
    try {
      const resp = await fetch('/api/intel/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: researchQuery.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Research request failed.');
      setResearchResult(data);
    } catch (err) {
      setResearchErr(err instanceof Error ? err.message : 'Research unavailable.');
    } finally {
      setResearchLoading(false);
    }
  };

  const handleMediaPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith('text/') || /\.(txt|md|log|csv|json)$/i.test(file.name)) {
      const textContent = await file.text();
      setMediaFile({ name: file.name, mimeType: file.type || 'text/plain', textContent });
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        setMediaFile({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataBase64: res.split(',')[1] || '',
        });
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const handleAnalyzeMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaFile) {
      setMediaErr('Upload an image, PDF, audio file, or document first.');
      return;
    }
    setMediaErr('');
    setMediaLoading(true);
    try {
      const resp = await fetch('/api/intel/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: mediaMode,
          mimeType: mediaFile.mimeType,
          dataBase64: mediaFile.dataBase64,
          textContent: mediaFile.textContent,
          prompt: mediaPrompt,
        }),
      });
      const data = (await resp.json()) as { analysis?: string; modelUsed?: string; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Media analysis failed.');
      setMediaOutput(data.analysis || '');
    } catch (err) {
      setMediaErr(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setMediaLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          Live Weather, Internet Search &amp; Media Studio
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Real-time Open-Meteo weather telemetry, Search-grounded briefings with source citations, and multimodal OCR / Vision / Audio inspection.
        </p>
      </div>

      {/* Live Weather Panel */}
      <div className="rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-500/15 pb-4">
          <div className="flex items-center gap-2.5">
            <CloudSun className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
                IRNIX Live Weather
              </h2>
              <p className="text-xs text-zinc-500">Direct Open-Meteo live telemetry with real observation timestamps</p>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchWeather(city);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              aria-label="Weather city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City name..."
              className="rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-1.5 text-xs dark:bg-[#060908]"
            />
            <button
              type="submit"
              disabled={weatherLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${weatherLoading ? 'animate-spin' : ''}`} />
              <span>Fetch Live</span>
            </button>
          </form>
        </div>

        {weatherErr && <p className="mt-3 text-xs text-red-400">{weatherErr}</p>}

        {weather && (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-[11px] text-zinc-500">Location</div>
                <div className="mt-1 font-display text-sm font-semibold text-white">
                  {weather.location}{weather.country ? `, ${weather.country}` : ''}
                </div>
                <div className="mt-0.5 text-[11px] text-emerald-400">{weather.condition}</div>
              </div>
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-[11px] text-zinc-500">Temperature</div>
                <div className="mt-1 font-mono text-2xl font-bold text-white">{weather.temperatureC}°C</div>
                <div className="text-[11px] text-zinc-400">Feels like {weather.feelsLikeC}°C</div>
              </div>
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-[11px] text-zinc-500">Humidity</div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-400">{weather.humidity}%</div>
              </div>
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-[11px] text-zinc-500">Wind Speed</div>
                <div className="mt-1 font-mono text-xl font-bold text-white">{weather.windKmh} km/h</div>
              </div>
              <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-3">
                <div className="text-[11px] text-zinc-500">Rain Chance</div>
                <div className="mt-1 font-mono text-xl font-bold text-white">{weather.precipitationProb}%</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {weather.dailyForecast.map((d) => (
                <div key={d.date} className="rounded-lg border border-emerald-500/10 bg-[#060908] p-3 text-xs">
                  <div className="font-mono text-emerald-400">{d.date}</div>
                  <div className="mt-1 text-white">{d.condition}</div>
                  <div className="mt-1 font-mono text-zinc-400">
                    {d.tempMinC}°C / {d.tempMaxC}°C · {d.precipProbMax}% rain
                  </div>
                </div>
              ))}
            </div>

            <div className="text-[11px] text-zinc-500">
              Source: {weather.source} · Last updated: {new Date(weather.lastUpdated).toLocaleString()}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Live Internet Grounded Research */}
        <div className="space-y-4 rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]">
          <div className="flex items-center gap-2.5">
            <Globe className="h-5 w-5 text-emerald-400" />
            <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
              IRNIX Search (Grounded Internet Intel)
            </h2>
          </div>
          <form onSubmit={handleResearch} className="flex gap-2">
            <input
              type="text"
              value={researchQuery}
              onChange={(e) => setResearchQuery(e.target.value)}
              placeholder="Ask for latest tech, releases, documentation, or news..."
              className="flex-1 rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
            />
            <button
              type="submit"
              disabled={researchLoading}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              {researchLoading ? 'Searching...' : 'Search'}
            </button>
          </form>
          {researchErr && <p className="text-xs text-red-400">{researchErr}</p>}
          {researchResult && (
            <div className="space-y-3 rounded-lg border border-emerald-500/15 bg-[#060908] p-4">
              <MarkdownRenderer content={researchResult.answer} />
              {researchResult.sources.length > 0 && (
                <div className="border-t border-emerald-500/15 pt-2 text-xs">
                  <div className="mb-1 font-semibold text-emerald-400">Sources</div>
                  <div className="flex flex-wrap gap-3">
                    {researchResult.sources.map((s) => (
                      <a
                        key={s.url}
                        href={s.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="underline decoration-emerald-500/40 text-zinc-300 hover:text-emerald-300"
                      >
                        {s.title}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Media / Vision / OCR Studio */}
        <form
          onSubmit={handleAnalyzeMedia}
          className="space-y-4 rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <ImageIcon className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-white">
                IRNIX Media &amp; Vision Studio
              </h2>
            </div>
            <select
              aria-label="Media analysis mode"
              value={mediaMode}
              onChange={(e) => setMediaMode(e.target.value as typeof mediaMode)}
              className="rounded border border-emerald-500/20 bg-zinc-50 px-2.5 py-1 text-xs dark:bg-[#060908]"
            >
              <option value="vision">Vision Inspection</option>
              <option value="ocr">Screen / Document OCR</option>
              <option value="audio">Audio Transcription</option>
              <option value="document">Document Q&amp;A</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="cursor-pointer inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-[#060908] px-3.5 py-2 text-xs font-medium text-emerald-300 hover:border-emerald-400">
              <FileSearch className="h-4 w-4" />
              <span>{mediaFile ? mediaFile.name : 'Choose Image, Audio, PDF, or Log'}</span>
              <input
                type="file"
                accept="image/*,audio/*,.pdf,.txt,.md,.log,.json"
                onChange={handleMediaPick}
                className="hidden"
              />
            </label>
          </div>

          <input
            type="text"
            value={mediaPrompt}
            onChange={(e) => setMediaPrompt(e.target.value)}
            placeholder="Instruction for Vision/OCR/Audio analysis..."
            className="w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-sm dark:bg-[#060908]"
          />

          <button
            type="submit"
            disabled={mediaLoading}
            className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            {mediaLoading ? 'Analyzing Media...' : 'Analyze Media'}
          </button>

          {mediaErr && <p className="text-xs text-red-400">{mediaErr}</p>}
          {mediaOutput && (
            <div className="rounded-lg border border-emerald-500/15 bg-[#060908] p-4">
              <MarkdownRenderer content={mediaOutput} />
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

/* ---------------- MCP MANAGER VIEW ---------------- */
export const McpManagerView: React.FC = () => {
  const [servers, setServers] = useState<McpServerConfig[]>([]);
  const [externalConfigs, setExternalConfigs] = useState<{
    claudeDesktopConfig: unknown;
    claudeDesktopPathWindows: string;
    chatgptMcpNotes: string;
  } | null>(null);
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'http' | 'sse'>('stdio');
  const [commandOrUrl, setCommandOrUrl] = useState('');
  const [argsText, setArgsText] = useState('');
  const [error, setError] = useState('');
  const [copiedClaude, setCopiedClaude] = useState(false);

  const loadMcp = async () => {
    const resp = await fetch('/api/mcp/servers');
    if (resp.ok) {
      const data = await resp.json();
      setServers(data.servers || []);
      setExternalConfigs(data.externalConfigs || null);
    }
  };

  useEffect(() => {
    loadMcp();
  }, []);

  const handleAddServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !commandOrUrl.trim()) {
      setError('Server name and command or endpoint URL are required.');
      return;
    }
    setError('');
    const resp = await fetch('/api/mcp/servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name.trim(),
        transport,
        commandOrUrl: commandOrUrl.trim(),
        args: argsText
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean),
        enabled: false,
        trusted: false,
      }),
    });
    if (!resp.ok) {
      const d = await resp.json();
      setError(d.error || 'Failed to add MCP server.');
      return;
    }
    setName('');
    setCommandOrUrl('');
    setArgsText('');
    await loadMcp();
  };

  const handleTrustAndSave = async (srv: McpServerConfig, trusted: boolean) => {
    await fetch('/api/mcp/servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...srv, trusted }),
    });
    await loadMcp();
  };

  const handleTest = async (id: string) => {
    setError('');
    const resp = await fetch(`/api/mcp/servers/${id}/test`, { method: 'POST' });
    const data = await resp.json();
    if (!resp.ok) {
      setError(data.error || 'MCP probe failed.');
    }
    await loadMcp();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          MCP Server Manager &amp; External Client Bridge
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Connect stdio, HTTP, or SSE Model Context Protocol servers, probe discovered tools, and export setup manifests for Claude Desktop and ChatGPT MCP connectors.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      <form
        onSubmit={handleAddServer}
        className="grid grid-cols-1 gap-4 rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e] md:grid-cols-4"
      >
        <div>
          <label htmlFor="mcp-name" className="block text-xs font-medium text-zinc-400">
            Server Name
          </label>
          <input
            id="mcp-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. GitHub Docs MCP"
            className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-xs dark:bg-[#060908]"
          />
        </div>
        <div>
          <label htmlFor="mcp-transport" className="block text-xs font-medium text-zinc-400">
            Transport
          </label>
          <select
            id="mcp-transport"
            value={transport}
            onChange={(e) => setTransport(e.target.value as typeof transport)}
            className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 text-xs dark:bg-[#060908]"
          >
            <option value="stdio">stdio (local process)</option>
            <option value="http">http (JSON-RPC)</option>
            <option value="sse">sse (remote stream)</option>
          </select>
        </div>
        <div>
          <label htmlFor="mcp-cmd" className="block text-xs font-medium text-zinc-400">
            Command or HTTPS URL
          </label>
          <input
            id="mcp-cmd"
            type="text"
            value={commandOrUrl}
            onChange={(e) => setCommandOrUrl(e.target.value)}
            placeholder={transport === 'stdio' ? 'node' : 'https://mcp.example.com/mcp'}
            className="mt-1 w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 font-mono text-xs dark:bg-[#060908]"
          />
        </div>
        <div>
          <label htmlFor="mcp-args" className="block text-xs font-medium text-zinc-400">
            Arguments (space-separated)
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="mcp-args"
              type="text"
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              placeholder="server.js"
              className="w-full rounded-lg border border-emerald-500/20 bg-zinc-50 px-3 py-2 font-mono text-xs dark:bg-[#060908]"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>
      </form>

      <div className="space-y-3">
        {servers.map((srv) => (
          <div
            key={srv.id}
            className="rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Plug className="h-4 w-4 text-emerald-400" />
                <div>
                  <div className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                    {srv.name}
                  </div>
                  <div className="font-mono text-xs text-zinc-400">
                    {srv.transport} · {srv.commandOrUrl} {srv.args.join(' ')}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`font-mono uppercase ${
                    srv.lastStatus === 'connected'
                      ? 'text-emerald-400'
                      : srv.lastStatus === 'error'
                      ? 'text-red-400'
                      : 'text-zinc-500'
                  }`}
                >
                  {srv.lastStatus}
                </span>
                {!srv.trusted ? (
                  <button
                    type="button"
                    onClick={() => handleTrustAndSave(srv, true)}
                    className="rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-300"
                  >
                    Mark Trusted
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleTest(srv.id)}
                    className="rounded bg-emerald-500/15 px-3 py-1 font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    Test Handshake
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Delete MCP server ${srv.name}`}
                  onClick={async () => {
                    await fetch(`/api/mcp/servers/${srv.id}`, { method: 'DELETE' });
                    await loadMcp();
                  }}
                  className="rounded p-1 text-zinc-500 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            {srv.lastMessage && (
              <div className="mt-2 text-xs text-zinc-400">{srv.lastMessage}</div>
            )}
            {srv.tools.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {srv.tools.map((t) => (
                  <div
                    key={t.name}
                    className="rounded border border-emerald-500/15 bg-[#060908] px-2.5 py-1 font-mono text-[11px] text-emerald-300"
                    title={t.description}
                  >
                    {t.name}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {externalConfigs && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>Claude Desktop Config (<code className="font-mono text-emerald-300">claude_desktop_config.json</code>)</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(JSON.stringify(externalConfigs.claudeDesktopConfig, null, 2));
                  setCopiedClaude(true);
                  setTimeout(() => setCopiedClaude(false), 1500);
                }}
                className="inline-flex items-center gap-1 text-xs text-emerald-400"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{copiedClaude ? 'Copied' : 'Copy JSON'}</span>
              </button>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              Windows path: <code className="font-mono text-emerald-300">{externalConfigs.claudeDesktopPathWindows}</code>
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-emerald-500/15 bg-[#060908] p-3 font-mono text-xs text-emerald-200">
              {JSON.stringify(externalConfigs.claudeDesktopConfig, null, 2)}
            </pre>
          </div>

          <div className="rounded-xl border border-emerald-500/20 bg-white p-5 dark:bg-[#0b120e]">
            <h3 className="font-display text-sm font-semibold text-white">
              ChatGPT MCP Connector Notes
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {externalConfigs.chatgptMcpNotes}
            </p>
            <div className="mt-3 rounded-lg border border-emerald-500/15 bg-[#060908] p-3 font-mono text-xs text-zinc-300">
              irnix mcp list<br />
              irnix mcp serve --transport stdio
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
