import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Landmark,
  Lock,
  Plus,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../lib/authContext';
import { formatMinorCurrency, parseMajorToMinor } from '../../lib/currency';
import {
  MIN_WITHDRAWAL_MINOR,
  SUPPORTED_CURRENCIES,
  type CreatorBalanceRecord,
  type CurrencyCode,
  type PayoutAccountRecord,
  type PayoutAccountType,
  type PayoutOwnerType,
  type PayoutProviderCapability,
  type PayoutProviderId,
  type WithdrawalRequestRecord,
} from '../../types/tipstars';

interface WithdrawalManagerProps {
  ownerType: PayoutOwnerType;
  ownerId: string;
  canMutate: boolean;
  balances: CreatorBalanceRecord[];
  payoutAccounts: PayoutAccountRecord[];
  withdrawals: WithdrawalRequestRecord[];
  payoutProviders: PayoutProviderCapability[];
  onUpdated: () => Promise<void> | void;
}

const STATUS_LABEL: Record<WithdrawalRequestRecord['status'], string> = {
  pending_approval: 'Pending Admin Approval',
  approved: 'Approved',
  processing: 'Processing Payout',
  paid: 'Paid',
  failed: 'Failed (Funds Restored)',
  cancelled: 'Cancelled',
};

export function WithdrawalManager({
  ownerType,
  ownerId,
  canMutate,
  balances,
  payoutAccounts,
  withdrawals,
  payoutProviders,
  onUpdated,
}: WithdrawalManagerProps) {
  const { authFetch, user } = useAuth();

  // Payout account form
  const [showAddAccount, setShowAddAccount] = useState(payoutAccounts.length === 0);
  const [provider, setProvider] = useState<PayoutProviderId>('simulated_test');
  const [accountType, setAccountType] = useState<PayoutAccountType>('bank_transfer');
  const [accountCurrency, setAccountCurrency] = useState<CurrencyCode>('USD');
  const [country, setCountry] = useState(user?.country || 'United Kingdom');
  const [bankName, setBankName] = useState('');
  const [accountHolderName, setAccountHolderName] = useState(user?.fullName || '');
  const [accountNumber, setAccountNumber] = useState('');
  const [routingCode, setRoutingCode] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);

  // Withdrawal request form
  const verifiedAccounts = payoutAccounts.filter((a) => a.verificationStatus === 'verified');
  const [selectedAccountId, setSelectedAccountId] = useState<string>(verifiedAccounts[0]?.id || '');
  const activeAccount =
    verifiedAccounts.find((a) => a.id === selectedAccountId) || verifiedAccounts[0] || null;
  const withdrawalCurrency: CurrencyCode = activeAccount?.currency || 'USD';
  const [amountInput, setAmountInput] = useState('10.00');
  const [withdrawBusy, setWithdrawBusy] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleRegisterAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setAccountBusy(true);
    try {
      const res = await authFetch('/api/payout-accounts', {
        method: 'POST',
        body: JSON.stringify({
          ownerType,
          ownerId,
          provider,
          accountType,
          currency: accountCurrency,
          country,
          bankName,
          accountHolderName,
          accountNumber,
          routingCode,
        }),
      });
      const data = (await res.json()) as { error?: string; payoutAccount?: PayoutAccountRecord };
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Unable to register payout account.' });
      } else {
        setBankName('');
        setAccountNumber('');
        setRoutingCode('');
        setShowAddAccount(false);
        setFeedback({
          type: 'ok',
          text: `Payout account registered (${data.payoutAccount?.accountNumberMasked}). Full number is never stored or exposed.`,
        });
        await onUpdated();
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error while registering payout account.' });
    } finally {
      setAccountBusy(false);
    }
  };

  const handleVerifyAccount = async (accountId: string) => {
    setFeedback(null);
    try {
      const res = await authFetch(`/api/payout-accounts/${encodeURIComponent(accountId)}/verify`, {
        method: 'POST',
      });
      const data = (await res.json()) as { error?: string; payoutAccount?: PayoutAccountRecord };
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Could not verify payout account.' });
      } else {
        setSelectedAccountId(accountId);
        setFeedback({
          type: 'ok',
          text: `Payout account ${data.payoutAccount?.accountNumberMasked} verified for ${data.payoutAccount?.currency} withdrawals.`,
        });
        await onUpdated();
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error while verifying payout account.' });
    }
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAccount) return;
    setFeedback(null);
    const amountMinor = parseMajorToMinor(amountInput, withdrawalCurrency);
    if (!amountMinor) {
      setFeedback({ type: 'err', text: 'Please enter a valid positive withdrawal amount.' });
      return;
    }
    setWithdrawBusy(true);
    try {
      const res = await authFetch('/api/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          ownerType,
          ownerId,
          payoutAccountId: activeAccount.id,
          currency: withdrawalCurrency,
          amountMinor,
        }),
      });
      const data = (await res.json()) as { error?: string; withdrawal?: WithdrawalRequestRecord };
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Withdrawal request could not be submitted.' });
      } else {
        setFeedback({
          type: 'ok',
          text: `Withdrawal ${data.withdrawal?.payoutRef} submitted (${STATUS_LABEL[data.withdrawal?.status || 'pending_approval']}).`,
        });
        await onUpdated();
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error while submitting withdrawal.' });
    } finally {
      setWithdrawBusy(false);
    }
  };

  const handleCancelWithdrawal = async (id: string) => {
    setFeedback(null);
    try {
      const res = await authFetch(`/api/withdrawals/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Unable to cancel withdrawal.' });
      } else {
        setFeedback({ type: 'ok', text: 'Withdrawal cancelled and funds returned to available balance.' });
        await onUpdated();
      }
    } catch {
      setFeedback({ type: 'err', text: 'Network error while cancelling withdrawal.' });
    }
  };

  const activeBalance = balances.find((b) => b.currency === withdrawalCurrency);
  const minWithdrawalMinor = MIN_WITHDRAWAL_MINOR[withdrawalCurrency];

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3E8B09]" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {!canMutate && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Read-only access: only workspace owners or managers can register payout accounts or initiate withdrawals.
          </span>
        </div>
      )}

      {/* Payout Accounts */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0B1D33]">Registered Payout Accounts</h3>
            <p className="text-xs text-slate-500">
              Account numbers are masked immediately and never exposed in full via API or UI.
            </p>
          </div>
          {canMutate && (
            <button
              type="button"
              onClick={() => setShowAddAccount((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {showAddAccount ? 'Close Form' : 'Add Payout Account'}
            </button>
          )}
        </div>

        {payoutAccounts.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-5 text-center">
            <Landmark className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-[#0B1D33]">No payout accounts registered</p>
            <p className="mt-1 text-xs text-slate-500">
              Add a bank, mobile money, or international payout account and verify it before requesting a withdrawal.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {payoutAccounts.map((acc) => (
              <div
                key={acc.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#0B1D33]">{acc.bankName}</span>
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wide ${
                        acc.verificationStatus === 'verified'
                          ? 'text-[#3E8B09]'
                          : acc.verificationStatus === 'rejected'
                          ? 'text-red-600'
                          : 'text-amber-700'
                      }`}
                    >
                      {acc.verificationStatus}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-700">
                    {acc.accountNumberMasked} · {acc.currency} · {acc.country}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Holder: {acc.accountHolderName} · {acc.isTest ? 'TEST rail' : 'LIVE rail'}
                  </p>
                </div>

                {canMutate && acc.verificationStatus !== 'verified' && acc.isTest && (
                  <button
                    type="button"
                    onClick={() => void handleVerifyAccount(acc.id)}
                    className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1D33] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Complete Test Verification
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {canMutate && showAddAccount && (
          <form onSubmit={handleRegisterAccount} className="mt-5 grid gap-3 border-t border-slate-200 pt-5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Payout Rail</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as PayoutProviderId)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
              >
                {payoutProviders.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.id !== 'simulated_test' && !p.liveEnabled}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Account Type</label>
              <select
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as PayoutAccountType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
              >
                <option value="bank_transfer">Bank Transfer</option>
                <option value="mobile_money">Mobile Money</option>
                <option value="international_bank">International Bank (IBAN / SWIFT)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Eligible Currency</label>
              <select
                value={accountCurrency}
                onChange={(e) => setAccountCurrency(e.target.value as CurrencyCode)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
              >
                {(Object.keys(SUPPORTED_CURRENCIES) as CurrencyCode[]).map((c) => (
                  <option key={c} value={c}>
                    {c} — {SUPPORTED_CURRENCIES[c].name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Country</label>
              <input
                type="text"
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Bank or Provider Name</label>
              <input
                type="text"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. Example Clearing Bank"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Account Holder Name</label>
              <input
                type="text"
                required
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Account Number / IBAN</label>
              <input
                type="text"
                required
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="6-34 digits/chars (masked on save)"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Routing / Sort Code (Optional)</label>
              <input
                type="text"
                value={routingCode}
                onChange={(e) => setRoutingCode(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-[#0B1D33]"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={accountBusy}
                className="inline-flex items-center gap-2 rounded-lg bg-[#4CA60E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3E8B09] disabled:opacity-50 cursor-pointer"
              >
                {accountBusy ? 'Registering...' : 'Save Payout Account'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Request Withdrawal */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0B1D33]">Request Withdrawal</h3>
            <p className="text-xs text-slate-500">
              Only settled Available Balance can be withdrawn. Pending and reserved funds are strictly locked.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500">
            Min {withdrawalCurrency}: {formatMinorCurrency(minWithdrawalMinor, withdrawalCurrency)}
          </span>
        </div>

        {verifiedAccounts.length === 0 ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            Verify at least one payout account above to unlock withdrawal requests.
          </p>
        ) : (
          <form onSubmit={handleRequestWithdrawal} className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Verified Payout Account</label>
              <select
                value={activeAccount?.id || ''}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                disabled={!canMutate}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
              >
                {verifiedAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.bankName} ({acc.accountNumberMasked}) · {acc.currency}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Amount ({withdrawalCurrency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                disabled={!canMutate}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-[#0B1D33]"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Available:{' '}
                <span className="font-mono font-semibold text-[#0B1D33]">
                  {formatMinorCurrency(activeBalance?.availableMinor ?? 0, withdrawalCurrency)}
                </span>
                {' · '}Locked (Pending + Reserved):{' '}
                <span className="font-mono">
                  {formatMinorCurrency(
                    (activeBalance?.pendingMinor ?? 0) + (activeBalance?.reservedMinor ?? 0),
                    withdrawalCurrency
                  )}
                </span>
              </p>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={!canMutate || withdrawBusy}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 text-sm font-semibold text-white hover:bg-[#132C4A] disabled:opacity-50 cursor-pointer"
              >
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                {withdrawBusy ? 'Submitting...' : 'Request Withdrawal'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Payout History */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-base font-bold text-[#0B1D33]">Payout & Withdrawal History</h3>
        {withdrawals.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No withdrawal requests have been submitted yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Reference</th>
                  <th className="py-2 pr-3 font-semibold">Destination</th>
                  <th className="py-2 pr-3 font-semibold">Amount</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Requested</th>
                  <th className="py-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B1D33]">
                      {w.payoutRef}
                      {w.isTest && <span className="ml-1.5 text-[10px] text-amber-700">TEST</span>}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      {w.bankName} ({w.payoutAccountMasked})
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums font-semibold text-[#0B1D33]">
                      {formatMinorCurrency(w.amountMinor, w.currency)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="inline-flex items-center gap-1 font-medium text-[#0B1D33]">
                        {w.status === 'paid' && <CheckCircle2 className="h-3.5 w-3.5 text-[#3E8B09]" />}
                        {w.status === 'failed' && <XCircle className="h-3.5 w-3.5 text-red-600" />}
                        {(w.status === 'pending_approval' || w.status === 'processing') && (
                          <Clock className="h-3.5 w-3.5 text-amber-600" />
                        )}
                        {STATUS_LABEL[w.status]}
                      </span>
                      {w.failureReason && (
                        <p className="mt-0.5 text-[11px] text-red-600">{w.failureReason}</p>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-500">
                      {new Date(w.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-2.5">
                      {canMutate && w.status === 'pending_approval' ? (
                        <button
                          type="button"
                          onClick={() => void handleCancelWithdrawal(w.id)}
                          className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                        >
                          Cancel
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
