import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createTipstarsApp } from '../src/server/app.ts';
import { generateTotpCode } from '../src/server/security.ts';
import {
  getPlatformFinancialConfig,
  getProviderAdapter,
  ProviderAdapterError,
} from '../src/server/payments.ts';

async function startTestServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tipstars-phase7-'));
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
  assert.equal(setupRes.status, 200);
  const secret = String(setupRes.body.secret);
  const enableRes = await apiJson(baseUrl, '/api/account/mfa/enable', {
    method: 'POST',
    token,
    body: JSON.stringify({ code: generateTotpCode(secret) }),
  });
  assert.equal(enableRes.status, 200);
  return secret;
}

async function bootstrapSuperAdminWithMfa(baseUrl: string) {
  const password = 'SuperPhase7#Password';
  const boot = await apiJson(baseUrl, '/api/auth/bootstrap-admin', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Phase7 Super Admin',
      username: 'phase7_super',
      email: 'phase7super@tipstars.test',
      password,
      country: 'Nigeria',
    }),
  });
  assert.equal(boot.status, 201);
  const secret = await enableTotpMfaForSession(baseUrl, String(boot.body.token));
  const login = await apiJson(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: 'phase7_super', password }),
  });
  assert.equal(login.status, 200);
  const verify = await apiJson(baseUrl, '/api/auth/mfa/verify-login', {
    method: 'POST',
    body: JSON.stringify({
      mfaChallengeToken: login.body.mfaChallengeToken,
      code: generateTotpCode(secret),
    }),
  });
  assert.equal(verify.status, 200);
  return { token: String(verify.body.token), mfaSecret: secret, user: verify.body.user };
}

