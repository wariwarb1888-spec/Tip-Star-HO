import React, { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Building2,
  CheckCircle2,
  ExternalLink,
  Flag,
  FolderKanban,
  Layers,
  Lock,
  Plus,
  Receipt,
  Repeat,
  Scale,
  Shield,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import { useCategories } from '../lib/categories';
import { formatMinorCurrency } from '../lib/currency';
import { ImageUploadField } from '../components/ImageUploadField';
import { EmptyState } from '../components/EmptyState';
import type {
  CreatorBalanceRecord,
  CreatorNotification,
  CreatorProfile,
  CurrencyCode,
  DisputeRecord,
  LedgerTransactionRecord,
  ModerationReport,
  OrganisationMemberInfo,
  OrganisationWorkspace,
  PaymentIntentRecord,
  PayoutAccountRecord,
  PlatformFinancialConfig,
  ProviderCapability,
  ProviderEventLog,
  ReconciliationSummary,
  RecurringMandateRecord,
  SecurityEventRecord,
  TipReceipt,
  WithdrawalRequestRecord,
} from '../types/tipstars';

interface AdminUserRow {
  id: string;
  fullName: string;
  username: string;
  email: string;
  country: string;
  accountType: string;
  adminPermissions: string[];
  emailVerified: boolean;
  mfaEnabled: boolean;
  accountStatus: string;
}

export function RoleWorkspacesPage() {
  const { user, creator, organisations, authFetch, refreshSession } = useAuth();
  const { categories, reload: reloadCategories } = useCategories(true);

  const [financials, setFinancials] = useState<{
    payoutStatus?: string;
    payoutPhaseNotice?: string;
    availableBalanceCents?: number;
    balances?: CreatorBalanceRecord[];
    ledgerTransactions?: LedgerTransactionRecord[];
    receivedTips?: PaymentIntentRecord[];
    notifications?: CreatorNotification[];
    disputes?: DisputeRecord[];
  } | null>(null);
  const [rbacProbeResult, setRbacProbeResult] = useState<string | null>(null);

  // Supporter Receipts & Recurring Mandates State
  const [supporterReceipts, setSupporterReceipts] = useState<TipReceipt[]>([]);
  const [subscriptions, setSubscriptions] = useState<RecurringMandateRecord[]>([]);
  const [supporterFeedback, setSupporterFeedback] = useState<string | null>(null);

  // Organisation Workspace State
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [activeOrg, setActiveOrg] = useState<OrganisationWorkspace | null>(null);
  const [orgMembers, setOrgMembers] = useState<OrganisationMemberInfo[]>([]);
  const [orgName, setOrgName] = useState('');
  const [orgCountry, setOrgCountry] = useState('');
  const [orgCategory, setOrgCategory] = useState('community-development');
  const [orgWebsite, setOrgWebsite] = useState('');
  const [orgDescription, setOrgDescription] = useState('');
  const [orgAvatarUrl, setOrgAvatarUrl] = useState('');
  const [orgCoverUrl, setOrgCoverUrl] = useState('');
  const [orgFeedback, setOrgFeedback] = useState<string | null>(null);
  const [savingOrg, setSavingOrg] = useState(false);

  const [newMemberIdentifier, setNewMemberIdentifier] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<'member' | 'manager'>('member');
  const [memberFeedback, setMemberFeedback] = useState<string | null>(null);

  const [showCreateOrg, setShowCreateOrg] = useState(false);
  const [createOrgName, setCreateOrgName] = useState('');
  const [createOrgCountry, setCreateOrgCountry] = useState('');
  const [createOrgDesc, setCreateOrgDesc] = useState('');

  // Administrator State
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRecord[]>([]);
  const [adminCreators, setAdminCreators] = useState<CreatorProfile[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});

  // Admin Financial State
  const [adminFinOverview, setAdminFinOverview] = useState<{
    config: PlatformFinancialConfig;
    providers: ProviderCapability[];
    recentIntents: PaymentIntentRecord[];
    disputes: DisputeRecord[];
    providerEventLogs: ProviderEventLog[];
    ledgerTransactions: LedgerTransactionRecord[];
    platformRevenueByCurrency: Array<{ currency: CurrencyCode; commissionMinor: number }>;
  } | null>(null);
  const [reconciliation, setReconciliation] = useState<ReconciliationSummary | null>(null);
  const [adminPayoutAccounts, setAdminPayoutAccounts] = useState<PayoutAccountRecord[]>([]);
  const [adminWithdrawals, setAdminWithdrawals] = useState<WithdrawalRequestRecord[]>([]);
  const [commissionBpsInput, setCommissionBpsInput] = useState<number>(500);
  const [taxBpsInput, setTaxBpsInput] = useState<number>(0);
  const [holdPendingInput, setHoldPendingInput] = useState<boolean>(false);
  const [requirePayoutApprovalInput, setRequirePayoutApprovalInput] = useState<boolean>(true);
  const [adminFinFeedback, setAdminFinFeedback] = useState<string | null>(null);

  // Admin Category Creation State
  const [newCatName, setNewCatName] = useState('');
  const [newCatShort, setNewCatShort] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [catFeedback, setCatFeedback] = useState<string | null>(null);

  useEffect(() => {
    applyPageSeo({
      title: 'Role Workspace – TIPSTARS',
      description: 'Server-enforced role workspace for Supporter, Creator, Organisation, and Administrator accounts.',
      path: '/workspace',
    });
  }, []);

  const loadAdminData = useCallback(async () => {
    if (!user || user.accountType !== 'administrator') return;

    if (user.adminPermissions.includes('users:read')) {
      authFetch('/api/admin/users')
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((d: { users?: AdminUserRow[] }) => setAdminUsers(d.users || []))
        .catch(() => {});
    }
    if (user.adminPermissions.includes('security_logs:read')) {
      authFetch('/api/admin/security-events')
        .then((r) => (r.ok ? r.json() : { events: [] }))
        .then((d: { events?: SecurityEventRecord[] }) => setSecurityEvents(d.events || []))
        .catch(() => {});
    }
    if (
      user.adminPermissions.includes('users:read') ||
      user.adminPermissions.includes('users:manage') ||
      user.adminPermissions.includes('compliance:manage')
    ) {
      authFetch('/api/admin/creators')
        .then((r) => (r.ok ? r.json() : { creators: [] }))
        .then((d: { creators?: CreatorProfile[] }) => setAdminCreators(d.creators || []))
        .catch(() => {});
    }
    if (user.adminPermissions.includes('compliance:manage')) {
      authFetch('/api/admin/reports')
        .then((r) => (r.ok ? r.json() : { reports: [] }))
        .then((d: { reports?: ModerationReport[] }) => setReports(d.reports || []))
        .catch(() => {});
    }
    if (user.adminPermissions.includes('categories:manage')) {
      void reloadCategories(authFetch);
    }
    if (user.adminPermissions.includes('creators:financials')) {
      authFetch('/api/admin/financials/overview')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d) {
            setAdminFinOverview(d);
            setCommissionBpsInput(d.config.commissionBps);
            setTaxBpsInput(d.config.taxBps);
            setHoldPendingInput(d.config.holdNewTipsPending);
            setRequirePayoutApprovalInput(Boolean(d.config.requireAdminPayoutApproval ?? true));
          }
        })
        .catch(() => {});
      authFetch('/api/admin/financials/reconciliation')
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { reconciliation?: ReconciliationSummary } | null) => {
          if (d?.reconciliation) setReconciliation(d.reconciliation);
        })
        .catch(() => {});
      authFetch('/api/admin/withdrawals')
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            d: {
              payoutAccounts?: PayoutAccountRecord[];
              withdrawals?: WithdrawalRequestRecord[];
            } | null
          ) => {
            if (d) {
              setAdminPayoutAccounts(d.payoutAccounts || []);
              setAdminWithdrawals(d.withdrawals || []);
            }
          }
        )
        .catch(() => {});
    }
  }, [user, authFetch, reloadCategories]);

  const loadSupporterTipData = useCallback(async () => {
    if (!user) return;
    const [histRes, subRes] = await Promise.all([
      authFetch('/api/tips/my-history'),
      authFetch('/api/tips/subscriptions'),
    ]);
    if (histRes.ok) {
      const d = (await histRes.json()) as { receipts?: TipReceipt[] };
      setSupporterReceipts(d.receipts || []);
    }
    if (subRes.ok) {
      const d = (await subRes.json()) as { subscriptions?: RecurringMandateRecord[] };
      setSubscriptions(d.subscriptions || []);
    }
  }, [user, authFetch]);

  useEffect(() => {
    if (!user) return;

    if (user.accountType === 'supporter') {
      void loadSupporterTipData();
    }

    if (user.accountType === 'creator') {
      authFetch('/api/creator/financials')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setFinancials(d))
        .catch(() => {});
    }

    if (user.accountType === 'administrator') {
      void loadAdminData();
    }
  }, [user, authFetch, loadAdminData, loadSupporterTipData]);

  useEffect(() => {
    if (organisations.length > 0 && !selectedOrgId) {
      setSelectedOrgId(organisations[0].id);
    }
  }, [organisations, selectedOrgId]);

  const loadOrgDetail = useCallback(
    async (orgId: string) => {
      if (!orgId) return;
      try {
        const res = await authFetch(`/api/org/${encodeURIComponent(orgId)}`);
        if (res.ok) {
          const data = (await res.json()) as {
            organisation: OrganisationWorkspace;
            members: OrganisationMemberInfo[];
          };
          setActiveOrg(data.organisation);
          setOrgMembers(data.members || []);
          setOrgName(data.organisation.name);
          setOrgCountry(data.organisation.country);
          setOrgCategory(data.organisation.category || 'community-development');
          setOrgWebsite(data.organisation.website || '');
          setOrgDescription(data.organisation.description || '');
          setOrgAvatarUrl(data.organisation.avatarUrl || '');
          setOrgCoverUrl(data.organisation.coverImageUrl || '');
        }
      } catch {
        // Ignore transient network errors
      }
    },
    [authFetch]
  );

  useEffect(() => {
    if (selectedOrgId && (user?.accountType === 'organisation' || user?.accountType === 'administrator')) {
      void loadOrgDetail(selectedOrgId);
    }
  }, [selectedOrgId, user?.accountType, loadOrgDetail]);

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<Lock className="h-6 w-6" aria-hidden="true" />}
          title="Sign in to access your Workspace"
          description="Role workspaces are server-enforced based on your authenticated account type."
          primaryAction={{ label: 'Login', to: '/login' }}
          secondaryAction={{ label: 'Join TIPSTARS', to: '/join' }}
        />
      </div>
    );
  }

  const testRestrictedEndpoint = async (endpoint: string) => {
    const res = await authFetch(endpoint);
    const data = (await res.json()) as { error?: string };
    setRbacProbeResult(`${endpoint} -> HTTP ${res.status}: ${data.error || 'Allowed'}`);
  };

  const handleUpdateSubscription = async (
    id: string,
    status: 'active' | 'paused' | 'cancelled'
  ) => {
    setSupporterFeedback(null);
    const res = await authFetch(`/api/tips/subscriptions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setSupporterFeedback(`Subscription status updated to ${status}.`);
      await loadSupporterTipData();
    }
  };

  const handleRenewTestSubscription = async (id: string) => {
    setSupporterFeedback(null);
    const res = await authFetch(`/api/tips/subscriptions/${encodeURIComponent(id)}/renew-test`, {
      method: 'POST',
    });
    const json = (await res.json()) as { detail?: string; error?: string };
    if (!res.ok) {
      setSupporterFeedback(json.error || 'Unable to renew test subscription.');
    } else {
      setSupporterFeedback(json.detail || 'Test recurring charge posted to ledger.');
      await loadSupporterTipData();
    }
  };

  const handleMarkCreatorNotificationRead = async (id: string) => {
    const res = await authFetch(`/api/creators/me/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
    if (res.ok) {
      setFinancials((prev) =>
        prev
          ? {
              ...prev,
              notifications: (prev.notifications || []).map((n) =>
                n.id === id ? { ...n, isRead: true } : n
              ),
            }
          : prev
      );
    }
  };

  const handleSaveFinancialConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminFinFeedback(null);
    const res = await authFetch('/api/admin/financials/config', {
      method: 'PATCH',
      body: JSON.stringify({
        commissionBps: commissionBpsInput,
        taxBps: taxBpsInput,
        holdNewTipsPending: holdPendingInput,
        requireAdminPayoutApproval: requirePayoutApprovalInput,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminFinFeedback(json.error || 'Unable to update financial config.');
    } else {
      setAdminFinFeedback('Platform commission & ledger policy updated.');
      void loadAdminData();
    }
  };

  const handleAdminVerifyPayoutAccount = async (accountId: string, status: 'verified' | 'rejected') => {
    setAdminFinFeedback(null);
    const res = await authFetch(`/api/admin/payout-accounts/${encodeURIComponent(accountId)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminFinFeedback(json.error || 'Unable to update payout account status.');
    } else {
      setAdminFinFeedback(`Payout account ${status}.`);
      void loadAdminData();
    }
  };

  const handleAdminApproveWithdrawal = async (withdrawalId: string, action: 'approve' | 'reject') => {
    setAdminFinFeedback(null);
    const res = await authFetch(`/api/admin/withdrawals/${encodeURIComponent(withdrawalId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        action,
        reason: action === 'reject' ? 'Rejected by administrator review' : undefined,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminFinFeedback(json.error || 'Unable to process withdrawal approval.');
    } else {
      setAdminFinFeedback(`Withdrawal ${action === 'approve' ? 'approved and queued for payout' : 'rejected and funds restored'}.`);
      void loadAdminData();
    }
  };

  const handleAdminSimulatePayout = async (withdrawalId: string, outcome: 'paid' | 'failed') => {
    setAdminFinFeedback(null);
    const res = await authFetch(
      `/api/admin/withdrawals/${encodeURIComponent(withdrawalId)}/simulate-payout`,
      {
        method: 'POST',
        body: JSON.stringify({
          outcome,
          failureReason:
            outcome === 'failed'
              ? 'Simulated destination bank rejection (TEST)'
              : undefined,
        }),
      }
    );
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminFinFeedback(json.error || 'Unable to simulate payout outcome.');
    } else {
      setAdminFinFeedback(
        outcome === 'paid'
          ? 'TEST payout marked Paid and recorded on ledger.'
          : 'TEST payout failed and held funds reversed back to Available balance.'
      );
      void loadAdminData();
    }
  };

  const handleRunReconciliation = async () => {
    const res = await authFetch('/api/admin/financials/reconciliation');
    if (res.ok) {
      const json = (await res.json()) as { reconciliation: ReconciliationSummary };
      setReconciliation(json.reconciliation);
      setAdminFinFeedback(
        json.reconciliation.allBalanced
          ? 'Reconciliation passed: all ledger entries and creator balances match.'
          : 'Reconciliation mismatch detected!'
      );
    }
  };

  const handleAdminRefund = async (intentId: string) => {
    setAdminFinFeedback(null);
    const res = await authFetch('/api/admin/financials/refunds', {
      method: 'POST',
      body: JSON.stringify({ intentId, reason: 'Administrative refund reversal' }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminFinFeedback(json.error || 'Refund failed.');
    } else {
      setAdminFinFeedback('Refund reversal posted to double-entry ledger.');
      void loadAdminData();
    }
  };

  const handleAdminOpenDispute = async (intentId: string) => {
    setAdminFinFeedback(null);
    const res = await authFetch('/api/admin/financials/disputes', {
      method: 'POST',
      body: JSON.stringify({ intentId, reason: 'Supporter chargeback inquiry (TEST)' }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminFinFeedback(json.error || 'Could not open dispute.');
    } else {
      setAdminFinFeedback('Dispute opened and creator funds moved to reserved balance.');
      void loadAdminData();
    }
  };

  const handleAdminResolveDispute = async (disputeId: string, outcome: 'won' | 'lost') => {
    setAdminFinFeedback(null);
    const res = await authFetch(`/api/admin/financials/disputes/${encodeURIComponent(disputeId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ outcome, resolutionNotes: `Resolved ${outcome} by administrator` }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminFinFeedback(json.error || 'Could not resolve dispute.');
    } else {
      setAdminFinFeedback(`Dispute resolved as ${outcome}.`);
      void loadAdminData();
    }
  };

  const handleSaveOrgProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setSavingOrg(true);
    setOrgFeedback(null);
    try {
      const res = await authFetch(`/api/org/${encodeURIComponent(activeOrg.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: orgName,
          country: orgCountry,
          category: orgCategory,
          website: orgWebsite,
          description: orgDescription,
          avatarUrl: orgAvatarUrl,
          coverImageUrl: orgCoverUrl,
        }),
      });
      const json = (await res.json()) as { organisation?: OrganisationWorkspace; error?: string };
      if (!res.ok) {
        setOrgFeedback(json.error || 'Could not update organisation profile.');
      } else {
        setOrgFeedback('Organisation profile updated.');
        await refreshSession();
        await loadOrgDetail(activeOrg.id);
      }
    } finally {
      setSavingOrg(false);
    }
  };

  const handleAddOrgMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !newMemberIdentifier.trim()) return;
    setMemberFeedback(null);
    const res = await authFetch(`/api/org/${encodeURIComponent(activeOrg.id)}/members`, {
      method: 'POST',
      body: JSON.stringify({ identifier: newMemberIdentifier.trim(), memberRole: newMemberRole }),
    });
    const json = (await res.json()) as { members?: OrganisationMemberInfo[]; error?: string };
    if (!res.ok) {
      setMemberFeedback(json.error || 'Could not assign team member.');
    } else {
      setOrgMembers(json.members || []);
      setNewMemberIdentifier('');
      setMemberFeedback('Team member assigned to organisation.');
    }
  };

  const handleRemoveOrgMember = async (memberUserId: string) => {
    if (!activeOrg) return;
    setMemberFeedback(null);
    const res = await authFetch(
      `/api/org/${encodeURIComponent(activeOrg.id)}/members/${encodeURIComponent(memberUserId)}`,
      { method: 'DELETE' }
    );
    const json = (await res.json()) as { members?: OrganisationMemberInfo[]; error?: string };
    if (!res.ok) {
      setMemberFeedback(json.error || 'Could not remove team member.');
    } else {
      setOrgMembers(json.members || []);
      setMemberFeedback('Team member removed.');
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrgFeedback(null);
    const res = await authFetch('/api/org', {
      method: 'POST',
      body: JSON.stringify({
        name: createOrgName,
        country: createOrgCountry || user.country,
        description: createOrgDesc,
      }),
    });
    const json = (await res.json()) as { organisation?: OrganisationWorkspace; error?: string };
    if (!res.ok || !json.organisation) {
      setOrgFeedback(json.error || 'Could not create organisation profile.');
    } else {
      setCreateOrgName('');
      setCreateOrgCountry('');
      setCreateOrgDesc('');
      setShowCreateOrg(false);
      await refreshSession();
      setSelectedOrgId(json.organisation.id);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setCatFeedback(null);
    const res = await authFetch('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({
        name: newCatName,
        shortLabel: newCatShort || newCatName,
        description: newCatDesc,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setCatFeedback(json.error || 'Could not create category.');
    } else {
      setNewCatName('');
      setNewCatShort('');
      setNewCatDesc('');
      setCatFeedback('Category created.');
      await reloadCategories(authFetch);
    }
  };

  const handleToggleCategoryActive = async (catId: string, nextActive: boolean) => {
    await authFetch(`/api/admin/categories/${encodeURIComponent(catId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: nextActive }),
    });
    await reloadCategories(authFetch);
  };

  const handleDeleteCategory = async (catId: string) => {
    const res = await authFetch(`/api/admin/categories/${encodeURIComponent(catId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await reloadCategories(authFetch);
    }
  };

  const handleToggleCreatorFlag = async (
    username: string,
    patch: { isFeatured?: boolean; isTrending?: boolean }
  ) => {
    const res = await authFetch(`/api/admin/creators/${encodeURIComponent(username)}/feature`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const json = (await res.json()) as { creator: CreatorProfile };
      setAdminCreators((prev) =>
        prev.map((c) => (c.username === username ? json.creator : c))
      );
    }
  };

  const handleModerationUpdate = async (
    reportId: string,
    status: ModerationReport['status'],
    hideTarget?: boolean
  ) => {
    const res = await authFetch(`/api/admin/reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        resolutionNotes: reportNotes[reportId] || undefined,
        hideTarget,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { report: ModerationReport };
      setReports((prev) => prev.map((r) => (r.id === reportId ? json.report : r)));
      if (typeof hideTarget === 'boolean') {
        void loadAdminData();
      }
    }
  };

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <p className="text-xs font-semibold capitalize text-[#3E8B09]">
          {user.accountType} Workspace
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold text-[#0B1D33]">
          Welcome, {user.fullName}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Access is enforced server-side for your account role ({user.accountType}).
        </p>

        {/* Supporter Workspace */}
        {user.accountType === 'supporter' && (
          <div className="mt-8 space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-xl">
                  <h2 className="text-lg font-bold text-[#0B1D33]">Supporter Account</h2>
                  <p className="mt-2 text-sm text-slate-600">
                    You can browse creators, explore projects, manage your privacy and notification
                    settings, and export your account data. Ready to share your own work? Launch
                    Creator Onboarding to claim your public handle.
                  </p>
                </div>
                <Link
                  to="/creator-onboarding"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#3E8B09] px-4 py-2 text-xs font-semibold text-white hover:bg-[#327307]"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Become a Creator
                </Link>
              </div>
              <div className="mt-6 flex flex-wrap gap-3 border-t border-slate-200 pt-5">
                <button
                  type="button"
                  onClick={() => void testRestrictedEndpoint('/api/creator/financials')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                >
                  Verify Financial Route Isolation
                </button>
                <button
                  type="button"
                  onClick={() => void testRestrictedEndpoint('/api/admin/users')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                >
                  Verify Admin Route Isolation
                </button>
              </div>
              {rbacProbeResult && (
                <p className="mt-4 rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-[#0B1D33]">
                  {rbacProbeResult}
                </p>
              )}
            </div>

            {supporterFeedback && (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-[#0B1D33]">
                {supporterFeedback}
              </p>
            )}

            {/* Supporter Recurring Monthly Mandates */}
            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center gap-2">
                <Repeat className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-[#0B1D33]">Recurring Support Mandates</h2>
              </div>
              {subscriptions.length > 0 ? (
                <div className="mt-4 space-y-3">
                  {subscriptions.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#0B1D33]">
                          @{sub.creatorUsername} ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatMinorCurrency(sub.grossAmountMinor, sub.currency)}
                          </span>{' '}
                          / month {sub.isTest ? '· TEST' : ''}
                        </p>
                        <p className="mt-0.5 text-slate-600">
                          Status: <span className="capitalize font-medium">{sub.status}</span> · Next
                          billing: {new Date(sub.nextBillingAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {sub.status === 'active' && sub.isTest && (
                          <button
                            type="button"
                            onClick={() => void handleRenewTestSubscription(sub.id)}
                            className="rounded-lg bg-[#3E8B09] px-3 py-1.5 font-semibold text-white hover:bg-[#327307] cursor-pointer"
                          >
                            Run Test Renewal
                          </button>
                        )}
                        {sub.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateSubscription(sub.id, 'paused')}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-[#0B1D33] cursor-pointer"
                          >
                            Pause
                          </button>
                        )}
                        {sub.status === 'paused' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateSubscription(sub.id, 'active')}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-[#0B1D33] cursor-pointer"
                          >
                            Resume
                          </button>
                        )}
                        {sub.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateSubscription(sub.id, 'cancelled')}
                            className="rounded-lg border border-red-200 bg-white px-3 py-1.5 font-medium text-red-700 cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-600">
                  No recurring monthly support mandates yet. Select Monthly when sending a tip on any
                  creator profile.
                </p>
              )}
            </section>

            {/* Supporter Tip Receipts */}
            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-[#0B1D33]">My Tip Receipts</h2>
              </div>
              {supporterReceipts.length > 0 ? (
                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Receipt</th>
                        <th className="px-4 py-3 font-semibold">Recipient</th>
                        <th className="px-4 py-3 font-semibold">Gross</th>
                        <th className="px-4 py-3 font-semibold">Creator Net</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Issued</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {supporterReceipts.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-2.5 font-mono text-[#0B1D33]">
                            {r.receiptNumber} {r.isTest ? '· TEST' : ''}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-[#0B1D33]">
                            <Link to={`/@${r.creatorUsername}`} className="hover:underline">
                              {r.creatorDisplayName}
                            </Link>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums">
                            {formatMinorCurrency(r.grossAmountMinor, r.currency)}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-[#3E8B09]">
                            {formatMinorCurrency(r.creatorNetMinor, r.currency)}
                          </td>
                          <td className="px-4 py-2.5 capitalize">{r.status}</td>
                          <td className="px-4 py-2.5 tabular-nums text-slate-500">
                            {new Date(r.issuedAt).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-600">
                  No tip receipts yet. Discover creators to send your first tip.
                </p>
              )}
            </section>
          </div>
        )}

        {/* Creator Workspace */}
        {user.accountType === 'creator' && (
          <div className="mt-8 space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-[#3E8B09]">
                    <FolderKanban className="h-5 w-5" aria-hidden="true" />
                    <h2 className="text-lg font-bold text-[#0B1D33]">
                      Creator Ecosystem &amp; Publishing
                    </h2>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Manage your public profile, publish or archive builds, upload project media,
                    and view supporter activity.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <Link
                    to="/studio"
                    className="rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A]"
                  >
                    Open Creator Studio
                  </Link>
                  <Link
                    to="/creator-onboarding"
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
                  >
                    {creator ? 'Creator Profile Setup' : 'Complete Onboarding'}
                  </Link>
                  <Link
                    to={`/@${user.username}`}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
                  >
                    View /@{user.username}
                  </Link>
                </div>
              </div>
            </div>

            <div className="space-y-6 rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-[#0B1D33]">
                    Creator Financial Management &amp; Double-Entry Ledger
                  </h2>
                </div>
                <span className="font-mono text-xs font-semibold text-amber-800">
                  TEST LEDGER ACTIVE
                </span>
              </div>

              {financials ? (
                <>
                  <p className="text-xs text-slate-600">{financials.payoutPhaseNotice}</p>

                  {/* Currency Balances */}
                  {financials.balances && financials.balances.length > 0 ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {financials.balances.map((bal) => (
                        <div
                          key={bal.currency}
                          className="rounded-xl border border-slate-200 bg-white p-4 text-xs"
                        >
                          <p className="font-bold text-[#0B1D33]">{bal.currency} Earnings Ledger</p>
                          <div className="mt-3 grid grid-cols-2 gap-3">
                            <div>
                              <p className="text-slate-500">Available</p>
                              <p className="font-mono text-sm font-bold tabular-nums text-[#3E8B09]">
                                {formatMinorCurrency(bal.availableMinor, bal.currency)}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">Pending</p>
                              <p className="font-mono text-sm font-semibold tabular-nums text-[#0B1D33]">
                                {formatMinorCurrency(bal.pendingMinor, bal.currency)}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">Reserved (Disputes)</p>
                              <p className="font-mono text-sm font-semibold tabular-nums text-amber-800">
                                {formatMinorCurrency(bal.reservedMinor, bal.currency)}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">Withdrawn</p>
                              <p className="font-mono text-sm font-semibold tabular-nums text-slate-700">
                                {formatMinorCurrency(bal.withdrawnMinor, bal.currency)}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
                      No settled tip balances yet. Verified tips will post to your currency ledger
                      automatically.
                    </p>
                  )}

                  {/* Notifications */}
                  {financials.notifications && financials.notifications.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1D33]">
                        <Bell className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
                        Recent Financial Notifications
                      </div>
                      {financials.notifications.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[#0B1D33]">{n.title}</p>
                            <p className="text-slate-600">{n.message}</p>
                          </div>
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => void handleMarkCreatorNotificationRead(n.id)}
                              className="font-semibold text-[#3E8B09] hover:underline cursor-pointer"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Received Tips */}
                  {financials.receivedTips && financials.receivedTips.length > 0 && (
                    <div>
                      <h3 className="text-xs font-bold text-[#0B1D33]">Received Tips</h3>
                      <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-3 py-2.5 font-semibold">Reference</th>
                              <th className="px-3 py-2.5 font-semibold">Supporter</th>
                              <th className="px-3 py-2.5 font-semibold">Gross</th>
                              <th className="px-3 py-2.5 font-semibold">Net Credited</th>
                              <th className="px-3 py-2.5 font-semibold">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {financials.receivedTips.map((tip) => (
                              <tr key={tip.id}>
                                <td className="px-3 py-2.5 font-mono text-[#0B1D33]">
                                  {tip.transactionRef} {tip.isTest ? '· TEST' : ''}
                                </td>
                                <td className="px-3 py-2.5">
                                  {tip.isAnonymous ? 'Anonymous Supporter' : tip.supporterDisplayName}
                                </td>
                                <td className="px-3 py-2.5 font-mono tabular-nums">
                                  {formatMinorCurrency(tip.grossAmountMinor, tip.currency)}
                                </td>
                                <td className="px-3 py-2.5 font-mono tabular-nums text-[#3E8B09]">
                                  {formatMinorCurrency(tip.creatorNetMinor, tip.currency)}
                                </td>
                                <td className="px-3 py-2.5 capitalize">{tip.status}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Double-Entry Ledger Transactions */}
                  {financials.ledgerTransactions && financials.ledgerTransactions.length > 0 && (
                    <div>
                      <h3 className="text-xs font-bold text-[#0B1D33]">
                        Immutable Double-Entry Ledger Journal
                      </h3>
                      <div className="mt-2 space-y-2">
                        {financials.ledgerTransactions.slice(0, 10).map((tx) => (
                          <div
                            key={tx.id}
                            className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-[#0B1D33]">
                                {tx.reference} · {tx.entryType}
                              </span>
                              <span className="font-mono tabular-nums text-slate-600">
                                DR {formatMinorCurrency(tx.totalDebitMinor, tx.currency)} = CR{' '}
                                {formatMinorCurrency(tx.totalCreditMinor, tx.currency)}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-600">{tx.description}</p>
                            {tx.entries && (
                              <div className="mt-2 grid gap-1 border-t border-slate-100 pt-2 font-mono text-[11px] text-slate-600">
                                {tx.entries.map((line) => (
                                  <div key={line.id} className="flex justify-between">
                                    <span>
                                      {line.direction.toUpperCase()} · {line.accountCode}
                                    </span>
                                    <span className="tabular-nums">
                                      {formatMinorCurrency(line.amountMinor, line.currency)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-3 text-sm text-slate-600">Loading financial workspace...</p>
              )}
            </div>
          </div>
        )}

        {/* Organisation Workspace */}
        {user.accountType === 'organisation' && (
          <div className="mt-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-[#0B1D33]">
                  Authorised Organisation Workspaces
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateOrg((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {showCreateOrg ? 'Cancel' : 'Create Organisation Profile'}
              </button>
            </div>

            {showCreateOrg && (
              <form
                onSubmit={handleCreateOrg}
                className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
              >
                <h3 className="text-base font-bold text-[#0B1D33]">New Verified Organisation</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={createOrgName}
                    onChange={(e) => setCreateOrgName(e.target.value)}
                    placeholder="Organisation name"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                  <input
                    type="text"
                    value={createOrgCountry}
                    onChange={(e) => setCreateOrgCountry(e.target.value)}
                    placeholder={`Country (default: ${user.country})`}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>
                <textarea
                  rows={2}
                  value={createOrgDesc}
                  onChange={(e) => setCreateOrgDesc(e.target.value)}
                  placeholder="Mission and public summary"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#3E8B09] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Create Organisation
                </button>
              </form>
            )}

            {organisations.length > 0 ? (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  {organisations.map((org) => {
                    const selected = selectedOrgId === org.id;
                    return (
                      <button
                        key={org.id}
                        type="button"
                        onClick={() => setSelectedOrgId(org.id)}
                        className={`rounded-xl border p-5 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#0B1D33] bg-slate-50 ring-1 ring-[#0B1D33]'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-bold text-[#0B1D33]">{org.name}</h3>
                          {org.isVerified && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#3E8B09]">
                              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Verified
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-mono text-xs text-slate-500">
                          {org.slug} · {org.country} · Role: {org.memberRole}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {activeOrg && (
                  <div className="grid gap-8 lg:grid-cols-12">
                    {/* Organisation Profile Editor */}
                    <form
                      onSubmit={handleSaveOrgProfile}
                      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-base font-bold text-[#0B1D33]">
                          Organisation Profile ({activeOrg.slug})
                        </h3>
                        {activeOrg.isVerified && (
                          <Link
                            to={`/org/${activeOrg.slug}`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#3E8B09] hover:underline"
                          >
                            View Public Page
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        )}
                      </div>

                      {orgFeedback && (
                        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-[#0B1D33]">
                          {orgFeedback}
                        </p>
                      )}

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-semibold text-[#0B1D33]">Name</label>
                          <input
                            type="text"
                            required
                            value={orgName}
                            onChange={(e) => setOrgName(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#0B1D33]">Country</label>
                          <input
                            type="text"
                            required
                            value={orgCountry}
                            onChange={(e) => setOrgCountry(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#0B1D33]">Category</label>
                          <select
                            value={orgCategory}
                            onChange={(e) => setOrgCategory(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#0B1D33]">Website</label>
                          <input
                            type="url"
                            value={orgWebsite}
                            onChange={(e) => setOrgWebsite(e.target.value)}
                            placeholder="https://..."
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#0B1D33]">
                          Public Description
                        </label>
                        <textarea
                          rows={3}
                          value={orgDescription}
                          onChange={(e) => setOrgDescription(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                        />
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <ImageUploadField
                          label="Organisation Emblem"
                          value={orgAvatarUrl}
                          onChange={setOrgAvatarUrl}
                          aspectClass="h-24 w-24"
                        />
                        <ImageUploadField
                          label="Cover Image"
                          value={orgCoverUrl}
                          onChange={setOrgCoverUrl}
                          aspectClass="h-24 w-full"
                        />
                      </div>

                      {(activeOrg.memberRole === 'owner' || activeOrg.memberRole === 'manager') && (
                        <button
                          type="submit"
                          disabled={savingOrg}
                          className="rounded-lg bg-[#3E8B09] px-5 py-2 text-xs font-semibold text-white hover:bg-[#327307] cursor-pointer"
                        >
                          {savingOrg ? 'Saving...' : 'Save Organisation Profile'}
                        </button>
                      )}
                    </form>

                    {/* Authorised Team Members */}
                    <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6 lg:col-span-5">
                      <div className="flex items-center gap-2">
                        <UserPlus className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
                        <h3 className="text-base font-bold text-[#0B1D33]">
                          Authorised Team Members
                        </h3>
                      </div>

                      {memberFeedback && (
                        <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-[#0B1D33]">
                          {memberFeedback}
                        </p>
                      )}

                      <div className="space-y-2.5">
                        {orgMembers.map((m) => (
                          <div
                            key={m.userId}
                            className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-[#0B1D33]">{m.fullName}</p>
                              <p className="font-mono text-slate-500">
                                @{m.username} · <span className="capitalize">{m.memberRole}</span>
                              </p>
                            </div>
                            {activeOrg.memberRole === 'owner' && m.memberRole !== 'owner' && (
                              <button
                                type="button"
                                onClick={() => void handleRemoveOrgMember(m.userId)}
                                aria-label={`Remove ${m.username}`}
                                className="rounded-lg border border-slate-200 p-1.5 text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      {activeOrg.memberRole === 'owner' && (
                        <form
                          onSubmit={handleAddOrgMember}
                          className="space-y-2.5 border-t border-slate-200 pt-4"
                        >
                          <p className="text-xs font-semibold text-[#0B1D33]">
                            Assign Team Member
                          </p>
                          <input
                            type="text"
                            required
                            value={newMemberIdentifier}
                            onChange={(e) => setNewMemberIdentifier(e.target.value)}
                            placeholder="Username or email"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                          />
                          <div className="flex gap-2">
                            <select
                              value={newMemberRole}
                              onChange={(e) =>
                                setNewMemberRole(e.target.value as 'member' | 'manager')
                              }
                              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                            >
                              <option value="member">Member</option>
                              <option value="manager">Manager</option>
                            </select>
                            <button
                              type="submit"
                              className="flex-1 rounded-lg bg-[#0B1D33] px-3 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                            >
                              Assign Member
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-600">No organisation workspaces assigned.</p>
            )}
          </div>
        )}

        {/* Administrator Workspace */}
        {user.accountType === 'administrator' && (
          <div className="mt-8 space-y-10">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6">
              <div className="flex items-center gap-2">
                <Shield className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-[#0B1D33]">
                  Administrator Permissions
                </h2>
              </div>
              <p className="mt-2 font-mono text-xs text-slate-700">
                Assigned permissions: {user.adminPermissions.join(', ') || 'None'}
              </p>
            </div>

            {/* Category Configuration (categories:manage) */}
            {user.adminPermissions.includes('categories:manage') && (
              <section className="space-y-4">
                <div className="flex items-center gap-2">
                  <Layers className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-[#0B1D33]">Project Categories</h2>
                </div>

                {catFeedback && (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-[#0B1D33]">
                    {catFeedback}
                  </p>
                )}

                <form
                  onSubmit={handleCreateCategory}
                  className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12"
                >
                  <input
                    type="text"
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="New category name"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33] sm:col-span-3"
                  />
                  <input
                    type="text"
                    value={newCatShort}
                    onChange={(e) => setNewCatShort(e.target.value)}
                    placeholder="Short label"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33] sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={newCatDesc}
                    onChange={(e) => setNewCatDesc(e.target.value)}
                    placeholder="Brief description"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33] sm:col-span-5"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0B1D33] px-3 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] sm:col-span-2 cursor-pointer"
                  >
                    Add Category
                  </button>
                </form>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Category</th>
                        <th className="px-4 py-3 font-semibold">Slug</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {categories.map((cat) => (
                        <tr key={cat.id}>
                          <td className="px-4 py-3 font-medium text-[#0B1D33]">{cat.name}</td>
                          <td className="px-4 py-3 font-mono text-slate-500">{cat.slug}</td>
                          <td className="px-4 py-3">
                            {cat.isActive ? 'Active' : 'Hidden'}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleToggleCategoryActive(cat.id, !cat.isActive)
                                }
                                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                              >
                                {cat.isActive ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteCategory(cat.id)}
                                className="rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Featured & Trending Creators */}
            {(user.adminPermissions.includes('users:manage') ||
              user.adminPermissions.includes('compliance:manage') ||
              user.adminPermissions.includes('users:read')) && (
              <section className="space-y-4">
                <div className="flex items-center gap-2">
                  <Star className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-[#0B1D33]">
                    Creator Featuring &amp; Visibility
                  </h2>
                </div>
                {adminCreators.length > 0 ? (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Creator</th>
                          <th className="px-4 py-3 font-semibold">Category</th>
                          <th className="px-4 py-3 font-semibold">Visibility</th>
                          <th className="px-4 py-3 font-semibold">Featuring Controls</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {adminCreators.map((c) => (
                          <tr key={c.id}>
                            <td className="px-4 py-3 font-medium text-[#0B1D33]">
                              <Link to={`/@${c.username}`} className="hover:underline">
                                {c.displayName} (@{c.username})
                              </Link>
                            </td>
                            <td className="px-4 py-3 text-slate-600">{c.category}</td>
                            <td className="px-4 py-3">
                              {c.isHidden ? 'Hidden by Moderation' : 'Public'}
                            </td>
                            <td className="px-4 py-3">
                              {(user.adminPermissions.includes('users:manage') ||
                                user.adminPermissions.includes('compliance:manage')) && (
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleCreatorFlag(c.username, {
                                        isFeatured: !c.isFeatured,
                                      })
                                    }
                                    className={`rounded border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                                      c.isFeatured
                                        ? 'border-[#3E8B09] bg-[#3E8B09] text-white'
                                        : 'border-slate-300 bg-white text-[#0B1D33]'
                                    }`}
                                  >
                                    {c.isFeatured ? 'Featured' : 'Set Featured'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleCreatorFlag(c.username, {
                                        isTrending: !c.isTrending,
                                      })
                                    }
                                    className={`rounded border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                                      c.isTrending
                                        ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                                        : 'border-slate-300 bg-white text-[#0B1D33]'
                                    }`}
                                  >
                                    {c.isTrending ? 'Trending' : 'Set Trending'}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="rounded-xl border border-slate-200 bg-slate-50/50 p-5 text-xs text-slate-600">
                    No creator profiles have been published yet.
                  </p>
                )}
              </section>
            )}

            {/* Moderation Queue (compliance:manage) */}
            {user.adminPermissions.includes('compliance:manage') && (
              <section className="space-y-4">
                <div className="flex items-center gap-2">
                  <Flag className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-[#0B1D33]">
                    Content Moderation Reports
                  </h2>
                </div>
                {reports.length > 0 ? (
                  <div className="space-y-3">
                    {reports.map((rep) => (
                      <div
                        key={rep.id}
                        className="rounded-xl border border-slate-200 bg-white p-5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-semibold text-[#0B1D33]">
                            {rep.targetType.toUpperCase()}: {rep.targetId} · {rep.reason}
                          </div>
                          <span className="font-mono capitalize text-slate-600">
                            Status: {rep.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-500">
                          Reported by {rep.reporterLabel} on{' '}
                          {new Date(rep.createdAt).toLocaleString()}
                        </p>
                        {rep.details && <p className="mt-2 text-slate-700">{rep.details}</p>}
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                          <input
                            type="text"
                            value={reportNotes[rep.id] ?? rep.resolutionNotes ?? ''}
                            onChange={(e) =>
                              setReportNotes((prev) => ({
                                ...prev,
                                [rep.id]: e.target.value,
                              }))
                            }
                            placeholder="Resolution notes..."
                            className="min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-[#0B1D33]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleModerationUpdate(rep.id, 'resolved_action_taken', true)
                            }
                            className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
                          >
                            Hide Target &amp; Resolve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleModerationUpdate(rep.id, 'dismissed', false)
                            }
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1D33] cursor-pointer"
                          >
                            Restore / Dismiss
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-slate-200 bg-slate-50/50 p-5 text-xs text-slate-600">
                    No moderation reports submitted.
                  </p>
                )}
              </section>
            )}

            {user.adminPermissions.includes('users:read') && (
              <div>
                <h2 className="text-lg font-bold text-[#0B1D33]">Registered Accounts</h2>
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">User</th>
                        <th className="px-4 py-3 font-semibold">Email</th>
                        <th className="px-4 py-3 font-semibold">Role</th>
                        <th className="px-4 py-3 font-semibold">Verified</th>
                        <th className="px-4 py-3 font-semibold">MFA</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {adminUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="px-4 py-3 font-medium text-[#0B1D33]">
                            {u.fullName} (@{u.username})
                          </td>
                          <td className="px-4 py-3 text-slate-600">{u.email}</td>
                          <td className="px-4 py-3 capitalize text-[#0B1D33]">{u.accountType}</td>
                          <td className="px-4 py-3">{u.emailVerified ? 'Yes' : 'No'}</td>
                          <td className="px-4 py-3">{u.mfaEnabled ? 'Enabled' : 'Off'}</td>
                          <td className="px-4 py-3">{u.accountStatus}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {user.adminPermissions.includes('creators:financials') && adminFinOverview && (
              <section className="space-y-6 rounded-2xl border border-slate-200 bg-slate-50/60 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Scale className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                    <h2 className="text-lg font-bold text-[#0B1D33]">
                      Financial Engine, Commission, Ledger &amp; Reconciliation
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRunReconciliation()}
                    className="rounded-lg bg-[#0B1D33] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                  >
                    Run Ledger Reconciliation
                  </button>
                </div>

                {adminFinFeedback && (
                  <p className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-[#0B1D33]">
                    {adminFinFeedback}
                  </p>
                )}

                {reconciliation && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
                      reconciliation.allBalanced
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
                      Reconciliation: {reconciliation.allBalanced ? 'ALL BALANCED' : 'MISMATCH FOUND'}
                    </span>
                    <span className="font-mono tabular-nums">
                      Transactions checked: {reconciliation.totalTransactions} · Unbalanced:{' '}
                      {reconciliation.unbalancedTransactions} · Balance mismatches:{' '}
                      {reconciliation.balanceMismatches.length}
                    </span>
                  </div>
                )}

                {/* Commission & Live Safety Gate */}
                <div className="grid gap-6 lg:grid-cols-12">
                  <form
                    onSubmit={handleSaveFinancialConfig}
                    className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5"
                  >
                    <h3 className="text-sm font-bold text-[#0B1D33]">
                      Configurable Platform Commission &amp; Tax
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-700">
                          Commission (bps, 500 = 5%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={3000}
                          value={commissionBpsInput}
                          onChange={(e) => setCommissionBpsInput(Number(e.target.value))}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700">
                          Tax Rate (bps)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={2500}
                          value={taxBpsInput}
                          onChange={(e) => setTaxBpsInput(Number(e.target.value))}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
                        />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={holdPendingInput}
                        onChange={(e) => setHoldPendingInput(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
                      />
                      <span>Route new settled tips to Pending balance until cleared</span>
                    </label>
                    <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={requirePayoutApprovalInput}
                        onChange={(e) => setRequirePayoutApprovalInput(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
                      />
                      <span>Require administrator approval before processing withdrawals</span>
                    </label>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#3E8B09] px-4 py-2 font-semibold text-white hover:bg-[#327307] cursor-pointer"
                    >
                      Save Financial Config
                    </button>
                    {adminFinOverview.platformRevenueByCurrency.length > 0 && (
                      <div className="border-t border-slate-100 pt-3">
                        <p className="font-semibold text-slate-600">Platform Commission Revenue</p>
                        <div className="mt-1 space-y-1 font-mono tabular-nums text-[#0B1D33]">
                          {adminFinOverview.platformRevenueByCurrency.map((r) => (
                            <div key={r.currency} className="flex justify-between">
                              <span>{r.currency}</span>
                              <span>{formatMinorCurrency(r.commissionMinor, r.currency)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </form>

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7">
                    <h3 className="text-sm font-bold text-[#0B1D33]">
                      Payment Provider Readiness &amp; Live Processing Gate
                    </h3>
                    <div className="space-y-2.5">
                      {adminFinOverview.providers.map((p) => (
                        <div
                          key={p.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#0B1D33]">{p.name}</span>
                            <span className="font-mono font-semibold text-amber-800">
                              {p.liveEnabled ? 'LIVE ENABLED' : 'TEST / LOCKED'}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-slate-600">
                            Credentials: {p.readinessChecks.hasCredentials ? 'Yes' : 'No'} ·
                            Approved: {p.readinessChecks.providerApproved ? 'Yes' : 'No'} ·
                            Compliance: {p.readinessChecks.complianceChecked ? 'Yes' : 'No'} ·
                            Tested: {p.readinessChecks.integrationTested ? 'Yes' : 'No'}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Recent Payment Intents & Refund/Dispute Controls */}
                <div>
                  <h3 className="text-sm font-bold text-[#0B1D33]">
                    Recent Payment Intents (Refunds &amp; Disputes)
                  </h3>
                  {adminFinOverview.recentIntents.length > 0 ? (
                    <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2.5 font-semibold">Ref</th>
                            <th className="px-3 py-2.5 font-semibold">Creator</th>
                            <th className="px-3 py-2.5 font-semibold">Gross</th>
                            <th className="px-3 py-2.5 font-semibold">Status</th>
                            <th className="px-3 py-2.5 font-semibold">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {adminFinOverview.recentIntents.slice(0, 15).map((pi) => (
                            <tr key={pi.id}>
                              <td className="px-3 py-2.5 font-mono text-[#0B1D33]">
                                {pi.transactionRef} {pi.isTest ? '· TEST' : ''}
                              </td>
                              <td className="px-3 py-2.5">@{pi.creatorUsername}</td>
                              <td className="px-3 py-2.5 font-mono tabular-nums">
                                {formatMinorCurrency(pi.grossAmountMinor, pi.currency)}
                              </td>
                              <td className="px-3 py-2.5 capitalize">{pi.status}</td>
                              <td className="px-3 py-2.5">
                                {pi.status === 'succeeded' && (
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => void handleAdminRefund(pi.id)}
                                      className="rounded border border-slate-300 px-2 py-1 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                                    >
                                      Refund
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleAdminOpenDispute(pi.id)}
                                      className="rounded border border-amber-300 px-2 py-1 font-medium text-amber-900 hover:bg-amber-50 cursor-pointer"
                                    >
                                      Open Dispute
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-600">No payment intents recorded yet.</p>
                  )}
                </div>

                {/* Disputes Resolution Queue */}
                {adminFinOverview.disputes.length > 0 && (
                  <div>
                    <h3 className="text-sm font-bold text-[#0B1D33]">Disputes Queue</h3>
                    <div className="mt-2 space-y-2">
                      {adminFinOverview.disputes.map((dsp) => (
                        <div
                          key={dsp.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[#0B1D33]">
                              {dsp.transactionRef} · @{dsp.creatorUsername} ·{' '}
                              <span className="font-mono tabular-nums">
                                {formatMinorCurrency(dsp.amountMinor, dsp.currency)}
                              </span>
                            </p>
                            <p className="text-slate-600">
                              Status: <span className="uppercase font-semibold">{dsp.status}</span> ·{' '}
                              {dsp.reason}
                            </p>
                          </div>
                          {dsp.status === 'open' && (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => void handleAdminResolveDispute(dsp.id, 'won')}
                                className="rounded-lg bg-[#3E8B09] px-3 py-1.5 font-semibold text-white cursor-pointer"
                              >
                                Resolve Won (Release)
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleAdminResolveDispute(dsp.id, 'lost')}
                                className="rounded-lg bg-red-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                              >
                                Resolve Lost (Reverse)
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Provider Event Logs */}
                {adminFinOverview.providerEventLogs.length > 0 && (
                  <div>
                    <h3 className="text-sm font-bold text-[#0B1D33]">
                      Provider Webhook Event Logs
                    </h3>
                    <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Event ID</th>
                            <th className="px-3 py-2 font-semibold">Provider</th>
                            <th className="px-3 py-2 font-semibold">Signature</th>
                            <th className="px-3 py-2 font-semibold">Status</th>
                            <th className="px-3 py-2 font-semibold">Detail</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {adminFinOverview.providerEventLogs.slice(0, 12).map((ev) => (
                            <tr key={ev.id}>
                              <td className="px-3 py-2 font-mono text-[#0B1D33]">{ev.eventId}</td>
                              <td className="px-3 py-2 font-mono">{ev.provider}</td>
                              <td className="px-3 py-2">
                                {ev.signatureVerified ? 'Verified' : 'Rejected'}
                              </td>
                              <td className="px-3 py-2 font-mono">{ev.processingStatus}</td>
                              <td className="px-3 py-2 text-slate-600">{ev.detail}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Phase 5 Admin Payout Accounts & Withdrawal Approvals Queue */}
                <div className="grid gap-6 lg:grid-cols-12">
                  <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
                    <h3 className="text-sm font-bold text-[#0B1D33]">
                      Payout Account Verification Queue ({adminPayoutAccounts.length})
                    </h3>
                    {adminPayoutAccounts.length > 0 ? (
                      <div className="mt-3 space-y-2.5 text-xs">
                        {adminPayoutAccounts.slice(0, 12).map((acc) => (
                          <div
                            key={acc.id}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[#0B1D33]">
                                {acc.bankName} ({acc.accountNumberMasked})
                              </span>
                              <span className="font-mono uppercase text-[11px] font-semibold text-slate-700">
                                {acc.verificationStatus}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-600">
                              {acc.ownerType} · {acc.currency} · {acc.country} · {acc.accountHolderName}
                            </p>
                            {acc.verificationStatus !== 'verified' && (
                              <div className="mt-2 flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleAdminVerifyPayoutAccount(acc.id, 'verified')}
                                  className="rounded bg-[#3E8B09] px-2.5 py-1 font-semibold text-white cursor-pointer"
                                >
                                  Verify Account
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleAdminVerifyPayoutAccount(acc.id, 'rejected')}
                                  className="rounded border border-red-200 bg-white px-2.5 py-1 font-medium text-red-700 cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-600">No payout accounts registered yet.</p>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
                    <h3 className="text-sm font-bold text-[#0B1D33]">
                      Withdrawal Approval &amp; Payout Settlement Queue ({adminWithdrawals.length})
                    </h3>
                    {adminWithdrawals.length > 0 ? (
                      <div className="mt-3 space-y-2.5 text-xs">
                        {adminWithdrawals.slice(0, 15).map((w) => (
                          <div
                            key={w.id}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-[#0B1D33]">
                                {w.payoutRef} · {formatMinorCurrency(w.amountMinor, w.currency)}
                                {w.isTest ? ' · TEST' : ''}
                              </span>
                              <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-[#0B1D33] border border-slate-200">
                                {w.status}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-600">
                              Owner: {w.ownerType} ({w.ownerId}) · Destination: {w.bankName} ({w.payoutAccountMasked}) · Provider: {w.provider}
                            </p>
                            {w.status === 'pending_approval' && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleAdminApproveWithdrawal(w.id, 'approve')}
                                  className="rounded bg-[#3E8B09] px-2.5 py-1 font-semibold text-white cursor-pointer"
                                >
                                  Approve Payout
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleAdminApproveWithdrawal(w.id, 'reject')}
                                  className="rounded border border-red-200 bg-white px-2.5 py-1 font-medium text-red-700 cursor-pointer"
                                >
                                  Reject &amp; Restore Funds
                                </button>
                              </div>
                            )}
                            {(w.status === 'approved' || w.status === 'processing') && w.isTest && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleAdminSimulatePayout(w.id, 'paid')}
                                  className="rounded bg-[#0B1D33] px-2.5 py-1 font-semibold text-white cursor-pointer"
                                >
                                  Simulate Paid (TEST)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleAdminSimulatePayout(w.id, 'failed')}
                                  className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900 cursor-pointer"
                                >
                                  Simulate Failed (Reverse Hold)
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-600">No withdrawal requests submitted yet.</p>
                    )}
                  </div>
                </div>
              </section>
            )}

            {user.adminPermissions.includes('security_logs:read') && (
              <div>
                <h2 className="text-lg font-bold text-[#0B1D33]">Security Event Log</h2>
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Time</th>
                        <th className="px-4 py-3 font-semibold">Event</th>
                        <th className="px-4 py-3 font-semibold">Outcome</th>
                        <th className="px-4 py-3 font-semibold">IP</th>
                        <th className="px-4 py-3 font-semibold">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {securityEvents.map((ev) => (
                        <tr key={ev.id}>
                          <td className="px-4 py-2.5 font-mono text-slate-500 tabular-nums">
                            {new Date(ev.createdAt).toLocaleTimeString()}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[#0B1D33]">{ev.eventType}</td>
                          <td className="px-4 py-2.5 capitalize">{ev.outcome}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-500">{ev.ipAddress}</td>
                          <td className="px-4 py-2.5 text-slate-600">{ev.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
