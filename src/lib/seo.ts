export interface SeoPayload {
  title: string;
  description: string;
  path?: string;
  type?: 'website' | 'profile' | 'article';
  jsonLd?: Record<string, unknown>;
}

function setMetaTag(selector: string, attribute: 'name' | 'property', key: string, content: string): void {
  let element = document.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

export function applyPageSeo(payload: SeoPayload): void {
  const fullTitle = payload.title.includes('TIPSTARS')
    ? payload.title
    : `${payload.title} – TIPSTARS`;

  document.title = fullTitle;

  const url =
    typeof window !== 'undefined'
      ? `${window.location.origin}${payload.path ?? window.location.pathname}`
      : '';

  setMetaTag('meta[name="description"]', 'name', 'description', payload.description);
  setMetaTag('meta[property="og:title"]', 'property', 'og:title', fullTitle);
  setMetaTag('meta[property="og:description"]', 'property', 'og:description', payload.description);
  setMetaTag('meta[property="og:type"]', 'property', 'og:type', payload.type || 'website');
  setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', fullTitle);
  setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', payload.description);

  if (url) {
    setMetaTag('meta[property="og:url"]', 'property', 'og:url', url);
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', url);
  }

  const ldId = 'tipstars-dynamic-jsonld';
  const existingLd = document.getElementById(ldId);
  if (payload.jsonLd) {
    const scriptEl = existingLd || document.createElement('script');
    scriptEl.id = ldId;
    scriptEl.setAttribute('type', 'application/ld+json');
    scriptEl.textContent = JSON.stringify(payload.jsonLd);
    if (!existingLd) {
      document.head.appendChild(scriptEl);
    }
  } else if (existingLd) {
    existingLd.remove();
  }
}
