/* ARX site metrics: local-only performance marks, no network or personal data. */
(function () {
  "use strict";
  var NAME = "arx:", counts = {};
  function mark(kind) {
    counts[kind] = (counts[kind] || 0) + 1;
    try { performance.mark(NAME + kind); } catch (e) {}
  }
  function entries() {
    try { return performance.getEntriesByType("mark").filter(function (e) { return e.name.indexOf(NAME) === 0; }); }
    catch (e) { return []; }
  }
  window.ArxMetrics = {
    mark: mark,
    counts: function () { return Object.assign({}, counts); },
    marks: function () {
      return entries().map(function (e) {
        return { name: e.name.slice(NAME.length), at: Math.round(e.startTime) };
      });
    },
    duration: function (from, to) {
      var all = entries(), a = null, b = null;
      for (var i = 0; i < all.length; i++) {
        if (!a && all[i].name === NAME + from) a = all[i].startTime;
        if (!b && all[i].name === NAME + to) b = all[i].startTime;
      }
      return a != null && b != null ? Math.round(b - a) : null;
    },
    reset: function () {
      counts = {};
      try { performance.clearMarks(NAME + "*"); } catch (e) {}
    }
  };
  mark("load");
})();
