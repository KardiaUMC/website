// New blocks and sections from the layout tools: where they land on the grid, and that the
// publish check accepts every one of them unchanged.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPage } from '../worker/content.js';
import { GRID, placeNewBlock, copyBlock, restack, stackOrder, newSection, copySection, newDivider } from '../app/blueprints.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readPage = (slug) => JSON.parse(fs.readFileSync(path.join(SITE, 'content/pages', `${slug}.json`), 'utf8'));
const photos = readPage('home').sections.flatMap((s) => s.blocks || []).filter((b) => b.type === 'image').map((b) => b.image);

const TYPES = [
  ['text', {}], ['image', { image: photos[0] }], ['button', {}], ['form', {}], ['marquee', {}],
  ['instagram', {}], ['social', {}], ['gallery', { images: photos.slice(0, 2) }],
];

const covers = (a, b) => a.col[0] < b.col[1] && b.col[0] < a.col[1] && a.row[0] < b.row[1] && b.row[0] < a.row[1];
const overlaps = (blocks, bp) => {
  const out = [];
  blocks.forEach((a, i) => blocks.slice(i + 1).forEach((b) => { if (covers(a.layout[bp], b.layout[bp])) out.push(`${a.type} and ${b.type}`); }));
  return out;
};
const onGrid = (l, bp) => l.col[0] >= 1 && l.col[1] <= GRID[bp].lines && l.col[0] < l.col[1] && l.row[0] >= 1 && l.row[0] < l.row[1] && Number.isInteger(l.z);

// Checks a page holding the given sections the way the server does when a draft is saved.
const passes = (sections) => {
  const page = readPage('team-2');
  page.sections.push(...structuredClone(sections));
  const before = structuredClone(page);
  const { page: out, errors } = checkPage(page, 'team-2');
  assert.deepEqual(errors, []);
  assert.deepEqual(out, before, 'the check changed nothing');
};

test('every kind of block placed in a blank section lands on the grid without covering another', () => {
  const sec = newSection('blank');
  for (const [type, extra] of TYPES) placeNewBlock(sec, type, extra, { bp: 'desktop', col: 6, row: 2 });
  assert.equal(sec.blocks.length, TYPES.length);
  for (const bp of ['desktop', 'mobile']) {
    for (const b of sec.blocks) assert.ok(onGrid(b.layout[bp], bp), `${b.type} on ${bp}: ${JSON.stringify(b.layout[bp])}`);
    assert.deepEqual(overlaps(sec.blocks, bp), [], bp);
    // The section has rows enough for its lowest block.
    assert.ok(sec.grid.rows[bp] >= Math.max(...sec.blocks.map((b) => b.layout[bp].row[1] - 1)), bp);
  }
  assert.equal(new Set(sec.blocks.map((b) => b.id)).size, sec.blocks.length, 'every block has its own id');
  passes([sec]);
});

test('a new block lands on the clicked cell when it is free, inside the margins', () => {
  const sec = newSection('blank');
  const b = placeNewBlock(sec, 'button', {}, { bp: 'desktop', col: 9, row: 3 });
  assert.deepEqual(b.layout.desktop.col, [9, 15]);
  assert.deepEqual(b.layout.desktop.row, [3, 5]);
  // Clicked near the right side: pulled back inside the margin.
  const c = placeNewBlock(sec, 'text', {}, { bp: 'desktop', col: 24, row: 10 });
  assert.equal(c.layout.desktop.col[1], GRID.desktop.last);
  // Scrolling text runs edge to edge.
  const m = placeNewBlock(sec, 'marquee', {}, { bp: 'desktop', col: 9, row: 20 });
  assert.deepEqual(m.layout.desktop.col, [1, 27]);
  assert.deepEqual(m.layout.mobile.col, [1, 11]);
});

test('on phones, new blocks stack in the order they read on a computer', () => {
  const sec = newSection('blank');
  const low = placeNewBlock(sec, 'text', {}, { bp: 'desktop', col: 2, row: 10 });
  const high = placeNewBlock(sec, 'button', {}, { bp: 'desktop', col: 2, row: 2 });
  assert.ok(high.layout.mobile.row[1] <= low.layout.mobile.row[0], 'the higher block comes first on phones');
  assert.deepEqual(overlaps(sec.blocks, 'mobile'), []);
});

test('a block added in the phone view goes below everything on the desktop layout', () => {
  const sec = newSection('blank');
  placeNewBlock(sec, 'text', {}, { bp: 'desktop', col: 2, row: 2 });
  const b = placeNewBlock(sec, 'button', {}, { bp: 'mobile', col: 3, row: 1 });
  assert.equal(b.layout.mobile.col[0], 3);
  assert.equal(b.layout.desktop.row[0], sec.blocks[0].layout.desktop.row[1]);
  assert.deepEqual(overlaps(sec.blocks, 'mobile'), []);
  assert.deepEqual(overlaps(sec.blocks, 'desktop'), []);
});

