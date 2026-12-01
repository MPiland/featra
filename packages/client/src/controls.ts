/**
 * The app's one set of controls (STORY-78, ADR 0053), as names: what a Button can be, and the few kinds of control that
 * are raw buttons with a look of their own. Every raw <button> outside Button names its kind in `data-control`.
 */

/**
 * How much a button asks for attention. Primary is the one main action of its group; secondary is any other action;
 * ghost is a quiet tool (the title bar, a row's icon); danger is a risky one (Abandon, Delete, Discard).
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
/** 28 px in rows, the card pane and toolbars; 32 px in dialogs, forms and pages. */
export type ButtonSize = "sm" | "md";

export const BUTTON_VARIANTS: readonly ButtonVariant[] = ["primary", "secondary", "ghost", "danger"];
export const BUTTON_SIZES: readonly ButtonSize[] = ["sm", "md"];

/** The raw buttons that aren't Buttons: each is a control of its own, not an action. */
export const CONTROL_KINDS = [
  "row", // a whole row that opens what it names
  "disclosure", // shows or hides what is under it
  "nav", // a page or a chat in a list
  // goes somewhere: opens a card, a file or a URL. An action that reads quietly in text (Confirm, Reset, Use) is a
  // ghost Button, not a link.
  "link",
  "thumb", // a screenshot
  "chip", // a filter or a stage
  "inline-text", // text that edits in place
  "menuitem",
  "menu", // MenuButton's trigger
  "switch",
  "dropdown", // Dropdown's button
] as const;
export type ControlKind = (typeof CONTROL_KINDS)[number];
