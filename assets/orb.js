/* Synapse — the orb. Four rings, each on its own tilted plane, each turning at its own
 * rate, so no two rings ever hold the same relative angle. Every ring carries one
 * luminous node travelling at its own speed, and the rings pass in front of and behind
 * the sphere by real depth, not by fading.
 *
 * Plain ES5, 2D canvas, no WebGL, no optional chaining. If this file fails, the CSS
 * rings in the page stay exactly as they are.
 *
 * Component API:
 *   SynapseOrb.mount(hostOrOptions) -> instance
 *   SynapseOrb.configure({ size, glow, speed, colour, particles })
 *   instance.start() / instance.stop() / instance.replay() / instance.destroy()
 * Options: size (px, 0 = fill host), glow (0.2-2), speed (0.2-3), colour (css colour
 * for the rings), particles (count, 0 disables).
 */
(function () {
  'use strict';

  var TAU = Math.PI * 2;

  /* per ring: how far its plane is tipped toward the viewer, its start angle, seconds
   * per full turn, radius, line brightness, node speed. The four turn values share no
   * common factor, so the rings drift apart and re-cross instead of marching together. */
  var RING_DEF = [
    { tip: 1.14, a0: 0.00, turn: 11.3, rad: 1.62, alpha: 1.00, node: 0.085, node0: 0.4 },
    { tip: 0.82, a0: 2.10, turn: 16.7, rad: 1.34, alpha: 0.90, node: 0.061, node0: 2.7 },
    { tip: 1.31, a0: 4.05, turn: 23.9, rad: 1.92, alpha: 0.78, node: 0.043, node0: 4.4 },
    { tip: 0.64, a0: 5.40, turn: 31.1, rad: 1.10, alpha: 0.64, node: 0.033, node0: 1.2 }
  ];

  var DEFAULTS = {
    size: 0,
    glow: 1,
    speed: 1,
    colour: '#c6ff5a',
    particles: 26
  };

  var STEPS = 120;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function Orb(host, canvas, opts) {
    this.host = host;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts || {};
    this.cfg = {};
    for (var k in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) {
        this.cfg[k] = this.opts[k] === undefined ? DEFAULTS[k] : this.opts[k];
      }
    }
    this.reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.dpr = 1;
    this.W = 1; this.H = 1; this.CX = 0; this.CY = 0;
    this.R = 1; this.F = 900;
    this.t = 0;
    this.running = false;
    this.visible = true;
    this.raf = 0;
    this.last = 0;
    this.rings = [];
    this.parts = [];
    this.asmStart = 0;       /* wall-clock start of the entry assembly, 0 when idle */
    this.asmUntil = 0;
    this.px = 0; this.py = 0; this.hover = 0; this.hoverTarget = 0;
    this._onResize = this.resize.bind(this);
    this._onVis = this.onVisibility.bind(this);
    this._onMove = this.onMove.bind(this);
    this._onLeave = this.onLeave.bind(this);
    this._io = null;
  }

  Orb.prototype.build = function () {
    var i;
    this.rings = [];
    for (i = 0; i < RING_DEF.length; i++) {
      var d = RING_DEF[i];
      this.rings.push({
        tip: d.tip, a0: d.a0, w: TAU / d.turn, rad: d.rad, alpha: d.alpha,
        node: d.node, node0: d.node0, delay: i * 130
      });
    }
    this.parts = [];
    var n = this.cfg.particles | 0;
    for (i = 0; i < n; i++) {
      this.parts.push({
        x: Math.random(), y: Math.random(),
        vx: (Math.random() - 0.5) * 0.006,
        vy: (Math.random() - 0.5) * 0.006,
        r: 0.6 + Math.random() * 1.1,
        a: 0.10 + Math.random() * 0.22,
        tw: Math.random() * TAU
      });
    }
  };

  Orb.prototype.resize = function () {
    var rect = this.host.getBoundingClientRect();
    var w = this.cfg.size || rect.width;
    var h = this.cfg.size || rect.height;
    if (!w || !h) { return; }
    this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    this.W = Math.max(1, Math.round(w));
    this.H = Math.max(1, Math.round(h));
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.CX = this.W / 2;
    this.CY = this.H / 2;
    /* keep every ring and the bloom clear of the canvas edge, so nothing is ever cut
     * by a straight line and the canvas never paints a box of its own */
    var half = Math.min(this.W, this.H) / 2;
    var maxR = half - 10;
    var widest = 1.92;
    this.R = Math.min(this.W, this.H) * 0.225;
    if (this.R * widest > maxR * 0.92) { this.R = (maxR * 0.92) / widest; }
    this.F = Math.min(this.W, this.H) * 2.0;
    if (this.reduce) { this.draw(0); }
  };

  /* a point on a ring: circle, tipped toward the viewer, then swept about the view
   * axis by that ring's own angle. The sweep is what the eye reads as a ring turning
   * through 360 degrees, and the tip decides how much of the ellipse it shows. */
  Orb.prototype.point = function (ring, ang, grow, out) {
    var sp = this.cfg.speed;
    var t = this.t * sp;
    var cx = Math.cos(ang) * ring.rad * this.R * grow;
    var cy = Math.sin(ang) * ring.rad * this.R * grow;
    var ct = Math.cos(ring.tip), st = Math.sin(ring.tip);
    var y1 = cy * ct;
    var z1 = cy * st;
    var th = ring.a0 + t * ring.w + this.hover * 0.28;
    var c2 = Math.cos(th), s2 = Math.sin(th);
    var x2 = cx * c2 - y1 * s2;
    var y2 = cx * s2 + y1 * c2;
    var sc = this.F / (this.F + z1);
    out.x = this.CX + x2 * sc;
    out.y = this.CY + y2 * sc;
    out.z = z1;
    out.s = sc;
    return out;
  };

  Orb.prototype.behindSphere = function (x, y, z, rad) {
    if (z <= 0) { return false; }
    var dx = x - this.CX, dy = y - this.CY;
    return (dx * dx + dy * dy) < (rad * rad * 0.94);
  };

  Orb.prototype.draw = function (dt) {
    var i, j, ring, vis, grow, ctx = this.ctx;
    if (!this.now) { this.now = (window.performance && performance.now) ? performance.now() : 0; }
    var t = this.t;
    var breathe = this.reduce ? 1 : (1 + 0.028 * Math.sin(t * 0.85));
    var R = this.R * breathe;
    var glow = this.cfg.glow;
    var A = this._a || (this._a = {});
    var B = this._b || (this._b = {});

    ctx.clearRect(0, 0, this.W, this.H);

    /* ---- drifting dust, behind everything ---- */
    if (!this.reduce) {
      for (i = 0; i < this.parts.length; i++) {
        var p = this.parts[i];
        p.x += p.vx * dt * 0.06;
        p.y += p.vy * dt * 0.06;
        if (p.x < 0) { p.x += 1; } else if (p.x > 1) { p.x -= 1; }
        if (p.y < 0) { p.y += 1; } else if (p.y > 1) { p.y -= 1; }
        var tw = 0.72 + 0.28 * Math.sin(t * 0.9 + p.tw);
        ctx.fillStyle = 'rgba(198,255,120,' + (p.a * tw).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(p.x * this.W, p.y * this.H, p.r, 0, TAU);
        ctx.fill();
      }
    }

    /* ---- rear arcs: dim, and hidden where the sphere covers them ---- */
    for (i = 0; i < this.rings.length; i++) {
      ring = this.rings[i];
      vis = 1; grow = 1;
      if (this.asmUntil) {
        var el = this.now - this.asmStart - ring.delay;
        vis = el <= 0 ? 0.25 : clamp(el / 560, 0.25, 1);
        grow = 1 + (1 - vis) * 1.1;
      }
      if (vis <= 0) { continue; }
      ctx.lineWidth = 1.3;
      for (j = 0; j < STEPS; j++) {
        this.point(ring, (j / STEPS) * TAU, grow, A);
        this.point(ring, ((j + 1) / STEPS) * TAU, grow, B);
        if ((A.z + B.z) / 2 <= 0) { continue; }
        if (this.behindSphere((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2, R)) { continue; }
        ctx.strokeStyle = 'rgba(122,196,32,' + (ring.alpha * vis * 0.34).toFixed(3) + ')';
        ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
      }
    }

    /* ---- the sphere, breathing in place ---- */
    var g = ctx.createRadialGradient(this.CX - R * 0.18, this.CY - R * 0.22, R * 0.06, this.CX, this.CY, R);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.16, '#eaffb4');
    g.addColorStop(0.44, '#9fe22c');
    g.addColorStop(0.76, '#4d870b');
    g.addColorStop(1, '#132400');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(this.CX, this.CY, R, 0, TAU); ctx.fill();

    var br = Math.min(R * 1.85, Math.min(this.W, this.H) / 2 - 4);
    var bl = ctx.createRadialGradient(this.CX, this.CY, R * 0.85, this.CX, this.CY, br);
    var ga = (0.18 + 0.10 * glow) * (0.92 + 0.08 * Math.sin(t * 0.85));
    bl.addColorStop(0, 'rgba(170,240,50,' + ga.toFixed(3) + ')');
    bl.addColorStop(0.5, 'rgba(118,185,0,' + (0.05 * glow).toFixed(3) + ')');
    bl.addColorStop(1, 'rgba(118,185,0,0)');
    ctx.fillStyle = bl;
    ctx.beginPath(); ctx.arc(this.CX, this.CY, br, 0, TAU); ctx.fill();

    /* ---- front arcs: bright, drawn over the sphere ---- */
    for (i = 0; i < this.rings.length; i++) {
      ring = this.rings[i];
      vis = 1; grow = 1;
      if (this.asmUntil) {
        var e2 = this.now - this.asmStart - ring.delay;
        vis = e2 <= 0 ? 0.25 : clamp(e2 / 560, 0.25, 1);
        grow = 1 + (1 - vis) * 1.1;
      }
      if (vis <= 0) { continue; }
      for (var pass = 0; pass < 2; pass++) {
        ctx.lineWidth = pass ? 2.4 : 6.5;
        for (j = 0; j < STEPS; j++) {
          this.point(ring, (j / STEPS) * TAU, grow, A);
          this.point(ring, ((j + 1) / STEPS) * TAU, grow, B);
          if ((A.z + B.z) / 2 > 0) { continue; }
          ctx.strokeStyle = pass
            ? 'rgba(206,255,130,' + (ring.alpha * vis).toFixed(3) + ')'
            : 'rgba(150,230,40,' + (ring.alpha * vis * 0.16).toFixed(3) + ')';
          ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
        }
      }
    }

    /* ---- one luminous node per ring, each at its own rate ---- */
    for (i = 0; i < this.rings.length; i++) {
      ring = this.rings[i];
      vis = 1; grow = 1;
      if (this.asmUntil) {
        var e3 = this.now - this.asmStart - ring.delay;
        vis = e3 <= 0 ? 0.25 : clamp(e3 / 560, 0.25, 1);
        grow = 1 + (1 - vis) * 1.1;
      }
      if (vis <= 0) { continue; }
      var ang = ring.node0 + this.t * this.cfg.speed * ring.node * TAU;
      this.point(ring, ang, grow, A);
      if (this.behindSphere(A.x, A.y, A.z, R)) { continue; }
      var front = A.z <= 0;
      var sz = (front ? 3.8 : 2.6) * clamp(A.s, 0.85, 1.25);
      var ng = ctx.createRadialGradient(A.x, A.y, 0, A.x, A.y, sz * 5);
      ng.addColorStop(0, 'rgba(255,255,255,0.98)');
      ng.addColorStop(0.28, 'rgba(198,255,90,' + (front ? 0.85 : 0.4).toFixed(2) + ')');
      ng.addColorStop(1, 'rgba(118,185,0,0)');
      ctx.fillStyle = ng;
      ctx.beginPath(); ctx.arc(A.x, A.y, sz * 5, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.98)';
      ctx.beginPath(); ctx.arc(A.x, A.y, sz * 0.55, 0, TAU); ctx.fill();
    }
  };

  Orb.prototype.frame = function (now) {
    if (!this.running) { return; }
    var dt = this.last ? Math.min(64, now - this.last) : 16;
    this.last = now;
    this.now = (window.performance && performance.now) ? performance.now() : now;
    if (this.asmUntil && this.now > this.asmUntil) { this.asmUntil = 0; }
    this.t += dt / 1000;
    this.hover += (this.hoverTarget - this.hover) * 0.06;
    this.draw(dt);
    var self = this;
    this.raf = window.requestAnimationFrame(function (ts) { self.frame(ts); });
  };

  Orb.prototype.start = function () {
    if (this.running) { return this; }
    document.documentElement.classList.add('rig');
    if (!this.rings.length) { this.build(); }
    this.resize();
    if (this.reduce) { this.draw(0); return this; }
    if (!this.visible) { return this; }
    this.running = true;
    this.last = 0;
    var self = this;
    this.raf = window.requestAnimationFrame(function (ts) { self.frame(ts); });
    return this;
  };

  Orb.prototype.stop = function () {
    this.running = false;
    if (this.raf) { window.cancelAnimationFrame(this.raf); this.raf = 0; }
    this.last = 0;
    return this;
  };

  Orb.prototype.replay = function () {
    if (!this.rings.length) { this.build(); }
    this.now = (window.performance && performance.now) ? performance.now() : 0;
    this.asmStart = this.now;
    this.asmUntil = this.now + 3200;
    return this;
  };

  Orb.prototype.configure = function (opts) {
    for (var k in opts) {
      if (Object.prototype.hasOwnProperty.call(opts, k)) { this.cfg[k] = opts[k]; }
    }
    if (opts.particles !== undefined) { this.build(); }
    this.resize();
    return this;
  };

  Orb.prototype.onVisibility = function () {
    if (document.hidden) { this.stop(); }
    else { this.start(); }
  };

  Orb.prototype.onMove = function (e) {
    var r = this.host.getBoundingClientRect();
    this.px = e.clientX - r.left;
    this.py = e.clientY - r.top;
    this.hoverTarget = 1;
  };

  Orb.prototype.onLeave = function () { this.hoverTarget = 0; };

  Orb.prototype.bind = function () {
    window.addEventListener('resize', this._onResize, { passive: true });
    document.addEventListener('visibilitychange', this._onVis);
    this.host.addEventListener('mousemove', this._onMove, { passive: true });
    this.host.addEventListener('mouseleave', this._onLeave, { passive: true });
    if (window.ResizeObserver) {
      var self = this;
      try {
        this._ro = new ResizeObserver(function () { self.resize(); });
        this._ro.observe(this.host);
      } catch (e) { this._ro = null; }
    }
    /* stop drawing when the hero scrolls out of view: a school display has no spare
     * frames to spend on a canvas nobody is looking at */
    if (window.IntersectionObserver) {
      var s2 = this;
      try {
        this._io = new IntersectionObserver(function (entries) {
          var en = entries[0];
          s2.visible = !!(en && en.isIntersecting);
          if (s2.visible) { s2.start(); } else { s2.stop(); }
        }, { threshold: 0.01 });
        this._io.observe(this.host);
      } catch (e) { this._io = null; }
    }
    return this;
  };

  Orb.prototype.destroy = function () {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVis);
    this.host.removeEventListener('mousemove', this._onMove);
    this.host.removeEventListener('mouseleave', this._onLeave);
    if (this._ro) { try { this._ro.disconnect(); } catch (e) {} this._ro = null; }
    if (this._io) { try { this._io.disconnect(); } catch (e) {} this._io = null; }
    return this;
  };

  var instance = null;

  function mount(opts) {
    var host = (opts && opts.host) || document.getElementById('hero-visual');
    var canvas = (opts && opts.canvas) || document.getElementById('orb-rig');
    if (!host || !canvas || !canvas.getContext) { return null; }
    if (instance) { instance.destroy(); }
    instance = new Orb(host, canvas, opts || {});
    instance.bind();
    instance.build();
    instance.start();
    window.SynapseOrb.instance = instance;
    return instance;
  }

  var api = window.SynapseOrb || {};
  api.mount = mount;
  api.init = function (opts) { return !!mount(opts); };
  api.start = function () { if (instance) { instance.start(); } return instance; };
  api.stop = function () { if (instance) { instance.stop(); } return instance; };
  api.replay = function () { if (instance) { instance.replay(); } return instance; };
  api.configure = function (opts) { if (instance) { instance.configure(opts); } return instance; };
  api.destroy = function () { if (instance) { instance.destroy(); instance = null; } };
  api.ready = true;
  window.SynapseOrb = api;

  try { api.init(); } catch (e) { /* the CSS rings stay in place */ }
})();
