# IMPLEMENTATION_PLAN.md — Static Photo-Gallery Generator ("Lumen")

Working name for the project: **lumen** (rename freely; nothing depends on it). This plan is the contract. Implement it phase by phase (§15) without inventing new architecture, libraries, or data structures.

---

## 1. Executive decision summary

- **Two strictly separated artifacts:** a local Node.js authoring studio (never deployed) and a per-gallery static export folder (the only thing that ever touches GoDaddy).
- **Node 20 LTS + TypeScript everywhere**; one repository, one `package.json`, no monorepo tooling.
- **Sharp** performs all image processing at build time; the browser never resizes, and originals never leave the local machine.
- **Metadata is one pretty-printed `gallery.json` per gallery** — human-readable, diffable, validated with Zod, written atomically with a `.bak` safety copy.
- **Stable media IDs are content hashes** (SHA-256 prefix), so renames and reorders never orphan captions or cache entries.
- **The studio is a single local process:** Fastify serving a JSON API + Vite in middleware mode serving a small Preact UI. One command: `npm run studio`.
- **The exported viewer is dependency-free vanilla TypeScript** bundled by Vite with `base: './'`; every URL is relative, so the folder works at `/`, `/fotos/boda/`, or any nested path on any site.
- **Masonry is CSS Grid row-span packing** computed from known aspect ratios (deterministic, DOM order = narrative order, near-zero CLS); justified rows use a classic greedy row-fill algorithm. Both specified with pseudocode in §10.
- **The lightbox is custom-built** as an explicit state machine (§11); no carousel package meets the filmstrip / UI-hide / zoom-vs-swipe conflict requirements, and a generic dependency would be larger than the feature.
- **Incremental builds** key every derivative on `(contentHash, derivative params, PIPELINE_VERSION)`; unchanged images are never reprocessed after metadata edits, and stale outputs are swept on export.
- **Downloads are static:** optimized per-image JPEGs plus a build-time ZIP via `archiver`; nothing is assembled in the browser.
- **Deep linking and back-button use the URL hash only** (`#i=<mediaId>`) — zero server routing assumptions.
- **English/Spanish i18n is a small typed dictionary** in shared code (no i18n framework for two locales); locale = URL override → browser preference → gallery default.
- **Passwords are not implemented**; the export is a self-contained single folder precisely so cPanel "Directory Privacy" / `.htaccess` Basic Auth can be applied to it later (§17).

## 2. Version-one scope and explicit non-goals

**In scope (v1)**

- Create/import/rescan galleries of local image files (JPEG, PNG, WebP, TIFF).
- Localhost studio: thumbnails, drag-and-drop reorder, EN/ES captions, per-gallery settings, live preview, validation, export.
- Image pipeline: AVIF/WebP/JPEG responsive derivatives, EXIF orientation baked in, metadata stripped, sRGB, incremental cache.
- Static viewer: hero slideshow, masonry + justified layouts, custom lightbox (filmstrip, zoom/pan, fullscreen, UI-hide, downloads), EN/ES, `public`/`unlisted`.
- Small risk-based test suite (Vitest + Playwright), webmaster docs.

**Non-goals (do not build, even partially)**

- Video media (seam reserved, §17). Password protection (seam reserved, §17).
- Gallery index pages, cross-gallery navigation, accounts, analytics, comments, CMS, themes marketplace, plugin system.
- Cloud storage, database, deployed admin, serverless functions, third-party CDNs/fonts at runtime.
- Manual alt-text entry, manual hero curation, AI image analysis.
- HEIC/GIF/animated inputs (rejected at import with a clear message).
- Migration framework (schema is versioned; v1 only reads `schemaVersion: 1`).

## 3. Chosen stack and dependency ledger

Node.js ≥ 20.10 (LTS), npm. TypeScript strict mode. Everything below is **local/dev-only**; the production export ships zero npm dependencies.

| Dependency | Exact role | Why stdlib/native is insufficient | Prod/Dev |
|---|---|---|---|
| `typescript` | Types across server, studio, viewer, shared schema | JS alone can't enforce the shared contracts this plan relies on | dev |
| `vite` | Bundles viewer runtime + studio UI; middleware-mode server for studio dev experience | Hand-rolled bundling of TS + code-splitting (lazy lightbox) is real work Vite does reliably | dev |
| `sharp` | Decode, orient, color-convert, resize, encode AVIF/WebP/JPEG; read dimensions | No stdlib image codec; sharp/libvips is the proven fast option | dev (build-time) |
| `fastify` + `@fastify/multipart` + `@fastify/middie` | Studio HTTP server: JSON API, drag-drop file uploads, hosts Vite middleware | `node:http` lacks multipart parsing and routing ergonomics; this is ~3 small deps vs. hand-rolling upload parsing | dev |
| `zod` | Runtime validation of `gallery.json`, settings, and API bodies with actionable error messages | Hand-written validators drift from types; Zod gives one source of truth | dev |
| `preact` | Studio UI (lists, forms, reorder state) | Studio is a stateful app; 4 kB Preact beats a bespoke DOM framework. Never shipped in exports | dev |
| `sortablejs` | Drag-and-drop reordering in the studio grid | Robust cross-browser DnD (touch, auto-scroll) is deceptively hard | dev |
| `archiver` | Build-time whole-gallery ZIP (store mode) | `node:zlib` has no ZIP container writer | dev |
| `vitest` | Unit tests (layout math, locale fallback, cache keys, filenames) | — | dev |
| `playwright` | Browser E2E (lightbox, gestures, portability, a11y smoke) | — | dev |
| `@axe-core/playwright` | Automated a11y checks inside E2E | — | dev |

Explicitly rejected: React (viewer must be tiny; studio doesn't need it), PhotoSwipe/lightGallery (don't match filmstrip/UI-hide/gesture-conflict spec; licensing/size), express (Fastify chosen once, consistently), yaml (JSON chosen, §7), i18next (two locales; typed dictionary suffices), image CDNs (recurring cost).

