// SEO helpers shared by the VitePress config and the landing/contact build step.
import { siteConfig as c } from '../site-src/site.config.mjs';

export const siteConfig = c;

/** Absolute URL for a site path. Strips query/hash, index.html and trailing slashes (root stays "/"). */
export function canonicalUrl(path) {
  const p = ('/' + path.split(/[?#]/)[0].replace(/^\/+/, ''))
    .replace(/\/index\.html$/, '/')
    .replace(/\/{2,}/g, '/');
  return c.url + (p === '/' ? '/' : p.replace(/\/$/, ''));
}

export const abs = (p) => (/^https?:/.test(p) ? p : c.url + p);

const organization = () => ({
  '@type': 'Organization',
  '@id': `${c.url}/#organization`,
  name: c.name,
  url: c.url + '/',
  logo: abs(c.logo),
  description: c.description,
  email: c.email,
  contactPoint: { '@type': 'ContactPoint', email: c.email, ...c.contactPoint },
  sameAs: Object.values(c.social).filter(Boolean),
});

/** JSON-LD graph for a page. kind: home | contact | article | page. crumbs: [[name, path], ...] after Home. */
export function jsonLd({ kind, path, title, description, crumbs = [] }) {
  const url = canonicalUrl(path);
  const graph = [organization()];
  if (kind === 'home') {
    graph.push({
      '@type': 'WebSite',
      '@id': `${c.url}/#website`,
      name: c.name,
      url: c.url + '/',
      description: c.description,
      publisher: { '@id': `${c.url}/#organization` },
    });
  } else {
    const type = { contact: 'ContactPage', article: 'TechArticle' }[kind] ?? 'WebPage';
    graph.push({
      '@type': type,
      '@id': `${url}#page`,
      url,
      name: title,
      description,
      isPartOf: { '@id': `${c.url}/#website` },
      publisher: { '@id': `${c.url}/#organization` },
      ...(kind === 'article' && { headline: title, inLanguage: 'en' }),
    });
  }
  if (crumbs.length) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [['Home', '/'], ...crumbs].map(([name, p], i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name,
        item: canonicalUrl(p),
      })),
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

/** Head tags as [tag, attrs, innerText?] tuples: canonical, Open Graph, Twitter, JSON-LD. */
export function headTags({ kind, path, title, description, image, crumbs, ogType }) {
  const url = canonicalUrl(path);
  const img = image ? { ...c.ogImage, path: image, alt: title } : c.ogImage;
  const m = (k, v, attr = 'property') => ['meta', { [attr]: k, content: String(v) }];
  return [
    ['link', { rel: 'canonical', href: url }],
    m('og:site_name', c.name),
    m('og:type', ogType ?? (kind === 'home' ? 'website' : 'article')),
    m('og:title', title),
    m('og:description', description),
    m('og:url', url),
    m('og:image', abs(img.path)),
    m('og:image:width', img.width),
    m('og:image:height', img.height),
    m('og:image:alt', img.alt),
    m('twitter:card', 'summary_large_image', 'name'),
    m('twitter:title', title, 'name'),
    m('twitter:description', description, 'name'),
    m('twitter:image', abs(img.path), 'name'),
    m('twitter:image:alt', img.alt, 'name'),
    ...(c.twitterHandle ? [m('twitter:site', c.twitterHandle, 'name')] : []),
    // "<" escaped so page text can never close the script tag
    [
      'script',
      { type: 'application/ld+json' },
      JSON.stringify(jsonLd({ kind, path, title, description, crumbs })).replace(/</g, '\u003c'),
    ],
  ];
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export const tagsToHtml = (tags) =>
  tags
    .map(([t, a, body]) => {
      const attrs = Object.entries(a)
        .map(([k, v]) => ` ${k}="${esc(String(v))}"`)
        .join('');
      return t === 'script' ? `<script${attrs}>${body}</script>` : `<${t}${attrs} />`;
    })
    .join('\n');
