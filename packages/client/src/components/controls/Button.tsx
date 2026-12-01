import { createContext, use, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import type { ButtonSize, ButtonVariant } from "../../controls.ts";
import type { Shortcut } from "../../shortcuts.ts";

export { BUTTON_SIZES, BUTTON_VARIANTS, type ButtonSize, type ButtonVariant } from "../../controls.ts";

/** The size a button takes when it doesn't say: md, and sm inside a docked pane (the card, progress and browser panes). */
export const ButtonSizeContext = createContext<ButtonSize>("md");

type Native = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "children" | "aria-label">;

interface Common extends Native {
  variant?: ButtonVariant;
  /** Default: the pane's (ButtonSizeContext). */
  size?: ButtonSize;
  type?: "button" | "submit";
  /** The app shortcut that does the same thing: shown in the tooltip and set as `aria-keyshortcuts`. */
  shortcut?: Shortcut;
  /** Where the tooltip sits when the button is near the window's foot or right edge (tooltip.css). */
  tipAt?: "above" | "end";
  ref?: Ref<HTMLButtonElement>;
}

/** A button with words on it. A tooltip is optional, and shows the shortcut after it when there is one. */
export interface TextButtonProps extends Common {
  children: ReactNode;
  icon?: undefined;
  /** The accessible name, when the words alone don't say enough. */
  label?: string;
  tip?: string;
}

/** A button that only shows an icon: its label is both its accessible name and its tooltip. */
export interface IconButtonProps extends Common {
  icon: ReactNode;
  label: string;
  children?: undefined;
  /** A tooltip other than the label, when the label is longer than a tooltip should be. */
  tip?: string;
}

export type ButtonProps = TextButtonProps | IconButtonProps;

/** The tooltip a button shows: its tip (an icon button's label by default), then its shortcut, two spaces apart. */
export function buttonTip(props: Pick<ButtonProps, "icon" | "label" | "tip" | "shortcut">): string | undefined {
  const tip = props.tip ?? (props.icon === undefined ? undefined : props.label);
  const keys = props.shortcut?.label;
  if (tip && keys) return `${tip}  ${keys}`;
  return tip ?? keys;
}

/** Every button in the app (STORY-78): one look per variant and size, the shared tooltip and the one focus ring. */
export function Button(props: ButtonProps) {
  const inherited = use(ButtonSizeContext);
  const {
    variant = "secondary",
    size = inherited,
    type = "button",
    shortcut,
    tipAt,
    icon,
    label,
    tip: _tip,
    className,
    children,
    ref,
    ...rest
  } = props;
  const classes = ["button", icon === undefined ? "" : "icon", tipAt ? `tip-${tipAt}` : "", className ?? ""];
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={classes.filter(Boolean).join(" ")}
      data-variant={variant}
      data-size={size}
      aria-label={label}
      aria-keyshortcuts={shortcut?.keys}
      data-tip={buttonTip(props)}
    >
      {icon ?? children}
    </button>
  );
}
