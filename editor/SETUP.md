# Kardia site editor: setup

The editor is a private web app where invited volunteers change the website and press Publish.
It runs as a free Cloudflare Worker. Publishing saves the page to this repo through a GitHub App,
and the usual GitHub Actions build puts it live about a minute later.

This is a one-time setup, about an hour. Do the steps in order: Google sign-in needs the editor's
address, which Cloudflare only gives you after the first deploy.

## What it uses

| Service | What for | Free plan limit |
| --- | --- | --- |
| Cloudflare Workers | Serves the editor, signs people in, saves drafts, publishes | 100,000 requests a day; the editor's own files are free and unlimited |
| Cloudflare D1 | Editor list, sessions, drafts, page locks, activity log | 5 million rows read and 100,000 written a day; 500 MB |
| Cloudflare KV | New photos and videos waiting to be published | 1,000 writes a day (each photo is 3 writes, so about 330 photos a day; each video is 1) |
| GitHub App | Saves published pages and photos to this repo | 5,000 requests an hour |
| Google sign-in | Checks who is signing in | Free |

A page can be published with at most 12 new photos or videos at a time, because a free Worker
can make 50 outside requests per visit. The editor says so if someone goes over. A free Worker
also has 10 ms of computing time per visit (waiting for storage or GitHub does not count), so
the editor checks uploads with the runtime's own base64 decoder and keeps videos as they are,
which took about a millisecond for the 12 MB homepage video when tested on a Mac.

## 1. Install

You need Node.js 20 or newer.

```sh
cd editor
npm install
```

## 2. Cloudflare account and storage

1. Make a free Cloudflare account at https://dash.cloudflare.com/sign-up. If the church has an
   address you can use (for example a shared office address), use it, so the account can be
   handed over later without moving anything.
2. Sign in from the terminal: `npx wrangler login`
3. Make the database and the photo store:

   ```sh
   npx wrangler d1 create kardia-editor
   npx wrangler kv namespace create MEDIA
   ```

4. Each command prints an id. Put them in `wrangler.jsonc`: the first as `database_id` under
   `d1_databases`, the second as `id` under `kv_namespaces`. These ids are not secret.
5. Make the database tables: `npm run db:remote`

## 3. GitHub App

The app is what saves changes to the repo, so no one's personal GitHub account is involved.

1. On GitHub, open the KardiaUMC organization, then **Settings > Developer settings > GitHub Apps >
   New GitHub App**.
2. Fill in:
   - **GitHub App name**: `Kardia site editor` (it must be unique on GitHub; add "UMC" if taken)
   - **Homepage URL**: `https://kardiachurch.org`
   - **Webhook**: untick **Active**
   - **Repository permissions**: **Contents**: Read and write. **Actions**: Read-only.
     (**Metadata**: Read-only is set for you.)
   - **Where can this GitHub App be installed?**: Only on this account
3. Press **Create GitHub App**. Note the **App ID** at the top of the page and put it in
   `wrangler.jsonc` as `GITHUB_APP_ID`.
4. Under **Private keys**, press **Generate a private key**. A `.pem` file downloads.
5. In the left menu, press **Install App**, then **Install** next to KardiaUMC, choose **Only select
   repositories**, pick **website**, and press **Install**.
6. Give the key to Cloudflare, then delete the downloaded file (or keep it only in a password
   manager):

   ```sh
   npx wrangler secret put GITHUB_APP_PRIVATE_KEY < ~/Downloads/kardia-site-editor.*.private-key.pem
   ```

If `main` ever gets branch protection that requires pull requests, allow this app to push, or
publishing stops working.

## 4. First admin and first deploy

1. Set the first admin's email address (yours). It is a secret so it never appears in the repo:

   ```sh
   npx wrangler secret put BOOTSTRAP_ADMINS
   ```

   This address becomes an admin the first time it signs in, and only while the editor has no
   admin at all. Everyone else is invited from the editor's People screen.
2. Deploy: `npm run deploy`. The first time, Wrangler asks you to choose a `workers.dev`
   subdomain for the account (for example `kardiaumc`). It then prints the editor's address,
   such as `https://kardia-editor.kardiaumc.workers.dev`.

Opening that address now shows the sign-in page with "Google sign-in is not set up yet". That is
the next step.

## 5. Google sign-in

1. Open https://console.cloud.google.com and make a new project called `Kardia site editor`.
2. Open **Google Auth Platform** (in older menus: **APIs & Services > OAuth consent screen**) and
   press **Get started**:
   - **App name**: `Kardia site editor`; **support email**: the account's address
   - **Audience**: **External**
   - **Contact information**: the same address
3. Under **Audience**, press **Publish app** so it is "In production". The editor asks only for
   the person's name and email address, so Google does not need to review it.
4. Under **Clients**, press **Create client**:
   - **Application type**: Web application
   - **Name**: `Kardia site editor`
   - **Authorized JavaScript origins**: the editor's address from step 4, with no slash at the
     end (for example `https://kardia-editor.kardiaumc.workers.dev`)
   - No redirect address is needed.
5. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) into `wrangler.jsonc` as
   `GOOGLE_CLIENT_ID`. It is not secret. No client secret is needed.
6. Deploy again: `npm run deploy`

## 6. Sign in and invite people

Open the editor's address, press **Sign in with Google**, and choose the address you set in
step 4. Then open **People**, invite each volunteer by email address, and send them the
invitation message the editor writes. People without a Gmail address can make a free Google
account with the address they already have.

Commit `wrangler.jsonc` with the ids filled in. Nothing in it is secret.

## On launch day

When kardiachurch.org points to GitHub Pages, change `SITE_URL` in `wrangler.jsonc` to
`https://www.kardiachurch.org` and run `npm run deploy`, so the editor's "Live" links go to the
real site.

## Trying it on this computer

Nothing here touches the real repo or Google:

```sh
cp dev.vars.example .dev.vars    # once
npm run test:servers             # pretend GitHub on port 8799 and the editor on port 8787
```

Open http://127.0.0.1:8787 and use the test sign-in with `admin@example.test`. The pretend
GitHub works on a copy of the content in `../.mock-work/`. With the servers running:

```sh
npm test            # content checks, the text cleaner, and new blocks and sections
npm run test:e2e    # drives the editor in a browser (needs uv); screenshots in test/shots/
```

`test:e2e` runs `test/e2e.py` (text, photos, publishing, people) and then `test/layout_e2e.py`
(moving, resizing, adding, section settings, tablet and phone). The layout test plays the
background video in Google Chrome when it is installed. Both expect fresh servers: restart
`npm run test:servers` before running them again.

## How it fits together

- `app/`: the editor's screens, plain JavaScript modules with no build step. The page preview
  is drawn in the browser with the site's own `src/render/` code, `site.css` and `site.js`, so
  editors see exactly what visitors will.
- `worker/`: the Worker. `auth.js` checks Google's sign-in and keeps sessions (only a hash of
  each session key is stored). `content.js` checks and cleans a page before it is saved or
  published. `github.js` makes the commit. `index.js` has the routes.
- `migrations/`: the database tables.
- `dev/`: the pretend GitHub server and the test server script.

Privacy: editors' email addresses live only in the D1 database. Commits on this public repo
show the editor's first name and the page ("Leslie: Home page"), never an email address.
