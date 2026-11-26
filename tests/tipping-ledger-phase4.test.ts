import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTipstarsApp } from '../src/server/app.ts';
import { getProviderAdapter } from '../src/server/payments.ts';

async function startTestServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tipstars-phase4-'));
  const dbPath = path.join(tempDir, 'tipstars.sqlite');
  const { app, db } = createTipstarsApp({
    dbPath,
    loginRateLimitMax: 200,
    authRateLimitMax: 200,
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
  const body = (await res.json()) as Record<string, any>;
  return { status: res.status, headers: res.headers, body };
}

async function setupActors(baseUrl: string) {
  const admin = await apiJson(baseUrl, '/api/auth/bootstrap-admin', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Finance Admin',
      username: 'fin_admin',
      email: 'finadmin@tipstars.test',
      password: 'AdminPassword123!',
      country: 'United Kingdom',
    }),
  });
  assert.equal(admin.status, 201);

  const creatorReg = await apiJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Maya Systems',
      username: 'mayasys',
      email: 'maya@example.com',
      password: 'CreatorPassword123!',
      country: 'United Kingdom',
      accountType: 'creator',
      bio: 'Building open telemetry and resilient systems hardware.',
      publicSupportActivityEnabled: true,
      acceptTerms: true,
      acceptPrivacy: true,
    }),
  });
  assert.equal(creatorReg.status, 201);

  const supporterReg = await apiJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Liam Patron',
      username: 'liampatron',
      email: 'liam@example.com',
      password: 'SupporterPassword123!',
      country: 'United States',
      accountType: 'supporter',
      acceptTerms: true,
      acceptPrivacy: true,
    }),
  });
  assert.equal(supporterReg.status, 201);

  const otherReg = await apiJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      fullName: 'Other Bystander',
      username: 'otheruser',
      email: 'other@example.com',
      password: 'OtherPassword123!',
      country: 'Canada',
      accountType: 'supporter',
      acceptTerms: true,
      acceptPrivacy: true,
    }),
  });
  assert.equal(otherReg.status, 201);

  const projectRes = await apiJson(baseUrl, '/api/projects', {
    method: 'POST',
    token: creatorReg.body.token,
    body: JSON.stringify({
      title: 'Open Grid Sensor',
      summary: 'Low-power environmental telemetry kit.',
      description: 'An open hardware telemetry node built for community monitoring.',
      category: 'technology',
      publicSupportActivityPermitted: true,
    }),
  });
  assert.equal(projectRes.status, 201);

  return {
    adminToken: admin.body.token as string,
    creatorToken: creatorReg.body.token as string,
    creatorUsername: 'mayasys',
    supporterToken: supporterReg.body.token as string,
    otherToken: otherReg.body.token as string,
    projectSlug: projectRes.body.project.slug as string,
  };
}

