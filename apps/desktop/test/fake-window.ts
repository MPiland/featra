import { EventEmitter } from "node:events";
import type { ManagedWindow } from "../src/lifecycle.ts";

/** Fakes only the OS window: records what the lifecycle asks of it. */
export class FakeWindow extends EventEmitter implements ManagedWindow {
  visible = true;
  minimized = false;
  focused = false;
  destroyed = false;
  /** The calls the lifecycle made, in order. */
  calls: string[] = [];
  hide() {
    this.calls.push("hide");
    this.visible = false;
    this.focused = false;
  }
  show() {
    this.calls.push("show");
    this.visible = true;
  }
  focus() {
    this.calls.push("focus");
    this.focused = true;
  }
  restore() {
    this.calls.push("restore");
    this.minimized = false;
  }
  close() {
    this.calls.push("close");
    this.tryClose();
  }
  isMinimized() {
    return this.minimized;
  }
  isVisible() {
    return this.visible;
  }
  isDestroyed() {
    return this.destroyed;
  }
  /** What the OS does on the close button or Alt+F4: emit `close`, then close unless a listener prevented it. */
  tryClose(): "closed" | "kept" {
    let prevented = false;
    this.emit("close", { preventDefault: () => (prevented = true) });
    if (!prevented) {
      this.visible = false;
      this.destroyed = true;
    }
    return prevented ? "kept" : "closed";
  }
}

/** Once every callback already queued has run: a close the lifecycle held has been tried again. */
export const settled = () => new Promise((r) => setImmediate(r));

/** A promise the test settles: a save, or a rename, still running. */
export function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve: () => resolve() };
}
