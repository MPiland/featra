/** Sending to the desktop host over Node's IPC (ADR 0015). */
import type { ServerMessage } from "./host-messages.ts";

/** The end of the channel this process sends on: its own `process`, or a child's handle. */
export interface HostChannel {
  connected: boolean;
  send?: (message: ServerMessage) => unknown;
}

/**
 * Sends `message` to the host while the channel is open. Once the host is gone nothing is sent: Node would raise the
 * closed channel as an error, and a chat's session ending as the host goes (its turn's end tells the host, STORY-83)
 * still sends.
 */
export const hostSender = (channel: HostChannel) => (message: ServerMessage) =>
  channel.connected && channel.send?.(message);
