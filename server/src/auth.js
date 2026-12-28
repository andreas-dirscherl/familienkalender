import { mkdir, chmod } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { isIP } from 'node:net';
import path from 'node:path';
import { betterAuth } from 'better-auth';
import { createAuthMiddleware, APIError } from 'better-auth/api';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { admin, twoFactor } from 'better-auth/plugins';
import express from 'express';
import QRCode from 'qrcode';
import * as webPush from 'web-push';

const MAX_SESSIONS = 4;
const allowedPushHosts = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'];
const publicAuthPaths = new Set([
  '/sign-in/email', '/sign-out', '/two-factor/verify-totp', '/two-factor/verify-backup-code',
]);

function isAdmin(session) {
  return session?.user?.role === 'admin';
}

function validPassword(value) {
  return typeof value === 'string' && value.length >= 14 && value.length <= 128;
}

function sameSecret(first, second) {
  const hash = value => createHash('sha256').update(value).digest();
  return typeof first === 'string' && typeof second === 'string' && timingSafeEqual(hash(first), hash(second));
}

function validSubscription(value) {
  if (!value || typeof value.endpoint !== 'string' || value.endpoint.length > 2048 ||
      typeof value.keys?.p256dh !== 'string' || typeof value.keys?.auth !== 'string' ||
      !/^[A-Za-z0-9_-]{80,100}$/.test(value.keys.p256dh) || !/^[A-Za-z0-9_-]{20,30}$/.test(value.keys.auth)) return false;
  try {
    const url = new URL(value.endpoint);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (allowedPushHosts.includes(url.hostname) || url.hostname.endsWith('.push.apple.com') || url.hostname.endsWith('.notify.windows.com'));
  } catch {
    return false;
  }
}