test('Phase 7: Configurable currency framework (NGN default, explicit FX disclosure, no silent conversion)', async () => {
  const srv = await startTestServer();
  try {
    const admin = await bootstrapSuperAdminWithMfa(srv.baseUrl);
    const creator = await registerUser(srv.baseUrl, {
      fullName: 'Chidi Creator',
      username: 'chidi_ngn7',
      email: 'chidi7@tipstars.test',
      password: 'CreatorPass#2026',
      accountType: 'creator',
      country: 'Nigeria',
    });
    const supporter = await registerUser(srv.baseUrl, {
      fullName: 'Amaka Supporter',
      username: 'amaka_sup7',
      email: 'amaka7@tipstars.test',
      password: 'SupporterPass#2026',
      accountType: 'supporter',
      country: 'United Kingdom',
    });

    await apiJson(srv.baseUrl, '/api/creators/onboard', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        username: 'chidi_ngn7',
        displayName: 'Chidi Creator',
        bio: 'Open source civic software developer in Lagos.',
        category: 'software',
        country: 'Nigeria',
      }),
    });

    // 1. NGN is initial default currency
    const currenciesRes = await apiJson(srv.baseUrl, '/api/currencies');
    assert.equal(currenciesRes.status, 200);
    assert.equal(currenciesRes.body.defaultCurrency, 'NGN');
    const ngn = currenciesRes.body.currencies.find((c: any) => c.code === 'NGN');
    assert.ok(ngn);
    assert.equal(ngn.isInitialDefault, true);
    assert.equal(ngn.isEnabled, true);

    const providersRes = await apiJson(srv.baseUrl, '/api/payments/providers');
    assert.equal(providersRes.status, 200);
    assert.equal(providersRes.body.defaultCurrency, 'NGN');

    // 2. Admin adds & configures CAD via step-up confirmation
    const addCadRes = await apiJson(srv.baseUrl, '/api/admin/portal/currencies/CAD', {
      method: 'PUT',
      token: admin.token,
      body: JSON.stringify({
        name: 'Canadian Dollar',
        symbol: 'CA$',
        minorUnitName: 'cents',
        minorUnitsPerMajor: 100,
        isEnabled: true,
        minTipMinor: 200,
        maxTipMinor: 200000,
        minWithdrawalMinor: 2000,
        presetMinorAmounts: [500, 1500, 3000],
        supportedProviders: ['simulated_test', 'international_card'],
        allowedCountries: ['CA', 'US', 'GB'],
        unitsPerUsd: 1.38,
        fxConversionFeeBps: 150,
        confirmationPhrase: 'CONFIRM',
        confirmTotpCode: generateTotpCode(admin.mfaSecret),
      }),
    });
    assert.equal(addCadRes.status, 200);
    assert.equal(addCadRes.body.currency.code, 'CAD');

    // 3. Explicit conversion preview + zero silent conversion on NGN tip previewed in USD
    const quoteRes = await apiJson(srv.baseUrl, '/api/tips/quote', {
      method: 'POST',
      body: JSON.stringify({
        creatorUsername: 'chidi_ngn7',
        currency: 'NGN',
        grossAmountMinor: 500000, // ₦5,000.00
        provider: 'simulated_test',
        referenceCurrency: 'USD',
      }),
    });
    assert.equal(quoteRes.status, 200);
    assert.equal(quoteRes.body.breakdown.currency, 'NGN');
    assert.ok(quoteRes.body.breakdown.conversionPreview);
    assert.equal(quoteRes.body.breakdown.conversionPreview.chargeCurrency, 'NGN');
    assert.equal(quoteRes.body.breakdown.conversionPreview.referenceCurrency, 'USD');
    assert.ok(quoteRes.body.breakdown.conversionPreview.conversionRate > 0);
    assert.ok(quoteRes.body.breakdown.conversionPreview.conversionFeeMinor >= 0);
    assert.ok(quoteRes.body.breakdown.conversionPreview.finalChargeMinor > 0);

    // 4. Tip intent preserves original NGN currency without silently converting to USD
    const intentRes = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: supporter.token,
      body: JSON.stringify({
        creatorUsername: 'chidi_ngn7',
        currency: 'NGN',
        grossAmountMinor: 500000,
        provider: 'simulated_test',
        referenceCurrency: 'USD',
        supporterCountry: 'GB',
        message: 'Keep shipping!',
      }),
    });
    assert.equal(intentRes.status, 201);
    assert.equal(intentRes.body.intent.currency, 'NGN');
    assert.equal(intentRes.body.intent.grossAmountMinor, 500000);
    assert.equal(intentRes.body.intent.displayCurrency, 'USD');
    assert.ok(intentRes.body.intent.conversionRateApplied > 0);

    const settleRes = await apiJson(
      srv.baseUrl,
      `/api/payments/test-simulate/${intentRes.body.intent.id}`,
      { method: 'POST', body: JSON.stringify({ outcome: 'succeed' }) }
    );
    assert.equal(settleRes.status, 200);
    assert.equal(settleRes.body.accepted, true);

    const receiptRes = await apiJson(
      srv.baseUrl,
      `/api/tips/receipts/${intentRes.body.intent.transactionRef}`,
      { token: supporter.token }
    );
    assert.equal(receiptRes.status, 200);
    assert.equal(receiptRes.body.receipt.currency, 'NGN');
    assert.equal(receiptRes.body.receipt.grossAmountMinor, 500000);
    assert.equal(receiptRes.body.receipt.displayCurrency, 'USD');

    // 5. Disabling CAD rejects new quotes/intents in CAD
    const disableCad = await apiJson(srv.baseUrl, '/api/admin/portal/currencies/CAD', {
      method: 'PUT',
      token: admin.token,
      body: JSON.stringify({
        isEnabled: false,
        confirmationPhrase: 'CONFIRM',
        confirmTotpCode: generateTotpCode(admin.mfaSecret),
      }),
    });
    assert.equal(disableCad.status, 200);
    const disabledQuote = await apiJson(srv.baseUrl, '/api/tips/quote', {
      method: 'POST',
      body: JSON.stringify({ creatorUsername: 'chidi_ngn7', currency: 'CAD', grossAmountMinor: 1000 }),
    });
    assert.equal(disabledQuote.status, 400);
  } finally {
    await srv.close();
  }
});

