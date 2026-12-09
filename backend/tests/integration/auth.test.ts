import { readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import { SignJWT } from 'jose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { REFRESH_COOKIE_NAME } from '../../src/modules/auth/auth.cookies.js';
import { RefreshTokens } from '../../src/modules/auth/token-service.js';
import {
  createTestContext,
  TEST_PASSWORD,
  type TestContext,
  type TestUser,
} from '../helpers/test-context.js';

const SECRET = new TextEncoder().encode('test-secret-that-is-long-enough-for-hs256-signing');
const ORIGIN = 'http://localhost:5173';

/** Extract `verbatim_rt=<value>` from a response's Set-Cookie header. */
function refreshCookieFrom(res: request.Response): string | undefined {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  return cookies.find((cookie) => cookie.startsWith(`${REFRESH_COOKIE_NAME}=`));
}

const cookieValue = (setCookie: string | undefined) =>
  setCookie?.split(';')[0]?.split('=').slice(1).join('=') ?? '';

describe('authentication', () => {
  let ctx: TestContext;

  const register = (body: Record<string, unknown>) =>
    request(ctx.app).post('/api/auth/register').set('Origin', ORIGIN).send(body);

  const login = (email: string, password: string) =>
    request(ctx.app).post('/api/auth/login').send({ email, password });

  const refresh = (token: string, origin = ORIGIN) =>
    request(ctx.app)
      .post('/api/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${token}`);

  beforeEach(() => {
    ctx = createTestContext();
  });

  afterEach(async () => {
    await ctx.dispose();
  });

  // ─── Registration ────────────────────────────────────────────────────

  describe('registration', () => {
    it('makes the first account an admin and later accounts regular users', async () => {
      const first = await register({
        name: 'Ada',
        email: 'ada@example.com',
        password: TEST_PASSWORD,
      }).expect(201);
      const second = await register({
        name: 'Bob',
        email: 'bob@example.com',
        password: TEST_PASSWORD,
      }).expect(201);

      expect(first.body.data.user.role).toBe('admin');
      expect(second.body.data.user.role).toBe('user');
      // Registering signs the user in, so it counts as their first sign-in.
      expect(
        ctx.container.repositories.users.findByEmail('bob@example.com')?.lastLoginAt,
      ).not.toBeNull();
    });

    it('returns an access token in the body and the refresh token only in a hardened cookie', async () => {
      const res = await register({
        name: 'Ada',
        email: 'ada@example.com',
        password: TEST_PASSWORD,
      }).expect(201);

      expect(res.body.data).toMatchObject({ tokenType: 'Bearer', accessToken: expect.any(String) });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|argon2|refresh/i);

      const cookie = refreshCookieFrom(res);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/auth/);
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('stores passwords as argon2id hashes and refresh tokens only as SHA-256 hashes', async () => {
      const res = await register({
        name: 'Ada',
        email: 'ada@example.com',
        password: TEST_PASSWORD,
      });
      const rawRefresh = cookieValue(refreshCookieFrom(res));

      const user = ctx.container.repositories.users.findByEmail('ada@example.com');
      expect(user?.passwordHash).toMatch(/^\$argon2id\$v=19\$/);
      expect(user?.passwordHash).not.toContain(TEST_PASSWORD);

      const stored = ctx.container.db.prepare('SELECT token_hash FROM refresh_tokens').all() as {
        token_hash: string;
      }[];
      expect(stored.map((row) => row.token_hash)).toEqual([RefreshTokens.hash(rawRefresh)]);
    });

    it('rejects duplicate emails case-insensitively', async () => {
      await register({ name: 'Ada', email: 'ada@example.com', password: TEST_PASSWORD }).expect(
        201,
      );
      const res = await register({
        name: 'Ada',
        email: 'ADA@Example.com ',
        password: TEST_PASSWORD,
      }).expect(409);

      expect(res.body.error.code).toBe('EMAIL_TAKEN');
    });

    it.each([
      ['too short', 'short'],
      ['too common', 'password123'],
      ['contains the email', 'adalovelace-2026'],
    ])('rejects a password that is %s', async (_label, password) => {
      const res = await register({
        name: 'Ada',
        email: 'adalovelace@example.com',
        password,
      }).expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('can be disabled by an admin (but never blocks the very first account)', async () => {
      ctx.container.services.admin.updateSettings({ signupEnabled: false });

      await register({ name: 'First', email: 'first@example.com', password: TEST_PASSWORD }).expect(
        201,
      );
      const res = await register({
        name: 'Late',
        email: 'late@example.com',
        password: TEST_PASSWORD,
      }).expect(403);

      expect(res.body.error.code).toBe('SIGNUP_DISABLED');
    });

    it('hands media uploaded before authentication existed to the first admin', async () => {
      ctx.container.db
        .prepare(
          `INSERT INTO media_files (id, original_name, storage_key, extension, size_bytes, media_kind, created_at, updated_at)
           VALUES ('legacy', 'old.mp3', 'legacy/original.mp3', 'mp3', 1, 'audio', 'x', 'x')`,
        )
        .run();

      const admin = await ctx.createUser();

      expect(ctx.container.repositories.media.findById('legacy')?.ownerId).toBe(admin.user.id);
    });
  });

  // ─── Login & brute force ─────────────────────────────────────────────

  describe('login', () => {
    beforeEach(async () => {
      await ctx.createUser({ email: 'ada@example.com' });
    });

    it('signs in with the right password (email is case-insensitive)', async () => {
      const res = await login('ADA@example.com', TEST_PASSWORD).expect(200);

      expect(res.body.data.user.email).toBe('ada@example.com');
      expect(refreshCookieFrom(res)).toBeDefined();
    });

    it('gives the same answer for a wrong password and an unknown email (no enumeration)', async () => {
      const wrongPassword = await login('ada@example.com', 'not the password').expect(401);
      const unknownEmail = await login('nobody@example.com', 'not the password').expect(401);

      expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(unknownEmail.body.error).toMatchObject({
        code: wrongPassword.body.error.code,
        message: wrongPassword.body.error.message,
      });
    });

    it('locks the account after repeated failures, even against the correct password', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await login('ada@example.com', 'wrong password!').expect(401);
      }

      const locked = await login('ada@example.com', TEST_PASSWORD).expect(429);

      expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
      expect(locked.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
    });

    it('locks unknown emails the same way, so lockouts do not reveal which accounts exist', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await login('ghost@example.com', 'wrong password!').expect(401);
      }

      expect(
        (await login('ghost@example.com', 'wrong password!').expect(429)).body.error.code,
      ).toBe('ACCOUNT_LOCKED');
    });

    it('resets the failure counter after a successful login', async () => {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        await login('ada@example.com', 'wrong password!').expect(401);
      }
      await login('ada@example.com', TEST_PASSWORD).expect(200);
      await login('ada@example.com', 'wrong password!').expect(401);

      await login('ada@example.com', TEST_PASSWORD).expect(200);
    });

    it('refuses disabled accounts, but only after the correct password', async () => {
      const user = ctx.container.repositories.users.findByEmail('ada@example.com');
      ctx.container.repositories.users.updateStatus(user!.id, 'disabled');

      expect((await login('ada@example.com', 'wrong password!').expect(401)).body.error.code).toBe(
        'INVALID_CREDENTIALS',
      );
      expect((await login('ada@example.com', TEST_PASSWORD).expect(403)).body.error.code).toBe(
        'ACCOUNT_DISABLED',
      );
    });

    it('rate-limits sign-in attempts per IP', async () => {
      await ctx.dispose();
      ctx = createTestContext({ RATE_LIMIT_ENABLED: 'true' });

      for (let attempt = 0; attempt < 10; attempt += 1) {
        await login(`probe${attempt}@example.com`, 'whatever-password');
      }

      const res = await login('probe@example.com', 'whatever-password').expect(429);

      expect(res.body.error.code).toBe('RATE_LIMITED');
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });
  });

  // ─── Access tokens ───────────────────────────────────────────────────

  describe('access tokens', () => {
    let user: TestUser;

    const me = (authorization?: string) => {
      const req = request(ctx.app).get('/api/auth/me');
      return authorization ? req.set('Authorization', authorization) : req;
    };

    const forge = (
      overrides: { secret?: Uint8Array; exp?: number; aud?: string; sid?: string } = {},
    ) =>
      new SignJWT({ sid: overrides.sid ?? user.auth.sessionId, role: 'admin' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(user.user.id)
        .setIssuer('verbatim')
        .setAudience(overrides.aud ?? 'verbatim:api')
        .setIssuedAt()
        .setJti(randomUUID())
        .setExpirationTime(overrides.exp ?? Math.floor(Date.now() / 1000) + 600)
        .sign(overrides.secret ?? SECRET);

    beforeEach(async () => {
      user = await ctx.createUser();
    });

    it('accepts a valid bearer token', async () => {
      const res = await me(user.bearer).expect(200);
      expect(res.body.data.id).toBe(user.user.id);
    });

    it.each([
      ['missing', undefined, 'UNAUTHENTICATED'],
      ['malformed header', 'Token abc', 'UNAUTHENTICATED'],
      ['garbage token', 'Bearer not.a.jwt', 'INVALID_TOKEN'],
    ])('rejects a %s token', async (_label, header, code) => {
      expect((await me(header).expect(401)).body.error.code).toBe(code);
    });

    it('rejects a token whose signature was tampered with', async () => {
      const [header, payload, signature] = user.accessToken.split('.');
      const flipped = `${signature!.slice(0, -2)}${signature!.endsWith('AA') ? 'BB' : 'AA'}`;

      expect((await me(`Bearer ${header}.${payload}.${flipped}`).expect(401)).body.error.code).toBe(
        'INVALID_TOKEN',
      );
    });

    it('rejects unsigned `alg: none` tokens', async () => {
      const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
        sub: user.user.id,
        sid: user.auth.sessionId,
        role: 'admin',
        aud: 'verbatim:api',
        iss: 'verbatim',
        exp: Math.floor(Date.now() / 1000) + 600,
      })}.`;

      expect((await me(`Bearer ${unsigned}`).expect(401)).body.error.code).toBe('INVALID_TOKEN');
    });

    it('rejects tokens signed with another key', async () => {
      const token = await forge({ secret: new TextEncoder().encode('x'.repeat(48)) });
      expect((await me(`Bearer ${token}`).expect(401)).body.error.code).toBe('INVALID_TOKEN');
    });

    it('reports expiry distinctly so the client knows to refresh', async () => {
      const token = await forge({ exp: Math.floor(Date.now() / 1000) - 60 });
      expect((await me(`Bearer ${token}`).expect(401)).body.error.code).toBe('TOKEN_EXPIRED');
    });

    it('does not trust the role claim: privileges come from the database', async () => {
      // A genuinely signed token claiming role=admin for a regular user still can't reach admin routes.
      const regular = await ctx.createUser();
      const token = await new SignJWT({ sid: regular.auth.sessionId, role: 'admin' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(regular.user.id)
        .setIssuer('verbatim')
        .setAudience('verbatim:api')
        .setIssuedAt()
        .setJti(randomUUID())
        .setExpirationTime('5m')
        .sign(SECRET);

      await request(ctx.app)
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    });

    it('does not accept a media URL token as an API bearer token', async () => {
      const token = await forge({ aud: 'verbatim:media' });
      expect((await me(`Bearer ${token}`).expect(401)).body.error.code).toBe('INVALID_TOKEN');
    });
  });

  // ─── Refresh rotation & reuse detection ──────────────────────────────

  describe('refresh tokens', () => {
    let user: TestUser;

    beforeEach(async () => {
      user = await ctx.createUser();
    });

    it('rotates: returns a new access token and a new refresh cookie', async () => {
      const res = await refresh(user.refreshToken).expect(200);
      const rotated = cookieValue(refreshCookieFrom(res));

      expect(res.body.data.accessToken).toEqual(expect.any(String));
      expect(rotated).not.toBe('');
      expect(rotated).not.toBe(user.refreshToken);

      await request(ctx.app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${res.body.data.accessToken}`)
        .expect(200);
    });

    it('treats a concurrent duplicate refresh as a retryable race, not theft', async () => {
      await refresh(user.refreshToken).expect(200);
      const res = await refresh(user.refreshToken).expect(409);

      expect(res.body.error.details).toEqual({ retry: true });
    });

    it('revokes the whole session when an old refresh token is replayed', async () => {
      const first = await refresh(user.refreshToken).expect(200);
      const legitimateNext = cookieValue(refreshCookieFrom(first));

      // Move the rotation outside the race grace window, as a thief replaying later would be.
      ctx.container.db
        .prepare('UPDATE refresh_tokens SET rotated_at = ? WHERE token_hash = ?')
        .run(new Date(Date.now() - 60_000).toISOString(), RefreshTokens.hash(user.refreshToken));

      const replay = await refresh(user.refreshToken).expect(401);
      expect(replay.body.error.code).toBe('SESSION_REVOKED');

      // Both the attacker's and the victim's tokens are now dead.
      await refresh(legitimateNext).expect(401);
      await request(ctx.app).get('/api/auth/me').set('Authorization', user.bearer).expect(401);
    });

    it('fails without a cookie or with an unknown one', async () => {
      await request(ctx.app).post('/api/auth/refresh').set('Origin', ORIGIN).expect(401);
      expect((await refresh('made-up-token').expect(401)).body.error.code).toBe('INVALID_TOKEN');
    });

    it('rejects cross-site requests (CSRF) by Origin', async () => {
      const res = await refresh(user.refreshToken, 'https://evil.example').expect(403);
      expect(res.body.error.code).toBe('UNTRUSTED_ORIGIN');
    });

    it('expires sessions after the idle timeout', async () => {
      ctx.container.db
        .prepare('UPDATE auth_sessions SET idle_expires_at = ? WHERE id = ?')
        .run(new Date(Date.now() - 1000).toISOString(), user.auth.sessionId);

      await refresh(user.refreshToken).expect(401);
      await request(ctx.app).get('/api/auth/me').set('Authorization', user.bearer).expect(401);
    });
  });

  // ─── Logout & session management ─────────────────────────────────────

  describe('sessions', () => {
    let user: TestUser;

    beforeEach(async () => {
      user = await ctx.createUser({ email: 'ada@example.com' });
    });

    it('logout revokes the session immediately — the unexpired access token stops working', async () => {
      const res = await request(ctx.app)
        .post('/api/auth/logout')
        .set('Origin', ORIGIN)
        .set('Authorization', user.bearer)
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${user.refreshToken}`)
        .expect(204);

      expect(refreshCookieFrom(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(
        (await request(ctx.app).get('/api/auth/me').set('Authorization', user.bearer).expect(401))
          .body.error.code,
      ).toBe('SESSION_REVOKED');
      await refresh(user.refreshToken).expect(401);
    });

    it('lists active sessions and marks the current one', async () => {
      await login('ada@example.com', TEST_PASSWORD).expect(200);

      const res = await request(ctx.app)
        .get('/api/auth/sessions')
        .set('Authorization', user.bearer)
        .expect(200);

      expect(res.body.data).toHaveLength(2);
      expect(res.body.data.filter((session: { current: boolean }) => session.current)).toHaveLength(
        1,
      );
    });

    it('can revoke another device, which is signed out instantly', async () => {
      const other = await login('ada@example.com', TEST_PASSWORD).expect(200);
      const otherBearer = `Bearer ${other.body.data.accessToken}`;
      const sessions = await request(ctx.app)
        .get('/api/auth/sessions')
        .set('Authorization', user.bearer);
      const otherId = sessions.body.data.find(
        (session: { current: boolean }) => !session.current,
      ).id;

      await request(ctx.app)
        .delete(`/api/auth/sessions/${otherId}`)
        .set('Authorization', user.bearer)
        .expect(204);

      await request(ctx.app).get('/api/auth/me').set('Authorization', otherBearer).expect(401);
      await request(ctx.app).get('/api/auth/me').set('Authorization', user.bearer).expect(200);
    });

    it("cannot revoke someone else's session (404, not 403)", async () => {
      const stranger = await ctx.createUser();

      await request(ctx.app)
        .delete(`/api/auth/sessions/${stranger.auth.sessionId}`)
        .set('Authorization', user.bearer)
        .expect(404);
      await request(ctx.app).get('/api/auth/me').set('Authorization', stranger.bearer).expect(200);
    });

    it('changing the password requires the current one and signs out every other session', async () => {
      const other = await login('ada@example.com', TEST_PASSWORD).expect(200);
      const change = (currentPassword: string) =>
        request(ctx.app)
          .post('/api/auth/password')
          .set('Authorization', user.bearer)
          .send({ currentPassword, newPassword: 'a brand new passphrase' });

      expect((await change('not my password').expect(400)).body.error.code).toBe(
        'INVALID_CREDENTIALS',
      );
      await change(TEST_PASSWORD).expect(204);

      await request(ctx.app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${other.body.data.accessToken}`)
        .expect(401);
      await request(ctx.app).get('/api/auth/me').set('Authorization', user.bearer).expect(200);
      await login('ada@example.com', TEST_PASSWORD).expect(401);
      await login('ada@example.com', 'a brand new passphrase').expect(200);
    });
  });
});

