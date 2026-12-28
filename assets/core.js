/* Synapse — study core logic. No DOM, no network. Runs in browser and Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StudyCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY = 86400000;
  var MIN = 60000;

  function uid(p) {
    return (p || 'c') + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  }

  function clean(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  var STOP = {};
  ('the a an of to in on for and or but is are was were be been being with as by at from that this these those it its into than then so such not no can could may might will would should do does did have has had if when while about which who whom whose what how why where also very more most some any each other than both there here they them their his her our your my we you he she').split(' ').forEach(function (w) { STOP[w] = 1; });

  /* ---------- note parsing ---------- */

  function splitSentences(text) {
    var out = [];
    String(text || '').replace(/\r\n?/g, '\n').split(/\n+/).forEach(function (raw) {
      var line = raw.replace(/^\s*(?:[-*\u2022\u00b7\u2013]|\d+[.)])\s*/, '').trim();
      if (!line) return;
      var buf = '', i, ch, m, prev, abbrev;
      for (i = 0; i < line.length; i++) {
        ch = line[i];
        buf += ch;
        if (ch === '.' || ch === '!' || ch === '?') {
          m = /^\s+([A-Z0-9"'\u201c(])/.exec(line.slice(i + 1));
          prev = (buf.match(/([A-Za-z.]+)\.$/) || [])[1] || '';
          abbrev = /^(mr|mrs|ms|dr|prof|e\.g|i\.e|etc|vs|fig|approx|no|st)$/i.test(prev);
          if (m && !abbrev) {
            out.push(buf.trim());
            buf = '';
            i += m[0].length - 1;
          }
        }
      }
      if (buf.trim()) out.push(buf.trim());
    });
    return out.filter(Boolean);
  }

  var DEF_VERB = /^(.{2,90}?)\s+(?:is|are|was|were|means|refers to|refer to|is defined as|are defined as|is called|are called|stands for)\s+(.{4,})$/i;

  function keyTerm(sentence) {
    var words = sentence.replace(/[^\w\s'-]/g, ' ').split(/\s+/).filter(Boolean);
    var best = null, bestLen = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (w.length < 5) continue;
      if (STOP[w.toLowerCase()]) continue;
      if (w.length > bestLen) { best = w; bestLen = w.length; }
    }
    return best;
  }

  function parseNotes(text, opts) {
    opts = opts || {};
    var max = opts.max || 80;
    var cards = [];
    var seen = {};

    function push(front, back, kind) {
      front = clean(front).replace(/[;,\s]+$/, '');
      back = clean(back);
      if (front.length < 2 || back.length < 2) return false;
      if (front.length > 200) front = front.slice(0, 197) + '\u2026';
      if (back.length > 420) back = back.slice(0, 417) + '\u2026';
      var k = (front + '|' + back).toLowerCase().replace(/[^a-z0-9|]/g, '');
      if (seen[k]) return false;
      seen[k] = 1;
      cards.push({ front: front, back: back, kind: kind || 'definition' });
      return true;
    }

    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var used = {};
    var i, line, m;

    /* 1. explicit Q/A pairs */
    for (i = 0; i < lines.length; i++) {
      line = lines[i].trim();
      var q = /^(?:q|question)\s*[:.)-]\s*(.+)$/i.exec(line);
      var a = /^(?:a|answer)\s*[:.)-]\s*(.+)$/i.exec(line);
      if (q) {
        var answer = null, j;
        for (j = i + 1; j < Math.min(i + 4, lines.length); j++) {
          var am = /^(?:a|answer)\s*[:.)-]\s*(.+)$/i.exec(lines[j].trim());
          if (am) { answer = am[1]; used[j] = 1; break; }
        }
        if (answer) { push(q[1], answer, 'qa'); used[i] = 1; }
        continue;
      }
      if (a) continue;
      /* question line followed by a plain answer line */
      if (/\?$/.test(line) && lines[i + 1] && !/\?$/.test(lines[i + 1].trim()) && lines[i + 1].trim().length > 3) {
        if (!/^(?:q|question|a|answer)\s*[:.)-]/i.test(lines[i + 1].trim())) {
          push(line, lines[i + 1].trim(), 'qa');
          used[i] = 1; used[i + 1] = 1;
        }
      }
    }

    /* 2. "term: meaning" and "term - meaning" on one line */
    for (i = 0; i < lines.length; i++) {
      if (used[i]) continue;
      line = lines[i].trim().replace(/^\s*(?:[-*\u2022\u00b7]|\d+[.)])\s*/, '');
      if (!line || line.length > 400) continue;
      if (cards.length >= max) break;
      m = /^([^:]{2,60}?)\s*:\s+(.{3,})$/.exec(line);
      if (m && m[1].split(' ').length <= 8) { push(m[1], m[2], 'definition'); used[i] = 1; continue; }
      m = /^([^:\u2013\u2014]{2,60}?)\s+[\u2013\u2014-]\s+(.{3,})$/.exec(line);
      if (m && m[1].split(' ').length <= 7 && !/[.!?]$/.test(m[1])) { push(m[1], m[2], 'definition'); used[i] = 1; continue; }
      m = /^([A-Z][\w\s'\/-]{1,40}?)\s*\(([^)]{4,})\)\s*$/.exec(line);
      if (m) { push(m[1], m[2], 'definition'); used[i] = 1; }
    }

    /* 3. sentences: "X is Y" definitions, otherwise cloze */
    var sentences = [];
    for (i = 0; i < lines.length; i++) {
      if (used[i]) continue;
      sentences = sentences.concat(splitSentences(lines[i]));
    }
    for (i = 0; i < sentences.length; i++) {
      if (cards.length >= max) break;
      var s = sentences[i];
      if (s.length < 12) continue;
      m = DEF_VERB.exec(s);
      if (m) {
        var term = m[1].replace(/^(the|a|an)\s+/i, '').trim();
        var meaning = m[2].trim();
        if (term.split(' ').length <= 8) { push(term, meaning, 'definition'); continue; }
      }
      var term2 = keyTerm(s);
      if (!term2) continue;
      var blanked = s.replace(new RegExp('\\b' + term2.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b'), '____');
      if (blanked.indexOf('____') === -1) continue;
      push('Fill the blank: ' + blanked, term2, 'cloze');
    }

    return cards;
  }

  /* ---------- spaced repetition (SM-2 flavoured) ---------- */

  function newCard(front, back, kind) {
    var now = Date.now();
    return {
      id: uid('card'), front: front, back: back, kind: kind || 'definition',
      created: now, ease: 2.5, interval: 0, due: now, reps: 0, lapses: 0,
      lastGrade: null, streak: 0, history: []
    };
  }

  var GRADES = { again: 0, hard: 3, good: 4, easy: 5 };

  function grade(card, g, now) {
    now = now || Date.now();
    if (!(g in GRADES)) g = 'good';
    var c = JSON.parse(JSON.stringify(card));
    var q = GRADES[g];
    c.reps = (c.reps || 0) + 1;
    c.lastGrade = g;
    if (g === 'again') {
      c.lapses = (c.lapses || 0) + 1;
      c.streak = 0;
      c.ease = Math.max(1.3, (c.ease || 2.5) - 0.2);
      c.interval = 0;
      c.due = now + 10 * MIN;
    } else {
      var ease = c.ease || 2.5;
      if (g === 'hard') {
        ease = Math.max(1.3, ease - 0.15);
        c.interval = c.interval > 0 ? Math.max(1, c.interval * 1.2) : 1;
        c.streak = Math.max(1, c.streak || 0);
      } else if (g === 'good') {
        c.interval = c.interval > 0 ? c.interval * ease : 1;
        c.streak = (c.streak || 0) + 1;
      } else {
        ease = Math.min(3.2, ease + 0.15);
        c.interval = c.interval > 0 ? c.interval * ease * 1.3 : 2;
        c.streak = (c.streak || 0) + 1;
      }
      c.ease = ease;
      c.interval = Math.min(365, Math.round(c.interval * 100) / 100);
      c.due = now + Math.round(c.interval * DAY);
    }
    c.history = (c.history || []).concat([{ t: now, g: g }]).slice(-40);
    return c;
  }

  function isMastered(card) {
    return (card.interval || 0) >= 21 && (card.reps || 0) >= 3;
  }

  function dueCards(cards, now, limit) {
    now = now || Date.now();
    var due = cards.filter(function (c) { return (c.due || 0) <= now; });
    due.sort(function (a, b) { return (a.due || 0) - (b.due || 0); });
    return limit ? due.slice(0, limit) : due;
  }

  function nextDue(cards, now) {
    now = now || Date.now();
    var soonest = Infinity;
    for (var i = 0; i < cards.length; i++) {
      var d = cards[i].due || 0;
      if (d > now && d < soonest) soonest = d;
    }
    return soonest === Infinity ? null : soonest;
  }

  /* ---------- quiz ---------- */

  function shuffle(list, rnd) {
    var a = list.slice(), i, j, t;
    rnd = rnd || Math.random;
    for (i = a.length - 1; i > 0; i--) {
      j = Math.floor(rnd() * (i + 1));
      t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function normalizeAnswer(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\b(the|a|an|of|to|is|are)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function buildQuiz(cards, opts) {
    opts = opts || {};
    var count = opts.count || 10;
    var rnd = opts.rnd || Math.random;
    var pool = shuffle(cards.filter(function (c) { return c.front && c.back; }), rnd).slice(0, count);
    return pool.map(function (c, idx) {
      var others = cards.filter(function (o) { return o.id !== c.id && o.back && o.back !== c.back; });
      var distractors = shuffle(others, rnd).slice(0, 3).map(function (o) { return o.back; });
      var options = shuffle([c.back].concat(distractors), rnd);
      var typed = (idx % 3 === 2) || options.length < 3;
      return {
        id: c.id, n: idx + 1, front: c.front, answer: c.back,
        options: typed ? [] : options, type: typed ? 'type' : 'choice'
      };
    });
  }

  function checkAnswer(question, response) {
    if (question.type === 'choice') return response === question.answer;
    var a = normalizeAnswer(question.answer), r = normalizeAnswer(response);
    if (!r) return false;
    if (a === r) return true;
    if (r.length >= 4 && (a.indexOf(r) === 0 || a.indexOf(' ' + r) > -1)) return true;
    var aw = a.split(' '), rw = r.split(' '), hit = 0;
    for (var i = 0; i < rw.length; i++) if (aw.indexOf(rw[i]) > -1) hit++;
    return rw.length > 0 && hit / rw.length >= 0.8;
  }

  /* ---------- stats ---------- */

  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function computeStats(cards, sessions, now) {
    now = now || Date.now();
    var total = cards.length, due = 0, mastered = 0, learning = 0, fresh = 0, reviews = 0, again = 0;
    cards.forEach(function (c) {
      if ((c.due || 0) <= now) due++;
      if (isMastered(c)) mastered++;
      else if ((c.reps || 0) > 0) learning++;
      else fresh++;
      reviews += (c.reps || 0);
      again += (c.lapses || 0);
    });
    var minutes = 0, days = {}, i;
    (sessions || []).forEach(function (s) {
      minutes += (s.minutes || 0);
      if (s.endedAt) days[dayKey(s.endedAt)] = 1;
    });
    var accuracy = reviews > 0 ? Math.round(((reviews - again) / reviews) * 100) : 0;
    return {
      total: total, due: due, mastered: mastered, learning: learning, fresh: fresh,
      reviews: reviews, accuracy: accuracy, minutes: Math.round(minutes),
      sessions: (sessions || []).length, studyDays: Object.keys(days).length,
      streak: dayStreak(sessions, now), mastery: total ? Math.round((mastered / total) * 100) : 0
    };
  }

  function dayStreak(sessions, now) {
    now = now || Date.now();
    var days = {};
    (sessions || []).forEach(function (s) { if (s.endedAt) days[dayKey(s.endedAt)] = 1; });
    var streak = 0, cursor = now;
    for (var i = 0; i < 400; i++) {
      if (days[dayKey(cursor)]) streak++;
      else if (i > 0) break;
      cursor -= DAY;
    }
    return streak;
  }

  function formatDuration(mins) {
    mins = Math.max(0, Math.round(mins || 0));
    if (mins < 60) return mins + 'm';
    var h = Math.floor(mins / 60), m = mins % 60;
    return h + 'h' + (m ? ' ' + m + 'm' : '');
  }

  function formatClock(seconds) {
    seconds = Math.max(0, Math.round(seconds || 0));
    var m = Math.floor(seconds / 60), s = seconds % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function relativeDue(ts, now) {
    now = now || Date.now();
    var diff = ts - now;
    if (diff <= 0) return 'due now';
    var mins = Math.round(diff / MIN);
    if (mins < 60) return 'in ' + mins + 'm';
    var hours = Math.round(mins / 60);
    if (hours < 24) return 'in ' + hours + 'h';
    return 'in ' + Math.round(hours / 24) + 'd';
  }

  return {
    DAY: DAY, MIN: MIN, uid: uid, clean: clean, splitSentences: splitSentences,
    parseNotes: parseNotes, newCard: newCard, grade: grade, isMastered: isMastered,
    dueCards: dueCards, nextDue: nextDue, shuffle: shuffle, buildQuiz: buildQuiz,
    checkAnswer: checkAnswer, normalizeAnswer: normalizeAnswer, computeStats: computeStats,
    dayStreak: dayStreak, formatDuration: formatDuration, formatClock: formatClock,
    relativeDue: relativeDue, dayKey: dayKey
  };
});