test('Phase 7: Modular payment adapters, live configuration guards, payout limits, and provider reconciliation', async () => {
  const srv = await startTestServer();
  try {
    const admin = await bootstrapSuperAdminWithMfa(srv.baseUrl);
    const creator = await registerUser(srv.baseUrl, {
      fullName: 'Bisi Pay',
      username: 'bisi_pay7',
      email: 'bisi7@tipstars.test',
      password: 'CreatorPass#2026',
      accountType: 'creator',
      country: 'Nigeria',
    });
    await apiJson(srv.baseUrl, '/api/creators/onboard', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        username: 'bisi_pay7',
        displayName: 'Bisi Pay',
        bio: 'Hardware maker and educator.',
        category: 'technology',
        country: 'Nigeria',
      }),
    });

    // 1. Paystack rejects EUR (unsupported currency) on quote and locks live intents without credentials
    const paystackEur = await apiJson(srv.baseUrl, '/api/tips/quote', {
      method: 'POST',
      body: JSON.stringify({
        creatorUsername: 'bisi_pay7',
        currency: 'EUR',
        grossAmountMinor: 1000,
        provider: 'paystack',
      }),
    });
    assert.equal(paystackEur.status, 400);

    const paystackNgnNoKeys = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      body: JSON.stringify({
        creatorUsername: 'bisi_pay7',
        currency: 'NGN',
        grossAmountMinor: 200000,
        provider: 'paystack',
      }),
    });
    assert.equal(paystackNgnNoKeys.status, 403);

    // 2. Direct adapter method assertions for payout country/currency capabilities
    const finConfig = getPlatformFinancialConfig(srv.db);
    const paystackAdapter = getProviderAdapter('paystack');
    await assert.rejects(
      () =>
        paystackAdapter.executePayout({
          payoutRef: 'wd-test-1',
          currency: 'EUR',
          country: 'DE',
          netPayoutMinor: 5000,
          accountLast4: '9999',
          bankName: 'Test Bank',
          config: finConfig,
        }),
      (err: unknown) =>
        err instanceof ProviderAdapterError && err.code === 'UNSUPPORTED_PAYOUT_CURRENCY'
    );

    const cardAdapter = getProviderAdapter('international_card');
    await assert.rejects(
      () =>
        cardAdapter.executePayout({
          payoutRef: 'wd-test-2',
          currency: 'USD',
          country: 'US',
          netPayoutMinor: 5000,
          accountLast4: '1234',
          bankName: 'Test Card Bank',
          config: finConfig,
        }),
      (err: unknown) => err instanceof ProviderAdapterError && err.code === 'PAYOUT_NOT_SUPPORTED'
    );

    // 3. Admin provider reconciliation endpoint
    const recRes = await apiJson(srv.baseUrl, '/api/admin/portal/providers/reconcile', {
      token: admin.token,
    });
    assert.equal(recRes.status, 200);
    assert.equal(Array.isArray(recRes.body.results), true);
    assert.equal(recRes.body.results.length, 4);
    assert.ok(recRes.body.results.some((r: any) => r.provider === 'paystack'));
    assert.ok(recRes.body.results.some((r: any) => r.provider === 'flutterwave'));
    assert.ok(recRes.body.results.some((r: any) => r.provider === 'international_card'));
  } finally {
    await srv.close();
  }
});

