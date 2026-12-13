#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { execFile, spawn } from 'node:child_process';
import {
  clearSession,
  getCliConfig,
  getSavedSession,
  saveCliConfig,
  startFirebaseBrowserLogin,
} from './auth.js';
import {
  clearDeviceRegistration,
  computeDeviceIdentity,
  ensureDeviceRegisteredAndVerified,
  getActivationServerUrl,
  loadDeviceRegistration,
  revokeCurrentDevice,
  verifyStoredDeviceWithServer,
} from './deviceActivation.js';
import { getCliPrompt, renderStartupBanner } from './logo.js';
import { listMcpServers, probeHttpMcpServer, runMcpStdioServer, saveMcpServers } from './mcp.js';
import { getDefaultPipePath, PairingCoordinator } from './pairing.js';
import { inspectBinaryFile } from './peAnalyzer.js';
import { runCliUpdate } from './updater.js';
import { getOsCompatibilityReport } from './osCompatibility.js';

const CLI_VERSION = '1.0.0';

const AVAILABLE_MODELS = [
  { id: 'IRNIX CORE', provider: 'gemini', note: 'Default Gemini 4 Hydrogen + IRNIX orchestration engine' },
  { id: 'Gemini 4 Hydrogen', provider: 'gemini', note: 'High-accuracy multi-step reasoning' },
  { id: 'Gemini 3.5 Flash Lite', provider: 'gemini', note: 'Ultra-low latency responses' },
  { id: 'Qwen 3.5 (2B)', provider: 'ollama', note: 'Local offline Ollama model' },
  { id: 'Llama 3.2 (1B)', provider: 'ollama', note: 'Compact offline Ollama model' },
];

const BUILTIN_AGENTS = [
  'main (Core Orchestrator)',
  'coding (IRNIX Code)',
  'windows (Windows Automation)',
  'research (Internet Search)',
  'files (File Organizer)',
  'office (Office Mode)',
  'troubleshoot (PC Diagnostics)',
  'system (System Specs)',
];

function openUrlInBrowser(url: string) {
  if (process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', url]);
  } else if (process.platform === 'darwin') {
    execFile('open', [url]);
  } else {
    execFile('xdg-open', [url]);
  }
}

function printHelp() {
  console.log(`
IRNIX SHUT CLI v${CLI_VERSION}

Usage:
  irnix [--desktop] [--pair]       Verify PC activation (or activate once via CMD) & start IRNIX SHUT
  irnix activate [--recover]       Verify or repair/re-activate permanent PC registration
  irnix deactivate                 Revoke this PC's permanent registration cleanly
  irnix device                     Show PC registration identity and server verification status
  irnix login                      Sign up / sign in with Google via Firebase Auth
  irnix switch                     Switch Google Account cleanly
  irnix logout                     Sign out and erase local DPAPI credentials
  irnix status                     Show device registration, Gmail, model, & server state
  irnix models [set <model>]       List or change active AI model
  irnix agents                     List IRNIX Core & Agent Factory agents
  irnix factory "<prompt>"         Create a new custom AI agent via Agent Factory
  irnix build <tpl> <name> <spec>  Generate & validate project (node-api|react-web|windows-cli|static-landing)
  irnix orchestrate "<goal>"       Run multi-agent orchestrated workflow
  irnix weather <city>             Fetch live Open-Meteo weather forecast
  irnix search "<query>"           Run live Google Search-grounded research
  irnix memory list|add|delete     Inspect or manage user-controlled memory
  irnix mcp list|add|test|serve    Manage Claude/ChatGPT MCP servers or run stdio server
  irnix inspect <file>             Authorized static PE32/PE32+/ELF inspection
  irnix doctor                     Verify runtime, PATH, registration, and backend connectivity
  irnix config [key=val]           Inspect or update ~/.irnix-shut/config.json
  os [check|install]                Check Windows compatibility or install IRNIX OS (interactive alias)\n  /os [check|install]              Check Windows compatibility or install IRNIX OS
  /agent <prompt>                 Create a custom AI agent
  /logout                         Sign out of the connected IRNIX account
  irnix update                     Verify SHA-256 & update CLI cleanly with auto-rollback
  irnix version                    Print CLI version
  irnix help                       Show this help message

Interactive terminal commands (prefix with /):
  /login  /switch  /logout  /help  /status  /exit
  /inspect <file>  /weather <city>  /search <query>
  /build <template> <name> <spec>  /agent <prompt>  /os [check|install]
  os [check|install] also works without /; legacy help/login/status/logout/weather/search/build/agent commands remain supported.\n  Any other ordinary message without / is sent to the connected IRNIX AI assistant.

First-Time PC Activation (CMD):
  agy <SESSION-CODE>               Verify session code from CMD to permanently register this PC
`);
}

