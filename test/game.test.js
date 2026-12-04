'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../game');

function setup({ players = 1, obstacles = false } = {}) {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const game = new G.Game({ now: clock.now, rng: () => 0.42 });
  game.settings({ obstacles });
  const ids = [];
  for (let i = 0; i < players; i++) ids.push(game.addPlayer({ name: 'P' + i, avatar: '🦌' }).player.id);
  return { game, clock, ids };
}

function startRace(game, clock) {
  assert.equal(game.start().ok, true);
  clock.advance(G.COUNTDOWN_MS);
  game.tick();
  assert.equal(game.phase, G.PHASE.RACING);
}

/** Tap alternately `n` times with `gap` ms between taps. */
function tapN(game, clock, id, n, gap = 100, first = 'L') {
  let side = first;
  for (let i = 0; i < n; i++) {
    game.tap(id, side, i + 1);
    side = side === 'L' ? 'R' : 'L';
    clock.advance(gap);
  }
}

test('names are trimmed, validated and made unique', () => {
  const { game } = setup({ players: 0 });
  assert.equal(game.addPlayer({ name: '   ' }).error, 'name');
  assert.equal(game.addPlayer({ name: 'x'.repeat(21) }).error, 'name');
  assert.equal(game.addPlayer({ name: '  Rudolph  ' }).player.name, 'Rudolph');
  assert.equal(game.addPlayer({ name: 'rudolph' }).player.name, 'rudolph 2');
  assert.equal(game.addPlayer({ name: 'Rudolph' }).player.name, 'Rudolph 3');
});

test('max players is enforced', () => {
  const { game } = setup({ players: G.MAX_PLAYERS });
  assert.equal(game.addPlayer({ name: 'one more' }).error, 'full');
});

test('reconnect with token keeps the same player and points', () => {
  const { game, clock, ids } = setup({ players: 2 });
  startRace(game, clock);
  tapN(game, clock, ids[0], 10);
  const token = game.players.get(ids[0]).token;
  game.setConnected(ids[0], false);
  const again = game.addPlayer({ name: 'ignored', token });
  assert.equal(again.reconnected, true);
  assert.equal(again.player.id, ids[0]);
  assert.equal(game.meSnapshot(ids[0]).pos, 10);
});

test('taps before the countdown ends are ignored', () => {
  const { game, clock, ids } = setup();
  game.start();
  assert.equal(game.tap(ids[0], 'L', 1).accepted, false);
  clock.advance(G.COUNTDOWN_MS);
  assert.equal(game.tap(ids[0], 'L', 2).accepted, true);
});

test('only alternating taps count; first tap may be either side', () => {
  const { game, clock, ids } = setup();
  startRace(game, clock);
  const id = ids[0];
  assert.equal(game.tap(id, 'R', 1).accepted, true);
  clock.advance(100);
  assert.equal(game.tap(id, 'R', 2).accepted, false);
  assert.equal(game.tap(id, 'R', 3).accepted, false);
  assert.equal(game.tap(id, 'X', 4).accepted, false);
  assert.equal(game.tap(id, 'L', 5).accepted, true);
  assert.equal(game.meSnapshot(id).pos, 2);
  assert.equal(game.meSnapshot(id).ackSeq, 5);
});

test('at most 12 valid taps per rolling second', () => {
  const { game, clock, ids } = setup();
  startRace(game, clock);
  const id = ids[0];
  tapN(game, clock, id, 40, 10); // 100 taps/s for 0.4 s
  assert.equal(game.meSnapshot(id).pos, G.MAX_TAPS_PER_SEC);
  // autoclicker for 3 s -> never more than 12/s
  clock.advance(1000);
  const before = game.meSnapshot(id).pos;
  tapN(game, clock, id, 300, 10, game.race.runners.get(id).lastSide === 'L' ? 'R' : 'L');
  const gained = game.meSnapshot(id).pos - before;
  assert.ok(gained <= 3 * G.MAX_TAPS_PER_SEC, `gained ${gained}`);
  assert.ok(gained >= 3 * G.MAX_TAPS_PER_SEC - 2, `gained ${gained}`);
});

