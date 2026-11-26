import { useEffect, useState } from 'react';
import { Building2, HeartHandshake, Lock, Shield, Sparkles } from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import { EmptyState } from '../components/EmptyState';
import { SupporterDashboard } from '../components/dashboards/SupporterDashboard';
import { CreatorDashboard } from '../components/dashboards/CreatorDashboard';
import { OrganisationDashboard } from '../components/dashboards/OrganisationDashboard';

type DashboardExperience = 'supporter' | 'creator' | 'organisation';

export function DashboardsPage() {
  const { user, loading, organisations } = useAuth();
  const [experience, setExperience] = useState<DashboardExperience>('supporter');

  useEffect(() => {
    applyPageSeo({
      title: 'Dashboard – TIPSTARS',
      description: 'Manage your tips, creator earnings, analytics, withdrawals, and organisation workspaces on TIPSTARS.',
      path: '/dashboard',
    });
  }, []);

  useEffect(() => {
    if (!user) return;
    if (user.accountType === 'creator') {
      setExperience('creator');
    } else if (user.accountType === 'organisation') {
      setExperience('organisation');
    } else {
      setExperience('supporter');
    }
  }, [user]);

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-slate-50" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<Lock className="h-6 w-6" aria-hidden="true" />}
          title="Sign in to access your TIPSTARS Dashboard"
          description="Your Supporter, Creator, or Organisation dashboard is protected by role-enforced authentication."
          primaryAction={{ label: 'Login', to: '/login' }}
          secondaryAction={{ label: 'Join TIPSTARS', to: '/join' }}
        />
      </div>
    );
  }

  const canSeeCreator = user.accountType === 'creator';
  const canSeeOrg = user.accountType === 'organisation' || organisations.length > 0;

  return (
    <div className="bg-slate-50/60 py-10 sm:py-12 min-h-[75vh]">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#3E8B09]">
              {user.accountType} Dashboard · @{user.username}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold text-[#0B1D33] sm:text-3xl">
              {experience === 'creator'
                ? 'Creator Dashboard'
                : experience === 'organisation'
                ? 'Organisation Dashboard'
                : 'Supporter Dashboard'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canSeeCreator && (
              <button
                type="button"
                onClick={() => setExperience('creator')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                  experience === 'creator'
                    ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                    : 'border-slate-300 bg-white text-[#0B1D33] hover:bg-slate-50'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Creator Dashboard
              </button>
            )}
            {canSeeOrg && (
              <button
                type="button"
                onClick={() => setExperience('organisation')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                  experience === 'organisation'
                    ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                    : 'border-slate-300 bg-white text-[#0B1D33] hover:bg-slate-50'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                Organisation Dashboard
              </button>
            )}
            <button
              type="button"
              onClick={() => setExperience('supporter')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                experience === 'supporter'
                  ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                  : 'border-slate-300 bg-white text-[#0B1D33] hover:bg-slate-50'
              }`}
            >
              <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
              Supporter Activity
            </button>
            {user.accountType === 'administrator' && (
              <Link
                to="/admin"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
              >
                <Shield className="h-3.5 w-3.5 text-[#3E8B09]" aria-hidden="true" />
                Admin Portal
              </Link>
            )}
          </div>
        </div>

        <div className="mt-6">
          {experience === 'creator' && canSeeCreator ? (
            <CreatorDashboard />
          ) : experience === 'organisation' && canSeeOrg ? (
            <OrganisationDashboard />
          ) : (
            <SupporterDashboard />
          )}
        </div>
      </div>
    </div>
  );
}