test('Phase 7: Compliance readiness (KYC/KYB, sanctions, blocked countries, velocity, AML, retention)', async () => {
  const srv = await startTestServer();
  try {
    const admin = await bootstrapSuperAdminWithMfa(srv.baseUrl);
    const creator = await registerUser(srv.baseUrl, {
      fullName: 'Tolu Compliance',
      username: 'tolu_comp7',
      email: 'tolu7@tipstars.test',
      password: 'CreatorPass#2026',
      accountType: 'creator',
      country: 'Nigeria',
    });
    const supporter = await registerUser(srv.baseUrl, {
      fullName: 'Dana Donor',
      username: 'dana_comp7',
      email: 'dana7@tipstars.test',
      password: 'SupporterPass#2026',
      accountType: 'supporter',
      country: 'United States',
    });
    const orgOwner = await registerUser(srv.baseUrl, {
      fullName: 'Lola Org',
      username: 'lola_org7',
      email: 'lola7@tipstars.test',
      password: 'OrgPass#2026',
      accountType: 'organisation',
      country: 'Nigeria',
    });

    await apiJson(srv.baseUrl, '/api/creators/onboard', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        username: 'tolu_comp7',
        displayName: 'Tolu Compliance',
        bio: 'Builder working on fintech safety tooling.',
        category: 'software',
        country: 'Nigeria',
      }),
    });

    const meOrgRes = await apiJson(srv.baseUrl, '/api/auth/me', {
      token: orgOwner.token,
    });
    assert.equal(meOrgRes.status, 200);
    assert.ok(Array.isArray(meOrgRes.body.organisations) && meOrgRes.body.organisations.length >= 1);
    const orgId = String(meOrgRes.body.organisations[0].id);

    // 1. User submits KYC — only documentLast4 stored, never full ID
    const kycRes = await apiJson(srv.baseUrl, '/api/compliance/kyc', {
      method: 'POST',
      token: creator.token,
      body: JSON.stringify({
        legalName: 'Tolu Adeyemi',
        country: 'Nigeria',
        documentType: 'national_id',
        documentNumber: 'NIN-998877665544',
      }),
    });
    assert.equal(kycRes.status, 201);
    assert.equal(kycRes.body.profile.kycStatus, 'pending');
    assert.equal(kycRes.body.profile.documentLast4, '5544');
    assert.equal(kycRes.body.profile.documentNumber, undefined);

    // 2. Org submits KYB
    const kybRes = await apiJson(srv.baseUrl, `/api/compliance/kyb/${orgId}`, {
      method: 'POST',
      token: orgOwner.token,
      body: JSON.stringify({
        legalName: 'Civic Build Collective Ltd',
        country: 'Nigeria',
        registrationNumber: 'RC-445566',
        documentType: 'incorporation_certificate',
        documentNumber: 'CAC-778899',
      }),
    });
    assert.equal(kybRes.status, 201);
    assert.equal(kybRes.body.profile.kybStatus, 'pending');
    assert.equal(kybRes.body.profile.documentLast4, '8899');

    // 3. Admin reviews & approves creator KYC
    const reviewRes = await apiJson(
      srv.baseUrl,
      `/api/admin/portal/compliance/profiles/${kycRes.body.profile.id}/review`,
      {
        method: 'POST',
        token: admin.token,
        body: JSON.stringify({
          kycStatus: 'verified',
          sanctionsStatus: 'clear',
          amlRiskLevel: 'low',
          reviewNotes: 'Verified ID document.',
        }),
      }
    );
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.body.profile.kycStatus, 'verified');

    // 4. Blocked sanctioned jurisdiction rejected (403) + alert recorded
    const blockedCountryTip = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: supporter.token,
      body: JSON.stringify({
        creatorUsername: 'tolu_comp7',
        currency: 'USD',
        grossAmountMinor: 1500,
        supporterCountry: 'KP',
      }),
    });
    assert.equal(blockedCountryTip.status, 403);

    // 5. Sanctions watchlist name screening blocks tip (403)
    const watchlistTip = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      body: JSON.stringify({
        creatorUsername: 'tolu_comp7',
        currency: 'USD',
        grossAmountMinor: 1500,
        supporterName: 'ofac_match_actor',
        supporterCountry: 'US',
      }),
    });
    assert.equal(watchlistTip.status, 403);

    // 6. AML high-value monitoring triggers alert on large USD tip
    const highValueTip = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: supporter.token,
      body: JSON.stringify({
        creatorUsername: 'tolu_comp7',
        currency: 'USD',
        grossAmountMinor: 150000, // $1,500 >= $1,000 threshold
        supporterCountry: 'US',
      }),
    });
    assert.equal(highValueTip.status, 201);

    // 7. Admin lowers fraud velocity cap to 2 tips/1h -> 3rd tip returns 429
    const rulesUpdate = await apiJson(srv.baseUrl, '/api/admin/portal/compliance/rules', {
      method: 'PATCH',
      token: admin.token,
      body: JSON.stringify({
        fraudVelocityMaxTips1h: 2,
        confirmationPhrase: 'CONFIRM',
        confirmTotpCode: generateTotpCode(admin.mfaSecret),
      }),
    });
    assert.equal(rulesUpdate.status, 200);
    assert.equal(rulesUpdate.body.rules.fraudVelocityMaxTips1h, 2);

    const tip2 = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: supporter.token,
      body: JSON.stringify({
        creatorUsername: 'tolu_comp7',
        currency: 'USD',
        grossAmountMinor: 500,
        supporterCountry: 'US',
      }),
    });
    assert.equal(tip2.status, 201);

    const tip3Velocity = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: supporter.token,
      body: JSON.stringify({
        creatorUsername: 'tolu_comp7',
        currency: 'USD',
        grossAmountMinor: 500,
        supporterCountry: 'US',
      }),
    });
    assert.equal(tip3Velocity.status, 429);

    // 8. Admin compliance overview shows alerts & retention report, and resolves an alert
    const compOverview = await apiJson(srv.baseUrl, '/api/admin/portal/compliance', {
      token: admin.token,
    });
    assert.equal(compOverview.status, 200);
    assert.ok(compOverview.body.alerts.length >= 3);
    assert.ok(compOverview.body.retentionReport.dataProtectionMode);
    assert.equal(compOverview.body.retentionReport.retentionDaysTransactions, 2555);

    const firstAlertId = String(compOverview.body.alerts[0].id);
    const resolveRes = await apiJson(
      srv.baseUrl,
      `/api/admin/portal/compliance/alerts/${firstAlertId}`,
      {
        method: 'PATCH',
        token: admin.token,
        body: JSON.stringify({
          status: 'cleared',
          resolutionNotes: 'Reviewed and cleared during test.',
        }),
      }
    );
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.body.alert.status, 'cleared');
  } finally {
    await srv.close();
  }
});

