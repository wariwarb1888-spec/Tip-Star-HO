import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Compass,
  FolderKanban,
  HeartHandshake,
  Layers,
  MessageSquareQuote,
  Sparkles,
  Users,
} from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useAuth } from '../lib/authContext';
import { buildCreatorShareUrl, useCategories } from '../lib/categories';
import { CreatorCard, ProjectCard } from '../components/Cards';
import { EmptyState } from '../components/EmptyState';
import { TtsListenButton } from '../components/TtsListenButton';
import {
  OFFICIAL_LOGO_PATH,
  type CreatorProfile,
  type HomepageContentConfig,
  type ProjectRecord,
} from '../types/tipstars';

interface ProjectWithCreator {
  project: ProjectRecord;
  creator: CreatorProfile | null;
}

const HERO_NARRATION =
  'Welcome to TIPSTARS. See a build you believe in? Tip it. Discover remarkable people, support meaningful work, and help great ideas move forward.';

const HOW_IT_WORKS_NARRATION =
  'How TIPSTARS works in four steps. Step one: Create your public creator profile and publish your projects. Step two: Share your dedicated TIPSTARS support link anywhere you share your work. Step three: Supporters discover your builds, read your updates, and send direct appreciation. Step four: Keep building with transparent momentum.';

export function HomePage() {
  const { user, creator } = useAuth();
  const { categories } = useCategories();
  const [featuredCreators, setFeaturedCreators] = useState<CreatorProfile[]>([]);
  const [recentlySupported, setRecentlySupported] = useState<CreatorProfile[]>([]);
  const [trendingProjects, setTrendingProjects] = useState<ProjectWithCreator[]>([]);
  const [homeContent, setHomeContent] = useState<HomepageContentConfig | null>(null);
  const [loading, setLoading] = useState(true);

  const startCreatorPath = !user
    ? '/join'
    : creator
      ? '/studio'
      : '/creator-onboarding';
  const sampleCreatorUrl = buildCreatorShareUrl('yourname');

  useEffect(() => {
    applyPageSeo({
      title: 'TIPSTARS – See a Build You Believe In? Tip It.',
      description:
        'Discover remarkable people, support meaningful work, and help great ideas move forward on TIPSTARS.',
      path: '/',
      type: 'website',
    });

    let active = true;
    async function loadHomepageSections() {
      try {
        const [featuredRes, supportedRes, projectsRes, contentRes] = await Promise.all([
          fetch('/api/creators?tab=featured'),
          fetch('/api/creators?tab=recently-supported'),
          fetch('/api/projects?tab=trending'),
          fetch('/api/public/homepage-content'),
        ]);
        if (!active) return;

        if (featuredRes.ok) {
          const data = (await featuredRes.json()) as { creators: CreatorProfile[] };
          setFeaturedCreators(data.creators.slice(0, 3));
        }
        if (supportedRes.ok) {
          const data = (await supportedRes.json()) as { creators: CreatorProfile[] };
          setRecentlySupported(data.creators.slice(0, 3));
        }
        if (projectsRes.ok) {
          const data = (await projectsRes.json()) as { projects: ProjectWithCreator[] };
          setTrendingProjects(data.projects.slice(0, 3));
        }
        if (contentRes.ok) {
          const data = (await contentRes.json()) as { content?: HomepageContentConfig };
          if (data.content) setHomeContent(data.content);
        }
      } catch {
        // Keep genuine empty states if backend has no records
      } finally {
        if (active) setLoading(false);
      }
    }

    loadHomepageSections();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div>
      {homeContent?.announcementBanner && (
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-center text-xs font-medium text-[#0B1D33]">
          {homeContent.announcementBanner}
        </div>
      )}

      {/* 1. Hero Section */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-6xl items-stretch gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:py-24">
          <div className="flex flex-col justify-center lg:col-span-7">
            <p className="text-sm font-medium text-[#3E8B09]">
              {homeContent?.heroKicker || 'Public Creator & Project Discovery'}
            </p>
            <h1
              className="mt-3 max-w-2xl font-display font-bold tracking-tight text-[#0B1D33]"
              style={{
                fontSize: 'clamp(2.25rem, 4.2vw, 3.75rem)',
                lineHeight: 1.08,
                textWrap: 'balance',
              }}
            >
              {homeContent?.heroHeadline || 'See a Build You Believe In? Tip It.'}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              {homeContent?.heroSubheadline ||
                'Discover remarkable people, support meaningful work and help great ideas move forward.'}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Link
                to="/discover"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#0B1D33] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#132C4A] whitespace-nowrap shrink-0"
              >
                {homeContent?.primaryCtaLabel || 'Discover Creators'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to={startCreatorPath}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#0B1D33] transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {homeContent?.secondaryCtaLabel || 'Start Receiving Tips'}
              </Link>
            </div>

            <div className="mt-6">
              <TtsListenButton
                text={HERO_NARRATION}
                label="Listen to overview"
                stylePrompt="Confident, warm, crisp editorial introduction"
              />
            </div>
          </div>

          <div className="flex lg:col-span-5">
            <div className="flex w-full flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-8">
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-6">
                <img
                  src={OFFICIAL_LOGO_PATH}
                  alt="TIPSTARS – Software Developer, Turning Ideas Into Powerful Digital Solutions"
                  referrerPolicy="no-referrer"
                  className="mx-auto max-h-64 w-full object-contain"
                />
              </div>

              <div className="mt-6 space-y-3 border-t border-slate-200 pt-5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Shareable creator address</span>
                  <span>Direct appreciation</span>
                </div>
                <div className="truncate rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-xs text-[#0B1D33]">
                  {sampleCreatorUrl}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Creators */}
      <section className="border-b border-slate-200 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#0B1D33] sm:text-3xl">
                Featured Creators
              </h2>
              <p className="mt-2 max-w-xl text-sm text-slate-600 sm:text-base">
                Builders, designers, and independent thinkers sharing real work in public.
              </p>
            </div>
            <Link
              to="/discover?tab=featured"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0B1D33] hover:text-[#3E8B09] transition-colors whitespace-nowrap shrink-0"
            >
              Explore directory
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-8">
            {loading ? (
              <div className="grid gap-6 md:grid-cols-3">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-52 animate-pulse rounded-xl border border-slate-200 bg-slate-50"
                  />
                ))}
              </div>
            ) : featuredCreators.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-3">
                {featuredCreators.map((creator) => (
                  <CreatorCard key={creator.id} creator={creator} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Users className="h-5 w-5" aria-hidden="true" />}
                title="No featured creators published yet"
                description="Featured profiles appear here once creators join TIPSTARS and publish their public portfolios."
                primaryAction={{ label: 'Start Receiving Tips', to: startCreatorPath }}
                secondaryAction={{ label: 'Browse Categories', to: '/discover' }}
              />
            )}
          </div>
        </div>
      </section>

      {/* 3. Trending Projects */}
      <section className="border-b border-slate-200 bg-slate-50/60 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#0B1D33] sm:text-3xl">
                Trending Projects
              </h2>
              <p className="mt-2 max-w-xl text-sm text-slate-600 sm:text-base">
                Active builds, open tools, and works in progress gaining community attention.
              </p>
            </div>
            <Link
              to="/projects"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0B1D33] hover:text-[#3E8B09] transition-colors whitespace-nowrap shrink-0"
            >
              View all projects
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-8">
            {loading ? (
              <div className="grid gap-6 md:grid-cols-3">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : trendingProjects.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-3">
                {trendingProjects.map((item) => (
                  <ProjectCard
                    key={item.project.id}
                    project={item.project}
                    creator={item.creator}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<FolderKanban className="h-5 w-5" aria-hidden="true" />}
                title="No trending projects yet"
                description="As creators publish builds and post updates, trending projects will surface automatically here."
                primaryAction={{ label: 'Publish Your First Build', to: startCreatorPath }}
                secondaryAction={{ label: 'Explore Projects Page', to: '/projects' }}
              />
            )}
          </div>
        </div>
      </section>

      {/* 4. Recently Supported Creators */}
      <section className="border-b border-slate-200 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#0B1D33] sm:text-3xl">
                Recently Supported Creators
              </h2>
              <p className="mt-2 max-w-xl text-sm text-slate-600 sm:text-base">
                Publicly shared appreciation from supporters backing meaningful work.
              </p>
            </div>
            <Link
              to="/discover?tab=recently-supported"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0B1D33] hover:text-[#3E8B09] transition-colors whitespace-nowrap shrink-0"
            >
              See discovery directory
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-8">
            {recentlySupported.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-3">
                {recentlySupported.map((creator) => (
                  <CreatorCard key={creator.id} creator={creator} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<HeartHandshake className="h-5 w-5" aria-hidden="true" />}
                title="No public support activity recorded yet"
                description="When supporters send tips and creators opt to display public support activity, recently supported builders will appear here."
                primaryAction={{ label: 'Discover Creators', to: '/discover' }}
              />
            )}
          </div>
        </div>
      </section>

      {/* 5. Browse Categories */}
      <section className="border-b border-slate-200 bg-slate-50/60 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-[#0B1D33] sm:text-3xl">
              Browse Categories
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Explore creators and independent builds across technical, creative, and research disciplines.
            </p>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((category) => (
              <Link
                key={category.id}
                to={`/category/${category.slug}`}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 transition-colors hover:border-[#4CA60E]/60 hover:bg-slate-50/40"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-base font-semibold text-[#0B1D33] group-hover:text-[#3E8B09] transition-colors">
                      {category.name}
                    </h3>
                    <Layers className="h-4 w-4 text-slate-400 group-hover:text-[#3E8B09]" aria-hidden="true" />
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {category.description}
                  </p>
                </div>
                <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B1D33]">
                  Browse {category.shortLabel}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 6. How TIPSTARS Works */}
      <section className="border-b border-slate-200 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight text-[#0B1D33] sm:text-3xl">
                How TIPSTARS Works
              </h2>
              <p className="mt-2 text-sm text-slate-600 sm:text-base">
                A clear, direct path from discovering meaningful work to supporting the person behind it.
              </p>
            </div>
            <TtsListenButton
              text={HOW_IT_WORKS_NARRATION}
              label="Listen to steps"
              stylePrompt="Clear instructional voice explaining four simple steps"
            />
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {[
              {
                step: '01. Create Your Profile',
                body: 'Set up your public creator page with your biography, optional location, portfolio links, and published builds.',
              },
              {
                step: '02. Share Your Link',
                body: 'Every creator receives a clean, shareable public support link to place in project READMEs, posts, or videos.',
              },
              {
                step: '03. Discover & Tip',
                body: 'Visitors browse categories, read project updates, and support creators whose work genuinely matters to them.',
              },
              {
                step: '04. Share Progress',
                body: 'Publish ongoing project updates so people who believe in your build can follow what ships next.',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-6"
              >
                <h3 className="text-base font-semibold text-[#0B1D33]">{item.step}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600">{item.body}</p>
              </div>
            ))}
          </div>

          <div className="mt-8">
            <Link
              to="/how-it-works"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0B1D33] hover:text-[#3E8B09] transition-colors"
            >
              Read full guide on How It Works
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* 7. Why People Use TIPSTARS */}
      <section className="border-b border-slate-200 bg-slate-50/60 py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-[#0B1D33] sm:text-3xl">
              {homeContent?.whyHeadline || 'Why People Use TIPSTARS'}
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Built around straightforward creator visibility and authentic supporter appreciation.
            </p>
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-8 lg:col-span-6">
              <p className="text-xs font-semibold text-[#3E8B09]">For Supporters</p>
              <h3 className="mt-2 text-xl font-bold text-[#0B1D33]">
                Back real builds without noise
              </h3>
              <ul className="mt-5 space-y-3 text-sm leading-relaxed text-slate-600">
                <li>
                  Search directly by category, creator name, or voluntarily supplied location.
                </li>
                <li>
                  Inspect portfolios, published projects, and genuine progress updates before supporting.
                </li>
                <li>
                  Share creator and project pages easily with communities that care about craft.
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-8 lg:col-span-6">
              <p className="text-xs font-semibold text-[#3E8B09]">For Creators</p>
              <h3 className="mt-2 text-xl font-bold text-[#0B1D33]">
                One dedicated home for your work
              </h3>
              <ul className="mt-5 space-y-3 text-sm leading-relaxed text-slate-600">
                <li>
                  Present your biography, portfolio, social links, and active projects in one structured profile.
                </li>
                <li>
                  Keep a single shareable support link across repositories, demos, and talks.
                </li>
                <li>
                  Maintain full control over optional location sharing and public support visibility.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 8. Creator Success Stories */}
      <section className="border-b border-slate-200 bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-[#0B1D33] sm:text-3xl">
              Creator Success Stories
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Verified reflections from builders documenting how community support moved their work forward.
            </p>
          </div>

          <div className="mt-8">
              <EmptyState
                icon={<MessageSquareQuote className="h-5 w-5" aria-hidden="true" />}
                title="Creator stories will be published here"
                description="TIPSTARS only publishes verified stories from real creators and real builds. As early creators launch and reach milestones, their stories will appear in this section."
                primaryAction={{ label: 'Join as an Early Creator', to: startCreatorPath }}
                secondaryAction={{ label: 'Learn About TIPSTARS', to: '/about' }}
              />
          </div>
        </div>
      </section>

      {/* 9. Become a Creator */}
      <section className="bg-[#0B1D33] py-16 text-white sm:py-20">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-4 sm:px-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-[#65C41D]">
              {homeContent?.becomeCreatorHeadline || 'Become a Creator'}
            </p>
            <h2
              className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl"
              style={{ textWrap: 'balance' }}
            >
              Building something people rely on or care about?
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">
              Claim your public TIPSTARS profile, publish your projects, and give supporters a clear
              way to stand behind your work.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3.5 shrink-0">
            <Link
              to={startCreatorPath}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#4CA60E] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#3E8B09] whitespace-nowrap shrink-0"
            >
              Start Receiving Tips
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/discover"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-600 bg-transparent px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-white/10 whitespace-nowrap shrink-0"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              Discover Creators
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
