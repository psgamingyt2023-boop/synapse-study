/* Synapse — the orb rig. Rings in real 3D planes, drawn on a canvas so each ring can
 * pass in front of the sphere and behind it, which CSS cannot do on a sphere. Plain
 * ES5. If anything here fails the CSS rings are still in the page underneath. */
(function () {
  'use strict';

  function init() {
    var host = document.getElementById('hero-visual');
    var canvas = document.getElementById('orb-rig');
    if (!host || !canvas || !canvas.getContext) return false;
    var ctx = canvas.getContext('2d');
    if (!ctx) return false;

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    var W = 1, H = 1, CX = 0, CY = 0, R = 1, F = 900;
    var rings = [], dots = [], t = 0, hover = 0, hoverTarget = 0;
    var px = 0, py = 0, pointerOn = false;
    var assembly = 0, assembling = false, asmStart = 0;
    var started = false;

    var RING_TILTS = [
      [0.06, 0.02], [-1.30, 0.22], [1.18, -0.30], [0.72, 1.34],
      [-0.62, -1.12], [1.44, 0.68], [-1.52, -0.42]
    ];

    function build() {
      var i;
      rings = [];
      dots = [];
      for (i = 0; i < RING_TILTS.length; i++) {
        var k = i / (RING_TILTS.length - 1);
        var ring = {
          rad: 1.28 + k * 0.62,
          ax: RING_TILTS[i][0],
          ay: RING_TILTS[i][1],
          spin: (0.10 + (i % 4) * 0.055) * (i % 2 ? -1 : 1),
          phase: (i * 0.9) % 6.283,
          alpha: 0.5 - k * 0.16,
          delay: i * 90
        };
        rings.push(ring);
        dots.push({ ring: i, at: (i * 1.7) % 6.283, speed: 0.34 + (i % 3) * 0.11, size: i % 3 === 0 ? 3.4 : 2.6 });
        if (i % 2 === 0) dots.push({ ring: i, at: ((i * 1.7) % 6.283) + 3.14, speed: 0.34 + (i % 3) * 0.11, size: 2.2 });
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
      R = Math.min(W, H) * 0.19;
      F = Math.min(W, H) * 2.1;
      if (reduce) draw(0);
    }

    /* rotate a point on a ring plane into view space, then project it */
    function project(ring, ang, out) {
      var x = Math.cos(ang) * ring.rad * R;
      var y = Math.sin(ang) * ring.rad * R;
      var z = 0;
      var ca = Math.cos(ring.ax), sa = Math.sin(ring.ax);
      var y1 = y * ca - z * sa;
      var z1 = y * sa + z * ca;
      var cb = Math.cos(ring.ay), sb = Math.sin(ring.ay);
      var x2 = x * cb + z1 * sb;
      var z2 = -x * sb + z1 * cb;
      var p = 1 + (hover * 0.06) * (py / 300);
      var y2 = y1 * p;
      var s = F / (F + z2);
      out.x = CX + x2 * s;
      out.y = CY + y2 * s;
      out.z = z2;
      out.s = s;
      return out;
    }

    function behindSphere(x, y, z) {
      if (z <= 0) return false;
      var dx = x - CX, dy = y - CY;
      return (dx * dx + dy * dy) < (R * R * 0.94);
    }

    var pA = {}, pB = {};

    function draw(dt) {
      if (dt) t += dt / 1000;
      ctx.clearRect(0, 0, W, H);
      hover += (hoverTarget - hover) * 0.08;

      var tilt = hover * 0.30;
      var i, j;

      // ---- rings behind the sphere, and the outside-the-sphere parts of every ring
      for (i = 0; i < rings.length; i++) {
        var ring = rings[i];
        var vis = 1;
        if (assembling) {
          var el = t * 1000 - asmStart - ring.delay;
          vis = el <= 0 ? 0 : Math.min(1, el / 420);
        }
        if (vis <= 0) continue;
        var grow = assembling ? (1 + (1 - vis) * 1.5) : 1;
        ring._rad = ring.rad * grow;
        ring._ax = ring.ax + (1 - vis) * 1.1;
        var steps = 90;
        ctx.lineWidth = 1.15;
        for (j = 0; j < steps; j++) {
          var a0 = ring.phase + (j / steps) * 6.283;
          var a1 = ring.phase + ((j + 1) / steps) * 6.283;
          var sa = Math.sin(ring.spin * t + hover * 0.4);
          var r0 = { rad: ring._rad, ax: ring._ax + tilt * 0.4, ay: ring.ay + sa * 0.10 };
          project(r0, a0, pA); project(r0, a1, pB);
          var midX = (pA.x + pB.x) / 2, midY = (pA.y + pB.y) / 2, midZ = (pA.z + pB.z) / 2;
          if (behindSphere(midX, midY, midZ)) continue;
          var depth = 0.35 + 0.65 * (1 - Math.min(1, Math.abs(midZ) / (R * 1.6)));
          ctx.strokeStyle = 'rgba(150,226,40,' + (ring.alpha * vis * (midZ > 0 ? 0.55 : 1) * depth).toFixed(3) + ')';
          ctx.beginPath(); ctx.moveTo(pA.x, pA.y); ctx.lineTo(pB.x, pB.y); ctx.stroke();
        }
      }

      // ---- the sphere itself
      var g = ctx.createRadialGradient(CX - R * 0.16, CY - R * 0.2, R * 0.08, CX, CY, R * 1.02);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.18, '#e8ffb0');
      g.addColorStop(0.46, '#9be02a');
      g.addColorStop(0.78, '#4f8a0c');
      g.addColorStop(1, 'rgba(20,40,0,0.9)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(CX, CY, R, 0, 6.283); ctx.fill();

      // bloom
      var bl = ctx.createRadialGradient(CX, CY, R * 0.85, CX, CY, R * 2.3);
      bl.addColorStop(0, 'rgba(160,235,40,' + (0.20 + hover * 0.10).toFixed(3) + ')');
      bl.addColorStop(0.5, 'rgba(118,185,0,0.06)');
      bl.addColorStop(1, 'rgba(118,185,0,0)');
      ctx.fillStyle = bl;
      ctx.beginPath(); ctx.arc(CX, CY, R * 2.3, 0, 6.283); ctx.fill();

      // ---- the parts of each ring that pass in front of the sphere
      for (i = 0; i < rings.length; i++) {
        var rg = rings[i];
        if (rg._rad == null) continue;
        var v2 = 1;
        if (assembling) {
          var e2 = t * 1000 - asmStart - rg.delay;
          v2 = e2 <= 0 ? 0 : Math.min(1, e2 / 420);
        }
        if (v2 <= 0) continue;
        var steps2 = 90;
        for (j = 0; j < steps2; j++) {
          var b0 = rg.phase + (j / steps2) * 6.283;
          var b1 = rg.phase + ((j + 1) / steps2) * 6.283;
          var sb2 = Math.sin(rg.spin * t + hover * 0.4);
          var rr = { rad: rg._rad, ax: rg._ax + tilt * 0.4, ay: rg.ay + sb2 * 0.10 };
          project(rr, b0, pA); project(rr, b1, pB);
          var mx = (pA.x + pB.x) / 2, my = (pA.y + pB.y) / 2, mz = (pA.z + pB.z) / 2;
          if (mz <= 0 || !behindSphere(mx, my, mz)) {
            if (mz <= 0) continue;
          }
          ctx.strokeStyle = 'rgba(190,255,90,' + (rg.alpha * v2 * 1.05).toFixed(3) + ')';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(pA.x, pA.y); ctx.lineTo(pB.x, pB.y); ctx.stroke();
        }
      }

      // ---- travelling dots
      for (i = 0; i < dots.length; i++) {
        var d = dots[i];
        var rg2 = rings[d.ring];
        if (!rg2 || rg2._rad == null) continue;
        var ang = d.at + t * d.speed * (1 + hover * 0.5);
        var dd = { rad: rg2._rad, ax: rg2._ax + tilt * 0.4, ay: rg2.ay };
        project(dd, ang, pA);
        if (behindSphere(pA.x, pA.y, pA.z)) continue;
        var near = 0;
        if (pointerOn) {
          var ex = pA.x - px, ey = pA.y - py;
          near = Math.max(0, 1 - Math.sqrt(ex * ex + ey * ey) / 150);
        }
        var sz = d.size * (1 + near * 0.9) * (pA.s > 0.9 ? pA.s : 0.9);
        var gl = ctx.createRadialGradient(pA.x, pA.y, 0, pA.x, pA.y, sz * 4);
        gl.addColorStop(0, 'rgba(236,255,200,' + (0.95).toFixed(2) + ')');
        gl.addColorStop(0.35, 'rgba(182,255,59,' + (0.5 + near * 0.4).toFixed(2) + ')');
        gl.addColorStop(1, 'rgba(118,185,0,0)');
        ctx.fillStyle = gl;
        ctx.beginPath(); ctx.arc(pA.x, pA.y, sz * 4, 0, 6.283); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.beginPath(); ctx.arc(pA.x, pA.y, sz * 0.55, 0, 6.283); ctx.fill();
      }

      if (assembling && t * 1000 - asmStart > 2200) assembling = false;
    }

    function loop(dt) {
      draw(dt);
    }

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
  /* the canvas is in the page already, so the rig can come up immediately; if this
   * throws, the CSS rings underneath are still there and still animated */
  try { init(); } catch (e) {}
})();
