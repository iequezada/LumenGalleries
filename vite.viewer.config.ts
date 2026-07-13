import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(__dirname, "src/viewer"),
  base: "./",
  resolve: {
    alias: {
      "@shared": resolve(__dirname, "src/shared"),
    },
  },
  build: {
    outDir: resolve(__dirname, "dist/viewer"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, "src/viewer/main.ts"),
      output: {
        entryFileNames: "assets/viewer.js",
        chunkFileNames: "assets/lightbox-[hash].js",
        assetFileNames: (asset) => (asset.name?.endsWith(".css") ? "assets/viewer.css" : "assets/[name][extname]"),
      },
    },
  },
});
