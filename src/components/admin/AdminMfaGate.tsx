import React, { useState } from 'react';
import { KeyRound, ShieldAlert } from 'lucide-react';
import { Link } from '../../lib/router';
import { useAuth } from '../../lib/authContext';

interface AdminMfaGateProps {
  username: string;
  onEnabled: () => void;
}

export function AdminMfaGate({ username, onEnabled }: AdminMfaGateProps) {
  const { authFetch, refreshSession } = useAuth();
  const [secret, setSecret] = useState<string | null>(null);
  const [otpAuthUri, setOtpAuthUri] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartSetup = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await authFetch('/api/auth/mfa/setup', { method: 'POST' });
      const data = (await res.json()) as {
        secret?: string;
        otpAuthUri?: string;
        error?: string;
      };
      if (!res.ok || !data.secret) {
        setError(data.error || 'Could not initialize TOTP MFA setup.');
      } else {
        setSecret(data.secret);
        setOtpAuthUri(data.otpAuthUri || null);
      }
    } catch {
      setError('Network error initializing MFA setup.');
    } finally {
      setLoading(false);
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await authFetch('/api/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = (await res.json()) as { backupCodes?: string[]; error?: string };
      if (!res.ok) {
        setError(data.error || 'Invalid 6-digit verification code.');
      } else {
        setBackupCodes(data.backupCodes || []);
        await refreshSession();
        if (!data.backupCodes || data.backupCodes.length === 0) {
          onEnabled();
        }
      }
    } catch {
      setError('Network error verifying MFA code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-8">
        <div className="flex items-center gap-3">
          <ShieldAlert className="h-6 w-6 text-amber-600" aria-hidden="true" />
          <div>
            <p className="text-xs font-semibold text-amber-700">Mandatory Security Policy</p>
            <h1 className="font-display text-xl font-bold text-[#0B1D33]">
              Administrator Multi-Factor Authentication Required
            </h1>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          Administrator account <span className="font-mono text-[#0B1D33]">@{username}</span> must
          enable TOTP Multi-Factor Authentication before accessing the TIPSTARS Administration
          Portal.
        </p>

        {backupCodes ? (
          <div className="mt-6 space-y-4 border-t border-slate-200 pt-5">
            <p className="text-sm font-semibold text-[#3E8B09]">
              MFA Enabled. Save your recovery backup codes securely before entering the portal:
            </p>
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-[#0B1D33]">
              {backupCodes.map((bc) => (
                <div key={bc}>{bc}</div>
              ))}
            </div>
            <button
              type="button"
              onClick={onEnabled}
              className="w-full rounded-lg bg-[#3E8B09] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#327307] cursor-pointer"
            >
              Enter TIPSTARS Administration Portal
            </button>
          </div>
        ) : !secret ? (
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleStartSetup()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B1D33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] disabled:opacity-60 cursor-pointer"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {loading ? 'Generating TOTP Secret...' : 'Set Up Authenticator MFA'}
            </button>
            <Link
              to="/"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-[#0B1D33] hover:bg-slate-50"
            >
              Return to TIPSTARS
            </Link>
          </div>
        ) : (
          <form onSubmit={handleEnableMfa} className="mt-6 space-y-4 border-t border-slate-200 pt-5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold text-[#0B1D33]">
                1. Add this key to your authenticator app (Google Authenticator, 1Password, Authy):
              </p>
              <p className="mt-2 break-all font-mono text-sm font-bold text-[#0B1D33]">{secret}</p>
              {otpAuthUri && (
                <p className="mt-2 break-all font-mono text-[11px] text-slate-500">
                  {otpAuthUri}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0B1D33]">
                2. Enter the 6-digit verification code to activate MFA
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest text-[#0B1D33] focus:border-[#0B1D33] focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#3E8B09] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#327307] disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Activating MFA...' : 'Verify & Unlock Administration Portal'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
