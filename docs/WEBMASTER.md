# Lumen — Webmaster Guide

Lumen is a local tool that turns a folder of photos into a small, fast, self-contained static
website. You run it on your own computer; the only thing that ever goes to your web host is the
finished export folder — a handful of HTML/CSS/JS/image files with no server, no database, and no
ongoing hosting cost beyond whatever plan you already have.

## 1. Requirements

- Node.js 20.10 or newer ([nodejs.org](https://nodejs.org)).
- Any GoDaddy (or other) shared hosting plan with FTP or cPanel File Manager access.
- macOS, Windows, or Linux.

## 2. Install

```
npm install
```

This is a one-time step. It downloads Sharp's image-processing binaries along with everything
else Lumen needs; nothing is installed on the web host.

## 3. Quick start

```
npm run new -- vacaciones-2026 --title "Vacaciones 2026"
```

This creates `galleries/vacaciones-2026/` with an empty `originals/` folder and a starter
`gallery.json`. Now either:

- Drop your photos straight into `galleries/vacaciones-2026/originals/`, then run the studio and
  click **Rescan** in the Editor tab, **or**
- Run the studio and drag-and-drop photos onto the import area.

```
npm run studio
```

Opens `http://127.0.0.1:5177` in your browser (bound to your own machine only — nothing here is
reachable from the internet). Reorder photos by dragging thumbnails, add English/Spanish
captions, tune Settings, then go to the **Build** tab, click **Validate** to catch issues, and
click **Export**.

```
npm run build -- vacaciones-2026
```

Does the same export from the command line (useful for scripting or if you'd rather skip the
studio UI once a gallery is captioned and configured). The finished folder lands at
`dist/galleries/vacaciones-2026/` — that folder, and only that folder, is what you upload.

```
npm run preview -- vacaciones-2026
```

Serves the *export* (not the studio) at `http://127.0.0.1:4173/` so you can check it exactly as a
visitor would before uploading. Add `--nested` to simulate hosting it several folders deep
(`/deep/nested/path/vacaciones-2026/`) — useful for confirming it'll work wherever you plan to put
it on your site, since every URL inside the export is relative.

## 4. The studio's three tabs

- **Editor** — thumbnail grid. Drag to reorder (saved automatically, debounced ~500ms). Click a
  thumbnail to open the caption drawer (English/Spanish). A missing-file badge appears if a photo
  was deleted from `originals/` since the last scan; **Remove entry** deletes only the metadata
  entry, never the original file on disk.
- **Settings** — colors, typography, grid/masonry tuning, hero behavior, caption style, animation
  speed, logo upload, back-link, layout (masonry/justified), public/unlisted visibility, downloads,
  and basic SEO fields. Changes save as you edit; a contrast warning appears if your
  foreground/background combination falls below WCAG AA (4.5:1).
- **Build** — **Validate** lists blocking errors (e.g., no photos, missing title) and non-blocking
  warnings (e.g., low contrast, oversized settings that got auto-clamped). **Export** runs the
  image pipeline and shows live progress, a final report (processed/cached/failed counts,
  duration), and an embedded preview of the real export at three viewport widths.

All state lives in `gallery.json` inside each gallery's folder — the studio itself is stateless
and can be closed and reopened anytime without losing anything.

## 5. Uploading to GoDaddy

1. In cPanel, open **File Manager** (or connect via FTP with the credentials from your hosting
   welcome email).
2. Navigate to where you want the gallery to live — the site root, or any nested folder like
   `public_html/fotos/boda/`. It works at any depth; nothing needs configuring for this.
3. Upload the **entire contents** of `dist/galleries/vacaciones-2026/` into that folder (the
   `index.html`, `assets/`, `media/`, and optionally `downloads/`/`download.zip`).
4. Visit the URL. Done — no database setup, no server restart, no build step on the host.

## 6. Updating a live gallery without leaving stale files behind

Because derivative filenames are content-addressed (e.g. `media/m8c1e2f9a0b34-w1080.avif`), a
re-export only changes files that actually changed and lists removed ones in the build report
under `staleRemoved`. Two safe ways to push an update:

- **Swap folders (safest):** upload the new export to a fresh folder name, verify it in a browser,
  then delete the old folder and rename the new one into place (or update whatever links to it).
- **Overwrite in place:** upload the new export over the old one (overwrite existing files), then
  manually delete any files the build report says were removed — check
  `galleries/<slug>/.cache/last-build.json` after each build for the exact list. If you skip this,
  the gallery still works correctly; you'd just have a few harmless orphaned files taking up space.

## 7. Public vs. Unlisted

- **Public** — normal search-engine indexing (`robots: index, follow`), predictable URL
  (`<slug>/`).
- **Unlisted** — toggled in Settings. The export folder gets a random 16-character token appended
  (`<slug>-<token>/`) and the page ships `robots: noindex, nofollow`. **This hides the link; it is
  not password protection.** Anyone who has the URL — including anyone it gets forwarded to — can
  still view the gallery. Use it for "share with family" links, not for anything sensitive.

## 8. Password-protecting a gallery

Lumen doesn't implement passwords itself, by design — the export is a single self-contained
folder specifically so your host's own auth can sit in front of it with zero code changes:

- **cPanel Directory Privacy:** in cPanel, find **Directory Privacy**, navigate to the gallery's
  folder, enable password protection, and add a user. cPanel handles the `.htaccess`/`.htpasswd`
  pair for you.
- **Manual `.htaccess`:** see `docs/sample.htaccess` for the commented-out `AuthType Basic` block
  — uncomment it, point `AuthUserFile` at an `.htpasswd` file you generate (via cPanel's UI or
  `htpasswd` locally), and place it inside the gallery's own folder.

## 9. Customization reference

Every visual setting lives in the studio's Settings tab and is validated/clamped automatically;
out-of-range values are clamped with a warning rather than rejected outright. See
`IMPLEMENTATION_PLAN.md` §12 for the full table of ranges and defaults if you need the exact
numbers (title weight 200–700, grid gap 0–32px, corner radius 0–24px, hero height 40–100vh, etc.).

## 10. Accessibility checklist (manual spot-check)

Automated checks (axe-core, in `npm run e2e`) cover the common cases; before a first real
deployment it's worth a few minutes of manual verification:

- [ ] Tab through the whole page (hero → grid → lightbox) using only the keyboard; every
      interactive element gets a visible focus ring.
- [ ] Open the lightbox, confirm arrow keys/Home/End/Esc/F all behave as expected, and that
      closing returns focus to the thumbnail you opened.
- [ ] With VoiceOver (macOS: Cmd+F5) or NVDA (Windows), confirm the lightbox announces "Photo N of
      M" on navigation and that all buttons have sensible spoken labels.
- [ ] Enable "reduce motion" in your OS accessibility settings and confirm the hero and lightbox
      skip animation.
- [ ] Resize the browser from 320px to a large desktop width; nothing should scroll horizontally.

## 11. Troubleshooting

- **`npm install` fails downloading Sharp binaries** — you're likely on a locked-down/offline
  machine. Sharp supports offline installs; see the
  [sharp installation docs](https://sharp.pixelplumbing.com/install) for prebuilt binary options.
- **First `npm run build` is slow** — AVIF encoding is the slowest step and only happens once per
  photo; a 100-photo gallery's first build can take several minutes on an older laptop. Every
  build after that only reprocesses photos that actually changed.
- **Studio won't start / port already in use** — something else on your machine is using port
  5177. Close it, or find the process with `lsof -i :5177` (macOS/Linux) and stop it.
- **"gallery.json is invalid or corrupt"** — the studio never auto-repairs this file. A `.bak`
  copy from the previous successful save sits next to it (`gallery.json.bak`); rename it over the
  broken file to recover, then re-open the studio.
- **Uploaded gallery shows a blank page** — check that you uploaded the *contents* of the export
  folder (not the folder itself nested one level too deep), and that `index.html` sits directly
  where your browser is pointed.

## 12. What Lumen intentionally doesn't do

No accounts, no cross-gallery navigation or index page, no video (yet — the schema reserves the
field but v1 rejects it), no CMS, no analytics, no third-party fonts or CDNs at runtime, no manual
alt-text or AI image analysis. Every exported page makes zero requests to anything other than
itself.
