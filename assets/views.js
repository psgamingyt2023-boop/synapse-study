/* Synapse — timer, progress dashboard, AI panel, boot */
(function () {
  'use strict';

  var C = window.StudyCore;
  var M = window.SynapseMotion;
  var A = window.SynapseApp;
  var state = A.state;
  var $ = A.$;
  var $$ = A.$$;

  /* ---------------- focus timer ---------------- */
  var tick = null;
  var endAt = 0;

  function renderTimer() {
    var t = state.timer;
    var total = t.duration;
    var left = Math.max(0, t.left);
    var pct = total ? (1 - left / total) * 100 : 0;
    var bar = $('#timer-bar');
    var circumference = 552.9;
    if (bar) {
      bar.style.strokeDashoffset = String(circumference - (pct / 100) * circumference);
      bar.style.opacity = pct < 0.4 ? '0' : '1';
    }
    var time = $('#timer-time'); if (time) time.textContent = C.formatClock(left);
    var mode = $('#timer-mode'); if (mode) mode.textContent = t.mode + ' · ' + Math.round(total / 60) + ' min';
    var btn = $('#timer-toggle');
    if (btn) btn.textContent = t.running ? 'Pause' : (left < total ? 'Resume' : (t.mode === 'focus' ? 'Start focus' : 'Start break'));
    var mb = $('#timer-mode-btn'); if (mb) mb.textContent = t.mode === 'focus' ? 'Break 5' : 'Focus 25';

    var bars = $('#session-bars');
    if (bars) {
      var recent = state.sessions.slice(-14);
      var max = Math.max.apply(null, recent.map(function (s) { return s.minutes || 1; }).concat([1]));
      bars.innerHTML = recent.length
        ? recent.map(function (s) {
            var h = Math.max(8, Math.round(((s.minutes || 0) / max) * 44));
            return '<i style="height:' + h + 'px" title="' + (s.minutes || 0) + 'm"></i>';
          }).join('')
        : '<span class="note-count">no sessions yet</span>';
    }

    var list = $('#session-list');
    if (list) {
      var items = state.sessions.slice().sort(function (a, b) { return (b.endedAt || 0) - (a.endedAt || 0); }).slice(0, 12);
      list.innerHTML = items.length ? items.map(function (s) {
        var when = new Date(s.endedAt);
        var label = when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' · ' +
          when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        return '<div class="session-row"><span>' + label + '</span><span><b>' + (s.minutes || 0) + 'm</b> · ' +
          (s.mode === 'quiz' ? 'quiz · ' + (s.cards || 0) + ' cards' : 'focus') + '</span></div>';
      }).join('') : '<div class="session-row"><span>Nothing logged yet — start a focus session.</span></div>';
    }
  }

  function setMode(mode) {
    var t = state.timer;
    stopTick();
    t.mode = mode;
    t.duration = (mode === 'focus' ? 25 : 5) * 60;
    t.left = t.duration;
    t.running = false;
    renderTimer();
  }

  function startTick() {
    stopTick();
    endAt = Date.now() + state.timer.left * 1000;
    state.timer.running = true;
    tick = setInterval(function () {
      var left = Math.round((endAt - Date.now()) / 1000);
      state.timer.left = Math.max(0, left);
      if (left <= 0) completeSession();
      renderTimer();
    }, 250);
  }

  function stopTick() {
    if (tick) clearInterval(tick);
    tick = null;
    state.timer.running = false;
  }

  function completeSession() {
    var t = state.timer;
    stopTick();
    var minutes = Math.round(t.duration / 60);
    state.sessions.push({ id: C.uid('s'), mode: t.mode, minutes: minutes, endedAt: Date.now() });
    A.save();
    t.left = 0;
    A.toast(t.mode === 'focus' ? 'Focus session logged · ' + minutes + 'm' : 'Break over');
    A.status(t.mode === 'focus' ? 'session complete' : 'break complete');
    if (t.mode === 'focus') setMode('break'); else setMode('focus');
    renderTimer();
    A.refreshMeta();
    renderProgress();
  }

  function wireTimer() {
    $('#timer-toggle').addEventListener('click', function () {
      var t = state.timer;
      if (t.running) { stopTick(); renderTimer(); return; }
      if (t.left <= 0) t.left = t.duration;
      startTick();
      renderTimer();
      A.status(t.mode === 'focus' ? 'focus running' : 'break running');
    });
    $('#timer-reset').addEventListener('click', function () {
      stopTick();
      state.timer.left = state.timer.duration;
      renderTimer();
      A.status('ready');
    });
    $('#timer-mode-btn').addEventListener('click', function () {
      setMode(state.timer.mode === 'focus' ? 'break' : 'focus');
      A.status('ready');
    });
  }

  /* ---------------- progress ---------------- */
  function renderProgress() {
    var stats = C.computeStats(state.cards, state.sessions);
    M.countTo($('#s-cards'), stats.total);
    M.countTo($('#s-mastered'), stats.mastered);
    var acc = $('#s-accuracy');
    if (acc) acc.textContent = stats.accuracy + '%';
    var mins = $('#s-minutes');
    if (mins) mins.textContent = C.formatDuration(stats.minutes);

    var note = function (id, text) { var el = $('#' + id); if (el) el.textContent = text; };
    note('s-cards-note', stats.total ? stats.due + ' due right now' : 'paste notes to begin');
    note('s-mastered-note', stats.mastery + '% of the deck');
    note('s-accuracy-note', stats.reviews ? stats.reviews + ' reviews' : 'no reviews yet');
    note('s-minutes-note', stats.sessions + ' sessions · ' + stats.streak + ' day streak');

    M.ringTo($('#mastery-ring'), stats.mastery);
    var mv = $('#mastery-val'); if (mv) mv.textContent = stats.mastery + '%';

    var set = function (id, v) { var el = $('#' + id); if (el) el.textContent = v; };
    set('s-due', stats.due); set('s-learning', stats.learning); set('s-fresh', stats.fresh); set('s-streak', stats.streak);

    var heat = $('#heat');
    if (heat) {
      var cells = [], counts = {};
      state.sessions.forEach(function (s) {
        if (!s.endedAt) return;
        var k = C.dayKey(s.endedAt);
        counts[k] = (counts[k] || 0) + (s.minutes || 0);
      });
      for (var i = 27; i >= 0; i--) {
        var day = Date.now() - i * C.DAY;
        var key = C.dayKey(day);
        var mins2 = counts[key] || 0;
        var cls = mins2 >= 45 ? 'hot' : (mins2 > 0 ? 'on' : '');
        cells.push('<i class="' + cls + '" title="' + key + ': ' + mins2 + 'm"></i>');
      }
      heat.innerHTML = cells.join('');
    }
    var tot = Math.max(1, stats.total);
    var seg = function (id, v) { var el = $('#' + id); if (el) el.style.width = ((v / tot) * 100).toFixed(1) + '%'; };
    seg('seg-m', stats.mastered); seg('seg-l', stats.learning); seg('seg-n', stats.fresh);
    var leg = function (id, v) { var el = $('#' + id); if (el) el.textContent = v; };
    leg('leg-m', stats.mastered); leg('leg-l', stats.learning); leg('leg-n', stats.fresh);

    var nd = C.nextDue(state.cards);
    var nr = $('#next-review');
    if (nr) nr.textContent = state.cards.length
      ? (stats.due ? stats.due + ' card' + (stats.due === 1 ? '' : 's') + ' waiting now · next review ' + (nd ? C.relativeDue(nd) : 'none scheduled')
                   : 'all clear · next review ' + (nd ? C.relativeDue(nd) : 'add cards'))
      : 'add cards to start the schedule';
    var upd = $('#progress-updated');
    if (upd) upd.textContent = 'live';
  }

  /* ---------------- ai ---------------- */
  function renderAI() {
    var key = $('#ai-key');
    if (key && document.activeElement !== key) key.value = state.settings.apiKey || '';
    var model = $('#ai-model');
    if (model && state.settings.model) model.value = state.settings.model;
    var out = $('#ai-out');
    if (out && !out.dataset.touched) {
      out.textContent = state.settings.apiKey
        ? 'Key loaded for this browser. Try "Cards from my notes".'
        : 'No key loaded. Everything else still works.';
    }
  }

  function aiOut(text) {
    var out = $('#ai-out');
    if (!out) return;
    out.dataset.touched = '1';
    out.textContent = text;
  }

  function plainError(status, body) {
    if (status === 401 || status === 403) return 'That key was rejected by NVIDIA. Check it was copied whole.';
    if (status === 404) return 'That model is not available on this key. Pick another model above.';
    if (status === 429) return 'Rate limited by NVIDIA. Give it a moment, then try again.';
    if (status >= 500) return 'NVIDIA had a server error. Try again in a moment.';
    var detail = '';
    try { detail = (body && body.error && (body.error.message || body.error)) || ''; } catch (e) {}
    return 'The request failed' + (detail ? ': ' + String(detail).slice(0, 160) : '.');
  }

  function callAI(messages, maxTokens) {
    var key = state.settings.apiKey;
    if (!key) return Promise.reject(new Error('no-key'));
    return fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: state.settings.model,
        messages: messages,
        temperature: 0.35,
        top_p: 0.9,
        max_tokens: maxTokens || 700
      })
    }).then(function (res) {
      return res.text().then(function (text) {
        var body = null;
        try { body = JSON.parse(text); } catch (e) {}
        if (!res.ok) throw new Error(plainError(res.status, body));
        if (!body || !body.choices || !body.choices[0]) throw new Error('NVIDIA returned an empty answer.');
        return body.choices[0].message.content || '';
      });
    }, function () {
      throw new Error('The request never left the browser. Your network or the API blocked it.');
    });
  }

  function parseCardJSON(text) {
    var match = String(text).match(/\[[\s\S]*\]/);
    if (!match) return [];
    try {
      var arr = JSON.parse(match[0]);
      return arr.filter(function (o) { return o && o.front && o.back; }).map(function (o) {
        return { front: String(o.front).slice(0, 200), back: String(o.back).slice(0, 400) };
      });
    } catch (e) { return []; }
  }

  function wireAI() {
    $('#ai-save').addEventListener('click', function () {
      state.settings.apiKey = $('#ai-key').value.trim();
      state.settings.model = $('#ai-model').value;
      A.save();
      aiOut(state.settings.apiKey ? 'Key saved in this browser only.' : 'Key cleared.');
      A.toast(state.settings.apiKey ? 'Key saved locally' : 'No key set');
    });

    $('#ai-forget').addEventListener('click', function () {
      state.settings.apiKey = '';
      var k = $('#ai-key'); if (k) k.value = '';
      A.save();
      aiOut('Key forgotten. Everything else still works.');
      A.toast('Key removed');
    });

    $('#ai-model').addEventListener('change', function () {
      state.settings.model = $('#ai-model').value;
      A.save();
    });

    $('#ai-cards').addEventListener('click', function () {
      var notes = ($('#notes').value || '').trim();
      if (!notes) { aiOut('Paste some notes in the first tab, then press this again.'); return; }
      if (!state.settings.apiKey) { aiOut('No key loaded. Add your NVIDIA key on the left, or use Build cards — it works with no key at all.'); return; }
      aiOut('Asking ' + state.settings.model + ' for cards…');
      callAI([
        { role: 'system', content: 'You turn study notes into flashcards. Reply with ONLY a JSON array of objects with keys "front" and "back". Front is a short question or term, back is the answer in under 25 words. 6 to 12 cards.' },
        { role: 'user', content: notes.slice(0, 6000) }
      ], 900).then(function (text) {
        var cards = parseCardJSON(text);
        if (!cards.length) { aiOut('The model answered but not as cards. Raw answer:\n\n' + text.slice(0, 500)); return; }
        var added = 0;
        cards.forEach(function (c) {
          state.cards.push(C.newCard(c.front, c.back, 'ai'));
          added++;
        });
        A.save();
        A.renderDeck();
        A.refreshMeta();
        renderProgress();
        aiOut(added + ' cards added to the deck from your notes.');
        A.toast(added + ' AI cards added');
      }).catch(function (err) {
        aiOut(err.message === 'no-key' ? 'No key loaded.' : err.message);
      });
    });

    $('#ai-explain').addEventListener('click', function () {
      if (!state.cards.length) { aiOut('No cards yet. Build the deck first.'); return; }
      if (!state.settings.apiKey) { aiOut('No key loaded. Add your NVIDIA key on the left to use this.'); return; }
      var hardest = state.cards.slice().sort(function (a, b) { return (b.lapses || 0) - (a.lapses || 0); })[0];
      aiOut('Asking for a plain-English explanation of “' + hardest.front + '”…');
      callAI([
        { role: 'system', content: 'You are a patient tutor. Explain in under 90 words, in plain language, with one concrete example. No preamble.' },
        { role: 'user', content: 'Card: ' + hardest.front + '\nAnswer: ' + hardest.back }
      ], 350).then(function (text) {
        aiOut(hardest.front + '\n\n' + text.trim());
      }).catch(function (err) {
        aiOut(err.message === 'no-key' ? 'No key loaded.' : err.message);
      });
    });
  }

  /* ---------------- boot ---------------- */
  function boot() {
    var loaded = A.load();
    if (!loaded || !state.cards.length) A.seed();

    A.wire();
    wireTimer();
    wireAI();

    M.assembleTitle();
    M.initCanvas();
    M.initReveals();
    M.initMagnets();
    M.initScroll();
    M.initFeatureGlow();

    A.renderDeck();
    A.refreshMeta();
    renderTimer();
    renderProgress();
    renderAI();

    var go = function (view) {
      A.setView(view);
    };
    $('#hero-start').addEventListener('click', function () { go('deck'); });
    $('#hero-demo').addEventListener('click', function () {
      var added = A.buildFromNotes(A.SAMPLE_NOTES, { silent: true });
      go('deck');
      A.toast(added ? added + ' sample cards loaded' : 'Sample deck already loaded');
    });
    $('#nav-cta').addEventListener('click', function () { go('deck'); });

    var reset = $('#reset-demo');
    if (reset) reset.addEventListener('click', function (e) {
      e.preventDefault();
      try { localStorage.removeItem(A.STORE_KEY); } catch (err) {}
      A.seed();
      A.renderDeck();
      A.refreshMeta();
      renderTimer();
      renderProgress();
      A.toast('Demo deck and history restored');
    });

    var hash = (location.hash || '').replace('#', '');
    if (['deck', 'quiz', 'timer', 'progress', 'ai'].indexOf(hash) > -1) {
      A.setView(hash, { scroll: false });
    }

    A.status('ready');
    document.documentElement.setAttribute('data-ready', '1');
  }

  window.SynapseViews = {
    onView: function (name) {
      if (name === 'timer') renderTimer();
      if (name === 'progress') renderProgress();
      if (name === 'ai') renderAI();
    },
    renderTimer: renderTimer, renderProgress: renderProgress, renderAI: renderAI
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
