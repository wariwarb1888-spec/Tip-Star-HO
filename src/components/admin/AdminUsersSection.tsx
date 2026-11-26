import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Search,
  ShieldAlert,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useAuth } from '../../lib/authContext';
import type { AdminUserDetailResponse, AdminUserListItem } from '../../types/tipstars';

interface AdminUsersSectionProps {
  canSuspend: boolean;
  canVerify: boolean;
  onStatusMessage: (msg: string) => void;
}

export function AdminUsersSection({
  canSuspend,
  canVerify,
  onStatusMessage,
}: AdminUsersSectionProps) {
  const { authFetch } = useAuth();
  const [users, setUsers] = useState<AdminUserListItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [accountType, setAccountType] = useState('all');
  const [status, setStatus] = useState('all');
  const [verified, setVerified] = useState('all');
  const [loading, setLoading] = useState(true);

  const [selectedDetail, setSelectedDetail] = useState<AdminUserDetailResponse | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '12',
        accountType,
        status,
        verified,
      });
      if (q.trim()) params.set('q', q.trim());
      const res = await authFetch(`/api/admin/portal/users?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          users: AdminUserListItem[];
          pagination: { page: number; totalPages: number; total: number };
        };
        setUsers(data.users || []);
        setTotalPages(data.pagination?.totalPages || 1);
        setTotal(data.pagination?.total || 0);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, page, accountType, status, verified, q]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const inspectUser = async (userId: string) => {
    const res = await authFetch(`/api/admin/portal/users/${encodeURIComponent(userId)}`);
    if (res.ok) {
      const detail = (await res.json()) as AdminUserDetailResponse;
      setSelectedDetail(detail);
      setSuspendReason('');
    }
  };

  const handleSuspend = async (userId: string) => {
    if (suspendReason.trim().length < 5) {
      onStatusMessage('Enter a suspension reason (at least 5 characters).');
      return;
    }
    setActionBusy(true);
    try {
      const res = await authFetch(`/api/admin/portal/users/${encodeURIComponent(userId)}/suspend`, {
        method: 'POST',
        body: JSON.stringify({ reason: suspendReason.trim() }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        onStatusMessage(json.error || 'Could not suspend account.');
      } else {
        onStatusMessage('Account suspended, active sessions revoked, and logged to audit trail.');
        setSuspendReason('');
        await loadUsers();
        await inspectUser(userId);
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleRestore = async (userId: string) => {
    setActionBusy(true);
    try {
      const res = await authFetch(`/api/admin/portal/users/${encodeURIComponent(userId)}/restore`, {
        method: 'POST',
        body: JSON.stringify({ note: 'Restored by administrator review' }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        onStatusMessage(json.error || 'Could not restore account.');
      } else {
        onStatusMessage('Account restored to active status and logged to audit trail.');
        await loadUsers();
        await inspectUser(userId);
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleEmailVerified = async (userId: string, nextVerified: boolean) => {
    setActionBusy(true);
    try {
      const res = await authFetch(
        `/api/admin/portal/users/${encodeURIComponent(userId)}/verification`,
        {
          method: 'PATCH',
          body: JSON.stringify({ emailVerified: nextVerified }),
        }
      );
      if (res.ok) {
        onStatusMessage(`Email verification updated to ${nextVerified ? 'verified' : 'unverified'}.`);
        await loadUsers();
        await inspectUser(userId);
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleOrgVerified = async (userId: string, orgId: string, nextVerified: boolean) => {
    setActionBusy(true);
    try {
      const res = await authFetch(
        `/api/admin/portal/users/${encodeURIComponent(userId)}/verification`,
        {
          method: 'PATCH',
          body: JSON.stringify({ organisationId: orgId, orgVerified: nextVerified }),
        }
      );
      if (res.ok) {
        onStatusMessage(`Organisation verification updated.`);
        await inspectUser(userId);
      }
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Search & Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Search by name, @username, or country..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-[#0B1D33] focus:border-[#0B1D33] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by account type"
            value={accountType}
            onChange={(e) => {
              setPage(1);
              setAccountType(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
          >
            <option value="all">All Account Types</option>
            <option value="supporter">Supporter</option>
            <option value="creator">Creator</option>
            <option value="organisation">Organisation</option>
            <option value="administrator">Administrator</option>
          </select>

          <select
            aria-label="Filter by account status"
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deletion_requested">Deletion Requested</option>
          </select>

          <select
            aria-label="Filter by email verification"
            value={verified}
            onChange={(e) => {
              setPage(1);
              setVerified(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
          >
            <option value="all">All Verification</option>
            <option value="verified">Email Verified</option>
            <option value="unverified">Unverified</option>
          </select>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Accounts Table */}
        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-bold text-[#0B1D33]">
              Registered Accounts ({total})
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              Page {page} of {totalPages}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">User</th>
                  <th className="px-4 py-2.5 font-semibold">Role</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Verified</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Loading accounts...
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No matching accounts found.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-[#0B1D33]">{u.fullName}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          @{u.username} · {u.emailMasked}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 capitalize text-slate-700">
                        {u.accountType}
                        {u.adminRole ? ` (${u.adminRole})` : ''}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`font-semibold capitalize ${
                            u.accountStatus === 'suspended'
                              ? 'text-red-700'
                              : u.accountStatus === 'deletion_requested'
                              ? 'text-amber-700'
                              : 'text-[#3E8B09]'
                          }`}
                        >
                          {u.accountStatus.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">
                        {u.emailVerified ? 'Email' : 'Pending'}
                        {u.mfaEnabled ? ' · MFA' : ''}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void inspectUser(u.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Eye className="h-3 w-3" aria-hidden="true" />
                          Inspect
                        </button>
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

        {/* Account Detail & Actions Panel */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          {selectedDetail ? (
            <div className="space-y-5 text-xs">
              <div className="border-b border-slate-200 pb-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#3E8B09]">
                  Restricted Account Inspection
                </p>
                <h3 className="mt-1 text-base font-bold text-[#0B1D33]">
                  {selectedDetail.user.fullName}
                </h3>
                <p className="mt-0.5 font-mono text-slate-600">
                  @{selectedDetail.user.username} · {selectedDetail.user.emailMasked}
                </p>
                <p className="mt-1 text-slate-500">
                  Country: {selectedDetail.user.country} · Security Events:{' '}
                  <span className="font-mono tabular-nums">
                    {selectedDetail.recentSecurityEventsCount}
                  </span>
                </p>
                {selectedDetail.user.suspensionReason && (
                  <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
                    Suspension reason: {selectedDetail.user.suspensionReason}
                  </p>
                )}
              </div>

              {canVerify && (
                <div className="space-y-2 border-b border-slate-200 pb-4">
                  <p className="font-semibold text-[#0B1D33]">Verification Controls</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        void handleToggleEmailVerified(
                          selectedDetail.user.id,
                          !selectedDetail.user.emailVerified
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                    >
                      <UserCheck className="h-3.5 w-3.5 text-[#3E8B09]" aria-hidden="true" />
                      {selectedDetail.user.emailVerified
                        ? 'Mark Email Unverified'
                        : 'Mark Email Verified'}
                    </button>
                  </div>

                  {selectedDetail.organisations.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {selectedDetail.organisations.map((org) => (
                        <div
                          key={org.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                        >
                          <span>
                            {org.name} ({org.memberRole})
                          </span>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              void handleToggleOrgVerified(
                                selectedDetail.user.id,
                                org.id,
                                !org.isVerified
                              )
                            }
                            className="font-semibold text-[#0B1D33] hover:underline cursor-pointer"
                          >
                            {org.isVerified ? 'Verified (Revoke)' : 'Verify Org'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {canSuspend && (
                <div className="space-y-3 border-b border-slate-200 pb-4">
                  <p className="font-semibold text-[#0B1D33]">Account Suspension Controls</p>
                  {selectedDetail.user.accountStatus === 'suspended' ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleRestore(selectedDetail.user.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#3E8B09] px-4 py-2 font-semibold text-white hover:bg-[#327307] cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Restore Account
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={suspendReason}
                        onChange={(e) => setSuspendReason(e.target.value)}
                        placeholder="Mandatory suspension reason (e.g. Policy violation)..."
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-[#0B1D33]"
                      />
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleSuspend(selectedDetail.user.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-800 cursor-pointer"
                      >
                        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                        Suspend Account &amp; Revoke Sessions
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div>
                <p className="font-semibold text-[#0B1D33]">
                  Moderation Reports ({selectedDetail.reportsAgainstUser.length})
                </p>
                {selectedDetail.reportsAgainstUser.length > 0 ? (
                  <div className="mt-2 space-y-2">
                    {selectedDetail.reportsAgainstUser.map((rep) => (
                      <div
                        key={rep.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                      >
                        <p className="font-semibold text-[#0B1D33]">
                          {rep.reason} · <span className="uppercase">{rep.status}</span>
                        </p>
                        <p className="mt-0.5 text-slate-600">{rep.details}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-slate-500">No moderation reports linked to this account.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-64 flex-col items-center justify-center text-center">
              <ShieldAlert className="h-6 w-6 text-slate-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-[#0B1D33]">Select an account</p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Inspect verification status, linked organisations, reports, or suspend/restore
                access. Full private emails and payment credentials remain restricted.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
