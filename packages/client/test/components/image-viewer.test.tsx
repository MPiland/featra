/**
 * STORY-84: the image viewer is modal. While it is open the app behind it is inert (jsdom keeps the attribute; that
 * Chromium then takes it out of the tab order is the browser's), all but what was already; once it closes the app comes
 * back, before focus returns to the thumbnail that opened it.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import userEvent from "@testing-library/user-event";
import { ImageViewer } from "../../src/components/ImageViewer.tsx";

afterEach(cleanup);

function Thread() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open shot.png
      </button>
      {open && (
        <ImageViewer title="shot.png" src="data:image/png;base64," alt="shot.png" onClose={() => setOpen(false)} />
      )}
    </>
  );
}

describe("ImageViewer", () => {
  it("makes the app behind it inert while open, and gives it back, focus on the thumbnail, once closed", async () => {
    const user = userEvent.setup();
    const { container } = render(<Thread />);
    const already = document.body.appendChild(document.createElement("div"));
    already.setAttribute("inert", "");
    const thumb = screen.getByRole("button", { name: "Open shot.png" });
    await user.click(thumb);
    const viewer = screen.getByRole("dialog", { name: "shot.png" });
    expect(container.hasAttribute("inert")).toBe(true);
    expect(viewer.closest("[inert]")).toBeNull();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(container.hasAttribute("inert")).toBe(false);
    expect(already.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(thumb);
    already.remove();
  });
});