test('obstacle blocks movement until solved', () => {
  const { game, clock, ids } = setup({ obstacles: true });
  startRace(game, clock);
  const id = ids[0];
  tapN(game, clock, id, G.OBSTACLE_STEPS[0]);
  const me = game.meSnapshot(id);
  assert.equal(me.pos, G.OBSTACLE_STEPS[0]);
  assert.ok(me.obstacle);
  assert.equal(me.obstacle.options.length, 3);
  assert.ok(me.obstacle.options.includes(me.obstacle.target));
  const side = game.race.runners.get(id).lastSide === 'L' ? 'R' : 'L';
  assert.equal(game.tap(id, side, 99).accepted, false);
  assert.equal(game.obstacleChoice(id, me.obstacle.target).correct, true);
  assert.equal(game.tap(id, side, 100).accepted, true);
});

test('wrong obstacle answer freezes 1.5 s, then a new obstacle appears', () => {
  const { game, clock, ids } = setup({ obstacles: true });
  startRace(game, clock);
  const id = ids[0];
  tapN(game, clock, id, G.OBSTACLE_STEPS[0]);
  const o = game.meSnapshot(id).obstacle;
  const wrong = o.options.find((x) => x !== o.target);
  assert.equal(game.obstacleChoice(id, wrong).correct, false);
  assert.equal(game.meSnapshot(id).obstacle, null);
  const side = game.race.runners.get(id).lastSide === 'L' ? 'R' : 'L';
  assert.equal(game.tap(id, side, 200).accepted, false);
  clock.advance(G.WRONG_FREEZE_MS - 100);
  game.tick();
  assert.equal(game.meSnapshot(id).obstacle, null);
  clock.advance(100);
  const ev = game.tick();
  assert.deepEqual(ev.obstacleChanged, [id]);
  assert.ok(game.meSnapshot(id).obstacle);
});

test('obstacle disappears by itself after 5 s', () => {
  const { game, clock, ids } = setup({ obstacles: true });
  startRace(game, clock);
  const id = ids[0];
  tapN(game, clock, id, G.OBSTACLE_STEPS[0]);
  assert.ok(game.meSnapshot(id).obstacle);
  clock.advance(G.OBSTACLE_TIMEOUT_MS);
  game.tick();
  assert.equal(game.meSnapshot(id).obstacle, null);
  const side = game.race.runners.get(id).lastSide === 'L' ? 'R' : 'L';
  assert.equal(game.tap(id, side, 300).accepted, true);
});

test('two obstacles per heat, none when disabled', () => {
  for (const obstacles of [true, false]) {
    const { game, clock, ids } = setup({ obstacles });
    startRace(game, clock);
    const id = ids[0];
    let seen = 0, side = 'L', seq = 0;
    while (game.phase === G.PHASE.RACING) {
      const me = game.meSnapshot(id);
      if (me.obstacle) { seen++; game.obstacleChoice(id, me.obstacle.target); }
      if (game.tap(id, side, ++seq).accepted) side = side === 'L' ? 'R' : 'L';
      clock.advance(100);
      game.tick();
    }
    assert.equal(seen, obstacles ? 2 : 0);
    assert.equal(game.lastResults.rows[0].pos, G.TRACK_LENGTH);
  }
});

test('race ends when everyone finishes; finish order and points', () => {
  const { game, clock, ids } = setup({ players: 3 });
  startRace(game, clock);
  // p0 finishes first, p1 second, p2 never moves
  for (let i = 0; i < G.TRACK_LENGTH; i++) {
    const s = i % 2 ? 'R' : 'L';
    game.tap(ids[0], s, i);
    clock.advance(5);
    game.tap(ids[1], s, i);
    clock.advance(95);
  }
  game.tick();
  assert.equal(game.phase, G.PHASE.RACING, 'p2 is still racing');
  game.setConnected(ids[2], false);
  game.tick();
  assert.equal(game.phase, G.PHASE.RESULTS, 'all connected players done');
  const rows = game.lastResults.rows;
  assert.deepEqual(rows.map((r) => [r.id, r.place, r.points]), [
    [ids[0], 1, 10], [ids[1], 2, 8], [ids[2], 3, 6],
  ]);
});

