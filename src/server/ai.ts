import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from '@google/genai';
import { getAgentById } from '../core/intentRouter.ts';
import type { AgentId, AppSettings, AttachmentItem, ChatMessage, MemoryItem, PlannedAction } from '../core/types.ts';

function isPrivateOrMetadataIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    return isPrivateOrMetadataIp(lower.slice(7));
  }
  if (net.isIP(lower) === 4) {
    const parts = lower.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Cloud metadata / link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  if (net.isIP(lower) === 6) {
    return lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd');
  }
  return true;
}

export async function validateOllamaBaseUrl(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl || 'http://localhost:11434');
  } catch {
    throw new Error('Invalid Ollama endpoint URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Ollama URL must use http: or https:.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (!isLoopback) {
    if (net.isIP(host) && isPrivateOrMetadataIp(host)) {
      throw new Error('Blocked private or metadata IP in Ollama endpoint URL.');
    }
    const resolved = await dns.lookup(host, { all: true }).catch(() => []);
    if (resolved.some((r) => isPrivateOrMetadataIp(r.address))) {
      throw new Error('Ollama endpoint resolved to a blocked private/metadata address.');
    }
  }
  return parsed.toString().replace(/\/+$/, '');
}

export async function validateCustomEndpointUrl(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid custom endpoint URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Custom endpoint URL must use http: or https:.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || (net.isIP(host) && isPrivateOrMetadataIp(host))) {
    throw new Error('Private, loopback, or cloud metadata addresses are blocked for custom endpoints.');
  }
  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (resolved.length === 0) {
    throw new Error('Custom endpoint hostname could not be resolved.');
  }
  if (resolved.some((r) => isPrivateOrMetadataIp(r.address))) {
    throw new Error('Custom endpoint resolved to a blocked private/metadata IP address.');
  }
  return parsed.toString();
}

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

export function resolveGeminiModel(requested?: string): string {
  if (!requested) return 'gemini-4-hydrogen';
  if (ALLOWED_GEMINI_MODELS.has(requested)) {
    return requested;
  }
  const normalized = requested.trim().toLowerCase();
  if (normalized === 'irnix core' || normalized === 'gemini 4 hydrogen') return 'gemini-4-hydrogen';
  if (normalized === 'gemini 3.5 flash lite') return 'gemini-3.5-flash-lite';
  if (normalized === 'gemini 4 neon') return 'gemini-4-neon';
  if (normalized === 'gemini 4 argon') return 'gemini-4-argon';
  if (normalized === 'gemini 4 carbon') return 'gemini-4-carbon';
  return 'gemini-4-hydrogen';
}

