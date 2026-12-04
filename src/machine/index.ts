/**
 * Swagger Viewer's `machine` part: runs where the Workspace's files are, reads
 * an OpenAPI document and every file its `$ref`s reach (`node.fs.read`:
 * `${root}`, so a ref out of the Workspace is refused by Node's seat belt and
 * said as unresolved), and watches what it read. A save of any of them, a
 * `$ref`'d schema included, or a `git checkout`, tells the `ui` part, which
 * loads again: live reload without polling.
 */
import { watch, type FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import type { ExtensionContext, Json, PartModule } from "@devhub/api";
import { loadDocuments } from "../openapi/documents.js";
import { buildModel } from "../openapi/model.js";
import { looksLikeSpec } from "../openapi/sniff.js";
import { MACHINE, UI, type Loaded } from "../protocol.js";

/** Changes this close together are one reload (an editor's write, then its rename). */
export const SETTLE_MS = 200;

export async function load(file: string, read = (path: string) => readFile(path, "utf8")): Promise<{ loaded: Loaded; files: string[] }> {
  try {
    let text: string;
    try {
      text = await read(file);
    } catch (failure) {
      return { loaded: { kind: "failed", file, message: `cannot be read: ${failure instanceof Error ? failure.message : String(failure)}` }, files: [] };
    }
    if (!looksLikeSpec(text)) return { loaded: { kind: "not-spec", file }, files: [] };
    const docs = await loadDocuments(file, (path) => (path === file ? Promise.resolve(text) : read(path)));
    const files = [...docs.files.keys()];
    const model = buildModel(docs);
    if (model === undefined) {
      const failed = docs.problems.find((problem) => problem.file === docs.root);
      return {
        loaded: failed === undefined ? { kind: "not-spec", file } : { kind: "failed", file, message: failed.message },
        files,
      };
    }
    return { loaded: { kind: "model", model }, files };
  } catch (failure) {
    return { loaded: { kind: "failed", file, message: failure instanceof Error ? failure.message : String(failure) }, files: [] };
  }
}

let stop = (): void => undefined;

const part: PartModule = {
  activate(ctx: ExtensionContext) {
    const workspace = ctx.workspace?.info.id;
    let watchers: FSWatcher[] = [];
    stop = () => {
      for (const one of watchers) one.close();
      watchers = [];
      if (timer !== undefined) clearTimeout(timer);
    };
    let shown: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const changed = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        if (shown === undefined || workspace === undefined) return;
        ctx
          .part("ui")
          .call(UI.changed, workspace, shown)
          .catch((failure: unknown) => ctx.log.error(`the page was not told of a change: ${String(failure)}`));
      }, SETTLE_MS);
    };

    const watchAll = (files: readonly string[]): void => {
      for (const one of watchers) one.close();
      watchers = [];
      for (const file of files) {
        try {
          const watcher = watch(file, changed);
          watcher.on("error", (error) => ctx.log.error(`${file} is no longer watched: ${error.message}`));
          watchers.push(watcher);
        } catch (failure) {
          // Said, and the rest are still watched: a save of it is not seen.
          ctx.log.error(`${file} cannot be watched: ${failure instanceof Error ? failure.message : String(failure)}`);
        }
      }
    };

    ctx.handle(MACHINE.load, async (file) => {
      if (typeof file !== "string" || file === "") throw new Error("load needs a file");
      const { loaded, files } = await load(file);
      if (loaded.kind === "model") {
        shown = file;
        watchAll(files);
      }
      return loaded as unknown as Json;
    });
  },
  deactivate() {
    stop();
  },
};

export const activate = part.activate;
export const deactivate = part.deactivate;
