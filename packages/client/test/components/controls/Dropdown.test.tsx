import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DROPDOWN_COPY, Dropdown } from "../../../src/components/controls/Dropdown.tsx";
import { TYPEAHEAD_MS } from "../../../src/components/controls/dropdown-keys.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const OPTIONS = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
  { value: "c", label: "Gamma" },
];

function Picker({ onEscapeBehind }: { onEscapeBehind?: () => void }) {
  const [value, setValue] = useState("b");
  return (
    <div role="presentation" onKeyDown={(e) => e.key === "Escape" && onEscapeBehind?.()}>
      <Dropdown name="Letter" value={value} options={OPTIONS} onChange={setValue} />
      <button type="button">outside</button>
    </div>
  );
}

const button = () => screen.getByRole("button", { name: /^Letter: / });
const options = () => within(screen.getByRole("listbox", { name: "Letter" })).getAllByRole("option");
const active = () =>
  document.getElementById(screen.getByRole("listbox").getAttribute("aria-activedescendant")!)!.textContent;

describe("Dropdown", () => {
  it("shows its name and the chosen label; clicking opens a list box with the choice selected and focused", async () => {
    const user = userEvent.setup();
    render(<Picker />);
    expect(button().textContent).toBe("Letter: Beta");
    expect(button().getAttribute("aria-haspopup")).toBe("listbox");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    await user.click(button());
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(button().getAttribute("aria-controls")).toBe(screen.getByRole("listbox").id);
    expect(options().map((o) => [o.textContent, o.getAttribute("aria-selected")])).toEqual([
      ["Alpha", "false"],
      ["Beta", "true"],
      ["Gamma", "false"],
    ]);
    expect(document.activeElement).toBe(screen.getByRole("listbox"));
    expect(active()).toBe("Beta");
  });

  it("from the keyboard: arrows open and move, Home and End jump, Enter chooses and focus returns", async () => {
    const user = userEvent.setup();
    render(<Picker />);
    button().focus();
    await user.keyboard("{ArrowDown}");
    expect(active()).toBe("Beta");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(active()).toBe("Gamma"); // stops at the end
    await user.keyboard("{Home}");
    expect(active()).toBe("Alpha");
    await user.keyboard("{ArrowUp}");
    expect(active()).toBe("Alpha"); // and at the start
    await user.keyboard("{End}{Enter}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(button().textContent).toBe("Letter: Gamma");
    expect(document.activeElement).toBe(button());

    await user.keyboard("{Enter}");
    await user.keyboard("{Home} ");
    expect(button().textContent).toBe("Letter: Alpha");
  });

  it("Escape closes only the list, without choosing, and focus returns to the button", async () => {
    const user = userEvent.setup();
    let behind = 0;
    render(<Picker onEscapeBehind={() => behind++} />);
    await user.click(button());
    await user.keyboard("{ArrowDown}{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(button().textContent).toBe("Letter: Beta");
    expect(document.activeElement).toBe(button());
    expect(behind).toBe(0);
  });

  it("clicking an option chooses it; clicking outside or tabbing away closes the list", async () => {
    const user = userEvent.setup();
    render(<Picker />);
    await user.click(button());
    await user.click(screen.getByRole("option", { name: "Alpha" }));
    expect(button().textContent).toBe("Letter: Alpha");
    expect(screen.queryByRole("listbox")).toBeNull();

    await user.click(button());
    await user.click(screen.getByRole("button", { name: "outside" }));
    expect(screen.queryByRole("listbox")).toBeNull();

    await user.click(button());
    await user.tab();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(button().textContent).toBe("Letter: Alpha");
  });
});

/** A Dropdown as a form's field, under its own label. */
function Field({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState("b");
  return (
    <>
      <label id="place-label" htmlFor="place">
        Place it
      </label>
      <Dropdown
        id="place"
        labelledBy="place-label"
        name="Place it"
        value={value}
        options={OPTIONS}
        onChange={setValue}
        disabled={disabled}
      />
    </>
  );
}

describe("Dropdown: groups, typing, a form's field and off (STORY-78 AC3)", () => {
  const GROUPED = [
    { value: "fit", label: "Fit" },
    { value: "device:Kiosk", label: "Kiosk", group: "Custom" },
    { value: "device:iPhone SE", label: "iPhone SE", group: "Presets" },
    { value: "device:iPad", label: "iPad", group: "Presets" },
  ];

  function Grouped() {
    const [value, setValue] = useState("fit");
    return <Dropdown name="Device" compact value={value} options={GROUPED} onChange={setValue} />;
  }

  it("puts choices under their headings, each heading naming its group", async () => {
    const user = userEvent.setup();
    render(<Grouped />);
    const device = screen.getByRole("button", { name: "Device: Fit" });
    await user.click(device);
    const groups = within(screen.getByRole("listbox", { name: "Device" })).getAllByRole("group");
    expect(
      groups.map(
        (g) =>
          g.getAttribute("aria-labelledby") && document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent,
      ),
    ).toEqual(["Custom", "Presets"]);
    expect(
      within(groups[1]!)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["iPhone SE", "iPad"]);
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(screen.getByRole("button", { name: "Device: iPhone SE" }).getAttribute("data-value")).toBe(
      "device:iPhone SE",
    );
  });

  it("moves to the next choice that starts with a typed letter, round to the start", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const user = userEvent.setup();
    render(<Grouped />);
    await user.click(screen.getByRole("button", { name: "Device: Fit" }));
    await user.keyboard("i");
    expect(active()).toBe("iPhone SE");
    await user.keyboard("I");
    expect(active()).toBe("iPad");
    await user.keyboard("i");
    expect(active()).toBe("iPhone SE");
    await user.keyboard("z");
    expect(active()).toBe("iPhone SE"); // no match: stays
    // Keys typed within half a second make one word (STORY-78 review), so the next letter starts a new one after it.
    vi.advanceTimersByTime(TYPEAHEAD_MS + 1);
    await user.keyboard("k{Enter}");
    expect(screen.getByRole("button", { name: "Device: Kiosk" })).toBeTruthy();
  });

  it("as a form's field, is named by its label and then the choice, and shows only the choice", async () => {
    const user = userEvent.setup();
    render(<Field />);
    const place = screen.getByRole("button", { name: "Place it Beta" });
    expect(place.id).toBe("place");
    expect(place.textContent).toBe("Beta");
    expect(screen.getByLabelText("Place it")).toBe(place);
    expect(place.closest(".dropdown")?.className).toBe("dropdown field");
    place.focus();
    await user.keyboard("{ArrowDown}{End}{Enter}");
    expect(screen.getByRole("button", { name: "Place it Gamma" })).toBe(document.activeElement);
  });

  it("does nothing while off", async () => {
    const user = userEvent.setup();
    render(<Field disabled />);
    const place = screen.getByRole<HTMLButtonElement>("button", { name: "Place it Beta" });
    expect(place.disabled).toBe(true);
    await user.click(place);
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

const DEVICES = [
  { value: "fit", label: "Fit" },
  { value: "ipad", label: "iPad" },
  { value: "ipad-pro", label: "iPad Pro" },
  { value: "iphone", label: "iPhone SE" },
  { value: "kiosk", label: "Kiosk" },
];

function Devices({ initial = "fit", invalid = false }: { initial?: string; invalid?: boolean }) {
  const [value, setValue] = useState(initial);
  return <Dropdown name="Device" value={value} options={DEVICES} onChange={setValue} invalid={invalid} />;
}

const device = () => screen.getByRole("button", { name: /^Device: / });
const deviceOptions = () => within(screen.getByRole("listbox", { name: "Device" })).getAllByRole("option");

/** Puts the button at `top` in a 600px window, with a 200px list. */
function placed(top: number) {
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const list = this.getAttribute("role") === "listbox";
    return { top: list ? 0 : top, bottom: list ? 200 : top + 32, height: list ? 200 : 32 } as DOMRect;
  });
}

describe("Dropdown: typing a word, the keys while closed, and the list's room (STORY-78 review)", () => {
  it("open, joins keys typed within half a second into one word and moves to the choice it starts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const user = userEvent.setup();
    render(<Devices />);
    await user.click(device());
    await user.keyboard("iph");
    expect(active()).toBe("iPhone SE");
    vi.advanceTimersByTime(TYPEAHEAD_MS + 1);
    await user.keyboard("k");
    expect(active()).toBe("Kiosk");
    vi.advanceTimersByTime(TYPEAHEAD_MS + 1);
    await user.keyboard("ipad");
    expect(active()).toBe("iPad");
    await user.keyboard(" p");
    expect(active()).toBe("iPad Pro"); // a space inside a word is part of it, not a choose
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("open, a single letter typed again and again cycles through the choices that start with it", async () => {
    const user = userEvent.setup();
    render(<Devices />);
    await user.click(device());
    await user.keyboard("i");
    expect(active()).toBe("iPad");
    await user.keyboard("i");
    expect(active()).toBe("iPad Pro");
    await user.keyboard("i");
    expect(active()).toBe("iPhone SE");
    await user.keyboard("i");
    expect(active()).toBe("iPad");
  });

  it("closed, typing, Home and End change the value straight away, as a native select does", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const user = userEvent.setup();
    render(<Devices />);
    device().focus();
    await user.keyboard("k");
    expect(device().textContent).toBe("Device: Kiosk");
    vi.advanceTimersByTime(TYPEAHEAD_MS + 1);
    await user.keyboard("iph");
    expect(device().getAttribute("data-value")).toBe("iphone");
    await user.keyboard("{Home}");
    expect(device().textContent).toBe("Device: Fit");
    await user.keyboard("{End}");
    expect(device().textContent).toBe("Device: Kiosk");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(device());
  });

  it("shows Choose… and selects nothing while its value is none of the choices", async () => {
    const user = userEvent.setup();
    render(<Devices initial="gone" />);
    expect(device().textContent).toBe(`Device: ${DROPDOWN_COPY.choose}`);
    expect(device().hasAttribute("data-value")).toBe(false);
    expect(device().hasAttribute("data-empty")).toBe(true);
    await user.click(device());
    expect(deviceOptions().map((o) => o.getAttribute("aria-selected"))).toEqual([
      "false",
      "false",
      "false",
      "false",
      "false",
    ]);
    expect(active()).toBe("Fit");
  });

  it("passes on a wrong value as aria-invalid, and only then", () => {
    render(<Devices invalid />);
    expect(device().getAttribute("aria-invalid")).toBe("true");
    cleanup();
    render(<Devices />);
    expect(device().hasAttribute("aria-invalid")).toBe(false);
  });

  it("gives each option its whole label as a title, for a label cut short", async () => {
    const user = userEvent.setup();
    render(<Devices />);
    await user.click(device());
    expect(deviceOptions().map((o) => o.title)).toEqual(DEVICES.map((d) => d.label));
  });

  it("opens downward with room below, and upward without it", async () => {
    const user = userEvent.setup();
    placed(100);
    render(<Devices />);
    await user.click(device());
    expect(screen.getByRole("listbox").classList.contains("up")).toBe(false);
    cleanup();
    placed(500);
    render(<Devices />);
    await user.click(device());
    expect(screen.getByRole("listbox").classList.contains("up")).toBe(true);
  });
});
