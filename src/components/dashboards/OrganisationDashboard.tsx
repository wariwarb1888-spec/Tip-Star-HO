import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  Download,
  FileSpreadsheet,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  Plus,
  Shield,
  Users,
} from 'lucide-react';
import { Link } from '../../lib/router';
import { useAuth } from '../../lib/authContext';
import { useCategories } from '../../lib/categories';
import { formatMinorCurrency } from '../../lib/currency';
import { EmptyState } from '../EmptyState';
import { WithdrawalManager } from './WithdrawalManager';
import type { OrganisationDashboardData } from '../../types/tipstars';

type OrgSection =
  | 'overview'
  | 'members'
  | 'projects'
  | 'support'
  | 'financials'
  | 'statements'
  | 'payouts'
  | 'permissions';

export function OrganisationDashboard() {
  const { organisations, authFetch, refreshSession, user } = useAuth();
  const { categories } = useCategories();

  const [selectedOrgId, setSelectedOrgId] = useState<string>(organisations[0]?.id || '');
  const [section, setSection] = useState<OrgSection>('overview');
  const [data, setData] = useState<OrganisationDashboardData | null>(null);
  const [loading, setLoading] = useState(false);

  // Create org quick form when user has none
  const [orgName, setOrgName] = useState('');
  const [orgCountry, setOrgCountry] = useState(user?.country || '');
  const [orgDesc, setOrgDesc] = useState('');
  const [orgFeedback, setOrgFeedback] = useState<string | null>(null);

  // Add member form (owner only)
  const [memberIdentifier, setMemberIdentifier] = useState('');
  const [memberRole, setMemberRole] = useState<'member' | 'manager'>('member');
  const [memberFeedback, setMemberFeedback] = useState<string | null>(null);

  // Publish org project form (owner or manager)
  const [projTitle, setProjTitle] = useState('');
  const [projSummary, setProjSummary] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projCategory, setProjCategory] = useState('community-development');
  const [projFeedback, setProjFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (organisations.length > 0 && !selectedOrgId) {
      setSelectedOrgId(organisations[0].id);
    }
  }, [organisations, selectedOrgId]);

  const loadOrgDashboard = useCallback(async () => {
    if (!selectedOrgId) return;
    setLoading(true);
    try {
      const res = await authFetch(`/api/dashboard/organisation/${encodeURIComponent(selectedOrgId)}`);
      if (res.ok) {
        const json = (await res.json()) as OrganisationDashboardData;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId, authFetch]);

  useEffect(() => {
    void loadOrgDashboard();
  }, [loadOrgDashboard]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrgFeedback(null);
    const res = await authFetch('/api/org', {
      method: 'POST',
      body: JSON.stringify({ name: orgName, country: orgCountry, description: orgDesc }),
    });
    const body = (await res.json()) as { error?: string; organisation?: { id: string } };
    if (!res.ok) {
      setOrgFeedback(body.error || 'Could not create organisation.');
    } else {
      setOrgName('');
      setOrgDesc('');
      await refreshSession();
      if (body.organisation?.id) setSelectedOrgId(body.organisation.id);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) return;
    setMemberFeedback(null);
    const res = await authFetch(`/api/org/${encodeURIComponent(selectedOrgId)}/members`, {
      method: 'POST',
      body: JSON.stringify({ identifier: memberIdentifier, memberRole }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMemberFeedback(body.error || 'Unable to assign member.');
    } else {
      setMemberIdentifier('');
      setMemberFeedback('Team member updated.');
      await loadOrgDashboard();
    }
  };

  const handlePublishOrgProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) return;
    setProjFeedback(null);
    const res = await authFetch('/api/projects', {
      method: 'POST',
      body: JSON.stringify({
        title: projTitle,
        summary: projSummary,
        description: projDesc,
        category: projCategory,
        organisationId: selectedOrgId,
      }),
    });
    const body = (await res.json()) as { error?: string };
    if (!res.ok) {
      setProjFeedback(body.error || 'Unable to publish organisation project.');
    } else {
      setProjTitle('');
      setProjSummary('');
      setProjDesc('');
      setProjFeedback('Organisation project published.');
      await loadOrgDashboard();
    }
  };

  const handleDownloadStatementCsv = async () => {
    if (!selectedOrgId || !data) return;
    const res = await authFetch(
      `/api/dashboard/organisation/${encodeURIComponent(selectedOrgId)}/statement?format=csv`
    );
    if (!res.ok) return;
    const csv = await res.text();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tipstars-${data.organisation.slug}-statement.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (organisations.length === 0) {
    return (
      <div className="space-y-6">
        <EmptyState
          icon={<Building2 className="h-6 w-6" aria-hidden="true" />}
          title="No Organisation Workspace Yet"
          description="Create your verified organisation workspace to manage team members, projects, financial statements, and payouts."
        />
        {(user?.accountType === 'organisation' || user?.accountType === 'administrator') && (
          <form onSubmit={handleCreateOrg} className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h3 className="text-base font-bold text-[#0B1D33]">Create Verified Organisation</h3>
            {orgFeedback && <p className="text-xs text-red-600">{orgFeedback}</p>}
            <input
              type="text"
              required
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="Organisation Name"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              value={orgCountry}
              onChange={(e) => setOrgCountry(e.target.value)}
              placeholder="Country"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              value={orgDesc}
              onChange={(e) => setOrgDesc(e.target.value)}
              placeholder="Mission & scope"
              rows={3}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#0B1D33] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
            >
              Create Organisation Workspace
            </button>
          </form>
        )}
      </div>
    );
  }

  const navItems: Array<{ id: OrgSection; label: string; icon: typeof LayoutDashboard; count?: number }> = [
    { id: 'overview', label: 'Organisation Overview', icon: LayoutDashboard },
    { id: 'members', label: 'Team Members', icon: Users, count: data?.members.length },
    { id: 'projects', label: 'Projects', icon: FolderKanban, count: data?.projects.length },
    { id: 'support', label: 'Support Received', icon: Activity, count: data?.supportReceived.length },
    { id: 'financials', label: 'Financial Activity', icon: Building2 },
    { id: 'statements', label: 'Statements', icon: FileSpreadsheet, count: data?.statements.length },
    { id: 'payouts', label: 'Payout Management', icon: Landmark, count: data?.withdrawals.length },
    { id: 'permissions', label: 'Permissions', icon: Shield },
  ];

  const canManagePayouts =
    data?.currentMemberRole === 'owner' || data?.currentMemberRole === 'manager';

  return (
    <div className="space-y-4">
      {organisations.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <span className="text-xs font-semibold text-slate-600">Organisation Workspace:</span>
          <select
            value={selectedOrgId}
            onChange={(e) => setSelectedOrgId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-[#0B1D33]"
          >
            {organisations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.memberRole})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <aside className="rounded-xl border border-slate-200 bg-white p-2 h-fit">
          <nav aria-label="Organisation dashboard sections" className="flex gap-1 overflow-x-auto lg:flex-col">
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
                    <span className={`font-mono text-[11px] tabular-nums ${active ? 'text-[#9FE268]' : 'text-slate-500'}`}>
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="space-y-6">
          {loading || !data ? (
            <div className="h-52 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
          ) : (
            <>
              {section === 'overview' && (
                <div className="space-y-6">
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-[#3E8B09]">
                          Verified Organisation · Role: {data.currentMemberRole}
                        </p>
                        <h2 className="mt-1 text-xl font-bold text-[#0B1D33]">{data.organisation.name}</h2>
                        <p className="mt-1 text-xs text-slate-600">{data.organisation.description || data.organisation.country}</p>
                      </div>
                      <Link
                        to={`/org/${data.organisation.slug}`}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
                      >
                        Public Organisation Page
                      </Link>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="text-xs font-medium text-slate-500">Team Members</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0B1D33]">
                        {data.overview.teamMembersCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="text-xs font-medium text-slate-500">Organisation Projects</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0B1D33]">
                        {data.overview.projectsCount}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="text-xs font-medium text-slate-500">Support Received</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#3E8B09]">
                        {data.overview.supportReceivedCount}
                      </p>
                    </div>
                  </div>

                  <section className="rounded-xl border border-slate-200 bg-white p-5">
                    <h3 className="text-base font-bold text-[#0B1D33]">Organisation Balances</h3>
                    {data.overview.totalsByCurrency.length === 0 ? (
                      <p className="mt-3 text-sm text-slate-500">
                        No organisation-attributed support has settled yet.
                      </p>
                    ) : (
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {data.overview.totalsByCurrency.map((item) => (
                          <div key={item.currency} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <p className="font-mono text-xs font-bold text-slate-500">{item.currency}</p>
                            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#3E8B09]">
                              {formatMinorCurrency(item.availableMinor, item.currency)} available
                            </p>
                            <p className="mt-1 font-mono text-xs text-slate-600">
                              Net: {formatMinorCurrency(item.netMinor, item.currency)} · Withdrawn:{' '}
                              {formatMinorCurrency(item.withdrawnMinor, item.currency)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {section === 'members' && (
                <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
                  <div>
                    <h2 className="text-base font-bold text-[#0B1D33]">Authorised Team Members</h2>
                    <p className="text-xs text-slate-500">
                      Only authorised members can enter this organisation workspace.
                    </p>
                  </div>
                  <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                    {data.members.map((m) => (
                      <div key={m.userId} className="flex items-center justify-between px-4 py-3 text-xs">
                        <div>
                          <p className="font-semibold text-[#0B1D33]">{m.fullName}</p>
                          <p className="font-mono text-slate-500">@{m.username}</p>
                        </div>
                        <span className="font-semibold uppercase text-slate-700">{m.memberRole}</span>
                      </div>
                    ))}
                  </div>
                  {data.currentMemberRole === 'owner' && (
                    <form onSubmit={handleAddMember} className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        value={memberIdentifier}
                        onChange={(e) => setMemberIdentifier(e.target.value)}
                        placeholder="Username or email"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <select
                        value={memberRole}
                        onChange={(e) => setMemberRole(e.target.value as 'member' | 'manager')}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="member">Member (Read-only financials)</option>
                        <option value="manager">Manager (Projects + Payouts)</option>
                      </select>
                      <button
                        type="submit"
                        className="rounded-lg bg-[#0B1D33] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
                      >
                        Assign Team Member
                      </button>
                      {memberFeedback && <p className="sm:col-span-3 text-xs text-[#3E8B09]">{memberFeedback}</p>}
                    </form>
                  )}
                </section>
              )}

              {section === 'projects' && (
                <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
                  <h2 className="text-base font-bold text-[#0B1D33]">Organisation Projects</h2>
                  {data.projects.length === 0 ? (
                    <p className="text-sm text-slate-500">No projects are currently attributed to this organisation.</p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {data.projects.map((p) => (
                        <div key={p.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                          <Link to={`/project/${p.slug}`} className="text-sm font-bold text-[#0B1D33] hover:underline">
                            {p.title}
                          </Link>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-600">{p.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {canManagePayouts && (
                    <form onSubmit={handlePublishOrgProject} className="space-y-3 border-t border-slate-200 pt-5">
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#0B1D33]">
                        <Plus className="h-4 w-4 text-[#4CA60E]" aria-hidden="true" />
                        Publish Organisation Project
                      </h3>
                      {projFeedback && <p className="text-xs text-[#3E8B09]">{projFeedback}</p>}
                      <div className="grid gap-3 sm:grid-cols-2">
                        <input
                          type="text"
                          required
                          value={projTitle}
                          onChange={(e) => setProjTitle(e.target.value)}
                          placeholder="Project Title"
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <select
                          value={projCategory}
                          onChange={(e) => setProjCategory(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        value={projSummary}
                        onChange={(e) => setProjSummary(e.target.value)}
                        placeholder="Short summary"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <textarea
                        required
                        rows={3}
                        value={projDesc}
                        onChange={(e) => setProjDesc(e.target.value)}
                        placeholder="Detailed project description (15+ characters)"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-[#4CA60E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3E8B09] cursor-pointer"
                      >
                        Publish Project
                      </button>
                    </form>
                  )}
                </section>
              )}

              {section === 'support' && (
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-base font-bold text-[#0B1D33]">Support Received</h2>
                  {data.supportReceived.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-500">No tips received for organisation projects yet.</p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-3 font-semibold">Reference</th>
                            <th className="py-2 pr-3 font-semibold">Supporter</th>
                            <th className="py-2 pr-3 font-semibold">Gross</th>
                            <th className="py-2 pr-3 font-semibold">Net</th>
                            <th className="py-2 pr-3 font-semibold">Project</th>
                            <th className="py-2 font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.supportReceived.map((t) => (
                            <tr key={t.id}>
                              <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B1D33]">{t.transactionRef}</td>
                              <td className="py-2.5 pr-3">{t.supporterDisplayName}</td>
                              <td className="py-2.5 pr-3 font-mono tabular-nums">
                                {formatMinorCurrency(t.grossAmountMinor, t.currency)}
                              </td>
                              <td className="py-2.5 pr-3 font-mono tabular-nums font-semibold text-[#3E8B09]">
                                {formatMinorCurrency(t.creatorNetMinor, t.currency)}
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600">{t.projectSlug || '—'}</td>
                              <td className="py-2.5 capitalize">{t.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {section === 'financials' && (
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-base font-bold text-[#0B1D33]">Organisation Financial Activity (Double-Entry Ledger)</h2>
                  {data.ledgerTransactions.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-500">No ledger transactions posted for this organisation yet.</p>
                  ) : (
                    <div className="mt-4 space-y-2.5">
                      {data.ledgerTransactions.map((tx) => (
                        <div key={tx.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-bold text-[#0B1D33]">
                              {tx.reference} · {tx.entryType}
                            </span>
                            <span className="font-mono text-[#3E8B09]">
                              {formatMinorCurrency(tx.totalCreditMinor, tx.currency)} · Balanced
                            </span>
                          </div>
                          <p className="mt-1 text-slate-600">{tx.description}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {section === 'statements' && (
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-[#0B1D33]">Organisation Financial Statements</h2>
                      <p className="text-xs text-slate-500">Monthly summary generated from settled ledger activity.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDownloadStatementCsv()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download CSV Statement
                    </button>
                  </div>

                  {data.statements.length === 0 ? (
                    <p className="mt-4 text-sm text-slate-500">No settled financial statement periods yet.</p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-3 font-semibold">Period</th>
                            <th className="py-2 pr-3 font-semibold">Currency</th>
                            <th className="py-2 pr-3 font-semibold">Tips</th>
                            <th className="py-2 pr-3 font-semibold">Gross</th>
                            <th className="py-2 pr-3 font-semibold">Fees & Commission</th>
                            <th className="py-2 pr-3 font-semibold">Net</th>
                            <th className="py-2 font-semibold">Withdrawn</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                          {data.statements.map((s) => (
                            <tr key={`${s.period}-${s.currency}`}>
                              <td className="py-2.5 pr-3 font-semibold text-[#0B1D33]">{s.period}</td>
                              <td className="py-2.5 pr-3">{s.currency}</td>
                              <td className="py-2.5 pr-3">{s.tipCount}</td>
                              <td className="py-2.5 pr-3">{formatMinorCurrency(s.grossMinor, s.currency)}</td>
                              <td className="py-2.5 pr-3 text-slate-500">
                                {formatMinorCurrency(s.feesAndCommissionMinor, s.currency)}
                              </td>
                              <td className="py-2.5 pr-3 font-semibold text-[#3E8B09]">
                                {formatMinorCurrency(s.netMinor, s.currency)}
                              </td>
                              <td className="py-2.5">{formatMinorCurrency(s.withdrawnMinor, s.currency)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {section === 'payouts' && (
                <WithdrawalManager
                  ownerType="organisation"
                  ownerId={data.organisation.id}
                  canMutate={canManagePayouts}
                  balances={data.balances}
                  payoutAccounts={data.payoutAccounts}
                  withdrawals={data.withdrawals}
                  payoutProviders={data.payoutProviders}
                  onUpdated={loadOrgDashboard}
                />
              )}

              {section === 'permissions' && (
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-base font-bold text-[#0B1D33]">Organisation Role Permissions</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Your current role in {data.organisation.name}:{' '}
                    <strong className="uppercase text-[#0B1D33]">{data.currentMemberRole}</strong>
                  </p>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-3 font-semibold">Role</th>
                          <th className="py-2 pr-3 font-semibold">Profile</th>
                          <th className="py-2 pr-3 font-semibold">Team</th>
                          <th className="py-2 pr-3 font-semibold">Projects</th>
                          <th className="py-2 pr-3 font-semibold">Statements</th>
                          <th className="py-2 font-semibold">Payouts</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.permissionsMatrix.map((row) => (
                          <tr key={row.role}>
                            <td className="py-2.5 pr-3 font-bold uppercase text-[#0B1D33]">{row.role}</td>
                            <td className="py-2.5 pr-3">{row.manageProfile ? 'Allowed' : 'No'}</td>
                            <td className="py-2.5 pr-3">{row.manageTeam ? 'Allowed' : 'No'}</td>
                            <td className="py-2.5 pr-3">{row.publishProjects ? 'Allowed' : 'No'}</td>
                            <td className="py-2.5 pr-3">{row.viewFinancialsAndStatements ? 'Allowed' : 'No'}</td>
                            <td className="py-2.5">{row.managePayoutAccountsAndWithdrawals ? 'Allowed' : 'Read-only'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
