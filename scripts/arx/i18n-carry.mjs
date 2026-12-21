#!/usr/bin/env node
/* oxlint-disable t3code/namespace-node-imports -- short standalone scripts read better with named imports */
// Run after `gt generate` in each app. Rebranding changed English messages, so their hashes changed;
// this copies each locale's translation from the old key to the new key holding the same renamed English.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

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
];

const AN = [/\b([Aa]) (?=ARX(?: AI|-AI| Connect|-Connect| home)\b)/g, "$1n "];

const rename = (value, english) =>
  typeof value === "string"
    ? (english ? [...NAMES, AN] : NAMES).reduce((text, [from, to]) => text.replace(from, to), value)
    : Array.isArray(value)
      ? value.map((item) => rename(item, english))
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, rename(item, english)]),
          )
        : value;

const apps = process.argv.slice(2);
for (const app of apps.length ? apps : ["apps/web", "apps/desktop"]) {
  const dir = `${app}/src/i18n/translations`;
  const read = (file) => JSON.parse(readFileSync(`${dir}/${file}`, "utf8"));
  const old = (file) =>
    rename(
      JSON.parse(
        execFileSync("git", ["show", `HEAD:${dir}/${file}`], {
          encoding: "utf8",
          maxBuffer: 1 << 28,
        }),
      ),
      file === "en.json",
    );
  const oldEn = old("en.json");
  const newEn = read("en.json");
  const byValue = new Map(
    Object.entries(oldEn).map(([key, value]) => [JSON.stringify(value), key]),
  );
  const fresh = Object.keys(newEn).filter((key) => !(key in oldEn));

  for (const file of readdirSync(dir)) {
    if (file === "en.json" || !file.endsWith(".json")) continue;
    const before = old(file);
    const catalog = read(file);
    let carried = 0;
    for (const key of fresh) {
      const oldKey = byValue.get(JSON.stringify(newEn[key]));
      if (oldKey === undefined || !(oldKey in before)) continue;
      if (isDeepStrictEqual(catalog[key], before[oldKey])) continue;
      if (key in catalog && !isDeepStrictEqual(catalog[key], newEn[key])) continue;
      catalog[key] = before[oldKey];
      carried += 1;
    }
    if (carried) writeFileSync(`${dir}/${file}`, `${JSON.stringify(catalog, null, 2)}\n`);
    console.log(`${dir}/${file}: carried ${carried}`);
  }
}
