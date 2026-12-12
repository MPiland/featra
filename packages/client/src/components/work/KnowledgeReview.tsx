import { useEffect, useRef, useState } from "react";
import {
  changeName,
  describeChange,
  fieldText,
  KNOWLEDGE_REVIEW_COPY,
  reviewGroups,
  type KnowledgeReviewItem,
  type ReviewedChange,
} from "@featra/work-format";
import {
  changedFields,
  draftOf,
  keptCount,
  reviewKey,
  reviewOf,
  shownChange,
  withField,
  withKeep,
  withoutEdits,
  type ReviewDrafts,
} from "../../knowledge-review.ts";
import { Button } from "../controls/Button.tsx";

/**
 * The knowledge changes a hand-in left waiting for review (STORY-98), in the Accept view and the Inbox (STORY-99): by
 * file, as the written ones are listed (KnowledgeChanges), each with a tick to keep it and Edit to reword it in place,
 * and why the Inbox's Approve couldn't write it when it couldn't. A new hand-in starts the review over. Accept or
 * Approve sends the review; the hook gives it to that button.
 */
export function useKnowledgeReview(id: string, items: readonly KnowledgeReviewItem[] | undefined) {
  const key = items ? reviewKey(items) : "";
  const [state, setState] = useState<{ key: string; drafts: ReviewDrafts }>({ key, drafts: {} });
  const drafts = state.key === key ? state.drafts : {};
  const change = (next: ReviewDrafts) => setState({ key, drafts: next });
  const review: ReviewedChange[] | undefined = items && items.length > 0 ? reviewOf(items, drafts) : undefined;
  const panel =
    items && items.length > 0 ? <KnowledgeReview id={id} items={items} drafts={drafts} onChange={change} /> : null;
  return { review, panel };
}

interface ReviewProps {
  id: string;
  items: readonly KnowledgeReviewItem[];
  drafts: ReviewDrafts;
  onChange: (drafts: ReviewDrafts) => void;
}

function KnowledgeReview({ id, items, drafts, onChange }: ReviewProps) {
  const heading = `${id}-knowledge-review`;
  return (
    <section className="knowledge-changes knowledge-review" aria-labelledby={heading}>
      <div className="knowledge-review-head">
        <h3 id={heading} className="knowledge-changes-heading">
          {KNOWLEDGE_REVIEW_COPY.heading}
        </h3>
        <span className="knowledge-review-count" aria-live="polite">
          {KNOWLEDGE_REVIEW_COPY.kept(keptCount(items, drafts), items.length)}
        </span>
      </div>
      {reviewGroups(items).map((group) => (
        <div key={group.file} className="knowledge-file">
          <h4 className="knowledge-file-name">{group.file}</h4>
          <ul aria-label={group.file} className="knowledge-review-list">
            {group.items.map((item) => (
              <ReviewRow key={item.id} id={id} item={item} drafts={drafts} onChange={onChange} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function ReviewRow({ id, item, drafts, onChange }: Omit<ReviewProps, "items"> & { item: KnowledgeReviewItem }) {
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLDivElement>(null);
  // Edit moves focus into the form, to its first field; Done and Undo edits bring it back to Edit.
  const opened = useRef(false);
  useEffect(() => {
    if (editing && !opened.current) form.current?.querySelector<HTMLElement>("input, textarea")?.focus();
    opened.current = editing;
  }, [editing]);
  const backToEdit = () => editButton.current?.focus();
  const draft = draftOf(drafts, item.id);
  const shown = shownChange(item, draft);
  const name = changeName(item.change);
  const edited = Object.keys(changedFields(item, draft)).length > 0;
  // Unique on the page: the review's own id (the Inbox's names the project and card) and the change's.
  const formId = `${id}-edit-${item.id}`;
  const problemId = `${id}-problem-${item.id}`;
  return (
    <li className="knowledge-review-item" data-kept={draft.keep}>
      <div className="knowledge-review-row">
        <input
          type="checkbox"
          className="checkbox"
          checked={draft.keep}
          aria-label={KNOWLEDGE_REVIEW_COPY.keep(name)}
          aria-describedby={item.problem ? problemId : undefined}
          onChange={(e) => onChange(withKeep(drafts, item.id, e.currentTarget.checked))}
        />
        <span className="knowledge-review-text">
          {describeChange(shown.change).map((line) => (
            <span key={`${line.label} ${line.text}`} className="knowledge-review-line">
              <span className="knowledge-change-label">{line.label}</span> {line.text}
            </span>
          ))}
        </span>
        {item.fields.length > 0 && (
          <Button
            ref={editButton}
            variant="ghost"
            size="sm"
            label={KNOWLEDGE_REVIEW_COPY.editOf(name)}
            aria-expanded={editing}
            aria-controls={editing ? formId : undefined}
            onClick={() => setEditing(!editing)}
          >
            {KNOWLEDGE_REVIEW_COPY.edit}
          </Button>
        )}
      </div>
      {item.problem && (
        <p id={problemId} className="knowledge-review-problem">
          <span className="knowledge-change-label">{KNOWLEDGE_REVIEW_COPY.notFit}</span> {item.problem}
        </p>
      )}
      {editing && (
        <div
          ref={form}
          id={formId}
          className="knowledge-review-edit"
          role="group"
          aria-label={KNOWLEDGE_REVIEW_COPY.editOf(name)}
        >
          {item.fields.map((f) => {
            const value = draft.fields[f.name] ?? fieldText(item.change, f.name);
            const field = {
              value,
              onChange: (e: { currentTarget: { value: string } }) =>
                onChange(withField(drafts, item.id, f.name, e.currentTarget.value)),
            };
            return (
              <label key={f.name} className="knowledge-review-field">
                <span className="knowledge-review-field-label">{f.label}</span>
                {f.long ? (
                  <textarea className="text-field" rows={3} {...field} />
                ) : (
                  <input className="text-field sm" {...field} />
                )}
              </label>
            );
          })}
          {shown.error && (
            <p className="card-error" role="alert">
              {shown.error}
            </p>
          )}
          <div className="knowledge-review-edit-actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setEditing(false);
                backToEdit();
              }}
            >
              {KNOWLEDGE_REVIEW_COPY.done}
            </Button>
            {edited && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onChange(withoutEdits(drafts, item.id));
                  backToEdit();
                }}
              >
                {KNOWLEDGE_REVIEW_COPY.reset}
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
