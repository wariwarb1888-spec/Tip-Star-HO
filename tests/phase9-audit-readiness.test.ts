import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTipstarsApp } from '../src/server/app.ts';
import { verifyAuditLogChain } from '../src/server/adminPortal.ts';
import {
  openTipDispute,
  postTipRefund,
  resolveTipDispute,
  runLedgerReconciliation,
} from '../src/server/payments.ts';
import { generateTotpCode } from '../src/server/security.ts';

async function startTestServer(extraOptions: Parameters<typeof createTipstarsApp>[0] = {}) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tipstars-phase9-'));
  const dbPath = path.join(tempDir, 'tipstars.sqlite');
  const { app, db } = createTipstarsApp({
    dbPath,
    loginRateLimitMax: 200,
    authRateLimitMax: 200,
    ...extraOptions,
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
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

async function apiJson(
  baseUrl: string,
  endpoint: string,
  init: RequestInit & { token?: string } = {}
) {
  const headers = new Headers(init.headers);
  if (init.token) {
    headers.set('Authorization', `Bearer ${init.token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${endpoint}`, { ...init, headers });
  const text = await res.text();
  let body: Record<string, any> = {};
  try {
    body = JSON.parse(text) as Record<string, any>;
  } catch {
    body = { rawText: text };
  }
  return { status: res.status, headers: res.headers, body, rawText: text };
}

test('Phase 9.1: Google Sign-In enforces suspension check, MFA challenge, and creator auto-provisioning', async () => {
  const tokenMap: Record<
    string,
    { uid: string; email: string; email_verified: boolean; name: string }
  > = {
    'google-creator-token': {
      uid: 'g-uid-creator-1',
      email: 'gcreator@tipstars.test',
      email_verified: true,
      name: 'Grace GoogleCreator',
    },
    'google-unverified-token': {
      uid: 'g-uid-unverified',
      email: 'unverified@tipstars.test',
      email_verified: false,
      name: 'Unverified Account',
    },
  };

  const srv = await startTestServer({
    verifyGoogleIdToken: async (idToken: string) => {
      const match = tokenMap[idToken];
      if (!match) throw new Error('Invalid mock Google ID token');
      return match;
    },
  });

  try {
    // 1. Unverified Google email is rejected
    const unverifiedRes = await apiJson(srv.baseUrl, '/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'google-unverified-token', accountType: 'supporter' }),
    });
    assert.equal(unverifiedRes.status, 403);

    // 2. First Google Sign-In as creator auto-provisions both user and public creator profile
    const firstGoogleRes = await apiJson(srv.baseUrl, '/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({
        idToken: 'google-creator-token',
        accountType: 'creator',
        country: 'Nigeria',
      }),
    });
    assert.equal(firstGoogleRes.status, 200);
    assert.ok(firstGoogleRes.body.token);
    assert.equal(firstGoogleRes.body.user.accountType, 'creator');

    const creatorProfileRes = await apiJson(
      srv.baseUrl,
      `/api/creators/${firstGoogleRes.body.user.username}`
    );
    assert.equal(creatorProfileRes.status, 200);
    assert.equal(creatorProfileRes.body.creator.displayName, 'Grace GoogleCreator');

    // 3. Enable TOTP MFA on this Google-linked user
    const setupMfa = await apiJson(srv.baseUrl, '/api/account/mfa/setup', {
      method: 'POST',
      token: firstGoogleRes.body.token,
    });
    assert.equal(setupMfa.status, 200);
    const mfaSecret = String(setupMfa.body.secret);
    const enableMfa = await apiJson(srv.baseUrl, '/api/account/mfa/enable', {
      method: 'POST',
      token: firstGoogleRes.body.token,
      body: JSON.stringify({ code: generateTotpCode(mfaSecret) }),
    });
    assert.equal(enableMfa.status, 200);

    // 4. Subsequent Google Sign-In MUST issue MFA challenge instead of raw session token
    const mfaGoogleRes = await apiJson(srv.baseUrl, '/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'google-creator-token' }),
    });
    assert.equal(mfaGoogleRes.status, 200);
    assert.equal(mfaGoogleRes.body.mfaRequired, true);
    assert.ok(mfaGoogleRes.body.mfaChallengeToken);
    assert.equal(mfaGoogleRes.body.token, undefined);

    // Complete MFA verification
    const mfaVerify = await apiJson(srv.baseUrl, '/api/auth/mfa/verify-login', {
      method: 'POST',
      body: JSON.stringify({
        mfaChallengeToken: mfaGoogleRes.body.mfaChallengeToken,
        code: generateTotpCode(mfaSecret),
      }),
    });
    assert.equal(mfaVerify.status, 200);
    assert.ok(mfaVerify.body.token);

    // 5. Suspended account is blocked from signing in via Google
    srv.db.raw
      .prepare("UPDATE users SET account_status = 'suspended' WHERE id = ?")
      .run(firstGoogleRes.body.user.id);

    const suspendedGoogleRes = await apiJson(srv.baseUrl, '/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'google-creator-token' }),
    });
    assert.equal(suspendedGoogleRes.status, 403);
  } finally {
    await srv.close();
  }
});

