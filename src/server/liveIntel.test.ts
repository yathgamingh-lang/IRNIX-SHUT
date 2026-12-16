import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';
import WebSocket from 'ws';
import { initDbSchema } from './db.ts';
import { createDeviceConnectorService } from './deviceConnector.ts';
import { registerDeviceConnectorRoutes } from './deviceConnectorRoutes.ts';
import { createDeviceConnectorHub } from './deviceConnectorWs.ts';
import {
  clearFirebaseTokenCache,
  isLoopbackRequest,
  resolveRequestFirebaseUser,
  verifyFirebaseIdToken,
} from './firebaseAuth.ts';
import { clearWeatherCache, fetchLiveWeather, normalizeWeatherInput } from './liveIntel.ts';

test('normalizeWeatherInput validates city names and GPS coordinates strictly', () => {
  assert.deepEqual(normalizeWeatherInput(' Tokyo '), { mode: 'city', city: 'Tokyo' });
  assert.deepEqual(normalizeWeatherInput({ city: 'London' }), { mode: 'city', city: 'London' });
  assert.deepEqual(normalizeWeatherInput({ lat: 35.6762, lon: 139.6503 }), {
    mode: 'coords',
    lat: 35.6762,
    lon: 139.6503,
  });

  assert.throws(() => normalizeWeatherInput('   '), /Enter a city/i);
  assert.throws(() => normalizeWeatherInput({}), /city name or valid GPS/i);
  assert.throws(() => normalizeWeatherInput({ lat: Number.NaN, lon: 10 }), /Invalid latitude/i);
  assert.throws(() => normalizeWeatherInput({ lat: 95, lon: 10 }), /geographic bounds/i);
  assert.throws(() => normalizeWeatherInput({ lat: 10, lon: -190 }), /geographic bounds/i);
});

