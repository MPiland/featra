/**
 * A watch's first update, as every fake server sends it: over the socket, so a task after the watch starts, as the real
 * server's does (BUG-49, BUG-85). Testing Library waits out one task after each click and find, so this alone doesn't
 * catch every test that looks inside a view too early: find a view with harness-queries' finders, which wait for it to
 * have loaded. A test that fakes setTimeout before the update comes never gets it. Returns the watch's stop, which runs
 * `unwatch`; a watch stopped before its first update hears nothing.
 */
export function firstUpdate(send: () => void, unwatch: () => void): () => void {
  let stopped = false;
  setTimeout(() => {
    if (!stopped) send();
  });
  return () => {
    stopped = true;
    unwatch();
  };
}
