// A stand-in for the parts of the GitHub API the editor uses, for running and testing the editor on
// one computer without touching the real repo. It works on a scratch copy of content/ and media/.
//
//   node dev/mock-github.mjs --work /tmp/kardia-work [--port 8799]
//
// It also signs pretend Google sign-in tokens (/__test/google-token) so tests can exercise the real
// sign-in check. None of this is used by the deployed editor.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
const PORT = Number(args.port || 8799);
const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WORK = path.resolve(args.work || path.join(SITE, '.mock-work'));
const BRANCH = 'main';

// ---------- scratch copy ----------
if (!fs.existsSync(path.join(WORK, 'content'))) {
  fs.mkdirSync(WORK, { recursive: true });
  fs.cpSync(path.join(SITE, 'content'), path.join(WORK, 'content'), { recursive: true });
  // A copy-on-write clone where the disk supports it, so 400 MB of photos is not really copied.
  fs.cpSync(path.join(SITE, 'media'), path.join(WORK, 'media'), { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
}

const blobs = new Map(); // sha -> Buffer, or { file } for media read on demand
const blobSha = (buf) => crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
const putBlob = (buf) => { const s = blobSha(buf); blobs.set(s, buf); return s; };
const readBlob = (s) => { const b = blobs.get(s); return Buffer.isBuffer(b) ? b : b ? fs.readFileSync(b.file) : null; };

const walk = (dir, rel = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const r = rel ? `${rel}/${e.name}` : e.name;
  return e.isDirectory() ? walk(path.join(dir, e.name), r) : [r];
});

const trees = new Map(); // tree id -> Map(path -> blob sha)
const commits = new Map(); // sha -> { sha, tree, parent, message, date }
let head;

const initial = new Map();
for (const top of ['content', 'media']) {
  for (const r of walk(path.join(WORK, top), top)) {
    const file = path.join(WORK, r);
    if (top === 'content') initial.set(r, putBlob(fs.readFileSync(file)));
    else {
      const s = `media-${crypto.createHash('sha1').update(r).digest('hex')}`;
      blobs.set(s, { file });
      initial.set(r, s);
    }
  }
}
trees.set('tree-0', initial);
head = 'c'.repeat(40);
commits.set(head, { sha: head, tree: 'tree-0', parent: null, message: 'Rebuild kardiachurch.org as a static site', date: new Date(Date.now() - 86_400_000).toISOString() });

const newId = () => crypto.randomBytes(20).toString('hex');
const resolveRef = (ref) => (ref === BRANCH || !ref ? head : commits.has(ref) ? ref : [...commits.keys()].find((k) => k.startsWith(ref)));

// ---------- pretend Google sign-in ----------
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'mock-1', alg: 'RS256', use: 'sig' };
const b64u = (b) => Buffer.from(b).toString('base64url');
const googleToken = ({ email, aud, name = 'Test Person', verified = true, exp = 3600 }) => {
  const t = Math.floor(Date.now() / 1000);
  const head64 = b64u(JSON.stringify({ alg: 'RS256', kid: 'mock-1', typ: 'JWT' }));
  const body64 = b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud, sub: '1', email, email_verified: verified, name, given_name: name.split(' ')[0], iat: t, exp: t + exp }));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head64}.${body64}`), privateKey);
  return `${head64}.${body64}.${b64u(sig)}`;
};

// ---------- server ----------
const send = (res, status, data, type = 'application/json') => {
  const body = type === 'application/json' ? JSON.stringify(data) : data;
  res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
  res.end(body);
};
const body = (req) => new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c).toString('utf8'))); });
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.svg': 'image/svg+xml' };
const log = [];

http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  const p = decodeURIComponent(u.pathname);
  log.push(`${req.method} ${u.pathname}${u.search}`);
  try {
    if (p === '/__test/jwks') return send(res, 200, { keys: [jwk] });
    if (p === '/__test/google-token') return send(res, 200, { token: googleToken({ email: u.searchParams.get('email'), aud: u.searchParams.get('aud'), name: u.searchParams.get('name') || 'Test Person', verified: u.searchParams.get('verified') !== 'false', exp: Number(u.searchParams.get('exp') || 3600) }) });
    if (p === '/__test/log') return send(res, 200, { log });
    if (p === '/__test/head') return send(res, 200, { head, message: commits.get(head).message });
    // Someone else pushes a change, to test conflicts.
    if (p === '/__test/push' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      const map = new Map(trees.get(commits.get(head).tree));
      map.set(b.path, putBlob(Buffer.from(b.text)));
      const t = `tree-${newId()}`; trees.set(t, map);
      const c = newId(); commits.set(c, { sha: c, tree: t, parent: head, message: b.message || 'Outside change', date: new Date().toISOString() });
      head = c;
      fs.writeFileSync(path.join(WORK, b.path), b.text);
      return send(res, 200, { sha: c });
    }
    if (p.startsWith('/raw/')) {
      const f = path.join(WORK, p.slice('/raw/'.length));
      if (!f.startsWith(WORK) || !fs.existsSync(f)) return send(res, 404, 'Not found', 'text/plain');
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream' });
      return fs.createReadStream(f).pipe(res);
    }
    const m = p.match(/^\/repos\/[^/]+\/[^/]+(\/.*)$/);
    if (!m) return send(res, 404, { message: 'Not Found' });
    const r = m[1];

    if (req.method === 'GET' && r.startsWith('/contents/')) {
      const want = r.slice('/contents/'.length).replace(/\/$/, '');
      const c = commits.get(resolveRef(u.searchParams.get('ref')));
      if (!c) return send(res, 404, { message: 'No commit found for the ref' });
      const map = trees.get(c.tree);
      if (map.has(want)) {
        const buf = readBlob(map.get(want));
        return send(res, 200, { type: 'file', name: path.basename(want), path: want, sha: map.get(want), encoding: 'base64', content: buf.toString('base64').replace(/(.{60})/g, '$1\n') });
      }
      const prefix = `${want}/`;
      const names = new Map();
      for (const [k, s] of map) if (k.startsWith(prefix)) { const rest = k.slice(prefix.length); const n = rest.split('/')[0]; names.set(n, rest.includes('/') ? { type: 'dir' } : { type: 'file', sha: s }); }
      if (!names.size) return send(res, 404, { message: 'Not Found' });
      return send(res, 200, [...names].map(([name, v]) => ({ name, path: prefix + name, type: v.type, sha: v.sha || '' })));
    }
    if (req.method === 'GET' && r === `/git/ref/heads/${BRANCH}`) return send(res, 200, { ref: `refs/heads/${BRANCH}`, object: { sha: head, type: 'commit' } });
    if (req.method === 'GET' && r.startsWith('/git/commits/')) {
      const c = commits.get(r.split('/').pop());
      return c ? send(res, 200, { sha: c.sha, tree: { sha: c.tree }, message: c.message }) : send(res, 404, { message: 'Not Found' });
    }
    if (req.method === 'POST' && r === '/git/blobs') {
      const b = JSON.parse(await body(req));
      if (b.encoding !== 'base64' || !/^[A-Za-z0-9+/]*={0,2}$/.test(b.content)) return send(res, 422, { message: 'Bad blob' });
      return send(res, 201, { sha: putBlob(Buffer.from(b.content, 'base64')) });
    }
    if (req.method === 'POST' && r === '/git/trees') {
      const b = JSON.parse(await body(req));
      const base = trees.get(b.base_tree);
      if (!base) return send(res, 422, { message: 'base_tree not found' });
      const map = new Map(base);
      for (const e of b.tree) {
        if (e.sha === null) map.delete(e.path);
        else if (typeof e.content === 'string') map.set(e.path, putBlob(Buffer.from(e.content, 'utf8')));
        else if (blobs.has(e.sha)) map.set(e.path, e.sha);
        else return send(res, 422, { message: `blob ${e.sha} not found` });
      }
      const t = `tree-${newId()}`;
      trees.set(t, map);
      return send(res, 201, { sha: t });
    }
    if (req.method === 'POST' && r === '/git/commits') {
      const b = JSON.parse(await body(req));
      if (!trees.has(b.tree)) return send(res, 422, { message: 'tree not found' });
      const c = newId();
      commits.set(c, { sha: c, tree: b.tree, parent: b.parents[0], message: b.message, date: new Date().toISOString() });
      return send(res, 201, { sha: c });
    }
    if (req.method === 'PATCH' && r === `/git/refs/heads/${BRANCH}`) {
      const b = JSON.parse(await body(req));
      const c = commits.get(b.sha);
      if (!c) return send(res, 422, { message: 'Object does not exist' });
      if (c.parent !== head && !b.force) return send(res, 422, { message: 'Update is not a fast forward' });
      const before = trees.get(commits.get(head).tree);
      const after = trees.get(c.tree);
      for (const [k, s] of after) if (before.get(k) !== s) { const f = path.join(WORK, k); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, readBlob(s)); }
      for (const k of before.keys()) if (!after.has(k)) fs.rmSync(path.join(WORK, k), { force: true });
      head = c.sha;
      return send(res, 200, { ref: `refs/heads/${BRANCH}`, object: { sha: head } });
    }
    if (req.method === 'GET' && r === '/commits') {
      const want = u.searchParams.get('path');
      const out = [];
      for (let s = head; s && out.length < Number(u.searchParams.get('per_page') || 30); s = commits.get(s).parent) {
        const c = commits.get(s);
        const mine = trees.get(c.tree).get(want);
        const theirs = c.parent ? trees.get(commits.get(c.parent).tree).get(want) : undefined;
        if (mine !== theirs) out.push({ sha: c.sha, commit: { message: c.message, committer: { date: c.date }, author: { date: c.date } } });
      }
      return send(res, 200, out);
    }
    if (req.method === 'GET' && r === '/actions/runs') {
      const c = commits.get(u.searchParams.get('head_sha'));
      if (!c) return send(res, 200, { workflow_runs: [] });
      const age = Date.now() - Date.parse(c.date);
      const done = age > 3000;
      return send(res, 200, { workflow_runs: [{ status: done ? 'completed' : 'in_progress', conclusion: done ? 'success' : null, html_url: 'https://github.com/KardiaUMC/website/actions' }] });
    }
    return send(res, 404, { message: 'Not Found' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { message: String(e) });
  }
}).listen(PORT, () => console.log(`Mock GitHub on http://localhost:${PORT} (work copy: ${WORK})`));
