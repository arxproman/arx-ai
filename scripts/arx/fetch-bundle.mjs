#!/usr/bin/env node
/* oxlint-disable t3code/namespace-node-imports -- short standalone scripts read better with named imports */
// Downloads the ARX screens named in bundle.json to where the installer build picks them up.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const { url, sha256 } = JSON.parse(readFileSync(new URL("bundle.json", import.meta.url), "utf8"));
const target = new URL("../../apps/desktop/resources/arx/", import.meta.url);

const response = await fetch(url);
if (!response.ok) throw new Error(`${url} answered ${response.status}`);
const bundle = Buffer.from(await response.arrayBuffer());
const actual = createHash("sha256").update(bundle).digest("hex");
if (actual !== sha256) throw new Error(`Expected sha256 ${sha256}, got ${actual}`);

mkdirSync(target, { recursive: true });
writeFileSync(new URL("arx-bundle.tar.gz", target), bundle);
writeFileSync(new URL("arx-bundle.tar.gz.sha256", target), `${sha256}\n`);
