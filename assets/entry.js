/* Synapse — the way in. Asks for a name once, remembers it, then hands over.
 *
 * Nothing here can trap the page: the overlay is hidden in CSS and only ever shown
 * by this file, so a file that fails to load leaves the site wide open. Once shown
 * it can always be dismissed - the skip button, Escape, a click outside the card,
 * and a backstop timer in the head bootstrap all call the same function. */
(function () {
  'use strict';

  var KEY = 'synapse.name';
  var DEFAULT_NAME = 'friend';

  function store(v) {
    try { if (v) window.localStorage.setItem(KEY, v); } catch (e) {}
  }
  function recall() {
    try { return window.localStorage.getItem(KEY) || ''; } catch (e) { return ''; }
  }

  function welcome(name) {
    var el = document.getElementById('welcome');
    if (!el) return;
    var line = document.getElementById('welcome-name');
    if (line) line.textContent = name;
    el.classList.add('on');
    setTimeout(function () { el.classList.add('out'); }, 2400);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4200);
  }

  function open(name) {
    var gate = document.getElementById('entry');
    if (gate) {
      gate.classList.add('gone');
      setTimeout(function () { if (gate.parentNode) gate.parentNode.removeChild(gate); }, 700);
    }
    document.body.classList.add('entered');
    try { if (window.SynapseOrb && window.SynapseOrb.replay) window.SynapseOrb.replay(); } catch (e) {}
    welcome(name || recall() || DEFAULT_NAME);
  }
  window.__synapseEnter = open;

  function boot() {
    var gate = document.getElementById('entry');
    var saved = recall();
    try { if (window.SynapseOrb && window.SynapseOrb.start) window.SynapseOrb.start(); } catch (e) {}

    if (!gate) { if (saved) welcome(saved); return; }
    if (saved) {
      open(saved);
      return;
    }

    gate.classList.add('on');
    var input = document.getElementById('entry-name');
    var form = document.getElementById('entry-form');
    var skip = document.getElementById('entry-skip');

    function finish(name) {
      var clean = (name || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
      store(clean || DEFAULT_NAME);
      open(clean || DEFAULT_NAME);
    }

    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        finish(input ? input.value : '');
      });
    }
    if (skip) skip.addEventListener('click', function (e) { e.preventDefault(); finish(''); });
    gate.addEventListener('click', function (e) { if (e.target === gate) finish(''); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.keyCode === 27) { if (document.body.classList.contains('entered')) return; finish(''); }
    });
    setTimeout(function () { if (input) { try { input.focus(); } catch (e) {} } }, 260);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
