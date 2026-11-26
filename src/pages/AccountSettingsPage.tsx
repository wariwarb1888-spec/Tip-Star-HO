import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  KeyRound,
  LogOut,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import { EmptyState } from '../components/EmptyState';
import {
  TIPSTARS_CATEGORIES,
  type CategoryId,
  type ComplianceProfileRecord,
  type SessionInfo,
} from '../types/tipstars';

type SettingsTab = 'profile' | 'preferences' | 'security' | 'verification' | 'data';

export function AccountSettingsPage() {
  const { user, creator, organisations, authFetch, refreshSession, logout } = useAuth();
  const [tab, setTab] = useState<SettingsTab>('profile');

  // Profile fields
  const [fullName, setFullName] = useState('');
  const [country, setCountry] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<CategoryId>('software-open-source');
  const [avatarUrl, setAvatarUrl] = useState('');

  // Password change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // MFA
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaUri, setMfaUri] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  // Sessions
  const [sessions, setSessions] = useState<SessionInfo[]>([]);

  // Deletion request
  const [deletionReason, setDeletionReason] = useState('');

  // Phase 7 Compliance KYC/KYB
  const [kycProfile, setKycProfile] = useState<ComplianceProfileRecord | null>(null);
  const [kycLegalName, setKycLegalName] = useState('');
  const [kycDocType, setKycDocType] = useState('government_id');
  const [kycDocNumber, setKycDocNumber] = useState('');
  const [kybOrgId, setKybOrgId] = useState('');
  const [kybRegNumber, setKybRegNumber] = useState('');
  const [kybDocNumber, setKybDocNumber] = useState('');

  // Feedback
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verificationTokenPreview, setVerificationTokenPreview] = useState<string | null>(null);

  useEffect(() => {
    applyPageSeo({
      title: 'Account Settings – TIPSTARS',
      description: 'Manage your profile, email preferences, security, MFA, sessions, and data.',
      path: '/settings',
    });
  }, []);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setCountry(user.country);
      setKycLegalName(user.fullName);
    }
    if (creator) {
      setBio(creator.bio);
      setLocation(creator.location || '');
      setCategory(creator.category);
      setAvatarUrl(creator.avatarUrl || '');
    }
    if (organisations.length > 0 && !kybOrgId) {
      setKybOrgId(organisations[0].id);
    }
  }, [user, creator, organisations, kybOrgId]);

  const loadSessions = async () => {
    const res = await authFetch('/api/account/sessions');
    if (res.ok) {
      const data = (await res.json()) as { sessions: SessionInfo[] };
      setSessions(data.sessions || []);
    }
  };

  const loadVerificationStatus = async () => {
    const cmpRes = await authFetch('/api/compliance/my-status');
    if (cmpRes.ok) {
      const cmp = (await cmpRes.json()) as { userProfile: ComplianceProfileRecord };
      setKycProfile(cmp.userProfile);
    }
  };

  useEffect(() => {
    if (user && tab === 'security') {
      void loadSessions();
    }
    if (user && tab === 'verification') {
      void loadVerificationStatus();
    }
  }, [user, tab]);

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<UserCheck className="h-6 w-6" aria-hidden="true" />}
          title="Sign in to access Account Settings"
          description="Manage your profile, email and notification preferences, MFA security, active sessions, and data export requests."
          primaryAction={{ label: 'Login to TIPSTARS', to: '/login' }}
          secondaryAction={{ label: 'Create an Account', to: '/join' }}
        />
      </div>
    );
  }

  const clearFeedback = () => {
    setNotice(null);
    setError(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const res = await authFetch('/api/account/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        fullName,
        country,
        ...(user.accountType === 'creator'
          ? { bio, location, category, avatarUrl }
          : {}),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || 'Could not update profile.');
    } else {
      await refreshSession();
      setNotice('Profile information saved.');
    }
  };

  const handleTogglePreference = async (
    key: keyof typeof user.preferences,
    value: boolean
  ) => {
    clearFeedback();
    const res = await authFetch('/api/account/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ [key]: value }),
    });
    if (res.ok) {
      await refreshSession();
      setNotice('Preferences updated.');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const res = await authFetch('/api/account/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = (await res.json()) as { message?: string; error?: string };
    if (!res.ok) {
      setError(data.error || 'Could not update password.');
    } else {
      setCurrentPassword('');
      setNewPassword('');
      setNotice(data.message || 'Password updated.');
      await loadSessions();
    }
  };

  const handleSetupMfa = async () => {
    clearFeedback();
    const res = await authFetch('/api/account/mfa/setup', { method: 'POST' });
    const data = (await res.json()) as { secret?: string; otpauthUri?: string; error?: string };
    if (res.ok && data.secret) {
      setMfaSecret(data.secret);
      setMfaUri(data.otpauthUri || null);
    } else {
      setError(data.error || 'Could not initialize MFA.');
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const res = await authFetch('/api/account/mfa/enable', {
      method: 'POST',
      body: JSON.stringify({ code: mfaCode }),
    });
    const data = (await res.json()) as { backupCodes?: string[]; error?: string };
    if (!res.ok) {
      setError(data.error || 'Invalid verification code.');
    } else {
      setBackupCodes(data.backupCodes || []);
      setMfaSecret(null);
      setMfaUri(null);
      setMfaCode('');
      await refreshSession();
      setNotice('Two-factor authentication is now active.');
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const res = await authFetch('/api/account/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ code: mfaCode }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || 'Could not disable MFA.');
    } else {
      setMfaCode('');
      setBackupCodes(null);
      await refreshSession();
      setNotice('Two-factor authentication disabled.');
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    clearFeedback();
    const res = await authFetch(`/api/account/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await loadSessions();
      setNotice('Session revoked.');
    }
  };

  const handleRevokeOtherSessions = async () => {
    clearFeedback();
    const res = await authFetch('/api/account/sessions/revoke-others', { method: 'POST' });
    if (res.ok) {
      await loadSessions();
      setNotice('All other active sessions were signed out.');
    }
  };

  const handleRequestVerification = async () => {
    clearFeedback();
    const res = await authFetch('/api/auth/request-verification', { method: 'POST' });
    const data = (await res.json()) as {
      message?: string;
      verificationPreviewToken?: string;
      error?: string;
    };
    if (res.ok) {
      setNotice(data.message || 'Verification token generated.');
      if (data.verificationPreviewToken) {
        setVerificationTokenPreview(data.verificationPreviewToken);
      }
    } else {
      setError(data.error || 'Unable to generate verification token.');
    }
  };

  const handleExportData = async () => {
    clearFeedback();
    const res = await authFetch('/api/account/export');
    if (!res.ok) {
      setError('Unable to export account data.');
      return;
    }
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tipstars-${user.username}-export.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice('Your personal account archive has been downloaded.');
  };

  const handleDeletionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const res = await authFetch('/api/account/deletion-request', {
      method: 'POST',
      body: JSON.stringify({ reason: deletionReason }),
    });
    if (res.ok) {
      await refreshSession();
      setDeletionReason('');
      setNotice('Account deletion request recorded.');
    }
  };

  const handleCancelDeletion = async () => {
    clearFeedback();
    const res = await authFetch('/api/account/deletion-cancel', { method: 'POST' });
    if (res.ok) {
      await refreshSession();
      setNotice('Pending deletion request cancelled.');
    }
  };

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#3E8B09] capitalize">
              {user.accountType} Account
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold text-[#0B1D33]">
              Account Settings
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              @{user.username} · {user.email}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/workspace"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
            >
              Role Workspace
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-8 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
          {[
            { id: 'profile' as const, label: 'Profile Information' },
            { id: 'preferences' as const, label: 'Email & Notifications' },
            { id: 'security' as const, label: 'Security, Password & MFA' },
            { id: 'verification' as const, label: 'KYC / KYB Verification' },
            { id: 'data' as const, label: 'Data Export & Deletion' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                clearFeedback();
                setTab(item.id);
              }}
              className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-white text-[#0B1D33] shadow-xs'
                  : 'text-slate-600 hover:text-[#0B1D33]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {notice && (
          <div className="mt-6 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3E8B09]" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {/* TAB 1: PROFILE INFORMATION */}
        {tab === 'profile' && (
          <form
            onSubmit={handleSaveProfile}
            className="mt-6 space-y-5 rounded-2xl border border-slate-200 bg-slate-50/60 p-6 sm:p-8"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#0B1D33]">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B1D33]">Country</label>
                <input
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 text-xs text-slate-600">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <span className="block text-slate-400">Username</span>
                <span className="mt-0.5 block font-mono font-semibold text-[#0B1D33]">
                  @{user.username}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <span className="block text-slate-400">Role (Server-Enforced)</span>
                <span className="mt-0.5 block font-semibold capitalize text-[#0B1D33]">
                  {user.accountType}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <span className="block text-slate-400">Email Status</span>
                <span className="mt-0.5 block font-semibold text-[#0B1D33]">
                  {user.emailVerified ? 'Verified' : 'Unverified'}
                </span>
              </div>
            </div>

            {user.accountType === 'creator' && (
              <div className="space-y-4 border-t border-slate-200 pt-5">
                <h2 className="text-sm font-bold text-[#0B1D33]">Public Creator Details</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as CategoryId)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                    >
                      {TIPSTARS_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Voluntary Public Location
                    </label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Profile Photograph URL
                  </label>
                  <input
                    type="url"
                    value={avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Biography</label>
                  <textarea
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              className="rounded-lg bg-[#0B1D33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
            >
              Save Profile Changes
            </button>
          </form>
        )}

        {/* TAB 2: EMAIL & NOTIFICATION PREFERENCES */}
        {tab === 'preferences' && (
          <div className="mt-6 space-y-6 rounded-2xl border border-slate-200 bg-slate-50/60 p-6 sm:p-8">
            <div>
              <h2 className="text-base font-bold text-[#0B1D33]">Email Preferences</h2>
              <div className="mt-4 space-y-3">
                {[
                  {
                    key: 'securityAlertsEmail' as const,
                    label: 'Security & Sign-In Alerts',
                    desc: 'Receive notifications on password resets, MFA changes, and new sessions.',
                  },
                  {
                    key: 'creatorDigestEmail' as const,
                    label: 'Creator & Project Updates Digest',
                    desc: 'Periodic updates from creators and projects you follow.',
                  },
                  {
                    key: 'productUpdatesEmail' as const,
                    label: 'TIPSTARS Platform Announcements',
                    desc: 'Occasional product releases and platform roadmap milestones.',
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#0B1D33]">{item.label}</p>
                      <p className="mt-0.5 text-xs text-slate-600">{item.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={user.preferences[item.key]}
                      onChange={(e) => void handleTogglePreference(item.key, e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-200 pt-6">
              <h2 className="text-base font-bold text-[#0B1D33]">Notification Preferences</h2>
              <div className="mt-4 space-y-3">
                {[
                  {
                    key: 'inAppTips' as const,
                    label: 'In-App Support Activity Alerts',
                    desc: 'Show notifications when support interactions occur.',
                  },
                  {
                    key: 'inAppProjectUpdates' as const,
                    label: 'In-App Project Update Alerts',
                    desc: 'Notify when followed projects post milestone updates.',
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#0B1D33]">{item.label}</p>
                      <p className="mt-0.5 text-xs text-slate-600">{item.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={user.preferences[item.key]}
                      onChange={(e) => void handleTogglePreference(item.key, e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: SECURITY, PASSWORD & MFA */}
        {tab === 'security' && (
          <div className="mt-6 space-y-6">
            {/* Email verification */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#0B1D33]">Email Verification</h2>
                  <p className="mt-1 text-xs text-slate-600">
                    Status:{' '}
                    <span className="font-semibold text-[#0B1D33]">
                      {user.emailVerified ? 'Verified' : 'Pending verification'}
                    </span>
                  </p>
                </div>
                {!user.emailVerified && (
                  <button
                    type="button"
                    onClick={() => void handleRequestVerification()}
                    className="rounded-lg bg-[#3E8B09] px-4 py-2 text-xs font-semibold text-white hover:bg-[#327307] cursor-pointer"
                  >
                    Verify Email Address
                  </button>
                )}
              </div>
              {verificationTokenPreview && (
                <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <p className="font-medium text-slate-700">Verification Token:</p>
                  <p className="mt-1 font-mono break-all text-[#0B1D33]">
                    {verificationTokenPreview}
                  </p>
                  <Link
                    to={`/verify-email?token=${encodeURIComponent(verificationTokenPreview)}`}
                    className="mt-2 inline-block font-semibold text-[#3E8B09] underline"
                  >
                    Complete verification
                  </Link>
                </div>
              )}
            </div>

            {/* Password Management */}
            <form
              onSubmit={handlePasswordChange}
              className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-6"
            >
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#0B1D33]">Password Management</h2>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password (if set)"
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (8+ chars)"
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                Update Password
              </button>
            </form>

            {/* MFA Readiness */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                  <div>
                    <h2 className="text-base font-bold text-[#0B1D33]">
                      Multi-Factor Authentication (TOTP)
                    </h2>
                    <p className="text-xs text-slate-600">
                      Status:{' '}
                      <span className="font-semibold text-[#0B1D33]">
                        {user.mfaEnabled ? 'Enabled' : 'Not configured'}
                      </span>
                    </p>
                  </div>
                </div>
                {!user.mfaEnabled && !mfaSecret && (
                  <button
                    type="button"
                    onClick={() => void handleSetupMfa()}
                    className="rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                  >
                    Configure TOTP MFA
                  </button>
                )}
              </div>

              {mfaSecret && (
                <form onSubmit={handleEnableMfa} className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-600">
                    Add this secret key to your authenticator app (Google Authenticator, 1Password,
                    Authy), then enter the 6-digit code to activate MFA:
                  </p>
                  <p className="rounded bg-slate-100 p-2 font-mono text-xs font-semibold text-[#0B1D33]">
                    {mfaSecret}
                  </p>
                  {mfaUri && (
                    <p className="truncate font-mono text-[11px] text-slate-500">{mfaUri}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      required
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="6-digit code"
                      className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#3E8B09] px-4 py-2 text-xs font-semibold text-white hover:bg-[#327307] cursor-pointer"
                    >
                      Verify &amp; Enable MFA
                    </button>
                  </div>
                </form>
              )}

              {backupCodes && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs">
                  <p className="font-semibold text-emerald-950">
                    Save these single-use backup codes in a safe place:
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-emerald-900">
                    {backupCodes.map((c) => (
                      <span key={c} className="rounded bg-white px-2 py-1 text-center">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {user.mfaEnabled && (
                <form onSubmit={handleDisableMfa} className="mt-4 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="Current 6-digit code to disable"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    Disable MFA
                  </button>
                </form>
              )}
            </div>

            {/* Active Sessions */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#0B1D33]">Active Sessions</h2>
                  <p className="text-xs text-slate-600">
                    Review and revoke active sessions authenticated with your account.
                  </p>
                </div>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeOtherSessions()}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                  >
                    Revoke All Other Sessions
                  </button>
                )}
              </div>

              <div className="mt-4 space-y-2.5">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#0B1D33]">
                        {s.userAgent}{' '}
                        {s.isCurrent && (
                          <span className="ml-2 text-[#3E8B09]">(Current session)</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        IP: {s.ipAddress} · Started {new Date(s.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {!s.isCurrent && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeSession(s.id)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: KYC / KYB COMPLIANCE VERIFICATION */}
        {tab === 'verification' && (
          <div className="mt-6 space-y-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                clearFeedback();
                const res = await authFetch('/api/compliance/kyc', {
                  method: 'POST',
                  body: JSON.stringify({
                    legalName: kycLegalName,
                    country,
                    documentType: kycDocType,
                    documentNumber: kycDocNumber,
                  }),
                });
                const json = (await res.json()) as {
                  profile?: ComplianceProfileRecord;
                  error?: string;
                };
                if (!res.ok) {
                  setError(json.error || 'Unable to submit KYC.');
                } else {
                  setKycProfile(json.profile || null);
                  setKycDocNumber('');
                  setNotice('KYC verification submitted and screened.');
                }
              }}
              className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#0B1D33]">
                    Identity Verification (KYC)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Required before live payouts. Only the last 4 characters of your document ID
                    are retained for verification.
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold uppercase text-[#0B1D33]">
                  Status: {kycProfile?.kycStatus || 'unverified'} · Sanctions:{' '}
                  {kycProfile?.sanctionsStatus || 'clear'}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={kycLegalName}
                  onChange={(e) => setKycLegalName(e.target.value)}
                  placeholder="Full Legal Name"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                />
                <select
                  value={kycDocType}
                  onChange={(e) => setKycDocType(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                >
                  <option value="government_id">National ID</option>
                  <option value="passport">International Passport</option>
                  <option value="drivers_license">Driver&apos;s License</option>
                </select>
                <input
                  type="text"
                  required
                  value={kycDocNumber}
                  onChange={(e) => setKycDocNumber(e.target.value)}
                  placeholder="Document Ref (4+ chars)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#0B1D33]"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                Submit KYC Verification
              </button>
            </form>

            {organisations.length > 0 && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  clearFeedback();
                  const res = await authFetch(`/api/compliance/kyb/${encodeURIComponent(kybOrgId)}`, {
                    method: 'POST',
                    body: JSON.stringify({
                      registrationNumber: kybRegNumber,
                      documentNumber: kybDocNumber,
                      country,
                    }),
                  });
                  const json = (await res.json()) as { error?: string };
                  if (!res.ok) {
                    setError(json.error || 'Unable to submit KYB.');
                  } else {
                    setKybDocNumber('');
                    setNotice('Organisation KYB submitted for compliance review.');
                  }
                }}
                className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-6 text-xs"
              >
                <h2 className="text-base font-bold text-[#0B1D33]">
                  Organisation Verification (KYB)
                </h2>
                <div className="grid gap-3 sm:grid-cols-3">
                  <select
                    value={kybOrgId}
                    onChange={(e) => setKybOrgId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-[#0B1D33]"
                  >
                    {organisations.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={kybRegNumber}
                    onChange={(e) => setKybRegNumber(e.target.value)}
                    placeholder="Corporate Reg Number"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[#0B1D33]"
                  />
                  <input
                    type="text"
                    required
                    value={kybDocNumber}
                    onChange={(e) => setKybDocNumber(e.target.value)}
                    placeholder="Certificate Ref"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[#0B1D33]"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0B1D33] px-4 py-2 font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                >
                  Submit Organisation KYB
                </button>
              </form>
            )}
          </div>
        )}

        {/* TAB 5: DATA EXPORT & ACCOUNT DELETION */}
        {tab === 'data' && (
          <div className="mt-6 space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6">
              <h2 className="text-base font-bold text-[#0B1D33]">Data Export Request</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Download a complete JSON archive of your account profile, preferences, published
                creator portfolio, projects, and security event history.
              </p>
              <button
                type="button"
                onClick={() => void handleExportData()}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0B1D33] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download My Data Archive
              </button>
            </div>

            <div className="rounded-2xl border border-red-200 bg-red-50/40 p-6">
              <div className="flex items-center gap-2 text-red-900">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <h2 className="text-base font-bold">Account Deletion Request</h2>
              </div>

              {user.accountStatus === 'deletion_requested' ? (
                <div className="mt-3 space-y-3 text-xs text-red-900">
                  <p>
                    Your deletion request was logged on{' '}
                    {user.deletionRequestedAt
                      ? new Date(user.deletionRequestedAt).toLocaleString()
                      : 'record'}
                    .
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCancelDeletion()}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel Deletion Request
                  </button>
                </div>
              ) : (
                <form onSubmit={handleDeletionRequest} className="mt-3 space-y-3">
                  <p className="text-xs leading-relaxed text-slate-600">
                    Submit a formal request to delete your TIPSTARS account and associated records.
                  </p>
                  <textarea
                    rows={2}
                    value={deletionReason}
                    onChange={(e) => setDeletionReason(e.target.value)}
                    placeholder="Optional reason for leaving"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
                  >
                    Request Account Deletion
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
