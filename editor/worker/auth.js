// Sign-in: Google proves who someone is; the editor list decides whether they may edit.

import { HttpError, b64url, b64urlToBytes, getCookie, now, sha256Hex } from './http.js';

const SESSION_COOKIE = 'kardia_session';
const SESSION_DAYS = 30;
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

// Google's signing keys, cached for an hour per Worker instance.
let keyCache = { url: '', at: 0, keys: [] };
const googleKeys = async (url, refresh = false) => {
  if (!refresh && keyCache.url === url && now() - keyCache.at < 3_600_000) return keyCache.keys;
  const res = await fetch(url);
  if (!res.ok) throw new HttpError(503, 'Google sign-in is not answering. Please try again in a minute.');
  const { keys } = await res.json();
  keyCache = { url, at: now(), keys };
  return keys;
};

const decodePart = (part) => JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));

// Checks a Google sign-in token (an ID token) and returns the person's verified address and name.
export const verifyGoogleToken = async (credential, env) => {
  const clientId = env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new HttpError(500, 'Google sign-in is not set up yet.');
  const parts = String(credential || '').split('.');
  if (parts.length !== 3) throw new HttpError(401, 'That sign-in did not work. Please try again.');
  let header;
  let claims;
  try {
    header = decodePart(parts[0]);
    claims = decodePart(parts[1]);
  } catch {
    throw new HttpError(401, 'That sign-in did not work. Please try again.');
  }
  if (header.alg !== 'RS256') throw new HttpError(401, 'That sign-in did not work. Please try again.');
  const url = env.GOOGLE_JWKS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
  let jwk = (await googleKeys(url)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await googleKeys(url, true)).find((k) => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, 'That sign-in did not work. Please try again.');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new HttpError(401, 'That sign-in did not work. Please try again.');
  const t = Math.floor(now() / 1000);
  if (!GOOGLE_ISSUERS.has(claims.iss) || claims.aud !== clientId || !(claims.exp > t) || (claims.iat && claims.iat > t + 300)) {
    throw new HttpError(401, 'That sign-in has expired. Please try again.');
  }
  if (!claims.email || claims.email_verified !== true) throw new HttpError(401, 'Google has not confirmed that email address yet.');
  return {
    email: String(claims.email).toLowerCase(),
    name: String(claims.name || claims.given_name || '').slice(0, 120),
    firstName: String(claims.given_name || String(claims.name || '').split(' ')[0] || '').slice(0, 60),
  };
};

const bootstrapAdmins = (env) =>
  String(env.BOOTSTRAP_ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

export const logActivity = (env, email, action, detail = '') =>
  env.DB.prepare('INSERT INTO activity (at, email, action, detail) VALUES (?, ?, ?, ?)').bind(now(), email, action, String(detail).slice(0, 500)).run();

// After Google (or dev sign-in) has confirmed who it is: check the editor list and open a session.
export const startSession = async (env, person) => {
  let user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(person.email).first();
  // The first admin comes from the BOOTSTRAP_ADMINS secret, and only while there is no admin at
  // all, so someone removed later cannot come back that way.
  const noAdmin = !user && !(await env.DB.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").first());
  if (noAdmin && bootstrapAdmins(env).includes(person.email)) {
    await env.DB.prepare("INSERT INTO users (email, name, first_name, role, status, invited_at) VALUES (?, ?, ?, 'admin', 'active', ?)")
      .bind(person.email, person.name, person.firstName, now()).run();
    user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(person.email).first();
  }
  if (!user) throw new HttpError(403, `${person.email} is not on the editor list. Ask a site admin to invite you.`);
  await env.DB.prepare("UPDATE users SET status = 'active', last_login = ?, name = CASE WHEN name = '' THEN ? ELSE name END, first_name = CASE WHEN first_name = '' THEN ? ELSE first_name END WHERE email = ?")
    .bind(now(), person.name, person.firstName, person.email).run();
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const expires = now() + SESSION_DAYS * 86_400_000;
  await env.DB.prepare('INSERT INTO sessions (token_hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), person.email, now(), expires).run();
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()).run();
  await logActivity(env, person.email, 'sign-in');
  return { token, expires };
};

export const sessionCookie = (request, token, expires) => {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  const maxAge = Math.max(0, Math.floor((expires - now()) / 1000));
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
};

export const clearCookie = (request) => sessionCookie(request, '', now());

// The signed-in editor for this request, or null.
export const currentUser = async (request, env) => {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT u.email, u.name, u.first_name, u.role FROM sessions s JOIN users u ON u.email = s.email WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'",
  ).bind(await sha256Hex(token), now()).first();
  return row ? { email: row.email, name: row.name, firstName: row.first_name, role: row.role } : null;
};

export const endSession = async (request, env) => {
  const token = getCookie(request, SESSION_COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
};

// Dev sign-in, for running the editor on this computer only. It refuses unless DEV_LOGIN is on
// AND the request came to localhost, so it can never work on the real editor.
export const devSignInAllowed = (request, env) => {
  const host = new URL(request.url).hostname;
  return env.DEV_LOGIN === 'true' && (host === 'localhost' || host === '127.0.0.1');
};
