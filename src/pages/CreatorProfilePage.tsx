import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Flag,
  FolderPlus,
  Globe,
  HeartHandshake,
  MapPin,
  Share2,
  User,
} from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { buildCreatorShareUrl, getCategoryName, useCategories } from '../lib/categories';
import { EmptyState } from '../components/EmptyState';
import { ProjectCard } from '../components/Cards';
import { SupportModal } from '../components/SupportModal';
import { ReportModal } from '../components/ReportModal';
import { TtsListenButton } from '../components/TtsListenButton';
import { ImageUploadField } from '../components/ImageUploadField';
import { useAuth } from '../lib/authContext';
import type {
  CategoryId,
  CreatorDetailResponse,
  CreatorProfile,
} from '../types/tipstars';

interface CreatorProfilePageProps {
  username: string;
  signedInCreator: CreatorProfile | null;
}

export function CreatorProfilePage({ username, signedInCreator }: CreatorProfilePageProps) {
  const { user, authFetch } = useAuth();
  const { categories } = useCategories();
  const [data, setData] = useState<CreatorDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [coverError, setCoverError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [isSavedCreator, setIsSavedCreator] = useState(false);
  const [savingCreatorToggle, setSavingCreatorToggle] = useState(false);

  // Owner quick-publish project form
  const [showPublishForm, setShowPublishForm] = useState(false);
  const [projTitle, setProjTitle] = useState('');
  const [projSummary, setProjSummary] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projCategory, setProjCategory] = useState<CategoryId>('technology');
  const [projImageUrl, setProjImageUrl] = useState('');
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  const loadProfile = async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const res = await authFetch(`/api/creators/${encodeURIComponent(username)}`);
      if (!res.ok) {
        setNotFound(true);
        setData(null);
      } else {
        const json = (await res.json()) as CreatorDetailResponse;
        setData(json);
        setProjCategory(json.creator.category);
        setAvatarError(false);
        setCoverError(false);
      }
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProfile();
  }, [username]);

  useEffect(() => {
    if (!user) {
      setIsSavedCreator(false);
      return;
    }
    authFetch(`/api/supporters/saved-creators/${encodeURIComponent(username)}/status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { saved?: boolean } | null) => {
        if (d && typeof d.saved === 'boolean') setIsSavedCreator(d.saved);
      })
      .catch(() => {});
  }, [user, username, authFetch]);

  const handleToggleSaveCreator = async () => {
    if (!user || !data?.creator) return;
    setSavingCreatorToggle(true);
    try {
      const res = await authFetch(
        `/api/supporters/saved-creators/${encodeURIComponent(data.creator.username)}`,
        { method: isSavedCreator ? 'DELETE' : 'POST' }
      );
      if (res.ok) {
        setIsSavedCreator((prev) => !prev);
      }
    } finally {
      setSavingCreatorToggle(false);
    }
  };

  useEffect(() => {
    if (data?.creator) {
      const c = data.creator;
      applyPageSeo({
        title: `${c.displayName} (@${c.username}) – TIPSTARS`,
        description: c.bio.slice(0, 155),
        path: `/@${c.username}`,
        type: 'profile',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'ProfilePage',
          mainEntity: {
            '@type': 'Person',
            name: c.displayName,
            alternateName: `@${c.username}`,
            description: c.bio,
          },
        },
      });
    } else if (notFound) {
      applyPageSeo({
        title: `@${username} – Creator Profile – TIPSTARS`,
        description: `View creator profile and published projects for @${username} on TIPSTARS.`,
        path: `/@${username}`,
      });
    }
  }, [data, notFound, username]);

  const publicSupportUrl = buildCreatorShareUrl(data?.creator.username || username);

  const handleCopySupportLink = async () => {
    try {
      await navigator.clipboard.writeText(publicSupportUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleShareProfile = async () => {
    if (navigator.share && data?.creator) {
      try {
        await navigator.share({
          title: `${data.creator.displayName} on TIPSTARS`,
          text: data.creator.bio,
          url: publicSupportUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopySupportLink();
  };

  const handlePublishProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data?.creator) return;
    setPublishError(null);
    setPublishing(true);
    try {
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: projTitle,
          summary: projSummary,
          description: projDesc,
          category: projCategory,
          images: projImageUrl.trim() ? [projImageUrl.trim()] : [],
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setPublishError(json.error || 'Could not publish project.');
      } else {
        setProjTitle('');
        setProjSummary('');
        setProjDesc('');
        setProjImageUrl('');
        setShowPublishForm(false);
        await loadProfile();
      }
    } catch {
      setPublishError('Network error while publishing project.');
    } finally {
      setPublishing(false);
    }
  };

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
          Back to Discover
        </Link>
        <div className="mt-8">
          <EmptyState
            icon={<User className="h-6 w-6" aria-hidden="true" />}
            title={`@${username} has not published a profile yet`}
            description="No creator profile exists at this handle yet. If this is your handle, you can claim it now and publish your biography, portfolio, and projects."
            primaryAction={{ label: 'Start Creator Onboarding', to: '/creator-onboarding' }}
            secondaryAction={{ label: 'Discover Creators', to: '/discover' }}
          />
        </div>
      </div>
    );
  }

  const { creator, projects, recentPublicSupport } = data;
  const categoryName = getCategoryName(categories, creator.category);
  const isOwner = signedInCreator?.username === creator.username;

  const socialEntries = [
    { label: 'Website', href: creator.socialLinks.website },
    { label: 'GitHub', href: creator.socialLinks.github },
    { label: 'X / Twitter', href: creator.socialLinks.x },
    { label: 'LinkedIn', href: creator.socialLinks.linkedin },
    { label: 'YouTube', href: creator.socialLinks.youtube },
  ].filter((item): item is { label: string; href: string } => Boolean(item.href));

  const placeLabel = [creator.location, creator.country].filter(Boolean).join(', ');

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/discover"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1D33]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Discover
          </Link>

          <div className="flex items-center gap-3">
            {isOwner && (
              <Link
                to="/studio"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                Open Creator Studio
              </Link>
            )}
            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0B1D33] cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              Report
            </button>
          </div>
        </div>

        {/* Creator Header Card */}
        <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {creator.coverImageUrl && !coverError && (
            <div className="h-48 w-full border-b border-slate-200 bg-slate-100 sm:h-56">
              <img
                src={creator.coverImageUrl}
                alt={`${creator.displayName} cover banner`}
                referrerPolicy="no-referrer"
                onError={() => setCoverError(true)}
                className="h-full w-full object-cover"
              />
            </div>
          )}

          <div className="p-6 sm:p-8">
            <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                {creator.avatarUrl && !avatarError ? (
                  <img
                    src={creator.avatarUrl}
                    alt={`${creator.displayName} profile photograph`}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="h-24 w-24 shrink-0 rounded-2xl border border-slate-200 object-cover"
                  />
                ) : (
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 text-[#0B1D33]">
                    <User className="h-10 w-10" aria-hidden="true" />
                  </div>
                )}

                <div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-[#0B1D33] sm:text-3xl">
                    {creator.displayName}
                  </h1>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                    <span className="font-mono text-slate-700">@{creator.username}</span>
                    <span aria-hidden="true">·</span>
                    <Link
                      to={`/category/${creator.category}`}
                      className="font-medium text-[#0B1D33] hover:text-[#3E8B09] hover:underline"
                    >
                      {categoryName}
                    </Link>
                    {placeLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                          {placeLabel}
                        </span>
                      </>
                    )}
                  </div>

                  <p className="mt-4 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-slate-700 sm:text-base">
                    {creator.bio}
                  </p>

                  {creator.supportMessage && (
                    <p className="mt-4 rounded-lg border-l-4 border-[#4CA60E] bg-slate-50 px-4 py-2.5 text-sm text-[#0B1D33]">
                      {creator.supportMessage}
                    </p>
                  )}

                  <div className="mt-4">
                    <TtsListenButton
                      text={`${creator.displayName}. ${creator.bio}`}
                      label="Listen to bio"
                      stylePrompt="Natural, friendly biography reading"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 md:flex-col md:items-stretch shrink-0">
                <button
                  type="button"
                  onClick={() => setSupportModalOpen(true)}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#3E8B09] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#327307] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <HeartHandshake className="h-4 w-4" aria-hidden="true" />
                  Send a Tip
                </button>
                <button
                  type="button"
                  onClick={handleShareProfile}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-[#0B1D33] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  Share Profile
                </button>
                {user && !isOwner && (
                  <button
                    type="button"
                    disabled={savingCreatorToggle}
                    onClick={() => void handleToggleSaveCreator()}
                    className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isSavedCreator
                        ? 'border-[#4CA60E] bg-emerald-50 text-[#3E8B09]'
                        : 'border-slate-300 bg-white text-[#0B1D33] hover:bg-slate-50'
                    }`}
                  >
                    <Bookmark
                      className={`h-4 w-4 ${isSavedCreator ? 'fill-[#3E8B09]' : ''}`}
                      aria-hidden="true"
                    />
                    {isSavedCreator ? 'Saved Creator' : 'Save Creator'}
                  </button>
                )}
              </div>
            </div>

            {/* Public Support Link & Social Links */}
            <div className="mt-8 grid gap-6 border-t border-slate-200 pt-6 md:grid-cols-12">
              <div className="md:col-span-7">
                <p className="text-xs font-medium text-slate-500">Permanent Public Support Link</p>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    aria-label="Public support link"
                    value={publicSupportUrl}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-[#0B1D33] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopySupportLink}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#3E8B09]" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="md:col-span-5">
                <p className="text-xs font-medium text-slate-500">Social Links</p>
                {socialEntries.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {socialEntries.map((link) => (
                      <a
                        key={link.label}
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-[#0B1D33] hover:border-slate-300 hover:bg-slate-100"
                      >
                        <Globe className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        {link.label}
                        <ExternalLink className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">No external social links added.</p>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Portfolio Section */}
        <section className="mt-12">
          <h2 className="text-xl font-bold text-[#0B1D33]">Portfolio</h2>
          {creator.portfolio.length > 0 ? (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {creator.portfolio.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-5"
                >
                  <div>
                    <h3 className="text-base font-semibold text-[#0B1D33]">{item.title}</h3>
                    {item.summary && (
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{item.summary}</p>
                    )}
                  </div>
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E8B09] hover:underline"
                    >
                      Open portfolio link
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50/50 p-6 text-sm text-slate-600">
              No standalone portfolio entries have been added yet.
            </p>
          )}
        </section>

        {/* Published Projects Section */}
        <section className="mt-12">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-xl font-bold text-[#0B1D33]">Published Projects</h2>
            {isOwner && (
              <button
                type="button"
                onClick={() => setShowPublishForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                {showPublishForm ? 'Cancel' : 'Publish New Project'}
              </button>
            )}
          </div>

          {isOwner && showPublishForm && (
            <form
              onSubmit={handlePublishProject}
              className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-6"
            >
              <h3 className="text-base font-semibold text-[#0B1D33]">Publish a Project</h3>
              {publishError && (
                <p role="alert" className="text-sm text-red-700">
                  {publishError}
                </p>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Project Title</label>
                  <input
                    type="text"
                    required
                    value={projTitle}
                    onChange={(e) => setProjTitle(e.target.value)}
                    placeholder="e.g. Open Telemetry CLI"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Category</label>
                  <select
                    value={projCategory}
                    onChange={(e) => setProjCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  One-line Summary (optional)
                </label>
                <input
                  type="text"
                  value={projSummary}
                  onChange={(e) => setProjSummary(e.target.value)}
                  placeholder="Short summary for discovery cards"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Description</label>
                <textarea
                  required
                  rows={4}
                  value={projDesc}
                  onChange={(e) => setProjDesc(e.target.value)}
                  placeholder="Explain what you are building, why it matters, and what support enables..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
              </div>
              <ImageUploadField
                label="Project Cover Media (optional)"
                value={projImageUrl}
                onChange={setProjImageUrl}
              />
              <button
                type="submit"
                disabled={publishing}
                className="rounded-lg bg-[#3E8B09] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#327307] disabled:opacity-60 cursor-pointer"
              >
                {publishing ? 'Publishing...' : 'Publish Project'}
              </button>
            </form>
          )}

          {projects.length > 0 ? (
            <div className="mt-4 grid gap-6 md:grid-cols-2">
              {projects.map((project) => (
                <div key={project.id} className="space-y-2">
                  {project.status === 'archived' && (
                    <p className="text-xs font-medium text-amber-800">
                      Archived (only visible to you)
                    </p>
                  )}
                  <ProjectCard project={project} creator={creator} />
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50/50 p-6 text-sm text-slate-600">
              {creator.displayName} has not published any projects yet.
            </p>
          )}
        </section>

        {/* Public Support Activity (only when permitted) */}
        {creator.publicSupportActivityEnabled && (
          <section className="mt-12">
            <h2 className="text-xl font-bold text-[#0B1D33]">Public Support Activity</h2>
            {recentPublicSupport.length > 0 ? (
              <div className="mt-4 space-y-3">
                {recentPublicSupport.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1D33]">{entry.supporterName}</span>
                      <span className="text-xs text-slate-500">
                        {new Date(entry.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    {entry.note && <p className="mt-1 text-slate-600">{entry.note}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50/50 p-6 text-sm text-slate-600">
                No public support activity has been recorded yet.
              </p>
            )}
          </section>
        )}
      </div>

      <SupportModal
        open={supportModalOpen}
        onClose={() => setSupportModalOpen(false)}
        recipientName={creator.displayName}
        creatorUsername={creator.username}
        shareUrl={publicSupportUrl}
        contextLabel="Creator Support"
        supportMessage={creator.supportMessage}
        supportEnabled={creator.supportEnabled}
        onTipSuccess={() => void loadProfile()}
      />

      <ReportModal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        targetType="creator"
        targetId={creator.username}
        targetLabel={`${creator.displayName} (@${creator.username})`}
      />
    </div>
  );
}
