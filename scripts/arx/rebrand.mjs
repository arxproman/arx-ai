#!/usr/bin/env node
/* oxlint-disable t3code/namespace-node-imports -- short standalone scripts read better with named imports */
// Applies the ARX AI name, data folder and app ids to upstream source.
// Safe to run again after merging upstream: files that are already converted stay as they are.
//
//   node scripts/arx/rebrand.mjs           apply
//   node scripts/arx/rebrand.mjs --check   list files that still need it, exit 1 if any
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const check = process.argv.includes("--check");

// Licence, attribution, vendored text and upstream's own contributor notes keep the original names.
const KEEP =
  /^(LICENSE|NOTICE|TRADEMARK\.md|[A-Z]+\.md|docs\/(internals|operations)\/|\.agents\/|\.claude\/|\.github\/|evals\/|scripts\/scenarios\/|pnpm-lock\.yaml|third-party-licenses|\.repos\/|patches\/|scripts\/arx\/|infra\/|apps\/marketing\/|docs\/arx\/|assets\/)/;
const TEXT =
  /\.(ts|tsx|mts|cts|js|mjs|cjs|json|html|css|md|mdx|yml|yaml|sh|ps1|webmanifest|svg|swift|kt|desktop|toml|txt)$/;

const NAMES = [
  [/T3 Code/g, "ARX AI"],
  [/T3-Code/g, "ARX-AI"],
  [/T3 Connect/g, "ARX Connect"],
  [/T3-Connect/g, "ARX-Connect"],
  [/\bT3 home\b/g, "ARX home"],
  [/T3 Chat\b/g, "ARX Chat"],
  [/T3 Tools’ liability is limited/g, "There is no warranty"],
  [/T3 Tools <hello@t3\.codes>/g, "ARX AI <noreply@github.com>"],
  // Prose only: not type parameters, PowerShell namespaces, header names or the workflow global.
  [/(?<![\w.$<-]|T2, ?|Namespace |\} = )(?!T3`)T3(?=[ ,;’'`)!?]|\.(?:\s|["`]|$))/gm, "ARX AI"],
  // Issue and pull request links in comments still point at upstream; so does the public model list.
  [
    /pingdotgg\/t3code(?!\/(?:issues|pull)\/|\/main\/apps\/server\/src\/provider\/)/g,
    "maddixmhn/arx-ai",
  ],
  [
    /https:\/\/t3\.codes\/(install\.(?:sh|ps1))/g,
    "https://raw.githubusercontent.com/maddixmhn/arx-ai/main/scripts/$1",
  ],
  [
    /https:\/\/t3\.codes\/(?:download|mobile)\b(?:\?channel=\w+)?/g,
    "https://github.com/maddixmhn/arx-ai/releases",
  ],
  [/https:\/\/t3\.codes\/privacy-policy/g, "https://github.com/maddixmhn/arx-ai#privacy"],
  [
    /https:\/\/t3\.codes\/terms-of-service(?:#\w+)?/g,
    "https://github.com/maddixmhn/arx-ai/blob/main/LICENSE",
  ],
  [
    /https:\/\/t3\.codes\/docs\/custom-frontends/g,
    "https://github.com/maddixmhn/arx-ai/tree/main/docs",
  ],
  [/https:\/\/t3\.codes(?=["'`])/g, "https://github.com/maddixmhn/arx-ai"],
  [/com\.t3tools\.T3Code/g, "com.arxproman.arxai"],
  [/com\.t3tools\.t3code/g, "com.arxproman.arxai"],
  [/\bt3code:\/\//g, "arxai://"],
  [/\bt3code-dev\b/g, "arxai-dev"],
  [/\bt3code-v2\b/g, "arx-ai-v2"],
  [/\bt3code\.service\b/g, "arx-ai.service"],
];

const AN = [/\b([Aa]) (?=ARX(?: AI|-AI| Connect|-Connect| home)\b)/g, "$1n "];
const LOCALE = /\/translations\/(?!en\.json$)[^/]+\.json$/;

// Places where a short literal has to change but the same literal elsewhere must not.
const EXACT = [
  [
    "apps/desktop/src/app/DesktopStatePaths.ts",
    'input.homeDirectory, ".t3"',
    'input.homeDirectory, ".arx-ai"',
  ],
  ["apps/server/src/cli/browser.ts", 'path.join(home, ".t3")', 'path.join(home, ".arx-ai")'],
  [
    "apps/server/src/os-jank.ts",
    'HostProcess.HomeDirectory, ".t3"',
    'HostProcess.HomeDirectory, ".arx-ai"',
  ],
  ["apps/server/src/device/sshDevice.raw.cjs", 'os.homedir(), ".t3"', 'os.homedir(), ".arx-ai"'],
  ["scripts/install.ps1", 'Join-Path $HOME ".t3"', 'Join-Path $HOME ".arx-ai"'],
  ["scripts/npm-launcher/t3.mjs", 'os.homedir(), ".t3"', 'os.homedir(), ".arx-ai"'],
  ["scripts/dev-runner.ts", 'NodeOS.homedir(), ".t3"', 'NodeOS.homedir(), ".arx-ai"'],
  [
    "scripts/dev-runner.ts",
    'HostProcess.HomeDirectory, ".t3"',
    'HostProcess.HomeDirectory, ".arx-ai"',
  ],
  [
    "apps/desktop/src/electron/ElectronProtocol.ts",
    'DESKTOP_PRODUCTION_SCHEME = "t3code"',
    'DESKTOP_PRODUCTION_SCHEME = "arxai"',
  ],
  // An installed copy must not share a profile, service or link handler with upstream's app.
  ["scripts/build-desktop-artifact.ts", 'schemes: ["t3code", ', 'schemes: ["arxai", '],
  ["scripts/build-desktop-artifact.ts", 'executableName: "t3code"', 'executableName: "arx-ai"'],
  ["packages/shared/src/codexAuthHandoff.ts", '"arxai-dev" : "t3code"}', '"arxai-dev" : "arxai"}'],
  [
    "packages/shared/src/codexAuthHandoff.ts",
    '"arxai-dev:" : "t3code:"',
    '"arxai-dev:" : "arxai:"',
  ],
  ["packages/shared/src/providerAuthReturnUrl.ts", '["t3code:", ', '["arxai:", '],
  ["packages/shared/src/promptLinks.ts", 'scheme = "t3code"', 'scheme = "arxai"'],
  [
    "apps/desktop/src/app/DesktopUserData.ts",
    'input.appDataDirectory, "t3code", "Local State"',
    'input.appDataDirectory, "arx-ai", "Local State"',
  ],
  [
    "apps/desktop/src/app/DesktopLegacyLocalStorage.ts",
    '"ARX AI (Alpha)", "t3code"',
    '"ARX AI (Alpha)", "arx-ai"',
  ],
  [
    "apps/server/src/cloud/bootService.ts",
    'BOOT_SERVICE_NAME = "t3code"',
    'BOOT_SERVICE_NAME = "arx-ai"',
  ],
  [
    "apps/server/src/cloud/bootService.ts",
    'path.join(localAppData, "t3code"',
    'path.join(localAppData, "arx-ai"',
  ],
  [
    "apps/server/src/serviceLauncher.ts",
    'join(localAppData, "t3code"',
    'join(localAppData, "arx-ai"',
  ],
  // Nothing is reported unless this build is given its own key.
  [
    "apps/server/src/telemetry/AnalyticsService.ts",
    "const enabledByDefault = !isCiEnvironment(hostEnvironment);",
    'const enabledByDefault = !isCiEnvironment(hostEnvironment) && telemetryConfig.ingestKey !== "";',
  ],
  [
    "apps/server/src/telemetry/AnalyticsService.ts",
    'Config.withDefault("phc_XOWci4oZP4VvLiEyrFqkFjP4CZn55mjYYBMREK5Wd6m")',
    'Config.withDefault("")',
  ],
  [
    "apps/server/src/telemetry/AnalyticsService.ts",
    'Config.withDefault("https://ingest.t3.codes")',
    'Config.withDefault("http://127.0.0.1:9")',
  ],
];

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\0")
  .filter((file) => file && TEXT.test(file) && !KEEP.test(file));

const missing = [];
let changed = 0;
for (const file of files) {
  let before;
  try {
    before = readFileSync(file, "utf8");
  } catch {
    continue; // a link to something that is not checked out
  }
  let after = before;
  for (const [from, to] of NAMES) after = after.replace(from, to);
  if (!LOCALE.test(file)) after = after.replace(...AN);
  for (const [path, from, to] of EXACT) {
    if (path !== file) continue;
    if (after.includes(from)) after = after.replaceAll(from, to);
    else if (!after.includes(to)) missing.push(`${path}: ${from}`);
  }
  if (after === before) continue;
  changed += 1;
  if (check) console.log(file);
  else writeFileSync(file, after);
}

if (missing.length) {
  console.error(`Upstream moved these lines, update EXACT:\n  ${missing.join("\n  ")}`);
  process.exitCode = 1;
}
console.log(`${changed} file(s) ${check ? "need the ARX AI name" : "updated"}`);
if (check && changed) process.exitCode = 1;
