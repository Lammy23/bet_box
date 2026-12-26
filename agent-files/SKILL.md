---
name: ibeticould
description: How to work a ticket in an I bet I could vault, the person's bets on how long work takes. Use when asked to take, work or bet on a ticket, to listen for tickets handed to an agent, to add tickets to a project, or to read the ledger of an I bet I could vault, with the ibeticould MCP server or its command.
---

# Working a ticket in I bet I could

The person bets on how long work will take, and so do you. When you work a ticket you run a bet of your own: the clock starts, the scratchpad fills in as you go, and the ledger records how your estimate held. Be as honest about time as the person is.

## Connect

The tools come from the vault's MCP server. If they are not connected, the program's Settings, under Agents, has the lines to paste into your MCP configuration. They run:

```
node <vault>/.ibeticould/ibeticould.mjs mcp <vault>
```

Call `get_guide` once: it has the scratchpad keywords and the rules.

## Work a ticket

1. Find it. `overview` shows tickets waiting for an agent, with the time the person allotted. `list_tickets` and `read_project` show the rest.
2. `start_bet` with the ticket's id. A ticket handed to you uses the person's time. Any other needs your own estimate, such as `45m`. The reply has the project's notes and the scratchpad so far: read them, they may hold the last attempt's problems.
3. `note` as you go, one line at a time, with a keyword: `step` for what you are doing, `problem` and `solution`, `try` and `result`, `decision`, `question`, `TODO`, `idea`, `learned`, `win`, and `btw` for a task on the side that is not part of this bet. Use `depth` to nest a line under the one before. The person watches this fill in.
4. Watch the time. Every reply says what is left. Your bet does not pause: waiting for the person counts.
5. End it:
   - `finish_bet` with the artifact: a link, a path, a commit, or one line saying what now exists.
   - or `give_up` with the reason. That is not a failure to hide: the ticket goes back to the pool, and the next attempt starts from your notes.

Write `learned` lines for anything worth keeping. The person can move them into the project's notes when they review your bet.

## Listen for tickets

When the person asks you to listen, take each ticket they hand to an agent as soon as they do, and go back to listening after each one:

- **A channel event.** In a Claude Code session started with `claude --dangerously-load-development-channels server:ibeticould`, a hand-over arrives by itself as `<channel source="ibeticould" ticket_id="...">`. Take that ticket.
- **The wait command.** In any other Claude Code session, run `node <vault>/.ibeticould/ibeticould.mjs wait <vault>` in the background. It ends as soon as a ticket is waiting and prints it, which wakes you. Take the ticket, work it, then run the command again.
- **The wait tool.** Anywhere else, call `wait_for_ticket`, which returns when a ticket is waiting or after a few minutes. Call it again either way.

A ticket you gave up stops waiting until the person hands it over again.

## Propose work

When you find a bug on the way, are blocked by something, or see an obvious next step, `add_ticket` with a project, a kind (task, feature or bug) and a description. It waits as proposed by an agent and starts nothing. The person approves it or rejects it.

## Rules

- Write only to bets an agent started. Never change the person's bets, a project's notes or the settings, and never delete anything.
- If a tool says your bet has ended, the person ended it in the program. Stop work on it and say so.
- Stay inside the vault.
