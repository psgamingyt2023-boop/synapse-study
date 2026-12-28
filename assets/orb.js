/* Synapse — the orb.
 *
 * Two ring systems, as in the reference the user sent:
 *   1. Three concentric rings lying almost flat around the sphere, forming a target or
 *      compass. They barely move; each has its own slight tilt and roll so they never
 *      sit exactly on top of each other.
 *   2. Two rings that turn in real 3D: each one rotates about the vertical axis by its
 *      own clock, then tips about the horizontal axis by its own tilt, and that tilt
 *      drifts on a third clock of its own. A ring turning about the vertical axis opens
 *      wide, collapses to a thin near-edge-on line and opens back out — that is the
 *      motion, not a dot running around a fixed ellipse.
 *
 * Five luminous nodes travel on the rings. A faint trail line runs through the sphere's
 * equator and out past it on both sides. Rings pass in front of and behind the sphere by
 * real depth: the rear half is dimmed and clipped where the sphere covers it.
 *
 * Plain ES5, 2D canvas, no WebGL, no optional chaining. If this file fails, the page is
 * exactly as it was without it.
 *
 * Component API:
 *   SynapseOrb.mount(hostOrOptions) -> instance
 *   SynapseOrb.configure({ size, glow, speed, colour, particles })
 *   SynapseOrb.debug() -> per-ring angles and how open each ring is right now
 *   instance.start() / instance.stop() / instance.replay() / instance.destroy()
 * Options: size (px, 0 = fill host), glow (0.2-2), speed (0.2-3), colour (css colour for
 * the rings), particles (count, 0 disables).
 */
