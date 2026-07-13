import { existsSync } from "node:fs";
import { join } from "node:path";
import { isValidSlug } from "../shared/ids.js";
import { ExportValidationError, exportFolderName, exportGallery } from "./exporter.js";
import { buildViewerAssets, servePreview } from "./preview.js";
import { createGallery, listGallerySlugs, readGallery } from "./store.js";
import { startStudio } from "./studio-server.js";

function parseArgs(argv: string[]): { command?: string; positional: string[]; flags: Record<string, string> } {
  const [command, ...rest] = argv;
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = rest[i + 1];
      const hasValue = next !== undefined && !next.startsWith("--");
      flags[key] = hasValue ? rest[++i]! : "true";
    } else {
      positional.push(arg);
    }
  }
  return { command, positional, flags };
}

async function main(): Promise<void> {
  const { command, positional, flags } = parseArgs(process.argv.slice(2));

  switch (command) {
    case "new": {
      const slug = positional[0];
      const title = flags.title;
      if (!slug || !title) {
        console.error('Usage: npm run new -- <slug> --title "Gallery Title"');
        process.exitCode = 1;
        return;
      }
      if (!isValidSlug(slug)) {
        console.error("slug must match [a-z0-9-]{3,60}");
        process.exitCode = 1;
        return;
      }
      const gallery = await createGallery(slug, title);
      console.log(`Created gallery "${gallery.slug}" at galleries/${gallery.slug}/`);
      return;
    }

    case "build": {
      const slug = positional[0];
      const slugs = flags.all === "true" ? await listGallerySlugs() : slug ? [slug] : [];
      if (slugs.length === 0) {
        console.error("Usage: npm run build -- <slug>  OR  npm run build -- --all");
        process.exitCode = 1;
        return;
      }
      await buildViewerAssets();
      for (const s of slugs) {
        try {
          const report = await exportGallery({ slug: s });
          console.log(
            `Built "${s}": ${report.images.processed} processed, ${report.images.fromCache} cached, ` +
              `${report.images.failed.length} failed, ${report.staleRemoved} stale removed (${report.durationMs}ms)`,
          );
          for (const w of report.warnings) console.warn(`  warning: ${w}`);
        } catch (err) {
          if (err instanceof ExportValidationError) {
            console.error(`Validation failed for "${s}":\n${err.errors.map((e) => `  - ${e}`).join("\n")}`);
            process.exitCode = 1;
          } else {
            throw err;
          }
        }
      }
      return;
    }

    case "preview": {
      const slug = positional[0];
      if (!slug) {
        console.error("Usage: npm run preview -- <slug> [--nested]");
        process.exitCode = 1;
        return;
      }
      const gallery = await readGallery(slug);
      const folderName = exportFolderName(gallery);
      const exportDir = join(process.cwd(), "dist", "galleries", folderName);
      if (!existsSync(exportDir)) {
        console.error(`No export found for "${slug}". Run "npm run build -- ${slug}" first.`);
        process.exitCode = 1;
        return;
      }
      const basePath = flags.nested === "true" ? `/deep/nested/path/${folderName}/` : "/";
      servePreview(exportDir, basePath, 4173);
      return;
    }

    case "studio":
      await startStudio();
      return;

    default:
      console.error(`Unknown command "${command ?? ""}". Expected one of: new, studio, build, preview.`);
      process.exitCode = 1;
  }
}

await main();
