import { useEffect, useState } from 'react';
import { ArrowLeft, BadgeCheck, Building2, ExternalLink, Globe, MapPin, Users } from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { getCategoryName, useCategories } from '../lib/categories';
import { ProjectCard } from '../components/Cards';
import { EmptyState } from '../components/EmptyState';
import type {
  OrganisationMemberInfo,
  OrganisationWorkspace,
  ProjectRecord,
} from '../types/tipstars';

interface PublicOrgResponse {
  organisation: OrganisationWorkspace;
  members: OrganisationMemberInfo[];
  projects: ProjectRecord[];
}

export function OrgPublicPage({ slug }: { slug: string }) {
  const { categories } = useCategories();
  const [data, setData] = useState<PublicOrgResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    fetch(`/api/org/public/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        if (!res.ok) {
          if (active) setNotFound(true);
          return;
        }
        const json = (await res.json()) as PublicOrgResponse;
        if (active) setData(json);
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    if (data?.organisation) {
      applyPageSeo({
        title: `${data.organisation.name} – Verified Organisation – TIPSTARS`,
        description:
          data.organisation.description ||
          `${data.organisation.name} verified organisation profile on TIPSTARS.`,
        path: `/org/${data.organisation.slug}`,
      });
    }
  }, [data]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="h-56 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <Link
          to="/discover"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1D33]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Discovery
        </Link>
        <div className="mt-8">
          <EmptyState
            icon={<Building2 className="h-6 w-6" aria-hidden="true" />}
            title="Verified organisation profile not found"
            description="No verified organisation profile matches this address."
            primaryAction={{ label: 'Discover Creators', to: '/discover' }}
          />
        </div>
      </div>
    );
  }

  const { organisation, members, projects } = data;

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <Link
          to="/discover"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1D33]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Discovery
        </Link>

        <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {organisation.coverImageUrl && (
            <div className="h-48 w-full border-b border-slate-200 bg-slate-100">
              <img
                src={organisation.coverImageUrl}
                alt={`${organisation.name} cover`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          )}

          <div className="p-6 sm:p-8">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
              {organisation.avatarUrl ? (
                <img
                  src={organisation.avatarUrl}
                  alt={`${organisation.name} emblem`}
                  referrerPolicy="no-referrer"
                  className="h-20 w-20 shrink-0 rounded-2xl border border-slate-200 object-cover"
                />
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 text-[#0B1D33]">
                  <Building2 className="h-9 w-9" aria-hidden="true" />
                </div>
              )}

              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#3E8B09] font-semibold">
                  <BadgeCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Verified Organisation</span>
                </div>
                <h1 className="mt-1 font-display text-2xl font-bold text-[#0B1D33] sm:text-3xl">
                  {organisation.name}
                </h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <span>{getCategoryName(categories, organisation.category || 'other')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    {organisation.country}
                  </span>
                </div>
                {organisation.description && (
                  <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-700">
                    {organisation.description}
                  </p>
                )}
                {organisation.website && (
                  <a
                    href={organisation.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E8B09] hover:underline"
                  >
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    {organisation.website}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Authorised Team Members */}
        <section className="mt-10">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
            <h2 className="text-xl font-bold text-[#0B1D33]">Authorised Team Members</h2>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
            {members.map((m) => (
              <div
                key={m.userId}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
              >
                <p className="text-sm font-semibold text-[#0B1D33]">{m.fullName}</p>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  @{m.username} · <span className="capitalize">{m.memberRole}</span>
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Projects */}
        <section className="mt-10">
          <h2 className="text-xl font-bold text-[#0B1D33]">Organisation Projects</h2>
          {projects.length > 0 ? (
            <div className="mt-4 grid gap-6 md:grid-cols-2">
              {projects.map((p) => (
                <ProjectCard key={p.id} project={p} creator={null} />
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50/50 p-6 text-sm text-slate-600">
              No public projects are attributed to {organisation.name} yet.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
