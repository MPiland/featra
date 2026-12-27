/** The shell's landmarks as tests find them, and the sidebar's state; re-exported by harness.tsx. */
import { screen, waitFor, within } from "@testing-library/react";
import { UAT_COPY } from "@featra/work-format/uat";
import { DEFAULT_UI_STATE, WORK_COPY, type UiState } from "../src/bridge.ts";
import { CHAT_COPY } from "../src/chats.ts";
export const titleBar = () => screen.getByRole("banner");
export const viewTitle = () => screen.getByRole("heading", { level: 1 });
/** A region once it isn't busy. */
const findRegion = (name: string) => screen.findByRole("region", { name, busy: false });
/**
 * The Work list once its cards are in. It shows, busy, while they load, and its rows come with them (BUG-49): find it
 * with this before looking up a row with getBy, which doesn't wait.
 */
export const findWorkList = () => findRegion(WORK_COPY.region);
/** A card's pane and a feature's review, each once its first update is in: busy until then, as the list is (BUG-85). */
export const findCard = (name: string | RegExp) => screen.findByRole("complementary", { name, busy: false });
export const findReview = findRegion;
/** A chat once its first update is in: only its transcript is busy until then (BUG-89). */
export const findChat = (name: string) =>
  waitFor(() => {
    const chat = screen.getByRole("region", { name });
    within(chat).getByRole("log", { name: CHAT_COPY.transcript, busy: false });
    return chat;
  });
/**
 * The sidebar's UAT entry, in a project with UAT on. The Work list brings it, and the app and its chats share one watch
 * of the list, so once it shows, a chat has what the list says too: wait for it before saying a button isn't there.
 */
export const findUatEntry = () => within(sidebar()).findByRole("button", { name: UAT_COPY.view });
export const sidebar = () => document.getElementById("sidebar") as HTMLElement;
/** jsdom has no `inert` property; Chromium's behaviour is proved in e2e. */
export const isCollapsed = () => sidebar().hasAttribute("inert");
export const toggle = () => within(titleBar()).getByRole("button", { name: "Toggle sidebar" });
export const collapsedState = (sidebarCollapsed: boolean): UiState => ({ ...DEFAULT_UI_STATE, sidebarCollapsed });
/** The sidebar's views. Artifacts and Plugins are hidden until they're built (STORY-80). */
export const ENTRIES = ["Work", "Inbox", "Settings"];
