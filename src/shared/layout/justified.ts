export interface JustifiedItem {
  id: string;
  width: number;
  height: number;
}

export interface JustifiedSettings {
  gapPx: number;
  justifiedRowHeightPx: number;
}

export interface JustifiedBox {
  id: string;
  width: number;
  height: number;
}

export interface JustifiedRow {
  boxes: JustifiedBox[];
  height: number;
}

export interface JustifiedResult {
  rows: JustifiedRow[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const aspectRatio = (item: JustifiedItem): number => item.width / item.height;

/** Classic greedy row-fill: fill a row until its natural height drops to targetH, then emit it. */
export function computeJustified(
  items: JustifiedItem[],
  containerWidth: number,
  settings: JustifiedSettings,
): JustifiedResult {
  const gap = settings.gapPx;
  let targetH = clamp(settings.justifiedRowHeightPx, 160, 480);
  if (containerWidth < 480) {
    targetH = Math.max(200, targetH * (containerWidth / 480));
  }

  const rows: JustifiedRow[] = [];
  let row: JustifiedItem[] = [];

  for (const item of items) {
    row.push(item);
    const arSum = row.reduce((sum, i) => sum + aspectRatio(i), 0);
    if (arSum * targetH >= containerWidth - (row.length - 1) * gap) {
      rows.push(emitRow(row, containerWidth, gap));
      row = [];
    }
  }
  if (row.length > 0) {
    const arSum = row.reduce((sum, i) => sum + aspectRatio(i), 0);
    // orphan/final row: never stretch above targetH, left-aligned (not forced to fill the width)
    const height = Math.min(targetH, (containerWidth - (row.length - 1) * gap) / arSum);
    rows.push(emitRow(row, containerWidth, gap, height));
  }

  return { rows };
}

function emitRow(row: JustifiedItem[], containerWidth: number, gap: number, forcedHeight?: number): JustifiedRow {
  const arSum = row.reduce((sum, i) => sum + aspectRatio(i), 0);
  const height = forcedHeight ?? (containerWidth - (row.length - 1) * gap) / arSum;
  const boxes: JustifiedBox[] = row.map((item) => ({
    id: item.id,
    width: Math.round(height * aspectRatio(item)),
    height: Math.round(height),
  }));

  if (forcedHeight === undefined) {
    // last item absorbs the rounding remainder so the row sums exactly to containerWidth
    const usedWidth = boxes.reduce((sum, b) => sum + b.width, 0) + (boxes.length - 1) * gap;
    boxes[boxes.length - 1]!.width += containerWidth - usedWidth;
  }

  return { boxes, height: Math.round(height) };
}
