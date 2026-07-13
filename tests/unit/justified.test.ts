import { describe, expect, it } from "vitest";
import { computeJustified, type JustifiedItem, type JustifiedSettings } from "@shared/layout/justified.js";

const settings: JustifiedSettings = { gapPx: 6, justifiedRowHeightPx: 320 };

function square(id: string): JustifiedItem {
  return { id, width: 1000, height: 1000 };
}

describe("computeJustified", () => {
  it("fills a row until the natural height reaches the target, then emits it", () => {
    // 4 square images at containerWidth 1000: cumulative arSum*targetH only clears the
    // remaining-width threshold once the 4th item is added
    const result = computeJustified([square("a"), square("b"), square("c"), square("d")], 1000, settings);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.boxes).toHaveLength(4);
  });

  it("rounds row widths so they sum exactly to the container width (last item absorbs remainder)", () => {
    const result = computeJustified([square("a"), square("b"), square("c"), square("d")], 1000, settings);
    const row = result.rows[0]!;
    const totalWidth = row.boxes.reduce((sum, b) => sum + b.width, 0) + (row.boxes.length - 1) * settings.gapPx;
    expect(totalWidth).toBe(1000);
  });

  it("never stretches the final/orphan row above the target height", () => {
    // only 2 squares: arSum*targetH never reaches the remaining width, so the row never
    // completes mid-loop and falls through to the orphan-row branch
    const result = computeJustified([square("a"), square("b")], 1000, settings);
    const row = result.rows[0]!;
    expect(row.height).toBeLessThanOrEqual(320);
  });

  it("left-aligns the orphan row instead of stretching it to fill the container", () => {
    const result = computeJustified([square("a"), square("b")], 1000, settings);
    const row = result.rows[0]!;
    const totalWidth = row.boxes.reduce((sum, b) => sum + b.width, 0) + (row.boxes.length - 1) * settings.gapPx;
    expect(totalWidth).toBeLessThan(1000);
  });

  it("scales the target row height on narrow viewports with a 200px floor", () => {
    // containerWidth 300 (< 480): targetH scales to max(200, 320 * 300/480) = max(200, 200) = 200
    const result = computeJustified([square("a")], 300, settings);
    expect(result.rows[0]!.height).toBeLessThanOrEqual(200);
  });

  it("is deterministic for the same input", () => {
    const items = [square("a"), square("b"), square("c"), { id: "d", width: 1600, height: 900 }];
    const a = computeJustified(items, 1000, settings);
    const b = computeJustified(items, 1000, settings);
    expect(a).toEqual(b);
  });
});
