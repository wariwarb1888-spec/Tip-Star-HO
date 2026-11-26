import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTipstarsApp } from '../src/server/app.ts';
import { MIN_WITHDRAWAL_MINOR } from '../src/types/tipstars.ts';

async function startTestServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tipstars-phase5-'));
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
  const text = await res.text();
  let body: Record<string, any> = {};
  try {
    body = JSON.parse(text) as Record<string, any>;
  } catch {
    body = { rawText: text };
  }
  return { status: res.status, headers: res.headers, body, rawText: text };
}

async function sendAndSettleTip(params: {
  baseUrl: string;
  supporterToken: string;
  creatorUsername: string;
  projectSlug?: string;
  organisationId?: string;
  currency: string;
  grossAmountMinor: number;
  frequency?: 'one_time' | 'monthly';
  note?: string;
}) {
  const intentRes = await apiJson(params.baseUrl, '/api/tips/intents', {
    method: 'POST',
    token: params.supporterToken,
    body: JSON.stringify({
      creatorUsername: params.creatorUsername,
      projectSlug: params.projectSlug,
      organisationId: params.organisationId,
      currency: params.currency,
      grossAmountMinor: params.grossAmountMinor,
      frequency: params.frequency || 'one_time',
      provider: 'simulated_test',
      note: params.note || 'Supporting great work!',
    }),
  });
  assert.equal(intentRes.status, 201, `Intent creation failed: ${JSON.stringify(intentRes.body)}`);

  const simRes = await apiJson(
    params.baseUrl,
    `/api/payments/test-simulate/${intentRes.body.intent.id}`,
    {
      method: 'POST',
      body: JSON.stringify({ outcome: 'succeed' }),
    }
  );
  assert.equal(simRes.status, 200, `Simulation failed: ${JSON.stringify(simRes.body)}`);
  return simRes.body;
}

