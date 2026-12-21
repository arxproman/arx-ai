import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";

// The ARX page in apps/web opens this address.
const ARX_PORT = "38773";

class ArxUnpackError extends Schema.TaggedError<ArxUnpackError>()("ArxUnpackError", {
  exitCode: Schema.Number,
}) {}

/**
 * Runs the ARX screens that ship with the installer. They ship as one archive, because thousands
 * of loose files slow down the Windows installer, and unpack once per version.
 */
export const run = Effect.gen(function* () {
  const { path, resourcesPath, baseDir, platform } = yield* DesktopEnvironment.DesktopEnvironment;
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const archive = path.join(resourcesPath, "arx", "arx-bundle.tar.gz");
  if (!(yield* fs.exists(archive))) return;

  const checksum = yield* fs.readFileString(`${archive}.sha256`);
  const root = path.join(baseDir, "arx");
  const version = checksum.slice(0, 16);
  const directory = path.join(root, version);
  if (!(yield* fs.exists(directory))) {
    const partial = `${directory}.partial`;
    yield* fs.remove(root, { recursive: true, force: true });
    yield* fs.makeDirectory(partial, { recursive: true });
    const env = yield* HostProcess.Environment;
    // Git for Windows puts a tar on PATH that reads "C:" as a host name.
    const tar =
      platform === "win32"
        ? path.join(env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
        : "tar";
    const exitCode = yield* spawner.exitCode(
      ChildProcess.make(tar, ["-xzf", archive, "-C", partial], { stdin: "ignore" }),
    );
    if (exitCode !== 0) return yield* new ArxUnpackError({ exitCode });
    yield* fs.rename(partial, directory);
  }

  yield* spawner.exitCode(
    ChildProcess.make(process.execPath, [path.join(directory, "server.js")], {
      cwd: directory,
      env: { ELECTRON_RUN_AS_NODE: "1", HOSTNAME: "127.0.0.1", PORT: ARX_PORT },
      extendEnv: true,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      forceKillAfter: "2 seconds",
    }),
  );
}).pipe(
  Effect.catch((error) => Effect.logWarning("The ARX screens did not start", { error })),
  Effect.withSpan("desktop.arx.run"),
);

export const layer = Layer.effectDiscard(Effect.forkScoped(run));
