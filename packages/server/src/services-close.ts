/** How the server's services end (services.ts): in order, so nothing still running loses what it runs on. */

/** A service that follows projects: `close` stops it, then `idle` waits for what it had started. */
interface Follower {
  close: () => void;
  idle: () => Promise<void>;
}

export interface Closing {
  /** Stops hearing that projects closed. */
  stopListening: () => void;
  proof: { browser: { close: () => Promise<void> }; servers: { stopAll: () => void } };
  checks: { close: () => void };
  markDone: { close: () => void };
  /** In the order they are closed and waited for. */
  followers: readonly Follower[];
  needs: { close: () => void; ready: () => Promise<unknown> };
  settingsChanges: { idle: () => Promise<unknown> };
  chats: { close: () => void; flush: () => Promise<unknown> };
  watches: { close: () => void };
  roleWatches: { close: () => void };
  scanner: { close: () => unknown };
}

export async function closeServices(on: Closing): Promise<void> {
  on.stopListening();
  // The Browser pane's servers stop first, and their temporary checkouts go once their processes end (STORY-74).
  await on.proof.browser.close();
  on.proof.servers.stopAll();
  on.checks.close();
  on.markDone.close();
  for (const follower of on.followers) follower.close();
  on.needs.close();
  // A project watch still starting finishes against open watches, then stops itself.
  for (const follower of on.followers) await follower.idle();
  await on.needs.ready();
  await on.settingsChanges.idle();
  on.chats.close();
  await on.chats.flush();
  on.watches.close();
  on.roleWatches.close();
  await on.scanner.close();
}
