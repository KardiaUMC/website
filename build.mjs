// Builds the static site from content/ into _site/.
//   node build.mjs                      production build for www.kardiachurch.org
//   node build.mjs --preview            preview build for kardiaumc.github.io/website (noindex, no analytics)
// Options: --base=/path/  --origin=https://host  --out=dir  (a space also works: --out dir)

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { renderPage } from './src/render/page.js';
import { generatedCss } from './src/render/css.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Accepts --key=value, --key value, and bare --flag.
const args = {};
for (let i = 2, argv = process.argv; i < argv.length; i++) {
  const [k, v] = argv[i].replace(/^--/, '').split('=');
  if (v !== undefined) args[k] = v;
  else if (k !== 'preview' && argv[i + 1] && !argv[i + 1].startsWith('--')) args[k] = argv[++i];
  else args[k] = true;
}
const preview = !!args.preview;
const base = args.base || (preview ? '/website/' : '/');
const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/site.json'), 'utf8'));
const origin = (args.origin || (preview ? 'https://kardiaumc.github.io' : site.url)).replace(/\/$/, '');
const OUT = path.resolve(ROOT, args.out || '_site');

// ---------- helpers ----------
const write = (rel, data) => {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, data);
};
const fileFor = (p) => (p === '/' ? 'index.html' : `${p.replace(/^\//, '')}.html`);
const copyDir = (from, to) => {
  if (!fs.existsSync(from)) return;
  fs.cpSync(from, to, { recursive: true, mode: fs.constants.COPYFILE_FICLONE, force: true });
};

const redirectPage = (to) => {
  const target = to === '/' ? base : `${base.replace(/\/$/, '')}${to}`;
  return `<!DOCTYPE html>
<html lang="en-US"><head><meta charset="utf-8"><title>Redirecting</title>
<link rel="canonical" href="${site.url}${to === '/' ? '/' : to}">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${target}">
<script>location.replace(${JSON.stringify(target)} + location.search + location.hash)</script>
</head><body><p><a href="${target}">Continue to the page</a></p></body></html>
`;
};

const notFoundPage = {
  slug: '404',
  path: '/404',
  title: 'Page Not Found',
  seo: { title: `Page Not Found | ${site.titleSuffix}` },
  sections: [{
    id: 'not-found', type: 'grid', theme: 'white', height: 'medium', alignV: 'middle', backgroundWidth: 'full-bleed',
    grid: { rows: { mobile: 8, desktop: 6 } },
    blocks: [
      { id: 'nf-title', type: 'text', layout: { desktop: { row: [1, 4], col: [2, 26], z: 0 }, mobile: { row: [1, 5], col: [2, 10], z: 0 } }, html: '<h1>Page not found</h1>' },
      { id: 'nf-text', type: 'text', layout: { desktop: { row: [4, 7], col: [2, 18], z: 0 }, mobile: { row: [5, 9], col: [2, 10], z: 0 } },
        html: '<p class="t-large">Sorry, we couldn\'t find that page. It may have moved when we updated the website.</p><p><a href="/">Go to the home page</a></p>' },
    ],
  }],
};

// ---------- build ----------
const t0 = Date.now();
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const css = generatedCss(site) + fs.readFileSync(path.join(ROOT, 'src/styles/site.css'), 'utf8');
// One line in the browser console says where the page came from, so the new site is easy to tell
// from the old Squarespace one, and so is the commit being served (GitHub Actions sets GITHUB_SHA).
const commit = /^[0-9a-f]{7,40}$/.test(process.env.GITHUB_SHA || '') ? process.env.GITHUB_SHA.slice(0, 7) : '';
const banner = commit
  ? `console.log('Kardia Church website: served by GitHub Pages from KardiaUMC/website, commit ${commit}.');\n`
  : "console.log('Kardia Church website: local build, not GitHub Pages.');\n";
const js = banner + fs.readFileSync(path.join(ROOT, 'src/scripts/site.js'), 'utf8');
const assetVersion = crypto.createHash('sha1').update(css).update(js).digest('hex').slice(0, 10);
write('assets/site.css', css);
write('assets/site.js', js);
copyDir(path.join(ROOT, 'src/fonts'), path.join(OUT, 'assets/fonts'));
copyDir(path.join(ROOT, 'media'), path.join(OUT, 'media'));

// Instagram posts are read from the Behold.so feed once per build and written into the page, so
// visitors never call Behold: its free plan allows 1,200 feed reads a month. The deploy workflow
// also builds once a day, which picks up new posts. If the feed can't be read, the page shows a
// link to the profile instead and the build carries on.
const instagramPosts = async (feedUrl) => {
  if (!feedUrl) return [];
  try {
    const res = await fetch(feedUrl, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`the feed answered ${res.status}`);
    const data = await res.json();
    const https = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : '');
    return (Array.isArray(data) ? data : data.posts || []).map((p) => {
      const sizes = p.sizes || {};
      const size = (k) => (https(sizes[k]?.mediaUrl) ? sizes[k] : null);
      const small = size('small');
      const medium = size('medium');
      const srcset = [small, medium].filter(Boolean).map((s) => `${s.mediaUrl} ${s.width}w`).join(', ');
      return {
        href: https(p.permalink),
        // A video's mediaUrl is the video itself, so it falls back to its still picture.
        src: (medium || small)?.mediaUrl || https(p.thumbnailUrl) || (p.mediaType === 'VIDEO' ? '' : https(p.mediaUrl)),
        srcset: srcset.includes(',') ? srcset : '',
        alt: String(p.altText || p.prunedCaption || p.caption || 'Instagram post').slice(0, 120),
        video: p.mediaType === 'VIDEO',
      };
    }).filter((p) => p.href && p.src);
  } catch (e) {
    console.warn(`Instagram: could not read the feed (${e.message}), so the page links to the profile instead.`);
    return [];
  }
};
const instagram = await instagramPosts(site.instagram?.feedUrl);

const ctx = { base, origin, preview, site, assetVersion, instagram };
const pages = fs.readdirSync(path.join(ROOT, 'content/pages'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/pages', f), 'utf8')))
  .filter((p) => !p.draft);

for (const page of pages) write(fileFor(page.path), renderPage({ ...ctx }, page));
write('404.html', renderPage({ ...ctx }, notFoundPage));

// Old addresses that should keep working.
const redirects = { '/home': '/', ...(site.redirects || {}) };
for (const [from, to] of Object.entries(redirects)) {
  if (!pages.some((p) => p.path === from)) write(fileFor(from), redirectPage(to));
}

const urls = pages
  .filter((p) => !p.noindex)
  .sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.localeCompare(b.path)))
  .map((p) => `  <url><loc>${site.url}${p.path === '/' ? '/' : p.path}</loc></url>`);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
write('robots.txt', preview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\n\nSitemap: ${site.url}/sitemap.xml\n`);
write('.nojekyll', '');
if (args.cname) write('CNAME', `${String(args.cname)}\n`);

const shown = OUT.startsWith(ROOT + path.sep) ? path.relative(ROOT, OUT) : OUT;
console.log(`Built ${pages.length} pages${instagram.length ? ` with ${instagram.length} Instagram posts` : ''} into ${shown}/ (${preview ? 'preview' : 'production'}, base ${base}) in ${Date.now() - t0} ms`);