export function buildSystemPrompt(
  agentId: AgentId,
  settings: AppSettings,
  memories: MemoryItem[],
  plannedActions: PlannedAction[]
): string {
  const agent = getAgentById(agentId);
  const memoryBlock =
    settings.memoryEnabled && memories.length > 0
      ? `\nUser-approved personal memories:\n${memories.map((m) => `- [${m.category}] ${m.content}`).join('\n')}`
      : '';
  const actionBlock =
    plannedActions.length > 0
      ? `\nPlanned Windows/Workspace actions parsed for this request:\n${plannedActions
          .map((a) => `- ${a.toolName} (${a.risk} risk, status: ${a.status}): ${a.summary}`)
          .join('\n')}\nExplain clearly whether each action is approved or awaiting confirmation, and never pretend a Windows-only desktop action executed inside a web browser.`
      : '';

  return [
    `You are IRNIX SHUT AI acting through the "${agent.name}" specialist module.`,
    `Role focus: ${agent.systemFocus}`,
    `User name: ${settings.userName}. Language: ${settings.language}.`,
    settings.customInstruction ? `User instructions: ${settings.customInstruction}` : '',
    memoryBlock,
    actionBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

function combineSignals(userSignal?: AbortSignal, timeoutMs = 120_000): AbortSignal {
  const timerSignal = AbortSignal.timeout(timeoutMs);
  return userSignal ? AbortSignal.any([userSignal, timerSignal]) : timerSignal;
}

export async function* streamAiReply(params: {
  prompt: string;
  agentId: AgentId;
  history: ChatMessage[];
  attachments?: AttachmentItem[];
  memories: MemoryItem[];
  plannedActions: PlannedAction[];
  settings: AppSettings;
  enableWebSearch?: boolean;
  signal?: AbortSignal;
}): AsyncGenerator<{ type: 'chunk' | 'sources'; text?: string; sources?: Array<{ title: string; url: string }> }> {
  const { prompt, agentId, history, attachments = [], memories, plannedActions, settings, enableWebSearch, signal } = params;
  const systemInstruction = buildSystemPrompt(agentId, settings, memories, plannedActions);

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (settings.provider === 'ollama' || settings.offlineMode) {
    const baseUrl = await validateOllamaBaseUrl(settings.ollamaUrl || 'http://localhost:11434');
    const resp = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: combineSignals(signal, 60_000),
      body: JSON.stringify({
        model: settings.model || 'llama3.2',
        stream: false,
        messages: [
          { role: 'system', content: systemInstruction },
          ...history.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!resp.ok) {
      throw new Error(`Local Ollama endpoint returned ${resp.status}. Ensure Ollama is running on ${baseUrl}.`);
    }
    const json = (await resp.json()) as { message?: { content?: string } };
    yield { type: 'chunk', text: json.message?.content ?? '' };
    return;
  }

  if (settings.provider === 'custom' && settings.customEndpointUrl) {
    const safeUrl = await validateCustomEndpointUrl(settings.customEndpointUrl);
    const resp = await fetch(safeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: combineSignals(signal, 60_000),
      body: JSON.stringify({
        model: settings.model || 'default',
        messages: [
          { role: 'system', content: systemInstruction },
          ...history.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!resp.ok) {
      throw new Error(`Custom endpoint returned HTTP ${resp.status}.`);
    }
    const json = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    yield { type: 'chunk', text: json.choices?.[0]?.message?.content ?? '' };
    return;
  }

  const ai = createGeminiClient();
  const model = resolveGeminiModel(settings.model);

  const historyText = history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'IRNIX'}: ${m.content}`)
    .join('\n');

  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
  for (const att of attachments) {
    if (att.dataBase64 && (att.mimeType.startsWith('image/') || att.mimeType === 'application/pdf')) {
      parts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.dataBase64,
        },
      });
    } else if (att.textContent) {
      parts.push({
        text: `Attached file "${att.name}" (${att.mimeType}):\n${att.textContent.slice(0, 18000)}`,
      });
    }
  }

  parts.push({
    text: historyText ? `Conversation context:\n${historyText}\n\nCurrent request:\n${prompt}` : prompt,
  });

  const useSearch = Boolean(enableWebSearch || agentId === 'research' || agentId === 'web');
  const thinkingLevel =
    settings.thinkingLevel === 'HIGH'
      ? ThinkingLevel.HIGH
      : settings.thinkingLevel === 'LOW'
      ? ThinkingLevel.LOW
      : ThinkingLevel.MEDIUM;

  const config: Record<string, unknown> = {
    systemInstruction,
  };

  if (model.startsWith('gemini-4-')) {
    config.thinkingConfig = { thinkingLevel };
  }
  if (useSearch) {
    config.tools = [{ googleSearch: {} }];
  }
  if (signal) {
    config.abortSignal = signal;
  }

  const sleep = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const t = setTimeout(resolve, ms);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true }
      );
    });

  const candidateModels =
    model === 'gemini-4-hydrogen'
      ? ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']
      : [model, model];

  let stream: AsyncIterable<GenerateContentResponse> | null = null;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < candidateModels.length; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const activeModel = candidateModels[attempt];
    const attemptConfig = { ...config };
    if (!activeModel.startsWith('gemini-4-')) {
      delete attemptConfig.thinkingConfig;
    }
    try {
      stream = await ai.models.generateContentStream({
        model: activeModel,
        contents: { parts },
        config: attemptConfig,
      });
      break;
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw new DOMException('Aborted', 'AbortError');
      }
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /503|429|UNAVAILABLE|overloaded|high demand/i.test(msg);
      if (!isTransient || attempt === candidateModels.length - 1) {
        throw new Error(formatGeminiError(err));
      }
      await sleep(500 * (attempt + 1));
    }
  }

  if (!stream) {
    throw new Error(formatGeminiError(lastError));
  }

  const collectedSources: Array<{ title: string; url: string }> = [];
  try {
    for await (const chunk of stream) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const c = chunk as GenerateContentResponse;
      if (c.text) {
        yield { type: 'chunk', text: c.text };
      }
      const groundingChunks = (
        c.candidates?.[0]?.groundingMetadata as
          | { groundingChunks?: Array<{ web?: { title?: string; uri?: string } }> }
          | undefined
      )?.groundingChunks;
      if (groundingChunks) {
        for (const gc of groundingChunks) {
          if (gc.web?.uri && !collectedSources.some((s) => s.url === gc.web?.uri)) {
            collectedSources.push({
              title: gc.web.title || gc.web.uri,
              url: gc.web.uri,
            });
          }
        }
      }
    }
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw new DOMException('Aborted', 'AbortError');
    }
    throw new Error(formatGeminiError(err));
  }

  if (collectedSources.length > 0) {
    yield { type: 'sources', sources: collectedSources.slice(0, 6) };
  }
}

export function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'AI request failed.');
  if (/503|UNAVAILABLE|high demand/i.test(raw)) {
    return 'Gemini is temporarily experiencing high demand (503). Please retry in a moment or switch to Local Ollama in Settings.';
  }
  if (/403|PERMISSION_DENIED|API_KEY_INVALID|400/i.test(raw)) {
    return 'Gemini API authentication error. Check GEMINI_API_KEY in Settings > Secrets.';
  }
  if (/429|RESOURCE_EXHAUSTED/i.test(raw)) {
    return 'Gemini rate limit reached (429). Please wait briefly or select a different model.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed.error?.message) return parsed.error.message;
  } catch {
    // Plain error string
  }
  return raw;
}

export async function runOfficeTask(params: {
  taskType: 'email' | 'document' | 'spreadsheet' | 'presentation' | 'summarize' | 'translate';
  input: string;
  targetLanguage?: string;
  tone?: string;
  settings: AppSettings;
}): Promise<string> {
  const ai = createGeminiClient();
  const model = resolveGeminiModel(params.settings.model);

  const prompts: Record<typeof params.taskType, string> = {
    email: `Draft a crisp, professional email (${params.tone || 'Executive'}) for the following request:\n${params.input}`,
    document: `Create a well-structured markdown document with clear headings and action items for:\n${params.input}`,
    spreadsheet: `Analyze this spreadsheet / CSV data, suggest exact Excel formulas, key anomalies, and summary tables:\n${params.input}`,
    presentation: `Generate a slide-by-slide presentation outline (Title, Key Points, Visual Suggestion, Speaker Note) for:\n${params.input}`,
    summarize: `Summarize the following text into Executive Summary, Key Takeaways, and Open Questions:\n${params.input}`,
    translate: `Translate the following text accurately into ${params.targetLanguage || 'Spanish'}, preserving tone and formatting:\n${params.input}`,
  };

  const response = await ai.models.generateContent({
    model,
    contents: prompts[params.taskType],
    config: {
      systemInstruction: 'You are the IRNIX SHUT Office Suite Agent. Produce ready-to-use productivity output.',
    },
  });

  return response.text ?? '';
}

export async function testProviderConnection(settings: AppSettings): Promise<{
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  message: string;
}> {
  const start = Date.now();
  if (settings.provider === 'ollama') {
    const baseUrl = await validateOllamaBaseUrl(settings.ollamaUrl || 'http://localhost:11434');
    const resp = await fetch(`${baseUrl}/api/tags`, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      throw new Error(`Ollama unreachable at ${baseUrl} (HTTP ${resp.status}).`);
    }
    const data = (await resp.json()) as { models?: Array<{ name: string }> };
    return {
      ok: true,
      provider: 'Ollama Local',
      model: data.models?.[0]?.name || settings.model,
      latencyMs: Date.now() - start,
      message: `Connected to Ollama (${data.models?.length ?? 0} local model(s) installed).`,
    };
  }

  if (settings.provider === 'custom') {
    if (!settings.customEndpointUrl) {
      throw new Error('Enter a custom endpoint URL before testing.');
    }
    const safeUrl = await validateCustomEndpointUrl(settings.customEndpointUrl);
    const resp = await fetch(safeUrl, {
      method: 'HEAD',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    return {
      ok: resp.ok,
      provider: 'Custom Endpoint',
      model: settings.model,
      latencyMs: Date.now() - start,
      message: `Endpoint responded with HTTP ${resp.status}.`,
    };
  }

  const ai = createGeminiClient();
  const model = resolveGeminiModel(settings.model);
  const res = await ai.models.generateContent({
    model,
    contents: 'Reply with OK.',
    config: model.startsWith('gemini-4-') ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : undefined,
  });

  return {
    ok: Boolean(res.text),
    provider: 'Google Gemini (Server Environment)',
    model,
    latencyMs: Date.now() - start,
    message: `Gemini ${model} responded cleanly in ${Date.now() - start}ms.`,
  };
}
