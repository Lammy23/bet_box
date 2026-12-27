# Bet Box

**Bet on how long a task will take. Then beat the clock.**

> I bet I could **tidy my desk in 10 mins**
>
> I bet I could **write the first paragraph in 15 mins**

[**Download for Windows**](https://github.com/Lammy23/bet_box/releases/latest) (free)

## Setup

1. Download and run the file ending in `setup.exe`. If Windows warns you, click **More info**, then **Run anyway**.
2. Open the app and click **Make the vault**. That's the folder your bets are saved in.
3. Type `tidy my desk in 10 mins` and press **Enter**. The clock starts.
4. Finish in time and you win. Finish late and it still counts as done.

## Why this app?

- **Starting is easier.** You only promise one small thing.
- **Bets stay short.** An hour at most, unless you change it.
- **You learn how long things really take.** Every bet is saved next to your guess.

## The four tabs

| Tab | What it's for |
| --- | --- |
| **Bets** | What you're doing now |
| **Projects** | Goals too big for one bet |
| **Pool** | Things you might do later, with no due dates |
| **Ledger** | How your past bets went |

## Your data

Your bets are plain text files on your computer. There's no account. The app only goes online to check for updates, and only if you ask it to.

<details>
<summary>Run it from the code</summary>

You need Node 24 or newer, Rust, and Tauri's Windows tools.

```
npm install
npm run tauri dev
```

</details>

[MIT licence](LICENSE)
