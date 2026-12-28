import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createOTP } from '@better-auth/utils/otp';
import { base32 } from '@better-auth/utils/base32';
import { createApp } from '../src/app.js';
import { createAuthentication } from '../src/auth.js';

const origin = 'http://localhost:3000';
const setupCode = 'test-setup-code-with-more-than-32-characters';
const password = 'a-long-test-password-123';
const options = { origin, secret: 'a-test-secret-with-more-than-32-characters', setupCode, allowInsecure: true };

function browser(base, ip, requestOrigin = origin) {
  const cookies = new Map();
  return async (route, method = 'GET', body, extraHeaders = {}) => {
    const response = await new Promise((resolve, reject) => {
      const req = request(base + route, { method,
        headers: { origin: requestOrigin, host: new URL(requestOrigin).host, 'content-type': 'application/json', 'x-forwarded-for': ip,
          cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '), ...extraHeaders } }, res => {
        let content = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { content += chunk; });
        res.on('end', () => {
          const headers = new Headers();
          for (let i = 0; i < res.rawHeaders.length; i += 2) headers.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
          resolve({ status: res.statusCode, body: JSON.parse(content), headers });
        });
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  };
}

async function login(call, email = 'admin@example.test') {
  return call('/api/auth/sign-in/email', 'POST', { email, password });
}

async function setupTotp(call) {
  const enabled = await call('/api/auth/two-factor/enable', 'POST', { password });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  const secret = new URL(enabled.body.totpURI).searchParams.get('secret');
  const otp = () => createOTP(base32.decode(secret)).totp();
  const verified = await call('/api/auth/two-factor/verify-totp', 'POST', { code: await otp() });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  return { otp, backupCodes: enabled.body.backupCodes };
}

test('authentication protects calendars and limits fully verified sessions', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'familienkalender-auth-test-'));
  const notifications = [];
  const app = createApp({ dataDir: dir, warmup: false, authentication: { ...options,
    sendPush: async (_subscription, payload) => notifications.push(JSON.parse(payload)) } });
  app.set('trust proxy', '127.0.0.1');
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await app.locals.closeAuthentication();
    await rm(dir, { recursive: true, force: true });
  });
  const admin = browser(base, '192.0.2.1');
  const stale = browser(base, '192.0.2.2');

  const anonymous = await admin('/api/config');
  assert.equal(anonymous.status, 401);
  assert.match(anonymous.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(anonymous.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await admin('/api/account/status')).body.setupNeeded, true);
  assert.equal((await admin('/api/account/bootstrap', 'POST', { code: 'wrong', email: 'admin@example.test', name: 'Admin', password })).status, 403);
  assert.equal((await admin('/api/account/bootstrap', 'POST', { code: setupCode, email: 'admin@example.test', name: 'Admin', password },
    { origin: 'https://attacker.example' })).status, 403);
  assert.equal((await admin('/api/account/bootstrap', 'POST', { code: setupCode, email: 'admin@example.test', name: 'Admin', password })).status, 201);
  assert.equal((await admin('/api/account/bootstrap', 'POST', { code: setupCode, email: 'other@example.test', name: 'Other', password })).status, 409);

  assert.equal((await login(admin)).status, 200);
  assert.equal((await login(stale)).status, 200);
  assert.equal((await admin('/api/account/admit', 'POST', {})).status, 403);
  assert.equal((await admin('/api/config')).status, 403);
  const { otp, backupCodes } = await setupTotp(admin);
  const status = await admin('/api/account/status');
  assert.equal(status.body.session.verified, true);
  assert.equal(status.body.session.approved, false);
  assert.equal((await stale('/api/account/admit', 'POST', {})).status, 401);
  assert.equal((await admin('/api/account/admit', 'POST', {})).status, 200);
  assert.equal((await admin('/api/config')).status, 200);
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) } };
  assert.equal((await admin('/api/account/push-subscription', 'POST', subscription)).status, 200);
  const failed = browser(base, '192.0.2.50');
  assert.notEqual((await failed('/api/auth/sign-in/email', 'POST', { email: 'admin@example.test', password: 'wrong-password' })).status, 200);
  assert.equal(notifications.length, 1);
  assert.deepEqual(notifications[0], { title: 'Familienkalender', body: 'Ein Anmeldeversuch ist fehlgeschlagen.' });
  assert.equal((await admin('/api/account/push-subscription', 'POST', { ...subscription, endpoint: 'https://evil.example.test/' })).status, 400);
  const failedFactor = browser(base, '192.0.2.51');
  assert.equal((await login(failedFactor)).body.twoFactorRedirect, true);
  const invalidCode = (await otp()) === '000000' ? '999999' : '000000';
  assert.notEqual((await failedFactor('/api/auth/two-factor/verify-totp', 'POST', { code: invalidCode })).status, 200);
  assert.equal(notifications.length, 2);
  assert.equal((await failedFactor('/api/auth/sign-out', 'POST', {})).status, 200);
  assert.equal((await admin('/api/auth/sign-up/email', 'POST', { email: 'new@example.test', password, name: 'New' })).status, 404);
  assert.equal((await admin('/api/auth/two-factor/disable', 'POST', { password })).status, 404);

  const config = { serverUrl: 'https://immich.example.test', apiKey: 'secret', groups: {}, albumIds: [] };
  assert.equal((await admin('/api/config', 'PUT', config)).status, 200);
  assert.equal((await admin('/api/account/users', 'POST',
    { email: 'user@example.test', name: 'User', password, role: 'user' })).status, 201);
  assert.equal((await admin('/api/account/users', 'POST',
    { email: 'user@example.test', name: 'Duplicate', password, role: 'user' })).status, 400);
  const user = browser(base, '192.0.2.3');
  assert.equal((await login(user, 'user@example.test')).status, 200);
  await setupTotp(user);
  assert.equal((await user('/api/account/admit', 'POST', {})).status, 200);
  assert.equal((await user('/api/account/users')).status, 403);
  assert.equal((await user('/api/config', 'PUT', { ...config, apiKey: '' })).status, 200);
  assert.equal((await user('/api/config', 'PUT', { ...config, apiKey: 'different' })).status, 403);
  assert.equal((await user('/api/config', 'PUT', { ...config, serverUrl: 'https://other.example.test', apiKey: '' })).status, 403);
  assert.equal((await user('/api/test', 'POST', config)).status, 403);
  assert.equal((await user('/api/auth/change-password', 'POST', {
    currentPassword: password, newPassword: 'a-different-long-password-456', revokeOtherSessions: true,
  })).status, 200);
  assert.equal((await user('/api/config')).status, 200);
  assert.equal((await user('/api/account/sessions')).body.length, 1);

  const devices = [];
  for (let i = 0; i < 4; i++) {
    const device = browser(base, `192.0.2.${10 + i}`);
    const signedIn = await login(device);
    assert.equal(signedIn.body.twoFactorRedirect, true, JSON.stringify(signedIn.body));
    assert.equal((await device('/api/config')).status, 401);
    assert.equal((await device('/api/auth/two-factor/verify-totp', 'POST', { code: await otp() })).status, 200);
    const admission = await device('/api/account/admit', 'POST', {});
    if (i < 3) assert.equal(admission.status, 200);
    else {
      assert.equal(admission.status, 409);
      assert.equal(admission.body.sessions.length, 4);
      assert.equal((await device('/api/config')).status, 403);
      const replaced = admission.body.sessions.find(session => session.id !== '');
      assert.equal((await device('/api/account/admit', 'POST', { replaceSessionId: replaced.id })).status, 200);
      assert.equal((await device('/api/config')).status, 200);
      assert.equal((await admin('/api/config')).status, 401);
    }
    devices.push(device);
  }
  const recovery = browser(base, '192.0.2.30');
  assert.equal((await login(recovery)).body.twoFactorRedirect, true);
  assert.equal((await recovery('/api/auth/two-factor/verify-backup-code', 'POST', { code: backupCodes[0] })).status, 200);
  assert.equal((await recovery('/api/account/status')).body.session.verified, true);
  const reuse = browser(base, '192.0.2.31');
  assert.equal((await login(reuse)).body.twoFactorRedirect, true);
  assert.notEqual((await reuse('/api/auth/two-factor/verify-backup-code', 'POST', { code: backupCodes[0] })).status, 200);

  const currentAdmin = devices[0];
  assert.equal((await currentAdmin('/api/account/users', 'POST',
    { email: 'admin2@example.test', name: 'Admin 2', password, role: 'admin' })).status, 201);
  const secondAdmin = browser(base, '192.0.2.70');
  assert.equal((await login(secondAdmin, 'admin2@example.test')).status, 200);
  await setupTotp(secondAdmin);
  assert.equal((await secondAdmin('/api/account/admit', 'POST', {})).status, 200);
  const accounts = (await currentAdmin('/api/account/users')).body;
  const firstId = accounts.find(account => account.email === 'admin@example.test').id;
  const secondId = accounts.find(account => account.email === 'admin2@example.test').id;
  const deletions = await Promise.all([
    currentAdmin(`/api/account/users/${secondId}`, 'DELETE'),
    secondAdmin(`/api/account/users/${firstId}`, 'DELETE'),
  ]);
  assert.equal(deletions.filter(result => result.status === 200).length, 1);
  const survivor = deletions[0].status === 200 ? currentAdmin : secondAdmin;
  assert.equal((await survivor('/api/account/users')).body.filter(account => account.role === 'admin').length, 1);
});