test('Phase 5: Role isolation, dashboards, saved creators, org statements, and secure withdrawal lifecycle', async () => {
  const srv = await startTestServer();
  try {
    // 1. Setup actors: Administrator, Two Creators, Supporter, Organisation Owner & Org Member
    const admin = await apiJson(srv.baseUrl, '/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Phase 5 Admin',
        username: 'p5_admin',
        email: 'p5admin@tipstars.test',
        password: 'AdminPassword123!',
        country: 'United Kingdom',
      }),
    });
    assert.equal(admin.status, 201);
    const adminToken = admin.body.token as string;

    const creatorA = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Ada Builder',
        username: 'ada_builder',
        email: 'ada@example.com',
        password: 'CreatorPassword123!',
        country: 'United Kingdom',
        accountType: 'creator',
        bio: 'Open civic infrastructure and community sensors.',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(creatorA.status, 201);
    const creatorAToken = creatorA.body.token as string;

    const creatorB = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Ben Maker',
        username: 'ben_maker',
        email: 'ben@example.com',
        password: 'CreatorPassword123!',
        country: 'United States',
        accountType: 'creator',
        bio: 'Music synthesis and modular acoustics.',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(creatorB.status, 201);
    const creatorBToken = creatorB.body.token as string;

    const supporter = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Sam Supporter',
        username: 'sam_supporter',
        email: 'sam@example.com',
        password: 'SupporterPassword123!',
        country: 'Canada',
        accountType: 'supporter',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(supporter.status, 201);
    const supporterToken = supporter.body.token as string;

    const orgOwner = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Org Lead',
        username: 'org_lead',
        email: 'orglead@example.com',
        password: 'OrgPassword123!',
        country: 'United Kingdom',
        accountType: 'organisation',
        organisationName: 'Open Commons Collective',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(orgOwner.status, 201);
    const orgOwnerToken = orgOwner.body.token as string;

    const orgMember = await apiJson(srv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Org Analyst',
        username: 'org_analyst',
        email: 'analyst@example.com',
        password: 'AnalystPassword123!',
        country: 'United Kingdom',
        accountType: 'supporter',
        acceptTerms: true,
        acceptPrivacy: true,
      }),
    });
    assert.equal(orgMember.status, 201);
    const orgMemberToken = orgMember.body.token as string;

    const orgListRes = await apiJson(srv.baseUrl, '/api/org', { token: orgOwnerToken });
    assert.equal(orgListRes.status, 200);
    const orgId = orgListRes.body.organisations[0].id as string;

    // Assign org_analyst as read-only 'member'
    const assignMember = await apiJson(srv.baseUrl, `/api/org/${orgId}/members`, {
      method: 'POST',
      token: orgOwnerToken,
      body: JSON.stringify({ identifier: 'org_analyst', memberRole: 'member' }),
    });
    assert.equal(assignMember.status, 201);

    // 2. Role Isolation Tests Across Every Account Type
    const supCreatorDashDeny = await apiJson(srv.baseUrl, '/api/dashboard/creator', {
      token: supporterToken,
    });
    assert.equal(supCreatorDashDeny.status, 403);

    const supOrgDashDeny = await apiJson(srv.baseUrl, `/api/dashboard/organisation/${orgId}`, {
      token: supporterToken,
    });
    assert.equal(supOrgDashDeny.status, 403);

    const supPayoutDeny = await apiJson(srv.baseUrl, '/api/payout-accounts', {
      method: 'POST',
      token: supporterToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        currency: 'USD',
        bankName: 'Test Bank',
        accountHolderName: 'Ada',
        accountNumber: '1234567890',
      }),
    });
    assert.equal(supPayoutDeny.status, 403);

    const supWithdrawDeny = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: supporterToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId: 'fake',
        currency: 'USD',
        amountMinor: 1000,
      }),
    });
    assert.equal(supWithdrawDeny.status, 403);

    const creatorBCrossPayoutDeny = await apiJson(
      srv.baseUrl,
      '/api/payout-accounts?ownerType=creator&ownerId=ada_builder',
      { token: creatorBToken }
    );
    assert.equal(creatorBCrossPayoutDeny.status, 403);

    const creatorAdminWithdrawDeny = await apiJson(srv.baseUrl, '/api/admin/withdrawals', {
      token: creatorAToken,
    });
    assert.equal(creatorAdminWithdrawDeny.status, 403);

    // Org member can read org dashboard & statements, but CANNOT create payout accounts or request withdrawals
    const memberOrgDashOk = await apiJson(srv.baseUrl, `/api/dashboard/organisation/${orgId}`, {
      token: orgMemberToken,
    });
    assert.equal(memberOrgDashOk.status, 200);

    const memberPayoutCreateDeny = await apiJson(srv.baseUrl, '/api/payout-accounts', {
      method: 'POST',
      token: orgMemberToken,
      body: JSON.stringify({
        ownerType: 'organisation',
        ownerId: orgId,
        currency: 'USD',
        bankName: 'Collective Bank',
        accountHolderName: 'Open Commons',
        accountNumber: '9988776655',
      }),
    });
    assert.equal(memberPayoutCreateDeny.status, 403);

    const memberWithdrawDeny = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: orgMemberToken,
      body: JSON.stringify({
        ownerType: 'organisation',
        ownerId: orgId,
        payoutAccountId: 'fake',
        currency: 'USD',
        amountMinor: 1000,
      }),
    });
    assert.equal(memberWithdrawDeny.status, 403);

    // 3. Supporter Dashboard: Save/Unsave Creators, Tips, Receipts, Recurring, Notifications
    const saveStatusBefore = await apiJson(
      srv.baseUrl,
      '/api/supporters/saved-creators/ada_builder/status',
      { token: supporterToken }
    );
    assert.equal(saveStatusBefore.status, 200);
    assert.equal(saveStatusBefore.body.saved, false);

    const saveRes = await apiJson(srv.baseUrl, '/api/supporters/saved-creators/ada_builder', {
      method: 'POST',
      token: supporterToken,
    });
    assert.equal(saveRes.status, 201);
    assert.equal(saveRes.body.saved, true);

    // Creator A publishes a project
    const projRes = await apiJson(srv.baseUrl, '/api/projects', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        title: 'Air Quality Mesh v2',
        summary: 'Community-operated urban particulate sensor node.',
        description: 'Built for neighbourhoods and local schools.',
        category: 'technology',
        publicSupportActivityPermitted: true,
      }),
    });
    assert.equal(projRes.status, 201);
    const projectSlug = projRes.body.project.slug as string;

    // Supporter sends two USD tips to Ada ($50.00 = 5000 cents + $30.00 = 3000 cents -> net = 4650 + 2790 = 7440 cents)
    await sendAndSettleTip({
      baseUrl: srv.baseUrl,
      supporterToken,
      creatorUsername: 'ada_builder',
      projectSlug,
      currency: 'USD',
      grossAmountMinor: 5000,
      frequency: 'monthly',
      note: 'Monthly backing for Air Quality Mesh!',
    });
    const secondTip = await sendAndSettleTip({
      baseUrl: srv.baseUrl,
      supporterToken,
      creatorUsername: 'ada_builder',
      projectSlug,
      currency: 'USD',
      grossAmountMinor: 3000,
      note: 'Extra boost for calibration hardware.',
    });

    const supDash = await apiJson(srv.baseUrl, '/api/dashboard/supporter', {
      token: supporterToken,
    });
    assert.equal(supDash.status, 200);
    assert.equal(supDash.body.overview.totalTipsSent, 2);
    assert.equal(supDash.body.overview.uniqueCreatorsSupported, 1);
    assert.equal(supDash.body.overview.savedCreatorsCount, 1);
    assert.equal(supDash.body.overview.activeRecurringCount, 1);
    assert.equal(supDash.body.savedCreators[0].creator.username, 'ada_builder');
    assert.equal(supDash.body.receipts.length, 2);
    assert.ok(supDash.body.notifications.length >= 1);

    // Mark supporter notification as read
    const notifId = supDash.body.notifications[0].id as string;
    const readRes = await apiJson(srv.baseUrl, `/api/notifications/me/${notifId}/read`, {
      method: 'PATCH',
      token: supporterToken,
    });
    assert.equal(readRes.status, 200);
    assert.equal(readRes.body.isRead, true);

    // Unsave creator removes from savedCreators
    const unsaveRes = await apiJson(srv.baseUrl, '/api/supporters/saved-creators/ada_builder', {
      method: 'DELETE',
      token: supporterToken,
    });
    assert.equal(unsaveRes.status, 200);
    assert.equal(unsaveRes.body.saved, false);

    // 4. Payout Account Registration & Strict Bank Detail Masking
    const rawAccountSecret = '4499102938475612';
    const rawRoutingSecret = '021000021';
    const regPayoutRes = await apiJson(srv.baseUrl, '/api/payout-accounts', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        provider: 'simulated_test',
        accountType: 'bank_transfer',
        currency: 'USD',
        country: 'United Kingdom',
        bankName: 'Metro Community Bank',
        accountHolderName: 'Ada Builder',
        accountNumber: rawAccountSecret,
        routingCode: rawRoutingSecret,
      }),
    });
    assert.equal(regPayoutRes.status, 201);
    const payoutAccountId = regPayoutRes.body.payoutAccount.id as string;
    assert.equal(regPayoutRes.body.payoutAccount.accountNumberLast4, '5612');
    assert.ok(String(regPayoutRes.body.payoutAccount.accountNumberMasked).endsWith('5612'));
    assert.equal(regPayoutRes.body.payoutAccount.verificationStatus, 'pending');

    // Full account & routing numbers MUST NEVER leak in any API response!
    assert.equal(regPayoutRes.rawText.includes(rawAccountSecret), false);
    assert.equal(regPayoutRes.rawText.includes(rawRoutingSecret), false);

    const listPayoutRes = await apiJson(
      srv.baseUrl,
      '/api/payout-accounts?ownerType=creator&ownerId=ada_builder',
      { token: creatorAToken }
    );
    assert.equal(listPayoutRes.status, 200);
    assert.equal(listPayoutRes.rawText.includes(rawAccountSecret), false);
    assert.equal(listPayoutRes.rawText.includes(rawRoutingSecret), false);

    // 5. Withdrawal Business Rules: Unverified Account, Minimum Rule, Pending & Reserved Lock
    // 5a. Unverified account rejected
    const unverifiedWithdraw = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId,
        currency: 'USD',
        amountMinor: 1500,
      }),
    });
    assert.equal(unverifiedWithdraw.status, 400);

    // Verify the test payout account
    const verifyAccRes = await apiJson(
      srv.baseUrl,
      `/api/payout-accounts/${payoutAccountId}/verify`,
      { method: 'POST', token: creatorAToken }
    );
    assert.equal(verifyAccRes.status, 200);
    assert.equal(verifyAccRes.body.payoutAccount.verificationStatus, 'verified');

    // 5b. Below minimum withdrawal rejected ($5.00 < $10.00 minimum)
    const belowMinRes = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId,
        currency: 'USD',
        amountMinor: MIN_WITHDRAWAL_MINOR.USD - 100,
      }),
    });
    assert.equal(belowMinRes.status, 400);

    // 5c. Currency mismatch rejected
    const mismatchRes = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId,
        currency: 'GBP',
        amountMinor: 1500,
      }),
    });
    assert.equal(mismatchRes.status, 400);

    // 5d. Open a dispute on secondTip (2790 cents moved from available -> reserved)
    const disputeRes = await apiJson(srv.baseUrl, '/api/admin/financials/disputes', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({
        intentId: secondTip.intent.id,
        reason: 'Test dispute reserve check',
      }),
    });
    assert.equal(disputeRes.status, 201);

    // 5e. Enable pending hold and send a third tip ($20.00 -> 1860 cents goes to pendingMinor)
    const cfgRes = await apiJson(srv.baseUrl, '/api/admin/financials/config', {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ holdNewTipsPending: true }),
    });
    assert.equal(cfgRes.status, 200);

    await sendAndSettleTip({
      baseUrl: srv.baseUrl,
      supporterToken,
      creatorUsername: 'ada_builder',
      projectSlug,
      currency: 'USD',
      grossAmountMinor: 2000,
    });

    // At this point: available = 4650, reserved = 2790, pending = 1860.
    // Attempting to withdraw 5000 (which relies on pending/reserved funds) MUST be blocked!
    const pendingReservedAttempt = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId,
        currency: 'USD',
        amountMinor: 5000,
      }),
    });
    assert.equal(pendingReservedAttempt.status, 409);

    // 6. Authoritative Creator Dashboard & Withdrawal Lifecycle (Paid, Failed Reversal, Cancelled)
    const creatorDashBefore = await apiJson(srv.baseUrl, '/api/dashboard/creator', {
      token: creatorAToken,
    });
    assert.equal(creatorDashBefore.status, 200);
    assert.equal(creatorDashBefore.rawText.includes(rawAccountSecret), false);
    const usdSummaryBefore = creatorDashBefore.body.earningsByCurrency.find(
      (b: any) => b.currency === 'USD'
    );
    assert.equal(usdSummaryBefore.availableMinor, 4650);
    assert.equal(usdSummaryBefore.reservedMinor, 2790);
    assert.equal(usdSummaryBefore.pendingMinor, 1860);

    // Submit withdrawal W1 for 2500 cents -> moves 2500 from available to payoutHold (available left = 2150)
    const w1Res = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId,
        currency: 'USD',
        amountMinor: 2500,
      }),
    });
    assert.equal(w1Res.status, 201);
    assert.equal(w1Res.body.withdrawal.status, 'pending_approval');
    const w1Id = w1Res.body.withdrawal.id as string;

    // Submit withdrawal W2 for 2200 cents -> exceeds remaining available (2150), prevents double spend!
    const wDoubleSpend = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId,
        currency: 'USD',
        amountMinor: 2200,
      }),
    });
    assert.equal(wDoubleSpend.status, 409);

    // Admin approves W1 and simulates PAID outcome
    const w1Approve = await apiJson(srv.baseUrl, `/api/admin/withdrawals/${w1Id}/approve`, {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ action: 'approve' }),
    });
    assert.equal(w1Approve.status, 200);
    assert.equal(w1Approve.body.withdrawal.status, 'processing');
    assert.ok(w1Approve.body.withdrawal.providerTransferRef);

    const w1Paid = await apiJson(srv.baseUrl, `/api/admin/withdrawals/${w1Id}/simulate-payout`, {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ outcome: 'paid' }),
    });
    assert.equal(w1Paid.status, 200);
    assert.equal(w1Paid.body.withdrawal.status, 'paid');

    // Clear the 1860 pending funds so available = 2150 + 1860 = 4010
    const clearRes = await apiJson(srv.baseUrl, '/api/admin/financials/clear-pending', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ creatorUsername: 'ada_builder', currency: 'USD' }),
    });
    assert.equal(clearRes.status, 200);

    // Submit W3 for 2000 cents -> approve -> simulate FAILED -> triggers immutable reversal restoring available!
    const w3Res = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId,
        currency: 'USD',
        amountMinor: 2000,
      }),
    });
    assert.equal(w3Res.status, 201);
    const w3Id = w3Res.body.withdrawal.id as string;

    await apiJson(srv.baseUrl, `/api/admin/withdrawals/${w3Id}/approve`, {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ action: 'approve' }),
    });
    const w3Fail = await apiJson(srv.baseUrl, `/api/admin/withdrawals/${w3Id}/simulate-payout`, {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ outcome: 'failed', failureReason: 'Bank account closed (TEST)' }),
    });
    assert.equal(w3Fail.status, 200);
    assert.equal(w3Fail.body.withdrawal.status, 'failed');

    // Submit W4 for 1000 cents and cancel while pending_approval -> funds restored to available
    const w4Res = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: creatorAToken,
      body: JSON.stringify({
        ownerType: 'creator',
        ownerId: 'ada_builder',
        payoutAccountId,
        currency: 'USD',
        amountMinor: 1000,
      }),
    });
    assert.equal(w4Res.status, 201);
    const w4Cancel = await apiJson(
      srv.baseUrl,
      `/api/withdrawals/${w4Res.body.withdrawal.id}/cancel`,
      { method: 'POST', token: creatorAToken }
    );
    assert.equal(w4Cancel.status, 200);
    assert.equal(w4Cancel.body.withdrawal.status, 'cancelled');

    const creatorDashAfter = await apiJson(srv.baseUrl, '/api/dashboard/creator', {
      token: creatorAToken,
    });
    assert.equal(creatorDashAfter.status, 200);
    const usdSummaryAfter = creatorDashAfter.body.earningsByCurrency.find(
      (b: any) => b.currency === 'USD'
    );
    assert.equal(usdSummaryAfter.availableMinor, 4010);
    assert.equal(usdSummaryAfter.withdrawnMinor, 2500);
    assert.equal(usdSummaryAfter.payoutHoldMinor, 0);
    assert.equal(usdSummaryAfter.pendingMinor, 0);

    // 7. Organisation Project, Tip Attribution, Dashboard, CSV Statement, and Org Withdrawal
    // Disable holdNewTipsPending for clean immediate settlement to org
    await apiJson(srv.baseUrl, '/api/admin/financials/config', {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ holdNewTipsPending: false }),
    });

    const orgProjectRes = await apiJson(srv.baseUrl, '/api/projects', {
      method: 'POST',
      token: orgOwnerToken,
      body: JSON.stringify({
        title: 'Civic Grants Portal',
        summary: 'Transparent micro-grants for local community engineering.',
        description: 'Built by Open Commons Collective for municipal transparency.',
        category: 'community-development',
        organisationId: orgId,
        publicSupportActivityPermitted: true,
      }),
    });
    assert.equal(orgProjectRes.status, 201);
    const orgProjectSlug = orgProjectRes.body.project.slug as string;

    await sendAndSettleTip({
      baseUrl: srv.baseUrl,
      supporterToken,
      creatorUsername: orgProjectRes.body.project.creatorUsername as string,
      projectSlug: orgProjectSlug,
      organisationId: orgId,
      currency: 'USD',
      grossAmountMinor: 4000, // 4000 -> fee 80, comm 200 -> net 3720 to organisation
      note: 'Backing Civic Grants Portal!',
    });

    // Org owner registers & verifies org payout account, submits withdrawal for 2000 cents
    const orgPayoutAcc = await apiJson(srv.baseUrl, '/api/payout-accounts', {
      method: 'POST',
      token: orgOwnerToken,
      body: JSON.stringify({
        ownerType: 'organisation',
        ownerId: orgId,
        provider: 'simulated_test',
        accountType: 'bank_transfer',
        currency: 'USD',
        country: 'United Kingdom',
        bankName: 'Charity Trust Bank',
        accountHolderName: 'Open Commons Collective',
        accountNumber: '770011223344',
      }),
    });
    assert.equal(orgPayoutAcc.status, 201);
    const orgPayoutAccId = orgPayoutAcc.body.payoutAccount.id as string;

    await apiJson(srv.baseUrl, `/api/payout-accounts/${orgPayoutAccId}/verify`, {
      method: 'POST',
      token: orgOwnerToken,
    });

    const orgWithdraw = await apiJson(srv.baseUrl, '/api/withdrawals', {
      method: 'POST',
      token: orgOwnerToken,
      body: JSON.stringify({
        ownerType: 'organisation',
        ownerId: orgId,
        payoutAccountId: orgPayoutAccId,
        currency: 'USD',
        amountMinor: 2000,
      }),
    });
    assert.equal(orgWithdraw.status, 201);

    await apiJson(srv.baseUrl, `/api/admin/withdrawals/${orgWithdraw.body.withdrawal.id}/approve`, {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ action: 'approve' }),
    });
    await apiJson(
      srv.baseUrl,
      `/api/admin/withdrawals/${orgWithdraw.body.withdrawal.id}/simulate-payout`,
      {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({ outcome: 'paid' }),
      }
    );

    const orgDash = await apiJson(srv.baseUrl, `/api/dashboard/organisation/${orgId}`, {
      token: orgOwnerToken,
    });
    assert.equal(orgDash.status, 200);
    assert.equal(orgDash.body.overview.supportReceivedCount, 1);
    assert.equal(orgDash.body.overview.totalsByCurrency[0].netMinor, 3720);
    assert.equal(orgDash.body.overview.totalsByCurrency[0].availableMinor, 1720);
    assert.equal(orgDash.body.overview.totalsByCurrency[0].withdrawnMinor, 2000);
    assert.equal(orgDash.body.permissionsMatrix.length, 3);

    const csvRes = await apiJson(
      srv.baseUrl,
      `/api/dashboard/organisation/${orgId}/statement?format=csv`,
      { token: orgMemberToken }
    );
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.rawText.includes('Period,Currency,TipCount,GrossMinor'));
    assert.ok(csvRes.rawText.includes('USD,1,4000,280,3720,2000'));

    // 8. Final Authoritative Double-Entry Ledger Reconciliation Across Creators & Organisations
    const reconRes = await apiJson(srv.baseUrl, '/api/admin/financials/reconciliation', {
      token: adminToken,
    });
    assert.equal(reconRes.status, 200);
    assert.equal(reconRes.body.reconciliation.allBalanced, true);
    assert.equal(reconRes.body.reconciliation.unbalancedTransactions, 0);
    assert.equal(reconRes.body.reconciliation.balanceMismatches.length, 0);
  } finally {
    await srv.close();
  }
});
