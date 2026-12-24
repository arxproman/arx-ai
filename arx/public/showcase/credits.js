/* ARX credits layer: records free tools and future help for tiering. */
(function () {
  "use strict";
  var data = null, el = null;
  function render() {
    if (!el || !data) return;
    var items = (data.help || []).concat(data.friends || []);
    el.innerHTML = items.map(function (c) {
      return '<span class="credit" data-tier="' + (c.tier || "community") + '">' +
        '<b>' + c.name + '</b> · ' + c.role + ' · ' + c.license + '</span>';
    }).join("");
  }
  function load() {
    el = document.getElementById("credits");
    if (!el || !window.fetch) return;
    fetch("credits.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return;
      data = d; render();
    }).catch(function () {});
  }
  window.ArxCredits = {
    list: function () { return data ? (data.help || []).concat(data.friends || []) : []; },
    tiers: function () { return data ? data.tiers : []; },
    addFriend: function (f) { if (data && f && f.name) { (data.friends = data.friends || []).push(f); render(); } }
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", load);
  else load();
})();
