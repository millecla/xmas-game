'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { Game, PHASE, AVATARS } = require('./game');
const I18N = require('./i18n');

const PORT = Number(process.env.PORT) || 3000;
const TICK_MS = 100;      // game loop + host `race` updates (10/s)
const ME_EVERY_MS = 250;  // player `me` updates (4/s)

const IS_PROD = !!process.env.RENDER || process.env.NODE_ENV === 'production';
let HOST_KEY = process.env.HOST_KEY;
if (IS_PROD) {
  // In production the key must be configured. It is never generated or printed,
  // so it cannot end up in a log that others can read.
  if (!HOST_KEY || HOST_KEY.length < 12 || HOST_KEY === 'test') {
    console.error('[kanerace] HOST_KEY must be set to a secret of at least 12 characters in production. Refusing to start.');
    process.exit(1);
  }
} else if (!HOST_KEY) {
  HOST_KEY = 'test';
  console.warn('[kanerace] HOST_KEY is not set - using "test" (local development only).');
}

function keyMatches(key) {
  if (typeof key !== 'string') return false;
  const a = crypto.createHash('sha256').update(key).digest();
  const b = crypto.createHash('sha256').update(HOST_KEY).digest();
  return crypto.timingSafeEqual(a, b);
}

const game = new Game({ lang: I18N.DEFAULT_LANG });

// ---------- HTTP ----------

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

const pub = path.join(__dirname, 'public');
app.get('/healthz', (req, res) => res.type('text/plain').send('ok'));
app.get('/i18n.js', (req, res) => res.sendFile(path.join(__dirname, 'i18n.js')));
app.get('/host', (req, res) => res.sendFile(path.join(pub, 'host.html')));
app.get('/play', (req, res) => res.sendFile(path.join(pub, 'play.html')));

// QR code + join URL, built from the address the host page was actually opened on.
app.get('/api/join-info', async (req, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  if (!/^[a-z]+$/i.test(proto) || !/^[\w.\-:[\]]+$/.test(host)) return res.status(400).send('bad host');
  const url = `${proto}://${host}/play`;
  try {
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#071d17', light: '#fbf7ee' } });
    res.set('Cache-Control', 'no-store').json({ url, shortUrl: `${host}/play`, svg });
  } catch (err) {
    console.error('[kanerace] QR error', err);
    res.status(500).send('qr failed');
  }
});

app.use(express.static(pub, { extensions: ['html'] }));

const server = http.createServer(app);
// Default transports: WebSocket with long-polling fallback (for strict corporate firewalls).
const io = new Server(server, {
  pingInterval: 20000,
  pingTimeout: 25000,     // phones may pause briefly when switching apps
  maxHttpBufferSize: 10_000,
});

// ---------- realtime ----------

const socketOfPlayer = new Map(); // playerId -> socket

function broadcastState() {
  io.emit('state', game.publicState());
}

function sendMe(playerId) {
  const s = socketOfPlayer.get(playerId);
  if (s) s.emit('me', game.meSnapshot(playerId));
}

function isObj(x) {
  return x !== null && typeof x === 'object';
}