test('fetchLiveWeather resolves GPS coordinates, reverse-geocodes, and caches results', async () => {
  clearWeatherCache();
  const originalFetch = globalThis.fetch;
  let forecastCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('bigdatacloud.net')) {
      return new Response(
        JSON.stringify({ city: 'Shibuya', countryName: 'Japan' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('api.open-meteo.com/v1/forecast')) {
      forecastCalls += 1;
      return new Response(
        JSON.stringify({
          current: {
            temperature_2m: 21.4,
            apparent_temperature: 21.0,
            relative_humidity_2m: 58,
            wind_speed_10m: 11.2,
            weather_code: 1,
          },
          hourly: { precipitation_probability: [10] },
          daily: {
            time: ['2026-12-12'],
            weather_code: [1],
            temperature_2m_max: [23.1],
            temperature_2m_min: [14.2],
            precipitation_probability_max: [15],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('Not found', { status: 404 });
  }) as typeof fetch;

  try {
    const first = await fetchLiveWeather({ lat: 35.6595, lon: 139.7004 });
    assert.equal(first.location, 'Shibuya');
    assert.equal(first.country, 'Japan');
    assert.equal(first.temperatureC, 21.4);
    assert.equal(first.condition, 'Mainly clear');
    assert.equal(first.dailyForecast.length, 1);
    assert.equal(forecastCalls, 1);

    const second = await fetchLiveWeather({ lat: 35.6595, lon: 139.7004 });
    assert.equal(second.location, 'Shibuya');
    assert.equal(forecastCalls, 1, 'Expected second identical coordinate lookup to use cache');
  } finally {
    clearWeatherCache();
    globalThis.fetch = originalFetch;
  }
});

test('verifyFirebaseIdToken caches valid lookups, rejects disabled accounts, and guards remote requests', async () => {
  clearFirebaseTokenCache();
  const originalFetch = globalThis.fetch;
  let lookupCalls = 0;

  const validToken = 'fb_valid_token_000000000000000000000000000000000000';
  const disabledToken = 'fb_disabled_token_000000000000000000000000000000000';

  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    lookupCalls += 1;
    const body = JSON.parse(String(init?.body || '{}')) as { idToken?: string };
    if (body.idToken === validToken) {
      return new Response(
        JSON.stringify({
          users: [
            {
              localId: 'uid_test_1',
              email: 'operator@irnix.ai',
              displayName: 'Operator One',
              emailVerified: true,
              disabled: false,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (body.idToken === disabledToken) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid_disabled', email: 'blocked@irnix.ai', disabled: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), { status: 400 });
  }) as typeof fetch;

  try {
    const first = await verifyFirebaseIdToken(validToken);
    assert.equal(first?.uid, 'uid_test_1');
    assert.equal(first?.email, 'operator@irnix.ai');
    assert.equal(lookupCalls, 1);

    const cached = await verifyFirebaseIdToken(validToken);
    assert.equal(cached?.uid, 'uid_test_1');
    assert.equal(lookupCalls, 1, 'Expected verified Firebase token lookup to be cached');

    const disabled = await verifyFirebaseIdToken(disabledToken);
    assert.equal(disabled, null);

    // Remote unauthenticated request -> null
    const remoteUnauthReq = {
      ip: '203.0.113.42',
      headers: { host: 'irnix-shut.onrender.com' },
      socket: { remoteAddress: '203.0.113.42' },
    } as unknown as express.Request;
    assert.equal(isLoopbackRequest(remoteUnauthReq), false);
    assert.equal(await resolveRequestFirebaseUser(remoteUnauthReq), null);

    // Remote authenticated request -> firebase user
    const remoteAuthReq = {
      ip: '203.0.113.42',
      headers: {
        host: 'irnix-shut.onrender.com',
        authorization: `Bearer ${validToken}`,
      },
      socket: { remoteAddress: '203.0.113.42' },
    } as unknown as express.Request;
    const resolvedRemote = await resolveRequestFirebaseUser(remoteAuthReq);
    assert.equal(resolvedRemote?.via, 'firebase');
    assert.equal(resolvedRemote?.uid, 'uid_test_1');

    // Loopback studio request without token -> local_studio
    const localReq = {
      ip: '127.0.0.1',
      headers: { host: '127.0.0.1:3000', 'x-irnix-studio-uid': 'desktop-uid' },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as express.Request;
    assert.equal(isLoopbackRequest(localReq), true);
    const resolvedLocal = await resolveRequestFirebaseUser(localReq);
    assert.equal(resolvedLocal?.via, 'local_studio');
    assert.equal(resolvedLocal?.uid, 'desktop-uid');
  } finally {
    clearFirebaseTokenCache();
    globalThis.fetch = originalFetch;
  }
});

test('deviceConnectorWs rejects pending command waiter immediately on mobile disconnect and sends auth_error on bad auth', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irnix-ws-fastfail-'));
  const db = new DatabaseSync(path.join(tmpDir, 'connector.db'));
  initDbSchema(db);
  const service = createDeviceConnectorService(db);

  const ownerToken = 'fb_owner_ws_000000000000000000000000000000000';
  const verifyFb = async (tok: string) =>
    tok === ownerToken ? { uid: 'uid_ws_owner', email: 'ws@irnix.ai', emailVerified: true } : null;

  const hub = createDeviceConnectorHub(service, verifyFb);
  const app = express();
  app.use(express.json());
  registerDeviceConnectorRoutes(app, service, hub, { verifyFirebaseToken: verifyFb });

  const server = http.createServer(app);
  hub.attachUpgrade(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws/device-connector`;

  try {
    // 1. Bad WebSocket credentials -> explicit auth_error message
    const badMessages: Array<Record<string, unknown>> = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => reject(new Error('Expected auth_error')), 3000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', deviceId: 'and_bad', deviceToken: 'wrong' }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        badMessages.push(msg);
        if (msg.type === 'auth_error') {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });
    });
    assert.equal(badMessages.some((m) => m.type === 'auth_error'), true);

    // 2. Register & pair device, disconnect mid-command -> pending waiter fails fast (< 2s instead of 8s timeout)
    const regResp = await fetch(`${baseUrl}/api/connector/devices/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        deviceId: 'and_fastfail_1',
        deviceName: 'Pixel Test',
        platform: 'android',
        online: true,
        permissions: { accessibilityService: true },
      }),
    });
    assert.equal(regResp.status, 200);

    const initPairResp = await fetch(`${baseUrl}/api/connector/pairing/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ androidDeviceId: 'and_fastfail_1' }),
    });
    assert.equal(initPairResp.status, 200);
    const { pairingCode } = (await initPairResp.json()) as { pairingCode: string };

    const verifyPairResp = await fetch(`${baseUrl}/api/connector/pairing/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ androidDeviceId: 'and_fastfail_1', pairingCode }),
    });
    assert.equal(verifyPairResp.status, 200);

    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', deviceId: 'and_fastfail_1', firebaseIdToken: ownerToken }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        if (msg.type === 'auth_ok') resolve();
        if (msg.type === 'auth_error') reject(new Error(String(msg.error)));
      });
    });

    const startMs = Date.now();
    const commandPromise = fetch(`${baseUrl}/api/connector/devices/and_fastfail_1/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        commandText: 'go home',
      }),
    });

    // Give command 100ms to hit WS, then force close socket
    await new Promise((r) => setTimeout(r, 100));
    ws.terminate();

    const cmdResp = await commandPromise;
    const elapsedMs = Date.now() - startMs;
    const cmdJson = (await cmdResp.json()) as { command?: { status?: string; resultSummary?: string } };
    assert.ok(elapsedMs < 3000, `Expected command waiter to fail fast on disconnect, took ${elapsedMs}ms`);
    assert.equal(cmdJson.command?.status, 'failed');
    assert.match(String(cmdJson.command?.resultSummary || ''), /disconnected/i);
  } finally {
    hub.closeAll();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      db.close();
    } catch {
      // ignore
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('installGlobalApiFetchBridge handles getter-only window.fetch without throwing TypeError', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const mockNativeFetch = async (input: RequestInfo | URL) =>
    new Response(JSON.stringify({ url: String(input) }), { status: 200 });

  // Case 1: getter-only configurable fetch (mirrors AI Studio sandboxed Window / Window.prototype getter)
  const mockWindow = {
    location: { protocol: 'https:', origin: 'https://irnix.example.com' },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  } as Record<string, unknown>;
  Object.defineProperty(mockWindow, 'fetch', {
    get: () => mockNativeFetch,
    configurable: true,
    enumerable: true,
  });
  (globalThis as { window?: unknown }).window = mockWindow;

  try {
    // Load fresh copy via query cache-buster so bridgeInstalled starts false
    const mod = await import(`../core/apiClient.ts?t=${Date.now()}`);
    assert.doesNotThrow(() => mod.installGlobalApiFetchBridge());
    assert.equal(typeof (mockWindow.fetch as unknown), 'function');

    // Case 2: getter-only non-configurable fetch must also never crash
    const lockedWindow = {
      location: { protocol: 'https:', origin: 'https://irnix.example.com' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as Record<string, unknown>;
    Object.defineProperty(lockedWindow, 'fetch', {
      get: () => mockNativeFetch,
      configurable: false,
      enumerable: true,
    });
    (globalThis as { window?: unknown }).window = lockedWindow;
    const modLocked = await import(`../core/apiClient.ts?locked=${Date.now()}`);
    assert.doesNotThrow(() => modLocked.installGlobalApiFetchBridge());
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

