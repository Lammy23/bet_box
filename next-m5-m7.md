# M5 to M7 are done

Written on 15 November 2026, part way through M5, and brought up to date
when M5 landed the same day. `plan.html` is still the whole brief. This is
the short order of work. M0 to M5 are committed, each with its own entry
in "Built so far" at the top of `plan.html`, which also says what of each
was checked and what is yours to try.

## M5 is done

The pill (`pill.html`, `src/pill/`, `src-tauri/src/pill.rs`), closing and
quitting, the alarm, away, finishing earlier, the four keys from any
program and their settings. What was checked in the real window, and what
differs from the plan, is under M5 in `plan.html`.

## M6 is done

Tickets, a project's open tickets, finishing and bringing back projects,
the kind in the ledger, a ticket as the next bet, and the line about how a
project's estimates run. What was checked is under M6 in `plan.html`.

## M7 is done

The command line with the MCP server and the checker, bundled into one
file; the twelve tools; handing over a ticket with A; an agent's card,
Review and its numbers; the files a vault holds for agents; and Settings,
Agents. What was checked is under M7 in `plan.html`. M8, the installer, is
next, and starts when you say so.

## Things that bite

- The two source folders are read-only: `Timeboxing_Todo_List_App` and
  `Type_Card`. Nothing is ever deployed or changed in the Firebase project.
- To check the real window by machine: `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9223" npm run tauri dev`,
  then drive it over that port. End only the copy you
  started, by its process id (`taskkill /PID <id> /T /F`). Never end it by
  name: that closes the installed copy too.
- `npm run dev` and `tauri dev` both want port 1420. Stop one first.
- Files copied from Type Card may carry CRLF. Make them LF before editing.
- `src/core` imports nothing but itself, no colour is written outside the
  tokens, and every key is in `key-list.ts`. Tests hold all three.
- Type Card's dev server also wants port 1420. To run this program while it
  holds the port, pass `--config` with `build.devUrl` and
  `build.beforeDevCommand` on another port (`npx vite --port 1431
  --strictPort`). What the program keeps in its webview's storage is kept
  per address, so a run on 1431 does not see what a run on 1420 remembers.
- The pill is shown and moved with Windows' own calls in `pill.rs`. Never
  show, hide or restyle it through Tauri: tao would then show it with
  `SW_SHOW` and take the keyboard, and its idea of the window would fight
  this one.
- Keys pressed as real input (`keybd_event`, `SendInput`) go to whatever
  window is in front at that moment, which may be one of yours. Drive the
  pages through the debugging port, and press real keys only for the keys
  from any program, with a window of the check's own in front and checked
  just before.