## 4. System boundary and data flow

```
[local originals]                        (webmaster's disk, never uploaded)
      │  import / rescan (copy or in-place scan; originals never mutated)
      ▼
galleries/<slug>/originals/*             ← canonical local sources
galleries/<slug>/gallery.json            ← human-readable state (Zod-validated, atomic writes)
      │  studio (Fastify+Vite, localhost only): reorder, captions, settings, preview
      ▼
galleries/<slug>/.cache/                 ← thumbs + derivative cache + build-manifest.json
      │  build/export (sharp, archiver)
      ▼
dist/galleries/<slug>/                   ← self-contained static folder (relative URLs only)
      │  FTP / cPanel File Manager upload (manual, documented)
      ▼
GoDaddy Apache: https://any-site.com/any/nested/path/<slug>/
```

Runs **locally only:** studio server/UI, importer, sharp pipeline, ZIP generation, validation, tests.
Ships **to the browser:** `index.html` (with inlined gallery manifest), one CSS file, one small JS entry + one lazy lightbox chunk, image derivatives, optional `downloads/` + `download.zip`, favicon/logo if configured.

## 5. Repository and file tree

```
lumen/
├─ package.json                     # scripts in §6; all deps dev-only
├─ tsconfig.json                    # strict; paths: @shared/*
├─ vite.viewer.config.ts            # base './', entry src/viewer, manual chunk: lightbox
├─ vite.studio.config.ts            # studio SPA, served via middleware mode
├─ src/
│  ├─ shared/                       # imported by server, studio, and viewer
│  │  ├─ schema.ts                  # Zod schemas + TS types for gallery.json & settings (§7)
│  │  ├─ i18n.ts                    # typed EN/ES dictionaries + resolveLocale() (§12)
│  │  ├─ ids.ts                     # mediaIdFromHash(), slug rules, filename cleaning (§7)
│  │  └─ layout/
│  │     ├─ masonry.ts              # pure fn: items+width → row-span map (§10)
│  │     └─ justified.ts            # pure fn: items+width → row boxes (§10)
│  ├─ server/
│  │  ├─ index.ts                   # CLI entry: studio | new | build | preview commands
│  │  ├─ api.ts                     # Fastify routes (§8 API table)
│  │  ├─ importer.ts                # scan/import/rescan, hashing, format checks (§8)
│  │  ├─ pipeline.ts                # sharp derivative generation (§9)
│  │  ├─ cache.ts                   # build-manifest, cache keys, stale sweep (§9)
│  │  ├─ exporter.ts                # writes dist/galleries/<slug>/, index.html template fill
│  │  ├─ zip.ts                     # archiver ZIP when downloads enabled
│  │  ├─ store.ts                   # atomic read/write of gallery.json (+ .bak)
│  │  └─ validate.ts                # pre-export validation → actionable error list
│  ├─ studio/                       # Preact app (never exported)
│  │  ├─ main.tsx                   # boot, gallery picker
│  │  ├─ views/GalleryEditor.tsx    # grid, SortableJS reorder, caption drawer
│  │  ├─ views/Settings.tsx         # per-gallery settings form (§12 controls)
│  │  ├─ views/BuildPanel.tsx       # validate, build, progress, report
│  │  └─ api-client.ts              # typed fetch wrappers
│  └─ viewer/                       # exported runtime (vanilla TS)
│     ├─ main.ts                    # boot: read inline manifest, locale, hero, grid
│     ├─ hero.ts                    # slideshow, Ken Burns, scroll callout (§10)
│     ├─ grid.ts                    # masonry/justified rendering, lazy images (§10)
│     ├─ lightbox/
│     │  ├─ machine.ts              # state machine (§11)
│     │  ├─ gestures.ts             # pointer/touch: swipe vs pan vs zoom (§11)
│     │  ├─ zoom.ts                 # transform math, bounds, double-tap
│     │  └─ filmstrip.ts            # thumbnail strip
│     ├─ i18n-runtime.ts            # locale pick + string lookup
│     └─ viewer.css                 # all viewer styles; custom-property driven
├─ templates/
│  └─ index.template.html           # export HTML shell with %%MANIFEST%% / %%CSSVARS%% slots
├─ galleries/                       # user data (gitignored except examples)
│  └─ <slug>/{gallery.json, originals/, .cache/}
├─ dist/
│  ├─ galleries/<slug>/             # exports (upload these)
│  └─ studio/                       # built studio assets (local only)
├─ fixtures/
│  └─ generate.ts                   # deterministic sharp-generated test images (§14)
├─ tests/
│  ├─ unit/*.test.ts                # vitest
│  └─ e2e/*.spec.ts                 # playwright
└─ docs/
   └─ WEBMASTER.md                  # §  handoff docs (Phase 8)
```

## 6. Commands and webmaster workflow

`package.json` scripts (exact):

| Command | Effect |
|---|---|
| `npm install` | One-time setup (installs sharp binaries etc.) |
| `npm run new -- <slug> --title "Boda Ana y Luis"` | Creates `galleries/<slug>/` with skeleton `gallery.json` + `originals/`. Slug rule: `[a-z0-9-]{3,60}` |
| `npm run studio` | Starts localhost studio at `http://127.0.0.1:5177` (binds 127.0.0.1 only) and opens the browser |
| `npm run build -- <slug>` / `npm run build -- --all` | Validate → incremental derivatives → export to `dist/galleries/<slug>/` → build report |
| `npm run preview -- <slug> [--nested]` | Serves the *export* with a plain static server at `/` (or `/deep/nested/path/<slug>/` with `--nested`) for final checks |
| `npm test` / `npm run e2e` | Vitest / Playwright suites |

