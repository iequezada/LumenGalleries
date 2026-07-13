import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join } from "node:path";

export async function buildViewerAssets(): Promise<void> {
  const { build } = await import("vite");
  await build({ configFile: new URL("../../vite.viewer.config.ts", import.meta.url).pathname });
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".tiff": "image/tiff",
  ".zip": "application/zip",
};

/** Plain static file server rooted at exportDir, serving only paths under basePath (portability across nesting depths). */
export function servePreview(exportDir: string, basePath: string, port: number, quiet = false): Server {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = decodeURIComponent(url.pathname);
    if (!pathname.startsWith(basePath)) {
      res.writeHead(404).end("Not found");
      return;
    }
    let rel = pathname.slice(basePath.length);
    if (rel === "" || rel.endsWith("/")) rel += "index.html";
    const filePath = join(exportDir, rel);
    if (!filePath.startsWith(exportDir) || !existsSync(filePath) || !statSync(filePath).isFile()) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[extname(filePath)] ?? "application/octet-stream" });
    createReadStream(filePath).pipe(res);
  });
  server.listen(port, "127.0.0.1", () => {
    if (!quiet) console.log(`Preview: http://127.0.0.1:${port}${basePath}`);
  });
  return server;
}
