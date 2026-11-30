import { useEffect, useRef, useState, type FormEvent } from "react";
import { ROLES_COPY } from "../../roles-page.ts";
import type { RoleEditResult } from "../../roles-bridge.ts";
import { Button } from "../controls/Button.tsx";

/** The New role button, which opens a name field; Create makes a custom role of that name. */
export function NewRole({ onCreate }: { onCreate: (name: string) => Promise<RoleEditResult> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  const close = () => {
    setOpen(false);
    setName("");
    setError(null);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const result = await onCreate(name);
    if (result.ok) close();
    else setError(result.error);
  };
  if (!open) {
    return <Button onClick={() => setOpen(true)}>{ROLES_COPY.newRole}</Button>;
  }
  return (
    <form className="role-new" data-actions="new-role" onSubmit={(e) => void submit(e)}>
      <input
        className="text-field"
        aria-label={ROLES_COPY.name}
        aria-invalid={error !== null}
        value={name}
        ref={field}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          close();
        }}
      />
      <Button type="submit" variant="primary" disabled={!name.trim()}>
        {ROLES_COPY.create}
      </Button>
      <Button onClick={close}>{ROLES_COPY.cancel}</Button>
      {error && (
        <p role="alert" className="setting-error">
          {error}
        </p>
      )}
    </form>
  );
}