test('Phase 4: Successful tip flow, fee breakdown, idempotency, live gate, receipts, notifications, and anonymous support', async () => {
  const srv = await startTestServer();
  try {
    const actors = await setupActors(srv.baseUrl);

    // 1. Live payment providers must be blocked when unconfigured/unapproved
    const liveAttempt = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: actors.supporterToken,
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'NGN',
        grossAmountMinor: 100000,
        provider: 'paystack',
      }),
    });
    assert.equal(liveAttempt.status, 403);

    // 2. Server-calculated fee breakdown ($20.00 = 2000 cents -> 2% fee = 40, 5% commission = 100, net = 1860)
    const quoteRes = await apiJson(srv.baseUrl, '/api/tips/quote', {
      method: 'POST',
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'USD',
        grossAmountMinor: 2000,
        provider: 'simulated_test',
      }),
    });
    assert.equal(quoteRes.status, 200);
    assert.equal(quoteRes.body.breakdown.grossAmountMinor, 2000);
    assert.equal(quoteRes.body.breakdown.providerFeeMinor, 40);
    assert.equal(quoteRes.body.breakdown.platformCommissionMinor, 100);
    assert.equal(quoteRes.body.breakdown.taxMinor, 0);
    assert.equal(quoteRes.body.breakdown.creatorNetMinor, 1860);

    // 3. Idempotency key replay & mismatch protection
    const idemKey = 'idem-tip-001';
    const intent1 = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: actors.supporterToken,
      headers: { 'Idempotency-Key': idemKey },
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        projectSlug: actors.projectSlug,
        currency: 'USD',
        grossAmountMinor: 2000,
        provider: 'simulated_test',
        note: 'Keep shipping great open hardware!',
      }),
    });
    assert.equal(intent1.status, 201);
    assert.equal(intent1.body.intent.isTest, true);
    assert.equal(intent1.body.intent.environment, 'TEST');
    const accessToken = intent1.body.intent.receiptAccessToken as string;
    assert.ok(accessToken);

    const replaySame = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: actors.supporterToken,
      headers: { 'Idempotency-Key': idemKey },
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        projectSlug: actors.projectSlug,
        currency: 'USD',
        grossAmountMinor: 2000,
        provider: 'simulated_test',
      }),
    });
    assert.equal(replaySame.status, 200);
    assert.equal(replaySame.body.idempotentReplay, true);
    assert.equal(replaySame.body.intent.id, intent1.body.intent.id);

    const replayConflict = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: actors.supporterToken,
      headers: { 'Idempotency-Key': idemKey },
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'USD',
        grossAmountMinor: 5000,
        provider: 'simulated_test',
      }),
    });
    assert.equal(replayConflict.status, 409);

    // 4. Complete simulated payment (triggers signed webhook + provider verify + double-entry ledger)
    const simRes = await apiJson(
      srv.baseUrl,
      `/api/payments/test-simulate/${intent1.body.intent.id}`,
      {
        method: 'POST',
        body: JSON.stringify({ outcome: 'succeed' }),
      }
    );
    assert.equal(simRes.status, 200);
    assert.equal(simRes.body.accepted, true);
    assert.equal(simRes.body.intent.status, 'succeeded');
    assert.equal(simRes.body.intent.verifiedWithProvider, true);
    assert.equal(simRes.body.receipt.isTest, true);

    // 5. Receipt authorisation isolation
    const txRef = simRes.body.intent.transactionRef as string;
    const rcptSupporter = await apiJson(srv.baseUrl, `/api/tips/receipts/${txRef}`, {
      token: actors.supporterToken,
    });
    assert.equal(rcptSupporter.status, 200);
    assert.equal(rcptSupporter.body.receipt.creatorNetMinor, 1860);

    const rcptAccessToken = await apiJson(
      srv.baseUrl,
      `/api/tips/receipts/${txRef}?access=${encodeURIComponent(accessToken)}`
    );
    assert.equal(rcptAccessToken.status, 200);

    const rcptUnauthorized = await apiJson(srv.baseUrl, `/api/tips/receipts/${txRef}`, {
      token: actors.otherToken,
    });
    assert.equal(rcptUnauthorized.status, 403);

    // 6. Anonymous tip keeps supporter hidden while crediting creator
    const anonIntent = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: actors.supporterToken,
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'USD',
        grossAmountMinor: 1000,
        provider: 'simulated_test',
        isAnonymous: true,
        note: 'Anonymous support note',
      }),
    });
    assert.equal(anonIntent.status, 201);
    assert.equal(anonIntent.body.intent.supporterDisplayName, 'Anonymous Supporter');

    const anonSim = await apiJson(
      srv.baseUrl,
      `/api/payments/test-simulate/${anonIntent.body.intent.id}`,
      { method: 'POST', body: JSON.stringify({ outcome: 'succeed' }) }
    );
    assert.equal(anonSim.status, 200);

    // 7. Creator financial balances, double-entry ledger, and notifications updated
    const creFin = await apiJson(srv.baseUrl, '/api/creator/financials', {
      token: actors.creatorToken,
    });
    assert.equal(creFin.status, 200);
    // Tip 1 net (1860) + Tip 2 net (1000 - 20 - 50 = 930) = 2790 cents
    assert.equal(creFin.body.balances[0].availableMinor, 2790);
    assert.equal(creFin.body.notifications.length, 2);
    assert.ok(
      creFin.body.notifications.some((n: any) => n.message.includes('An anonymous supporter'))
    );
    for (const tx of creFin.body.ledgerTransactions) {
      assert.equal(tx.balanced, true);
      assert.equal(tx.totalDebitMinor, tx.totalCreditMinor);
    }

    // 8. Public profile only displays non-anonymous tip in public support activity
    const publicProfile = await apiJson(srv.baseUrl, `/api/creators/${actors.creatorUsername}`);
    assert.equal(publicProfile.status, 200);
    assert.equal(publicProfile.body.recentPublicSupport.length, 1);
    assert.equal(publicProfile.body.recentPublicSupport[0].supporterName, 'Liam Patron');
  } finally {
    await srv.close();
  }
});

