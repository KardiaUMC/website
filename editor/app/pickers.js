// The lists of things an editor can add: blocks inside a section, and new sections.

import { h, dialog } from './dom.js';

export const MAX_PHOTOS_AT_ONCE = 12; // the most new photos one publish takes (see the Worker)

const PHOTO_TYPES = 'image/jpeg,image/png,image/webp,image/heic,image/heif';

const BLOCKS = [
  { type: 'text', name: 'Text', about: 'Headings and paragraphs.' },
  { type: 'image', name: 'Photo', about: 'One photo. You choose it next.', photos: 'one' },
  { type: 'button', name: 'Button', about: 'A button that opens a page or website.' },
  { type: 'form', name: 'Form', about: 'Name, email and message, sent to the church inbox.' },
  { type: 'gallery', name: 'Photo slideshow', about: 'Several photos that play one after another.', photos: 'many' },
  { type: 'marquee', name: 'Scrolling text', about: 'A band of words that moves across the screen.' },
  { type: 'social', name: 'Social links', about: 'Icons for the church social media pages.' },
  { type: 'instagram', name: 'Instagram', about: 'The church Instagram posts.' },
];

const SECTIONS = [
  { kind: 'blank', name: 'Blank section', about: 'An empty section to fill with blocks.' },
  { kind: 'cards', name: 'Card list', about: 'Cards side by side, each with a title and words.', photos: 'optional' },
  { kind: 'carousel', name: 'Carousel', about: 'Cards in a row that scroll with arrows.', photos: 'optional' },
  { kind: 'banner', name: 'Banner slideshow', about: 'Full-width photos that change, with a title on each.', photos: 'many' },
  { kind: 'photos', name: 'Photo grid', about: 'Photos in rows and columns.', photos: 'many' },
];

// One choice in a picker. Choices that need photos open the file chooser straight from the click.
const option = (o, close, value) => {
  const title = h('strong', { class: 'pick-name' }, o.name);
  const about = h('span', { class: 'pick-about' }, o.about);
  if (!o.photos) return h('button', { type: 'button', class: 'pick', onclick: () => close(value) }, title, about);
  const file = (label, primary) => {
    const input = h('input', { type: 'file', accept: PHOTO_TYPES, multiple: o.photos !== 'one', class: 'sr-input' });
    input.addEventListener('change', () => {
      const files = [...input.files];
      if (files.length) close({ ...value, files });
    });
    return h('label', { class: `btn btn--sm${primary ? ' btn--primary' : ''}` }, label, input);
  };
  const actions = o.photos === 'optional'
    ? [file('Choose photos', true), h('button', { type: 'button', class: 'btn btn--sm', onclick: () => close({ ...value, files: [] }) }, 'Without photos')]
    : [file(o.photos === 'one' ? 'Choose a photo' : 'Choose photos', true)];
  return h('div', { class: 'pick pick--files' }, title, about, h('span', { class: 'pick-actions' }, actions));
};

const picker = (title, intro, items, toValue) => dialog({
  title,
  wide: true,
  body: (close) => h('div', {},
    h('p', { class: 'hint' }, intro),
    h('div', { class: 'picks' }, items.map((o) => option(o, close, toValue(o))))),
  buttons: [{ label: 'Cancel', value: null }],
});

export const pickBlock = () => picker('Add a block', 'The block goes where you clicked. You can drag it anywhere afterward.', BLOCKS, (o) => ({ type: o.type }));

export const pickSection = () => picker('Add a section', `Sections with photos ask for them next (up to ${MAX_PHOTOS_AT_ONCE} at a time).`, SECTIONS, (o) => ({ kind: o.kind }));