**Webmaster happy path:** install once → `npm run new -- vacaciones-2026 --title "Vacaciones 2026"` → drop photos into `galleries/vacaciones-2026/originals/` (or drag onto the studio window) → `npm run studio` → reorder/caption/tune/preview → click **Export** (or `npm run build`) → upload `dist/galleries/vacaciones-2026/` via FTP/cPanel to any path → done.

## 7. Data contracts

**Format decision:** JSON, pretty-printed 2-space, keys in schema order, trailing newline. Rationale: zero-ambiguity parsing (`JSON.parse`), Zod validation, clean git diffs; YAML's flexibility buys nothing for a tool-edited file.

**Stable IDs:** `mediaId = "m" + first 12 hex of SHA-256(file bytes)`; exact duplicate content gets suffix `-2`, `-3` by originals-path sort order. Rename ⇒ same bytes ⇒ same ID ⇒ captions/order survive. `galleryId = "g" + 12 random hex` fixed at creation; `slug` is mutable and only affects folder/URL names.

**Filename cleaning (`ids.ts`, used for alt fallback + download names):** NFC-normalize → strip extension → replace `[_\-.]+` with space → collapse whitespace → trim. Download filename: `NNN-<clean, spaces→-, lowercased, non [a-z0-9-] stripped>.jpg` where `NNN` = 1-based order, zero-padded to 3; collisions append `-2`.

**Schema (`schema.ts`, Zod — shown as annotated shape):**

```jsonc
{
  "schemaVersion": 1,                  // literal 1; loader rejects others with upgrade message
  "galleryId": "g3f9a1c2b7d40",
  "slug": "vacaciones-2026",
  "title": { "en": "Vacation 2026", "es": "Vacaciones 2026" },  // ≥1 locale required
  "visibility": "public",              // "public" | "unlisted"
  "unlistedToken": null,               // string(16 hex) | null; when unlisted, export folder = "<slug>-<token>"
  "defaultLocale": "es",               // "en" | "es"
  "showFilenameWhenNoCaption": false,
  "layout": "masonry",                 // "masonry" | "justified"
  "settings": {                        // all optional → defaults in schema.ts (recorded in §12)
    "colors": { "background": "#0e0e0e", "foreground": "#f4f4f2", "accent": "#f4f4f2" },
    "typography": { "fontStack": "system", "titleWeight": 300, "titleTracking": "0.08em" },
    "grid": { "gapPx": 6, "cornerRadiusPx": 0,
              "masonryTargetColumnPx": 340, "masonryMaxColumns": 5,
              "justifiedRowHeightPx": 320 },
    "hero": { "heightVh": 100, "transition": "kenburns",   // "crossfade" | "kenburns"
              "intervalMs": 6000, "showScrollCallout": true },
    "captions": { "style": "subtle" },                     // "subtle" | "prominent"
    "animationSpeed": "normal",                            // "reduced" | "normal"
    "logo": null,                      // { "file": "assets-custom/logo.svg", "alt": {"en":"…","es":"…"}, "href": null } | null
    "nav": { "backLink": null }        // { "href": "https://iequezada.com", "label": {"en":"Back to site","es":"Volver al sitio"} } | null
  },
  "downloads": { "enabled": true, "zipEnabled": true },
  "media": [                           // array order = narrative order (single source of truth)
    {
      "id": "m8c1e2f9a0b34",
      "type": "image",                 // reserved: "video" (rejected by v1 validator)
      "source": "originals/IMG_0231.jpg",
      "width": 6000, "height": 4000,   // post-orientation pixels, written at import
      "caption": { "es": "Atardecer en Holbox" },   // optional; partial locales allowed
      "status": "ok"                   // "ok" | "missing" (set by rescan; blocks export)
    }
  ]
}
```

**Validation rules (`validate.ts`) — export is blocked with a listed reason for each:** unknown/duplicate media IDs; `status:"missing"` entries; zero media; missing `title` in `defaultLocale`; settings outside clamps (§12 — clamped with warning, not error); source file unreadable/corrupt (re-probed at build); contrast warning (non-blocking) when foreground/background contrast < 4.5:1.

**Locale fallback (single function, used everywhere):** `pick(map, locale)` = `map[locale] ?? map[defaultLocale] ?? map[firstDefined]`. **Alt text** = caption via `pick` → (if `showFilenameWhenNoCaption`) cleaned filename → localized `"Photograph {n} of {total}"` / `"Fotografía {n} de {total}"`. Hero background images always render `alt=""` + `aria-hidden="true"` (decorative duplicates).

**Atomic writes (`store.ts`):** serialize → write `gallery.json.tmp` → `fsync` → copy current `gallery.json` → `gallery.json.bak` → `rename(tmp, gallery.json)`. Recovery: if `gallery.json` fails to parse at load, offer restore from `.bak` in studio (never auto-overwrite).

## 8. Local studio specification

Single process on `127.0.0.1:5177`. Fastify hosts: (a) JSON API under `/api/*`, (b) Vite middleware serving the Preact studio, (c) `/cache-thumbs/<slug>/<id>.webp` static thumbs, (d) `/preview/<slug>/` serving the latest export for the embedded preview iframe.

**API (all JSON; bodies Zod-validated; errors return `{ error, details[] }`):**

| Route | Purpose |
|---|---|
| `GET /api/galleries` | List galleries (slug, title, counts, last build time) |
| `POST /api/galleries` | Create (slug + title) — same code path as `npm run new` |
| `GET /api/galleries/:slug` | Full `gallery.json` |
| `PATCH /api/galleries/:slug` | Partial update: order (array of IDs), captions, settings, visibility, layout. Server merges + atomic-writes |
| `POST /api/galleries/:slug/import` | Multipart file drop → copy into `originals/` (sanitized names; on name collision append `-2`) → probe+hash → append media entries |
| `POST /api/galleries/:slug/rescan` | Diff `originals/` vs metadata → `{ added[], missing[], unchanged }`. Adds new files; flags missing as `status:"missing"`; **never deletes entries** |
| `DELETE /api/galleries/:slug/media/:id` | Removes the metadata entry only, after UI confirmation; original file untouched |
| `POST /api/galleries/:slug/build` | Kicks build; progress streamed via `GET /api/galleries/:slug/build/events` (SSE: per-image progress, warnings, final report) |

