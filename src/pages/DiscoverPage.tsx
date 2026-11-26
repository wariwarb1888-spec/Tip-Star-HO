import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, MapPin, Search, Users, X } from 'lucide-react';
import { Link, useRouter } from '../lib/router';
import { applyPageSeo } from '../lib/seo';
import { useCategories } from '../lib/categories';
import { CreatorCard } from '../components/Cards';
import { EmptyState } from '../components/EmptyState';
import type { CreatorProfile } from '../types/tipstars';

type DiscoveryTab = 'all' | 'featured' | 'trending' | 'new' | 'recently-supported';
type SortOption = 'newest' | 'oldest' | 'az';

const DISCOVERY_TABS: { id: DiscoveryTab; label: string }[] = [
  { id: 'all', label: 'All Creators' },
  { id: 'featured', label: 'Featured' },
  { id: 'trending', label: 'Trending' },
  { id: 'new', label: 'New Creators' },
  { id: 'recently-supported', label: 'Recently Supported' },
];

export function DiscoverPage() {
  const { search: urlSearch } = useRouter();
  const initialParams = useMemo(() => new URLSearchParams(urlSearch), [urlSearch]);
  const { categories } = useCategories();

  const [tab, setTab] = useState<DiscoveryTab>(
    (initialParams.get('tab') as DiscoveryTab) || 'all'
  );
  const [category, setCategory] = useState<string>(initialParams.get('category') || 'all');
  const [locationFilter, setLocationFilter] = useState<string>(
    initialParams.get('location') || ''
  );
  const [searchQuery, setSearchQuery] = useState<string>(initialParams.get('q') || '');
  const [sort, setSort] = useState<SortOption>('newest');

  const [creators, setCreators] = useState<CreatorProfile[]>([]);
  const [availableLocations, setAvailableLocations] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const params = new URLSearchParams(urlSearch);
    const paramCat = params.get('category');
    const paramTab = params.get('tab') as DiscoveryTab | null;
    if (paramCat) setCategory(paramCat);
    if (paramTab && DISCOVERY_TABS.some((t) => t.id === paramTab)) {
      setTab(paramTab);
    }
  }, [urlSearch]);

  useEffect(() => {
    applyPageSeo({
      title: 'Discover Creators – TIPSTARS',
      description:
        'Search and filter creators by category, location, featured status, and recent activity on TIPSTARS.',
      path: '/discover',
    });
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    params.set('tab', tab);
    params.set('sort', sort);
    if (category && category !== 'all') params.set('category', category);
    if (locationFilter.trim()) params.set('location', locationFilter.trim());
    if (searchQuery.trim()) params.set('search', searchQuery.trim());

    fetch(`/api/creators?${params.toString()}`)
      .then((res) => res.json())
      .then((data: { creators?: CreatorProfile[]; availableLocations?: string[] }) => {
        if (!active) return;
        setCreators(data.creators || []);
        setAvailableLocations(data.availableLocations || []);
      })
      .catch(() => {
        if (active) setCreators([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tab, category, locationFilter, searchQuery, sort]);

  const hasFilters =
    Boolean(searchQuery.trim()) ||
    Boolean(locationFilter.trim()) ||
    category !== 'all' ||
    tab !== 'all' ||
    sort !== 'newest';

  const clearFilters = () => {
    setSearchQuery('');
    setLocationFilter('');
    setCategory('all');
    setTab('all');
    setSort('newest');
  };

  return (
    <div className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1D33] sm:text-4xl">
            Discover Creators
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Search builders, browse categories, or filter by voluntarily supplied location.
          </p>
        </div>

        {/* Search & Location Filter Bar */}
        <div className="mt-8 grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12">
          <div className="relative sm:col-span-7">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="creator-search-input" className="sr-only">
              Search creators
            </label>
            <input
              id="creator-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search creators by name, @username, or biography..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-[#0B1D33] placeholder:text-slate-400 focus:border-[#4CA60E] focus:outline-none"
            />
          </div>

          <div className="relative sm:col-span-5">
            <MapPin
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="creator-location-filter" className="sr-only">
              Filter by location
            </label>
            <input
              id="creator-location-filter"
              type="text"
              list="tipstars-locations"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              placeholder="Filter by voluntary location (e.g. London, Lagos)"
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-[#0B1D33] placeholder:text-slate-400 focus:border-[#4CA60E] focus:outline-none"
            />
            <datalist id="tipstars-locations">
              {availableLocations.map((loc) => (
                <option key={loc} value={loc} />
              ))}
            </datalist>
          </div>
        </div>

        {/* Discovery View Tabs & Sort */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Creator discovery views"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
          >
            {DISCOVERY_TABS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-[#0B1D33] shadow-xs'
                      : 'text-slate-600 hover:text-[#0B1D33]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Sort creators"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortOption)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1D33]"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="az">Sort: A–Z</option>
            </select>

            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0B1D33] cursor-pointer whitespace-nowrap shrink-0"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear filters
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Buttons */}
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
          {categories.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
          {category !== 'all' && (
            <Link
              to={`/category/${category}`}
              className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#3E8B09] hover:underline whitespace-nowrap shrink-0"
            >
              Open Category Page
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>

        {/* Results */}
        <div className="mt-10">
          {loading ? (
            <div className="grid gap-6 md:grid-cols-3">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-52 animate-pulse rounded-xl border border-slate-200 bg-slate-50"
                />
              ))}
            </div>
          ) : creators.length > 0 ? (
            <div className="grid gap-6 md:grid-cols-3">
              {creators.map((creator) => (
                <CreatorCard key={creator.id} creator={creator} />
              ))}
            </div>
          ) : hasFilters ? (
            <EmptyState
              icon={<Users className="h-5 w-5" aria-hidden="true" />}
              title="No creators match your current filters"
              description="No published creator profiles match this combination of search query, category, or location yet."
              primaryAction={{ label: 'Reset All Filters', onClick: clearFilters }}
              secondaryAction={{ label: 'Join TIPSTARS', to: '/join' }}
            />
          ) : (
            <EmptyState
              icon={<Users className="h-5 w-5" aria-hidden="true" />}
              title="The creator directory is ready for its first builders"
              description="No creator profiles have been published yet. Claim your username to appear in the TIPSTARS public directory."
              primaryAction={{ label: 'Start Receiving Tips', to: '/join' }}
              secondaryAction={{ label: 'Explore How It Works', to: '/how-it-works' }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