test('Phase 8: Native mobile bootstrap & push device registration + cross-user isolation', async () => {
  const srv = await startTestServer();
  try {
    const creator = await registerUser(srv.baseUrl, {
      fullName: 'Seyi Builder',
      username: 'seyi_mob8',
      email: 'seyi8@tipstars.test',
      password: 'CreatorPass#2026',
      accountType: 'creator',
      country: 'Nigeria',
    });
    const supporter = await registerUser(srv.baseUrl, {
      fullName: 'Zainab Mobile',
      username: 'zainab_mob7',
      email: 'zainab7@tipstars.test',
      password: 'SupporterPass#2026',
      accountType: 'supporter',
      country: 'Nigeria',
    });

    // Phase 8 mobile bootstrap & push device registration + cross-user isolation
    const bootRes = await apiJson(srv.baseUrl, '/api/mobile/bootstrap', {
      token: supporter.token,
    });
    assert.equal(bootRes.status, 200);
    assert.equal(bootRes.body.defaultCurrency, 'NGN');
    assert.equal(bootRes.body.deepLinkScheme, 'tipstars://');
    assert.equal(bootRes.body.ilandsIntegrationEnabled, undefined);
    assert.equal(bootRes.body.currentUser.username, 'zainab_mob7');

    const regDeviceRes = await apiJson(srv.baseUrl, '/api/mobile/devices', {
      method: 'POST',
      token: supporter.token,
      body: JSON.stringify({
        platform: 'android',
        deviceLabel: 'Pixel 9 Pro',
        pushToken: 'fcm-token-android-1234567890',
        appVersion: '1.0.0',
        biometricReady: true,
      }),
    });
    assert.equal(regDeviceRes.status, 201);
    const deviceId = String(regDeviceRes.body.device.id);

    const crossDeleteRes = await apiJson(srv.baseUrl, `/api/mobile/devices/${deviceId}`, {
      method: 'DELETE',
      token: creator.token,
    });
    assert.equal(crossDeleteRes.status, 403);

    const ownDeleteRes = await apiJson(srv.baseUrl, `/api/mobile/devices/${deviceId}`, {
      method: 'DELETE',
      token: supporter.token,
    });
    assert.equal(ownDeleteRes.status, 200);
  } finally {
    await srv.close();
  }
});

