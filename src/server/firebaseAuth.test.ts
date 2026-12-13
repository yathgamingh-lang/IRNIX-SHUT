import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { Request } from 'express';
import {
  clearFirebaseTokenCache,
  isLoopbackIp,
  isLoopbackRequest,
  resolveRequestFirebaseUser,
  verifyFirebaseIdToken,
} from './firebaseAuth.ts';

const originalFetch = globalThis.fetch;
const originalApiKey = process.env.FIREBASE_WEB_API_KEY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiKey === undefined) delete process.env.FIREBASE_WEB_API_KEY;
  else process.env.FIREBASE_WEB_API_KEY = originalApiKey;
  clearFirebaseTokenCache();
});

function request(overrides: Partial<Request> & { headers?: Record<string, string> } = {}): Request {
  return {
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: 'localhost:3000', ...overrides.headers },
    ...overrides,
  } as unknown as Request;
}

test('loopback detection accepts local IPv4/IPv6 and rejects forwarded remote hosts', () => {
  assert.equal(isLoopbackIp('127.0.0.1'), true);
  assert.equal(isLoopbackIp('::1'), true);
  assert.equal(isLoopbackIp('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackIp('10.0.0.4'), false);
  assert.equal(isLoopbackRequest(request()), true);
  assert.equal(isLoopbackRequest(request({ headers: { host: 'irnix-shut.onrender.com' } })), false);
  assert.equal(isLoopbackRequest(request({ headers: { 'x-forwarded-host': 'irnix-shut.onrender.com' } })), false);
  assert.equal(isLoopbackRequest(request({ ip: '203.0.113.9' })), false);
});

test('loopback Studio headers are accepted only from a trusted local request', async () => {
  const local = await resolveRequestFirebaseUser(request({
    headers: { 'x-irnix-studio-uid': 'local-owner-123', 'x-irnix-studio-email': 'local@example.com' },
  }));
  assert.equal(local?.uid, 'local-owner-123');
  assert.equal(local?.via, 'local_studio');

  const remote = await resolveRequestFirebaseUser(request({
    ip: '203.0.113.9',
    headers: { host: 'irnix-shut.onrender.com', 'x-irnix-studio-uid': 'spoofed-owner' },
  }));
  assert.equal(remote, null);
});

test('Firebase ID token verification caches verified identities without caching raw tokens', async () => {
  process.env.FIREBASE_WEB_API_KEY = 'test-api-key';
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    calls += 1;
    const body = JSON.parse(String(init?.body || '{}')) as { idToken?: string };
    assert.equal(body.idToken, 't'.repeat(48));
    return new Response(JSON.stringify({
      users: [{ localId: 'firebase-user-1', email: 'user@example.com', displayName: 'IRNIX User', emailVerified: true }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const first = await verifyFirebaseIdToken('t'.repeat(48));
  const second = await verifyFirebaseIdToken('t'.repeat(48));
  assert.equal(first?.uid, 'firebase-user-1');
  assert.equal(second?.email, 'user@example.com');
  assert.equal(calls, 1);
});

test('invalid Firebase tokens fail closed', async () => {
  process.env.FIREBASE_WEB_API_KEY = 'test-api-key';
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), { status: 400 });
  assert.equal(await verifyFirebaseIdToken('x'.repeat(48), { skipCache: true }), null);
});
