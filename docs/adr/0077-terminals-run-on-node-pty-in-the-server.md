# 0077 — Terminals run on node-pty in the server process, and end with everything they started

Date: 2026-12-31 · Status: proposed

## Context

STORY-27 gives a session real terminals. A real terminal needs a pseudoterminal from the system, which Node doesn't
offer, so it needs a library with a binary for each system. Until now the installed app carried no such binary: its
`node_modules` held only the Agent SDK (ADR 0040). The library must be free to use, well kept, and must not download or
build anything on the user's computer. And when a terminal or Featra closes, nothing it started may be left running.

## Decision

- **node-pty 1.2.0-beta.19, pinned.** Microsoft's own library, MIT, the one VS Code uses, which depends on this
  beta or a later one (`^1.2.0-beta.19`). Its package holds ready-made binaries for Windows, macOS and Linux, x64 and arm64. A beta is taken because the
  stable version has no Linux binary.
- **Its install scripts stay blocked** (`allowBuilds: node-pty: false`). They were read: they check that the binaries
  are there, build them from source if not, and tidy up. They download nothing, and the app doesn't need them.
- **Terminals belong to the server process**, not to Electron's main process or a page. The library loads when the first
  terminal opens. For now only the desktop host can ask for one, over its own channel, and only in an open project. No
  agent can.
- **The installer carries only what runs:** the library's scripts and this system's binaries. Debug symbols (over 10 MB
  on Windows), sources, install scripts, the other systems' binaries and `node-addon-api`, which only a build needs,
  stay out.
- **The universal macOS app keeps both processors' binaries side by side** (`mac.x64ArchFiles`). They are in both builds
  that are joined, and the joining tool refuses equal binaries it isn't told about.
- **On Windows, the console host that comes with node-pty is used** (`useConptyDll`), not the system's. With the
  system's, a program whose parent had ended stayed alive after the terminal was closed the way we close it, and
  node-pty looks up process ids to kill seconds later, when another program may have them.
- **A terminal is ended with what it started:**
  - Windows: first the shell's process tree (`taskkill /T`), only while the shell runs. node-pty holds the process open
    until just before it tells of the end, so it's very unlikely that the number is another program's by then, and the
    program's name is checked too. Then the console is closed, which ends what had left the tree. This
    includes a window opened from the terminal. A shell that ends by itself has its console closed at once, with what it
    left running there.
  - macOS and Linux: each job of a shell has a process group of its own, so ending the shell's group isn't enough. Every
    process on the shell's terminal or under the shell is hung up, as when a terminal window closes, and killed if it is
    still there after a second. That time lets a shell save its history. Once the shell has ended, the next terminal may
    get the same device name. So from then on only the processes seen before are killed, known by number and start time,
    with what runs under them. Without a working `ps`, only the shell is ended, and the system hangs up what ran in front.
  - `ps` and `taskkill` have a time limit, so one that hangs can't hold up a close or a quit.
- **Three inner parts of node-pty are used on Windows**, as it offers no other way, all in
  `packages/server/src/terminal-pty.ts`: its pipes, for their errors (text typed just after `exit` otherwise ends the
  whole server, microsoft/node-pty#976 and #942), the moment the shell ends (it tells an exit only when its output closes,
  which a program left running prevents), and the thread that reads the output (microsoft/node-pty#1025). A test fails
  when a version has moved them, and the server logs a line when it runs without them.
- **Quitting ends the terminals at once**, beside the dev servers and before the slower services close, and none opens
  after that. The server exits once both are done.
- **@xterm/xterm for the pane** (the pane itself is still to be built). MIT, about 89 KB compressed, plus
  @xterm/addon-fit. It has a screen reader mode and a minimum contrast, and works within the app's content security
  policy: it runs no generated code and only adds style elements, which the policy allows.

## Rejected

- **node-pty 1.1.0**, the stable version: no Linux binary, and its macOS helper isn't marked as executable, so no
  terminal starts there without a repair.
- **@homebridge/node-pty-prebuilt-multiarch 0.15.0**: a fork with binaries for more systems and signed proof of how they
  were built. It is a little behind node-pty's beta and has far fewer users. It is what to use if node-pty's beta turns
  out badly.
- **@lydell/node-pty**: the same beta in smaller packages, kept by one person.
- **The stable version with a Linux binary of our own.** We would have to build it on an old enough Linux to run
  everywhere, for x64 and later arm64, keep it, answer for where it came from, and build it again with each update. Users
  would run a binary nobody else runs, while VS Code's users run the beta's. It would also be older code: the stable
  version still needs its macOS helper repaired, and its macOS version leaves files open, which the beta fixed.

## Consequences

- We rely on a beta. An update is a decision of its own, made with the installed-app check, not a routine one.
- **If this beta never becomes a stable version**, what we have keeps working: the version is pinned and its package holds
  the binaries. We would lose fixes made only elsewhere, security fixes included, and in time a new Electron or system
  may need one. The betas may also change how the library is called. The way out is the fork named above, which is called
  the same way, or a build of our own. Only `packages/server/src/terminal.ts` and `terminal-pty.ts` use the library, so a
  change stays there and in the packaging.
- **When the library can't load** (a missing or blocked binary, a system too old), only terminals are missing. It loads
  when a terminal is first asked for, so the app starts and all else works. That terminal is reported as ended, with the
  reason, and the pane shows it. A crash inside the library would be worse: it ends the server, with the agents and
  terminals in it, and the desktop starts the server again on its next use.
- The library's binaries are Microsoft's, but only the Windows console host (`conpty.dll`, `OpenConsole.exe`) is signed
  by them. Nothing proves how the others were built beyond npm's own signature. Once Featra is signed, all of them are
  signed with it; on macOS that includes `spawn-helper`.
- Linux needs glibc 2.28 or later, which Electron's own needs cover. A system with musl, such as Alpine, isn't supported.
- **When the server is killed rather than closed:** on Windows everything in its terminals ends with it. On macOS and
  Linux the system hangs up the shell and what runs in the front. A background job then ends only if the shell passes
  that on: bash did, `sh` didn't.
- **What can't be ended on macOS and Linux:** a program that made itself a daemon, and a background job left behind by a
  shell the user ended with `exit`. Neither can be told from any other program afterwards.
- **Another limit there:** a terminal opened in the instant one `ps` listing is being made could still be taken for the
  closing one's, and be ended with it. It was never seen in 160 tries.
- The installed-app check runs a terminal in each installer job: output, resizing, closing, quitting and a killed
  server, on macOS once for each processor.
- **It works in the installed app on Windows, macOS and Linux:** all those checks passed in CI run 53098941626 (commit
  45754297), on macOS as arm64 and, through Rosetta, as x86_64. They start the installed app's own program and server
  without its window.
- **Not checked:** a terminal under the AppImage's own start script, which sets variables of its own. On Linux the check
  starts the program inside the unpacked AppImage.
- **The installers grow by about 1% or less.** Sizes in bytes, before (CI run 53039952438) and after:

  | Installer | Before      | After       | Added     |
  | --------- | ----------- | ----------- | --------- |
  | Windows   | 127,702,796 | 128,930,119 | 1,227,323 |
  | macOS     | 455,625,249 | 455,775,676 | 150,427   |
  | Ubuntu    | 132,499,953 | 132,576,936 | 76,983    |