test('blocks added to a real section of the site do not cover what is there', () => {
  const sec = structuredClone(readPage('team-2').sections[0]);
  const before = sec.blocks.length;
  const b = placeNewBlock(sec, 'text', {}, { bp: 'desktop', col: 2, row: 2 });
  assert.equal(sec.blocks.length, before + 1);
  for (const other of sec.blocks.slice(0, -1)) assert.ok(!covers(b.layout.desktop, other.layout.desktop), other.type);
  passes([sec]);
});

test('a copied block sits just below the original, on top, with its own id', () => {
  const sec = newSection('blank');
  const a = placeNewBlock(sec, 'image', { image: photos[0] }, { bp: 'desktop', col: 4, row: 2 });
  const c = copyBlock(sec, a);
  assert.notEqual(c.id, a.id);
  assert.equal(sec.blocks.indexOf(c), sec.blocks.indexOf(a) + 1);
  for (const bp of ['desktop', 'mobile']) {
    assert.equal(c.layout[bp].row[0], a.layout[bp].row[1]);
    assert.deepEqual(c.layout[bp].col, a.layout[bp].col);
    assert.ok(c.layout[bp].z > a.layout[bp].z);
    assert.ok(sec.grid.rows[bp] >= c.layout[bp].row[1] - 1);
  }
  assert.deepEqual(c.image, a.image);
  passes([sec]);
});

test('Bring forward and Send back move one step and renumber the stack', () => {
  const sec = structuredClone(readPage('team-2').sections[0]);
  const order = stackOrder(sec, 'desktop');
  const first = order[0];
  assert.equal(restack(sec, first, 'desktop', -1), false, 'the bottom block cannot go further back');
  assert.equal(restack(sec, first, 'desktop', 1), true);
  const now = stackOrder(sec, 'desktop');
  assert.equal(now.indexOf(first), 1);
  assert.deepEqual(sec.blocks.map((b) => b.layout.desktop.z).sort((x, y) => x - y), sec.blocks.map((_, i) => i + 1));
  assert.equal(restack(sec, now[now.length - 1], 'desktop', 1), false, 'the top block cannot come further forward');
  passes([sec]);
});

test('every new kind of section passes the publish check, with and without photos', () => {
  const kinds = ['blank', 'cards', 'carousel', 'banner', 'photos'];
  const made = [];
  for (const kind of kinds) {
    made.push(newSection(kind), newSection(kind, photos.slice(0, 3)));
  }
  passes(made);
  assert.equal(newSection('cards').list.items.length, 3);
  assert.equal(newSection('cards').list.options.isMediaEnabled, false, 'cards without photos hide the photo spot');
  assert.equal(newSection('carousel', photos.slice(0, 2)).list.items.length, 2);
  assert.equal(newSection('banner', photos.slice(0, 2)).list.items[1].image, photos[1]);
  assert.equal(newSection('photos', photos.slice(0, 3)).gallery.images.length, 3);
  assert.equal(new Set(made.map((s) => s.id)).size, made.length, 'every section has its own id');
});

test('a copied section gets new ids, and the edges and backgrounds editors set pass the check', () => {
  const src = structuredClone(readPage('team-2').sections[0]);
  const c = copySection(src);
  assert.notEqual(c.id, src.id);
  c.blocks.forEach((b, i) => assert.notEqual(b.id, src.blocks[i].id));
  const wavy = newSection('blank');
  wavy.divider = newDivider('wavy');
  wavy.background = { image: photos[0], overlayOpacity: 0.3 };
  const vid = newSection('blank');
  vid.background = { video: { src: '/media/video/a-test-clip.mp4', playbackSpeed: 1, duration: 10, poster: photos[0] }, overlayOpacity: 0.2 };
  passes([c, wavy, vid]);
});

test('the publish check refuses layout values that would break the page', () => {
  const sec = newSection('blank');
  placeNewBlock(sec, 'text', {}, { bp: 'desktop', col: 2, row: 2 });
  const tryIt = (fn) => {
    const page = readPage('team-2');
    const s = structuredClone(sec);
    fn(s);
    page.sections.push(s);
    return checkPage(page, 'team-2').errors;
  };
  assert.ok(tryIt((s) => { s.background = { overlayOpacity: '1;color:red' }; }).length);
  assert.ok(tryIt((s) => { s.background = { overlayOpacity: 3 }; }).length);
  assert.ok(tryIt((s) => { s.grid.rows.desktop = 900; }).length);
  assert.ok(tryIt((s) => { s.grid.rows.mobile = '8;x'; }).length);
  assert.ok(tryIt((s) => { s.blocks[0].layout.desktop.z = '2;x'; }).length);
  assert.ok(tryIt((s) => { s.blocks[0].id = 'a"b'; }).length);
  assert.ok(tryIt((s) => { s.blocks.push(structuredClone(s.blocks[0])); }).length, 'two blocks with one id');
  assert.deepEqual(tryIt(() => {}), []);
});
