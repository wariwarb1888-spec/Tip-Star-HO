import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import { formatMinorCurrency } from '../lib/currency';
import { EmptyState } from '../components/EmptyState';
import { AdminMfaGate } from '../components/admin/AdminMfaGate';
import { AdminUsersSection } from '../components/admin/AdminUsersSection';
import { AdminFinancialsSection } from '../components/admin/AdminFinancialsSection';
import { AdminContentSection } from '../components/admin/AdminContentSection';
import { AdminGovernanceSection } from '../components/admin/AdminGovernanceSection';
import { AdminComplianceSection } from '../components/admin/AdminComplianceSection';
import {
  ADMIN_ROLE_PRESETS,
  OFFICIAL_LOGO_PATH,
  type AdminPortalOverview,
} from '../types/tipstars';

type AdminTab =
  | 'overview'
  | 'users'
  | 'financials'
  | 'compliance'
  | 'content'
  | 'roles'
  | 'audit';

export function AdminPortalPage() {
  const { user, loading, authFetch, logout, refreshSession } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminPortalOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    applyPageSeo({
      title: 'Administration Portal – TIPSTARS',
      description: 'Secure TIPSTARS administration portal for operations, financial oversight, moderation, and audit logging.',
      path: '/admin',
    });
  }, []);

  const loadOverview = useCallback(async () => {
    if (!user || user.accountType !== 'administrator' || !user.mfaEnabled) return;
    setOverviewLoading(true);
    try {
      const res = await authFetch('/api/admin/portal/overview');
      if (res.ok) {
        const data = (await res.json()) as { overview: AdminPortalOverview };
        setOverview(data.overview);
      }
    } finally {
      setOverviewLoading(false);
    }
  }, [user, authFetch]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="mx-auto max-w-6xl h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-lg">
          <EmptyState
            icon={<Lock className="h-6 w-6" aria-hidden="true" />}
            title="Administration Authentication Required"
            description="Sign in with an authorized TIPSTARS administrator account to access the administration portal."
            primaryAction={{ label: 'Login to TIPSTARS', to: '/login' }}
            secondaryAction={{ label: 'Return Home', to: '/' }}
          />
        </div>
      </div>
    );
  }

  if (user.accountType !== 'administrator') {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-lg">
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6 text-red-700" aria-hidden="true" />}
            title="403 — Administrator Access Denied"
            description={`Account @${user.username} (${user.accountType}) does not hold administrator privileges.`}
            primaryAction={{ label: 'Go to My Dashboard', to: '/dashboard' }}
            secondaryAction={{ label: 'Return Home', to: '/' }}
          />
        </div>
      </div>
    );
  }

  if (!user.mfaEnabled) {
    return <AdminMfaGate username={user.username} onEnabled={() => void refreshSession()} />;
  }

  const perms = user.adminPermissions || [];
  const hasAny = (...list: string[]) => list.some((p) => perms.includes(p as any));

  const canUsers = hasAny('users:read', 'users:manage', 'users:suspend', 'users:verify');
  const canSuspend = hasAny('users:suspend', 'users:manage');
  const canVerifyUsers = hasAny('users:verify', 'users:manage', 'organisations:read');
  const canFinancialRead = hasAny('financials:read', 'financials:manage', 'creators:financials');
  const canFinancialManage = hasAny('financials:manage', 'creators:financials');
  const canContentTab = hasAny('content:manage', 'categories:manage', 'compliance:manage');
  const canComplianceTab = hasAny('compliance:manage', 'users:verify', 'security_logs:read');
  const canRolesTab = hasAny('admins:manage', 'users:read');
  const canAuditTab = hasAny('audit_logs:read', 'security_logs:read', 'reports:export');

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard; visible: boolean }> = [
    { id: 'overview', label: 'Platform Overview', icon: LayoutDashboard, visible: true },
    { id: 'users', label: 'Users & Verification', icon: Users, visible: canUsers },
    { id: 'financials', label: 'Financials & Currencies', icon: Banknote, visible: canFinancialRead },
    { id: 'compliance', label: 'Compliance & AML', icon: ShieldAlert, visible: canComplianceTab },
    { id: 'content', label: 'Content & Moderation', icon: Sparkles, visible: canContentTab },
    { id: 'roles', label: 'Admin Permissions', icon: KeyRound, visible: canRolesTab },
    { id: 'audit', label: 'Audit Logs & Exports', icon: FileSpreadsheet, visible: canAuditTab },
  ];

  const roleLabel =
    user.adminRole && ADMIN_ROLE_PRESETS[user.adminRole]
      ? ADMIN_ROLE_PRESETS[user.adminRole].label
      : 'Administrator';

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label || 'Platform Overview';

  return (
    <div className="min-h-screen bg-slate-50 text-[#0B1D33] lg:flex">
      {/* Separate Dedicated Admin Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-[#0B1D33] text-white lg:w-64 lg:border-b-0 lg:border-r lg:border-slate-800">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <img
              src={OFFICIAL_LOGO_PATH}
              alt="TIPSTARS logo"
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-lg border border-slate-700 object-cover"
            />
            <div>
              <p className="font-display text-sm font-bold tracking-tight text-white">
                TIPSTARS Admin
              </p>
              <p className="text-[11px] text-[#7BE028]">Secure Portal · MFA Active</p>
            </div>
          </div>
        </div>

        <div className="border-b border-slate-800 px-5 py-3 text-xs">
          <p className="font-semibold text-white">{user.fullName}</p>
          <p className="font-mono text-[11px] text-slate-300">@{user.username}</p>
          <p className="mt-1 text-[11px] font-medium text-slate-300">{roleLabel}</p>
        </div>

        <nav aria-label="Administration portal navigation" className="flex-1 space-y-1 p-3">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#3E8B09] text-white font-semibold'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="space-y-2 border-t border-slate-800 p-4 text-xs">
          <Link
            to="/"
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 font-medium text-slate-200 hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Return to Public Site
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Portal Workspace */}
      <div className="flex-1 min-w-0">
        <header className="border-b border-slate-200 bg-white px-6 py-4">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#3E8B09]">
                TIPSTARS Administration / {activeNavLabel}
              </p>
              <h1 className="font-display text-xl font-bold text-[#0B1D33]">{activeNavLabel}</h1>
            </div>

            <div className="flex items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-700">
                <Shield className="h-3.5 w-3.5 text-[#3E8B09]" aria-hidden="true" />
                {roleLabel}
              </span>
              <button
                type="button"
                onClick={() => void loadOverview()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl space-y-6 p-6">
          {statusMessage && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-[#0B1D33]">
              <span>{statusMessage}</span>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="font-semibold text-slate-500 hover:text-[#0B1D33] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <div className="space-y-6">
              {overviewLoading || !overview ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
                    />
                  ))}
                </div>
              ) : (
                <>
                  {/* Platform KPI Cards */}
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <p className="text-xs font-medium text-slate-500">Registered Users</p>
                      <p className="mt-2 font-mono text-2xl font-bold text-[#0B1D33] tabular-nums">
                        {overview.metrics.registeredUsers}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 tabular-nums">
                        {overview.metrics.activeUsers} active · {overview.metrics.suspendedUsers} suspended
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <p className="text-xs font-medium text-slate-500">
                        Active Creators &amp; Organisations
                      </p>
                      <p className="mt-2 font-mono text-2xl font-bold text-[#0B1D33] tabular-nums">
                        {overview.metrics.activeCreators} / {overview.metrics.organisations}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 tabular-nums">
                        {overview.metrics.verifiedOrganisations} verified organisations
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <p className="text-xs font-medium text-slate-500">Tip Volume</p>
                      <p className="mt-2 font-mono text-2xl font-bold text-[#0B1D33] tabular-nums">
                        {overview.metrics.succeededTipsCount}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 tabular-nums">
                        {overview.metrics.totalTipsCount} intents · {overview.metrics.failedTipsCount} failed
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <p className="text-xs font-medium text-slate-500">Risk &amp; Operations Queue</p>
                      <p className="mt-2 font-mono text-2xl font-bold text-[#0B1D33] tabular-nums">
                        {overview.metrics.pendingWithdrawalsCount} payouts
                      </p>
                      <p className="mt-1 text-xs text-slate-600 tabular-nums">
                        {overview.metrics.openDisputesCount} disputes · {overview.metrics.openReportsCount} reports · {overview.metrics.suspiciousEventsCount} alerts
                      </p>
                    </div>
                  </div>

                  {/* Financial Volume & Platform Revenue Breakdown */}
                  {canFinancialRead && (
                    <div className="grid gap-6 lg:grid-cols-2">
                      <div className="rounded-xl border border-slate-200 bg-white p-5">
                        <h2 className="text-sm font-bold text-[#0B1D33]">
                          Gross Transaction Value &amp; Platform Revenue
                        </h2>
                        {overview.grossTransactionByCurrency.length === 0 ? (
                          <p className="mt-3 text-xs text-slate-500">
                            No settled tip volume recorded yet.
                          </p>
                        ) : (
                          <div className="mt-3 overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-slate-200 text-slate-500">
                                <tr>
                                  <th className="py-2 font-semibold">Currency</th>
                                  <th className="py-2 font-semibold">Tips</th>
                                  <th className="py-2 font-semibold">Gross Volume</th>
                                  <th className="py-2 font-semibold">Platform Commission</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {overview.grossTransactionByCurrency.map((row) => {
                                  const rev = overview.platformRevenueByCurrency.find(
                                    (r) => r.currency === row.currency
                                  );
                                  return (
                                    <tr key={row.currency}>
                                      <td className="py-2 font-mono font-semibold">{row.currency}</td>
                                      <td className="py-2 font-mono tabular-nums">{row.tipCount}</td>
                                      <td className="py-2 font-mono tabular-nums">
                                        {formatMinorCurrency(row.grossMinor, row.currency)}
                                      </td>
                                      <td className="py-2 font-mono tabular-nums text-[#3E8B09] font-semibold">
                                        {formatMinorCurrency(
                                          rev?.commissionMinor || 0,
                                          row.currency
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-5">
                        <h2 className="text-sm font-bold text-[#0B1D33]">
                          Pending Withdrawals by Currency
                        </h2>
                        {overview.pendingWithdrawalsByCurrency.length === 0 ? (
                          <p className="mt-3 text-xs text-slate-500">
                            No withdrawals awaiting approval or disbursement.
                          </p>
                        ) : (
                          <div className="mt-3 space-y-2 text-xs">
                            {overview.pendingWithdrawalsByCurrency.map((pw) => (
                              <div
                                key={pw.currency}
                                className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                              >
                                <span className="font-mono font-semibold text-[#0B1D33]">
                                  {pw.currency} ({pw.count} requests)
                                </span>
                                <span className="font-mono font-bold tabular-nums text-[#0B1D33]">
                                  {formatMinorCurrency(pw.amountMinor, pw.currency)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Suspicious Activity Feed */}
                  {hasAny('security_logs:read', 'audit_logs:read') && (
                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <h2 className="text-sm font-bold text-[#0B1D33]">
                        Suspicious Activity &amp; Blocked Security Events
                      </h2>
                      {overview.recentSuspiciousEvents.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-500">
                          No blocked or failed security events recorded.
                        </p>
                      ) : (
                        <div className="mt-3 divide-y divide-slate-200 text-xs">
                          {overview.recentSuspiciousEvents.map((ev) => (
                            <div
                              key={ev.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                            >
                              <div>
                                <p className="font-mono font-semibold text-[#0B1D33]">
                                  {ev.eventType} ·{' '}
                                  <span className="text-red-700">{ev.outcome.toUpperCase()}</span>
                                </p>
                                <p className="mt-0.5 text-slate-600">{ev.detail}</p>
                              </div>
                              <span className="font-mono text-[11px] text-slate-500">
                                {ev.ipAddress} · {new Date(ev.createdAt).toLocaleString()}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'users' && canUsers && (
            <AdminUsersSection
              canSuspend={canSuspend}
              canVerify={canVerifyUsers}
              onStatusMessage={setStatusMessage}
            />
          )}

          {activeTab === 'financials' && canFinancialRead && (
            <AdminFinancialsSection
              canManage={canFinancialManage}
              onStatusMessage={setStatusMessage}
            />
          )}

          {activeTab === 'compliance' && canComplianceTab && (
            <AdminComplianceSection
              canManageCompliance={hasAny('compliance:manage', 'users:verify')}
              onStatusMessage={setStatusMessage}
            />
          )}

          {activeTab === 'content' && canContentTab && (
            <AdminContentSection
              canManageContent={hasAny('content:manage')}
              canManageCategories={hasAny('categories:manage')}
              canModerate={hasAny('compliance:manage')}
              onStatusMessage={setStatusMessage}
            />
          )}

          {activeTab === 'roles' && canRolesTab && (
            <AdminGovernanceSection
              mode="roles"
              canManageAdmins={hasAny('admins:manage')}
              canReadAudit={hasAny('audit_logs:read', 'security_logs:read')}
              canExport={hasAny('reports:export')}
              canReadFinancials={canFinancialRead}
              onStatusMessage={setStatusMessage}
            />
          )}

          {activeTab === 'audit' && canAuditTab && (
            <AdminGovernanceSection
              mode="audit"
              canManageAdmins={hasAny('admins:manage')}
              canReadAudit={hasAny('audit_logs:read', 'security_logs:read')}
              canExport={hasAny('reports:export')}
              canReadFinancials={canFinancialRead}
              onStatusMessage={setStatusMessage}
            />
          )}
        </main>
      </div>
    </div>
  );
}
