import { useState, type RefObject } from "react";
import { shownText } from "@featra/work-format/hidden-detail";
import {
  EMPTY_DRAFT,
  oneStepAnswers,
  oneStepQuestion,
  type Answers,
  type Question,
} from "@featra/work-format/questions";
import { CHAT_COPY, type ChatBridge } from "../../chats.ts";
import { popoverPlace, type Box } from "../../tip-placement.ts";
import { Button } from "../controls/Button.tsx";
import type { PendingQuestion } from "./usePendingQuestions.ts";

interface AnswerCardProps {
  /** The card's id: its row names it in `aria-controls`. */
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

/** The question's words as the user reads them (STORY-81), after its short label when the agent gave one. */
function QuestionText({ q }: { q: Question }) {
  return (
    <p className="answer-card-question">
      {q.header && <span className="chat-question-header">{q.header}</span>}
      {shownText(q.question).text}
    </p>
  );
}

/**
 * A chat's question, answered from the chat list (STORY-86): the chat's name, the question, and its options as
 * buttons, with a reply box when the question takes the user's own words (Enter sends). A question one choice can't
 * answer (several questions, or a choice of several) shows Open chat instead.
 */
export function AnswerCard({ id, chat, question, anchor, answer, onOpenChat, onAnswered, cardRef }: AnswerCardProps) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const one = oneStepQuestion(question.questions);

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
        cardRef.current = el;
        // Placed as it is attached, before it is painted: it never shows anywhere else first.
        const row = anchor();
        if (el && row) placeBeside(row, el);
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
          <QuestionText q={one} />
          <div className="answer-card-options" data-actions="answer-card">
            {one.options.map((option) => (
              <Button
                key={option.label}
                size="sm"
                disabled={busy}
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
          {question.questions.map((q) => (
            <QuestionText key={q.question} q={q} />
          ))}
          <div className="answer-card-actions" data-actions="answer-card">
            <Button size="sm" variant="primary" onClick={onOpenChat}>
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
