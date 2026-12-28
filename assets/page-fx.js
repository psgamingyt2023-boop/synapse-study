/* Synapse — page choreography. Transform-only reveals and a pointer glow on the
 * cards. Nothing here sets opacity or visibility, so if it never runs the page is
 * complete and readable exactly as it is. */
(function () {
  'use strict';

  function init() {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var nodes = document.querySelectorAll('.section-head, .feature, .about-card, .about-foot, .ticker, .section-head h2');
    var i;

    if (!reduce && 'IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        for (var k = 0; k < entries.length; k++) {
          if (entries[k].isIntersecting) {
            entries[k].target.classList.add('in-view');
            io.unobserve(entries[k].target);
          }
        }
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
      for (i = 0; i < nodes.length; i++) {
        nodes[i].classList.add('slide-ready');
        io.observe(nodes[i]);
      }
      // anything already on screen when the page opens should not wait for a scroll
      setTimeout(function () {
        for (var j = 0; j < nodes.length; j++) {
          var r = nodes[j].getBoundingClientRect();
          if (r.top < window.innerHeight * 0.92) nodes[j].classList.add('in-view');
        }
      }, 60);
    }

    var cards = document.querySelectorAll('.feature, .about-card, .about-foot, .stat-band');
    function glow(e) {
      var el = e.currentTarget;
      var r = el.getBoundingClientRect();
      el.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
      el.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
    }
    for (i = 0; i < cards.length; i++) cards[i].addEventListener('mousemove', glow, { passive: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
