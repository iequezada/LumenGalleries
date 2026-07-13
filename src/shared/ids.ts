import { createHash, randomBytes } from "node:crypto";

export const SLUG_REGEX = /^[a-z0-9-]{3,60}$/;
export const MEDIA_ID_REGEX = /^m[0-9a-f]{12}(-\d+)?$/;
export const GALLERY_ID_REGEX = /^g[0-9a-f]{12}$/;
export const UNLISTED_TOKEN_REGEX = /^[0-9a-f]{16}$/;

export function isValidSlug(slug: string): boolean {
  return SLUG_REGEX.test(slug);
}

export function newGalleryId(): string {
  return `g${randomBytes(6).toString("hex")}`;
}

export function newUnlistedToken(): string {
  return randomBytes(8).toString("hex");
}

/** "m" + first 12 hex chars of SHA-256(fileBytes) */
export function mediaIdFromHash(fileBytes: Uint8Array): string {
  const hash = createHash("sha256").update(fileBytes).digest("hex");
  return `m${hash.slice(0, 12)}`;
}

/** Appends -2, -3, ... when baseId collides with an existing id. */
export function dedupeId(baseId: string, existingIds: ReadonlySet<string>): string {
  if (!existingIds.has(baseId)) return baseId;
  let n = 2;
  while (existingIds.has(`${baseId}-${n}`)) n++;
  return `${baseId}-${n}`;
}

/** NFC-normalize -> strip extension -> [_-.]+ -> space -> collapse whitespace -> trim */
export function cleanFilename(filename: string): string {
  return filename
    .normalize("NFC")
    .replace(/\.[^./]+$/, "")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "NNN-<clean, spaces to dashes, lowercased, non [a-z0-9-] stripped>.jpg" with -2/-3 on collision */
export function downloadFilename(
  order: number,
  cleanedName: string,
  existingNames: ReadonlySet<string>,
): string {
  const nnn = String(order).padStart(3, "0");
  const slug = cleanedName
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
  const base = `${nnn}-${slug}`;
  let candidate = `${base}.jpg`;
  let n = 2;
  while (existingNames.has(candidate)) {
    candidate = `${base}-${n}.jpg`;
    n++;
  }
  return candidate;
}
