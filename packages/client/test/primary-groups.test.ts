/** STORY-78 AC2 review: the one-primary check reads each primary's own group, and catches what a file scan missed. */
import { describe, expect, it } from "vitest";
import { primaries, primaryProblems } from "./primary-groups.ts";

const at = (file: string, text: string) => ({ file, text });

describe("primaryProblems", () => {
  it("finds a primary with no group, and one that has its group", () => {
    const loose = at(
      "Loose.tsx",
      `export function Loose() { return <div><Button variant="primary">Go</Button></div>; }`,
    );
    const held = at(
      "Held.tsx",
      `export function Held() { return <div data-actions="form"><Button variant="primary">Go</Button></div>; }`,
    );
    expect(primaryProblems([loose])).toEqual(["a primary in no group: Loose.tsx:1"]);
    expect(primaryProblems([held])).toEqual([]);
  });

  it("finds two primaries in one group even when the file has another group too", () => {
    const text = `export function Two() {
  return <div>
    <span data-actions="a"><Button variant="primary">A</Button></span>
    <span data-actions="b"><Button variant="primary">B</Button><Button variant='primary'>C</Button></span>
  </div>;
}`;
    expect(primaryProblems([at("Two.tsx", text)])).toEqual([
      expect.stringMatching(/^two primaries in one group .*: lines 4 and 4$/),
    ]);
  });

  it("allows two primaries on the two sides of one condition, which never show together", () => {
    const either = `export function Either({ x }) {
  return <div data-actions="a">{x ? <Button variant="primary">A</Button> : <Button variant="primary">B</Button>}</div>;
}`;
    const andNot = `export function AndNot({ x }) {
  return <div data-actions="a">{x && <Button variant="primary">A</Button>}<Button variant={x ? "secondary" : "primary"}>B</Button></div>;
}`;
    expect(primaryProblems([at("Either.tsx", either), at("AndNot.tsx", andNot)])).toEqual([]);
  });

  it("counts a variant worked out at run time as a primary", () => {
    const text = `export function Computed({ v }) {
  return <div data-actions="a"><Button variant="primary">A</Button><Button variant={v ?? "primary"}>B</Button></div>;
}`;
    expect(primaryProblems([at("Computed.tsx", text)])).toEqual([expect.stringMatching(/lines 2 and 2$/)]);
  });

  it("follows a component drawn as a primary into its callers' groups, with the prop its variant turns on", () => {
    const accept = at("Accept.tsx", `export function Accept() { return <Button variant="primary">Accept</Button>; }`);
    const merge = at(
      "Merge.tsx",
      `export function Merge({ beside }) { return <Button variant={beside ? "secondary" : "primary"}>Merge</Button>; }`,
    );
    const row = (body: string) =>
      at("Row.tsx", `export function Row({ s }) { return <span data-actions="row">${body}</span>; }`);
    const paired = row(`{s.awaiting && <Accept />}<Merge beside={s.awaiting} />`);
    const alone = row(`<Accept /><Merge />`);
    expect(primaryProblems([accept, merge, paired])).toEqual([]);
    expect(primaryProblems([accept, merge, alone])).toEqual([expect.stringMatching(/^two primaries in one group/)]);
    expect(primaryProblems([accept])).toEqual(["a primary in no group: Accept.tsx:1"]);
  });

  it("puts a primary passed in a dialog's actions in the dialog's group", () => {
    const dialog = at(
      "Dialog.tsx",
      `export function Dialog({ actions, children }) { return <div>{children}<div data-actions="dialog">{actions}</div></div>; }`,
    );
    const form = at(
      "Form.tsx",
      `export function Form() { return <Dialog actions={<Button variant="primary">Create</Button>}>x</Dialog>; }`,
    );
    expect(primaries([dialog, form]).map((p) => p.group)).toEqual([`Form.tsx:${form.text.indexOf("<Dialog")}`]);
    expect(primaryProblems([dialog, form])).toEqual([]);
  });
});
