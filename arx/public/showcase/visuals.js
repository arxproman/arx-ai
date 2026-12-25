/* ARX visuals: original procedural artwork for the three section figures.
 * Canvas only, theme-aware, no external assets, no text tracking.
 */
(function () {
  "use strict";
  var still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var mq = still ? null : matchMedia("(prefers-reduced-motion: reduce)");
  if (mq && mq.addEventListener) mq.addEventListener("change", function (e) { still = e.matches; });
  var canvases = [], raf = 0, t0 = performance.now();

  function css(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function fit(c) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = c.clientWidth || 600, h = c.clientHeight || 380;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    }
    var g = c.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  }
  function glow(g, x, y, r, color) {
    var gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  /* One: water, dry ground and the air above both. */
  function drawWorlds(c, t) {
    var f = fit(c), g = f.g, w = f.w, h = f.h;
    var a = css("--a", "#ffb86b"), b = css("--b", "#b07cff");
    g.clearRect(0, 0, w, h);
    var sky = g.createLinearGradient(0, 0, 0, h * .56);
    sky.addColorStop(0, "rgba(10,5,24,0)"); sky.addColorStop(1, a + "22");
    g.fillStyle = sky; g.fillRect(0, 0, w, h * .56);
    var water = g.createLinearGradient(0, h * .56, 0, h);
    water.addColorStop(0, b + "3a"); water.addColorStop(1, "rgba(10,5,24,0)");
    g.fillStyle = water; g.fillRect(0, h * .56, w, h * .44);
    // soft nebula clouds and distant land ridge for depth
    glow(g, w * .22, h * .26, h * .34, b + "3a");
    glow(g, w * .8, h * .2, h * .28, a + "33");
    g.fillStyle = "rgba(8,5,20,.82)";
    g.beginPath(); g.moveTo(0, h * .56);
    for (var r = 0; r <= 12; r++) {
      var rx = r / 12 * w, ry = h * .56 - (Math.sin(r * 1.7) * .5 + .5) * h * .07 * (r > 2 && r < 10 ? 1 : .25);
      g.lineTo(rx, ry);
    }
    g.lineTo(w, h * .56); g.closePath(); g.fill();
    g.strokeStyle = a + "55"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, h * .56);
    for (var r2 = 0; r2 <= 12; r2++) {
      var rx2 = r2 / 12 * w, ry2 = h * .56 - (Math.sin(r2 * 1.7) * .5 + .5) * h * .07 * (r2 > 2 && r2 < 10 ? 1 : .25);
      g.lineTo(rx2, ry2);
    }
    g.stroke();
    // horizon
    g.strokeStyle = a + "99"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(w * .06, h * .56); g.lineTo(w * .94, h * .56); g.stroke();
    // sky: stars and twin orbs
    for (var i = 0; i < 42; i++) {
      var sx = (i * 97 + 13) % w, sy = ((i * 53) % (h * .48)) + h * .04;
      g.fillStyle = "rgba(255,255,255," + (.25 + .55 * Math.abs(Math.sin(t * .6 + i))) + ")";
      g.fillRect(sx, sy, 1.6, 1.6);
    }
    var ox = w * .5 + Math.sin(t * .35) * w * .05, oy = h * .3 + Math.cos(t * .3) * h * .02;
    glow(g, ox, oy, h * .28, a + "55");
    g.strokeStyle = a; g.lineWidth = 2; g.beginPath(); g.arc(ox, oy, h * .13, 0, Math.PI * 2); g.stroke();
    g.fillStyle = b + "cc"; g.beginPath(); g.arc(ox + h * .19, oy - h * .07, h * .045, 0, Math.PI * 2); g.fill();
    g.strokeStyle = b + "88"; g.lineWidth = 1;
    g.beginPath(); g.ellipse(ox + h * .19, oy - h * .07, h * .09, h * .028, -.4, 0, Math.PI * 2); g.stroke();
    // water: ripples and a rising bubble
    var bx = w * .5 + Math.sin(t * .5) * 8, by = h * .84 - Math.abs(Math.sin(t * .45)) * h * .16;
    for (var k = 0; k < 5; k++) {
      var rr = (((t * 18 + k * 34) % 170) + 170) % 170 / 170;
      g.strokeStyle = "rgba(255,255,255," + (1 - rr) * .32 + ")"; g.lineWidth = 1;
      g.beginPath(); g.ellipse(w * .5, h * .82, rr * w * .22, rr * h * .05, 0, 0, Math.PI * 2); g.stroke();
    }
    glow(g, bx, by, h * .09, "#ffffff66");
    g.strokeStyle = "#ffffffcc"; g.lineWidth = 1.4;
    g.beginPath(); g.arc(bx, by, h * .032, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "rgba(255,255,255,.85)";
    g.beginPath(); g.arc(bx - h * .012, by - h * .012, 1.6, 0, Math.PI * 2); g.fill();
  }

  /* Two: silicon and life meeting at one seam. */
  function drawHalves(c, t) {
    var f = fit(c), g = f.g, w = f.w, h = f.h, mx = w * .5;
    var a = css("--a", "#ffb86b"), b = css("--b", "#b07cff");
    g.clearRect(0, 0, w, h);
    var bg = g.createLinearGradient(0, 0, w, 0);
    bg.addColorStop(0, a + "18"); bg.addColorStop(.5, "rgba(0,0,0,0)"); bg.addColorStop(1, b + "1c");
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // circuit half
    g.strokeStyle = a + "77"; g.lineWidth = 1;
    for (var i = 0; i < 7; i++) {
      var y = h * (.16 + i * .11);
      g.beginPath(); g.moveTo(w * .06, y); g.lineTo(mx - w * .08 - (i % 3) * 22, y);
      g.lineTo(mx - w * .04 - (i % 3) * 22, y + (i % 2 ? 14 : -14)); g.stroke();
    }
    for (var j = 0; j < 6; j++) {
      var x = w * (.1 + j * .055), yy = h * (.2 + ((j * 3) % 5) * .12);
      g.fillStyle = a + "aa"; g.fillRect(x - 3, yy - 3, 6, 6);
    }
    g.fillStyle = a; g.fillRect(mx - w * .055, h * .44, w * .03, h * .12);
    // organic half: branching curves with pulsing nodes
    g.lineCap = "round";
    for (var k = 0; k < 9; k++) {
      var t0x = mx + w * .05, t0y = h * .5, ex = w * (.95 - (k % 3) * .07);
      var ey = h * (.14 + k * .09);
      g.strokeStyle = b + "88"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(t0x, t0y);
      var cxp = mx + w * .21, cyp = ey + (k % 2 ? -1 : 1) * h * .1;
      g.quadraticCurveTo(cxp, cyp, ex, ey); g.stroke();
      var pr = .45 + .55 * Math.abs(Math.sin(t * .9 + k));
      glow(g, ex, ey, 14 * pr, b + "cc");
      g.fillStyle = "#fff"; g.globalAlpha = .75 * pr;
      g.beginPath(); g.arc(ex, ey, 2.4, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    }
    // seam and crossing sparks
    var sg = g.createLinearGradient(0, h * .06, 0, h * .94);
    sg.addColorStop(0, "rgba(255,255,255,0)"); sg.addColorStop(.5, "#ffffffcc"); sg.addColorStop(1, "rgba(255,255,255,0)");
    g.strokeStyle = sg; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(mx, h * .06); g.lineTo(mx, h * .94); g.stroke();
    for (var s = 0; s < 5; s++) {
      var ph = (t * .22 + s * .2) % 1, py = h * (.2 + s * .14);
      g.fillStyle = (s % 2 ? a : b) + "dd";
      g.beginPath(); g.arc(mx + Math.sin(ph * Math.PI) * (s % 2 ? 14 : -14) * ph, py, 2.2, 0, Math.PI * 2); g.fill();
    }
  }

  /* Three: the lab as an orbital instrument with three disciplines. */
  function drawLab(c, t) {
    var f = fit(c), g = f.g, w = f.w, h = f.h, cx = w * .5, cy = h * .52;
    var a = css("--a", "#ffb86b"), b = css("--b", "#b07cff");
    g.clearRect(0, 0, w, h);
    glow(g, cx, cy, h * .42, b + "44");
    g.strokeStyle = "rgba(255,255,255,.16)"; g.lineWidth = 1;
    [.16, .26, .36].forEach(function (k, i) {
      g.beginPath(); g.ellipse(cx, cy, h * k * 1.5, h * k, i * .5, 0, Math.PI * 2); g.stroke();
    });
    var labels = ["AI", "CS", "BIO"];
    labels.forEach(function (label, i) {
      var ang = t * (.25 + i * .07) + i * 2.1;
      var rx = h * (.16 + i * .09) * 1.5, ry = h * (.16 + i * .09);
      var px = cx + Math.cos(ang) * rx, py = cy + Math.sin(ang) * ry;
      var col = i === 0 ? a : i === 1 ? b : "#9fe8ff";
      glow(g, px, py, 26, col + "88");
      g.fillStyle = col; g.beginPath(); g.arc(px, py, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#fff"; g.font = "600 " + Math.max(10, h * .045) + "px ui-monospace,monospace";
      g.textAlign = "center"; g.fillText(label, px, py - 14);
    });
    g.fillStyle = "#fff"; g.beginPath(); g.arc(cx, cy, 7, 0, Math.PI * 2); g.fill();
    glow(g, cx, cy, 42, "#ffffff66");
    for (var i = 0; i < 26; i++) {
      var sx = (i * 131 + 7) % w, sy = (i * 67 + 11) % h;
      g.fillStyle = "rgba(255,255,255," + (.12 + .3 * Math.abs(Math.sin(t * .5 + i))) + ")";
      g.fillRect(sx, sy, 1.4, 1.4);
    }
  }

  var DRAW = { worlds: drawWorlds, halves: drawHalves, lab: drawLab };
  var visible = null;
  function frame(now) {
    var t = Math.max(0, (now - t0) / 1000);
    if (visible && visible.length) visible.forEach(function (c) { DRAW[c.dataset.viz](c, still ? 0 : t); });
    raf = still ? 0 : requestAnimationFrame(frame);
  }
  function observe() {
    if (!("IntersectionObserver" in window)) { visible = canvases; return; }
    visible = [];
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var i = visible.indexOf(e.target);
        if (e.isIntersecting && i < 0) visible.push(e.target);
        if (!e.isIntersecting && i >= 0) visible.splice(i, 1);
      });
    }, { rootMargin: "120px" });
    canvases.forEach(function (c) { io.observe(c); });
  }
  function start() {
    cancelAnimationFrame(raf); raf = 0; t0 = performance.now();
    if (still) { frame(t0); return; }
    if (!document.hidden) raf = requestAnimationFrame(frame);
  }
  window.ArxVisuals = {
    init: function () {
      canvases = [].slice.call(document.querySelectorAll("canvas[data-viz]"));
      if (!canvases.length) return false;
      observe();
      canvases.forEach(function (c) {
        if (c.dataset.viz && DRAW[c.dataset.viz]) return;
      });
      if (window.ResizeObserver) {
        var ro = new ResizeObserver(function () { if (still) frame(performance.now()); });
        canvases.forEach(function (c) { ro.observe(c); });
      }
      document.addEventListener("visibilitychange", start);
      start();
      return true;
    },
    redraw: start,
    list: function () { return canvases.map(function (c) { return c.dataset.viz; }); }
  };
  addEventListener("arx:world", start);
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", window.ArxVisuals.init);
  else window.ArxVisuals.init();
})();
