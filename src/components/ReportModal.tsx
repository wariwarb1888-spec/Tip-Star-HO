import React, { useState } from 'react';
import { CheckCircle2, Flag, X } from 'lucide-react';
import { useAuth } from '../lib/authContext';

interface ReportModalProps {
  open: boolean;
  onClose: () => void;
  targetType: 'creator' | 'project';
  targetId: string;
  targetLabel: string;
}

const REPORT_REASONS = [
  'Misleading claims or impersonation',
  'Spam or unwanted solicitation',
  'Harassment or abusive content',
  'Intellectual property concern',
  'Other platform policy concern',
];

export function ReportModal({
  open,
  onClose,
  targetType,
  targetId,
  targetLabel,
}: ReportModalProps) {
  const { authFetch } = useAuth();
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType,
          targetId,
          reason,
          details,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || 'Could not submit report.');
      } else {
        setSubmitted(true);
        setDetails('');
      }
    } catch {
      setError('Network error while submitting report.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSubmitted(false);
    setError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2">
            <Flag className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <h2 id="report-modal-title" className="text-lg font-bold text-[#0B1D33]">
              Report {targetType === 'creator' ? 'Creator Profile' : 'Project'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close report dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {submitted ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3E8B09]" aria-hidden="true" />
              <p>
                Thank you. Your report for <span className="font-semibold">{targetLabel}</span> has
                been logged for review by TIPSTARS moderation.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-full rounded-lg bg-[#0B1D33] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <p className="text-xs leading-relaxed text-slate-600">
              Flagging <span className="font-semibold text-[#0B1D33]">{targetLabel}</span> sends a
              review request to TIPSTARS trust and moderation administrators.
            </p>

            {error && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {error}
              </p>
            )}

            <div>
              <label htmlFor="report-reason" className="block text-xs font-semibold text-[#0B1D33]">
                Reason
              </label>
              <select
                id="report-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="report-details" className="block text-xs font-semibold text-[#0B1D33]">
                Additional Context (optional)
              </label>
              <textarea
                id="report-details"
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Provide clear context or evidence to help moderators review..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0B1D33] px-5 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
