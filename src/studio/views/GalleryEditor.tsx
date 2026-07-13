import type { Gallery } from "@shared/schema.js";
import { useEffect, useRef, useState } from "preact/hooks";
import Sortable from "sortablejs";
import { api, type ImportError } from "../api-client.js";

interface Props {
  gallery: Gallery;
  onChange: () => void;
  onError: (msg: string) => void;
}

function useDebouncedCallback<Args extends unknown[]>(fn: (...args: Args) => void, delayMs: number) {
  const timer = useRef<number | undefined>(undefined);
  return (...args: Args) => {
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => fn(...args), delayMs);
  };
}

export function GalleryEditor({ gallery, onChange, onError }: Props) {
  const listRef = useRef<HTMLUListElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<ImportError[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const patchOrder = useDebouncedCallback((order: string[]) => {
    api.patchGallery(gallery.slug, { order }).then(onChange).catch((err: unknown) => onError(String(err)));
  }, 500);

  useEffect(() => {
    if (!listRef.current) return;
    const sortable = Sortable.create(listRef.current, {
      animation: 150,
      onEnd: () => {
        const order = Array.from(listRef.current!.children).map((el) => (el as HTMLElement).dataset.id!);
        patchOrder(order);
      },
    });
    return () => sortable.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gallery.media.length]);

  async function handleFiles(files: FileList | null): Promise<void> {
    if (!files || files.length === 0) return;
    try {
      const result = await api.importFiles(gallery.slug, Array.from(files));
      setImportErrors(result.errors);
      onChange();
    } catch (err) {
      onError(String(err));
    }
  }

  async function handleRemove(id: string): Promise<void> {
    if (!confirm("Remove this entry? The original file on disk is not deleted.")) return;
    try {
      await api.deleteMedia(gallery.slug, id);
      onChange();
    } catch (err) {
      onError(String(err));
    }
  }

  async function handleCaptionChange(id: string, locale: "en" | "es", value: string): Promise<void> {
    const item = gallery.media.find((m) => m.id === id);
    const caption = { ...(item?.caption ?? {}), [locale]: value };
    try {
      await api.patchGallery(gallery.slug, { captions: { [id]: caption } });
    } catch (err) {
      onError(String(err));
    }
  }

  const selected = gallery.media.find((m) => m.id === selectedId) ?? null;

  return (
    <div class="lm-editor">
      <div
        class={`lm-dropzone${dragOver ? " lm-dropzone--active" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void handleFiles(e.dataTransfer?.files ?? null);
        }}
      >
        <p>Drop images here or click to add</p>
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/tiff"
          onChange={(e) => void handleFiles((e.target as HTMLInputElement).files)}
        />
      </div>

      {importErrors.length > 0 && (
        <ul class="lm-import-errors">
          {importErrors.map((e) => (
            <li key={e.filename}>
              {e.filename}: {e.reason}
            </li>
          ))}
        </ul>
      )}

      <ul class="lm-editor__grid" ref={listRef}>
        {gallery.media.map((item) => (
          <li key={item.id} data-id={item.id} class="lm-editor__item">
            <button type="button" class="lm-editor__thumb" onClick={() => setSelectedId(item.id)}>
              <img src={`/cache-thumbs/${gallery.slug}/${item.id}.webp`} alt="" loading="lazy" />
              {item.status === "missing" && <span class="lm-badge lm-badge--warning">Missing file</span>}
            </button>
            <button type="button" class="lm-editor__remove" onClick={() => void handleRemove(item.id)}>
              Remove entry
            </button>
          </li>
        ))}
      </ul>

      {selected && (
        <aside class="lm-drawer">
          <h3>{selected.id}</h3>
          <label>
            English caption
            <input
              defaultValue={selected.caption?.en ?? ""}
              onChange={(e) => void handleCaptionChange(selected.id, "en", (e.target as HTMLInputElement).value)}
            />
          </label>
          <label>
            Spanish caption
            <input
              defaultValue={selected.caption?.es ?? ""}
              onChange={(e) => void handleCaptionChange(selected.id, "es", (e.target as HTMLInputElement).value)}
            />
          </label>
          <button type="button" onClick={() => setSelectedId(null)}>
            Close
          </button>
        </aside>
      )}
    </div>
  );
}
