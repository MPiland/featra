# 0065 — UAT runs in the preview, and annotations go with the open scenario

Date: 2026-12-08 · Status: proposed

## Context

A UAT run (ADRs 0062–0064) is a checklist: the user reads a scenario, tries it in the app somewhere else, and clicks
Pass or Fail with a note. Featra already shows a story's or a feature's running app in the Browser pane (ADR 0047),
and the user can annotate it there and send the annotations to a chat (ADRs 0048, 0049). STORY-96 puts the two
together: for a project with a dev server Featra can start, the run shows the feature's running app beside the
scenarios, and what the user annotates while a scenario is open goes with that scenario's failure or feedback.

Five questions: how the client knows a project has a preview, which annotations belong to which scenario, how a
Fail's annotations reach the Dev Lead when the failures go in one message at the run's end, how they are numbered,
and what happens to annotations taken for a call that failed.

## Decision

- **A project has a preview when its config names a dev-server command** (`WorkList.preview`, set from
  `devServerCommand`). The run then docks the Browser pane on the feature beside its scenarios, as Work docks it beside
  the list (`useUatPreview.tsx`), and the pane starts the feature's dev server as it always does. A command not yet
  confirmed, a missing URL or a server that won't start is the pane's own start error, shown in the pane: the run
  says so without a second rule of its own. Without a command the run is the checklist it was. Closing the pane
  leaves the checklist; the run's Browser button opens it again. The pane doesn't take focus when it opens, so the
  scenario keeps it.
- **Beside the pane the run is a narrow page** (`uat-preview.css`): the scenarios go in a wrapping strip above the
  one being run instead of a column beside it, and the page's gutters narrow. The pane is fitted with the run's own
  limits (`UAT_BROWSER_WIDTH`), which leave the run 400 px however wide the pane was chosen, so the scenario keeps
  about 320 px for its steps and forms. Two columns beside the pane left the scenario about 100 px at 1280 wide. The
  checklist without a preview keeps its two columns.
- **An annotation belongs to the scenario open when its pick started being captured** (`uat-annotations.ts`
  `ownerNow`, `tracked`, `attachFor`), or, with no capture reported, when it first appeared in the pane's list: a user
  who picks on one scenario and clicks Pass before the capture finishes still has it on that one. The main process
  owns the list (ADR 0048); the run only keeps which scenario each id came in under. Switching scenario doesn't move them; one the user removes is forgotten. A Fail takes only the open
  scenario's; feedback takes the open scenario's too, or those made with none open.
- **The take names what it takes** (`takeAnnotations(key, first, ids)`): the main process hands over and numbers only
  the annotations named, saves their marked screenshots as Send does, and keeps the rest in the pane. Without ids it
  takes them all, as Send does; anything else the window sends for the ids takes none.
- **A Fail's annotations are numbered on the scenario** (`Annotations: 1, 2` on the card, `withUatResult`) and kept by
  the server until the failures go (`uat-annotations.ts` on the server: `uat-annotations.json` in the data folder,
  memory without one, by project, feature, run and scenario). They are kept before the card names them, so a card
  never numbers one that wasn't kept. A Fail of a scenario that had one by the same number replaces it. A Pass saved
  drops the scenario's numbers from the card and its kept annotations from the store, so failing it again later sends
  only the new ones. A follow-up run starts its scenarios without numbers, and its first result forgets the earlier
  runs' kept ones; the feature accepted forgets all of its own. The store is read strictly for a change: a file it
  can't read now (locked on Windows) refuses the change rather than being saved over and losing other features'.
- **They go with the failures message as Send's do** (`uat-back.ts` `send`): the annotations the unrouted failures
  number, with their screenshots read for the Dev Lead's chat and the details block (ADR 0049). The message quotes
  each failure with "(annotation 1)". Feedback's go with it at once the same way, numbered from 1.
- **Numbers are unique within a message**: a Fail's continue past the highest the run's failures already have on the
  card, any held by another scenario's Fail that didn't go, and any the run sent that the card doesn't show yet; each
  feedback is a message of its own. The number is drawn into the screenshot, so the server can't renumber: it refuses
  a Fail whose numbers another failure of the run has (`UAT_MESSAGES.annotationsTaken`), and the run drops what that
  Fail took and says to annotate again. The failures message keeps each scenario's own even if two shared a number.
- **A screenshot that can't be read goes as none.** By the run's end a screenshot may be gone (the attachments folder
  is swept after a week) or name a path outside it, which is never read. The failures still go, the annotation
  without its picture, rather than a strict read refusing the message.
- **What a call took and couldn't send is held by the run**, ahead of any taken then, so a refused save loses nothing
  the take already moved out of the pane: a Fail's goes with that scenario's next Fail, feedback's with the next
  feedback whichever scenario is open. The count shows beside Fail and Send feedback ("1 annotation to send"). A Pass
  saved on the scenario drops its Fail's, as the user chose Pass.

## Consequences

- The Dev Lead gets the user's marked screenshots and the page's details with the failure they explain, in the
  message it routes from; it can read them before deciding which story a failure belongs to.
- The kept annotations are a small file in the data folder, read whole per change. A run's are dropped when a later
  run takes a result, and a feature's when it is accepted; a run that never ends, or a feature dropped without being
  accepted, keeps them until then.
- What the run holds after a failed call lives in the page: a reload loses it, and the screenshots stay in the
  attachments folder until the sweep.
- An annotation made on one scenario and never failed or sent with feedback stays in the pane, as it would after Send
  to another chat, until the user removes it or closes the pane.

## Alternatives considered

- **Sending a Fail's annotations at once, in a message of their own.** It breaks ADR 0064's one message at the run's
  end, and the Dev Lead would see a screenshot before the failure it explains.
- **Putting the annotation details in the card.** The card is the project's file in git; screenshots and the page's
  captured markup are the user's data in the app's folder, as Send keeps them.
- **Attaching whatever is in the pane to the next Fail.** A user who annotates on one scenario and fails another
  would send the wrong screenshots; the open scenario owns what was made under it.
- **A separate preview setting for UAT.** The dev-server command already says a project has something to show, and
  the pane already says what's missing when it can't start.
