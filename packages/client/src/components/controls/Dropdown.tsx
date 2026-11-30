import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { ChoiceDef } from "../../settings.ts";
import { isInside } from "../../utils/dom.ts";
import { ChevronDownIcon } from "../icons.tsx";

/** A choice, and the heading it sits under in the list, if any (Custom, Presets). */
export interface DropdownOption extends ChoiceDef<string> {
  group?: string;
}

export interface DropdownProps {
  /** Shown on the button before the chosen label ("Project: featra"), and the list's name. */
  name: string;
  value: string;
  options: readonly DropdownOption[];
  onChange: (value: string) => void;
  /**
   * A property's value beside its own label (the card pane, STORY-62): the button shows only the chosen label, quietly,
   * and keeps "Name: label" as its name.
   */
  compact?: boolean;
  /**
   * A form's field under its own visible label (STORY-78): the id of that label. The button shows only the chosen
   * label, framed like a text field, and its name is the label's then the chosen one's.
   */
  labelledBy?: string;
  /** The button's id, for a `<label htmlFor>`. */
  id?: string;
  disabled?: boolean;
}

/** Consecutive options under the same heading. */
function sections(options: readonly DropdownOption[]) {
  const out: { group: string | undefined; items: { option: DropdownOption; index: number }[] }[] = [];
  options.forEach((option, index) => {
    const last = out.at(-1);
    if (last && last.group === option.group) last.items.push({ option, index });
    else out.push({ group: option.group, items: [{ option, index }] });
  });
  return out;
}

/**
 * The app's own dropdown: a button that opens a list box. Enter, Space or the arrows open it; the arrows, Home and
 * End move; typing a letter moves to the next choice that starts with it; Enter or Space chooses; Escape closes.
 * Focus comes back to the button.
 */
export function Dropdown(props: DropdownProps) {
  const { name, value, options, onChange, compact = false, labelledBy, disabled = false } = props;
  const id = useId();
  const buttonId = props.id ?? `${id}-button`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const selected = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const chosen = options[selected]?.label ?? "";
  const field = labelledBy !== undefined;

  useEffect(() => {
    if (!open) return undefined;
    list.current?.focus();
    const outside = (e: MouseEvent) => {
      if (!isInside(e.target, wrap.current)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${id}-opt-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, active, id]);

  const show = () => {
    setActive(selected);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const choose = (i: number) => {
    const option = options[i];
    if (option) onChange(option.value);
    close();
  };
  /** The next choice after the active one whose label starts with `key`, round to the start. */
  const typeahead = (key: string) => {
    const order = options.map((_, i) => (active + 1 + i) % options.length);
    const next = order.find((i) => options[i]?.label.toLowerCase().startsWith(key.toLowerCase()));
    if (next !== undefined) setActive(next);
  };
  const onButtonKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      show();
    }
  };
  const onListKey = (e: KeyboardEvent) => {
    const last = options.length - 1;
    const moves: Record<string, () => void> = {
      ArrowDown: () => setActive((i) => Math.min(last, i + 1)),
      ArrowUp: () => setActive((i) => Math.max(0, i - 1)),
      Home: () => setActive(0),
      End: () => setActive(last),
      Enter: () => choose(active),
      " ": () => choose(active),
      Escape: close,
    };
    if (e.key === "Tab") return setOpen(false);
    const printable = e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey;
    const move = printable ? () => typeahead(e.key) : moves[e.key];
    if (!move) return;
    e.preventDefault();
    e.stopPropagation(); // Escape here closes the list, not anything behind it
    move();
  };

  const option = ({ option: o, index: i }: { option: DropdownOption; index: number }) => (
    // The list box owns the keyboard (aria-activedescendant), so an option needs only the click.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
    <li
      key={o.value}
      id={`${id}-opt-${i}`}
      role="option"
      data-value={o.value}
      aria-selected={i === selected}
      className={i === active ? "active" : undefined}
      onMouseEnter={() => setActive(i)}
      onClick={() => choose(i)}
    >
      {o.label}
    </li>
  );

  return (
    <div className={["dropdown", compact ? "compact" : "", field ? "field" : ""].filter(Boolean).join(" ")} ref={wrap}>
      <button
        ref={button}
        id={buttonId}
        type="button"
        className="dropdown-button"
        data-control="dropdown"
        data-value={options[selected]?.value}
        disabled={disabled}
        aria-label={compact ? `${name}: ${chosen}` : undefined}
        aria-labelledby={field ? `${labelledBy} ${id}-value` : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={onButtonKey}
      >
        {compact || field ? (
          <span className="dropdown-value" id={`${id}-value`}>
            {chosen}
          </span>
        ) : (
          `${name}: ${chosen}`
        )}
        <ChevronDownIcon />
      </button>
      {open && (
        <ul
          ref={list}
          id={`${id}-list`}
          className="dropdown-list"
          role="listbox"
          aria-label={name}
          tabIndex={-1}
          aria-activedescendant={`${id}-opt-${active}`}
          onKeyDown={onListKey}
        >
          {sections(options).map((s, n) =>
            s.group === undefined ? (
              s.items.map(option)
            ) : (
              <li key={`group-${s.group}`} role="presentation">
                <ul className="dropdown-group" role="group" aria-labelledby={`${id}-group-${n}`}>
                  <li id={`${id}-group-${n}`} role="presentation" className="dropdown-group-label">
                    {s.group}
                  </li>
                  {s.items.map(option)}
                </ul>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
