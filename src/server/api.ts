import { EventEmitter } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {} from "@fastify/multipart"; // ambient FastifyRequest.parts() type augmentation
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { GallerySchema, SettingsSchema } from "../shared/schema.js";
import { newUnlistedToken } from "../shared/ids.js";
import type { BuildProgress } from "./cache.js";
import { ExportValidationError, exportGallery } from "./exporter.js";
import { importFiles, rescanGallery } from "./importer.js";
import { buildViewerAssets } from "./preview.js";
import { createGallery, galleryDir, galleryExists, listGallerySlugs, readGallery, writeGallery } from "./store.js";
import { validateGallery } from "./validate.js";

function errorBody(error: string, details?: unknown) {
  return { error, details };
}

async function requireGallery(slug: string, reply: FastifyReply): Promise<boolean> {
  if (!galleryExists(slug)) {
    await reply.code(404).send(errorBody(`gallery "${slug}" not found`));
    return false;
  }
  return true;
}

const CreateGallerySchema = z.object({
  slug: z.string(),
  title: z.string(),
});

const PatchGallerySchema = z.object({
  order: z.array(z.string()).optional(),
  captions: z.record(z.string(), z.record(z.enum(["en", "es"]), z.string())).optional(),
  title: z.record(z.enum(["en", "es"]), z.string()).optional(),
  defaultLocale: z.enum(["en", "es"]).optional(),
  visibility: z.enum(["public", "unlisted"]).optional(),
  layout: z.enum(["masonry", "justified"]).optional(),
  showFilenameWhenNoCaption: z.boolean().optional(),
  settings: SettingsSchema.optional(),
  downloads: z.object({ enabled: z.boolean().optional(), zipEnabled: z.boolean().optional() }).optional(),
});

const buildEmitters = new Map<string, EventEmitter>();
const buildsInProgress = new Set<string>();

