import { describe, expect, it } from "vitest";
import { computeMasonry, type MasonryItem, type MasonrySettings } from "@shared/layout/masonry.js";

const settings: MasonrySettings = { gapPx: 6, masonryTargetColumnPx: 340, masonryMaxColumns: 5 };

function items(n: number): MasonryItem[] {
  return Array.from({ length: n }, (_, i) => ({ id: `m${i}`, width: 1200, height: 800 }));
}

describe("computeMasonry", () => {
  it("clamps columns to masonryMaxColumns on a very wide container", () => {
    const result = computeMasonry(items(3), 5000, settings);
    expect(result.columns).toBe(5);
  });

  it("clamps columns to 1 on a very narrow container", () => {
    const result = computeMasonry(items(3), 200, settings);
    expect(result.columns).toBe(1);
  });

  it("computes column count from floor(containerWidth / targetColumnPx)", () => {
    const result = computeMasonry(items(1), 1024, settings); // floor(1024/340) = 3
    expect(result.columns).toBe(3);
  });

  it("computes span as round((h + gap) / (8 + gap)) from aspect ratio", () => {
    const result = computeMasonry([{ id: "a", width: 1200, height: 800 }], 1024, settings);
    const columns = 3;
    const colW = (1024 - (columns - 1) * settings.gapPx) / columns;
    const h = colW / (1200 / 800);
    const expectedSpan = Math.max(1, Math.round((h + settings.gapPx) / (8 + settings.gapPx)));
    expect(result.spans.get("a")).toBe(expectedSpan);
  });

  it("gives taller (portrait) images a larger span than wider (landscape) images", () => {
    const result = computeMasonry(
      [
        { id: "portrait", width: 800, height: 1200 },
        { id: "landscape", width: 1200, height: 800 },
      ],
      1024,
      settings,
    );
    expect(result.spans.get("portrait")!).toBeGreaterThan(result.spans.get("landscape")!);
  });

  it("is deterministic for the same input", () => {
    const a = computeMasonry(items(10), 1024, settings);
    const b = computeMasonry(items(10), 1024, settings);
    expect([...a.spans.entries()]).toEqual([...b.spans.entries()]);
    expect(a.columns).toBe(b.columns);
  });
});
