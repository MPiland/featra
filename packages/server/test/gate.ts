/** A promise the test settles by hand: `passed` settles once `open` is called with its value. */
export function gate<T = void>() {
  let open!: (value: T) => void;
  const passed = new Promise<T>((go) => (open = go));
  return { open: (value: T) => open(value), passed };
}
