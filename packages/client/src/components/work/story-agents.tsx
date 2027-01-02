import { createContext, useContext } from "react";
import { isStartable } from "@featra/work-format";
import type { StoryRow } from "@featra/work-format/work-list";
import type { AcceptActions, StartStoryResult } from "../../card-pane.ts";
import { rowResumable } from "../../row-resumable.ts";
import { WORK_COPY } from "../../work-list.ts";
import type { HoldAction } from "./HoldStory.tsx";
import type { MergeAction } from "./MergeStory.tsx";
import { StoryStop, type StopActions } from "./StoryStop.tsx";
import { useAction } from "./useAction.ts";
import { Button } from "../controls/Button.tsx";

/** What a story row needs to start the story's agent and to show it (STORY-9). */
export interface StoryAgents {
  /** The story as the list has it, and whether its feature is started (only then can it be started). */
  row: (id: string) => { story: StoryRow; featureActive: boolean } | null;
  /** The story's session waiting for a free slot, if there is one. */
  queued: (id: string) => boolean;
  /** Whether the story's session is working, by the chat list's rule: a turn running, or Queued (STORY-53, STORY-91). */
  working: (id: string) => boolean;
  /** Whether the story's idle session ended without finishing: a failure, a question or a restart (STORY-53). */
  stalled: (id: string) => boolean;
  /** Whether the project still has the chat. */
  hasChat: (chat: string) => boolean;
  start: (id: string) => Promise<StartStoryResult>;
  open: (chat: string) => void;
  stops: StopActions;
  /** Accept and Send back on a story waiting in Acceptance (STORY-23). */
  acceptance: AcceptActions;
  /** Merge on a Verified story (STORY-12). */
  merge: MergeAction;
  /** Hold on a story while auto-merge is on (STORY-61). */
  hold: HoldAction;
}

const NONE: StoryAgents = {
  row: () => null,
  queued: () => false,
  hasChat: () => false,
  start: async () => ({ ok: false, error: "" }),
  open: () => {},
  working: () => false,
  stalled: () => false,
  stops: { stop: async () => ({ ok: true }), resume: async () => ({ ok: true }) },
  acceptance: { accept: async () => ({ ok: true }), sendBack: async () => ({ ok: true, recorded: true }) },
  merge: async () => ({ ok: true, remains: [] }),
  hold: async () => ({ ok: true }),
};

export const StoryAgentsContext = createContext<StoryAgents>(NONE);

/**
 * A story's agent in its row or its card pane: Start on a New or Ready story of a started feature (no confirmation: it
 * only makes a worktree), Queued while it waits for a slot, and once started the agent, its model and a link that opens
 * the session. A refusal shows in one sentence under the button and the button stays. The card pane splits it
 * (STORY-79): `part` "start" is Start alone, for its action bar; "agent" the rest, for its line under the title.
 */
export function StoryAgent({ id, part }: { id: string; part?: "start" | "agent" }) {
  const agents = useContext(StoryAgentsContext);
  const { busy, error, run } = useAction();
  const row = agents.row(id);
  if (!row) return null;
  const { story, featureActive } = row;

  // Stop stays on a card only shown (BUG-157): it ends the agent, which needs nothing of the folder that is missing.
  const stop = (
    <StoryStop
      id={id}
      state={{
        stopped: story.stopped,
        resumable: rowResumable(story, agents.stalled(id)),
        active: agents.working(id),
      }}
      actions={agents.stops}
    />
  );
  const queued = agents.queued(id);
  const starts = !queued && featureActive && !story.unread && isStartable(story.stage);
  if (part === (starts ? "agent" : "start")) return null;
  if (queued) {
    return (
      <span className="story-agent meta">
        <span role="status">{WORK_COPY.queued}</span> {stop}
      </span>
    );
  }
  if (starts) {
    return (
      <span className="story-agent">
        <Button
          size="sm"
          disabled={busy}
          label={WORK_COPY.startOf(id)}
          onClick={() => void run(() => agents.start(id))}
        >
          {WORK_COPY.start}
        </Button>
        {error && (
          <span className="card-error" role="alert">
            {error}
          </span>
        )}
      </span>
    );
  }
  // One whose folder went before it was committed names no agent, and can be at work all the same.
  if (!story.agent) return agents.working(id) ? <span className="story-agent meta">{stop}</span> : null;
  return (
    <span className="story-agent meta">
      {/* Only the name gives way when the row runs short; its Session and Stop stay whole and clickable. */}
      <span className="story-agent-name">{[story.agent, story.model].filter(Boolean).join(" · ")}</span>
      {story.session !== null && agents.hasChat(story.session) && (
        <>
          {" · "}
          <Button size="sm" label={WORK_COPY.openSessionOf(id)} onClick={() => agents.open(story.session ?? "")}>
            {WORK_COPY.openSession}
          </Button>
        </>
      )}{" "}
      {stop}
    </span>
  );
}
