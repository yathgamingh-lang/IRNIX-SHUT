import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { routeIntent } from './src/core/intentRouter.ts';
import { sanitizeAuditAgent } from './src/core/permissions.ts';
import { validateRoutineInput } from './src/core/routines.ts';
import type { AttachmentItem, CustomAgent, McpServerConfig } from './src/core/types.ts';
import {
  auditImportedAgentPermissions,
  cancelAgentRun,
  generateAgentFromDescription,
  runOrchestratedWorkflow,
} from './src/server/agentFactory.ts';
import { resolveGeminiModel, runOfficeTask, streamAiReply, testProviderConnection } from './src/server/ai.ts';
import {
  exportWorkspaceZip,
  generateWorkspaceProject,
  listWorkspaceProjects,
  readWorkspaceProject,
  validateWorkspaceProject,
  writeWorkspaceFile,
} from './src/server/builder.ts';
import * as db from './src/server/db.ts';
import { analyzeMediaAsset, fetchLiveWeather, runLiveInternetResearch } from './src/server/liveIntel.ts';
import { getExternalMcpClientConfigs, testMcpServerConnection } from './src/server/mcpManager.ts';
import {
  buildDesktopArchive,
  buildFullSourceBundle,
  getCliInstallPowerShellScript,
  getSetupPowerShellScript,
} from './src/server/packager.ts';
import {
  buildReleaseManifest,
  getCachedArtifacts,
  resolveSafeBaseUrl,
  type ReleaseArtifact,
} from './src/server/distribution.ts';
import {
  analyzeStaticBinary,
  isForbiddenReverseEngineeringRequest,
  MAX_STATIC_BINARY_BYTES,
} from './src/server/reAnalyzer.ts';
import { registerActivationRoutes } from './src/server/activationRoutes.ts';
import defaultDeviceConnectorService from './src/server/deviceConnector.ts';
import { createDeviceConnectorHub } from './src/server/deviceConnectorWs.ts';
import { registerDeviceConnectorRoutes } from './src/server/deviceConnectorRoutes.ts';
import { registerPluginRoutes } from './src/server/plugins.ts';
import { resolveRequestFirebaseUser, verifyFirebaseIdToken } from './src/server/firebaseAuth.ts';
import { registerOsCouponRoutes } from './src/server/osCoupons.ts';
import {
  getSharedPostgresPool,
  isPostgresCouponDatabaseConfigured,
  registerPostgresOsCouponRoutes,
} from './src/server/osCouponsPostgres.ts';
import { createEcosystemStore } from './src/server/ecosystemService.ts';
import { registerEcosystemRoutes } from './src/server/ecosystemRoutes.ts';
import { createOneKeyService } from './src/server/onekeyService.ts';
import { registerOneKeyRoutes } from './src/server/onekeyRoutes.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const origin = req.headers.origin;
    const isAllowedExplicitOrigin = (value: string): boolean => {
      if (value.startsWith('file://') || value.startsWith('capacitor://')) {
        return true;
      }
      try {
        const parsed = new URL(value);
        return (
          parsed.hostname === 'irnix-shut.onrender.com' ||
          parsed.hostname.endsWith('.onrender.com') ||
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1' ||
          parsed.hostname.endsWith('.run.app')
        );
      } catch {
        return false;
      }
    };

    if (origin && isAllowedExplicitOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else if (!origin) {
      // Native CLI / Android OkHttp / curl requests carry no browser Origin
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, x-irnix-studio-uid, x-irnix-studio-email, x-irnix-device-id, x-irnix-admin-lock-token'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      service: 'irnix-shut-ai',
      version: '2.0.0',
      backendUrl: 'https://irnix-shut.onrender.com',
      storage: db.getDatabaseStorageStatus(),
      postgresConfigured: isPostgresCouponDatabaseConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/auth/session', async (req, res) => {
    const user = await resolveRequestFirebaseUser(req);
    if (!user) {
      res.status(401).json({ authenticated: false, error: 'Sign in with your IRNIX account first.' });
      return;
    }
    res.json({ authenticated: true, user });
  });

  // Protect Studio, AI, Builder, Plugin, and Weather endpoints on remote hosts behind verified Firebase Auth
  app.use('/api', async (req, res, next) => {
    const reqPath = req.path || '/';
    const isPublicEndpoint =
      reqPath === '/health' ||
      reqPath === '/auth/session' ||
      reqPath === '/distribution/config' ||
      reqPath === '/cli-auth/verify' ||
      reqPath.startsWith('/releases/') ||
      reqPath.startsWith('/download/') ||
      reqPath.startsWith('/activation/') ||
      reqPath.startsWith('/connector/') ||
      reqPath.startsWith('/os/coupons') ||
      reqPath.startsWith('/admin/os/coupons') ||
      reqPath.startsWith('/account') ||
      reqPath.startsWith('/entitlements') ||
      reqPath.startsWith('/admin/ecosystem') ||
      reqPath.startsWith('/onekey/phone');

    if (isPublicEndpoint) {
      next();
      return;
    }

    const user = await resolveRequestFirebaseUser(req);
    if (!user) {
      res.status(401).json({
        error: 'Authentication required. Sign in to IRNIX SHUT to access this endpoint.',
      });
      return;
    }
    next();
  });

  app.get('/api/bootstrap', (_req, res) => {
    const settings = db.getSettings();
    const conversations = db.listConversations();
    const activeConvId = conversations[0]?.id;
    const messages = activeConvId ? db.listMessages(activeConvId) : [];
    res.json({
      settings,
      conversations,
      activeMessages: messages,
      memories: db.listMemories(),
      routines: db.listRoutines(),
      auditLogs: db.listAuditLogs(),
      plugins: db.listPlugins(),
      customAgents: db.listCustomAgents(),
      agentRuns: db.listAgentRuns(),
      mcpServers: db.listMcpServers(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get('/api/conversations/:id/messages', (req, res) => {
    res.json({ messages: db.listMessages(req.params.id) });
  });

  app.post('/api/conversations', (req, res) => {
    const { title, agentId, project } = req.body as { title?: string; agentId?: string; project?: string };
    const conv = db.createConversation(title || 'New Conversation', sanitizeAuditAgent(agentId || 'main'), project || 'General');
    res.json({ conversation: conv });
  });

  app.delete('/api/conversations/:id', (req, res) => {
    db.deleteConversation(req.params.id);
    res.json({ ok: true });
  });

  app.delete('/api/conversations', (_req, res) => {
    db.clearAllConversations();
    const fresh = db.createConversation('New Conversation', 'main', 'General');
    res.json({ ok: true, conversation: fresh });
  });

  app.post('/api/ai/chat/stream', async (req, res) => {
    const {
      conversationId,
      prompt,
      preferredAgent,
      attachments,
      enableWebSearch,
      regenerate,
    } = req.body as {
      conversationId: string;
      prompt: string;
      preferredAgent?: string;
      attachments?: AttachmentItem[];
      enableWebSearch?: boolean;
      regenerate?: boolean;
    };

    if (!conversationId || typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'conversationId and prompt are required.' });
      return;
    }
    if (prompt.length > 32000) {
      res.status(400).json({ error: 'Prompt exceeds 32,000 character limit.' });
      return;
    }
    if (attachments && (!Array.isArray(attachments) || attachments.length > 8)) {
      res.status(400).json({ error: 'Attachments must be an array of at most 8 files.' });
      return;
    }

    const reqAbort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        reqAbort.abort();
      }
    });

    const settings = db.getSettings();
    const memories = db.listMemories();
    const decision = routeIntent(prompt, {
      preferredAgent: sanitizeAuditAgent(preferredAgent || settings.defaultAgent),
      emergencyStop: settings.emergencyStop,
    });

    if (regenerate) {
      db.deleteLastAssistantMessage(conversationId);
    } else {
      db.addMessage({
        id: `msg_u_${Date.now()}`,
        conversationId,
        role: 'user',
        content: prompt.trim(),
        agentId: decision.agentId,
        attachments,
        createdAt: new Date().toISOString(),
      });
    }

    if (decision.blockedReason) {
      const blockedMsg = db.addMessage({
        id: `msg_a_${Date.now()}`,
        conversationId,
        role: 'assistant',
        content: decision.blockedReason,
        agentId: decision.agentId,
        createdAt: new Date().toISOString(),
      });
      db.addAuditLog({
        action: 'blocked_command',
        agentId: decision.agentId,
        risk: 'HIGH',
        status: 'blocked',
        detail: decision.blockedReason,
      });
      res.setHeader('Content-Type', 'text/event-stream');
      res.write(`data: ${JSON.stringify({ type: 'meta', decision })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'chunk', text: decision.blockedReason })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'done', message: blockedMsg })}\n\n`);
      res.end();
      return;
    }

    for (const act of decision.plannedActions) {
      db.addAuditLog({
        action: act.toolName,
        agentId: decision.agentId,
        risk: act.risk,
        status: act.status === 'blocked' ? 'emergency_stopped' : act.status === 'approved' ? 'allowed' : 'confirmed',
        detail: act.summary,
      });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.write(`data: ${JSON.stringify({ type: 'meta', decision })}\n\n`);

    const history = db.listMessages(conversationId).slice(0, -1);
    let fullText = '';
    let sources: Array<{ title: string; url: string }> | undefined;

    try {
      for await (const event of streamAiReply({
        prompt: decision.cleanedPrompt || prompt,
        agentId: decision.agentId,
        history,
        attachments,
        memories,
        plannedActions: decision.plannedActions,
        settings,
        enableWebSearch,
        signal: reqAbort.signal,
      })) {
        if (reqAbort.signal.aborted || res.writableEnded) break;
        if (event.type === 'chunk' && event.text) {
          fullText += event.text;
          res.write(`data: ${JSON.stringify({ type: 'chunk', text: event.text })}\n\n`);
        } else if (event.type === 'sources' && event.sources) {
          sources = event.sources;
          res.write(`data: ${JSON.stringify({ type: 'sources', sources })}\n\n`);
        }
      }

      if (reqAbort.signal.aborted || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return;
      }

      const saved = db.addMessage({
        id: `msg_a_${Date.now()}`,
        conversationId,
        role: 'assistant',
        content: fullText || 'Done.',
        agentId: decision.agentId,
        sources,
        actionPlan: decision.plannedActions,
        executionTrace: decision.executionTrace,
        createdAt: new Date().toISOString(),
      });

      res.write(`data: ${JSON.stringify({ type: 'done', message: saved })}\n\n`);
      res.end();
    } catch (err) {
      if (reqAbort.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        if (!res.writableEnded) res.end();
        return;
      }
      const message = err instanceof Error ? err.message : 'AI request failed.';
      if (!res.writableEnded) {
        if (decision.plannedActions.length > 0) {
          const savedActionMsg = db.addMessage({
            id: `msg_a_${Date.now()}`,
            conversationId,
            role: 'assistant',
            content: `Planned action requires review below. (${message})`,
            agentId: decision.agentId,
            actionPlan: decision.plannedActions,
            executionTrace: decision.executionTrace,
            createdAt: new Date().toISOString(),
          });
          res.write(`data: ${JSON.stringify({ type: 'done', message: savedActionMsg })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        }
        res.end();
      }
    }
  });

  app.post('/api/ai/office', async (req, res) => {
    try {
      const { taskType, input, targetLanguage, tone } = req.body as {
        taskType: 'email' | 'document' | 'spreadsheet' | 'presentation' | 'summarize' | 'translate';
        input: string;
        targetLanguage?: string;
        tone?: string;
      };
      const validOfficeTasks = new Set(['email', 'document', 'spreadsheet', 'presentation', 'summarize', 'translate']);
      if (!validOfficeTasks.has(taskType)) {
        res.status(400).json({ error: 'Invalid Office taskType.' });
        return;
      }
      if (!input?.trim()) {
        res.status(400).json({ error: 'Input text is required.' });
        return;
      }
      const settings = db.getSettings();
      const output = await runOfficeTask({ taskType, input, targetLanguage, tone, settings });
      db.addAuditLog({
        action: `office_${taskType}`,
        agentId: 'office',
        risk: 'LOW',
        status: 'allowed',
        detail: `Completed Office ${taskType} task (${input.length} chars input).`,
      });
      res.json({ output });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Office task failed.' });
    }
  });

  app.post('/api/ai/test-connection', async (req, res) => {
    try {
      const override = db.sanitizeSettingsPatch(req.body ?? {});
      const settings = { ...db.getSettings(), ...override };
      const result = await testProviderConnection(settings);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    }
  });

  app.post('/api/actions/resolve', (req, res) => {
    const { actionName, agentId, risk, approved, detail } = req.body as {
      actionName: string;
      agentId: string;
      risk: 'LOW' | 'MEDIUM' | 'HIGH';
      approved: boolean;
      detail: string;
    };
    if (!actionName?.trim() || typeof detail !== 'string' || typeof approved !== 'boolean') {
      res.status(400).json({ error: 'actionName, detail, and approved are required.' });
      return;
    }
    const safeRisk = risk === 'LOW' || risk === 'MEDIUM' || risk === 'HIGH' ? risk : 'MEDIUM';
    const settings = db.getSettings();
    if (settings.emergencyStop) {
      res.status(423).json({ error: 'Emergency Stop is active. Clear it in Security Center first.' });
      return;
    }
    const entry = db.addAuditLog({
      action: actionName.trim().slice(0, 120),
      agentId: sanitizeAuditAgent(agentId),
      risk: safeRisk,
      status: approved ? 'confirmed' : 'rejected',
      detail: detail.slice(0, 500),
    });
    res.json({ audit: entry });
  });

  app.post('/api/memories', (req, res) => {
    const { category, content, pinned } = req.body as {
      category?: string;
      content: string;
      pinned?: boolean;
    };
    if (!content?.trim()) {
      res.status(400).json({ error: 'Memory content is required.' });
      return;
    }
    const normCat = (category || 'fact').trim().toLowerCase();
    const mappedCat: 'preference' | 'project' | 'instruction' | 'fact' =
      normCat === 'preference' || normCat === 'project' || normCat === 'instruction' || normCat === 'fact'
        ? normCat
        : 'fact';
    const memory = db.addMemory(mappedCat, content.trim(), Boolean(pinned));
    res.json({ memory });
  });

  app.delete('/api/memories/:id', (req, res) => {
    db.deleteMemory(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/routines', (req, res) => {
    const body = req.body as {
      id?: string;
      name: string;
      triggerType: 'startup' | 'schedule' | 'voice_phrase' | 'manual';
      triggerValue: string;
      steps: string[];
      enabled?: boolean;
    };
    const check = validateRoutineInput(body);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    const routine = db.saveRoutine({
      id: body.id,
      name: body.name.trim(),
      triggerType: body.triggerType,
      triggerValue: body.triggerValue.trim(),
      steps: body.steps.map((s) => s.trim()).filter(Boolean),
      risk: check.risk,
      enabled: body.enabled ?? true,
    });
    res.json({ routine });
  });

  app.post('/api/routines/:id/run', (req, res) => {
    const routines = db.listRoutines();
    const target = routines.find((r) => r.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Routine not found.' });
      return;
    }
    const settings = db.getSettings();
    if (settings.emergencyStop) {
      res.status(423).json({ error: 'Emergency Stop is active.' });
      return;
    }
    const updated = db.saveRoutine({ ...target, lastRunAt: new Date().toISOString() });
    db.addAuditLog({
      action: `routine_${target.name}`,
      agentId: 'windows',
      risk: target.risk,
      status: 'confirmed',
      detail: `Executed routine "${target.name}" (${target.steps.length} steps).`,
    });
    res.json({ routine: updated, auditLogs: db.listAuditLogs() });
  });

  app.delete('/api/routines/:id', (req, res) => {
    db.deleteRoutine(req.params.id);
    res.json({ ok: true });
  });

  registerPluginRoutes(app);

  app.patch('/api/settings', (req, res) => {
    try {
      const cleanPatch = db.sanitizeSettingsPatch(req.body);
      const updated = db.saveSettings(cleanPatch);
      res.json({ settings: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings update.' });
    }
  });

  app.post('/api/settings/reset', (_req, res) => {
    res.json({ settings: db.resetSettings() });
  });

  app.get('/api/system/telemetry', (_req, res) => {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const cpus = os.cpus();
    const load = os.loadavg();
    res.json({
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      cpuModel: cpus[0]?.model || 'Server CPU',
      cpuCores: cpus.length,
      loadAvg1m: Number(load[0]?.toFixed(2) || 0),
      totalRamGb: Number((totalMem / 1024 ** 3).toFixed(2)),
      usedRamGb: Number(((totalMem - freeMem) / 1024 ** 3).toFixed(2)),
      ramPercent: Math.round(((totalMem - freeMem) / totalMem) * 100),
      uptimeMinutes: Math.round(os.uptime() / 60),
    });
  });

  app.get('/api/download/windows-installer', async (_req, res) => {
    try {
      const buf = await buildDesktopArchive('installer');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="IRNIX-SHUT-Windows-Setup-2.0.0.zip"');
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Packaging failed.' });
    }
  });

  app.get('/api/download/windows-portable', async (_req, res) => {
    try {
      const buf = await buildDesktopArchive('portable');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="IRNIX-SHUT-Windows-Portable-2.0.0.zip"');
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Packaging failed.' });
    }
  });

  app.get('/api/download/setup-script', (_req, res) => {
    const buf = getSetupPowerShellScript();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="IRNIX-SHUT-Setup.ps1"');
    res.send(buf);
  });

  app.get('/api/download/cli-setup-script', (_req, res) => {
    try {
      const buf = getCliInstallPowerShellScript();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="IRNIX-SHUT-CLI-Install.ps1"');
      res.send(buf);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'CLI setup script not found.' });
    }
  });

  app.get('/api/download/source-zip', async (_req, res) => {
    try {
      const buf = await buildFullSourceBundle();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="IRNIX-SHUT-Source.zip"');
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Source archive packaging failed.' });
    }
  });

  /* -------- GLOBAL ONE-COMMAND DISTRIBUTION & RELEASE MANIFESTS -------- */
  app.get('/install.ps1', async (req, res) => {
    try {
      const baseUrl = resolveSafeBaseUrl(req);
      const map = await getCachedArtifacts(baseUrl);
      const script = map.get('install-script');
      if (!script) throw new Error('Install script unavailable.');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline; filename="install.ps1"');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(script.buffer);
    } catch (err) {
      res.status(500).send(`# IRNIX SHUT install script error: ${err instanceof Error ? err.message : 'Failed'}`);
    }
  });

  app.get(['/api/releases/latest', '/api/releases/manifest.json'], async (req, res) => {
    try {
      const baseUrl = resolveSafeBaseUrl(req);
      const manifest = await buildReleaseManifest(baseUrl);
      res.setHeader('Cache-Control', 'no-store');
      res.json(manifest);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate release manifest.' });
    }
  });

  app.get('/api/releases/SHA256SUMS.txt', async (req, res) => {
    try {
      const baseUrl = resolveSafeBaseUrl(req);
      const manifest = await buildReleaseManifest(baseUrl);
      const lines = manifest.artifacts.map((a) => `${a.sha256}  ${a.filename}`);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(`${lines.join('\n')}\n`);
    } catch (err) {
      res.status(500).send('Failed to generate SHA256SUMS.txt');
    }
  });

  app.get('/api/releases/download/:artifactId.sha256', async (req, res) => {
    try {
      const id = req.params.artifactId as ReleaseArtifact['id'];
      const baseUrl = resolveSafeBaseUrl(req);
      const map = await getCachedArtifacts(baseUrl);
      const item = map.get(id);
      if (!item) {
        res.status(404).send('Release artifact not found.');
        return;
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(`${item.sha256}  ${item.filename}\n`);
    } catch (err) {
      res.status(500).send('Failed to compute checksum.');
    }
  });

  app.get('/api/releases/download/:artifactId', async (req, res) => {
    try {
      const id = req.params.artifactId as ReleaseArtifact['id'];
      const baseUrl = resolveSafeBaseUrl(req);
      const map = await getCachedArtifacts(baseUrl);
      const item = map.get(id);
      if (!item) {
        res.status(404).json({ error: 'Unknown release artifact ID.' });
        return;
      }
      res.setHeader('Content-Type', item.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${item.filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Checksum-Sha256', item.sha256);
      res.setHeader('Content-Length', String(item.buffer.length));
      res.send(item.buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Download failed.' });
    }
  });

  /* -------- CLI FIREBASE AUTH VERIFICATION & UNIFIED CORE CHAT -------- */
  app.post('/api/cli-auth/verify', async (req, res) => {
    try {
      const { idToken } = req.body as { idToken?: string };
      if (!idToken || typeof idToken !== 'string' || idToken.length < 40) {
        res.status(400).json({ error: 'Valid Firebase ID token is required.' });
        return;
      }
      const user = await verifyFirebaseIdToken(idToken, { skipCache: true });
      if (!user?.email) {
        res.status(401).json({ error: 'Firebase ID token rejected.' });
        return;
      }
      res.json({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0],
        emailVerified: Boolean(user.emailVerified),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Verification failed.' });
    }
  });

  app.post('/api/cli/chat', async (req, res) => {
    try {
      const { prompt, preferredAgent, model, thinkingLevel } = req.body as {
        prompt?: string;
        preferredAgent?: string;
        model?: string;
        thinkingLevel?: string;
      };
      if (!prompt?.trim()) {
        res.status(400).json({ error: 'prompt is required.' });
        return;
      }
      const baseSettings = db.getSettings();
      const normThinking = thinkingLevel?.toUpperCase();
      const settings = {
        ...baseSettings,
        model: model ? resolveGeminiModel(model) : baseSettings.model,
        thinkingLevel:
          normThinking === 'LOW' || normThinking === 'MEDIUM' || normThinking === 'HIGH'
            ? normThinking
            : baseSettings.thinkingLevel,
      };
      const memories = db.listMemories();
      const decision = routeIntent(prompt.trim(), {
        preferredAgent: sanitizeAuditAgent(preferredAgent || settings.defaultAgent),
        emergencyStop: settings.emergencyStop,
      });

      if (decision.blockedReason) {
        db.addAuditLog({
          action: 'cli_blocked_command',
          agentId: decision.agentId,
          risk: 'HIGH',
          status: 'blocked',
          detail: decision.blockedReason,
        });
        res.json({
          agentId: decision.agentId,
          blockedReason: decision.blockedReason,
          plannedActions: decision.plannedActions,
          reply: '',
        });
        return;
      }

      for (const act of decision.plannedActions) {
        db.addAuditLog({
          action: `cli_${act.toolName}`,
          agentId: decision.agentId,
          risk: act.risk,
          status: act.status === 'blocked' ? 'emergency_stopped' : act.status === 'approved' ? 'allowed' : 'confirmed',
          detail: act.summary,
        });
      }

      const cliAbort = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) cliAbort.abort();
      });

      let reply = '';
      let sources: Array<{ title: string; url: string }> = [];
      for await (const ev of streamAiReply({
        prompt: decision.cleanedPrompt || prompt.trim(),
        agentId: decision.agentId,
        history: [],
        memories,
        plannedActions: decision.plannedActions,
        settings,
        signal: cliAbort.signal,
      })) {
        if (ev.type === 'chunk' && ev.text) reply += ev.text;
        if (ev.type === 'sources' && ev.sources) sources = ev.sources;
      }

      res.json({
        agentId: decision.agentId,
        plannedActions: decision.plannedActions,
        reply: reply || 'Done.',
        sources,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'IRNIX CORE CLI chat error.' });
    }
  });

  /* -------- AGENT FACTORY & WORKFLOW ORCHESTRATION -------- */
  app.get('/api/custom-agents', (_req, res) => {
    res.json({ agents: db.listCustomAgents(), runs: db.listAgentRuns() });
  });

  app.post('/api/custom-agents/generate', async (req, res) => {
    try {
      const { prompt } = req.body as { prompt: string };
      const agent = await generateAgentFromDescription(prompt || '');
      res.json({ agent });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create agent.' });
    }
  });

  app.post('/api/custom-agents', (req, res) => {
    const body = req.body as Partial<CustomAgent>;
    if (!body.name?.trim()) {
      res.status(400).json({ error: 'Agent name is required.' });
      return;
    }
    const saved = db.saveCustomAgent({
      id: body.id,
      name: body.name.trim(),
      role: body.role?.trim() || 'Custom Specialist',
      description: body.description?.trim() || '',
      instructions: body.instructions?.trim() || 'Execute assigned tasks safely.',
      tools: Array.isArray(body.tools) ? body.tools : ['chat:stream'],
      triggers: Array.isArray(body.triggers) ? body.triggers : ['manual'],
      permissions: Array.isArray(body.permissions) ? body.permissions : ['workspace:read'],
      riskLevel: body.riskLevel || 'LOW',
      status: body.status || 'active',
      source: body.source || 'factory',
      trusted: body.trusted ?? true,
      workflowSteps: Array.isArray(body.workflowSteps) ? body.workflowSteps : ['Analyze', 'Execute', 'Verify'],
      createdAt: body.createdAt,
    });
    res.json({ agent: saved });
  });

  app.post('/api/custom-agents/import', (req, res) => {
    const body = req.body as { agentJson?: Partial<CustomAgent>; trustConfirmed?: boolean };
    if (!body.agentJson || !body.agentJson.name) {
      res.status(400).json({ error: 'Valid agent JSON payload with name is required.' });
      return;
    }
    const audit = auditImportedAgentPermissions(body.agentJson);
    const saved = db.saveCustomAgent({
      name: String(body.agentJson.name).slice(0, 80),
      role: String(body.agentJson.role || 'Imported Agent').slice(0, 60),
      description: String(body.agentJson.description || 'Imported custom agent').slice(0, 300),
      instructions: String(body.agentJson.instructions || 'Review before running.'),
      tools: Array.isArray(body.agentJson.tools) ? body.agentJson.tools.map(String) : [],
      triggers: Array.isArray(body.agentJson.triggers) ? body.agentJson.triggers.map(String) : ['manual'],
      permissions: Array.isArray(body.agentJson.permissions) ? body.agentJson.permissions.map(String) : [],
      riskLevel: audit.recommendedRisk,
      status: body.trustConfirmed ? 'active' : 'paused',
      source: 'imported',
      trusted: Boolean(body.trustConfirmed),
      workflowSteps: Array.isArray(body.agentJson.workflowSteps)
        ? body.agentJson.workflowSteps.map(String)
        : ['Inspect permissions', 'Execute workflow'],
    });
    res.json({ agent: saved, audit });
  });

  app.delete('/api/custom-agents/:id', (req, res) => {
    db.deleteCustomAgent(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/agent-runs', async (req, res) => {
    try {
      const { agentId, prompt } = req.body as { agentId?: string; prompt: string };
      if (!prompt?.trim()) {
        res.status(400).json({ error: 'Task prompt is required.' });
        return;
      }
      const customAgent = agentId ? db.listCustomAgents().find((a) => a.id === agentId) : undefined;
      if (customAgent && (!customAgent.trusted || customAgent.status === 'paused')) {
        res.status(403).json({
          error: `Agent "${customAgent.name}" is ${!customAgent.trusted ? 'untrusted' : 'paused'}. Review & activate it before running.`,
        });
        return;
      }
      const run = await runOrchestratedWorkflow({
        agentId: customAgent?.id || agentId || 'main',
        agentName: customAgent?.name || 'IRNIX Core Multi-Agent Orchestrator',
        prompt: prompt.trim(),
        customAgent,
      });
      res.json({ run });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Workflow run failed.' });
    }
  });

  app.post('/api/agent-runs/:id/cancel', (req, res) => {
    const ok = cancelAgentRun(req.params.id);
    res.json({ ok, runs: db.listAgentRuns() });
  });

  /* -------- CODER & ISOLATED PROJECT BUILDER -------- */
  app.get('/api/builder/projects', (_req, res) => {
    res.json({ projects: listWorkspaceProjects() });
  });

  app.post('/api/builder/projects/generate', async (req, res) => {
    try {
      const { name, template, prompt } = req.body as {
        name: string;
        template: 'react-web' | 'node-api' | 'windows-cli' | 'static-landing';
        prompt: string;
      };
      if (!name?.trim() || !prompt?.trim()) {
        res.status(400).json({ error: 'Project name and specification prompt are required.' });
        return;
      }
      const project = await generateWorkspaceProject({
        name: name.trim(),
        template: template || 'node-api',
        prompt: prompt.trim(),
      });
      db.addAuditLog({
        action: 'builder_generate_project',
        agentId: 'coding',
        risk: 'LOW',
        status: 'allowed',
        detail: `Generated workspace "${project.id}" (${project.files.length} files).`,
      });
      res.json({ project });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Project generation failed.' });
    }
  });

  app.get('/api/builder/projects/:id', (req, res) => {
    try {
      res.json({ project: readWorkspaceProject(req.params.id) });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Project not found.' });
    }
  });

  app.post('/api/builder/projects/:id/files', (req, res) => {
    try {
      const { path: relPath, content } = req.body as { path: string; content: string };
      if (!relPath) {
        res.status(400).json({ error: 'File path is required.' });
        return;
      }
      writeWorkspaceFile(req.params.id, relPath, content ?? '');
      res.json({ project: readWorkspaceProject(req.params.id) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to write file.' });
    }
  });

  app.post('/api/builder/projects/:id/validate', async (req, res) => {
    try {
      const { userConfirmed } = req.body as { userConfirmed: boolean };
      const result = await validateWorkspaceProject(req.params.id, Boolean(userConfirmed));
      db.addAuditLog({
        action: 'builder_validate_project',
        agentId: 'coding',
        risk: 'MEDIUM',
        status: 'confirmed',
        detail: `Ran syntax & test validation on "${req.params.id}" (${result.ok ? 'PASSED' : 'ISSUES'}).`,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Validation failed.' });
    }
  });

  app.get('/api/builder/projects/:id/export', async (req, res) => {
    try {
      const buf = await exportWorkspaceZip(req.params.id);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${req.params.id}.zip"`);
      res.send(buf);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Export failed.' });
    }
  });

  /* -------- LIVE WEATHER, INTERNET RESEARCH & MEDIA -------- */
  app.get('/api/intel/weather', async (req, res) => {
    try {
      const rawLat = typeof req.query.lat === 'string' ? req.query.lat.trim() : '';
      const rawLon = typeof req.query.lon === 'string' ? req.query.lon.trim() : '';
      if (rawLat !== '' || rawLon !== '') {
        const lat = Number(rawLat);
        const lon = Number(rawLon);
        if (!rawLat || !rawLon || !Number.isFinite(lat) || !Number.isFinite(lon)) {
          res.status(400).json({ error: 'Both numeric lat and lon query parameters are required.' });
          return;
        }
        const report = await fetchLiveWeather({ lat, lon });
        res.json({ report });
        return;
      }
      const city = String(req.query.city || 'London');
      const report = await fetchLiveWeather({ city });
      res.json({ report });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Weather lookup failed.' });
    }
  });

  app.post('/api/intel/research', async (req, res) => {
    try {
      const { query } = req.body as { query: string };
      if (!query?.trim()) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }
      const result = await runLiveInternetResearch(query.trim());
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Live research failed.' });
    }
  });

  app.post('/api/intel/media', async (req, res) => {
    try {
      const body = req.body as {
        mode: 'vision' | 'ocr' | 'audio' | 'document';
        mimeType: string;
        dataBase64?: string;
        textContent?: string;
        prompt: string;
      };
      const result = await analyzeMediaAsset(body);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Media analysis failed.' });
    }
  });

  /* -------- AUTHORIZED STATIC BINARY / CODE ANALYZER -------- */
  app.post('/api/re/analyze', (req, res) => {
    try {
      const { fileName, dataBase64, textContent, prompt } = req.body as {
        fileName: string;
        dataBase64?: string;
        textContent?: string;
        prompt?: string;
      };
      const policyErr = isForbiddenReverseEngineeringRequest(`${fileName || ''} ${prompt || ''}`);
      if (policyErr) {
        res.status(403).json({ error: policyErr });
        return;
      }
      if (!fileName || (!dataBase64 && typeof textContent !== 'string')) {
        res.status(400).json({ error: 'fileName and file contents are required.' });
        return;
      }
      const buffer = dataBase64
        ? Buffer.from(dataBase64, 'base64')
        : Buffer.from(textContent || '', 'utf8');
      if (buffer.length > MAX_STATIC_BINARY_BYTES) {
        res.status(400).json({ error: `Binary payload exceeds ${MAX_STATIC_BINARY_BYTES} byte limit.` });
        return;
      }
      const report = analyzeStaticBinary(fileName, buffer);
      db.addAuditLog({
        action: 'static_binary_inspect',
        agentId: 'coding',
        risk: 'LOW',
        status: 'allowed',
        detail: `Static header/entropy/string analysis on "${fileName}" (${report.format}, ${report.sizeBytes} bytes).`,
      });
      res.json({ report });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Static binary inspection failed.' });
    }
  });

  /* -------- MCP MANAGER -------- */
  app.get('/api/mcp/servers', (_req, res) => {
    res.json({ servers: db.listMcpServers(), externalConfigs: getExternalMcpClientConfigs() });
  });

  app.post('/api/mcp/servers', (req, res) => {
    const body = req.body as Partial<McpServerConfig>;
    if (!body.name?.trim() || !body.commandOrUrl?.trim()) {
      res.status(400).json({ error: 'Server name and command or URL are required.' });
      return;
    }
    const transport = body.transport || 'stdio';
    if (transport !== 'stdio' && transport !== 'http' && transport !== 'sse') {
      res.status(400).json({ error: 'MCP transport must be stdio, http, or sse.' });
      return;
    }
    const saved = db.saveMcpServer({
      id: body.id,
      name: body.name.trim(),
      transport,
      commandOrUrl: body.commandOrUrl.trim(),
      args: Array.isArray(body.args) ? body.args.map(String) : [],
      enabled: Boolean(body.enabled),
      trusted: Boolean(body.trusted),
      tools: Array.isArray(body.tools) ? body.tools : [],
      lastStatus: body.lastStatus || 'untested',
      lastCheckedAt: body.lastCheckedAt || null,
      lastMessage: body.lastMessage || 'Not tested yet.',
    });
    res.json({ server: saved });
  });

  app.post('/api/mcp/servers/:id/test', async (req, res) => {
    try {
      const target = db.listMcpServers().find((s) => s.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'MCP server not found.' });
        return;
      }
      const updated = await testMcpServerConnection(target);
      res.json({ server: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'MCP test failed.' });
    }
  });

  app.delete('/api/mcp/servers/:id', (req, res) => {
    db.deleteMcpServer(req.params.id);
    res.json({ ok: true });
  });

  /* -------- ONE-TIME PC ACTIVATION & OS/ONEKEY COUPONS -------- */
  registerActivationRoutes(app);
  if (isPostgresCouponDatabaseConfigured()) {
    registerPostgresOsCouponRoutes(app);
  } else {
    registerOsCouponRoutes(app, db.getDb());
  }

  /* -------- IRNIX DEVICE CONNECTOR (CAPITAL <-> RIVALRI) & ONEKEY PHONE GATEWAY -------- */
  const deviceConnectorHub = createDeviceConnectorHub(defaultDeviceConnectorService);
  registerDeviceConnectorRoutes(app, defaultDeviceConnectorService, deviceConnectorHub);

  /* -------- UNIFIED ECOSYSTEM ACCOUNTS, ENTITLEMENTS, DOWNLOADS, CATALOG & ADMIN -------- */
  const ecosystemPgPool = isPostgresCouponDatabaseConfigured() ? getSharedPostgresPool() : null;
  const ecosystemStore = createEcosystemStore({
    sqliteDb: db.getDb(),
    pgPool: ecosystemPgPool,
    getDistributionConfig: () => defaultDeviceConnectorService.getDistributionConfig(),
    saveDistributionConfig: (patch, updatedBy) => defaultDeviceConnectorService.saveDistributionConfig(patch, updatedBy),
    listDevicesStats: () => {
      const rows = db.getDb().prepare('SELECT online FROM connector_devices').all() as Array<{ online: number }>;
      return {
        total: rows.length,
        online: rows.filter((r) => Boolean(r.online)).length,
      };
    },
  });
  registerEcosystemRoutes(app, ecosystemStore, {
    pgPool: ecosystemPgPool,
    listPairedDevicesForUser: (uid) => defaultDeviceConnectorService.listPairedDevices(uid),
  });

  const onekeyService = createOneKeyService({
    sqliteDb: db.getDb(),
    pgPool: ecosystemPgPool,
    hasActiveOneKeyEntitlement: async (uid, email) => {
      const entitlements = await ecosystemStore.getUserEntitlements(uid, email);
      return entitlements.some((e) => (e.productId === 'onekey' || String(e.productId) === 'all') && e.status === 'active');
    },
  });
  registerOneKeyRoutes(app, onekeyService);

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Unknown API endpoint.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  deviceConnectorHub.attachUpgrade(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`IRNIX Ecosystem server (CAPITAL + RIVALRI Relay) listening on http://localhost:${PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[IRNIX] Received ${signal}. Shutting down gracefully...`);
    try {
      deviceConnectorHub.closeAll();
    } catch {}
    if (ecosystemPgPool) {
      try {
        await ecosystemPgPool.end();
      } catch {}
    }
    httpServer.close(() => {
      console.log('[IRNIX] HTTP server closed.');
      process.exit(0);
    });
    setTimeout(() => {
      process.exit(0);
    }, 5000);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startServer();

