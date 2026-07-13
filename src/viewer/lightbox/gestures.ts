import { distanceBetween, type Point } from "./zoom.js";

export interface GestureHandlers {
  getScale: () => number;
  onSwipeMove: (dx: number, dy: number) => void;
  onSwipeEnd: (dx: number, velocity: number) => void;
  onPanMove: (dx: number, dy: number) => void;
  onPanEnd: () => void;
  onPinch: (scale: number) => void;
  onPinchEnd: (scale: number) => void;
  onZoomToggle: (x: number, y: number) => void;
  onTap: () => void;
}

const SLOP_PX = 10;
const DOUBLE_TAP_MS = 300;

type GestureMode = "idle" | "swipe" | "pan" | "pinch";

/** Disambiguates swipe (scale===1, horizontal) vs pan (scale>1) vs pinch (2 pointers) vs tap/double-tap. */
export function attachGestures(el: HTMLElement, handlers: GestureHandlers): () => void {
  const pointers = new Map<number, Point>();
  let mode: GestureMode = "idle";
  let start: Point = { x: 0, y: 0 };
  let last = { x: 0, y: 0, t: 0 };
  let velocity = 0;
  let pinchStartDistance = 0;
  let pinchStartScale = 1;
  let lastTapTime = -Infinity; // never mistake the very first tap (small performance.now()) for a double-tap
  let moved = false;

  function onPointerDown(e: PointerEvent): void {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = false;
    el.setPointerCapture(e.pointerId);

    if (pointers.size === 2) {
      mode = "pinch";
      const [a, b] = [...pointers.values()] as [Point, Point];
      pinchStartDistance = distanceBetween(a, b) || 1;
      pinchStartScale = handlers.getScale();
    } else if (pointers.size === 1) {
      start = { x: e.clientX, y: e.clientY };
      last = { x: e.clientX, y: e.clientY, t: performance.now() };
      mode = handlers.getScale() > 1 ? "pan" : "idle";
    }
  }

  function onPointerMove(e: PointerEvent): void {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (mode === "pinch" && pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [Point, Point];
      const distance = distanceBetween(a, b);
      handlers.onPinch(pinchStartScale * (distance / pinchStartDistance));
      return;
    }
    if (pointers.size !== 1) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < SLOP_PX) return;
    moved = true;

    if (mode === "pan") {
      handlers.onPanMove(e.clientX - last.x, e.clientY - last.y);
    } else if (mode === "idle" && Math.abs(dx) > Math.abs(dy)) {
      mode = "swipe";
      handlers.onSwipeMove(dx, dy);
    } else if (mode === "swipe") {
      handlers.onSwipeMove(dx, dy);
    }

    const now = performance.now();
    const dt = now - last.t;
    if (dt > 0) velocity = (e.clientX - last.x) / dt;
    last = { x: e.clientX, y: e.clientY, t: now };
  }

  function onPointerUp(e: PointerEvent): void {
    pointers.delete(e.pointerId);

    if (mode === "pinch" && pointers.size < 2) {
      handlers.onPinchEnd(handlers.getScale());
      mode = pointers.size === 1 ? "pan" : "idle";
      return;
    }
    if (mode === "swipe") {
      handlers.onSwipeEnd(last.x - start.x, velocity);
    } else if (mode === "pan") {
      handlers.onPanEnd();
    } else if (!moved) {
      const now = performance.now();
      if (now - lastTapTime < DOUBLE_TAP_MS) {
        lastTapTime = -Infinity;
        handlers.onZoomToggle(e.clientX, e.clientY);
      } else {
        lastTapTime = now;
        setTimeout(() => {
          if (performance.now() - lastTapTime >= DOUBLE_TAP_MS) handlers.onTap();
        }, DOUBLE_TAP_MS);
      }
    }
    if (pointers.size === 0) mode = "idle";
  }

  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerup", onPointerUp);
  el.addEventListener("pointercancel", onPointerUp);

  return () => {
    el.removeEventListener("pointerdown", onPointerDown);
    el.removeEventListener("pointermove", onPointerMove);
    el.removeEventListener("pointerup", onPointerUp);
    el.removeEventListener("pointercancel", onPointerUp);
  };
}
