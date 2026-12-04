# 🛷 Sleigh Race

A small multiplayer Christmas browser game for a team meeting. The host shares the race screen
(e.g. in Microsoft Teams), and up to 12 players race on their own phone or PC by tapping
**left and right alternately**. No login, no database, no build step.

## Requirements

- Node.js 20 or newer (24 LTS recommended)
- Nothing else. Dependencies are Express, Socket.IO and `qrcode`.

## Run locally

```bash
git clone https://github.com/millecla/xmas-game.git
cd xmas-game
npm install
npm start
```

| Screen | URL |
| --- | --- |
| Host (big screen) | <http://localhost:3000/host> (key `test`) |
| Player | <http://localhost:3000/play> (also shown as a QR code on the host screen) |

Check that it runs: `npm test` (unit tests), and with the server running:
`node tools/bots.js http://localhost:3000 8` adds 8 fake players.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST_KEY` | `test` locally | Secret that unlocks the host screen. Open `/host` and type it into the form; it is never read from the URL. Required (at least 12 characters, not `test`) when `NODE_ENV=production` or the app runs on Render, otherwise the server refuses to start. |

**Always set `HOST_KEY` when the app is reachable from the internet.**

## Hosting

Any Node.js host works: `npm ci`, then `node server.js`. Requirements for the host:

- **One instance only.** All state is in memory, so a restart clears players and points.
- WebSockets are used when available. Long-polling works as a fallback.
- HTTPS proxies are fine. The QR code is built from the address the host page was opened on.
- Health check: `GET /healthz` returns `ok`.

**Render (free):** **New → Blueprint**, pick this repo (`render.yaml` is included), and set
`HOST_KEY` when asked. The free plan sleeps after 15 minutes without traffic, so open the host
page a few minutes before the meeting.

**Phone test without deploying:** start with a strong key (`HOST_KEY=$(openssl rand -base64 18) npm start`),
run `cloudflared tunnel --url http://localhost:3000`, open `https://<random>.trycloudflare.com/host`
(so the QR code points at the tunnel) and type the key into the form. A Quick Tunnel is open to anyone
with the link, so close it after the game.

## Gameplay

1. The host opens `/host`. Players scan the QR code, enter a name and pick a character.
2. The host chooses the number of heats (1-5), the language (English/Danish), obstacles on/off
   and the difficulty, then presses **Start heat**. A **Practice heat** gives no points.
3. After a 3-2-1 countdown, tap **left and right alternately** to move your sled.
   Phone: the two big buttons. PC: **A** / **L** or **← / →**. Tapping the same side twice does nothing.
4. **Obstacles** pop up on your own screen during the race. Tap the matching symbol (PC: keys 1-3).
   A wrong answer freezes you for 1.5 s.
5. The first to reach 100 steps wins. A heat ends when everyone has finished, or after 30 s.
   Points per heat: 10, 8, 6, 5, 4, 3, 2, 1, then 1 point for everyone else.
6. **Hard mode** adds rolling snowballs: press **JUMP** (PC: **Space** / **↑** / **W**) while the
   snowball is in the green zone, or you crash and freeze for 2 s. Obstacles get harder too
   (4 symbols, or an arrow sequence to enter in order).
7. After the last heat, the host shows the final standings and a podium.

Players who lose their connection rejoin automatically with the same name and points.
The host can abort a heat (it is replayed), reset the points or remove a player.

**Tip:** Teams screen sharing lags 1-3 s, so players should watch their own screen while racing.
