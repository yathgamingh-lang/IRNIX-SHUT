import type { Express, Request, Response } from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { formatGeminiError, resolveGeminiModel } from './ai.ts';
import { extractBearerToken, sendNoStore } from './osCoupons.ts';
import { resolveRequestFirebaseUser, verifyFirebaseIdToken, type VerifiedFirebaseUser } from './firebaseAuth.ts';
import type { createOneKeyService } from './onekeyService.ts';

export interface OneKeyRouteDeps {
  verifyFirebaseToken?: (token: string) => Promise<VerifiedFirebaseUser | null>;
  generateAiReply?: (params: { prompt: string; mode: 'god_mob' | 'portable'; historyText: string }) => Promise<{
    reply: string;
    model: string;
    intentAction?: {
      type: 'navigate' | 'open_feature' | 'confirm_external_link' | 'check_status';
      target: string;
      label: string;
      requiresConfirmation: boolean;
    } | null;
  }>;
}

function detectPortableIntent(prompt: string): {
  type: 'navigate' | 'open_feature' | 'confirm_external_link' | 'check_status';
  target: string;
  label: string;
  requiresConfirmation: boolean;
} | null {
  const lower = prompt.toLowerCase();
  if (/\b(status|health|activation status|is onekey active)\b/.test(lower)) {
    return { type: 'check_status', target: 'status', label: 'Check ONEKEY Status', requiresConfirmation: false };
  }
  if (/\b(beato|usb|webusb|connect device|device tab)\b/.test(lower)) {
    return { type: 'navigate', target: 'device', label: 'Open Device & WebUSB Panel', requiresConfirmation: false };
  }
  if (/\b(security|session|revoke|lock|audit)\b/.test(lower)) {
    return { type: 'navigate', target: 'security', label: 'Open Security Console', requiresConfirmation: false };
  }
  if (/\b(camera|mic|microphone|location|battery|clipboard|notification|calendar|contacts|share)\b/.test(lower)) {
    const match = lower.match(/\b(camera|mic|microphone|location|battery|clipboard|notification|calendar|contacts|share)\b/);
    return {
      type: 'open_feature',
      target: match?.[1] || 'battery',
      label: `Open ${match?.[1] || 'Phone'} Capability`,
      requiresConfirmation: false,
    };
  }
  if (/\b(open|launch)\s+(https?:\/\/|youtube|whatsapp|gmail|maps|calendar)\b/.test(lower)) {
    return {
      type: 'confirm_external_link',
      target: prompt.trim(),
      label: 'Confirm External Link / Android Intent',
      requiresConfirmation: true,
    };
  }
  return null;
}

async function defaultGenerateOneKeyAi(params: {
  prompt: string;
  mode: 'god_mob' | 'portable';
  historyText: string;
}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  const ai = new GoogleGenAI({ apiKey });
  // Use public Gemini Developer API model IDs. The former IRNIX-branded
  // "gemini-4-hydrogen" alias is not a dependable public model identifier.
  const candidateModels = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
  const systemInstruction =
    params.mode === 'portable'
      ? 'You are IRNIX Portable AI inside IRNIX SHUT ONEKEY. Respond concisely in 1-4 sentences suited for mobile voice/text readout. Never claim to perform OS-level privileged actions outside Web/PWA APIs; explain safe confirmation steps clearly.'
      : 'You are IRNIX ONEKEY Command AI inside GOD MOB AREA. Assist cleanly with device diagnostics, security posture, WebUSB BeatO Curve onboarding, and productivity tasks. Be concise, factual, and never fabricate hardware telemetry.';

  const contents = params.historyText
    ? `Recent ONEKEY conversation:\n${params.historyText}\n\nUser request:\n${params.prompt}`
    : params.prompt;

  let reply = '';
  let model = candidateModels[0];
  let lastError: unknown;
  for (const candidate of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model: candidate,
        contents,
        config: {
          systemInstruction,
          ...(candidate === 'gemini-3.8-flash'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });
      reply = (response.text || '').trim();
      model = candidate;
      if (reply) break;
      lastError = new Error('Gemini returned an empty response.');
    } catch (error) {
      lastError = error;
    }
  }
  if (!reply) throw lastError || new Error('No configured Gemini model returned a response.');

  const intentAction = detectPortableIntent(params.prompt);
  return {
    reply,
    model,
    intentAction,
  };
}

