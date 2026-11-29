/**
 * What the Annotate overlay (overlay.ts, STORY-75, ADR 0048) and the main process tell each other: the markers it draws,
 * what it reports, what the main process calls in its world, and the names of that world, its binding and its global.
 */
import type { Rect } from "../rect.ts";
import type { Described } from "./describe.ts";

/** A marker as the main process gives it: its annotation, number, elements (by ref, then selector) or region. */
export interface Marker {
  id: string;
  n: number;
  refs: number[];
  selectors: string[];
  /** The region, in the page's CSS px from the document's top left; null for elements. */
  region: Rect | null;
  /** The page it was made on, without its hash: its region, or its elements found again by selector, show only there. */
  url: string;
  active: boolean;
}

/** What the overlay reports, as JSON. Rects are in the viewport's CSS px. */
export type OverlayMessage =
  | { type: "ready" }
  | { type: "open"; id: string }
  | { type: "pick"; ref: number; add: boolean; element: Described; rect: Rect; viewport: PageViewport }
  | {
      type: "region";
      rect: Rect;
      scroll: { x: number; y: number };
      ref: number | null;
      element: Described | null;
      viewport: PageViewport;
    };

export interface PageViewport {
  width: number;
  height: number;
  dpr: number;
}

/** What the main process calls in the overlay's world. */
export interface OverlayControl {
  mode: (on: boolean) => void;
  sync: (markers: Marker[]) => void;
  node: (ref: number) => Element | null;
  /** Takes the overlay off the page: Annotate is off and no marker is left. */
  remove: () => void;
}

/** The name of the world and of its binding. */
export const OVERLAY_WORLD = "featra-annotate";
export const OVERLAY_BINDING = "__featraAnnotate";
export const OVERLAY_GLOBAL = "__featraOverlay";