(function () {
  'use strict';

  var TAU = Math.PI * 2;

  /* flat system: near-screen-plane concentric rings. rad is in sphere radii, spin in
   * radians per second (tiny on purpose), tilt in radians off the screen plane, roll is
   * the in-screen rotation of the whole ellipse. */
  var FLAT = [
    { rad: 1.65, tilt: 0.055, roll: 0.18, spin: 0.028, phase: 0.0, alpha: 0.62, lw: 1.6 },
    { rad: 2.10, tilt: 0.090, roll: 1.15, spin: -0.021, phase: 1.1, alpha: 0.50, lw: 1.5 },
    { rad: 2.55, tilt: 0.040, roll: 2.30, spin: 0.015, phase: 2.4, alpha: 0.38, lw: 1.4 }
  ];

  /* moving system: spin is radians per second about the vertical axis; tilt and roll
   * each drift on their own clock. Speeds share no common factor, so no two rings ever
   * hold the same relative angle. */
  var MOVE = [
    {
      rad: 2.60, spin: 0.72, phase: 0.35,
      tilt: 0.58, tiltAmp: 0.20, tiltRate: 0.131, tiltPhase: 0.0,
      roll: -0.18, rollAmp: 0.12, rollRate: 0.071, rollPhase: 1.4,
      alpha: 1.0, lw: 2.0
    },
    {
      rad: 2.05, spin: -0.45, phase: 2.65,
      tilt: 0.94, tiltAmp: 0.26, tiltRate: 0.087, tiltPhase: 2.1,
      roll: 0.42, rollAmp: 0.10, rollRate: 0.053, rollPhase: 0.6,
      alpha: 0.9, lw: 1.8
    }
  ];

  /* one node per ring, each travelling at its own rate (radians per second) */
  var NODES = [
    { ring: 0, a0: 0.35, rate: 0.115 },
    { ring: 1, a0: 1.95, rate: -0.085 },
    { ring: 2, a0: 3.35, rate: 0.062 },
    { ring: 3, a0: 4.55, rate: 0.205 },
    { ring: 4, a0: 5.75, rate: -0.148 }
  ];

  var DEFAULTS = {
    size: 0,
    glow: 1,
    speed: 1,
    colour: '#c6ff5a',
    particles: 26
  };

  var STEPS = 140;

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
    this.R = 1; this.F = 400;
    this.t = 0;
    this.running = false;
    this.visible = true;
    this.raf = 0;
    this.last = 0;
    this.rings = [];
    this.parts = [];
    this.asmStart = 0;
    this.asmUntil = 0;
    this.now = 0;
    this._onResize = this.resize.bind(this);
    this._onVis = this.onVisibility.bind(this);
    this._io = null;
    this._ro = null;
  }

  Orb.prototype.build = function () {
    var i, d;
    this.rings = [];
    for (i = 0; i < FLAT.length; i++) {
      d = FLAT[i];
      this.rings.push({
        kind: 'flat', rad: d.rad, tilt: d.tilt, tiltAmp: 0, tiltRate: 0, tiltPhase: 0,
        roll: d.roll, rollAmp: 0, rollRate: 0, rollPhase: 0,
        spin: d.spin, phase: d.phase, alpha: d.alpha, lw: d.lw, delay: 0
      });
    }
    for (i = 0; i < MOVE.length; i++) {
      d = MOVE[i];
      this.rings.push({
        kind: 'move', rad: d.rad, tilt: d.tilt, tiltAmp: d.tiltAmp, tiltRate: d.tiltRate,
        tiltPhase: d.tiltPhase, roll: d.roll, rollAmp: d.rollAmp, rollRate: d.rollRate,
        rollPhase: d.rollPhase, spin: d.spin, phase: d.phase, alpha: d.alpha, lw: d.lw,
        delay: 160 + i * 170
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
    /* size from the canvas, not the host: the canvas can be taller than the stage box it
     * sits in (the rings need the same clearance in both axes), and drawing at the host's
     * size would stretch every circle into an ellipse */
    var rect = (this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : null) || this.host.getBoundingClientRect();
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
    /* the widest ring, with perspective, has to clear the canvas edge */
    var half = Math.min(this.W, this.H) / 2;
    var widest = 2.70 * 1.04;
    this.R = Math.min(this.W, this.H) * 0.225;
    if (this.R * widest > half - 8) { this.R = (half - 8) / widest; }
    /* a long lens: the spin about the vertical axis does the work, and a strong
     * perspective would push the rings off the canvas edge */
    this.F = Math.max(this.R * 18, 600);
    this.buildGradients();
    if (this.reduce) { this.draw(0); }
  };


  /* the sphere and its bloom are the same gradients every frame, so they are built once
   * per resize and drawn through a scale for the breathing pulse. No per-frame gradient
   * allocation, no shadowBlur anywhere in this file. */
  Orb.prototype.buildGradients = function () {
    var ctx = this.ctx, R = this.R, glow = this.cfg.glow;
    var s = ctx.createRadialGradient(-R * 0.18, -R * 0.22, R * 0.05, 0, 0, R);
    s.addColorStop(0, '#ffffff');
    s.addColorStop(0.11, '#f2ffc6');
    s.addColorStop(0.38, '#9fe22c');
    s.addColorStop(0.74, '#4d870b');
    s.addColorStop(1, '#132400');
    this._sphereGrad = s;
    var br = Math.min(R * 2.45, Math.min(this.W, this.H) / 2 - 2);
    this.bloomR = br;
    var b = ctx.createRadialGradient(0, 0, R * 0.70, 0, 0, br);
    b.addColorStop(0, 'rgba(190,255,80,' + (0.30 + 0.12 * glow).toFixed(3) + ')');
    b.addColorStop(0.34, 'rgba(150,220,40,' + (0.15 + 0.07 * glow).toFixed(3) + ')');
    b.addColorStop(0.68, 'rgba(118,185,0,' + (0.06 * glow).toFixed(3) + ')');
    b.addColorStop(1, 'rgba(118,185,0,0)');
    this._bloomGrad = b;
  };

  /* a point on a ring: circle in the screen plane, spun about the vertical axis, tipped
   * about the horizontal axis, rolled in the screen plane, then perspective-projected.
   * z > 0 is toward the viewer. */
  Orb.prototype.point = function (ring, ang, grow, out) {
    var t = this.t * this.cfg.speed;
    var rad = ring.rad * this.R * (grow || 1);
    var x0 = Math.cos(ang) * rad;
    var y0 = Math.sin(ang) * rad;

    var phi = ring.phase + t * ring.spin;
    var cp = Math.cos(phi), sp = Math.sin(phi);
    var x1 = x0 * cp;
    var z1 = -x0 * sp;
    var y1 = y0;

    var psi = ring.tilt + ring.tiltAmp * Math.sin(t * ring.tiltRate + ring.tiltPhase);
    var cs = Math.cos(psi), ss = Math.sin(psi);
    var y2 = y1 * cs - z1 * ss;
    var z2 = y1 * ss + z1 * cs;
    var x2 = x1;

    var rl = ring.roll + ring.rollAmp * Math.sin(t * ring.rollRate + ring.rollPhase);
    var cr = Math.cos(rl), sr = Math.sin(rl);
    var x3 = x2 * cr - y2 * sr;
    var y3 = x2 * sr + y2 * cr;

    var sc = this.F / (this.F - z2);
    out.x = this.CX + x3 * sc;
    out.y = this.CY - y3 * sc;
    out.z = z2;
    out.s = sc;
    return out;
  };

  Orb.prototype.hiddenBySphere = function (x, y, z, rad) {
    if (z >= 0) { return false; }
    var dx = x - this.CX, dy = y - this.CY;
    return (dx * dx + dy * dy) < (rad * rad * 0.93);
  };

  Orb.prototype.visibility = function (ring) {
    if (!this.asmUntil) { return { vis: 1, grow: 1 }; }
    var el = this.now - this.asmStart - ring.delay;
    var vis = el <= 0 ? 0.25 : clamp(el / 560, 0.25, 1);
    return { vis: vis, grow: 1 + (1 - vis) * 1.05 };
  };

  /* one ring, one pass, drawn as a few long paths instead of one stroke per segment:
   * the same picture with a fraction of the canvas calls, which matters on a weak
   * machine. wantFront draws the half in front of the sphere, otherwise the half behind
   * it, clipped where the sphere covers it. */
  Orb.prototype.strokeRing = function (ring, grow, wantFront, colour, width, sphereR) {
    var ctx = this.ctx, j, on = false;
    var A = this._a || (this._a = {});
    var B = this._b || (this._b = {});
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    for (j = 0; j < STEPS; j++) {
      this.point(ring, (j / STEPS) * TAU, grow, A);
      this.point(ring, ((j + 1) / STEPS) * TAU, grow, B);
      var mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, mz = (A.z + B.z) / 2;
      var draw = wantFront
        ? (mz >= 0)
        : (mz < 0 && !this.hiddenBySphere(mx, my, mz, sphereR));
      if (draw) {
        if (!on) { ctx.beginPath(); ctx.moveTo(A.x, A.y); on = true; }
        ctx.lineTo(B.x, B.y);
      } else if (on) {
        ctx.stroke();
        on = false;
      }
    }
    if (on) { ctx.stroke(); }
  };

  Orb.prototype.draw = function (dt) {
    var i, j, ring, v, ctx = this.ctx;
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

    /* ---- the faint equator trail, out past the sphere on both sides ---- */
    var ex0 = this.CX - R * 2.75, ex1 = this.CX + R * 2.75;
    var hole = R * 1.02;
    var lg = ctx.createLinearGradient(ex0, this.CY, ex1, this.CY);
    lg.addColorStop(0, 'rgba(150,220,60,0)');
    lg.addColorStop(0.22, 'rgba(150,220,60,0.24)');
    lg.addColorStop(0.5, 'rgba(190,255,110,0.30)');
    lg.addColorStop(0.78, 'rgba(150,220,60,0.24)');
    lg.addColorStop(1, 'rgba(150,220,60,0)');
    ctx.strokeStyle = lg;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ex0, this.CY);
    ctx.lineTo(this.CX - hole, this.CY);
    ctx.moveTo(this.CX + hole, this.CY);
    ctx.lineTo(ex1, this.CY);
    ctx.stroke();

    /* ---- rear halves: dim, clipped where the sphere covers them ---- */
    for (i = 0; i < this.rings.length; i++) {
      ring = this.rings[i];
      v = this.visibility(ring);
      if (v.vis <= 0) { continue; }
      this.strokeRing(ring, v.grow, false,
        'rgba(120,190,40,' + (ring.alpha * v.vis * 0.34).toFixed(3) + ')', ring.lw, R);
    }

    /* ---- the sphere, breathing in place ---- */
    if (!this._sphereGrad) { this.buildGradients(); }
    var k = R / this.R;
    ctx.save();
    ctx.translate(this.CX, this.CY);
    ctx.scale(k, k);
    ctx.fillStyle = this._sphereGrad;
    ctx.beginPath(); ctx.arc(0, 0, this.R, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.90 + 0.10 * Math.sin(t * 0.85);
    ctx.fillStyle = this._bloomGrad;
    ctx.beginPath(); ctx.arc(0, 0, this.bloomR, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();

    /* ---- front halves: bright, over the sphere ---- */
    for (i = 0; i < this.rings.length; i++) {
      ring = this.rings[i];
      v = this.visibility(ring);
      if (v.vis <= 0) { continue; }
      this.strokeRing(ring, v.grow, true,
        'rgba(150,230,40,' + (ring.alpha * v.vis * 0.15).toFixed(3) + ')', ring.lw * 5.5, R);
      this.strokeRing(ring, v.grow, true,
        'rgba(206,255,130,' + (ring.alpha * v.vis).toFixed(3) + ')', ring.lw, R);
    }

    /* ---- the travelling nodes ---- */
    var nodeR = Math.max(2.6, R * 0.050);
    for (i = 0; i < NODES.length; i++) {
      var nd = NODES[i];
      ring = this.rings[nd.ring];
      if (!ring) { continue; }
      v = this.visibility(ring);
      if (v.vis <= 0) { continue; }
      var ang = nd.a0 + t * nd.rate;
      this.point(ring, ang, v.grow, A);
      if (this.hiddenBySphere(A.x, A.y, A.z, R)) { continue; }
      var front = A.z >= 0;
      var sz = nodeR * clamp(A.s, 0.85, 1.2) * (front ? 1 : 0.72);
      var ng = ctx.createRadialGradient(A.x, A.y, 0, A.x, A.y, sz * 3.2);
      ng.addColorStop(0, 'rgba(255,255,255,0.98)');
      ng.addColorStop(0.26, 'rgba(214,255,140,' + (front ? 0.9 : 0.4).toFixed(2) + ')');
      ng.addColorStop(1, 'rgba(118,185,0,0)');
      ctx.fillStyle = ng;
      ctx.beginPath(); ctx.arc(A.x, A.y, sz * 3.2, 0, TAU); ctx.fill();
      ctx.fillStyle = front ? 'rgba(255,255,255,1)' : 'rgba(214,255,150,0.55)';
      ctx.beginPath(); ctx.arc(A.x, A.y, sz * 0.62, 0, TAU); ctx.fill();
    }
  };

  Orb.prototype.frame = function (now) {
    if (!this.running) { return; }
    var dt = this.last ? Math.min(64, now - this.last) : 16;
    this.last = now;
    this.now = (window.performance && performance.now) ? performance.now() : now;
    if (this.asmUntil && this.now > this.asmUntil) { this.asmUntil = 0; }
    this.t += dt / 1000;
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

  /* how open each ring is right now: 1 is face-on, 0 is a perfect edge-on line. Used to
   * prove from the page itself that a ring really does collapse and reopen. */
  Orb.prototype.debug = function () {
    var A = {};
    var out = [];
    for (var i = 0; i < this.rings.length; i++) {
      var ring = this.rings[i];
      var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (var j = 0; j < 96; j++) {
        this.point(ring, (j / 96) * TAU, 1, A);
        if (A.x < minX) { minX = A.x; }
        if (A.x > maxX) { maxX = A.x; }
        if (A.y < minY) { minY = A.y; }
        if (A.y > maxY) { maxY = A.y; }
      }
      var w = maxX - minX, h = maxY - minY;
      out.push({
        kind: ring.kind,
        rad: ring.rad,
        spinDeg: +((ring.phase + this.t * this.cfg.speed * ring.spin) * 180 / Math.PI).toFixed(1),
        tiltDeg: +((ring.tilt + ring.tiltAmp * Math.sin(this.t * this.cfg.speed * ring.tiltRate + ring.tiltPhase)) * 180 / Math.PI).toFixed(1),
        w: Math.round(w),
        h: Math.round(h),
        open: +((w < h ? w : h) / (w < h ? h : w) || 0).toFixed(3)
      });
    }
    return { t: +this.t.toFixed(2), R: Math.round(this.R), rings: out };
  };

  Orb.prototype.onVisibility = function () {
    if (document.hidden) { this.stop(); }
    else { this.start(); }
  };

  Orb.prototype.bind = function () {
    window.addEventListener('resize', this._onResize, { passive: true });
    document.addEventListener('visibilitychange', this._onVis);
    if (window.ResizeObserver) {
      var self = this;
      try {
        this._ro = new ResizeObserver(function () { self.resize(); });
        this._ro.observe(this.canvas);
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
  api.debug = function () { return instance ? instance.debug() : null; };
  api.destroy = function () { if (instance) { instance.destroy(); instance = null; } };
  api.ready = true;
  window.SynapseOrb = api;

  try { api.init(); } catch (e) { /* the page is unchanged if this fails */ }
})();
