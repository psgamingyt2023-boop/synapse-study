/* Synapse — deck 3D: WebGL particle field, card tilt/lift, grade bursts.
   Falls back to 2D canvas, then to nothing. The deck never depends on it. */
(function () {
  'use strict';

  var stage = null, canvas = null, gl = null, ctx2d = null;
  var mode = 'none';
  var W = 1, H = 1, DPR = 1;
  var prog = null, buf = null, uniforms = {};
  var count = 0;
  var ptr = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
  var burst = { x: 0.5, y: 0.5, t: 99 };
  var time = 0;
  var dots2d = [];
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var VS = [
    'attribute vec3 aPos;',
    'attribute float aSeed;',
    'uniform float uTime;',
    'uniform vec2 uPointer;',
    'uniform vec2 uBurst;',
    'uniform float uBurstT;',
    'uniform float uSize;',
    'varying float vA;',
    'varying float vSeed;',
    'void main() {',
    '  vec3 p = aPos;',
    '  p.x += sin(uTime * 0.35 + aSeed * 6.283) * 0.045;',
    '  p.y += cos(uTime * 0.29 + aSeed * 6.283) * 0.045;',
    '  vec2 d = p.xy - uPointer;',
    '  float dist = length(d) + 0.0001;',
    '  p.xy += (d / dist) * 0.16 * (1.0 / (dist * 4.0 + 0.4));',
    '  float bt = max(0.0, 1.0 - uBurstT);',
    '  vec2 bd = p.xy - uBurst;',
    '  float bdist = length(bd) + 0.0001;',
    '  p.xy += (bd / bdist) * bt * 0.42 * exp(-bdist * 1.6);',
    '  gl_Position = vec4(p.x, p.y, p.z * 0.25, 1.0);',
    '  gl_PointSize = uSize * (0.55 + fract(aSeed * 7.31) * 0.9) * (1.0 + bt * 0.8);',
    '  vA = 0.10 + fract(aSeed * 3.77) * 0.34 + bt * 0.4;',
    '  vSeed = aSeed;',
    '}'
  ].join('\n');

  var FS = [
    'precision mediump float;',
    'varying float vA;',
    'varying float vSeed;',
    'void main() {',
    '  vec2 c = gl_PointCoord - vec2(0.5);',
    '  float d = length(c);',
    '  if (d > 0.5) discard;',
    '  float a = smoothstep(0.5, 0.05, d) * vA;',
    '  vec3 green = vec3(0.46, 0.73, 0.0);',
    '  vec3 bright = vec3(0.71, 1.0, 0.23);',
    '  vec3 col = mix(green, bright, step(0.82, fract(vSeed * 11.3)));',
    '  gl_FragColor = vec4(col, a);',
    '}'
  ].join('\n');

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
    return sh;
  }

  function initGL() {
    var vs = compile(gl.VERTEX_SHADER, VS);
    var fs = compile(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return false;
    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);

    count = window.innerWidth < 900 ? 1400 : 2600;
    var pos = new Float32Array(count * 3);
    var seed = new Float32Array(count);
    for (var i = 0; i < count; i++) {
      pos[i * 3] = Math.random() * 2 - 1;
      pos[i * 3 + 1] = Math.random() * 2 - 1;
      pos[i * 3 + 2] = Math.random() * 1.2 - 0.6;
      seed[i] = Math.random();
    }
    buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

    var sbuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, sbuf);
    gl.bufferData(gl.ARRAY_BUFFER, seed, gl.STATIC_DRAW);
    var aSeed = gl.getAttribLocation(prog, 'aSeed');
    gl.enableVertexAttribArray(aSeed);
    gl.vertexAttribPointer(aSeed, 1, gl.FLOAT, false, 0, 0);

    uniforms.uTime = gl.getUniformLocation(prog, 'uTime');
    uniforms.uPointer = gl.getUniformLocation(prog, 'uPointer');
    uniforms.uBurst = gl.getUniformLocation(prog, 'uBurst');
    uniforms.uBurstT = gl.getUniformLocation(prog, 'uBurstT');
    uniforms.uSize = gl.getUniformLocation(prog, 'uSize');
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    return true;
  }

  function resize() {
    if (!stage || !canvas) return;
    var r = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width + 92));
    H = Math.max(1, Math.round(r.height + 92));
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
    if (ctx2d) ctx2d.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (mode === '2d') seed2d();
  }

  function seed2d() {
    dots2d = [];
    var n = 90;
    for (var i = 0; i < n; i++) {
      dots2d.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.2, vy: (Math.random() - 0.5) * 0.2, r: Math.random() * 1.6 + 0.5 });
    }
  }

  function frame(dt) {
    time += dt / 1000;
    ptr.x += (ptr.tx - ptr.x) * 0.08;
    ptr.y += (ptr.ty - ptr.y) * 0.08;
    burst.t += dt / 1000;

    if (mode === 'webgl') {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.uniform1f(uniforms.uTime, time);
      gl.uniform2f(uniforms.uPointer, ptr.x * 2 - 1, -(ptr.y * 2 - 1));
      gl.uniform2f(uniforms.uBurst, burst.x * 2 - 1, -(burst.y * 2 - 1));
      gl.uniform1f(uniforms.uBurstT, Math.min(1.4, burst.t));
      gl.uniform1f(uniforms.uSize, 1.9 * DPR);
      gl.drawArrays(gl.POINTS, 0, count);
      return;
    }

    if (mode === '2d') {
      ctx2d.clearRect(0, 0, W, H);
      for (var i = 0; i < dots2d.length; i++) {
        var d = dots2d[i];
        d.x += d.vx; d.y += d.vy;
        if (d.x < 0) d.x = W; if (d.x > W) d.x = 0;
        if (d.y < 0) d.y = H; if (d.y > H) d.y = 0;
        var dx = d.x - ptr.x * W, dy = d.y - ptr.y * H;
        var dist = Math.sqrt(dx * dx + dy * dy) + 0.001;
        if (dist < 120) { d.x += (dx / dist) * 1.2; d.y += (dy / dist) * 1.2; }
        var a = 0.12 + 0.4 * (1 - Math.min(1, dist / 260));
        ctx2d.fillStyle = 'rgba(182,255,59,' + a.toFixed(3) + ')';
        ctx2d.beginPath();
        ctx2d.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx2d.fill();
      }
    }
  }

  function bindPointer() {
    if (!stage) return;
    stage.addEventListener('pointermove', function (e) {
      var r = stage.getBoundingClientRect();
      ptr.tx = (e.clientX - r.left) / Math.max(1, r.width);
      ptr.ty = (e.clientY - r.top) / Math.max(1, r.height);
    }, { passive: true });
  }

  function bindCards() {
    var list = document.getElementById('card-list');
    if (!list || reduce) return;
    list.addEventListener('pointermove', function (e) {
      var card = e.target.closest ? e.target.closest('.card-row') : null;
      if (!card) return;
      var r = card.getBoundingClientRect();
      var nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
      var ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
      card.classList.add('hot');
      card.style.transform = 'translateZ(34px) rotateX(' + (-ny * 11).toFixed(2) + 'deg) rotateY(' + (nx * 13).toFixed(2) + 'deg) scale(1.012)';
      card.style.zIndex = '3';
    });
    list.addEventListener('pointerout', function (e) {
      var card = e.target.closest ? e.target.closest('.card-row') : null;
      if (!card) return;
      if (card.contains(e.relatedTarget)) return;
      card.classList.remove('hot');
      card.style.transform = '';
      card.style.zIndex = '';
    });
  }

  function burstAt(x, y) {
    if (!stage) return;
    var r = stage.getBoundingClientRect();
    burst.x = x == null ? 0.5 : (x - r.left) / Math.max(1, r.width);
    burst.y = y == null ? 0.35 : (y - r.top) / Math.max(1, r.height);
    burst.t = 0;
  }

  function enterCards() {
    var rows = document.querySelectorAll('#card-list .card-row');
    Array.prototype.forEach.call(rows, function (row, i) {
      row.classList.remove('enter3d');
      void row.offsetWidth;
      row.style.animationDelay = Math.min(i * 34, 300) + 'ms';
      row.classList.add('enter3d');
    });
  }

  function init() {
    stage = document.getElementById('deck-stage');
    canvas = document.getElementById('deck-fx');
    if (!stage || !canvas || reduce) { mode = 'none'; return mode; }
    try {
      gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' })
        || canvas.getContext('experimental-webgl');
      if (gl && initGL()) mode = 'webgl';
    } catch (e) { gl = null; }
    if (mode !== 'webgl') {
      try {
        ctx2d = canvas.getContext('2d');
        if (ctx2d) { mode = '2d'; }
      } catch (e2) { mode = 'none'; }
    }
    if (mode === 'none') { canvas.style.display = 'none'; return mode; }
    resize();
    seed2d();
    bindPointer();
    bindCards();
    if (window.SynapseMotion && window.SynapseMotion.addTask) window.SynapseMotion.addTask(frame);
    window.addEventListener('resize', resize, { passive: true });
    /* The stage has no height until the first cards render, so the field would
     * otherwise be sized once against an empty box and stay squashed. */
    if (window.ResizeObserver) {
      try { new ResizeObserver(function () { resize(); }).observe(stage); } catch (e) {}
    }
    return mode;
  }

  window.Deck3D = {
    init: init,
    burst: burstAt,
    enter: enterCards,
    get mode() { return mode; }
  };
})();
