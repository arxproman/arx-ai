/* ARX site diagnostics: lightweight runtime enforcement of the site contract. */
(function () {
  "use strict";

  var ASSETS = [
    "credits.json", "metrics.js", "visuals.js", "lenses.js", "contract.js", "i18n.js", "app.js", "scenes.js", "three.min.js",
    "tokens.css", "site.css", "poster.jpg", "human.jpg", "realm.jpg",
    "lab.jpg", "brain.jpg", "fonts/Vazirmatn-Regular.woff2",
    "fonts/Vazirmatn-Bold.woff2", "fonts/Lalezar.woff2", "sky/arxproman.mp4", "sky/poster.jpg",
    "earth/earth_atmos_2048.jpg", "earth/earth_specular_2048.jpg", "earth/earth_clouds_1024.png",
    "vendor/CopyShader.js", "vendor/LuminosityHighPassShader.js", "vendor/Pass.js",
    "vendor/RenderPass.js", "vendor/ShaderPass.js", "vendor/EffectComposer.js", "vendor/UnrealBloomPass.js"
  ];

  function run() {
    var C = window.ArxSiteContract, S = window.ArxSite;
    var api = ["init", "setLang", "setWorld", "toggleWorld", "getState"];
    var checks = {
      contract: !!(C && C.validate()),
      api: !!(S && api.every(function (k) { return typeof S[k] === "function"; })),
      state: !!(S && S.getState().sceneReady),
      reducedMotionGuard: !!matchMedia("(prefers-reduced-motion: reduce)"),
      liveRegion: !!document.getElementById("live"),
      metrics: !!window.ArxMetrics,
      lenses: !!window.ArxLenses,
      visuals: !!(window.ArxVisuals && window.ArxVisuals.list().length === 3),
      credits: !!(window.ArxCredits && typeof window.ArxCredits.tiers === "function" && typeof window.ArxCredits.addFriend === "function"),
      lite: !!(window.ArxSite && typeof window.ArxSite.setLite === "function")
    };
    var ok = ["contract", "api", "state", "liveRegion", "metrics", "lenses", "lite", "visuals", "credits"].every(function (k) { return checks[k]; });
    window.ArxDiagnostics = {
      ok: ok,
      checks: checks,
      contractVersion: C ? C.version : null,
      checkAssets: function () {
        return Promise.all(ASSETS.map(function (path) {
          return fetch(path, { method: "HEAD" }).then(function (r) {
            return { path: path, ok: r.ok, status: r.status };
          }).catch(function () {
            return { path: path, ok: false, status: 0 };
          });
        }));
      }
    };
    return window.ArxDiagnostics;
  }

  if (document.readyState === "complete") run();
  else addEventListener("load", run);
})();