test('race ends after 30 s; ties on the same step share a place', () => {
  const { game, clock, ids } = setup({ players: 4 });
  startRace(game, clock);
  tapN(game, clock, ids[0], 10, 1);
  tapN(game, clock, ids[1], 5, 1);
  tapN(game, clock, ids[2], 5, 1);
  clock.advance(G.RACE_MS);
  game.tick();
  assert.equal(game.phase, G.PHASE.RESULTS);
  const byId = Object.fromEntries(game.lastResults.rows.map((r) => [r.id, r]));
  assert.equal(byId[ids[0]].place, 1);
  assert.equal(byId[ids[1]].place, 2);
  assert.equal(byId[ids[2]].place, 2);
  assert.equal(byId[ids[3]].place, 4);
  assert.equal(byId[ids[1]].points, 8);
  assert.equal(byId[ids[2]].points, 8);
  assert.equal(byId[ids[3]].points, 5);
});

test('points table: 10,8,6,5,4,3,2,1 then 1 for everyone', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12].map(G.pointsForPlace), [10, 8, 6, 5, 4, 3, 2, 1, 1, 1]);
});

test('full game flow: 3 heats -> FINAL, reset keeps players', () => {
  const { game, clock, ids } = setup({ players: 2 });
  for (let h = 1; h <= 3; h++) {
    if (h === 1) game.start(); else game.next();
    assert.equal(game.heat, h);
    clock.advance(G.COUNTDOWN_MS);
    game.tick();
    tapN(game, clock, ids[0], 5);
    clock.advance(G.RACE_MS);
    game.tick();
    assert.equal(game.phase, G.PHASE.RESULTS);
  }
  assert.equal(game.canStart(), false);
  game.next();
  assert.equal(game.phase, G.PHASE.FINAL);
  const st = game.standings();
  assert.equal(st[0].id, ids[0]);
  assert.equal(st[0].total, 30);
  assert.equal(st[1].total, 24);
  game.reset();
  assert.equal(game.phase, G.PHASE.LOBBY);
  assert.equal(game.players.size, 2);
  assert.ok(game.standings().every((s) => s.total === 0));
});

test('practice heat gives no points and does not count as a heat', () => {
  const { game, clock, ids } = setup();
  game.start({ practice: true });
  clock.advance(G.COUNTDOWN_MS);
  game.tick();
  tapN(game, clock, ids[0], 5);
  clock.advance(G.RACE_MS);
  game.tick();
  assert.equal(game.lastResults.practice, true);
  assert.equal(game.heat, 0);
  assert.equal(game.standings()[0].total, 0);
  game.next();
  assert.equal(game.heat, 1);
  assert.equal(game.phase, G.PHASE.COUNTDOWN);
});

test('abort returns the heat without points', () => {
  const { game, clock, ids } = setup();
  startRace(game, clock);
  tapN(game, clock, ids[0], 5);
  game.abort();
  assert.equal(game.phase, G.PHASE.LOBBY);
  assert.equal(game.heat, 0);
  assert.equal(game.standings()[0].total, 0);
});

test('late joiners wait for the next heat', () => {
  const { game, clock } = setup();
  startRace(game, clock);
  const late = game.addPlayer({ name: 'Late' }).player.id;
  assert.equal(game.meSnapshot(late).inRace, false);
  assert.equal(game.tap(late, 'L', 1).accepted, false);
});

test('disconnected players are purged after 10 minutes', () => {
  const { game, clock, ids } = setup({ players: 2 });
  game.setConnected(ids[0], false);
  clock.advance(G.DISCONNECT_GRACE_MS);
  assert.deepEqual(game.purge(), []);
  clock.advance(1);
  assert.deepEqual(game.purge(), [ids[0]]);
  assert.equal(game.players.size, 1);
});

