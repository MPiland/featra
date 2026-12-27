/** What a tool printed, for the log, without the sign-ins in it (BUG-97): git, `gh` and a project's hooks print addresses. */
const HIDDEN: readonly (readonly [RegExp, string])[] = [
  // A name and password in an address: up to the last @ before its path, as a password may have one.
  [/:\/\/[^/\s]*@/g, "://"],
  [/([?&][\w-]{0,40}(?:token|secret|password|key|sig|signature|auth|code)=)[^&\s'"#]+/gi, "$1***"],
  [/(authorization: *(?:basic|bearer|token) +)\S+/gi, "$1***"],
  // GitHub's own tokens, wherever they stand.
  [/\b(?:gh[a-z]|github_pat)_\w{20,}/g, "***"],
];

export const withoutSignIns = (text: string): string =>
  HIDDEN.reduce((shown, [pattern, instead]) => shown.replace(pattern, instead), text);
