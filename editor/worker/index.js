// The Kardia site editor's Worker: signs editors in, keeps drafts, and publishes to GitHub.
// Everything under /api/ answers in JSON; /preview-media/ serves photos to the editor's preview.

import { HttpError, json, readJson, now } from './http.js';
import { verifyGoogleToken, startSession, sessionCookie, clearCookie, currentUser, endSession, devSignInAllowed, logActivity } from './auth.js';
import { GitHub } from './github.js';
import { checkPage, mediaUsed, missingAlt, pageFileText, MEDIA_NAME_RE, VIDEO_NAME_RE, SLUG_RE } from './content.js';

const PAGES_DIR = 'content/pages';
const LOCK_MS = 90_000;
const MAX_NEW_PHOTOS = 12;
const MAX_PHOTO_BASE64 = 12_000_000; // about 9 MB of photo
// Videos are kept in KV as they are (a KV value holds at most 25 MiB), not as base64 text.
const MAX_VIDEO_BYTES = 15_000_000;
const VARIANTS = ['full', 'w1000', 'w300'];

const firstWord = (s) => String(s || '').trim().split(/\s+/)[0] || '';
const shownName = (u) => u.firstName || firstWord(u.name) || 'Website editor';

const requireUser = (user) => { if (!user) throw new HttpError(401, 'Please sign in.'); return user; };
const requireAdmin = (user) => { requireUser(user); if (user.role !== 'admin') throw new HttpError(403, 'Only a site admin can do that.'); return user; };
const checkSlug = (slug) => { if (!SLUG_RE.test(slug)) throw new HttpError(404, 'There is no page with that address.'); return slug; };

// Changes must come from the editor's own pages, not from another site.
const checkOrigin = (request) => {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, 'That request did not come from the editor.');
};

// ---------- routes ----------

