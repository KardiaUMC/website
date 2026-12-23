// Builds the static site from content/ into _site/.
//   node build.mjs                      production build for www.kardiachurch.org
//   node build.mjs --preview            preview build for kardiaumc.github.io/website (noindex, no analytics)
// Options: --base=/path/  --origin=https://host  --out=dir  (a space also works: --out dir)

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { renderPage } from './src/render/page.js';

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

// ---------- generated CSS: palette, section themes, type scale ----------
const lineHeight = (v) => `${(1.27 * (1 + (1 - v) / 25)).toFixed(4)}em`;
const fsMobile = (v) => `calc((${v} - 1) * .012 * min(100vh, 900px) + 1rem)`;
const fsDesktop = (v) => `min(calc((${v} - 1) * 1.2vw + 1rem), max(calc((${v} - 1) * .012 * 1800px + 1rem), calc(${v} * 1rem)))`;

const generatedCss = () => {
  const t = site.typography;
  const sizes = { ...t.sizes };
  const btn = { 'btn-primary': t.buttons.primary, 'btn-secondary': t.buttons.secondary, 'btn-tertiary': t.buttons.tertiary };
  const all = { ...sizes, ...btn };
  const vars = (fn) => Object.entries(all).map(([k, v]) => `--fs-${k}: ${fn(v)};`).join('\n  ');
  const lh = ['h1', 'h2', 'h3', 'h4'].map((h) => `--lh-${h}: ${lineHeight(sizes[h])};`).join(' ');
  const palette = Object.entries(site.colors).map(([k, v]) => `--${k}: ${v};`).join(' ');
  const themes = Object.entries(site.themes)
    .map(([name, v]) => `[data-theme="${name}"] {\n  ${Object.entries(v).map(([k, x]) => `${k}: ${x};`).join('\n  ')}\n}`)
    .join('\n');
  const root = Object.entries(site.themes.white).map(([k, x]) => `${k}: ${x};`).join(' ');
  return `/* generated from content/site.json by build.mjs */
:root { ${palette} }
:root { ${root} }
:root {
  ${vars(fsMobile)}
  ${lh}
}
@media screen and (min-width: 768px), screen and (orientation: landscape) {
  :root {
  ${vars(fsDesktop)}
  }
}
${themes}
`;
};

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

const css = generatedCss() + fs.readFileSync(path.join(ROOT, 'src/styles/site.css'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'src/scripts/site.js'), 'utf8');
const assetVersion = crypto.createHash('sha1').update(css).update(js).digest('hex').slice(0, 10);
write('assets/site.css', css);
write('assets/site.js', js);
copyDir(path.join(ROOT, 'src/fonts'), path.join(OUT, 'assets/fonts'));
copyDir(path.join(ROOT, 'media'), path.join(OUT, 'media'));

const ctx = { base, origin, preview, site, assetVersion };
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
console.log(`Built ${pages.length} pages into ${shown}/ (${preview ? 'preview' : 'production'}, base ${base}) in ${Date.now() - t0} ms`);