**Importer rules (`importer.ts`):** accepted extensions `.jpg .jpeg .png .webp .tif .tiff` (case-insensitive). Each file: sharp probe → on decode failure, reject with per-file message ("corrupt or unsupported"), continue with the rest. Bake orientation before recording width/height. Unicode filenames preserved on disk (NFC-normalized); IDs come from content so names are cosmetic. Animated/HEIC/GIF rejected with an explicit message. Originals are **never** modified or deleted by any code path.

**Studio UI (Preact) — three views:**

1. **GalleryEditor** — thumbnail grid (studio thumbs, §9) with SortableJS drag reorder (order PATCHed on drop, debounced 500 ms); click thumbnail → side drawer with EN/ES caption fields and per-image download preview name; missing-file items shown with a warning badge and "remove entry" button; drop zone for adding images with per-file progress and error list.
2. **Settings** — form mirroring §12 controls with live clamping, color pickers, contrast warning banner, logo file picker (copied to `galleries/<slug>/assets-custom/`), visibility toggle with the unlisted disclaimer text (§13).
3. **BuildPanel** — Validate button (renders error/warning list), Build/Export button, SSE progress bar (`processed/cached/total`), final build report, "open export folder" hint, and an embedded `<iframe>` preview of `/preview/<slug>/` with viewport-width toggles (360 / 768 / 1280 px).

Desktop-first admin (min 1024 px); no admin mobile work in v1. All state lives in `gallery.json` — the studio is stateless across restarts.

**Thumbnail speed target:** first 24 studio thumbs of a fresh 100-photo import visible < 15 s on a typical laptop (thumbs generated with sharp concurrency = `os.cpus()-1`, queue prioritizes viewport-visible items).

## 9. Image pipeline specification

Constant `PIPELINE_VERSION = 1` in `pipeline.ts` — bump to force global regeneration.

**Derivative matrix (fixed ladder; never upscale — emit only widths ≤ natural width, always emit at least the smallest or natural-capped size):**

| Class | Widths (px) | Formats | Quality | Used by |
|---|---|---|---|---|
| `thumb` (studio + filmstrip) | 320 | WebP | 70 | Studio grid, lightbox filmstrip |
| `grid` | 480, 768, 1080 | AVIF, WebP, JPEG | 55 / 72 / 78 | Masonry & justified `<picture>` |
| `hero` | 1280, 1920, 2560 | AVIF, WebP, JPEG | 50 / 68 / 75 | Hero slideshow |
| `light` | 1600, 2048, 2560 | AVIF, WebP, JPEG | 60 / 75 / 80 | Lightbox `srcset` |
| `dl` | min(3000, natural) | JPEG | 85 | `downloads/` + ZIP (only when enabled) |

**Processing per source (sharp):** `rotate()` (bake EXIF orientation, exactly once — derivatives carry no orientation tag, preventing double rotation) → convert to sRGB when input has another ICC profile → strip all metadata (EXIF/GPS/XMP) → flatten alpha onto `settings.colors.background` (photographic tool; documented) → resize `fit: inside, withoutEnlargement` → encode. No sharpening. Tiny sources (< 480 px) emit a single natural-size derivative per format; validator warns.

**Naming & layout in export:** `media/<mediaId>-w<width>.<ext>` (e.g. `media/m8c1e2f9a0b34-w1080.avif`). Deterministic, collision-free (IDs are unique), rename-immune.

