import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Link, useRouter } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import { buildCreatorShareUrl, useCategories } from '../lib/categories';
import { ImageUploadField } from '../components/ImageUploadField';
import { EmptyState } from '../components/EmptyState';
import type { PortfolioItem } from '../types/tipstars';

export function CreatorOnboardingPage() {
  const { navigate } = useRouter();
  const { user, creator, authFetch, refreshSession } = useAuth();
  const { categories } = useCategories();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    available?: boolean;
    reason?: string;
  }>({ checking: false });
  const [avatarUrl, setAvatarUrl] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [bio, setBio] = useState('');
  const [category, setCategory] = useState('technology');
  const [country, setCountry] = useState('');
  const [location, setLocation] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportEnabled, setSupportEnabled] = useState(true);
  const [publicSupportActivityEnabled, setPublicSupportActivityEnabled] = useState(true);

  const [website, setWebsite] = useState('');
  const [github, setGithub] = useState('');
  const [xLink, setXLink] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [youtube, setYoutube] = useState('');

  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedHandle, setSavedHandle] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    applyPageSeo({
      title: 'Creator Onboarding – TIPSTARS',
      description:
        'Set up your TIPSTARS creator profile, choose your handle, upload media, and publish your permanent support link.',
      path: '/creator-onboarding',
    });
  }, []);

  useEffect(() => {
    if (creator) {
      setDisplayName(creator.displayName);
      setUsername(creator.username);
      setAvatarUrl(creator.avatarUrl || '');
      setCoverImageUrl(creator.coverImageUrl || '');
      setBio(creator.bio);
      setCategory(creator.category);
      setCountry(creator.country || user?.country || '');
      setLocation(creator.location || '');
      setSupportMessage(creator.supportMessage || '');
      setSupportEnabled(creator.supportEnabled);
      setPublicSupportActivityEnabled(creator.publicSupportActivityEnabled);
      setPortfolio(creator.portfolio || []);
      setWebsite(creator.socialLinks.website || '');
      setGithub(creator.socialLinks.github || '');
      setXLink(creator.socialLinks.x || '');
      setLinkedin(creator.socialLinks.linkedin || '');
      setYoutube(creator.socialLinks.youtube || '');
    } else if (user) {
      setDisplayName(user.fullName);
      setUsername(user.username);
      setCountry(user.country);
    }
  }, [creator, user]);

  useEffect(() => {
    if (!user || creator || !username.trim()) return;
    const handle = username.trim();
    const timer = setTimeout(async () => {
      setUsernameStatus({ checking: true });
      try {
        const res = await authFetch(
          `/api/creators/check-username?username=${encodeURIComponent(handle)}`
        );
        const data = (await res.json()) as {
          available?: boolean;
          reason?: string;
        };
        setUsernameStatus({
          checking: false,
          available: data.available,
          reason: data.reason,
        });
      } catch {
        setUsernameStatus({ checking: false });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [username, user, creator, authFetch]);

  if (!user) {
    return (
      <div className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-8 sm:p-10">
            <p className="text-sm font-medium text-[#3E8B09]">Creator Onboarding</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
              Launch Your Public Creator Home on TIPSTARS
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
              Publish your work, share your biography and portfolio, connect your social channels,
              and receive a permanent <span className="font-mono text-[#0B1D33]">/@username</span>{' '}
              support link for everything you build.
            </p>
            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              {[
                {
                  title: '1. Reserve your handle',
                  body: 'Claim a unique username that anchors your permanent shareable creator page.',
                },
                {
                  title: '2. Showcase your builds',
                  body: 'Upload your profile photo, cover banner, portfolio links, and project updates.',
                },
                {
                  title: '3. Invite direct support',
                  body: 'Write a personal support message and share your page anywhere your community gathers.',
                },
              ].map((step) => (
                <div key={step.title} className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-[#0B1D33]">{step.title}</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{step.body}</p>
                </div>
              ))}
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/join"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#0B1D33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#132C4A]"
              >
                Create Account &amp; Start Onboarding
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/login"
                className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#0B1D33] hover:bg-slate-50"
              >
                Sign In to Existing Account
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (user.accountType !== 'supporter' && user.accountType !== 'creator') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<UserPlus className="h-6 w-6" aria-hidden="true" />}
          title="Creator onboarding is for individual Supporter or Creator accounts"
          description="Your current session uses an Organisation or Administrator account. Use your dedicated Role Workspace to manage your organisation profile or platform settings."
          primaryAction={{ label: 'Open Role Workspace', to: '/workspace' }}
        />
      </div>
    );
  }

  const addPortfolioRow = () => {
    setPortfolio((prev) => [
      ...prev,
      { id: `port-${Date.now()}`, title: '', summary: '', url: '' },
    ]);
  };

  const updatePortfolioRow = (idx: number, patch: Partial<PortfolioItem>) => {
    setPortfolio((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const removePortfolioRow = (idx: number) => {
    setPortfolio((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authFetch('/api/creators/onboard', {
        method: 'POST',
        body: JSON.stringify({
          displayName,
          username,
          avatarUrl,
          coverImageUrl,
          bio,
          category,
          country,
          location,
          supportMessage,
          supportEnabled,
          publicSupportActivityEnabled,
          portfolio,
          socialLinks: {
            website,
            github,
            x: xLink,
            linkedin,
            youtube,
          },
        }),
      });
      const data = (await res.json()) as {
        creator?: { username: string };
        error?: string;
      };
      if (!res.ok || !data.creator) {
        setError(data.error || 'Could not save creator onboarding details.');
      } else {
        await refreshSession();
        setSavedHandle(data.creator.username);
      }
    } catch {
      setError('Network error while saving your creator profile.');
    } finally {
      setSubmitting(false);
    }
  };

  const previewShareUrl = buildCreatorShareUrl(savedHandle || username || user.username);

  const handleCopyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(previewShareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-4xl px-4 sm:px-6">
        {/* Creator Introduction Header */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 sm:p-8">
          <div className="flex items-center gap-2 text-[#3E8B09]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span className="text-xs font-semibold">Creator Onboarding</span>
          </div>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
            {creator ? 'Update Your Creator Setup' : 'Set Up Your TIPSTARS Creator Profile'}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
            Introduce yourself, upload your profile photo and cover banner, organize your
            portfolio, and configure how supporters see and back your work.
          </p>
        </div>

        {savedHandle && (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
            <div className="flex items-center gap-2 text-[#3E8B09]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span className="text-sm font-semibold">Creator Profile Published</span>
            </div>
            <p className="mt-2 text-sm text-[#0B1D33]">
              Your permanent public creator support link is ready:
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                value={buildCreatorShareUrl(savedHandle)}
                aria-label="Permanent creator support link"
                className="min-w-[260px] flex-1 rounded-lg border border-emerald-300 bg-white px-3 py-2 font-mono text-xs text-[#0B1D33]"
              />
              <button
                type="button"
                onClick={handleCopyShareUrl}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1D33] cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#3E8B09]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Link'}
              </button>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate(`/@${savedHandle}`)}
                className="rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
              >
                View Public Profile
              </button>
              <button
                type="button"
                onClick={() => navigate('/studio')}
                className="rounded-lg bg-[#3E8B09] px-4 py-2 text-xs font-semibold text-white hover:bg-[#327307] cursor-pointer"
              >
                Open Creator Studio &amp; Publish a Project
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-8 space-y-8">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          {/* Step 1: Identity & Handle */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-bold text-[#0B1D33]">1. Handle &amp; Basic Profile</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="onb-display-name" className="block text-xs font-semibold text-[#0B1D33]">
                  Display Name *
                </label>
                <input
                  id="onb-display-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
                />
              </div>

              <div>
                <label htmlFor="onb-username" className="block text-xs font-semibold text-[#0B1D33]">
                  Username (Permanent Handle) *
                </label>
                <input
                  id="onb-username"
                  type="text"
                  required
                  disabled={Boolean(creator)}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-[#0B1D33] disabled:bg-slate-100"
                />
                {!creator && username.trim() && (
                  <p className="mt-1 text-xs">
                    {usernameStatus.checking ? (
                      <span className="text-slate-500">Checking handle availability...</span>
                    ) : usernameStatus.available ? (
                      <span className="text-[#3E8B09]">@{username} is available</span>
                    ) : usernameStatus.reason ? (
                      <span className="text-red-700">{usernameStatus.reason}</span>
                    ) : null}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              Public profile URL:{' '}
              <span className="font-mono font-semibold text-[#0B1D33]">{previewShareUrl}</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="onb-category" className="block text-xs font-semibold text-[#0B1D33]">
                  Primary Category *
                </label>
                <select
                  id="onb-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#0B1D33]"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="onb-country" className="block text-xs font-semibold text-[#0B1D33]">
                  Country *
                </label>
                <input
                  id="onb-country"
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="e.g. United Kingdom"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
                />
              </div>
              <div>
                <label htmlFor="onb-location" className="block text-xs font-semibold text-[#0B1D33]">
                  City / Region (voluntary)
                </label>
                <input
                  id="onb-location"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Optional city or region"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="onb-bio" className="block text-xs font-semibold text-[#0B1D33]">
                Creator Biography * (minimum 10 characters)
              </label>
              <textarea
                id="onb-bio"
                required
                minLength={10}
                rows={4}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tell supporters what you build, explore, or craft..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1D33]"
              />
            </div>
          </section>

          {/* Step 2: Profile & Cover Media */}
          <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-bold text-[#0B1D33]">2. Profile Photograph &amp; Cover Image</h2>
            <div className="grid gap-6 md:grid-cols-2">
              <ImageUploadField
                label="Profile Photograph"
                value={avatarUrl}
                onChange={setAvatarUrl}
                aspectClass="h-36 w-36"
                helperText="PNG, JPEG, or WEBP up to 5 MB."
              />
              <ImageUploadField
                label="Cover Banner Image"
                value={coverImageUrl}
                onChange={setCoverImageUrl}
                aspectClass="h-36 w-full"
                helperText="Wide banner displayed at the top of your creator page."
              />
            </div>
          </section>

          {/* Step 3: Portfolio & Social Links */}
          <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-[#0B1D33]">3. Portfolio &amp; Social Links</h2>
              <button
                type="button"
                onClick={addPortfolioRow}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Portfolio Item
              </button>
            </div>

            {portfolio.length > 0 ? (
              <div className="space-y-3">
                {portfolio.map((item, idx) => (
                  <div
                    key={item.id}
                    className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      placeholder="Work title"
                      value={item.title}
                      onChange={(e) => updatePortfolioRow(idx, { title: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33] sm:col-span-4"
                    />
                    <input
                      type="text"
                      placeholder="Brief summary"
                      value={item.summary}
                      onChange={(e) => updatePortfolioRow(idx, { summary: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33] sm:col-span-4"
                    />
                    <div className="flex items-center gap-2 sm:col-span-4">
                      <input
                        type="url"
                        placeholder="https://..."
                        value={item.url || ''}
                        onChange={(e) => updatePortfolioRow(idx, { url: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                      />
                      <button
                        type="button"
                        onClick={() => removePortfolioRow(idx)}
                        aria-label="Remove portfolio item"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                No portfolio items added yet. Click &ldquo;Add Portfolio Item&rdquo; to highlight prior
                work or external showcases.
              </p>
            )}

            <div className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
              <input
                type="url"
                aria-label="Website URL"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="Personal or studio website (https://...)"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs text-[#0B1D33]"
              />
              <input
                type="url"
                aria-label="GitHub URL"
                value={github}
                onChange={(e) => setGithub(e.target.value)}
                placeholder="GitHub URL"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs text-[#0B1D33]"
              />
              <input
                type="url"
                aria-label="X URL"
                value={xLink}
                onChange={(e) => setXLink(e.target.value)}
                placeholder="X / Twitter URL"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs text-[#0B1D33]"
              />
              <input
                type="url"
                aria-label="LinkedIn URL"
                value={linkedin}
                onChange={(e) => setLinkedin(e.target.value)}
                placeholder="LinkedIn URL"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs text-[#0B1D33]"
              />
              <input
                type="url"
                aria-label="YouTube URL"
                value={youtube}
                onChange={(e) => setYoutube(e.target.value)}
                placeholder="YouTube URL"
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs text-[#0B1D33] sm:col-span-2"
              />
            </div>
          </section>

          {/* Step 4: Support Message & Settings */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-bold text-[#0B1D33]">4. Support Message &amp; Visibility</h2>
            <div>
              <label htmlFor="onb-support-msg" className="block text-xs font-semibold text-[#0B1D33]">
                Personal Support Message (shown to supporters)
              </label>
              <textarea
                id="onb-support-msg"
                rows={2}
                value={supportMessage}
                onChange={(e) => setSupportMessage(e.target.value)}
                placeholder="e.g. Your tips fund server costs and weekly open-source releases."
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
                <span>Enable supporter button and public support link on my creator page</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={publicSupportActivityEnabled}
                  onChange={(e) => setPublicSupportActivityEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
                />
                <span>Show permitted supporter appreciation notes publicly on my profile</span>
              </label>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <Link to="/studio" className="text-xs font-semibold text-[#0B1D33] hover:underline">
              Go to Creator Studio
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#3E8B09] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#327307] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Saving Profile...' : 'Save & Publish Creator Profile'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
