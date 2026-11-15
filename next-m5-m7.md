# What is left: M5 to M7

Written on 15 November 2026, when the build stopped part way through M5.
`plan.html` is still the whole brief. This is the short order of work.
M0 to M4 are committed and tested by hand. Each milestone gets its own
commit and its own entry in "Built so far" at the top of `plan.html`.

## Where M5 stands

Done and tested (in the commit "M5, part one"):

- Rust: `src-tauri/src/alarm.rs` keeps the time and plays a chime built in
  memory. `src-tauri/src/away.rs` watches idle time and emits `away-back`
  with `{since, until}`. Commands in `lib.rs`: `column_ready`, `alarm_set`,
  `alarm_test`, `away_watch`, `quit`. The global shortcut plugin is added.
- Core: `finishMoment` and `runsOutAt` in `bet-machine.ts`. The vault
  settings `alarm`, `alarmRepeatMinutes`, `awayMinutes`.
- Machine settings in `src/settings.ts`: `pill`, `pillOpacity`,
  `pillPlace`, `globalKeys`.
- Written, not yet used by any screen: `src/app/column.ts` (put away, bring
  back, quit, pill state, alarm, away) and `src/app/global-keys.ts`
  (register the four keys, say which failed).

Nothing of M5 has been checked in the real window yet. The three untried
things are still untried: a see-through window on top, a sound while the
column is hidden, a key from another program.

## M5, what is left

1. **The pill window.** `pill.html`, `src/pill/main.tsx` and its stylesheet.
   Add it to Vite's inputs, to `tauri.conf.json` (label `pill`, about 132 by
   44, no frame, transparent, on top, not in the taskbar, not focusable,
   hidden) and to the capability's windows. Do its sizing, showing and
   hiding in Rust (`pill.rs`), so it grows with its right edge fixed in one
   move and never takes the keyboard. tao already shows a non-focusable
   window without activating it. The column sends `pill-state`; the pill
   sends `pill-action`.
2. **What the pill shows.** Time left and a line that empties. Overtime is
   ember, solid, with a `+`. Paused says so and dims. Under the pointer it
   grows to the text with Pause, Done and Give up. A click brings the column
   back in focus mode with the caret in the scratchpad. It drags, and
   remembers its place.
3. **Closing the column.** In `Frame.tsx`: with a live bet, the close button
   and `Ctrl+W` put it away (minimise when the pill is set to never).
   `Ctrl+Q` quits, and asks first with a live bet. In Rust, exit the program
   when `main` is destroyed, since the pill window would keep it alive.
4. **Alarm.** An effect in `Frame.tsx` calls `setAlarm` with `runsOutAt` of
   the person's own running bets. `F2` turns sound off and on, and the
   status bar says "Sound off". Agents' bets never ring.
5. **Away.** `watchAway` while an own bet runs. On `away-back`, the live
   card, focus mode and the pill ask "Away 23m, since 14:02. Count it as a
   pause?" with Count it (`countAway`) and Keep the time.
6. **Finished earlier.** A "when" field in `EndBet.tsx`, read with
   `finishMoment`, showing the outcome it gives. `finishNow(store, id, at)`.
7. **Keys from any program.** Call `registerGlobalKeys` from `Frame.tsx`:
   column, park (a one-line box where the pill sits), done, pause.
8. **Settings.** Sections Alarm, Pill and Keys. Add `F2`, `Ctrl+W`,
   `Ctrl+Q` and the four global keys to `key-list.ts`.
9. **Check and commit.** Run the "done when" on line 843 of `plan.html` in
   the real window, add the plan entry, commit.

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
