// Injects canonical/OG/Twitter/JSON-LD into the landing page and renders /contact from site-src.
// Run by scripts/build-site.sh after site-src is copied into site/.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { siteConfig as c, headTags, tagsToHtml } from './seo.mjs';

const pick = (html, re) => html.match(re)?.[1] ?? '';
const inject = (html, tags) => {
  if (!html.includes('<!--SEO-->')) throw new Error('missing <!--SEO--> marker');
  return html.replace('<!--SEO-->', tagsToHtml(tags));
};

const home = readFileSync('site-src/index.html', 'utf8');
writeFileSync(
  'site/index.html',
  inject(
    home,
    headTags({
      kind: 'home',
      path: '/',
      title: pick(home, /<title>([^<]+)<\/title>/),
      description: pick(home, /<meta name="description" content="([^"]+)"/),
    }),
  ),
);

const title = `Contact | ${c.name}`;
const description = `How to reach the ${c.name} team: email for questions, support and security reports.`;
let contact = readFileSync('site-src/contact.html', 'utf8')
  .replaceAll('{{EMAIL}}', c.email)
  .replaceAll('{{TITLE}}', title)
  .replaceAll('{{DESCRIPTION}}', description)
  .replaceAll('{{GITHUB}}', c.social.github);
contact = inject(
  contact,
  headTags({
    kind: 'contact',
    path: '/contact',
    title,
    description,
    crumbs: [['Contact', '/contact']],
  }),
);
mkdirSync('site/contact', { recursive: true });
writeFileSync('site/contact/index.html', contact);
