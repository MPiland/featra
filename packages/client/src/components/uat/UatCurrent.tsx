import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { FEEDBACK_MAX } from "@featra/work-format";
import { UAT_COPY, type Scenario } from "@featra/work-format/uat";
import { Button } from "../controls/Button.tsx";

export interface CurrentProps {
  scenario: Scenario;
  /**
   * The run took its last result, its failures went to the Dev Lead, or it isn't ready (a follow-up run's Tester is
   * picking its scenarios): a click can't change it.
   */
  closed: boolean;
  busy: boolean;
  onPass: () => void;
  /** A Fail with what went wrong; `stop` sends the failures so far and ends the run there. Answers whether it saved. */
  onFail: (note: string, stop: boolean) => Promise<boolean>;
  /** Annotations a Fail took and couldn't send, which go with the next (STORY-96). */
  held?: number;
}

/** How many annotations a call took and couldn't send wait to go with its next try (STORY-96). */
export function Held({ n }: { n: number }) {
  return n > 0 ? <span className="meta uat-held">{UAT_COPY.held(n)}</span> : null;
}

/**
 * Fail's form (STORY-95): what went wrong, which a Fail needs. Fail saves it and goes on; "Send now and stop" saves it
 * and sends the failures so far to the Dev Lead, ending the run there.
 */
interface FailFormProps {
  scenario: Scenario;
  busy: boolean;
  held: number;
  onFail: (note: string, stop: boolean) => void;
  onCancel: () => void;
}

function FailForm({ scenario: s, busy, held, onFail, onCancel }: FailFormProps) {
  const [note, setNote] = useState(s.note ?? "");
  const [needed, setNeeded] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  useEffect(() => field.current?.focus(), []);

  function fail(stop: boolean) {
    if (!note.trim()) {
      setNeeded(true);
      field.current?.focus();
      return;
    }
    onFail(note.trim(), stop);
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    fail(false);
  };

  return (
    <form className="uat-fail" aria-label={UAT_COPY.fail} onSubmit={submit}>
      <label className="uat-label" htmlFor={`${id}-note`}>
        {UAT_COPY.note}
      </label>
      <textarea
        id={`${id}-note`}
        ref={field}
        className="text-field"
        rows={3}
        value={note}
        maxLength={FEEDBACK_MAX}
        aria-invalid={needed || undefined}
        aria-describedby={needed ? `${id}-needed` : undefined}
        onChange={(e) => {
          setNote(e.target.value);
          setNeeded(false);
        }}
      />
      {needed && (
        <p id={`${id}-needed`} className="uat-error" role="alert">
          {UAT_COPY.noteNeeded}
        </p>
      )}
      <div className="uat-verdict" data-actions="uat-fail">
        <Button type="submit" variant="danger" disabled={busy}>
          {UAT_COPY.fail}
        </Button>
        <Button disabled={busy} onClick={() => fail(true)}>
          {UAT_COPY.sendNow}
        </Button>
        <Button disabled={busy} onClick={onCancel}>
          {UAT_COPY.cancel}
        </Button>
        <Held n={held} />
      </div>
    </form>
  );
}

/** The scenario being run: its steps, what the user should see, the note of a failure, and Pass and Fail. */
export function UatCurrent({ scenario: s, closed, busy, onPass, onFail, held = 0 }: CurrentProps) {
  // The run keys this by the scenario, so another scenario starts with the form closed; a Fail saved closes it.
  const [failing, setFailing] = useState(false);
  const fail = async (note: string, stop: boolean) => {
    if (await onFail(note, stop)) setFailing(false);
  };
  return (
    <section className="uat-current" aria-labelledby="uat-current-title">
      <h3 id="uat-current-title" className="uat-scenario-title">
        {s.title}
      </h3>
      <p className="meta">{UAT_COPY.from(s.story)}</p>
      <h4 className="uat-label">{UAT_COPY.steps}</h4>
      <ol className="uat-steps">
        {s.steps.map((step, n) => (
          // Steps may repeat; their place is their identity.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={n}>{step}</li>
        ))}
      </ol>
      <h4 className="uat-label">{UAT_COPY.expected}</h4>
      <p className="uat-expected">{s.expected}</p>
      {s.result === "failed" && s.note && !failing && (
        <>
          <h4 className="uat-label">{UAT_COPY.note}</h4>
          <p className="uat-note">{s.note}</p>
        </>
      )}
      {failing && !closed ? (
        <FailForm
          scenario={s}
          busy={busy}
          held={held}
          onFail={(n, stop) => void fail(n, stop)}
          onCancel={() => setFailing(false)}
        />
      ) : (
        <div className="uat-verdict" data-actions="uat-verdict">
          <Button
            variant={s.result === "passed" ? "primary" : "secondary"}
            aria-pressed={s.result === "passed"}
            disabled={closed || busy}
            onClick={onPass}
          >
            {UAT_COPY.pass}
          </Button>
          <Button
            variant={s.result === "failed" ? "danger" : "secondary"}
            aria-pressed={s.result === "failed"}
            disabled={closed || busy}
            onClick={() => setFailing(true)}
          >
            {UAT_COPY.fail}
          </Button>
          <Held n={held} />
        </div>
      )}
    </section>
  );
}
