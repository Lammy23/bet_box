# This folder is an I bet I could vault

I bet I could is a desktop program for betting on how long work will take: "I bet I could write the importer in 45m". The clock starts, the bet is won, done in overtime or given up, and the ledger shows how estimates really run. This folder is where it keeps everything, as plain files.

## What is here

- `bets/<year-month>/*.md`: one bet each. A header of `key: value` lines between `---`, then its scratchpad.
- `projects/*.md`: one project each: a goal too big for one bet. The body is its notes.
- `pool/*.md`: one pool line each. A line with a project and a kind (task, feature, bug) is a ticket. The body is its description.
- `settings.json`: the rules of bets, such as the longest bet allowed.
- `.ibeticould/ibeticould.mjs`: the server agents use, and a checker. It needs only Node.
- `.claude/skills/ibeticould/`: how to work a ticket, for an agent.

The program watches this folder, so a change shows up in it as soon as it lands.

## How an agent works here

Use the MCP server, which keeps to the program's rules: `node .ibeticould/ibeticould.mjs mcp .` in this folder. Its tools read the vault, add tickets, and run bets of the agent's own. The skill in `.claude/skills/ibeticould` says how to work a ticket.

- To take work as the person hands it over, listen: `node .ibeticould/ibeticould.mjs wait .` ends as soon as a ticket is waiting for an agent. The skill says more.
- Add work as tickets. Nothing an agent adds starts by itself.
- Write only to bets an agent started. Never change the person's bets, a project's notes or `settings.json`, and never delete a file.
- After editing any file by hand, run `node .ibeticould/ibeticould.mjs check .`, which names any file the program could not use.

The program wrote this file and keeps it up to date. If you change it, it is left as you made it.
