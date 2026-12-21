import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Tar from "tar";

import * as HandoffScratch from "./HandoffScratch.ts";

const folders = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "arx-handoff-scratch-" });
  const [source, out, target] = ["source", "out", "target"].map((name) => path.join(root, name));
  for (const folder of [source!, out!, target!]) yield* fs.makeDirectory(folder);
  return { fs, path, root, source: source!, out: out!, target: target! };
});

it.layer(NodeServices.layer)("handing over a No project folder", (it) => {
  it.effect("restores files and folders", () =>
    Effect.gen(function* () {
      const { fs, path, root, source, out, target } = yield* folders;
      yield* fs.makeDirectory(path.join(source, "notes/empty"), { recursive: true });
      yield* fs.writeFileString(path.join(source, "notes/سلام.txt"), "hello");
      const { bundlePath } = yield* HandoffScratch.pack(root, source, out);
      yield* HandoffScratch.unpack(bundlePath, target);
      assert.strictEqual(yield* fs.readFileString(path.join(target, "notes/سلام.txt")), "hello");
      assert.isTrue(yield* fs.exists(path.join(target, "notes/empty")));
    }),
  );

  it.effect("refuses links, paths outside the folder and damaged archives", () =>
    Effect.gen(function* () {
      const { fs, path, root, source, out, target } = yield* folders;
      yield* fs.writeFileString(path.join(root, "outside.txt"), "outside");
      yield* fs.symlink(path.join(root, "outside.txt"), path.join(source, "link"));
      const archive = (name: string, paths: string[]) =>
        Effect.promise(() =>
          Tar.create({ cwd: source, file: path.join(out, name), preservePaths: true }, paths),
        ).pipe(Effect.as(path.join(out, name)));
      const damaged = path.join(out, "damaged.tar");
      yield* fs.writeFileString(damaged, `./${"x".repeat(2000)}`);
      for (const file of [
        yield* archive("link.tar", ["./"]),
        yield* archive("outside.tar", ["./", "../outside.txt"]),
        damaged,
      ]) {
        assert.isTrue(
          Exit.isFailure(yield* Effect.exit(HandoffScratch.unpack(file, target))),
          file,
        );
        assert.deepStrictEqual(yield* fs.readDirectory(target), []);
      }
    }),
  );
});
