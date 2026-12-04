// Player page: join, lobby, countdown, race input, obstacles, results.
(function () {
  'use strict';
  const { t } = I18N;
  const $ = (id) => document.getElementById(id);

  const socket = KR.connect();
  const clock = KR.clockSync(socket);
  const isPC = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  const KEYS = { token: 'kanerace.token', name: 'kanerace.name', avatar: 'kanerace.avatar' };
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    del: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  let lang = I18N.DEFAULT_LANG;
  let avatars = [];
  let state = null;
  let meId = null;
  let me = null;                 // last `me` snapshot from the server
  let chosenAvatar = store.get(KEYS.avatar);
  let joinError = null;          // i18n key shown on the join form
  let wantJoin = !!store.get(KEYS.token); // auto-rejoin if we have a token
  let shownObstacleN = 0;
  let lastPhase = null;
  // hard mode
  let shownSnowball = 0;         // spawnAt of the snowball currently shown
  // local mirror of the server's jump rules, so the button reacts instantly
  const jumpState = { airUntil: 0, nextJumpAt: 0 };
  let arrowProgress = 0;         // local progress in an arrow-sequence obstacle
  // Answers are ignored for a moment after an obstacle appears, so taps meant
  // for the pads (or a leftover arrow key) never count as a wrong answer.
  const OBSTACLE_LOCK_MS = 600;
  let obstacleReadyAt = 0;
  let obstacleLockTimer = null;
  let currentObstacle = null;
  const ARROW_GLYPH = { U: '↑', D: '↓', L: '←', R: '→' };
  const ARROW_KEY = { arrowup: 'U', w: 'U', arrowdown: 'D', s: 'D', arrowleft: 'L', a: 'L', arrowright: 'R', d: 'R' };

  // client-side prediction of our own position (server is the authority)
  const pred = { lastSide: null, seq: Date.now(), pending: [], tapTimes: [] };

  // ---------- screens ----------
  const screens = ['s-connecting', 's-join', 's-lobby', 's-countdown', 's-race'];
  let current = 's-connecting';
  function show(id) {
    if (current !== id) {
      for (const s of screens) $(s).hidden = s !== id;
      current = id;
      if (id === 's-join') setTimeout(() => { if (!$('name').value) $('name').focus(); }, 50);
    }
    document.body.classList.toggle('racing', id === 's-race' || id === 's-countdown');
  }

  function banner(key) {
    const b = $('banner');
    b.hidden = !key;
    if (key) b.textContent = t(lang, key);
  }

  // ---------- join form ----------
  function avatarGrid(container, selected, onPick) {
    container.replaceChildren(...avatars.map((a) => KR.el('button', {
      type: 'button', class: 'avatar-opt', role: 'radio', 'aria-checked': String(a === selected), 'aria-label': a, text: a,
      onclick: () => {
        container.querySelectorAll('.avatar-opt').forEach((b) => b.setAttribute('aria-checked', String(b.textContent === a)));
        onPick(a);
      },
    })));
  }

  function renderJoin() {
    if (!avatars.includes(chosenAvatar)) chosenAvatar = avatars[Math.floor(Math.random() * avatars.length)];
    avatarGrid($('avatars'), chosenAvatar, (a) => { chosenAvatar = a; });
    if (!$('name').value) $('name').value = store.get(KEYS.name) || '';
    $('join-error').hidden = !joinError;
    $('join-error').textContent = joinError ? t(lang, joinError) : '';
  }

  $('join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('name').value.replace(/\s+/g, ' ').trim();
    if (Array.from(name).length < 1 || Array.from(name).length > 20) {
      joinError = 'err_name';
      return renderJoin();
    }
    store.set(KEYS.name, name);
    store.set(KEYS.avatar, chosenAvatar);
    joinError = null;
    wantJoin = true;
    sendJoin();
  });

  function sendJoin() {
    if (!socket.connected) { socket.connect(); return; } // 'connect' handler will send it
    socket.emit('player:join', {
      name: store.get(KEYS.name) || $('name').value,
      avatar: chosenAvatar,
      token: store.get(KEYS.token) || undefined,
    });
  }

  $('leave-btn').addEventListener('click', () => {
    if (!confirm(t(lang, 'leaveConfirm'))) return;
    socket.emit('player:leave');
    store.del(KEYS.token);
    meId = null;
    wantJoin = false;
    render();
  });

  // ---------- socket events ----------
  socket.on('connect', () => {
    banner(null);
    if (wantJoin) sendJoin();
    else render();
  });
  socket.on('disconnect', (reason) => {
    if (reason !== 'io client disconnect' && reason !== 'io server disconnect') banner('reconnecting');
  });
  socket.io.on('reconnect_attempt', () => banner('reconnecting'));

  socket.on('config', (c) => { avatars = c.avatars; render(); });

  socket.on('state', (s) => {
    const newRace = s.phase === 'COUNTDOWN' && (!state || state.phase !== 'COUNTDOWN');
    state = s;
    if (newRace) {
      pred.lastSide = null; pred.pending = []; pred.tapTimes = [];
      me = null; shownObstacleN = 0; shownSnowball = 0; jumpState.airUntil = 0; jumpState.nextJumpAt = 0; currentObstacle = null;
      $('obstacle').hidden = true; $('snowball').hidden = true; $('frozen').hidden = true;
    }
    if (s.lang !== lang) { lang = s.lang; I18N.apply(lang); renderHints(); }
    if (meId && !s.players.some((p) => p.id === meId)) {
      // we were purged/kicked or the server restarted: rejoin automatically if possible
      meId = null;
      if (wantJoin && socket.connected) sendJoin();
    }
    render();
  });

  socket.on('player:welcome', (w) => {
    meId = w.id;
    store.set(KEYS.token, w.token);
    store.set(KEYS.name, w.name);
    store.set(KEYS.avatar, w.avatar);
    chosenAvatar = w.avatar;
    joinError = null;
    state = w.state;
    if (state.lang !== lang) { lang = state.lang; I18N.apply(lang); renderHints(); }
    render();
  });

  socket.on('player:error', ({ code }) => {
    joinError = 'err_' + (['name', 'full'].includes(code) ? code : 'generic');
    wantJoin = false;
    store.del(KEYS.token);
    meId = null;
    render();
  });

  socket.on('player:kicked', () => {
    store.del(KEYS.token);
    meId = null; wantJoin = false; joinError = 'kicked';
    render();
  });

  socket.on('player:replaced', () => {
    meId = null; wantJoin = false; joinError = 'replaced';
    render();
  });

  socket.on('me', (m) => {
    if (!m.inRace) { me = null; return; }
    me = m;
    pred.pending = pred.pending.filter((s) => s > m.ackSeq);
    if (pred.pending.length === 0) pred.lastSide = m.lastSide;
    if (m.obstacle && m.obstacle.n !== shownObstacleN) {
      shownObstacleN = m.obstacle.n;
      vibrate();
      renderObstacle(m.obstacle);
    } else if (m.obstacle && m.obstacle.type === 'arrows' && m.obstacle.progress > arrowProgress) {
      arrowProgress = m.obstacle.progress;
      renderArrowSeq();
    }
    if (!m.obstacle) { $('obstacle').hidden = true; currentObstacle = null; }

    const hadSnowball = !$('snowball').hidden;
    if (m.snowball && m.snowball.spawnAt !== shownSnowball) {
      shownSnowball = m.snowball.spawnAt;
      vibrate();
      $('lane-sled').textContent = myPlayer()?.avatar || '🛷';
      $('lane-sled').classList.remove('air');
      $('jump-btn').dataset.label = '';
      $('snowball').hidden = false;
    }
    if (m.snowball || m.nextJumpAt) jumpState.nextJumpAt = Math.max(jumpState.nextJumpAt, m.nextJumpAt || 0);
    if (!m.snowball && hadSnowball) {
      $('snowball').hidden = true;
      if (!(m.crashUntil > clock.now())) toast(t(lang, 'jumpOk')); // cleared it
    }
    updateRace();
  });

  function vibrate() {
    if (navigator.vibrate) { try { navigator.vibrate(30); } catch { /* ignore */ } }
  }

  function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 900);
  }

  // ---------- main render ----------
  function myPlayer() { return state?.players.find((p) => p.id === meId); }
  function inHeat() { return !!(state && meId && state.participants.includes(meId)); }
  function raceStarted() { return state && state.startsAt != null && clock.now() >= state.startsAt; }

  function render() {
    if (!socket.connected && !state) return show('s-connecting');
    if (!meId) {
      if (wantJoin && socket.connected && !joinError) return show('s-connecting');
      if (!avatars.length) return show('s-connecting');
      renderJoin();
      return show('s-join');
    }
    const phase = state.phase;
    if ((phase === 'COUNTDOWN' || phase === 'RACING') && inHeat()) {
      show(raceStarted() ? 's-race' : 's-countdown');
      updateRace();
      lastPhase = phase;
      return;
    }
    lastPhase = phase;
    renderLobby();
    show('s-lobby');
  }

  function renderLobby() {
    const p = myPlayer();
    $('lobby-avatar').textContent = p ? p.avatar : '';
    $('lobby-name').textContent = p ? p.name : '';
    const phase = state.phase;
    const card = $('result-card');
    card.hidden = true;
    $('lobby-actions').hidden = phase === 'COUNTDOWN' || phase === 'RACING';
    $('lobby-note').textContent = '';

    if (phase === 'LOBBY') {
      $('lobby-title').textContent = t(lang, 'youreIn');
      $('lobby-sub').textContent = t(lang, 'waitHost');
      $('lobby-note').textContent = t(lang, 'lookAtScreen');
    } else if (phase === 'COUNTDOWN' || phase === 'RACING') {
      $('lobby-title').textContent = t(lang, 'heatRunning');
      $('lobby-sub').textContent = t(lang, 'joinNext');
    } else if (phase === 'RESULTS') {
      const r = state.results;
      $('lobby-title').textContent = r.practice ? t(lang, 'practiceResults') : t(lang, 'heatResults', { n: r.heat, total: state.heats });
      $('lobby-sub').textContent = t(lang, 'waitNext');
      const row = r.rows.find((x) => x.id === meId);
      card.hidden = false;
      if (row) {
        $('result-place').textContent = (row.place <= 3 ? ['🥇', '🥈', '🥉'][row.place - 1] + ' ' : '') + t(lang, 'yourPlace', { place: row.place });
        $('result-detail').textContent = row.finishedAt != null
          ? t(lang, 'seconds', { s: (row.finishedAt / 1000).toFixed(2) })
          : t(lang, 'reachedPct', { pct: Math.round((row.pos / state.trackLength) * 100) });
        $('result-points').textContent = r.practice ? t(lang, 'noPoints') : t(lang, row.points === 1 ? 'pointsEarned1' : 'pointsEarned', { points: row.points });
      } else {
        $('result-place').textContent = '';
        $('result-detail').textContent = t(lang, 'notInHeat');
        $('result-points').textContent = '';
      }
      const st = state.standings.find((s) => s.id === meId);
      $('result-total').textContent = st ? t(lang, st.total === 1 ? 'totalPoints1' : 'totalPoints', { total: st.total }) : '';
    } else if (phase === 'FINAL') {
      $('lobby-title').textContent = t(lang, 'finalTitle');
      $('lobby-sub').textContent = t(lang, 'merryXmas');
      const st = state.standings.find((s) => s.id === meId);
      card.hidden = !st;
      if (st) {
        $('result-place').textContent = (st.place <= 3 ? ['🏆', '🥈', '🥉'][st.place - 1] + ' ' : '') + t(lang, 'yourFinal', { place: st.place });
        $('result-detail').textContent = '';
        $('result-points').textContent = '';
        $('result-total').textContent = t(lang, st.total === 1 ? 'totalPoints1' : 'totalPoints', { total: st.total });
      }
    }
    const changeGrid = $('avatars-change');
    if (p && avatars.length) avatarGrid(changeGrid, p.avatar, (a) => socket.emit('player:avatar', { avatar: a }));
  }

  function renderHints() {
    document.querySelectorAll('[data-hint]').forEach((n) => { n.textContent = t(lang, isPC ? 'hintKeys' : 'hintTouch'); });
  }

  // ---------- race ----------
  function stuckNow() {
    return !!(me && (me.obstacle || me.snowball || clock.now() < me.stuckUntil));
  }
  function finished() { return !!(me && me.finishedAt != null); }
  function shownPos() {
    const base = me ? me.pos : 0;
    return Math.min(state?.trackLength || 100, base + pred.pending.length);
  }

  function tap(side) {
    if (current !== 's-race' || !state || !inHeat()) return;
    if (clock.now() >= state.endsAt || finished()) return;
    if (stuckNow() || side === pred.lastSide) return flash(side, 'wrong');
    const now = performance.now();
    while (pred.tapTimes.length && pred.tapTimes[0] <= now - 1000) pred.tapTimes.shift();
    if (pred.tapTimes.length >= 12) return; // same cap as the server
    pred.tapTimes.push(now);
    pred.lastSide = side;
    pred.seq++;
    pred.pending.push(pred.seq);
    socket.emit('player:tap', { side, seq: pred.seq });
    flash(side, 'hit');
    updateRace();
  }

  function flash(side, cls) {
    const pad = $('pad-' + side);
    pad.classList.remove('hit', 'wrong');
    void pad.offsetWidth; // restart animation
    pad.classList.add(cls);
    clearTimeout(pad._t);
    pad._t = setTimeout(() => pad.classList.remove(cls), cls === 'hit' ? 90 : 220);
  }

  function updateRace() {
    if (!state) return;
    const pct = Math.round((shownPos() / state.trackLength) * 100);
    $('pct').textContent = pct + '%';
    $('progress-fill').style.width = pct + '%';
    $('progress-sled').style.left = pct + '%';
    $('progress-sled').textContent = myPlayer()?.avatar || '🛷';
    $('rank').textContent = me ? t(lang, 'rankOf', { rank: me.rank, of: me.of }) : '';
    const next = pred.lastSide === 'L' ? 'R' : pred.lastSide === 'R' ? 'L' : null;
    $('pad-L').classList.toggle('next', next === 'L' || next === null);
    $('pad-R').classList.toggle('next', next === 'R' || next === null);
    $('finished').hidden = !finished();
  }

  function optionButton(label, value, num, onChoose) {
    return KR.el('button', {
      type: 'button', 'aria-label': label, 'data-value': value,
      onpointerdown: (e) => { e.preventDefault(); onChoose(value); },
      onclick: (e) => { if (e.detail === 0) onChoose(value); }, // keyboard activation
    }, num ? KR.el('span', { class: 'num', text: num }) : null, label);
  }

  function renderObstacle(o) {
    currentObstacle = o;
    const other = lang === 'en' ? 'da' : 'en';
    const opts = $('obstacle-options');
    const keys = $('obstacle-keys');
    if (o.type === 'arrows') {
      arrowProgress = o.progress || 0;
      $('obstacle-ask').textContent = t(lang, 'arrowsTitle');
      $('obstacle-ask2').textContent = t(other, 'arrowsTitle');
      $('arrow-seq').hidden = false;
      renderArrowSeq();
      opts.className = 'obstacle-options four arrows';
      opts.replaceChildren(...['L', 'U', 'D', 'R'].map((a) => optionButton(ARROW_GLYPH[a], a, null, chooseArrow)));
      keys.hidden = !isPC;
      keys.textContent = t(lang, 'arrowsKeys');
    } else {
      $('obstacle-ask').textContent = t(lang, 'obstaclePick', { target: o.target });
      $('obstacle-ask2').textContent = t(other, 'obstaclePick', { target: o.target });
      $('arrow-seq').hidden = true;
      opts.className = 'obstacle-options' + (o.options.length === 4 ? ' four' : '');
      opts.replaceChildren(...o.options.map((sym, i) => optionButton(sym, sym, String(i + 1), choose)));
      keys.hidden = true;
    }
    obstacleReadyAt = performance.now() + OBSTACLE_LOCK_MS;
    opts.classList.add('locked');
    clearTimeout(obstacleLockTimer);
    obstacleLockTimer = setTimeout(() => opts.classList.remove('locked'), OBSTACLE_LOCK_MS);
    $('obstacle').hidden = false;
  }

  function obstacleLocked() {
    return performance.now() < obstacleReadyAt;
  }

  function renderArrowSeq() {
    const o = currentObstacle;
    if (!o || o.type !== 'arrows') return;
    $('arrow-seq').replaceChildren(...o.seq.map((a, i) => KR.el('span', {
      class: i < arrowProgress ? 'done' : i === arrowProgress ? 'current' : '', text: ARROW_GLYPH[a],
    })));
  }

  function choose(sym) {
    if ($('obstacle').hidden || obstacleLocked()) return;
    $('obstacle').hidden = true;
    socket.emit('player:obstacle', { choice: sym });
  }

  function chooseArrow(a) {
    const o = currentObstacle;
    if ($('obstacle').hidden || obstacleLocked() || !o || o.type !== 'arrows') return;
    socket.emit('player:obstacle', { choice: a });
    if (a === o.seq[arrowProgress]) {
      arrowProgress++;
      if (arrowProgress >= o.seq.length) $('obstacle').hidden = true;
      else renderArrowSeq();
    } else {
      $('obstacle').hidden = true; // wrong: the server freezes us
    }
  }

  // Mirrors game.jump(): ignore the first 0.5 s, a jump is a short hop, and
  // pressing while in the air / recovering pushes the next jump back.
  function jump() {
    const sb = me?.snowball;
    if ($('snowball').hidden || !sb) return;
    const now = clock.now();
    if (now < sb.readyAt) return; // leftover taps from racing: not even sent
    socket.emit('player:jump', { at: now });
    if (now < jumpState.nextJumpAt) {
      jumpState.nextJumpAt = Math.max(jumpState.nextJumpAt, now + sb.mashLockMs);
      $('jump-btn').classList.remove('nope'); void $('jump-btn').offsetWidth; $('jump-btn').classList.add('nope');
      return;
    }
    jumpState.airUntil = now + sb.airMs;
    jumpState.nextJumpAt = jumpState.airUntil + sb.recoverMs;
  }

  $('jump-btn').addEventListener('pointerdown', (e) => { e.preventDefault(); jump(); });
  $('jump-btn').addEventListener('click', (e) => { if (e.detail === 0) jump(); });

  // pads: pointerdown (not click) for instant response; multi-touch works
  for (const side of ['L', 'R']) {
    const pad = $('pad-' + side);
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(side); });
    pad.addEventListener('click', (e) => { if (e.detail === 0) tap(side); }); // Enter/Space on focused button
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  document.addEventListener('keydown', (e) => {
    if (current !== 's-race') return;
    if (e.repeat) { e.preventDefault(); return; } // holding a key does nothing
    const k = e.key.toLowerCase();
    if (!$('snowball').hidden) {
      if (k === ' ' || k === 'arrowup' || k === 'w') jump();
      e.preventDefault();
      return;
    }
    if (!$('obstacle').hidden && currentObstacle) {
      if (currentObstacle.type === 'arrows') {
        if (ARROW_KEY[k]) { chooseArrow(ARROW_KEY[k]); e.preventDefault(); }
      } else if (/^[1-4]$/.test(e.key)) {
        const btn = $('obstacle-options').children[Number(e.key) - 1];
        if (btn) choose(btn.dataset.value);
        e.preventDefault();
      }
      return;
    }
    if (k === 'a' || e.key === 'ArrowLeft') { e.preventDefault(); tap('L'); }
    else if (k === 'l' || e.key === 'ArrowRight') { e.preventDefault(); tap('R'); }
  });

  // no scrolling or pinch-zoom while racing
  document.addEventListener('touchmove', (e) => { if (document.body.classList.contains('racing')) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => { if (document.body.classList.contains('racing')) e.preventDefault(); });

  // ---------- animation loop: countdown, timers, frozen overlay ----------
  let lastCount = null;
  function frame() {
    requestAnimationFrame(frame);
    if (!state || !meId) return;
    const phase = state.phase;
    if ((phase === 'COUNTDOWN' || phase === 'RACING') && inHeat()) {
      const now = clock.now();
      if (now < state.startsAt) {
        if (current !== 's-countdown') show('s-countdown');
        const n = Math.ceil((state.startsAt - now) / 1000);
        if (n !== lastCount) {
          lastCount = n;
          const el = $('countdown-num');
          el.textContent = String(n);
          el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
        }
      } else {
        if (current !== 's-race') { show('s-race'); updateRace(); }
        lastCount = null;
        const left = Math.max(0, Math.ceil((state.endsAt - now) / 1000));
        $('time-left').textContent = left > 0 ? t(lang, 'seconds', { s: left }) : t(lang, 'timeUp');
        const frozen = !!(me && !me.obstacle && !me.snowball && now < me.stuckUntil && !finished());
        const crashed = frozen && now < me.crashUntil;
        $('frozen').hidden = !frozen;
        $('frozen').classList.toggle('crash', crashed);
        if (frozen) {
          $('frozen-emoji').textContent = crashed ? '💥' : '🥶';
          $('frozen-text').textContent = crashed ? `${t(lang, 'crashed')} ${t(lang, 'crashedText')}` : t(lang, 'frozenWrong');
        }
        if (me?.snowball && !$('snowball').hidden) animateSnowball(me.snowball, now);
        if (me?.obstacle && !$('obstacle').hidden) {
          const frac = Math.max(0, (me.obstacle.expiresAt - now) / 5000);
          $('obstacle-timer-fill').style.width = (frac * 100).toFixed(1) + '%';
          if (!obstacleLocked()) $('obstacle-options').classList.remove('locked'); // in case the timer fired late
        }
      }
    }
  }

  // Snowball rolls from the right towards the sled. The green zone is where the ball is
  // when a jump clears it (you must still be in the air when it arrives).
  const LANE_SLED = 10, LANE_END = 96; // percent
  function animateSnowball(sb, now) {
    const span = sb.hitAt - sb.spawnAt;
    const f = Math.max(0, Math.min(1.15, (now - sb.spawnAt) / span));
    const x = (frac) => LANE_SLED + (1 - frac) * (LANE_END - LANE_SLED);
    const fz = (sb.zoneFrom - sb.spawnAt) / span;
    const zone = $('jump-zone');
    zone.style.left = (LANE_SLED - 4) + '%';
    zone.style.width = (x(fz) - LANE_SLED + 4) + '%';
    const ball = $('ball');
    ball.style.left = x(f) + '%';
    ball.style.transform = `rotate(${-f * 900}deg)`;
    $('lane-sled').classList.toggle('air', now < jumpState.airUntil);

    const btn = $('jump-btn');
    const notYet = now < sb.readyAt;
    const waiting = !notYet && now < jumpState.nextJumpAt;
    btn.classList.toggle('wait', notYet || waiting);
    btn.classList.toggle('now', !notYet && !waiting && now >= sb.zoneFrom);
    const label = notYet ? 'jumpGetReady' : now < jumpState.airUntil ? 'jumpInAir' : waiting ? 'jumpWait' : 'jumpBtn';
    if (btn.dataset.label !== label) {
      btn.dataset.label = label;
      btn.querySelector('[data-i18n]').textContent = t(lang, label);
    }
    const cd = $('jump-cooldown');
    cd.style.width = waiting ? Math.min(100, ((jumpState.nextJumpAt - now) / (sb.airMs + sb.recoverMs)) * 100) + '%' : '0%';
  }

  I18N.apply(lang);
  renderHints();
  render();
  requestAnimationFrame(frame);
})();
