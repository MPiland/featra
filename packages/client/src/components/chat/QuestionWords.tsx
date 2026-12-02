import { shownText } from "@featra/work-format/hidden-detail";
import type { Question } from "@featra/work-format/questions";

/** A question's words as the user reads them (STORY-81), after its short label when the agent gave one. */
export function QuestionWords({ q }: { q: Question }) {
  return (
    <>
      {q.header && <span className="chat-question-header">{q.header}</span>}
      {shownText(q.question).text}
    </>
  );
}
