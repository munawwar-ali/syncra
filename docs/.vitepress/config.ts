import { defineConfig } from 'vitepress';
import { withMermaid } from 'vitepress-plugin-mermaid';
// @ts-expect-error plain ESM helper shared with the landing-page build; no type declarations
import { siteConfig, headTags } from '../../scripts/seo.mjs';

// GitHub Pages serves project sites under /<repo>/.
const base = process.env.DOCS_BASE ?? '/syncra/';

export default withMermaid(
  defineConfig({
    title: 'Syncra Silk',
    description: 'Self-hostable sync engine for offline-first apps, built on Yjs.',
    base,
    // canonical, Open Graph, Twitter card and JSON-LD for every docs page
    transformHead({ pageData }) {
      const home = pageData.relativePath === 'index.md';
      const path =
        '/' +
        base.replace(/^\/|\/$/g, '') +
        '/' +
        pageData.relativePath.replace(/index\.md$/, '').replace(/\.md$/, '.html');
      const title = home ? 'Syncra Silk documentation' : `${pageData.title} | Syncra Silk docs`;
      const description = pageData.description || siteConfig.description;
      return headTags({
        kind: home ? 'page' : 'article',
        path,
        title,
        description,
        image: pageData.frontmatter.image,
        ogType: home ? 'website' : 'article',
        crumbs: home
          ? [['Docs', path]]
          : [
              ['Docs', `/${base.replace(/^\/|\/$/g, '')}/`],
              [pageData.title, path],
            ],
      });
    },
    srcExclude: ['spec/**', 'adr/**', 'traceability.md', 'README.md'],
    // Links that leave docs/ (result files in loadtest/) are valid on GitHub but not in the built site.
    ignoreDeadLinks: [/^\.\.\//, /localhost/],
    head: [
      ['link', { rel: 'icon', href: `${base}logo.svg?v=2`, type: 'image/svg+xml' }],
      [
        'link',
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Instrument+Serif&family=JetBrains+Mono:wght@400;500&display=swap',
        },
      ],
    ],
    themeConfig: {
      logo: '/logo.svg',
      siteTitle: 'syncra silk',
      footer: { message: 'Supported by Vercel' },
      nav: [
        { text: 'Get started', link: '/getting-started' },
        { text: 'Guides', link: '/sdk-guide' },
        { text: 'Reference', link: '/protocol' },
        { text: 'Contact', link: `${siteConfig.url}/contact/` },
        { text: 'GitHub', link: 'https://github.com/munawwar-ali/syncra' },
      ],
      sidebar: [
        {
          text: 'Start',
          items: [
            { text: 'Getting started', link: '/getting-started' },
            { text: 'SDK guide', link: '/sdk-guide' },
          ],
        },
        {
          text: 'Operate',
          items: [
            { text: 'Self-hosting', link: '/self-hosting' },
            { text: 'Deployment', link: '/deployment' },
            { text: 'Capacity', link: '/capacity' },
            { text: 'Benchmarks', link: '/benchmarks' },
          ],
        },
        {
          text: 'Understand',
          items: [
            { text: 'Architecture', link: '/architecture' },
            { text: 'Protocol', link: '/protocol' },
            { text: 'Security', link: '/security' },
            { text: 'Sharding', link: '/sharding' },
            { text: 'Comparison', link: '/comparison' },
            { text: 'FAQ', link: '/faq' },
          ],
        },
      ],
      search: { provider: 'local' },
    },
  }),
);