async function studioFetch<T>(pathname: string, init?: RequestInit): Promise<T> {
  const cfg = getCliConfig();
  const url = `${cfg.studioUrl.replace(/\/+$/, '')}${pathname}`;
  const sess = getSavedSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) || {}),
  };
  if (sess?.idToken) {
    headers.Authorization = `Bearer ${sess.idToken}`;
  }
  const resp = await fetch(url, {
    ...init,
    headers,
    signal: init?.signal ?? AbortSignal.timeout(30_000),
  });
  const data = (await resp.json()) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Backend HTTP ${resp.status}`);
  }
  return data;
}

async function askAssistant(prompt: string, agentHint?: string): Promise<string> {
  const cfg = getCliConfig();
  const apiKey = process.env.GEMINI_API_KEY;

  // Prefer unified IRNIX CORE backend so reasoning, memory, intent routing, and Windows tool plans match Studio
  try {
    const data = await studioFetch<{
      reply: string;
      agentId: string;
      blockedReason?: string;
      plannedActions?: Array<{ toolName: string; risk: string; status: string; summary: string }>;
      sources?: Array<{ title: string; url: string }>;
    }>('/api/cli/chat', {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        preferredAgent: agentHint,
        model: cfg.model,
        thinkingLevel: cfg.thinkingLevel,
      }),
    });

    const parts: string[] = [];
    if (data.blockedReason) return `Blocked: ${data.blockedReason}`;
    if (data.plannedActions && data.plannedActions.length > 0) {
      parts.push(
        `[IRNIX ${data.agentId} · Planned Actions]\n` +
          data.plannedActions.map((a) => `  • ${a.toolName} (${a.risk} / ${a.status}): ${a.summary}`).join('\n')
      );
    }
    if (data.reply) parts.push(data.reply);
    if (data.sources && data.sources.length > 0) {
      parts.push('Sources:\n' + data.sources.map((s) => `  - ${s.title}: ${s.url}`).join('\n'));
    }
    return parts.join('\n\n');
  } catch (backendErr) {
    // Fallback to direct Gemini or local Ollama when IRNIX CORE server is offline
    if (apiKey && !cfg.model.startsWith('Qwen') && !cfg.model.startsWith('Llama')) {
      const modelId = cfg.model.includes('3.5') ? 'gemini-2.5-flash-lite' : 'gemini-2.5-flash';
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }),
        }
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const txt = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (txt) return txt;
      }
    }

    try {
      const ollamaResp = await fetch(`${cfg.ollamaUrl.replace(/\/$/, '')}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'llama3.2', prompt, stream: false }),
      });
      if (ollamaResp.ok) {
        const ol = (await ollamaResp.json()) as { response?: string };
        return ol.response || '';
      }
    } catch {
      // ignore
    }

    throw backendErr;
  }
}

async function performInteractiveFirebaseLogin(switchAccount = false) {
  const cfg = getCliConfig();
  console.log('\nLaunching Google Signup / Login via Firebase Authentication...');
  const { authUrl, waitForCallback } = await startFirebaseBrowserLogin(cfg.studioUrl, switchAccount);
  console.log(`If your browser did not open automatically, visit:\n  ${authUrl}\n`);
  try {
    openUrlInBrowser(authUrl);
  } catch {
    // Ignore in headless environments
  }
  const sess = await waitForCallback();
  console.log(`\x1b[32mAuthenticated as ${sess.email}\x1b[0m\n`);
  return sess;
}