const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (m, k) => { keys.push(k); return '([^/]+)'; })}$`);
  routes.push({ method, re, keys, handler });
};

route('GET', '/api/config', async (req, env) => json({
  googleClientId: env.GOOGLE_CLIENT_ID || '',
  siteUrl: env.SITE_URL || '',
  devSignIn: devSignInAllowed(req, env),
}));

route('GET', '/api/me', async (req, env, p, user) => json({ user: user ? { ...user, shownName: shownName(user) } : null }));

route('POST', '/api/sign-in', async (req, env) => {
  const { credential } = await readJson(req, 20_000);
  const person = await verifyGoogleToken(credential, env);
  const s = await startSession(env, person);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.expires) });
});

route('POST', '/api/dev-sign-in', async (req, env) => {
  if (!devSignInAllowed(req, env)) throw new HttpError(404, 'Not found.');
  const { email, name } = await readJson(req, 5_000);
  const person = { email: String(email || '').toLowerCase().trim(), name: String(name || ''), firstName: firstWord(name) };
  if (!/^[^@\s]+@[^@\s]+$/.test(person.email)) throw new HttpError(400, 'Enter an email address.');
  const s = await startSession(env, person);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.expires) });
});

route('POST', '/api/sign-out', async (req, env) => {
  await endSession(req, env);
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie(req) });
});

// ---------- people (admins) ----------

route('GET', '/api/people', async (req, env, p, user) => {
  requireAdmin(user);
  const { results } = await env.DB.prepare('SELECT email, name, first_name, role, status, invited_by, invited_at, last_login FROM users ORDER BY status DESC, name, email').all();
  return json({ people: results });
});

route('POST', '/api/people', async (req, env, p, user) => {
  requireAdmin(user);
  const b = await readJson(req, 5_000);
  const email = String(b.email || '').toLowerCase().trim();
  const role = b.role === 'admin' ? 'admin' : 'editor';
  const name = String(b.name || '').trim().slice(0, 120);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter a full email address, like name@example.com.');
  const exists = await env.DB.prepare('SELECT email FROM users WHERE email = ?').bind(email).first();
  if (exists) throw new HttpError(409, `${email} is already on the editor list.`);
  await env.DB.prepare("INSERT INTO users (email, name, first_name, role, status, invited_by, invited_at) VALUES (?, ?, ?, ?, 'invited', ?, ?)")
    .bind(email, name, firstWord(name), role, user.email, now()).run();
  await logActivity(env, user.email, 'invite', `${email} as ${role}`);
  return json({ ok: true });
});

route('PATCH', '/api/people/:email', async (req, env, p, user) => {
  requireAdmin(user);
  const email = decodeURIComponent(p.email).toLowerCase();
  const b = await readJson(req, 5_000);
  const role = b.role === 'admin' ? 'admin' : 'editor';
  if (email === user.email && role !== 'admin') throw new HttpError(400, 'You cannot remove your own admin role. Ask another admin.');
  await env.DB.prepare('UPDATE users SET role = ? WHERE email = ?').bind(role, email).run();
  await logActivity(env, user.email, 'role', `${email} is now ${role}`);
  return json({ ok: true });
});

route('DELETE', '/api/people/:email', async (req, env, p, user) => {
  requireAdmin(user);
  const email = decodeURIComponent(p.email).toLowerCase();
  if (email === user.email) throw new HttpError(400, 'You cannot remove yourself. Ask another admin.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE email = ?').bind(email),
    env.DB.prepare('DELETE FROM locks WHERE email = ?').bind(email),
    env.DB.prepare('DELETE FROM users WHERE email = ?').bind(email),
  ]);
  await logActivity(env, user.email, 'remove', email);
  return json({ ok: true });
});

// ---------- site and pages ----------

route('GET', '/api/site', async (req, env, p, user) => {
  requireUser(user);
  const f = await new GitHub(env).readText('content/site.json');
  if (!f) throw new HttpError(500, 'The site settings could not be found.');
  return json({ site: JSON.parse(f.text), sha: f.sha });
});

route('GET', '/api/pages', async (req, env, p, user) => {
  requireUser(user);
  const files = await new GitHub(env).listDir(PAGES_DIR);
  const { results: drafts } = await env.DB.prepare('SELECT slug, updated_by_name, updated_at FROM drafts').all();
  const { results: locks } = await env.DB.prepare('SELECT slug, email, name FROM locks WHERE expires_at > ?').bind(now()).all();
  const pages = files
    .filter((f) => f.type === 'file' && f.name.endsWith('.json'))
    .map((f) => {
      const slug = f.name.slice(0, -5);
      const d = drafts.find((x) => x.slug === slug);
      const l = locks.find((x) => x.slug === slug && x.email !== user.email);
      return { slug, sha: f.sha, draft: d ? { by: d.updated_by_name, at: d.updated_at } : null, editing: l ? l.name || l.email : null };
    });
  return json({ pages });
});

// The page as published, plus the draft if there is one.
route('GET', '/api/pages/:slug', async (req, env, p, user) => {
  requireUser(user);
  const slug = checkSlug(p.slug);
  const f = await new GitHub(env).readText(`${PAGES_DIR}/${slug}.json`);
  if (!f) throw new HttpError(404, 'There is no page with that address.');
  const d = await env.DB.prepare('SELECT data, base_sha, updated_by_name, updated_at FROM drafts WHERE slug = ?').bind(slug).first();
  return json({
    published: JSON.parse(f.text),
    sha: f.sha,
    draft: d ? { data: JSON.parse(d.data), baseSha: d.base_sha, by: d.updated_by_name, at: d.updated_at } : null,
  });
});

// ---------- drafts and locks ----------

const lockHolder = async (env, slug) =>
  env.DB.prepare('SELECT email, name FROM locks WHERE slug = ? AND expires_at > ?').bind(slug, now()).first();

const requireLock = async (env, slug, user) => {
  const l = await lockHolder(env, slug);
  if (l && l.email !== user.email) throw new HttpError(423, `${l.name || l.email} is editing this page right now.`, { editing: l.name || l.email });
};

route('POST', '/api/locks/:slug', async (req, env, p, user) => {
  requireUser(user);
  const slug = checkSlug(p.slug);
  const b = await readJson(req, 1_000).catch(() => ({}));
  const l = await lockHolder(env, slug);
  if (l && l.email !== user.email && !(b.takeOver && user.role === 'admin')) {
    return json({ ok: false, editing: l.name || l.email });
  }
  await env.DB.prepare('INSERT INTO locks (slug, email, name, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(slug) DO UPDATE SET email = excluded.email, name = excluded.name, expires_at = excluded.expires_at')
    .bind(slug, user.email, shownName(user), now() + LOCK_MS).run();
  if (l && l.email !== user.email) await logActivity(env, user.email, 'take-over', `${slug} from ${l.email}`);
  return json({ ok: true });
});

route('DELETE', '/api/locks/:slug', async (req, env, p, user) => {
  requireUser(user);
  const slug = checkSlug(p.slug);
  await env.DB.prepare('DELETE FROM locks WHERE slug = ? AND email = ?').bind(slug, user.email).run();
  return json({ ok: true });
});

route('PUT', '/api/drafts/:slug', async (req, env, p, user) => {
  requireUser(user);
  const slug = checkSlug(p.slug);
  await requireLock(env, slug, user);
  const b = await readJson(req);
  if (!b.data || b.data.slug !== slug) throw new HttpError(400, 'That draft is for a different page.');
  // Drafts are cleaned the same way as published pages, so another editor's preview never draws
  // anything unsafe. Problems are only reported at publishing time; a draft may be unfinished.
  const { page: cleaned } = checkPage(b.data, slug);
  await env.DB.prepare('INSERT INTO drafts (slug, data, base_sha, updated_by, updated_by_name, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(slug) DO UPDATE SET data = excluded.data, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name, updated_at = excluded.updated_at')
    .bind(slug, JSON.stringify(cleaned), b.baseSha || null, user.email, shownName(user), now()).run();
  return json({ ok: true, at: now() });
});

route('DELETE', '/api/drafts/:slug', async (req, env, p, user) => {
  requireUser(user);
  const slug = checkSlug(p.slug);
  await requireLock(env, slug, user);
  await env.DB.prepare('DELETE FROM drafts WHERE slug = ?').bind(slug).run();
  await logActivity(env, user.email, 'discard', slug);
  return json({ ok: true });
});

// ---------- photos ----------

// Step 1: say a photo is coming. Step 2: send its three sizes (base64 text) with PUT.
route('POST', '/api/media', async (req, env, p, user) => {
  requireUser(user);
  const b = await readJson(req, 2_000);
  const name = String(b.name || '');
  if (!MEDIA_NAME_RE.test(name)) throw new HttpError(400, 'That photo name cannot be used.');
  const type = name.endsWith('.png') ? 'image/png' : 'image/jpeg';
  const w = Number(b.width);
  const h = Number(b.height);
  if (!(Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 2500 && h <= 10_000)) throw new HttpError(400, 'That photo size cannot be used.');
  const taken = await env.DB.prepare('SELECT name FROM media WHERE name = ?').bind(name).first();
  if (taken) throw new HttpError(409, 'A photo with that name already exists.');
  await env.DB.prepare('INSERT INTO media (name, content_type, width, height, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(name, type, w, h, user.email, now()).run();
  return json({ ok: true });
});

route('PUT', '/api/media/:name/:variant', async (req, env, p, user) => {
  requireUser(user);
  const { name, variant } = p;
  if (!MEDIA_NAME_RE.test(name) || !VARIANTS.includes(variant)) throw new HttpError(400, 'That photo cannot be saved.');
  const m = await env.DB.prepare('SELECT uploaded_by, published_at FROM media WHERE name = ?').bind(name).first();
  if (!m || m.uploaded_by !== user.email || m.published_at) throw new HttpError(403, 'That photo cannot be changed.');
  const len = Number(req.headers.get('Content-Length') || 0);
  if (!len || len > MAX_PHOTO_BASE64) throw new HttpError(413, 'That photo is too large. Please choose a smaller one.');
  const text = await req.text();
  if (text.length > MAX_PHOTO_BASE64 || !isB64(text)) throw new HttpError(400, 'That photo could not be read.');
  await env.MEDIA.put(`${variant}/${name}`, text);
  return json({ ok: true });
});

// Background videos: one MP4 file, sent as base64 text like the photos. Its name is stored as
// video/<name> because videos live in media/video/ on the site.
route('POST', '/api/videos', async (req, env, p, user) => {
  requireUser(user);
  const b = await readJson(req, 2_000);
  const name = String(b.name || '');
  if (!VIDEO_NAME_RE.test(name)) throw new HttpError(400, 'That video name cannot be used.');
  const w = Number(b.width);
  const h = Number(b.height);
  if (!(Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 4096 && h <= 4096)) throw new HttpError(400, 'That video size cannot be used.');
  const key = `video/${name}`;
  const taken = await env.DB.prepare('SELECT name FROM media WHERE name = ?').bind(key).first();
  if (taken) throw new HttpError(409, 'A video with that name already exists.');
  await env.DB.prepare('INSERT INTO media (name, content_type, width, height, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(key, 'video/mp4', w, h, user.email, now()).run();
  return json({ ok: true });
});

route('PUT', '/api/videos/:name', async (req, env, p, user) => {
  requireUser(user);
  const { name } = p;
  if (!VIDEO_NAME_RE.test(name)) throw new HttpError(400, 'That video cannot be saved.');
  const key = `video/${name}`;
  const m = await env.DB.prepare('SELECT uploaded_by, published_at FROM media WHERE name = ?').bind(key).first();
  if (!m || m.uploaded_by !== user.email || m.published_at) throw new HttpError(403, 'That video cannot be changed.');
  const len = Number(req.headers.get('Content-Length') || 0);
  if (!len || len > MAX_VIDEO_BYTES) throw new HttpError(413, 'That video is too large.');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_VIDEO_BYTES || !isMp4(bytes)) throw new HttpError(400, 'That file is not an MP4 video.');
  await env.MEDIA.put(key, bytes);
  return json({ ok: true });
});

// An MP4 file starts with a box named "ftyp" four bytes in.
const isMp4 = (b) => b.length > 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;

// Where each new file waits in KV and where it goes in the repo.
const filesFor = (name) => (name.startsWith('video/')
  ? [[name, `media/${name}`]]
  : VARIANTS.map((v) => [`${v}/${name}`, v === 'full' ? `media/${name}` : `media/${v}/${name}`]));

// Base64 is checked with the runtime's own decoder: a regular expression over a large photo
// takes longer than the 10 ms of work a free Worker may do for one request. The decoder refuses
// quotes and backslashes, and line breaks are refused here, so the text can go straight into the
// JSON that is sent to GitHub.
const isB64 = (text) => {
  if (!text || text.includes('\n') || text.includes('\r') || text.includes('\t') || text.includes('\f')) return false;
  try { decodeB64(text); return true; } catch { return false; }
};

const encodeB64 = (bytes) => {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

const decodeB64 = (text) => {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(text);
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

// Photos for the editor's preview. A photo still waiting to be published comes from KV;
// anything else is already in the repo, so the browser is sent there.
route('GET', '/preview-media/media/:a', (req, env, p, user) => previewMedia(req, env, user, [p.a]));
route('GET', '/preview-media/media/:a/:b', (req, env, p, user) => previewMedia(req, env, user, [p.a, p.b]));

// A video still waiting to be published, with byte ranges, which Safari needs to play a video.
const videoResponse = (req, bytes) => {
  const total = bytes.length;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('Range') || '');
  const head = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600' };
  if (!m || (!m[1] && !m[2])) return new Response(bytes, { headers: head });
  let start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  let end = m[1] && m[2] ? Number(m[2]) : total - 1;
  end = Math.min(end, total - 1);
  if (start > end || start >= total) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  return new Response(bytes.subarray(start, end + 1), { status: 206, headers: { ...head, 'Content-Range': `bytes ${start}-${end}/${total}` } });
};

const previewMedia = async (req, env, user, parts) => {
  requireUser(user);
  const name = parts.at(-1);
  if (parts.length === 2 && parts[0] === 'video' && VIDEO_NAME_RE.test(name)) {
    const bytes = await env.MEDIA.get(`video/${name}`, 'arrayBuffer');
    if (bytes) return videoResponse(req, new Uint8Array(bytes));
  }
  const variant = parts.length === 2 && (parts[0] === 'w1000' || parts[0] === 'w300') ? parts[0] : parts.length === 1 ? 'full' : null;
  if (variant && MEDIA_NAME_RE.test(name)) {
    const text = await env.MEDIA.get(`${variant}/${name}`);
    if (text) {
      return new Response(decodeB64(text), { headers: { 'Content-Type': name.endsWith('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } });
    }
  }
  const origin = env.MEDIA_ORIGIN || `https://raw.githubusercontent.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/${env.GITHUB_BRANCH || 'main'}`;
  return new Response(null, { status: 302, headers: { Location: `${origin}/media/${parts.map(encodeURIComponent).join('/')}`, 'Cache-Control': 'private, max-age=300' } });
};

