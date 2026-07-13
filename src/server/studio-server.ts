import { exec } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { platform } from "node:os";
import { extname, join } from "node:path";
import type { FastifyInstance } from "fastify";
import { registerApiRoutes } from "./api.js";
import { exportFolderName } from "./exporter.js";
import { galleryDir, readGallery } from "./store.js";

export const DEFAULT_STUDIO_PORT = 5177;

function openBrowser(url: string): void {
  const cmd = platform() === "darwin" ? "open" : platform() === "win32" ? "start" : "xdg-open";
  exec(`${cmd} ${url}`, () => {}); // best-effort; failure just means the user opens it manually
}

const PREVIEW_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".jpg": "image/jpeg",
  ".avif": "image/avif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

export interface StartStudioOptions {
  port?: number;
  openInBrowser?: boolean;
}

/** Studio HTTP server: JSON API + Vite middleware (Preact UI) + thumb/preview static routes, 127.0.0.1 only. */
export async function startStudio(options: StartStudioOptions = {}): Promise<FastifyInstance> {
  const port = options.port ?? DEFAULT_STUDIO_PORT;
  const { default: Fastify } = await import("fastify");
  const { default: multipart } = await import("@fastify/multipart");
  const { createServer: createViteServer } = await import("vite");

  const app = Fastify({ logger: false });
  await app.register(multipart);
  registerApiRoutes(app);

  // /cache-thumbs/<slug>/<mediaId>.webp -> galleries/<slug>/.cache/derivatives/<mediaId>-w320.webp
  app.get("/cache-thumbs/:slug/:filename", async (req, reply) => {
    const { slug, filename } = req.params as { slug: string; filename: string };
    const mediaId = filename.replace(/\.webp$/, "");
    if (!/^m[0-9a-f]{12}(-\d+)?$/.test(mediaId)) return reply.code(400).send();
    const filePath = join(galleryDir(slug), ".cache", "derivatives", `${mediaId}-w320.webp`);
    if (!existsSync(filePath)) return reply.code(404).send();
    reply.header("Content-Type", "image/webp");
    return reply.send(await readFile(filePath));
  });

  // /preview/<slug>/... -> latest export for the embedded studio preview iframe
  app.get("/preview/:slug/*", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    if (!existsSync(galleryDir(slug))) return reply.code(404).send();
    const gallery = await readGallery(slug);
    const folderName = exportFolderName(gallery);
    const exportDir = join(process.cwd(), "dist", "galleries", folderName);
    const rest = (req.params as { "*": string })["*"];
    const relPath = rest === "" || rest.endsWith("/") ? `${rest}index.html` : rest;
    const filePath = join(exportDir, relPath);
    if (!filePath.startsWith(exportDir) || !existsSync(filePath)) return reply.code(404).send();
    reply.header("Content-Type", PREVIEW_MIME[extname(filePath)] ?? "application/octet-stream");
    return reply.send(await readFile(filePath));
  });

  const vite = await createViteServer({
    configFile: new URL("../../vite.studio.config.ts", import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: "spa",
  });
  // Vite only runs for requests that don't match one of our own routes above — mounting it
  // as a normal onRequest-hook middleware would let its SPA fallback swallow /api/* requests
  // before Fastify's router ever sees them.
  app.setNotFoundHandler((req, reply) => {
    reply.hijack();
    vite.middlewares(req.raw, reply.raw, () => {
      reply.raw.statusCode = 404;
      reply.raw.end("Not found");
    });
  });

  await app.listen({ port, host: "127.0.0.1" });
  const url = `http://127.0.0.1:${port}`;
  console.log(`Studio running at ${url}`);
  if (options.openInBrowser ?? true) openBrowser(url);

  return app;
}
