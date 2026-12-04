'use strict';
// Pure game logic for Sleigh Race / Kanerace. No sockets, no timers:
// the server calls tick() regularly and feeds input in. Time and randomness
// are injectable so the logic can be unit-tested deterministically.

const crypto = require('crypto');

const TRACK_LENGTH = 100;          // steps from start to finish
const COUNTDOWN_MS = 3000;
const RACE_MS = 30000;
const MAX_TAPS_PER_SEC = 12;       // rolling 1 s window, valid taps only
const OBSTACLE_STEPS = [30, 65];   // ~30 % and ~65 % of the track
const WRONG_FREEZE_MS = 1500;
const OBSTACLE_TIMEOUT_MS = 5000;
const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
const MIN_POINTS = 1;
const MAX_PLAYERS = 12;
const DISCONNECT_GRACE_MS = 10 * 60 * 1000;
const NAME_MAX = 20;

// Hard mode
const HARD_PICK_OPTIONS = 4;           // pick obstacle: 4 symbols instead of 3
const ARROWS = ['U', 'D', 'L', 'R'];   // arrow-sequence obstacle
const ARROW_SEQ_LEN = 3;
const SNOWBALL_STEPS = [15, 48, 82];   // rolling snowballs to jump over
const SNOWBALL_ROLL_MIN_MS = 1500;     // time from appearing to reaching the sled is random
const SNOWBALL_ROLL_MAX_MS = 2300;     //   in this range, so a fixed mashing rhythm doesn't work
const JUMP_IGNORE_MS = 500;            // presses in the first 0.5 s are leftover taps: ignored
const JUMP_AIR_MS = 400;               // a jump keeps the sled in the air this long
const JUMP_RECOVER_MS = 400;           // after landing you must wait this long to jump again
const JUMP_MASH_LOCK_MS = 350;         // pressing while you can't jump pushes the next jump back
const JUMP_GRACE_MS = 120;             // still counts if you jump just after it arrives
const JUMP_LATENCY_MS = 300;           // max network-delay compensation for a jump
const CRASH_FREEZE_MS = 2000;

const AVATARS = ['🎅', '🤶', '🦌', '⛄', '🧝', '🐧', '🎄', '🍪', '🦊', '🧸', '⭐', '🔔'];
const OBSTACLE_SYMBOLS = ['🎁', '🎄', '⛄', '🔔', '⭐', '🍪', '🧦', '🦌', '🍬'];
const LANGS = ['en', 'da'];

const PHASE = Object.freeze({
  LOBBY: 'LOBBY',
  COUNTDOWN: 'COUNTDOWN',
  RACING: 'RACING',
  RESULTS: 'RESULTS',
  FINAL: 'FINAL',
});

function pointsForPlace(place) {
  return POINTS[place - 1] ?? MIN_POINTS;
}

// control chars, zero-width chars, bidi overrides and line/paragraph separators
const CONTROL_CHARS = new RegExp('[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]', 'g');

