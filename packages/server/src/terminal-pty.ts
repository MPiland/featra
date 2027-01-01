/**
 * What the terminals need of node-pty on Windows and it doesn't offer (STORY-27, ADR 0077). These are its own inner
 * parts, as of 1.2.0-beta.19, so they are only reached here, and a test fails when a version has moved them.
 *
 * - Its input socket has no error listener: text written just after the shell ended would end the server
 *   (microsoft/node-pty#976, #942).
 * - It tells an exit once its output closes, which a program left in the console prevents.
 * - The thread that reads the output isn't always ended with the terminal (microsoft/node-pty#1025).
 */
/* oxlint-disable no-underscore-dangle -- the names are node-pty's own */
import type { Socket } from "node:net";
import type { IPty } from "node-pty";

interface Agent {
  inSocket: Socket;
  outSocket: Socket;
  _conoutSocketWorker: { dispose: () => void };
  _$onProcessExit: (code: number) => void;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const canListen = (value: unknown) => isObject(value) && typeof value.on === "function";

function isAgent(value: unknown): value is Agent {
  if (!isObject(value) || !canListen(value.inSocket) || !canListen(value.outSocket)) return false;
  const reader = value._conoutSocketWorker;
  return isObject(reader) && typeof reader.dispose === "function" && typeof value._$onProcessExit === "function";
}

/** The parts of a terminal just started; null when this node-pty doesn't have them. */
export function windowsParts(shell: IPty) {
  const agent: unknown = Reflect.get(shell, "_agent");
  if (!isAgent(agent)) return null;
  return {
    /** Tells when the terminal's pipes fail, rather than the server ending on it. */
    onPipeError(tell: () => void) {
      agent.inSocket.on("error", tell);
      agent.outSocket.on("error", tell);
    },
    /** Tells the moment the shell ends. */
    onShellEnd(tell: () => void) {
      const told = agent._$onProcessExit;
      agent._$onProcessExit = (code) => {
        told.call(agent, code);
        tell();
      };
    },
    /** Ends the thread that reads the output, once nothing has come for a second. For a terminal that was closed. */
    letGo: () => agent._conoutSocketWorker.dispose(),
  };
}