test('Standalone architecture: removed iLands routes return 404 and legacy tables drop safely without data loss', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tipstars-standalone-'));
  const dbPath = path.join(tempDir, 'tipstars.sqlite');

  try {
    // 1. Seed a real database with a creator account and verify removed endpoints return 404
    const firstInstance = createTipstarsApp({
      dbPath,
      loginRateLimitMax: 250,
      authRateLimitMax: 250,
    });
    const server1 = http.createServer(firstInstance.app);
    await new Promise<void>((resolve) => server1.listen(0, '127.0.0.1', resolve));
    const addr1 = server1.address();
    assert.ok(addr1 && typeof addr1 === 'object');
    const url1 = `http://127.0.0.1:${addr1.port}`;

    const creator = await registerUser(url1, {
      fullName: 'Ada Standalone',
      username: 'ada_standalone',
      email: 'ada.standalone@tipstars.test',
      password: 'CreatorPass#2026',
      accountType: 'creator',
      country: 'Nigeria',
    });

    for (const [method, endpoint] of [
      ['GET', '/api/integrations/ilands/status'],
      ['POST', '/api/integrations/ilands/link'],
      ['GET', '/api/integrations/ilands/builders'],
      ['GET', '/api/admin/portal/integrations/ilands'],
      ['PATCH', '/api/admin/portal/integrations/ilands'],
    ] as const) {
      const res = await apiJson(url1, endpoint, { method, token: creator.token });
      assert.equal(res.status, 404, `Expected ${method} ${endpoint} to return 404`);
      assert.equal(res.body.error, 'API endpoint not found.');
    }

    await new Promise<void>((resolve, reject) =>
      server1.close((err) => (err ? reject(err) : resolve()))
    );
    firstInstance.db.close();

    // 2. Simulate an older database that still contains legacy iLands tables & rows
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.exec(`
      CREATE TABLE ilands_integration_config (
        id TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 0,
        oauth_client_id TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE ilands_links (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        creator_username TEXT REFERENCES creators(username) ON DELETE SET NULL,
        ilands_account_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE ilands_event_logs (
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      INSERT INTO ilands_integration_config (id, enabled, oauth_client_id, updated_at)
      VALUES ('default', 1, 'legacy-client', '2026-01-01T00:00:00.000Z');
      INSERT INTO ilands_event_logs (id, event_type, created_at)
      VALUES ('evt-1', 'sync', '2026-01-01T00:00:00.000Z');
    `);
    legacyDb
      .prepare(
        `INSERT INTO ilands_links (id, user_id, creator_username, ilands_account_id, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run('link-1', String(creator.user.id), 'ada_standalone', 'ilands-user-1', '2026-01-01T00:00:00.000Z');
    legacyDb.close();

    // 3. Re-open via createTipstarsApp -> legacy tables are dropped safely, core data remains intact
    const secondInstance = createTipstarsApp({
      dbPath,
      loginRateLimitMax: 250,
      authRateLimitMax: 250,
    });
    const remainingLegacyTables = secondInstance.db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ilands%'")
      .all() as Array<{ name: string }>;
    assert.equal(remainingLegacyTables.length, 0);

    const server2 = http.createServer(secondInstance.app);
    await new Promise<void>((resolve) => server2.listen(0, '127.0.0.1', resolve));
    const addr2 = server2.address();
    assert.ok(addr2 && typeof addr2 === 'object');
    const url2 = `http://127.0.0.1:${addr2.port}`;

    const creatorProfile = await apiJson(url2, '/api/creators/ada_standalone');
    assert.equal(creatorProfile.status, 200);
    assert.equal(creatorProfile.body.creator.displayName, 'Ada Standalone');

    await new Promise<void>((resolve, reject) =>
      server2.close((err) => (err ? reject(err) : resolve()))
    );
    secondInstance.db.close();
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

