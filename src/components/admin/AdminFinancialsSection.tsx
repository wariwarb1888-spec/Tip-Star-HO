import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../lib/authContext';
import { formatMinorCurrency } from '../../lib/currency';
import { AdminStepUpModal, type StepUpPayload } from './AdminStepUpModal';
import type {
  ConfigurableCurrencyRecord,
  DisputeRecord,
  PaymentIntentRecord,
  PayoutAccountRecord,
  PlatformFinancialConfig,
  ProviderCapability,
  ProviderReconciliationResult,
  ReconciliationSummary,
  WithdrawalRequestRecord,
} from '../../types/tipstars';

interface AdminFinancialsSectionProps {
  canManage: boolean;
  onStatusMessage: (msg: string) => void;
}

interface PendingStepUpAction {
  title: string;
  description: string;
  confirmLabel: string;
  execute: (stepUp: StepUpPayload) => Promise<void>;
}

export function AdminFinancialsSection({
  canManage,
  onStatusMessage,
}: AdminFinancialsSectionProps) {
  const { authFetch } = useAuth();
  const [transactions, setTransactions] = useState<PaymentIntentRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequestRecord[]>([]);
  const [payoutAccounts, setPayoutAccounts] = useState<PayoutAccountRecord[]>([]);
  const [disputes, setDisputes] = useState<DisputeRecord[]>([]);
  const [reconciliation, setReconciliation] = useState<ReconciliationSummary | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [currencyFilter, setCurrencyFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [commissionBps, setCommissionBps] = useState(500);
  const [taxBps, setTaxBps] = useState(0);
  const [holdPending, setHoldPending] = useState(false);
  const [requirePayoutApproval, setRequirePayoutApproval] = useState(true);

  const [currencies, setCurrencies] = useState<ConfigurableCurrencyRecord[]>([]);
  const [providerCapabilities, setProviderCapabilities] = useState<ProviderCapability[]>([]);
  const [providerReconciliations, setProviderReconciliations] = useState<
    ProviderReconciliationResult[]
  >([]);
  const [newCurrCode, setNewCurrCode] = useState('CAD');
  const [newCurrName, setNewCurrName] = useState('Canadian Dollar');
  const [newCurrSymbol, setNewCurrSymbol] = useState('CA$');
  const [newCurrUnitsPerUsd, setNewCurrUnitsPerUsd] = useState(1.36);
  const [newCurrFxFeeBps, setNewCurrFxFeeBps] = useState(150);

  const [pendingStepUp, setPendingStepUp] = useState<PendingStepUpAction | null>(null);

  const loadFinancials = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '12',
        status: statusFilter,
        currency: currencyFilter,
      });
      if (q.trim()) params.set('q', q.trim());

      const [res, currRes, provRes] = await Promise.all([
        authFetch(`/api/admin/portal/transactions?${params.toString()}`),
        authFetch('/api/admin/portal/currencies'),
        authFetch('/api/admin/portal/providers/reconcile'),
      ]);
      if (res.ok) {
        const data = (await res.json()) as {
          transactions: PaymentIntentRecord[];
          pagination: { page: number; totalPages: number; total: number };
          withdrawals: WithdrawalRequestRecord[];
          payoutAccounts: PayoutAccountRecord[];
          disputes: DisputeRecord[];
          config: PlatformFinancialConfig;
        };
        setTransactions(data.transactions || []);
        setTotalPages(data.pagination?.totalPages || 1);
        setTotal(data.pagination?.total || 0);
        setWithdrawals(data.withdrawals || []);
        setPayoutAccounts(data.payoutAccounts || []);
        setDisputes(data.disputes || []);
        if (data.config) {
          setCommissionBps(data.config.commissionBps);
          setTaxBps(data.config.taxBps);
          setHoldPending(data.config.holdNewTipsPending);
          setRequirePayoutApproval(data.config.requireAdminPayoutApproval);
        }
      }
      if (currRes.ok) {
        const currData = (await currRes.json()) as { currencies?: ConfigurableCurrencyRecord[] };
        setCurrencies(currData.currencies || []);
      }
      if (provRes.ok) {
        const provData = (await provRes.json()) as {
          providers?: ProviderCapability[];
          results?: ProviderReconciliationResult[];
        };
        setProviderCapabilities(provData.providers || []);
        setProviderReconciliations(provData.results || []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, page, statusFilter, currencyFilter, q]);

  useEffect(() => {
    void loadFinancials();
  }, [loadFinancials]);

  const handleVerifyPayment = async (intentId: string) => {
    const res = await authFetch(
      `/api/admin/portal/transactions/${encodeURIComponent(intentId)}/verify`,
      { method: 'POST' }
    );
    const json = (await res.json()) as { verification?: { status: string }; error?: string };
    if (!res.ok) {
      onStatusMessage(json.error || 'Provider verification failed.');
    } else {
      onStatusMessage(`Provider verified transaction status: ${json.verification?.status}.`);
    }
  };

  const handleVerifyPayoutAccount = async (accountId: string, status: 'verified' | 'rejected') => {
    const res = await authFetch(
      `/api/admin/portal/payout-accounts/${encodeURIComponent(accountId)}/verify`,
      {
        method: 'POST',
        body: JSON.stringify({ status }),
      }
    );
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      onStatusMessage(json.error || 'Unable to update payout account.');
    } else {
      onStatusMessage(`Payout account marked ${status}.`);
      await loadFinancials();
    }
  };

  const handleRunReconciliation = async () => {
    const res = await authFetch('/api/admin/portal/reconciliation');
    const json = (await res.json()) as { reconciliation?: ReconciliationSummary; error?: string };
    if (res.ok && json.reconciliation) {
      setReconciliation(json.reconciliation);
      onStatusMessage(
        json.reconciliation.allBalanced
          ? 'Reconciliation verified: 100% double-entry ledger balance.'
          : 'Reconciliation mismatch detected!'
      );
    } else {
      onStatusMessage(json.error || 'Unable to run reconciliation.');
    }
  };

  const openStepUp = (action: PendingStepUpAction) => setPendingStepUp(action);

  const callJsonPost = async (url: string, method: string, body: Record<string, unknown>) => {
    const res = await authFetch(url, { method, body: JSON.stringify(body) });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(json.error || 'Action failed.');
    }
    return json;
  };

  return (
    <div className="space-y-6">
      {/* Reconciliation & Config Row */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0B1D33]">
                Double-Entry Ledger &amp; Provider Reconciliation
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Direct ledger edits are locked server-side. Verify every ledger entry and balance
                against posted transactions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRunReconciliation()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              Run Reconciliation
            </button>
          </div>

          {reconciliation && (
            <div
              className={`mt-4 rounded-lg border px-4 py-3 text-xs ${
                reconciliation.allBalanced
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <p className="font-semibold">
                {reconciliation.allBalanced ? 'All Balances Reconciled' : 'Balance Mismatch Found'}
              </p>
              <p className="mt-1 font-mono tabular-nums">
                Transactions: {reconciliation.totalTransactions} · Unbalanced:{' '}
                {reconciliation.unbalancedTransactions} · Mismatches:{' '}
                {reconciliation.balanceMismatches.length}
              </p>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!canManage) return;
            openStepUp({
              title: 'Confirm Commission & Payout Policy Change',
              description:
                'Updating platform commission, tax rate, or payout approval policy requires additional confirmation.',
              confirmLabel: 'Save Financial Policy',
              execute: async (stepUp) => {
                await callJsonPost('/api/admin/portal/financials/config', 'PATCH', {
                  commissionBps,
                  taxBps,
                  holdNewTipsPending: holdPending,
                  requireAdminPayoutApproval: requirePayoutApproval,
                  ...stepUp,
                });
                onStatusMessage('Platform financial configuration updated and logged.');
                await loadFinancials();
              },
            });
          }}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6"
        >
          <h2 className="text-sm font-bold text-[#0B1D33]">Commission &amp; Settlement Settings</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700">Commission (bps)</label>
              <input
                type="number"
                min={0}
                max={3000}
                disabled={!canManage}
                value={commissionBps}
                onChange={(e) => setCommissionBps(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Tax (bps)</label>
              <input
                type="number"
                min={0}
                max={2500}
                disabled={!canManage}
                value={taxBps}
                onChange={(e) => setTaxBps(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={holdPending}
                onChange={(e) => setHoldPending(e.target.checked)}
              />
              <span>Hold new tips in Pending</span>
            </label>
            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={requirePayoutApproval}
                onChange={(e) => setRequirePayoutApproval(e.target.checked)}
              />
              <span>Require admin payout approval</span>
            </label>
          </div>
          {canManage && (
            <button
              type="submit"
              className="rounded-lg bg-[#3E8B09] px-4 py-2 font-semibold text-white hover:bg-[#327307] cursor-pointer"
            >
              Update Commission Policy
            </button>
          )}
        </form>
      </div>

      {/* Transaction Search & Pagination */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <h2 className="text-sm font-bold text-[#0B1D33]">
            Transactions ({total})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={q}
                onChange={(e) => {
                  setPage(1);
                  setQ(e.target.value);
                }}
                placeholder="Search ref, creator, supporter..."
                className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-[#0B1D33]"
              />
            </div>
            <select
              aria-label="Filter transactions by status"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-[#0B1D33]"
            >
              <option value="all">All Statuses</option>
              <option value="succeeded">Succeeded</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
              <option value="disputed">Disputed</option>
              <option value="processing">Processing</option>
            </select>
            <select
              aria-label="Filter transactions by currency"
              value={currencyFilter}
              onChange={(e) => {
                setPage(1);
                setCurrencyFilter(e.target.value);
              }}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-[#0B1D33]"
            >
              <option value="ALL">All Currencies</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
              <option value="EUR">EUR</option>
              <option value="NGN">NGN</option>
              <option value="KES">KES</option>
              <option value="GHS">GHS</option>
              <option value="ZAR">ZAR</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Reference</th>
                <th className="px-4 py-2.5 font-semibold">Creator</th>
                <th className="px-4 py-2.5 font-semibold">Gross</th>
                <th className="px-4 py-2.5 font-semibold">Commission</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Loading transactions...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No matching transactions found.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-[#0B1D33]">
                      {tx.transactionRef} · {tx.environment}
                    </td>
                    <td className="px-4 py-2.5">@{tx.creatorUsername}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums">
                      {formatMinorCurrency(tx.grossAmountMinor, tx.currency)}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600">
                      {formatMinorCurrency(tx.platformCommissionMinor, tx.currency)}
                    </td>
                    <td className="px-4 py-2.5 capitalize">{tx.status}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyPayment(tx.id)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                          >
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            Verify
                          </button>
                        )}
                        {canManage && tx.status === 'succeeded' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                openStepUp({
                                  title: `Confirm Refund (${tx.transactionRef})`,
                                  description: `Issuing a refund posts an immutable ledger reversal for ${formatMinorCurrency(tx.grossAmountMinor, tx.currency)}.`,
                                  confirmLabel: 'Issue Refund',
                                  execute: async (stepUp) => {
                                    await callJsonPost('/api/admin/portal/refunds', 'POST', {
                                      intentId: tx.id,
                                      reason: 'Administrative refund via Admin Portal',
                                      ...stepUp,
                                    });
                                    onStatusMessage(`Refund issued for ${tx.transactionRef}.`);
                                    await loadFinancials();
                                  },
                                })
                              }
                              className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                            >
                              Refund
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openStepUp({
                                  title: `Open Dispute Reserve (${tx.transactionRef})`,
                                  description: `Opening a dispute reserves ${formatMinorCurrency(tx.creatorNetMinor, tx.currency)} from creator available balance.`,
                                  confirmLabel: 'Open Dispute',
                                  execute: async (stepUp) => {
                                    await callJsonPost('/api/admin/portal/disputes', 'POST', {
                                      intentId: tx.id,
                                      reason: 'Dispute investigation opened by Finance Admin',
                                      ...stepUp,
                                    });
                                    onStatusMessage(`Dispute opened for ${tx.transactionRef}.`);
                                    await loadFinancials();
                                  },
                                })
                              }
                              className="rounded border border-amber-300 bg-amber-50 px-2 py-1 font-medium text-amber-900 cursor-pointer"
                            >
                              Dispute
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 font-medium text-[#0B1D33] disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Previous
          </button>
          <span className="text-slate-500 tabular-nums">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 font-medium text-[#0B1D33] disabled:opacity-40 cursor-pointer"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Withdrawal Review, Payout Accounts, & Open Disputes */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <h2 className="text-sm font-bold text-[#0B1D33]">
            Withdrawal Review Queue ({withdrawals.length})
          </h2>
          {withdrawals.length > 0 ? (
            <div className="mt-3 space-y-2.5 text-xs">
              {withdrawals.map((w) => (
                <div
                  key={w.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0B1D33]">
                      {w.payoutRef} · {formatMinorCurrency(w.amountMinor, w.currency)}
                      {w.isTest ? ' · TEST' : ''}
                    </span>
                    <span className="font-mono uppercase text-[11px] font-semibold text-[#0B1D33]">
                      {w.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">
                    {w.ownerType} ({w.ownerId}) · {w.bankName} ({w.payoutAccountMasked}) · Provider:{' '}
                    {w.provider}
                  </p>
                  {canManage && w.status === 'pending_approval' && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openStepUp({
                            title: `Approve Withdrawal ${w.payoutRef}`,
                            description: `Authorize disbursement of ${formatMinorCurrency(w.amountMinor, w.currency)} to ${w.bankName} (${w.payoutAccountMasked}).`,
                            confirmLabel: 'Approve Withdrawal',
                            execute: async (stepUp) => {
                              await callJsonPost(
                                `/api/admin/portal/withdrawals/${encodeURIComponent(w.id)}/approve`,
                                'POST',
                                { action: 'approve', ...stepUp }
                              );
                              onStatusMessage(`Withdrawal ${w.payoutRef} approved.`);
                              await loadFinancials();
                            },
                          })
                        }
                        className="inline-flex items-center gap-1 rounded bg-[#3E8B09] px-2.5 py-1 font-semibold text-white cursor-pointer"
                      >
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        Approve Payout
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openStepUp({
                            title: `Reject Withdrawal ${w.payoutRef}`,
                            description: `Reject payout and release ${formatMinorCurrency(w.amountMinor, w.currency)} back to available balance.`,
                            confirmLabel: 'Reject & Reverse Hold',
                            execute: async (stepUp) => {
                              await callJsonPost(
                                `/api/admin/portal/withdrawals/${encodeURIComponent(w.id)}/approve`,
                                'POST',
                                { action: 'reject', reason: 'Rejected during finance audit', ...stepUp }
                              );
                              onStatusMessage(`Withdrawal ${w.payoutRef} rejected and funds restored.`);
                              await loadFinancials();
                            },
                          })
                        }
                        className="rounded border border-red-200 bg-white px-2.5 py-1 font-medium text-red-700 cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  {canManage && (w.status === 'approved' || w.status === 'processing') && w.isTest && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openStepUp({
                            title: `Mark TEST Payout Paid (${w.payoutRef})`,
                            description: `Record settled withdrawal ledger entry for ${w.payoutRef}.`,
                            confirmLabel: 'Confirm Paid',
                            execute: async (stepUp) => {
                              await callJsonPost(
                                `/api/admin/portal/withdrawals/${encodeURIComponent(w.id)}/simulate-payout`,
                                'POST',
                                { outcome: 'paid', ...stepUp }
                              );
                              onStatusMessage(`TEST withdrawal ${w.payoutRef} marked paid.`);
                              await loadFinancials();
                            },
                          })
                        }
                        className="rounded bg-[#0B1D33] px-2.5 py-1 font-semibold text-white cursor-pointer"
                      >
                        Settle Paid (TEST)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openStepUp({
                            title: `Simulate Failed Payout (${w.payoutRef})`,
                            description: `Simulate provider transfer failure and post immutable reversal returning funds to Available balance.`,
                            confirmLabel: 'Simulate Failure',
                            execute: async (stepUp) => {
                              await callJsonPost(
                                `/api/admin/portal/withdrawals/${encodeURIComponent(w.id)}/simulate-payout`,
                                'POST',
                                { outcome: 'failed', failureReason: 'Simulated bank failure (TEST)', ...stepUp }
                              );
                              onStatusMessage(`TEST withdrawal ${w.payoutRef} failed & reversed.`);
                              await loadFinancials();
                            },
                          })
                        }
                        className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900 cursor-pointer"
                      >
                        Fail &amp; Reverse
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No withdrawal requests recorded.</p>
          )}
        </div>

        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-[#0B1D33]">
              Payout Accounts ({payoutAccounts.length})
            </h2>
            {payoutAccounts.length > 0 ? (
              <div className="mt-3 space-y-2 text-xs">
                {payoutAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
                  >
                    <div>
                      <p className="font-semibold text-[#0B1D33]">
                        {acc.bankName} ({acc.accountNumberMasked})
                      </p>
                      <p className="text-slate-500">
                        {acc.ownerType}:{acc.ownerId} · {acc.currency} · {acc.verificationStatus}
                      </p>
                    </div>
                    {canManage && acc.verificationStatus !== 'verified' && (
                      <button
                        type="button"
                        onClick={() => void handleVerifyPayoutAccount(acc.id, 'verified')}
                        className="inline-flex items-center gap-1 rounded bg-[#3E8B09] px-2.5 py-1 font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Verify
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500">No payout accounts registered.</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-[#0B1D33]">Disputes ({disputes.length})</h2>
            {disputes.length > 0 ? (
              <div className="mt-3 space-y-2 text-xs">
                {disputes.map((dsp) => (
                  <div
                    key={dsp.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <p className="font-semibold text-[#0B1D33]">
                      {dsp.transactionRef} · {formatMinorCurrency(dsp.amountMinor, dsp.currency)} ·{' '}
                      <span className="uppercase">{dsp.status}</span>
                    </p>
                    <p className="mt-0.5 text-slate-600">{dsp.reason}</p>
                    {canManage && dsp.status === 'open' && (
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            openStepUp({
                              title: `Resolve Dispute Won (${dsp.transactionRef})`,
                              description: 'Release reserved funds back to creator available balance.',
                              confirmLabel: 'Resolve Won',
                              execute: async (stepUp) => {
                                await callJsonPost(
                                  `/api/admin/portal/disputes/${encodeURIComponent(dsp.id)}`,
                                  'PATCH',
                                  { outcome: 'won', ...stepUp }
                                );
                                onStatusMessage(`Dispute ${dsp.transactionRef} resolved won.`);
                                await loadFinancials();
                              },
                            })
                          }
                          className="rounded bg-[#3E8B09] px-2.5 py-1 font-semibold text-white cursor-pointer"
                        >
                          Won (Release)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openStepUp({
                              title: `Resolve Dispute Lost (${dsp.transactionRef})`,
                              description: 'Post permanent dispute loss reversal on ledger.',
                              confirmLabel: 'Resolve Lost',
                              execute: async (stepUp) => {
                                await callJsonPost(
                                  `/api/admin/portal/disputes/${encodeURIComponent(dsp.id)}`,
                                  'PATCH',
                                  { outcome: 'lost', ...stepUp }
                                );
                                onStatusMessage(`Dispute ${dsp.transactionRef} resolved lost.`);
                                await loadFinancials();
                              },
                            })
                          }
                          className="rounded bg-red-700 px-2.5 py-1 font-semibold text-white cursor-pointer"
                        >
                          Lost (Reverse)
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500">No open or historical disputes.</p>
            )}
          </div>
        </div>
      </div>

      {/* Phase 7: Configurable Currencies & Modular Provider Reconciliation */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6">
          <h2 className="text-sm font-bold text-[#0B1D33]">
            Configurable Currencies ({currencies.length})
          </h2>
          <p className="mt-1 text-slate-600">
            Initial default currency: <span className="font-mono font-semibold">NGN</span>. Each
            transaction preserves its original currency with explicit FX preview rates.
          </p>

          <div className="mt-3 space-y-2">
            {currencies.map((c) => (
              <div
                key={c.code}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <div>
                  <span className="font-mono font-bold text-[#0B1D33]">
                    {c.code} ({c.symbol})
                  </span>{' '}
                  <span className="text-slate-600">
                    · {c.name}
                    {c.isInitialDefault ? ' · Initial Default' : ''}
                  </span>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    1 USD = {c.unitsPerUsd} {c.code} · FX Fee: {(c.fxConversionFeeBps / 100).toFixed(2)}%
                    {' · '}
                    {c.isEnabled ? 'Enabled' : 'Disabled'}
                  </p>
                </div>
                {canManage && !c.isInitialDefault && (
                  <button
                    type="button"
                    onClick={() =>
                      openStepUp({
                        title: `${c.isEnabled ? 'Disable' : 'Enable'} Currency ${c.code}`,
                        description: `Update currency availability for ${c.code} (${c.name}).`,
                        confirmLabel: c.isEnabled ? 'Disable Currency' : 'Enable Currency',
                        execute: async (stepUp) => {
                          await callJsonPost(
                            `/api/admin/portal/currencies/${encodeURIComponent(c.code)}`,
                            'PUT',
                            { isEnabled: !c.isEnabled, ...stepUp }
                          );
                          onStatusMessage(`Currency ${c.code} updated.`);
                          await loadFinancials();
                        },
                      })
                    }
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                  >
                    {c.isEnabled ? 'Disable' : 'Enable'}
                  </button>
                )}
              </div>
            ))}
          </div>

          {canManage && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                openStepUp({
                  title: `Add / Update Currency ${newCurrCode.toUpperCase()}`,
                  description: `Configure approved ISO currency ${newCurrCode.toUpperCase()} (${newCurrName}) on the TIPSTARS currency framework.`,
                  confirmLabel: 'Save Currency',
                  execute: async (stepUp) => {
                    await callJsonPost(
                      `/api/admin/portal/currencies/${encodeURIComponent(newCurrCode.toUpperCase())}`,
                      'PUT',
                      {
                        name: newCurrName,
                        symbol: newCurrSymbol,
                        unitsPerUsd: Number(newCurrUnitsPerUsd),
                        fxConversionFeeBps: Number(newCurrFxFeeBps),
                        isEnabled: true,
                        supportedProviders: ['simulated_test', 'international_card'],
                        ...stepUp,
                      }
                    );
                    onStatusMessage(`Currency ${newCurrCode.toUpperCase()} configured.`);
                    await loadFinancials();
                  },
                });
              }}
              className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-200 pt-3 sm:grid-cols-5"
            >
              <input
                type="text"
                maxLength={3}
                value={newCurrCode}
                onChange={(e) => setNewCurrCode(e.target.value.toUpperCase())}
                placeholder="ISO"
                className="rounded border border-slate-300 px-2 py-1.5 font-mono text-[#0B1D33]"
              />
              <input
                type="text"
                value={newCurrName}
                onChange={(e) => setNewCurrName(e.target.value)}
                placeholder="Name"
                className="rounded border border-slate-300 px-2 py-1.5 text-[#0B1D33]"
              />
              <input
                type="text"
                value={newCurrSymbol}
                onChange={(e) => setNewCurrSymbol(e.target.value)}
                placeholder="Symbol"
                className="rounded border border-slate-300 px-2 py-1.5 text-[#0B1D33]"
              />
              <input
                type="number"
                step="0.01"
                value={newCurrUnitsPerUsd}
                onChange={(e) => setNewCurrUnitsPerUsd(Number(e.target.value))}
                placeholder="Per USD"
                className="rounded border border-slate-300 px-2 py-1.5 font-mono text-[#0B1D33]"
              />
              <button
                type="submit"
                className="rounded bg-[#0B1D33] px-3 py-1.5 font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                Save ISO
              </button>
            </form>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0B1D33]">
              Modular Payment Provider Adapters &amp; Reconciliation
            </h2>
            <button
              type="button"
              onClick={() => void loadFinancials()}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Reconcile Rails
            </button>
          </div>
          <div className="mt-3 space-y-2.5">
            {providerCapabilities.map((prov) => {
              const rec = providerReconciliations.find((r) => r.provider === prov.id);
              return (
                <div
                  key={prov.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#0B1D33]">
                      {prov.id} ({prov.mode})
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-[#3E8B09]">
                      {rec
                        ? `${rec.matchedCount}/${rec.intentsChecked} matched (${
                            rec.healthy ? 'HEALTHY' : 'DISCREPANCY'
                          })`
                        : 'Ready'}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">
                    Currencies: {prov.supportedCurrencies.join(', ')} · Countries:{' '}
                    {prov.supportedCountries.join(', ')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Refunds: {prov.supportsRefunds ? 'Yes' : 'No'} · Payouts:{' '}
                    {prov.supportsPayouts ? 'Yes' : 'No'} · Marketplace Split:{' '}
                    {prov.supportsMarketplacePayouts ? 'Yes' : 'No'}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <AdminStepUpModal
        open={Boolean(pendingStepUp)}
        title={pendingStepUp?.title || ''}
        description={pendingStepUp?.description || ''}
        confirmLabel={pendingStepUp?.confirmLabel}
        onCancel={() => setPendingStepUp(null)}
        onConfirm={async (stepUp) => {
          if (!pendingStepUp) return;
          await pendingStepUp.execute(stepUp);
          setPendingStepUp(null);
        }}
      />
    </div>
  );
}
