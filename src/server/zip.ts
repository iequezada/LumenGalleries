import { createWriteStream } from "node:fs";
import archiver from "archiver";

/** Whole-gallery ZIP of an already-populated downloads/ folder. Store mode: JPEGs don't shrink, speed wins. */
export async function buildZip(sourceDir: string, zipPath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const output = createWriteStream(zipPath);
    const archive = archiver("zip", { store: true });

    output.on("close", () => resolve(archive.pointer()));
    archive.on("error", (err) => reject(err));
    archive.pipe(output);
    // filenames are already "NNN-name.jpg" so directory listing order == gallery order
    archive.directory(sourceDir, false);
    void archive.finalize();
  });
}
