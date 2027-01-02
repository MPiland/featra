import type { ReactNode } from "react";
import { Button, type TextButtonProps } from "../controls/Button.tsx";

interface HeadButtonProps extends Omit<TextButtonProps, "children" | "icon" | "size" | "label" | "tip"> {
  icon: ReactNode;
  /** What it is called. */
  words: string;
  /** Its state, shown after the words or the icon. */
  children?: ReactNode;
}

/**
 * A button in a chat's header (STORY-101). With a pane beside the chat there is no room for its words, so it shows its
 * icon and has them as its tooltip (`.head-button` in chat-head.css); its name is the same either way.
 */
export const HeadButton = ({ icon, words, children, className = "", ...button }: HeadButtonProps) => (
  <Button {...button} size="sm" className={`head-button ${className}`.trim()} label={words} tip={words}>
    <span className="head-button-icon">{icon}</span>
    <span className="head-button-words">{words}</span>
    {children}
  </Button>
);
