// Small helpers shared by play.js and host.js.
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);

  /** Socket.IO connection. Add ?polling=1 to the URL to force long-polling (firewall test). */
  function connect() {
    const opts = { reconnectionDelay: 500, reconnectionDelayMax: 3000 };
    if (params.get('polling') === '1') opts.transports = ['polling'];
    return io(opts);
  }

  /**
   * Clock sync: estimates offset = serverTime - clientTime with a few ping/pongs,
   * keeping the sample with the lowest round-trip. Re-pings every 20 s, which also
   * counts as traffic for Render's idle timer.
   */
  function clockSync(socket) {
    const clock = { offset: 0, rtt: Infinity, now: () => Date.now() + clock.offset };
    socket.on('time:pong', ({ t, server }) => {
      if (typeof t !== 'number') return;
      const now = Date.now();
      const rtt = now - t;
      // keep the best sample, but let it age so drift is corrected
      if (rtt <= clock.rtt * 1.5 || rtt < 150) {
        clock.rtt = Math.min(rtt, clock.rtt * 1.2 + 5);
        clock.offset = server + rtt / 2 - now;
      }
    });
    const burst = () => {
      clock.rtt = Infinity;
      for (let i = 0; i < 5; i++) setTimeout(() => socket.emit('time:ping', { t: Date.now() }), i * 150);
    };
    socket.on('connect', burst);
    setInterval(() => socket.emit('time:ping', { t: Date.now() }), 20000);
    return clock;
  }

  function el(tag, attrs, ...children) {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children) if (c != null) n.append(c);
    return n;
  }

  /** Falling snow on a full-screen canvas. Disabled for prefers-reduced-motion. */
  function snow(canvas, count = 110) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduce.matches) { canvas.remove(); return; }
    const ctx = canvas.getContext('2d');
    let w, h, flakes = [];
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const make = (top) => ({
      x: Math.random() * w, y: top ? -10 : Math.random() * h,
      r: 1 + Math.random() * 2.6, s: 18 + Math.random() * 40, d: Math.random() * Math.PI * 2,
    });
    resize();
    window.addEventListener('resize', resize);
    for (let i = 0; i < count; i++) flakes.push(make(false));
    let last = performance.now();
    const frame = (t) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      for (const f of flakes) {
        f.y += f.s * dt; f.d += dt; f.x += Math.sin(f.d) * 12 * dt;
        if (f.y > h + 10) Object.assign(f, make(true));
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
      if (!reduce.matches) requestAnimationFrame(frame); else ctx.clearRect(0, 0, w, h);
    };
    requestAnimationFrame(frame);
  }

  window.KR = { params, connect, clockSync, el, snow };
})();
