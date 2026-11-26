import { useEffect, useState } from 'react';
import { FolderKanban, Search, X } from 'lucide-react';
import { applyPageSeo } from '../lib/seo';
import { useCategories } from '../lib/categories';
import { ProjectCard } from '../components/Cards';
import { EmptyState } from '../components/EmptyState';
import type { CreatorProfile, ProjectRecord } from '../types/tipstars';

interface ProjectWithCreator {
  project: ProjectRecord;
  creator: CreatorProfile | null;
}

type ProjectTab = 'all' | 'trending' | 'recent';
type SortOption = 'newest' | 'oldest' | 'az';

export function ProjectsPage() {
  const { categories } = useCategories();
  const [tab, setTab] = useState<ProjectTab>('all');
  const [category, setCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sort, setSort] = useState<SortOption>('newest');
  const [items, setItems] = useState<ProjectWithCreator[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    applyPageSeo({
      title: 'Discover Projects – TIPSTARS',
      description:
        'Explore builds, software tools, hardware prototypes, and creative projects published by creators on TIPSTARS.',
      path: '/projects',
    });
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    params.set('tab', tab);
    params.set('sort', sort);
    if (category !== 'all') params.set('category', category);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());

    fetch(`/api/projects?${params.toString()}`)
      .then((res) => res.json())
      .then((data: { projects?: ProjectWithCreator[] }) => {
        if (!active) return;
        setItems(data.projects || []);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tab, category, searchQuery, sort]);

  const hasFilters =
    Boolean(searchQuery.trim()) || category !== 'all' || tab !== 'all' || sort !== 'newest';

  const resetFilters = () => {
    setSearchQuery('');
    setCategory('all');
    setTab('all');
    setSort('newest');
  };

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
            Projects
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Browse meaningful builds, read creator updates, and support projects moving ideas forward.
          </p>
        </div>

        <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-xl">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="project-search-input" className="sr-only">
              Search projects
            </label>
            <input
              id="project-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects by title, summary, or creator..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-[#0B1D33] placeholder:text-slate-400 focus:border-[#4CA60E] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {[
                { id: 'all' as const, label: 'All Projects' },
                { id: 'trending' as const, label: 'Trending' },
                { id: 'recent' as const, label: 'Newest' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === item.id
                      ? 'bg-white text-[#0B1D33] shadow-xs'
                      : 'text-slate-600 hover:text-[#0B1D33]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Sort projects"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortOption)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1D33]"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="az">Sort: A–Z</option>
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              category === 'all'
                ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === cat.id
                  ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              {cat.name}
            </button>
          ))}

          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#0B1D33] cursor-pointer whitespace-nowrap shrink-0"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>

        <div className="mt-10">
          {loading ? (
            <div className="grid gap-6 md:grid-cols-3">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-64 animate-pulse rounded-xl border border-slate-200 bg-slate-50"
                />
              ))}
            </div>
          ) : items.length > 0 ? (
            <div className="grid gap-6 md:grid-cols-3">
              {items.map((item) => (
                <ProjectCard
                  key={item.project.id}
                  project={item.project}
                  creator={item.creator}
                />
              ))}
            </div>
          ) : hasFilters ? (
            <EmptyState
              icon={<FolderKanban className="h-5 w-5" aria-hidden="true" />}
              title="No projects match your filters"
              description="Try clearing your search or switching categories to view published projects."
              primaryAction={{ label: 'Reset Filters', onClick: resetFilters }}
              secondaryAction={{ label: 'Discover Creators', to: '/discover' }}
            />
          ) : (
            <EmptyState
              icon={<FolderKanban className="h-5 w-5" aria-hidden="true" />}
              title="No published projects yet"
              description="Creators can publish projects alongside their public profile. Once submitted, every project gets its own shareable detail page with updates and support actions."
              primaryAction={{ label: 'Publish a Project', to: '/join' }}
              secondaryAction={{ label: 'Discover Creators', to: '/discover' }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
