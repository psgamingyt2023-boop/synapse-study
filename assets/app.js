/* Synapse — app: state, storage, deck, quiz */
(function () {
  'use strict';

  var C = window.StudyCore;
  var M = window.SynapseMotion;
  var STORE_KEY = 'synapse.v1';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var state = {
    cards: [],
    sessions: [],
    settings: { apiKey: '', model: 'meta/llama-3.1-8b-instruct' },
    quiz: null,
    timer: { mode: 'focus', duration: 25 * 60, left: 25 * 60, running: false },
    view: 'deck'
  };

  /* ---------- storage ---------- */
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return false;
      state.cards = Array.isArray(saved.cards) ? saved.cards : [];
      state.sessions = Array.isArray(saved.sessions) ? saved.sessions : [];
      if (saved.settings) state.settings = Object.assign(state.settings, saved.settings);
      return true;
    } catch (e) { return false; }
  }

  var saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify({
          cards: state.cards, sessions: state.sessions, settings: state.settings, savedAt: Date.now()
        }));
      } catch (e) { toast('Could not save: browser storage is full'); }
    }, 120);
  }

  /* ---------- ui helpers ---------- */
  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function status(text) {
    var el = $('#status-line');
    if (el) el.textContent = text;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  /* ---------- sample data ---------- */
  var SAMPLE_NOTES = 'Cell theory: all living things are made of cells, and all cells come from existing cells.\n' +
    'Mitochondria is the powerhouse of the cell, turning glucose into usable ATP.\n' +
    'Ribosomes build proteins from amino acids.\n' +
    'Q: What is osmosis?\nA: The movement of water across a semipermeable membrane, from high to low concentration.\n' +
    'Osmosis - diffusion of water only, no energy required.\n' +
    'Cell membrane (the outer boundary that controls what enters and leaves the cell)\n' +
    'The nucleus stores DNA and controls which genes are expressed.\n' +
    'Chloroplasts are the organelles that carry out photosynthesis in plant cells.\n' +
    'Active transport is movement of a substance against its concentration gradient, using energy.\n' +
    'The cell wall gives plant cells shape and structural support.';

  function seed() {
    var parsed = C.parseNotes(SAMPLE_NOTES, { max: 40 });
    var now = Date.now();
    state.cards = parsed.map(function (c, i) {
      var card = C.newCard(c.front, c.back, c.kind);
      var reps = [4, 4, 3, 4, 2, 2, 1, 3, 1, 0, 0][i % 11];
      for (var r = 0; r < reps; r++) card = C.grade(card, r === 1 && i % 4 === 0 ? 'again' : 'good');
      if (reps >= 3) { card.interval = 22 + i * 2; card.due = now + card.interval * C.DAY; }
      else if (reps > 0) { card.interval = 1 + (i % 3); card.due = now + (i % 2 ? 0 : card.interval * C.DAY); }
      else { card.due = now; }
      card.created = now - (10 - i) * 86400000;
      return card;
    });
    state.sessions = [];
    var mins = [25, 25, 40, 15, 25, 30, 25, 20, 50, 25, 15, 30];
    for (var d = 0; d < mins.length; d++) {
      state.sessions.push({
        id: C.uid('s'), mode: 'focus', minutes: mins[d],
        endedAt: now - d * C.DAY - (d === 0 ? 0 : 3600000 * (2 + (d % 5)))
      });
    }
    save();
  }

  /* ---------- views ---------- */
  function setView(name, opts) {
    var target = $('#view-' + name);
    if (!target) return;
    var apply = function () {
      state.view = name;
      $$('.tab').forEach(function (t) { t.setAttribute('aria-selected', String(t.id === 'tab-' + name)); });
      $$('.view').forEach(function (v) {
        if (v === target) {
          v.classList.add('active');
          v.classList.remove('enter');
          void v.offsetWidth;
          v.classList.add('enter');
        } else {
          v.classList.remove('active', 'enter');
        }
      });
      if (name === 'deck') renderDeck();
      if (name === 'quiz') renderQuizTop();
      var hooks = window.SynapseViews;
      if (hooks && typeof hooks.onView === 'function') hooks.onView(name);
    };

    var same = state.view === name && target.classList.contains('active');
    if (same) {
      apply();
    } else if (window.SynapseMotion && window.SynapseMotion.wipe) {
      window.SynapseMotion.wipe(apply);
    } else {
      apply();
    }

    if (!opts || opts.scroll !== false) {
      var frame = $('.studio-frame');
      if (frame) {
        var top = frame.getBoundingClientRect().top + window.scrollY - 90;
        if (window.scrollY < top - 40 || window.scrollY > top + 400) {
          window.scrollTo({ top: top, behavior: window.SynapseMotion && window.SynapseMotion.reduce ? 'auto' : 'smooth' });
        }
      }
    }
    try { history.replaceState(null, '', '#' + name); } catch (e) {}
  }

  /* ---------- meta + badges ---------- */
  function refreshMeta() {
    var stats = C.computeStats(state.cards, state.sessions);
    var set = function (id, val) { var el = document.getElementById(id); if (el) el.textContent = val; };
    M.countTo($('#meta-cards'), stats.total);
    M.countTo($('#meta-due'), stats.due);
    M.countTo($('#meta-streak'), stats.streak);
    set('chip-due', stats.due);
    set('tab-deck-badge', stats.total);
    set('tab-quiz-badge', stats.due);
    set('deck-count', stats.total + (stats.total === 1 ? ' card' : ' cards'));
    set('pill-due', stats.due + ' due');
    set('pill-mastered', stats.mastered + ' mastered');
    set('today-minutes', C.formatDuration(minutesToday()) + ' today');
    set('mini-due', stats.due);
    set('mini-mastered', stats.mastered);
    set('mini-accuracy', stats.accuracy + '%');
  }

  function minutesToday() {
    var key = C.dayKey(Date.now()), total = 0;
    state.sessions.forEach(function (s) { if (s.endedAt && C.dayKey(s.endedAt) === key) total += s.minutes || 0; });
    return total;
  }

  /* ---------- deck ---------- */
  function renderDeck() {
    var list = $('#card-list');
    if (!list) return;
    if (!state.cards.length) {
      list.innerHTML = '<div class="card-row" style="grid-template-columns:1fr"><div><div class="card-front">No cards yet</div><div class="card-back">Paste notes on the left and hit Build cards.</div></div></div>';
    } else {
      var now = Date.now();
      list.innerHTML = state.cards.map(function (c, i) {
        var isDue = (c.due || 0) <= now;
        var cls = C.isMastered(c) ? 'mastered' : (isDue ? 'due' : (c.reps ? '' : 'fresh'));
        var label = C.isMastered(c) ? 'mastered' : (isDue ? 'due' : C.relativeDue(c.due || now, now));
        return '<div class="card-row" style="animation-delay:' + Math.min(i * 22, 320) + 'ms">' +
          '<div class="card-idx">' + String(i + 1).padStart(2, '0') + '</div>' +
          '<div><div class="card-front">' + esc(c.front) + '</div><div class="card-back">' + esc(c.back) + '</div></div>' +
          '<div class="card-meta"><span class="pill ' + cls + '">' + label + '</span></div>' +
          '</div>';
      }).join('');
    }
    refreshMeta();
    if (window.Deck3D) window.Deck3D.enter();
  }

  function buildFromNotes(text, opts) {
    var want = Math.max(4, Math.min(60, (opts && opts.count) || 12));
    var cards = C.parseNotes(text, { max: want });
    var note = document.getElementById('extract-note');
    if (note) {
      note.textContent = cards.considered
        ? 'Scored ' + cards.considered + ' sentences from ' + cards.sentences + ' and kept the top ' + cards.length + '.'
        : 'Every sentence gets scored; the ones carrying the chapter win.';
    }
    if (!cards.length) { toast('No cards found in that text'); return 0; }
    var existing = {};
    state.cards.forEach(function (c) { existing[(c.front + '|' + c.back).toLowerCase()] = 1; });
    var added = 0;
    cards.forEach(function (c) {
      var key = (c.front + '|' + c.back).toLowerCase();
      if (existing[key]) return;
      existing[key] = 1;
      state.cards.push(C.newCard(c.front, c.back, c.kind));
      added++;
    });
    save();
    renderDeck();
    if (!opts || opts.silent !== true) toast(added + ' card' + (added === 1 ? '' : 's') + ' added');
    return added;
  }

  /* ---------- quiz ---------- */
  function startQuiz(limit) {
    if (!state.cards.length) { toast('Add some cards first'); setView('deck'); return; }
    var now = Date.now();
    var pool = C.dueCards(state.cards, now);
    if (pool.length < 8) {
      var inPool = {};
      pool.forEach(function (c) { inPool[c.id] = 1; });
      var rest = state.cards.slice()
        .filter(function (c) { return !inPool[c.id]; })
        .sort(function (a, b) { return (a.due || 0) - (b.due || 0); });
      pool = pool.concat(rest.slice(0, 8 - pool.length));
    }
    var questions = C.buildQuiz(pool.slice(0, limit || 10), { count: limit || 10 });
    state.quiz = {
      questions: questions, index: 0, score: 0, streak: 0, best: 0,
      answered: false, log: [], startedAt: now
    };
    $('#quiz-result').style.display = 'none';
    $('#quiz-live').style.display = 'block';
    setView('quiz');
    renderQuestion();
  }

  function renderQuizTop() {
    if (!state.quiz) return;
    var q = state.quiz;
    var pct = Math.round((q.index / Math.max(1, q.questions.length)) * 100);
    M.ringTo($('#quiz-ring'), pct);
    var val = $('#quiz-ring-val'); if (val) val.textContent = pct + '%';
    var idx = $('#quiz-index'); if (idx) idx.textContent = Math.min(q.index + 1, q.questions.length);
    var tot = $('#quiz-total'); if (tot) tot.textContent = q.questions.length;
    var st = $('#quiz-streak'); if (st) st.textContent = q.streak;
  }

  function renderQuestion() {
    var q = state.quiz;
    if (!q) return;
    if (q.index >= q.questions.length) { finishQuiz(); return; }
    var question = q.questions[q.index];
    q.answered = false;
    $('#q-kind').textContent = question.type === 'choice' ? 'recall' : 'type the answer';
    $('#q-text').textContent = question.front;
    var fb = $('#q-feedback'); fb.textContent = ''; fb.className = 'feedback';
    $('#grade-row').style.display = 'none';
    $('#quiz-next').style.display = 'none';
    var opts = $('#q-options'), typed = $('#q-typed');
    typed.style.display = 'none';

    if (question.type === 'choice') {
      opts.style.display = 'grid';
      opts.innerHTML = question.options.map(function (o, i) {
        return '<button class="option" data-answer="' + esc(o) + '"><span class="key">' + (i + 1) + '</span><span>' + esc(o) + '</span></button>';
      }).join('');
    } else {
      opts.style.display = 'none';
      opts.innerHTML = '';
      typed.style.display = 'flex';
      var input = $('#typed-answer');
      input.value = '';
      input.disabled = false;
      setTimeout(function () { input.focus(); }, 60);
    }
    renderQuizTop();
  }

  function answerChoice(btn) {
    var q = state.quiz;
    if (!q || q.answered) return;
    var question = q.questions[q.index];
    var correct = btn.getAttribute('data-answer') === question.answer;
    q.answered = true;
    $$('#q-options .option').forEach(function (b) {
      b.disabled = true;
      if (b.getAttribute('data-answer') === question.answer) b.classList.add('correct');
    });
    if (!correct) btn.classList.add('wrong');
    settleAnswer(correct, question);
  }

  function answerTyped() {
    var q = state.quiz;
    if (!q || q.answered) return;
    var input = $('#typed-answer');
    var question = q.questions[q.index];
    var correct = C.checkAnswer(question, input.value);
    q.answered = true;
    input.disabled = true;
    settleAnswer(correct, question);
  }

  function settleAnswer(correct, question) {
    var q = state.quiz;
    var fb = $('#q-feedback');
    if (correct) {
      q.score++;
      q.streak++;
      q.best = Math.max(q.best, q.streak);
      fb.textContent = 'correct · streak ' + q.streak;
      fb.className = 'feedback ok';
      if (q.streak > 0 && q.streak % 5 === 0) toast(q.streak + ' in a row');
    } else {
      q.streak = 0;
      fb.textContent = 'the answer was: ' + question.answer;
      fb.className = 'feedback no';
    }
    q.log.push({ id: question.id, correct: correct, at: Date.now() });
    renderQuizTop();
    $('#grade-row').style.display = 'flex';
    $('#quiz-next').style.display = 'inline-flex';
    autoGrade(question, correct);
  }

  function autoGrade(question, correct) {
    var card = state.cards.filter(function (c) { return c.id === question.id; })[0];
    if (!card) return;
    var g = correct ? 'good' : 'again';
    var graded = C.grade(card, g);
    var i = state.cards.indexOf(card);
    state.cards[i] = graded;
    save();
    refreshMeta();
    if (window.Deck3D) window.Deck3D.burst();
  }

  function manualGrade(g) {
    var q = state.quiz;
    if (!q) return;
    var question = q.questions[q.index];
    var card = state.cards.filter(function (c) { return c.id === question.id; })[0];
    if (card) {
      state.cards[state.cards.indexOf(card)] = C.grade(card, g);
      save();
      refreshMeta();
      if (window.Deck3D) window.Deck3D.burst();
    }
    nextQuestion();
  }

  function nextQuestion() {
    var q = state.quiz;
    if (!q) return;
    q.index++;
    if (q.index >= q.questions.length) finishQuiz();
    else renderQuestion();
  }

  function finishQuiz() {
    var q = state.quiz;
    if (!q) return;
    var total = q.questions.length;
    var pct = total ? Math.round((q.score / total) * 100) : 0;
    var mins = Math.max(1, Math.round((Date.now() - q.startedAt) / 60000));
    state.sessions.push({ id: C.uid('s'), mode: 'quiz', minutes: mins, endedAt: Date.now(), cards: total });
    save();
    $('#quiz-live').style.display = 'none';
    var res = $('#quiz-result');
    res.style.display = 'block';
    res.innerHTML = '<div class="result-card">' +
      '<div class="result-score">' + pct + '%</div>' +
      '<div class="result-label">' + (pct >= 80 ? 'locked in' : pct >= 50 ? 'getting there' : 'run it again') + '</div>' +
      '<div class="result-grid">' +
        '<div><b>' + q.score + '/' + total + '</b><span>correct</span></div>' +
        '<div><b>' + q.best + '</b><span>best streak</span></div>' +
        '<div><b>' + mins + 'm</b><span>time</span></div>' +
      '</div>' +
      '<div class="row" style="justify-content:center">' +
        '<button class="btn btn-primary magnetic" id="again-quiz">Study again</button>' +
        '<button class="btn btn-ghost" id="to-progress">See progress</button>' +
      '</div></div>';
    var again = $('#again-quiz');
    if (again) again.addEventListener('click', function () { startQuiz(); });
    var tp = $('#to-progress');
    if (tp) tp.addEventListener('click', function () { setView('progress'); });
    M.initMagnets();
    refreshMeta();
  }

  /* ---------- wiring ---------- */
  function wire() {
    $$('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        setView(tab.id.replace('tab-', ''));
      });
    });

    $('#build-cards').addEventListener('click', function () {
      var text = $('#notes').value.trim();
      if (!text) { toast('Paste some notes first'); return; }
      var pick = document.getElementById('card-count');
      buildFromNotes(text, { count: pick ? parseInt(pick.value, 10) || 12 : 12 });
    });

    $('#sample-notes').addEventListener('click', function () {
      $('#notes').value = SAMPLE_NOTES;
      toast('Sample notes loaded');
    });

    $('#clear-deck').addEventListener('click', function () {
      if (!state.cards.length) { toast('Deck is already empty'); return; }
      state.cards = [];
      save();
      renderDeck();
      if (window.SynapseViews && window.SynapseViews.renderProgress) window.SynapseViews.renderProgress();
      toast('Deck cleared');
    });

    $('#study-now').addEventListener('click', function () { startQuiz(); });
    $('#quiz-restart').addEventListener('click', function () { startQuiz(); });
    $('#quiz-skip').addEventListener('click', function () { nextQuestion(); });
    $('#quiz-next').addEventListener('click', function () { nextQuestion(); });
    $('#submit-typed').addEventListener('click', answerTyped);
    $('#typed-answer').addEventListener('keydown', function (e) { if (e.key === 'Enter') answerTyped(); });

    $('#q-options').addEventListener('click', function (e) {
      var btn = e.target.closest('.option');
      if (btn) answerChoice(btn);
    });

    $$('#grade-row .grade').forEach(function (b) {
      b.addEventListener('click', function () { manualGrade(b.getAttribute('data-grade')); });
    });

    document.addEventListener('keydown', function (e) {
      if (state.view !== 'quiz' || !state.quiz) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      var q = state.quiz;
      if (!q.answered && /^[1-4]$/.test(e.key)) {
        var opts = $$('#q-options .option');
        var idx = parseInt(e.key, 10) - 1;
        if (opts[idx]) answerChoice(opts[idx]);
      } else if (q.answered && e.key === 'Enter') {
        nextQuestion();
      } else if (q.answered && (e.key === ' ' || e.key === 'Spacebar')) {
        e.preventDefault();
        manualGrade('good');
      }
    });
  }

  window.SynapseApp = {
    state: state, load: load, save: save, seed: seed, setView: setView,
    renderDeck: renderDeck, refreshMeta: refreshMeta, buildFromNotes: buildFromNotes,
    startQuiz: startQuiz, renderQuizTop: renderQuizTop, wire: wire, toast: toast,
    status: status, minutesToday: minutesToday, $: $, $$: $$, esc: esc,
    SAMPLE_NOTES: SAMPLE_NOTES, STORE_KEY: STORE_KEY
  };
})();
