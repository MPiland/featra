/** The shell's landmarks as tests find them, and the sidebar's state; re-exported by harness.tsx. */
import { screen, within } from "@testing-library/react";
import { DEFAULT_UI_STATE, type UiState } from "../src/bridge.ts";
export const titleBar = () => screen.getByRole("banner");
export const viewTitle = () => screen.getByRole("heading", { level: 1 });
export const sidebar = () => document.getElementById("sidebar") as HTMLElement;
/** jsdom has no `inert` property; Chromium's behaviour is proved in e2e. */
export const isCollapsed = () => sidebar().hasAttribute("inert");
export const toggle = () => within(titleBar()).getByRole("button", { name: "Toggle sidebar" });
export const collapsedState = (sidebarCollapsed: boolean): UiState => ({ ...DEFAULT_UI_STATE, sidebarCollapsed });
/** The sidebar's views. Artifacts and Plugins are hidden until they're built (STORY-80). */
export const ENTRIES = ["Work", "Inbox", "Settings"];