// ---------- hard mode ----------

function hardSetup({ obstacles = false, rng = 0.42 } = {}) {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const game = new G.Game({ now: clock.now, rng: () => rng });
  game.settings({ obstacles, hard: true });
  const id = game.addPlayer({ name: 'H' }).player.id;
  assert.equal(game.start().ok, true);
  clock.advance(G.COUNTDOWN_MS);
  game.tick();
  return { game, clock, id };
}
const nextSide = (game, id) => (game.race.runners.get(id).lastSide === 'L' ? 'R' : 'L');

test('hard mode setting only changes in the lobby', () => {
  const { game, clock } = setup();
  game.settings({ hard: true });
  assert.equal(game.publicState().hard, true);
  startRace(game, clock);
  game.settings({ hard: false });
  assert.equal(game.hard, true);
});

test('hard: a snowball blocks taps; a jump that is in the air when it arrives clears it', () => {
  const { game, clock, id } = hardSetup();
  tapN(game, clock, id, G.SNOWBALL_STEPS[0]);
  const sb = game.meSnapshot(id).snowball;
  assert.ok(sb);
  assert.equal(game.meSnapshot(id).pos, G.SNOWBALL_STEPS[0]);
  assert.equal(game.tap(id, nextSide(game, id), 500).accepted, false);
  const roll = sb.hitAt - sb.spawnAt;
  assert.ok(roll >= G.SNOWBALL_ROLL_MIN_MS && roll <= G.SNOWBALL_ROLL_MAX_MS);
  assert.equal(sb.zoneFrom, sb.hitAt - G.JUMP_AIR_MS);
  clock.advance(sb.zoneFrom - clock.now() + 50);
  assert.equal(game.jump(id, clock.now()).result, 'cleared');
  assert.equal(game.meSnapshot(id).snowball, null);
  assert.equal(game.raceSnapshot()[0].air, true);
  assert.equal(game.tap(id, nextSide(game, id), 501).accepted, true);
});

test('hard: presses in the first 0.5 s are ignored (no crash)', () => {
  const { game, clock, id } = hardSetup();
  tapN(game, clock, id, G.SNOWBALL_STEPS[0], 100);
  const sb = game.meSnapshot(id).snowball;
  for (let ms = 0; ms < G.JUMP_IGNORE_MS; ms += 50) {
    assert.equal(game.jump(id, sb.spawnAt + ms).result, 'ignored');
  }
  assert.ok(game.meSnapshot(id).snowball, 'still rolling');
  assert.equal(game.meSnapshot(id).crashUntil, 0);
  assert.equal(game.raceSnapshot()[0].air, false);
});

test('hard: an early jump is a harmless hop; you can jump again after landing', () => {
  const { game, clock, id } = hardSetup();
  tapN(game, clock, id, G.SNOWBALL_STEPS[0]);
  const sb = game.meSnapshot(id).snowball;
  clock.advance(sb.spawnAt + G.JUMP_IGNORE_MS + 10 - clock.now());
  assert.equal(game.jump(id, clock.now()).result, 'hop');
  assert.equal(game.meSnapshot(id).crashUntil, 0, 'no crash for jumping early');
  assert.ok(game.meSnapshot(id).snowball, 'snowball still coming');
  const me = game.meSnapshot(id);
  assert.equal(me.nextJumpAt, clock.now() + G.JUMP_AIR_MS + G.JUMP_RECOVER_MS);
  // pressing while in the air does nothing except push the next jump back
  clock.advance(G.JUMP_AIR_MS + G.JUMP_RECOVER_MS - 10);
  assert.equal(game.jump(id, clock.now()).result, 'locked');
  assert.equal(game.meSnapshot(id).nextJumpAt, clock.now() + G.JUMP_MASH_LOCK_MS);
  // wait (no presses) until ready again, then jump in the zone
  clock.advance(Math.max(sb.zoneFrom, game.meSnapshot(id).nextJumpAt) + 20 - clock.now());
  assert.ok(clock.now() < sb.hitAt, 'there is still time for a second jump');
  assert.equal(game.jump(id, clock.now()).result, 'cleared');
});

