import type { CardEdit, CardView } from "../../card-pane.ts";
import { CARD_COPY } from "../../card-pane.ts";
import { LADDER_LABELS, type AcStanding } from "@featra/work-format/evidence-ladder";
import { shownText } from "@featra/work-format/hidden-detail";
import { standingTone } from "@featra/work-format/status-tones";
import { EVIDENCE_COPY } from "../../card-evidence.ts";
import { CheckIcon } from "../icons.tsx";
import { InlineText, type InlineRefusal } from "../controls/InlineText.tsx";
import { MoreDetails } from "../MoreDetails.tsx";
import { EvidenceWord } from "./EvidenceWord.tsx";
import { AcEvidence } from "./AcEvidence.tsx";
import { AcProof } from "./AcProof.tsx";

/** Saves one edit; on a refusal, `pick` reads the field's value now from the card the server answered with. */
export type SaveEdit = (edit: CardEdit, pick: (view: CardView) => string) => Promise<InlineRefusal | null>;

interface SectionProps {
  view: CardView;
  save: SaveEdit;
}

function Heading({ title, count }: { title: string; count?: string }) {
  return (
    <h3 className="sh">
      <span>{title}</span>
      {count && <span className="meta">{count}</span>}
    </h3>
  );
}

function Check({ done }: { done: boolean }) {
  return done ? (
    <span className="chk" aria-hidden="true">
      <CheckIcon />
    </span>
  ) : (
    <span className="box0" aria-hidden="true" />
  );
}

/** A section edited as one block of text: the user story, the notes. */
export function TextSection(
  props: SectionProps & { field: "description" | "notes"; title: string; placeholder: string },
) {
  const { view, save, field, title, placeholder } = props;
  // Front matter, session ids and temp or worktree paths are left out of what reads (STORY-81); Details and the editor
  // keep the text as written.
  const shown = shownText(view[field]);
  return (
    <section className="card-sec" aria-label={title}>
      <Heading title={title} />
      <InlineText
        label={title}
        value={view[field]}
        shown={shown.text}
        placeholder={placeholder}
        multiline
        readOnly={view.readOnly !== null}
        nowLabel={CARD_COPY.now}
        onSave={(to, from) => save({ field, from, to }, (v) => v[field])}
      />
      {shown.hidden && <MoreDetails text={view[field]} />}
    </section>
  );
}

/**
 * Where a criterion stands (STORY-79): proven by its passing test is a tick; ticked without one is Reported, a claim in
 * the attention tone, never a tick; open is an empty box.
 */
function Standing({ standing }: { standing: AcStanding }) {
  if (standing === "proven")
    return (
      <span className={`chk tone-${standingTone(standing)}`} aria-hidden="true">
        <CheckIcon />
      </span>
    );
  if (standing === "open") return <span className="box0" aria-hidden="true" />;
  return <EvidenceWord word={LADDER_LABELS.reported} className={`ac-reported tone-${standingTone(standing)}`} />;
}

export function AcSection({ view, save }: SectionProps) {
  const { done, total } = view.ladder.proven;
  return (
    <section className="card-sec" aria-label={CARD_COPY.acs}>
      <Heading title={CARD_COPY.acs} count={EVIDENCE_COPY.proven(done, total)} />
      {view.acs.length === 0 && <p className="meta">{CARD_COPY.none}</p>}
      <ol className="card-items">
        {view.acs.map((ac, i) => (
          // An AC has no id of its own: its place is what an edit names.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={i} className="ac" data-standing={ac.standing}>
            <Standing standing={ac.standing} />
            <div className="ac-body">
              <InlineText
                label={`AC ${i + 1}`}
                value={ac.text}
                readOnly={view.readOnly !== null}
                nowLabel={CARD_COPY.now}
                onSave={(to, from) => save({ field: "ac", index: i, from, to }, (v) => v.acs[i]?.text ?? "")}
              />
              <AcProof ac={ac} />
              <AcEvidence card={view.id} ac={ac} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function TaskSection({ view, save }: SectionProps) {
  const done = view.tasks.filter((t) => t.done).length;
  return (
    <section className="card-sec" aria-label={CARD_COPY.tasks}>
      <Heading title={CARD_COPY.tasks} count={CARD_COPY.count(done, view.tasks.length, "done")} />
      {view.tasks.length === 0 && <p className="meta">{CARD_COPY.none}</p>}
      <ul className="card-items">
        {view.tasks.map((t, i) => (
          // A task has no id of its own: its place is what an edit names.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={i} className="task">
            <Check done={t.done} />
            <InlineText
              label={`Task ${i + 1}`}
              value={t.text}
              readOnly={view.readOnly !== null}
              nowLabel={CARD_COPY.now}
              onSave={(to, from) => save({ field: "task", index: i, from, to }, (v) => v.tasks[i]?.text ?? "")}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