// ---------- publishing ----------

route('POST', '/api/publish/:slug', async (req, env, p, user) => {
  requireUser(user);
  const slug = checkSlug(p.slug);
  await requireLock(env, slug, user);
  const b = await readJson(req, 1_000).catch(() => ({}));
  const d = await env.DB.prepare('SELECT data, base_sha FROM drafts WHERE slug = ?').bind(slug).first();
  if (!d) throw new HttpError(400, 'There are no changes to publish on this page.');
  const gh = new GitHub(env);
  const path = `${PAGES_DIR}/${slug}.json`;
  const current = await gh.readText(path);
  if (!current) throw new HttpError(400, 'New pages arrive in a later version of the editor.');
  if (d.base_sha && current.sha !== d.base_sha && !b.overwrite) {
    throw new HttpError(409, 'Someone else published this page after your changes began. Publishing now would replace their version.', { conflict: true });
  }
  const { page, errors } = checkPage(JSON.parse(d.data), slug);
  if (errors.length) throw new HttpError(400, 'This page has problems that need fixing before it can be published.', { problems: errors.slice(0, 20) });

  // New photos this page uses, still waiting in KV.
  const used = mediaUsed(page);
  let pending = [];
  if (used.length) {
    const marks = used.map(() => '?').join(',');
    ({ results: pending } = await env.DB.prepare(`SELECT name FROM media WHERE published_at IS NULL AND name IN (${marks})`).bind(...used).all());
  }
  if (pending.length > MAX_NEW_PHOTOS) throw new HttpError(400, `Publish at most ${MAX_NEW_PHOTOS} new photos or videos at a time. Remove a few, publish, then add the rest.`);
  const noAlt = missingAlt(page, pending.map((m) => m.name));
  if (noAlt) throw new HttpError(400, 'This page has problems that need fixing before it can be published.', { problems: [`${noAlt === 1 ? 'A new photo needs' : `${noAlt} new photos need`} a description.`] });
  const files = [{ path, text: pageFileText(page) }];
  for (const { name } of pending) {
    const what = name.startsWith('video/') ? 'video' : 'photo';
    for (const [key, path] of filesFor(name)) {
      // Read from KV only when GitHub is sent the file. Nothing is committed if one is missing.
      files.push({ path, load: async () => {
        const missing = () => new HttpError(400, `The ${what} ${name} did not finish uploading. Replace it and try again.`);
        if (what === 'video') {
          const bytes = await env.MEDIA.get(key, 'arrayBuffer');
          if (!bytes) throw missing();
          return encodeB64(new Uint8Array(bytes));
        }
        const text = await env.MEDIA.get(key);
        if (!isB64(text)) throw missing();
        return text;
      } });
    }
  }
  const message = `${shownName(user)}: ${page.title} page\n\nPublished with the Kardia site editor.`;
  const sha = await gh.commit(files, message);

  const stmts = [
    env.DB.prepare('DELETE FROM drafts WHERE slug = ?').bind(slug),
    env.DB.prepare('INSERT INTO publishes (sha, slug, email, at) VALUES (?, ?, ?, ?)').bind(sha, slug, user.email, now()),
    ...pending.map(({ name }) => env.DB.prepare('UPDATE media SET published_at = ? WHERE name = ?').bind(now(), name)),
  ];
  await env.DB.batch(stmts);
  for (const { name } of pending) for (const [key] of filesFor(name)) await env.MEDIA.delete(key);
  await logActivity(env, user.email, 'publish', `${slug} ${sha.slice(0, 7)}`);
  return json({ ok: true, sha });
});

