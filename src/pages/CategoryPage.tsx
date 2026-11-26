import { useEffect, useState } from 'react';
import { ArrowLeft, FolderKanban, Layers, Search, Users } from 'lucide-react';
import { Link } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useCategories } from '../lib/categories';
import { CreatorCard, ProjectCard } from '../components/Cards';
import { EmptyState } from '../components/EmptyState';
import type { CreatorProfile, ProjectRecord } from '../types/tipstars';

interface ProjectWithCreator {
  project: ProjectRecord;
  creator: CreatorProfile | null;
}

export function CategoryPage({ slug }: { slug: string }) {
  const { categories } = useCategories();
  const activeCategory = categories.find((c) => c.slug === slug || c.id === slug);

  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'az'>('newest');
  const [creators, setCreators] = useState<CreatorProfile[]>([]);
  const [projects, setProjects] = useState<ProjectWithCreator[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const title = activeCategory ? `${activeCategory.name} – TIPSTARS` : 'Category – TIPSTARS';
    applyPageSeo({
      title,
      description:
        activeCategory?.description ||
        'Explore creators and builds by category on TIPSTARS.',
      path: `/category/${slug}`,
    });
  }, [activeCategory, slug]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    params.set('category', activeCategory?.id || slug);
    params.set('sort', sort);
    if (search.trim()) params.set('search', search.trim());

    Promise.all([
      fetch(`/api/creators?${params.toString()}`).then((r) => r.json()),
      fetch(`/api/projects?${params.toString()}`).then((r) => r.json()),
    ])
      .then(
        ([cData, pData]: [
          { creators?: CreatorProfile[] },
          { projects?: ProjectWithCreator[] },
        ]) => {
          if (!active) return;
          setCreators(cData.creators || []);
          setProjects(pData.projects || []);
        }
      )
      .catch(() => {
        if (active) {
          setCreators([]);
          setProjects([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [activeCategory?.id, slug, search, sort]);

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Link
          to="/discover"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1D33]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All Categories &amp; Discovery
        </Link>

        <div className="mt-6 flex flex-wrap items-end justify-between gap-6 border-b border-slate-200 pb-8">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E8B09]">
              <Layers className="h-4 w-4" aria-hidden="true" />
              TIPSTARS Category
            </div>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
              {activeCategory ? activeCategory.name : slug}
            </h1>
            <p className="mt-2 text-base text-slate-600">
              {activeCategory?.description ||
                'Discover creators and projects published in this discipline.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter within category"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search in category..."
                className="rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-[#0B1D33]"
              />
            </div>

            <select
              aria-label="Sort results"
              value={sort}
              onChange={(e) => setSort(e.target.value as 'newest' | 'oldest' | 'az')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0B1D33]"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="az">Sort: A–Z</option>
            </select>
          </div>
        </div>

        {/* Category Switcher */}
        <div className="mt-5 flex flex-wrap gap-2">
          {categories.map((c) => {
            const active = c.slug === slug || c.id === slug;
            return (
              <Link
                key={c.id}
                to={`/category/${c.slug}`}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {c.name}
              </Link>
            );
          })}
        </div>

        {/* Creators in Category */}
        <section className="mt-10">
          <h2 className="text-xl font-bold text-[#0B1D33]">Creators</h2>
          <div className="mt-4">
            {loading ? (
              <div className="h-44 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
            ) : creators.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-3">
                {creators.map((c) => (
                  <CreatorCard key={c.id} creator={c} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Users className="h-5 w-5" aria-hidden="true" />}
                title={`No creators published in ${activeCategory?.name || slug} yet`}
                description="Creators joining this discipline will appear automatically here once they publish their profile."
                primaryAction={{ label: 'Become a Creator', to: '/creator-onboarding' }}
              />
            )}
          </div>
        </section>

        {/* Projects in Category */}
        <section className="mt-14">
          <h2 className="text-xl font-bold text-[#0B1D33]">Published Projects</h2>
          <div className="mt-4">
            {loading ? (
              <div className="h-52 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
            ) : projects.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-3">
                {projects.map((item) => (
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
                title={`No projects published in ${activeCategory?.name || slug} yet`}
                description="Published builds tagged with this category will surface here automatically."
                primaryAction={{ label: 'Browse All Projects', to: '/projects' }}
              />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
