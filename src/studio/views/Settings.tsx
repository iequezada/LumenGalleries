import type { Gallery, Settings } from "@shared/schema.js";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api-client.js";

interface Props {
  gallery: Gallery;
  onChange: () => void;
  onError: (msg: string) => void;
}

export function SettingsView({ gallery, onChange, onError }: Props) {
  const [settings, setSettings] = useState<Settings>(gallery.settings);
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    setSettings(gallery.settings);
  }, [gallery]);

  async function save(next: Settings): Promise<void> {
    setSettings(next);
    try {
      await api.patchGallery(gallery.slug, { settings: next });
      const validation = await api.validate(gallery.slug);
      setWarnings(validation.warnings);
      onChange();
    } catch (err) {
      onError(String(err));
    }
  }

  function update<K extends keyof Settings>(key: K, value: Settings[K]): void {
    void save({ ...settings, [key]: value });
  }

  async function patchTopLevel(patch: Record<string, unknown>): Promise<void> {
    try {
      await api.patchGallery(gallery.slug, patch);
      onChange();
    } catch (err) {
      onError(String(err));
    }
  }

  async function handleLogoUpload(file: File | undefined): Promise<void> {
    if (!file) return;
    try {
      await api.uploadLogo(gallery.slug, file);
      onChange();
    } catch (err) {
      onError(String(err));
    }
  }

  const contrastWarning = warnings.find((w) => w.includes("contrast"));
  const clampWarnings = warnings.filter((w) => w.includes("out of range"));

  return (
    <div class="lm-settings">
      {contrastWarning && <p class="lm-warning">{contrastWarning}</p>}
      {clampWarnings.map((w) => (
        <p class="lm-warning" key={w}>
          {w}
        </p>
      ))}

      <fieldset>
        <legend>Colors</legend>
        <label>
          Background
          <input
            type="color"
            value={settings.colors.background}
            onInput={(e) => update("colors", { ...settings.colors, background: (e.target as HTMLInputElement).value })}
          />
        </label>
        <label>
          Foreground
          <input
            type="color"
            value={settings.colors.foreground}
            onInput={(e) => update("colors", { ...settings.colors, foreground: (e.target as HTMLInputElement).value })}
          />
        </label>
        <label>
          Accent
          <input
            type="color"
            value={settings.colors.accent}
            onInput={(e) => update("colors", { ...settings.colors, accent: (e.target as HTMLInputElement).value })}
          />
        </label>
      </fieldset>

      <fieldset>
        <legend>Typography</legend>
        <label>
          Font
          <select
            value={settings.typography.fontStack}
            onChange={(e) =>
              update("typography", {
                ...settings.typography,
                fontStack: (e.target as HTMLSelectElement).value as Settings["typography"]["fontStack"],
              })
            }
          >
            <option value="system">System</option>
            <option value="serif">Serif</option>
            <option value="mono">Mono</option>
          </select>
        </label>
        <label>
          Title weight (200-700)
          <input
            type="number"
            min={200}
            max={700}
            value={settings.typography.titleWeight}
            onChange={(e) =>
              update("typography", { ...settings.typography, titleWeight: Number((e.target as HTMLInputElement).value) })
            }
          />
        </label>
      </fieldset>

      <fieldset>
        <legend>Grid</legend>
        <label>
          Gap px (0-32)
          <input
            type="number"
            min={0}
            max={32}
            value={settings.grid.gapPx}
            onChange={(e) => update("grid", { ...settings.grid, gapPx: Number((e.target as HTMLInputElement).value) })}
          />
        </label>
        <label>
          Corner radius px (0-24)
          <input
            type="number"
            min={0}
            max={24}
            value={settings.grid.cornerRadiusPx}
            onChange={(e) =>
              update("grid", { ...settings.grid, cornerRadiusPx: Number((e.target as HTMLInputElement).value) })
            }
          />
        </label>
        <label>
          Masonry target column px (220-560)
          <input
            type="number"
            min={220}
            max={560}
            value={settings.grid.masonryTargetColumnPx}
            onChange={(e) =>
              update("grid", { ...settings.grid, masonryTargetColumnPx: Number((e.target as HTMLInputElement).value) })
            }
          />
        </label>
        <label>
          Masonry max columns (1-6)
          <input
            type="number"
            min={1}
            max={6}
            value={settings.grid.masonryMaxColumns}
            onChange={(e) =>
              update("grid", { ...settings.grid, masonryMaxColumns: Number((e.target as HTMLInputElement).value) })
            }
          />
        </label>
        <label>
          Justified row height px (160-480)
          <input
            type="number"
            min={160}
            max={480}
            value={settings.grid.justifiedRowHeightPx}
            onChange={(e) =>
              update("grid", { ...settings.grid, justifiedRowHeightPx: Number((e.target as HTMLInputElement).value) })
            }
          />
        </label>
      </fieldset>

      <fieldset>
        <legend>Hero</legend>
        <label>
          Height vh (40-100)
          <input
            type="number"
            min={40}
            max={100}
            value={settings.hero.heightVh}
            onChange={(e) => update("hero", { ...settings.hero, heightVh: Number((e.target as HTMLInputElement).value) })}
          />
        </label>
        <label>
          Transition
          <select
            value={settings.hero.transition}
            onChange={(e) =>
              update("hero", { ...settings.hero, transition: (e.target as HTMLSelectElement).value as Settings["hero"]["transition"] })
            }
          >
            <option value="kenburns">Ken Burns</option>
            <option value="crossfade">Crossfade</option>
          </select>
        </label>
        <label>
          Interval ms (3000-15000)
          <input
            type="number"
            min={3000}
            max={15000}
            value={settings.hero.intervalMs}
            onChange={(e) => update("hero", { ...settings.hero, intervalMs: Number((e.target as HTMLInputElement).value) })}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={settings.hero.showScrollCallout}
            onChange={(e) => update("hero", { ...settings.hero, showScrollCallout: (e.target as HTMLInputElement).checked })}
          />
          Show scroll callout
        </label>
      </fieldset>

      <fieldset>
        <legend>Captions & motion</legend>
        <label>
          Caption style
          <select
            value={settings.captions.style}
            onChange={(e) => update("captions", { style: (e.target as HTMLSelectElement).value as Settings["captions"]["style"] })}
          >
            <option value="subtle">Subtle</option>
            <option value="prominent">Prominent</option>
          </select>
        </label>
        <label>
          Animation speed
          <select
            value={settings.animationSpeed}
            onChange={(e) => update("animationSpeed", (e.target as HTMLSelectElement).value as Settings["animationSpeed"])}
          >
            <option value="normal">Normal</option>
            <option value="reduced">Reduced</option>
          </select>
        </label>
        <label>
          Show filename when no caption
          <input
            type="checkbox"
            checked={gallery.showFilenameWhenNoCaption}
            onChange={(e) => void patchTopLevel({ showFilenameWhenNoCaption: (e.target as HTMLInputElement).checked })}
          />
        </label>
      </fieldset>

      <fieldset>
        <legend>Layout & visibility</legend>
        <label>
          Layout
          <select value={gallery.layout} onChange={(e) => void patchTopLevel({ layout: (e.target as HTMLSelectElement).value })}>
            <option value="masonry">Masonry</option>
            <option value="justified">Justified</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={gallery.visibility === "unlisted"}
            onChange={(e) =>
              void patchTopLevel({ visibility: (e.target as HTMLInputElement).checked ? "unlisted" : "public" })
            }
          />
          Unlisted
        </label>
        {gallery.visibility === "unlisted" && (
          <p class="lm-disclaimer">
            Unlisted hides the link — it is <strong>not</strong> password protection. Anyone with the URL can view it.
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend>Downloads</legend>
        <label>
          <input
            type="checkbox"
            checked={gallery.downloads.enabled}
            onChange={(e) => void patchTopLevel({ downloads: { enabled: (e.target as HTMLInputElement).checked } })}
          />
          Enable downloads
        </label>
        <label>
          <input
            type="checkbox"
            checked={gallery.downloads.zipEnabled}
            onChange={(e) => void patchTopLevel({ downloads: { zipEnabled: (e.target as HTMLInputElement).checked } })}
          />
          Enable ZIP download
        </label>
      </fieldset>

      <fieldset>
        <legend>Logo</legend>
        {settings.logo && (
          <p>
            Current: {settings.logo.file}{" "}
            <button type="button" onClick={() => update("logo", null)}>
              Remove
            </button>
          </p>
        )}
        <label>
          Upload (.svg or .png, max 512KB)
          <input
            type="file"
            accept=".svg,.png"
            onChange={(e) => void handleLogoUpload((e.target as HTMLInputElement).files?.[0])}
          />
        </label>
        {settings.logo && (
          <label>
            Logo link URL (optional)
            <input
              value={settings.logo.href ?? ""}
              onInput={(e) =>
                update("logo", { ...settings.logo!, href: (e.target as HTMLInputElement).value || null })
              }
            />
          </label>
        )}
      </fieldset>

      <fieldset>
        <legend>Navigation</legend>
        <label>
          Back-link URL (optional)
          <input
            value={settings.nav.backLink?.href ?? ""}
            onInput={(e) => {
              const href = (e.target as HTMLInputElement).value;
              update("nav", {
                backLink: href ? { href, label: settings.nav.backLink?.label ?? { en: "Back to site" } } : null,
              });
            }}
          />
        </label>
        {settings.nav.backLink && (
          <label>
            Back-link label (EN)
            <input
              value={settings.nav.backLink.label.en ?? ""}
              onInput={(e) =>
                update("nav", {
                  backLink: { ...settings.nav.backLink!, label: { ...settings.nav.backLink!.label, en: (e.target as HTMLInputElement).value } },
                })
              }
            />
          </label>
        )}
      </fieldset>

      <fieldset>
        <legend>SEO</legend>
        <label>
          Meta description (EN)
          <input
            value={settings.seo.description?.en ?? ""}
            onInput={(e) =>
              update("seo", { ...settings.seo, description: { ...settings.seo.description, en: (e.target as HTMLInputElement).value } })
            }
          />
        </label>
        <label>
          Canonical URL (optional)
          <input
            value={settings.seo.canonicalUrl ?? ""}
            onInput={(e) => update("seo", { ...settings.seo, canonicalUrl: (e.target as HTMLInputElement).value || null })}
          />
        </label>
      </fieldset>
    </div>
  );
}
