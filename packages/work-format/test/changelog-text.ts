import { CHANGELOG_PREAMBLE } from "../src/changelog.ts";

/** A changelog's text: the standard preamble, then these lines, ending with one newline. Shared by the changelog tests. */
export const changelog = (...lines: string[]): string => [CHANGELOG_PREAMBLE, "", ...lines, ""].join("\n");
