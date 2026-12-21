#!/usr/bin/env node
/* oxlint-disable t3code/namespace-node-imports -- short standalone scripts read better with named imports */
// Opens the built app in a browser with throwaway data, opens the ARX page and installs the ARX plugin.
//
//   node scripts/arx/ui-check.mjs [screenshot folder]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const { chromium } = createRequire(path.resolve("apps/web/package.json"))("playwright");
const shots = path.resolve(process.argv[2] ?? "ui-check");
mkdirSync(shots, { recursive: true });
const port = "3790";
const base = `http://127.0.0.1:${port}`;

// Stands in for the ARX app, which lives in its own repository.
const arx = createServer((request, response) => {
  response.setHeader("content-type", "text/html");
  response.end(`<h1>ARX ${request.url}</h1>`);
}).listen(38773, "127.0.0.1");

const server = spawn(process.execPath, ["apps/server/dist/bin.mjs"], {
  env: {
    ...process.env,
    T3CODE_HOME: mkdtempSync(path.join(tmpdir(), "arx-ai-")),
    T3CODE_NO_BROWSER: "1",
    T3CODE_PORT: port,
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const pairingUrl = new Promise((resolve, reject) => {
  let output = "";
  server.stdout.on("data", (data) => {
    process.stdout.write(data);
    output += data;
    const url = /https?:\/\/\S*pair\S*/.exec(output);
    if (url && output.length > url.index + url[0].length) resolve(url[0]);
  });
  server.once("exit", (code) => reject(new Error(`The server exited with ${code}`)));
  setTimeout(() => reject(new Error("No pairing link after 60 seconds")), 60_000).unref();
});

let browser;
try {
  const link = await pairingUrl;
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
  const step = async (name, run) => {
    try {
      await run();
      console.log(`ok    ${name}`);
    } catch (error) {
      console.log(
        `FAIL  ${name}: ${error.message}\n${(await page.innerText("body")).slice(0, 1500)}`,
      );
      process.exitCode = 1;
    }
    await shot(name);
  };

  await step("pair", async () => {
    await page.goto(link);
    await page.waitForURL((url) => !url.pathname.startsWith("/pair"), { timeout: 30_000 });
    await page.waitForFunction(() => document.title.includes("ARX AI"));
  });
  await step("arx-page", async () => {
    await page.goto(`${base}/arx`);
    await page.frameLocator('iframe[title="ARX"]').getByText("module=anatomy").waitFor();
    await page.getByRole("button", { name: "Globe" }).click();
    await page.frameLocator('iframe[title="ARX"]').getByText("module=globe").waitFor();
    await page.locator('button[aria-pressed="true"]', { hasText: "Globe" }).waitFor();
    await page.waitForTimeout(500);
  });
  await step("plugin-install", async () => {
    await page.goto(`${base}/settings/tools`);
    await page.getByRole("button", { name: "Install ARX", exact: true }).click();
    await page.getByRole("button", { name: "ARX is installed", exact: true }).waitFor();
  });
  await step("no-page-errors", () => assert.deepEqual(errors, []));
} finally {
  await browser?.close();
  server.kill();
  arx.close();
}
