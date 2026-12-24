// Every page as it stands today must pass the publish check unchanged, and the cleaners must
// remove what is unsafe while leaving the site's own formatting alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPage, mediaUsed, missingAlt, pageFileText } from '../worker/content.js';
import { sanitizeHtml, safeHref } from '../../src/render/sanitize.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PAGES = path.join(SITE, 'content/pages');
const files = fs.readdirSync(PAGES).filter((f) => f.endsWith('.json'));

test('every current page passes the publish check and comes back unchanged', () => {
  assert.ok(files.length >= 13);
  for (const f of files) {
    const text = fs.readFileSync(path.join(PAGES, f), 'utf8');
    const page = JSON.parse(text);
    const { page: out, errors } = checkPage(structuredClone(page), f.slice(0, -5));
    assert.deepEqual(errors, [], f);
    assert.deepEqual(out, page, f);
    assert.equal(pageFileText(out), text, `${f} is written back byte for byte`);
  }
});

test('every photo a page uses exists in media/', () => {
  for (const f of files) {
    const page = JSON.parse(fs.readFileSync(path.join(PAGES, f), 'utf8'));
    for (const name of mediaUsed(page)) assert.ok(fs.existsSync(path.join(SITE, 'media', name)), `${f}: ${name}`);
  }
});

test('the publish check refuses broken pages', () => {
  const page = JSON.parse(fs.readFileSync(path.join(PAGES, 'home.json'), 'utf8'));
  assert.match(checkPage(structuredClone(page), 'contact').errors[0], /does not match/);
  const bad = structuredClone(page);
  bad.sections[0].blocks[0].layout.desktop.col = [0, 40];
  assert.ok(checkPage(bad, 'home').errors.some((e) => /off the grid/.test(e)));
  const bad2 = structuredClone(page);
  bad2.sections[0].type = 'iframe';
  assert.ok(checkPage(bad2, 'home').errors.some((e) => /unknown kind of section/.test(e)));
  const bad3 = structuredClone(page);
  const img = bad3.sections.flatMap((s) => s.blocks || []).find((b) => b.type === 'image');
  img.image.src = 'https://evil.example/x.jpg';
  assert.ok(checkPage(bad3, 'home').errors.some((e) => /not a photo or video on this site/.test(e)));
});

test('the publish check cleans text it is sent by hand', () => {
  const page = JSON.parse(fs.readFileSync(path.join(PAGES, 'home.json'), 'utf8'));
  const p = structuredClone(page);
  const txt = p.sections.flatMap((s) => s.blocks || []).find((b) => b.type === 'text');
  txt.html = '<p onclick="x()">Hi<script>alert(1)</script> <a href="javascript:alert(1)">there</a></p>';
  const btn = p.sections.flatMap((s) => s.blocks || []).find((b) => b.type === 'button');
  btn.href = 'javascript:alert(1)';
  btn.text = 'Give <img src=x onerror=alert(1)>';
  const { page: out, errors } = checkPage(p, 'home');
  assert.deepEqual(errors, []);
  const t2 = out.sections.flatMap((s) => s.blocks || []).find((b) => b.id === txt.id);
  assert.equal(t2.html, '<p>Hi there</p>');
  const b2 = out.sections.flatMap((s) => s.blocks || []).find((b) => b.id === btn.id);
  assert.equal(b2.href, '');
  assert.equal(b2.text, 'Give ');
});

test('new photos without a description are counted', () => {
  const page = { sections: [{ type: 'grid', blocks: [
    { type: 'image', image: { src: '/media/new-abc123.jpg', alt: '' } },
    { type: 'image', image: { src: '/media/new-def456.jpg', alt: 'Choir' } },
    { type: 'image', image: { src: '/media/old.jpg', alt: '' } },
  ] }] };
  assert.equal(missingAlt(page, ['new-abc123.jpg', 'new-def456.jpg']), 1);
  assert.equal(missingAlt(page, []), 0);
});

test('every existing rich text field is already clean', () => {
  let n = 0;
  const walk = (o) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
      if ((k === 'html' || k === 'description') && typeof v === 'string') { assert.equal(sanitizeHtml(v), v); n++; } else walk(v);
    }
  };
  for (const f of files) walk(JSON.parse(fs.readFileSync(path.join(PAGES, f), 'utf8')).sections);
  assert.ok(n > 40, `checked ${n} fields`);
});

test('the text cleaner removes unsafe and foreign formatting', () => {
  const cases = [
    ['<p>a<script>x</script>b</p>', '<p>ab</p>'],
    ['<p onclick="x">a</p>', '<p>a</p>'],
    ['<p><a href="javascript:alert(1)">a</a></p>', '<p>a</p>'],
    ['<p><a href="jav&#x61;script:alert(1)">a</a></p>', '<p>a</p>'],
    ['<p><a href="java\tscript:x">a</a></p>', '<p>a</p>'],
    ['<p><a href="data:text/html,x">a</a></p>', '<p>a</p>'],
    ['<p><a href="/contact" target="_blank">a</a></p>', '<p><a href="/contact" target="_blank">a</a></p>'],
    ['<p><a href="mailto:a@b.org">a</a></p>', '<p><a href="mailto:a@b.org">a</a></p>'],
    ['<b>a</b><i>b</i>', '<strong>a</strong><em>b</em>'],
    ['<div>a</div>', '<p>a</p>'],
    ['<p style="color:red;text-align:center">a</p>', '<p style="text-align:center">a</p>'],
    ['<p class="t-large evil">a</p>', '<p class="t-large">a</p>'],
    ['<p>a<svg><script>x</script></svg>b</p>', '<p>ab</p>'],
    ['<p>a<!-- hi -->b</p>', '<p>ab</p>'],
    ['<p>a<em>b</p>', '<p>a<em>b</em></p>'],
    ['<ul><li>a</li><li>b</li></ul>', '<ul><li>a</li><li>b</li></ul>'],
    ['<p><img src=x onerror=alert(1)>a</p>', '<p>a</p>'],
  ];
  for (const [input, want] of cases) assert.equal(sanitizeHtml(input), want, input);
  assert.equal(safeHref('vbscript:x'), false);
  assert.equal(safeHref('https://kardiachurch.org'), true);
  assert.equal(safeHref('//evil.example/x'), true); // a web address without its scheme
});