io.on('connection', (socket) => {
  socket.data.role = null;
  socket.data.playerId = null;

  // Wrap handlers so a bad payload can never crash the server.
  const on = (event, fn) => socket.on(event, (...args) => {
    try { fn(...args); } catch (err) { console.error(`[kanerace] error in ${event}`, err); }
  });
  const host = (event, fn) => on(event, (data) => {
    if (socket.data.role !== 'host') return socket.emit('host:denied');
    fn(isObj(data) ? data : {});
    broadcastState();
  });

  socket.emit('config', { avatars: AVATARS });
  socket.emit('state', game.publicState());

  on('time:ping', (data) => {
    socket.emit('time:pong', { t: isObj(data) ? data.t : null, server: Date.now() });
  });

  // ----- players -----
  on('player:join', (data) => {
    if (!isObj(data)) return;
    const res = game.addPlayer({ name: data.name, avatar: data.avatar, token: data.token });
    if (!res.ok) return socket.emit('player:error', { code: res.error });
    const p = res.player;

    const old = socketOfPlayer.get(p.id);
    if (old && old.id !== socket.id) {
      old.data.playerId = null;
      old.emit('player:replaced');
      old.disconnect(true);
    }
    if (socket.data.playerId && socket.data.playerId !== p.id) game.setConnected(socket.data.playerId, false);
    socket.data.role = 'player';
    socket.data.playerId = p.id;
    socketOfPlayer.set(p.id, socket);
    game.setConnected(p.id, true);

    socket.emit('player:welcome', { id: p.id, token: p.token, name: p.name, avatar: p.avatar, state: game.publicState() });
    sendMe(p.id);
    console.log(`[kanerace] ${res.reconnected ? 'rejoin' : 'join'} ${p.id} "${p.name}" (${socket.conn.transport.name})`);
    broadcastState();
  });

  on('player:avatar', (data) => {
    if (!socket.data.playerId || !isObj(data)) return;
    if (game.setAvatar(socket.data.playerId, data.avatar)) broadcastState();
  });

  on('player:leave', () => {
    const id = socket.data.playerId;
    if (!id) return;
    socketOfPlayer.delete(id);
    socket.data.playerId = null;
    game.removePlayer(id);
    broadcastState();
  });

  on('player:tap', (data) => {
    const id = socket.data.playerId;
    if (!id || !isObj(data)) return;
    const res = game.tap(id, data.side, Number(data.seq));
    if (res.obstacle || res.snowball || res.finished) sendMe(id);
  });

  on('player:jump', (data) => {
    const id = socket.data.playerId;
    if (!id) return;
    if (game.jump(id, isObj(data) ? data.at : null).ok) sendMe(id);
  });

  on('player:obstacle', (data) => {
    const id = socket.data.playerId;
    if (!id || !isObj(data)) return;
    if (game.obstacleChoice(id, data.choice).ok) sendMe(id);
  });

  // ----- host -----
  on('host:auth', (data) => {
    if (isObj(data) && keyMatches(data.key)) {
      socket.data.role = 'host';
      socket.join('hosts');
      socket.emit('host:ok');
      socket.emit('state', game.publicState());
    } else {
      socket.emit('host:denied');
    }
  });

  host('host:settings', (d) => game.settings({ heats: Number(d.heats), lang: d.lang, obstacles: d.obstacles, hard: d.hard }));
  host('host:start', (d) => {
    const res = game.start({ practice: d.practice === true });
    if (!res.ok) socket.emit('host:error', { code: res.error });
  });
  host('host:next', () => {
    const res = game.next();
    if (!res.ok) socket.emit('host:error', { code: res.error });
  });
  host('host:abort', () => game.abort());
  host('host:reset', () => game.reset());
  host('host:kick', (d) => {
    const s = socketOfPlayer.get(d.id);
    if (!game.removePlayer(d.id)) return;
    socketOfPlayer.delete(d.id);
    if (s) {
      s.data.playerId = null;
      s.emit('player:kicked');
    }
  });

  on('disconnect', () => {
    const id = socket.data.playerId;
    if (id && socketOfPlayer.get(id) === socket) {
      socketOfPlayer.delete(id);
      game.setConnected(id, false);
      broadcastState();
    }
  });
});

// ---------- game loop ----------

let lastMe = 0;
setInterval(() => {
  try {
    const ev = game.tick();
    if (ev.phaseChanged) {
      broadcastState();
      if (game.phase === PHASE.RESULTS) console.log(`[kanerace] heat ${game.heat} finished`);
    }
    for (const id of ev.obstacleChanged) sendMe(id);

    if (game.phase === PHASE.RACING) {
      io.to('hosts').emit('race', game.raceSnapshot());
      const now = Date.now();
      if (now - lastMe >= ME_EVERY_MS) {
        lastMe = now;
        for (const id of game.race.runners.keys()) sendMe(id);
      }
    }
  } catch (err) {
    console.error('[kanerace] tick error', err);
  }
}, TICK_MS);

// Remove players that have been gone for more than 10 minutes.
setInterval(() => {
  if (game.purge().length) broadcastState();
}, 30_000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[kanerace] listening on http://localhost:${PORT}  (host: /host, players: /play)`);
});
