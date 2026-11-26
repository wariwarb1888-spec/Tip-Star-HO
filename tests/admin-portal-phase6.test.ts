import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTipstarsApp } from '../src/server/app.ts';
import { generateTotpCode } from '../src/server/security.ts';
import { verifyAuditLogChain } from '../src/server/adminPortal.ts';

async function startTestServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tipstars-phase6-'));
  const dbPath = path.join(tempDir, 'tipstars.sqlite');
  const { app, db } = createTipstarsApp({
    dbPath,
    loginRateLimitMax: 250,
    authRateLimitMax: 250,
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

async function registerUser(
  baseUrl: string,
  params: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    accountType: 'supporter' | 'creator' | 'organisation';
    country?: string;
  }
) {
  const res = await apiJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      ...params,
      country: params.country || 'Nigeria',
      acceptTerms: true,
      acceptPrivacy: true,
    }),
  });
  assert.equal(res.status, 201, `Register failed: ${JSON.stringify(res.body)}`);
  return res.body as { token: string; user: Record<string, any> };
}

async function enableTotpMfaForSession(baseUrl: string, token: string): Promise<string> {
  const setupRes = await apiJson(baseUrl, '/api/account/mfa/setup', {
    method: 'POST',
    token,
  });
  assert.equal(setupRes.status, 200, `MFA setup failed: ${JSON.stringify(setupRes.body)}`);
  const secret = String(setupRes.body.secret);
  const code = generateTotpCode(secret);
  const enableRes = await apiJson(baseUrl, '/api/account/mfa/enable', {
    method: 'POST',
    token,
    body: JSON.stringify({ code }),
  });
  assert.equal(enableRes.status, 200, `MFA enable failed: ${JSON.stringify(enableRes.body)}`);
  return secret;
}

async function loginWithMfa(
  baseUrl: string,
  identifier: string,
  password: string,
  mfaSecret: string
): Promise<{ token: string; user: Record<string, any> }> {
  const loginRes = await apiJson(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });
  assert.equal(loginRes.status, 200, `Login failed: ${JSON.stringify(loginRes.body)}`);
  assert.equal(loginRes.body.mfaRequired, true);

  const mfaChallengeToken = String(loginRes.body.mfaChallengeToken);
  const code = generateTotpCode(mfaSecret);
  const verifyRes = await apiJson(baseUrl, '/api/auth/mfa/verify-login', {
    method: 'POST',
    body: JSON.stringify({ mfaChallengeToken, code }),
  });
  assert.equal(verifyRes.status, 200, `MFA verify login failed: ${JSON.stringify(verifyRes.body)}`);
  return verifyRes.body as { token: string; user: Record<string, any> };
}

