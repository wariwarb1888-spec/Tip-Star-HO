import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../../lib/authContext';
import { AdminStepUpModal, type StepUpPayload } from './AdminStepUpModal';
import {
  ADMIN_ROLE_PRESETS,
  ALL_ADMIN_PERMISSIONS,
  type AdminAuditLogRecord,
  type AdminPermission,
  type AdminRoleId,
  type AdminUserListItem,
  type SecurityEventRecord,
} from '../../types/tipstars';

interface AdminGovernanceSectionProps {
  mode: 'roles' | 'audit';
  canManageAdmins: boolean;
  canReadAudit: boolean;
  canExport: boolean;
  canReadFinancials: boolean;
  onStatusMessage: (msg: string) => void;
}

interface PendingStepUp {
  title: string;
  description: string;
  confirmLabel: string;
  execute: (stepUp: StepUpPayload) => Promise<void>;
}

export function AdminGovernanceSection({
  mode,
  canManageAdmins,
  canReadAudit,
  canExport,
  canReadFinancials,
  onStatusMessage,
}: AdminGovernanceSectionProps) {
  const { authFetch } = useAuth();
  const [admins, setAdmins] = useState<AdminUserListItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Create administrator form state
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState('United Kingdom');
  const [selectedRole, setSelectedRole] = useState<AdminRoleId>('finance_admin');
  const [selectedPerms, setSelectedPerms] = useState<AdminPermission[]>(
    ADMIN_ROLE_PRESETS.finance_admin.permissions
  );

  // Edit existing admin role state
  const [editingAdmin, setEditingAdmin] = useState<AdminUserListItem | null>(null);
  const [editRole, setEditRole] = useState<AdminRoleId>('support_admin');
  const [editPerms, setEditPerms] = useState<AdminPermission[]>([]);

  // Audit logs & exports state
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRecord[]>([]);
  const [chainValid, setChainValid] = useState<boolean>(true);
  const [auditQ, setAuditQ] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalAudit, setTotalAudit] = useState(0);

  const [pendingStepUp, setPendingStepUp] = useState<PendingStepUp | null>(null);

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/portal/admins');
      if (res.ok) {
        const data = (await res.json()) as { admins: AdminUserListItem[] };
        setAdmins(data.admins || []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  const loadAuditLogs = useCallback(async () => {
    if (!canReadAudit) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        actionType: actionFilter,
      });
      if (auditQ.trim()) params.set('q', auditQ.trim());
      const res = await authFetch(`/api/admin/portal/audit-logs?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          auditLogs: AdminAuditLogRecord[];
          chainValid: boolean;
          securityEvents: SecurityEventRecord[];
          pagination: { page: number; totalPages: number; total: number };
        };
        setAuditLogs(data.auditLogs || []);
        setChainValid(Boolean(data.chainValid));
        setSecurityEvents(data.securityEvents || []);
        setTotalPages(data.pagination?.totalPages || 1);
        setTotalAudit(data.pagination?.total || 0);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, canReadAudit, page, actionFilter, auditQ]);

  useEffect(() => {
    if (mode === 'roles') {
      void loadAdmins();
    } else {
      void loadAuditLogs();
    }
  }, [mode, loadAdmins, loadAuditLogs]);

  const handleRolePresetChange = (nextRole: AdminRoleId) => {
    setSelectedRole(nextRole);
    setSelectedPerms([...ADMIN_ROLE_PRESETS[nextRole].permissions]);
  };

  const togglePermission = (
    perm: AdminPermission,
    list: AdminPermission[],
    setter: (next: AdminPermission[]) => void
  ) => {
    setter(list.includes(perm) ? list.filter((p) => p !== perm) : [...list, perm]);
  };

  const handleDownloadExport = async (
    reportType: 'financial' | 'operations' | 'audit',
    format: 'csv' | 'json'
  ) => {
    const res = await authFetch(
      `/api/admin/portal/exports/${reportType}?format=${format}`
    );
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      onStatusMessage(errJson.error || 'Report export denied or failed.');
      return;
    }

    const content = await res.text();
    const mime = format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tipstars-${reportType}-report.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    onStatusMessage(`Exported ${reportType} report (${format.toUpperCase()}) and logged export.`);
    if (canReadAudit) {
      await loadAuditLogs();
    }
  };

  if (mode === 'roles') {
    return (
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Admin Accounts & Explicit Permissions Table */}
          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-bold text-[#0B1D33]">
                Administrator Roster &amp; Explicit Permissions ({admins.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Every administrator requires MFA and holds an explicit permission set enforced on
                every API endpoint.
              </p>
            </div>
            <div className="divide-y divide-slate-200 text-xs">
              {loading ? (
                <p className="p-8 text-center text-slate-500">Loading administrators...</p>
              ) : (
                admins.map((adm) => {
                  const roleLabel =
                    adm.adminRole && ADMIN_ROLE_PRESETS[adm.adminRole]
                      ? ADMIN_ROLE_PRESETS[adm.adminRole].label
                      : adm.adminRole || 'Administrator';
                  return (
                    <div key={adm.id} className="space-y-2 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#0B1D33]">
                            {adm.fullName}{' '}
                            <span className="font-mono font-normal text-slate-500">
                              @{adm.username} · {adm.emailMasked}
                            </span>
                          </p>
                          <p className="mt-0.5 text-slate-600">
                            Role: <strong className="text-[#0B1D33]">{roleLabel}</strong> · MFA:{' '}
                            <span className={adm.mfaEnabled ? 'text-[#3E8B09] font-semibold' : 'text-amber-700 font-semibold'}>
                              {adm.mfaEnabled ? 'Enabled' : 'Pending Enrollment'}
                            </span>
                          </p>
                        </div>
                        {canManageAdmins && (
                          <button
                            type="button"
                            onClick={() => {
                              const r: AdminRoleId = adm.adminRole || 'support_admin';
                              setEditingAdmin(adm);
                              setEditRole(r);
                              setEditPerms([...adm.adminPermissions]);
                            }}
                            className="rounded-md border border-slate-300 bg-white px-3 py-1 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                          >
                            Edit Role
                          </button>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-slate-500">
                        Permissions: {adm.adminPermissions.join(', ') || 'None assigned'}
                      </p>
                    </div>
                  );
                })
              )}
            </div>

            {editingAdmin && canManageAdmins && (
              <div className="border-t border-slate-200 bg-slate-50 p-5 text-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-[#0B1D33]">
                    Update Permissions for @{editingAdmin.username}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditingAdmin(null)}
                    className="text-slate-600 hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <select
                  value={editRole}
                  onChange={(e) => {
                    const next = e.target.value as AdminRoleId;
                    setEditRole(next);
                    setEditPerms([...ADMIN_ROLE_PRESETS[next].permissions]);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[#0B1D33]"
                >
                  {(Object.keys(ADMIN_ROLE_PRESETS) as AdminRoleId[]).map((rk) => (
                    <option key={rk} value={rk}>
                      {ADMIN_ROLE_PRESETS[rk].label}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-1.5">
                  {ALL_ADMIN_PERMISSIONS.map((perm) => (
                    <label key={perm} className="flex items-center gap-2 font-mono text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editPerms.includes(perm)}
                        onChange={() => togglePermission(perm, editPerms, setEditPerms)}
                      />
                      <span>{perm}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPendingStepUp({
                      title: `Confirm Role Update (@${editingAdmin.username})`,
                      description: `Reassigning administrator permissions requires Super Administrator step-up confirmation.`,
                      confirmLabel: 'Save Admin Role',
                      execute: async (stepUp) => {
                        const res = await authFetch(
                          `/api/admin/portal/admins/${encodeURIComponent(editingAdmin.id)}/role`,
                          {
                            method: 'PATCH',
                            body: JSON.stringify({
                              adminRole: editRole,
                              adminPermissions: editPerms,
                              ...stepUp,
                            }),
                          }
                        );
                        const json = (await res.json()) as { error?: string };
                        if (!res.ok) throw new Error(json.error || 'Could not update role.');
                        setEditingAdmin(null);
                        onStatusMessage(`Updated role & permissions for @${editingAdmin.username}.`);
                        await loadAdmins();
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 font-semibold text-white cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Apply Role Update
                </button>
              </div>
            )}
          </div>

          {/* Provision New Administrator */}
          {canManageAdmins && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPendingStepUp({
                  title: `Provision ${ADMIN_ROLE_PRESETS[selectedRole].label}`,
                  description: `Confirm creating administrator account @${username} with ${selectedPerms.length} explicit permissions.`,
                  confirmLabel: 'Create Administrator',
                  execute: async (stepUp) => {
                    const res = await authFetch('/api/admin/portal/admins', {
                      method: 'POST',
                      body: JSON.stringify({
                        fullName,
                        username,
                        email,
                        password,
                        country,
                        adminRole: selectedRole,
                        adminPermissions: selectedPerms,
                        ...stepUp,
                      }),
                    });
                    const json = (await res.json()) as { error?: string };
                    if (!res.ok) throw new Error(json.error || 'Could not create administrator.');
                    setFullName('');
                    setUsername('');
                    setEmail('');
                    setPassword('');
                    onStatusMessage(`Administrator @${username} provisioned (${selectedRole}).`);
                    await loadAdmins();
                  },
                });
              }}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5"
            >
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <UserPlus className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[#0B1D33]">Provision Administrator Role</h2>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-[#0B1D33]">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ada Finance"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#0B1D33]">Username</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ada_finance"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-[#0B1D33]"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-[#0B1D33]">Work Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ada@tipstars.example"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#0B1D33]">Country</label>
                  <input
                    type="text"
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#0B1D33]">
                  Initial Password (10+ characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#0B1D33]">Admin Role Preset</label>
                <select
                  value={selectedRole}
                  onChange={(e) => handleRolePresetChange(e.target.value as AdminRoleId)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[#0B1D33]"
                >
                  {(Object.keys(ADMIN_ROLE_PRESETS) as AdminRoleId[]).map((rk) => (
                    <option key={rk} value={rk}>
                      {ADMIN_ROLE_PRESETS[rk].label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  {ADMIN_ROLE_PRESETS[selectedRole].description}
                </p>
              </div>

              <div>
                <p className="font-semibold text-[#0B1D33]">Explicit Permissions</p>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  {ALL_ADMIN_PERMISSIONS.map((perm) => (
                    <label key={perm} className="flex items-center gap-2 font-mono text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedPerms.includes(perm)}
                        onChange={() => togglePermission(perm, selectedPerms, setSelectedPerms)}
                      />
                      <span>{perm}</span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                className="w-full rounded-lg bg-[#3E8B09] px-4 py-2.5 font-semibold text-white hover:bg-[#327307] cursor-pointer"
              >
                Create Scoped Administrator
              </button>
            </form>
          )}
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

  // Audit Logs, Security Events & Authorized Report Exports
  return (
    <div className="space-y-6">
      {/* Operational & Financial Exports */}
      {canExport && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-[#0B1D33]">
                Authorized Operational &amp; Financial Exports
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Every download is recorded in both the security event log and immutable admin audit
                trail.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {canReadFinancials && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleDownloadExport('financial', 'csv')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-3.5 py-2 font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Financial CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadExport('financial', 'json')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Financial JSON
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleDownloadExport('operations', 'csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Operations CSV
              </button>
              {canReadAudit && (
                <button
                  type="button"
                  onClick={() => void handleDownloadExport('audit', 'csv')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Audit Chain CSV
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Immutable Audit Trail */}
      {canReadAudit && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div className="flex items-center gap-2.5">
                <ShieldCheck
                  className={`h-5 w-5 ${chainValid ? 'text-[#3E8B09]' : 'text-red-700'}`}
                  aria-hidden="true"
                />
                <div>
                  <h2 className="text-sm font-bold text-[#0B1D33]">
                    Immutable Audit Trail ({totalAudit})
                  </h2>
                  <p className="text-xs text-slate-600">
                    SHA-256 hash chain verification:{' '}
                    <strong className={chainValid ? 'text-[#3E8B09]' : 'text-red-700'}>
                      {chainValid ? 'Verified Unbroken Chain' : 'Chain Anomaly Detected'}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={auditQ}
                    onChange={(e) => {
                      setPage(1);
                      setAuditQ(e.target.value);
                    }}
                    placeholder="Search actor, summary, target..."
                    className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-[#0B1D33]"
                  />
                </div>
                <select
                  aria-label="Filter audit logs by action"
                  value={actionFilter}
                  onChange={(e) => {
                    setPage(1);
                    setActionFilter(e.target.value);
                  }}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-[#0B1D33]"
                >
                  <option value="all">All Action Types</option>
                  <option value="user_suspended">User Suspended</option>
                  <option value="user_restored">User Restored</option>
                  <option value="withdrawal_approved">Withdrawal Approved</option>
                  <option value="financial_config_updated">Financial Config Updated</option>
                  <option value="tip_refund_issued">Tip Refund Issued</option>
                  <option value="homepage_content_updated">Homepage Content Updated</option>
                  <option value="admin_account_created">Admin Provisioned</option>
                  <option value="report_exported">Report Exported</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                    <th className="px-4 py-2.5 font-semibold">Actor</th>
                    <th className="px-4 py-2.5 font-semibold">Action</th>
                    <th className="px-4 py-2.5 font-semibold">Summary</th>
                    <th className="px-4 py-2.5 font-semibold">Step-Up</th>
                    <th className="px-4 py-2.5 font-semibold">Entry Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Loading immutable audit log...
                      </td>
                    </tr>
                  ) : auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No audit log entries match the current filters.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#0B1D33]">
                          @{log.actorUsername} ({log.actorRole})
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">{log.actionType}</td>
                        <td className="px-4 py-2.5 text-slate-700">{log.summary}</td>
                        <td className="px-4 py-2.5 font-mono">
                          {log.confirmationUsed ? 'Confirmed' : 'Standard'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                          {log.entryHash.slice(0, 12)}...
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

          {/* Security Events */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-[#0B1D33]">
              Recent Platform Security Events ({securityEvents.length})
            </h2>
            <div className="mt-3 divide-y divide-slate-200 max-h-80 overflow-y-auto text-xs">
              {securityEvents.map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="font-mono font-semibold text-[#0B1D33]">
                      {ev.eventType} ·{' '}
                      <span
                        className={
                          ev.outcome === 'blocked'
                            ? 'text-red-700'
                            : ev.outcome === 'failure'
                            ? 'text-amber-700'
                            : 'text-[#3E8B09]'
                        }
                      >
                        {ev.outcome.toUpperCase()}
                      </span>
                    </p>
                    <p className="mt-0.5 text-slate-600">{ev.detail}</p>
                  </div>
                  <div className="text-right font-mono text-[11px] text-slate-500">
                    <p>{ev.ipAddress}</p>
                    <p>{new Date(ev.createdAt).toLocaleString()}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
