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

  /* A line that stops without punctuation and is followed by a lower-case line is one
   * sentence the page wrapped, not two. Joining them first is what stops a card being
   * built from half a clause ("...oxygen runs short during hard"). */
  function joinWrappedLines(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var cur = lines[i];
      while (i + 1 < lines.length) {
        var head = cur.trim(), next = lines[i + 1].trim();
        if (!head || !next) break;
        var open = !/[.!?:;]$/.test(head) || TAIL_CUT.test(head);
        if (!open || !/^[a-z(\u201c]/.test(next)) break;
        cur = head + ' ' + next;
        i++;
      }
      out.push(cur);
    }
    return out;
  }

  function splitSentences(text) {
    var out = [];
    joinWrappedLines(text).forEach(function (raw) {
      var line = raw.replace(/^\s*(?:[-*\u2022\u00b7\u2013]|\d+(?:\.\d+)*[.)]?)\s+/, '').trim();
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
    /* A sentence that stops on a word like "the" or "into" was cut off: a paste that ended
     * mid-thought, or a page whose last line ran out. Trim it back to its last complete clause,
     * or drop it, so no card is ever built from a fragment. */
    return out.map(trimFragment).filter(Boolean);
  }

  var TAIL_CUT = /\b(?:the|a|an|of|into|onto|to|from|with|by|for|on|in|at|that|which|than|as|or|but|and|is|are|was|were|be|been|being|its|their|his|her|our|your|my|this|these|those|such|per|via|while|when|if|because|through|across|over|under|between|within|without|about|against|around|upon|after|before|during)$/i;

  function trimFragment(s) {
    var t = String(s || '').trim();
    if (!t || !TAIL_CUT.test(t)) return t;
    var cut = Math.max(t.lastIndexOf(', '), t.lastIndexOf('; '), t.lastIndexOf(': '));
    if (cut > 20) {
      var head = t.slice(0, cut).trim();
      if (head.length >= 24 && !TAIL_CUT.test(head)) return head;
    }
    return '';
  }

  var DEF_VERB = /^(.{2,90}?)\s+(?:is|are|was|were|means|refers to|refer to|is defined as|are defined as|is called|are called|stands for)\s+(.{4,})$/i;

  /* words that glue a sentence together rather than name anything in it */
  var GLUE = {};
  ('therefore because however although though through between during within without another several various different important usually generally typically following including according moreover furthermore consequently additionally instead rather while since before after above below under over which these those their there they them then than thus hence also just only even still much many more most such same other others some each both into onto upon from with about against across around').split(' ').forEach(function (w) { GLUE[w] = 1; });

  function keyTerm(sentence) {
    var words = sentence.replace(/[^\w\s'-]/g, ' ').split(/\s+/).filter(Boolean);
    var best = null, bestLen = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      var low = w.toLowerCase();
      if (w.length < 5) continue;
      if (STOP[low] || GLUE[low]) continue;
      if (w.length > bestLen) { best = w; bestLen = w.length; }
    }
    return best;
  }

  var PRONOUN = /^(it|this|that|there|these|they|he|she|we|you|one|which|what|who)$/i;

  /* ---------- importance ranking ----------
   * Pure local scoring: no network, no key, no model. Each candidate sentence is scored
   * against the rest of the chapter it was pasted in, so the sentences carrying the
   * chapter's own vocabulary rise and the ones that repeat the obvious sink. */
  var CAUSAL = /\b(because|therefore|thus|hence|so that|results? in|leads? to|causes?|caused by|due to|as a result|in order to|gives? rise to|depends on)\b/i;
  var DEF_STRONG = /\b(is|are|was|were)\s+(defined as|called|known as|termed)\b|\bmeans\b|\brefers to\b|\bstands for\b|\bconsists of\b/i;
  var FILLER = /^(?:for example|for instance|e\.g\.|i\.e\.|in other words|as shown|as you can see|see figure|see table|note that|it is important to note|in conclusion|in summary|to summarise|to summarize|on the other hand|however|also|and|but|so)\b/i;
  var EXAMPLE = /\b(for example|for instance|such as|e\.g\.|i\.e\.|imagine|suppose|consider the case|say you)\b/i;

  function contentWords(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9%\s'.-]/g, ' ').split(/\s+/).filter(function (w) {
      return w.length > 2 && !STOP[w];
    });
  }

  function jaccard(a, b) {
    var A = {}, B = {}, i, inter = 0;
    for (i = 0; i < a.length; i++) A[a[i]] = 1;
    for (i = 0; i < b.length; i++) B[b[i]] = 1;
    var ka = Object.keys(A), kb = Object.keys(B);
    for (i = 0; i < ka.length; i++) if (B[ka[i]]) inter++;
    var uni = ka.length + kb.length - inter;
    return uni ? inter / uni : 0;
  }

  /* score every sentence against the whole chapter, best first */
  function rankSentences(sentences) {
    var i, j, k, toks, seen, counts, N = Math.max(1, sentences.length);
    var docs = [], df = {};
    for (i = 0; i < sentences.length; i++) {
      toks = contentWords(sentences[i]);
      docs.push(toks);
      seen = {};
      for (j = 0; j < toks.length; j++) {
        if (seen[toks[j]]) continue;
        seen[toks[j]] = 1;
        df[toks[j]] = (df[toks[j]] || 0) + 1;
      }
    }
    var scored = [];
    for (i = 0; i < sentences.length; i++) {
      toks = docs[i];
      var s = sentences[i];
      if (!toks.length) continue;
      counts = {};
      for (j = 0; j < toks.length; j++) counts[toks[j]] = (counts[toks[j]] || 0) + 1;
      var score = 0, distinct = 0;
      for (k in counts) {
        if (!Object.prototype.hasOwnProperty.call(counts, k)) continue;
        var idf = Math.log(1 + N / (1 + df[k]));   /* words everywhere weigh almost nothing */
        score += (counts[k] / toks.length) * idf;  /* term frequency, normalised for length */
        distinct++;
      }
      score *= 10;
      score += (distinct / toks.length) * 2.2;     /* density of distinct key terms */
      if (DEF_STRONG.test(s)) score += 2.6;        /* definitions are what gets asked in exams */
      if (DEF_VERB.test(s)) score += 1.2;
      if (CAUSAL.test(s)) score += 1.4;            /* causal statements carry the reasoning */
      if (/\d/.test(s)) score += 1.0;              /* numbers, dates, percentages, formulas */
      if (s.length >= 60 && s.length <= 220) score += 0.4;
      if (s.length < 40) score -= 1.6;
      if (s.length > 320) score -= 0.8;
      if (FILLER.test(s)) score -= 2.0;            /* connective filler, not content */
      if (EXAMPLE.test(s)) score -= 0.9;           /* examples illustrate, they rarely test */
      scored.push({ text: s, score: score, toks: toks });
    }
    scored.sort(function (a, b) { return b.score - a.score; });

    /* drop near-duplicates: keep the higher scoring of any pair that says the same thing */
    var kept = [], out = [];
    for (i = 0; i < scored.length; i++) {
      var dup = false;
      var against = kept.length > 200 ? 200 : kept.length;   /* bound the cost on a long chapter */
      for (j = 0; j < against; j++) {
        if (jaccard(scored[i].toks, kept[j].toks) >= 0.7) { dup = true; break; }
        if (scored[i].text.slice(0, 60).toLowerCase() === kept[j].text.slice(0, 60).toLowerCase()) { dup = true; break; }
      }
      if (dup) continue;
      kept.push(scored[i]);
      out.push(scored[i]);
    }
    return out;
  }

  /* An outline of a whole document, not a dump of it.
   *
   * pages: [{page: 1, text: '...'}, ...]. Every sentence is scored the way the card
   * extractor scores it, then grouped into a handful of sections by page range, and the
   * strongest sentences of each section become short bullets. Each bullet and section
   * carries the page it came from, so anything in the outline can be checked against the
   * text. Nothing is invented: every bullet is a sentence the document actually has. */
  function outlineFromPages(pages, opts) {
    opts = opts || {};
    var maxSections = Math.max(1, opts.sections || 6);
    var perSection = Math.max(2, opts.bullets || 4);
    var all = [], byPage = {}, i, j;
    (pages || []).forEach(function (p) {
      var n = p.page || 0;
      byPage[n] = byPage[n] || [];
      splitSentences(p.text || '').forEach(function (s) {
        all.push({ text: s, page: n, at: all.length });
        byPage[n].push(all.length - 1);
      });
    });
    if (!all.length) return { sections: [], sentences: 0, kept: 0, pages: 0 };

    var ranked = rankSentences(all.map(function (s) { return s.text; }));
    var scoreOf = {};
    ranked.forEach(function (r) { scoreOf[r.text] = r.score; });

    var pageNums = Object.keys(byPage).map(Number).sort(function (a, b) { return a - b; });
    var pageCount = pageNums.length;
    var want = Math.min(maxSections, pageCount);
    var size = Math.ceil(pageCount / want);
    var sections = [], used = {};
    for (i = 0; i < pageCount; i += size) {
      var last = Math.min(pageCount - 1, i + size - 1);
      var from = pageNums[i];
      var to = pageNums[last];
      var idx = [];
      for (j = i; j <= last; j++) idx = idx.concat(byPage[pageNums[j]]);
      var picked = idx
        .map(function (k) { return all[k]; })
        .filter(function (s) { return s.text.length >= 40; })
        .sort(function (a, b) { return (scoreOf[b.text] || 0) - (scoreOf[a.text] || 0); })
        .slice(0, perSection);
      if (!picked.length) continue;
      /* the document's own order inside a section: page, then position on the page */
      picked.sort(function (a, b) { return a.page - b.page || a.at - b.at; });
      /* the section's name is the term its bullets actually share, so a heading reads like
       * the topic rather than whichever single word scored highest in one sentence. A term
       * that already named an earlier section is skipped: two headings that say the same
       * word tell a reader nothing. */
      var counts = {}, order = [];
      picked.forEach(function (s) {
        var t = keyTerm(s.text);
        if (!t) return;
        if (!counts[t]) order.push(t);
        counts[t] = (counts[t] || 0) + 1;
      });
      order.sort(function (a, b) { return counts[b] - counts[a] || b.length - a.length; });
      var title = '';
      for (j = 0; j < order.length; j++) {
        if (used[order[j].toLowerCase()]) continue;
        title = order[j];
        break;
      }
      if (title) used[title.toLowerCase()] = 1;
      sections.push({
        title: title ? title.charAt(0).toUpperCase() + title.slice(1) : 'Pages ' + from + '\u2013' + to,
        from: from,
        to: to,
        bullets: picked.map(function (s) { return { text: s.text, page: s.page }; })
      });
    }
    return {
      sections: sections,
      sentences: all.length,
      kept: sections.reduce(function (n, s) { return n + s.bullets.length; }, 0),
      pages: pageCount
    };
  }

  /* the outline as the notes panel shows it: short headed bullets, each with its page */
  function outlineText(outline) {
    var out = [];
    (outline.sections || []).forEach(function (s) {
      out.push(s.title + '  (page ' + (s.from === s.to ? s.from : s.from + '\u2013' + s.to) + ')');
      s.bullets.forEach(function (b) { out.push('- ' + b.text + '  [p' + b.page + ']'); });
      out.push('');
    });
    return out.join('\n').trim();
  }

  /* a short prompt for the front of the card, cut around the blank, never the whole sentence */
  function promptFor(sentence, term) {
    var re = new RegExp('\\b' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
    var blanked = sentence.replace(re, '____');
    if (blanked.indexOf('____') === -1) return null;
    blanked = blanked.replace(/^(?:and|but|so|then|thus|hence|therefore|also|however|moreover|furthermore|because|since|while)\b[\s,]*/i, '');
    if (blanked.indexOf('____') === -1) return null;
    if (blanked.length <= 130) return blanked;
    var at = blanked.indexOf('____');
    var start = Math.max(0, at - 62), end = Math.min(blanked.length, at + 64);
    var head = start > 0 ? '\u2026' : '';
    var tail = end < blanked.length ? '\u2026' : '';
    return head + blanked.slice(start, end).trim() + tail;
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
    var ranked = rankSentences(sentences);
    /* how many sentences the extractor actually weighed, so the UI can say so */
    cards.considered = ranked.length;
    cards.sentences = sentences.length;
    for (i = 0; i < ranked.length; i++) {
      if (cards.length >= max) break;
      var s = ranked[i].text;
      if (s.length < 24) continue;
      /* a "What is X?" card only when the sentence really defines X: either a definition
       * verb ("means", "refers to", "is defined as"), or "X is <a/the ...>" where the
       * predicate names what X is. "Glucose is then used in respiration" is a use, so it
       * falls through to the fill-the-blank form instead. */
      var okTerm = function (t) {
        return t.split(' ').length <= 5 && t.length <= 60 && t.length >= 3 && !PRONOUN.test(t) &&
          !/^(because|therefore|thus|hence|so|and|but|if|when|while|although|since|as|for|with|this|these)\b/i.test(t);
      };
      var strong = /^(.{2,90}?)\s+(?:means|refer to|refers to|stand for|stands for|is defined as|are defined as|is called|are called|is known as|are known as|is termed|are termed|consists of)\s+(.{4,})$/i.exec(s);
      if (strong) {
        var st = strong[1].replace(/^(the|a|an)\s+/i, '').replace(/^\d+(?:\.\d+)*[.)]?\s+/, '').trim();
        if (okTerm(st)) { push('What is ' + st + '?', s, 'definition'); continue; }
      }
      m = DEF_VERB.exec(s);
      if (m) {
        var term = m[1].replace(/^(the|a|an)\s+/i, '').replace(/^\d+(?:\.\d+)*[.)]?\s+/, '').trim();
        var pred = m[2].trim();
        var defines = /^(a|an|the|any|one|each|every|some|no|its|their|his|her|our|your|my|this|these|those|such)\b/i.test(pred);
        if (defines && okTerm(term)) {
          push('What is ' + term + '?', s, 'definition');
          continue;
        }
      }
      var term2 = keyTerm(s);
      if (!term2) continue;
      var front = promptFor(s, term2);
      if (!front) continue;
      push(front, s, 'key');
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
    parseNotes: parseNotes, outlineFromPages: outlineFromPages, outlineText: outlineText, rankSentences: rankSentences, promptFor: promptFor, newCard: newCard, grade: grade, isMastered: isMastered,
    dueCards: dueCards, nextDue: nextDue, shuffle: shuffle, buildQuiz: buildQuiz,
    checkAnswer: checkAnswer, normalizeAnswer: normalizeAnswer, computeStats: computeStats,
    dayStreak: dayStreak, formatDuration: formatDuration, formatClock: formatClock,
    relativeDue: relativeDue, dayKey: dayKey
  };
});
