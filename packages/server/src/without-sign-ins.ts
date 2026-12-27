/**
 * What a tool printed, for the log, without the sign-ins in it (BUG-97): git, `gh` and a project's hooks print addresses,
 * headers and settings, and people share logs. Each pattern reads the text once, however long: a hook may print a lot.
 */
const HIDDEN: readonly (readonly [RegExp, string])[] = [
  // A name and password in an address: up to the last @ before its path, as a password may have one.
  [/:\/\/[^/\s]*@/g, "://"],
  // In an address's query or fragment.
  [/([?&#][\w-]{0,40}(?:token|secret|password|key|sig|signature|auth|code)=)[^&\s'"#]+/gi, "$1***"],
  // A setting: `password=`, `NPM_TOKEN=`. Its value may be quoted.
  [
    /(?<![\w?&#-])([\w-]{0,40}(?:token|secret|passw(?:or)?d|_auth|(?:_|api-?|access-?)key)=)(?:"[^"\r\n]*"|'[^'\r\n]*'|\S+)/gi,
    "$1***",
  ],
  // A header, as a line or in JSON: its scheme stays.
  [
    /(authorization["'\\]{0,3}[ \t]{0,9}[:=][ \t]{0,9}["'\\]{0,3}(?:(?:basic|bearer|token)[ \t]{1,9})?)[^"'\\\r\n]+/gi,
    "$1***",
  ],
  // GitHub's own tokens, wherever they stand: some have dots.
  [/\b(?:gh[a-z]|github_pat)_[\w.-]{20,}/g, "***"],
];

export const withoutSignIns = (text: string): string =>
  HIDDEN.reduce((shown, [pattern, instead]) => shown.replace(pattern, instead), text);
