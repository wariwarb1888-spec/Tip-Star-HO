import React, { useCallback, useEffect, useState } from 'react';
import { Check, EyeOff, FolderPlus, Search, Star, TrendingUp } from 'lucide-react';
import { useAuth } from '../../lib/authContext';
import type {
  CategoryInfo,
  CreatorProfile,
  HomepageContentConfig,
  ModerationReport,
  ProjectRecord,
} from '../../types/tipstars';

interface AdminContentSectionProps {
  canManageContent: boolean;
  canManageCategories: boolean;
  canModerate: boolean;
  onStatusMessage: (msg: string) => void;
}

type ContentSubTab = 'homepage' | 'curation' | 'categories' | 'reports';

export function AdminContentSection({
  canManageContent,
  canManageCategories,
  canModerate,
  onStatusMessage,
}: AdminContentSectionProps) {
  const { authFetch } = useAuth();
  const [subTab, setSubTab] = useState<ContentSubTab>(
    canManageContent ? 'homepage' : canModerate ? 'reports' : 'categories'
  );
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');

  const [categories, setCategories] = useState<CategoryInfo[]>([]);
  const [creators, setCreators] = useState<CreatorProfile[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [homepage, setHomepage] = useState<HomepageContentConfig | null>(null);

  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const loadContent = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      const res = await authFetch(`/api/admin/portal/content?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          categories: CategoryInfo[];
          creators: CreatorProfile[];
          projects: ProjectRecord[];
          reports: ModerationReport[];
          homepageContent: HomepageContentConfig | null;
        };
        setCategories(data.categories || []);
        setCreators(data.creators || []);
        setProjects(data.projects || []);
        setReports(data.reports || []);
        setHomepage(data.homepageContent || null);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, q]);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  const handleSaveHomepage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!homepage || !canManageContent) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/portal/content/homepage', {
        method: 'PATCH',
        body: JSON.stringify({
          heroKicker: homepage.heroKicker,
          heroHeadline: homepage.heroHeadline,
          heroSubheadline: homepage.heroSubheadline,
          primaryCtaLabel: homepage.primaryCtaLabel,
          secondaryCtaLabel: homepage.secondaryCtaLabel,
          whyHeadline: homepage.whyHeadline,
          becomeCreatorHeadline: homepage.becomeCreatorHeadline,
          announcementBanner: homepage.announcementBanner || null,
        }),
      });
      const json = (await res.json()) as { content?: HomepageContentConfig; error?: string };
      if (!res.ok) {
        onStatusMessage(json.error || 'Could not update homepage content.');
      } else {
        if (json.content) setHomepage(json.content);
        onStatusMessage('Homepage editorial copy published and recorded in audit log.');
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleCreatorFlag = async (
    username: string,
    patch: { isFeatured?: boolean; isTrending?: boolean; isHidden?: boolean }
  ) => {
    const res = await authFetch(
      `/api/admin/portal/creators/${encodeURIComponent(username)}/feature`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
    const json = (await res.json()) as { creator?: CreatorProfile; error?: string };
    if (!res.ok) {
      onStatusMessage(json.error || 'Unable to update creator curation.');
    } else if (json.creator) {
      setCreators((prev) => prev.map((c) => (c.username === username ? json.creator! : c)));
      onStatusMessage(`Updated creator curation for @${username}.`);
    }
  };

  const toggleProjectFlag = async (
    slug: string,
    patch: { isFeatured?: boolean; isTrending?: boolean; isHidden?: boolean }
  ) => {
    const res = await authFetch(
      `/api/admin/portal/projects/${encodeURIComponent(slug)}/feature`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
    const json = (await res.json()) as { project?: ProjectRecord; error?: string };
    if (!res.ok) {
      onStatusMessage(json.error || 'Unable to update project curation.');
    } else if (json.project) {
      setProjects((prev) => prev.map((p) => (p.slug === slug ? json.project! : p)));
      onStatusMessage(`Updated project curation for ${slug}.`);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCategories || newCatName.trim().length < 2) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: newCatName.trim(),
          description: newCatDesc.trim(),
        }),
      });
      const json = (await res.json()) as { category?: CategoryInfo; error?: string };
      if (!res.ok) {
        onStatusMessage(json.error || 'Unable to create category.');
      } else {
        setNewCatName('');
        setNewCatDesc('');
        onStatusMessage(`Category "${json.category?.name}" created.`);
        await loadContent();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCategoryActive = async (cat: CategoryInfo) => {
    const res = await authFetch(`/api/admin/categories/${encodeURIComponent(cat.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !cat.isActive }),
    });
    if (res.ok) {
      onStatusMessage(`Category "${cat.name}" ${cat.isActive ? 'archived' : 'activated'}.`);
      await loadContent();
    } else {
      const json = (await res.json()) as { error?: string };
      onStatusMessage(json.error || 'Unable to update category.');
    }
  };

  const handleUpdateReport = async (
    reportId: string,
    status: ModerationReport['status'],
    hideTarget?: boolean
  ) => {
    const res = await authFetch(`/api/admin/portal/reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        resolutionNotes: reportNotes[reportId] || undefined,
        hideTarget,
      }),
    });
    const json = (await res.json()) as { report?: ModerationReport; error?: string };
    if (!res.ok) {
      onStatusMessage(json.error || 'Unable to update moderation report.');
    } else if (json.report) {
      setReports((prev) => prev.map((r) => (r.id === reportId ? json.report! : r)));
      onStatusMessage(`Moderation report ${reportId} updated to ${status}.`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap gap-1.5">
          {canManageContent && (
            <>
              <button
                type="button"
                onClick={() => setSubTab('homepage')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                  subTab === 'homepage'
                    ? 'bg-[#0B1D33] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B1D33]'
                }`}
              >
                Homepage Content
              </button>
              <button
                type="button"
                onClick={() => setSubTab('curation')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                  subTab === 'curation'
                    ? 'bg-[#0B1D33] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B1D33]'
                }`}
              >
                Featured Creators &amp; Projects
              </button>
            </>
          )}
          {canManageCategories && (
            <button
              type="button"
              onClick={() => setSubTab('categories')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                subTab === 'categories'
                  ? 'bg-[#0B1D33] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B1D33]'
              }`}
            >
              Categories ({categories.length})
            </button>
          )}
          {canModerate && (
            <button
              type="button"
              onClick={() => setSubTab('reports')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                subTab === 'reports'
                  ? 'bg-[#0B1D33] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B1D33]'
              }`}
            >
              Reported Content ({reports.filter((r) => r.status === 'open' || r.status === 'under_review').length} open)
            </button>
          )}
        </div>

        {subTab === 'curation' && (
          <div className="relative min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter creators or projects..."
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-[#0B1D33]"
            />
          </div>
        )}
      </div>

      {loading && !homepage ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Loading editorial and moderation controls...
        </div>
      ) : null}

      {/* Homepage Content Editor */}
      {subTab === 'homepage' && homepage && canManageContent && (
        <form
          onSubmit={handleSaveHomepage}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-sm font-bold text-[#0B1D33]">Homepage Editorial Content</h2>
              <p className="mt-0.5 text-slate-600">
                Changes published here immediately update the public TIPSTARS homepage and log an
                immutable audit record.
              </p>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              Last updated: {new Date(homepage.updatedAt).toLocaleString()}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-[#0B1D33]">Hero Kicker</label>
              <input
                type="text"
                value={homepage.heroKicker}
                onChange={(e) => setHomepage({ ...homepage, heroKicker: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#0B1D33]">
                Optional Announcement Banner (leave blank to hide)
              </label>
              <input
                type="text"
                value={homepage.announcementBanner || ''}
                onChange={(e) =>
                  setHomepage({ ...homepage, announcementBanner: e.target.value || null })
                }
                placeholder="e.g. Verified payouts enabled in 7 currencies"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#0B1D33]">Hero Main Headline</label>
            <input
              type="text"
              required
              value={homepage.heroHeadline}
              onChange={(e) => setHomepage({ ...homepage, heroHeadline: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-[#0B1D33]"
            />
          </div>

          <div>
            <label className="block font-semibold text-[#0B1D33]">Hero Supporting Statement</label>
            <textarea
              rows={2}
              required
              value={homepage.heroSubheadline}
              onChange={(e) => setHomepage({ ...homepage, heroSubheadline: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-[#0B1D33]">Primary CTA Label</label>
              <input
                type="text"
                required
                value={homepage.primaryCtaLabel}
                onChange={(e) => setHomepage({ ...homepage, primaryCtaLabel: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#0B1D33]">Secondary CTA Label</label>
              <input
                type="text"
                required
                value={homepage.secondaryCtaLabel}
                onChange={(e) => setHomepage({ ...homepage, secondaryCtaLabel: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-[#0B1D33]">Why TIPSTARS Headline</label>
              <input
                type="text"
                required
                value={homepage.whyHeadline}
                onChange={(e) => setHomepage({ ...homepage, whyHeadline: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#0B1D33]">
                Become a Creator Headline
              </label>
              <input
                type="text"
                required
                value={homepage.becomeCreatorHeadline}
                onChange={(e) =>
                  setHomepage({ ...homepage, becomeCreatorHeadline: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#3E8B09] px-5 py-2.5 font-semibold text-white hover:bg-[#327307] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Publishing...' : 'Publish Homepage Copy'}
            </button>
          </div>
        </form>
      )}

      {/* Featured Creators & Projects */}
      {subTab === 'curation' && canManageContent && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-bold text-[#0B1D33]">
                Featured &amp; Trending Creators ({creators.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-200 max-h-[520px] overflow-y-auto text-xs">
              {creators.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#0B1D33]">{c.displayName}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      @{c.username} · {c.category}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleCreatorFlag(c.username, { isFeatured: !c.isFeatured })}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium cursor-pointer ${
                        c.isFeatured
                          ? 'border-[#3E8B09] bg-[#3E8B09] text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Star className="h-3 w-3" aria-hidden="true" />
                      Featured
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleCreatorFlag(c.username, { isTrending: !c.isTrending })}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium cursor-pointer ${
                        c.isTrending
                          ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <TrendingUp className="h-3 w-3" aria-hidden="true" />
                      Trending
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleCreatorFlag(c.username, { isHidden: !c.isHidden })}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium cursor-pointer ${
                        c.isHidden
                          ? 'border-red-700 bg-red-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <EyeOff className="h-3 w-3" aria-hidden="true" />
                      {c.isHidden ? 'Hidden' : 'Hide'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-bold text-[#0B1D33]">
                Featured &amp; Trending Projects ({projects.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-200 max-h-[520px] overflow-y-auto text-xs">
              {projects.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#0B1D33]">{p.title}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      @{p.creatorUsername} · {p.slug}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleProjectFlag(p.slug, { isFeatured: !p.isFeatured })}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium cursor-pointer ${
                        p.isFeatured
                          ? 'border-[#3E8B09] bg-[#3E8B09] text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Star className="h-3 w-3" aria-hidden="true" />
                      Featured
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleProjectFlag(p.slug, { isTrending: !p.isTrending })}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium cursor-pointer ${
                        p.isTrending
                          ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <TrendingUp className="h-3 w-3" aria-hidden="true" />
                      Trending
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleProjectFlag(p.slug, { isHidden: !p.isHidden })}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium cursor-pointer ${
                        p.isHidden
                          ? 'border-red-700 bg-red-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <EyeOff className="h-3 w-3" aria-hidden="true" />
                      {p.isHidden ? 'Hidden' : 'Hide'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Categories Management */}
      {subTab === 'categories' && canManageCategories && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateCategory}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs lg:col-span-4"
          >
            <div className="flex items-center gap-2">
              <FolderPlus className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[#0B1D33]">Add Category</h2>
            </div>
            <div>
              <label className="block font-semibold text-[#0B1D33]">Category Name</label>
              <input
                type="text"
                required
                minLength={2}
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="e.g. Clean Energy"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#0B1D33]">Description</label>
              <textarea
                rows={3}
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Describe builds in this category..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-[#0B1D33]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-lg bg-[#0B1D33] px-4 py-2 font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
            >
              Create Category
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-8">
            <div className="border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-bold text-[#0B1D33]">
                Platform Categories ({categories.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-200 text-xs">
              {categories.map((cat) => (
                <div key={cat.id} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div>
                    <p className="font-semibold text-[#0B1D33]">
                      {cat.name}{' '}
                      <span className="font-mono font-normal text-slate-500">({cat.slug})</span>
                    </p>
                    <p className="mt-0.5 text-slate-600">{cat.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleCategoryActive(cat)}
                    className={`inline-flex items-center gap-1 rounded border px-3 py-1 font-semibold cursor-pointer shrink-0 ${
                      cat.isActive
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border-slate-300 bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    {cat.isActive ? 'Active' : 'Archived'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Moderation Reports */}
      {subTab === 'reports' && canModerate && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3">
            <h2 className="text-sm font-bold text-[#0B1D33]">
              Reported Content &amp; Moderation Queue ({reports.length})
            </h2>
          </div>
          {reports.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              No moderation reports have been submitted.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 text-xs">
              {reports.map((rep) => (
                <div key={rep.id} className="space-y-3 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-[#0B1D33]">
                        {rep.targetType.toUpperCase()}:{' '}
                        <span className="font-mono">{rep.targetId}</span> · {rep.reason}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        Reported by {rep.reporterLabel} ·{' '}
                        {new Date(rep.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <span className="font-mono uppercase font-semibold text-[#0B1D33]">
                      {rep.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
                    {rep.details}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={reportNotes[rep.id] ?? rep.resolutionNotes ?? ''}
                      onChange={(e) =>
                        setReportNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))
                      }
                      placeholder="Moderation resolution notes..."
                      className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-[#0B1D33]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleUpdateReport(rep.id, 'under_review')}
                      className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                    >
                      Under Review
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateReport(rep.id, 'resolved_action_taken', true)
                      }
                      className="rounded bg-red-700 px-3 py-1.5 font-semibold text-white hover:bg-red-800 cursor-pointer"
                    >
                      Action Taken &amp; Hide Target
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateReport(rep.id, 'dismissed', false)}
                      className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
