/** An answer a test holds back: what waits on `opened` goes on once `open` is called. */
export function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}