test('hard: landing before the snowball arrives means a crash', () => {
  const { game, clock, id } = hardSetup();
  tapN(game, clock, id, G.SNOWBALL_STEPS[0]);
  const sb = game.meSnapshot(id).snowball;
  clock.advance(sb.zoneFrom - 1 - clock.now());
  assert.equal(game.jump(id, clock.now()).result, 'hop', 'lands 1 ms before it arrives');
  clock.advance(sb.hitAt + G.JUMP_GRACE_MS - clock.now());
  assert.deepEqual(game.tick().obstacleChanged, [id]);
  assert.ok(game.meSnapshot(id).crashUntil > clock.now());
  assert.equal(game.raceSnapshot()[0].hazard, 'crash');
  assert.equal(game.tap(id, nextSide(game, id), 600).accepted, false);
  clock.advance(G.CRASH_FREEZE_MS);
  assert.equal(game.tap(id, nextSide(game, id), 601).accepted, true);
});

test('hard: not jumping crashes when the snowball hits; a late jump is ignored', () => {
  const { game, clock, id } = hardSetup();
  tapN(game, clock, id, G.SNOWBALL_STEPS[0]);
  const sb = game.meSnapshot(id).snowball;
  clock.advance(sb.hitAt + G.JUMP_GRACE_MS - clock.now());
  game.tick();
  assert.equal(game.meSnapshot(id).snowball, null);
  assert.ok(game.meSnapshot(id).crashUntil > clock.now());
  assert.equal(game.jump(id, clock.now()).ok, false);
});

test('hard: just after it arrives still counts (grace)', () => {
  const { game, clock, id } = hardSetup();
  tapN(game, clock, id, G.SNOWBALL_STEPS[0]);
  const sb = game.meSnapshot(id).snowball;
  clock.advance(sb.hitAt + G.JUMP_GRACE_MS - 20 - clock.now());
  assert.equal(game.jump(id, clock.now()).result, 'cleared');
});

test('hard: network delay is compensated, but at most 300 ms', () => {
  const { game, clock, id } = hardSetup();
  tapN(game, clock, id, G.SNOWBALL_STEPS[0]);
  const sb = game.meSnapshot(id).snowball;
  // pressed in the zone on the client, arrives after the grace period: still fine
  clock.advance(sb.zoneFrom + 10 + 250 - clock.now());
  assert.equal(game.jump(id, sb.zoneFrom + 10).result, 'cleared');

  tapN(game, clock, id, G.SNOWBALL_STEPS[1] - G.SNOWBALL_STEPS[0], 100, nextSide(game, id));
  const sb2 = game.meSnapshot(id).snowball;
  // a client claiming it pressed long ago is clamped to now - 300 ms
  clock.advance(sb2.zoneFrom + 300 + 50 - clock.now());
  assert.equal(game.jump(id, sb2.spawnAt).result, 'cleared', 'clamped to now-300, which is in the zone');
});

test('hard: three snowballs per heat, none in normal mode', () => {
  for (const hard of [true, false]) {
    let t = 0;
    const game = new G.Game({ now: () => t, rng: () => 0.42 });
    game.settings({ obstacles: false, hard });
    const id = game.addPlayer({ name: 'X' }).player.id;
    game.start(); t += G.COUNTDOWN_MS; game.tick();
    let balls = 0, side = 'L', seq = 0;
    while (game.phase === G.PHASE.RACING) {
      const me = game.meSnapshot(id);
      if (me.snowball && t >= me.snowball.zoneFrom) { balls++; assert.equal(game.jump(id, t).result, 'cleared'); }
      if (game.tap(id, side, ++seq).accepted) side = side === 'L' ? 'R' : 'L';
      t += 100; game.tick();
    }
    assert.equal(balls, hard ? G.SNOWBALL_STEPS.length : 0);
    assert.equal(game.lastResults.rows[0].pos, G.TRACK_LENGTH);
  }
});

