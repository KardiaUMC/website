// Builds the editor's browser files into dist/, which the Worker serves.
//   node build.mjs          for Cloudflare
//   node build.mjs --dev    for trying it out on this computer (also allows photos from the local mock)
// The editor reuses the website's own render code, stylesheet, script and fonts, so the preview
// draws pages exactly as the live site does.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { renderPage } from '../src/render/page.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '..');
const OUT = path.join(HERE, 'dist');
const dev = process.argv.includes('--dev');

fs.rmSync(OUT, { recursive: true, force: true });
const copy = (from, to) => fs.cpSync(from, path.join(OUT, to), { recursive: true });

copy(path.join(HERE, 'app'), 'app');
copy(path.join(SITE, 'src/render'), 'render');
copy(path.join(SITE, 'src/styles/site.css'), 'frame/site.css');
copy(path.join(SITE, 'src/scripts/site.js'), 'frame/assets/site.js');
copy(path.join(SITE, 'src/fonts'), 'frame/assets/fonts');

// The page's own small inline scripts are allowed by their exact text (a hash), and nothing else
// inline can run, in the editor or in the page previews inside it.
const site = JSON.parse(fs.readFileSync(path.join(SITE, 'content/site.json'), 'utf8'));
const sample = { slug: 'x', path: '/x', title: 'x', sections: [] };
const inline = new Set();
for (const editor of [true, false]) {
  const html = renderPage({ base: '/', origin: 'https://example.org', preview: true, editor, site, assetVersion: 'x' }, sample);
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) inline.add(m[1]);
}
const hashes = [...inline].map((s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`);
const local = dev ? ' http://localhost:8799' : '';
const csp = [
  "default-src 'self'",
  `script-src 'self' https://accounts.google.com/gsi/client ${hashes.join(' ')}`,
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  `img-src 'self' data: blob: https:${local}`,
  `media-src 'self' blob: https:${local}`,
  "font-src 'self'",
  "connect-src 'self' https://accounts.google.com/gsi/",
  "frame-src 'self' https://accounts.google.com/gsi/",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
].join('; ');

// One version stamp for everything, so a new deploy is never mixed with an old cached file.
const hash = crypto.createHash('sha1');
for (const f of fs.readdirSync(OUT, { recursive: true }).sort()) {
  const p = path.join(OUT, f);
  if (fs.statSync(p).isFile()) hash.update(f).update(fs.readFileSync(p));
}
hash.update(csp);
const v = hash.digest('hex').slice(0, 10);
for (const page of ['index.html', 'preview.html']) {
  const src = path.join(OUT, 'app', page);
  const html = fs.readFileSync(src, 'utf8').replaceAll('__V__', v).replace('__CSP__', csp.replace(/"/g, '&quot;'));
  fs.writeFileSync(path.join(OUT, page), html);
  fs.rmSync(src);
}
fs.writeFileSync(path.join(OUT, 'app/version.js'), `export const VERSION = '${v}';\n`);
// Cloudflare adds these headers to every editor file.
fs.writeFileSync(path.join(OUT, '_headers'), '/*\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n');
console.log(`Editor built into dist/ (version ${v}${dev ? ', for this computer' : ''})`);
