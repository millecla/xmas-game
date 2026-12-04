#!/usr/bin/env node
// End-to-end check against a running server (acts as host + a few special clients).
//   node tools/smoke.js <url> [hostKey]
// Run `node tools/bots.js <url> 8` in another terminal first if you want a fuller field.
// Checks: host key required, 3-heat game reaches FINAL, holding/same-side taps don't
// move, an autoclicker gets at most 12 steps/s, reconnect mid-heat keeps name and
// position, long-polling works, and language changes reach players.
'use strict';
const { io } = require('socket.io-client');

const url = process.argv[2] || 'http://localhost:3000';
const key = process.argv[3] || 'test';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };

function client(opts = {}) {
  const s = io(url, { forceNew: true, ...opts });
  s.last = {};
  s.onAny((ev, data) => { s.last[ev] = data; });
  return s;
}
const waitFor = (s, ev, pred = () => true, ms = 40000) => new Promise((resolve, reject) => {
  if (s.last[ev] && pred(s.last[ev])) return resolve(s.last[ev]);
  const timer = setTimeout(() => { s.off(ev, h); reject(new Error(`timeout waiting for ${ev}`)); }, ms);
  const h = (d) => { if (pred(d)) { clearTimeout(timer); s.off(ev, h); resolve(d); } };
  s.on(ev, h);
});
const join = async (s, name, token) => {
  s.emit('player:join', { name, avatar: '🦌', token });
  return waitFor(s, 'player:welcome', (w) => !token || w.token === token, 5000);
};

(async () => {
  // 1. no host key -> cannot start
  const intruder = client();
  const before = (await waitFor(intruder, 'state')).phase;
  intruder.emit('host:start', {});
  await waitFor(intruder, 'host:denied', () => true, 3000);
  intruder.emit('host:auth', { key: 'wrong' });
  await sleep(200);
  intruder.emit('host:reset');
  await sleep(300);
  check(intruder.last.state.phase === before, `without HOST_KEY the game cannot be started or reset (stayed ${before})`);

  const host = client();
  host.emit('host:auth', { key });
  await waitFor(host, 'host:ok', () => true, 3000);
  host.emit('host:reset');
  host.emit('host:settings', { heats: 3, lang: 'en', obstacles: true, hard: false });

  // special clients
  const holder = client();    // holds a key down / taps same side
  const clicker = client();   // autoclicker, alternating at ~50/s
  const reloader = client();  // will "reload" mid-heat
  const poller = client({ transports: ['polling'] });
  // the autoclicker solves obstacles instantly so only the tap cap limits it
  let solved = 0;
  clicker.on('me', (m) => { if (m.obstacle && m.obstacle.n !== solved) { solved = m.obstacle.n; clicker.emit('player:obstacle', { choice: m.obstacle.target }); } });
  await Promise.all([join(holder, 'Holder'), join(clicker, 'Clicker'), join(poller, 'Poller')]);
  const rw = await join(reloader, 'Reloader');
  check(poller.io.engine.transport.name === 'polling', 'long-polling client connected and joined');

  // language switch reaches players
  host.emit('host:settings', { lang: 'da' });
  const st = await waitFor(poller, 'state', (s) => s.lang === 'da', 3000);
  check(st.lang === 'da', 'language change is pushed to players');
  host.emit('host:settings', { lang: 'en' });

  for (let heat = 1; heat <= 3; heat++) {
    host.emit(heat === 1 ? 'host:start' : 'host:next', {});
    const cs = await waitFor(host, 'state', (s) => s.phase === 'COUNTDOWN' && s.heat === heat);
    await sleep(Math.max(0, cs.startsAt - cs.serverNow) + 50);

    if (heat === 1) {
      // same side 40 times -> 1 step
      for (let i = 0; i < 40; i++) holder.emit('player:tap', { side: 'L', seq: i + 1 });
      // autoclicker for 3 s
      let side = 'L', seq = 0;
      const autoStart = Date.now();
      const auto = setInterval(() => { clicker.emit('player:tap', { side, seq: ++seq }); side = side === 'L' ? 'R' : 'L'; }, 20);
      // reloader taps 10 steps, then disconnects and comes back with its token
      for (let i = 0; i < 10; i++) { reloader.emit('player:tap', { side: i % 2 ? 'R' : 'L', seq: i + 1 }); await sleep(120); }
      await sleep(300);
      const before = reloader.last.me;
      reloader.disconnect();
      await sleep(500);
      const r2 = client();
      const w2 = await join(r2, 'Someone else', rw.token);
      const me2 = await waitFor(r2, 'me', (m) => m.inRace, 3000);
      check(w2.id === rw.id && w2.name === 'Reloader' && me2.pos === before.pos,
        `reconnect mid-heat keeps name and position (pos ${before.pos} -> ${me2.pos})`);
      await sleep(3000 - 1700);
      clearInterval(auto);
      const secs = (Date.now() - autoStart) / 1000;
      await sleep(300);
      const cm = clicker.last.me;
      // rolling window: at most 12 in any 1 s window -> at most 12 * ceil(seconds) in total
      const max = 12 * Math.ceil(secs + 0.1);
      check(cm.pos <= max && cm.pos >= 20, `autoclicker at 50 taps/s for ${secs.toFixed(1)} s moved ${cm.pos} steps (max ${max})`);
      check(holder.last.me.pos === 1, `same side 40 times moved ${holder.last.me.pos} step`);
    }
    const res = await waitFor(host, 'state', (s) => s.phase === 'RESULTS' && s.results && s.results.heat === heat);
    console.log(`      heat ${heat}: ${res.results.rows.map((r) => `${r.place}.${r.name}(${r.pos})`).join(' ')}`);
  }
  host.emit('host:next');
  const fin = await waitFor(host, 'state', (s) => s.phase === 'FINAL');
  check(fin.phase === 'FINAL', `3 heats -> FINAL, winner ${fin.standings[0].name} with ${fin.standings[0].total} points`);

  // clean up test players so they do not linger in the lobby
  for (const p of fin.players.filter((x) => ['Holder', 'Clicker', 'Poller', 'Reloader'].includes(x.name))) host.emit('host:kick', { id: p.id });
  host.emit('host:reset');
  await sleep(300);
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
