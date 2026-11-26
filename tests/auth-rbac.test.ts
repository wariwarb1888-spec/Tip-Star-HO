import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createTipstarsApp } from '../src/server/app.ts';
import { generateTotpCode } from '../src/server/security.ts';

async function startTestServer(options?: { loginRateLimitMax?: number; authRateLimitMax?: number }) {
  const { app, db } = createTipstarsApp({
    dbPath: ':memory:',
    loginRateLimitMax: options?.loginRateLimitMax ?? 50,
    authRateLimitMax: options?.authRateLimitMax ?? 50,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    db,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
    },
  };
}

async function apiJson(
  baseUrl: string,
  path: string,
  init: RequestInit & { token?: string } = {}
) {
  const headers = new Headers(init.headers);
  if (init.token) {
    headers.set('Authorization', `Bearer ${init.token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, headers: res.headers, body };
}

test('Registration validates consent, unique username, scrypt hashing, and blocks admin self-assignment', async () => {
  const srv = await startTestServer();
  try {
    // 1. Reject missing terms/privacy consent
    const missingConsent = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Alice Builder',
        username: 'alicebuilder',
        email: 'alice@example.com',
        password: 'Password123!',
        country: 'United Kingdom',
        accountType: 'supporter',
        acceptTerms: false,
        acceptPrivacy: true,
      }),
    });
    assert.equal(missingConsent.status, 400);

    // 2. Reject privilege escalation on registration
    const escalationAttempt = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Mallory Escalate',
        username: 'mallory',
        email: 'mallory@example.com',
        password: 'Password123!',
        country: 'Canada',
        accountType: 'administrator',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(escalationAttempt.status, 403);

    // 3. Valid registration
    const created = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Alice Builder',
        username: 'AliceBuilder',
        email: 'alice@example.com',
        password: 'Password123!',
        country: 'United Kingdom',
        accountType: 'supporter',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(created.status, 201);
    assert.ok(typeof created.body.token === 'string');

    // Verify password is hashed via scrypt in DB, never plaintext
    const stored = srv.db.raw
      .prepare('SELECT password_hash, username FROM users WHERE email = ?')
      .get('alice@example.com') as { password_hash: string; username: string };
    assert.equal(stored.username, 'alicebuilder');
    assert.ok(stored.password_hash.includes(':'));
    assert.notEqual(stored.password_hash, 'Password123!');

    // 4. Reject duplicate username (case-insensitive)
    const duplicateUsername = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Bob Duplicate',
        username: 'ALICEBUILDER',
        email: 'bob@example.com',
        password: 'Password123!',
        country: 'Germany',
        accountType: 'supporter',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(duplicateUsername.status, 409);

    // 5. Reject privilege escalation via profile PATCH
    const patchEscalation = await apiJson(srv.baseUrl, '/api/account/profile', {
      method: 'PATCH',
      token: String(created.body.token),
      body: JSON.stringify({ accountType: 'administrator', fullName: 'Alice' }),
    });
    assert.equal(patchEscalation.status, 403);
  } finally {
    await srv.close();
  }
});

test('Server-enforced RBAC isolates Supporter, Creator, Organisation, and Administrator permissions', async () => {
  const srv = await startTestServer();
  try {
    // Register Supporter
    const sup = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Sam Supporter',
        username: 'samsup',
        email: 'sam@example.com',
        password: 'Password123!',
        country: 'UK',
        accountType: 'supporter',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    const supToken = String(sup.body.token);

    // Register Creator
    const cre = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Cara Creator',
        username: 'caradev',
        email: 'cara@example.com',
        password: 'Password123!',
        country: 'Germany',
        accountType: 'creator',
        bio: 'Building open-source developer tools and libraries.',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    const creToken = String(cre.body.token);

    // Register Organisation A and Organisation B
    const orgA = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Org A Lead',
        username: 'orga_lead',
        email: 'orga@example.com',
        password: 'Password123!',
        country: 'USA',
        accountType: 'organisation',
        organisationName: 'Org Alpha',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    const orgAToken = String(orgA.body.token);

    const orgB = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Org B Lead',
        username: 'orgb_lead',
        email: 'orgb@example.com',
        password: 'Password123!',
        country: 'France',
        accountType: 'organisation',
        organisationName: 'Org Beta',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    const orgBToken = String(orgB.body.token);

    // Bootstrap Administrator
    const admin = await apiJson(srv.baseUrl, '/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Root Admin',
        username: 'rootadmin',
        email: 'admin@tipstars.test',
        password: 'AdminPassword123!',
        country: 'UK',
      }),
    });
    assert.equal(admin.status, 201);
    const adminToken = String(admin.body.token);
    const adminUserId = String((admin.body.user as Record<string, unknown>).id);

    // A supporter must NOT access creator financial management
    const supFinancials = await apiJson(srv.baseUrl, '/api/creator/financials', { token: supToken });
    assert.equal(supFinancials.status, 403);

    // A creator CAN access creator financial management
    const creFinancials = await apiJson(srv.baseUrl, '/api/creator/financials', { token: creToken });
    assert.equal(creFinancials.status, 200);

    // A creator must NOT access administrative functions
    const creAdminUsers = await apiJson(srv.baseUrl, '/api/admin/users', { token: creToken });
    assert.equal(creAdminUsers.status, 403);
    const creAdminLogs = await apiJson(srv.baseUrl, '/api/admin/security-events', { token: creToken });
    assert.equal(creAdminLogs.status, 403);

    // Organisation A can access Org A workspace, but NOT Org B workspace
    const orgAList = await apiJson(srv.baseUrl, '/api/org', { token: orgAToken });
    const orgBList = await apiJson(srv.baseUrl, '/api/org', { token: orgBToken });
    const orgAId = String((orgAList.body.organisations as Array<{ id: string }>)[0].id);
    const orgBId = String((orgBList.body.organisations as Array<{ id: string }>)[0].id);

    const orgAAccessOwn = await apiJson(srv.baseUrl, `/api/org/${orgAId}`, { token: orgAToken });
    assert.equal(orgAAccessOwn.status, 200);

    const orgAAccessOther = await apiJson(srv.baseUrl, `/api/org/${orgBId}`, { token: orgAToken });
    assert.equal(orgAAccessOther.status, 403);

    // Administrator with explicit permissions CAN access admin routes
    const adminUsers = await apiJson(srv.baseUrl, '/api/admin/users', { token: adminToken });
    assert.equal(adminUsers.status, 200);

    // Administrator WITHOUT explicit 'security_logs:read' permission is blocked
    const updatePerms = await apiJson(
      srv.baseUrl,
      `/api/admin/users/${adminUserId}/permissions`,
      {
        method: 'PATCH',
        token: adminToken,
        body: JSON.stringify({ adminPermissions: ['users:read'] }),
      }
    );
    assert.equal(updatePerms.status, 200);

    const adminLogsDenied = await apiJson(srv.baseUrl, '/api/admin/security-events', {
      token: adminToken,
    });
    assert.equal(adminLogsDenied.status, 403);

    // Phase 1 public website endpoints still work and expose Creator Cara
    const publicCreators = await apiJson(srv.baseUrl, '/api/creators');
    assert.equal(publicCreators.status, 200);
    assert.equal((publicCreators.body.creators as unknown[]).length, 1);
  } finally {
    await srv.close();
  }
});

test('Account isolation, session revocation, anti-enumeration, rate limiting, and MFA TOTP', async () => {
  const srv = await startTestServer({ loginRateLimitMax: 3 });
  try {
    const u1 = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'User One',
        username: 'userone',
        email: 'one@example.com',
        password: 'Password123!',
        country: 'UK',
        accountType: 'supporter',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    const token1 = String(u1.body.token);
    const verifyToken1 = String(u1.body.verificationPreviewToken);

    const u2 = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'User Two',
        username: 'usertwo',
        email: 'two@example.com',
        password: 'Password123!',
        country: 'UK',
        accountType: 'supporter',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    const token2 = String(u2.body.token);

    // Email verification
    const verifyRes = await apiJson(srv.baseUrl, '/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token: verifyToken1 }),
    });
    assert.equal(verifyRes.status, 200);

    // Account isolation on sessions: User 2 cannot revoke User 1's session
    const u1Sessions = await apiJson(srv.baseUrl, '/api/account/sessions', { token: token1 });
    const u1SessionId = String((u1Sessions.body.sessions as Array<{ id: string }>)[0].id);

    const crossRevoke = await apiJson(srv.baseUrl, `/api/account/sessions/${u1SessionId}`, {
      method: 'DELETE',
      token: token2,
    });
    assert.equal(crossRevoke.status, 404);

    // Account isolation on data export
    const exportU1 = await apiJson(srv.baseUrl, '/api/account/export', { token: token1 });
    assert.equal(exportU1.status, 200);
    assert.equal((exportU1.body.account as Record<string, unknown>).username, 'userone');

    // Setup and enable TOTP MFA for User 1
    const mfaSetup = await apiJson(srv.baseUrl, '/api/account/mfa/setup', {
      method: 'POST',
      token: token1,
    });
    const secret = String(mfaSetup.body.secret);
    const validTotp = generateTotpCode(secret);

    const mfaEnable = await apiJson(srv.baseUrl, '/api/account/mfa/enable', {
      method: 'POST',
      token: token1,
      body: JSON.stringify({ code: validTotp }),
    });
    assert.equal(mfaEnable.status, 200);

    // Login with MFA enabled requires challenge verification
    const mfaLogin = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'one@example.com', password: 'Password123!' }),
    });
    assert.equal(mfaLogin.status, 200);
    assert.equal(mfaLogin.body.mfaRequired, true);
    const challengeToken = String(mfaLogin.body.mfaChallengeToken);

    const badMfaVerify = await apiJson(srv.baseUrl, '/api/auth/mfa/verify-login', {
      method: 'POST',
      body: JSON.stringify({ mfaChallengeToken: challengeToken, code: '000000' }),
    });
    assert.equal(badMfaVerify.status, 401);

    const goodMfaVerify = await apiJson(srv.baseUrl, '/api/auth/mfa/verify-login', {
      method: 'POST',
      body: JSON.stringify({
        mfaChallengeToken: challengeToken,
        code: generateTotpCode(secret),
      }),
    });
    assert.equal(goodMfaVerify.status, 200);
    const newMfaToken = String(goodMfaVerify.body.token);

    // Logout revokes session
    const logoutRes = await apiJson(srv.baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: newMfaToken,
    });
    assert.equal(logoutRes.status, 200);
    const afterLogout = await apiJson(srv.baseUrl, '/api/auth/me', { token: newMfaToken });
    assert.equal(afterLogout.status, 401);

    // Anti-enumeration on forgot-password
    const forgotReal = await apiJson(srv.baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: 'one@example.com' }),
    });
    const forgotFake = await apiJson(srv.baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: 'nobody@example.com' }),
    });
    assert.equal(forgotReal.status, 200);
    assert.equal(forgotFake.status, 200);
    assert.equal(forgotReal.body.message, forgotFake.body.message);

    // Anti-enumeration + Rate limiting on failed login
    const fail1 = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'two@example.com', password: 'WrongPassword' }),
    });
    const failUnknown = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'nonexistent@example.com', password: 'WrongPassword' }),
    });
    assert.equal(fail1.status, 401);
    assert.equal(failUnknown.status, 401);
    assert.equal(fail1.body.error, failUnknown.body.error);

    await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'two@example.com', password: 'WrongPassword' }),
    });
    await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'two@example.com', password: 'WrongPassword' }),
    });
    const rateLimited = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'two@example.com', password: 'WrongPassword' }),
    });
    assert.equal(rateLimited.status, 429);
    assert.ok(rateLimited.headers.get('retry-after'));
  } finally {
    await srv.close();
  }
});
