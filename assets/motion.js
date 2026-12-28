/* Synapse — motion layer: canvas field, springs, reveals, magnetic buttons, counters */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;

  var pointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.35, active: false };
  var eased = { x: pointer.x, y: pointer.y };
  var scrollY = window.scrollY || 0;

  /* ---------- spring tween ---------- */
  function spring(opts) {
    var value = opts.from == null ? 0 : opts.from;
    var target = opts.to == null ? 1 : opts.to;
    var v = 0;
    var stiffness = opts.stiffness || 120;
    var damping = opts.damping || 18;
    var onUpdate = opts.onUpdate || function () {};
    var onDone = opts.onDone;
    var running = true, last = performance.now();

    function step(now) {
      var dt = Math.min(64, now - last) / 1000;
      last = now;
      var force = (target - value) * stiffness - v * damping;
      v += force * dt;
      value += v * dt;
      if (Math.abs(target - value) < 0.0009 && Math.abs(v) < 0.0009) {
        value = target; v = 0; running = false;
        onUpdate(value);
        if (onDone) onDone();
        return;
      }
      onUpdate(value);
      if (running) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
    return {
      retarget: function (t) { target = t; if (!running) { running = true; last = performance.now(); requestAnimationFrame(step); } },
      stop: function () { running = false; }
    };
  }

  /* ---------- canvas field ---------- */
  function initCanvas() {
    var canvas = document.getElementById('bg-canvas');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    var w = 0, h = 0, nodes = [], raf = null, t = 0;

    function resize() {
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
      if (reduce) draw(0);
    }

    function build() {
      var count = Math.round(Math.min(96, Math.max(34, (w * h) / 19000)));
      nodes = [];
      for (var i = 0; i < count; i++) {
        nodes.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.16,
          vy: (Math.random() - 0.5) * 0.16,
          r: Math.random() * 1.5 + 0.6,
          hot: Math.random() < 0.16
        });
      }
    }

    function draw(dt) {
      t += dt;
      ctx.clearRect(0, 0, w, h);

      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        n.x += n.vx; n.y += n.vy;
        if (n.x < -20) n.x = w + 20; else if (n.x > w + 20) n.x = -20;
        if (n.y < -20) n.y = h + 20; else if (n.y > h + 20) n.y = -20;

        if (pointer.active) {
          var dx = n.x - eased.x, dy = n.y - eased.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 26000 && d2 > 0.01) {
            var f = (26000 - d2) / 26000;
            var inv = 1 / Math.sqrt(d2);
            n.x += dx * inv * f * 1.9;
            n.y += dy * inv * f * 1.9;
          }
        }
      }

      ctx.lineWidth = 1;
      for (var a = 0; a < nodes.length; a++) {
        for (var b = a + 1; b < nodes.length; b++) {
          var ax = nodes[a].x - nodes[b].x, ay = nodes[a].y - nodes[b].y;
          var dd = ax * ax + ay * ay;
          if (dd < 15000) {
            var o = (1 - dd / 15000) * 0.16;
            ctx.strokeStyle = 'rgba(118,185,0,' + o.toFixed(3) + ')';
            ctx.beginPath();
            ctx.moveTo(nodes[a].x, nodes[a].y);
            ctx.lineTo(nodes[b].x, nodes[b].y);
            ctx.stroke();
          }
        }
      }

      for (var k = 0; k < nodes.length; k++) {
        var nd = nodes[k];
        var dist = Math.hypot(nd.x - eased.x, nd.y - eased.y);
        var near = Math.max(0, 1 - dist / 260);
        if (nd.hot) {
          ctx.fillStyle = 'rgba(182,255,59,' + (0.35 + near * 0.55).toFixed(3) + ')';
          ctx.shadowColor = 'rgba(182,255,59,0.8)';
          ctx.shadowBlur = 8 + near * 10;
        } else {
          ctx.fillStyle = 'rgba(235,245,235,' + (0.10 + near * 0.35).toFixed(3) + ')';
          ctx.shadowBlur = 0;
        }
        ctx.beginPath();
        ctx.arc(nd.x, nd.y, nd.r + near * 0.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      if (pointer.active) {
        var g = ctx.createRadialGradient(eased.x, eased.y, 0, eased.x, eased.y, 170);
        g.addColorStop(0, 'rgba(118,185,0,0.10)');
        g.addColorStop(1, 'rgba(118,185,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(eased.x, eased.y, 170, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    var lastT = performance.now();
    function loop(now) {
      var dt = Math.min(48, now - lastT) / 16.67;
      lastT = now;
      eased.x += (pointer.x - eased.x) * 0.055;
      eased.y += (pointer.y - eased.y) * 0.055;
      draw(dt);
      raf = requestAnimationFrame(loop);
    }

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', function (e) { pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true; }, { passive: true });
    window.addEventListener('pointerleave', function () { pointer.active = false; });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = null; }
      else if (!raf && !reduce) { lastT = performance.now(); raf = requestAnimationFrame(loop); }
    });

    resize();
    if (!reduce) raf = requestAnimationFrame(loop);
  }

  /* ---------- headline assemble ---------- */
  function assembleTitle() {
    var title = document.getElementById('hero-title');
    if (!title) return;
    var lines = title.querySelectorAll('[data-line]');
    Array.prototype.forEach.call(lines, function (line, li) {
      var html = line.innerHTML;
      var out = '';
      var index = 0;
      var inTag = false;
      for (var i = 0; i < html.length; i++) {
        var ch = html[i];
        if (ch === '<') { inTag = true; out += ch; continue; }
        if (ch === '>') { inTag = false; out += ch; continue; }
        if (inTag) { out += ch; continue; }
        if (ch === ' ') { out += '<span class="ch" style="--i:' + (index++) + '">&nbsp;</span>'; continue; }
        out += '<span class="ch" style="--i:' + (index++) + '">' + ch + '</span>';
      }
      line.innerHTML = out;
      setTimeout(function () { line.classList.add('in'); }, 120 + li * 140);
    });
  }

  /* ---------- reveals ---------- */
  function initReveals() {
    var items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window) || reduce) {
      Array.prototype.forEach.call(items, function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add('in'); io.unobserve(entry.target); }
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });
    Array.prototype.forEach.call(items, function (el) { io.observe(el); });
  }

  /* ---------- magnetic buttons ---------- */
  function initMagnets() {
    if (reduce || !fine) return;
    Array.prototype.forEach.call(document.querySelectorAll('.magnetic'), function (btn) {
      var sx = spring({ stiffness: 190, damping: 16, onUpdate: function (v) { btn.style.transform = 'translate3d(' + v.toFixed(2) + 'px,' + sy.value.toFixed(2) + 'px,0)'; } });
      var sy = spring({ stiffness: 190, damping: 16 });
      btn.addEventListener('pointermove', function (e) {
        var r = btn.getBoundingClientRect();
        sx.retarget((e.clientX - (r.left + r.width / 2)) * 0.22);
        sy.retarget((e.clientY - (r.top + r.height / 2)) * 0.28);
      });
      btn.addEventListener('pointerleave', function () { sx.retarget(0); sy.retarget(0); });
    });
  }

  /* ---------- parallax + nav state ---------- */
  function initScroll() {
    var nav = document.getElementById('nav');
    var visual = document.getElementById('hero-visual');
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        scrollY = window.scrollY;
        if (nav) nav.classList.toggle('stuck', scrollY > 24);
        if (visual && !reduce) {
          var p = Math.min(1, scrollY / 700);
          visual.style.transform = 'translate3d(0,' + (p * 46).toFixed(1) + 'px,0) scale(' + (1 - p * 0.05).toFixed(3) + ')';
          visual.style.opacity = String(1 - p * 0.35);
        }
        ticking = false;
      });
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ---------- feature card glow ---------- */
  function initFeatureGlow() {
    Array.prototype.forEach.call(document.querySelectorAll('.feature'), function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
        card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
      });
    });
  }

  /* ---------- counters ---------- */
  function countTo(el, to, opts) {
    if (!el) return;
    opts = opts || {};
    var suffix = opts.suffix || '';
    var from = parseFloat(String(el.textContent).replace(/[^0-9.-]/g, '')) || 0;
    if (reduce || !el.dataset.painted) { el.dataset.painted = '1'; el.textContent = Math.round(to) + suffix; return; }
    var s = spring({
      from: from, to: to, stiffness: 90, damping: 20,
      onUpdate: function (v) { el.textContent = Math.round(v) + suffix; }
    });
    return s;
  }

  function ringTo(circle, pct, circumference) {
    if (!circle) return;
    var c = circumference || 144.5;
    var target = c - (Math.max(0, Math.min(100, pct)) / 100) * c;
    if (reduce) { circle.style.strokeDashoffset = String(target); return; }
    var from = parseFloat(circle.style.strokeDashoffset || String(c));
    spring({
      from: from, to: target, stiffness: 80, damping: 18,
      onUpdate: function (v) { circle.style.strokeDashoffset = String(v.toFixed(2)); }
    });
  }

  window.SynapseMotion = {
    reduce: reduce, spring: spring, countTo: countTo, ringTo: ringTo,
    assembleTitle: assembleTitle, initCanvas: initCanvas, initReveals: initReveals,
    initMagnets: initMagnets, initScroll: initScroll, initFeatureGlow: initFeatureGlow
  };
})();
