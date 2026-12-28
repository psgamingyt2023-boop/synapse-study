/* Synapse — the plan view: a timetable you can edit, a checklist that remembers its ticks,
 * study tips that depend on the subjects in your timetable, exam advice and a quote.
 *
 * Everything lives in state.settings.plan, so the existing save() keeps it and a reload
 * brings it back. Nothing here touches the notes, the cards, the deck or the explain box;
 * it only reads the deck's subject names to pick which tips to show. */
(function () {
  'use strict';

  var A = window.SynapseApp;
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var MINUTES = [25, 45, 60, 90];
  var editing = '';

  /* ---------------- storage ---------------- */
  function plan() {
    var s = A.state.settings;
    if (!s.plan || typeof s.plan !== 'object') s.plan = {};
    var p = s.plan;
    if (!Array.isArray(p.slots)) p.slots = [];
    if (!Array.isArray(p.tasks)) p.tasks = [];
    if (typeof p.quoteDay !== 'string') p.quoteDay = '';
    if (typeof p.quoteIdx !== 'number') p.quoteIdx = 0;
    if (typeof p.tipPage !== 'number') p.tipPage = 0;
    return p;
  }

  function dayKey(d) {
    var t = d || new Date();
    return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
  }

  function dayIndex() {
    var now = new Date();
    var start = new Date(now.getFullYear(), 0, 0);
    return Math.floor((now - start) / 86400000);
  }

  function uid() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  function mins(v) {
    var h = Math.floor(v / 60), m = v % 60;
    return h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + 'm';
  }

  /* ---------------- content ----------------
   * Tips are grouped by what a subject asks of you, not by subject name, so a timetable
   * that says "Biology" or "生物" still gets the science advice. Each family carries real
   * method, not encouragement. */
  var FAMILIES = {
    science: {
      match: /bio|chem|phys|science|anat|geo|env|psych|neuro|med|pharm/i,
      label: 'science',
      tips: [
        'Draw the process from memory on blank paper before you reread it. The gaps you cannot fill are the only pages worth reopening.',
        'Turn every diagram into a question: cover the labels, say what each part does, then check. Recognising a labelled diagram is not the same as being able to produce it.',
        'Write each mechanism as a chain of cause and effect in one line (A causes B, B causes C). If a link is missing you will lose marks on explanation questions, not on recall.',
        'For calculations, solve the same problem twice: once with the formula in front of you, once from a blank page. The second pass is the one that counts.'
      ]
    },
    maths: {
      match: /math|algebra|calculus|statistic|phys|economic|account|geometry|trig/i,
      label: 'maths',
      tips: [
        'Do one worked example with the solution open, then two with it closed. Reading a solution feels like learning and is not.',
        'Keep an error sheet: every mistake, one line on what went wrong (sign, unit, misread question). Reread the sheet before a test, not the textbook.',
        'Before starting a problem, write what is given and what is asked. Half of lost marks come from answering a slightly different question.',
        'Practise under time in blocks of five questions. Fluency comes from the clock, not from doing more questions slowly.'
      ]
    },
    language: {
      match: /english|hindi|language|literature|french|spanish|sanskrit|writing|essay|comprehension/i,
      tips: [
        'Read the passage once for meaning, then again with the questions in hand. Answering while reading the first time makes you hunt and lose the argument.',
        'For essays, write the thesis and the three topic sentences before the first paragraph. If they do not connect, the essay will not either.',
        'Keep a page of your own repeated errors (spelling, tense, agreement). Correcting the same mistake five times beats five new exercises.',
        'Say your answer out loud before writing it. Spoken sentences expose the ones that only looked complete on paper.'
      ]
    },
    humanities: {
      match: /history|geograph|civic|politic|sociolog|philosoph|art|music|business|commerce/i,
      tips: [
        'Build a timeline of dates and causes in one column, consequences in another. Exams ask for links between them, not for the list.',
        'For every event, be able to say why it happened, who it affected and what changed. Three sentences per event is enough to answer most questions.',
        'Use past paper questions to find the vocabulary your examiner expects, then reuse it in your own answers.',
        'Compare two causes side by side and decide which mattered more. Judgement questions reward a defended position, not a list.'
      ]
    },
    other: {
      match: /.*/,
      label: 'general',
      tips: [
        'Split each topic into what you must recall, what you must explain and what you must do. Study them differently: recall by testing, explanation by teaching, doing by practising.',
        'Study in blocks of 25 minutes with a two-minute break, and write down where you stopped. Restarting is easier from a written marker.',
        'Teach the topic to an empty room for two minutes. The place you go quiet is the place you do not know.',
        'Space the same topic over three days instead of three hours. The forgetting between sessions is what makes it stick.'
      ]
    }
  };

  var EXAM_TIPS = [
    'Read the whole paper for two minutes before writing. Mark the questions you can do, do those first, and come back with time in hand.',
    'Divide the time by the marks, not by the questions. A 10-mark question deserves twice the minutes of a 5-mark one.',
    'Start each long answer with the conclusion, then justify it. Examiners mark the first two lines hardest.',
    'Leave a line between points. It makes your answer easier to mark and easier for you to add a point later.',
    'If you run out of time, write the structure of the remaining answer (headings and key terms). Structure earns part marks; a blank page earns none.',
    'Keep the last ten minutes for checking units, signs, dates and names. That is where quiet marks are lost.',
    'Practise at least one full paper under exam conditions, at the same time of day as the real exam.',
    'Bring the error sheet, not the whole textbook, to the last revision session. You are revising mistakes now, not the syllabus.',
    'If a question is unfamiliar, write what it is related to. Partial knowledge applied beats a blank answer.',
    'Sleep the night before instead of revising past midnight. A tired brain loses more marks than an unread page.',
    'Write the formula or definition you are most likely to forget in the margin the moment the paper starts.',
    'Answer in the language the paper asks for, even if you think in another. Translating under pressure costs accuracy.'
  ];

  var QUOTES = [
    ['We are what we repeatedly do. Excellence, then, is not an act but a habit.', 'Will Durant'],
    ['It is not that I am so smart, it is just that I stay with problems longer.', 'Albert Einstein'],
    ['The expert in anything was once a beginner.', 'Helen Hayes'],
    ['You do not rise to the level of your goals. You fall to the level of your systems.', 'James Clear'],
    ['The mind is not a vessel to be filled, but a fire to be kindled.', 'Plutarch'],
    ['Little by little, one travels far.', 'J. R. R. Tolkien'],
    ['The best way to learn is to teach.', 'Frank Oppenheimer'],
    ['Discipline is choosing between what you want now and what you want most.', 'Abraham Lincoln'],
    ['A year from now you may wish you had started today.', 'Karen Lamb'],
    ['Concentrate all your thoughts upon the work at hand. The sun rays do not burn until brought to a focus.', 'Alexander Graham Bell'],
    ['Success is the sum of small efforts repeated day in and day out.', 'Robert Collier'],
    ['Study while others are sleeping; work while others are loafing.', 'William A. Ward'],
    ['Knowledge is of no value unless you put it into practice.', 'Anton Chekhov'],
    ['The secret of getting ahead is getting started.', 'Mark Twain'],
    ['Nothing in life is to be feared, it is only to be understood.', 'Marie Curie'],
    ['The more that you read, the more things you will know.', 'Dr. Seuss'],
    ['Energy and persistence conquer all things.', 'Benjamin Franklin'],
    ['Do not wait to strike till the iron is hot; make it hot by striking.', 'William Butler Yeats']
  ];

  function familyOf(subject) {
    var s = String(subject || '');
    var keys = Object.keys(FAMILIES);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === 'other') continue;
      if (FAMILIES[keys[i]].match.test(s)) return FAMILIES[keys[i]];
    }
    return FAMILIES.other;
  }

  function subjects() {
    var p = plan(), seen = {}, out = [];
    p.slots.forEach(function (s) {
      var name = String(s.subject || '').trim();
      if (!name) return;
      var k = name.toLowerCase();
      if (seen[k]) return;
      seen[k] = 1;
      out.push(name);
    });
    return out;
  }

  /* ---------------- timetable ---------------- */
  function renderTimetable(host) {
    var p = plan();
    var byDay = {};
    DAYS.forEach(function (_, i) { byDay[i] = []; });
    p.slots.forEach(function (s) { (byDay[s.day] || (byDay[s.day] = [])).push(s); });
    Object.keys(byDay).forEach(function (d) {
      byDay[d].sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
    });

    var html = '';
    DAYS.forEach(function (name, i) {
      var list = byDay[i] || [];
      var total = list.reduce(function (n, s) { return n + (parseInt(s.minutes, 10) || 0); }, 0);
      html += '<div class="tt-day">' +
        '<div class="tt-day-head"><b>' + name + '</b><span>' + (list.length ? mins(total) + ' planned' : 'free') + '</span></div>';
      if (!list.length) html += '<p class="tt-empty">Nothing planned.</p>';
      list.forEach(function (s) {
        html += '<div class="tt-slot">' +
          '<span class="tt-time">' + A.esc(s.start || '') + '</span>' +
          '<span class="tt-subject">' + A.esc(s.subject || '') + '</span>' +
          '<span class="tt-len">' + mins(parseInt(s.minutes, 10) || 0) + '</span>' +
          '<button class="tt-btn" data-tt-edit="' + A.esc(s.id) + '" title="Edit">edit</button>' +
          '<button class="tt-btn tt-del" data-tt-del="' + A.esc(s.id) + '" title="Remove">×</button>' +
          '</div>';
      });
      html += '</div>';
    });
    host.innerHTML = html;
  }

  function renderTimetableForm() {
    var sel = document.getElementById('tt-day');
    if (!sel || sel.options.length) return;
    sel.innerHTML = DAYS.map(function (d, i) { return '<option value="' + i + '">' + d + '</option>'; }).join('');
    sel.value = String((new Date().getDay() + 6) % 7);
    var len = document.getElementById('tt-len');
    if (len) len.innerHTML = MINUTES.map(function (m) { return '<option value="' + m + '">' + mins(m) + '</option>'; }).join('');
    var time = document.getElementById('tt-start');
    if (time && !time.value) {
      var h = new Date().getHours();
      time.value = ('0' + Math.min(21, Math.max(6, h + 1))).slice(-2) + ':00';
    }
  }

  function addOrSaveSlot() {
    var p = plan();
    var subjectEl = document.getElementById('tt-subject');
    var subject = (subjectEl && subjectEl.value || '').trim();
    if (!subject) { A.toast('Give the slot a subject first'); if (subjectEl) subjectEl.focus(); return; }
    var slot = {
      id: editing || uid(),
      day: parseInt((document.getElementById('tt-day') || {}).value, 10) || 0,
      start: (document.getElementById('tt-start') || {}).value || '18:00',
      minutes: parseInt((document.getElementById('tt-len') || {}).value, 10) || 45,
      subject: subject
    };
    if (editing) {
      p.slots = p.slots.filter(function (s) { return s.id !== editing; });
      editing = '';
    }
    p.slots.push(slot);
    subjectEl.value = '';
    var btn = document.getElementById('tt-add');
    if (btn) btn.textContent = 'Add slot';
    A.save();
    render();
    A.toast(editing ? 'Slot updated' : 'Slot added');
  }

  /* ---------------- checklist ---------------- */
  function todayTasks() {
    var p = plan();
    var today = dayKey();
    /* today's tasks, plus anything still unticked from an earlier day: a task does not
     * disappear because the clock passed midnight, it just shows as carried over */
    return p.tasks.filter(function (t) { return t.day === today || !t.done; });
  }

  function renderChecklist(host) {
    var list = todayTasks();
    var done = list.filter(function (t) { return t.done; }).length;
    var html = '<div class="ck-head"><span>' + done + ' of ' + list.length + ' done today</span>' +
      (list.length ? '<button class="tt-btn" id="ck-clear">Clear done</button>' : '') + '</div>';
    if (!list.length) html += '<p class="tt-empty">No tasks yet. Add the first one below.</p>';
    list.forEach(function (t) {
      var carried = t.day !== dayKey() && !t.done;
      html += '<label class="ck-row' + (t.done ? ' done' : '') + '">' +
        '<input type="checkbox" data-ck="' + A.esc(t.id) + '"' + (t.done ? ' checked' : '') + ' />' +
        '<span class="ck-text">' + A.esc(t.text) + '</span>' +
        (carried ? '<span class="ck-tag">carried over</span>' : '') +
        '<button class="tt-btn tt-del" data-ck-del="' + A.esc(t.id) + '" title="Remove">×</button>' +
        '</label>';
    });
    host.innerHTML = html;
  }

  function addTask() {
    var el = document.getElementById('ck-new');
    var text = (el && el.value || '').trim();
    if (!text) { A.toast('Type the task first'); if (el) el.focus(); return; }
    var p = plan();
    p.tasks.push({ id: uid(), text: text, done: false, day: dayKey(), at: Date.now() });
    el.value = '';
    A.save();
    render();
  }

  /* ---------------- tips, exam advice, quotes ---------------- */
  function renderTips(host) {
    var subs = subjects();
    var day = dayIndex();
    var html = '';
    if (!subs.length) {
      html = '<p class="tt-empty">Add subjects to your timetable and this fills with tips for each one.</p>' +
        '<div class="tip-card"><b>' + A.esc('Before you plan') + '</b><p>' + A.esc(FAMILIES.other.tips[day % FAMILIES.other.tips.length]) + '</p></div>';
      host.innerHTML = html;
      return;
    }
    subs.slice(0, 4).forEach(function (subject, i) {
      var fam = familyOf(subject);
      var first = fam.tips[(day + i) % fam.tips.length];
      var second = fam.tips[(day + i + 1) % fam.tips.length];
      html += '<div class="tip-card"><b>' + A.esc(subject) + '</b>' +
        '<p>' + A.esc(first) + '</p><p class="tip-2">' + A.esc(second) + '</p>' +
        '<span class="ck-tag">' + A.esc(fam.label) + ' advice</span></div>';
    });
    host.innerHTML = html;
  }

  function renderExam(host) {
    var p = plan();
    var day = dayIndex() + p.tipPage;
    var out = [];
    for (var i = 0; i < 3; i++) out.push(EXAM_TIPS[(day + i * 4) % EXAM_TIPS.length]);
    host.innerHTML = out.map(function (t, i) {
      return '<div class="tip-card"><b>' + (i + 1) + '</b><p>' + A.esc(t) + '</p></div>';
    }).join('');
  }

  function renderQuote(host) {
    var p = plan();
    var day = dayKey();
    if (p.quoteDay !== day) { p.quoteDay = day; p.quoteIdx = dayIndex() % QUOTES.length; }
    var q = QUOTES[p.quoteIdx % QUOTES.length];
    host.innerHTML = '<blockquote class="quote">“' + A.esc(q[0]) + '”<cite>— ' + A.esc(q[1]) + '</cite></blockquote>' +
      '<button class="tt-btn" id="quote-next">Another quote</button>';
  }

  /* ---------------- render ---------------- */
  function render() {
    var tt = document.getElementById('tt-grid');
    if (tt) renderTimetable(tt);
    renderTimetableForm();
    var ck = document.getElementById('ck-list');
    if (ck) renderChecklist(ck);
    var tips = document.getElementById('tip-list');
    if (tips) renderTips(tips);
    var exam = document.getElementById('exam-list');
    if (exam) renderExam(exam);
    var quote = document.getElementById('quote-box');
    if (quote) renderQuote(quote);
    var badge = document.getElementById('tab-plan-badge');
    if (badge) {
      var n = todayTasks().filter(function (t) { return !t.done; }).length;
      badge.textContent = n ? String(n) : '0';
    }
  }

  function init() {
    var tab = document.getElementById('tab-plan');
    if (tab) tab.addEventListener('click', function () { setTimeout(render, 30); });
    var add = document.getElementById('tt-add');
    if (add) add.addEventListener('click', addOrSaveSlot);
    var ckAdd = document.getElementById('ck-add');
    if (ckAdd) ckAdd.addEventListener('click', addTask);
    var ckNew = document.getElementById('ck-new');
    if (ckNew) {
      ckNew.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); addTask(); }
      });
    }
    var view = document.getElementById('view-plan');
    if (view) {
      view.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.getAttribute) return;
        /* a remove button inside a <label> would also toggle the tick it sits next to, and
         * on a touch screen a finger hits both at once. Take the tap for the button only. */
        if (t.getAttribute('data-ck-del') || t.getAttribute('data-tt-del')) {
          e.preventDefault();
          e.stopPropagation();
        }
        var del = t.getAttribute('data-tt-del');
        var ed = t.getAttribute('data-tt-edit');
        var ckDel = t.getAttribute('data-ck-del');
        var p = plan();
        if (del) {
          p.slots = p.slots.filter(function (s) { return s.id !== del; });
          A.save(); render(); A.toast('Slot removed');
          return;
        }
        if (ed) {
          var slot = p.slots.filter(function (s) { return s.id === ed; })[0];
          if (!slot) return;
          document.getElementById('tt-subject').value = slot.subject || '';
          document.getElementById('tt-day').value = String(slot.day || 0);
          document.getElementById('tt-start').value = slot.start || '18:00';
          document.getElementById('tt-len').value = String(slot.minutes || 45);
          editing = slot.id;
          var btn = document.getElementById('tt-add');
          if (btn) btn.textContent = 'Save slot';
          document.getElementById('tt-subject').focus();
          return;
        }
        if (ckDel) {
          p.tasks = p.tasks.filter(function (x) { return x.id !== ckDel; });
          A.save(); render();
          return;
        }
        if (t.id === 'ck-clear') {
          p.tasks = p.tasks.filter(function (x) { return !x.done; });
          A.save(); render(); A.toast('Cleared the ticked tasks');
          return;
        }
        if (t.id === 'exam-more') {
          p.tipPage = (p.tipPage || 0) + 1;
          A.save();
          renderExam(document.getElementById('exam-list'));
          return;
        }
        if (t.id === 'quote-next') {
          p.quoteIdx = (p.quoteIdx + 1) % QUOTES.length;
          A.save(); renderQuote(document.getElementById('quote-box'));
          return;
        }
      });
      view.addEventListener('change', function (e) {
        var id = e.target && e.target.getAttribute && e.target.getAttribute('data-ck');
        if (!id) return;
        var p = plan();
        p.tasks.forEach(function (x) { if (x.id === id) { x.done = !!e.target.checked; x.day = x.day || dayKey(); } });
        A.save();
        render();
      });
    }
    render();
  }

  window.SynapsePlan = { init: init, render: render };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
