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
    state.lastExtract = { considered: cards.considered || 0, sentences: cards.sentences || 0, kept: cards.length };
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

    wirePdf();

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


  /* ---------- pdf import ----------
   * The file is read in this tab and never leaves it: no upload, no server, no request
   * carrying the bytes. pdf.js is fetched from a pinned legacy build only after a file is
   * picked, so the page load is exactly as light as it was. The text that comes out goes
   * through buildFromNotes, which is the same extractor the paste path uses. */
  var PDF_VERSION = '3.11.174';
  var PDF_CDN = 'https://unpkg.com/pdfjs-dist@' + PDF_VERSION + '/legacy/build/';
  var PDF_MAX_PAGES = 40;   /* how much text we will rank in one go */
  var PDF_CHUNK = 4;        /* pages per yield, so a long book never freezes the tab */
  var pdfLibPromise = null;
  var pdfBusy = false;
  var pdfDoc = null;
  var pdfTotal = 0;
  /* the last imported document: its pages, its full text and the outline shown in the
   * notes panel, kept so the explain box can read all of it and the toggle can show it */
  var pdfPages = [];
  var pdfName = '';
  var pdfBefore = null;
  var pdfFullText = '';
  var pdfOutline = null;

  /* ---------- imported documents, kept across a reload ----------
   * A chapter is megabytes, so these go to IndexedDB rather than localStorage. Each one
   * is stored whole (every page, its text) so the explain box can read a line from page
   * 40 after a reload, and so more than one document can be chosen between. */
  var DB_NAME = 'synapse-docs', DB_STORE = 'docs';
  var pdfDocs = [];
  var pdfActiveId = '';

  function openDocDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no indexeddb')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('db')); };
    });
  }

  function docsTx(mode, run) {
    return openDocDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, mode);
        var store = tx.objectStore(DB_STORE);
        var out = run(store);
        tx.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        tx.onerror = function () { reject(tx.error || new Error('tx')); };
      });
    });
  }

  function saveDoc(doc) {
    return docsTx('readwrite', function (store) { return store.put(doc); }).catch(function () {});
  }

  function loadDocs() {
    return docsTx('readonly', function (store) { return store.getAll(); })
      .then(function (rows) {
        pdfDocs = (rows || []).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
        return pdfDocs;
      })
      .catch(function () { return []; });
  }

  function activeDoc() {
    for (var i = 0; i < pdfDocs.length; i++) if (pdfDocs[i].id === pdfActiveId) return pdfDocs[i];
    return pdfDocs[0] || null;
  }

  function useDoc(doc) {
    if (!doc) return;
    pdfActiveId = doc.id;
    pdfName = doc.name || '';
    pdfPages = doc.pages || [];
    pdfFullText = doc.text || '';
    pdfOutline = doc.outline || null;
    var pick = document.getElementById('pdf-docs');
    if (pick) pick.value = doc.id;
  }

  function renderDocPicker() {
    var pick = document.getElementById('pdf-docs');
    var row = document.getElementById('pdf-docs-row');
    if (!pick || !row) return;
    if (pdfDocs.length < 2) { row.style.display = 'none'; pick.innerHTML = ''; return; }
    pick.innerHTML = pdfDocs.map(function (d) {
      return '<option value="' + esc(d.id) + '">' + esc(d.name || 'document') + ' · ' + (d.pages || []).length + ' pages</option>';
    }).join('');
    pick.value = pdfActiveId || (pdfDocs[0] && pdfDocs[0].id) || '';
    row.style.display = 'flex';
  }

  function pdfStatus(text) {
    var el = document.getElementById('pdf-status');
    if (!el) return;
    el.textContent = text || '';
    /* a small fade as the line changes, so progress reads as progress */
    if (el.classList) {
      el.classList.remove('flash');
      void el.offsetWidth;
      el.classList.add('flash');
    }
  }

  function loadPdfJs() {
    if (pdfLibPromise) return pdfLibPromise;
    pdfLibPromise = new Promise(function (resolve, reject) {
      var tag = document.createElement('script');
      tag.src = PDF_CDN + 'pdf.min.js';
      tag.async = true;
      tag.onload = function () {
        if (!window.pdfjsLib) { reject(new Error('library')); return; }
        var lib = window.pdfjsLib;
        try { lib.GlobalWorkerOptions.workerSrc = PDF_CDN + 'pdf.worker.min.js'; } catch (e) {}
        /* a worker cannot be started from another origin, so pull the same worker file down
           once and hand pdf.js a blob URL: parsing then happens off the main thread instead
           of stalling the page. If that fetch fails, pdf.js falls back on its own. */
        fetch(PDF_CDN + 'pdf.worker.min.js')
          .then(function (r) { if (!r.ok) throw new Error('worker'); return r.text(); })
          .then(function (src) {
            lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
          })
          .catch(function () {})
          .then(function () { resolve(lib); });
      };
      tag.onerror = function () { reject(new Error('network')); };
      document.head.appendChild(tag);
    });
    return pdfLibPromise;
  }

  /* read a page range a few pages at a time, yielding between batches */
  function readPdfPages(doc, from, to, onPage) {
    var out = [], at = from;
    function batch() {
      if (at > to) return Promise.resolve(out);
      var end = Math.min(to, at + PDF_CHUNK - 1);
      var chain = Promise.resolve();
      for (var n = at; n <= end; n++) {
        (function (pageNo) {
          chain = chain.then(function () {
            return doc.getPage(pageNo).then(function (page) {
              return page.getTextContent().then(function (tc) {
                /* keep the line breaks pdf.js reports, so paragraphs stay apart and a
                 * numbered section heading does not run into the sentence after it */
                var raw = tc.items.map(function (it) { return it.str + (it.hasEOL ? '\n' : ' '); }).join('');
                var line = raw.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
                out.push(line);
                if (onPage) onPage(pageNo);
              });
            });
          });
        })(n);
      }
      return chain.then(function () {
        at = end + 1;
        return new Promise(function (r) { setTimeout(r, 0); }).then(batch);   /* let the page breathe */
      });
    }
    return batch();
  }

  function finishPdf(pageList, text, total, capped) {
    var countEl = document.getElementById('card-count');
    var want = countEl ? parseInt(countEl.value, 10) || 12 : 12;
    var pages = pageList.length;
    var letters = (text.match(/[A-Za-z]/g) || []).length;
    if (!text || letters < 25 * Math.max(1, pages)) {
      pdfStatus('This file is images, there is no text inside it to read. Paste or type the text instead.');
      return 0;
    }
    /* The notes panel gets an outline of the document, not the document. The full text is
     * kept so nothing is lost: the toggle under the picker shows it, and the explain box
     * reads both. */
    var Core = window.StudyCore;
    var outline = Core && Core.outlineFromPages ? Core.outlineFromPages(pageList, { sections: 6, bullets: 4 }) : null;
    var notesText = outline && outline.kept ? Core.outlineText(outline) : text;
    pdfFullText = text;
    pdfPages = pageList;
    pdfOutline = outline;
    var notes = document.getElementById('notes');
    if (notes) notes.value = notesText;
    var full = document.getElementById('pdf-full');
    var fullRow = document.getElementById('pdf-full-row');
    var fullBox = document.getElementById('pdf-full-text');
    if (full) full.hidden = !outline || !outline.kept;
    if (fullRow) fullRow.style.display = outline && outline.kept ? 'flex' : 'none';
    if (full) full.textContent = 'Show full text';
    if (fullBox) { fullBox.hidden = true; fullBox.textContent = ''; }
    /* the deck has to be the new document's: cards left over from the last import read
     * as if this file produced them. Replace, say so, and keep the old deck one tap away. */
    pdfBefore = state.cards.slice();
    state.cards = [];
    /* cards come from the outline's points, never from its headings: a heading is a
     * label, and a card whose front is "Photosynthesis" tests nothing */
    var cardText = outline && outline.kept
      ? outline.sections.reduce(function (acc, sec) {
          return acc.concat(sec.bullets.map(function (b) { return b.text; }));
        }, []).join('\n')
      : text;
    var added = buildFromNotes(cardText, { count: want, silent: true });
    var st = state.lastExtract || { considered: 0, kept: 0 };
    if (!added) {
      pdfStatus('Read ' + pages + ' of ' + total + ' pages but nothing worth keeping came out of them. Try another range.');
      return 0;
    }
    pdfStatus('Read ' + pages + ' of ' + total + ' page' + (total === 1 ? '' : 's') + (capped ? ' (first ' + PDF_MAX_PAGES + ' only)' : '') +
      (outline && outline.kept ? ' · outline of ' + outline.sections.length + ' sections, ' + outline.kept + ' points' : '') +
      ' · scored ' + st.considered + ' sentence' + (st.considered === 1 ? '' : 's') +
      ' · replaced your deck with ' + added + ' card' + (added === 1 ? '' : 's') +
      (pdfName ? ' from ' + pdfName : '') +
      (outline && outline.kept && added < Math.min(want, outline.kept)
        ? ' (the outline has ' + outline.kept + ' points and ' + added + ' cards came out of them)'
        : '') + '.');
    var undo = document.getElementById('pdf-undo');
    if (undo) undo.hidden = !(pdfBefore && pdfBefore.length);
    /* keep the document itself, so a reload does not lose it and the explain box can
     * still quote page 40 */
    var doc = {
      id: 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      name: pdfName || 'document',
      at: Date.now(),
      pages: pageList,
      text: text,
      outline: outline
    };
    pdfDocs.unshift(doc);
    useDoc(doc);
    renderDocPicker();
    saveDoc(doc);
    return added;
  }

  function readRange(from, to) {
    if (!pdfDoc || pdfBusy) return;
    var capped = false;
    if (to - from + 1 > PDF_MAX_PAGES) { to = from + PDF_MAX_PAGES - 1; capped = true; }
    pdfBusy = true;
    pdfStatus('Reading page ' + from + ' of ' + to + '…');
    readPdfPages(pdfDoc, from, to, function (n) {
      pdfStatus('Reading page ' + n + ' of ' + to + '…');
    }).then(function (lines) {
      pdfBusy = false;
      finishPdf(lines.map(function (t, i) { return { page: from + i, text: t }; }), lines.join('\n\n'), pdfTotal, capped);
    }).catch(function () {
      pdfBusy = false;
      pdfStatus('That PDF could not be read. Paste the text instead.');
    });
  }

  function openPdf(file) {
    if (!file || pdfBusy) return;
    var name = file.name || 'file';
    pdfName = name;
    if (!/\.pdf$/i.test(name) && file.type !== 'application/pdf') {
      pdfStatus('That is not a PDF. Pick a .pdf file, or paste the text instead.');
      return;
    }
    pdfBusy = true;
    pdfStatus('Opening ' + name + '…');
    var reader = new FileReader();
    reader.onerror = function () {
      pdfBusy = false;
      pdfStatus('That file could not be read. Paste the text instead.');
    };
    reader.onload = function () {
      var bytes = new Uint8Array(reader.result);
      loadPdfJs().then(function (lib) {
        return lib.getDocument({ data: bytes, isEvalSupported: false }).promise;
      }).then(function (doc) {
        if (pdfDoc) { try { pdfDoc.destroy(); } catch (e) {} }
        pdfDoc = doc;
        pdfTotal = doc.numPages;
        var row = document.getElementById('pdf-range');
        var fromEl = document.getElementById('pdf-from');
        var toEl = document.getElementById('pdf-to');
        pdfBusy = false;
        if (pdfTotal <= PDF_MAX_PAGES) {
          if (row) row.style.display = 'none';
          readRange(1, pdfTotal);
          return;
        }
        if (fromEl) fromEl.value = '1';
        if (toEl) { toEl.value = String(PDF_MAX_PAGES); toEl.max = String(pdfTotal); }
        if (row) row.style.display = 'flex';
        pdfStatus('This file has ' + pdfTotal + ' pages. Pick a range of up to ' + PDF_MAX_PAGES + ', then press Read pages.');
      }).catch(function () {
        pdfBusy = false;
        pdfStatus('The PDF reader could not be loaded, so this file was not read. Check the connection, or paste the text instead.');
      });
    };
    reader.readAsArrayBuffer(file);
  }

  function wirePdf() {
    var pick = document.getElementById('pdf-pick');
    var input = document.getElementById('pdf-file');
    var panel = document.getElementById('view-deck');
    if (!pick || !input || !panel) return;
    pick.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      input.value = '';
      openPdf(file);
    });
    var pickDocs = document.getElementById('pdf-docs');
    if (pickDocs) {
      pickDocs.addEventListener('change', function () {
        var want = pickDocs.value;
        for (var i = 0; i < pdfDocs.length; i++) if (pdfDocs[i].id === want) { useDoc(pdfDocs[i]); toast('Reading ' + pdfDocs[i].name); return; }
      });
    }
    loadDocs().then(function (rows) {
      if (rows && rows.length) { useDoc(rows[0]); }
      renderDocPicker();
    });
    var undoBtn = document.getElementById('pdf-undo');
    if (undoBtn) {
      undoBtn.addEventListener('click', function () {
        if (!pdfBefore) return;
        state.cards = pdfBefore;
        pdfBefore = null;
        save();
        renderDeck();
        undoBtn.hidden = true;
        toast('Your previous deck is back');
      });
    }
    var fullBtn = document.getElementById('pdf-full');
    if (fullBtn) {
      fullBtn.addEventListener('click', function () {
        var box = document.getElementById('pdf-full-text');
        if (!box) return;
        var showing = !box.hidden;
        box.hidden = showing;
        if (!showing) box.textContent = pdfFullText || '';
        fullBtn.textContent = showing ? 'Show full text' : 'Hide full text';
      });
    }
    var readBtn = document.getElementById('pdf-read');
    if (readBtn) {
      readBtn.addEventListener('click', function () {
        var total = pdfTotal || 1;
        var fromEl = document.getElementById('pdf-from');
        var toEl = document.getElementById('pdf-to');
        var from = Math.max(1, Math.min(total, parseInt(fromEl && fromEl.value, 10) || 1));
        var to = Math.max(from, Math.min(total, parseInt(toEl && toEl.value, 10) || from));
        readRange(from, to);
      });
    }
    ['dragenter', 'dragover'].forEach(function (evt) {
      panel.addEventListener(evt, function (e) {
        e.preventDefault();
        panel.classList.add('pdf-drop');
      });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      panel.addEventListener(evt, function (e) {
        e.preventDefault();
        panel.classList.remove('pdf-drop');
      });
    });
    panel.addEventListener('drop', function (e) {
      var dt = e.dataTransfer;
      var file = dt && dt.files && dt.files[0];
      if (file) openPdf(file);
    });
  }

  /* ?perf=1 adds a small frame-rate readout so a real machine can be measured.
   * With the flag absent nothing is created and no frame loop runs. */
  if (/(?:^|[?&])perf=1(?:&|$)/.test(location.search)) {
    var perfBox = document.createElement('div');
    perfBox.id = 'perf-readout';
    perfBox.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;pointer-events:none;' +
      'font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;color:#c8ff6a;background:rgba(6,10,4,.78);' +
      'border:1px solid rgba(200,255,106,.35);border-radius:8px;padding:6px 10px;white-space:pre';
    document.body.appendChild(perfBox);
    (function () {
      var frames = 0, secStart = performance.now(), last = secStart, worst = 0, recent = [];
      function tick(now) {
        var d = now - last; last = now; frames++;
        if (d > worst) worst = d;
        if (now - secStart >= 1000) {
          var fps = Math.round(frames * 1000 / (now - secStart));
          recent.push(worst);
          if (recent.length > 10) recent.shift();
          var w = 0;
          for (var i = 0; i < recent.length; i++) if (recent[i] > w) w = recent[i];
          perfBox.textContent = 'fps ' + fps + '  worst ' + Math.round(w) + ' ms';
          frames = 0; worst = 0; secStart = now;
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    })();
  }

  window.SynapseApp = {
    state: state, load: load, save: save, seed: seed, setView: setView,
    renderDeck: renderDeck, refreshMeta: refreshMeta, buildFromNotes: buildFromNotes,
    startQuiz: startQuiz, renderQuizTop: renderQuizTop, wire: wire, toast: toast,
    status: status, minutesToday: minutesToday, $: $, $$: $$, esc: esc,
    SAMPLE_NOTES: SAMPLE_NOTES, STORE_KEY: STORE_KEY, openPdf: openPdf,
    /* the last imported document, for the explain box: its pages carry the page numbers
     * so an answer can say which page a line came from */
    pdfDoc: function () {
      var d = activeDoc();
      if (d) return { id: d.id, name: d.name, pages: d.pages, text: d.text, outline: d.outline };
      return { name: pdfName, pages: pdfPages, text: pdfFullText, outline: pdfOutline };
    }
  };
})();
