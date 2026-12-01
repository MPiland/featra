/** STORY-78 AC3 review: a dropdown's typeahead works as a native select's does. */
import { describe, expect, it } from "vitest";
import {
  TYPEAHEAD_MS,
  printable,
  typeInto,
  typeaheadMatch,
  typing,
} from "../../../src/components/controls/dropdown-keys.ts";

const LABELS = ["Fit", "iPad", "iPad Pro", "iPhone SE", "Kiosk"];

describe("typeInto", () => {
  it("adds a key typed within half a second to the word, lower-cased", () => {
    const a = typeInto(null, "i", 1000);
    const b = typeInto(a, "P", 1000 + TYPEAHEAD_MS);
    expect(b).toEqual({ text: "ip", at: 1000 + TYPEAHEAD_MS });
  });

  it("starts a new word once half a second has passed", () => {
    const a = typeInto(null, "i", 1000);
    expect(typeInto(a, "k", 1001 + TYPEAHEAD_MS)).toEqual({ text: "k", at: 1001 + TYPEAHEAD_MS });
  });

  it("knows a key typed now carries on a word only within half a second", () => {
    const a = typeInto(null, "i", 1000);
    expect(typing(null, 1000)).toBe(false);
    expect(typing(a, 1000 + TYPEAHEAD_MS)).toBe(true);
    expect(typing(a, 1001 + TYPEAHEAD_MS)).toBe(false);
  });
});

describe("typeaheadMatch", () => {
  it("matches the start of a label, keeping the choice while each letter added still fits", () => {
    expect(typeaheadMatch(LABELS, 0, "ip")).toBe(1);
    expect(typeaheadMatch(LABELS, 1, "ipa")).toBe(1);
    expect(typeaheadMatch(LABELS, 1, "ipad ")).toBe(2);
    expect(typeaheadMatch(LABELS, 2, "iph")).toBe(3);
  });

  it("cycles through the choices that start with one letter typed again and again, round to the start", () => {
    expect(typeaheadMatch(LABELS, 0, "i")).toBe(1);
    expect(typeaheadMatch(LABELS, 1, "ii")).toBe(2);
    expect(typeaheadMatch(LABELS, 2, "iii")).toBe(3);
    expect(typeaheadMatch(LABELS, 3, "iiii")).toBe(1);
  });

  it("starts from the first choice when none is chosen, and finds nothing for a word no label starts with", () => {
    expect(typeaheadMatch(LABELS, -1, "f")).toBe(0);
    expect(typeaheadMatch(LABELS, -1, "ki")).toBe(4);
    expect(typeaheadMatch(LABELS, 0, "zz")).toBeUndefined();
    expect(typeaheadMatch(LABELS, 0, "ix")).toBeUndefined();
  });
});

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe("printable", () => {
  it("types a character with no Ctrl, Cmd or Alt, and a space only inside a word", () => {
    expect(printable(key("a"), false)).toBe(true);
    expect(printable(key(" "), false)).toBe(false);
    expect(printable(key(" "), true)).toBe(true);
    expect(printable(key("a", { ctrlKey: true }), false)).toBe(false);
    expect(printable(key("a", { metaKey: true }), false)).toBe(false);
    expect(printable(key("a", { altKey: true }), false)).toBe(false);
    expect(printable(key("Home"), false)).toBe(false);
  });
});
