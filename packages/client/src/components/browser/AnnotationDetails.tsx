import { regionText, sourceText, viewportText } from "../../annotation-draft.ts";
import { ANNOTATE_COPY, type Annotation } from "../../annotations.ts";

/**
 * What an annotation captured (STORY-75), as the page gave it: shown as text only, as anything from the page is. The
 * source hint shows only when the page's dev build gave one.
 */
export function AnnotationDetails({ annotation: a }: { annotation: Annotation }) {
  const source = sourceText(a);
  const r = a.region;
  return (
    <dl className="annotation-details">
      {r && (
        <>
          <dt>{ANNOTATE_COPY.region}</dt>
          <dd>{regionText(r)}</dd>
        </>
      )}
      {a.elements.map((e, i) => (
        <div key={e.selector} className="annotation-element">
          <dt>{a.elements.length > 1 ? `${ANNOTATE_COPY.selector} ${i + 1}` : ANNOTATE_COPY.selector}</dt>
          <dd>
            <code>{e.selector}</code>
          </dd>
          <dt>{ANNOTATE_COPY.snippet}</dt>
          <dd>
            <pre>{e.snippet}</pre>
          </dd>
          <dt>{ANNOTATE_COPY.styles}</dt>
          <dd>
            <pre>
              {Object.entries(e.styles)
                .map(([k, v]) => `${k}: ${v};`)
                .join("\n")}
            </pre>
          </dd>
        </div>
      ))}
      <dt>{ANNOTATE_COPY.viewport}</dt>
      <dd>{viewportText(a)}</dd>
      <dt>{ANNOTATE_COPY.url}</dt>
      <dd className="annotation-url">{a.url}</dd>
      {source && (
        <>
          <dt>{ANNOTATE_COPY.source}</dt>
          <dd>
            <code>{source}</code>
          </dd>
        </>
      )}
      <dt>{ANNOTATE_COPY.consoleErrors}</dt>
      <dd>
        {a.consoleErrors.length ? (
          <pre className="annotation-errors">{a.consoleErrors.join("\n")}</pre>
        ) : (
          ANNOTATE_COPY.noErrors
        )}
      </dd>
    </dl>
  );
}
