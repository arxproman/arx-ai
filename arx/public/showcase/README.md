# ARX showcase

Single public page for ARX and ARXProman. No build step. No external CDN
dependencies. Only the names `arx` and `arxproman` appear; the only GitHub link
is `https://github.com/arxproman`.

## Modules

| File | Role |
| --- | --- |
| `index.html` | Markup, canonical English copy (`data-i18n`), script/style order |
| `tokens.css` | Design tokens: `--a`, `--b`, `--bg`, `--glass`, `--line`, self-hosted fonts |
| `site.css` | Layout, components, motion, RTL and reduced-motion rules |
| `contract.js` | `window.ArxSiteContract` — declared state, keys, APIs, `validate()` |
| `i18n.js` | `window.ArxI18N` — frozen Persian static map and en/fa dynamic strings |
| `app.js` | `window.ArxSite` — language, world, flight, typewriter, boot, observer |
| `scenes.js` | `window.ArxScenes` — `init(host, opts)` and `setTheme('arx'\|'sky')` |
| `visuals.js` | `window.ArxVisuals` — original canvas artwork for lab, halves and worlds |
| `lenses.js` | `window.ArxLenses` — non-coercive reading lenses with counter-frames |
| `diagnostics.js` | `window.ArxDiagnostics` — contract check and on-demand asset HEAD check |
| `metrics.js` | `window.ArxMetrics` — local-only `performance.mark` counters and durations |
| `contract.test.mjs` | Static contract test; optional Playwright browser mode |

## Contracts

- Worlds: `earth` (3D block core) and `sky` (3D anime space). No third world.
- Languages: `en` (HTML is canonical) and `fa` (RTL, `Vazirmatn` body, `Lalezar` headings).
- Storage: `arx-world`, `arx-lang`, `arx-boot`.
- Scene API: `ArxScenes.init(host, { theme, low, still })`, `ArxScenes.setTheme(theme)`.
- Site API: `ArxSite.init()`, `setLang(lang)`, `setWorld(world)`, `toggleWorld()`, `getState()`.
- Diagnostics: `ArxDiagnostics.ok`, `.checks`, `.checkAssets()`.
- Lite mode: `arx-lite`, `ArxSite.setLite()`, `Alt+E`, auto on `saveData` or ≤2 cores; halves 3D particle density and disables heavy CSS effects.
- Lenses: `ArxLenses.setLens()/getLens()/toggleCounter()`, choice in `arx-lens`, no identity stored.
- Metrics: `ArxMetrics.mark(kind)`, `.counts()`, `.marks()`, `.duration(from, to)`.
- Translation contract: every `[data-i18n]` key equals `requiredI18nKeys`,
  has a Persian value, and dynamic en/fa keys match one-to-one.
- 3D pipeline: `vendor/` holds three.js r128 post-processing (EffectComposer, RenderPass, UnrealBloomPass) for the bloom pass in the sky theme; disabled in lite and reduced-motion.
- Sky world: symbolic 3D parable — deep water, dry ridge, air dome, light shafts, rising bubble. NASA textures remain in `earth/` for future use.
- Sky world: floating organic islands with bioluminescent moss rims and soft waterfalls of light connecting air to water, plus sun-path glints and drifting spores.\n- Visual study: Avatar-inspired night bioluminescence (teal glints, drifting spores, volumetric bloom) applied only as technique; no film assets or names used.
- Credits layer: `credits.json` + `credits.js` record free tools/data and future community help with tiers (`core`, `visual`, `data`, `type`, `community`); rendered in footer, exposed as `ArxCredits`.
- Hard rules: anonymity, no other projects, two themes, teaser-only plan,
  no secrets. Heavy motion stops under `prefers-reduced-motion`.

## Run and test

```bash
python3 -m http.server 4420 -d arx/public
# open http://127.0.0.1:4420/showcase/index.html
node arx/public/showcase/contract.test.mjs
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node arx/public/showcase/contract.test.mjs
```
