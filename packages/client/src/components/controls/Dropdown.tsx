import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ChoiceDef } from "../../settings.ts";
import { isInside } from "../../utils/dom.ts";
import { ChevronDownIcon } from "../icons.tsx";
import { printable, typeInto, typeaheadMatch, typing, type Typed } from "./dropdown-keys.ts";

/** The button's text while its value is none of the choices. */
export const DROPDOWN_COPY = { choose: "Choose…" } as const;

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
  /** The field's value is wrong (`aria-invalid`): it shows the error state that text fields share. */
  invalid?: boolean;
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
 * End move; typing moves to the choice that starts with what was typed (dropdown-keys.ts); Enter or Space chooses;
 * Escape closes. Focus comes back to the button. While closed, as a native select does, typing, Home and End change
 * the value straight away. The list opens upward when there is no room below it.
 */
export function Dropdown(props: DropdownProps) {
  const { name, value, options, onChange, compact = false, labelledBy, disabled = false, invalid = false } = props;
  const id = useId();
  const buttonId = props.id ?? `${id}-button`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const typed = useRef<Typed | null>(null);
  // -1 while the value is none of the choices: the button then says Choose… and no choice is selected.
  const selected = options.findIndex((o) => o.value === value);
  const chosen = options[selected]?.label ?? DROPDOWN_COPY.choose;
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
  // Measured before paint, so a list that would run off the window's foot opens upward without a jump.
  useLayoutEffect(() => {
    if (!open || !button.current || !list.current) {
      setUp(false);
      return;
    }
    const at = button.current.getBoundingClientRect();
    const below = window.innerHeight - at.bottom;
    setUp(below < list.current.getBoundingClientRect().height + 4 && at.top > below);
  }, [open]);

  const show = () => {
    setActive(Math.max(0, selected));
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
  /** The choice that the typed key, added to what was typed just before, picks from `from`. */
  const typeahead = (key: string, from: number) => {
    typed.current = typeInto(typed.current, key, Date.now());
    return typeaheadMatch(
      options.map((o) => o.label),
      from,
      typed.current.text,
    );
  };
  const pick = (i: number | undefined) => {
    const option = i === undefined ? undefined : options[i];
    if (option && option.value !== value) onChange(option.value);
  };
  const onButtonKey = (e: KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowDown: show,
      ArrowUp: show,
      Home: () => pick(0),
      End: () => pick(options.length - 1),
    };
    const move = printable(e, typing(typed.current, Date.now())) ? () => pick(typeahead(e.key, selected)) : keys[e.key];
    if (!move) return;
    e.preventDefault();
    move();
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
    const types = printable(e, typing(typed.current, Date.now()));
    const move = types
      ? () => {
          const next = typeahead(e.key, active);
          if (next !== undefined) setActive(next);
        }
      : moves[e.key];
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
      title={o.label}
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
        data-empty={selected < 0 || undefined}
        disabled={disabled}
        // A select-only dropdown carries its field's error state, as a native select does (the ARIA combobox pattern).
        // oxlint-disable-next-line jsx-a11y/role-supports-aria-props
        aria-invalid={invalid || undefined}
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
          className={up ? "dropdown-list up" : "dropdown-list"}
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
