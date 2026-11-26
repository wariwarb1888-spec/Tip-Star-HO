import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Search, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '../../lib/authContext';
import { formatMinorCurrency } from '../../lib/currency';
import { AdminStepUpModal, type StepUpPayload } from './AdminStepUpModal';
import type {
  ComplianceAlertRecord,
  ComplianceProfileRecord,
  ComplianceRulesConfig,
} from '../../types/tipstars';

interface AdminComplianceSectionProps {
  canManageCompliance: boolean;
  onStatusMessage: (msg: string) => void;
}

interface RetentionReport {
  dataProtectionMode: string;
  retentionDaysTransactions: number;
  retentionDaysLogs: number;
  retentionDaysDeletedAccounts: number;
  immutableFinancialRecordsCount: number;
  expiredSecurityLogsEligibleForPurge: number;
  pendingAccountDeletionRequests: number;
  checkedAt: string;
}

interface PendingStepUp {
  title: string;
  description: string;
  confirmLabel: string;
  execute: (stepUp: StepUpPayload) => Promise<void>;
}

export function AdminComplianceSection({
  canManageCompliance,
  onStatusMessage,
}: AdminComplianceSectionProps) {
  const { authFetch } = useAuth();
  const [rules, setRules] = useState<ComplianceRulesConfig | null>(null);
  const [profiles, setProfiles] = useState<ComplianceProfileRecord[]>([]);
  const [alerts, setAlerts] = useState<ComplianceAlertRecord[]>([]);
  const [retentionReport, setRetentionReport] = useState<RetentionReport | null>(null);
  const [loading, setLoading] = useState(true);

  const [blockedInput, setBlockedInput] = useState('');
  const [restrictedInput, setRestrictedInput] = useState('');
  const [velocityMax1h, setVelocityMax1h] = useState(10);
  const [amlThresholdUsd, setAmlThresholdUsd] = useState(1000);
  const [requireKyc, setRequireKyc] = useState(true);
  const [requireKyb, setRequireKyb] = useState(true);
  const [retentionTxDays, setRetentionTxDays] = useState(2555);
  const [retentionLogDays, setRetentionLogDays] = useState(365);

  const [screenSubjectType, setScreenSubjectType] = useState<'user' | 'organisation'>('user');
  const [screenSubjectId, setScreenSubjectId] = useState('');
  const [screenLegalName, setScreenLegalName] = useState('');
  const [screenCountry, setScreenCountry] = useState('');

  const [pendingStepUp, setPendingStepUp] = useState<PendingStepUp | null>(null);

  const loadCompliance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/portal/compliance');
      if (res.ok) {
        const data = (await res.json()) as {
          rules: ComplianceRulesConfig;
          profiles: ComplianceProfileRecord[];
          alerts: ComplianceAlertRecord[];
          retentionReport: RetentionReport;
        };
        setRules(data.rules);
        setProfiles(data.profiles || []);
        setAlerts(data.alerts || []);
        setRetentionReport(data.retentionReport || null);
        if (data.rules) {
          setBlockedInput(data.rules.blockedCountries.join(', '));
          setRestrictedInput(data.rules.restrictedCountries.join(', '));
          setVelocityMax1h(data.rules.fraudVelocityMaxTips1h);
          setAmlThresholdUsd(Math.round(data.rules.amlHighValueThresholdUsdMinor / 100));
          setRequireKyc(data.rules.requireKycForLivePayouts);
          setRequireKyb(data.rules.requireKybForOrgLivePayouts);
          setRetentionTxDays(data.rules.retentionDaysTransactions);
          setRetentionLogDays(data.rules.retentionDaysLogs);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadCompliance();
  }, [loadCompliance]);

  const handleReviewProfile = async (
    profile: ComplianceProfileRecord,
    decision: 'verified' | 'rejected'
  ) => {
    const body =
      profile.subjectType === 'organisation'
        ? { kybStatus: decision, reviewNotes: `Admin review: ${decision}` }
        : { kycStatus: decision, reviewNotes: `Admin review: ${decision}` };

    const res = await authFetch(
      `/api/admin/portal/compliance/profiles/${encodeURIComponent(profile.id)}/review`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      onStatusMessage(json.error || 'Unable to update compliance profile.');
    } else {
      onStatusMessage(`Compliance profile ${profile.subjectId} marked ${decision}.`);
      await loadCompliance();
    }
  };

  const handleResolveAlert = async (alertId: string, status: 'cleared' | 'blocked') => {
    const res = await authFetch(
      `/api/admin/portal/compliance/alerts/${encodeURIComponent(alertId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          resolutionNotes: `Compliance triage marked alert ${status}.`,
        }),
      }
    );
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      onStatusMessage(json.error || 'Unable to resolve alert.');
    } else {
      onStatusMessage(`Alert marked ${status}.`);
      await loadCompliance();
    }
  };

  const handleManualScreen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!screenSubjectId.trim() || !screenLegalName.trim()) return;
    const res = await authFetch('/api/admin/portal/compliance/screen', {
      method: 'POST',
      body: JSON.stringify({
        subjectType: screenSubjectType,
        subjectId: screenSubjectId.trim(),
        legalName: screenLegalName.trim(),
        country: screenCountry.trim(),
      }),
    });
    const json = (await res.json()) as { profile?: ComplianceProfileRecord; error?: string };
    if (!res.ok) {
      onStatusMessage(json.error || 'Sanctions screening failed.');
    } else {
      onStatusMessage(
        `Sanctions screening completed: status=${json.profile?.sanctionsStatus}, risk=${json.profile?.amlRiskLevel}.`
      );
      setScreenSubjectId('');
      setScreenLegalName('');
      setScreenCountry('');
      await loadCompliance();
    }
  };

  if (loading && !rules) {
    return (
      <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
    );
  }

  return (
    <div className="space-y-6">
      {/* Compliance Controls & Retention Summary */}
      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!canManageCompliance) return;
            setPendingStepUp({
              title: 'Confirm Compliance & AML Rules Update',
              description:
                'Updating blocked jurisdictions, velocity caps, KYC/KYB gates, or retention days changes live payment enforcement.',
              confirmLabel: 'Save Compliance Rules',
              execute: async (stepUp) => {
                const res = await authFetch('/api/admin/portal/compliance/rules', {
                  method: 'PATCH',
                  body: JSON.stringify({
                    blockedCountries: blockedInput
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                    restrictedCountries: restrictedInput
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                    fraudVelocityMaxTips1h: velocityMax1h,
                    amlHighValueThresholdUsdMinor: Math.max(10, amlThresholdUsd) * 100,
                    requireKycForLivePayouts: requireKyc,
                    requireKybForOrgLivePayouts: requireKyb,
                    retentionDaysTransactions: retentionTxDays,
                    retentionDaysLogs: retentionLogDays,
                    ...stepUp,
                  }),
                });
                const json = (await res.json()) as { error?: string };
                if (!res.ok) throw new Error(json.error || 'Unable to save compliance rules.');
                onStatusMessage('Compliance rules and retention policy updated.');
                await loadCompliance();
              },
            });
          }}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0B1D33]">
              AML, Sanctions, Velocity &amp; Country Controls
            </h2>
            <span className="font-mono text-[11px] text-slate-500">
              Mode: {rules?.dataProtectionMode || 'gdpr_ndpr_strict'}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-slate-700">
                Blocked Country ISO Codes
              </label>
              <input
                type="text"
                disabled={!canManageCompliance}
                value={blockedInput}
                onChange={(e) => setBlockedInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">
                Restricted (EDD) Country ISO Codes
              </label>
              <input
                type="text"
                disabled={!canManageCompliance}
                value={restrictedInput}
                onChange={(e) => setRestrictedInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="block font-semibold text-slate-700">1h Velocity Max</label>
              <input
                type="number"
                min={1}
                max={500}
                disabled={!canManageCompliance}
                value={velocityMax1h}
                onChange={(e) => setVelocityMax1h(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">AML Alert ($ USD)</label>
              <input
                type="number"
                min={50}
                disabled={!canManageCompliance}
                value={amlThresholdUsd}
                onChange={(e) => setAmlThresholdUsd(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Ledger Retention (days)</label>
              <input
                type="number"
                min={365}
                disabled={!canManageCompliance}
                value={retentionTxDays}
                onChange={(e) => setRetentionTxDays(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700">Log Retention (days)</label>
              <input
                type="number"
                min={30}
                disabled={!canManageCompliance}
                value={retentionLogDays}
                onChange={(e) => setRetentionLogDays(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-[#0B1D33]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canManageCompliance}
                checked={requireKyc}
                onChange={(e) => setRequireKyc(e.target.checked)}
              />
              <span>Require verified KYC for live creator payouts</span>
            </label>
            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canManageCompliance}
                checked={requireKyb}
                onChange={(e) => setRequireKyb(e.target.checked)}
              />
              <span>Require verified KYB for live organisation payouts</span>
            </label>
          </div>

          {canManageCompliance && (
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Save Compliance Controls
            </button>
          )}
        </form>

        {/* Sanctions Screening & Data Protection Report */}
        <div className="space-y-4 lg:col-span-5">
          <form
            onSubmit={handleManualScreen}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs"
          >
            <h2 className="text-sm font-bold text-[#0B1D33]">Run Sanctions Screening</h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={screenSubjectType}
                onChange={(e) =>
                  setScreenSubjectType(e.target.value === 'organisation' ? 'organisation' : 'user')
                }
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[#0B1D33]"
              >
                <option value="user">Individual (User/Creator)</option>
                <option value="organisation">Organisation (KYB)</option>
              </select>
              <input
                type="text"
                required
                value={screenSubjectId}
                onChange={(e) => setScreenSubjectId(e.target.value)}
                placeholder="User ID or Org ID"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[#0B1D33]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={screenLegalName}
                onChange={(e) => setScreenLegalName(e.target.value)}
                placeholder="Legal Name"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[#0B1D33]"
              />
              <input
                type="text"
                required
                value={screenCountry}
                onChange={(e) => setScreenCountry(e.target.value)}
                placeholder="Country (e.g. NG, KP)"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[#0B1D33]"
              />
            </div>
            {canManageCompliance && (
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#3E8B09] px-3.5 py-2 font-semibold text-white hover:bg-[#327307] cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                Screen Subject
              </button>
            )}
          </form>

          {retentionReport && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs">
              <h2 className="text-sm font-bold text-[#0B1D33]">Data Protection &amp; Retention</h2>
              <dl className="mt-2.5 space-y-1.5 text-slate-600">
                <div className="flex justify-between">
                  <dt>Immutable ledger transactions</dt>
                  <dd className="font-mono font-semibold text-[#0B1D33] tabular-nums">
                    {retentionReport.immutableFinancialRecordsCount}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Expired logs eligible for purge</dt>
                  <dd className="font-mono tabular-nums text-[#0B1D33]">
                    {retentionReport.expiredSecurityLogsEligibleForPurge}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Pending deletion requests</dt>
                  <dd className="font-mono tabular-nums text-[#0B1D33]">
                    {retentionReport.pendingAccountDeletionRequests}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      </div>

      {/* KYC / KYB Queue & Compliance Alerts */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
          <h2 className="text-sm font-bold text-[#0B1D33]">
            KYC &amp; KYB Verification Profiles ({profiles.length})
          </h2>
          {profiles.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              No KYC or KYB submissions recorded yet.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5 text-xs">
              {profiles.map((p) => {
                const statusText = p.subjectType === 'organisation' ? p.kybStatus : p.kycStatus;
                return (
                  <div
                    key={p.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1D33]">
                        {p.legalName || p.subjectId} ({p.subjectType.toUpperCase()})
                      </span>
                      <span className="font-mono text-[11px] font-semibold uppercase text-[#0B1D33]">
                        {statusText} · Sanctions: {p.sanctionsStatus}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">
                      ID: {p.subjectId} · Country: {p.country || 'Unset'} · Doc:{' '}
                      {p.documentType || 'None'}{' '}
                      {p.documentLast4 ? `(••••${p.documentLast4})` : ''}
                    </p>
                    {canManageCompliance && (
                      <div className="mt-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleReviewProfile(p, 'verified')}
                          className="inline-flex items-center gap-1 rounded bg-[#3E8B09] px-2.5 py-1 font-semibold text-white cursor-pointer"
                        >
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          Approve Verification
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewProfile(p, 'rejected')}
                          className="inline-flex items-center gap-1 rounded border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-700 cursor-pointer"
                        >
                          <XCircle className="h-3 w-3" aria-hidden="true" />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6">
          <h2 className="text-sm font-bold text-[#0B1D33]">
            AML, Fraud &amp; Sanctions Alerts ({alerts.length})
          </h2>
          {alerts.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No compliance alerts triggered.</p>
          ) : (
            <div className="mt-3 space-y-2.5 text-xs">
              {alerts.map((al) => (
                <div
                  key={al.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#0B1D33]">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                      {al.alertType} · {al.severity.toUpperCase()}
                    </span>
                    <span className="font-mono text-[11px] font-semibold uppercase text-[#0B1D33]">
                      {al.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{al.summary}</p>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    Subject: {al.subjectType}:{al.subjectId}
                    {al.currency && al.amountMinor != null
                      ? ` · ${formatMinorCurrency(al.amountMinor, al.currency)}`
                      : ''}
                    {al.country ? ` · ${al.country}` : ''}
                  </p>
                  {canManageCompliance && al.status === 'open' && (
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleResolveAlert(al.id, 'cleared')}
                        className="inline-flex items-center gap-1 rounded bg-[#3E8B09] px-2.5 py-1 font-semibold text-white cursor-pointer"
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Clear Alert
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleResolveAlert(al.id, 'blocked')}
                        className="rounded bg-red-700 px-2.5 py-1 font-semibold text-white cursor-pointer"
                      >
                        Confirm Block
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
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