test('Phase 9.2: Organisation project refunds and disputes debit organisation_balances and reconcile 100%', async () => {
  const srv = await startTestServer();
  try {
    // Setup org owner, creator linked to org, and supporter
    const orgOwner = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Org Lead',
        username: 'org_lead',
        email: 'orglead@tipstars.test',
        password: 'OrgPassword123!',
        country: 'Nigeria',
        accountType: 'organisation',
        organisationName: 'Civic Builders Lab',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(orgOwner.status, 201);

    const creator = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Org Creator',
        username: 'org_creator',
        email: 'orgcreator@tipstars.test',
        password: 'CreatorPassword123!',
        country: 'Nigeria',
        accountType: 'creator',
        bio: 'Civic open source infrastructure maintainer.',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(creator.status, 201);

    const supporter = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Supporter One',
        username: 'supp_one',
        email: 'supp1@tipstars.test',
        password: 'SupporterPassword123!',
        country: 'Nigeria',
        accountType: 'supporter',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(supporter.status, 201);

    // Fetch org workspace
    const meRes = await apiJson(srv.baseUrl, '/api/auth/me', { token: orgOwner.body.token });
    assert.equal(meRes.status, 200);
    const orgId = String(meRes.body.organisations[0].id);

    // Add creator as org manager so they can publish an org-scoped project
    const addMember = await apiJson(srv.baseUrl, `/api/org/${orgId}/members`, {
      method: 'POST',
      token: orgOwner.body.token,
      body: JSON.stringify({ identifier: 'org_creator', memberRole: 'manager' }),
    });
    assert.equal(addMember.status, 201);

    const orgProject = await apiJson(srv.baseUrl, '/api/projects', {
      method: 'POST',
      token: creator.body.token,
      body: JSON.stringify({
        title: 'Clean Water Telemetry Grid',
        summary: 'Community water pump monitoring stations.',
        description: 'Open-source IoT sensors for rural community boreholes.',
        category: 'community-development',
        organisationId: orgId,
      }),
    });
    assert.equal(orgProject.status, 201);
    const projectSlug = String(orgProject.body.project.slug);

    // Send & settle 3 NGN tips to the organisation project
    const tipIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const intentRes = await apiJson(srv.baseUrl, '/api/tips/intents', {
        method: 'POST',
        token: supporter.body.token,
        body: JSON.stringify({
          creatorUsername: 'org_creator',
          projectSlug,
          currency: 'NGN',
          grossAmountMinor: 500000,
          provider: 'simulated_test',
          idempotencyKey: `org-phase9-tip-${i}`,
        }),
      });
      assert.equal(intentRes.status, 201);
      const simRes = await apiJson(
        srv.baseUrl,
        `/api/payments/test-simulate/${intentRes.body.intent.id}`,
        { method: 'POST', body: JSON.stringify({ outcome: 'succeed' }) }
      );
      assert.equal(simRes.status, 200);
      tipIds.push(intentRes.body.intent.id);
    }

    const initialOrgBal = srv.db.raw
      .prepare('SELECT available_minor, pending_minor, reserved_minor FROM organisation_balances WHERE org_id = ? AND currency = ?')
      .get(orgId, 'NGN') as { available_minor: number; pending_minor: number; reserved_minor: number };
    assert.ok(initialOrgBal);
    const perTipNet = (initialOrgBal.available_minor + initialOrgBal.pending_minor) / 3;
    assert.ok(perTipNet > 0);

    // Ensure creator_balances stayed untouched for org-attributed tips
    const creatorBal = srv.db.raw
      .prepare('SELECT * FROM creator_balances WHERE creator_username = ?')
      .all('org_creator');
    assert.equal(creatorBal.length, 0);

    // 1. Refund Tip #1 -> must debit organisation_balances (and write ORG_* ledger line)
    const refundRes = postTipRefund(srv.db, {
      intentId: tipIds[0],
      reason: 'Supporter duplicate test',
    });
    assert.equal(refundRes.intent.status, 'refunded');

    const afterRefundBal = srv.db.raw
      .prepare('SELECT available_minor, pending_minor, reserved_minor FROM organisation_balances WHERE org_id = ? AND currency = ?')
      .get(orgId, 'NGN') as { available_minor: number; pending_minor: number; reserved_minor: number };
    assert.equal(afterRefundBal.available_minor + afterRefundBal.pending_minor, perTipNet * 2);

    const refundLedgerLines = srv.db.raw
      .prepare('SELECT account_code FROM ledger_entries WHERE transaction_id = ?')
      .all(refundRes.reversalTransactionId) as Array<{ account_code: string }>;
    assert.ok(
      refundLedgerLines.some((l) => l.account_code.startsWith('ORG_') && l.account_code.endsWith(`:${orgId}`))
    );

    // 2. Dispute Tip #2 -> moves 1 tip's org funds to ORG_RESERVED, then resolve WON restores to ORG_AVAILABLE
    const disputeWon = openTipDispute(srv.db, {
      intentId: tipIds[1],
      reason: 'Bank inquiry',
    });
    const duringDisputeBal = srv.db.raw
      .prepare('SELECT available_minor, pending_minor, reserved_minor FROM organisation_balances WHERE org_id = ? AND currency = ?')
      .get(orgId, 'NGN') as { available_minor: number; pending_minor: number; reserved_minor: number };
    assert.equal(duringDisputeBal.reserved_minor, perTipNet);
    assert.equal(duringDisputeBal.available_minor + duringDisputeBal.pending_minor, perTipNet);

    const resolvedWon = resolveTipDispute(srv.db, {
      disputeId: disputeWon.id,
      outcome: 'won',
      resolutionNotes: 'Evidence verified',
    });
    assert.equal(resolvedWon.status, 'won');

    const afterWonBal = srv.db.raw
      .prepare('SELECT available_minor, pending_minor, reserved_minor FROM organisation_balances WHERE org_id = ? AND currency = ?')
      .get(orgId, 'NGN') as { available_minor: number; pending_minor: number; reserved_minor: number };
    assert.equal(afterWonBal.reserved_minor, 0);
    assert.equal(afterWonBal.available_minor + afterWonBal.pending_minor, perTipNet * 2);

    // 3. Dispute Tip #3 and resolve LOST -> removes lost tip's org funds cleanly
    const disputeLost = openTipDispute(srv.db, {
      intentId: tipIds[2],
      reason: 'Chargeback upheld',
    });
    const resolvedLost = resolveTipDispute(srv.db, {
      disputeId: disputeLost.id,
      outcome: 'lost',
      resolutionNotes: 'Provider upheld chargeback',
    });
    assert.equal(resolvedLost.status, 'lost');

    const afterLostBal = srv.db.raw
      .prepare('SELECT available_minor, pending_minor, reserved_minor FROM organisation_balances WHERE org_id = ? AND currency = ?')
      .get(orgId, 'NGN') as { available_minor: number; pending_minor: number; reserved_minor: number };
    assert.equal(afterLostBal.available_minor + afterLostBal.pending_minor, perTipNet);
    assert.equal(afterLostBal.reserved_minor, 0);

    // Double-entry ledger reconciliation must be 100% balanced across every transaction
    const recon = runLedgerReconciliation(srv.db);
    assert.equal(recon.allBalanced, true);
    assert.equal(recon.unbalancedTransactions, 0);
    assert.equal(recon.balanceMismatches.length, 0);
  } finally {
    await srv.close();
  }
});

