import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BadgeCheck,
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  ShieldCheck,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { Link } from '../../lib/router';
import { useAuth } from '../../lib/authContext';
import { formatMinorCurrency } from '../../lib/currency';
import { CurrencyBreakdownBars, EarningsTrendChart } from '../DashboardCharts';
import { EmptyState } from '../EmptyState';
import { WithdrawalManager } from './WithdrawalManager';
import type { CreatorDashboardData, CurrencyCode } from '../../types/tipstars';

type CreatorSection =
  | 'overview'
  | 'earnings'
  | 'activity'
  | 'history'
  | 'projects'
  | 'profile'
  | 'analytics'
  | 'withdrawals'
  | 'verification'
  | 'notifications';

export function CreatorDashboard() {
  const { authFetch } = useAuth();
  const [section, setSection] = useState<CreatorSection>('overview');
  const [data, setData] = useState<CreatorDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chartCurrency, setChartCurrency] = useState<CurrencyCode>('USD');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/dashboard/creator');
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        setError(body.error || 'Unable to load creator dashboard.');
      } else {
        const json = (await res.json()) as CreatorDashboardData;
        setData(json);
        if (json.earningsByCurrency.length > 0) {
          setChartCurrency((prev) =>
            json.earningsByCurrency.some((e) => e.currency === prev)
              ? prev
              : json.earningsByCurrency[0].currency
          );
        }
      }
    } catch {
      setError('Network error while loading creator dashboard.');
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleMarkNotificationRead = async (id: string) => {
    const res = await authFetch(`/api/creators/me/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
    if (res.ok) {
      await loadDashboard();
    }
  };

  if (loading) {
    return <div className="h-56 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />;
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={<UserCheck className="h-6 w-6" aria-hidden="true" />}
        title="Creator Dashboard Unavailable"
        description={error || 'Complete creator onboarding to activate your creator dashboard.'}
        primaryAction={{ label: 'Complete Creator Onboarding', to: '/creator-onboarding' }}
      />
    );
  }

  const navItems: Array<{ id: CreatorSection; label: string; icon: typeof LayoutDashboard; count?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'earnings', label: 'Earnings & Balances', icon: Wallet },
    { id: 'activity', label: 'Supporter Activity', icon: Activity },
    { id: 'history', label: 'Tip History', icon: Clock, count: data.tipHistory.length },
    { id: 'projects', label: 'Projects', icon: FolderKanban, count: data.projects.length },
    { id: 'profile', label: 'Profile Management', icon: BadgeCheck },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'withdrawals', label: 'Withdrawals & Payouts', icon: Landmark, count: data.withdrawals.length },
    { id: 'verification', label: 'Account Verification', icon: ShieldCheck },
    { id: 'notifications', label: 'Notifications', icon: Bell, count: data.unreadNotificationCount },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
      <aside className="rounded-xl border border-slate-200 bg-white p-2 h-fit">
        <nav aria-label="Creator dashboard sections" className="flex gap-1 overflow-x-auto lg:flex-col">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B1D33] text-white'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-[#0B1D33]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {item.label}
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-[#9FE268]' : 'text-slate-500'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="space-y-6">
        {section === 'overview' && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Settled Tips</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0B1D33]">
                  {data.overview.totalTipsCount}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Unique Supporters</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0B1D33]">
                  {data.overview.uniqueSupportersCount}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Published Projects</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0B1D33]">
                  {data.overview.publishedProjectsCount}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Verified Payout Accounts</p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#3E8B09]">
                  {data.overview.verifiedPayoutAccountsCount}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0B1D33]">Authoritative Ledger Balances</h2>
                <button
                  type="button"
                  onClick={() => setSection('withdrawals')}
                  className="text-xs font-semibold text-[#3E8B09] hover:underline cursor-pointer"
                >
                  Request Withdrawal →
                </button>
              </div>
              {data.balances.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No ledger balances yet. Share{' '}
                  <span className="font-mono font-semibold text-[#0B1D33]">/@{data.creator.username}</span> to start receiving tips.
                </p>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {data.balances.map((b) => (
                    <div key={b.currency} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-slate-500">{b.currency}</span>
                        <span className="text-[11px] text-slate-400">
                          Updated {new Date(b.updatedAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-slate-500">Available for Withdrawal</p>
                      <p className="font-mono text-xl font-bold tabular-nums text-[#3E8B09]">
                        {formatMinorCurrency(b.availableMinor, b.currency)}
                      </p>
                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200 pt-2 text-[11px] text-slate-600">
                        <span>
                          Pending: <strong className="font-mono">{formatMinorCurrency(b.pendingMinor, b.currency)}</strong>
                        </span>
                        <span>
                          Reserved: <strong className="font-mono">{formatMinorCurrency(b.reservedMinor, b.currency)}</strong>
                        </span>
                        <span>
                          Payout Hold: <strong className="font-mono">{formatMinorCurrency(b.payoutHoldMinor, b.currency)}</strong>
                        </span>
                        <span>
                          Withdrawn: <strong className="font-mono">{formatMinorCurrency(b.withdrawnMinor, b.currency)}</strong>
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <EarningsTrendChart
              currency={chartCurrency}
              series={data.analytics.seriesByCurrency[chartCurrency] || []}
            />
          </div>
        )}

        {section === 'earnings' && (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-[#0B1D33]">Earnings, Available & Pending Balances</h2>
            <p className="mt-1 text-xs text-slate-500">
              All values are computed directly from immutable double-entry ledger accounts.
            </p>
            {data.earningsByCurrency.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">No earnings posted in any currency yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-semibold">Currency</th>
                      <th className="py-2 pr-3 font-semibold">Gross Tips</th>
                      <th className="py-2 pr-3 font-semibold">Fees & Commission</th>
                      <th className="py-2 pr-3 font-semibold">Net Earnings</th>
                      <th className="py-2 pr-3 font-semibold">Available</th>
                      <th className="py-2 pr-3 font-semibold">Pending</th>
                      <th className="py-2 pr-3 font-semibold">Hold / Reserved</th>
                      <th className="py-2 font-semibold">Withdrawn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {data.earningsByCurrency.map((row) => (
                      <tr key={row.currency}>
                        <td className="py-2.5 pr-3 font-bold text-[#0B1D33]">{row.currency}</td>
                        <td className="py-2.5 pr-3">{formatMinorCurrency(row.grossMinor, row.currency)}</td>
                        <td className="py-2.5 pr-3 text-slate-500">
                          {formatMinorCurrency(row.feesAndCommissionMinor, row.currency)}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-[#0B1D33]">
                          {formatMinorCurrency(row.netMinor, row.currency)}
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-[#3E8B09]">
                          {formatMinorCurrency(row.availableMinor, row.currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-amber-700">
                          {formatMinorCurrency(row.pendingMinor, row.currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {formatMinorCurrency(row.payoutHoldMinor + row.reservedMinor, row.currency)}
                        </td>
                        <td className="py-2.5 text-slate-700">
                          {formatMinorCurrency(row.withdrawnMinor, row.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {(section === 'activity' || section === 'history') && (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-[#0B1D33]">
              {section === 'activity' ? 'Supporter Activity' : 'Tip History'}
            </h2>
            {data.supporterActivity.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No supporter tip activity recorded yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-semibold">Reference</th>
                      <th className="py-2 pr-3 font-semibold">Supporter</th>
                      <th className="py-2 pr-3 font-semibold">Gross</th>
                      <th className="py-2 pr-3 font-semibold">Net</th>
                      <th className="py-2 pr-3 font-semibold">Note / Project</th>
                      <th className="py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.supporterActivity.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B1D33]">
                          {item.transactionRef}
                          {item.isTest && <span className="ml-1 text-[10px] text-amber-700">TEST</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-800">{item.supporterName}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums">
                          {formatMinorCurrency(item.grossAmountMinor, item.currency)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums font-semibold text-[#3E8B09]">
                          {formatMinorCurrency(item.creatorNetMinor, item.currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {item.projectSlug ? `[${item.projectSlug}] ` : ''}
                          {item.note || '—'}
                        </td>
                        <td className="py-2.5 capitalize text-slate-700">{item.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {section === 'projects' && (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0B1D33]">Published & Archived Projects</h2>
              <Link
                to="/studio"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#132C4A]"
              >
                Manage Projects in Studio
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
            {data.projects.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">You have not published any projects yet.</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {data.projects.map((p) => (
                  <div key={p.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <Link to={`/project/${p.slug}`} className="text-sm font-bold text-[#0B1D33] hover:underline">
                        {p.title}
                      </Link>
                      <span className="text-[11px] font-semibold uppercase text-slate-500">{p.status}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">{p.summary}</p>
                    <p className="mt-2 text-[11px] text-slate-400">
                      {p.updates.length} update(s) · {p.category}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {section === 'profile' && (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-[#0B1D33]">Profile Management</h2>
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-sm font-bold text-[#0B1D33]">
                {data.creator.displayName} <span className="font-mono text-xs text-slate-500">@{data.creator.username}</span>
              </p>
              <p className="mt-1 text-xs text-slate-600">{data.creator.bio}</p>
              <p className="mt-2 font-mono text-xs text-slate-500">
                Category: {data.creator.category} · Tips {data.creator.supportEnabled ? 'Enabled' : 'Paused'}
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                to="/studio"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A]"
              >
                Edit Profile & Media in Studio
              </Link>
              <Link
                to={`/@${data.creator.username}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
              >
                View Public Creator Page
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </section>
        )}

        {section === 'analytics' && (
          <div className="space-y-6">
            {data.earningsByCurrency.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-600">Chart Currency:</span>
                {data.earningsByCurrency.map((e) => (
                  <button
                    key={e.currency}
                    type="button"
                    onClick={() => setChartCurrency(e.currency)}
                    className={`rounded-lg border px-3 py-1 text-xs font-semibold cursor-pointer ${
                      chartCurrency === e.currency
                        ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {e.currency}
                  </button>
                ))}
              </div>
            )}
            <EarningsTrendChart
              currency={chartCurrency}
              series={data.analytics.seriesByCurrency[chartCurrency] || []}
            />
            <CurrencyBreakdownBars items={data.analytics.currencyMix} />
          </div>
        )}

        {section === 'withdrawals' && (
          <WithdrawalManager
            ownerType="creator"
            ownerId={data.creator.username}
            canMutate={true}
            balances={data.balances}
            payoutAccounts={data.payoutAccounts}
            withdrawals={data.withdrawals}
            payoutProviders={data.payoutProviders}
            onUpdated={loadDashboard}
          />
        )}

        {section === 'verification' && (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-[#0B1D33]">Account & Payout Verification</h2>
            <p className="mt-1 text-xs text-slate-500">
              Verification readiness across identity, security, profile, and payout rails.
            </p>
            <div className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200">
              {[
                { label: 'Email Address Verified', ok: data.accountVerification.emailVerified },
                { label: 'Two-Factor Authentication (MFA)', ok: data.accountVerification.mfaEnabled },
                { label: 'Creator Profile & Category Complete', ok: data.accountVerification.profileComplete },
                { label: 'Payout Account Registered', ok: data.accountVerification.hasPayoutAccount },
                { label: 'Payout Account Verified', ok: data.accountVerification.hasVerifiedPayoutAccount },
              ].map((check) => (
                <div key={check.label} className="flex items-center justify-between px-4 py-3 text-xs">
                  <span className="font-medium text-[#0B1D33]">{check.label}</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      check.ok ? 'text-[#3E8B09]' : 'text-amber-700'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {check.ok ? 'Complete' : 'Action Recommended'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {section === 'notifications' && (
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-[#0B1D33]">Creator & Payout Notifications</h2>
            {data.notifications.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No creator notifications yet.</p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {data.notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 ${
                      n.isRead ? 'border-slate-200 bg-white' : 'border-emerald-200 bg-emerald-50/40'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-bold text-[#0B1D33]">{n.title}</p>
                      <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {new Date(n.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => void handleMarkNotificationRead(n.id)}
                        className="shrink-0 text-xs font-semibold text-[#3E8B09] hover:underline cursor-pointer"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
