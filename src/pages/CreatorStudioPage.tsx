import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  FolderPlus,
  HeartHandshake,
  Lock,
  MessageSquarePlus,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import { buildCreatorShareUrl, getCategoryName, useCategories } from '../lib/categories';
import { ImageUploadField } from '../components/ImageUploadField';
import { EmptyState } from '../components/EmptyState';
import { formatMinorCurrency } from '../lib/currency';
import type {
  CreatorBalanceRecord,
  CreatorNotification,
  PortfolioItem,
  ProjectRecord,
} from '../types/tipstars';

type StudioTab = 'projects' | 'profile' | 'support';

interface ActivityEntry {
  id: string;
  supporterName: string;
  note: string;
  createdAt: string;
  projectTitle: string;
  projectSlug: string;
}

export function CreatorStudioPage() {
  const { user, creator, organisations, authFetch, refreshSession } = useAuth();
  const { categories } = useCategories();

  const [tab, setTab] = useState<StudioTab>('projects');
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [notifications, setNotifications] = useState<CreatorNotification[]>([]);
  const [balances, setBalances] = useState<CreatorBalanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  // Profile form state
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [bio, setBio] = useState('');
  const [category, setCategory] = useState('technology');
  const [country, setCountry] = useState('');
  const [location, setLocation] = useState('');
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [website, setWebsite] = useState('');
  const [github, setGithub] = useState('');
  const [xLink, setXLink] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [youtube, setYoutube] = useState('');

  // Support settings state
  const [supportMessage, setSupportMessage] = useState('');
  const [supportEnabled, setSupportEnabled] = useState(true);
  const [publicSupportActivityEnabled, setPublicSupportActivityEnabled] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);

  // New project form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCat, setNewCat] = useState('technology');
  const [newOrgId, setNewOrgId] = useState('');
  const [newImages, setNewImages] = useState<string[]>([]);
  const [nextImageDraft, setNextImageDraft] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);

  // Edit existing project state
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCat, setEditCat] = useState('technology');
  const [editImages, setEditImages] = useState<string[]>([]);
  const [editImageDraft, setEditImageDraft] = useState('');

  // Project update state
  const [updateSlug, setUpdateSlug] = useState<string | null>(null);
  const [updateTitle, setUpdateTitle] = useState('');
  const [updateBody, setUpdateBody] = useState('');

  const loadStudioData = useCallback(async () => {
    if (!user || (user.accountType !== 'creator' && user.accountType !== 'administrator')) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [projRes, actRes, ntfRes, finRes] = await Promise.all([
        authFetch('/api/creators/me/projects'),
        authFetch('/api/creators/me/supporter-activity'),
        authFetch('/api/creators/me/notifications'),
        authFetch('/api/creator/financials'),
      ]);
      if (projRes.ok) {
        const d = (await projRes.json()) as { projects?: ProjectRecord[] };
        setProjects(d.projects || []);
      }
      if (actRes.ok) {
        const d = (await actRes.json()) as { activity?: ActivityEntry[] };
        setActivity(d.activity || []);
      }
      if (ntfRes.ok) {
        const d = (await ntfRes.json()) as { notifications?: CreatorNotification[] };
        setNotifications(d.notifications || []);
      }
      if (finRes.ok) {
        const d = (await finRes.json()) as { balances?: CreatorBalanceRecord[] };
        setBalances(d.balances || []);
      }
    } finally {
      setLoading(false);
    }
  }, [user, authFetch]);

  const handleMarkNotificationRead = async (id: string) => {
    const res = await authFetch(`/api/creators/me/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    }
  };

  useEffect(() => {
    applyPageSeo({
      title: 'Creator Studio – TIPSTARS',
      description: 'Manage your creator profile, publish and edit projects, upload media, and publish updates.',
      path: '/studio',
    });
  }, []);

  useEffect(() => {
    void loadStudioData();
  }, [loadStudioData]);

  useEffect(() => {
    if (creator) {
      setDisplayName(creator.displayName);
      setAvatarUrl(creator.avatarUrl || '');
      setCoverImageUrl(creator.coverImageUrl || '');
      setBio(creator.bio);
      setCategory(creator.category);
      setNewCat(creator.category);
      setCountry(creator.country || user?.country || '');
      setLocation(creator.location || '');
      setPortfolio(creator.portfolio || []);
      setWebsite(creator.socialLinks.website || '');
      setGithub(creator.socialLinks.github || '');
      setXLink(creator.socialLinks.x || '');
      setLinkedin(creator.socialLinks.linkedin || '');
      setYoutube(creator.socialLinks.youtube || '');
      setSupportMessage(creator.supportMessage || '');
      setSupportEnabled(creator.supportEnabled);
      setPublicSupportActivityEnabled(creator.publicSupportActivityEnabled);
    }
  }, [creator, user]);

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<Lock className="h-6 w-6" aria-hidden="true" />}
          title="Sign in to open Creator Studio"
          description="Creator Studio lets verified creators manage profiles, projects, media uploads, updates, and support settings."
          primaryAction={{ label: 'Login', to: '/login' }}
          secondaryAction={{ label: 'Join TIPSTARS', to: '/join' }}
        />
      </div>
    );
  }

  if (user.accountType === 'supporter' || !creator) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<FolderPlus className="h-6 w-6" aria-hidden="true" />}
          title="Complete Creator Onboarding to Unlock Studio Tools"
          description="Set up your unique creator handle, biography, and media to start publishing projects and receiving tips."
          primaryAction={{ label: 'Start Creator Onboarding', to: '/creator-onboarding' }}
          secondaryAction={{ label: 'Discover Creators', to: '/discover' }}
        />
      </div>
    );
  }

  const shareUrl = buildCreatorShareUrl(creator.username);

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleSaveProfileOrSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const res = await authFetch('/api/creators/me', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          avatarUrl,
          coverImageUrl,
          bio,
          category,
          country,
          location,
          portfolio,
          socialLinks: { website, github, x: xLink, linkedin, youtube },
          supportMessage,
          supportEnabled,
          publicSupportActivityEnabled,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setProfileFeedback(json.error || 'Could not update creator settings.');
      } else {
        await refreshSession();
        setProfileFeedback('Saved creator changes to database.');
      }
    } catch {
      setProfileFeedback('Network error while saving settings.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setProjectError(null);
    setCreatingProject(true);
    try {
      const combinedImages = nextImageDraft.trim()
        ? [...newImages, nextImageDraft.trim()]
        : newImages;
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle,
          summary: newSummary,
          description: newDesc,
          category: newCat,
          organisationId: newOrgId || undefined,
          images: combinedImages,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setProjectError(json.error || 'Could not publish project.');
      } else {
        setNewTitle('');
        setNewSummary('');
        setNewDesc('');
        setNewImages([]);
        setNextImageDraft('');
        setShowCreateForm(false);
        await loadStudioData();
      }
    } catch {
      setProjectError('Network error while publishing project.');
    } finally {
      setCreatingProject(false);
    }
  };

  const beginEditProject = (p: ProjectRecord) => {
    setEditingSlug(p.slug);
    setEditTitle(p.title);
    setEditSummary(p.summary);
    setEditDesc(p.description);
    setEditCat(p.category);
    setEditImages(p.images);
    setEditImageDraft('');
  };

  const handleSaveProjectEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSlug) return;
    const combinedImages = editImageDraft.trim()
      ? [...editImages, editImageDraft.trim()]
      : editImages;
    const res = await authFetch(`/api/projects/${encodeURIComponent(editingSlug)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: editTitle,
        summary: editSummary,
        description: editDesc,
        category: editCat,
        images: combinedImages,
      }),
    });
    if (res.ok) {
      setEditingSlug(null);
      await loadStudioData();
    }
  };

  const handleToggleArchive = async (p: ProjectRecord) => {
    const res = await authFetch(`/api/projects/${encodeURIComponent(p.slug)}/archive`, {
      method: 'PATCH',
      body: JSON.stringify({ archived: p.status !== 'archived' }),
    });
    if (res.ok) {
      await loadStudioData();
    }
  };

  const handlePostUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updateSlug) return;
    const res = await authFetch(`/api/projects/${encodeURIComponent(updateSlug)}/updates`, {
      method: 'POST',
      body: JSON.stringify({ title: updateTitle, body: updateBody }),
    });
    if (res.ok) {
      setUpdateSlug(null);
      setUpdateTitle('');
      setUpdateBody('');
      await loadStudioData();
    }
  };

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-[#3E8B09]">Creator Tools</p>
            <h1 className="mt-1 font-display text-3xl font-bold text-[#0B1D33]">
              Creator Studio
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Manage @{creator.username}, publish and edit projects, upload media, and respond to
              supporter activity.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to={`/@${creator.username}`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
            >
              View Public Page
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={handleCopyShare}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#65C41D]" /> : <Share2 className="h-3.5 w-3.5" />}
              {copied ? 'Copied Link' : 'Share Creator Page'}
            </button>
          </div>
        </div>

        {/* Shareable Permanent Link Banner */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="text-xs text-slate-600">
            Permanent support link:{' '}
            <span className="font-mono font-semibold text-[#0B1D33]">{shareUrl}</span>
          </div>
          <button
            type="button"
            onClick={handleCopyShare}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#3E8B09] hover:underline cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>

        {/* Studio Navigation Tabs */}
        <div className="mt-8 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 w-fit">
          {[
            { id: 'projects' as const, label: `Projects & Updates (${projects.length})` },
            { id: 'profile' as const, label: 'Edit Profile & Media' },
            { id: 'support' as const, label: 'Support Settings & Activity' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white text-[#0B1D33] shadow-xs'
                  : 'text-slate-600 hover:text-[#0B1D33]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* TAB 1: PROJECTS & UPDATES */}
        {tab === 'projects' && (
          <div className="mt-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-lg font-bold text-[#0B1D33]">Your Builds &amp; Projects</h2>
              <button
                type="button"
                onClick={() => setShowCreateForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#3E8B09] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#327307] cursor-pointer"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                {showCreateForm ? 'Close Form' : 'Publish New Project'}
              </button>
            </div>

            {showCreateForm && (
              <form
                onSubmit={handleCreateProject}
                className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
              >
                <h3 className="text-base font-bold text-[#0B1D33]">Publish a New Project</h3>
                {projectError && (
                  <p role="alert" className="text-xs text-red-700">
                    {projectError}
                  </p>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1D33]">Title *</label>
                    <input
                      type="text"
                      required
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Project name"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1D33]">Category *</label>
                    <select
                      value={newCat}
                      onChange={(e) => setNewCat(e.target.value)}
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

                {organisations.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-[#0B1D33]">
                      Attribute to Organisation (optional)
                    </label>
                    <select
                      value={newOrgId}
                      onChange={(e) => setNewOrgId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                    >
                      <option value="">Personal creator build</option>
                      {organisations.map((org) => (
                        <option key={org.id} value={org.id}>
                          {org.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#0B1D33]">
                    One-line Summary
                  </label>
                  <input
                    type="text"
                    value={newSummary}
                    onChange={(e) => setNewSummary(e.target.value)}
                    placeholder="Concise summary shown in discovery cards"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B1D33]">
                    Full Description *
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Explain what this build solves, milestones, and roadmap..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>

                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                  <ImageUploadField
                    label="Project Media Upload"
                    value={nextImageDraft}
                    onChange={(url) => {
                      if (url && url.startsWith('/api/media/')) {
                        setNewImages((prev) => [...prev, url]);
                        setNextImageDraft('');
                      } else {
                        setNextImageDraft(url);
                      }
                    }}
                    helperText="Upload PNG, JPEG, or WEBP project screenshots."
                  />
                  {nextImageDraft && !nextImageDraft.startsWith('/api/media/') && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewImages((prev) => [...prev, nextImageDraft.trim()]);
                        setNextImageDraft('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-[#0B1D33] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Image URL to Gallery
                    </button>
                  )}
                  {newImages.length > 0 && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {newImages.map((img, i) => (
                        <div key={`${img}-${i}`} className="relative overflow-hidden rounded-lg border border-slate-200">
                          <img src={img} alt="Uploaded preview" className="h-24 w-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setNewImages((prev) => prev.filter((_, idx) => idx !== i))}
                            aria-label="Remove project image"
                            className="absolute right-1 top-1 rounded bg-white/90 p-1 text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={creatingProject}
                  className="rounded-lg bg-[#0B1D33] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#132C4A] disabled:opacity-60 cursor-pointer"
                >
                  {creatingProject ? 'Publishing...' : 'Publish Project'}
                </button>
              </form>
            )}

            {loading ? (
              <div className="h-40 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
            ) : projects.length > 0 ? (
              <div className="space-y-4">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-slate-200 bg-white p-6"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span>{getCategoryName(categories, p.category)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize font-medium text-[#0B1D33]">{p.status}</span>
                          <span aria-hidden="true">·</span>
                          <span>{p.updates.length} updates</span>
                        </div>
                        <h3 className="mt-1 text-lg font-bold text-[#0B1D33]">
                          <Link to={`/project/${p.slug}`} className="hover:underline">
                            {p.title}
                          </Link>
                        </h3>
                        <p className="mt-1 text-sm text-slate-600">{p.summary}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => beginEditProject(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setUpdateSlug(updateSlug === p.slug ? null : p.slug)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                          Post Update
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleArchive(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                        >
                          {p.status === 'archived' ? (
                            <>
                              <ArchiveRestore className="h-3.5 w-3.5 text-[#3E8B09]" aria-hidden="true" />
                              Restore
                            </>
                          ) : (
                            <>
                              <Archive className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                              Archive
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Inline Edit Project Form */}
                    {editingSlug === p.slug && (
                      <form
                        onSubmit={handleSaveProjectEdit}
                        className="mt-5 space-y-4 border-t border-slate-200 pt-5"
                      >
                        <div className="grid gap-4 sm:grid-cols-2">
                          <input
                            type="text"
                            required
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                          />
                          <select
                            value={editCat}
                            onChange={(e) => setEditCat(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <input
                          type="text"
                          value={editSummary}
                          onChange={(e) => setEditSummary(e.target.value)}
                          placeholder="Summary"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                        />
                        <textarea
                          rows={3}
                          required
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                        />
                        <ImageUploadField
                          label="Add Project Media"
                          value={editImageDraft}
                          onChange={(url) => {
                            if (url && url.startsWith('/api/media/')) {
                              setEditImages((prev) => [...prev, url]);
                              setEditImageDraft('');
                            } else {
                              setEditImageDraft(url);
                            }
                          }}
                        />
                        {editImages.length > 0 && (
                          <div className="flex flex-wrap gap-3">
                            {editImages.map((img, i) => (
                              <div key={`${img}-${i}`} className="relative overflow-hidden rounded-lg border border-slate-200">
                                <img src={img} alt="Project media" className="h-20 w-28 object-cover" />
                                <button
                                  type="button"
                                  onClick={() => setEditImages((prev) => prev.filter((_, idx) => idx !== i))}
                                  aria-label="Remove image"
                                  className="absolute right-1 top-1 rounded bg-white/90 p-1 text-red-700 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            className="rounded-lg bg-[#3E8B09] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                          >
                            Save Project Changes
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSlug(null)}
                            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-[#0B1D33] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Inline Publish Update Form */}
                    {updateSlug === p.slug && (
                      <form
                        onSubmit={handlePostUpdate}
                        className="mt-5 space-y-3 border-t border-slate-200 pt-5"
                      >
                        <input
                          type="text"
                          required
                          value={updateTitle}
                          onChange={(e) => setUpdateTitle(e.target.value)}
                          placeholder="Update headline"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                        />
                        <textarea
                          rows={3}
                          required
                          value={updateBody}
                          onChange={(e) => setUpdateBody(e.target.value)}
                          placeholder="Share progress, release notes, or milestone details..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                        />
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            className="rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                          >
                            Publish Update
                          </button>
                          <button
                            type="button"
                            onClick={() => setUpdateSlug(null)}
                            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-[#0B1D33] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<FolderPlus className="h-5 w-5" aria-hidden="true" />}
                title="No projects published yet"
                description="Publish your first build with screenshots, category tagging, and progress updates."
                primaryAction={{
                  label: 'Publish First Project',
                  onClick: () => setShowCreateForm(true),
                }}
              />
            )}
          </div>
        )}

        {/* TAB 2: EDIT PROFILE & MEDIA */}
        {tab === 'profile' && (
          <form onSubmit={handleSaveProfileOrSupport} className="mt-8 space-y-6">
            {profileFeedback && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-medium text-[#0B1D33]">
                {profileFeedback}
              </div>
            )}

            <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-6 md:grid-cols-2">
              <ImageUploadField
                label="Profile Photograph"
                value={avatarUrl}
                onChange={setAvatarUrl}
                aspectClass="h-32 w-32"
              />
              <ImageUploadField
                label="Cover Image"
                value={coverImageUrl}
                onChange={setCoverImageUrl}
                aspectClass="h-32 w-full"
              />
            </div>

            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#0B1D33]">Display Name</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1D33]">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1D33]">Country</label>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0B1D33]">
                    City / Region (voluntary)
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1D33]">Biography</label>
                <textarea
                  rows={4}
                  required
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1D33]"
                />
              </div>

              <div className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
                <input
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="Website URL"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                />
                <input
                  type="url"
                  value={github}
                  onChange={(e) => setGithub(e.target.value)}
                  placeholder="GitHub URL"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                />
                <input
                  type="url"
                  value={xLink}
                  onChange={(e) => setXLink(e.target.value)}
                  placeholder="X URL"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                />
                <input
                  type="url"
                  value={linkedin}
                  onChange={(e) => setLinkedin(e.target.value)}
                  placeholder="LinkedIn URL"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                />
                <input
                  type="url"
                  value={youtube}
                  onChange={(e) => setYoutube(e.target.value)}
                  placeholder="YouTube URL"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33] sm:col-span-2"
                />
              </div>

              <div className="border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0B1D33]">Portfolio Entries</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPortfolio((prev) => [
                        ...prev,
                        { id: `port-${Date.now()}`, title: '', summary: '', url: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#3E8B09] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Portfolio Item
                  </button>
                </div>
                <div className="mt-3 space-y-2">
                  {portfolio.map((item, idx) => (
                    <div key={item.id} className="grid gap-2 sm:grid-cols-12">
                      <input
                        type="text"
                        placeholder="Title"
                        value={item.title}
                        onChange={(e) =>
                          setPortfolio((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x))
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:col-span-4"
                      />
                      <input
                        type="text"
                        placeholder="Summary"
                        value={item.summary}
                        onChange={(e) =>
                          setPortfolio((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, summary: e.target.value } : x))
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:col-span-4"
                      />
                      <div className="flex gap-2 sm:col-span-4">
                        <input
                          type="url"
                          placeholder="URL"
                          value={item.url || ''}
                          onChange={(e) =>
                            setPortfolio((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x))
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setPortfolio((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded-lg border border-slate-200 px-2.5 text-red-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="rounded-lg bg-[#3E8B09] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#327307] cursor-pointer"
              >
                {savingProfile ? 'Saving...' : 'Save Creator Profile'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: SUPPORT SETTINGS & SUPPORTER ACTIVITY */}
        {tab === 'support' && (
          <div className="mt-8 space-y-8">
            <form
              onSubmit={handleSaveProfileOrSupport}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6"
            >
              <h2 className="text-lg font-bold text-[#0B1D33]">Support Settings</h2>
              {profileFeedback && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-[#0B1D33]">
                  {profileFeedback}
                </p>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#0B1D33]">
                  Custom Support Message
                </label>
                <textarea
                  rows={3}
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  placeholder="Share a note explaining how supporter tips help your builds..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
                />
              </div>

              <div className="space-y-2.5 text-xs text-slate-700">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={supportEnabled}
                    onChange={(e) => setSupportEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
                  />
                  <span>Enable active Support button on creator &amp; project pages</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publicSupportActivityEnabled}
                    onChange={(e) => setPublicSupportActivityEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
                  />
                  <span>Permit public display of supporter activity notes</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="rounded-lg bg-[#0B1D33] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                {savingProfile ? 'Saving...' : 'Save Support Settings'}
              </button>
            </form>

            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#0B1D33]">
                    Creator Earnings &amp; Tip Notifications
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    Real-time notifications posted when tips are verified and credited to your
                    double-entry ledger.
                  </p>
                </div>
                <Link
                  to="/workspace"
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50"
                >
                  Open Full Financial Ledger
                </Link>
              </div>

              {balances.length > 0 && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {balances.map((b) => (
                    <div
                      key={b.currency}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs"
                    >
                      <p className="font-semibold text-[#0B1D33]">{b.currency} Balance (TEST)</p>
                      <div className="mt-2 grid grid-cols-2 gap-2 font-mono tabular-nums text-slate-600">
                        <span>Available: {formatMinorCurrency(b.availableMinor, b.currency)}</span>
                        <span>Pending: {formatMinorCurrency(b.pendingMinor, b.currency)}</span>
                        <span>Reserved: {formatMinorCurrency(b.reservedMinor, b.currency)}</span>
                        <span>Withdrawn: {formatMinorCurrency(b.withdrawnMinor, b.currency)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {notifications.length > 0 ? (
                <div className="mt-4 space-y-2.5">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-xl border p-4 text-xs ${
                        n.isRead
                          ? 'border-slate-200 bg-slate-50/50'
                          : 'border-[#3E8B09]/40 bg-emerald-50/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B1D33]">{n.title}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-slate-500 tabular-nums">
                            {new Date(n.createdAt).toLocaleString()}
                          </span>
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => void handleMarkNotificationRead(n.id)}
                              className="font-semibold text-[#3E8B09] hover:underline cursor-pointer"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-1 text-slate-700">{n.message}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5 text-xs text-slate-600">
                  No tip notifications yet. Verified test or live tips will appear here immediately.
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center gap-2">
                <HeartHandshake className="h-5 w-5 text-[#3E8B09]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-[#0B1D33]">Supporter Activity</h2>
              </div>
              {activity.length > 0 ? (
                <div className="mt-4 space-y-3">
                  {activity.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B1D33]">
                          {item.supporterName} · {item.projectTitle}
                        </span>
                        <span className="text-slate-500">
                          {new Date(item.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      {item.note && <p className="mt-1.5 text-slate-600">{item.note}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-6 text-sm text-slate-600">
                  No supporter activity has been recorded yet. Share your{' '}
                  <span className="font-mono text-[#0B1D33]">/@{creator.username}</span> link to
                  invite your first supporters.
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
