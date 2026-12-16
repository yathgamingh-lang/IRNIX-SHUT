import React, { useEffect, useState } from 'react';
import {
  CloudSun,
  Copy,
  FileSearch,
  Globe,
  Image as ImageIcon,
  MapPin,
  Plug,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { McpServerConfig, WeatherReport } from '../../core/types';
import { apiFetch } from '../../core/apiClient';
import { MarkdownRenderer } from '../MarkdownRenderer';

export const LiveIntelMediaView: React.FC = () => {
  const [city, setCity] = useState('London');
  const [weather, setWeather] = useState<WeatherReport | null>(null);
  const [weatherErr, setWeatherErr] = useState('');
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [locationMode, setLocationMode] = useState<'gps' | 'city'>('city');
  const [locationNote, setLocationNote] = useState('');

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
      const resp = await apiFetch(`/api/intel/weather?city=${encodeURIComponent(targetCity)}`);
      const data = (await resp.json()) as { report?: WeatherReport; error?: string };
      if (!resp.ok || !data.report) throw new Error(data.error || 'Weather lookup failed.');
      setWeather(data.report);
      setLocationMode('city');
      setLocationNote(`Showing live weather for "${data.report.location}"`);
    } catch (err) {
      setWeatherErr(err instanceof Error ? err.message : 'Weather unavailable.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const detectGpsWeather = (fallbackCity = city) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationNote('Geolocation unavailable in this environment; using city weather fallback.');
      void fetchWeather(fallbackCity || 'London');
      return;
    }

    setWeatherLoading(true);
    setWeatherErr('');
    setLocationNote('Requesting device location permission...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          const resp = await apiFetch(
            `/api/intel/weather?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`
          );
          const data = (await resp.json()) as { report?: WeatherReport; error?: string };
          if (!resp.ok || !data.report) throw new Error(data.error || 'GPS weather lookup failed.');
          setWeather(data.report);
          setCity(data.report.location);
          setLocationMode('gps');
          setLocationNote(`GPS coordinates (${lat.toFixed(2)}, ${lon.toFixed(2)})`);
        } catch (err) {
          setWeatherErr(err instanceof Error ? err.message : 'Unable to fetch GPS weather.');
        } finally {
          setWeatherLoading(false);
        }
      },
      (geoErr) => {
        const reason =
          geoErr.code === geoErr.PERMISSION_DENIED
            ? 'Location permission denied; falling back to city lookup.'
            : geoErr.code === geoErr.TIMEOUT
              ? 'GPS location timed out; falling back to city lookup.'
              : 'Device position unavailable; falling back to city lookup.';
        setLocationNote(reason);
        void fetchWeather(fallbackCity || 'London');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 }
    );
  };

  useEffect(() => {
    detectGpsWeather('London');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchQuery.trim()) return;
    setResearchLoading(true);
    setResearchErr('');
    try {
      const resp = await apiFetch('/api/intel/research', {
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
      <div className="border-b border-[#C6A052]/15 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
          Real-Time Intelligence
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
          Live Weather, Internet Search &amp; Media Studio
        </h1>
        <p className="mt-1 text-sm text-[#A6A39B]">
          Real-time Open-Meteo weather telemetry, Search-grounded briefings with source citations, and multimodal OCR / Vision / Audio inspection.
        </p>
      </div>

      {/* Live Weather Panel */}
      <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C6A052]/15 pb-4">
          <div className="flex items-center gap-2.5">
            <CloudSun className="h-5 w-5 text-[#C6A052]" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">
                IRNIX Live Weather
              </h2>
              <p className="text-xs text-[#A6A39B]">Direct Open-Meteo live telemetry with real observation timestamps</p>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchWeather(city);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              aria-label="Weather city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City name..."
              className="rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-1.5 text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
            />
            <button
              type="button"
              disabled={weatherLoading}
              onClick={() => detectGpsWeather(city)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A052]/35 bg-[#080909] px-3 py-1.5 text-xs font-medium text-[#E4C783] hover:border-[#C6A052] disabled:opacity-50"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Use GPS</span>
            </button>
            <button
              type="submit"
              disabled={weatherLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A052] px-3.5 py-1.5 text-xs font-semibold text-[#080909] hover:bg-[#E4C783] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${weatherLoading ? 'animate-spin' : ''}`} />
              <span>Fetch Live</span>
            </button>
          </form>
        </div>

        {locationNote && (
          <p className="mt-2 font-mono text-[11px] text-[#A6A39B]">
            [{locationMode.toUpperCase()}] {locationNote}
          </p>
        )}
        {weatherErr && <p className="mt-3 text-xs text-[#E8A3A3]">{weatherErr}</p>}

        {weather && (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[11px] text-[#A6A39B]">Location</div>
                <div className="mt-1 font-display text-sm font-semibold text-[#F4F0E7]">
                  {weather.location}{weather.country ? `, ${weather.country}` : ''}
                </div>
                <div className="mt-0.5 text-[11px] text-[#E4C783]">{weather.condition}</div>
              </div>
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[11px] text-[#A6A39B]">Temperature</div>
                <div className="mt-1 font-mono text-2xl font-bold text-[#F4F0E7] tabular-nums">{weather.temperatureC}°C</div>
                <div className="text-[11px] text-[#A6A39B]">Feels like {weather.feelsLikeC}°C</div>
              </div>
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[11px] text-[#A6A39B]">Humidity</div>
                <div className="mt-1 font-mono text-xl font-bold text-[#E4C783] tabular-nums">{weather.humidity}%</div>
              </div>
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[11px] text-[#A6A39B]">Wind Speed</div>
                <div className="mt-1 font-mono text-xl font-bold text-[#F4F0E7] tabular-nums">{weather.windKmh} km/h</div>
              </div>
              <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3">
                <div className="text-[11px] text-[#A6A39B]">Rain Chance</div>
                <div className="mt-1 font-mono text-xl font-bold text-[#F4F0E7] tabular-nums">{weather.precipitationProb}%</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {weather.dailyForecast.map((d) => (
                <div key={d.date} className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3 text-xs">
                  <div className="font-mono text-[#C6A052]">{d.date}</div>
                  <div className="mt-1 text-[#F4F0E7]">{d.condition}</div>
                  <div className="mt-1 font-mono text-[#A6A39B] tabular-nums">
                    {d.tempMinC}°C / {d.tempMaxC}°C · {d.precipProbMax}% rain
                  </div>
                </div>
              ))}
            </div>

            <div className="text-[11px] text-[#A6A39B]">
              Source: {weather.source} · Last updated: {new Date(weather.lastUpdated).toLocaleString()}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Live Internet Grounded Research */}
        <div className="space-y-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
          <div className="flex items-center gap-2.5">
            <Globe className="h-5 w-5 text-[#C6A052]" />
            <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">
              IRNIX Search (Grounded Internet Intel)
            </h2>
          </div>
          <form onSubmit={handleResearch} className="flex gap-2">
            <input
              type="text"
              value={researchQuery}
              onChange={(e) => setResearchQuery(e.target.value)}
              placeholder="Ask for latest tech, releases, documentation, or news..."
              className="flex-1 rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
            />
            <button
              type="submit"
              disabled={researchLoading}
              className="rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
            >
              {researchLoading ? 'Searching...' : 'Search'}
            </button>
          </form>
          {researchErr && <p className="text-xs text-[#E8A3A3]">{researchErr}</p>}
          {researchResult && (
            <div className="space-y-3 rounded-lg border border-[#C6A052]/15 bg-[#080909] p-4">
              <MarkdownRenderer content={researchResult.answer} />
              {researchResult.sources.length > 0 && (
                <div className="border-t border-[#C6A052]/15 pt-2 text-xs">
                  <div className="mb-1 font-semibold text-[#C6A052]">Sources</div>
                  <div className="flex flex-wrap gap-3">
                    {researchResult.sources.map((s) => (
                      <a
                        key={s.url}
                        href={s.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-[#F4F0E7]/85 underline decoration-[#C6A052]/40 hover:text-[#E4C783]"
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
          className="space-y-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <ImageIcon className="h-5 w-5 text-[#C6A052]" />
              <h2 className="font-display text-lg font-semibold text-[#F4F0E7]">
                IRNIX Media &amp; Vision Studio
              </h2>
            </div>
            <select
              aria-label="Media analysis mode"
              value={mediaMode}
              onChange={(e) => setMediaMode(e.target.value as typeof mediaMode)}
              className="rounded border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
            >
              <option value="vision">Vision Inspection</option>
              <option value="ocr">Screen / Document OCR</option>
              <option value="audio">Audio Transcription</option>
              <option value="document">Document Q&amp;A</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#C6A052]/30 bg-[#080909] px-3.5 py-2 text-xs font-medium text-[#E4C783] hover:border-[#C6A052]">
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
            className="w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-sm text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
          />

          <button
            type="submit"
            disabled={mediaLoading}
            className="w-full rounded-lg bg-[#C6A052] px-4 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
          >
            {mediaLoading ? 'Analyzing Media...' : 'Analyze Media'}
          </button>

          {mediaErr && <p className="text-xs text-[#E8A3A3]">{mediaErr}</p>}
          {mediaOutput && (
            <div className="rounded-lg border border-[#C6A052]/15 bg-[#080909] p-4">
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
    setError('');
    const resp = await fetch('/api/mcp/servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...srv, trusted }),
    });
    if (!resp.ok) {
      const d = (await resp.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'Failed to update MCP server trust state.');
      return;
    }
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
      <div className="border-b border-[#C6A052]/15 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C6A052]">
          Protocol Integrations
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold text-[#F4F0E7]">
          MCP Server Manager &amp; External Client Bridge
        </h1>
        <p className="mt-1 text-sm text-[#A6A39B]">
          Connect stdio, HTTP, or SSE Model Context Protocol servers, probe discovered tools, and export setup manifests for Claude Desktop and ChatGPT MCP connectors.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-[#C95B5B]/35 bg-[#C95B5B]/10 px-4 py-2.5 text-xs text-[#E8A3A3]">
          {error}
        </div>
      )}

      <form
        onSubmit={handleAddServer}
        className="grid grid-cols-1 gap-4 rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5 md:grid-cols-4"
      >
        <div>
          <label htmlFor="mcp-name" className="block text-xs font-medium text-[#A6A39B]">
            Server Name
          </label>
          <input
            id="mcp-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. GitHub Docs MCP"
            className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="mcp-transport" className="block text-xs font-medium text-[#A6A39B]">
            Transport
          </label>
          <select
            id="mcp-transport"
            value={transport}
            onChange={(e) => setTransport(e.target.value as typeof transport)}
            className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 text-xs text-[#F4F0E7] focus:border-[#C6A052] focus:outline-none"
          >
            <option value="stdio">stdio (local process)</option>
            <option value="http">http (JSON-RPC)</option>
            <option value="sse">sse (remote stream)</option>
          </select>
        </div>
        <div>
          <label htmlFor="mcp-cmd" className="block text-xs font-medium text-[#A6A39B]">
            Command or HTTPS URL
          </label>
          <input
            id="mcp-cmd"
            type="text"
            value={commandOrUrl}
            onChange={(e) => setCommandOrUrl(e.target.value)}
            placeholder={transport === 'stdio' ? 'node' : 'https://mcp.example.com/mcp'}
            className="mt-1 w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 font-mono text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="mcp-args" className="block text-xs font-medium text-[#A6A39B]">
            Arguments (space-separated)
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="mcp-args"
              type="text"
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              placeholder="server.js"
              className="w-full rounded-lg border border-[#C6A052]/20 bg-[#080909] px-3 py-2 font-mono text-xs text-[#F4F0E7] placeholder:text-[#A6A39B]/50 focus:border-[#C6A052] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#C6A052] px-3.5 py-2 text-xs font-semibold text-[#080909] hover:bg-[#E4C783]"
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
            className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Plug className="h-4 w-4 text-[#C6A052]" />
                <div>
                  <div className="font-display text-base font-semibold text-[#F4F0E7]">
                    {srv.name}
                  </div>
                  <div className="font-mono text-xs text-[#A6A39B]">
                    {srv.transport} · {srv.commandOrUrl} {srv.args.join(' ')}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`font-mono uppercase ${
                    srv.lastStatus === 'connected'
                      ? 'text-[#34D399]'
                      : srv.lastStatus === 'error'
                        ? 'text-[#E8A3A3]'
                        : 'text-[#A6A39B]'
                  }`}
                >
                  {srv.lastStatus}
                </span>
                {!srv.trusted ? (
                  <button
                    type="button"
                    onClick={() => handleTrustAndSave(srv, true)}
                    className="rounded border border-[#C6A052]/40 bg-[#C6A052]/15 px-2.5 py-1 font-medium text-[#E4C783]"
                  >
                    Mark Trusted
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleTest(srv.id)}
                    className="rounded border border-[#C6A052]/30 bg-[#C6A052]/15 px-3 py-1 font-semibold text-[#E4C783] hover:bg-[#C6A052]/25"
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
                  className="rounded p-1 text-[#A6A39B] hover:text-[#E8A3A3]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            {srv.lastMessage && (
              <div className="mt-2 text-xs text-[#A6A39B]">{srv.lastMessage}</div>
            )}
            {srv.tools.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {srv.tools.map((t) => (
                  <div
                    key={t.name}
                    className="rounded border border-[#C6A052]/20 bg-[#080909] px-2.5 py-1 font-mono text-[11px] text-[#E4C783]"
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
          <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F0E7]">
                <ShieldCheck className="h-4 w-4 text-[#C6A052]" />
                <span>Claude Desktop Config (<code className="font-mono text-[#E4C783]">claude_desktop_config.json</code>)</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(JSON.stringify(externalConfigs.claudeDesktopConfig, null, 2));
                  setCopiedClaude(true);
                  setTimeout(() => setCopiedClaude(false), 1500);
                }}
                className="inline-flex items-center gap-1 text-xs text-[#C6A052] hover:text-[#E4C783]"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{copiedClaude ? 'Copied' : 'Copy JSON'}</span>
              </button>
            </div>
            <p className="mt-1 text-xs text-[#A6A39B]">
              Windows path: <code className="font-mono text-[#E4C783]">{externalConfigs.claudeDesktopPathWindows}</code>
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3 font-mono text-xs text-[#F4F0E7]">
              {JSON.stringify(externalConfigs.claudeDesktopConfig, null, 2)}
            </pre>
          </div>

          <div className="rounded-xl border border-[#C6A052]/20 bg-[#101112] p-5">
            <h3 className="font-display text-sm font-semibold text-[#F4F0E7]">
              ChatGPT MCP Connector Notes
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#A6A39B]">
              {externalConfigs.chatgptMcpNotes}
            </p>
            <div className="mt-3 rounded-lg border border-[#C6A052]/15 bg-[#080909] p-3 font-mono text-xs text-[#E4C783]">
              irnix mcp list<br />
              irnix mcp serve --transport stdio
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
