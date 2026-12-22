/** The shell's landmarks as tests find them, and the sidebar's state; re-exported by harness.tsx. */
import { screen, within } from "@testing-library/react";
import { DEFAULT_UI_STATE, WORK_COPY, type UiState } from "../src/bridge.ts";
export const titleBar = () => screen.getByRole("banner");
export const viewTitle = () => screen.getByRole("heading", { level: 1 });
/** A region once it isn't busy. */
const findRegion = (name: string) => screen.findByRole("region", { name, busy: false });
/**
 * The Work list once its cards are in. It shows, busy, while they load, and its rows come with them (BUG-49): find it
 * with this before looking up a row with getBy, which doesn't wait.
 */
export const findWorkList = () => findRegion(WORK_COPY.region);
/** A card's pane, a feature's review and a chat, each once its first update is in: busy until then, as the list is (BUG-85). */
export const findCard = (name: string | RegExp) => screen.findByRole("complementary", { name, busy: false });
export const findReview = findRegion;
export const findChat = findRegion;
export const sidebar = () => document.getElementById("sidebar") as HTMLElement;
/** jsdom has no `inert` property; Chromium's behaviour is proved in e2e. */
export const isCollapsed = () => sidebar().hasAttribute("inert");
export const toggle = () => within(titleBar()).getByRole("button", { name: "Toggle sidebar" });
export const collapsedState = (sidebarCollapsed: boolean): UiState => ({ ...DEFAULT_UI_STATE, sidebarCollapsed });
/** The sidebar's views. Artifacts and Plugins are hidden until they're built (STORY-80). */
export const ENTRIES = ["Work", "Inbox", "Settings"];
