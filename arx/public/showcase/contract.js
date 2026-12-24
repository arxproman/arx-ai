/* ARX site contract v1: declared capabilities, state and translation keys. */
(function () {
  "use strict";
  window.ArxSiteContract = Object.freeze({
    version: "1.0.0",
    worlds: Object.freeze(["earth", "sky"]),
    languages: Object.freeze(["en", "fa"]),
    storageKeys: Object.freeze({ world: "arx-world", language: "arx-lang", boot: "arx-boot", lens: "arx-lens", lite: "arx-lite" }),
    requiredI18nKeys: Object.freeze(["brainAlt", "coreEyebrow", "coreLead", "coreTitle", "docTitle", "fieldAi", "fieldBio", "fieldCs", "footerRight", "halvesEyebrow", "halvesLead", "halvesTitle", "heroEarthLead", "heroEarthTag", "heroEarthTitle", "heroSkyLead", "heroSkyTag", "heroSkyTitle", "joinCrew", "joinEyebrow", "joinGithub", "joinLead", "joinRepos", "joinTitle", "labAlt", "labEyebrow", "labLead", "labTitle", "lensAir", "lensCounter", "lensEarth", "lensNote", "lensParableLabel", "lensSky", "lensesEyebrow", "lensesLead", "lensesTitle", "man1", "man2", "man3", "man4", "man5", "metaDesc", "motto", "navCore", "navJoin", "navLab", "navProducts", "navTeam", "navVision", "ogDesc", "ogTitle", "openApp", "posterAlt", "prodsEyebrow", "prodsTitle", "realmAlt", "scroll", "switchWorlds", "teamEyebrow", "teamTitle", "visionEyebrow", "whoArx", "whoArxproman", "worldsEyebrow", "worldsLead", "worldsTitle"]),
    scenesApi: Object.freeze({
      init: "window.ArxScenes.init(host, { theme, low, still })",
      setTheme: "window.ArxScenes.setTheme('arx'|'sky')"
    }),
    siteApi: Object.freeze({
      init: "window.ArxSite.init()",
      setLang: "window.ArxSite.setLang('en'|'fa')",
      setWorld: "window.ArxSite.setWorld('earth'|'sky')",
      toggleWorld: "window.ArxSite.toggleWorld()",
      getState: "window.ArxSite.getState()"
    }),
    diagnosticsApi: Object.freeze({
      report: "window.ArxDiagnostics.ok / checks",
      checkAssets: "window.ArxDiagnostics.checkAssets() -> Promise<Array<{path,ok,status}>>"
    }),
    creditsApi: Object.freeze({
      list: "window.ArxCredits.list() -> Array<{id,name,role,license,tier}>",
      tiers: "window.ArxCredits.tiers() -> string[]",
      addFriend: "window.ArxCredits.addFriend({name,role,license,tier})"
    }),
    liteApi: Object.freeze({
      setLite: "window.ArxSite.setLite(true|false)",
      getState: "window.ArxSite.getState().lite"
    }),
    lensesApi: Object.freeze({
      setLens: "window.ArxLenses.setLens('earth'|'sky'|'air', announce)",
      getLens: "window.ArxLenses.getLens()",
      toggleCounter: "window.ArxLenses.toggleCounter()"
    }),
    metricsApi: Object.freeze({
      mark: "window.ArxMetrics.mark(kind)",
      counts: "window.ArxMetrics.counts()",
      marks: "window.ArxMetrics.marks()",
      duration: "window.ArxMetrics.duration(from, to)"
    }),
    validate: function () {
      var i18n = window.ArxI18N;
      if (!i18n || !i18n.static || !i18n.dynamic) return false;
      var fa = i18n.static.fa;
      for (var i = 0; i < this.requiredI18nKeys.length; i++)
        if (fa[this.requiredI18nKeys[i]] == null) return false;
      var enKeys = Object.keys(i18n.dynamic.en), faKeys = Object.keys(i18n.dynamic.fa);
      if (enKeys.length !== faKeys.length) return false;
      for (var j = 0; j < enKeys.length; j++)
        if (i18n.dynamic.fa[enKeys[j]] == null) return false;
      var domKeys = document.querySelectorAll("[data-i18n]");
      return domKeys.length === this.requiredI18nKeys.length;
    }
  });
})();
