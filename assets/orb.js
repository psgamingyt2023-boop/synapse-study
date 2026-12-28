/* Synapse — the orb. Four rings, each on its own tilted plane, each sweeping a full
 * turn through 3D so the arc that was behind the sphere comes back over the front of
 * it. Few elements, big contrast: the depth has to be unmistakable at a glance.
 * Plain ES5, 2D canvas, no WebGL. If this file fails the CSS rings stay in place. */
(function () {
  'use strict';

  /* per ring: squash (how far the plane is tipped toward the viewer), start angle,
   * seconds per full turn, radius, and how bright its line is */
  var RINGS = [
    { tip: 1.12, a0: 0.0,  turn: 8.0,  rad: 1.66, alpha: 1.00 },
    { tip: 0.86, a0: 2.1,  turn: 11.5, rad: 1.38, alpha: 0.92 },
    { tip: 1.30, a0: 4.0,  turn: 15.0, rad: 1.98, alpha: 0.80 },
    { tip: 0.66, a0: 5.4,  turn: 21.0, rad: 1.14, alpha: 0.66 }
  ];

  function init() {
    var host = document.getElementById('hero-visual');
    var canvas = document.getElementById('orb-rig');
    if (!host || !canvas || !canvas.getContext) return false;
    var ctx = canvas.getContext('2d');
    if (!ctx) return false;

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    var W = 1, H = 1, CX = 0, CY = 0, R = 1, F = 900;
    var t = 0, hover = 0, hoverTarget = 0, px = 0, py = 0, pointerOn = false;
    var assembling = false, asmStart = 0, started = false;
    var rings = [];

    function build() {
      rings = [];
      for (var i = 0; i < RINGS.length; i++) {
        var cfg = RINGS[i];
        rings.push({
          tip: cfg.tip, a0: cfg.a0, turn: cfg.turn, rad: cfg.rad, alpha: cfg.alpha,
          dot: cfg.a0 * 1.7, dotSpeed: 0.22 + i * 0.05, delay: i * 120
        });
      }
    }

    function resize() {
      var r = host.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width));
      H = Math.max(1, Math.round(r.height));
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      CX = W / 2; CY = H / 2;
      /* keep every ring, and the glow around the sphere, clear of the canvas edge:
       * nothing may ever be cut by a straight line, and the canvas must leave no
       * visible box of its own against the page */
      var half = Math.min(W, H) / 2;
      var maxR = half - 10;
      R = Math.min(W, H) * 0.225;
      var widest = 1.98;
      if (R * widest > maxR * 0.92) R = (maxR * 0.92) / widest;
      F = Math.min(W, H) * 2.0;
      if (reduce) draw(0);
    }

    var pt = { x: 0, y: 0, z: 0, s: 1 };

    /* A point on the ring: start on a circle in the XZ-ish plane, tip it toward the
     * viewer, then sweep the whole plane about the view axis. That sweep is what the
     * eye reads as the ring turning through 360. */
    function ringPoint(ring, ang, grow, out) {
      var cx = Math.cos(ang) * ring.rad * R * grow;
      var cy = Math.sin(ang) * ring.rad * R * grow;
      var ct = Math.cos(ring.tip), st = Math.sin(ring.tip);
      var y1 = cy * ct;
      var z1 = cy * st;
      var th = ring.a0 + (t / ring.turn) * 6.283185 + hover * 0.35;
      var c2 = Math.cos(th), s2 = Math.sin(th);
      var x2 = cx * c2 - y1 * s2;
      var y2 = cx * s2 + y1 * c2;
      var lift = 1 + hover * 0.05 * ((py - CY) / (H || 1));
      var sc = F / (F + z1);
      out.x = CX + x2 * sc;
      out.y = CY + y2 * sc * lift;
      out.z = z1;
      out.s = sc;
      return out;
    }

    function behind(x, y, z) {
      if (z <= 0) return false;
      var dx = x - CX, dy = y - CY;
      return (dx * dx + dy * dy) < (R * R * 0.92);
    }

    var A = {}, B = {};

    function draw(dt) {
      if (dt) t += dt / 1000;
      hover += (hoverTarget - hover) * 0.08;
      ctx.clearRect(0, 0, W, H);

      var i, j, ring, grow, vis;
      var STEPS = 132;

      // ---- rear arcs first: they are dimmer, and hidden where the sphere is
      for (i = 0; i < rings.length; i++) {
        ring = rings[i];
        vis = 1;
        grow = 1;
        if (assembling) {
          var el = t * 1000 - asmStart - ring.delay;
          vis = el <= 0 ? 0 : Math.min(1, el / 520);
          grow = 1 + (1 - vis) * 1.4;
        }
        if (vis <= 0) continue;
        ctx.lineWidth = 1.4;
        for (j = 0; j < STEPS; j++) {
          var a0 = (j / STEPS) * 6.283185;
          var a1 = ((j + 1) / STEPS) * 6.283185;
          ringPoint(ring, a0, grow, A);
          ringPoint(ring, a1, grow, B);
          var mz = (A.z + B.z) / 2;
          if (mz <= 0) continue;
          if (behind((A.x + B.x) / 2, (A.y + B.y) / 2, mz)) continue;
          ctx.strokeStyle = 'rgba(122,196,32,' + (ring.alpha * vis * 0.34).toFixed(3) + ')';
          ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
        }
      }

      // ---- the sphere
      var g = ctx.createRadialGradient(CX - R * 0.18, CY - R * 0.22, R * 0.06, CX, CY, R);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.16, '#eaffb4');
      g.addColorStop(0.44, '#9fe22c');
      g.addColorStop(0.76, '#4d870b');
      g.addColorStop(1, '#132400');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(CX, CY, R, 0, 6.283); ctx.fill();

      /* the bloom fades to nothing before it reaches the canvas edge, so the canvas
       * never paints a rectangle of its own over the page */
      var br = Math.min(R * 1.85, Math.min(W, H) / 2 - 4);
      var bl = ctx.createRadialGradient(CX, CY, R * 0.85, CX, CY, br);
      bl.addColorStop(0, 'rgba(170,240,50,' + (0.20 + hover * 0.10).toFixed(3) + ')');
      bl.addColorStop(0.5, 'rgba(118,185,0,0.05)');
      bl.addColorStop(1, 'rgba(118,185,0,0)');
      ctx.fillStyle = bl;
      ctx.beginPath(); ctx.arc(CX, CY, br, 0, 6.283); ctx.fill();

      // ---- front arcs: bright, drawn over the sphere
      for (i = 0; i < rings.length; i++) {
        ring = rings[i];
        vis = 1; grow = 1;
        if (assembling) {
          var e2 = t * 1000 - asmStart - ring.delay;
          vis = e2 <= 0 ? 0 : Math.min(1, e2 / 520);
          grow = 1 + (1 - vis) * 1.4;
        }
        if (vis <= 0) continue;
        for (var pass = 0; pass < 2; pass++) {
          ctx.lineWidth = pass ? 2.6 : 7;
          for (j = 0; j < STEPS; j++) {
            var b0 = (j / STEPS) * 6.283185;
            var b1 = ((j + 1) / STEPS) * 6.283185;
            ringPoint(ring, b0, grow, A);
            ringPoint(ring, b1, grow, B);
            var mz2 = (A.z + B.z) / 2;
            if (mz2 > 0) continue;
            ctx.strokeStyle = pass
              ? 'rgba(206,255,130,' + (ring.alpha * vis).toFixed(3) + ')'
              : 'rgba(150,230,40,' + (ring.alpha * vis * 0.16).toFixed(3) + ')';
            ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
          }
        }
      }

      // ---- one particle per ring
      for (i = 0; i < rings.length; i++) {
        ring = rings[i];
        vis = 1;
        if (assembling) {
          var e3 = t * 1000 - asmStart - ring.delay;
          vis = e3 <= 0 ? 0 : Math.min(1, e3 / 520);
        }
        if (vis <= 0) continue;
        var ang = ring.dot + t * ring.dotSpeed;
        ringPoint(ring, ang, grow, A);
        if (behind(A.x, A.y, A.z)) continue;
        var front = A.z <= 0;
        var sz = (front ? 4.2 : 2.8) * (A.s > 0.85 ? A.s : 0.85);
        var gl = ctx.createRadialGradient(A.x, A.y, 0, A.x, A.y, sz * 5);
        gl.addColorStop(0, 'rgba(255,255,255,0.98)');
        gl.addColorStop(0.28, 'rgba(198,255,90,' + (front ? 0.85 : 0.4).toFixed(2) + ')');
        gl.addColorStop(1, 'rgba(118,185,0,0)');
        ctx.fillStyle = gl;
        ctx.beginPath(); ctx.arc(A.x, A.y, sz * 5, 0, 6.283); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.98)';
        ctx.beginPath(); ctx.arc(A.x, A.y, sz * 0.6, 0, 6.283); ctx.fill();
      }

      if (assembling && t * 1000 - asmStart > 2400) assembling = false;
    }

    function loop(dt) { draw(dt); }

    function start() {
      if (started) return;
      started = true;
      document.documentElement.classList.add('rig');
      build();
      resize();
      if (reduce) { draw(0); return; }
      if (window.SynapseMotion && window.SynapseMotion.addTask) {
        window.SynapseMotion.addTask(loop);
      } else {
        var last = 0;
        var tick = function (now) { var dt = last ? now - last : 16; last = now; draw(dt); requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      }
    }

    function replay() {
      build();
      assembling = true;
      asmStart = t * 1000;
    }

    host.addEventListener('mousemove', function (e) {
      var r = host.getBoundingClientRect();
      px = e.clientX - r.left; py = e.clientY - r.top;
      pointerOn = true; hoverTarget = 1;
    }, { passive: true });
    host.addEventListener('mouseleave', function () { pointerOn = false; hoverTarget = 0; });
    window.addEventListener('resize', resize, { passive: true });
    if (window.ResizeObserver) { try { new ResizeObserver(resize).observe(host); } catch (e) {} }

    window.SynapseOrb = { start: start, replay: replay, ready: true };
    return true;
  }

  window.SynapseOrb = window.SynapseOrb || {};
  window.SynapseOrb.init = init;
  try { init(); } catch (e) {}
})();
