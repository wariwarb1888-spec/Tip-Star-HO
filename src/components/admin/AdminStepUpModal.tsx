import React, { useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';

export interface StepUpPayload {
  confirmationPhrase: string;
  confirmPassword?: string;
  confirmTotpCode?: string;
}

interface AdminStepUpModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (payload: StepUpPayload) => Promise<void>;
}

export function AdminStepUpModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm Action',
  onCancel,
  onConfirm,
}: AdminStepUpModalProps) {
  const [phrase, setPhrase] = useState('');
  const [authMode, setAuthMode] = useState<'totp' | 'password'>('totp');
  const [totpCode, setTotpCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (phrase.trim().toUpperCase() !== 'CONFIRM') {
      setError('Type CONFIRM exactly to authorize this sensitive action.');
      return;
    }
    if (authMode === 'totp' && !/^\d{6}$/.test(totpCode.trim())) {
      setError('Enter your 6-digit authenticator TOTP code.');
      return;
    }
    if (authMode === 'password' && !password) {
      setError('Enter your current administrator password.');
      return;
    }

    setSubmitting(true);
    try {
      await onConfirm({
        confirmationPhrase: phrase.trim().toUpperCase(),
        confirmTotpCode: authMode === 'totp' ? totpCode.trim() : undefined,
        confirmPassword: authMode === 'password' ? password : undefined,
      });
      setPhrase('');
      setTotpCode('');
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stepup-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
            <h2 id="stepup-modal-title" className="text-base font-bold text-[#0B1D33]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-[#0B1D33] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-slate-600">{description}</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1D33]">
              Confirmation Phrase (type <span className="font-mono">CONFIRM</span>)
            </label>
            <input
              type="text"
              required
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              placeholder="CONFIRM"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-[#0B1D33] focus:border-[#0B1D33] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center gap-2 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setAuthMode('totp')}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  authMode === 'totp'
                    ? 'bg-white text-[#0B1D33] border border-slate-200'
                    : 'text-slate-600 hover:text-[#0B1D33]'
                }`}
              >
                6-Digit Authenticator Code
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('password')}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  authMode === 'password'
                    ? 'bg-white text-[#0B1D33] border border-slate-200'
                    : 'text-slate-600 hover:text-[#0B1D33]'
                }`}
              >
                Account Password
              </button>
            </div>
          </div>

          {authMode === 'totp' ? (
            <div>
              <label className="block text-xs font-semibold text-[#0B1D33]">
                Authenticator TOTP Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest text-[#0B1D33] focus:border-[#0B1D33] focus:outline-none"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-[#0B1D33]">
                Current Administrator Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-[#0B1D33] focus:border-[#0B1D33] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              {submitting ? 'Verifying...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
