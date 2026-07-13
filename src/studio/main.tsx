import type { Gallery } from "@shared/schema.js";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api, type GallerySummary } from "./api-client.js";
import { BuildPanel } from "./views/BuildPanel.js";
import { GalleryEditor } from "./views/GalleryEditor.js";
import { SettingsView } from "./views/Settings.js";
import "./studio.css";

type Tab = "editor" | "settings" | "build";

function App() {
  const [galleries, setGalleries] = useState<GallerySummary[] | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [gallery, setGallery] = useState<Gallery | null>(null);
  const [tab, setTab] = useState<Tab>("editor");
  const [newSlug, setNewSlug] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  function refreshList(): void {
    api.listGalleries().then(setGalleries).catch((err: unknown) => setError(String(err)));
  }

  function refreshGallery(): void {
    if (!selectedSlug) return;
    api.getGallery(selectedSlug).then(setGallery).catch((err: unknown) => setError(String(err)));
  }

  useEffect(refreshList, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(refreshGallery, [selectedSlug]);

  async function handleCreate(e: Event): Promise<void> {
    e.preventDefault();
    setError(null);
    try {
      await api.createGallery(newSlug, newTitle);
      setNewSlug("");
      setNewTitle("");
      refreshList();
      setSelectedSlug(newSlug);
    } catch (err) {
      setError(String(err));
    }
  }

  if (!selectedSlug) {
    return (
      <div class="lm-studio">
        <h1>Lumen Studio</h1>
        {error && <p class="lm-error">{error}</p>}
        <section>
          <h2>Galleries</h2>
          <ul class="lm-gallery-list">
            {(galleries ?? []).map((g) => (
              <li key={g.slug}>
                <button type="button" onClick={() => setSelectedSlug(g.slug)}>
                  {g.title.en ?? g.title.es ?? g.slug} ({g.mediaCount} photos)
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>Create gallery</h2>
          <form onSubmit={(e) => void handleCreate(e)}>
            <label>
              Slug
              <input value={newSlug} onInput={(e) => setNewSlug((e.target as HTMLInputElement).value)} />
            </label>
            <label>
              Title
              <input value={newTitle} onInput={(e) => setNewTitle((e.target as HTMLInputElement).value)} />
            </label>
            <button type="submit">Create</button>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div class="lm-studio">
      <header class="lm-studio__header">
        <button type="button" onClick={() => setSelectedSlug(null)}>
          &larr; Galleries
        </button>
        <h1>{gallery ? (gallery.title.en ?? gallery.title.es ?? gallery.slug) : selectedSlug}</h1>
        <nav>
          <button type="button" class={tab === "editor" ? "active" : ""} onClick={() => setTab("editor")}>
            Editor
          </button>
          <button type="button" class={tab === "settings" ? "active" : ""} onClick={() => setTab("settings")}>
            Settings
          </button>
          <button type="button" class={tab === "build" ? "active" : ""} onClick={() => setTab("build")}>
            Build
          </button>
        </nav>
      </header>
      {error && <p class="lm-error">{error}</p>}
      {gallery && tab === "editor" && <GalleryEditor gallery={gallery} onChange={refreshGallery} onError={setError} />}
      {gallery && tab === "settings" && <SettingsView gallery={gallery} onChange={refreshGallery} onError={setError} />}
      {gallery && tab === "build" && <BuildPanel gallery={gallery} onError={setError} />}
    </div>
  );
}

const root = document.getElementById("app");
if (root) render(<App />, root);