test('public HTTPS origin works behind a proxy without trusting forwarded headers', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'familienkalender-proxy-test-'));
  const app = createApp({ dataDir: dir, warmup: false, authentication: { ...options, origin: 'https://calendar.example.test', allowInsecure: false } });
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await app.locals.closeAuthentication();
    await rm(dir, { recursive: true, force: true });
  });
  const request = (route, init = {}) => fetch(base + route, init);
  assert.equal((await request('/api/account/status', { headers: { 'x-forwarded-proto': 'https' } })).status, 200);
  assert.equal((await request('/api/account/status')).status, 200);
  const bootstrap = email => request('/api/account/bootstrap', {
    method: 'POST',
    headers: { 'x-forwarded-proto': 'https', origin: 'https://calendar.example.test', 'content-type': 'application/json' },
    body: JSON.stringify({ code: setupCode, name: 'Admin', email, password }),
  });
  const results = await Promise.all([bootstrap('first@example.test'), bootstrap('second@example.test')]);
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
});

test('optional HTTP origin supports a separate 2FA login without weakening HTTPS cookies or origin checks', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'familienkalender-dual-origin-test-'));
  const publicOrigin = 'https://calendar.example.test';
  const localOrigin = 'http://192.168.10.20:30003';
  const app = createApp({ dataDir: dir, warmup: false, authentication: { ...options, origin: publicOrigin, localOrigin, allowInsecure: false } });
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await app.locals.closeAuthentication();
    await rm(dir, { recursive: true, force: true });
  });
  const local = browser(base, '192.0.2.1', localOrigin);
  const secure = browser(base, '192.0.2.2', publicOrigin);
  const bootstrap = await local('/api/account/bootstrap', 'POST',
    { code: setupCode, email: 'admin@example.test', name: 'Admin', password });
  assert.equal(bootstrap.status, 201, JSON.stringify(bootstrap.body));
  const firstLogin = await login(local);
  assert.equal(firstLogin.status, 200, JSON.stringify(firstLogin.body));
  assert.ok(firstLogin.headers.getSetCookie().some(cookie => cookie.startsWith('better-auth.session_token=') && !/;\s*secure/i.test(cookie)));
  assert.equal((await local('/api/config')).status, 403);
  const { otp } = await setupTotp(local);
  assert.equal((await local('/api/account/admit', 'POST', {})).status, 200);
  assert.equal((await local('/api/config')).status, 200);
  assert.equal((await local('/api/account/users', 'POST',
    { email: 'user@example.test', name: 'User', password, role: 'user' })).status, 201);
  assert.equal((await secure('/api/config')).status, 401);
  const signIn = await login(secure);
  assert.equal(signIn.body.twoFactorRedirect, true, JSON.stringify(signIn.body));
  const confirmed = await secure('/api/auth/two-factor/verify-totp', 'POST', { code: await otp() });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.ok(confirmed.headers.getSetCookie().some(cookie => cookie.startsWith('__Secure-better-auth.session_token=') && /;\s*secure/i.test(cookie)));
  assert.equal((await secure('/api/account/admit', 'POST', {})).status, 200);
  assert.equal((await secure('/api/config')).status, 200);
  assert.equal((await local('/api/account/admit', 'POST', {}, { origin: publicOrigin })).status, 403);
  assert.equal((await secure('/api/account/admit', 'POST', {}, { origin: localOrigin })).status, 403);
  assert.equal((await local('/api/account/admit', 'POST', {}, { origin: 'https://attacker.example' })).status, 403);
  assert.equal((await local('/api/account/sessions')).body.length, 2);
  const account = (await local('/api/account/users')).body.find(user => user.email === 'user@example.test');
  assert.equal((await local(`/api/account/users/${account.id}`, 'DELETE')).status, 200);
  assert.equal((await local('/api/auth/sign-out', 'POST', {})).status, 200);
  assert.equal((await local('/api/config')).status, 401);
  assert.equal((await login(local)).body.twoFactorRedirect, true);
  assert.equal((await local('/api/auth/two-factor/verify-totp', 'POST', { code: await otp() })).status, 200);
  assert.equal((await local('/api/account/admit', 'POST', {})).status, 200);
  assert.equal((await local('/api/config')).status, 200);
});

test('HTTP fallback only accepts an exact private IPv4 origin', async () => {
  for (const localOrigin of ['http://example.test', 'http://8.8.8.8:30003', 'https://192.168.1.1', 'http://192.168.1.1/path']) {
    await assert.rejects(createAuthentication({ ...options, origin: 'https://calendar.example.test', allowInsecure: false, localOrigin }),
      /AUTH_HTTP_URL/);
  }
});