**Cache (`cache.ts`):** derivatives are generated into `galleries/<slug>/.cache/derivatives/` with the same names; `build-manifest.json` maps `mediaId → { contentHash, pipelineVersion, params fingerprint, files[] }`. Build steps: (1) compute needed set from current media list + settings that affect pixels (only `colors.background` via flatten — include it in the fingerprint); (2) generate only missing entries (concurrency `cpus-1`, SSE progress); (3) copy/hard-link needed files into `dist/galleries/<slug>/media/`; (4) delete files in export `media/` and cache not in the needed set (stale sweep); (5) if downloads enabled, ensure `downloads/` derivatives and stream `download.zip` with `archiver` (store compression — JPEG doesn't shrink; speed wins), entries ordered by gallery order using §7 download names; if disabled, emit neither folder, ZIP, nor buttons.

**Build report (console + `dist/galleries/<slug>/…` is *not* where it goes — written to `galleries/<slug>/.cache/last-build.json` and shown in studio):** `{ images: {total, processed, fromCache, failed[]}, derivativesWritten, staleRemoved, exportBytes, zipBytes|null, durationMs, warnings[] }`.

**Export folder contents (complete):**

```
<slug>[-<unlistedToken>]/
├─ index.html          # template with inlined manifest JSON + CSS custom properties
├─ assets/viewer.css
├─ assets/viewer.js    # + assets/lightbox-<hash>.js lazy chunk
├─ assets-custom/      # logo etc., only if configured
├─ media/…             # derivatives only — never originals
├─ downloads/…         # only when downloads.enabled
├─ download.zip        # only when downloads.zipEnabled
└─ favicon.svg         # generated monogram from title initial unless logo provided
```

`index.html` embeds `<script type="application/json" id="gallery-manifest">…</script>` (media list with ids, dimensions, captions, derivative availability) — no runtime `fetch` of a manifest, eliminating base-path fetch bugs. All asset references are relative (`./assets/…`, `./media/…`).

## 10. Viewer specification

**Boot (`main.ts`):** parse inline manifest → resolve locale (§12) → set `<html lang>` → render hero → render grid → wire lazy lightbox import on first thumbnail activation (and prefetch the chunk on `requestIdleCallback`).

**Hero (`hero.ts`):**
- Section with `height: min(<heightVh>vh, 100svh)`; localized title (`<h1>`), optional logo/back-link, localized scroll callout `<button>` that scrolls to the grid and moves focus to the first thumbnail.
- **Deterministic slide selection:** candidates = images with natural width ≥ 1280 and aspect ratio in [1.1, 2.4]; if < 3 candidates, relax AR bound to [0.8, 2.4]; drop exact-duplicate IDs; pick up to 5 by even index spacing over gallery order (`round(k*(n-1)/(count-1))`). Same input ⇒ same slides.
- Slides render `object-fit: cover`, `alt=""`, `aria-hidden="true"`. Transition modes: `crossfade` (1.2 s opacity) or `kenburns` (crossfade + single slow scale 1.0→1.06 with fixed per-slide alternating pan direction — no randomness). First slide is the LCP: `<img fetchpriority="high" loading="eager">` with hero `srcset`; remaining slides load lazily one-ahead of the rotation; the full set is never eagerly downloaded.
- Rotation pauses on `document.hidden`; `prefers-reduced-motion` or `animationSpeed:"reduced"` ⇒ static first slide, no Ken Burns, instant crossfade. Title readability: fixed bottom-up scrim gradient (`rgba(0,0,0,0)→rgba(0,0,0,.45)`) independent of photo content.

**Grid (`grid.ts`)** — DOM is always one `<ul>` in narrative order; each `<li>` holds a `<button>`-wrapped `<picture>` with explicit `width`/`height` attributes (aspect ratio known ⇒ near-zero CLS). `loading="lazy" decoding="async"` for all grid images except the first 4. States: empty (localized "This gallery is empty"), single image (centered, max-width 1080), skeleton background color before image paint, broken image (`onerror` → localized placeholder tile, item stays focusable). Hover/focus affordance: 2 px accent outline + slight brightness lift; visible `:focus-visible` always.

- **Masonry (default) — CSS Grid row-span packing.** Container: `display:grid; grid-template-columns: repeat(C, 1fr); grid-auto-rows: 8px; gap: var(--gap)`. Pure function in `shared/layout/masonry.ts`:

```
computeMasonry(items, containerWidth, s):
  C = clamp(floor(containerWidth / s.masonryTargetColumnPx), 1, s.masonryMaxColumns)
  colW = (containerWidth - (C-1)*gap) / C
  for item in items (narrative order):
      h = colW / aspectRatio(item)
      span = max(1, round((h + gap) / (8 + gap)))
  return { columns: C, spans: Map<id, span> }
```

  Items keep DOM/narrative order; the browser's default (sparse) grid auto-placement fills left-to-right, top-to-bottom, which for row-span items approximates shortest-column packing deterministically. Visual order can drift from narrative order at some widths — accepted per requirements — while DOM, keyboard, and screen-reader order remain exactly narrative order, and the lightbox always navigates in narrative order, so the mental model stays coherent. Recompute spans on `ResizeObserver` of the container, debounced with `requestAnimationFrame` and skipped when width delta < 8 px (no thrash).

- **Justified rows.** Pure function in `shared/layout/justified.ts`:

```
computeJustified(items, containerWidth, s):
  targetH = clamp(s.justifiedRowHeightPx, 160, 480); rows = []; row = []
  for item in items:
      row.push(item)
      arSum = sum(aspectRatio(i) for i in row)
      if arSum * targetH >= containerWidth - (len(row)-1)*gap:
          H = (containerWidth - (len(row)-1)*gap) / arSum
          emit(row, floor to px: widths w_i = round(H * ar_i), last item absorbs rounding remainder, height = round(H))
          row = []
  if row not empty:                    # final/orphan row
      H = min(targetH, (containerWidth - (len(row)-1)*gap) / arSum)  # never stretch above targetH
      emit(row, height H, left-aligned)
```

  Rendered as flex rows with fixed pixel sizes from the computation. Responsive: recompute on the same debounced ResizeObserver; on very narrow viewports (< 480 px) targetH is scaled by `containerWidth/480` with a 200 px floor.

**Breakpoint policy (both layouts):** container-width driven (the two functions above), not media queries; CSS media queries are used only for chrome (hero text size, lightbox paddings) at 480 / 768 / 1080 px.

**`sizes` attributes:** masonry `(containerWidth/C)px` recomputed with spans; justified: per-item computed width; hero `100vw`. `<picture>` order: AVIF → WebP → JPEG `<img>` fallback.

## 11. Lightbox state machine and gesture/keyboard matrix

`machine.ts` owns one state object: `{ mode, index, scale, tx, ty, uiHidden, filmstripCollapsed, isFullscreen }`.

**Modes:** `CLOSED → OPENING → VIEWING ⇄ ZOOMED ⇄ PANNING`, plus transient `SWIPING` (from VIEWING) and `CLOSING`. `uiHidden`, `filmstripCollapsed`, `isFullscreen` are orthogonal flags valid in VIEWING/ZOOMED/PANNING.

**Transitions (event → guard → action):**

| Event | From | Guard | To / action |
|---|---|---|---|
| thumbnail activate (click/Enter/Space) | CLOSED | — | OPENING: FLIP spatial transition when `!prefers-reduced-motion` and thumb rect known, else 150 ms fade; `history.pushState` + `location.hash = "#i=<id>"`; focus trap on; `body` scroll locked via `overflow:hidden` + `scrollbar-gutter: stable` (no layout jump) |
| open animation end | OPENING | — | VIEWING; focus moves to dialog container (`role="dialog" aria-modal="true"`, labelled by counter) |
| `ArrowRight/Left`, next/prev buttons | VIEWING | target index in range | VIEWING at new index; `history.replaceState` hash; zoom state reset; announce via `aria-live="polite"` "n of N" + caption |
| horizontal pointer/touch drag | VIEWING | `scale===1 && |dx|>2|dy|` after 10 px slop | SWIPING: image tracks finger; release with `|dx|>48px` or velocity > 0.4 px/ms ⇒ navigate, else spring back to VIEWING |
| pinch / `dblclick` / double-tap / `+` key | VIEWING | — | ZOOMED: double-tap toggles fit ⇔ 2.5×, centered on tap point; pinch continuous |
| drag while `scale>1` | ZOOMED | — | PANNING (pan clamped to image bounds); release ⇒ ZOOMED. **Swipe-nav is disabled whenever `scale>1`** — this is the only zoom/swipe conflict rule |
| pinch below 1.05 / double-tap at >1 / `Esc` first press when zoomed | ZOOMED/PANNING | — | VIEWING (scale animates to 1, tx/ty→0). Zoom always resets on navigation |
| tap/click on main image (not a drag; < 10 px movement) | VIEWING | — | toggle `uiHidden` (hides buttons, caption, filmstrip, counter — pure black + image). Restore is discoverable: same tap, any key, or mouse movement > 24 px shows UI again; first hide shows a 2 s localized tooltip "Tap to show controls" |
| `Esc` | VIEWING (scale=1) | — | CLOSING → CLOSED: reverse FLIP to origin thumbnail; `history.back()` consumed; focus returns to invoking thumbnail; scroll unlock |
| browser Back | any open | — | same as Esc path (hashchange/popstate listener drives close) |
| `F` key / fullscreen button | VIEWING/ZOOMED | Fullscreen API available | toggle `requestFullscreen()` on dialog; if unavailable (iOS Safari) button is hidden and the lightbox — already 100 dvh fixed overlay — is the fallback |
| filmstrip thumb click / `Home`/`End` | VIEWING | — | jump to index; active thumb gets `aria-current="true"` and `scrollIntoView({inline:"center"})` |
| filmstrip collapse toggle | VIEWING | — | flag flip; chevron button, localized label |
| download button | VIEWING | downloads enabled | `<a download href="./downloads/NNN-name.jpg">`; gallery ZIP link in top bar labelled "Download all (ZIP)" / "Descargar todo (ZIP)". UI copy says "optimized copies", never "originals" |
| orientation change / resize | any open | — | re-fit current image, clamp pan, keep index; no navigation triggered |

**Deep link:** on boot, if `#i=<id>` matches a media ID, open directly to it (no FLIP; fade in).

**Loading:** current image uses `light` srcset; adjacent ±1 prefetched with `new Image()`; filmstrip uses `thumb` derivatives loaded lazily. Nothing beyond ±1 preloads.

**A11y specifics:** all controls are `<button>` with localized `aria-label`s, min 44×44 px touch targets, 3:1+ contrast on dark backdrop; focus trapped (sentinel elements); `aria-live` announcements for navigation and download start; reduced motion ⇒ no FLIP/springs, instant transitions.

## 12. Customization and i18n specification

**Mechanism:** every visual setting maps to a CSS custom property emitted by the exporter into `index.html` (`:root { --lm-bg: …; --lm-fg: …; }` filled into the `%%CSSVARS%%` slot). `viewer.css` consumes only variables; no per-gallery CSS files are generated.

**Controls, clamps, defaults (validated in `schema.ts`; out-of-range values are clamped and reported as warnings):**

| Setting | CSS var / consumer | Range (clamp) | Default |
|---|---|---|---|
| Background / foreground / accent | `--lm-bg/--lm-fg/--lm-accent` | valid CSS color (hex validated) | `#0e0e0e / #f4f4f2 / #f4f4f2` |
| Typography | `--lm-font` | `"system"` \| `"serif"` \| `"mono"` (stacks defined in viewer.css; no webfonts in v1 — zero external requests) | `system` |
| Title weight / tracking | `--lm-title-weight/-tracking` | 200–700 / 0–0.2em | 300 / 0.08em |
| Grid gap | `--lm-gap` | 0–32 px | 6 |
| Corner radius | `--lm-radius` | 0–24 px | 0 |
| Masonry target column width | `masonry.ts` input | 220–560 px | 340 |
| Masonry max columns | `masonry.ts` input | 1–6 | 5 |
| Justified row height | `justified.ts` input | 160–480 px | 320 |
| Hero height | inline `min(Xvh,100svh)` | 40–100 vh | 100 |
| Hero transition / interval | hero.ts | crossfade\|kenburns / 3000–15000 ms | kenburns / 6000 |
| Caption style | `--lm-caption-size/-opacity` | subtle\|prominent | subtle |
| Animation speed | duration multiplier 0 or 1 | reduced\|normal | normal |
| Logo | copied to `assets-custom/`, `<img>` in hero | svg/png ≤ 512 KB | none |
| Navigation | single optional back-link `{href,label}` | absolute URL | none |

Missing custom assets (logo deleted from disk): validator error before export; at runtime a missing logo simply doesn't render (`onerror` removes it). Contrast: studio computes WCAG ratio fg/bg and warns below 4.5:1 (non-blocking).

**Navigation model (explicit):** each gallery is an island. The only navigation is the optional logo (linking to `nav.backLink.href` if set, else non-interactive) and the optional localized "Back to site" link. No cross-gallery UI exists anywhere.

**i18n (`shared/i18n.ts`):**

```ts
type Locale = "en" | "es";
const STRINGS: Record<Locale, Record<StringKey, string>> // ~40 keys, typed; missing key = compile error
resolveLocale(urlParam, navigatorLanguages, galleryDefault): Locale
```

Resolution order: `?lang=es|en` (persisted to `sessionStorage`, checked next loads) → first `navigator.languages` entry matching `en|es` prefix → `gallery.defaultLocale` → `"en"`. Sets `document.documentElement.lang`. Every UI string goes through `t(key, vars)` with `Intl.NumberFormat` for counters — covered keys include all buttons, filmstrip, fullscreen, download texts, error tiles, scroll callout, live-region announcements, and the empty state. Gallery title/captions use `pick()` fallback (§7). Studio UI itself is EN/ES with the same dictionary approach.

## 13. Accessibility, performance, compatibility, SEO, unlisted handling

Measurable acceptance targets (verified in Phase 8 gate):

| Area | Requirement |
|---|---|
| Responsive | No horizontal overflow 320 px → 2560 px (Playwright viewport sweep asserts `document.scrollingElement.scrollWidth <= innerWidth`) |
| CLS | < 0.05 on the 100-image fixture (grid images have width/height; hero has fixed height) |
| JS budget | Initial viewer JS ≤ 60 KB gzip; lazy lightbox chunk ≤ 40 KB gzip; CSS ≤ 16 KB gzip (CI check on build output) |
| LCP | Hero first slide ≤ 2.5 s, Lighthouse mobile simulated 4G on `npm run preview` of the stress fixture |
| Lighthouse | ≥ 90 Performance, ≥ 95 Accessibility, ≥ 95 Best Practices on the production build |
| Browsers | Latest stable Chrome, Edge, Firefox, Safari + iOS Safari. Feature fallbacks flagged: Fullscreen API (hidden on iOS), View-transition-like FLIP (plain fade under reduced motion / missing rects), AVIF (WebP/JPEG via `<picture>`), `svh` (fallback `vh` declared first) |
| Network | Zero third-party requests in production (Playwright asserts all request URLs are same-origin relative) |
| A11y | WCAG 2.2 AA fundamentals: full keyboard operation of grid + lightbox, focus trap/restore, visible focus, 44 px targets, contrast, reduced motion honored, correct `lang`, axe-core: no critical/serious violations |
| SEO/meta | `<title>` = localized gallery title; `<meta name="description">` optional from settings; Open Graph title+image (first hero slide, 1200-wide JPEG derivative `media/og.jpg`); favicon; no canonical tag by default (path unknown at build), optional `settings.canonicalUrl` if the webmaster sets it |
| Unlisted | Export folder renamed `<slug>-<unlistedToken>`; `<meta name="robots" content="noindex, nofollow">`; OG tags still emitted; studio + docs show verbatim: “Unlisted hides the link — it is **not** password protection. Anyone with the URL can view it.” Public galleries get `robots` `index, follow` |
| Apache extras (optional, documented, never required) | Sample `.htaccess` in docs: long-cache `media/` + `assets/` (immutable, content-addressed names), `mod_deflate` for html/css/js. Gallery must function with no `.htaccess` at all |

## 14. Testing matrix and fixture plan

**Fixtures (`fixtures/generate.ts`, deterministic sharp-generated):** portrait 2000×3000, landscape 3000×2000, square 1500×1500, panorama 6000×1500, tiny 200×140, Unicode name `día-de-muertos-señal.jpg`, duplicate basenames in nested import folders, truncated/corrupt JPEG, PNG with alpha, TIFF with Adobe RGB ICC + EXIF orientation 6, plus a generated 100-image stress gallery. Committed generator, not committed binaries.

| Layer | Tool | Cases |
|---|---|---|
| Unit | Vitest | `justified.ts`: row fill, last-row no-stretch, rounding remainder, narrow-viewport scaling. `masonry.ts`: column clamp, span math, determinism (same input ⇒ same output). `i18n`: resolution order, `pick()` fallback, alt-text chain. `ids.ts`: cleaning, collisions, Unicode, download names. `cache.ts`: fingerprint changes on contentHash / pipelineVersion / background color; stale set computation |
| Integration | Vitest (node) | import → probe/hash → gallery.json shape; caption edit → rebuild reprocesses **zero** images (cache hit assertion); rescan add/missing reporting without deletion; atomic write leaves valid file + `.bak` when interrupted (kill between tmp and rename simulated); corrupt file skipped with per-file error; export audit: no `originals/`, no source filenames, no studio code in `dist/` |
| E2E | Playwright (Chromium + WebKit) | open/close lightbox with focus restore; arrow + filmstrip navigation; swipe nav at scale 1; pinch-zoom then horizontal drag pans (does **not** navigate); double-tap zoom toggle; Esc order (unzoom → close); UI-hide toggle + restore; fullscreen where supported; back-button closes; deep link `#i=`; downloads present/absent per setting; `?lang=es` flips strings + `lang` attr; both layouts render 100-image fixture; **base-path portability:** suite runs against `npm run preview` at `/` and at `/deep/nested/path/g/` |
| A11y | @axe-core/playwright + manual checklist | axe on hero, grid, open lightbox; manual: keyboard-only full journey, VoiceOver/NVDA pass on announcements (documented checklist in `docs/WEBMASTER.md` appendix) |
| Perf | Lighthouse CI (single run in Phase 8) | budgets of §13 |

One unit runner, one browser tool — no additional frameworks.

## 15. Implementation phases (vertical slices; complete → gate → next)

**Phase 0 — Scaffold & contracts.** Files: repo tree of §5 (empty modules), `tsconfig`, both Vite configs, `schema.ts`, `ids.ts`, `i18n.ts`, fixtures generator. Work: schemas + defaults + clamps, ID/cleaning functions, dictionaries. Gate: `npm test` green on schema/ids/i18n units; `tsc --noEmit` clean. Do not start: any UI, sharp code.

**Phase 1 — CLI create/import/rescan + store.** Files: `server/index.ts`, `importer.ts`, `store.ts`. Work: `npm run new`, folder-scan import, hashing, probe, atomic writes, rescan diff. Gate: integration tests for import/rescan/atomicity pass against fixtures. Do not start: derivatives.

**Phase 2 — Image pipeline & cache.** Files: `pipeline.ts`, `cache.ts`. Work: derivative matrix, orientation/ICC/alpha rules, incremental manifest, stale sweep, thumbs. Gate: cache-hit integration test (caption edit ⇒ 0 reprocessed); corrupt/tiny/ICC fixtures produce specified results. Do not start: exporter HTML.

**Phase 3 — Exporter + preview server.** Files: `exporter.ts`, `zip.ts`, `templates/index.template.html`, `validate.ts`, `npm run build/preview`. Work: manifest inlining, CSS vars, relative paths, ZIP, robots/OG, build report, export audit. Gate: export-audit integration test; `npm run preview --nested` serves a folder that loads (blank viewer JS is acceptable placeholder rendering the manifest as a plain list). Do not start: real layouts.

**Phase 4 — Viewer grid + hero.** Files: `viewer/main.ts`, `grid.ts`, `hero.ts`, `viewer.css`, `shared/layout/*`. Work: §10 in full. Gate: layout unit tests; Playwright renders both layouts + hero on stress fixture at 3 viewports with no overflow; CLS check. Do not start: lightbox.

**Phase 5 — Lightbox.** Files: `viewer/lightbox/*`. Work: §11 state machine, gestures, filmstrip, history, fullscreen, downloads UI, lazy chunk split. Gate: full lightbox E2E block green on Chromium + WebKit, both base paths. Do not start: studio UI.

**Phase 6 — Studio.** Files: `api.ts`, `studio/*`. Work: §8 API + three views, SSE build progress, drop-import, reorder, captions, settings with clamps/contrast warning, embedded preview. Gate: manual scripted walkthrough of the §6 happy path end-to-end on a fresh machine profile; PATCH/import API integration tests. Do not start: perf tuning.

**Phase 7 — Customization & i18n completeness.** Work: every §12 control wired studio→schema→export→CSS var; `?lang` override; ES/EN sweep of every string; unlisted token flow + disclaimers. Gate: E2E locale + settings assertions; visual spot-check of caption styles and radius/gap extremes.

**Phase 8 — Hardening, budgets, docs.** Work: axe fixes, Lighthouse pass, bundle-size check script, `.htaccess` sample, `docs/WEBMASTER.md` (full outline in §"Documentation"). Gate: **all** §13 targets met; §16 checklist fully checkable.

## 16. Final definition of done

- [ ] Fresh clone → `npm install` → §6 happy path produces a working gallery with zero manual file edits.
- [ ] Studio: import (drop + folder), reorder persists, EN/ES captions persist, all §12 settings round-trip, validation lists actionable errors, rescan reports without deleting, `.bak` recovery works.
- [ ] Originals never modified; export contains no originals, no source filenames, no authoring code (audit test proves it).
- [ ] Incremental rebuild after metadata-only edit processes 0 images; stale outputs swept.
- [ ] Export works from domain root **and** nested path over plain static hosting; back/deep-link behave; zero third-party requests.
- [ ] Hero, masonry, justified, and full lightbox spec (§10–11) pass E2E on Chromium + WebKit including gesture conflict rules and reduced motion.
- [ ] Downloads: per-image + ZIP when enabled, fully absent when disabled, filenames ordered/collision-safe, copy says "optimized copies".
- [ ] EN/ES complete, `lang` correct, locale resolution order verified.
- [ ] §13 measurable targets all met (budgets, CLS, LCP, Lighthouse, axe, overflow sweep).
- [ ] Public/unlisted robots + token-folder behavior correct; disclaimers present in studio and docs.
- [ ] `docs/WEBMASTER.md` covers every item in the documentation requirements, including GoDaddy upload, safe update-without-stale-assets procedure (upload new folder → verify → delete old, or overwrite + delete removed files listed in build report), and troubleshooting.

## 17. Deferred extension seams (video, password) — reserved now, not built

- **Video:** `media[].type` discriminator already exists; v1 validator rejects `"video"` with "not supported yet". Derivative naming (`<id>-w<width>.<ext>`) and the lightbox stage element (a single `.lb-stage` container that owns the current media node) are the only touchpoints; nothing else assumes `<img>` beyond that container and `grid.ts` item factory. No player, poster pipeline, or schema fields are built.
- **Password protection:** the entire gallery lives in one folder with no cross-folder references, so Apache Basic Auth via cPanel **Directory Privacy** (or a hand-written `.htaccess` + `.htpasswd`) can protect it without any code change. Reserved seam: `visibility` enum is open to a future `"protected"` value, and docs will carry the how-to when implemented. Client-side "password" screens are explicitly forbidden.

## 18. Risks and decisions requiring confirmation

Genuine blockers only; all minor visual defaults were decided above and recorded in §12.

1. **sharp/libvips install on the webmaster's OS** — prebuilt binaries cover Win/macOS/Linux x64+arm64, but a locked-down corporate machine could block postinstall downloads. Mitigation: document offline install; no action needed unless the target machine is restricted. *Confirm which machine will run the studio.*
2. **AVIF encode time on 100-image galleries** (~minutes on older laptops, first build only). Accepted given incremental cache; if first-build time proves unacceptable, the sanctioned fallback is dropping the AVIF column from the derivative matrix via `PIPELINE_VERSION` bump — not a new architecture. *No confirmation needed unless first builds exceed ~15 min.*
3. **GoDaddy shared-hosting quirks** (aggressive proxy caching, missing `mod_deflate`) can't be verified locally. Content-addressed asset names make this cosmetic, but the first real deployment should follow the docs' verification checklist. *Confirm after first upload.*

---

**Handoff instruction to the implementation model:** Execute one phase at a time in §15 order. After each phase, run its gate command(s); fix all failures before starting the next phase. Never begin items listed under "Do not start". Never add video, passwords, frameworks, or dependencies beyond the §3 ledger. When this plan and reality conflict on a trivial detail, prefer the plan's names and contracts and note the deviation in the phase's commit message.
