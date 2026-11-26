import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Bookmark,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  HeartHandshake,
  LayoutDashboard,
  Receipt,
  Repeat,
  Settings,
  Trash2,
  Users,
} from 'lucide-react';
import { Link } from '../../lib/router';
import { useAuth } from '../../lib/authContext';
import { formatMinorCurrency } from '../../lib/currency';
import { EmptyState } from '../EmptyState';
import type { SupporterDashboardData } from '../../types/tipstars';

type SupporterSection =
  | 'overview'
  | 'tips'
  | 'supported'
  | 'saved'
  | 'recurring'
  | 'transactions'
  | 'receipts'
  | 'notifications'
  | 'settings';

export function SupporterDashboard() {
  const { user, authFetch } = useAuth();
  const [section, setSection] = useState<SupporterSection>('overview');
  const [data, setData] = useState<SupporterDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/dashboard/supporter');
      if (res.ok) {
        const json = (await res.json()) as SupporterDashboardData;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleUnsaveCreator = async (username: string) => {
    const res = await authFetch(`/api/supporters/saved-creators/${encodeURIComponent(username)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setFeedback(`Removed @${username} from Saved Creators.`);
      await loadDashboard();
    }
  };

  const handleMandateStatus = async (id: string, status: 'active' | 'paused' | 'cancelled') => {
    const res = await authFetch(`/api/tips/subscriptions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setFeedback(`Recurring support updated to ${status}.`);
      await loadDashboard();
    }
  };

  const handleRenewTestMandate = async (id: string) => {
    const res = await authFetch(`/api/tips/subscriptions/${encodeURIComponent(id)}/renew-test`, {
      method: 'POST',
    });
    if (res.ok) {
      setFeedback('Test recurring renewal settled on the ledger and receipt issued.');
      await loadDashboard();
    }
  };

  const handleMarkNotifRead = async (id: string) => {
    const res = await authFetch(`/api/notifications/me/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
    if (res.ok) {
      await loadDashboard();
    }
  };

  const navItems: Array<{ id: SupporterSection; label: string; icon: typeof LayoutDashboard; count?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'tips', label: 'My Tips', icon: HeartHandshake, count: data?.myTips.length },
    { id: 'supported', label: 'Supported Creators', icon: Users, count: data?.supportedCreators.length },
    { id: 'saved', label: 'Saved Creators', icon: Bookmark, count: data?.savedCreators.length },
    { id: 'recurring', label: 'Recurring Support', icon: Repeat, count: data?.overview.activeRecurringCount },
    { id: 'transactions', label: 'Transaction History', icon: CreditCard },
    { id: 'receipts', label: 'Receipts', icon: Receipt, count: data?.receipts.length },
    { id: 'notifications', label: 'Notifications', icon: Bell, count: data?.unreadNotificationCount },
    { id: 'settings', label: 'Account Settings', icon: Settings },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
      {/* Left Navigation */}
      <aside className="rounded-xl border border-slate-200 bg-white p-2 h-fit">
        <nav aria-label="Supporter dashboard sections" className="flex gap-1 overflow-x-auto lg:flex-col">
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

      {/* Main Content */}
      <div className="space-y-6">
        {feedback && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        {loading || !data ? (
          <div className="h-48 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
        ) : (
          <>
            {section === 'overview' && (
              <div className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">Tips Sent</p>
                    <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0B1D33]">
                      {data.overview.totalTipsSent}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">Supported Creators</p>
                    <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0B1D33]">
                      {data.overview.uniqueCreatorsSupported}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">Saved Creators</p>
                    <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0B1D33]">
                      {data.overview.savedCreatorsCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium text-slate-500">Active Recurring</p>
                    <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#3E8B09]">
                      {data.overview.activeRecurringCount}
                    </p>
                  </div>
                </div>

                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-base font-bold text-[#0B1D33]">Total Support by Currency</h2>
                  {data.overview.totalsByCurrency.length === 0 ? (
                    <div className="mt-4">
                      <EmptyState
                        icon={<HeartHandshake className="h-5 w-5" aria-hidden="true" />}
                        title="You haven't supported a creator yet"
                        description="Explore builders, developers, educators, and community projects across TIPSTARS."
                        primaryAction={{ label: 'Discover Creators', to: '/discover' }}
                      />
                    </div>
                  ) : (
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      {data.overview.totalsByCurrency.map((item) => (
                        <div key={item.currency} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                          <p className="text-xs text-slate-500">{item.currency} Total</p>
                          <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0B1D33]">
                            {formatMinorCurrency(item.grossMinor, item.currency)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {(section === 'tips' || section === 'transactions') && (
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-[#0B1D33]">
                  {section === 'tips' ? 'My Tips' : 'Transaction History'}
                </h2>
                {data.myTips.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">No tip transactions recorded for your account yet.</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-3 font-semibold">Reference</th>
                          <th className="py-2 pr-3 font-semibold">Creator</th>
                          <th className="py-2 pr-3 font-semibold">Gross</th>
                          <th className="py-2 pr-3 font-semibold">Status</th>
                          <th className="py-2 pr-3 font-semibold">Frequency</th>
                          <th className="py-2 font-semibold">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.myTips.map((t) => (
                          <tr key={t.id}>
                            <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B1D33]">
                              {t.transactionRef}
                              {t.isTest && <span className="ml-1 text-[10px] text-amber-700">TEST</span>}
                            </td>
                            <td className="py-2.5 pr-3">
                              <Link to={`/@${t.creatorUsername}`} className="font-medium text-[#3E8B09] hover:underline">
                                @{t.creatorUsername}
                              </Link>
                            </td>
                            <td className="py-2.5 pr-3 font-mono tabular-nums font-semibold text-[#0B1D33]">
                              {formatMinorCurrency(t.grossAmountMinor, t.currency)}
                            </td>
                            <td className="py-2.5 pr-3 capitalize text-slate-700">{t.status}</td>
                            <td className="py-2.5 pr-3 capitalize text-slate-500">{t.frequency.replace('_', ' ')}</td>
                            <td className="py-2.5 text-slate-500">{new Date(t.createdAt).toLocaleDateString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {section === 'supported' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-[#0B1D33]">Supported Creators</h2>
                {data.supportedCreators.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">Creators you tip will appear here automatically.</p>
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {data.supportedCreators.map((entry) => (
                      <div key={entry.creator.username} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <Link to={`/@${entry.creator.username}`} className="text-sm font-bold text-[#0B1D33] hover:underline">
                              {entry.creator.displayName}
                            </Link>
                            <p className="font-mono text-xs text-slate-500">@{entry.creator.username}</p>
                          </div>
                          <span className="font-mono text-xs text-slate-600">{entry.tipCount} tip(s)</span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-3 font-mono text-xs font-semibold text-[#3E8B09]">
                          {entry.totalsByCurrency.map((c) => (
                            <span key={c.currency}>{formatMinorCurrency(c.grossMinor, c.currency)}</span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {section === 'saved' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-[#0B1D33]">Saved Creators</h2>
                {data.savedCreators.length === 0 ? (
                  <div className="mt-4">
                    <EmptyState
                      icon={<Bookmark className="h-5 w-5" aria-hidden="true" />}
                      title="No saved creators yet"
                      description="Use Save Creator on any profile page to keep a shortlist of builders you follow."
                      primaryAction={{ label: 'Browse Creators', to: '/discover' }}
                    />
                  </div>
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {data.savedCreators.map(({ creator: c, savedAt }) => (
                      <div key={c.username} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                        <div>
                          <Link to={`/@${c.username}`} className="text-sm font-bold text-[#0B1D33] hover:underline">
                            {c.displayName}
                          </Link>
                          <p className="font-mono text-xs text-slate-500">
                            @{c.username} · Saved {new Date(savedAt).toLocaleDateString()}
                          </p>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-600">{c.bio}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleUnsaveCreator(c.username)}
                          aria-label={`Remove @${c.username} from saved creators`}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {section === 'recurring' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-[#0B1D33]">Recurring Support</h2>
                {data.recurringSupport.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">No monthly recurring mandates are active.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {data.recurringSupport.map((m) => (
                      <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
                        <div>
                          <p className="text-sm font-semibold text-[#0B1D33]">
                            @{m.creatorUsername} ·{' '}
                            <span className="font-mono">{formatMinorCurrency(m.grossAmountMinor, m.currency)}</span> / month
                          </p>
                          <p className="text-xs text-slate-500">
                            Status: <span className="font-semibold capitalize">{m.status}</span> · Next billing:{' '}
                            {new Date(m.nextBillingAt).toLocaleDateString()}
                            {m.isTest ? ' · TEST mandate' : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {m.status === 'active' && m.isTest && (
                            <button
                              type="button"
                              onClick={() => void handleRenewTestMandate(m.id)}
                              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                            >
                              Run Test Renewal
                            </button>
                          )}
                          {m.status === 'active' ? (
                            <button
                              type="button"
                              onClick={() => void handleMandateStatus(m.id, 'paused')}
                              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Pause
                            </button>
                          ) : m.status === 'paused' ? (
                            <button
                              type="button"
                              onClick={() => void handleMandateStatus(m.id, 'active')}
                              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#3E8B09] hover:bg-slate-50 cursor-pointer"
                            >
                              Resume
                            </button>
                          ) : null}
                          {m.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => void handleMandateStatus(m.id, 'cancelled')}
                              className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {section === 'receipts' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-[#0B1D33]">Receipts</h2>
                {data.receipts.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">Receipts for completed tips appear here automatically.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {data.receipts.map((r) => (
                      <div key={r.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[#0B1D33]">
                            {r.receiptNumber} · {r.transactionRef}
                            {r.isTest ? ' (TEST)' : ''}
                          </span>
                          <span className="font-mono text-sm font-bold text-[#0B1D33]">
                            {formatMinorCurrency(r.grossAmountMinor, r.currency)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          To {r.creatorDisplayName} (@{r.creatorUsername}) · Issued {new Date(r.issuedAt).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {section === 'notifications' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-[#0B1D33]">Notifications</h2>
                {data.notifications.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">No supporter notifications yet.</p>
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
                            onClick={() => void handleMarkNotifRead(n.id)}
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

            {section === 'settings' && (
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-[#0B1D33]">Account Settings</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Manage your profile details, password, two-factor authentication, notification preferences, data export, and deletion requests.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <span className="text-slate-500">Signed in as</span>
                    <p className="mt-0.5 font-semibold text-[#0B1D33]">
                      {user?.fullName} (@{user?.username})
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <span className="text-slate-500">Email Verification & MFA</span>
                    <p className="mt-0.5 font-semibold text-[#0B1D33]">
                      {user?.emailVerified ? 'Verified' : 'Unverified'} ·{' '}
                      {user?.mfaEnabled ? 'MFA Enabled' : 'MFA Disabled'}
                    </p>
                  </div>
                </div>
                <Link
                  to="/settings"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A]"
                >
                  Open Full Account Settings
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
