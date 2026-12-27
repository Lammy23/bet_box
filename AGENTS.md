# Working on bet_box

`plan.html` is the original plan, not a list of what to do next.

**Check your work:** `npm test` and `npm run typecheck`.

## Run it

- Start the window with `npm run tauri dev`, never `npx tauri dev`. It uses port 1420, or the next free one, so read the address it prints.
- Saved settings belong to one address: a run on 1431 doesn't see what a run on 1420 saved.
- To test the real window, set `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9223"` first, then drive it through that port. Real key presses go to whichever window is in front, which may be Lammy's.
- Close only the copy you started, by its process ID (`taskkill /PID <id> /T /F`). Closing it by name also closes Lammy's installed copy.

## Rules in the code

- `src/core` imports only from itself, colours come from the tokens, and every key is in `key-list.ts`. Tests check all three.
- Show, hide or move the pill only through `pill.rs`, never through Tauri, or it steals the keyboard.