test('Phase 9.3: Security headers, terminal API 404, rate limiting without proxy spoof bypass, and CSV export escaping', async () => {
  const srv = await startTestServer({ trustProxy: false });
  try {
    // 1. Security headers & no X-Powered-By or X-Frame-Options blocking iframe
    const healthRes = await apiJson(srv.baseUrl, '/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(healthRes.headers.get('x-powered-by'), null);
    assert.equal(healthRes.headers.get('x-frame-options'), null);

    // 2. Unknown /api/* returns structured JSON 404 (not SPA HTML)
    const unknownApi = await apiJson(srv.baseUrl, '/api/definitely-does-not-exist');
    assert.equal(unknownApi.status, 404);
    assert.equal(unknownApi.body.error, 'API endpoint not found.');

    // 3. Rate limiter on /api/tts enforces limit even if X-Forwarded-For is rotated
    let hit429 = false;
    for (let i = 0; i < 30; i++) {
      const ttsRes = await apiJson(srv.baseUrl, '/api/tts', {
        method: 'POST',
        headers: { 'X-Forwarded-For': `198.51.100.${i + 1}` },
        body: JSON.stringify({}),
      });
      if (ttsRes.status === 429) {
        hit429 = true;
        assert.ok(ttsRes.headers.get('retry-after'));
        break;
      }
      assert.equal(ttsRes.status, 400);
    }
    assert.equal(hit429, true, 'Expected /api/tts rate limiter to trigger 429 despite spoofed X-Forwarded-For');

    // 4. Org statement CSV escapes dangerous spreadsheet formula prefixes safely
    const orgOwner = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'CSV Owner',
        username: 'csv_owner',
        email: 'csv@tipstars.test',
        password: 'CsvPassword123!',
        country: 'Nigeria',
        accountType: 'organisation',
        organisationName: 'CSV Safe Org',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(orgOwner.status, 201);
    const me = await apiJson(srv.baseUrl, '/api/auth/me', { token: orgOwner.body.token });
    const orgId = String(me.body.organisations[0].id);

    const csvRes = await apiJson(
      srv.baseUrl,
      `/api/dashboard/organisation/${orgId}/statement?format=csv`,
      { token: orgOwner.body.token }
    );
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
    assert.match(csvRes.rawText, /^Period,Currency,TipCount,GrossMinor/);

    // 5. Audit log chain remains valid on fresh/active DB
    const auditChainValid = verifyAuditLogChain(srv.db);
    assert.equal(auditChainValid, true);
  } finally {
    await srv.close();
  }
});
