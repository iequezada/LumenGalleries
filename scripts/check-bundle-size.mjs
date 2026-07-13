#!/usr/bin/env node
// Verifies the §13 JS/CSS budgets against the built viewer bundle.
// Run after `npm run build` (or any command that calls buildViewerAssets): node scripts/check-bundle-size.mjs
import { gzipSync } from "node:zlib";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const ASSETS_DIR = new URL("../dist/viewer/assets/", import.meta.url).pathname;

const BUDGETS_KB = {
  "viewer.js": 60,
  "lightbox-*.js": 40,
  "viewer.css": 16,
};

function matchBudget(filename) {
  if (filename === "viewer.js") return BUDGETS_KB["viewer.js"];
  if (filename === "viewer.css") return BUDGETS_KB["viewer.css"];
  if (/^lightbox-.*\.js$/.test(filename)) return BUDGETS_KB["lightbox-*.js"];
  return null;
}

const files = await readdir(ASSETS_DIR);
let failed = false;

for (const filename of files) {
  const budgetKb = matchBudget(filename);
  if (budgetKb === null) continue;
  const raw = await readFile(join(ASSETS_DIR, filename));
  const gzipKb = gzipSync(raw).length / 1024;
  const ok = gzipKb <= budgetKb;
  if (!ok) failed = true;
  console.log(`${ok ? "OK  " : "FAIL"} ${filename}: ${gzipKb.toFixed(2)} KB gzip (budget ${budgetKb} KB)`);
}

if (failed) {
  console.error("\nBundle size budget exceeded.");
  process.exit(1);
}
console.log("\nAll bundle size budgets met.");
