# What is left: M6 and M7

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

## M6: tickets, and projects that finish

The rules are already in `src/core` with tests (`pool-standing.ts`,
`project.ts`, `ledger-stats.ts`). This milestone is screens.

1. `T` on a project makes a ticket: a pool line with a project and a kind.
   The pool's edit dialog gains project, kind and description.
2. A project lists its open tickets (`openTickets`). The ledger row shows
   the kind. The result sheet can pick an open ticket as the next bet.
3. `C` on a project asks for a closing line and says how many tickets are
   still open. Done projects fold under their own heading with totals, a
   strip of outcomes and how the estimates ran, and can be brought back.
4. The composer says "In X, bets take about 1.4× the estimate." from
   `estimateRun`, once the project has five finished bets.
5. Tests, plan entry, commit. "Done when" is in `plan.html`, M6.

## M7: agents

1. A command line, `cli/ibeticould.ts`, with `mcp <vault>` and
   `check <vault>`, bundled into one `.mjs`. Copy and adapt Type Card's
   `src/mcp/protocol.ts`, `cli/`, `tools/bundle-cli.ts` and its tests.
   Type Card is read-only.
2. Twelve tools: `get_guide`, `overview`, `list_tickets`, `read_project`,
   `read_bet`, `ledger`, `add_ticket`, `start_bet`, `note`, `time_left`,
   `finish_bet`, `give_up`. An agent adds pool lines and writes only to its
   own bets. Its bets do not pause. Every call reads the files afresh and
   stays inside the vault.
3. In the program: `A` on a ticket hands it to an agent with a time. The
   agent's live card carries its name and has no Pause. Review opens the
   result sheet from the finished bet. The ledger keeps agents' numbers
   apart.
4. The kit written into the vault (`AGENTS.md`, the skill, the bundled
   command, `kit.json`), never over a file the person changed. Settings,
   Agents: the lines to paste.
5. A test that speaks the protocol to the real command. Plan entry, commit.

## Things that bite

- The two source folders are read-only: `Timeboxing_Todo_List_App` and
  `Type_Card`. Nothing is ever deployed or changed in the Firebase project.
- To check the real window by machine: `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9223" npm run tauri dev`,
  then drive it over that port. End it with `taskkill /IM i-bet-i-could.exe /F`.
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
