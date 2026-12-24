// Full-size preview of a page's draft, as visitors will see it once it is published.
// Only signed-in editors can open it. Links to other pages open their drafts; forms never send.

import { api } from './api.js';
import { loadSiteCss, pageHtml } from './render-frame.js';

const frame = document.querySelector('.pv-frame');
const label = document.querySelector('.pv-label');
const noteEl = document.querySelector('.pv-note');
let site = null;
let paths = null;

const say = (t) => { noteEl.textContent = t; };

const slugFor = (href) => {
  const u = new URL(href, location.origin);
  if (u.origin !== location.origin || !u.pathname.startsWith('/preview-media')) return null;
  const path = u.pathname.replace(/^\/preview-media/, '') || '/';
  if (path.startsWith('/media/')) return null;
  return paths.get(path === '/home' ? '/' : path.replace(/\/$/, '') || '/') || null;
};

const wire = (win, doc) => {
  win.addEventListener('submit', (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    say('Forms do not send from the preview.');
  }, true);
  win.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (/^(mailto|tel):/i.test(href) || href.startsWith('#')) return;
    e.preventDefault();
    const slug = slugFor(a.href);
    if (slug) location.hash = slug;
    else if (/^https?:/i.test(a.href) && !a.href.startsWith(location.origin)) window.open(a.href, '_blank', 'noopener');
    else say('That link opens a file or page the preview cannot show.');
  }, true);
  doc.documentElement.classList.add('pv');
};

const show = async () => {
  const slug = location.hash.replace(/^#\/?/, '') || 'home';
  say('');
  try {
    if (!site) {
      const me = await api('GET', '/api/me');
      if (!me.user) { label.textContent = 'Please sign in to the editor first.'; return; }
      const [s, pages] = await Promise.all([api('GET', '/api/site'), api('GET', '/api/pages'), loadSiteCss()]);
      site = s.site;
      paths = new Map(pages.pages.map((p) => [p.slug === 'home' ? '/' : `/${p.slug}`, p.slug]));
    }
    const data = await api('GET', `/api/pages/${slug}`);
    const page = data.draft ? data.draft.data : data.published;
    label.textContent = data.draft ? `Preview of the draft: ${page.title}` : `${page.title} (no unpublished changes)`;
    document.title = `Preview: ${page.title} | Kardia editor`;
    frame.addEventListener('ed-ready', () => wire(frame.contentWindow, frame.contentDocument), { once: true });
    frame.srcdoc = pageHtml(site, page, { editor: false });
  } catch (e) {
    label.textContent = e.message;
  }
};

window.addEventListener('hashchange', show);
show();
