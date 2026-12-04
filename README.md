# 🛷 Sleigh Race (Kanerace)

A small multiplayer Christmas browser game for the last team meeting before Christmas.
The host shares the race screen in Microsoft Teams; everyone plays on their own phone or PC
by tapping **left and right alternately**. Up to 12 players, no login, 3 heats of max 30 s.

- Node.js 20+, Express, Socket.IO 4, `qrcode`. No framework, no build step, no database.
- All game logic and timing run on the server (`game.js`); clients only send input.
- English by default; the host can switch everything (host and player screens) to Danish.

```
server.js        Express + Socket.IO + game loop
game.js          pure game logic (state machine, taps, obstacles, points) – unit tested
i18n.js          all texts, English + Danish (used by server and browser)
public/          index.html, play.* (player), host.* (big screen), shared.css, common.js
tools/bots.js    simulates N players
tools/smoke.js   end-to-end check against a running server
test/            unit tests for game.js (node --test)
render.yaml      Render Blueprint (free web service)
```

## Run locally

```powershell
npm install
npm start
```

- Host screen: <http://localhost:3000/host?key=test>
- Player: <http://localhost:3000/play>

Locally the host key is `test` unless you set `HOST_KEY`
(PowerShell: `$env:HOST_KEY = "something"; npm start`).
The key is removed from the address bar after loading and kept in `sessionStorage`,
so a reload does not need it and it is not visible in the Teams screen share.

## Test

```powershell
npm test                                        # unit tests of game.js
node tools/bots.js http://localhost:3000 12      # 12 fake players (Ctrl+C to stop)
node tools/bots.js http://localhost:3000 8 7 --polling   # force long-polling
node tools/smoke.js http://localhost:3000 test   # end-to-end checks (plays 3 heats, ~2 min)
```

`bots.js <url> <count> [taps-per-sec]` connects bots that tap alternately with some jitter,
occasionally tap the same side twice (ignored by the server) and solve obstacles after
0.5–2 s (1 in 10 answers is wrong on purpose). In hard mode they also jump snowballs with human-like
timing, so some of them crash. Bot #1 prints each heat's result.

Start the bots, open the host page, press **Start heat** and watch them race.
Add `?polling=1` to `/play` or `/host` to force Socket.IO long-polling in the browser.

### Test from a phone without deploying (Cloudflare Quick Tunnel)

No account needed. Install `cloudflared`
(`winget install --id Cloudflare.cloudflared`), then while `npm start` runs:

```powershell
cloudflared tunnel --url http://localhost:3000
```

It prints a `https://<random>.trycloudflare.com` address. Open
`https://<random>.trycloudflare.com/host?key=test` on the PC – the QR code then points to the
tunnel address, so phones can scan it directly.

## Deploy on Render (free)

1. Push this folder to a GitHub repository.
2. In Render: **New → Blueprint**, pick the repo. Render reads `render.yaml`
   (free web service, `npm ci`, `node server.js`, health check `/healthz`).
   (Alternative: **New → Web Service** with the same build/start commands.)
3. When asked, set **`HOST_KEY`** to a secret of your choice.
4. The app gets an address like `https://kanerace-xxxx.onrender.com`.
   - Host: `https://kanerace-xxxx.onrender.com/host?key=<HOST_KEY>`
   - Players: `https://kanerace-xxxx.onrender.com/play` (shown as QR code + text on the host screen;
     it is built from the address the host page was opened on, nothing is hard-coded).

Known limits of the free plan (fine for this game):

- The service **sleeps after 15 minutes** without traffic and takes ~1 minute to wake up.
  → **Open the host page 3–5 minutes before the meeting.** While anyone is connected the game
  keeps itself awake (clients ping the server every 20 s).
- Everything is in memory, so a restart/redeploy clears players and points.
  Players rejoin automatically with their saved name (their points from before the restart are lost).
- If `HOST_KEY` is missing on Render, the server makes up a random key and prints it in the Render log.

## How to play

1. The host opens `/host`. Players scan the QR code (or type the URL) and enter a name and pick a character.
2. The host chooses heats (1–5), language (EN/DA), obstacles on/off and difficulty (Normal/Hard), then presses **Start heat**.
   A **Practice heat** gives no points.
3. 3-2-1 on everyone's own screen, then tap **left/right alternately** (phone: two big buttons;
   PC: **A** and **L** or **← →**, or click the buttons). Same side twice does nothing; holding a key does nothing.
   The server counts at most 12 valid taps per second.
4. At ~30 % and ~65 % of the track an **obstacle** appears on the player's own screen: tap the right
   symbol (PC: keys 1–3). Wrong = frozen 1.5 s and a new obstacle. It disappears after 5 s anyway.
5. 100 steps to the finish. The heat ends when all connected players are in, or after 30 s.
   Points: 10, 8, 6, 5, 4, 3, 2, 1, then 1 for everyone else. Same step at time-out = shared place.
6. **Hard mode** (Difficulty → Hard in the lobby) adds:
   - **Rolling snowballs** at ~15 %, ~48 % and ~82 % of the track. A snowball rolls towards your sled
     (it takes a random 1.5–2.3 s to arrive); press **JUMP** (phone: the big button; PC: **Space**, **↑** or **W**)
     so you are in the air when it reaches you – i.e. while it is in the green zone.
     - The first **0.5 s** of presses are ignored (the button says "Get ready…"), so leftover taps from racing don't count.
     - Jumping too early is harmless: you hop, land, and can jump again once the button is ready (~0.8 s).
     - Pressing while in the air or waiting pushes your next jump back a little, so mashing the button doesn't work.
     - Still on the ground when it arrives = crash, 2 s frozen. The server compensates up to 300 ms of network delay.
   - **Trickier obstacles**: either 4 symbols instead of 3 (PC: keys 1–4), or an **arrow sequence** like ↑ ← ↓ to enter
     in order (phone: arrow buttons; PC: arrow keys or W A S D). A wrong arrow freezes you as usual.
   Hard mode works with obstacles off too (then only snowballs).
7. After the last heat: **Show final standings** → podium → **New game**.

Host controls always available: **Abort heat** (heat is replayed, no points) and **Reset game**
(points cleared, players stay). Hover a player card in the lobby and click **×** to remove a player.
Players who lose the connection are shown greyed out and get back in automatically (same name and points);
they are kept for 10 minutes. Players joining during a heat join from the next heat.

## Checklist for the meeting day

- [ ] Open the host page (`/host?key=…`) 3–5 minutes before and wait until the QR code is shown (server is awake).
- [ ] In Teams, share **only the browser window**, not the whole screen.
- [ ] Paste the player URL (shown under the QR code) in the Teams chat for PC users who can't scan.
- [ ] Choose language and number of heats, and wait until everyone is in the lobby.
- [ ] Optionally run a **Practice heat** (no points) first.
- [ ] Remember: Teams screen sharing lags 1–3 s – players should watch their **own** screen while racing.
