import type { Gallery } from "@shared/schema.js";
import { useState } from "preact/hooks";
import { api, type BuildReport } from "../api-client.js";

interface Props {
  gallery: Gallery;
  onError: (msg: string) => void;
}

interface BuildProgress {
  processed: number;
  cached: number;
  total: number;
}

const PREVIEW_WIDTHS = [360, 768, 1280];

export function BuildPanel({ gallery, onError }: Props) {
  const [validation, setValidation] = useState<{ errors: string[]; warnings: string[] } | null>(null);
  const [progress, setProgress] = useState<BuildProgress | null>(null);
  const [report, setReport] = useState<BuildReport | null>(null);
  const [building, setBuilding] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(1280);
  const [previewKey, setPreviewKey] = useState(0);

  async function handleValidate(): Promise<void> {
    try {
      setValidation(await api.validate(gallery.slug));
    } catch (err) {
      onError(String(err));
    }
  }

  async function handleBuild(): Promise<void> {
    setBuilding(true);
    setReport(null);
    setProgress(null);
    try {
      await api.startBuild(gallery.slug);
      const source = api.buildEvents(gallery.slug);
      source.addEventListener("progress", (e) => setProgress(JSON.parse((e as MessageEvent).data) as BuildProgress));
      source.addEventListener("done", (e) => {
        setReport(JSON.parse((e as MessageEvent).data) as BuildReport);
        setBuilding(false);
        setPreviewKey((k) => k + 1);
        source.close();
      });
      source.addEventListener("error", (e) => {
        const raw = (e as MessageEvent).data as string | undefined;
        const errors = raw ? ((JSON.parse(raw) as { errors?: string[] }).errors ?? []) : ["build failed"];
        onError(errors.join("; "));
        setBuilding(false);
        source.close();
      });
    } catch (err) {
      onError(String(err));
      setBuilding(false);
    }
  }

  return (
    <div class="lm-build">
      <div class="lm-build__actions">
        <button type="button" onClick={() => void handleValidate()}>
          Validate
        </button>
        <button type="button" onClick={() => void handleBuild()} disabled={building}>
          {building ? "Building…" : "Export"}
        </button>
      </div>

      {validation && (
        <div class="lm-build__validation">
          {validation.errors.length > 0 && (
            <ul class="lm-errors">
              {validation.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {validation.warnings.length > 0 && (
            <ul class="lm-warnings">
              {validation.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {validation.errors.length === 0 && validation.warnings.length === 0 && <p>No issues found.</p>}
        </div>
      )}

      {progress && (
        <div class="lm-build__progress">
          <progress value={progress.processed + progress.cached} max={progress.total || 1} />
          <span>
            {progress.processed + progress.cached} / {progress.total}
          </span>
        </div>
      )}

      {report && (
        <div class="lm-build__report">
          <p>
            {report.images.processed} processed, {report.images.fromCache} cached, {report.images.failed.length} failed
            {" "}({report.durationMs}ms, {report.staleRemoved} stale files removed)
          </p>
          {report.images.failed.length > 0 && (
            <ul class="lm-errors">
              {report.images.failed.map((f) => (
                <li key={f.mediaId}>
                  {f.mediaId}: {f.reason}
                </li>
              ))}
            </ul>
          )}
          <p>Export folder: dist/galleries/{gallery.slug}/ — upload this folder via FTP/cPanel to publish.</p>
        </div>
      )}

      <div class="lm-build__preview">
        <div class="lm-build__viewport-toggle">
          {PREVIEW_WIDTHS.map((w) => (
            <button type="button" key={w} class={previewWidth === w ? "active" : ""} onClick={() => setPreviewWidth(w)}>
              {w}px
            </button>
          ))}
        </div>
        <iframe
          key={previewKey}
          title="Gallery preview"
          src={`/preview/${gallery.slug}/`}
          style={{ width: `${previewWidth}px`, height: "600px", border: "1px solid #444" }}
        />
      </div>
    </div>
  );
}
