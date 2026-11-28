/**
 * Images sent with a chat message (STORY-76, ADR 0049): annotation screenshots, written by the desktop into the app's
 * data folder and sent by path. Only a PNG in that folder is taken. Pure and light, so every package can import it.
 */

/** The folder in the app's data folder that holds images sent with messages, one folder per Send. */
export const ATTACHMENTS_DIR = "attachments";

/** How many images one message takes, and how long a path may be: the window's paths are checked as anything it sends. */
export const ATTACHMENT_LIMITS = { count: 50, path: 1000 } as const;

/**
 * The longest side a sent annotation's screenshot is saved at, its marker included: no more than any agent Featra runs
 * takes in a message (Claude's limit, once a request carries many images, is 2000 px).
 */
export const SCREENSHOT_MAX_SIDE = 2000;

/** The file annotation `n`'s screenshot is saved as, and the draft names it by: unique across the Sends of one draft. */
export const screenshotName = (n: number): string => `annotation-${n}.png`;

/** A path's file name, whichever separator it uses. */
export const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path;
