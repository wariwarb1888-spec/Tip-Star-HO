import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_TIPSTARS_CATEGORIES, type CategoryInfo } from '../types/tipstars';

export function buildCreatorShareUrl(username: string): string {
  const clean = username.replace(/^@+/, '');
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/@${clean}`;
  }
  return `/@${clean}`;
}

export function getCategoryName(categories: CategoryInfo[], categoryId: string): string {
  return (
    categories.find((c) => c.id === categoryId || c.slug === categoryId)?.name ||
    DEFAULT_TIPSTARS_CATEGORIES.find((c) => c.id === categoryId || c.slug === categoryId)?.name ||
    categoryId
  );
}

export function useCategories(includeInactive = false) {
  const [categories, setCategories] = useState<CategoryInfo[]>(DEFAULT_TIPSTARS_CATEGORIES);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async (authFetchFn?: (input: string, init?: RequestInit) => Promise<Response>) => {
    setLoading(true);
    try {
      const url = includeInactive ? '/api/categories?all=true' : '/api/categories';
      const res = authFetchFn ? await authFetchFn(url) : await fetch(url);
      if (res.ok) {
        const data = (await res.json()) as { categories?: CategoryInfo[] };
        if (data.categories && data.categories.length > 0) {
          setCategories(data.categories);
        }
      }
    } catch {
      // Keep default fallback categories
    } finally {
      setLoading(false);
    }
  }, [includeInactive]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { categories, loading, reload };
}