function cleanName(raw) {
  return String(raw ?? '')
    .replace(CONTROL_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function charLen(s) {
  return Array.from(s).length;
}

function charSlice(s, n) {
  return Array.from(s).slice(0, n).join('');
}

class Game {
  constructor({ now = Date.now, rng = Math.random, lang = 'en' } = {}) {
    this.now = now;
    this.rng = rng;
    this.players = new Map(); // id -> player
    this.totals = new Map();  // id -> total points
    this.nextId = 1;
    this.obstacleCounter = 0;
    this.phase = PHASE.LOBBY;
    this.heat = 0;            // number of scored heats started
    this.heats = 3;
    this.lang = lang;
    this.obstacles = true;
    this.hard = false;
    this.race = null;
    this.lastResults = null;
  }

  // ---------- players ----------

  addPlayer({ name, avatar, token } = {}) {
    if (typeof token === 'string') {
      for (const p of this.players.values()) {
        if (p.token === token) {
          p.connected = true;
          p.disconnectedAt = null;
          return { ok: true, player: p, reconnected: true };
        }
      }
    }
    const clean = cleanName(name);
    if (charLen(clean) < 1 || charLen(clean) > NAME_MAX) return { ok: false, error: 'name' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, error: 'full' };

    const player = {
      id: 'p' + this.nextId++,
      token: typeof token === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(token)
        ? token
        : crypto.randomBytes(16).toString('base64url'),
      name: this.uniqueName(clean),
      avatar: AVATARS.includes(avatar) ? avatar : AVATARS[0],
      connected: true,
      disconnectedAt: null,
    };
    this.players.set(player.id, player);
    this.totals.set(player.id, 0);
    return { ok: true, player, reconnected: false };
  }

  uniqueName(base) {
    const taken = new Set([...this.players.values()].map((p) => p.name.toLocaleLowerCase()));
    if (!taken.has(base.toLocaleLowerCase())) return base;
    for (let n = 2; ; n++) {
      const suffix = ' ' + n;
      const candidate = charSlice(base, NAME_MAX - suffix.length) + suffix;
      if (!taken.has(candidate.toLocaleLowerCase())) return candidate;
    }
  }

  setAvatar(id, avatar) {
    const p = this.players.get(id);
    if (!p || !AVATARS.includes(avatar)) return false;
    if (this.phase === PHASE.COUNTDOWN || this.phase === PHASE.RACING) return false;
    p.avatar = avatar;
    return true;
  }

  setConnected(id, connected) {
    const p = this.players.get(id);
    if (!p) return false;
    p.connected = connected;
    p.disconnectedAt = connected ? null : this.now();
    return true;
  }

  removePlayer(id) {
    if (!this.players.has(id)) return false;
    this.players.delete(id);
    this.totals.delete(id);
    if (this.race) this.race.runners.delete(id);
    if (this.lastResults) this.lastResults.rows = this.lastResults.rows.filter((r) => r.id !== id);
    return true;
  }

  /** Remove players that have been disconnected longer than the grace period. */
  purge() {
    const now = this.now();
    const removed = [];
    for (const p of [...this.players.values()]) {
      if (!p.connected && p.disconnectedAt != null && now - p.disconnectedAt > DISCONNECT_GRACE_MS) {
        this.removePlayer(p.id);
        removed.push(p.id);
      }
    }
    return removed;
  }

  // ---------- host controls ----------

  settings({ heats, lang, obstacles, hard } = {}) {
    if (LANGS.includes(lang)) this.lang = lang;
    if (this.phase === PHASE.LOBBY) {
      if (Number.isInteger(heats)) this.heats = Math.min(5, Math.max(1, heats, this.heat));
      if (typeof obstacles === 'boolean') this.obstacles = obstacles;
      if (typeof hard === 'boolean') this.hard = hard;
    }
    return true;
  }

  canStart() {
    if (this.phase === PHASE.LOBBY) return this.heat < this.heats;
    if (this.phase === PHASE.RESULTS) return this.heat < this.heats;
    return false;
  }

  start({ practice = false } = {}) {
    if (!this.canStart()) return { ok: false, error: 'phase' };
    if (practice && this.phase !== PHASE.LOBBY) return { ok: false, error: 'phase' };
    const racers = [...this.players.values()].filter((p) => p.connected);
    if (racers.length === 0) return { ok: false, error: 'noPlayers' };

    const now = this.now();
    if (!practice) this.heat++;
    const startsAt = now + COUNTDOWN_MS;
    this.race = {
      practice,
      obstacles: this.obstacles,
      hard: this.hard,
      startsAt,
      endsAt: startsAt + RACE_MS,
      runners: new Map(racers.map((p) => [p.id, this.newRunner()])),
    };
    this.phase = PHASE.COUNTDOWN;
    return { ok: true };
  }

  newRunner() {
    return {
      pos: 0,
      lastSide: null,
      tapTimes: [],
      finishedAt: null,   // ms since race start
      obstacle: null,
      obstacleIdx: 0,     // next checkpoint in OBSTACLE_STEPS
      stuckUntil: 0,
      respawnAt: null,    // when to show a new obstacle after a wrong answer
      snowball: null,     // hard mode: { spawnAt, hitAt, jumps } while one is rolling at us
      snowballIdx: 0,     // next checkpoint in SNOWBALL_STEPS
      jumpUntil: 0,       // sled is in the air until then
      nextJumpAt: 0,      // landed + recovered: can jump again from then
      crashUntil: 0,      // display only: crashed into a snowball
      ackSeq: 0,
    };
  }

  /** Host pressed "Next": start next heat, or show the final standings. */
  next() {
    if (this.phase !== PHASE.RESULTS) return { ok: false, error: 'phase' };
    if (this.heat >= this.heats) {
      this.phase = PHASE.FINAL;
      return { ok: true };
    }
    return this.start();
  }

  abort() {
    if (this.phase !== PHASE.COUNTDOWN && this.phase !== PHASE.RACING) return false;
    if (!this.race.practice) this.heat--;
    this.race = null;
    this.phase = this.lastResults ? PHASE.RESULTS : PHASE.LOBBY;
    return true;
  }

  /** Clear points and heats; keep players. Also used for "New game". */
  reset() {
    for (const id of this.totals.keys()) this.totals.set(id, 0);
    this.heat = 0;
    this.race = null;
    this.lastResults = null;
    this.phase = PHASE.LOBBY;
    return true;
  }

  // ---------- racing ----------

  raceOpen(now) {
    const r = this.race;
    return r && (this.phase === PHASE.COUNTDOWN || this.phase === PHASE.RACING) &&
      now >= r.startsAt && now < r.endsAt;
  }

  /** Returns { accepted, obstacle } – obstacle is true if this tap triggered one. */
  tap(id, side, seq) {
    const now = this.now();
    const runner = this.race?.runners.get(id);
    if (!runner) return { accepted: false };
    if (Number.isFinite(seq) && seq > runner.ackSeq) runner.ackSeq = seq;
    if (!this.raceOpen(now)) return { accepted: false };
    if (runner.finishedAt != null) return { accepted: false };
    if (runner.obstacle || runner.snowball || runner.respawnAt != null || now < runner.stuckUntil) return { accepted: false };
    if (side !== 'L' && side !== 'R') return { accepted: false };
    if (runner.lastSide === side) return { accepted: false };

    while (runner.tapTimes.length && runner.tapTimes[0] <= now - 1000) runner.tapTimes.shift();
    if (runner.tapTimes.length >= MAX_TAPS_PER_SEC) return { accepted: false };

    runner.tapTimes.push(now);
    runner.lastSide = side;
    runner.pos++;
    if (runner.pos >= TRACK_LENGTH) {
      runner.pos = TRACK_LENGTH;
      runner.finishedAt = now - this.race.startsAt;
      return { accepted: true, finished: true };
    }
    if (this.race.hard && runner.snowballIdx < SNOWBALL_STEPS.length &&
        runner.pos >= SNOWBALL_STEPS[runner.snowballIdx]) {
      const roll = SNOWBALL_ROLL_MIN_MS + Math.round(this.rng() * (SNOWBALL_ROLL_MAX_MS - SNOWBALL_ROLL_MIN_MS));
      runner.snowball = { spawnAt: now, hitAt: now + roll, jumps: 0 };
      return { accepted: true, snowball: true };
    }
    if (this.race.obstacles && runner.obstacleIdx < OBSTACLE_STEPS.length &&
        runner.pos >= OBSTACLE_STEPS[runner.obstacleIdx]) {
      this.spawnObstacle(runner, now);
      return { accepted: true, obstacle: true };
    }
    return { accepted: true };
  }

  spawnObstacle(runner, now) {
    const hard = !!this.race?.hard;
    if (hard && this.rng() < 0.5) {
      // arrow sequence, e.g. ↑ ← ↓ – consecutive arrows always differ so it is readable
      const seq = [];
      while (seq.length < ARROW_SEQ_LEN) {
        const a = ARROWS[Math.floor(this.rng() * ARROWS.length)];
        if (a !== seq[seq.length - 1]) seq.push(a);
        else seq.push(ARROWS[(ARROWS.indexOf(a) + 1) % ARROWS.length]);
      }
      runner.obstacle = { type: 'arrows', n: ++this.obstacleCounter, seq, progress: 0, expiresAt: now + OBSTACLE_TIMEOUT_MS };
      return;
    }
    const pool = [...OBSTACLE_SYMBOLS];
    const pick = () => pool.splice(Math.floor(this.rng() * pool.length), 1)[0];
    const target = pick();
    const options = [target];
    while (options.length < (hard ? HARD_PICK_OPTIONS : 3)) options.push(pick());
    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }
    runner.obstacle = {
      type: 'pick',
      n: ++this.obstacleCounter,
      target,
      options,
      expiresAt: now + OBSTACLE_TIMEOUT_MS,
    };
  }

  /** Returns { ok, correct, done }. Arrow obstacles take one arrow per call. */
  obstacleChoice(id, choice) {
    const now = this.now();
    const runner = this.race?.runners.get(id);
    if (!runner || !runner.obstacle || !this.raceOpen(now)) return { ok: false };
    const o = runner.obstacle;
    const right = o.type === 'arrows' ? choice === o.seq[o.progress] : choice === o.target;
    if (right) {
      if (o.type === 'arrows' && ++o.progress < o.seq.length) return { ok: true, correct: true, done: false };
      runner.obstacle = null;
      runner.obstacleIdx++;
      return { ok: true, correct: true, done: true };
    }
    runner.obstacle = null;
    runner.stuckUntil = now + WRONG_FREEZE_MS;
    runner.respawnAt = now + WRONG_FREEZE_MS;
    return { ok: true, correct: false, done: false };
  }

  /**
   * Hard mode: jump over the rolling snowball. `at` is the client's estimate of
   * server time when the jump was pressed (compensates network delay, max 300 ms).
   * A jump is a short hop (JUMP_AIR_MS). You clear the snowball if you are in the air
   * when it arrives. Jumping early is harmless: you land and may jump again after
   * JUMP_RECOVER_MS. Presses in the first JUMP_IGNORE_MS are ignored (leftover taps).
   * Pressing while in the air or recovering pushes the next possible jump back by
   * JUMP_MASH_LOCK_MS, so mashing the button doesn't work – timing does.
   * Returns { ok, result: 'ignored' | 'locked' | 'hop' | 'cleared' }.
   */
  jump(id, at) {
    const now = this.now();
    const runner = this.race?.runners.get(id);
    if (!runner || !runner.snowball || !this.raceOpen(now)) return { ok: false };
    let t = Number(at);
    if (!Number.isFinite(t) || t > now) t = now;
    if (t < now - JUMP_LATENCY_MS) t = now - JUMP_LATENCY_MS;
    const sb = runner.snowball;
    if (t - sb.spawnAt < JUMP_IGNORE_MS) return { ok: true, result: 'ignored' };
    if (t < runner.nextJumpAt) {
      runner.nextJumpAt = Math.max(runner.nextJumpAt, t + JUMP_MASH_LOCK_MS);
      return { ok: true, result: 'locked' };
    }
    sb.jumps++;
    runner.jumpUntil = t + JUMP_AIR_MS;
    runner.nextJumpAt = runner.jumpUntil + JUMP_RECOVER_MS;
    if (t >= sb.hitAt - JUMP_AIR_MS) {   // still in the air when it arrives
      runner.snowball = null;
      runner.snowballIdx++;
      return { ok: true, result: 'cleared' };
    }
    return { ok: true, result: 'hop' };
  }

  crash(runner, now) {
    runner.stuckUntil = now + CRASH_FREEZE_MS;
    runner.crashUntil = runner.stuckUntil;
  }

  /**
   * Advance timers. Returns { phaseChanged, obstacleChanged: [ids] }.
   */
  tick() {
    const now = this.now();
    const out = { phaseChanged: false, obstacleChanged: [] };
    if (this.phase === PHASE.COUNTDOWN && now >= this.race.startsAt) {
      this.phase = PHASE.RACING;
      out.phaseChanged = true;
    }
    if (this.phase !== PHASE.RACING) return out;

    for (const [id, r] of this.race.runners) {
      if (r.snowball && now >= r.snowball.hitAt + JUMP_GRACE_MS) {
        r.snowball = null;           // didn't jump: crash
        r.snowballIdx++;
        this.crash(r, now);
        out.obstacleChanged.push(id);
      }
      if (r.obstacle && now >= r.obstacle.expiresAt) {
        r.obstacle = null;           // timed out: let them through
        r.obstacleIdx++;
        out.obstacleChanged.push(id);
      } else if (r.respawnAt != null && now >= r.respawnAt) {
        r.respawnAt = null;
        this.spawnObstacle(r, now);
        out.obstacleChanged.push(id);
      }
    }

    const active = [...this.race.runners.entries()]
      .filter(([id]) => this.players.get(id)?.connected)
      .map(([, r]) => r);
    const allDone = active.length > 0 && active.every((r) => r.finishedAt != null);
    if (allDone || now >= this.race.endsAt) {
      this.finishRace();
      out.phaseChanged = true;
    }
    return out;
  }

  /** Current order of the race. Ties (same finish time, or same step when unfinished) share a place. */
  ranking() {
    if (!this.race) return [];
    const list = [...this.race.runners.entries()].map(([id, r]) => ({ id, pos: r.pos, finishedAt: r.finishedAt }));
    list.sort((a, b) => {
      const af = a.finishedAt != null, bf = b.finishedAt != null;
      if (af && bf) return a.finishedAt - b.finishedAt;
      if (af !== bf) return af ? -1 : 1;
      return b.pos - a.pos;
    });
    let prev = null;
    list.forEach((e, i) => {
      const same = prev && (
        (e.finishedAt != null && e.finishedAt === prev.finishedAt) ||
        (e.finishedAt == null && prev.finishedAt == null && e.pos === prev.pos));
      e.place = same ? prev.place : i + 1;
      prev = e;
    });
    return list;
  }

  finishRace() {
    const practice = this.race.practice;
    const rows = this.ranking().map((e) => {
      const p = this.players.get(e.id);
      const points = practice ? 0 : pointsForPlace(e.place);
      if (!practice) this.totals.set(e.id, (this.totals.get(e.id) || 0) + points);
      return { id: e.id, name: p.name, avatar: p.avatar, place: e.place, pos: e.pos, finishedAt: e.finishedAt, points };
    });
    for (const row of rows) row.total = this.totals.get(row.id) || 0;
    this.lastResults = { heat: this.heat, practice, rows };
    this.race = null;
    this.phase = PHASE.RESULTS;
  }

  standings() {
    const list = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, connected: p.connected, total: this.totals.get(p.id) || 0,
    }));
    list.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    let prev = null;
    list.forEach((e, i) => {
      e.place = prev && prev.total === e.total ? prev.place : i + 1;
      prev = e;
    });
    return list;
  }

  // ---------- snapshots sent to clients (always full state) ----------

  publicState() {
    const r = this.race;
    return {
      phase: this.phase,
      heat: this.heat,
      heats: this.heats,
      lang: this.lang,
      obstacles: this.obstacles,
      hard: r ? r.hard : this.hard,
      practice: r ? r.practice : false,
      startsAt: r ? r.startsAt : null,
      endsAt: r ? r.endsAt : null,
      trackLength: TRACK_LENGTH,
      maxPlayers: MAX_PLAYERS,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar, connected: p.connected,
      })),
      participants: r ? [...r.runners.keys()] : [],
      standings: this.standings(),
      results: this.lastResults,
      serverNow: this.now(),
    };
  }

  raceSnapshot() {
    if (!this.race) return [];
    const now = this.now();
    return [...this.race.runners.entries()].map(([id, r]) => ({
      id,
      pos: r.pos,
      finishedAt: r.finishedAt,
      stuck: !!r.obstacle || r.respawnAt != null || now < r.stuckUntil,
      hazard: r.snowball ? 'snowball' : now < r.crashUntil ? 'crash' : null,
      air: now < r.jumpUntil,
      snowball: r.snowball ? { spawnAt: r.snowball.spawnAt, hitAt: r.snowball.hitAt } : null,
    }));
  }

  meSnapshot(id) {
    const r = this.race?.runners.get(id);
    if (!r) return { inRace: false };
    const entry = this.ranking().find((e) => e.id === id);
    const o = r.obstacle;
    return {
      inRace: true,
      pos: r.pos,
      rank: entry.place,
      of: this.race.runners.size,
      finishedAt: r.finishedAt,
      lastSide: r.lastSide,
      ackSeq: r.ackSeq,
      obstacle: o ? { type: o.type, n: o.n, target: o.target, options: o.options, seq: o.seq, progress: o.progress, expiresAt: o.expiresAt } : null,
      stuckUntil: Math.max(r.stuckUntil, r.respawnAt || 0),
      snowball: r.snowball ? {
        spawnAt: r.snowball.spawnAt,
        hitAt: r.snowball.hitAt,
        readyAt: r.snowball.spawnAt + JUMP_IGNORE_MS,  // presses before this are ignored
        zoneFrom: r.snowball.hitAt - JUMP_AIR_MS,      // a jump from here on clears it
        airMs: JUMP_AIR_MS,
        recoverMs: JUMP_RECOVER_MS,
        mashLockMs: JUMP_MASH_LOCK_MS,
      } : null,
      nextJumpAt: r.nextJumpAt,
      jumpUntil: r.jumpUntil,
      crashUntil: r.crashUntil,
    };
  }
}

module.exports = {
  Game,
  PHASE,
  TRACK_LENGTH,
  COUNTDOWN_MS,
  RACE_MS,
  MAX_TAPS_PER_SEC,
  OBSTACLE_STEPS,
  WRONG_FREEZE_MS,
  OBSTACLE_TIMEOUT_MS,
  POINTS,
  MAX_PLAYERS,
  DISCONNECT_GRACE_MS,
  AVATARS,
  OBSTACLE_SYMBOLS,
  LANGS,
  ARROWS,
  SNOWBALL_STEPS,
  SNOWBALL_ROLL_MIN_MS,
  SNOWBALL_ROLL_MAX_MS,
  JUMP_IGNORE_MS,
  JUMP_AIR_MS,
  JUMP_RECOVER_MS,
  JUMP_MASH_LOCK_MS,
  JUMP_GRACE_MS,
  JUMP_LATENCY_MS,
  CRASH_FREEZE_MS,
  pointsForPlace,
  cleanName,
};
