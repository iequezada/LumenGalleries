const ROW_HEIGHT_PX = 8;

export interface MasonryItem {
  id: string;
  width: number;
  height: number;
}

export interface MasonrySettings {
  gapPx: number;
  masonryTargetColumnPx: number;
  masonryMaxColumns: number;
}

export interface MasonryResult {
  columns: number;
  columnWidthPx: number;
  spans: Map<string, number>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** CSS Grid row-span packing: grid-auto-rows: 8px, each item spans round((h+gap)/(8+gap)) rows. */
export function computeMasonry(items: MasonryItem[], containerWidth: number, settings: MasonrySettings): MasonryResult {
  const gap = settings.gapPx;
  const columns = clamp(Math.floor(containerWidth / settings.masonryTargetColumnPx), 1, settings.masonryMaxColumns);
  const columnWidthPx = (containerWidth - (columns - 1) * gap) / columns;

  const spans = new Map<string, number>();
  for (const item of items) {
    const aspectRatio = item.width / item.height;
    const h = columnWidthPx / aspectRatio;
    const span = Math.max(1, Math.round((h + gap) / (ROW_HEIGHT_PX + gap)));
    spans.set(item.id, span);
  }

  return { columns, columnWidthPx, spans };
}