test('hard: mashing JUMP is clearly worse than timing it', () => {
  // Simulate 400 snowballs. The masher presses every 80–140 ms from the moment it
  // appears; the careful player presses once somewhere in the zone.
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const trial = (strategy) => {
    let t = 0;
    const game = new G.Game({ now: () => t, rng: rand });
    game.settings({ obstacles: false, hard: true });
    const id = game.addPlayer({ name: 'M' }).player.id;
    game.start(); t += G.COUNTDOWN_MS; game.tick();
    let side = 'L', seq = 0;
    while (!game.meSnapshot(id).snowball) { game.tap(id, side, ++seq); side = side === 'L' ? 'R' : 'L'; t += 100; }
    const sb = game.meSnapshot(id).snowball;
    t = sb.spawnAt + rand() * 100; // the masher keeps going from where they were
    if (strategy === 'careful') {
      t = sb.zoneFrom + rand() * G.JUMP_AIR_MS;
      game.jump(id, t);
    } else {
      while (game.meSnapshot(id).snowball && t < sb.hitAt + G.JUMP_GRACE_MS) { game.jump(id, t); t += 80 + rand() * 60; }
    }
    t = sb.hitAt + G.JUMP_GRACE_MS; game.tick();
    return game.meSnapshot(id).crashUntil === 0;
  };
  const N = 400;
  let masher = 0, careful = 0;
  for (let i = 0; i < N; i++) { if (trial('mash')) masher++; if (trial('careful')) careful++; }
  assert.equal(careful, N);
  assert.ok(masher / N < 0.1, `masher cleared ${masher}/${N}`);
  console.log(`# masher cleared ${Math.round((100 * masher) / N)}% of snowballs, careful player 100%`);
});

test('hard: arrow-sequence obstacle needs the arrows in order', () => {
  const { game, clock, id } = hardSetup({ obstacles: true, rng: 0.1 });
  // rng 0.1 < 0.5 -> arrows obstacle; get past the first snowball on the way
  for (let seq = 1; !game.meSnapshot(id).obstacle; seq++) {
    const me = game.meSnapshot(id);
    if (me.snowball) { clock.advance(me.snowball.zoneFrom - clock.now()); game.jump(id, clock.now()); }
    game.tap(id, nextSide(game, id), seq);
    clock.advance(100);
    game.tick();
  }
  const o = game.meSnapshot(id).obstacle;
  assert.equal(o.type, 'arrows');
  assert.equal(o.seq.length, 3);
  for (let i = 1; i < o.seq.length; i++) assert.notEqual(o.seq[i], o.seq[i - 1]);
  assert.deepEqual(game.obstacleChoice(id, o.seq[0]), { ok: true, correct: true, done: false });
  assert.equal(game.meSnapshot(id).obstacle.progress, 1);
  const wrong = G.ARROWS.find((a) => a !== o.seq[1]);
  assert.equal(game.obstacleChoice(id, wrong).correct, false);
  assert.equal(game.meSnapshot(id).obstacle, null);
  clock.advance(1500);
  game.tick();
  const o2 = game.meSnapshot(id).obstacle;
  assert.ok(o2);
  for (const a of o2.seq) game.obstacleChoice(id, a);
  assert.equal(game.meSnapshot(id).obstacle, null);
  assert.equal(game.tap(id, nextSide(game, id), 9999).accepted, true);
});

test('hard: pick obstacle has 4 options', () => {
  const { game, clock, id } = hardSetup({ obstacles: true, rng: 0.7 });
  for (let seq = 1; !game.meSnapshot(id).obstacle; seq++) {
    const me = game.meSnapshot(id);
    if (me.snowball) { clock.advance(me.snowball.zoneFrom - clock.now()); game.jump(id, clock.now()); }
    game.tap(id, nextSide(game, id), seq);
    clock.advance(100);
    game.tick();
  }
  const o = game.meSnapshot(id).obstacle;
  assert.equal(o.type, 'pick');
  assert.equal(o.options.length, 4);
  assert.equal(new Set(o.options).size, 4);
  assert.ok(o.options.includes(o.target));
});
