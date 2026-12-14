import { KNOWLEDGE_COPY, type KnowledgeGroup } from "@featra/work-format";

/**
 * The knowledge changes a story's hand-in wrote onto its branch (STORY-97), in the Accept view: by file, each change
 * with what it does. Read only: the user accepts or sends back the story as a whole. Nothing shows when there are none.
 */
export function KnowledgeChanges({ id, groups }: { id: string; groups: readonly KnowledgeGroup[] }) {
  if (groups.length === 0) return null;
  const heading = `${id}-knowledge`;
  return (
    <section className="knowledge-changes" aria-labelledby={heading}>
      <h3 id={heading} className="knowledge-changes-heading">
        {KNOWLEDGE_COPY.heading}
      </h3>
      {groups.map((group) => (
        <div key={group.file} className="knowledge-file">
          <h4 className="knowledge-file-name">{group.file}</h4>
          <ul aria-label={group.file}>
            {group.changes.map((change) => (
              <li key={`${change.label} ${change.text}`}>
                <span className="knowledge-change-label">{change.label}</span> {change.text}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
