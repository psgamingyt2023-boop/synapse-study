/* Synapse — motion engine: one rAF ticker for everything */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;

  /* ---------------- ticker ---------------- */
  var tasks = [];
  var raf = null, last = performance.now();

  function addTask(fn) { var t = { fn: fn }; tasks.push(t); start(); return t; }
  function killTask(t) { var i = tasks.indexOf(t); if (i > -1) tasks.splice(i, 1); }
  function start() {
    if (raf || reduce) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = null; }
  function tick(now) {
    var dt = Math.min(48, now - last);
    last = now;
    for (var i = tasks.length - 1; i >= 0; i--) tasks[i].fn(dt, now);
    raf = requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop();
    else if (tasks.length) start();
  });

  /* ---------------- spring ---------------- */
  function spring(opts) {
    var value = opts.from == null ? 0 : opts.from;
    var target = opts.to == null ? 1 : opts.to;
    var v = opts.velocity || 0;
    var k = opts.stiffness || 130;
    var d = opts.damping || 18;
    var onUpdate = opts.onUpdate || function () {};
    var onDone = opts.onDone;
    var task;

    function step(dtms) {
      var dt = Math.min(48, dtms) / 1000;
      var force = (target - value) * k - v * d;
      v += force * dt;
      value += v * dt;
      if (Math.abs(target - value) < 0.0012 && Math.abs(v) < 0.012) {
        value = target;
        onUpdate(value);
        killTask(task);
        if (onDone) onDone();
        return;
      }
      onUpdate(value);
    }
    task = addTask(step);
    return {
      retarget: function (t) { target = t; },
      stop: function () { killTask(task); },
      get value() { return value; }
    };
  }

  /* ---------------- pointer ---------------- */
  var P = { x: innerWidth * 0.5, y: innerHeight * 0.32, px: 0, py: 0, vx: 0, vy: 0, speed: 0, active: false, down: false };
  var trail = [];

  function bindPointer() {
    window.addEventListener('pointermove', function (e) {
      P.px = P.x; P.py = P.y;
      P.x = e.clientX; P.y = e.clientY;
      P.vx = P.x - P.px; P.vy = P.y - P.py;
      P.speed = Math.min(60, Math.hypot(P.vx, P.vy));
      P.active = true;
      if (!reduce) {
        trail.push({ x: P.x, y: P.y, life: 1, sp: P.speed });
        if (trail.length > 26) trail.shift();
      }
    }, { passive: true });
    window.addEventListener('pointerdown', function () { P.down = true; document.body.classList.add('cursor-press'); });
    window.addEventListener('pointerup', function () { P.down = false; document.body.classList.remove('cursor-press'); });
    window.addEventListener('pointerleave', function () { P.active = false; });
  }

  /* ---------------- canvas field ---------------- */
  function initCanvas() {
    var canvas = document.getElementById('bg-canvas');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    var w = 0, h = 0, nodes = [], sparks = [];

    function resize() {
      w = innerWidth; h = innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var count = Math.round(Math.min(88, Math.max(30, (w * h) / 21000)));
      nodes = [];
      for (var i = 0; i < count; i++) {
        nodes.push({
          x: Math.random() * w, y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.14, vy: (Math.random() - 0.5) * 0.14,
          r: Math.random() * 1.4 + 0.6, hot: Math.random() < 0.15
        });
      }
      if (reduce) draw();
    }

    function spawnSparks() {
      if (P.speed < 9 || !P.active) return;
      var n = Math.min(3, Math.round(P.speed / 14));
      for (var i = 0; i < n; i++) {
        sparks.push({
          x: P.x + (Math.random() - 0.5) * 14,
          y: P.y + (Math.random() - 0.5) * 14,
          vx: P.vx * 0.22 + (Math.random() - 0.5) * 1.4,
          vy: P.vy * 0.22 + (Math.random() - 0.5) * 1.4,
          life: 1, r: Math.random() * 1.6 + 0.5
        });
      }
      if (sparks.length > 120) sparks.splice(0, sparks.length - 120);
    }

    function draw() {
      ctx.clearRect(0, 0, w, h);

      var i, n;
      for (i = 0; i < nodes.length; i++) {
        n = nodes[i];
        n.x += n.vx; n.y += n.vy;
        if (n.x < -20) n.x = w + 20; else if (n.x > w + 20) n.x = -20;
        if (n.y < -20) n.y = h + 20; else if (n.y > h + 20) n.y = -20;

        if (P.active) {
          var dx = n.x - P.x, dy = n.y - P.y;
          var d2 = dx * dx + dy * dy;
          var reach = 24000 + P.speed * 900;
          if (d2 < reach && d2 > 0.01) {
            var f = (reach - d2) / reach;
            var inv = 1 / Math.sqrt(d2);
            var push = f * (1.6 + P.speed * 0.12);
            n.x += dx * inv * push;
            n.y += dy * inv * push;
          }
        }
      }

      ctx.lineWidth = 1;
      for (var a = 0; a < nodes.length; a++) {
        for (var b = a + 1; b < nodes.length; b++) {
          var ax = nodes[a].x - nodes[b].x, ay = nodes[a].y - nodes[b].y;
          var dd = ax * ax + ay * ay;
          if (dd < 15000) {
            ctx.strokeStyle = 'rgba(118,185,0,' + ((1 - dd / 15000) * 0.15).toFixed(3) + ')';
            ctx.beginPath();
            ctx.moveTo(nodes[a].x, nodes[a].y);
            ctx.lineTo(nodes[b].x, nodes[b].y);
            ctx.stroke();
          }
        }
      }

      for (i = 0; i < nodes.length; i++) {
        n = nodes[i];
        var dist = Math.hypot(n.x - P.x, n.y - P.y);
        var near = P.active ? Math.max(0, 1 - dist / 240) : 0;
        if (n.hot) {
          ctx.fillStyle = 'rgba(182,255,59,' + (0.3 + near * 0.6).toFixed(3) + ')';
          ctx.shadowColor = 'rgba(182,255,59,0.85)';
          ctx.shadowBlur = 8 + near * 12;
        } else {
          ctx.fillStyle = 'rgba(236,245,236,' + (0.09 + near * 0.34).toFixed(3) + ')';
          ctx.shadowBlur = 0;
        }
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + near * 1.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      // cursor trail ribbon
      if (trail.length > 2) {
        for (i = 1; i < trail.length; i++) {
          var p0 = trail[i - 1], p1 = trail[i];
          var t = i / trail.length;
          ctx.strokeStyle = 'rgba(182,255,59,' + (t * t * 0.5).toFixed(3) + ')';
          ctx.lineWidth = 0.5 + t * (1 + p1.sp * 0.05);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }

      // sparks left behind on fast moves
      for (i = sparks.length - 1; i >= 0; i--) {
        var s = sparks[i];
        s.x += s.vx; s.y += s.vy;
        s.vx *= 0.96; s.vy *= 0.96;
        s.life -= 0.022;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }
        ctx.fillStyle = 'rgba(182,255,59,' + (s.life * 0.6).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * s.life, 0, Math.PI * 2);
        ctx.fill();
      }

      if (P.active) {
        var g = ctx.createRadialGradient(P.x, P.y, 0, P.x, P.y, 150 + P.speed * 3);
        g.addColorStop(0, 'rgba(118,185,0,0.09)');
        g.addColorStop(1, 'rgba(118,185,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(P.x, P.y, 150 + P.speed * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    var frame = 0;
    addTask(function () {
      frame++;
      spawnSparks();
      for (var i = 0; i < trail.length; i++) trail[i].life *= 0.94;
      if (frame % 2 === 0) draw();
      else draw();
    });
    window.addEventListener('resize', resize, { passive: true });
    resize();
  }

  /* ---------------- console particle field ---------------- */
  /* The study console gets its own field rather than borrowing the page background:
   * a depth-sorted layer behind the panel content and a sparse one above it, so the
   * whole working area reads as space without a single word losing contrast. Depth
   * drives size, speed and brightness; the pointer pushes motes aside and lights a
   * soft aura; any click in the console sends a wave out from the centre. */
  function makeSprite(rgb) {
    var size = 64;
    var c = document.createElement('canvas');
    c.width = size; c.height = size;
    var g = c.getContext('2d');
    if (!g) return null;
    var grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grd.addColorStop(0, 'rgba(' + rgb + ',1)');
    grd.addColorStop(0.3, 'rgba(' + rgb + ',0.5)');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function initConsoleField() {
    var frame = document.querySelector('.studio-frame');
    if (!frame) return;
    var back = document.getElementById('console-fx');
    var fore = document.getElementById('console-float');
    var bctx = (back && back.getContext) ? back.getContext('2d') : null;
    var fctx = (fore && fore.getContext) ? fore.getContext('2d') : null;
    if (!bctx && !fctx) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = 1, h = 1, motes = [], floaters = [];
    var pulse = 0, mx = -999, my = -999, pointerOn = false;
    var white = makeSprite('236,245,236'), green = makeSprite('158,224,52');

    function sizeCanvas(c, ctx) {
      if (!ctx) return;
      c.width = Math.floor(w * dpr);
      c.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function build() {
      var area = w * h;
      var count = Math.round(Math.min(340, Math.max(80, area / 3200)));
      var i, d;
      motes = [];
      for (i = 0; i < count; i++) {
        d = 0.28 + Math.random() * 0.72;
        motes.push({
          x: Math.random() * w, y: Math.random() * h, px: 0, py: 0,
          d: d,
          r: (0.55 + Math.random() * 1.5) * (0.55 + d * 0.75),
          vx: (Math.random() - 0.5) * 0.15 * d,
          vy: (Math.random() - 0.5) * 0.15 * d - 0.035 * d,
          a: (0.1 + Math.random() * 0.28) * (0.45 + d * 0.8),
          hot: Math.random() < 0.16,
          link: Math.random() < 0.5
        });
      }
      /* a handful of out-of-focus blobs give the field depth without adding noise */
      var bokeh = Math.round(Math.min(12, Math.max(4, area / 90000)));
      for (i = 0; i < bokeh; i++) {
        motes.push({
          x: Math.random() * w, y: Math.random() * h, px: 0, py: 0,
          d: 1,
          r: 3.4 + Math.random() * 4.6,
          vx: (Math.random() - 0.5) * 0.07,
          vy: (Math.random() - 0.5) * 0.07 - 0.012,
          a: 0.03 + Math.random() * 0.03,
          hot: Math.random() < 0.5,
          link: false
        });
      }
      var fcount = Math.round(Math.min(44, Math.max(14, area / 21000)));
      floaters = [];
      for (i = 0; i < fcount; i++) {
        floaters.push({
          x: Math.random() * w, y: Math.random() * h,
          r: 0.7 + Math.random() * 1.4,
          vy: -(0.08 + Math.random() * 0.24),
          vx: (Math.random() - 0.5) * 0.09,
          a: 0.05 + Math.random() * 0.05,
          ph: Math.random() * 6.28,
          hot: Math.random() < 0.3
        });
      }
    }

    function size() {
      var r = frame.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      sizeCanvas(back, bctx);
      sizeCanvas(fore, fctx);
      build();
      if (reduce) draw(0);
    }

    function draw(dt) {
      var k = dt ? Math.min(2.4, dt / 16.67) : 1;
      var i, a, b, n;

      if (bctx) {
        bctx.clearRect(0, 0, w, h);
        for (i = 0; i < motes.length; i++) {
          n = motes[i];
          n.x += n.vx * k; n.y += n.vy * k;
          if (n.x < -30) n.x = w + 30; else if (n.x > w + 30) n.x = -30;
          if (n.y < -30) n.y = h + 30; else if (n.y > h + 30) n.y = -30;

          if (pointerOn) {
            var dx = n.x - mx, dy = n.y - my;
            var d2 = dx * dx + dy * dy;
            var reach = 14000 * n.d + 5000;
            if (d2 < reach && d2 > 0.01) {
              var f = (reach - d2) / reach;
              var inv = 1 / Math.sqrt(d2);
              var push = f * 1.05 * n.d;
              n.x += dx * inv * push;
              n.y += dy * inv * push;
            }
          }
          n.px = n.x; n.py = n.y;
        }

        bctx.lineWidth = 1;
        for (a = 0; a < motes.length; a++) {
          var A = motes[a];
          if (!A.link) continue;
          for (b = a + 1; b < motes.length; b++) {
            var B = motes[b];
            if (!B.link) continue;
            var ax = A.px - B.px, ay = A.py - B.py;
            var dd = ax * ax + ay * ay;
            if (dd < 13500) {
              bctx.strokeStyle = 'rgba(118,185,0,' + ((1 - dd / 13500) * (0.14 + pulse * 0.18)).toFixed(3) + ')';
              bctx.beginPath();
              bctx.moveTo(A.px, A.py);
              bctx.lineTo(B.px, B.py);
              bctx.stroke();
            }
          }
        }

        for (i = 0; i < motes.length; i++) {
          n = motes[i];
          var near = 0;
          if (pointerOn) {
            var ex = n.px - mx, ey = n.py - my;
            near = Math.max(0, 1 - Math.sqrt(ex * ex + ey * ey) / 240);
          }
          var s2 = n.r * 6 + near * 10;
          bctx.globalAlpha = Math.min(1, n.a + near * 0.5 + pulse * 0.16);
          bctx.drawImage(n.hot ? green : white, n.px - s2 / 2, n.py - s2 / 2, s2, s2);
        }
        bctx.globalAlpha = 1;

        if (pointerOn) {
          var rad = 220 + pulse * 160;
          var g = bctx.createRadialGradient(mx, my, 0, mx, my, rad);
          g.addColorStop(0, 'rgba(118,185,0,' + (0.11 + pulse * 0.05).toFixed(3) + ')');
          g.addColorStop(1, 'rgba(118,185,0,0)');
          bctx.fillStyle = g;
          bctx.beginPath();
          bctx.arc(mx, my, rad, 0, Math.PI * 2);
          bctx.fill();
        }
      }

      if (fctx) {
        fctx.clearRect(0, 0, w, h);
        for (i = 0; i < floaters.length; i++) {
          var fl = floaters[i];
          fl.ph += 0.01 * k;
          fl.x += (fl.vx + Math.sin(fl.ph) * 0.2) * k;
          fl.y += fl.vy * k;
          if (fl.y < -24) { fl.y = h + 24; fl.x = Math.random() * w; }
          if (fl.x < -24) fl.x = w + 24; else if (fl.x > w + 24) fl.x = -24;
          var fs = fl.r * 5;
          fctx.globalAlpha = fl.a;
          fctx.drawImage(fl.hot ? green : white, fl.x - fs / 2, fl.y - fs / 2, fs, fs);
        }
        fctx.globalAlpha = 1;
      }

      pulse *= 0.94;
      if (pulse < 0.002) pulse = 0;
    }

    function burst() {
      pulse = 1;
      for (var i = 0; i < motes.length; i++) {
        var n = motes[i];
        n.vx += (n.x - w / 2) * 0.006;
        n.vy += (n.y - h / 2) * 0.006;
      }
    }

    frame.addEventListener('mousemove', function (e) {
      var r = frame.getBoundingClientRect();
      mx = e.clientX - r.left; my = e.clientY - r.top; pointerOn = true;
    }, { passive: true });
    frame.addEventListener('mouseleave', function () { pointerOn = false; });
    frame.addEventListener('click', function (e) {
      var r = frame.getBoundingClientRect();
      mx = e.clientX - r.left; my = e.clientY - r.top;
      burst();
    }, { passive: true });

    if (!reduce) addTask(function (dt) { draw(dt); });
    window.addEventListener('resize', size, { passive: true });
    if (window.ResizeObserver) {
      try { new ResizeObserver(size).observe(frame); } catch (e) {}
    }
    size();
  }

  /* ---------------- custom cursor ---------------- */
  function initCursor() {
    if (!fine || reduce) return;
    var ring = document.querySelector('.cursor');
    var dot = document.querySelector('.cursor-dot');
    if (!ring || !dot) return;
    var rx = P.x, ry = P.y;
    addTask(function () {
      rx += (P.x - rx) * 0.18;
      ry += (P.y - ry) * 0.18;
      ring.style.transform = 'translate3d(' + rx.toFixed(1) + 'px,' + ry.toFixed(1) + 'px,0)';
      dot.style.transform = 'translate3d(' + P.x + 'px,' + P.y + 'px,0)';
    });
    document.body.classList.add('cursor-ready');
    var hot = 'a,button,.tab,.option,.card-row,.feature,.stat,.grade,.magnetic,input,textarea,select';
    document.addEventListener('pointerover', function (e) {
      if (e.target.closest && e.target.closest(hot)) document.body.classList.add('cursor-hot');
    });
    document.addEventListener('pointerout', function (e) {
      if (e.target.closest && e.target.closest(hot)) document.body.classList.remove('cursor-hot');
    });
  }

  /* ---------------- intro ---------------- */
  function runIntro() {
    try {
      return runIntroInner();
    } catch (e) {
      if (window.__introDrop) window.__introDrop();
      return Promise.resolve();
    }
  }

  function runIntroInner() {
    var el = document.getElementById('intro');
    if (!el) { document.body.classList.add('intro-done'); return Promise.resolve(); }
    if (reduce) {
      el.remove();
      document.body.classList.add('intro-done');
      return Promise.resolve();
    }
    document.body.classList.add('is-locked');
    var word = el.querySelector('.intro-word');
    if (word && !word.dataset.done) {
      var text = word.textContent.trim();
      word.textContent = '';
      text.split('').forEach(function (ch, i) {
        var s = document.createElement('span');
        s.textContent = ch;
        s.style.setProperty('--i', i);
        word.appendChild(s);
      });
      word.dataset.done = '1';
    }
    var seen = false;
    try { seen = sessionStorage.getItem('synapse.intro') === '1'; } catch (e) {}
    var duration = seen ? 600 : 1600;  // always under the page's two-second cap

    return new Promise(function (resolve) {
      var finished = false;
      function finish() {
        if (finished) return;
        finished = true;
        el.classList.add('done');
        document.body.classList.remove('is-locked');
        document.body.classList.add('intro-done');
        try { sessionStorage.setItem('synapse.intro', '1'); } catch (e) {}
        setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 700);
        resolve();
      }
      setTimeout(finish, duration);
      ['pointerdown', 'keydown', 'wheel', 'click', 'touchstart', 'scroll'].forEach(function (t) {
        try { window.addEventListener(t, finish, { once: true, passive: true }); } catch (e) {}
      });
    });
  }

  /* ---------------- 3D tilt ---------------- */
  function initTilt() {
    if (reduce || !fine) return;
    var els = Array.prototype.slice.call(document.querySelectorAll('[data-tilt]'));
    els.forEach(function (el) {
      el.classList.add('tilt');
      var str = parseFloat(el.dataset.tilt) || 1;
      var s = { rx: 0, ry: 0, trx: 0, try_: 0, mx: 50, my: 0, tmx: 50, tmy: 0, live: false, str: str };
      el.__tilt = s;
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var nx = (e.clientX - r.left) / r.width;
        var ny = (e.clientY - r.top) / r.height;
        s.trx = (0.5 - ny) * 9 * s.str;
        s.try_ = (nx - 0.5) * 11 * s.str;
        s.tmx = nx * 100;
        s.tmy = ny * 100;
        s.live = true;
      });
      el.addEventListener('pointerleave', function () { s.trx = 0; s.try_ = 0; });
    });
    if (!els.length) return;
    addTask(function () {
      for (var i = 0; i < els.length; i++) {
        var el = els[i], s = el.__tilt;
        if (!s) continue;
        var moving = Math.abs(s.trx - s.rx) > 0.01 || Math.abs(s.try_ - s.ry) > 0.01 ||
          Math.abs(s.tmx - s.mx) > 0.1 || Math.abs(s.tmy - s.my) > 0.1;
        if (!moving && !s.live) continue;
        s.rx += (s.trx - s.rx) * 0.14;
        s.ry += (s.try_ - s.ry) * 0.14;
        s.mx += (s.tmx - s.mx) * 0.2;
        s.my += (s.tmy - s.my) * 0.2;
        el.style.transform = 'perspective(900px) rotateX(' + s.rx.toFixed(2) + 'deg) rotateY(' + s.ry.toFixed(2) + 'deg) translateZ(0)';
        el.style.setProperty('--mx', s.mx.toFixed(1) + '%');
        el.style.setProperty('--my', s.my.toFixed(1) + '%');
      }
    });
  }

  /* ---------------- hero orb: grow, then break ---------------- */
  var heroState = { visual: null, core: null, wraps: [], balls: [] };

  function initHero() {
    var visual = document.getElementById('hero-visual');
    if (!visual) return;
    var core = visual.querySelector('.core');
    var orbits = Array.prototype.slice.call(visual.querySelectorAll('.orbit'));
    heroState.visual = visual;
    heroState.core = core;
    heroState.wraps = orbits.map(function (o) {
      if (o.parentNode && o.parentNode.classList && o.parentNode.classList.contains('orbit-wrap')) return o.parentNode;
      var wrap = document.createElement('div');
      wrap.className = 'orbit-wrap';
      var spin = document.createElement('div');
      spin.className = 'orbit-spin ' + o.className.replace('orbit', '').replace(/\s+/g, ' ').trim();
      if (o.parentNode) {
        o.parentNode.insertBefore(wrap, o);
        wrap.appendChild(spin);
        spin.appendChild(o);
      }
      return wrap;
    });
    var balls = visual.querySelector('.hero-balls');
    var pieces = [];
    if (balls) {
      var n = 14;
      for (var i = 0; i < n; i++) {
        var b = document.createElement('i');
        var ang = (i / n) * Math.PI * 2 + (i % 3) * 0.4;
        var rad = 26 + (i % 5) * 13;
        b.style.setProperty('--s', (6 + (i % 4) * 3) + 'px');
        pieces.push({ el: b, dx: Math.cos(ang) * rad, dy: Math.sin(ang) * rad * 0.85, rot: (i % 2 ? 1 : -1) * (40 + i * 8) });
        balls.appendChild(b);
      }
    }
    var p = 0, target = 0;
    function onScroll() {
      target = Math.max(0, Math.min(1, (window.scrollY || 0) / 620));
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if (reduce) return;
    addTask(function () {
      p += (target - p) * 0.12;
      if (core) {
        var grow = 1 + Math.min(p, 0.45) * 1.15;
        var fade = p > 0.5 ? 1 - (p - 0.5) * 2 : 1;
        core.style.transform = 'scale(' + grow.toFixed(3) + ')';
        core.style.opacity = fade.toFixed(3);
      }
      orbits.forEach(function (o, i) {
        var out = 1 + p * (1.1 + i * 0.35);
        var spin = p * (40 + i * 55) * (i % 2 ? -1 : 1);
        o.style.transform = 'scale(' + out.toFixed(3) + ') rotate(' + spin.toFixed(1) + 'deg)';
        o.style.opacity = (1 - p * 0.95).toFixed(3);
      });
      pieces.forEach(function (pc) {
        var t = Math.max(0, (p - 0.32) / 0.68);
        pc.el.style.transform = 'translate3d(' + (pc.dx * t * 2.4).toFixed(1) + 'px,' + (pc.dy * t * 2.4).toFixed(1) + 'px,0) rotate(' + (pc.rot * t).toFixed(1) + 'deg) scale(' + (1 + t * 0.5).toFixed(2) + ')';
        pc.el.style.opacity = (t * (1 - t * 0.35)).toFixed(3);
      });
    });
  }

  /* ---------------- rings fly in and assemble ---------------- */
  function flyIn() {
    var st = heroState;
    if (!st.visual || reduce) return;
    var wraps = st.wraps || [];
    if (!wraps.length) return;
    var starts = [];
    var i;
    for (i = 0; i < wraps.length; i++) {
      var ang = (i / wraps.length) * Math.PI * 2 + 0.55;
      var dist = 360 + i * 52;
      var dx = Math.cos(ang) * dist;
      var dy = Math.sin(ang) * dist;
      var rot = (i % 2 ? 1 : -1) * (120 + i * 24);
      starts.push({ dx: dx, dy: dy, rot: rot, el: wraps[i] });
      wraps[i].style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) rotate(' + rot + 'deg) scale(1.85)';
      wraps[i].style.opacity = '0';
    }
    if (st.core) {
      st.core.style.transform = 'scale(0.3)';
      st.core.style.opacity = '0';
    }

    function settle(el) {
      el.style.transform = '';
      el.style.opacity = '';
    }

    starts.forEach(function (s0, idx) {
      setTimeout(function () {
        spring({
          from: 1, to: 0, stiffness: 74, damping: 11.5,
          onUpdate: function (v) {
            s0.el.style.transform = 'translate3d(' + (s0.dx * v).toFixed(1) + 'px,' + (s0.dy * v).toFixed(1) + 'px,0) rotate(' + (s0.rot * v).toFixed(1) + 'deg) scale(' + (1 + 0.85 * Math.abs(v)).toFixed(3) + ')';
            s0.el.style.opacity = String(Math.max(0, Math.min(1, 1 - v * 0.95)));
          },
          onDone: function () { settle(s0.el); }
        });
      }, 70 + idx * 105);
    });

    if (st.core) {
      setTimeout(function () {
        spring({
          from: 1, to: 0, stiffness: 96, damping: 12,
          onUpdate: function (v) {
            st.core.style.transform = 'scale(' + (1 - v * 0.7).toFixed(3) + ')';
            st.core.style.opacity = String(Math.max(0, Math.min(1, 1 - v * 0.95)));
          },
          onDone: function () { settle(st.core); }
        });
      }, 240);
    }

    // nothing may stay hidden if a spring never finishes
    setTimeout(function () {
      wraps.forEach(function (w) { w.style.transform = ''; w.style.opacity = ''; });
      if (st.core) { st.core.style.transform = ''; st.core.style.opacity = ''; }
    }, 2600);
  }

  /* ---------------- headline assemble ---------------- */
  function splitChars(line) {
    var html = line.innerHTML, out = '', index = 0, inTag = false;
    for (var i = 0; i < html.length; i++) {
      var ch = html[i];
      if (ch === '<') { inTag = true; out += ch; continue; }
      if (ch === '>') { inTag = false; out += ch; continue; }
      if (inTag) { out += ch; continue; }
      out += ch === ' '
        ? '<span class="ch" style="--i:' + (index++) + '">&nbsp;</span>'
        : '<span class="ch" style="--i:' + (index++) + '">' + ch + '</span>';
    }
    line.innerHTML = out;
  }

  function assembleTitle() {
    var title = document.getElementById('hero-title');
    if (!title) return;
    var lines = title.querySelectorAll('[data-line]');
    Array.prototype.forEach.call(lines, function (line, li) {
      splitChars(line);
      setTimeout(function () { line.classList.add('in'); }, 160 + li * 150);
    });
  }

  function initAssemble() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-assemble]'), function (el) {
      if (el.dataset.done) return;
      var text = el.textContent.trim();
      var words = text.split(/\s+/);
      el.innerHTML = words.map(function (w, i) {
        return '<span class="w"><span style="--i:' + i + '">' + w.replace(/[&<>]/g, '') + '</span></span>';
      }).join(' ');
      el.classList.add('assemble');
      el.dataset.done = '1';
    });
  }

  /* ---------------- reveals ---------------- */
  function initReveals() {
    var items = document.querySelectorAll('.reveal, [data-assemble], .section-head');
    if (!('IntersectionObserver' in window) || reduce) {
      Array.prototype.forEach.call(items, function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.06 });
    Array.prototype.forEach.call(items, function (el) { io.observe(el); });
  }

  /* ---------------- magnetic buttons ---------------- */
  function initMagnets() {
    if (reduce || !fine) return;
    Array.prototype.forEach.call(document.querySelectorAll('.magnetic'), function (btn) {
      if (btn.dataset.magnet) return;
      btn.dataset.magnet = '1';
      var tx = 0, ty = 0, cx = 0, cy = 0;
      btn.addEventListener('pointermove', function (e) {
        var r = btn.getBoundingClientRect();
        tx = (e.clientX - (r.left + r.width / 2)) * 0.24;
        ty = (e.clientY - (r.top + r.height / 2)) * 0.3;
      });
      btn.addEventListener('pointerleave', function () { tx = 0; ty = 0; });
      addTask(function () {
        cx += (tx - cx) * 0.16;
        cy += (ty - cy) * 0.16;
        if (Math.abs(cx) < 0.02 && Math.abs(cy) < 0.02 && !tx && !ty) return;
        btn.style.transform = 'translate3d(' + cx.toFixed(2) + 'px,' + cy.toFixed(2) + 'px,0)';
      });
    });
  }

  /* ---------------- parallax + nav ---------------- */
  function initScroll() {
    var nav = document.getElementById('nav');
    var visual = document.getElementById('hero-visual');
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        var y = window.scrollY;
        if (nav) nav.classList.toggle('stuck', y > 24);
        var bar = document.getElementById('scroll-progress');
        if (bar) {
          var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
          bar.style.width = Math.min(100, Math.max(0, (y / max) * 100)).toFixed(2) + '%';
        }
        if (visual && !reduce && y < 900) {
          var q = Math.min(1, y / 760);
          visual.style.setProperty('--par', (q * 40).toFixed(1) + 'px');
        }
        ticking = false;
      });
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ---------------- feature glow ---------------- */
  function initFeatureGlow() {
    Array.prototype.forEach.call(document.querySelectorAll('.feature, .stat, .ai-box'), function (card) {
      card.classList.add('sheen');
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
        card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
      });
    });
  }

  /* ---------------- numbers + rings ---------------- */
  function countTo(el, to, opts) {
    if (!el) return;
    opts = opts || {};
    var suffix = opts.suffix || '';
    var from = parseFloat(String(el.textContent).replace(/[^0-9.-]/g, '')) || 0;
    if (reduce || !el.dataset.painted) {
      el.dataset.painted = '1';
      el.textContent = Math.round(to) + suffix;
      return;
    }
    spring({
      from: from, to: to, stiffness: 150, damping: 15,
      onUpdate: function (v) { el.textContent = Math.round(v) + suffix; }
    });
  }

  function ringTo(circle, pct, circumference) {
    if (!circle) return;
    var c = circumference || 144.5;
    var target = c - (Math.max(0, Math.min(100, pct)) / 100) * c;
    if (reduce) { circle.style.strokeDashoffset = String(target); return; }
    var from = parseFloat(circle.style.strokeDashoffset || String(c));
    spring({
      from: from, to: target, stiffness: 95, damping: 13,
      onUpdate: function (v) { circle.style.strokeDashoffset = String(v.toFixed(2)); }
    });
  }

  /* ---------------- view wipe ---------------- */
  function wipe(cb) {
    var frame = document.querySelector('.studio-frame');
    if (!frame || reduce) { cb(); return; }
    var el = frame.querySelector('.wipe');
    if (!el) {
      el = document.createElement('div');
      el.className = 'wipe';
      frame.appendChild(el);
    }
    el.classList.remove('run');
    void el.offsetWidth;
    el.classList.add('run');
    setTimeout(cb, 230);
  }

  /* The hidden states for text reveals are opt-in: they apply only from here, so a
   * motion layer that never loads, or that throws before this line, leaves every word
   * readable. Nothing on this page is invisible because an animation was meant to
   * clear it. */
  function forceVisible() {
    try {
      document.documentElement.classList.remove('fx');
      var els = document.querySelectorAll('.reveal, .line, .assemble, .section-head');
      Array.prototype.forEach.call(els, function (el) { el.classList.add('in'); });
    } catch (e) { /* visible is the default without the class */ }
  }
  window.__synapseForceVisible = forceVisible;
  try { document.documentElement.classList.add('fx'); } catch (e) {}
  setTimeout(forceVisible, 1800);

  bindPointer();

  window.SynapseMotion = {
    reduce: reduce, spring: spring, countTo: countTo, ringTo: ringTo,
    assembleTitle: assembleTitle, initAssemble: initAssemble, initCanvas: initCanvas,
    initReveals: initReveals, initMagnets: initMagnets, initScroll: initScroll,
    initFeatureGlow: initFeatureGlow, initTilt: initTilt, initCursor: initCursor,
    initHero: initHero, flyIn: flyIn, runIntro: runIntro, wipe: wipe, addTask: addTask,
    initConsoleField: initConsoleField
  };
})();