export function registerOneKeyRoutes(
  app: Express,
  service: ReturnType<typeof createOneKeyService>,
  deps: OneKeyRouteDeps = {}
): void {
  const verifyToken = deps.verifyFirebaseToken;
  const generateAi = deps.generateAiReply || defaultGenerateOneKeyAi;

  async function requireAuth(req: Request, res: Response): Promise<VerifiedFirebaseUser | null> {
    if (verifyToken) {
      const token = extractBearerToken(req);
      if (!token) {
        sendNoStore(res);
        res.status(401).json({ error: 'Sign in with your IRNIX Firebase account first.' });
        return null;
      }
      const user = await verifyToken(token);
      if (!user?.uid) {
        sendNoStore(res);
        res.status(401).json({ error: 'Invalid or expired authentication token.' });
        return null;
      }
      return user;
    }

    const user = await resolveRequestFirebaseUser(req);
    if (!user?.uid) {
      sendNoStore(res);
      res.status(401).json({ error: 'Sign in with your IRNIX Firebase account first.' });
      return null;
    }
    return user;
  }

  async function requireActivatedUser(req: Request, res: Response) {
    const user = await requireAuth(req, res);
    if (!user) return null;
    const status = await service.getStatus(user.uid, user.email || '');
    if (!status.activated) {
      sendNoStore(res);
      res.status(403).json({
        error: 'ONEKEY activation required. Redeem a valid ONEKEY promo code first.',
        activated: false,
      });
      return null;
    }
    return { user, status };
  }

  app.get('/api/onekey/status', async (req, res) => {
    sendNoStore(res);
    const user = await requireAuth(req, res);
    if (!user) return;
    try {
      const status = await service.getStatus(user.uid, user.email || '');
      res.json(status);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to check ONEKEY status.' });
    }
  });

  app.get('/api/onekey/devices', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    try {
      const [devices, history] = await Promise.all([
        service.listDevices(ctx.user.uid),
        service.listConnectionHistory(ctx.user.uid, 40),
      ]);
      res.json({ devices, history, sessionLocked: ctx.status.sessionLocked });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load devices.' });
    }
  });

  app.post('/api/onekey/devices/register', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as {
      label?: string;
      deviceKind?: 'beato_curve' | 'webusb' | 'rivalri_phone' | 'browser';
      vendorId?: number | null;
      productId?: number | null;
      manufacturer?: string;
      productName?: string;
      serialNumber?: string;
      lockOnDisconnect?: boolean;
    };
    try {
      const device = await service.registerWebDevice(ctx.user.uid, body, String(req.ip || ''));
      res.status(201).json({ device });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Device registration failed.' });
    }
  });

  app.post('/api/onekey/devices/pair', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    const code = typeof req.body?.pairingCode === 'string' ? req.body.pairingCode : '';
    if (!code.trim()) {
      res.status(400).json({ error: 'Pairing code is required.' });
      return;
    }
    const device = await service.pairDeviceByCode(ctx.user.uid, code, String(req.ip || ''));
    if (!device) {
      res.status(404).json({ error: 'No active device matched that pairing code.' });
      return;
    }
    res.json({ device });
  });

  app.post('/api/onekey/devices/:id/disconnect', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    const device = await service.disconnectDevice(ctx.user.uid, String(req.params.id || ''), String(req.ip || ''));
    if (!device) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    res.json({ device, sessionLocked: device.sessionLocked });
  });

  app.post('/api/onekey/devices/:id/reconnect', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    const device = await service.reconnectDevice(ctx.user.uid, String(req.params.id || ''), String(req.ip || ''));
    if (!device) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    res.json({ device, sessionLocked: false });
  });

  app.patch('/api/onekey/devices/:id/policy', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    const lockOnDisconnect = Boolean(req.body?.lockOnDisconnect);
    const device = await service.updateDeviceLockPolicy(ctx.user.uid, String(req.params.id || ''), lockOnDisconnect);
    if (!device) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    res.json({ device });
  });

  app.post('/api/onekey/devices/:id/revoke', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    const ok = await service.revokeDevice(ctx.user.uid, String(req.params.id || ''), String(req.ip || ''));
    if (!ok) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/onekey/security', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    try {
      const [devices, connectionHistory, securityEvents] = await Promise.all([
        service.listDevices(ctx.user.uid),
        service.listConnectionHistory(ctx.user.uid, 40),
        service.listSecurityEvents(ctx.user.uid, 40),
      ]);
      res.json({
        account: {
          uid: ctx.user.uid,
          email: ctx.user.email,
          emailVerified: Boolean(ctx.user.emailVerified),
          activationSource: ctx.status.activationSource,
          sessionLocked: ctx.status.sessionLocked,
          lockedReason: ctx.status.lockedReason,
        },
        devices,
        connectionHistory,
        securityEvents,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to load security console.' });
    }
  });

  app.get('/api/onekey/permissions', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    const permissions = await service.getFeaturePermissions(ctx.user.uid);
    res.json({ permissions });
  });

  app.put('/api/onekey/permissions', async (req, res) => {
    sendNoStore(res);
    const ctx = await requireActivatedUser(req, res);
    if (!ctx) return;
    const patch = (req.body?.permissions || req.body || {}) as Record<
      string,
      { enabled: boolean; permissionState?: string }
    >;
    const normalizedPatch: Record<string, { enabled: boolean; permissionState?: string; updatedAt: string }> = {};
    const now = new Date().toISOString();
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && 'enabled' in v) {
        normalizedPatch[k] = {
          enabled: Boolean(v.enabled),
          permissionState: typeof v.permissionState === 'string' ? v.permissionState : undefined,
          updatedAt: now,
        };
      }
    }
    const permissions = await service.saveFeaturePermissions(ctx.user.uid, normalizedPatch);
    res.json({ permissions });
  });

  app.get('/api/onekey/assistant/history', async (req, res) => {
    sendNoStore(res);
    const user = await requireAuth(req, res);
    if (!user) return;
    const mode = req.query.mode === 'portable' ? 'portable' : 'god_mob';
    if (mode === 'god_mob') {
      const status = await service.getStatus(user.uid, user.email || '');
      if (!status.activated) {
        res.status(403).json({ error: 'ONEKEY activation required.' });
        return;
      }
    }
    const history = await service.listAiHistory(user.uid, mode, 40);
    res.json({ history });
  });

  app.delete('/api/onekey/assistant/history', async (req, res) => {
    sendNoStore(res);
    const user = await requireAuth(req, res);
    if (!user) return;
    const mode = req.query.mode === 'portable' ? 'portable' : 'god_mob';
    await service.clearAiHistory(user.uid, mode);
    res.json({ ok: true });
  });

  app.post('/api/onekey/assistant', async (req, res) => {
    sendNoStore(res);
    const user = await requireAuth(req, res);
    if (!user) return;
    const mode: 'god_mob' | 'portable' = req.body?.mode === 'portable' ? 'portable' : 'god_mob';
    if (mode === 'god_mob') {
      const status = await service.getStatus(user.uid, user.email || '');
      if (!status.activated) {
        res.status(403).json({ error: 'ONEKEY activation required for GOD MOB AREA AI.' });
        return;
      }
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt || prompt.length > 8000) {
      res.status(400).json({ error: 'Prompt must be between 1 and 8000 characters.' });
      return;
    }

    try {
      const recent = await service.listAiHistory(user.uid, mode, 8);
      const historyText = recent.map((m) => `${m.role === 'user' ? 'User' : 'IRNIX'}: ${m.content}`).join('\n');
      await service.appendAiHistory(user.uid, mode, 'user', prompt);
      const aiResult = await generateAi({ prompt, mode, historyText });
      const actionJson = aiResult.intentAction ? JSON.stringify(aiResult.intentAction) : null;
      const assistantRecord = await service.appendAiHistory(user.uid, mode, 'assistant', aiResult.reply, actionJson);
      res.json({
        ok: true,
        reply: aiResult.reply,
        model: aiResult.model,
        intentAction: aiResult.intentAction || null,
        message: assistantRecord,
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(503).json({ error: formatted });
    }
  });
}