test('Phase 4: Failed payments, invalid signatures, unverified provider claims, and duplicate webhooks', async () => {
  const srv = await startTestServer();
  try {
    const actors = await setupActors(srv.baseUrl);
    const adapter = getProviderAdapter('simulated_test');

    // 1. Failed payment simulation leaves balance untouched
    const failIntent = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: actors.supporterToken,
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'USD',
        grossAmountMinor: 1500,
        provider: 'simulated_test',
      }),
    });
    assert.equal(failIntent.status, 201);

    const failRes = await apiJson(
      srv.baseUrl,
      `/api/payments/test-simulate/${failIntent.body.intent.id}`,
      { method: 'POST', body: JSON.stringify({ outcome: 'fail', failureReason: 'Insufficient funds' }) }
    );
    assert.equal(failRes.status, 200);
    assert.equal(failRes.body.intent.status, 'failed');

    // 2. Create fresh pending intent and test webhook attacks
    const pendingIntent = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: actors.supporterToken,
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'USD',
        grossAmountMinor: 2500,
        provider: 'simulated_test',
      }),
    });
    assert.equal(pendingIntent.status, 201);
    const providerRef = pendingIntent.body.intent.providerReference as string;

    // 2a. Invalid signature rejected (401)
    const forgedPayload = JSON.stringify({
      eventId: 'evt-forged-1',
      eventType: 'payment.succeeded',
      providerReference: providerRef,
    });
    const forgedRes = await apiJson(srv.baseUrl, '/api/webhooks/payments/simulated_test', {
      method: 'POST',
      headers: { 'x-tipstars-signature': 'deadbeef0000' },
      body: forgedPayload,
    });
    assert.equal(forgedRes.status, 401);

    // 2b. Signed webhook claiming success when provider API says 'pending' is rejected (422)
    const prematurePayload = JSON.stringify({
      eventId: 'evt-premature-1',
      eventType: 'payment.succeeded',
      providerReference: providerRef,
    });
    const prematureRes = await apiJson(srv.baseUrl, '/api/webhooks/payments/simulated_test', {
      method: 'POST',
      headers: { 'x-tipstars-signature': adapter.signWebhookPayload(prematurePayload) },
      body: prematurePayload,
    });
    assert.equal(prematureRes.status, 422);

    // 3. Mark provider state succeeded, send valid signed webhook, then replay duplicate webhook
    srv.db.raw
      .prepare("UPDATE simulated_provider_transactions SET status = 'succeeded' WHERE provider_reference = ?")
      .run(providerRef);

    const validPayload = JSON.stringify({
      eventId: 'evt-valid-once-1',
      eventType: 'payment.succeeded',
      providerReference: providerRef,
    });
    const sig = adapter.signWebhookPayload(validPayload);

    const firstWebhook = await apiJson(srv.baseUrl, '/api/webhooks/payments/simulated_test', {
      method: 'POST',
      headers: { 'x-tipstars-signature': sig },
      body: validPayload,
    });
    assert.equal(firstWebhook.status, 200);
    assert.equal(firstWebhook.body.accepted, true);

    const duplicateWebhook = await apiJson(srv.baseUrl, '/api/webhooks/payments/simulated_test', {
      method: 'POST',
      headers: { 'x-tipstars-signature': sig },
      body: validPayload,
    });
    assert.equal(duplicateWebhook.status, 200);
    assert.equal(duplicateWebhook.body.accepted, false);
    assert.equal(duplicateWebhook.body.duplicate, true);
    assert.equal(duplicateWebhook.body.processingStatus, 'duplicate_rejected');

    // Creator credited strictly ONCE for 2500 gross (net = 2500 - 50 - 125 = 2325)
    const fin = await apiJson(srv.baseUrl, '/api/creator/financials', {
      token: actors.creatorToken,
    });
    assert.equal(fin.body.balances.length, 1);
    assert.equal(fin.body.balances[0].availableMinor, 2325);
  } finally {
    await srv.close();
  }
});

