#!/usr/bin/env node
/* ARX showcase contract test: static contract/i18n/asset checks + optional browser run.
 * Usage: node arx/public/showcase/contract.test.mjs
 * Optional: PLAYWRIGHT_MODULE=/path/to/playwright node ...
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
const html = read("index.html");
const contractSrc = read("contract.js");
const i18nSrc = read("i18n.js");

const fails = [];
const check = (name, ok, detail = "") => {
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
  if (!ok) fails.push(name);
};

// 1. Declared required keys match the HTML and the Persian map.
const required = JSON.parse(contractSrc.match(/requiredI18nKeys: Object\.freeze\((\[[\s\S]*?\])\)/)[1]);
const domKeys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
check("DOM keys unique", new Set(domKeys).size === domKeys.length, `${domKeys.length} nodes`);
check("required keys unique", new Set(required).size === required.length, `${required.length} keys`);
check("DOM = required", domKeys.length === required.length &&
  required.every((k) => domKeys.includes(k)));
const faBlock = i18nSrc.match(/static: Object\.freeze\(\{ fa: Object\.freeze\((\{[\s\S]*?\n  \})\)/)[1];
const faKeys = [...faBlock.matchAll(/(?:^|[,{])\s*([A-Za-z0-9_]+)\s*:/g)].map((m) => m[1]);
check("Persian covers required", required.every((k) => faKeys.includes(k)), `${faKeys.length} keys`);
const dyn = i18nSrc.split("dynamic: Object.freeze(")[1];
const [dynEn, dynFa] = dyn.split("fa: Object.freeze(")
  .map((s, i) => s.replace(i === 0 ? /^\{\s*en: Object\.freeze\(/ : /^/, ""));
const enDynKeys = [...dynEn.matchAll(/(?:^|[,{])\s*([A-Za-z0-9_]+)\s*:/g)].map((m) => m[1]);
const faDynKeys = [...dynFa.matchAll(/(?:^|[,{])\s*([A-Za-z0-9_]+)\s*:/g)].map((m) => m[1]);
check("dynamic i18n parity", enDynKeys.length === faDynKeys.length &&
  enDynKeys.every((k) => faDynKeys.includes(k)), `${enDynKeys.length} keys`);

// 2. Every local script, stylesheet, image and font reference exists.
const refs = [
  ...html.matchAll(/(?:src|href)="\/showcase\/([^"]+)"/g),
  ...fs.readdirSync(dir).filter((f) => f.endsWith(".css") || f.endsWith(".js"))
    .flatMap((f) => [...read(f).matchAll(/url\(([^)]+)\)/g)]
      .map((m) => ({ 1: m[1].replace(/^["']|["']$/g, "") })))
].map((m) => m[1].split("?")[0].replace(/^\/showcase\//, ""))
  .filter((p) => !p.startsWith("data:") && !p.startsWith("http"));
const missing = [...new Set(refs)].filter((r) => !fs.existsSync(path.join(dir, r)));
check("local assets exist", missing.length === 0, `${new Set(refs).size} refs${missing.length ? ": " + missing.join(", ") : ""}`);

// 3. Site hard rules.
const allText = fs.readdirSync(dir)
  .filter((f) => /\.(html|js|css)$/.test(f) && !/three\.min\.js|scenes\.js/.test(f))
  .map(read).join("\n");
const forbidden = [["mad", "dix"].join(""), "ARX " + "OS", ["cam", "era"].join("")];
check("anonymity / no other projects", !forbidden.some((w) => allText.toLowerCase().includes(w.toLowerCase())));
check("two worlds only", /worlds: Object\.freeze\(\["earth", "sky"\]\)/.test(contractSrc));
check("fonts self-hosted", /Vazirmatn/.test(read("tokens.css")) && /Lalezar/.test(read("tokens.css")) &&
  fs.existsSync(path.join(dir, "fonts/Vazirmatn-Regular.woff2")));

// 4. Optional browser contract run.
const pwPath = process.env.PLAYWRIGHT_MODULE;
if (pwPath) {
  const { chromium } = await import(pwPath);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:4420/showcase/index.html", { waitUntil: "load" });
  const state = await page.evaluate(() => ({
    valid: window.ArxSiteContract.validate(),
    diag: window.ArxDiagnostics.ok,
    api: Object.keys(window.ArxSite)
  }));
  const extras = await page.evaluate(() => ({
    metrics: !!(window.ArxMetrics && typeof window.ArxMetrics.marks === "function"),
    lenses: !!(window.ArxLenses && typeof window.ArxLenses.setLens === "function"),
    visuals: !!(window.ArxVisuals && window.ArxVisuals.list().length === 3)
  }));
  check("browser contract + diagnostics + metrics + lenses", state.valid && state.diag && extras.metrics && extras.lenses && extras.visuals && state.api.length >= 5);
  const assets = await page.evaluate(() => window.ArxDiagnostics.checkAssets());
  check("browser assets 200", assets.every((a) => a.ok), `${assets.length} assets`);
  check("browser console clean", errors.length === 0, errors.join(" | "));
  await browser.close();
}

console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASS");
process.exit(fails.length ? 1 : 0);