export function registerApiRoutes(app: FastifyInstance): void {
  app.get("/api/galleries", async () => {
    const slugs = await listGallerySlugs();
    return Promise.all(
      slugs.map(async (slug) => {
        const gallery = await readGallery(slug);
        let lastBuildTime: string | null = null;
        try {
          const raw = await readFile(join(galleryDir(slug), ".cache", "last-build.json"), "utf-8");
          lastBuildTime = (JSON.parse(raw) as { builtAt?: string }).builtAt ?? null;
        } catch {
          lastBuildTime = null;
        }
        return { slug: gallery.slug, title: gallery.title, mediaCount: gallery.media.length, lastBuildTime };
      }),
    );
  });

  app.post("/api/galleries", async (req: FastifyRequest, reply: FastifyReply) => {
    const body = CreateGallerySchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(errorBody("invalid body", body.error.issues));
    if (galleryExists(body.data.slug)) return reply.code(409).send(errorBody("gallery already exists"));
    try {
      return await createGallery(body.data.slug, body.data.title);
    } catch (err) {
      return reply.code(400).send(errorBody(err instanceof Error ? err.message : "could not create gallery"));
    }
  });

  app.get("/api/galleries/:slug", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug } = req.params as { slug: string };
    if (!(await requireGallery(slug, reply))) return;
    return readGallery(slug);
  });

  app.get("/api/galleries/:slug/validate", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug } = req.params as { slug: string };
    if (!(await requireGallery(slug, reply))) return;
    const gallery = await readGallery(slug);
    return validateGallery(gallery, galleryDir(slug));
  });

  app.patch("/api/galleries/:slug", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug } = req.params as { slug: string };
    if (!(await requireGallery(slug, reply))) return;
    const body = PatchGallerySchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send(errorBody("invalid body", body.error.issues));
    const patch = body.data;
    const gallery = await readGallery(slug);

    if (patch.order) {
      const byId = new Map(gallery.media.map((m) => [m.id, m]));
      const reordered = patch.order.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => !!m);
      for (const m of gallery.media) if (!patch.order.includes(m.id)) reordered.push(m);
      gallery.media = reordered;
    }
    if (patch.captions) {
      for (const [id, caption] of Object.entries(patch.captions)) {
        const item = gallery.media.find((m) => m.id === id);
        if (item) item.caption = caption;
      }
    }
    if (patch.title) gallery.title = patch.title;
    if (patch.defaultLocale) gallery.defaultLocale = patch.defaultLocale;
    if (patch.visibility) {
      gallery.visibility = patch.visibility;
      if (patch.visibility === "unlisted" && !gallery.unlistedToken) gallery.unlistedToken = newUnlistedToken();
    }
    if (patch.layout) gallery.layout = patch.layout;
    if (patch.showFilenameWhenNoCaption !== undefined) gallery.showFilenameWhenNoCaption = patch.showFilenameWhenNoCaption;
    if (patch.settings) gallery.settings = patch.settings;
    if (patch.downloads) gallery.downloads = { ...gallery.downloads, ...patch.downloads };

    const result = GallerySchema.safeParse(gallery);
    if (!result.success) return reply.code(400).send(errorBody("invalid resulting gallery", result.error.issues));
    await writeGallery(slug, result.data);
    return result.data;
  });

  app.post("/api/galleries/:slug/import", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug } = req.params as { slug: string };
    if (!(await requireGallery(slug, reply))) return;
    const files: { filename: string; data: Buffer }[] = [];
    for await (const part of req.parts()) {
      if (part.type === "file") files.push({ filename: part.filename, data: await part.toBuffer() });
    }
    return importFiles(slug, files);
  });

  app.post("/api/galleries/:slug/logo", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug } = req.params as { slug: string };
    if (!(await requireGallery(slug, reply))) return;
    const part = await req.file();
    if (!part) return reply.code(400).send(errorBody("no file uploaded"));
    if (!/\.(svg|png)$/i.test(part.filename)) {
      return reply.code(400).send(errorBody("logo must be .svg or .png"));
    }
    const data = await part.toBuffer();
    if (data.length > 512 * 1024) return reply.code(400).send(errorBody("logo must be 512KB or smaller"));

    const safeName = part.filename.normalize("NFC").replace(/[\\/]/g, "-");
    const relPath = `assets-custom/${safeName}`;
    await mkdir(join(galleryDir(slug), "assets-custom"), { recursive: true });
    await writeFile(join(galleryDir(slug), relPath), data);

    const gallery = await readGallery(slug);
    gallery.settings.logo = {
      file: relPath,
      alt: gallery.settings.logo?.alt ?? { en: gallery.title.en ?? gallery.title.es ?? slug },
      href: gallery.settings.logo?.href ?? null,
    };
    await writeGallery(slug, gallery);
    return gallery;
  });

  app.post("/api/galleries/:slug/rescan", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug } = req.params as { slug: string };
    if (!(await requireGallery(slug, reply))) return;
    return rescanGallery(slug);
  });

  app.delete("/api/galleries/:slug/media/:id", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug, id } = req.params as { slug: string; id: string };
    if (!(await requireGallery(slug, reply))) return;
    const gallery = await readGallery(slug);
    gallery.media = gallery.media.filter((m) => m.id !== id);
    await writeGallery(slug, gallery);
    return { removed: id };
  });

  app.post("/api/galleries/:slug/build", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug } = req.params as { slug: string };
    if (!(await requireGallery(slug, reply))) return;
    if (buildsInProgress.has(slug)) return reply.code(409).send(errorBody("a build is already in progress"));

    const emitter = new EventEmitter();
    buildEmitters.set(slug, emitter);
    buildsInProgress.add(slug);

    void (async () => {
      try {
        await buildViewerAssets();
        const report = await exportGallery({
          slug,
          onProgress: (progress: BuildProgress) => emitter.emit("progress", progress),
        });
        await writeFile(
          join(galleryDir(slug), ".cache", "last-build.json"),
          `${JSON.stringify({ ...report, builtAt: new Date().toISOString() }, null, 2)}\n`,
        );
        emitter.emit("done", report);
      } catch (err) {
        if (err instanceof ExportValidationError) emitter.emit("error", { errors: err.errors });
        else emitter.emit("error", { errors: [err instanceof Error ? err.message : String(err)] });
      } finally {
        buildsInProgress.delete(slug);
      }
    })();

    return reply.code(202).send({ started: true });
  });

  app.get("/api/galleries/:slug/build/events", async (req: FastifyRequest, reply: FastifyReply) => {
    const { slug } = req.params as { slug: string };
    if (!(await requireGallery(slug, reply))) return;

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    const send = (event: string, data: unknown): void => {
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const emitter = buildEmitters.get(slug);
    if (!emitter) {
      send("error", { errors: ["no build in progress for this gallery"] });
      reply.raw.end();
      return;
    }

    const onProgress = (p: BuildProgress): void => send("progress", p);
    const onDone = (report: unknown): void => {
      send("done", report);
      cleanup();
    };
    const onError = (payload: unknown): void => {
      send("error", payload);
      cleanup();
    };
    function cleanup(): void {
      emitter?.off("progress", onProgress);
      emitter?.off("done", onDone);
      emitter?.off("error", onError);
      reply.raw.end();
    }

    emitter.on("progress", onProgress);
    emitter.on("done", onDone);
    emitter.on("error", onError);
    req.raw.on("close", cleanup);
  });
}
