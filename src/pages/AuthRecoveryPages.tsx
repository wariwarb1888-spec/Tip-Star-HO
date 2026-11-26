import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, MailCheck, ShieldAlert } from 'lucide-react';
import { Link, useRouter } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import type { AuthenticatedUser } from '../types/tipstars';

export function VerifyEmailPage() {
  const { search } = useRouter();
  const { user, authFetch, refreshSession } = useAuth();
  const [token, setToken] = useState(() => new URLSearchParams(search).get('token') || '');
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    applyPageSeo({
      title: 'Verify Email – TIPSTARS',
      description: 'Confirm your email address for your TIPSTARS account.',
      path: '/verify-email',
    });
  }, []);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json()) as { verified?: boolean; message?: string; error?: string };
      if (!res.ok) {
        setStatus('error');
        setMessage(data.error || 'Verification failed.');
      } else {
        setStatus('success');
        setMessage(data.message || 'Email verified.');
        await refreshSession();
      }
    } catch {
      setStatus('error');
      setMessage('Network error while verifying email.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestToken = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await authFetch('/api/auth/request-verification', { method: 'POST' });
      const data = (await res.json()) as {
        message?: string;
        verificationPreviewToken?: string;
        error?: string;
      };
      if (!res.ok) {
        setStatus('error');
        setMessage(data.error || 'Could not request verification.');
      } else {
        setStatus('idle');
        setMessage(data.message || 'Verification token generated.');
        if (data.verificationPreviewToken) {
          setToken(data.verificationPreviewToken);
        }
      }
    } catch {
      setStatus('error');
      setMessage('Unable to request verification.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white py-16">
      <div className="mx-auto max-w-md px-4 sm:px-6">
        <div className="flex items-center gap-2 text-[#3E8B09]">
          <MailCheck className="h-5 w-5" aria-hidden="true" />
          <span className="text-xs font-semibold">Email Verification</span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-bold text-[#0B1D33]">
          Verify Your Email
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Paste your single-use verification token below to confirm email ownership.
        </p>

        <form
          onSubmit={handleVerify}
          className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
        >
          {message && (
            <div
              role={status === 'error' ? 'alert' : 'status'}
              className={`rounded-lg border p-3 text-xs ${
                status === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              {message}
            </div>
          )}

          <div>
            <label htmlFor="verify-token-input" className="block text-xs font-semibold text-[#0B1D33]">
              Verification Token
            </label>
            <input
              id="verify-token-input"
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste verification token"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs text-[#0B1D33]"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#0B1D33] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
          >
            {busy ? 'Verifying...' : 'Confirm Email Verification'}
          </button>

          {user && !user.emailVerified && (
            <button
              type="button"
              onClick={handleRequestToken}
              disabled={busy}
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
            >
              Request New Verification Token
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

export function PasswordResetPage() {
  const [email, setEmail] = useState('');
  const [requestMsg, setRequestMsg] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    applyPageSeo({
      title: 'Reset Password – TIPSTARS',
      description: 'Request a password reset or set a new password using your reset token.',
      path: '/reset-password',
    });
  }, []);

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setRequestMsg(null);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as { message?: string };
      setRequestMsg(data.message || 'If an account matches that email, instructions were sent.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setResetError(data.error || 'Could not reset password.');
      } else {
        setResetMsg(data.message || 'Password updated.');
        setToken('');
        setNewPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white py-14 sm:py-16">
      <div className="mx-auto max-w-2xl px-4 sm:px-6">
        <div className="flex items-center gap-2 text-[#3E8B09]">
          <KeyRound className="h-5 w-5" aria-hidden="true" />
          <span className="text-xs font-semibold">Password Management</span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-bold text-[#0B1D33]">
          Password Reset
        </h1>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <form
            onSubmit={handleRequestReset}
            className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
          >
            <h2 className="text-base font-bold text-[#0B1D33]">1. Request Reset</h2>
            <p className="text-xs text-slate-600">
              Enter your account email. Responses are uniform to protect account privacy.
            </p>
            {requestMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                {requestMsg}
              </div>
            )}
            <input
              type="email"
              required
              aria-label="Account email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-[#0B1D33] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
            >
              Send Reset Instructions
            </button>
          </form>

          <form
            onSubmit={handleConfirmReset}
            className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
          >
            <h2 className="text-base font-bold text-[#0B1D33]">2. Set New Password</h2>
            <p className="text-xs text-slate-600">
              Completing a reset automatically revokes all prior sessions.
            </p>
            {resetError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {resetError}
              </div>
            )}
            {resetMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                {resetMsg}{' '}
                <Link to="/login" className="font-semibold underline">
                  Login now
                </Link>
              </div>
            )}
            <input
              type="text"
              required
              aria-label="Reset token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Reset token"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs text-[#0B1D33]"
            />
            <input
              type="password"
              required
              minLength={8}
              aria-label="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (8+ chars)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-[#3E8B09] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#327307] cursor-pointer"
            >
              Reset Password
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AccountRecoveryPage() {
  const [identifier, setIdentifier] = useState('');
  const [requestMsg, setRequestMsg] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmMsg, setConfirmMsg] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  useEffect(() => {
    applyPageSeo({
      title: 'Account Recovery – TIPSTARS',
      description: 'Recover access to your TIPSTARS account or restore a pending deletion request.',
      path: '/recover',
    });
  }, []);

  const handleStartRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/auth/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier }),
    });
    const data = (await res.json()) as { message?: string };
    setRequestMsg(data.message || 'Recovery request processed.');
  };

  const handleConfirmRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmError(null);
    setConfirmMsg(null);
    const res = await fetch('/api/auth/recover/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newPassword }),
    });
    const data = (await res.json()) as { message?: string; error?: string };
    if (!res.ok) {
      setConfirmError(data.error || 'Could not complete recovery.');
    } else {
      setConfirmMsg(data.message || 'Account recovered.');
    }
  };

  return (
    <div className="bg-white py-14 sm:py-16">
      <div className="mx-auto max-w-2xl px-4 sm:px-6">
        <h1 className="font-display text-3xl font-bold text-[#0B1D33]">Account Recovery</h1>
        <p className="mt-2 text-sm text-slate-600">
          Restore access to your account or cancel a pending account deletion using a recovery token.
        </p>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <form
            onSubmit={handleStartRecovery}
            className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
          >
            <h2 className="text-base font-bold text-[#0B1D33]">1. Initiate Recovery</h2>
            {requestMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                {requestMsg}
              </div>
            )}
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Email or @username"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0B1D33] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
            >
              Request Recovery
            </button>
          </form>

          <form
            onSubmit={handleConfirmRecovery}
            className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
          >
            <h2 className="text-base font-bold text-[#0B1D33]">2. Complete Recovery</h2>
            {confirmError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {confirmError}
              </div>
            )}
            {confirmMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
                <span>{confirmMsg}</span>
              </div>
            )}
            <input
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Recovery token"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs text-[#0B1D33]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (8+ chars)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#3E8B09] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#327307] cursor-pointer"
            >
              Recover Account
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AdminBootstrapPage() {
  const { navigate } = useRouter();
  const { setSession } = useAuth();
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('United Kingdom');
  const [password, setPassword] = useState('');
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          username,
          email,
          country,
          password,
          bootstrapPasscode: bootstrapPasscode || undefined,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Could not claim administrator account.');
      } else {
        await setSession(data.token, data.user);
        navigate('/workspace');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white py-16">
      <div className="mx-auto max-w-md px-4 sm:px-6">
        <div className="flex items-center gap-2 text-[#0B1D33]">
          <ShieldAlert className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
          <span className="text-xs font-semibold">First-Run Setup</span>
        </div>
        <h1 className="mt-2 font-display text-2xl font-bold text-[#0B1D33]">
          Claim Initial Administrator Account
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          This one-time setup locks permanently once the first administrator is registered.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
        >
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {error}
            </div>
          )}
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Administrator full name"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
          />
          <input
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Admin username"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Admin email"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
          />
          <input
            type="text"
            required
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="Country"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
          />
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Admin password (8+ chars)"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
          />
          <input
            type="password"
            value={bootstrapPasscode}
            onChange={(e) => setBootstrapPasscode(e.target.value)}
            placeholder="Server bootstrap passcode (if configured)"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#0B1D33] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
          >
            {busy ? 'Creating Admin...' : 'Claim Administrator'}
          </button>
        </form>
      </div>
    </div>
  );
}