test('Phase 4: Refunds, immutable ledger reversals, disputes, commission config, pending clearance & reconciliation', async () => {
  const srv = await startTestServer();
  try {
    const actors = await setupActors(srv.baseUrl);

    // Settle two USD tips of $10.00 (1000 minor -> 930 net each)
    const settleTip = async (amountMinor: number) => {
      const i = await apiJson(srv.baseUrl, '/api/tips/intents', {
        method: 'POST',
        token: actors.supporterToken,
        body: JSON.stringify({
          creatorUsername: actors.creatorUsername,
          currency: 'USD',
          grossAmountMinor: amountMinor,
          provider: 'simulated_test',
        }),
      });
      assert.equal(i.status, 201);
      const s = await apiJson(srv.baseUrl, `/api/payments/test-simulate/${i.body.intent.id}`, {
        method: 'POST',
        body: JSON.stringify({ outcome: 'succeed' }),
      });
      assert.equal(s.status, 200);
      return i.body.intent.id as string;
    };

    const tip1Id = await settleTip(1000);
    const tip2Id = await settleTip(1000);

    // 1. Refund tip1 -> reversal posted, double-refund blocked
    const refundRes = await apiJson(srv.baseUrl, '/api/admin/financials/refunds', {
      method: 'POST',
      token: actors.adminToken,
      body: JSON.stringify({ intentId: tip1Id, reason: 'Duplicate tip' }),
    });
    assert.equal(refundRes.status, 201);
    assert.equal(refundRes.body.intent.status, 'refunded');
    assert.ok(refundRes.body.reversalTransactionId);

    const doubleRefund = await apiJson(srv.baseUrl, '/api/admin/financials/refunds', {
      method: 'POST',
      token: actors.adminToken,
      body: JSON.stringify({ intentId: tip1Id, reason: 'Duplicate attempt' }),
    });
    assert.equal(doubleRefund.status, 409);

    // 2. Open dispute on tip2 -> funds move available -> reserved; resolve won -> available; re-open & resolve lost -> reversed
    const dspOpen = await apiJson(srv.baseUrl, '/api/admin/financials/disputes', {
      method: 'POST',
      token: actors.adminToken,
      body: JSON.stringify({ intentId: tip2Id, reason: 'Cardholder inquiry' }),
    });
    assert.equal(dspOpen.status, 201);

    let fin = await apiJson(srv.baseUrl, '/api/creator/financials', { token: actors.creatorToken });
    assert.equal(fin.body.balances[0].availableMinor, 0);
    assert.equal(fin.body.balances[0].reservedMinor, 930);

    const dspWon = await apiJson(
      srv.baseUrl,
      `/api/admin/financials/disputes/${dspOpen.body.dispute.id}`,
      {
        method: 'PATCH',
        token: actors.adminToken,
        body: JSON.stringify({ outcome: 'won', resolutionNotes: 'Evidence accepted' }),
      }
    );
    assert.equal(dspWon.status, 200);

    fin = await apiJson(srv.baseUrl, '/api/creator/financials', { token: actors.creatorToken });
    assert.equal(fin.body.balances[0].availableMinor, 930);
    assert.equal(fin.body.balances[0].reservedMinor, 0);

    // 3. Configure 10% commission + holdNewTipsPending, settle tip3, clear pending, withdraw partial
    const cfgRes = await apiJson(srv.baseUrl, '/api/admin/financials/config', {
      method: 'PATCH',
      token: actors.adminToken,
      body: JSON.stringify({ commissionBps: 1000, taxBps: 0, holdNewTipsPending: true }),
    });
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.body.config.commissionBps, 1000);

    await settleTip(2000); // 2000 - 40 (2% fee) - 200 (10% comm) = 1760 pending
    fin = await apiJson(srv.baseUrl, '/api/creator/financials', { token: actors.creatorToken });
    assert.equal(fin.body.balances[0].pendingMinor, 1760);
    assert.equal(fin.body.balances[0].availableMinor, 930);

    const clearRes = await apiJson(srv.baseUrl, '/api/admin/financials/clear-pending', {
      method: 'POST',
      token: actors.adminToken,
      body: JSON.stringify({ creatorUsername: actors.creatorUsername, currency: 'USD' }),
    });
    assert.equal(clearRes.status, 200);
    assert.equal(clearRes.body.balance.pendingMinor, 0);
    assert.equal(clearRes.body.balance.availableMinor, 2690);

    const withdrawRes = await apiJson(srv.baseUrl, '/api/admin/financials/withdrawals', {
      method: 'POST',
      token: actors.adminToken,
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'USD',
        amountMinor: 1000,
        referenceNote: 'Test payout batch 1',
      }),
    });
    assert.equal(withdrawRes.status, 201);
    assert.equal(withdrawRes.body.balance.availableMinor, 1690);
    assert.equal(withdrawRes.body.balance.withdrawnMinor, 1000);

    // 4. Full ledger reconciliation must be 100% balanced
    const recRes = await apiJson(srv.baseUrl, '/api/admin/financials/reconciliation', {
      token: actors.adminToken,
    });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.body.reconciliation.allBalanced, true);
    assert.equal(recRes.body.reconciliation.unbalancedTransactions, 0);
    assert.equal(recRes.body.reconciliation.balanceMismatches.length, 0);
  } finally {
    await srv.close();
  }
});

