# Kardia UMC website

The website for Kardia United Methodist Church in Los Angeles (kardiachurch.org).

The site is a set of static pages built from JSON content files. There is no framework, no
database and no runtime dependencies, so it can be hosted for free on GitHub Pages.

## Build and preview

You need Node.js 20 or newer. Nothing needs to be installed.

```sh
npm run dev       # build into _site/ and serve it at http://localhost:8090
npm run build     # build for kardiachurch.org
npm run build:preview   # build for https://kardiaumc.github.io/website/ (hidden from search engines)
```

`serve.mjs` behaves like GitHub Pages: `/contact` serves `contact.html`, and unknown paths get `404.html`.

## Publishing

Every push to `main` builds the site and publishes it with GitHub Pages
(`.github/workflows/deploy.yml`). In the repository settings, Pages must be set to deploy from
GitHub Actions.

Until kardiachurch.org points to GitHub, the site is published as a preview at
https://kardiaumc.github.io/website/, hidden from search engines and without analytics. When the
domain moves over, set the repository variable `SITE_LIVE` to `true` (Settings > Secrets and
variables > Actions > Variables) and run the workflow again.

## Editor

`editor/` holds the private website editor: invited volunteers sign in with Google, change text
and photos on the real page, see a full-size preview of their draft, and press Publish. Publishing
commits the page (and any new photos) to this repo through a GitHub App, and the workflow above
puts it live. Every earlier version of a page can be shown and restored from the editor's
History. It runs free on Cloudflare. See [editor/SETUP.md](editor/SETUP.md) for the one-time
setup and for trying it on your own computer.

## Where things live

| Path | What it is |
| --- | --- |
| `content/site.json` | Site-wide settings: name, address, service times, menu, footer, colors, fonts, social links, form and Instagram settings |
| `content/pages/*.json` | One file per page. A page is a list of sections; a section is a grid of blocks (text, image, button, form and so on) or a list or gallery |
| `media/` | Images and video. `media/w1000/` and `media/w300/` hold smaller copies for phones and thumbnails |
| `src/render/` | Turns the JSON into HTML |
| `src/styles/site.css` | All the styles |
| `src/scripts/site.js` | Menus, slideshows, carousels, the photo viewer, forms and other interactive parts |
| `editor/` | The website editor (see above) |
| `build.mjs` | Writes every page, the sitemap, `robots.txt` and the 404 page into `_site/` |

## Layout grid

Grid sections use 24 columns on wide screens and 8 on phones, with one margin column on each
side. Each block in a page file has a `layout` with a `desktop` and a `mobile` placement: `row`
and `col` are grid lines, as in CSS grid. Line 1 is the left edge of the screen, so a block that
fills the content area is `"col": [2, 26]` on wide screens and `[2, 10]` on phones, and a block
that runs edge to edge is `[1, 27]` and `[1, 11]`.

## Settings to fill in

- **Forms**: every form sends through one free [Web3Forms](https://web3forms.com) access key, in
  `site.json` under `forms.accessKey`. Which address gets the messages is set in the Web3Forms
  dashboard (the "Kardia Church" form there), not in this repo. The key is safe in a public repo:
  it only sends mail to that dashboard's address and does not reveal it. If the key is removed,
  the forms show a message asking visitors to email the church.
- **Instagram**: put a free [Behold](https://behold.so) feed URL in `site.json` under
  `instagram.feedUrl`. Until then the block shows a link to the Instagram profile.

## Credits

- DM Sans font: SIL Open Font License, see `src/fonts/OFL.txt`.
- Instagram, Facebook, Threads and Yelp icons: [Simple Icons](https://simpleicons.org) (CC0).
