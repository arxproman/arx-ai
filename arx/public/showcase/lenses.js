/* ARX lenses: a non-coercive reading instrument. No identity, no tracking. */
(function () {
  "use strict";
  var C = window.ArxSiteContract;
  if (!C) return;

  var DATA = {
    en: {
      earth: {
        claim: "A bubble in water learns the weight of the world by carrying it.",
        counter: "Or it learns that carrying was never required of it."
      },
      sky: {
        claim: "What the water never saw, the sky carries without a sound.",
        counter: "Or the sky is only the water, seen from a little further out."
      },
      air: {
        claim: "Air sits above both and judges neither.",
        counter: "Or air is borrowed from a world that asked for no witness."
      },
      switch: "Lens changed"
    },
    fa: {
      earth: {
        claim: "حبابی در آب، وزنِ دنیا را با حملِ آن می‌شناسد.",
        counter: "یا می‌آموزد که حمل کردن اصلاً بر عهده‌اش نبود."
      },
      sky: {
        claim: "آنچه آب هرگز ندید، آسمان بی‌صدا با خود دارد.",
        counter: "یا آسمان همان آب است، فقط از کمی دورتر دیده شده."
      },
      air: {
        claim: "هوا بر هر دو مشرف است و هیچ‌کدام را داوری نمی‌کند.",
        counter: "یا هوا از دنیایی عاریه است که شاهدی نخواست."
      },
      switch: "لنز تغییر کرد"
    }
  };
  var ORDER = ["earth", "sky", "air"];
  var current = "air", showCounter = false;
  var html = document.documentElement, buttons = [], claimEl, counterEl, counterBtn;
  function lang() { return html.lang === "fa" ? "fa" : "en"; }
  function render() {
    var d = DATA[lang()][current];
    html.dataset.lens = current;
    buttons.forEach(function (b) {
      var on = b.getAttribute("data-lens-choice") === current;
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    claimEl.textContent = d.claim;
    counterEl.textContent = d.counter;
    counterEl.hidden = !showCounter;
    counterBtn.setAttribute("aria-expanded", showCounter ? "true" : "false");
  }
  function setLens(id, announce) {
    if (ORDER.indexOf(id) < 0) return;
    current = id;
    showCounter = false;
    render();
    if (announce) {
      var live = document.getElementById("live");
      if (live) live.textContent = DATA[lang()].switch;
      if (window.ArxMetrics) window.ArxMetrics.mark("lens-switch");
    }
    try { localStorage.setItem("arx-lens", current); } catch (e) {}
  }
  window.ArxLenses = {
    setLens: setLens,
    getLens: function () { return current; },
    toggleCounter: function () { showCounter = !showCounter; render(); }
  };
  function init() {
    buttons = [].slice.call(document.querySelectorAll("[data-lens-choice]"));
    claimEl = document.querySelector("[data-lens-claim]");
    counterEl = document.querySelector("[data-lens-counter-text]");
    counterBtn = document.querySelector("[data-lens-counter-btn]");
    if (!buttons.length || !claimEl || !counterEl || !counterBtn) return;
    buttons.forEach(function (b) {
      b.addEventListener("click", function () { setLens(b.getAttribute("data-lens-choice"), true); });
    });
    counterBtn.addEventListener("click", function () { window.ArxLenses.toggleCounter(); });
    var saved = null;
    try { saved = localStorage.getItem("arx-lens"); } catch (e) {}
    setLens(saved && ORDER.indexOf(saved) >= 0 ? saved : "air", false);
  }
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", init);
  else init();
})();