describe('authorization', () => {
  let ctx: TestContext;
  let admin: TestUser;
  let alice: TestUser;
  let bob: TestUser;
  let aliceMediaId: string;

  const as = (user: TestUser | null) => ({
    get: (path: string) => withAuth(request(ctx.app).get(path), user),
    post: (path: string) => withAuth(request(ctx.app).post(path), user),
    patch: (path: string) => withAuth(request(ctx.app).patch(path), user),
    delete: (path: string) => withAuth(request(ctx.app).delete(path), user),
  });

  const withAuth = (req: request.Test, user: TestUser | null) =>
    user ? req.set('Authorization', user.bearer) : req;

  beforeEach(async () => {
    ctx = createTestContext();
    admin = await ctx.createUser({ name: 'Admin' });
    alice = await ctx.createUser({ name: 'Alice' });
    bob = await ctx.createUser({ name: 'Bob' });

    const res = await as(alice)
      .post('/api/media?transcribe=false')
      .attach('file', Buffer.from('fake media bytes'), 'alice-private.mp3')
      .expect(201);
    aliceMediaId = res.body.data.id;
  });

  afterEach(async () => {
    await ctx.dispose();
  });

  it.each([
    ['GET', '/api/media'],
    ['POST', '/api/media'],
    ['POST', '/api/media/import'],
    ['GET', '/api/media/:id'],
    ['DELETE', '/api/media/:id'],
    ['GET', '/api/media/:id/content'],
    ['GET', '/api/media/:id/transcript'],
    ['POST', '/api/media/:id/transcriptions'],
    ['GET', '/api/media/:id/transcriptions'],
    ['GET', '/api/jobs/00000000-0000-4000-8000-000000000000'],
    ['POST', '/api/jobs/00000000-0000-4000-8000-000000000000/cancel'],
    ['GET', '/api/admin/users'],
    ['GET', '/api/auth/me'],
    ['GET', '/api/auth/sessions'],
  ])('%s %s requires authentication', async (method, path) => {
    const url = path.replace(':id', aliceMediaId);
    const res = await request(ctx.app)[method.toLowerCase() as 'get'](url).expect(401);

    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects anonymous uploads before writing anything to disk', async () => {
    await request(ctx.app)
      .post('/api/media')
      .attach('file', Buffer.alloc(64 * 1024), 'sneaky.mp3')
      .expect(401);

    expect(readdirSync(ctx.container.uploadTempDir)).toEqual([]);
  });

  it("hides other users' files entirely (404, never 403)", async () => {
    const list = await as(bob).get('/api/media').expect(200);
    expect(list.body.meta.total).toBe(0);

    for (const path of [
      `/api/media/${aliceMediaId}`,
      `/api/media/${aliceMediaId}/content`,
      `/api/media/${aliceMediaId}/transcript`,
      `/api/media/${aliceMediaId}/transcriptions`,
    ]) {
      expect((await as(bob).get(path).expect(404)).body.error.code).toBe('NOT_FOUND');
    }

    await as(bob).post(`/api/media/${aliceMediaId}/transcriptions`).expect(404);
    await as(bob).delete(`/api/media/${aliceMediaId}`).expect(404);
    await as(alice).get(`/api/media/${aliceMediaId}`).expect(200);
  });

  it("hides other users' jobs", async () => {
    const job = await as(alice).post(`/api/media/${aliceMediaId}/transcriptions`).expect(202);

    await as(bob).get(`/api/jobs/${job.body.data.id}`).expect(404);
    await as(bob).post(`/api/jobs/${job.body.data.id}/cancel`).expect(404);
    await as(alice).get(`/api/jobs/${job.body.data.id}`).expect(200);
  });

  it('issues media URL tokens that work only for that one file', async () => {
    const media = await as(alice).get(`/api/media/${aliceMediaId}`).expect(200);
    const streamUrl: string = media.body.data.playback.url;

    expect(streamUrl).toMatch(/\?token=/);
    await request(ctx.app).get(streamUrl).expect(200);

    const other = await as(alice)
      .post('/api/media?transcribe=false')
      .attach('file', Buffer.from('more bytes'), 'second.mp3')
      .expect(201);
    const token = new URL(streamUrl, 'http://x').searchParams.get('token');

    await request(ctx.app)
      .get(`/api/media/${other.body.data.id}/content?token=${token}`)
      .expect(401);
  });

  it('stops honouring media URL tokens once the session is revoked', async () => {
    const media = await as(alice).get(`/api/media/${aliceMediaId}`).expect(200);

    ctx.container.repositories.sessions.revokeAllForUser(alice.user.id, 'test');

    await request(ctx.app).get(media.body.data.playback.url).expect(401);
  });

  it('does not accept an API access token in the URL', async () => {
    await request(ctx.app)
      .get(`/api/media/${aliceMediaId}/content?token=${alice.accessToken}`)
      .expect(401);
  });

  it("keeps recordings private from administrators too (404, like anyone else's)", async () => {
    const job = await as(alice).post(`/api/media/${aliceMediaId}/transcriptions`).expect(202);

    // The old "everyone" listing is gone: an unknown query parameter is simply ignored.
    for (const path of ['/api/media', '/api/media?scope=all']) {
      expect((await as(admin).get(path).expect(200)).body.meta.total).toBe(0);
    }

    for (const path of [
      `/api/media/${aliceMediaId}`,
      `/api/media/${aliceMediaId}/content`,
      `/api/media/${aliceMediaId}/transcript`,
      `/api/media/${aliceMediaId}/transcript?format=txt`,
      `/api/media/${aliceMediaId}/transcriptions`,
      `/api/jobs/${job.body.data.id}`,
    ]) {
      expect((await as(admin).get(path).expect(404)).body.error.code).toBe('NOT_FOUND');
    }

    await as(admin).post(`/api/media/${aliceMediaId}/transcriptions`).expect(404);
    await as(admin).post(`/api/jobs/${job.body.data.id}/cancel`).expect(404);
    await as(admin).delete(`/api/media/${aliceMediaId}`).expect(404);
    await as(alice).get(`/api/media/${aliceMediaId}`).expect(200);
  });

  it('never exposes file owners in media responses', async () => {
    const media = await as(alice).get(`/api/media/${aliceMediaId}`).expect(200);
    expect(media.body.data).not.toHaveProperty('owner');
  });

  it('restricts server-side import and admin APIs to administrators', async () => {
    await as(alice).post('/api/media/import').send({ path: 'x.mp3' }).expect(403);
    await as(alice).get('/api/admin/users').expect(403);
    await as(alice).patch('/api/admin/settings').send({ signupEnabled: false }).expect(403);

    await as(admin).get('/api/admin/users').expect(200);
  });

  it('applies role changes immediately, without waiting for tokens to expire', async () => {
    await as(alice).get('/api/admin/users').expect(403);
    await as(admin).patch(`/api/admin/users/${alice.user.id}`).send({ role: 'admin' }).expect(200);
    await as(alice).get('/api/admin/users').expect(200);

    await as(admin).patch(`/api/admin/users/${alice.user.id}`).send({ role: 'user' }).expect(200);
    await as(alice).get('/api/admin/users').expect(403);
  });

  it('disabling a user signs them out everywhere at once', async () => {
    await as(admin)
      .patch(`/api/admin/users/${bob.user.id}`)
      .send({ status: 'disabled' })
      .expect(200);

    expect((await as(bob).get('/api/media').expect(401)).body.error.code).toBe('SESSION_REVOKED');
  });

  it('prevents admins from locking themselves out or removing the last admin', async () => {
    expect(
      (
        await as(admin)
          .patch(`/api/admin/users/${admin.user.id}`)
          .send({ role: 'user' })
          .expect(403)
      ).body.error.code,
    ).toBe('FORBIDDEN');

    await as(admin).patch(`/api/admin/users/${alice.user.id}`).send({ role: 'admin' }).expect(200);
    await as(alice)
      .patch(`/api/admin/users/${admin.user.id}`)
      .send({ status: 'disabled' })
      .expect(200);

    // Alice is now the only active admin; Admin (disabled) can't act, and Alice can't remove herself.
    expect(
      (
        await as(alice)
          .patch(`/api/admin/users/${alice.user.id}`)
          .send({ role: 'user' })
          .expect(403)
      ).body.error.code,
    ).toBe('FORBIDDEN');
  });

  it('refuses to demote the last active administrator', async () => {
    await as(admin).patch(`/api/admin/users/${alice.user.id}`).send({ role: 'admin' }).expect(200);
    await as(alice).patch(`/api/admin/users/${admin.user.id}`).send({ role: 'user' }).expect(200);

    // A different path to the same invariant, exercised at the service level.
    expect(() =>
      ctx.container.services.admin.updateUser(admin.auth, alice.user.id, { role: 'user' }),
    ).toThrow(/At least one active administrator/);
  });

  it('only shows dependency details on /api/health to administrators', async () => {
    const anonymous = await request(ctx.app).get('/api/health').expect(200);
    expect(anonymous.body.data.checks).toBeUndefined();
    expect(JSON.stringify(anonymous.body)).not.toContain('fake ffmpeg');

    expect((await as(alice).get('/api/health').expect(200)).body.data.checks).toBeUndefined();
    expect((await as(admin).get('/api/health').expect(200)).body.data.checks).toBeDefined();
  });
});
