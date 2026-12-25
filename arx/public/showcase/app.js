/* ARX site controller: implements window.ArxSiteContract. */
(function () {
  "use strict";

  var live = document.getElementById("live");
  var lite = false, liteBtn = document.getElementById("liteBtn");
  function announce(k) { if (live) live.textContent = T(k); }
  function setLite(next, silent) {
    lite = !!next;
    html.dataset.lite = lite ? "1" : "0";
    if (liteBtn) {
      liteBtn.textContent = lite ? T("fullBtn") : T("liteBtn");
      liteBtn.setAttribute("aria-pressed", lite ? "true" : "false");
      liteBtn.setAttribute("aria-label", lite ? T("liteOff") : T("liteOn"));
    }
    if (window.ArxScenes) window.ArxScenes.setQuality(lite);
    store(C.storageKeys.lite, lite ? "1" : "0");
    if (!silent) {
      announce(lite ? "liteOn" : "liteOff");
      if (window.ArxMetrics) window.ArxMetrics.mark("lite-switch");
    }
  }

  var C = window.ArxSiteContract, I = window.ArxI18N;
  if (!C || !I || !C.validate()) return;
  var html = document.documentElement;
  var mq = matchMedia("(prefers-reduced-motion: reduce)");
  var still = mq.matches;
  if (mq.addEventListener) mq.addEventListener("change", function (e) { still = e.matches; });
  var lang = "en";
  function T(k) { return I.dynamic[lang][k]; }
  function store(key, val) { try { localStorage.setItem(key, val); } catch (e) {} }
  function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }

  var nodes = [].slice.call(document.querySelectorAll("[data-i18n]"));
  var orig = nodes.map(function (el) {
    var attr = el.getAttribute("data-i18n-attr");
    return { el: el, key: el.getAttribute("data-i18n"), attr: attr,
      val: attr ? el.getAttribute(attr) : el.innerHTML };
  });
  var FA = I.static.fa;

  var core = ["Intent Compiler", "Context OS", "Memory OS", "State Ledger", "Agent Harness",
    "Capability Graph", "Outcome Contracts", "ARX Connect", "Skills OS", "Trust Fabric",
    "Model Negotiator", "Trust Passport", "Observability", "Experience Compiler",
    "Agent Handoff", "Digital Twin"];
  var prods = ["Chat", "Personal", "Work", "Dev", "Research", "Studio", "Browser",
    "Computer", "Bots", "API", "Enterprise", "Robotics"];
  document.getElementById("chips").innerHTML = core.map(function (c, i) {
    return '<span class="chip"><small>' + String(i + 1).padStart(2, "0") + "</small>" + c + "</span>";
  }).join("");
  document.getElementById("prods").innerHTML = prods.map(function (p, i) {
    return '<div class="card reveal tilt"><span>' + (i < 4 ? T("firstWave") : T("soon")) +
      "</span><b>ARX " + p + "</b></div>";
  }).join("");
  var m = prods.map(function (p) { return "ARX " + p; }).concat(core)
    .map(function (x) { return "<span>" + x + "</span>"; }).join("");
  document.getElementById("mq").innerHTML = m + m;

  var boot = document.getElementById("boot"), bt = document.getElementById("bootT");
  var msg = T("boot"), k = 0;
  if (load(C.storageKeys.boot) || still) {
    boot.classList.add("off");
  } else {
    var bi = setInterval(function () {
      bt.textContent = msg.slice(0, ++k);
      if (k >= msg.length) {
        clearInterval(bi);
        setTimeout(function () {
          boot.classList.add("off");
          store(C.storageKeys.boot, "1");
        }, 500);
      }
    }, 38);
  }

  var ty = document.getElementById("typed"), li = 0, ci = 0, del = false;
  function resetType() {
    li = 0; ci = 0; del = false;
    ty.textContent = lang === "fa"
      ? T("typed" + (html.dataset.look === "earth" ? "Earth" : "Sky"))[0] : "";
  }
  (function tick() {
    var L = T("typed" + (html.dataset.look === "earth" ? "Earth" : "Sky"))[li % 3];
    if (lang === "fa") { ty.textContent = L; return setTimeout(tick, 2600); }
    ty.textContent = L.slice(0, ci);
    if (!del && ci < L.length) ci++;
    else if (!del) { del = true; return setTimeout(tick, 1600); }
    else if (ci > 0) ci--;
    else { del = false; li++; }
    setTimeout(tick, del ? 18 : 45);
  })();

  var cur = document.getElementById("cursor");
  addEventListener("pointermove", function (e) {
    cur.style.left = e.clientX + "px"; cur.style.top = e.clientY + "px";
    var t = e.target.closest && e.target.closest(".tilt");
    if (!t || still) return;
    var r = t.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5,
      y = (e.clientY - r.top) / r.height - .5;
    t.style.transform = "perspective(800px) rotateY(" + x * 8 + "deg) rotateX(" + (-y * 8) + "deg)";
  }, { passive: true });
  document.addEventListener("pointerout", function (e) {
    var t = e.target.closest && e.target.closest(".tilt");
    if (t) t.style.transform = "";
  });

  var sc = document.getElementById("stars"), sx = sc.getContext("2d"), st = [], shoot = [];
  function rs() {
    sc.width = innerWidth; sc.height = innerHeight; st = [];
    for (var i = 0; i < 180; i++)
      st.push([Math.random() * sc.width, Math.random() * sc.height,
        Math.random() * 1.6 + .2, Math.random() * 6]);
  }
  rs(); addEventListener("resize", rs);
  (function sd(t) {
    requestAnimationFrame(sd);
    if (html.dataset.look !== "sky" || window.SKY_FILM_ON) return;
    sx.clearRect(0, 0, sc.width, sc.height);
    st.forEach(function (s) {
      sx.globalAlpha = .4 + .6 * Math.abs(Math.sin(t / 900 + s[3]));
      sx.fillStyle = "#fff"; sx.fillRect(s[0], s[1], s[2], s[2]);
    });
    if (!still && Math.random() < .012)
      shoot.push({ x: Math.random() * sc.width, y: Math.random() * sc.height * .4, l: 1 });
    shoot = shoot.filter(function (s) {
      s.x += 14; s.y += 6; s.l -= .02;
      sx.globalAlpha = Math.max(0, s.l);
      var g = sx.createLinearGradient(s.x, s.y, s.x - 140, s.y - 60);
      g.addColorStop(0, "#fff"); g.addColorStop(1, "rgba(255,255,255,0)");
      sx.strokeStyle = g; sx.lineWidth = 2;
      sx.beginPath(); sx.moveTo(s.x, s.y); sx.lineTo(s.x - 140, s.y - 60); sx.stroke();
      return s.l > 0;
    });
    sx.globalAlpha = 1;
  })(0);

  var btn = document.getElementById("lookBtn"), lb = document.getElementById("langBtn");
  var cv = document.getElementById("flight"), cx = cv.getContext("2d");
  var ready = false;
  function setWorld(w) {
    if (C.worlds.indexOf(w) < 0) return;
    if (ready && window.ArxMetrics) window.ArxMetrics.mark("world-switch");
    html.dataset.look = w;
    var tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.content = w === "sky" ? "#0a0518" : "#03060d";
    btn.textContent = w === "earth" ? T("lookEarth") : T("lookSky");
    btn.setAttribute("aria-pressed", w === "sky" ? "true" : "false");
    if (window.ArxScenes) ArxScenes.setTheme(w === "sky" ? "sky" : "arx");
    if (window.ArxVisuals) window.ArxVisuals.redraw();
    store(C.storageKeys.world, w);
  }
  function fly(to) {
    if (still) { setWorld(to); resetType(); return; }
    cv.width = innerWidth; cv.height = innerHeight;
    var P = [], t0 = performance.now(), sw = false;
    for (var i = 0; i < 400; i++)
      P.push([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random()]);
    (function f(t) {
      var p = (t - t0) / 1400;
      if (p >= 1) { cx.clearRect(0, 0, cv.width, cv.height); return; }
      var w = cv.width / 2, h = cv.height / 2, sp = Math.sin(p * Math.PI);
      cx.fillStyle = "rgba(0,0,0," + (.25 + sp * .5) + ")";
      cx.fillRect(0, 0, cv.width, cv.height);
      cx.strokeStyle = to === "sky" ? "#ffd2a0" : "#9fe8ff";
      P.forEach(function (q) {
        q[2] -= .02 + sp * .05; if (q[2] <= .01) q[2] = 1;
        var x = w + q[0] / q[2] * w * .5, y = h + q[1] / q[2] * h * .5,
          z2 = q[2] + .05 + sp * .15, x2 = w + q[0] / z2 * w * .5,
          y2 = h + q[1] / z2 * h * .5;
        cx.lineWidth = (1 - q[2]) * 2.5;
        cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x2, y2); cx.stroke();
      });
      if (!sw && p > .45) { sw = true; setWorld(to); resetType(); }
      if (p > .4 && p < .55) {
        cx.fillStyle = "rgba(255,255,255," + Math.max(0, 1 - Math.abs(p - .475) * 14) + ")";
        cx.fillRect(0, 0, cv.width, cv.height);
      }
      requestAnimationFrame(f);
    })(t0);
  }
  function toggleWorld() { announce(html.dataset.look === "earth" ? "worldSky" : "worldEarth"); fly(html.dataset.look === "earth" ? "sky" : "earth"); }

  function setLang(next) {
    if (C.languages.indexOf(next) < 0) return;
    if (ready && window.ArxMetrics) window.ArxMetrics.mark("lang-switch");
    lang = next;
    html.lang = lang; html.dir = lang === "fa" ? "rtl" : "ltr";
    orig.forEach(function (o) {
      var v = lang === "fa" && FA[o.key] != null ? FA[o.key] : o.val;
      if (o.attr) o.el.setAttribute(o.attr, v); else o.el.innerHTML = v;
    });
    document.querySelectorAll("#prods .card span").forEach(function (el, i) {
      el.textContent = i < 4 ? T("firstWave") : T("soon");
    });
    lb.textContent = T("langBtn");
    lb.setAttribute("aria-label", T("langLabel"));
    lb.setAttribute("aria-pressed", lang === "fa" ? "true" : "false");
    if (liteBtn) {
      liteBtn.textContent = lite ? T("fullBtn") : T("liteBtn");
      liteBtn.setAttribute("aria-label", lite ? T("liteOff") : T("liteOn"));
    }
    msg = T("boot");
    if (!boot.classList.contains("off")) { k = 0; bt.textContent = lang === "fa" ? msg : ""; }
    setWorld(html.dataset.look);
    resetType();
    store(C.storageKeys.language, lang);
  }

  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    });
  }, { threshold: .15 });
  document.querySelectorAll(".reveal,.manifest p:not(.eyebrow)").forEach(function (el) { io.observe(el); });

  window.ArxSite = {
    init: function () {
      var savedWorld = load(C.storageKeys.world);
      setWorld(savedWorld === "sky" ? "sky" : "earth");
      var savedLang = load(C.storageKeys.language);
      setLang(savedLang === "fa" ? "fa" : "en");
      var savedLite = load(C.storageKeys.lite);
      var saveData = navigator.connection && navigator.connection.saveData;
      var fewCores = (navigator.hardwareConcurrency || 4) <= 2;
      setLite(savedLite === "1" || (savedLite == null && (saveData || fewCores)), true);
      if (window.ArxScenes) {
        var cube = document.getElementById("cube3d");
        window.ArxScenes.init(cube, {
          theme: html.dataset.look === "sky" ? "sky" : "arx",
          low: (navigator.hardwareConcurrency || 4) < 4,
          still: still
        });
        addEventListener("scroll", function () {
          cube.style.opacity = Math.max(.25, 1 - scrollY / innerHeight * .8);
        }, { passive: true });
      }
      ready = true;
      if (window.ArxMetrics) window.ArxMetrics.mark("scene-ready");
      return this.getState();
    },
    setLang: setLang,
    setWorld: setWorld,
    setLite: setLite,
    toggleWorld: toggleWorld,
    getState: function () {
      return { version: C.version, lang: lang, world: html.dataset.look,
        dir: html.dir, reducedMotion: still, lite: lite,
        sceneReady: !!window.ArxScenes, lowQuality: window.ArxScenes ? window.ArxScenes.isLow() : null };
    }
  };
  lb.addEventListener("click", function () { setLang(lang === "en" ? "fa" : "en"); announce(lang === "fa" ? "langOn" : "langOff"); });
  addEventListener("keydown", function (e) {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    var tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.code === "KeyL") {
      e.preventDefault();
      setLang(lang === "en" ? "fa" : "en");
      announce(lang === "fa" ? "langOn" : "langOff");
    } else if (e.code === "KeyW") {
      e.preventDefault();
      toggleWorld();
    } else if (e.code === "KeyE") {
      e.preventDefault();
      setLite(!lite, false);
    }
  });
  btn.addEventListener("click", toggleWorld);
  if (liteBtn) liteBtn.addEventListener("click", function () { setLite(!lite, false); });
  document.querySelector(".look2").addEventListener("click", toggleWorld);
  (function () {
    var film = document.getElementById("skyFilm"), sBtn = document.getElementById("soundBtn");
    if (!film) return;
    function sync() {
      var on = html.dataset.look === "sky";
      window.SKY_FILM_ON = on && !still && !lite;
      html.dataset.film = window.SKY_FILM_ON ? "1" : "0";
      if (window.SKY_FILM_ON) {
        var pr = film.play();
        if (pr && pr.catch) pr.catch(function () { window.SKY_FILM_ON = false; html.dataset.film = "0"; });
      } else {
        film.pause();
      }
      if (sBtn) {
        sBtn.setAttribute("aria-pressed", film.muted ? "false" : "true");
        sBtn.textContent = film.muted ? "♪" : "♫";
      }
    }
    film.addEventListener("error", function () {
      window.SKY_FILM_ON = false; html.dataset.film = "0";
      if (html.dataset.look === "sky" && window.ArxScenes) window.ArxScenes.setTheme("sky");
    });
    if (sBtn) sBtn.addEventListener("click", function () {
      film.muted = !film.muted;
      if (!film.muted) film.play().catch(function () { film.muted = true; });
      sync();
    });
    var obs = new MutationObserver(sync);
    obs.observe(html, { attributes: true, attributeFilter: ["data-look", "data-lite"] });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) film.pause();
      else if (window.SKY_FILM_ON) film.play().catch(function () {});
    });
    sync();
  })();
  window.ArxSite.init();
})();
