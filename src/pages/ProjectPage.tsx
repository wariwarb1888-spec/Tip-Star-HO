import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Flag,
  FolderKanban,
  HeartHandshake,
  Plus,
  Share2,
  User,
} from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { getCategoryName, useCategories } from '../lib/categories';
import { EmptyState } from '../components/EmptyState';
import { SupportModal } from '../components/SupportModal';
import { ReportModal } from '../components/ReportModal';
import { TtsListenButton } from '../components/TtsListenButton';
import { useAuth } from '../lib/authContext';
import type {
  CreatorProfile,
  ProjectDetailResponse,
} from '../types/tipstars';

interface ProjectPageProps {
  slug: string;
  signedInCreator: CreatorProfile | null;
}

export function ProjectPage({ slug, signedInCreator }: ProjectPageProps) {
  const { authFetch } = useAuth();
  const { categories } = useCategories();
  const [data, setData] = useState<ProjectDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  // Project update form for signed-in project owner
  const [showUpdateForm, setShowUpdateForm] = useState(false);
  const [updateTitle, setUpdateTitle] = useState('');
  const [updateBody, setUpdateBody] = useState('');
  const [postingUpdate, setPostingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const loadProject = async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const res = await authFetch(`/api/projects/${encodeURIComponent(slug)}`);
      if (!res.ok) {
        setNotFound(true);
        setData(null);
      } else {
        const json = (await res.json()) as ProjectDetailResponse;
        setData(json);
      }
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProject();
  }, [slug]);

  useEffect(() => {
    if (data?.project) {
      applyPageSeo({
        title: `${data.project.title} – TIPSTARS`,
        description: data.project.summary || data.project.description.slice(0, 155),
        path: `/project/${data.project.slug}`,
        type: 'article',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'CreativeWork',
          name: data.project.title,
          description: data.project.description,
          author: {
            '@type': 'Person',
            name: data.creator?.displayName || `@${data.project.creatorUsername}`,
          },
        },
      });
    } else if (notFound) {
      applyPageSeo({
        title: `Project Not Found – TIPSTARS`,
        description: 'Explore creator builds and projects on TIPSTARS.',
        path: `/project/${slug}`,
      });
    }
  }, [data, notFound, slug]);

  const handleAddUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data?.project) return;
    setUpdateError(null);
    setPostingUpdate(true);
    try {
      const res = await authFetch(`/api/projects/${encodeURIComponent(data.project.slug)}/updates`, {
        method: 'POST',
        body: JSON.stringify({ title: updateTitle, body: updateBody }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setUpdateError(json.error || 'Unable to publish update.');
      } else {
        setUpdateTitle('');
        setUpdateBody('');
        setShowUpdateForm(false);
        await loadProject();
      }
    } catch {
      setUpdateError('Network error while posting update.');
    } finally {
      setPostingUpdate(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
      </div>
    );
  }

  if (notFound || !data) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1D33]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Projects
        </Link>
        <div className="mt-8">
          <EmptyState
            icon={<FolderKanban className="h-6 w-6" aria-hidden="true" />}
            title="Project not found"
            description="No published project matches this address yet. Explore active projects or publish your own build."
            primaryAction={{ label: 'Browse Projects', to: '/projects' }}
            secondaryAction={{ label: 'Join TIPSTARS', to: '/join' }}
          />
        </div>
      </div>
    );
  }

  const { project, creator } = data;
  const categoryName = getCategoryName(categories, project.category);
  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/project/${project.slug}`
      : `/project/${project.slug}`;
  const isOwner = signedInCreator?.username === project.creatorUsername;

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/projects"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1D33]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Projects
          </Link>

          <button
            type="button"
            onClick={() => setReportModalOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0B1D33] cursor-pointer"
          >
            <Flag className="h-3.5 w-3.5" aria-hidden="true" />
            Report Project
          </button>
        </div>

        <div className="mt-6 grid gap-10 lg:grid-cols-12">
          {/* Main Project Content */}
          <div className="lg:col-span-8">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <Link
                to={`/category/${project.category}`}
                className="font-medium text-[#0B1D33] hover:text-[#3E8B09] hover:underline"
              >
                {categoryName}
              </Link>
              <span aria-hidden="true">·</span>
              <span>Published {new Date(project.createdAt).toLocaleDateString()}</span>
              {project.status === 'archived' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-800">Archived</span>
                </>
              )}
            </div>

            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
              {project.title}
            </h1>

            <div className="mt-4">
              <TtsListenButton
                text={`${project.title}. ${project.description}`}
                label="Listen to project brief"
                stylePrompt="Clear, informative project overview"
              />
            </div>

            {/* Project Images */}
            <div className="mt-8 space-y-4">
              {project.images.length > 0 ? (
                project.images.map((src, index) =>
                  !failedImages[index] ? (
                    <div
                      key={`${src}-${index}`}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                    >
                      <img
                        src={src}
                        alt={`${project.title} visual ${index + 1}`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [index]: true }))
                        }
                        className="max-h-96 w-full object-cover"
                      />
                    </div>
                  ) : (
                    <div
                      key={`${src}-${index}-fallback`}
                      className="flex h-48 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500"
                    >
                      Project media preview unavailable
                    </div>
                  )
                )
              ) : (
                <div className="flex h-52 flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-center">
                  <FolderKanban className="h-8 w-8 text-slate-400" aria-hidden="true" />
                  <p className="mt-2 text-xs text-slate-500">
                    No project images uploaded yet
                  </p>
                </div>
              )}
            </div>

            {/* Project Description */}
            <section className="mt-8">
              <h2 className="text-lg font-bold text-[#0B1D33]">About This Build</h2>
              <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700 sm:text-base">
                {project.description}
              </p>
            </section>

            {/* Project Updates */}
            <section className="mt-12 border-t border-slate-200 pt-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h2 className="text-lg font-bold text-[#0B1D33]">Project Updates</h2>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => setShowUpdateForm((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {showUpdateForm ? 'Cancel' : 'Post Update'}
                  </button>
                )}
              </div>

              {isOwner && showUpdateForm && (
                <form
                  onSubmit={handleAddUpdate}
                  className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-5"
                >
                  {updateError && (
                    <p role="alert" className="text-xs text-red-700">
                      {updateError}
                    </p>
                  )}
                  <input
                    type="text"
                    required
                    value={updateTitle}
                    onChange={(e) => setUpdateTitle(e.target.value)}
                    placeholder="Update title (e.g. v0.2 release notes)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                  <textarea
                    required
                    rows={3}
                    value={updateBody}
                    onChange={(e) => setUpdateBody(e.target.value)}
                    placeholder="Share what changed or what milestone was reached..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                  <button
                    type="submit"
                    disabled={postingUpdate}
                    className="rounded-lg bg-[#3E8B09] px-4 py-2 text-xs font-semibold text-white hover:bg-[#327307] cursor-pointer"
                  >
                    {postingUpdate ? 'Publishing...' : 'Publish Update'}
                  </button>
                </form>
              )}

              {project.updates.length > 0 ? (
                <div className="mt-4 space-y-4">
                  {project.updates.map((upd) => (
                    <article
                      key={upd.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-base font-semibold text-[#0B1D33]">{upd.title}</h3>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          {new Date(upd.publishedAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600">
                        {upd.body}
                      </p>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50/50 p-6 text-sm text-slate-600">
                  No project updates have been published yet.
                </p>
              )}
            </section>
          </div>

          {/* Sidebar: Creator Info, Support Action, Support Activity */}
          <aside className="space-y-6 lg:col-span-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6">
              <h2 className="text-sm font-semibold text-[#0B1D33]">Support This Project</h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Help {creator ? creator.displayName : `@${project.creatorUsername}`} keep moving
                this build forward.
              </p>

              <div className="mt-5 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => setSupportModalOpen(true)}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#3E8B09] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#327307] cursor-pointer"
                >
                  <HeartHandshake className="h-4 w-4" aria-hidden="true" />
                  Send a Tip
                </button>
                <button
                  type="button"
                  onClick={() => setSupportModalOpen(true)}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  Share Project
                </button>
              </div>
            </div>

            {/* Creator Information Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-xs font-medium text-slate-500">Creator</h2>
              <div className="mt-3 flex items-center gap-3">
                {creator?.avatarUrl ? (
                  <img
                    src={creator.avatarUrl}
                    alt={`${creator.displayName} avatar`}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 rounded-xl border border-slate-200 object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-[#0B1D33]">
                    <User className="h-5 w-5" aria-hidden="true" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#0B1D33]">
                    {creator?.displayName || `@${project.creatorUsername}`}
                  </p>
                  <p className="truncate font-mono text-xs text-slate-500">
                    @{project.creatorUsername}
                  </p>
                </div>
              </div>
              {creator?.bio && (
                <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-slate-600">
                  {creator.bio}
                </p>
              )}
              <Link
                to={`/@${project.creatorUsername}`}
                className="mt-4 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
              >
                View Creator Profile
              </Link>
            </div>

            {/* Public Support Activity (only where publicly permitted) */}
            {project.publicSupportActivityPermitted && (
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <h2 className="text-sm font-semibold text-[#0B1D33]">Public Support Activity</h2>
                {project.publicSupportActivity.length > 0 ? (
                  <ul className="mt-3 space-y-3">
                    {project.publicSupportActivity.map((act) => (
                      <li
                        key={act.id}
                        className="border-b border-slate-100 pb-3 text-xs last:border-b-0 last:pb-0"
                      >
                        <p className="font-semibold text-[#0B1D33]">{act.supporterName}</p>
                        {act.note && <p className="mt-1 text-slate-600">{act.note}</p>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs leading-relaxed text-slate-500">
                    No public support activity has been recorded for this project yet.
                  </p>
                )}
              </div>
            )}
          </aside>
        </div>
      </div>

      <SupportModal
        open={supportModalOpen}
        onClose={() => setSupportModalOpen(false)}
        recipientName={project.title}
        creatorUsername={project.creatorUsername}
        projectSlug={project.slug}
        shareUrl={shareUrl}
        contextLabel="Project Support"
        supportMessage={creator?.supportMessage}
        supportEnabled={creator?.supportEnabled ?? true}
        onTipSuccess={() => void loadProject()}
      />

      <ReportModal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        targetType="project"
        targetId={project.slug}
        targetLabel={project.title}
      />
    </div>
  );
}
