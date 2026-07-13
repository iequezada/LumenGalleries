export interface Point {
  x: number;
  y: number;
}

/** Clamp pan so a zoomed image never reveals empty space beyond its own edges. */
export function clampPan(
  tx: number,
  ty: number,
  scale: number,
  containerWidth: number,
  containerHeight: number,
): { tx: number; ty: number } {
  const maxX = (containerWidth * (scale - 1)) / 2;
  const maxY = (containerHeight * (scale - 1)) / 2;
  return {
    tx: Math.min(maxX, Math.max(-maxX, tx)),
    ty: Math.min(maxY, Math.max(-maxY, ty)),
  };
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