export async function createAuthentication({ dataDir, origin, localOrigin, secret, setupCode, allowInsecure = false, sendPush = webPush.sendNotification }) {
  if (!origin || !secret || secret.length < 32) throw new Error('AUTH_PUBLIC_URL und ein AUTH_SECRET mit mindestens 32 Zeichen sind erforderlich.');
  const url = new URL(origin);
  if (url.origin !== origin || (!allowInsecure && url.protocol !== 'https:')) throw new Error('AUTH_PUBLIC_URL muss eine HTTPS-Origin ohne Pfad sein.');
  let localUrl;
  if (localOrigin) {
    localUrl = new URL(localOrigin);
    const parts = localUrl.hostname.split('.').map(Number);
    const privateAddress = isIP(localUrl.hostname) === 4 && (parts[0] === 10 || parts[0] === 127 ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168));
    if (localUrl.origin !== localOrigin || localUrl.protocol !== 'http:' || !privateAddress || localUrl.host === url.host) {
      throw new Error('AUTH_HTTP_URL muss eine separate HTTP-Origin mit privater IPv4-Adresse ohne Pfad sein.');
    }
  }
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const filename = path.join(dataDir, 'auth.sqlite');
  const db = new DatabaseSync(filename);
  await chmod(filename, 0o600);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
  let pushDetails;
  const notifyFailedLogin = async () => {
    const subscriptions = db.prepare(`SELECT p.sessionId, p.subscription FROM push_subscription p
      JOIN session s ON s.id=p.sessionId WHERE s.expiresAt > ?`).all(new Date().toISOString());
    const results = await Promise.allSettled(subscriptions.map(async ({ sessionId, subscription }) => {
      try {
        await sendPush(JSON.parse(subscription), JSON.stringify({ title: 'Familienkalender', body: 'Ein Anmeldeversuch ist fehlgeschlagen.' }), { vapidDetails: pushDetails, TTL: 60, timeout: 5000 });
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) db.prepare('DELETE FROM push_subscription WHERE sessionId=?').run(sessionId);
        else throw error;
      }
    }));
    if (results.some(result => result.status === 'rejected')) console.error('Eine Anmeldebenachrichtigung konnte nicht zugestellt werden.');
  };
  const makeAuth = (baseURL, useSecureCookies) => betterAuth({
    appName: 'Familienkalender',
    baseURL,
    secret,
    database: db,
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 14, maxPasswordLength: 128 },
    advanced: { useSecureCookies, ipAddress: { ipAddressHeaders: ['x-calendar-client-ip'] } },
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 120,
      customRules: { '/sign-in/email': { window: 60, max: 5 }, '/two-factor/*': { window: 60, max: 8 } } },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 12, cookieCache: { enabled: false } },
    plugins: [admin(), twoFactor()],
    hooks: {
      before: createAuthMiddleware(async ctx => {
        if (ctx.body?.trustDevice) throw new APIError('BAD_REQUEST', { message: 'Vertrauenswürdige Geräte ohne zweiten Faktor sind nicht erlaubt.' });
      }),
      after: createAuthMiddleware(async ctx => {
        const verification = ['/two-factor/verify-totp', '/two-factor/verify-backup-code'].includes(ctx.path);
        const result = ctx.context.returned;
        if (['/sign-in/email', '/two-factor/verify-totp', '/two-factor/verify-backup-code'].includes(ctx.path) &&
            result instanceof Error) await notifyFailedLogin();
        if (verification && !(result instanceof Error) && result?.user?.id) {
          const verified = ctx.context.newSession || ctx.context.session;
          if (verified?.session?.id && verified.user?.id === result.user.id) {
            db.prepare('INSERT OR IGNORE INTO verified_session(sessionId,userId) VALUES(?,?)').run(verified.session.id, result.user.id);
            if (ctx.context.newSession && ctx.context.session?.user?.twoFactorEnabled === false) {
              db.prepare('DELETE FROM session WHERE userId=? AND id<>?').run(result.user.id, verified.session.id);
            }
          }
        }
        if (ctx.path === '/change-password' && !(result instanceof Error) && ctx.context.newSession &&
            ctx.context.session && authorized(ctx.context.session) &&
            ctx.context.newSession.user.id === ctx.context.session.user.id) {
          const userId = ctx.context.session.user.id;
          const oldId = ctx.context.session.session.id;
          const newId = ctx.context.newSession.session.id;
          db.exec('BEGIN IMMEDIATE');
          try {
            db.prepare('INSERT OR IGNORE INTO verified_session(sessionId,userId) VALUES(?,?)').run(newId, userId);
            db.prepare('INSERT OR IGNORE INTO approved_session(sessionId,userId) VALUES(?,?)').run(newId, userId);
            db.prepare('UPDATE push_subscription SET sessionId=? WHERE sessionId=? AND userId=?').run(newId, oldId, userId);
            db.prepare('DELETE FROM verified_session WHERE userId=? AND sessionId<>?').run(userId, newId);
            db.prepare('DELETE FROM approved_session WHERE userId=? AND sessionId<>?').run(userId, newId);
            db.prepare('DELETE FROM push_subscription WHERE userId=? AND sessionId<>?').run(userId, newId);
            db.exec('COMMIT');
          } catch (error) { db.exec('ROLLBACK'); throw error; }
        }
      }),
    },
  });
  const auth = makeAuth(origin, !allowInsecure);
  const localAuth = localUrl ? makeAuth(localOrigin, false) : null;
  await (await getMigrations(auth.options)).runMigrations();
  db.exec(`CREATE TABLE IF NOT EXISTS verified_session (sessionId TEXT PRIMARY KEY, userId TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS approved_session (sessionId TEXT PRIMARY KEY, userId TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_subscription (sessionId TEXT PRIMARY KEY, userId TEXT NOT NULL, subscription TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS app_secret (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bootstrap (id INTEGER PRIMARY KEY CHECK(id=1));
    CREATE TABLE IF NOT EXISTS bootstrap_attempt (ip TEXT PRIMARY KEY, started INTEGER NOT NULL, count INTEGER NOT NULL);`);
  const existingVapid = db.prepare("SELECT value FROM app_secret WHERE key='vapid'").get();
  if (existingVapid) pushDetails = JSON.parse(existingVapid.value);
  else {
    const keys = webPush.generateVAPIDKeys();
    pushDetails = { subject: origin, ...keys };
    db.prepare("INSERT INTO app_secret (key,value) VALUES ('vapid',?)").run(JSON.stringify(pushDetails));
  }
  const handler = toNodeHandler(auth);
  const localHandler = localAuth && toNodeHandler(localAuth);
  const now = () => new Date().toISOString();
  const authFor = req => localAuth && req.get('host')?.toLowerCase() === localUrl.host.toLowerCase() ? localAuth : auth;
  const getSession = req => authFor(req).api.getSession({ headers: fromNodeHeaders(req.headers), query: { disableCookieCache: true } });
  const activeSessions = userId => db.prepare(`SELECT s.id,s.userAgent,s.createdAt,s.updatedAt,s.expiresAt FROM session s
    JOIN approved_session a ON a.sessionId=s.id AND a.userId=s.userId WHERE s.userId=? AND s.expiresAt>? ORDER BY s.createdAt`).all(userId, now());
  const approved = session => Boolean(db.prepare('SELECT 1 FROM approved_session WHERE sessionId=? AND userId=?').get(session.session.id, session.user.id));
  const verified = session => Boolean(db.prepare('SELECT 1 FROM verified_session WHERE sessionId=? AND userId=?').get(session.session.id, session.user.id));
  const authorized = session => Boolean(session?.user?.twoFactorEnabled && verified(session) && approved(session));
  const requireSession = async (req, res, next) => {
    const session = await getSession(req);
    if (!session) return res.status(401).json({ error: 'Bitte melde dich an.' });
    req.calendarSession = session;
    next();
  };
  const requireAuthorized = (req, res, next) => authorized(req.calendarSession) ? next() : res.status(403).json({ error: 'Bitte schließe die Anmeldung ab.' });
  const requireAdmin = (req, res, next) => isAdmin(req.calendarSession) ? next() : res.status(403).json({ error: 'Nur Administratoren dürfen diese Einstellung ändern.' });
  let userDeletion = Promise.resolve();

  function mount(app) {
    app.use('/api', (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      const requestOrigin = authFor(req) === localAuth ? localOrigin : origin;
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('origin') !== requestOrigin) {
        return res.status(403).json({ error: 'Ungültiger Anfrageursprung.' });
      }
      req.headers['x-calendar-client-ip'] = req.ip;
      next();
    });
    app.use('/api/auth', async (req, res, next) => {
      const selectedHandler = authFor(req) === localAuth ? localHandler : handler;
      if (publicAuthPaths.has(req.path)) return selectedHandler(req, res);
      if (req.path === '/change-password') {
        const session = await getSession(req);
        if (session && authorized(session)) return selectedHandler(req, res);
      }
      if (req.path === '/two-factor/enable') {
        const session = await getSession(req);
        if (session && !session.user.twoFactorEnabled) return selectedHandler(req, res);
      }
      return res.status(404).json({ error: 'Nicht gefunden.' });
    });
    app.use('/api', express.json({ limit: '128kb', strict: true }));
    app.get('/api/account/status', async (req, res) => {
      const session = await getSession(req);
      const setupNeeded = !db.prepare('SELECT 1 FROM bootstrap WHERE id=1').get() && !db.prepare('SELECT 1 FROM user LIMIT 1').get();
      res.json({ setupNeeded, session: session ? { user: { id: session.user.id, name: session.user.name, email: session.user.email, role: session.user.role },
        twoFactorEnabled: Boolean(session.user.twoFactorEnabled), verified: verified(session), approved: authorized(session) } : null });
    });
    app.post('/api/account/bootstrap', async (req, res) => {
      const time = Date.now();
      db.prepare('DELETE FROM bootstrap_attempt WHERE started<?').run(time - 600000);
      db.prepare(`INSERT INTO bootstrap_attempt(ip,started,count) VALUES(?,?,1)
        ON CONFLICT(ip) DO UPDATE SET count=count+1`).run(req.ip, time);
      if (db.prepare('SELECT count FROM bootstrap_attempt WHERE ip=?').get(req.ip).count > 5) return res.status(429).json({ error: 'Zu viele Einrichtungsversuche. Bitte später erneut versuchen.' });
      if (!setupCode || setupCode.length < 32) return res.status(503).json({ error: 'Der Einrichtungscode ist nicht konfiguriert.' });
      if (!sameSecret(req.body?.code, setupCode)) return res.status(403).json({ error: 'Einrichtung fehlgeschlagen.' });
      if (!validPassword(req.body?.password) || typeof req.body?.email !== 'string' || typeof req.body?.name !== 'string' ||
          req.body.email.length > 254 || !req.body.name.trim() || req.body.name.length > 100) return res.status(400).json({ error: 'Bitte gültige Kontodaten und ein Passwort mit mindestens 14 Zeichen eingeben.' });
      db.exec('BEGIN IMMEDIATE');
      try {
        if (db.prepare('SELECT 1 FROM bootstrap WHERE id=1').get() || db.prepare('SELECT 1 FROM user LIMIT 1').get()) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'Die Einrichtung wurde bereits durchgeführt.' });
        }
        db.prepare('INSERT INTO bootstrap(id) VALUES(1)').run();
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      try {
        await auth.api.createUser({ body: { email: req.body.email, name: req.body.name.trim(), password: req.body.password, role: 'admin' } });
      } catch (error) {
        if (!db.prepare('SELECT 1 FROM user LIMIT 1').get()) db.prepare('DELETE FROM bootstrap WHERE id=1').run();
        if (error instanceof APIError && error.statusCode >= 400 && error.statusCode < 500) {
          return res.status(400).json({ error: 'Das Konto konnte mit diesen Angaben nicht erstellt werden.' });
        }
        throw error;
      }
      res.status(201).json({ success: true });
    });
    app.get('/api/account/sessions', requireSession, (req, res) => {
      if (!req.calendarSession.user.twoFactorEnabled || !verified(req.calendarSession)) return res.status(403).json({ error: 'Bitte bestätige zuerst die Zwei-Faktor-Anmeldung.' });
      res.json(activeSessions(req.calendarSession.user.id).map(item => ({ ...item, current: item.id === req.calendarSession.session.id })));
    });
    app.post('/api/account/admit', requireSession, (req, res) => {
      const session = req.calendarSession;
      if (!session.user.twoFactorEnabled || !verified(session)) return res.status(403).json({ error: 'Bitte bestätige zuerst die Zwei-Faktor-Anmeldung.' });
      db.exec('BEGIN IMMEDIATE');
      try {
        if (!db.prepare('SELECT 1 FROM session WHERE id=? AND userId=? AND expiresAt>?').get(session.session.id, session.user.id, now())) {
          db.exec('ROLLBACK');
          return res.status(401).json({ error: 'Die Anmeldung ist abgelaufen.' });
        }
        const active = activeSessions(session.user.id);
        if (approved(session)) { db.exec('COMMIT'); return res.json({ success: true }); }
        if (active.length >= MAX_SESSIONS) {
          const target = active.find(item => item.id === req.body?.replaceSessionId);
          if (!target) { db.exec('ROLLBACK'); return res.status(409).json({ error: 'Bitte wähle ein Gerät zum Abmelden.', sessions: active }); }
          db.prepare('DELETE FROM push_subscription WHERE sessionId=?').run(target.id);
          db.prepare('DELETE FROM approved_session WHERE sessionId=? AND userId=?').run(target.id, session.user.id);
          db.prepare('DELETE FROM verified_session WHERE sessionId=? AND userId=?').run(target.id, session.user.id);
          db.prepare('DELETE FROM session WHERE id=? AND userId=?').run(target.id, session.user.id);
        }
        db.prepare('INSERT OR IGNORE INTO approved_session(sessionId,userId) VALUES(?,?)').run(session.session.id, session.user.id);
        db.exec('COMMIT');
        return res.json({ success: true });
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    });
    app.delete('/api/account/sessions/:id', requireSession, requireAuthorized, (req, res) => {
      const { id } = req.params;
      const userId = req.calendarSession.user.id;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM push_subscription WHERE sessionId=? AND userId=?').run(id, userId);
        db.prepare('DELETE FROM approved_session WHERE sessionId=? AND userId=?').run(id, userId);
        db.prepare('DELETE FROM verified_session WHERE sessionId=? AND userId=?').run(id, userId);
        const result = db.prepare('DELETE FROM session WHERE id=? AND userId=?').run(id, userId);
        db.exec('COMMIT');
        return result.changes ? res.json({ success: true }) : res.status(404).json({ error: 'Sitzung nicht gefunden.' });
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    });
    app.post('/api/account/totp-qr', requireSession, async (req, res) => {
      if (req.calendarSession.user.twoFactorEnabled || typeof req.body?.uri !== 'string' || !req.body.uri.startsWith('otpauth://totp/') || req.body.uri.length > 1024) return res.status(400).json({ error: 'Ungültiger Einrichtungscode.' });
      res.json({ image: await QRCode.toDataURL(req.body.uri, { errorCorrectionLevel: 'M', width: 240, margin: 2 }) });
    });
    app.get('/api/account/push-key', requireSession, requireAuthorized, (_req, res) => res.json({ publicKey: pushDetails.publicKey }));
    app.post('/api/account/push-subscription', requireSession, requireAuthorized, (req, res) => {
      if (!validSubscription(req.body)) return res.status(400).json({ error: 'Ungültige Push-Anmeldung.' });
      db.prepare('INSERT OR REPLACE INTO push_subscription(sessionId,userId,subscription) VALUES(?,?,?)')
        .run(req.calendarSession.session.id, req.calendarSession.user.id, JSON.stringify(req.body));
      res.json({ success: true });
    });
    app.delete('/api/account/push-subscription', requireSession, requireAuthorized, (req, res) => {
      db.prepare('DELETE FROM push_subscription WHERE sessionId=? AND userId=?').run(req.calendarSession.session.id, req.calendarSession.user.id);
      res.json({ success: true });
    });
    app.get('/api/account/users', requireSession, requireAuthorized, requireAdmin, (_req, res) => {
      res.json(db.prepare('SELECT id,name,email,role,twoFactorEnabled FROM user ORDER BY name').all());
    });
    app.post('/api/account/users', requireSession, requireAuthorized, requireAdmin, async (req, res) => {
      const { email, name, password, role } = req.body || {};
      if (!validPassword(password) || typeof email !== 'string' || email.length > 254 || typeof name !== 'string' || !name.trim() || name.length > 100 || !['admin', 'user'].includes(role)) return res.status(400).json({ error: 'Bitte gültige Kontodaten und ein Passwort mit mindestens 14 Zeichen eingeben.' });
      try {
        await authFor(req).api.createUser({ body: { email, name: name.trim(), password, role }, headers: fromNodeHeaders(req.headers) });
      } catch (error) {
        if (error instanceof APIError && error.statusCode >= 400 && error.statusCode < 500) {
          return res.status(400).json({ error: 'Das Konto konnte mit diesen Angaben nicht erstellt werden. Prüfe insbesondere die E-Mail-Adresse.' });
        }
        throw error;
      }
      res.status(201).json({ success: true });
    });
    app.delete('/api/account/users/:id', requireSession, requireAuthorized, requireAdmin, async (req, res) => {
      const operation = userDeletion.then(async () => {
        const current = await getSession(req);
        if (!current || !authorized(current) || !isAdmin(current)) return res.status(403).json({ error: 'Die Administratoranmeldung ist nicht mehr gültig.' });
        if (req.params.id === current.user.id) return res.status(400).json({ error: 'Das eigene Konto kann hier nicht gelöscht werden.' });
        const target = db.prepare('SELECT role FROM user WHERE id=?').get(req.params.id);
        if (!target) return res.status(404).json({ error: 'Konto nicht gefunden.' });
        if (target.role === 'admin' && db.prepare("SELECT COUNT(*) AS count FROM user WHERE role='admin'").get().count <= 1) return res.status(400).json({ error: 'Das letzte Administratorkonto kann nicht gelöscht werden.' });
        await authFor(req).api.removeUser({ body: { userId: req.params.id }, headers: fromNodeHeaders(req.headers) });
        db.prepare('DELETE FROM approved_session WHERE userId=?').run(req.params.id);
        db.prepare('DELETE FROM verified_session WHERE userId=?').run(req.params.id);
        db.prepare('DELETE FROM push_subscription WHERE userId=?').run(req.params.id);
        return res.json({ success: true });
      });
      userDeletion = operation.catch(() => {});
      return operation;
    });
    app.use('/api', requireSession, requireAuthorized);
  }
  return { mount, isAdmin, close: () => db.close() };
}
