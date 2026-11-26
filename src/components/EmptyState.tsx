import React from 'react';
import { Link } from '../lib/router';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  primaryAction?: {
    label: string;
    to?: string;
    onClick?: () => void;
  };
  secondaryAction?: {
    label: string;
    to?: string;
    onClick?: () => void;
  };
}

export function EmptyState({
  icon,
  title,
  description,
  primaryAction,
  secondaryAction,
}: EmptyStateProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-6 py-12 text-center sm:px-10">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#0B1D33]">
        {icon}
      </div>
      <h3 className="text-lg font-semibold text-[#0B1D33]">{title}</h3>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">{description}</p>
      {(primaryAction || secondaryAction) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {primaryAction &&
            (primaryAction.to ? (
              <Link
                to={primaryAction.to}
                className="inline-flex items-center justify-center rounded-lg bg-[#0B1D33] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#132C4A] whitespace-nowrap shrink-0"
              >
                {primaryAction.label}
              </Link>
            ) : (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="inline-flex items-center justify-center rounded-lg bg-[#0B1D33] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#132C4A] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {primaryAction.label}
              </button>
            ))}
          {secondaryAction &&
            (secondaryAction.to ? (
              <Link
                to={secondaryAction.to}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-[#0B1D33] transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {secondaryAction.label}
              </Link>
            ) : (
              <button
                type="button"
                onClick={secondaryAction.onClick}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-[#0B1D33] transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {secondaryAction.label}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
