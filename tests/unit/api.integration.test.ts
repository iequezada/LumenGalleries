import { readFile as fsReadFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateFixtures } from "../../fixtures/generate.js";
import { registerApiRoutes } from "../../src/server/api.js";
import { createGallery, setGalleriesRoot } from "../../src/server/store.js";

let app: FastifyInstance;
let baseUrl: string;
let root: string;
let fixturesDir: string;

beforeAll(async () => {
  app = Fastify({ logger: false });
  await app.register(multipart);
  registerApiRoutes(app);
  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lumen-api-"));
  setGalleriesRoot(root);
  fixturesDir = await mkdtemp(join(tmpdir(), "lumen-api-fixtures-"));
  await generateFixtures(fixturesDir);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(fixturesDir, { recursive: true, force: true });
});

async function fixtureBlob(name: string): Promise<Blob> {
  return new Blob([await fsReadFile(join(fixturesDir, name))]);
}

describe("studio API", () => {
  it("POST /api/galleries creates a gallery", async () => {
    const res = await fetch(`${baseUrl}/api/galleries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "api-1", title: "API 1" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.slug).toBe("api-1");
    expect(body.title).toEqual({ en: "API 1" });
  });

  it("POST /api/galleries rejects a duplicate slug with 409", async () => {
    await createGallery("api-dup", "Dup");
    const res = await fetch(`${baseUrl}/api/galleries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "api-dup", title: "Dup" }),
    });
    expect(res.status).toBe(409);
  });

  it("GET /api/galleries lists created galleries with media counts", async () => {
    await createGallery("api-2", "API 2");
    const res = await fetch(`${baseUrl}/api/galleries`);
    const body = (await res.json()) as Array<{ slug: string; mediaCount: number }>;
    const entry = body.find((g) => g.slug === "api-2");
    expect(entry).toBeDefined();
    expect(entry?.mediaCount).toBe(0);
  });

  it("GET /api/galleries/:slug returns 404 for an unknown slug", async () => {
    const res = await fetch(`${baseUrl}/api/galleries/does-not-exist`);
    expect(res.status).toBe(404);
  });

  it("POST /api/galleries/:slug/import accepts a multipart upload and appends media", async () => {
    await createGallery("api-3", "API 3");
    const form = new FormData();
    form.append("file", await fixtureBlob("square.jpg"), "square.jpg");
    const res = await fetch(`${baseUrl}/api/galleries/api-3/import`, { method: "POST", body: form });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { added: unknown[]; errors: unknown[] };
    expect(body.added).toHaveLength(1);
    expect(body.errors).toEqual([]);

    const galleryRes = await fetch(`${baseUrl}/api/galleries/api-3`);
    const gallery = (await galleryRes.json()) as { media: unknown[] };
    expect(gallery.media).toHaveLength(1);
  });

  it("POST /api/galleries/:slug/import reports per-file errors for corrupt uploads", async () => {
    await createGallery("api-corrupt", "Corrupt");
    const form = new FormData();
    form.append("file", await fixtureBlob("corrupt.jpg"), "corrupt.jpg");
    form.append("file", await fixtureBlob("tiny.jpg"), "tiny.jpg");
    const res = await fetch(`${baseUrl}/api/galleries/api-corrupt/import`, { method: "POST", body: form });
    const body = (await res.json()) as { added: unknown[]; errors: Array<{ filename: string }> };
    expect(body.added).toHaveLength(1);
    expect(body.errors).toHaveLength(1);
    expect(body.errors[0]?.filename).toBe("corrupt.jpg");
  });

  it("PATCH /api/galleries/:slug reorders media, sets captions, and updates settings", async () => {
    await createGallery("api-4", "API 4");
    const form = new FormData();
    form.append("file", await fixtureBlob("square.jpg"), "square.jpg");
    form.append("file", await fixtureBlob("landscape.jpg"), "landscape.jpg");
    await fetch(`${baseUrl}/api/galleries/api-4/import`, { method: "POST", body: form });

    const before = (await (await fetch(`${baseUrl}/api/galleries/api-4`)).json()) as {
      media: Array<{ id: string }>;
    };
    const ids = before.media.map((m) => m.id);
    const reversed = [...ids].reverse();

    const patchRes = await fetch(`${baseUrl}/api/galleries/api-4`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        order: reversed,
        captions: { [ids[0]!]: { en: "Hello" } },
        layout: "justified",
      }),
    });
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()) as {
      media: Array<{ id: string; caption: unknown }>;
      layout: string;
    };
    expect(updated.media.map((m) => m.id)).toEqual(reversed);
    expect(updated.media.find((m) => m.id === ids[0])?.caption).toEqual({ en: "Hello" });
    expect(updated.layout).toBe("justified");
  });

  it("PATCH generates an unlistedToken when switching visibility to unlisted", async () => {
    await createGallery("api-unlisted", "Unlisted");
    const res = await fetch(`${baseUrl}/api/galleries/api-unlisted`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visibility: "unlisted" }),
    });
    const body = (await res.json()) as { visibility: string; unlistedToken: string | null };
    expect(body.visibility).toBe("unlisted");
    expect(body.unlistedToken).toMatch(/^[0-9a-f]{16}$/);
  });

  it("PATCH rejects an invalid body with 400", async () => {
    await createGallery("api-invalid", "Invalid");
    const res = await fetch(`${baseUrl}/api/galleries/api-invalid`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ layout: "not-a-real-layout" }),
    });
    expect(res.status).toBe(400);
  });

  it("POST /api/galleries/:slug/rescan reports added files without deleting entries", async () => {
    await createGallery("api-5", "API 5");
    const form = new FormData();
    form.append("file", await fixtureBlob("square.jpg"), "square.jpg");
    await fetch(`${baseUrl}/api/galleries/api-5/import`, { method: "POST", body: form });

    const res = await fetch(`${baseUrl}/api/galleries/api-5/rescan`, { method: "POST" });
    const body = (await res.json()) as { added: string[]; missing: string[]; unchanged: string[] };
    expect(body.added).toEqual([]);
    expect(body.unchanged).toHaveLength(1);
  });

  it("DELETE /api/galleries/:slug/media/:id removes only the metadata entry", async () => {
    await createGallery("api-6", "API 6");
    const form = new FormData();
    form.append("file", await fixtureBlob("square.jpg"), "square.jpg");
    const importRes = await fetch(`${baseUrl}/api/galleries/api-6/import`, { method: "POST", body: form });
    const { added } = (await importRes.json()) as { added: Array<{ id: string }> };

    const delRes = await fetch(`${baseUrl}/api/galleries/api-6/media/${added[0]!.id}`, { method: "DELETE" });
    expect(delRes.status).toBe(200);

    const gallery = (await (await fetch(`${baseUrl}/api/galleries/api-6`)).json()) as { media: unknown[] };
    expect(gallery.media).toEqual([]);
  });

  it("GET /api/galleries/:slug/validate reports zero-media as a blocking error", async () => {
    await createGallery("api-7", "API 7");
    const res = await fetch(`${baseUrl}/api/galleries/api-7/validate`);
    const body = (await res.json()) as { errors: string[] };
    expect(body.errors.some((e) => e.includes("no media"))).toBe(true);
  });
});
