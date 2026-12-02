import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { EMPTY_DRAFT, oneStepAnswers, oneStepQuestion, type Answers } from "@featra/work-format/questions";
import { CHAT_COPY, type ChatBridge } from "../../chats.ts";
import { popoverPlace, type Box } from "../../tip-placement.ts";
import { Button } from "../controls/Button.tsx";
import { QuestionWords } from "./QuestionWords.tsx";
import type { PendingQuestion } from "./usePendingQuestions.ts";

interface AnswerCardProps {
  /** The card's id: its row names it in `aria-controls`, and its question (`${id}-question`) in `aria-describedby`. */
  id: string;
  chat: { id: string; name: string };
  question: PendingQuestion;
  /** The row the card belongs to: it sits beside the sidebar, level with it. */
  anchor: () => HTMLElement | null;
  /** The chat's own answer call: the card is not a second way to answer (STORY-86, ADR 0057). */
  answer: ChatBridge["answer"];
  onOpenChat: () => void;
  /** The answer was taken: the card closes. */
  onAnswered: () => void;
  /** Set to the card while it shows: the chat list keeps it open while focus is in it. */
  cardRef: RefObject<HTMLElement | null>;
  /** The user entered the card (ArrowRight on the row): until then its controls stay out of the tab order. */
  entered: boolean;
  /** Puts focus back on the row: the card goes away with focus in it (its question went). */
  onGone: () => void;
}

/** Puts the card beside the sidebar (or the row, outside one), level with the row, inside the window. */
function placeBeside(row: HTMLElement, card: HTMLElement): void {
  const { top, bottom } = row.getBoundingClientRect();
  const side = (row.closest("#sidebar") ?? row).getBoundingClientRect();
  const anchor: Box = { left: side.left, right: side.right, top, bottom };
  const view = row.ownerDocument.defaultView;
  const bounds: Box = { left: 0, top: 0, right: view?.innerWidth ?? 0, bottom: view?.innerHeight ?? 0 };
  const { width, height } = card.getBoundingClientRect();
  const place = popoverPlace(anchor, { width, height }, bounds);
  card.style.left = `${place.left}px`;
  card.style.top = `${place.top}px`;
}

/**
 * A chat's question, answered from the chat list (STORY-86): the chat's name, the question, and its options as
 * buttons, with a reply box when the question takes the user's own words (Enter sends). A question one choice can't
 * answer (several questions, or a choice of several) shows Open chat instead.
 */
export function AnswerCard(props: AnswerCardProps) {
  const { id, chat, question, anchor, answer, onOpenChat, onAnswered, cardRef, entered, onGone } = props;
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const one = oneStepQuestion(question.questions);
  const self = useRef<HTMLDivElement | null>(null);
  // Tab goes row to row: the card's controls take Tab only once the user has entered it.
  const reach = entered ? undefined : -1;

  // Placed before it is painted, so it never shows anywhere else first, and again whenever the window changes size.
  useLayoutEffect(() => {
    const el = self.current;
    const place = () => {
      const row = anchor();
      if (el && row) placeBeside(row, el);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);

  // Going away with focus in it (its question went), focus goes back to the row rather than to the page.
  const gone = useRef(onGone);
  useLayoutEffect(() => {
    gone.current = onGone;
  });
  useLayoutEffect(() => {
    const el = self.current;
    return () => {
      if (el?.contains(document.activeElement)) gone.current();
    };
  }, []);

  async function send(answers: Answers | null) {
    if (!answers || busy) return;
    setBusy(true);
    const why = await answer(chat.id, question.id, answers);
    setBusy(false);
    setError(why);
    if (!why) onAnswered();
  }

  return (
    <div
      ref={(el) => {
        // An inline callback runs on every render: it only keeps the element.
        self.current = el;
        cardRef.current = el;
      }}
      id={id}
      className="answer-card"
      role="dialog"
      aria-label={CHAT_COPY.answerCard(chat.name)}
    >
      <p className="answer-card-chat">{chat.name}</p>
      {question.subagent && <p className="meta">{CHAT_COPY.askedBySubagent(question.subagent)}</p>}
      {one ? (
        <>
          <p id={`${id}-question`} className="answer-card-question">
            <QuestionWords q={one} />
          </p>
          <div className="answer-card-options" data-actions="answer-card">
            {one.options.map((option) => (
              <Button
                key={option.label}
                size="sm"
                disabled={busy}
                tabIndex={reach}
                tip={option.description || undefined}
                onClick={() => void send(oneStepAnswers(one, { ...EMPTY_DRAFT, picked: [option.label] }))}
              >
                {option.label}
              </Button>
            ))}
          </div>
          {!one.optionsOnly && (
            <input
              type="text"
              className="text-field sm"
              aria-label={CHAT_COPY.reply}
              placeholder={CHAT_COPY.reply}
              value={reply}
              disabled={busy}
              tabIndex={reach}
              onChange={(e) => setReply(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                void send(oneStepAnswers(one, { ...EMPTY_DRAFT, other: reply }));
              }}
            />
          )}
        </>
      ) : (
        <>
          <div id={`${id}-question`}>
            {question.questions.map((q) => (
              <p key={q.question} className="answer-card-question">
                <QuestionWords q={q} />
              </p>
            ))}
          </div>
          <div className="answer-card-actions" data-actions="answer-card">
            <Button size="sm" variant="primary" tabIndex={reach} onClick={onOpenChat}>
              {CHAT_COPY.openChat}
            </Button>
          </div>
        </>
      )}
      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