test('Phase 6: Admin portal access control, MFA enforcement, role isolation, step-up confirmation, immutability, and exports', async () => {
  const srv = await startTestServer();
  try {
    // 1. Register ordinary supporter, creator, and organisation accounts
    const supporter = await registerUser(srv.baseUrl, {
      fullName: 'Ada Supporter',
      username: 'ada_supporter6',
      email: 'ada.supporter6@example.com',
      password: 'SupporterPass#2026',
      accountType: 'supporter',
    });

    const creator = await registerUser(srv.baseUrl, {
      fullName: 'Kofi Builder',
      username: 'kofi_builder6',
      email: 'kofi.builder6@example.com',
      password: 'CreatorPass#2026',
      accountType: 'creator',
    });

    const orgOwner = await registerUser(srv.baseUrl, {
      fullName: 'Tunde Org',
      username: 'tunde_org6',
      email: 'tunde.org6@example.com',
      password: 'OrgOwnerPass#2026',
      accountType: 'organisation',
    });

    // Ensure creator profile & published project exist
    const onboardRes = await apiJson(srv.baseUrl, '/api/creators/onboard', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        username: 'kofi_builder6',
        displayName: 'Kofi Builder',
        bio: 'Building open-source hardware tools and educational documentation.',
        category: 'technology',
        country: 'Ghana',
      }),
    });
    assert.equal(onboardRes.status, 200);

    const projRes = await apiJson(srv.baseUrl, '/api/projects', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        title: 'Solar Telemetry Node',
        summary: 'Open-source solar microgrid telemetry firmware and dashboard.',
        description:
          'Complete firmware and hardware schematics for resilient community solar microgrids.',
        category: 'technology',
        status: 'published',
      }),
    });
    assert.equal(projRes.status, 201);
    const projectSlug = String(projRes.body.project.slug);

    // 2. Ordinary users (supporter, creator, organisation) are strictly blocked from ALL /api/admin/portal/* routes
    const adminEndpoints: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [
      { method: 'GET', path: '/api/admin/portal/overview' },
      { method: 'GET', path: '/api/admin/portal/users' },
      { method: 'GET', path: '/api/admin/portal/transactions' },
      { method: 'GET', path: '/api/admin/portal/content' },
      { method: 'GET', path: '/api/admin/portal/audit-logs' },
      { method: 'GET', path: '/api/admin/portal/exports/financial?format=csv' },
      { method: 'GET', path: '/api/admin/portal/admins' },
      { method: 'POST', path: '/api/admin/portal/ledger/adjust', body: { amountMinor: 99999 } },
    ];

    for (const actor of [supporter, creator, orgOwner]) {
      for (const ep of adminEndpoints) {
        const res = await apiJson(srv.baseUrl, ep.path, {
          method: ep.method,
          token: actor.token,
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        });
        assert.equal(
          res.status,
          403,
          `Expected 403 for ${actor.user.accountType} on ${ep.method} ${ep.path}, got ${res.status}`
        );
      }
    }

    // 3. Bootstrap Super Administrator — MUST be blocked without MFA, then succeed once MFA is enabled
    const superPass = 'SuperAdmin#2026!Secure';
    const bootRes = await apiJson(srv.baseUrl, '/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Chief Platform Admin',
        username: 'super_chief',
        email: 'chief@tipstars.test',
        password: superPass,
        country: 'United Kingdom',
      }),
    });
    assert.equal(bootRes.status, 201);
    const preMfaToken = String(bootRes.body.token);
    assert.equal(bootRes.body.user.mfaEnabled, false);
    assert.equal(bootRes.body.user.adminRole, 'super_admin');

    const blockedNoMfa = await apiJson(srv.baseUrl, '/api/admin/portal/overview', {
      token: preMfaToken,
    });
    assert.equal(blockedNoMfa.status, 403);
    assert.equal(blockedNoMfa.body.code, 'ADMIN_MFA_REQUIRED');

    // Enroll TOTP MFA and re-authenticate with MFA challenge
    const superMfaSecret = await enableTotpMfaForSession(srv.baseUrl, preMfaToken);
    const superAuth = await loginWithMfa(srv.baseUrl, 'super_chief', superPass, superMfaSecret);
    assert.equal(superAuth.user.mfaEnabled, true);

    const overviewOk = await apiJson(srv.baseUrl, '/api/admin/portal/overview', {
      token: superAuth.token,
    });
    assert.equal(overviewOk.status, 200);
    assert.ok(overviewOk.body.overview.metrics.registeredUsers >= 4);

    // 4. Create a settled tip and a pending withdrawal so financial governance can be tested
    const intentRes = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: supporter.token,
      body: JSON.stringify({
        creatorUsername: 'kofi_builder6',
        projectSlug,
        currency: 'USD',
        grossAmountMinor: 5000,
        frequency: 'one_time',
        provider: 'simulated_test',
        note: 'Great microgrid telemetry!',
      }),
    });
    assert.equal(intentRes.status, 201);
    const intentId = String(intentRes.body.intent.id);

    const settleRes = await apiJson(srv.baseUrl, `/api/payments/test-simulate/${intentId}`, {
      method: 'POST',
      body: JSON.stringify({ outcome: 'succeed' }),
    });
    assert.equal(settleRes.status, 200);

    const payoutAccRes = await apiJson(srv.baseUrl, '/api/payout-accounts', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'kofi_builder6',
        provider: 'simulated_test',
        accountType: 'international_bank',
        currency: 'USD',
        country: 'Ghana',
        bankName: 'Test Global Bank',
        accountHolderName: 'Kofi Builder',
        accountNumber: '1234567890',
      }),
    });
    assert.equal(payoutAccRes.status, 201);
    const payoutAccountId = String(payoutAccRes.body.payoutAccount.id);

    // 5. Direct ledger mutation is ALWAYS prohibited (403) even for Super Admin with MFA
    const directLedgerAttempt = await apiJson(srv.baseUrl, '/api/admin/portal/ledger/adjust', {
      method: 'POST',
      token: superAuth.token,
      body: JSON.stringify({ creatorUsername: 'kofi_builder6', amountMinor: 500000 }),
    });
    assert.equal(directLedgerAttempt.status, 403);

    // 6. Step-Up Confirmation enforcement on creating scoped admin roles
    const missingStepUp = await apiJson(srv.baseUrl, '/api/admin/portal/admins', {
      method: 'POST',
      token: superAuth.token,
      body: JSON.stringify({
        fullName: 'Finance Lead',
        username: 'finance_lead6',
        email: 'finance6@tipstars.test',
        password: 'FinancePass#2026',
        country: 'United Kingdom',
        adminRole: 'finance_admin',
      }),
    });
    assert.equal(missingStepUp.status, 403);
    assert.equal(missingStepUp.body.code, 'STEP_UP_CONFIRMATION_REQUIRED');

    const badTotpStepUp = await apiJson(srv.baseUrl, '/api/admin/portal/admins', {
      method: 'POST',
      token: superAuth.token,
      body: JSON.stringify({
        fullName: 'Finance Lead',
        username: 'finance_lead6',
        email: 'finance6@tipstars.test',
        password: 'FinancePass#2026',
        country: 'United Kingdom',
        adminRole: 'finance_admin',
        confirmationPhrase: 'CONFIRM',
        confirmTotpCode: '000000',
      }),
    });
    assert.equal(badTotpStepUp.status, 403);

    // Helper to create & MFA-enable scoped admin roles
    const createScopedAdmin = async (
      fullName: string,
      username: string,
      email: string,
      password: string,
      adminRole: 'finance_admin' | 'compliance_admin' | 'support_admin' | 'content_moderator'
    ) => {
      const createRes = await apiJson(srv.baseUrl, '/api/admin/portal/admins', {
        method: 'POST',
        token: superAuth.token,
        body: JSON.stringify({
          fullName,
          username,
          email,
          password,
          country: 'United Kingdom',
          adminRole,
          confirmationPhrase: 'CONFIRM',
          confirmTotpCode: generateTotpCode(superMfaSecret),
        }),
      });
      assert.equal(createRes.status, 201, `Failed creating ${adminRole}: ${JSON.stringify(createRes.body)}`);

      const initialLogin = await apiJson(srv.baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: username, password }),
      });
      assert.equal(initialLogin.status, 200);
      const mfaSecret = await enableTotpMfaForSession(srv.baseUrl, String(initialLogin.body.token));
      const authed = await loginWithMfa(srv.baseUrl, username, password, mfaSecret);
      return { ...authed, mfaSecret, password };
    };

    const financeAdmin = await createScopedAdmin(
      'Ada Finance',
      'ada_fin6',
      'ada.fin6@tipstars.test',
      'FinanceRole#2026',
      'finance_admin'
    );
    const complianceAdmin = await createScopedAdmin(
      'Bola Compliance',
      'bola_comp6',
      'bola.comp6@tipstars.test',
      'ComplianceRole#2026',
      'compliance_admin'
    );
    const supportAdmin = await createScopedAdmin(
      'Sam Support',
      'sam_sup6',
      'sam.sup6@tipstars.test',
      'SupportRole#2026',
      'support_admin'
    );
    const contentMod = await createScopedAdmin(
      'Lina Moderator',
      'lina_mod6',
      'lina.mod6@tipstars.test',
      'ModeratorRole#2026',
      'content_moderator'
    );

    // 7. Verify strict permission isolation across all 5 admin roles
    // Content Moderator CAN feature projects & edit homepage, CANNOT access financials/suspensions/exports/admins
    assert.equal(
      (
        await apiJson(srv.baseUrl, `/api/admin/portal/projects/${projectSlug}/feature`, {
          method: 'PATCH',
          token: contentMod.token,
          body: JSON.stringify({ isFeatured: true }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiJson(srv.baseUrl, '/api/admin/portal/content/homepage', {
          method: 'PATCH',
          token: contentMod.token,
          body: JSON.stringify({
            heroHeadline: 'See a Build You Believe In? Tip It.',
            announcementBanner: 'Featured Engineering Showcase Now Live',
          }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiJson(srv.baseUrl, '/api/admin/portal/transactions', {
          token: contentMod.token,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiJson(srv.baseUrl, `/api/admin/portal/users/${supporter.user.id}/suspend`, {
          method: 'POST',
          token: contentMod.token,
          body: JSON.stringify({ reason: 'Unauthorized attempt' }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiJson(srv.baseUrl, '/api/admin/portal/exports/financial?format=csv', {
          token: contentMod.token,
        })
      ).status,
      403
    );

    // Verify public homepage & featured projects reflect Content Moderator's updates
    const publicHomepage = await apiJson(srv.baseUrl, '/api/public/homepage-content');
    assert.equal(publicHomepage.status, 200);
    assert.equal(
      publicHomepage.body.content.announcementBanner,
      'Featured Engineering Showcase Now Live'
    );
    const featuredProjects = await apiJson(srv.baseUrl, '/api/projects?tab=featured');
    assert.equal(featuredProjects.status, 200);
    assert.ok(
      featuredProjects.body.projects.some(
        (p: any) => p.project?.slug === projectSlug || p.slug === projectSlug
      )
    );

    // Support Admin CAN inspect masked user details & read transactions, CANNOT refund, suspend, or mutate config
    const supportUserList = await apiJson(srv.baseUrl, '/api/admin/portal/users?q=ada_supporter6', {
      token: supportAdmin.token,
    });
    assert.equal(supportUserList.status, 200);
    assert.equal(supportUserList.body.users.length, 1);
    assert.ok(supportUserList.body.users[0].emailMasked.includes('***@'));
    assert.equal(supportUserList.body.users[0].email, undefined, 'Plaintext email must not be exposed');
    assert.equal(
      (await apiJson(srv.baseUrl, '/api/admin/portal/transactions', { token: supportAdmin.token })).status,
      200
    );
    assert.equal(
      (
        await apiJson(srv.baseUrl, '/api/admin/portal/refunds', {
          method: 'POST',
          token: supportAdmin.token,
          body: JSON.stringify({ intentId, confirmationPhrase: 'CONFIRM', confirmPassword: supportAdmin.password }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiJson(srv.baseUrl, `/api/admin/portal/users/${supporter.user.id}/suspend`, {
          method: 'POST',
          token: supportAdmin.token,
          body: JSON.stringify({ reason: 'Should be forbidden' }),
        })
      ).status,
      403
    );

    // Compliance Admin CAN suspend & restore users (revoking sessions) & verify emails, CANNOT issue refunds
    const suspendRes = await apiJson(
      srv.baseUrl,
      `/api/admin/portal/users/${supporter.user.id}/suspend`,
      {
        method: 'POST',
        token: complianceAdmin.token,
        body: JSON.stringify({ reason: 'Compliance investigation hold' }),
      }
    );
    assert.equal(suspendRes.status, 200);

    // Supporter's existing session is immediately revoked and login is blocked
    const revokedSessionRes = await apiJson(srv.baseUrl, '/api/auth/me', {
      token: supporter.token,
    });
    assert.equal(revokedSessionRes.status, 401);

    const blockedLoginRes = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'ada_supporter6', password: 'SupporterPass#2026' }),
    });
    assert.equal(blockedLoginRes.status, 403);

    // Restore supporter account and confirm login works again
    const restoreRes = await apiJson(
      srv.baseUrl,
      `/api/admin/portal/users/${supporter.user.id}/restore`,
      {
        method: 'POST',
        token: complianceAdmin.token,
        body: JSON.stringify({ note: 'Cleared after review' }),
      }
    );
    assert.equal(restoreRes.status, 200);

    const restoredLogin = await apiJson(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'ada_supporter6', password: 'SupporterPass#2026' }),
    });
    assert.equal(restoredLogin.status, 200);

    // Compliance Admin CANNOT issue refunds
    assert.equal(
      (
        await apiJson(srv.baseUrl, '/api/admin/portal/refunds', {
          method: 'POST',
          token: complianceAdmin.token,
          body: JSON.stringify({
            intentId,
            confirmationPhrase: 'CONFIRM',
            confirmTotpCode: generateTotpCode(complianceAdmin.mfaSecret),
          }),
        })
      ).status,
      403
    );

    // Finance Admin CAN verify payout account, approve withdrawal (step-up), update commission (step-up), reconcile, and export CSV
    // CANNOT suspend users or edit homepage content or provision admins
    assert.equal(
      (
        await apiJson(srv.baseUrl, `/api/admin/portal/users/${supporter.user.id}/suspend`, {
          method: 'POST',
          token: financeAdmin.token,
          body: JSON.stringify({ reason: 'Unauthorized' }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiJson(srv.baseUrl, '/api/admin/portal/content/homepage', {
          method: 'PATCH',
          token: financeAdmin.token,
          body: JSON.stringify({ announcementBanner: 'Hacked' }),
        })
      ).status,
      403
    );

    const verifyPayoutAcc = await apiJson(
      srv.baseUrl,
      `/api/admin/portal/payout-accounts/${payoutAccountId}/verify`,
      {
        method: 'POST',
        token: financeAdmin.token,
        body: JSON.stringify({ status: 'verified' }),
      }
    );
    assert.equal(verifyPayoutAcc.status, 200);

    const reqWithdraw = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'kofi_builder6',
        payoutAccountId,
        currency: 'USD',
        amountMinor: 2000,
      }),
    });
    assert.equal(reqWithdraw.status, 201);
    const withdrawalId = String(reqWithdraw.body.withdrawal.id);

    const approveWithdraw = await apiJson(
      srv.baseUrl,
      `/api/admin/portal/withdrawals/${withdrawalId}/approve`,
      {
        method: 'POST',
        token: financeAdmin.token,
        body: JSON.stringify({
          action: 'approve',
          confirmationPhrase: 'CONFIRM',
          confirmTotpCode: generateTotpCode(financeAdmin.mfaSecret),
        }),
      }
    );
    assert.equal(approveWithdraw.status, 200);
    assert.equal(approveWithdraw.body.withdrawal.status, 'processing');

    const configUpdate = await apiJson(srv.baseUrl, '/api/admin/portal/financials/config', {
      method: 'PATCH',
      token: financeAdmin.token,
      body: JSON.stringify({
        commissionBps: 600,
        confirmationPhrase: 'CONFIRM',
        confirmTotpCode: generateTotpCode(financeAdmin.mfaSecret),
      }),
    });
    assert.equal(configUpdate.status, 200);
    assert.equal(configUpdate.body.config.commissionBps, 600);

    const reconRes = await apiJson(srv.baseUrl, '/api/admin/portal/reconciliation', {
      token: financeAdmin.token,
    });
    assert.equal(reconRes.status, 200);
    assert.equal(reconRes.body.reconciliation.allBalanced, true);

    const csvExport = await apiJson(srv.baseUrl, '/api/admin/portal/exports/financial?format=csv', {
      token: financeAdmin.token,
    });
    assert.equal(csvExport.status, 200);
    assert.ok(csvExport.rawText.includes('TransactionRef,Environment,CreatorUsername'));
    assert.ok(csvExport.rawText.includes('kofi_builder6'));

    const auditExport = await apiJson(srv.baseUrl, '/api/admin/portal/exports/audit?format=json', {
      token: financeAdmin.token,
    });
    assert.equal(auditExport.status, 200);
    assert.equal(auditExport.body.chainValid, true);
    assert.ok(auditExport.body.records.some((r: any) => r.actionType === 'report_exported'));

    // 8. Verify SQLite immutability triggers prevent tampering with admin_audit_logs & ledger tables
    assert.throws(() => {
      srv.db.raw.prepare("UPDATE admin_audit_logs SET summary = 'tampered'").run();
    }, /immutable/i);
    assert.throws(() => {
      srv.db.raw.prepare('DELETE FROM admin_audit_logs').run();
    }, /immutable/i);
    assert.throws(() => {
      srv.db.raw.prepare("UPDATE ledger_entries SET amount_minor = 9999999").run();
    }, /immutable/i);

    assert.equal(verifyAuditLogChain(srv.db), true);
  } finally {
    await srv.close();
  }
});