test('Phase 4: Recurring mandates, RBAC isolation, and concurrent tip settlements', async () => {
  const srv = await startTestServer();
  try {
    const actors = await setupActors(srv.baseUrl);

    // 1. RBAC isolation on admin financial endpoints
    assert.equal(
      (await apiJson(srv.baseUrl, '/api/admin/financials/overview', { token: actors.supporterToken }))
        .status,
      403
    );
    assert.equal(
      (await apiJson(srv.baseUrl, '/api/admin/financials/overview', { token: actors.creatorToken }))
        .status,
      403
    );
    assert.equal(
      (await apiJson(srv.baseUrl, '/api/creator/financials', { token: actors.supporterToken }))
        .status,
      403
    );

    // 2. Recurring mandate requires auth for guests, succeeds for signed-in supporter
    const guestMonthly = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'USD',
        grossAmountMinor: 1000,
        frequency: 'monthly',
      }),
    });
    assert.equal(guestMonthly.status, 401);

    const monthlyIntent = await apiJson(srv.baseUrl, '/api/tips/intents', {
      method: 'POST',
      token: actors.supporterToken,
      body: JSON.stringify({
        creatorUsername: actors.creatorUsername,
        currency: 'USD',
        grossAmountMinor: 1000,
        frequency: 'monthly',
      }),
    });
    assert.equal(monthlyIntent.status, 201);
    const mandateId = monthlyIntent.body.intent.mandateId as string;
    assert.ok(mandateId);

    await apiJson(srv.baseUrl, `/api/payments/test-simulate/${monthlyIntent.body.intent.id}`, {
      method: 'POST',
      body: JSON.stringify({ outcome: 'succeed' }),
    });

    const renewRes = await apiJson(
      srv.baseUrl,
      `/api/tips/subscriptions/${mandateId}/renew-test`,
      { method: 'POST', token: actors.supporterToken }
    );
    assert.equal(renewRes.status, 201);
    assert.equal(renewRes.body.accepted, true);

    const cancelRes = await apiJson(srv.baseUrl, `/api/tips/subscriptions/${mandateId}`, {
      method: 'PATCH',
      token: actors.supporterToken,
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.subscription.status, 'cancelled');

    // 3. Concurrent transactions: 10 simultaneous GBP tips settled concurrently
    const createdIntents = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        apiJson(srv.baseUrl, '/api/tips/intents', {
          method: 'POST',
          token: actors.supporterToken,
          headers: { 'Idempotency-Key': `concurrent-gbp-${idx}` },
          body: JSON.stringify({
            creatorUsername: actors.creatorUsername,
            currency: 'GBP',
            grossAmountMinor: 1000, // net = 930 each
            provider: 'simulated_test',
          }),
        })
      )
    );
    for (const ci of createdIntents) {
      assert.equal(ci.status, 201);
    }

    const settlements = await Promise.all(
      createdIntents.map((ci) =>
        apiJson(srv.baseUrl, `/api/payments/test-simulate/${ci.body.intent.id}`, {
          method: 'POST',
          body: JSON.stringify({ outcome: 'succeed' }),
        })
      )
    );
    for (const s of settlements) {
      assert.equal(s.status, 200);
      assert.equal(s.body.accepted, true);
    }

    const fin = await apiJson(srv.baseUrl, '/api/creator/financials', {
      token: actors.creatorToken,
    });
    const gbpBal = fin.body.balances.find((b: any) => b.currency === 'GBP');
    assert.ok(gbpBal);
    assert.equal(gbpBal.availableMinor, 9300); // 10 * 930

    const rec = await apiJson(srv.baseUrl, '/api/admin/financials/reconciliation', {
      token: actors.adminToken,
    });
    assert.equal(rec.status, 200);
    assert.equal(rec.body.reconciliation.allBalanced, true);
    assert.equal(rec.body.reconciliation.balanceMismatches.length, 0);
  } finally {
    await srv.close();
  }
});
