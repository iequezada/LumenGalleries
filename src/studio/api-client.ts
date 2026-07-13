import type { Gallery } from "@shared/schema.js";

export interface GallerySummary {
  slug: string;
  title: Record<string, string>;
  mediaCount: number;
  lastBuildTime: string | null;
}

export interface ImportError {
  filename: string;
  reason: string;
}

export interface ImportResult {
  added: Gallery["media"];
  errors: ImportError[];
}

export interface RescanResult {
  added: string[];
  missing: string[];
  unchanged: string[];
  errors: ImportError[];
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
  settings: Gallery["settings"];
}

export interface BuildReport {
  images: { total: number; processed: number; fromCache: number; failed: Array<{ mediaId: string; reason: string }> };
  derivativesWritten: number;
  staleRemoved: number;
  exportBytes: number;
  zipBytes: number | null;
  durationMs: number;
  warnings: string[];
}

async function asJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error ?? `request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

const jsonHeaders = { "content-type": "application/json" };

export const api = {
  listGalleries: (): Promise<GallerySummary[]> => fetch("/api/galleries").then((r) => asJson<GallerySummary[]>(r)),

  createGallery: (slug: string, title: string): Promise<Gallery> =>
    fetch("/api/galleries", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ slug, title }) }).then(
      (r) => asJson<Gallery>(r),
    ),

  getGallery: (slug: string): Promise<Gallery> => fetch(`/api/galleries/${slug}`).then((r) => asJson<Gallery>(r)),

  patchGallery: (slug: string, patch: Record<string, unknown>): Promise<Gallery> =>
    fetch(`/api/galleries/${slug}`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify(patch) }).then(
      (r) => asJson<Gallery>(r),
    ),

  importFiles: (slug: string, files: File[]): Promise<ImportResult> => {
    const form = new FormData();
    for (const file of files) form.append("file", file, file.name);
    return fetch(`/api/galleries/${slug}/import`, { method: "POST", body: form }).then((r) => asJson<ImportResult>(r));
  },

  uploadLogo: (slug: string, file: File): Promise<Gallery> => {
    const form = new FormData();
    form.append("file", file, file.name);
    return fetch(`/api/galleries/${slug}/logo`, { method: "POST", body: form }).then((r) => asJson<Gallery>(r));
  },

  rescan: (slug: string): Promise<RescanResult> =>
    fetch(`/api/galleries/${slug}/rescan`, { method: "POST" }).then((r) => asJson<RescanResult>(r)),

  deleteMedia: (slug: string, id: string): Promise<{ removed: string }> =>
    fetch(`/api/galleries/${slug}/media/${id}`, { method: "DELETE" }).then((r) => asJson<{ removed: string }>(r)),

  validate: (slug: string): Promise<ValidationResult> =>
    fetch(`/api/galleries/${slug}/validate`).then((r) => asJson<ValidationResult>(r)),

  startBuild: (slug: string): Promise<{ started: true }> =>
    fetch(`/api/galleries/${slug}/build`, { method: "POST" }).then((r) => asJson<{ started: true }>(r)),

  buildEvents: (slug: string): EventSource => new EventSource(`/api/galleries/${slug}/build/events`),
};
