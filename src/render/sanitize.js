// Cleans rich text down to the formatting the site's styles support.
// It runs in the editor (in the browser) and again in the editor's Worker before anything is
// published, so it uses plain string handling and no DOM. Text that is already clean comes out
// exactly as it went in.

const ALLOWED = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'em', 'a', 'span', 'br']);
const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'li']);
const VOID = new Set(['br']);
// What browsers produce while editing, mapped to the tags the site uses.
const RENAME = { b: 'strong', i: 'em', div: 'p' };
// Removed together with everything inside them.
const DROP = new Set(['script', 'style', 'template', 'iframe', 'object', 'embed', 'svg', 'math', 'noscript', 'head', 'title', 'textarea', 'select', 'button', 'form', 'input']);

const TEXT_CLASSES = new Set(['t-large', 't-small', 'fit']);
const classOk = (tag, c) => {
  if (BLOCKS.has(tag)) return TEXT_CLASSES.has(c);
  if (tag === 'span') return c === 'hl' || /^c-[A-Za-z][A-Za-z0-9]*$/.test(c);
  return false;
};

const escAttr = (v) => String(v).replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const decode = (v) => String(v)
  .replace(/&#x([0-9a-f]+);?/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);?/g, (m, d) => String.fromCodePoint(Number(d)))
  .replace(/&colon;/gi, ':').replace(/&tab;/gi, '').replace(/&newline;/gi, '').replace(/&amp;/gi, '&');

// Site paths, page anchors, web, email and phone links only.
export const safeHref = (href) => {
  const v = decode(href).replace(/[\u0000- \u007f]/g, '').toLowerCase();
  if (!v) return false;
  if (v.startsWith('/') || v.startsWith('#')) return !v.startsWith('//') || /^\/\/[a-z0-9.-]+(\/|$)/.test(v);
  const scheme = v.match(/^([a-z][a-z0-9+.-]*):/);
  if (!scheme) return true; // relative path such as "contact"
  return ['http', 'https', 'mailto', 'tel'].includes(scheme[1]);
};

const ATTR_RE = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const cleanAttrs = (tag, raw) => {
  const out = [];
  for (const m of raw.matchAll(ATTR_RE)) {
    const name = m[1].toLowerCase();
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    if (name === 'class') {
      const kept = value.split(/\s+/).filter((c) => c && classOk(tag, c));
      if (kept.length) out.push(`class="${escAttr(kept.join(' '))}"`);
    } else if (name === 'style') {
      // Only text alignment on paragraphs, headings and list items.
      if (!BLOCKS.has(tag)) continue;
      const al = value.match(/(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)\s*(?:;|$)/i);
      if (al) out.push(`style="text-align:${al[1].toLowerCase()}"`);
    } else if (tag === 'a' && name === 'href') {
      if (safeHref(value)) out.push(`href="${escAttr(value)}"`);
    } else if (tag === 'a' && name === 'target') {
      if (value === '_blank') out.push('target="_blank"');
    } else if (tag === 'span' && name === 'data-highlight') {
      // Highlight settings (shape, thickness, color) that site.js reads; kept as data.
      if (value.length <= 600) out.push(`data-highlight="${escAttr(value)}"`);
    }
  }
  return out.length ? ` ${out.join(' ')}` : '';
};

const TOKEN_RE = /<!--[\s\S]*?(?:-->|$)|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<|[^<]+/g;

export const sanitizeHtml = (html) => {
  const src = String(html ?? '');
  let out = '';
  const stack = [];
  let dropping = null; // [tag, depth] while inside a removed element
  for (const m of src.matchAll(TOKEN_RE)) {
    const tok = m[0];
    if (tok.startsWith('<!--')) continue;
    if (tok === '<') { if (!dropping) out += '&lt;'; continue; }
    if (!m[1]) { if (!dropping) out += tok.replace(/>/g, '&gt;'); continue; }
    const closing = tok[1] === '/';
    let tag = m[1].toLowerCase();
    if (dropping) {
      if (tag === dropping[0]) dropping[1] += closing ? -1 : (/\/\s*>$/.test(tok) ? 0 : 1);
      if (dropping[1] <= 0) dropping = null;
      continue;
    }
    if (DROP.has(tag)) {
      if (!closing && !/\/\s*>$/.test(tok)) dropping = [tag, 1];
      continue;
    }
    tag = RENAME[tag] || tag;
    if (!ALLOWED.has(tag)) continue;
    if (closing) {
      const at = Math.max(stack.lastIndexOf(tag), tag === 'a' ? stack.lastIndexOf(NOLINK) : -1);
      if (at === -1) continue;
      while (stack.length > at) out += closeTag(stack.pop());
      continue;
    }
    if (VOID.has(tag)) { out += `<${tag}>`; continue; }
    const a = cleanAttrs(tag, m[2] || '');
    // A link with an unsafe address keeps its words but loses the link.
    if (tag === 'a' && !/\shref="/.test(a)) { stack.push(NOLINK); continue; }
    out += `<${tag}${a}>`;
    stack.push(tag);
  }
  while (stack.length) out += closeTag(stack.pop());
  return out;
};

const NOLINK = 'a (dropped)';
const closeTag = (t) => (t === NOLINK ? '' : `</${t}>`);

// Plain text (titles, button labels): no tags at all.
export const sanitizeText = (s) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
