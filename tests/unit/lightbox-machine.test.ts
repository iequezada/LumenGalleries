import { describe, expect, it } from "vitest";
import { initialLightboxState, transition, type LightboxState } from "../../src/viewer/lightbox/machine.js";

function viewing(overrides: Partial<LightboxState> = {}): LightboxState {
  return { ...initialLightboxState(5), mode: "VIEWING", index: 2, ...overrides };
}

describe("lightbox transition", () => {
  it("ACTIVATE opens from CLOSED into OPENING at the given index", () => {
    const result = transition(initialLightboxState(5), { type: "ACTIVATE", index: 3 });
    expect(result.mode).toBe("OPENING");
    expect(result.index).toBe(3);
  });

  it("ACTIVATE is a no-op when not CLOSED", () => {
    const state = viewing();
    expect(transition(state, { type: "ACTIVATE", index: 0 })).toEqual(state);
  });

  it("OPEN_ANIMATION_END moves OPENING -> VIEWING", () => {
    const state = transition(initialLightboxState(5), { type: "ACTIVATE", index: 0 });
    expect(transition(state, { type: "OPEN_ANIMATION_END" }).mode).toBe("VIEWING");
  });

  it("NAVIGATE moves to the target index and resets zoom", () => {
    const result = transition(viewing({ scale: 2.5, tx: 10, ty: 5 }), { type: "NAVIGATE", index: 4 });
    expect(result.index).toBe(4);
    expect(result.scale).toBe(1);
    expect(result.tx).toBe(0);
  });

  it("horizontal swipe: committed release navigates in the swipe direction", () => {
    let state = transition(viewing(), { type: "SWIPE_START" });
    expect(state.mode).toBe("SWIPING");
    state = transition(state, { type: "SWIPE_END", committed: true, direction: 1 });
    expect(state.mode).toBe("VIEWING");
    expect(state.index).toBe(3);
  });

  it("horizontal swipe: uncommitted release springs back without navigating", () => {
    let state = transition(viewing(), { type: "SWIPE_START" });
    state = transition(state, { type: "SWIPE_END", committed: false, direction: 1 });
    expect(state.mode).toBe("VIEWING");
    expect(state.index).toBe(2);
  });

  it("SWIPE_START is refused when already zoomed (the only zoom/swipe conflict rule)", () => {
    const state = viewing({ scale: 2 });
    expect(transition(state, { type: "SWIPE_START" }).mode).toBe("VIEWING");
  });

  it("ZOOM_TOGGLE from VIEWING enters ZOOMED at 2.5x", () => {
    const result = transition(viewing(), { type: "ZOOM_TOGGLE" });
    expect(result.mode).toBe("ZOOMED");
    expect(result.scale).toBe(2.5);
  });

  it("ZOOM_TOGGLE from ZOOMED returns to VIEWING at scale 1", () => {
    const result = transition(viewing({ mode: "ZOOMED", scale: 2.5 }), { type: "ZOOM_TOGGLE" });
    expect(result.mode).toBe("VIEWING");
    expect(result.scale).toBe(1);
  });

  it("PINCH below 1.05 snaps back to VIEWING", () => {
    const result = transition(viewing({ mode: "ZOOMED", scale: 2 }), { type: "PINCH", scale: 1.02 });
    expect(result.mode).toBe("VIEWING");
    expect(result.scale).toBe(1);
  });

  it("PAN_START only works from ZOOMED with scale>1", () => {
    expect(transition(viewing({ mode: "ZOOMED", scale: 2 }), { type: "PAN_START" }).mode).toBe("PANNING");
    expect(transition(viewing(), { type: "PAN_START" }).mode).toBe("VIEWING");
  });

  it("PAN_END returns PANNING to ZOOMED", () => {
    const result = transition(viewing({ mode: "PANNING", scale: 2 }), { type: "PAN_END" });
    expect(result.mode).toBe("ZOOMED");
  });

  it("TAP_IMAGE toggles uiHidden while VIEWING", () => {
    const result = transition(viewing({ uiHidden: false }), { type: "TAP_IMAGE" });
    expect(result.uiHidden).toBe(true);
  });

  it("Esc while ZOOMED unzooms first instead of closing", () => {
    const result = transition(viewing({ mode: "ZOOMED", scale: 2.5 }), { type: "ESCAPE" });
    expect(result.mode).toBe("VIEWING");
    expect(result.scale).toBe(1);
  });

  it("Esc while VIEWING (scale=1) starts closing", () => {
    const result = transition(viewing(), { type: "ESCAPE" });
    expect(result.mode).toBe("CLOSING");
  });

  it("browser Back follows the same path as Esc", () => {
    expect(transition(viewing(), { type: "BACK" }).mode).toBe("CLOSING");
  });

  it("CLOSE_ANIMATION_END resets to the initial CLOSED state", () => {
    const result = transition(viewing({ mode: "CLOSING" }), { type: "CLOSE_ANIMATION_END" });
    expect(result.mode).toBe("CLOSED");
    expect(result.index).toBe(0);
  });

  it("TOGGLE_FILMSTRIP flips the flag without changing mode", () => {
    const result = transition(viewing({ filmstripCollapsed: false }), { type: "TOGGLE_FILMSTRIP" });
    expect(result.filmstripCollapsed).toBe(true);
    expect(result.mode).toBe("VIEWING");
  });

  it("FULLSCREEN_CHANGED records the actual browser outcome", () => {
    const result = transition(viewing(), { type: "FULLSCREEN_CHANGED", isFullscreen: true });
    expect(result.isFullscreen).toBe(true);
  });

  it("RESIZE re-centers pan while zoomed but is a no-op while just viewing", () => {
    expect(transition(viewing({ mode: "ZOOMED", scale: 2, tx: 30, ty: 10 }), { type: "RESIZE" }).tx).toBe(0);
    expect(transition(viewing(), { type: "RESIZE" })).toEqual(viewing());
  });

  it("clamps NAVIGATE to the valid index range", () => {
    expect(transition(viewing(), { type: "NAVIGATE", index: 99 }).index).toBe(4);
    expect(transition(viewing(), { type: "NAVIGATE", index: -5 }).index).toBe(0);
  });
});
