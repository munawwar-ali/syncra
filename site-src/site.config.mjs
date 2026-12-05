// Single source for every site-wide value: the landing page, /contact and the docs all read this file
// (via scripts/seo.mjs). Edit here only.
export const siteConfig = {
  name: 'Syncra Silk',
  tagline: 'Self-hostable sync for offline-first apps',
  description:
    'Syncra Silk is a self-hostable sync engine built on Yjs: server, client SDK and dashboard for offline-first apps.',
  // Base URL, no trailing slash. Override per deploy with the SITE_URL env var (e.g. a custom domain).
  url: (process.env.SITE_URL ?? 'https://syncra-silk.vercel.app').replace(/\/+$/, ''),
  logo: '/logo.svg', // site-relative; made absolute where needed
  // Default social card: 1200x630 PNG. Docs pages can override with `image:` in frontmatter.
  ogImage: {
    path: '/images/og-default.png',
    width: 1200,
    height: 630,
    alt: 'Syncra Silk: sync that works when the network does not',
  },
  twitterHandle: '', // TODO: your @handle (e.g. '@syncra'); leave empty to omit twitter:site
  // TODO: replace with a real, monitored address. Used on /contact and in the Organization schema.
  email: 'contact@example.com',
  contactPoint: {
    contactType: 'customer support',
    availableLanguage: ['English'],
    // TODO: add `telephone` here only if you have a public number.
  },
  // TODO: add real profile URLs. Empty strings are dropped from the schema.
  social: {
    github: 'https://github.com/munawwar-ali/syncra',
    x: '', // TODO e.g. https://x.com/yourhandle
    linkedin: '', // TODO
    youtube: '', // TODO
  },
};