function tryLaunchDesktopCompanionIfRequested(launchDesktop: boolean): void {
  if (!launchDesktop || process.platform !== 'win32') return;
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    path.join(localAppData, 'Programs', 'IRNIX-SHUT-AI', 'IRNIX SHUT AI.exe'),
    path.join(localAppData, 'Programs', 'IRNIX-SHUT-AI', 'installer', 'IRNIX-SHUT-Portable.bat'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const child = spawn(candidate, [], { detached: true, stdio: 'ignore' });
        child.unref();
        console.log(`Launched IRNIX SHUT Desktop (${candidate})`);
        return;
      } catch {
        // Non-fatal: interactive CLI still runs cleanly
      }
    }
  }
}

async function runInteractiveShell(opts: { enableLocalPair?: boolean; launchDesktop?: boolean; skipAuthPrompt?: boolean } = {}) {
  const cfg = getCliConfig();

  // Permanent one-time PC registration check / session-code activation
  const activation = await ensureDeviceRegisteredAndVerified({
    cliVersion: CLI_VERSION,
  });
  if (!activation.ok) {
    console.error(`\x1b[31mActivation Error:\x1b[0m ${activation.message}`);
    process.exit(1);
  }
  if (activation.alreadyRegistered) {
    console.log('\x1b[32mDevice verified.\x1b[0m Starting IRNIX SHUT...');
  }

  tryLaunchDesktopCompanionIfRequested(Boolean(opts.launchDesktop || process.env.IRNIX_LAUNCH_DESKTOP === '1'));

  const coordinator = new PairingCoordinator();
  if (opts.enableLocalPair) {
    try {
      await coordinator.start();
    } catch {
      // Pipe already held by another session
    }
    console.log('');
    console.log('\x1b[38;2;74;222;128mIRNIX SHUT TWO-TERMINAL RELAY\x1b[0m');
    console.log(`\x1b[1mPAIRING CODE: ${coordinator.challenge.code}\x1b[0m`);
    console.log(`Open CMD and run:  \x1b[36magy ${coordinator.challenge.code}\x1b[0m`);
    try {
      await coordinator.waitForPairing(120_000);
      console.log('\x1b[32mPaired terminal verified.\x1b[0m');
    } catch (err) {
      await coordinator.stop();
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
  }

  let session = getSavedSession();
  if (!session && !opts.skipAuthPrompt && process.stdin.isTTY) {
    // Keep startup instant without blocking on browser popup unless user triggers `irnix login`
    console.log('\x1b[2mTip: Run "/login" anytime inside IRNIX to connect your Google Firebase account.\x1b[0m');
  }

  console.log(
    renderStartupBanner({
      version: CLI_VERSION,
      accountEmail: session?.email || null,
      model: cfg.model,
      thinkingLevel: cfg.thinkingLevel,
      cwd: process.cwd(),
    })
  );

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: getCliPrompt(),
  });

  rl.prompt();

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    const command = trimmed.toLowerCase();
    if (!trimmed) {
      rl.prompt();
      return;
    }
    if (command === '/exit' || command === '/quit' || command === 'exit' || command === 'quit') {
      await coordinator.stop();
      rl.close();
      return;
    }
    if (command === '/help' || command === 'help') {
      printHelp();
      rl.prompt();
      return;
    }
    if (command === '/status' || command === 'status') {
      console.log({
        version: CLI_VERSION,
        account: getSavedSession()?.email || null,
        paired: coordinator.status.paired,
        pipe: coordinator.pipePath,
        ...getCliConfig(),
      });
      rl.prompt();
      return;
    }
    if (command === '/login' || command === '/switch' || command === 'login' || command === 'switch') {
      try {
        session = await performInteractiveFirebaseLogin(command === '/switch' || command === 'switch');
      } catch (err) {
        console.error(err instanceof Error ? err.message : String(err));
      }
      rl.prompt();
      return;
    }
    if (command === '/logout' || command === 'logout') {
      clearSession();
      session = null;
      console.log('Signed out cleanly. Local session removed.');
      rl.prompt();
      return;
    }
    if (command.startsWith('/inspect ') || command.startsWith('inspect ')) {
      try {
        console.log(inspectBinaryFile(trimmed.replace(/^\/?inspect\s+/i, '').trim()));
      } catch (err) {
        console.error(err instanceof Error ? err.message : err);
      }
      rl.prompt();
      return;
    }
    if (command.startsWith('/weather ') || command.startsWith('weather ')) {
      try {
        const city = trimmed.replace(/^\/?weather\s+/i, '').trim() || 'London';
        const res = await studioFetch<{ report: { location: string; condition: string; temperatureC: number; windKmh: number } }>(
          `/api/intel/weather?city=${encodeURIComponent(city)}`
        );
        console.log(`${res.report.location}: ${res.report.condition}, ${res.report.temperatureC}°C, Wind ${res.report.windKmh} km/h`);
      } catch (err) {
        console.error(err instanceof Error ? err.message : err);
      }
      rl.prompt();
      return;
    }
    if (command.startsWith('/search ') || command.startsWith('search ')) {
      try {
        const res = await studioFetch<{
          answer?: string;
          summary?: string;
          sources?: Array<{ title: string; url: string }>;
        }>('/api/intel/research', {
          method: 'POST',
          body: JSON.stringify({ query: trimmed.replace(/^\/?search\s+/i, '').trim() }),
        });
        console.log(`\n${res.answer || res.summary || 'No search results returned.'}\n`);
        if (res.sources?.length) {
          console.log('Sources:');
          for (const s of res.sources) console.log(`  - ${s.title}: ${s.url}`);
          console.log('');
        }
      } catch (err) {
        console.error(err instanceof Error ? err.message : err);
      }
      rl.prompt();
      return;
    }
    if (command === '/os' || command === '/os check' || command === '/os install' || command === 'os' || command === 'os check' || command === 'os install') {
      try {
        if (process.platform !== 'win32') {
          console.log('IRNIX OS is a Windows-only product. Run this command from Windows 10/11 x64.');
        } else {
          const report = getOsCompatibilityReport();
          console.log('\nIRNIX OS — Windows compatibility check');
          console.log(`Platform: ${report.platform} ${report.release}`);
          console.log(`Architecture: ${report.architecture}`);
          console.log(`Memory: ${report.totalMemoryGb} GB`);
          console.log(`Result: ${report.compatible ? 'BASE CHECK PASSED' : 'NOT COMPATIBLE'}`);
          console.log(report.notes.map((note) => `  - ${note}`).join('\n'));
          if (command === '/os install' || command === 'os install') {
            console.log('\nInstaller/release manifest is not published yet. No installer was downloaded or executed.');
            console.log('The existing AI assistant and all normal messages remain available without a slash command.');
          } else {
            console.log('\nCompatibility pre-check only; full CPU/GPU/storage/dependency checks will run in the installer.');
          }
        }
      } catch (err) {
        console.error(err instanceof Error ? err.message : String(err));
      }
      rl.prompt();
      return;
    }
    if (command.startsWith('/build ') || command.startsWith('build ')) {
      try {
        const buildArgs = trimmed.replace(/^\/?build\s+/i, '').trim().split(/\s+/);
        const [tpl, name, ...rest] = buildArgs;
        const res = await studioFetch<{ project: { id: string; files: Array<{ path: string }> } }>(
          '/api/builder/projects/generate',
          {
            method: 'POST',
            body: JSON.stringify({ template: tpl || 'node-api', name: name || 'irnix-app', prompt: rest.join(' ') }),
          }
        );
        console.log(`Generated project "${res.project.id}" (${res.project.files.length} files).`);
      } catch (err) {
        console.error(err instanceof Error ? err.message : err);
      }
      rl.prompt();
      return;
    }
    if (command.startsWith('/agent ') || command.startsWith('agent ')) {
      try {
        const res = await studioFetch<{ agent: { name: string; role: string } }>('/api/custom-agents/generate', {
          method: 'POST',
          body: JSON.stringify({ prompt: trimmed.replace(/^\/?agent\s+/i, '').trim() }),
        });
        console.log(`Created agent "${res.agent.name}" (${res.agent.role}).`);
      } catch (err) {
        console.error(err instanceof Error ? err.message : err);
      }
      rl.prompt();
      return;
    }

    try {
      const reply = await askAssistant(trimmed);
      console.log(`\n${reply}\n`);
    } catch (err) {
      console.error(`\x1b[31mError:\x1b[0m ${err instanceof Error ? err.message : String(err)}`);
    }
    rl.prompt();
  });

  rl.on('close', async () => {
    await coordinator.stop();
    process.exit(0);
  });
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0]?.toLowerCase();

  if (!cmd || cmd === '--no-pair' || cmd === '--pair' || cmd === '--desktop') {
    await runInteractiveShell({
      enableLocalPair: args.includes('--pair'),
      launchDesktop: args.includes('--desktop'),
      skipAuthPrompt: args.includes('--no-pair'),
    });
    return;
  }

  switch (cmd) {
    case 'version':
    case '-v':
    case '--version':
      console.log(`irnix-shut-cli v${CLI_VERSION}`);
      break;

    case 'help':
    case '-h':
    case '--help':
      printHelp();
      break;

    case 'activate': {
      const recover = args.includes('--recover') || args.includes('--force');
      if (recover) {
        clearDeviceRegistration();
      }
      const res = await ensureDeviceRegisteredAndVerified({
        cliVersion: CLI_VERSION,
        forceReactivate: recover,
      });
      if (!res.ok) {
        console.error(res.message);
        process.exitCode = 1;
        return;
      }
      console.log(res.alreadyRegistered ? 'Device already permanently registered and verified.' : 'Device activation completed.');
      break;
    }

    case 'deactivate':
    case 'revoke': {
      const res = await revokeCurrentDevice();
      console.log(res.message);
      if (!res.ok) process.exitCode = 1;
      break;
    }

    case 'device': {
      const id = computeDeviceIdentity();
      const loaded = loadDeviceRegistration(false);
      let serverStatus = 'unregistered';
      if (loaded.status === 'valid') {
        const chk = await verifyStoredDeviceWithServer(loaded.record, CLI_VERSION);
        serverStatus = chk.state;
      }
      console.log(
        JSON.stringify(
          {
            deviceIdHash: id.deviceIdHash,
            deviceLabel: id.deviceLabel,
            platform: id.platform,
            arch: id.arch,
            localCredentialStatus: loaded.status,
            serverStatus,
            registeredAt: loaded.status === 'valid' ? loaded.record.registeredAt : null,
            activationServerUrl: loaded.status === 'valid' ? loaded.record.serverUrl : getActivationServerUrl(),
          },
          null,
          2
        )
      );
      break;
    }

    case 'login':
    case 'switch':
      await performInteractiveFirebaseLogin(cmd === 'switch');
      // `IRNIX LOGIN` should continue directly into the existing connected AI REPL.
      await runInteractiveShell({ skipAuthPrompt: true });
      break;

    case 'logout':
      clearSession();
      console.log('Signed out. Local CLI session credentials removed.');
      break;

    case 'status': {
      const cfg = getCliConfig();
      const sess = getSavedSession();
      const loadedDev = loadDeviceRegistration(false);
      console.log(
        JSON.stringify(
          {
            cliVersion: CLI_VERSION,
            deviceRegistered: loadedDev.status === 'valid',
            localCredentialStatus: loadedDev.status,
            activationServerUrl: cfg.activationUrl || cfg.studioUrl,
            signedInEmail: sess?.email || null,
            provider: sess?.provider || null,
            model: cfg.model,
            thinkingLevel: cfg.thinkingLevel,
            ollamaUrl: cfg.ollamaUrl,
            studioUrl: cfg.studioUrl,
            manifestUrl: cfg.manifestUrl,
            pairingPipe: getDefaultPipePath(),
            cwd: process.cwd().replace(/\\/g, '/'),
          },
          null,
          2
        )
      );
      break;
    }

    case 'models': {
      if (args[1] === 'set' && args[2]) {
        const nextModel = args.slice(2).join(' ');
        const updated = saveCliConfig({ model: nextModel });
        console.log(`Active model set to: ${updated.model}`);
      } else {
        const cfg = getCliConfig();
        for (const m of AVAILABLE_MODELS) {
          const mark = m.id === cfg.model ? '*' : ' ';
          console.log(` ${mark} ${m.id} [${m.provider}] — ${m.note}`);
        }
      }
      break;
    }

    case 'agents': {
      console.log('Core IRNIX Agents:');
      for (const a of BUILTIN_AGENTS) console.log(`  • ${a}`);
      try {
        const data = await studioFetch<{ agents: Array<{ name: string; role: string; status: string }> }>(
          '/api/custom-agents'
        );
        if (data.agents.length > 0) {
          console.log('\nAgent Factory Custom Agents:');
          for (const ca of data.agents) console.log(`  • ${ca.name} (${ca.role}) [${ca.status}]`);
        }
      } catch {
        // Offline
      }
      break;
    }

    case 'factory': {
      const prompt = args.slice(1).join(' ').trim();
      if (!prompt) {
        console.error('Usage: irnix factory "<agent description>"');
        process.exitCode = 1;
        return;
      }
      const res = await studioFetch<{ agent: { id: string; name: string; role: string } }>(
        '/api/custom-agents/generate',
        { method: 'POST', body: JSON.stringify({ prompt }) }
      );
      console.log(JSON.stringify(res.agent, null, 2));
      break;
    }

    case 'build': {
      const template = args[1] || 'node-api';
      const name = args[2] || 'irnix-app';
      const prompt = args.slice(3).join(' ').trim() || `Build ${name}`;
      const res = await studioFetch<{ project: { id: string; template: string; files: Array<{ path: string }> } }>(
        '/api/builder/projects/generate',
        { method: 'POST', body: JSON.stringify({ template, name, prompt }) }
      );
      console.log(JSON.stringify(res.project, null, 2));
      break;
    }

    case 'orchestrate': {
      const prompt = args.slice(1).join(' ').trim();
      if (!prompt) {
        console.error('Usage: irnix orchestrate "<goal>"');
        process.exitCode = 1;
        return;
      }
      const res = await studioFetch<{ run: unknown }>('/api/agent-runs', {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      });
      console.log(JSON.stringify(res.run, null, 2));
      break;
    }

    case 'weather': {
      const city = args.slice(1).join(' ').trim() || 'London';
      const res = await studioFetch<{ report: unknown }>(`/api/intel/weather?city=${encodeURIComponent(city)}`);
      console.log(JSON.stringify(res.report, null, 2));
      break;
    }

    case 'search': {
      const query = args.slice(1).join(' ').trim();
      if (!query) {
        console.error('Usage: irnix search "<query>"');
        process.exitCode = 1;
        return;
      }
      const res = await studioFetch<{
        answer?: string;
        summary?: string;
        sources?: Array<{ title: string; url: string }>;
      }>('/api/intel/research', { method: 'POST', body: JSON.stringify({ query }) });
      console.log(res.answer || res.summary || 'No search results returned.');
      if (res.sources?.length) {
        console.log('\nSources:');
        for (const s of res.sources) console.log(`  - ${s.title}: ${s.url}`);
      }
      break;
    }

    case 'memory': {
      const sub = args[1] || 'list';
      if (sub === 'list') {
        const res = await studioFetch<{ memories: unknown[] }>('/api/bootstrap');
        console.log(JSON.stringify(res.memories, null, 2));
      } else if (sub === 'add' && args[2]) {
        const res = await studioFetch<{ memory: unknown }>('/api/memories', {
          method: 'POST',
          body: JSON.stringify({ category: 'fact', content: args.slice(2).join(' ') }),
        });
        console.log(JSON.stringify(res.memory, null, 2));
      } else if (sub === 'delete' && args[2]) {
        await studioFetch(`/api/memories/${encodeURIComponent(args[2])}`, { method: 'DELETE' });
        console.log('Memory deleted.');
      } else {
        console.log('Usage: irnix memory [list | add "<text>" | delete <id>]');
      }
      break;
    }

    case 'mcp': {
      const sub = args[1];
      if (sub === 'serve') {
        runMcpStdioServer();
        return;
      }
      if (sub === 'list' || !sub) {
        console.log(JSON.stringify(listMcpServers(), null, 2));
      } else if (sub === 'add' && args[2] && args[3]) {
        const current = listMcpServers().filter((s) => s.name !== args[2]);
        current.push({
          name: args[2],
          transport: args[3].startsWith('http') ? 'http' : 'stdio',
          target: args[3],
          args: args.slice(4),
          trusted: args.includes('--trust'),
        });
        saveMcpServers(current);
        console.log(`Saved MCP server "${args[2]}".`);
      } else if (sub === 'test' && args[2]) {
        const target = listMcpServers().find((s) => s.name === args[2]);
        if (!target) {
          console.error(`MCP server "${args[2]}" not found.`);
          process.exitCode = 1;
          return;
        }
        if (target.transport === 'http' || target.transport === 'sse') {
          console.log(await probeHttpMcpServer(target.target));
        } else {
          console.log(`Stdio MCP server "${target.name}" (${target.target}) trusted=${target.trusted}`);
        }
      } else {
        console.log('Usage: irnix mcp [list | add <name> <url|cmd> [--trust] | test <name> | serve]');
      }
      break;
    }

    case 'inspect':
      if (!args[1]) {
        console.error('Usage: irnix inspect <path-to-file>');
        process.exitCode = 1;
        return;
      }
      console.log(JSON.stringify(inspectBinaryFile(args[1]), null, 2));
      break;

    case 'doctor': {
      const cfg = getCliConfig();
      const sess = getSavedSession();
      const loadedDev = loadDeviceRegistration(false);
      let studioReachable = false;
      try {
        const r = await fetch(`${cfg.studioUrl.replace(/\/$/, '')}/api/health`);
        studioReachable = r.ok;
      } catch {
        studioReachable = false;
      }
      console.log(
        JSON.stringify(
          {
            cliVersion: CLI_VERSION,
            nodeVersion: process.version,
            platform: process.platform,
            arch: process.arch,
            pipePath: getDefaultPipePath(),
            deviceCredentialStatus: loadedDev.status,
            signedInEmail: sess?.email || null,
            studioUrl: cfg.studioUrl,
            activationUrl: cfg.activationUrl || cfg.studioUrl,
            studioReachable,
          },
          null,
          2
        )
      );
      break;
    }

    case 'config': {
      if (args[1] && args[1].includes('=')) {
        const [rawKey, ...rest] = args[1].split('=');
        const k = rawKey.trim();
        const v = rest.join('=').trim();
        const allowedKeys = new Set([
          'model',
          'thinkingLevel',
          'ollamaUrl',
          'studioUrl',
          'activationUrl',
          'manifestUrl',
          'githubRepo',
        ]);
        if (!allowedKeys.has(k)) {
          console.error(`Unsupported config key "${k}". Allowed: ${Array.from(allowedKeys).join(', ')}`);
          process.exitCode = 1;
          return;
        }
        if (k === 'thinkingLevel' && v !== 'Low' && v !== 'Medium' && v !== 'High') {
          console.error('thinkingLevel must be Low, Medium, or High.');
          process.exitCode = 1;
          return;
        }
        if ((k === 'ollamaUrl' || k === 'studioUrl' || k === 'activationUrl' || k === 'manifestUrl') && !/^https?:\/\//i.test(v)) {
          console.error(`${k} must be an http:// or https:// URL.`);
          process.exitCode = 1;
          return;
        }
        if (k === 'githubRepo' && v && !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(v)) {
          console.error('githubRepo must match "owner/repo".');
          process.exitCode = 1;
          return;
        }
        const updated = saveCliConfig({ [k]: v } as Record<string, string>);
        console.log(JSON.stringify(updated, null, 2));
      } else {
        console.log(JSON.stringify(getCliConfig(), null, 2));
      }
      break;
    }

    case 'update': {
      const res = await runCliUpdate(CLI_VERSION);
      console.log(res.message);
      if (res.status === 'failed' || res.status === 'rolled_back') {
        process.exitCode = 1;
      }
      break;
    }

    default: {
      // Allow direct one-shot question: `irnix "how do I ..."`
      const reply = await askAssistant(args.join(' '));
      console.log(reply);
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