route('GET', '/api/builds/:sha', async (req, env, p, user) => {
  requireUser(user);
  if (!/^[0-9a-f]{7,40}$/.test(p.sha)) throw new HttpError(400, 'Unknown change.');
  return json(await new GitHub(env).buildFor(p.sha));
});

// ---------- history ----------

route('GET', '/api/history/:slug', async (req, env, p, user) => {
  requireUser(user);
  const slug = checkSlug(p.slug);
  return json({ versions: await new GitHub(env).history(`${PAGES_DIR}/${slug}.json`) });
});

route('GET', '/api/history/:slug/:sha', async (req, env, p, user) => {
  requireUser(user);
  const slug = checkSlug(p.slug);
  if (!/^[0-9a-f]{7,40}$/.test(p.sha)) throw new HttpError(400, 'Unknown version.');
  const f = await new GitHub(env).readText(`${PAGES_DIR}/${slug}.json`, p.sha);
  if (!f) throw new HttpError(404, 'That version could not be found.');
  return json({ page: JSON.parse(f.text) });
});

// ---------- entry ----------

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      checkOrigin(request);
      for (const r of routes) {
        if (r.method !== request.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const user = await currentUser(request, env);
        return await r.handler(request, env, params, user);
      }
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/preview-media/')) throw new HttpError(404, 'Not found.');
      return env.ASSETS.fetch(request);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      console.error(e && e.stack ? e.stack : e);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  },
};
