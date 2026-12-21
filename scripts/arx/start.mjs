#!/usr/bin/env node
// Starts ARX (the plugin app) and ARX AI together, and registers ARX as an MCP server
// so every agent can use it.
//
//   node scripts/arx/start.mjs             start both
//   node scripts/arx/start.mjs --setup     only register the MCP server
//
// ARX_DIR   folder of the ARX repository, default ../arx-v1
// ARX_URL   address of ARX, default http://127.0.0.1:3000
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const arxDir = path.resolve(process.env.ARX_DIR || path.join(root, "../arx-v1"));
const arxUrl = process.env.ARX_URL || "http://127.0.0.1:3000";
const home = process.env.T3CODE_HOME || path.join(homedir(), ".arx-ai");
const mcpServer = path.join(arxDir, "plugins/arx-os/server.mjs");

function registerArx() {
  if (!existsSync(mcpServer)) {
    throw new Error(`ARX was not found in ${arxDir}. Set ARX_DIR to its folder.`);
  }
  const file = path.join(home, "userdata/settings.json");
  const settings = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  // An existing entry may have been edited or switched off in Settings.
  if (settings.mcpServers?.arx) return;
  settings.mcpServers = {
    ...settings.mcpServers,
    arx: {
      enabled: true,
      transport: {
        type: "stdio",
        command: process.execPath,
        args: [mcpServer],
        env: [{ name: "ARX_URL", value: arxUrl }],
      },
    },
  };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  console.log(`Registered ARX in ${file}`);
}

const isUp = () =>
  fetch(arxUrl).then(
    () => true,
    () => false,
  );

registerArx();
if (!process.argv.includes("--setup")) {
  const children = [];
  const run = (args, cwd, env) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: "inherit",
    });
    children.push(child);
    return child;
  };
  const stop = () => children.forEach((child) => child.kill());
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  if (!(await isUp())) {
    if (!existsSync(path.join(arxDir, ".next/BUILD_ID"))) {
      throw new Error(`Build ARX first: cd ${arxDir} && npm install && npm run build`);
    }
    const { hostname, port } = new URL(arxUrl);
    const next = path.join(arxDir, "node_modules/next/dist/bin/next");
    run([next, "start", "--hostname", hostname, "--port", port || "80"], arxDir);
  }
  const server = path.join(root, "apps/server/dist/bin.mjs");
  if (!existsSync(server)) throw new Error("Build ARX AI first: pnpm exec vp run build:desktop");
  run([server], root, { T3CODE_HOME: home }).on("exit", (code) => {
    stop();
    process.exitCode = code ?? 0;
  });
}
