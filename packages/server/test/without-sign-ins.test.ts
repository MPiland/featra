/** BUG-97: what a tool printed goes to a log people may share, so no sign-in stays in it and the rest stays readable. */
import { expect, it } from "vitest";
import { refusedNote, REFUSED_COPY } from "../src/remote-refusal.ts";
import { withoutSignIns } from "../src/without-sign-ins.ts";

const TOKEN = "a1".repeat(18);

it.each([
  [`using ghs_123456_${TOKEN}.${TOKEN}.${TOKEN}-_x now`, "using *** now"],
  ['{"Authorization":"Bearer abc.def","Accept":"json"}', '{"Authorization":"Bearer ***","Accept":"json"}'],
  ['{"authorization": "abc"}', '{"authorization": "***"}'],
  [String.raw`"{\"Authorization\":\"token abc\"}"`, String.raw`"{\"Authorization\":\"token ***\"}"`],
  ["> Authorization: abc", "> Authorization: ***"],
  ["Authorization: Digest user=sam, response=abc\nHost: github.com", "Authorization: ***\nHost: github.com"],
  ["curl -H 'Authorization: Basic abc=' https://github.com", "curl -H 'Authorization: Basic ***' https://github.com"],
  ["password=p&ss#1", "password=***"],
  ["ran with NPM_TOKEN=abc NODE_ENV=test", "ran with NPM_TOKEN=*** NODE_ENV=test"],
  ['PGPASSWORD="two words" psql', "PGPASSWORD=*** psql"],
  ["one\nAPI_KEY=abc\ntwo", "one\nAPI_KEY=***\ntwo"],
  ["//registry.npmjs.org/:_authToken=abc", "//registry.npmjs.org/:_authToken=***"],
  ["https://example.com/back#access_token=abc&state=1", "https://example.com/back#access_token=***&state=1"],
])("shows %j as %j", (printed, shown) => {
  expect(withoutSignIns(printed)).toBe(shown);
});

it.each([
  "git@github.com:acme/app.git",
  "To github.com:acme/app.git",
  "9d19238b138836bb04f31cb0e6a35089eba62865",
  "remote: authorization failed",
  "error: token expired",
  "fatal: could not read Password for 'https://github.com': terminal prompts disabled",
  "exited with code=1, keys=2",
  "https://github.com/acme/app/pull/1?page=2#issue-3",
])("leaves %j as it is", (printed) => {
  expect(withoutSignIns(printed)).toBe(printed);
});

/** How long `work` takes, in ms. */
function msOf(work: () => unknown): number {
  const from = performance.now();
  work();
  return performance.now() - from;
}
// Far more than a scan that reads the text once takes, and far less than one that starts again at each word.
const SOON_MS = 1_500;

it.each([
  "x",
  "token",
  'token="',
  "://",
  "://a@",
  "?token",
  "authorization",
  "authorization:",
  "ghp_",
  "-",
  "password='",
])("is quick on 1 MB of %j", (part) => {
  const text = part.repeat(Math.ceil(1_000_000 / part.length));
  expect(msOf(() => withoutSignIns(text))).toBeLessThan(SOON_MS);
});

it("reads why git was refused quickly in a long line", () => {
  const said = "repository '".repeat(35_000);
  let note = "";
  expect(msOf(() => (note = refusedNote("It failed", said, "story")))).toBeLessThan(SOON_MS);
  expect(note).toBe(`It failed. ${REFUSED_COPY.other}`);
});
