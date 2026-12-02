/** STORY-78 AC1 and AC5: the one Button, its variants and sizes, and the tooltip and name an icon button has. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUTTON_SIZES,
  BUTTON_VARIANTS,
  Button,
  ButtonSizeContext,
  buttonTip,
} from "../../../src/components/controls/Button.tsx";
import { SendIcon } from "../../../src/components/icons.tsx";
import { shortcutOf } from "../../../src/shortcuts.ts";

afterEach(cleanup);

const only = () => screen.getByRole("button");

describe("Button: variants and sizes (AC1)", () => {
  it("has primary, secondary, ghost and danger, at sm (28px) and md (32px)", () => {
    expect(BUTTON_VARIANTS).toEqual(["primary", "secondary", "ghost", "danger"]);
    expect(BUTTON_SIZES).toEqual(["sm", "md"]);
    for (const variant of BUTTON_VARIANTS) {
      for (const size of BUTTON_SIZES) {
        render(
          <Button variant={variant} size={size}>
            Go
          </Button>,
        );
        expect(only().className).toBe("button");
        expect(only().getAttribute("data-variant")).toBe(variant);
        expect(only().getAttribute("data-size")).toBe(size);
        cleanup();
      }
    }
  });

  it("is a secondary md button of type button when it doesn't say", () => {
    render(<Button>Go</Button>);
    expect(only().getAttribute("data-variant")).toBe("secondary");
    expect(only().getAttribute("data-size")).toBe("md");
    expect(only().getAttribute("type")).toBe("button");
    expect(only().hasAttribute("data-tip")).toBe(false);
  });

  it("takes its pane's size, unless it gives its own", () => {
    render(
      <ButtonSizeContext value="sm">
        <Button>Pane</Button>
        <Button size="md">Own</Button>
      </ButtonSizeContext>,
    );
    expect(screen.getByRole("button", { name: "Pane" }).getAttribute("data-size")).toBe("sm");
    expect(screen.getByRole("button", { name: "Own" }).getAttribute("data-size")).toBe("md");
  });

  it("submits when asked, and keeps an area's own classes after its own", () => {
    render(
      <Button type="submit" className="composer-send" tipAt="above">
        Send
      </Button>,
    );
    expect(only().getAttribute("type")).toBe("submit");
    expect(only().className).toBe("button tip-above composer-send");
  });
});

describe("Button: names and tooltips (AC5)", () => {
  it("an icon button is named by its label, which is its tooltip, and shows no text", () => {
    render(<Button variant="ghost" icon={<SendIcon />} label="Send" />);
    const button = screen.getByRole("button", { name: "Send" });
    expect(button.className).toBe("button icon");
    expect(button.getAttribute("data-tip")).toBe("Send");
    expect(button.textContent).toBe("");
  });

  it("an icon button can show a shorter tooltip than its name", () => {
    render(<Button variant="ghost" icon={<SendIcon />} label="Open the progress of FEAT-2" tip="Progress" />);
    expect(screen.getByRole("button", { name: "Open the progress of FEAT-2" }).getAttribute("data-tip")).toBe(
      "Progress",
    );
  });

  it("shows its shortcut after its tooltip, and names the keys for assistive tech", () => {
    render(
      <Button
        variant="ghost"
        icon={<SendIcon />}
        label="Toggle sidebar"
        shortcut={shortcutOf("toggleSidebar", "win32")}
      />,
    );
    const button = screen.getByRole("button", { name: "Toggle sidebar" });
    expect(button.getAttribute("data-tip")).toBe("Toggle sidebar  Ctrl+B");
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Control+B");
  });

  it("a text button with a shortcut and no tooltip shows the keys alone; its label names it", () => {
    render(
      <Button label="New chat in featra" shortcut={shortcutOf("newChat", "darwin")}>
        New chat
      </Button>,
    );
    const button = screen.getByRole("button", { name: "New chat in featra" });
    expect(button.getAttribute("data-tip")).toBe("⌘N");
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Meta+N");
  });

  it("puts the tooltip together from tip, label and shortcut", () => {
    const keys = { label: "Ctrl+B", keys: "Control+B" };
    expect(buttonTip({ icon: "x", label: "Menu" })).toBe("Menu");
    expect(buttonTip({ icon: "x", label: "Menu", tip: "More" })).toBe("More");
    expect(buttonTip({ label: "Menu" })).toBeUndefined();
    expect(buttonTip({ tip: "Hold", shortcut: keys })).toBe("Hold  Ctrl+B");
    expect(buttonTip({ shortcut: keys })).toBe("Ctrl+B");
  });
});
