/**
 * STORY-84 AC1, AC5: what the window asks the host to save for files pasted or dropped (attachments-bridge.ts). A file
 * on disk goes by the path the host reads from it; a pasted one by its bytes; one larger than any provider takes by its
 * size and first bytes only, so it can be refused with its reason without being read whole.
 */
import { describe, expect, it } from "vitest";
import { FEATRA_FILE_MAX_BYTES, SNIFF_BYTES } from "@featra/work-format/attachment-files";
import { attachRequests } from "../src/attachments-bridge.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A File that says it is `size` bytes, without holding them: only its start can be read. */
function huge(name: string, size: number): File {
  const file = new File([PNG], name);
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("attachRequests", () => {
  it("asks by path for a dropped file on disk, and by bytes for a pasted one", async () => {
    const dropped = new File(["# A"], "a.md");
    const pasted = new File([PNG], "", { type: "image/png" });
    const requests = await attachRequests([dropped, pasted], (f) => (f === dropped ? "/home/me/a.md" : ""));
    expect(requests).toEqual([
      { name: "a.md", path: "/home/me/a.md" },
      { name: "Pasted image", data: PNG },
    ]);
  });

  it("sends only the size and start of a file larger than any provider takes", async () => {
    const [request] = await attachRequests([huge("big.png", FEATRA_FILE_MAX_BYTES + 1)], () => "");
    expect(request).toEqual({ name: "big.png", bytes: FEATRA_FILE_MAX_BYTES + 1, head: PNG });
    expect(request && "head" in request && request.head.length).toBeLessThanOrEqual(SNIFF_BYTES);
  });
});
