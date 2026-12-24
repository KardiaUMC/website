// Reads the site's content from GitHub and saves published changes as commits, acting as the
// church's GitHub App (never as anyone's personal account).

import { HttpError, b64url, now } from './http.js';

// ---------- GitHub App sign-in ----------

const pemToDer = (pem) => {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

// GitHub hands out keys in PKCS#1 form ("BEGIN RSA PRIVATE KEY"); the browser crypto API wants
// PKCS#8, which is the same key wrapped in a short header. This adds the wrapper.
const derLength = (n) => {
  if (n < 0x80) return [n];
  const bytes = [];
  while (n > 0) { bytes.unshift(n & 0xff); n >>= 8; }
  return [0x80 | bytes.length, ...bytes];
};
const pkcs1ToPkcs8 = (pkcs1) => {
  const version = [0x02, 0x01, 0x00];
  const algorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const key = [0x04, ...derLength(pkcs1.length), ...pkcs1];
  const inner = [...version, ...algorithm, ...key];
  return new Uint8Array([0x30, ...derLength(inner.length), ...inner]);
};

const importAppKey = (pem) => {
  const der = pemToDer(pem);
  const pkcs8 = /BEGIN RSA PRIVATE KEY/.test(pem) ? pkcs1ToPkcs8(der) : der;
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
};

const appJwt = async (env) => {
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) throw new HttpError(500, 'The connection to GitHub is not set up yet.');
  const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const t = Math.floor(now() / 1000);
  const head = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iat: t - 60, exp: t + 540, iss: String(env.GITHUB_APP_ID) })}`;
  const key = await importAppKey(env.GITHUB_APP_PRIVATE_KEY);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head)));
  return `${head}.${b64url(sig)}`;
};

// An installation token lasts an hour; keep it until five minutes before it runs out.
let tokenCache = { token: '', until: 0 };

export class GitHub {
  constructor(env) {
    this.env = env;
    this.api = (env.GITHUB_API || 'https://api.github.com').replace(/\/$/, '');
    this.owner = env.GITHUB_OWNER;
    this.repo = env.GITHUB_REPO;
    this.branch = env.GITHUB_BRANCH || 'main';
  }

  async token() {
    if (this.env.GITHUB_TOKEN) return this.env.GITHUB_TOKEN; // local development only
    if (tokenCache.token && tokenCache.until > now()) return tokenCache.token;
    const jwt = await appJwt(this.env);
    let id = this.env.GITHUB_INSTALLATION_ID;
    if (!id) {
      const inst = await this.raw('GET', `/repos/${this.owner}/${this.repo}/installation`, null, jwt);
      id = inst.id;
    }
    const t = await this.raw('POST', `/app/installations/${id}/access_tokens`, {}, jwt);
    tokenCache = { token: t.token, until: Date.parse(t.expires_at) - 300_000 };
    return t.token;
  }

  async raw(method, path, body, bearer) {
    const res = await fetch(`${this.api}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${bearer}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'kardia-site-editor',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const text = await res.text();
      const err = new HttpError(502, 'GitHub did not accept the change. Please try again in a minute.', { github: res.status });
      err.githubStatus = res.status;
      err.githubBody = text.slice(0, 500);
      throw err;
    }
    return res.status === 204 ? null : res.json();
  }

  async req(method, path, body) {
    return this.raw(method, `/repos/${this.owner}/${this.repo}${path}`, body, await this.token());
  }

  // A text file as it stands on the branch (or at a commit), or null if it does not exist.
  async readText(path, ref = this.branch) {
    const f = await this.req('GET', `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
    if (!f || Array.isArray(f)) return null;
    const bin = atob(String(f.content || '').replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { sha: f.sha, text: new TextDecoder().decode(bytes) };
  }

  async listDir(path) {
    const list = await this.req('GET', `/contents/${encodePath(path)}?ref=${encodeURIComponent(this.branch)}`);
    return Array.isArray(list) ? list : [];
  }

  // Saves files as one commit on the branch. Each file is { path, text }, { path, base64 }, or
  // { path, load }, where load() gives the base64 text only when it is sent. Videos are large, so
  // the Worker holds one file at a time instead of every new photo and video at once.
  async commit(files, message) {
    const blobs = [];
    for (const f of files) {
      if (f.text !== undefined) continue;
      const base64 = f.base64 !== undefined ? f.base64 : await f.load();
      // The body is built by hand so a large photo is not parsed and re-encoded on the way through.
      const b = await this.req('POST', '/git/blobs', `{"encoding":"base64","content":"${base64}"}`);
      blobs.push([f.path, b.sha]);
    }
    const blobSha = Object.fromEntries(blobs);
    for (let attempt = 0; attempt < 3; attempt++) {
      const ref = await this.req('GET', `/git/ref/heads/${encodeURIComponent(this.branch)}`);
      const head = ref.object.sha;
      const base = await this.req('GET', `/git/commits/${head}`);
      const tree = await this.req('POST', '/git/trees', {
        base_tree: base.tree.sha,
        tree: files.map((f) => (f.text !== undefined
          ? { path: f.path, mode: '100644', type: 'blob', content: f.text }
          : { path: f.path, mode: '100644', type: 'blob', sha: blobSha[f.path] })),
      });
      const c = await this.req('POST', '/git/commits', { message, tree: tree.sha, parents: [head] });
      try {
        await this.req('PATCH', `/git/refs/heads/${encodeURIComponent(this.branch)}`, { sha: c.sha, force: false });
        return c.sha;
      } catch (e) {
        // Someone else's change landed first: build the commit again on top of theirs.
        if (e.githubStatus !== 422 || attempt === 2) throw e;
      }
    }
    throw new HttpError(502, 'GitHub did not accept the change. Please try again in a minute.');
  }

  async history(path, perPage = 30) {
    const list = await this.req('GET', `/commits?sha=${encodeURIComponent(this.branch)}&path=${encodeURIComponent(path)}&per_page=${perPage}`);
    return (list || []).map((c) => ({
      sha: c.sha,
      date: c.commit.committer?.date || c.commit.author?.date,
      message: String(c.commit.message || '').split('\n')[0],
    }));
  }

  // The site build GitHub ran for a commit: queued, in_progress or completed (+ conclusion).
  async buildFor(sha) {
    const r = await this.req('GET', `/actions/runs?head_sha=${encodeURIComponent(sha)}&per_page=5`);
    const run = r && r.workflow_runs && r.workflow_runs[0];
    return run ? { status: run.status, conclusion: run.conclusion, url: run.html_url } : { status: 'waiting', conclusion: null };
  }
}

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
