import { useId, useState, type FormEvent } from "react";
import { FEEDBACK_MAX } from "@featra/work-format";
import { runFailed, runFailures, UAT_COPY, unrouted, type FeatureUat } from "@featra/work-format/uat";
import type { SentAnnotation } from "@featra/work-format/annotations";
import type { UatAnswer } from "../../uat.ts";
import { Button } from "../controls/Button.tsx";
import { useUatNav } from "./uat-nav.tsx";
import { Held } from "./UatCurrent.tsx";
import type { Attaching } from "./useUatPreview.tsx";

/** Where a failure, or a piece of feedback, went: the card, or the roadmap; or that the Dev Lead hasn't said yet. */
const Went = ({ children }: { children: string }) => <span className="meta uat-went">{children}</span>;

interface FailuresProps {
  id: string;
  uat: FeatureUat;
  /** What the run's last click said of its send (ADR 0064): why it didn't go, or that the card didn't record it. */
  answer?: UatAnswer | null;
  /** The feature is only shown (BUG-157): nothing can be sent. */
  closed?: boolean;
}

/**
 * The run's failures once it is over (STORY-95): sent to the Dev Lead, each with its note and where it went; or, when
 * that send didn't go, why and a way to send them. Once sent, the ones not put anywhere can be sent again, for a Dev
 * Lead whose turn ended without saying where they went.
 */
export function UatFailures({ id, uat, answer = null, closed = false }: FailuresProps) {
  const nav = useUatNav();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendAnswer, setSendAnswer] = useState<UatAnswer | null>(null);
  const sent = uat.status === "sent";
  const last = sendAnswer ?? answer;
  const why = !sent && last?.ok ? last.unsent : undefined;
  const unrecorded = !sent && last?.ok === true && last.unrecorded === true;
  // Unsent failures show once the run is over, or once a stop at one tried to send them.
  const owed = runFailed(uat.scenarios) || why !== undefined || unrecorded;
  if (!sent && !(uat.status === "ready" && owed)) return null;
  const again = sent && unrouted(uat.scenarios).length > 0;

  async function send() {
    if (!nav) return;
    setBusy(true);
    setError(null);
    const r = await nav.send(id);
    setBusy(false);
    if (r.ok) setSendAnswer(r);
    else setError(r.error);
  }

  return (
    <section
      className="uat-back"
      aria-label={sent ? UAT_COPY.status.sent : UAT_COPY.unsentLabel}
      data-sent={sent || undefined}
    >
      <p className="uat-back-lead" role="status">
        {sent ? UAT_COPY.sent : unrecorded ? UAT_COPY.unrecorded : UAT_COPY.unsent}
      </p>
      {why && <p className="meta uat-back-why">{UAT_COPY.unsentWhy(why)}</p>}
      <ul className="uat-back-list">
        {runFailures(uat.scenarios).map((s) => (
          <li key={s.title} data-sent-to={s.sentTo}>
            <span className="uat-back-title">{s.title}</span>
            {s.note && <span className="uat-back-note">{s.note}</span>}
            {sent && <Went>{s.sentTo ? UAT_COPY.sentTo(s.sentTo) : UAT_COPY.waiting}</Went>}
          </li>
        ))}
      </ul>
      {error && (
        <p className="uat-error" role="alert">
          {error}
        </p>
      )}
      {nav && !closed && (!sent || again) && (
        <div className="uat-verdict" data-actions="uat-send">
          <Button variant={sent ? "secondary" : "primary"} disabled={busy} onClick={() => void send()}>
            {sent ? UAT_COPY.sendAgain : UAT_COPY.send}
          </Button>
          {sent && <span className="meta">{UAT_COPY.sendAgainHint}</span>}
        </div>
      )}
    </section>
  );
}

/**
 * Feedback during a run that isn't a failure (STORY-95): it goes to the Dev Lead, who makes it a draft card or a roadmap
 * entry and says which. It doesn't hold the feature back. Once the feature merged, or while it is only shown (`closed`),
 * no more is given, and the list still says where each went. With the run's preview, what was annotated in it goes with it
 * (`attaching`, STORY-96), and what a try took and couldn't send is counted (`held`) until the next goes.
 */
export function UatFeedback(props: {
  id: string;
  uat: FeatureUat;
  closed?: boolean;
  attaching?: Attaching;
  held?: number;
}) {
  const { id, uat, closed = false, attaching, held = 0 } = props;
  const nav = useUatNav();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unrecorded, setUnrecorded] = useState(false);
  const field = useId();
  const given = uat.feedback ?? [];
  if (closed && given.length === 0) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!nav || !text.trim() || busy) return;
    setBusy(true);
    setError(null);
    const send = (annotations?: SentAnnotation[]) => nav.feedback(id, text.trim(), annotations);
    // What the user annotated in the preview while the scenario was open goes with it (STORY-96).
    const r = attaching ? await attaching("feedback", 0, send) : await send();
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setUnrecorded(r.unrecorded === true);
    setText("");
  }

  return (
    <section className="uat-feedback" aria-labelledby={`${field}-title`}>
      <h3 id={`${field}-title`} className="uat-label">
        {UAT_COPY.feedback}
      </h3>
      {given.length > 0 && (
        <ul className="uat-back-list">
          {given.map((f, n) => (
            // Feedback has no id of its own: its number on the card is its place.
            // oxlint-disable-next-line react/no-array-index-key
            <li key={n} data-to={f.to}>
              <span className="uat-back-note">{f.text}</span>
              <Went>{f.to ? UAT_COPY.feedbackTo(f.to) : UAT_COPY.feedbackSent}</Went>
            </li>
          ))}
        </ul>
      )}
      {unrecorded && (
        <p className="meta" role="status">
          {UAT_COPY.feedbackUnrecorded}
        </p>
      )}
      {nav && !closed && (
        <form className="uat-feedback-form" aria-label={UAT_COPY.feedback} onSubmit={(e) => void submit(e)}>
          <textarea
            className="text-field"
            aria-labelledby={`${field}-title`}
            rows={2}
            value={text}
            maxLength={FEEDBACK_MAX}
            placeholder={UAT_COPY.feedbackHint}
            onChange={(e) => setText(e.target.value)}
          />
          {error && (
            <p className="uat-error" role="alert">
              {error}
            </p>
          )}
          <div>
            <Button type="submit" disabled={busy || !text.trim()}>
              {UAT_COPY.sendFeedback}
            </Button>
            <Held n={held} />
          </div>
        </form>
      )}
    </section>
  );
}
