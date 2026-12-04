#!/usr/bin/env node
// Simulates N players against a running server.
//   node tools/bots.js <url> <count> [taps-per-sec] [--polling]
// Bots tap alternately with some random jitter (and the odd double-tap on the
// same side, which the server must ignore) and solve obstacles after 0.5–2 s
// (about 1 in 10 answers is wrong on purpose).
'use strict';
const { io } = require('socket.io-client');

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const polling = process.argv.includes('--polling');
const url = args[0] || 'http://localhost:3000';
const count = Math.max(1, Math.min(12, Number(args[1]) || 8));
const rate = Math.max(1, Number(args[2]) || 7);

const NAMES = ['Dasher', 'Dancer', 'Prancer', 'Vixen', 'Comet', 'Cupid', 'Donner', 'Blitzen', 'Rudolph', 'Olive', 'Frosty', 'Jingle'];
const rand = (a, b) => a + Math.random() * (b - a);

function bot(i) {
  const name = `${NAMES[i % NAMES.length]} (bot)`;
  const socket = io(url, { forceNew: true, transports: polling ? ['polling'] : ['websocket', 'polling'] });
  const me = { token: null, id: null, avatar: null, side: 'L', seq: 0, timer: null, obstacleN: 0, snowball: 0, offset: 0 };
  let phase = null;

  const stop = () => { clearTimeout(me.timer); me.timer = null; };
  const tapLoop = () => {
    if (phase !== 'RACING' && phase !== 'COUNTDOWN') return stop();
    socket.emit('player:tap', { side: me.side, seq: ++me.seq });
    if (Math.random() > 0.04) me.side = me.side === 'L' ? 'R' : 'L'; // 4 %: same side again (ignored)
    me.timer = setTimeout(tapLoop, (1000 / rate) * rand(0.6, 1.4));
  };

  socket.on('connect', () => socket.emit('time:ping', { t: Date.now() }));
  socket.on('time:pong', ({ t, server }) => {
    me.offset = server + (Date.now() - t) / 2 - Date.now();
    socket.emit('player:join', { name, avatar: me.avatar, token: me.token });
  });
  socket.on('config', ({ avatars }) => { me.avatar ??= avatars[i % avatars.length]; });
  socket.on('player:welcome', (w) => { me.token = w.token; me.id = w.id; });
  socket.on('player:error', (e) => console.log(`${name}: join error ${e.code}`));
  socket.on('player:kicked', () => { console.log(`${name}: kicked`); socket.close(); });
  socket.on('connect_error', (e) => console.log(`${name}: connect error ${e.message}`));

  socket.on('state', (s) => {
    const was = phase;
    phase = s.phase;
    if (phase === 'COUNTDOWN' && was !== 'COUNTDOWN' && s.participants.includes(me.id)) {
      stop();
      me.side = Math.random() < 0.5 ? 'L' : 'R';
      const wait = s.startsAt - (Date.now() + me.offset) + rand(80, 400); // human reaction
      me.timer = setTimeout(tapLoop, Math.max(0, wait));
    }
    if (phase !== 'COUNTDOWN' && phase !== 'RACING') stop();
    if (i === 0 && was !== phase && (phase === 'RESULTS' || phase === 'FINAL')) report(s);
  });

  socket.on('me', (m) => {
    if (!m.inRace) return;
    if (m.finishedAt != null) return stop();
    if (m.obstacle && m.obstacle.n !== me.obstacleN) {
      me.obstacleN = m.obstacle.n;
      const o = m.obstacle;
      if (o.type === 'arrows') {
        // hard mode: press the arrows one by one; 1 in 10 bots fumbles one
        let delay = rand(400, 1200);
        o.seq.forEach((a, i) => {
          const fumble = i === 1 && Math.random() < 0.1;
          delay += rand(250, 600);
          setTimeout(() => socket.emit('player:obstacle', { choice: fumble ? (a === 'U' ? 'D' : 'U') : a }), delay);
        });
      } else {
        setTimeout(() => {
          const wrong = o.options.find((x) => x !== o.target);
          socket.emit('player:obstacle', { choice: Math.random() < 0.1 ? wrong : o.target });
        }, rand(500, 2000));
      }
    }
    if (m.snowball && m.snowball.spawnAt !== me.snowball) {
      // hard mode: some leftover taps in the first 0.5 s (ignored by the server), then a
      // jump somewhere around the zone. If that was too early it's only a hop: wait until
      // ready again and jump once more – like a person would. Some still crash.
      me.snowball = m.snowball.spawnAt;
      const sb = m.snowball;
      const serverNow = () => Date.now() + me.offset;
      const pressAt = (at) => setTimeout(() => socket.emit('player:jump', { at: serverNow() }), Math.max(0, at - serverNow()));
      if (Math.random() < 0.5) for (let k = 0; k < 3; k++) pressAt(sb.spawnAt + 80 + k * 110);
      const first = Math.max(sb.readyAt, sb.hitAt - rand(-60, 750));
      pressAt(first);
      if (first < sb.zoneFrom) {
        const ready = first + sb.airMs + sb.recoverMs;
        pressAt(Math.max(ready + rand(30, 250), sb.zoneFrom + rand(0, 250)));
      }
    }
  });
  return socket;
}

function report(s) {
  const r = s.results;
  if (s.phase === 'RESULTS' && r) {
    console.log(`\n=== ${r.practice ? 'Practice heat' : `Heat ${r.heat}/${s.heats}`} ===`);
    for (const row of r.rows) {
      const res = row.finishedAt != null ? `${(row.finishedAt / 1000).toFixed(2)} s` : `${row.pos}%`;
      console.log(`  ${String(row.place).padStart(2)}. ${row.avatar} ${row.name.padEnd(22)} ${res.padStart(8)}  +${row.points}  = ${row.total}`);
    }
  }
  if (s.phase === 'FINAL') {
    console.log('\n=== FINAL ===');
    for (const st of s.standings) console.log(`  ${String(st.place).padStart(2)}. ${st.avatar} ${st.name.padEnd(22)} ${st.total}`);
  }
}

console.log(`Connecting ${count} bots to ${url} at ~${rate} taps/s${polling ? ' (polling only)' : ''}. Ctrl+C to stop.`);
const sockets = [];
for (let i = 0; i < count; i++) setTimeout(() => sockets.push(bot(i)), i * 150);
process.on('SIGINT', () => { sockets.forEach((s) => s.close()); process.exit(0); });
